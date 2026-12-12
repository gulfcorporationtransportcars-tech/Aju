import { beforeEach, describe, expect, it } from 'vitest';
import { audit, GENESIS_HASH, seedAuditOnce, useAudit, verifyAuditChain } from '../audit';
import {
  buildMonthlyBaseline,
  defineLedgerCategories,
  monthlyProfitAndLoss,
  postLedger,
  postLedgerMany,
  profitAndLoss,
  reverseLedgerByRef,
  seedLedgerOnce,
  totalsByCategory,
  useLedger,
} from '../ledger';
import { omr } from '../money';
import { currentFiscalYear, todayISO } from '../date';

const CAT = defineLedgerCategories('logistics', {
  FREIGHT: { kind: 'revenue', en: 'Freight revenue', ar: 'إيرادات الشحن' },
  FUEL: { kind: 'direct_cost', en: 'Fuel', ar: 'الوقود' },
  SALARIES: { kind: 'overhead', en: 'Salaries', ar: 'الرواتب' },
});

describe('group ledger', () => {
  beforeEach(() => useLedger.setState({ entries: [], seededKeys: [] }));

  it('builds a P&L from postings', () => {
    postLedgerMany([
      { sector: 'logistics', category: CAT.FREIGHT, amount: omr(1000), vat: omr(50), ref: 'INV-1' },
      { sector: 'logistics', category: CAT.FUEL, amount: omr(300), vat: omr(15) },
      { sector: 'logistics', category: CAT.SALARIES, amount: omr(200) },
    ]);
    const pnl = profitAndLoss(useLedger.getState().entries, { sector: 'logistics' });
    expect(pnl.revenue).toBe(omr(1000));
    expect(pnl.grossProfit).toBe(omr(700));
    expect(pnl.netProfit).toBe(omr(500));
    expect(pnl.netMarginPct).toBe(50);
    expect(pnl.netVatPayable).toBe(omr(35));
    expect(profitAndLoss(useLedger.getState().entries, { sector: 'restaurant' }).revenue).toBe(0);
    const cats = totalsByCategory(useLedger.getState().entries);
    expect(cats.map((c) => c.code)).toEqual(['FREIGHT', 'FUEL', 'SALARIES']);
    expect(cats[0]!.en).toBe('Freight revenue');
  });

  it('ignores zero postings and reverses by document reference', () => {
    expect(postLedger({ sector: 'logistics', category: CAT.FUEL, amount: 0 })).toBeNull();
    postLedger({ sector: 'logistics', category: CAT.FREIGHT, amount: omr(80), vat: omr(4), ref: 'INV-9' });
    expect(reverseLedgerByRef('INV-9')).toBe(1);
    expect(reverseLedgerByRef('INV-9')).toBe(0); // cannot reverse twice
    const pnl = profitAndLoss(useLedger.getState().entries);
    expect(pnl.revenue).toBe(0);
    expect(pnl.outputVat).toBe(0);
    expect(useLedger.getState().entries).toHaveLength(2); // append-only: original + mirror
  });

  it('seeds once and generates a monthly baseline before the current month', () => {
    const baseline = buildMonthlyBaseline({
      sector: 'logistics',
      lines: [
        { category: CAT.FREIGHT, monthly: omr(30000), vatable: true },
        { category: CAT.FUEL, monthly: omr(9000), vatable: true },
      ],
      monthsBack: 12,
    });
    expect(baseline).toHaveLength(24);
    expect(baseline.every((e) => e.date! < `${todayISO().slice(0, 7)}-01`)).toBe(true);
    seedLedgerOnce('test-baseline', baseline);
    seedLedgerOnce('test-baseline', baseline);
    expect(useLedger.getState().entries).toHaveLength(24);
    const months = monthlyProfitAndLoss(useLedger.getState().entries, currentFiscalYear() - 1, 'logistics');
    expect(months).toHaveLength(12);
  });
});

describe('audit trail', () => {
  beforeEach(() => useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] }));

  it('chains entries and detects tampering', () => {
    audit({ action: 'create', entity: 'trip', entityId: 'WB-1', summary: { en: 'Created', ar: 'إنشاء' } });
    audit({ action: 'approve', entity: 'trip', entityId: 'WB-1', summary: { en: 'Approved', ar: 'اعتماد' }, meta: { total: 5 } });
    audit({ action: 'void', entity: 'pos_order', summary: { en: 'Voided', ar: 'إلغاء' } });
    const { entries } = useAudit.getState();
    expect(entries.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(entries[1]!.prevHash).toBe(entries[0]!.hash);
    expect(verifyAuditChain().valid).toBe(true);

    const tampered = entries.map((e, i) => (i === 1 ? { ...e, summary_en: 'Edited later' } : e));
    expect(verifyAuditChain(tampered)).toMatchObject({ valid: false, brokenAtSeq: 2 });
    const deleted = [entries[0]!, entries[2]!];
    expect(verifyAuditChain(deleted).valid).toBe(false);
  });

  it('seeds historical entries once', () => {
    const events = [
      { action: 'create' as const, entity: 'x', summary: { en: 'b', ar: 'b' }, at: '2026-01-02T00:00:00.000Z' },
      { action: 'create' as const, entity: 'x', summary: { en: 'a', ar: 'a' }, at: '2026-01-01T00:00:00.000Z' },
    ];
    seedAuditOnce('k', events);
    seedAuditOnce('k', events);
    const { entries } = useAudit.getState();
    expect(entries).toHaveLength(2);
    expect(entries[0]!.summary_en).toBe('a');
    expect(verifyAuditChain().valid).toBe(true);
  });
});
