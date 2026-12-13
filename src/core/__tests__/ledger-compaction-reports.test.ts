/**
 * Compaction against the reporting functions themselves: every period and
 * breakdown `profitAndLoss`, `totalsByCategory`, `monthlyProfitAndLoss` and
 * `ledgerFiscalYears` can be asked for gives the same answer before and
 * after — for a café month with voids, refunds, credit notes, VAT and
 * postings on the cut-off date itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GENESIS_HASH, useAudit, verifyAuditChain } from '../audit';
import {
  compactLedger,
  defineLedgerCategories,
  ledgerFiscalYears,
  monthlyProfitAndLoss,
  postLedgerMany,
  profitAndLoss,
  reverseLedgerByRef,
  totalsByCategory,
  useLedger,
  type LedgerEntry,
  type LedgerFilter,
  type LedgerInput,
  type LedgerKind,
} from '../ledger';
import { seededTools } from '../lib/ids';
import type { SectorId } from '../types';

const CAFE = defineLedgerCategories('restaurant', {
  FOOD_SALES: { kind: 'revenue', en: 'Food sales', ar: 'مبيعات الأطعمة' },
  BEVERAGE_SALES: { kind: 'revenue', en: 'Beverage sales', ar: 'مبيعات المشروبات' },
  FOOD_COST: { kind: 'direct_cost', en: 'Food cost', ar: 'تكلفة الأطعمة' },
  COMMISSION: { kind: 'overhead', en: 'Delivery commission', ar: 'عمولة التوصيل' },
});
defineLedgerCategories('logistics', { FREIGHT: { kind: 'revenue', en: 'Freight revenue', ar: 'إيرادات الشحن' } });

const entries = () => useLedger.getState().entries;
const day = (offset: number) => new Date(Date.UTC(2026, 11, 20 + offset)).toISOString().slice(0, 10);
const SECTORS: Array<SectorId | undefined> = [undefined, 'restaurant', 'logistics', 'construction'];
const KINDS: Array<LedgerKind | undefined> = [undefined, 'revenue', 'direct_cost', 'overhead'];

/** Every report the ledger module offers, for every sector, kind and date window that starts or ends on a day in use. */
function everyReport(list: readonly LedgerEntry[]): Record<string, unknown> {
  const days = Array.from(new Set(list.map((entry) => entry.date))).sort();
  const bounds: Array<string | undefined> = [undefined, ...days];
  const report: Record<string, unknown> = { fiscalYears: ledgerFiscalYears(list) };
  for (const sector of SECTORS) {
    for (const from of bounds) {
      for (const to of bounds) {
        if (from !== undefined && to !== undefined && from > to) continue;
        const filter: LedgerFilter = { ...(sector ? { sector } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) };
        report[`pnl ${sector ?? 'group'} ${from ?? '…'}–${to ?? '…'}`] = profitAndLoss(list, filter);
      }
    }
    for (const kind of KINDS) {
      // Totals per category (the number of postings behind a total is not a total).
      const filter: LedgerFilter = { ...(sector ? { sector } : {}), ...(kind ? { kind } : {}) };
      report[`categories ${sector ?? 'group'} ${kind ?? 'all'}`] = totalsByCategory(list, filter)
        .map(({ sector: s, code, kind: k, amount, vat }) => ({ s, code, k, amount, vat }))
        .sort((a, b) => `${a.s}${a.code}`.localeCompare(`${b.s}${b.code}`));
    }
    for (const fy of ledgerFiscalYears(list)) report[`monthly ${sector ?? 'group'} ${fy}`] = monthlyProfitAndLoss(list, fy, sector);
  }
  // Day by day, per sector, category, kind and branch.
  for (const date of days) {
    for (const cut of ['FOOD_SALES', 'BEVERAGE_SALES', 'FOOD_COST', 'COMMISSION']) {
      for (const branch of [undefined, 'BR1', 'BR2']) {
        const rows = list.filter((e) => e.sector === 'restaurant' && e.date === date && e.category === cut && e.dimension === branch);
        report[`day ${date} ${cut} ${branch ?? '-'}`] = [rows.reduce((n, e) => n + e.amount, 0), rows.reduce((n, e) => n + e.vat, 0)];
      }
    }
  }
  return report;
}

describe('compactLedger — every report before and after', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    useLedger.setState({ entries: [], seededKeys: [] }, true);
    useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [], archives: [] }, true);
  });
  afterEach(() => vi.useRealTimers());

  /** A café trading across a year end: receipts, same-day voids, refunds days later, credit notes, a freight invoice. */
  function trade(seed: number): { refunded: string[] } {
    const tools = seededTools(seed);
    const receipts: Array<{ ref: string; inputs: LedgerInput[]; day: number }> = [];
    for (let d = 0; d < 24; d++) {
      vi.setSystemTime(new Date(`${day(d)}T09:00:00.000Z`));
      for (let n = 0; n < tools.int(6, 14); n++) {
        const ref = `RC-${d}-${n}`;
        const branch = tools.pick(['BR1', 'BR2']);
        const food = tools.int(500, 9000);
        const drinks = tools.chance(0.6) ? tools.int(300, 2500) : 0;
        const inputs: LedgerInput[] = [
          { sector: 'restaurant', category: CAFE.FOOD_SALES, amount: food, vat: Math.round(food * 0.05), ref, refType: 'pos_receipt', dimension: branch },
          { sector: 'restaurant', category: CAFE.BEVERAGE_SALES, amount: drinks, vat: Math.round(drinks * 0.05), ref, refType: 'pos_receipt', dimension: branch },
          { sector: 'restaurant', category: CAFE.FOOD_COST, amount: Math.round((food + drinks) * 0.31), ref, refType: 'pos_receipt', dimension: branch },
          ...(tools.chance(0.2) ? [{ sector: 'restaurant' as const, category: CAFE.COMMISSION, amount: Math.round(food * 0.18), ref, refType: 'pos_receipt' }] : []),
        ];
        postLedgerMany(inputs);
        receipts.push({ ref, inputs, day: d });
        // A void at the till, the same day.
        if (tools.chance(0.07)) reverseLedgerByRef(ref);
      }
      // A credit note (negative posting) and something that is never compacted.
      if (tools.chance(0.4)) postLedgerMany([{ sector: 'restaurant', category: CAFE.FOOD_SALES, amount: -tools.int(100, 900), vat: -tools.int(5, 45), ref: `CN-${d}`, refType: 'pos_receipt', dimension: 'BR1' }]);
      if (d % 5 === 0) postLedgerMany([{ sector: 'logistics', category: 'FREIGHT', amount: 120_000, vat: 6000, ref: `INV-${d}`, refType: 'freight_invoice' }]);
      // Refunds of receipts from earlier days.
      for (const earlier of receipts.filter((r) => r.day < d && r.day >= d - 6)) if (tools.chance(0.03)) reverseLedgerByRef(earlier.ref);
    }
    return { refunded: receipts.map((r) => r.ref) };
  }

  it('gives the same answer to every report after compacting, on the cut-off day and around it', () => {
    for (const seed of [11, 20261213, 77]) {
      useLedger.setState({ entries: [], seededKeys: [] }, true);
      useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [], archives: [] }, true);
      trade(seed);
      vi.setSystemTime(new Date(`${day(25)}T09:00:00.000Z`));
      const before = everyReport(entries());
      const count = entries().length;

      // Cut-offs in the middle of the month, on the year end, on a day with postings, and after everything.
      let folded = 0;
      for (const cutoff of [day(7), day(12), day(13), day(20), day(30)]) {
        const onTheDay = entries().filter((e) => e.sector === 'restaurant' && e.date === cutoff && e.source !== 'compaction');
        const result = compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: cutoff });
        folded += result.removed;
        expect(everyReport(entries()), `seed ${seed}, cut-off ${cutoff}`).toEqual(before);
        // Postings dated on the cut-off day itself are not "earlier than" it: they stay as they are.
        for (const entry of onTheDay) expect(entries()).toContain(entry);
        // Run again: nothing changes, nothing is audited.
        const audited = useAudit.getState().entries.length;
        const again = entries();
        expect(compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: cutoff })).toEqual({ removed: 0, added: 0 });
        expect(entries()).toBe(again);
        expect(useAudit.getState().entries).toHaveLength(audited);
      }
      expect(folded).toBeGreaterThan(200);
      expect(entries().length).toBeLessThan(count - 100);
      // The freight invoices of another sector were never touched.
      expect(entries().filter((e) => e.sector === 'logistics')).toHaveLength(5);
      // Integer baisa throughout.
      expect(entries().every((e) => Number.isSafeInteger(e.amount) && Number.isSafeInteger(e.vat))).toBe(true);
    }
  });

  it('writes one audit entry per compaction that folded something, attributed to the sector, and keeps the chain intact', () => {
    trade(5);
    vi.setSystemTime(new Date(`${day(25)}T09:00:00.000Z`));
    const result = compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: day(10) });
    const written = useAudit.getState().entries;
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ action: 'post', entity: 'ledger', workspace: 'restaurant' });
    expect(written[0]!.meta).toMatchObject({ removed: result.removed, added: result.added, before: day(10), refTypes: 'pos_receipt' });
    expect(written[0]!.summary_en).toContain(`Folded ${result.removed} ledger postings`);
    expect(written[0]!.summary_en).toContain('totals are unchanged');
    expect(written[0]!.summary_ar).toContain(String(result.removed));
    // A second, later compaction is a second entry; a compaction of nothing is none.
    compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: day(15) });
    compactLedger({ sector: 'restaurant', refTypes: ['no_such_type'], before: day(30) });
    compactLedger({ sector: 'construction', refTypes: ['pos_receipt'], before: day(30) });
    expect(useAudit.getState().entries).toHaveLength(2);
    expect(verifyAuditChain()).toEqual({ valid: true, checked: 2 });
  });

  it('keeps a refund that comes after compaction right: mirror entries, then folded into their own day', () => {
    vi.setSystemTime(new Date(`${day(0)}T09:00:00.000Z`));
    const sale: LedgerInput[] = [
      { sector: 'restaurant', category: CAFE.FOOD_SALES, amount: 4000, vat: 200, ref: 'RC-1', refType: 'pos_receipt', dimension: 'BR1' },
      { sector: 'restaurant', category: CAFE.FOOD_COST, amount: 1200, ref: 'RC-1', refType: 'pos_receipt', dimension: 'BR1' },
    ];
    postLedgerMany(sale);
    vi.setSystemTime(new Date(`${day(5)}T09:00:00.000Z`));
    compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: day(3) });
    const before = everyReport(entries());

    // The receipt's own postings are gone, so the till posts mirror entries (what the café data layer does).
    expect(reverseLedgerByRef('RC-1')).toBe(0);
    postLedgerMany(sale.map((line) => ({ ...line, amount: -line.amount, vat: -(line.vat ?? 0) })));
    expect(profitAndLoss(entries(), { sector: 'restaurant' })).toMatchObject({ revenue: 0, directCost: 0, outputVat: 0, netProfit: 0 });
    expect(profitAndLoss(entries(), { sector: 'restaurant', to: day(4) })).toEqual((before as Record<string, unknown>)[`pnl restaurant …–${day(0)}`]);

    const afterRefund = everyReport(entries());
    vi.setSystemTime(new Date(`${day(9)}T09:00:00.000Z`));
    compactLedger({ sector: 'restaurant', refTypes: ['pos_receipt'], before: day(8) });
    expect(everyReport(entries())).toEqual(afterRefund);
    expect(entries().map((e) => [e.date, e.category, e.amount, e.vat, e.source])).toEqual([
      [day(0), 'FOOD_SALES', 4000, 200, 'compaction'],
      [day(0), 'FOOD_COST', 1200, 0, 'compaction'],
      [day(5), 'FOOD_SALES', -4000, -200, 'compaction'],
      [day(5), 'FOOD_COST', -1200, 0, 'compaction'],
    ]);
  });
});
