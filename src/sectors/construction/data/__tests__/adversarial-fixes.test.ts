/**
 * Adversarial review, part 2 — the defects the review found (each test failed before its fix), the preview
 * selectors added for the screens, and selector boundaries checked against hand-built data.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, todayISO } from '@/core/date';
import { seededTools } from '@/core/lib/ids';
import { omr } from '@/core/money';
import { useSettings } from '@/core/settings';
import type { Result } from '@/core/types';
import * as api from '../index';
import {
  LEDGER,
  emptyConstructionData,
  getConstruction,
  type BoqItem,
  type ConstructionData,
  type EquipmentAllocation,
  type ProjectCost,
  type SalesInvoice,
  type SalesLineInput,
  type SupplierBill,
  type Unit,
} from '../index';
import { as, auditCount, errorOf, fixture, lastAudit, ledger, ledgerFor, ok, project, resetAll, sku, type Fixture } from './helpers';

let f: Fixture;
beforeEach(() => {
  resetAll();
  f = fixture();
});
afterEach(() => {
  vi.useRealTimers();
  useSettings.setState({ vatEnabled: true, vatRatePct: 5 });
});

const today = () => todayISO();
const data = (): ConstructionData => getConstruction();
const boq = (id: string): BoqItem => data().boqItems.find((b) => b.id === id)!;
const VAT5 = { vatEnabled: true, ratePct: 5 };
const fingerprint = () => JSON.stringify({ data: data(), ledger: ledger().length, audit: auditCount() });

/* -------------------------------------------------------------------------- */
/*  J. Defects found by the review                                            */
/* -------------------------------------------------------------------------- */

describe('J1. a back-dated or amended site report never takes BOQ progress backwards', () => {
  const report = (projectId: string, itemId: string, date: string, pct: number) =>
    api.addSiteLog({ projectId, date, weather: 'clear', progress_en: 'Work continued', progress_ar: 'استمرار الأعمال', manpower: [], progressUpdates: [{ boqItemId: itemId, progressPct: pct }] });

  it('keeps the newer figure when an older report is entered late', () => {
    const made = project([['P1', 1, 10000, 3000, 2000]]);
    const item = made.items[0]!;
    as('qs');
    ok(api.setBoqProgress(item.id, 80));
    expect(boq(item.id).progressAsOf).toBe(today());
    as('site');
    // Yesterday's forgotten report says 30 %: it is filed, but the surveyed 80 % stands.
    const late = ok(report(made.project.id, item.id, addDays(today(), -1), 30));
    expect(late.progressUpdates).toEqual([{ boqItemId: item.id, progressPct: 30 }]);
    expect(boq(item.id)).toMatchObject({ progressPct: 80, progressAsOf: today() });
    expect(lastAudit().meta).toMatchObject({ progressApplied: 0, progressSuperseded: 1 });
    // The certificate is drafted from 80 %, not 30 %.
    as('qs');
    expect(ok(api.draftIpc(made.project.id)).thisGross).toBe(8000000);
    // Today's report is the latest word and does apply.
    as('site');
    ok(report(made.project.id, item.id, today(), 85));
    expect(boq(item.id)).toMatchObject({ progressPct: 85, progressAsOf: today() });
  });

  it('applies reports in date order whatever order they are typed in', () => {
    const made = project([['P1', 1, 10000, 3000, 2000]]);
    const item = made.items[0]!;
    as('site');
    ok(report(made.project.id, item.id, addDays(today(), -2), 40));
    expect(boq(item.id)).toMatchObject({ progressPct: 40, progressAsOf: addDays(today(), -2) });
    ok(report(made.project.id, item.id, addDays(today(), -4), 20)); // older: ignored
    expect(boq(item.id).progressPct).toBe(40);
    ok(report(made.project.id, item.id, addDays(today(), -1), 55)); // newer: applied
    expect(boq(item.id)).toMatchObject({ progressPct: 55, progressAsOf: addDays(today(), -1) });
    // The trend still shows all three readings in date order.
    expect(api.progressTrend(data(), made.project.id).map((p) => p.progressPct)).toEqual([20, 40, 55, 55]);
  });

  it('amending an old report corrects progress only while that report is still the latest reading', () => {
    const made = project([['P1', 1, 10000, 3000, 2000], ['P2', 1, 5000, 1000, 1000]]);
    const [p1, p2] = made.items as [BoqItem, BoqItem];
    as('site');
    const old = ok(report(made.project.id, p1.id, addDays(today(), -3), 25));
    // Still the latest reading of P1: a correction applies.
    ok(api.updateSiteLog(old.id, { progressUpdates: [{ boqItemId: p1.id, progressPct: 28 }] }));
    expect(boq(p1.id)).toMatchObject({ progressPct: 28, progressAsOf: addDays(today(), -3) });
    ok(report(made.project.id, p1.id, addDays(today(), -1), 60));
    // Now superseded for P1 — but the same amendment may still add a first reading for P2.
    ok(api.updateSiteLog(old.id, { progressUpdates: [{ boqItemId: p1.id, progressPct: 10 }, { boqItemId: p2.id, progressPct: 15 }] }));
    expect(boq(p1.id).progressPct).toBe(60);
    expect(boq(p2.id)).toMatchObject({ progressPct: 15, progressAsOf: addDays(today(), -3) });
  });
});

describe('J2. equipment allocation dates', () => {
  let machineId = '';
  let projectId = '';
  let itemId = '';
  beforeEach(() => {
    const made = project([['E1', 1, 10000, 3000, 2000]], { startDate: addDays(today(), -20) });
    projectId = made.project.id;
    itemId = made.items[0]!.id;
    as('mgr');
    machineId = ok(api.addEquipment({ code: 'EQ-D', name_en: 'Mixer', name_ar: 'خلاطة', type: 'mixer', ownership: 'owned', dailyRate: omr(18.5) })).id;
  });
  const machine = () => data().equipment.find((e) => e.id === machineId)!;

  it('cannot charge a machine to a project before the project started', () => {
    const before = fingerprint();
    expect(errorOf(api.allocateEquipment({ equipmentId: machineId, projectId, from: addDays(today(), -21) }))).toBe('invalid_date');
    as('site');
    expect(errorOf(api.requestEquipment({ equipmentId: machineId, projectId, from: addDays(today(), -400) }))).toBe('invalid_date');
    expect(fingerprint()).toBe(before);
    as('mgr');
    // The project's first day itself is fine: 21 chargeable days to today.
    const allocation = ok(api.allocateEquipment({ equipmentId: machineId, projectId, from: addDays(today(), -20) }));
    expect(api.allocationCostToDate(allocation)).toBe(21 * 18500);
  });

  it('a direct allocation cannot start in the future (the machine would be locked and unreleasable)', () => {
    const before = fingerprint();
    expect(errorOf(api.allocateEquipment({ equipmentId: machineId, projectId, from: addDays(today(), 1) }))).toBe('future_date');
    expect(fingerprint()).toBe(before);
    expect(machine().status).toBe('available');
  });

  it('a request approved for a later day reserves the machine and can still be released before it starts, at no cost', () => {
    as('site');
    const request = ok(api.requestEquipment({ equipmentId: machineId, projectId, boqItemId: itemId, from: addDays(today(), 3), plannedTo: addDays(today(), 8) }));
    as('mgr');
    const approved = ok(api.approveEquipmentRequest(request.id));
    expect(approved).toMatchObject({ status: 'active', from: addDays(today(), 3) });
    expect(machine().status).toBe('allocated');
    expect(api.allocationCostToDate(approved)).toBe(0);
    const costs = data().projectCosts.length;
    const postings = ledger().length;
    as('site');
    const released = ok(api.releaseEquipment(request.id));
    expect(released).toMatchObject({ status: 'released', cost: 0, to: today() });
    expect(machine().status).toBe('available');
    expect(data().projectCosts).toHaveLength(costs);
    expect(ledger()).toHaveLength(postings);
    // Reports treat it as zero days on site.
    expect(api.equipmentAllocationRows(data(), { projectId }).find((r) => r.allocation.id === request.id)).toMatchObject({ days: 0, costToDate: 0 });
    expect(api.equipmentUtilisation(data()).find((r) => r.equipment.id === machineId)).toMatchObject({ daysAllocated: 0, value: 0 });
  });

  it('once on site, the last day cannot precede the first, and the job-cost text shows the rate with three decimals', () => {
    const allocation = ok(api.allocateEquipment({ equipmentId: machineId, projectId, boqItemId: itemId, from: addDays(today(), -4) }));
    as('site');
    expect(errorOf(api.releaseEquipment(allocation.id, { date: addDays(today(), -5) }))).toBe('invalid_date');
    expect(errorOf(api.releaseEquipment(allocation.id, { date: addDays(today(), 1) }))).toBe('future_date');
    const released = ok(api.releaseEquipment(allocation.id, { date: addDays(today(), -2) }));
    expect(released.cost).toBe(3 * 18500);
    const row = data().projectCosts.find((c) => c.ref === allocation.number)!;
    expect(row).toMatchObject({ amount: 55500, type: 'equipment', boqItemId: itemId, date: addDays(today(), -2) });
    expect(row.description_en).toBe('Mixer — 3 days × 18.500');
    expect(row.description_ar).toContain('18.500');
    expect(row.description_ar).toContain('3 أيام');
    expect(ledgerFor(allocation.number)[0]).toMatchObject({ category: LEDGER.EQUIPMENT, amount: 55500, date: addDays(today(), -2) });
  });

  it('a back-dated allocation cannot overlap an earlier stay of the same machine (no day is charged twice)', () => {
    const first = ok(api.allocateEquipment({ equipmentId: machineId, projectId, from: addDays(today(), -10) }));
    ok(api.releaseEquipment(first.id, { date: addDays(today(), -4) })); // on site −10 … −4
    const before = fingerprint();
    expect(errorOf(api.allocateEquipment({ equipmentId: machineId, projectId, from: addDays(today(), -6) }))).toBe('equipment_unavailable');
    expect(errorOf(api.allocateEquipment({ equipmentId: machineId, projectId, from: addDays(today(), -12) }))).toBe('equipment_unavailable');
    as('site');
    const request = ok(api.requestEquipment({ equipmentId: machineId, projectId, from: addDays(today(), -7) }));
    as('mgr');
    const pending = fingerprint();
    expect(errorOf(api.approveEquipmentRequest(request.id))).toBe('equipment_unavailable');
    expect(fingerprint()).toBe(pending);
    expect(before).not.toBe(pending);
    // Handing the machine over on the day it left the other site is fine.
    const second = ok(api.allocateEquipment({ equipmentId: machineId, projectId, from: addDays(today(), -4) }));
    expect(api.allocationCostToDate(second)).toBe(5 * 18500);
  });
});

describe('J3. smaller defects', () => {
  it('an omission can never take the revised contract value below zero', () => {
    const made = project([['V1', 1, 10000, 3000, 2000]], { contractValue: omr(10000) });
    as('qs');
    const before = fingerprint();
    expect(errorOf(api.proposeVariation({ projectId: made.project.id, amount: -omr(10000) - 1, description_en: 'Omit everything', description_ar: 'حذف كل شيء' }))).toBe('variation_exceeds_contract');
    expect(fingerprint()).toBe(before);
    // Two omissions that each fit, but not together: the second approval is refused.
    const a = ok(api.proposeVariation({ projectId: made.project.id, amount: -omr(6000), description_en: 'Omit A', description_ar: 'حذف أ' }));
    const b = ok(api.proposeVariation({ projectId: made.project.id, amount: -omr(6000), description_en: 'Omit B', description_ar: 'حذف ب' }));
    as('mgr');
    ok(api.approveVariation(a.id));
    const pending = fingerprint();
    expect(errorOf(api.approveVariation(b.id))).toBe('variation_exceeds_contract');
    expect(fingerprint()).toBe(pending);
    expect(api.revisedContractValue(data(), made.project)).toBe(omr(4000));
    expect(api.errorMessage('variation_exceeds_contract').ar).toMatch(/[؀-ۿ]/);
    // Exactly down to zero is allowed.
    as('qs');
    const c = ok(api.proposeVariation({ projectId: made.project.id, amount: -omr(4000), description_en: 'Omit C', description_ar: 'حذف ج' }));
    as('mgr');
    ok(api.approveVariation(c.id));
    expect(api.revisedContractValue(data(), made.project)).toBe(0);
  });

  it('a submitted certificate can be withdrawn, so a mistaken submission never blocks the project', () => {
    const made = project([['W1', 1, 10000, 3000, 2000]]);
    as('qs');
    ok(api.setBoqProgress(made.items[0]!.id, 40));
    const draft = ok(api.draftIpc(made.project.id));
    expect(errorOf(api.withdrawIpc(draft.id))).toBe('invalid_status'); // still a draft
    ok(api.submitIpc(draft.id));
    // The surveyed progress is corrected downwards below what was submitted: nothing left to recalculate to …
    ok(api.setBoqProgress(made.items[0]!.id, 0));
    expect(errorOf(api.recalculateIpc(draft.id))).toBe('nothing_to_certify');
    expect(errorOf(api.discardIpcDraft(draft.id))).toBe('invalid_status');
    expect(errorOf(api.draftIpc(made.project.id))).toBe('ipc_in_progress');
    as('site');
    expect(errorOf(api.withdrawIpc(draft.id))).toBe('forbidden');
    // … so it is withdrawn and discarded, and the project can be billed again later.
    as('qs');
    const audits = auditCount();
    const withdrawn = ok(api.withdrawIpc(draft.id));
    expect(withdrawn).toMatchObject({ status: 'draft', number: draft.number });
    expect(withdrawn.submittedAt).toBeUndefined();
    expect(auditCount()).toBe(audits + 1);
    expect(ledger()).toHaveLength(0);
    ok(api.discardIpcDraft(draft.id));
    ok(api.setBoqProgress(made.items[0]!.id, 25));
    expect(ok(api.draftIpc(made.project.id))).toMatchObject({ seq: 1, thisGross: 2500000 });
  });

  it('a discontinued SKU cannot be put on a purchase order (as it cannot be sold or requisitioned)', () => {
    as('mgr');
    ok(api.updateSku(f.sand.id, { active: false }));
    as('proc');
    const before = fingerprint();
    const line = { skuId: f.sand.id, unit: 'm3' as const, qty: 5 };
    expect(errorOf(api.createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: today(), lines: [line] }))).toBe('sku_inactive');
    const draft = ok(api.createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: today(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 5 }] }));
    const drafted = fingerprint();
    expect(errorOf(api.updatePurchaseOrder(draft.id, { lines: [line] }))).toBe('sku_inactive');
    expect(fingerprint()).toBe(drafted);
    expect(before).not.toBe(drafted);
    as('sales');
    expect(errorOf(api.counterSale({ lines: [line], payment: { method: 'cash' } }))).toBe('sku_inactive');
    expect(api.previewPurchase(data(), { supplierId: f.supplier.id, lines: [line] }, VAT5).lineError).toBe('sku_inactive');
  });

  it('impossible calendar dates are refused instead of being stored', () => {
    as('sales');
    const lines = [{ skuId: f.cement.id, unit: 'bag' as const, qty: 1 }];
    const year = Number(today().slice(0, 4)) + 1;
    for (const bad of [`${year}-02-30`, `${year}-04-31`, `${year}-13-01`, `${year}-00-10`, `${year}-06-00`, `${year}/06/10`, `${year}-6-1`, '', 'tomorrow']) {
      expect(errorOf(api.createQuotation({ customerId: f.cashCustomer.id, validUntil: bad, lines })), bad).toBe('invalid_date');
    }
    expect(ok(api.createQuotation({ customerId: f.cashCustomer.id, validUntil: `${year}-02-28`, lines })).validUntil).toBe(`${year}-02-28`);
    as('proc');
    expect(errorOf(api.createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: `${year}-11-31`, lines }))).toBe('invalid_date');
    as('mgr');
    expect(errorOf(api.createProject({ ...project([['D1', 1, 1, 0, 0]]).project, status: 'active', startDate: '2026-02-29', handoverDate: '2030-01-01' }))).toBe('invalid_date');
  });

  it('voiding a paid cash invoice records the refund; the receipts stay on file', () => {
    as('sales');
    const sale = ok(api.counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }], payment: { method: 'card', reference: 'POS-77' } }));
    expect(sale.refundedAmount).toBeUndefined();
    as('mgr');
    const voided = ok(api.voidInvoice(sale.id, 'Card charged twice'));
    // 10 × 1.450 = 14.500 + 5 % = 15.225
    expect(voided).toMatchObject({ status: 'void', paidAmount: 0, refundedAmount: 15225 });
    expect(voided.payments).toHaveLength(1);
    expect(lastAudit().meta).toMatchObject({ refunded: 15225, stockReturned: true });
    expect(api.invoiceBalance(voided)).toBe(0);
    // An unpaid credit invoice has nothing to refund.
    as('sales');
    const so = ok(api.createSalesOrder({ customerId: f.creditCustomer.id, lpoNumber: 'L', lines: [{ skuId: f.cement.id, unit: 'bag', qty: 5 }] }));
    ok(api.createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 5 }], { vehiclePlate: 'A', driverName: 'B', receiverName: 'C' }));
    const invoice = ok(api.createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    as('mgr');
    expect(ok(api.voidInvoice(invoice.id, 'Wrong LPO')).refundedAmount).toBeUndefined();
  });
});

/* -------------------------------------------------------------------------- */
/*  K. Previews agree with the actions, to the baisa                          */
/* -------------------------------------------------------------------------- */

describe('K. previews are what the action then stores', () => {
  it('previewSale: tier prices per unit, discounts, VAT, stock cover and the credit position', () => {
    setCost();
    const input = {
      customerId: f.creditCustomer.id,
      lines: [
        { skuId: f.cement.id, unit: 'ton' as const, qty: 2.5, discountPct: 4 },
        { skuId: f.exempt.id, unit: 'pcs' as const, qty: 3 },
        { skuId: f.sand.id, unit: 'trip' as const, qty: 3 },
        { skuId: f.sand.id, unit: 'm3' as const, qty: 45, unitPrice: 3900 },
      ],
    };
    const preview = api.previewSale(data(), input, VAT5);
    // cement wholesale ton = 1.380 × 20 = 27.600; 2.5 t = 69.000 − 4 % (2.760) = 66.240
    // exempt 3 × 9.000 = 27.000; sand 3 trips × (4.000 × 20 = 80.000) = 240.000; 45 m³ × 3.900 = 175.500
    expect(preview.tier).toBe('wholesale');
    expect(preview.lines.map((l) => [l.listPrice, l.line?.unitPrice, l.line?.baseQty, l.line?.amount])).toEqual([
      [27600, 27600, 50, 66240], [9000, 9000, 3, 27000], [80000, 80000, 60, 240000], [4000, 3900, 45, 175500],
    ]);
    // taxable 66.240 + 240.000 + 175.500 = 481.740; VAT 24.087; total 532.827
    expect(preview.totals).toMatchObject({ taxable: 481740, exempt: 27000, vat: 24087, total: 532827 });
    // Sand: 60 + 45 = 105 m³ wanted, 100 on hand → short by 5 on both sand lines.
    expect(preview.lines.map((l) => [l.onHand, l.onHandInUnit, l.shortBy])).toEqual([[1000, 50, 0], [50, 50, 0], [100, 5, 5], [100, 100, 5]]);
    expect(preview).toMatchObject({ inStock: false, stockError: 'insufficient_stock:AGG-SND-W' });
    expect(preview.lineError).toBeUndefined();
    expect(preview.credit).toMatchObject({ limit: 5000000, used: 0, orderTotal: 532827, wouldBe: 532827, wouldExceed: false, available: 5000000 });

    // The order stores exactly the preview; the counter sale refuses for exactly the stock error shown.
    as('sales');
    const order = ok(api.createSalesOrder({ ...input, lpoNumber: 'LPO-P' }));
    expect(order.totals).toEqual(preview.totals);
    expect(order.lines.map(({ id: _id, deliveredQty: _d, invoicedQty: _i, ...line }) => line)).toEqual(preview.lines.map((l) => l.line));
    expect(errorOf(api.counterSale({ ...input, payment: { method: 'cash' } }))).toBe(preview.stockError);
    // With the order on the books the same basket shows the credit already used.
    expect(api.previewSale(data(), input, VAT5).credit).toMatchObject({ used: 532827, wouldBe: 1065654, wouldExceed: false });
    // A walk-in preview uses retail prices and has no credit position.
    const walkIn = api.previewSale(data(), { lines: [{ skuId: f.cement.id, unit: 'bag', qty: 2 }] }, { vatEnabled: false, ratePct: 0 });
    expect(walkIn).toMatchObject({ tier: 'retail', inStock: true });
    expect(walkIn.customer?.walkIn).toBe(true);
    expect(walkIn.credit).toBeUndefined();
    expect(walkIn.totals).toMatchObject({ taxable: 2900, vat: 0, total: 2900, ratePct: 0 });
    expect(api.previewSale(data(), { lines: [] }, VAT5).lineError).toBe('invalid_lines');
    // The customer problems the actions refuse are flagged too.
    expect(api.previewSale(data(), { customerId: 'nobody', lines: input.lines }, VAT5)).toMatchObject({ customerError: 'not_found', tier: 'retail' });
    as('mgr');
    ok(api.updateCustomer(f.cashCustomer.id, { active: false }));
    expect(api.previewSale(data(), { customerId: f.cashCustomer.id, lines: input.lines }, VAT5).customerError).toBe('customer_inactive');
    expect(errorOf(api.createQuotation({ customerId: f.cashCustomer.id, validUntil: today(), lines: input.lines }))).toBe('customer_inactive');
    expect(preview.customerError).toBeUndefined();
  });

  it('previewSale and the sales actions never disagree, whatever is typed', () => {
    setCost();
    as('mgr');
    const r = seededTools(8811);
    const skus = [f.cement, f.rebar, f.sand, f.exempt];
    ok(api.updateSku(f.exempt.id, { active: r.chance(0.5) }));
    const units: Unit[] = ['bag', 'ton', 'pallet', 'bar', 'm3', 'trip', 'pcs'];
    let agreed = 0;
    for (let i = 0; i < 500; i++) {
      if (i % 25 === 0) useSettings.getState().setVat({ vatEnabled: r.chance(0.8), vatRatePct: r.pick([5, 7.5, 3.33]) });
      const lines: SalesLineInput[] = Array.from({ length: r.int(0, 3) }, () => {
        const picked = r.pick(skus);
        return {
          skuId: r.chance(0.95) ? picked.id : 'missing',
          unit: r.chance(0.85) ? r.pick(api.unitsOf(picked)).unit : r.pick(units),
          qty: r.pick([0, 1, 2.5, 0.3333, 17, 400, -1, 0.00004, 3, 12.75]),
          ...(r.chance(0.3) ? { discountPct: r.pick([0, 5, 12.5, 100, 101]) } : {}),
          ...(r.chance(0.2) ? { unitPrice: r.pick([0, 999, 1.5, 123456]) } : {}),
        };
      });
      const customerId = r.pick([f.creditCustomer.id, f.cashCustomer.id, undefined]);
      const vat = api.previewSale(data(), { ...(customerId ? { customerId } : {}), lines }, { vatEnabled: useSettings.getState().vatEnabled, ratePct: useSettings.getState().vatEnabled ? useSettings.getState().vatRatePct : 0 });
      const expected = vat.lineError ?? vat.stockError;
      const sale = api.counterSale({ ...(customerId ? { customerId } : {}), lines, payment: { method: 'cash' } });
      if (expected) expect(errorOf(sale), JSON.stringify(lines)).toBe(expected);
      else {
        const invoice = ok(sale);
        expect(invoice.totals).toEqual(vat.totals);
        expect(invoice.lines.map((l) => l.amount)).toEqual(vat.lines.map((l) => l.line!.amount));
        agreed += 1;
      }
      // Orders ignore stock; a credit account additionally answers to its limit.
      const orderPreview = api.previewSale(data(), { customerId: customerId ?? f.cashCustomer.id, lines }, { vatEnabled: useSettings.getState().vatEnabled, ratePct: useSettings.getState().vatEnabled ? useSettings.getState().vatRatePct : 0 });
      const order = api.createSalesOrder({ customerId: customerId ?? f.cashCustomer.id, lines });
      const refusal = orderPreview.lineError ?? (orderPreview.credit?.wouldExceed ? 'credit_limit_exceeded' : undefined);
      if (refusal) expect(errorOf(order)).toBe(refusal);
      else expect(ok(order).totals).toEqual(orderPreview.totals);
      // Keep the shelves stocked so both outcomes keep occurring.
      if (i % 40 === 39) for (const s of skus) ok(api.adjustStock(s.id, 500, 'found'));
    }
    expect(agreed).toBeGreaterThan(30);
  });

  it('previewOrderInvoice is the invoice createInvoiceFromOrder then issues', () => {
    as('sales');
    const order = ok(api.createSalesOrder({ customerId: f.creditCustomer.id, lpoNumber: 'L', lines: [{ skuId: f.cement.id, unit: 'pallet', qty: 3, discountPct: 2 }, { skuId: f.exempt.id, unit: 'pcs', qty: 6 }] }));
    const [cementLine, exemptLine] = order.lines as [typeof order.lines[number], typeof order.lines[number]];
    const dispatch = { vehiclePlate: 'A', driverName: 'B', receiverName: 'C' };
    expect(api.previewOrderInvoice(data(), order.id, VAT5)).toMatchObject({ nothingToInvoice: true, lines: [], creditAllowed: true });
    const dc1 = ok(api.createDeliveryChallan(order.id, [{ lineId: cementLine.id, qty: 1 }, { lineId: exemptLine.id, qty: 2 }], dispatch));
    ok(api.createDeliveryChallan(order.id, [{ lineId: cementLine.id, qty: 2 }], dispatch));
    useSettings.getState().setVat({ vatRatePct: 7.5 });
    const vat = { vatEnabled: true, ratePct: 7.5 };
    const all = api.previewOrderInvoice(data(), order.id, vat)!;
    // cement 3 pallets × 55.200 = 165.600 − 2 % (3.312) = 162.288; exempt 2 × 9.000 = 18.000; VAT 7.5 % = 12.1716 → 12.172
    expect(all.totals).toMatchObject({ taxable: 162288, exempt: 18000, vat: 12172, total: 192460 });
    expect(all.cogs).toBe(120 * 1270 + 2 * 7000);
    expect(all.challans).toHaveLength(2);
    const firstOnly = api.previewOrderInvoice(data(), order.id, vat, [dc1.id])!;
    // 1 pallet = 55.200 − 2 % (1.104) = 54.096
    expect(firstOnly.totals).toMatchObject({ taxable: 54096, exempt: 18000 });
    const invoice = ok(api.createInvoiceFromOrder(order.id, { paymentType: 'credit', challanIds: [dc1.id] }));
    expect(invoice.totals).toEqual(firstOnly.totals);
    expect(invoice.cogs).toBe(firstOnly.cogs);
    expect(invoice.lines.map(({ id: _id, ...line }) => line)).toEqual(firstOnly.lines);
    const rest = api.previewOrderInvoice(data(), order.id, vat)!;
    expect(rest.challans).toHaveLength(1);
    expect(ok(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' })).totals).toEqual(rest.totals);
    expect(api.previewOrderInvoice(data(), order.id, vat)!.nothingToInvoice).toBe(true);
    expect(api.previewOrderInvoice(data(), 'missing', vat)).toBeUndefined();
  });

  it('previewPurchase, previewRequisition and previewSubcontractCertificate', () => {
    as('proc');
    ok(api.setSupplierPrice({ supplierId: f.supplier.id, skuId: f.rebar.id, unitCost: 2350 }));
    const input = { supplierId: f.supplier.id, lines: [{ skuId: f.rebar.id, unit: 'ton' as const, qty: 1.2 }, { skuId: f.cement.id, unit: 'pallet' as const, qty: 4 }, { skuId: f.sand.id, unit: 'trip' as const, qty: 2, unitCost: 61000 }] };
    const po = api.previewPurchase(data(), input, VAT5);
    // rebar: list 2.350 × 93.75 = 220.3125 → 220.313 per ton × 1.2 = 264.3756 → 264.376
    // cement: no list price → average cost 1.270 × 40 = 50.800 per pallet × 4 = 203.200; sand 2 × 61.000 = 122.000
    expect(po.lines.map((l) => [l.listedUnitCost, l.line?.unitCost, l.line?.amount])).toEqual([[2350, 220313, 264376], [undefined, 50800, 203200], [undefined, 61000, 122000]]);
    expect(po).toMatchObject({ subtotal: 589576, vat: 29479, total: 619055 }); // 5 % of 589.576 = 29.4788 → 29.479
    const created = ok(api.createPurchaseOrder({ ...input, expectedDate: today() }));
    expect([created.subtotal, created.vat, created.total]).toEqual([po.subtotal, po.vat, po.total]);
    expect(created.lines.map(({ id: _id, receivedQty: _r, ...line }) => line)).toEqual(po.lines.map((l) => l.line));
    // A supplier that does not charge VAT, and VAT switched off.
    expect(api.previewPurchase(data(), { ...input, supplierId: f.smallSupplier.id }, VAT5).vat).toBe(0);
    expect(api.previewPurchase(data(), input, { vatEnabled: false, ratePct: 0 }).vat).toBe(0);
    expect(api.previewPurchase(data(), { supplierId: f.supplier.id, lines: [{ skuId: f.sand.id, unit: 'bag', qty: 1 }] }, VAT5).lineError).toBe('invalid_unit');

    const made = project([['R1', 1, 5000, 100, 50]]);
    const item = made.items[0]!;
    const lines = [{ skuId: f.cement.id, qty: 2, unit: 'ton' as const }, { skuId: f.sand.id, qty: 70 }, { skuId: f.sand.id, qty: 2, unit: 'trip' as const }];
    const mr = api.previewRequisition(data(), { boqItemId: item.id, lines });
    // 40 bags × 1.270 = 50.800; sand 70 × 3.200 = 224.000 and 40 × 3.200 = 128.000 → 402.800; sand 110 wanted, 100 on hand.
    expect(mr.lines.map((l) => [l.qty, l.estimatedCost, l.shortBy])).toEqual([[40, 50800, 0], [70, 224000, 10], [40, 128000, 10]]);
    expect(mr).toMatchObject({ estimatedCost: 402800, inStock: false });
    expect(mr.budget).toMatchObject({ materialBudget: 100000, materialActual: 0, remaining: 100000, remainingAfter: -302800 });
    as('site');
    const raised = ok(api.createRequisition({ projectId: made.project.id, boqItemId: item.id, neededBy: today(), lines }));
    expect(raised.lines.map((l) => [l.skuCode, l.qty])).toEqual([['CEM-OPC-50', 40], ['AGG-SND-W', 110]]);
    expect(api.requisitionEstimate(data(), raised).estimatedCost).toBe(mr.estimatedCost);
    expect(api.previewRequisition(data(), { lines: [{ skuId: f.cement.id, qty: 1, unit: 'm3' }] }).lineError).toBe('invalid_unit');

    as('qs');
    const sub = ok(api.addSubcontractor({ name_en: 'Sub', name_ar: 'مقاول', trade_en: 'T', trade_ar: 'ت', phone: '9', vatRegistered: true }));
    const swo = ok(api.createSubcontractOrder({ projectId: made.project.id, subcontractorId: sub.id, value: 3333333, retentionPct: 7.5, scope_en: 'S', scope_ar: 'ن' }));
    const cert = api.previewSubcontractCertificate(data(), swo.id, 1111111, 5)!;
    expect(cert).toMatchObject({ gross: 1111111, retention: 83333, net: 1027778, vat: 55556, payable: 1083334, certifiedBefore: 0, remaining: 3333333, exceedsOrderValue: false });
    const issued = ok(api.certifySubcontractPayment(swo.id, { grossAmount: 1111111, reference: 'A1' }));
    expect([issued.retention, issued.net, issued.vat, issued.payable]).toEqual([cert.retention, cert.net, cert.vat, cert.payable]);
    expect(api.previewSubcontractCertificate(data(), swo.id, 2222223, 5)).toMatchObject({ certifiedBefore: 1111111, remaining: 2222222, exceedsOrderValue: true });
    expect(api.previewSubcontractCertificate(data(), swo.id, 2222222, 0)).toMatchObject({ exceedsOrderValue: false, vat: 0, payable: 2055555 });
    expect(api.previewSubcontractCertificate(data(), 'missing', 1, 5)).toBeUndefined();
  });
});

/** Give the zero-rated fixture SKU a wholesale tier check target (prices as in the fixture). */
function setCost(): void {
  expect(sku(f.exempt.id)).toMatchObject({ wholesalePrice: 9000, retailPrice: 10000, vatable: false });
}

/* -------------------------------------------------------------------------- */
/*  I. Selector boundaries on hand-built data                                 */
/* -------------------------------------------------------------------------- */

describe('I. selector boundaries', () => {
  const T = '2026-06-15';

  it('aging buckets turn over on exactly day 1, 31, 61 and 91 past due', () => {
    const d = emptyConstructionData();
    d.customers.push({ ...d.customers[0]!, id: 'c1', name_en: 'A', walkIn: false, type: 'credit', creditLimit: 10 }, { ...d.customers[0]!, id: 'c2', name_en: 'B', walkIn: false });
    const invoice = (n: number, customerId: string, daysLate: number, total: number, paid = 0, status?: SalesInvoice['status']): SalesInvoice => ({
      id: `i${n}`, number: `SINV-T-${n}`, kind: 'order', date: addDays(T, -daysLate - 30), issuedAt: `${addDays(T, -daysLate - 30)}T08:00:00.000Z`,
      customerId, challanIds: [], lines: [], totals: { subtotal: total, discount: 0, taxable: total, exempt: 0, vat: 0, total, ratePct: 0 }, cogs: 0,
      paymentType: 'credit', dueDate: addDays(T, -daysLate), payments: [], paidAmount: paid, status: status ?? (paid ? 'partially_paid' : 'unpaid'), createdBy: 'CN-2002',
    });
    d.invoices.push(
      invoice(1, 'c1', -5, 1000), // due in 5 days
      invoice(2, 'c1', 0, 2000), // due today: still current
      invoice(3, 'c1', 1, 4000),
      invoice(4, 'c1', 30, 8000),
      invoice(5, 'c1', 31, 16000),
      invoice(6, 'c1', 60, 32000),
      invoice(7, 'c2', 61, 64000),
      invoice(8, 'c2', 90, 128000),
      invoice(9, 'c2', 91, 256000, 6000), // part paid: only the balance ages
      invoice(10, 'c2', 400, 512000, 0, 'void'), // void: owes nothing
      invoice(11, 'c2', 50, 700, 700, 'paid'),
    );
    const aging = api.receivablesAging(d, T);
    expect(aging.totals).toEqual({ current: 3000, d1_30: 12000, d31_60: 48000, d61_90: 192000, d90plus: 250000, total: 505000, overdue: 502000 });
    expect(aging.rows.map((r) => [r.customer.id, r.total, r.overdue, r.oldestDueDate, r.invoices.length])).toEqual([
      ['c2', 442000, 442000, addDays(T, -91), 3],
      ['c1', 63000, 60000, addDays(T, -60), 6],
    ]);
    expect(api.customerBalance(d, 'c1')).toBe(63000);
    expect(api.customerRows(d, T).find((r) => r.customer.id === 'c2')).toMatchObject({ outstanding: 442000, overdue: 442000 });
    expect(api.invoiceDisplayStatus(d.invoices[1]!, T)).toBe('unpaid');
    expect(api.invoiceDisplayStatus(d.invoices[2]!, T)).toBe('overdue');
    expect(api.invoiceDisplayStatus(d.invoices[9]!, T)).toBe('void');

    d.suppliers.push({ id: 's1', name_en: 'S', name_ar: 'م', address_en: '', address_ar: '', phone: '1', vatRegistered: true, paymentTermsDays: 30, categories: [], leadTimeDays: 1, active: true, createdAt: `${T}T00:00:00.000Z` });
    const bill = (n: number, daysLate: number, total: number, paid = 0): SupplierBill => ({
      id: `b${n}`, number: `BILL-T-${n}`, supplierId: 's1', grnId: `g${n}`, purchaseOrderId: `p${n}`, supplierInvoiceNo: `X${n}`, date: addDays(T, -daysLate - 30),
      dueDate: addDays(T, -daysLate), net: total, vat: 0, total, payments: [], paidAmount: paid, status: paid >= total ? 'paid' : paid ? 'partially_paid' : 'unpaid',
    });
    d.supplierBills.push(bill(1, 0, 10), bill(2, 1, 20), bill(3, 30, 40), bill(4, 31, 80), bill(5, 60, 160), bill(6, 61, 320), bill(7, 90, 640), bill(8, 91, 1280, 280), bill(9, 200, 5000, 5000));
    expect(api.payablesAging(d, T).totals).toEqual({ current: 10, d1_30: 60, d31_60: 240, d61_90: 960, d90plus: 1000, total: 2270, overdue: 2260 });
    expect(api.supplierBalance(d, 's1')).toBe(2270);
  });

  it('budget alerts: over budget from the first baisa, ahead of progress only beyond 10 points', () => {
    const made = project([['B1', 1, 2000, 600, 400], ['B2', 1, 2000, 600, 400], ['B3', 1, 2000, 600, 400], ['B4', 1, 2000, 0, 0]]);
    as('qs');
    for (const item of made.items.slice(0, 3)) ok(api.setBoqProgress(item.id, 50));
    const expense = (itemId: string, amount: number) => ok(api.recordProjectExpense(made.project.id, { boqItemId: itemId, type: 'material', amount, reference: 'X', description_en: 'Cost', description_ar: 'تكلفة' }));
    // Budget 1,000.000 each at 50 % progress.
    expense(made.items[0]!.id, 600000); // 60 % used — exactly 10 points ahead: no alert
    expense(made.items[1]!.id, 600001); // a baisa more: ahead of progress
    expense(made.items[2]!.id, 1000000); // 100 % used: not over budget yet
    const rows = () => api.boqBudgetVsActual(data(), made.project.id).rows;
    expect(rows().map((r) => r.alert)).toEqual([null, 'ahead_of_progress', 'ahead_of_progress', null]);
    expect(rows()[0]).toMatchObject({ budgetTotal: 1000000, plannedMargin: 1000000, usedPct: 60, aheadPts: 10, variance: 400000, workDone: 1000000 });
    // The same boundary where binary floating point would say 55.00000000000001 − 45 > 10.
    const other = project([['F1', 1, 2000, 600, 400]]);
    ok(api.setBoqProgress(other.items[0]!.id, 45));
    ok(api.recordProjectExpense(other.project.id, { boqItemId: other.items[0]!.id, type: 'labor', amount: 550000, reference: 'X', description_en: 'Cost', description_ar: 'تكلفة' }));
    expect(api.boqBudgetVsActual(data(), other.project.id).rows[0]).toMatchObject({ usedPct: 55, aheadPts: 10, alert: null });
    expect(api.projectSummary(data(), other.project.id)).toMatchObject({ progressPct: 45, costUsedPct: 55, alertCount: 0 });
    expect(api.weightedProgress(data(), other.project.id)).toBe(45);
    expense(made.items[2]!.id, 1); // one baisa over
    expense(made.items[3]!.id, 1); // any cost against a zero budget is over budget
    expect(rows().map((r) => r.alert)).toEqual([null, 'ahead_of_progress', 'over_budget', 'over_budget']);
    const alerts = api.budgetAlerts(data());
    expect(alerts.map((a) => [a.level, a.kind, a.item?.code, a.variance])).toEqual([
      ['item', 'over_budget', 'B3', -1], ['item', 'over_budget', 'B4', -1],
      ['item', 'ahead_of_progress', 'B2', 399999], ['project', 'ahead_of_progress', undefined, 799997],
    ]);
    // Project level: budget 3,000.000, actual 2,200.003 (73.3 %) against 37.5 % progress.
    const summary = api.projectSummary(data(), made.project.id)!;
    expect(summary).toMatchObject({ costUsedPct: (2200003 * 100) / 3000000, progressPct: 37.5, alertCount: 4 });
    expect(summary.variance).toMatchObject({ material: 1800000 - 2200003, labor: 1200000, total: 799997 });
    expect(api.divisionDashboard(data()).budgetAlertCount).toBe(4);
  });

  it('credit limit: an order that lands exactly on the limit passes, one baisa more does not', () => {
    // The manager prices these lines far below list (approving the discount by being signed in), but the credit
    // limit still takes an explicit override.
    as('mgr');
    const priced = (unitPrice: number) => ({ customerId: f.creditCustomer.id, lpoNumber: 'L', lines: [{ skuId: f.exempt.id, unit: 'pcs' as const, qty: 1, unitPrice }] });
    ok(api.createSalesOrder(priced(4999999)));
    expect(api.customerCreditStatus(data(), f.creditCustomer.id, 1)).toMatchObject({ used: 4999999, available: 1, wouldBe: 5000000, wouldExceed: false, exceededBy: 0, overLimit: false });
    expect(api.customerCreditStatus(data(), f.creditCustomer.id, 2)).toMatchObject({ wouldExceed: true, exceededBy: 1 });
    expect(errorOf(api.createSalesOrder(priced(2)))).toBe('credit_limit_exceeded');
    const last = ok(api.createSalesOrder(priced(1)));
    expect(last.creditOverride).toBeUndefined();
    expect(api.customerCreditStatus(data(), f.creditCustomer.id)).toMatchObject({ used: 5000000, available: 0, usagePct: 100, overLimit: false });
    expect(errorOf(api.createSalesOrder(priced(1)))).toBe('credit_limit_exceeded');
    // Delivering and invoicing moves the exposure from "open orders" to "receivables" without changing it …
    ok(api.createDeliveryChallan(last.id, [{ lineId: last.lines[0]!.id, qty: 1 }], { vehiclePlate: 'A', driverName: 'B', receiverName: 'C' }));
    const invoice = ok(api.createInvoiceFromOrder(last.id, { paymentType: 'credit' }));
    expect(api.customerCreditStatus(data(), f.creditCustomer.id)).toMatchObject({ receivables: 1, openOrders: 4999999, used: 5000000 });
    // … and a payment frees exactly what was paid.
    ok(api.recordCustomerPayment(invoice.id, { amount: 1, method: 'cash' }));
    ok(api.createSalesOrder(priced(1)));
    expect(errorOf(api.createSalesOrder(priced(1)))).toBe('credit_limit_exceeded');
  });

  it('low stock starts strictly below the minimum; valuation is Σ round(stock × average cost)', () => {
    as('store');
    ok(api.adjustStock(f.cement.id, -600, 'count_correction')); // 400 = minimum → not low
    expect(api.lowStockSkus(data()).map((r) => r.sku.code)).toEqual([]);
    ok(api.adjustStock(f.cement.id, -0.5, 'damaged')); // 399.5 < 400
    ok(api.adjustStock(f.exempt.id, -50, 'lost')); // nothing left
    const low = api.lowStockSkus(data());
    expect(low.map((r) => [r.sku.code, r.status, r.shortfall, r.suggestedOrderQty])).toEqual([['EXM-01', 'out', 5, 20], ['CEM-OPC-50', 'low', 0.5, 800]]);
    // 399.5 × 1.270 = 507.365; 500 × 2.300 = 1,150.000; 100 × 3.200 = 320.000; 0
    expect(api.stockValuation(data())).toMatchObject({ total: 507365 + 1150000 + 320000, skuCount: 3, lowStockCount: 2 });
    expect(api.stockValuation(data()).byCategory.map((c) => [c.category, c.value])).toEqual([['steel', 1150000], ['cement', 507365], ['aggregates', 320000], ['hardware', 0]]);
    expect(api.stockStatus(sku(f.cement.id))).toBe('low');
    expect(api.stockStatus(sku(f.exempt.id))).toBe('out');
    expect(api.stockStatus(sku(f.rebar.id))).toBe('ok');
  });

  it('equipment utilisation counts only the days inside the window, first and last day included', () => {
    const d = emptyConstructionData();
    d.equipment.push({ id: 'e1', code: 'EQ-1', name_en: 'Mixer', name_ar: 'خلاطة', type: 'mixer', ownership: 'owned', dailyRate: 6000, status: 'allocated', active: true });
    d.equipment.push({ id: 'e2', code: 'EQ-2', name_en: 'Idle', name_ar: 'متوقفة', type: 'other', ownership: 'owned', dailyRate: 1000, status: 'available', active: true });
    const allocation = (n: number, from: number, to: number | null, rate: number): EquipmentAllocation => ({
      id: `a${n}`, number: `EQA-T-${n}`, equipmentId: 'e1', projectId: 'p1', from: addDays(T, from), ...(to !== null ? { to: addDays(T, to) } : {}), dailyRate: rate,
      status: to === null ? 'active' : 'released', cost: to === null ? 0 : (to - from + 1) * rate, requestedBy: 'CN-2001', requestedAt: `${T}T00:00:00.000Z`,
    });
    // Window of 30 days = T−29 … T. Stay 1: T−40 … T−25 → 5 days inside (T−29 … T−25). Stay 2: T−3 … (open) → 4 days.
    d.equipmentAllocations.push(allocation(1, -40, -25, 6000), allocation(2, -3, null, 7000));
    const [busy, idle] = api.equipmentUtilisation(d, 30, T) as [api.EquipmentUtilisationRow, api.EquipmentUtilisationRow];
    expect(busy).toMatchObject({ daysAllocated: 9, utilisationPct: 30, value: 5 * 6000 + 4 * 7000 });
    expect(busy.current).toMatchObject({ days: 4, costToDate: 28000 });
    expect(idle).toMatchObject({ daysAllocated: 0, utilisationPct: 0, value: 0 });
    expect(idle.current).toBeUndefined();
    expect(api.equipmentAllocationRows(d, {}, T).map((r) => [r.allocation.id, r.days, r.costToDate])).toEqual([['a2', 4, 28000], ['a1', 16, 96000]]);
    expect(api.allocationDays(addDays(T, -3), T)).toBe(4);
  });

  it('daily sales window, today against the 14-day average, and job cost by month', () => {
    const d = emptyConstructionData();
    const sale = (n: number, daysAgo: number, kind: SalesInvoice['kind'], net: number, status: SalesInvoice['status'] = 'paid'): SalesInvoice => ({
      id: `i${n}`, number: `SINV-T-${n}`, kind, date: addDays(T, -daysAgo), issuedAt: `${addDays(T, -daysAgo)}T08:00:00.000Z`, customerId: 'cust_walkin', challanIds: [], lines: [],
      totals: { subtotal: net, discount: 0, taxable: net, exempt: 0, vat: Math.round(net * 0.05), total: net + Math.round(net * 0.05), ratePct: 5 }, cogs: 0, paymentType: 'cash',
      dueDate: addDays(T, -daysAgo), payments: [], paidAmount: status === 'void' ? 0 : net + Math.round(net * 0.05), status, createdBy: 'CN-2002',
    });
    d.invoices.push(sale(1, 0, 'counter', 30000), sale(2, 0, 'order', 50000), sale(3, 0, 'counter', 99999, 'void'), sale(4, 1, 'counter', 14000), sale(5, 14, 'order', 14000), sale(6, 15, 'order', 77777));
    const week = api.dailySales(d, 3, T);
    expect(week.map((r) => [r.date, r.counter, r.wholesale, r.total, r.vat, r.counterCount, r.wholesaleCount])).toEqual([
      [addDays(T, -2), 0, 0, 0, 0, 0, 0], [addDays(T, -1), 14000, 0, 14000, 700, 1, 0], [T, 30000, 50000, 80000, 4000, 1, 1],
    ]);
    // Previous 14 days (T−14 … T−1): 14,000 + 14,000 = 28,000 → average 2,000 a day; today 80,000 = +3,900 %.
    expect(api.todaySales(d, T)).toMatchObject({ total: 80000, average14: 2000, deltaPct: 3900 });

    const cost = (n: number, date: string, type: ProjectCost['type'], amount: number, source: ProjectCost['source']): ProjectCost => ({
      id: `c${n}`, projectId: 'p1', date, type, amount, ref: `R${n}`, source, description_en: 'x', description_ar: 'س', createdBy: 'CN-2006',
    });
    d.projectCosts.push(cost(1, '2026-05-31', 'material', 100, 'requisition'), cost(2, '2026-06-01', 'labor', 20, 'site_log'), cost(3, '2026-06-15', 'labor', -5, 'site_log'), cost(4, '2026-06-02', 'other', 7, 'expense'));
    const breakdown = api.projectCostBreakdown(d, 'p1');
    expect(breakdown.byMonth.map((m) => [m.month, m.material, m.labor, m.other, m.total])).toEqual([['2026-05', 100, 0, 0, 100], ['2026-06', 0, 15, 7, 22]]);
    expect(breakdown.bySource).toEqual([{ source: 'requisition', amount: 100, count: 1 }, { source: 'site_log', amount: 15, count: 2 }, { source: 'expense', amount: 7, count: 1 }]);
    expect(breakdown).toMatchObject({ budget: 0, actual: 122 });
  });

  it('requisitions awaiting each role, and the dashboard counts', () => {
    const made = project([['Q1', 1, 1000, 500, 100]]);
    const raise = (): Result<api.Requisition, string> => api.createRequisition({ projectId: made.project.id, neededBy: today(), lines: [{ skuId: f.cement.id, qty: 10 }] });
    as('site');
    const a = ok(raise());
    const b = ok(raise());
    const c = ok(raise());
    ok(raise());
    as('mgr');
    ok(api.approveRequisition(a.id));
    ok(api.approveRequisition(b.id));
    ok(api.rejectRequisition(c.id, 'Not needed'));
    as('store');
    ok(api.issueRequisition(b.id, [{ lineId: b.lines[0]!.id, qty: 4 }]));
    expect(api.requisitionsAwaiting(data(), 'construction_manager').map((r) => r.status)).toEqual(['submitted']);
    expect(api.requisitionsAwaiting(data(), 'super_admin')).toHaveLength(1);
    expect(api.requisitionsAwaiting(data(), 'storekeeper').map((r) => r.status).sort()).toEqual(['approved', 'partially_issued']);
    expect(api.requisitionsAwaiting(data(), 'site_engineer')).toEqual([]);
    expect(api.requisitionsAwaiting(data(), 'sales_officer')).toEqual([]);
    expect(api.divisionDashboard(data()).requisitions).toEqual({ awaitingApproval: 1, awaitingIssue: 2 });
    // Estimate of the part-issued one: 6 bags still to issue at 1.270.
    expect(api.requisitionEstimate(data(), data().requisitions.find((r) => r.id === b.id)!)).toMatchObject({ estimatedCost: 7620, issuedCost: 5080, totalCost: 12700, inStock: true });
  });
});

/* -------------------------------------------------------------------------- */
/*  L. Calendar edges                                                         */
/* -------------------------------------------------------------------------- */

describe('L. the Oman calendar day and the fiscal year', () => {
  it('dates documents by Oman time, restarts numbers on 1 January and keeps month-to-date figures to the month', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 31 December 2027, 19:59 UTC is 23:59 in Oman; a minute later it is 1 January 2028 there (still 31 December in UTC).
    vi.setSystemTime(new Date('2027-12-31T19:59:00Z'));
    resetAll();
    f = fixture();
    const made = project([['Y1', 1, 10000, 3000, 2000]], { startDate: '2027-06-01' });
    expect(made.project.code).toBe('PRJ-2027-001');
    const line = [{ skuId: f.cement.id, unit: 'bag' as const, qty: 10 }];
    as('sales');
    const first = ok(api.counterSale({ lines: line, payment: { method: 'cash' } }));
    const second = ok(api.counterSale({ lines: line, payment: { method: 'cash' } }));
    expect([first.date, first.number, second.number]).toEqual(['2027-12-31', 'SINV-2027-00001', 'SINV-2027-00002']);
    const quote = ok(api.createQuotation({ customerId: f.cashCustomer.id, validUntil: '2027-12-31', lines: line }));
    const order = ok(api.createSalesOrder({ customerId: f.creditCustomer.id, lpoNumber: 'L', lines: line }));
    ok(api.createDeliveryChallan(order.id, [{ lineId: order.lines[0]!.id, qty: 10 }], { vehiclePlate: 'A', driverName: 'B', receiverName: 'C' }));
    const credit = ok(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }));
    expect(credit).toMatchObject({ number: 'SINV-2027-00003', dueDate: '2028-01-30' });
    expect(errorOf(api.recordCustomerPayment(credit.id, { amount: 1000, method: 'cash', date: '2028-01-01' }))).toBe('future_date');
    as('site');
    const log = ok(api.addSiteLog({ projectId: made.project.id, weather: 'clear', progress_en: 'Night pour', progress_ar: 'صب ليلي', manpower: [{ trade: 'mason', count: 2, hours: 8, dailyRate: 9000 }] }));
    expect(log).toMatchObject({ date: '2027-12-31', number: 'DSR-2027-001-20271231' });
    as('mgr');
    const machine = ok(api.addEquipment({ code: 'EQ-Y', name_en: 'Light', name_ar: 'برج إنارة', type: 'lighting', ownership: 'owned', dailyRate: 5000 }));
    const allocation = ok(api.allocateEquipment({ equipmentId: machine.id, projectId: made.project.id }));

    vi.setSystemTime(new Date('2027-12-31T20:00:30Z'));
    expect(todayISO()).toBe('2028-01-01');
    as('sales');
    const third = ok(api.counterSale({ lines: line, payment: { method: 'cash' } }));
    expect([third.date, third.number]).toEqual(['2028-01-01', 'SINV-2028-00001']);
    // Yesterday's quotation has expired; yesterday's invoice can now take a payment dated today.
    expect(api.quotationStatus(quote)).toBe('expired');
    expect(errorOf(api.sendQuotation(quote.id))).toBe('quotation_expired');
    expect(errorOf(api.acceptQuotation(quote.id, {}))).toBe('quotation_expired');
    ok(api.recordCustomerPayment(credit.id, { amount: 1000, method: 'cash', date: '2028-01-01' }));
    expect(api.isInvoiceOverdue(data().invoices.find((i) => i.id === credit.id)!)).toBe(false);
    // One site report per calendar day: a new day takes a new report.
    as('site');
    const next = ok(api.addSiteLog({ projectId: made.project.id, weather: 'clear', progress_en: 'Curing', progress_ar: 'معالجة', manpower: [] }));
    expect(next.number).toBe('DSR-2027-001-20280101');
    expect(errorOf(api.addSiteLog({ projectId: made.project.id, weather: 'clear', progress_en: 'Again', progress_ar: 'مكرر', manpower: [] }))).toBe('duplicate_site_log');
    // The machine was on site on both days.
    expect(ok(api.releaseEquipment(allocation.id)).cost).toBe(10000);
    // A certificate drafted in the new year still carries the project's own number.
    as('qs');
    ok(api.setBoqProgress(made.items[0]!.id, 10));
    const ipc = ok(api.draftIpc(made.project.id));
    expect(ipc).toMatchObject({ number: 'IPC-2027-001-01', date: '2028-01-01' });
    ok(api.submitIpc(ipc.id));
    ok(api.certifyIpc(ipc.id));
    // A project registered now is the first of 2028.
    as('mgr');
    expect(ok(api.createProject({ ...made.project, status: 'planning' })).code).toBe('PRJ-2028-001');

    // Month to date (January) holds only today's documents; December keeps its own.
    const january = api.divisionPnl(ledger());
    expect([january.from, january.to]).toEqual(['2028-01-01', '2028-01-01']);
    // 10 bags × 1.450 = 14.500 of sales today + the 1,000.000 certified; cost 12.700 + the light tower's two days (2 × 5.000), posted on release.
    expect(january).toMatchObject({ revenue: 14500 + 1000000, directCost: 12700 + 10000 });
    const december = api.divisionPnl(ledger(), { from: '2027-12-01', to: '2027-12-31' });
    // Two counter sales (14.500 each) + the wholesale invoice (10 × 1.380 = 13.800); costs 3 × 12.700 + labour 18.000.
    expect(december).toMatchObject({ revenue: 14500 * 2 + 13800, directCost: 12700 * 3 + 18000 });
    // The daily-sales strip shows both days.
    expect(api.dailySales(data(), 2).map((d) => [d.date, d.counter, d.wholesale])).toEqual([['2027-12-31', 29000, 13800], ['2028-01-01', 14500, 0]]);
    expect(api.todaySales(data())).toMatchObject({ counter: 14500, counterCount: 1 });
  });
});
