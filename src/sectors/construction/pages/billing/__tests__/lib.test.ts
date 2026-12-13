import { describe, expect, it } from 'vitest';
import { buildSeed, ipcHistory, isCertified, previewIpc, type Ipc, type IpcComputation } from '@/sectors/construction/data';
import {
  advanceOutstandingAfter,
  arabicMonths,
  csvAmount,
  formatPct,
  ipcContractSnapshot,
  ipcFlowStep,
  ipcIsStale,
  ipcRegisterRows,
  ipcStaleCauses,
  ipcVatChanged,
  ipcRegisterTotals,
  isBillable,
  isOpenIpc,
  matchesIpcFilter,
  monthsText,
  parseIpcListFilter,
  parseVariationFilter,
  retentionCapReached,
  retentionHeldAfter,
  signOf,
  sortVariations,
  variationTotals,
} from '../lib';

const data = buildSeed().data;
const sum = <T>(list: readonly T[], pick: (item: T) => number) => list.reduce((total, item) => total + pick(item), 0);
const villa = data.projects.find((project) => project.type === 'villa')!;
const wall = data.projects.find((project) => project.status === 'completed')!;

describe('certificates register', () => {
  const rows = ipcRegisterRows(data);

  it('lists every certificate once, newest first, with the figures of the data layer', () => {
    expect(rows).toHaveLength(data.ipcs.length);
    expect(new Set(rows.map((row) => row.ipc.id)).size).toBe(data.ipcs.length);
    for (let i = 1; i < rows.length; i += 1) expect(rows[i - 1]!.ipc.date >= rows[i]!.ipc.date).toBe(true);
    for (const row of rows) {
      const fromHistory = ipcHistory(data, row.project.id).find((entry) => entry.ipc.id === row.ipc.id)!;
      expect(row.balance).toBe(fromHistory.balance);
      expect(row.overdue).toBe(fromHistory.overdue);
      expect(row.project.id).toBe(row.ipc.projectId);
    }
  });

  it('narrows to one project', () => {
    const own = ipcRegisterRows(data, villa.id);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((row) => row.project.id === villa.id)).toBe(true);
    expect(ipcRegisterRows(data, 'nope')).toEqual([]);
  });

  it('adds up certified certificates only, so receivable less received is the balance', () => {
    const certified = data.ipcs.filter(isCertified);
    const totals = ipcRegisterTotals(rows);
    expect(totals.certifiedCount).toBe(certified.length);
    expect(totals.thisGross).toBe(sum(certified, (ipc) => ipc.thisGross));
    expect(totals.retention).toBe(sum(certified, (ipc) => ipc.retention));
    expect(totals.advanceRecovery).toBe(sum(certified, (ipc) => ipc.advanceRecovery));
    expect(totals.totalReceivable - totals.received).toBe(totals.balance);
    expect(totals.thisGross - totals.advanceRecovery - totals.retention).toBe(totals.netCertified);
    expect(totals.netCertified + totals.vat).toBe(totals.totalReceivable);
  });

  it('leaves a draft out of the totals and counts it as open', () => {
    const certifiedRow = rows.find((row) => isCertified(row.ipc))!;
    const draft: Ipc = { ...certifiedRow.ipc, id: 'draft', status: 'draft', paidAmount: 0, payments: [] };
    const totals = ipcRegisterTotals([certifiedRow, { ipc: draft, balance: 0, overdue: false }]);
    expect(totals.openCount).toBe(1);
    expect(totals.certifiedCount).toBe(1);
    expect(totals.thisGross).toBe(certifiedRow.ipc.thisGross);
  });

  it('totals the balance of overdue certificates separately', () => {
    const row = rows.find((entry) => entry.balance > 0)!;
    const totals = ipcRegisterTotals([{ ...row, overdue: true }]);
    expect(totals.overdue).toBe(row.balance);
    expect(totals.overdueCount).toBe(1);
  });

  it('filters by where a certificate stands', () => {
    const paid = rows.find((row) => row.ipc.status === 'paid')!;
    const unpaid = rows.find((row) => isCertified(row.ipc) && row.balance > 0)!;
    const draft = { ipc: { ...paid.ipc, status: 'draft' as const }, balance: 0 };
    expect(matchesIpcFilter(paid, 'paid')).toBe(true);
    expect(matchesIpcFilter(paid, 'unpaid')).toBe(false);
    expect(matchesIpcFilter(unpaid, 'unpaid')).toBe(true);
    expect(matchesIpcFilter(unpaid, 'open')).toBe(false);
    expect(matchesIpcFilter(draft, 'open')).toBe(true);
    expect(matchesIpcFilter(draft, 'unpaid')).toBe(false);
    expect([paid, unpaid, draft].every((row) => matchesIpcFilter(row, 'all'))).toBe(true);
  });
});

describe('certificate helpers', () => {
  it('maps a status to its step in the flow', () => {
    expect(ipcFlowStep('draft')).toBe('draft');
    expect(ipcFlowStep('submitted')).toBe('submitted');
    expect(ipcFlowStep('certified')).toBe('certified');
    expect(ipcFlowStep('partially_paid')).toBe('payment');
    expect(ipcFlowStep('paid')).toBe('payment');
    expect(isOpenIpc({ status: 'draft' })).toBe(true);
    expect(isOpenIpc({ status: 'submitted' })).toBe(true);
    expect(isOpenIpc({ status: 'certified' })).toBe(false);
  });

  it('knows which projects can be billed', () => {
    expect(isBillable({ status: 'active' })).toBe(true);
    expect(isBillable({ status: 'completed' })).toBe(true);
    expect(isBillable({ status: 'on_hold' })).toBe(true);
    expect(isBillable({ status: 'planning' })).toBe(false);
    expect(isBillable({ status: 'closed' })).toBe(false);
  });

  it('spots a certificate that recalculating would change', () => {
    const fresh = previewIpc(data, villa.id, 5)!;
    expect(ipcIsStale(fresh, fresh)).toBe(false);
    expect(ipcIsStale(fresh, undefined)).toBe(false);
    expect(ipcIsStale(fresh, { ...fresh, vatRatePct: 0, vat: 0 })).toBe(true);
    const moved: IpcComputation = {
      ...fresh,
      items: fresh.items.map((item, index) => (index === 0 ? { ...item, cumulativePct: item.cumulativePct === 100 ? 90 : 100 } : item)),
    };
    expect(ipcIsStale(fresh, moved)).toBe(true);
    expect(ipcIsStale(fresh, { ...fresh, items: fresh.items.slice(1) })).toBe(true);
  });

  it('tells a VAT-rate change apart from moved progress, variations or position (CN-B-05)', () => {
    const fresh = previewIpc(data, villa.id, 5)!;
    // VAT only: no work cause, but the rate differs from the one in force.
    const vatOnly = { ...fresh, vatRatePct: 7.5, vat: fresh.vat + 1, totalReceivable: fresh.totalReceivable + 1 };
    expect(ipcStaleCauses(vatOnly, fresh)).toEqual([]);
    expect(ipcVatChanged(vatOnly, 5)).toBe(true);
    expect(ipcVatChanged(fresh, 5)).toBe(false);
    expect(ipcVatChanged(fresh, 0)).toBe(true);
    // Progress moved on one BOQ item.
    const moved: IpcComputation = {
      ...fresh,
      items: fresh.items.map((item, index) => (index === 0 ? { ...item, cumulativePct: item.cumulativePct === 100 ? 90 : 100 } : item)),
    };
    expect(ipcStaleCauses(moved, fresh)).toEqual(['progress']);
    // An approved variation's completion changed.
    if (fresh.variations.length > 0) {
      const varied: IpcComputation = {
        ...fresh,
        variations: fresh.variations.map((variation, index) => (index === 0 ? { ...variation, completionPct: variation.completionPct === 100 ? 50 : 100 } : variation)),
      };
      expect(ipcStaleCauses(varied, fresh)).toEqual(['variations']);
    }
    // Same work, another advance / retention position.
    expect(ipcStaleCauses({ ...fresh, advanceRecovery: fresh.advanceRecovery + 1, netCertified: fresh.netCertified - 1 }, fresh)).toEqual(['position']);
    expect(ipcStaleCauses(fresh, fresh)).toEqual([]);
    expect(ipcStaleCauses(fresh, undefined)).toEqual([]);
  });

  it('derives the advance and retention positions after a certificate', () => {
    const capped = data.ipcs.find((ipc) => ipc.retentionCapped)!;
    expect(retentionHeldAfter(capped)).toBe(capped.retentionHeldBefore + capped.retention);
    expect(retentionHeldAfter(capped)).toBe(capped.retentionCap);
    expect(retentionCapReached(capped)).toBe(true);
    expect(advanceOutstandingAfter(capped)).toBe(capped.advanceOutstandingBefore - capped.advanceRecovery);
    const uncapped = data.ipcs.find((ipc) => ipc.projectId === wall.id)!;
    expect(retentionCapReached(uncapped)).toBe(false);
    expect(advanceOutstandingAfter({ advanceOutstandingBefore: 100, advanceRecovery: 250 })).toBe(0);
  });

  it('rebuilds the contract sum as it stood when a certificate was computed', () => {
    const withVariations = data.ipcs.find((ipc) => ipc.projectId === villa.id && ipc.variations.length > 0)!;
    const snapshot = ipcContractSnapshot(withVariations, villa);
    expect(snapshot.original).toBe(villa.contractValue);
    expect(snapshot.variations).toBe(sum(withVariations.variations, (variation) => variation.amount));
    expect(snapshot.revised).toBe(snapshot.original + snapshot.variations);
    const first = data.ipcs.find((ipc) => ipc.projectId === villa.id && ipc.seq === 1)!;
    expect(ipcContractSnapshot(first, villa)).toEqual({ original: villa.contractValue, variations: 0, revised: villa.contractValue });
  });
});

describe('variations', () => {
  it('totals approved and proposed variations separately and ignores rejected ones', () => {
    const totals = variationTotals(data.variations);
    const approved = data.variations.filter((vo) => vo.status === 'approved');
    const proposed = data.variations.filter((vo) => vo.status === 'proposed');
    expect(totals.approved).toBe(sum(approved, (vo) => vo.amount));
    expect(totals.approvedCount).toBe(approved.length);
    expect(totals.proposed).toBe(sum(proposed, (vo) => vo.amount));
    expect(totals.proposedCount).toBe(proposed.length);
    expect(variationTotals([{ status: 'rejected', amount: 5000 }])).toEqual({ approved: 0, proposed: 0, proposedCount: 0, approvedCount: 0 });
  });

  it('sorts newest first without touching the source list', () => {
    const before = data.variations.map((vo) => vo.id);
    const sorted = sortVariations(data.variations);
    for (let i = 1; i < sorted.length; i += 1) expect(sorted[i - 1]!.proposedDate >= sorted[i]!.proposedDate).toBe(true);
    expect(data.variations.map((vo) => vo.id)).toEqual(before);
  });
});

describe('address-bar and text helpers', () => {
  it('reads list filters and falls back to everything', () => {
    expect(parseIpcListFilter('open')).toBe('open');
    expect(parseIpcListFilter('unpaid')).toBe('unpaid');
    expect(parseIpcListFilter('paid')).toBe('paid');
    expect(parseIpcListFilter('draft')).toBe('all');
    expect(parseIpcListFilter(null)).toBe('all');
    expect(parseVariationFilter('proposed')).toBe('proposed');
    expect(parseVariationFilter('approved')).toBe('approved');
    expect(parseVariationFilter('rejected')).toBe('rejected');
    expect(parseVariationFilter('x')).toBe('all');
    expect(parseVariationFilter(null)).toBe('all');
  });

  it('formats signs, percentages, CSV amounts and month counts', () => {
    expect(signOf(2_850_000)).toBe('+');
    expect(signOf(-420_000)).toBe('−');
    expect(signOf(0)).toBe('');
    expect(formatPct(55.714)).toBe('⁦55.71%⁩');
    expect(formatPct(10)).toBe('⁦10%⁩');
    expect(csvAmount(9_141_553)).toBe('9141.553');
    expect(csvAmount(-420_000)).toBe('-420.000');
    expect(arabicMonths(1)).toBe('شهر واحد');
    expect(arabicMonths(2)).toBe('شهران');
    expect(arabicMonths(6)).toBe('6 أشهر');
    expect(arabicMonths(12)).toBe('12 شهراً');
    expect(arabicMonths(100)).toBe('100 شهر');
    expect(monthsText(1, 'en')).toBe('1 month');
    expect(monthsText(24, 'en')).toBe('24 months');
    expect(monthsText(12, 'ar')).toBe('12 شهراً');
  });
});
