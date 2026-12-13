import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GENESIS_HASH, useAudit } from '../audit';
import { fiscalYearOf } from '../date';
import {
  compactLedger,
  DAILY_SUMMARY_REF_TYPE,
  defineLedgerCategories,
  ledgerFiscalYears,
  monthlyProfitAndLoss,
  postLedger,
  postLedgerMany,
  profitAndLoss,
  reverseLedgerByRef,
  reverseLedgerEntry,
  seedLedgerOnce,
  setLedgerActorResolver,
  totalsByCategory,
  useLedger,
  type LedgerEntry,
  type LedgerInput,
} from '../ledger';
import { seededTools } from '../lib/ids';
import { SECTOR_IDS } from '../sectors';
import type { SectorId } from '../types';

const RC = defineLedgerCategories('restaurant', {
  FOOD_SALES: { kind: 'revenue', en: 'Food sales', ar: 'مبيعات الأطعمة' },
  BEVERAGE_SALES: { kind: 'revenue', en: 'Beverage sales', ar: 'مبيعات المشروبات' },
  COGS: { kind: 'direct_cost', en: 'Cost of goods sold', ar: 'تكلفة البضاعة المباعة' },
  WASTAGE: { kind: 'direct_cost', en: 'Wastage', ar: 'الهدر' },
  RENT: { kind: 'overhead', en: 'Rent', ar: 'الإيجار' },
});
defineLedgerCategories('logistics', {
  FREIGHT: { kind: 'revenue', en: 'Freight revenue', ar: 'إيرادات الشحن' },
  FUEL: { kind: 'direct_cost', en: 'Fuel', ar: 'الوقود' },
});
defineLedgerCategories('construction', {
  SALES: { kind: 'revenue', en: 'Counter sales', ar: 'مبيعات' },
  SALARIES: { kind: 'overhead', en: 'Salaries', ar: 'الرواتب' },
});

const CATEGORIES: Record<SectorId, string[]> = {
  restaurant: Object.keys(RC),
  logistics: ['FREIGHT', 'FUEL'],
  construction: ['SALES', 'SALARIES'],
};

const entries = () => useLedger.getState().entries;
const audits = () => useAudit.getState().entries;
const summaries = () => entries().filter((e) => e.source === 'compaction');

/** Sum `amount` and `vat` by an arbitrary grouping. Groups that net to zero are kept: they still count as a total. */
function totalsBy(list: readonly LedgerEntry[], key: (entry: LedgerEntry) => string): Record<string, [number, number]> {
  const totals: Record<string, [number, number]> = {};
  for (const entry of list) {
    const row = (totals[key(entry)] ??= [0, 0]);
    row[0] += entry.amount;
    row[1] += entry.vat;
  }
  return Object.fromEntries(Object.entries(totals).sort(([a], [b]) => a.localeCompare(b)));
}

/** Everything a report can ask of the ledger, in one comparable object. */
function fingerprint(list: readonly LedgerEntry[]) {
  const years = ledgerFiscalYears(list);
  const withoutCount = (rows: ReturnType<typeof totalsByCategory>) =>
    rows.map(({ count: _count, ...row }) => row).sort((a, b) => `${a.sector}:${a.code}`.localeCompare(`${b.sector}:${b.code}`));
  return {
    bySector: totalsBy(list, (e) => e.sector),
    byCategory: totalsBy(list, (e) => `${e.sector}:${e.category}`),
    byKind: totalsBy(list, (e) => `${e.sector}:${e.kind}`),
    byDate: totalsBy(list, (e) => `${e.sector}:${e.date}`),
    byFiscalYear: totalsBy(list, (e) => `${e.sector}:${fiscalYearOf(e.date)}`),
    byEverything: totalsBy(list, (e) => JSON.stringify([e.sector, e.date, e.category, e.kind, e.dimension ?? null])),
    years,
    pnl: profitAndLoss(list),
    pnlBySector: SECTOR_IDS.map((sector) => profitAndLoss(list, { sector })),
    pnlWindow: profitAndLoss(list, { sector: 'restaurant', from: '2026-12-20', to: '2027-01-10' }),
    monthly: years.flatMap((fy) => [monthlyProfitAndLoss(list, fy), ...SECTOR_IDS.map((sector) => monthlyProfitAndLoss(list, fy, sector))]),
    categories: withoutCount(totalsByCategory(list)),
    categoriesBySector: SECTOR_IDS.map((sector) => withoutCount(totalsByCategory(list, { sector }))),
  };
}

describe('ledger', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-20T08:00:00.000Z'));
    localStorage.clear();
    useLedger.setState({ entries: [], seededKeys: [] }, true);
    useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [], archives: [] }, true);
  });

  afterEach(() => {
    setLedgerActorResolver(() => undefined);
    vi.useRealTimers();
  });

  describe('who posted it', () => {
    it('stamps seed and baseline postings `system`, whoever is signed in', () => {
      setLedgerActorResolver(() => 'RC-3002');
      seedLedgerOnce('demo', [
        { sector: 'restaurant', category: RC.FOOD_SALES, amount: 1000, vat: 50 },
        { sector: 'restaurant', category: RC.RENT, amount: 700, source: 'baseline' },
        { sector: 'restaurant', category: RC.COGS, amount: 300, postedBy: 'RC-3001' },
      ]);
      postLedgerMany([{ sector: 'restaurant', category: RC.RENT, amount: 800, source: 'baseline' }]);
      const live = postLedger({ sector: 'restaurant', category: RC.FOOD_SALES, amount: 2000, vat: 100 });

      expect(entries().map((e) => [e.source, e.postedBy])).toEqual([
        ['seed', 'system'],
        ['baseline', 'system'],
        ['seed', 'RC-3001'],
        ['baseline', 'system'],
        ['live', 'RC-3002'],
      ]);
      expect(live!.postedBy).toBe('RC-3002');
    });

    it('leaves a live posting unattributed when nobody is signed in', () => {
      const entry = postLedger({ sector: 'restaurant', category: RC.RENT, amount: 500 });
      expect(entry).not.toHaveProperty('postedBy');
    });
  });

  describe('compactLedger', () => {
    const receipt = (ref: string, date: string, food: number, extra: Partial<LedgerInput> = {}): LedgerInput[] => [
      { sector: 'restaurant', category: RC.FOOD_SALES, amount: food, vat: Math.round(food * 0.05), ref, refType: 'pos_receipt', date, dimension: 'BR1', ...extra },
      { sector: 'restaurant', category: RC.COGS, amount: Math.round(food * 0.3), ref, refType: 'pos_receipt', date, dimension: 'BR1', ...extra },
    ];

    it('folds the listed postings of a sector into one summary per day, category, kind and dimension', () => {
      setLedgerActorResolver(() => 'RC-3002');
      postLedgerMany([
        ...receipt('RC-1', '2027-01-05', 3000),
        ...receipt('RC-2', '2027-01-05', 2000),
        ...receipt('RC-3', '2027-01-05', 1000, { dimension: 'BR2' }),
        ...receipt('RC-4', '2027-01-06', 4000),
        { sector: 'restaurant', category: RC.BEVERAGE_SALES, amount: 900, vat: 45, ref: 'RC-4', refType: 'pos_receipt', date: '2027-01-06' },
        // Not folded: another document type, a later day, another sector.
        { sector: 'restaurant', category: RC.RENT, amount: 50000, ref: 'EXP-1', refType: 'expense', date: '2027-01-05' },
        ...receipt('RC-5', '2027-01-10', 7000),
        { sector: 'logistics', category: 'FREIGHT', amount: 9000, vat: 450, ref: 'INV-1', refType: 'pos_receipt', date: '2027-01-05' },
      ]);
      const before = fingerprint(entries());
      const untouched = entries().filter((e) => ['EXP-1', 'RC-5', 'INV-1'].includes(e.ref!));

      const result = compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-10' });

      expect(result).toEqual({ removed: 9, added: 7 });
      expect(entries()).toHaveLength(13 - 9 + 7);
      expect(fingerprint(entries())).toEqual(before);
      // What was not listed is the very same entry as before.
      for (const entry of untouched) expect(entries()).toContain(entry);

      expect(summaries().map((e) => [e.date, e.category, e.kind, e.dimension ?? null, e.amount, e.vat, e.summaryOf])).toEqual([
        ['2027-01-05', 'FOOD_SALES', 'revenue', 'BR1', 5000, 250, 2],
        ['2027-01-05', 'COGS', 'direct_cost', 'BR1', 1500, 0, 2],
        ['2027-01-05', 'FOOD_SALES', 'revenue', 'BR2', 1000, 50, 1],
        ['2027-01-05', 'COGS', 'direct_cost', 'BR2', 300, 0, 1],
        ['2027-01-06', 'FOOD_SALES', 'revenue', 'BR1', 4000, 200, 1],
        ['2027-01-06', 'COGS', 'direct_cost', 'BR1', 1200, 0, 1],
        ['2027-01-06', 'BEVERAGE_SALES', 'revenue', null, 900, 45, 1],
      ]);
      expect(summaries().at(-1)).not.toHaveProperty('dimension');
      const first = summaries()[0]!;
      expect(first).toMatchObject({
        sector: 'restaurant',
        refType: DAILY_SUMMARY_REF_TYPE,
        source: 'compaction',
        postedBy: 'system',
        memo_en: 'Daily summary of 2 postings',
        memo_ar: 'ملخص يومي لعدد 2 من القيود',
      });
      expect(first).not.toHaveProperty('ref');
      expect(first).not.toHaveProperty('reversalOf');
      expect(summaries()[2]!.memo_en).toBe('Daily summary of 1 posting');
      expect(summaries().every((e) => Number.isInteger(e.amount) && Number.isInteger(e.vat))).toBe(true);
      // Sequence numbers stay unique and rising.
      const seqs = entries().map((e) => e.seq);
      expect(new Set(seqs).size).toBe(seqs.length);
      expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    });

    it('writes ONE audit entry saying what was folded, and none when nothing was', () => {
      postLedgerMany([...receipt('RC-1', '2027-01-05', 3000), ...receipt('RC-2', '2027-01-05', 2000), ...receipt('RC-3', '2027-01-06', 1000)]);
      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt', 'pos_refund'], before: '2027-01-07' })).toEqual({ removed: 6, added: 4 });

      expect(audits()).toHaveLength(1);
      expect(audits()[0]).toMatchObject({
        action: 'post',
        entity: 'ledger',
        workspace: 'restaurant',
        summary_en: 'Folded 6 ledger postings dated before 2027-01-07 into 4 daily summaries; totals are unchanged',
        summary_ar: 'دمج عدد 6 من قيود الدفتر المؤرخة قبل 2027-01-07 في عدد 4 من الملخصات اليومية دون تغيير في الإجماليات',
        meta: { removed: 6, added: 4, updated: 0, before: '2027-01-07', refTypes: 'pos_receipt,pos_refund' },
      });

      // Nothing to fold: another sector, another type, an earlier date, and the same call again.
      const state = useLedger.getState();
      expect(compactLedger({ sector: 'logistics', refTypes: ['pos_receipt'], before: '2027-01-07' })).toEqual({ removed: 0, added: 0 });
      expect(compactLedger({ sector: 'restaurant', refTypes: ['grn'], before: '2027-01-07' })).toEqual({ removed: 0, added: 0 });
      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-05' })).toEqual({ removed: 0, added: 0 });
      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt', 'pos_refund'], before: '2027-01-07' })).toEqual({ removed: 0, added: 0 });
      expect(useLedger.getState()).toBe(state);
      expect(audits()).toHaveLength(1);
    });

    it('never folds summaries into each other, even when asked to', () => {
      postLedgerMany([...receipt('RC-1', '2027-01-05', 3000), ...receipt('RC-2', '2027-01-06', 2000)]);
      compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-10' });
      const after = entries();
      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt', DAILY_SUMMARY_REF_TYPE], before: '2027-01-31' })).toEqual({ removed: 0, added: 0 });
      expect(entries()).toBe(after);
      expect(summaries().map((e) => e.date)).toEqual(['2027-01-05', '2027-01-05', '2027-01-06', '2027-01-06']);
    });

    it('folds reversals with the postings they reverse, keeping a day that nets to zero on record', () => {
      postLedgerMany([...receipt('RC-1', '2026-12-31', 3000), ...receipt('RC-2', '2027-01-02', 2000)]);
      vi.setSystemTime(new Date('2026-12-31T15:00:00.000Z')); // voided the same evening
      expect(reverseLedgerByRef('RC-1')).toBe(2);
      vi.setSystemTime(new Date('2027-01-20T08:00:00.000Z'));
      const before = fingerprint(entries());

      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-03' })).toEqual({ removed: 6, added: 4 });
      expect(summaries().map((e) => [e.date, e.category, e.amount, e.vat, e.summaryOf])).toEqual([
        ['2026-12-31', 'FOOD_SALES', 0, 0, 2],
        ['2026-12-31', 'COGS', 0, 0, 2],
        ['2027-01-02', 'FOOD_SALES', 2000, 100, 1],
        ['2027-01-02', 'COGS', 600, 0, 1],
      ]);
      expect(fingerprint(entries())).toEqual(before);
      expect(ledgerFiscalYears(entries())).toEqual([2027, 2026]);
    });

    it('lets a refund after compaction be posted as mirror entries, and folds them into their own day later', () => {
      postLedgerMany(receipt('RC-1', '2027-01-05', 3000));
      compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-10' });

      // The receipt's own postings are gone: nothing to reverse, so the sector posts the mirror itself.
      expect(reverseLedgerByRef('RC-1')).toBe(0);
      postLedgerMany(receipt('RC-1', '2027-01-20', -3000));
      expect(profitAndLoss(entries(), { sector: 'restaurant' })).toMatchObject({ revenue: 0, directCost: 0, outputVat: 0 });

      const before = fingerprint(entries());
      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-21' })).toEqual({ removed: 2, added: 2 });
      expect(fingerprint(entries())).toEqual(before);
      expect(entries().map((e) => [e.date, e.category, e.amount])).toEqual([
        ['2027-01-05', 'FOOD_SALES', 3000],
        ['2027-01-05', 'COGS', 900],
        ['2027-01-20', 'FOOD_SALES', -3000],
        ['2027-01-20', 'COGS', -900],
      ]);
    });

    it('adds a late posting to the summary its day already has', () => {
      postLedgerMany([...receipt('RC-1', '2027-01-05', 3000), ...receipt('RC-2', '2027-01-05', 2000)]);
      compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-10' });
      const [food] = summaries();

      postLedgerMany(receipt('RC-9', '2027-01-05', 500)); // keyed in late for the same day
      const before = fingerprint(entries());
      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-10' })).toEqual({ removed: 2, added: 0 });

      expect(fingerprint(entries())).toEqual(before);
      expect(summaries().map((e) => [e.id, e.seq, e.category, e.amount, e.vat, e.summaryOf, e.memo_en])).toEqual([
        [food!.id, food!.seq, 'FOOD_SALES', 5500, 275, 3, 'Daily summary of 3 postings'],
        [expect.any(String), expect.any(Number), 'COGS', 1650, 0, 3, 'Daily summary of 3 postings'],
      ]);
      expect(audits().at(-1)!.meta).toMatchObject({ removed: 2, added: 0, updated: 2 });
    });

    it('keeps a reversal whose original stays, so the document cannot be reversed twice', () => {
      // A post-dated posting, reversed today: the reversal is older than the cut-off, the original is not.
      const original = postLedger({ sector: 'restaurant', category: RC.FOOD_SALES, amount: 4000, vat: 200, ref: 'RC-7', refType: 'pos_receipt', date: '2027-02-01' })!;
      const reversal = reverseLedgerEntry(original.id)!;
      expect(reversal.date).toBe('2027-01-20');

      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-01-25' })).toEqual({ removed: 0, added: 0 });
      expect(entries()).toEqual([original, reversal]);
      expect(reverseLedgerByRef('RC-7')).toBe(0);

      // Once both are older than the cut-off they go together.
      expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: '2027-02-02' })).toEqual({ removed: 2, added: 2 });
      expect(profitAndLoss(entries()).revenue).toBe(0);
    });

    it('leaves every total unchanged for random ledgers (property test)', () => {
      const REF_TYPES = ['pos_receipt', 'pos_refund', 'counter_sale', 'expense', 'grn'];
      const DIMENSIONS = [undefined, 'BR1', 'BR2', 'PRJ-7'];
      for (let seed = 1; seed <= 25; seed++) {
        const tools = seededTools(seed * 7919);
        useLedger.setState({ entries: [], seededKeys: [] }, true);
        useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [], archives: [] }, true);

        // 2026-12-10 … 2027-01-18: two fiscal years, three sectors, VAT on most lines, the odd credit note.
        const day = () => new Date(Date.UTC(2026, 11, 10 + tools.int(0, 39))).toISOString().slice(0, 10);
        const inputs: LedgerInput[] = Array.from({ length: tools.int(150, 400) }, () => {
          const sector = tools.pick(SECTOR_IDS);
          const amount = tools.int(1, 250_000) * (tools.chance(0.08) ? -1 : 1);
          const dimension = tools.pick(DIMENSIONS);
          return {
            sector,
            category: tools.pick(CATEGORIES[sector]),
            amount,
            vat: tools.chance(0.8) ? Math.round(amount * 0.05) : 0,
            date: day(),
            refType: tools.pick(REF_TYPES),
            ref: `DOC-${tools.int(1, 120)}`,
            ...(dimension !== undefined ? { dimension } : {}),
            ...(tools.chance(0.1) ? { source: 'seed' as const } : {}),
          };
        });
        postLedgerMany(inputs);
        // Some documents are voided on a later day.
        for (const entry of entries().filter(() => tools.chance(0.06))) {
          vi.setSystemTime(new Date(`${entry.date}T08:00:00.000Z`).getTime() + tools.int(0, 6) * 86_400_000);
          reverseLedgerEntry(entry.id);
        }
        vi.setSystemTime(new Date('2027-01-20T08:00:00.000Z'));

        const before = fingerprint(entries());
        const total = entries().length;
        let removed = 0;
        let added = 0;
        // Several passes: a first cut-off, then later ones, with different sectors and document types.
        for (let pass = 0; pass < 6; pass++) {
          const sector = tools.pick(SECTOR_IDS);
          const refTypes = REF_TYPES.filter(() => tools.chance(0.6));
          const cutoff = day();
          const snapshot = entries();
          const result = compactLedger({ sector, refTypes, before: cutoff });
          removed += result.removed;
          added += result.added;

          const now = entries();
          expect(fingerprint(now), `seed ${seed} pass ${pass}`).toEqual(before);
          expect(now.length).toBe(snapshot.length - result.removed + result.added);
          // Nothing of this sector with a listed type is left before the cut-off, except a reversal waiting for its original.
          const ids = new Set(now.map((e) => e.id));
          const left = now.filter((e) => e.sector === sector && e.source !== 'compaction' && refTypes.includes(e.refType!) && e.date < cutoff);
          expect(left.every((e) => e.reversalOf !== undefined && ids.has(e.reversalOf))).toBe(true);
          // Other sectors, other types and later days are untouched (the very same objects are still there).
          const kept = new Set(now);
          const untouched = snapshot.filter(
            (entry) => entry.source !== 'compaction' && (entry.sector !== sector || !refTypes.includes(entry.refType!) || entry.date >= cutoff),
          );
          expect(untouched.filter((entry) => !kept.has(entry))).toEqual([]);
          // One summary per day, category, kind and dimension, and the same call again changes nothing.
          const keys = now.filter((e) => e.source === 'compaction').map((e) => JSON.stringify([e.sector, e.date, e.category, e.kind, e.dimension ?? null]));
          expect(new Set(keys).size).toBe(keys.length);
          expect(compactLedger({ sector, refTypes, before: cutoff })).toEqual({ removed: 0, added: 0 });
          expect(entries()).toBe(now);
        }
        expect(entries().length).toBe(total - removed + added);
        expect(summaries().reduce((sum, e) => sum + e.summaryOf!, 0)).toBe(removed);
        expect(entries().every((e) => Number.isSafeInteger(e.amount) && Number.isSafeInteger(e.vat))).toBe(true);
      }
      // 25 ledgers × 6 passes: about a second on its own, several times that while the whole suite runs in parallel.
    }, 30_000);
  });
});
