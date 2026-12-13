import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, addMonths, todayISO } from '@/core/date';
import { profitAndLoss } from '@/core/ledger';
import { omr } from '@/core/money';
import { useSettings } from '@/core/settings';
import {
  LEDGER,
  approveVariation,
  certifyIpc,
  discardIpcDraft,
  draftIpc,
  getConstruction,
  ipcHistory,
  previewIpc,
  projectSummary,
  proposeVariation,
  recalculateIpc,
  recordAdvanceReceived,
  recordIpcPayment,
  rejectVariation,
  releaseRetention,
  retentionLedger,
  retentionOverview,
  revisedContractValue,
  setBoqProgress,
  setProjectStatus,
  setVariationProgress,
  submitIpc,
  updateProject,
  type BoqItem,
  type Ipc,
  type Project,
} from '../index';
import { as, auditCount, errorOf, lastAudit, ledger, ledgerFor, ok, project, resetAll } from './helpers';

/**
 * Worked example (OMR). Contract 100,999.999 = A 60,000 + B 40,000 + C 999.999 (3 × 333.333).
 * Advance 10 % → 10,000 received, recovered at 25 % of each certificate. Retention 10 %, capped at 5 % of the
 * contract = 5,050.000. VAT 5 %.
 */
let p: Project;
let A: BoqItem;
let B: BoqItem;
let C: BoqItem;
beforeEach(() => {
  resetAll();
  const made = project([['A', 600, 100, 30000, 15000], ['B', 400, 100, 20000, 10000], ['C', 3, 333.333, 400, 300]], { contractValue: 100999999 });
  p = made.project;
  [A, B, C] = made.items as [BoqItem, BoqItem, BoqItem];
  as('qs');
  ok(recordAdvanceReceived(p.id, { amount: omr(10000), method: 'bank_transfer', reference: 'ADV-1' }));
});

const progress = (a: number, b: number, c: number) => {
  ok(setBoqProgress(A.id, a));
  ok(setBoqProgress(B.id, b));
  ok(setBoqProgress(C.id, c));
};
function certified(): Ipc {
  const draft = ok(draftIpc(p.id));
  ok(submitIpc(draft.id));
  return ok(certifyIpc(draft.id));
}

describe('interim payment certificates', () => {
  it('computes three certificates to the baisa, exhausting the advance and hitting the retention cap', () => {
    // IPC 1 — A 30 %, C 33 % (999.999 × 33 % = 329.99967 → 330.000)
    progress(30, 0, 33);
    const one = certified();
    expect(one.number).toBe(`IPC-${p.code.replace('PRJ-', '')}-01`);
    expect(one).toMatchObject({
      seq: 1, boqWorkDone: omr(18330), variationWorkDone: 0, grossCumulative: omr(18330), previousCertified: 0, thisGross: omr(18330),
      advanceReceived: omr(10000), advanceOutstandingBefore: omr(10000), advanceRecovery: omr(4582.5),
      retentionHeldBefore: 0, retentionCap: omr(5050), retention: omr(1833), retentionCapped: false,
      netCertified: omr(11914.5), vatRatePct: 5, vat: omr(916.5), totalReceivable: omr(12831), status: 'certified',
    });
    expect(one.items.map((i) => [i.code, i.previousValue, i.cumulativePct, i.cumulativeValue, i.thisValue])).toEqual([
      ['A', 0, 30, omr(18000), omr(18000)],
      ['B', 0, 0, 0, 0],
      ['C', 0, 33, omr(330), omr(330)],
    ]);

    // An approved variation of +5,000 is 40 % complete by the second certificate.
    const vo = ok(proposeVariation({ projectId: p.id, amount: omr(5000), description_en: 'Car shade', description_ar: 'مظلة سيارات' }));
    as('mgr');
    ok(approveVariation(vo.id));
    as('qs');
    ok(setVariationProgress(vo.id, 40));

    // IPC 2 — A 70 %, B 20 %, C 66 % (→ 659.999), VO 2,000 → cumulative 52,659.999
    progress(70, 20, 66);
    const two = certified();
    expect(two).toMatchObject({
      seq: 2, boqWorkDone: omr(50659.999), variationWorkDone: omr(2000), grossCumulative: omr(52659.999),
      previousCertified: omr(18330), thisGross: omr(34329.999),
      // 25 % would be 8,582.500 but only 5,417.500 of the advance is left.
      advanceRecoveredBefore: omr(4582.5), advanceOutstandingBefore: omr(5417.5), advanceRecovery: omr(5417.5),
      // 10 % would be 3,433.000 but the cap leaves room for 5,050 − 1,833 = 3,217.000.
      retentionHeldBefore: omr(1833), retention: omr(3217), retentionCapped: true,
      netCertified: omr(25695.499), vat: omr(1716.5), totalReceivable: omr(27411.999),
    });
    expect(two.items.find((i) => i.code === 'C')).toMatchObject({ previousPct: 33, previousValue: omr(330), cumulativeValue: 659999, thisValue: 329999 });
    expect(two.variations).toMatchObject([{ number: vo.number, amount: omr(5000), completionPct: 40, value: omr(2000) }]);

    // IPC 3 — A 100 %, B 33.33 % (→ 13,332.000), C 100 %, VO 100 % → cumulative 79,331.999
    ok(setVariationProgress(vo.id, 100));
    progress(100, 33.33, 100);
    const three = certified();
    expect(three).toMatchObject({
      seq: 3, grossCumulative: omr(79331.999), previousCertified: omr(52659.999), thisGross: omr(26672),
      advanceOutstandingBefore: 0, advanceRecovery: 0, retentionHeldBefore: omr(5050), retention: 0, retentionCapped: true,
      netCertified: omr(26672), vat: omr(1333.6), totalReceivable: omr(28005.6),
    });

    // Every figure is a whole number of baisa, and the certificates add up.
    for (const ipc of getConstruction().ipcs) {
      for (const key of ['thisGross', 'advanceRecovery', 'retention', 'netCertified', 'vat', 'totalReceivable'] as const) {
        expect(Number.isInteger(ipc[key])).toBe(true);
      }
      expect(ipc.netCertified).toBe(ipc.thisGross - ipc.advanceRecovery - ipc.retention);
      expect(ipc.totalReceivable).toBe(ipc.netCertified + ipc.vat);
    }
    const history = ipcHistory(getConstruction(), p.id);
    expect(history[2]).toMatchObject({ cumulativeGross: omr(79331.999), cumulativeAdvanceRecovered: omr(10000), cumulativeRetention: omr(5050) });
    expect(projectSummary(getConstruction(), p.id)).toMatchObject({
      revisedContractValue: omr(105999.999), certifiedToDate: omr(79331.999), uncertifiedWork: 0, advanceOutstanding: 0,
      retentionHeld: omr(5050), retentionBalance: omr(5050), invoicedToDate: omr(12831 + 27411.999 + 28005.6), receivedToDate: 0,
    });
  });

  it('posts contract revenue with the project code as dimension only when certified', () => {
    progress(30, 0, 33);
    const draft = ok(draftIpc(p.id, { periodEnd: addDays(todayISO(), -1) }));
    expect(draft.status).toBe('draft');
    expect(ledger()).toHaveLength(0);
    expect(errorOf(certifyIpc(draft.id))).toBe('invalid_status'); // must be submitted first
    expect(ok(submitIpc(draft.id)).status).toBe('submitted');
    expect(ledger()).toHaveLength(0);
    as('site');
    expect(errorOf(certifyIpc(draft.id))).toBe('forbidden');
    as('qs');
    const before = auditCount();
    const ipc = ok(certifyIpc(draft.id));
    expect(auditCount()).toBe(before + 1);
    expect(lastAudit()).toMatchObject({ action: 'post', entity: 'ipc', entityId: ipc.number, meta: { thisGross: omr(18330), retention: omr(1833) } });
    expect(ipc).toMatchObject({ status: 'certified', certifiedDate: todayISO(), certifiedBy: 'CN-2006', dueDate: addDays(todayISO(), 30) });
    expect(ledgerFor(ipc.number)).toMatchObject([{ category: LEDGER.CONTRACT_REVENUE, kind: 'revenue', amount: omr(18330), vat: omr(916.5), dimension: p.code, refType: 'ipc' }]);
    expect(errorOf(certifyIpc(draft.id))).toBe('invalid_status');
    expect(profitAndLoss(ledger(), { sector: 'construction' })).toMatchObject({ revenue: omr(18330), outputVat: omr(916.5) });
  });

  it('refuses a second open certificate, an empty one and out-of-order periods', () => {
    expect(errorOf(draftIpc(p.id))).toBe('nothing_to_certify');
    progress(30, 0, 0);
    expect(errorOf(draftIpc(p.id, { periodEnd: addDays(todayISO(), 1) }))).toBe('future_date');
    const draft = ok(draftIpc(p.id));
    expect(errorOf(draftIpc(p.id))).toBe('ipc_in_progress');
    ok(submitIpc(draft.id));
    expect(errorOf(draftIpc(p.id))).toBe('ipc_in_progress');
    expect(errorOf(discardIpcDraft(draft.id))).toBe('invalid_status');
    ok(certifyIpc(draft.id));
    expect(errorOf(draftIpc(p.id))).toBe('nothing_to_certify'); // no new work since
    progress(40, 0, 0);
    expect(errorOf(draftIpc(p.id, { periodEnd: addDays(todayISO(), -3) }))).toBe('invalid_date'); // before the last period
    const next = ok(draftIpc(p.id));
    expect(next).toMatchObject({ seq: 2, thisGross: omr(6000) });
    expect(ok(discardIpcDraft(next.id))).toBe(true);
    expect(getConstruction().ipcs).toHaveLength(1);
    as('site');
    expect(errorOf(draftIpc(p.id))).toBe('forbidden');
    // Contract terms are frozen after the first certificate.
    as('mgr');
    expect(errorOf(updateProject(p.id, { retentionPct: 5 }))).toBe('invalid_status');
    expect(ok(updateProject(p.id, { clientPhone: '+968 9911 2233' })).clientPhone).toBe('+968 9911 2233');
  });

  it('recalculates an open certificate from current progress and the VAT rate in force', () => {
    progress(30, 0, 33);
    const draft = ok(draftIpc(p.id));
    expect(previewIpc(getConstruction(), p.id, 5)).toMatchObject({ thisGross: omr(18330), totalReceivable: omr(12831) });
    progress(35, 0, 33);
    useSettings.setState({ vatRatePct: 10 });
    const recalculated = ok(recalculateIpc(draft.id));
    expect(recalculated).toMatchObject({ thisGross: omr(21330), advanceRecovery: omr(5332.5), retention: omr(2133), netCertified: omr(13864.5), vatRatePct: 10, vat: omr(2133), totalReceivable: omr(15997.5) });
    useSettings.setState({ vatEnabled: false });
    expect(ok(recalculateIpc(draft.id))).toMatchObject({ vatRatePct: 0, vat: 0, totalReceivable: omr(13864.5) });
    ok(submitIpc(draft.id));
    const ipc = ok(certifyIpc(draft.id));
    expect(ledgerFor(ipc.number)[0]).toMatchObject({ amount: omr(21330), vat: 0 });
    // Frozen once certified.
    expect(errorOf(recalculateIpc(draft.id))).toBe('invalid_status');
    ok(setBoqProgress(A.id, 90));
    expect(getConstruction().ipcs[0]!.thisGross).toBe(omr(21330));
  });

  it('never posts VAT at a rate that is no longer in force (CN-B-05)', () => {
    progress(30, 0, 33); // gross 18,330.000
    useSettings.setState({ vatEnabled: true, vatRatePct: 7.5 });
    const draft = ok(draftIpc(p.id));
    expect(draft).toMatchObject({ vatRatePct: 7.5, vat: omr(1374.75) });
    // VAT switched off after drafting: the draft cannot go to the client at the old rate…
    useSettings.setState({ vatEnabled: false });
    expect(errorOf(submitIpc(draft.id))).toBe('vat_rate_changed');
    expect(getConstruction().ipcs[0]!.status).toBe('draft');
    // …until it is recalculated at the rate in force.
    expect(ok(recalculateIpc(draft.id))).toMatchObject({ thisGross: omr(18330), vatRatePct: 0, vat: 0, totalReceivable: omr(11914.5) });
    ok(submitIpc(draft.id));
    // A rate change after submission is charged at certification (the tax point), on the submitted work.
    useSettings.setState({ vatEnabled: true, vatRatePct: 5 });
    const ipc = ok(certifyIpc(draft.id));
    expect(ipc).toMatchObject({ thisGross: omr(18330), netCertified: omr(11914.5), vatRatePct: 5, vat: omr(916.5), totalReceivable: omr(12831) });
    expect(ledgerFor(ipc.number)).toHaveLength(1);
    expect(ledgerFor(ipc.number)[0]).toMatchObject({ amount: omr(18330), vat: omr(916.5) });
    expect(lastAudit()?.summary_en).toContain('VAT at the rate in force on certification');
    // The receivable the client is asked for is the certified one.
    expect(ipcHistory(getConstruction(), p.id)[0]).toMatchObject({ balance: omr(12831) });
  });

  it('records client payments up to the amount receivable', () => {
    progress(30, 0, 33);
    const draft = ok(draftIpc(p.id));
    expect(errorOf(recordIpcPayment(draft.id, { amount: omr(100), method: 'bank_transfer' }))).toBe('invalid_status');
    ok(submitIpc(draft.id));
    const ipc = ok(certifyIpc(draft.id)); // 12,831.000
    expect(errorOf(recordIpcPayment(ipc.id, { amount: omr(12831.001), method: 'bank_transfer' }))).toBe('overpayment');
    expect(ok(recordIpcPayment(ipc.id, { amount: omr(5000), method: 'bank_transfer' }))).toMatchObject({ status: 'partially_paid', paidAmount: omr(5000) });
    expect(ipcHistory(getConstruction(), p.id, addDays(todayISO(), 31))[0]).toMatchObject({ balance: omr(7831), overdue: true });
    expect(ipcHistory(getConstruction(), p.id)[0]!.overdue).toBe(false);
    expect(errorOf(recordIpcPayment(ipc.id, { amount: omr(7831.001), method: 'cheque' }))).toBe('overpayment');
    expect(ok(recordIpcPayment(ipc.id, { amount: omr(7831), method: 'cheque' })).status).toBe('paid');
    expect(errorOf(recordIpcPayment(ipc.id, { amount: 1, method: 'cash' }))).toBe('invalid_status');
    expect(projectSummary(getConstruction(), p.id)).toMatchObject({ receivedToDate: omr(12831), outstanding: 0 });
    expect(ledger()).toHaveLength(1); // receipts are not revenue
  });

  it('limits the advance to the contract entitlement', () => {
    // 10 % of 100,999.999 = 10,100.000; 10,000 already received.
    expect(errorOf(recordAdvanceReceived(p.id, { amount: omr(100.001), method: 'bank_transfer' }))).toBe('advance_exceeds_contract');
    expect(ok(recordAdvanceReceived(p.id, { amount: omr(100), method: 'bank_transfer' })).advanceReceived).toBe(omr(10100));
    as('site');
    expect(errorOf(recordAdvanceReceived(p.id, { amount: 1, method: 'cash' }))).toBe('forbidden');
  });
});

describe('variation orders', () => {
  it('change the revised contract value only once the manager approves', () => {
    const add = ok(proposeVariation({ projectId: p.id, amount: omr(2850), description_en: 'Pergola', description_ar: 'برجولة' }));
    const omit = ok(proposeVariation({ projectId: p.id, amount: -omr(420), description_en: 'Omit ceiling', description_ar: 'إلغاء السقف' }));
    const other = ok(proposeVariation({ projectId: p.id, amount: omr(780), description_en: 'Lighting', description_ar: 'إنارة' }));
    expect(add.number).toMatch(/^VO-\d{4}-00001$/);
    expect(revisedContractValue(getConstruction(), p)).toBe(p.contractValue);
    expect(errorOf(approveVariation(add.id))).toBe('forbidden');
    expect(errorOf(setVariationProgress(add.id, 50))).toBe('invalid_status');
    expect(errorOf(proposeVariation({ projectId: p.id, amount: 0, description_en: 'x', description_ar: 'س' }))).toBe('invalid_amount');
    as('mgr');
    ok(approveVariation(add.id));
    ok(approveVariation(omit.id));
    expect(errorOf(rejectVariation(other.id, ''))).toBe('reason_required');
    expect(ok(rejectVariation(other.id, 'Client declined')).status).toBe('rejected');
    expect(errorOf(approveVariation(other.id))).toBe('invalid_status');
    expect(revisedContractValue(getConstruction(), p)).toBe(p.contractValue + omr(2430));
    expect(projectSummary(getConstruction(), p.id)).toMatchObject({ approvedVariations: omr(2430), pendingVariations: 0 });

    // An omission bills as negative work done.
    as('qs');
    ok(setVariationProgress(omit.id, 100));
    ok(setBoqProgress(A.id, 10));
    expect(ok(draftIpc(p.id))).toMatchObject({ boqWorkDone: omr(6000), variationWorkDone: -omr(420), thisGross: omr(5580) });
  });
});

describe('retention release', () => {
  it('releases half at practical completion and the rest when the DLP has ended', () => {
    progress(100, 100, 100);
    const ipc = certified(); // retention 10 % of 100,999.999 = 10,100.000 → capped at 5,050.000
    expect(ipc.retention).toBe(omr(5050));
    expect(errorOf(releaseRetention(p.id, 'practical_completion'))).toBe('practical_completion_not_reached');
    expect(errorOf(releaseRetention(p.id, 'dlp_end'))).toBe('practical_completion_not_reached');
    expect(retentionLedger(getConstruction(), p.id)).toMatchObject({
      held: omr(5050), released: 0, balance: omr(5050), capAmount: omr(5050), capReached: true,
      schedule: [{ kind: 'practical_completion', status: 'pending', amount: omr(2525) }, { kind: 'dlp_end', status: 'pending', amount: omr(2525) }],
    });

    as('mgr');
    const completion = addMonths(todayISO(), -13);
    ok(setProjectStatus(p.id, 'completed', { practicalCompletionDate: completion }));
    expect(errorOf(setProjectStatus(p.id, 'closed'))).toBe('retention_outstanding');
    as('site');
    expect(errorOf(releaseRetention(p.id, 'practical_completion'))).toBe('forbidden');
    as('qs');
    expect(retentionLedger(getConstruction(), p.id)!.schedule.map((s) => s.status)).toEqual(['due', 'due']);
    const first = ok(releaseRetention(p.id, 'practical_completion', { reference: 'TT-1' }));
    expect(first).toMatchObject({ kind: 'practical_completion', amount: omr(2525), date: todayISO() });
    expect(errorOf(releaseRetention(p.id, 'practical_completion'))).toBe('already_released');
    const second = ok(releaseRetention(p.id, 'dlp_end'));
    expect(second.amount).toBe(omr(2525));
    expect(errorOf(releaseRetention(p.id, 'dlp_end'))).toBe('already_released');
    const ledgerView = retentionLedger(getConstruction(), p.id)!;
    expect(ledgerView).toMatchObject({ held: omr(5050), released: omr(5050), balance: 0, dlpEndDate: addMonths(completion, 12) });
    expect(ledgerView.nextRelease).toBeUndefined();
    expect(retentionOverview(getConstruction()).totals).toEqual({ held: omr(5050), released: omr(5050), balance: 0 });
    as('mgr');
    expect(ok(setProjectStatus(p.id, 'closed')).status).toBe('closed');
    // Retention is cash, not revenue: only the certificate posted.
    expect(ledger()).toHaveLength(1);
  });

  it('waits for the end of the defects liability period for the second half', () => {
    progress(50, 0, 0);
    certified(); // gross 30,000 → retention 3,000
    as('mgr');
    ok(setProjectStatus(p.id, 'completed', { practicalCompletionDate: addDays(todayISO(), -30) }));
    as('qs');
    expect(errorOf(releaseRetention(p.id, 'dlp_end'))).toBe('dlp_not_ended');
    expect(ok(releaseRetention(p.id, 'practical_completion')).amount).toBe(omr(1500));
    expect(errorOf(releaseRetention(p.id, 'dlp_end'))).toBe('dlp_not_ended');
    const view = retentionLedger(getConstruction(), p.id)!;
    expect(view.schedule).toMatchObject([
      { kind: 'practical_completion', status: 'released', amount: omr(1500) },
      { kind: 'dlp_end', status: 'scheduled', amount: omr(1500), dueDate: addMonths(addDays(todayISO(), -30), 12) },
    ]);
    expect(view.nextRelease).toMatchObject({ kind: 'dlp_end', amount: omr(1500) });
    expect(view.balance).toBe(omr(1500));
    // A later certificate adds to what the final release pays out.
    ok(setBoqProgress(A.id, 60));
    certified(); // +6,000 gross → +600 retention
    expect(retentionLedger(getConstruction(), p.id)).toMatchObject({ held: omr(3600), balance: omr(2100), nextRelease: { amount: omr(2100) } });
  });

  it('releases everything at DLP end when the first release was never taken', () => {
    progress(50, 0, 0);
    certified();
    as('mgr');
    ok(setProjectStatus(p.id, 'completed', { practicalCompletionDate: addMonths(todayISO(), -12) }));
    as('qs');
    expect(ok(releaseRetention(p.id, 'dlp_end')).amount).toBe(omr(3000));
    expect(errorOf(releaseRetention(p.id, 'practical_completion'))).toBe('already_released');
  });
});
