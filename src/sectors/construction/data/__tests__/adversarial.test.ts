/**
 * Adversarial review of the construction data layer — live store.
 *
 * Written by a reviewer who did not write the rules: every expected figure
 * below was worked out by hand (the arithmetic is spelled out beside it),
 * never by calling the code under test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAudit, verifyAuditChain } from '@/core/audit';
import { login, logout } from '@/core/auth';
import { addDays, addMonths, startOfMonth, todayISO } from '@/core/date';
import { profitAndLoss, seedLedgerOnce, useLedger, type LedgerEntry } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import { omr } from '@/core/money';
import { useNumbering } from '@/core/numbering';
import { useSettings } from '@/core/settings';
import type { Result } from '@/core/types';
import * as api from '../index';
import {
  LEDGER,
  getConstruction,
  type BoqItem,
  type ConstructionData,
  type Ipc,
  type Project,
  type PurchaseOrder,
  type Requisition,
  type SalesInvoice,
  type SalesOrder,
} from '../index';
import { as, auditCount, errorOf, fixture, ledger, ledgerFor, ok, project, resetAll, sku, type Fixture } from './helpers';

let f: Fixture;
beforeEach(() => {
  resetAll();
  f = fixture();
});
afterEach(() => {
  vi.useRealTimers();
  useSettings.setState({ vatEnabled: true, vatRatePct: 5 });
});

const DISPATCH = { vehiclePlate: '4411 SR', driverName: 'Juma', receiverName: 'Site foreman' };
const today = () => todayISO();
const data = (): ConstructionData => getConstruction();
const sumLedger = (entries: readonly LedgerEntry[]) => ({
  amount: entries.reduce((s, e) => s + e.amount, 0),
  vat: entries.reduce((s, e) => s + e.vat, 0),
});
const setVat = (vatEnabled: boolean, vatRatePct = 5) => useSettings.getState().setVat({ vatEnabled, vatRatePct });

/** Everything an action could have touched — to prove that a refusal changes nothing at all. */
function fingerprint(): string {
  return JSON.stringify({
    data: data(),
    ledger: useLedger.getState().entries.length,
    audit: useAudit.getState().entries.length,
    numbers: useNumbering.getState().counters,
  });
}
function refused(result: Result<unknown, string>, code: string, before: string): void {
  expect(errorOf(result)).toBe(code);
  expect(fingerprint()).toBe(before);
}

/** Numeric fields that are quantities, percentages or counters — everything else numeric must be integer baisa. */
const NOT_MONEY = new Set([
  'qty', 'baseQty', 'factor', 'stockQty', 'minStock', 'reorderQty', 'balanceAfter', 'deliveredQty', 'invoicedQty', 'receivedQty',
  'issuedQty', 'minOrderQty', 'leadTimeDays', 'paymentTermsDays', 'quantity', 'progressPct', 'completionPct', 'previousPct',
  'cumulativePct', 'discountPct', 'maxDiscountPct', 'ratePct', 'vatRatePct', 'advancePct', 'advanceRecoveryPct', 'retentionPct', 'retentionCapPct',
  'dlpMonths', 'count', 'hours', 'seq', 'sort', 'stockBefore', 'stockAfter', 'version',
]);
function nonIntegerMoney(value: unknown, path = ''): string[] {
  const out: string[] = [];
  if (Array.isArray(value)) value.forEach((v, i) => out.push(...nonIntegerMoney(v, `${path}[${i}]`)));
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (typeof v === 'number' && !NOT_MONEY.has(key) && !Number.isInteger(v)) out.push(`${path}.${key} = ${v}`);
      out.push(...nonIntegerMoney(v, `${path}.${key}`));
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  A. Arithmetic, to the baisa                                               */
/* -------------------------------------------------------------------------- */

describe('A. arithmetic worked by hand', () => {
  /**
   * Walk-in (retail) basket:
   *   7 bags cement × 1.450                    = 10.150
   *   2.5 m³ sand × 4.500 = 11.250 − 10 %      = 10.125
   *   3 zero-rated pcs × 10.000                = 30.000   (exempt)
   * taxable 20.275, exempt 30.000.
   * cost: 7 × 1.270 + 2.5 × 3.200 + 3 × 7.000 = 8.890 + 8.000 + 21.000 = 37.890
   */
  const basket = () => ({
    lines: [
      { skuId: f.cement.id, unit: 'bag' as const, qty: 7 },
      { skuId: f.sand.id, unit: 'm3' as const, qty: 2.5, discountPct: 10 },
      { skuId: f.exempt.id, unit: 'pcs' as const, qty: 3 },
    ],
    // 10 % is more than a sales officer may give: the manager types the PIN at the counter.
    approval: { managerPin: '4263' },
  });

  it('counter sale at 5 % VAT: totals, change, COGS, stock and ledger', () => {
    as('sales');
    const sale = ok(api.counterSale({ ...basket(), payment: { method: 'cash', tendered: omr(55) } }));
    // VAT 5 % of 20.275 = 1.01375 → 1.014
    expect(sale.totals).toEqual({ subtotal: 50275, discount: 0, taxable: 20275, exempt: 30000, vat: 1014, total: 51289, ratePct: 5 });
    expect(sale.lines.map((l) => l.amount)).toEqual([10150, 10125, 30000]);
    expect(sale.cogs).toBe(37890);
    expect(sale.lines.map((l) => l.cost)).toEqual([8890, 8000, 21000]);
    expect(sale).toMatchObject({ status: 'paid', paidAmount: 51289, tendered: 55000, change: 3711, kind: 'counter', paymentType: 'cash' });
    expect(sku(f.cement.id).stockQty).toBe(993);
    expect(sku(f.sand.id).stockQty).toBe(97.5);
    expect(sku(f.exempt.id).stockQty).toBe(47);
    const posted = ledgerFor(sale.number);
    expect(posted).toHaveLength(2);
    expect(posted.find((e) => e.category === LEDGER.MATERIAL_SALES)).toMatchObject({ amount: 50275, vat: 1014, kind: 'revenue', sector: 'construction', date: today() });
    expect(posted.find((e) => e.category === LEDGER.MATERIAL_COGS)).toMatchObject({ amount: 37890, vat: 0, kind: 'direct_cost' });
  });

  it('follows the VAT setting at the moment of each document: 7.5 %, disabled, back to 5 %', () => {
    as('sales');
    setVat(true, 7.5);
    const a = ok(api.counterSale({ ...basket(), payment: { method: 'card', reference: 'POS-1' } }));
    // 7.5 % of 20.275 = 1.520625 → 1.521
    expect(a.totals).toMatchObject({ taxable: 20275, exempt: 30000, vat: 1521, total: 51796, ratePct: 7.5 });
    setVat(false, 7.5);
    const b = ok(api.counterSale({ ...basket(), payment: { method: 'cash' } }));
    expect(b.totals).toMatchObject({ taxable: 20275, exempt: 30000, vat: 0, total: 50275, ratePct: 0 });
    setVat(true, 5);
    const c = ok(api.counterSale({ ...basket(), payment: { method: 'cash' } }));
    expect(c.totals).toMatchObject({ vat: 1014, total: 51289, ratePct: 5 });
    // Documents already issued keep the VAT they were issued with.
    const stored = (id: string) => data().invoices.find((i) => i.id === id)!;
    expect(stored(a.id).totals.vat).toBe(1521);
    expect(stored(b.id).totals.vat).toBe(0);
    expect(sumLedger(ledgerFor(a.number).filter((e) => e.kind === 'revenue'))).toEqual({ amount: 50275, vat: 1521 });
    expect(sumLedger(ledgerFor(b.number).filter((e) => e.kind === 'revenue'))).toEqual({ amount: 50275, vat: 0 });
    // Output VAT of the month is exactly the three documents.
    expect(profitAndLoss(ledger(), { sector: 'construction' }).outputVat).toBe(1521 + 0 + 1014);
  });

  it('wholesale chain in tons: order → part deliveries → invoices, with fractional bars and odd VAT', () => {
    as('sales');
    setVat(true, 7.5);
    // Wholesale rebar: 2.480 × 93.75 = 232.500 per ton. 1.5 t = 348.750, VAT 7.5 % = 26.15625 → 26.156.
    const order = ok(api.createSalesOrder({ customerId: f.creditCustomer.id, lpoNumber: 'LPO-77', lines: [{ skuId: f.rebar.id, unit: 'ton', qty: 1.5 }] }));
    expect(order.lines[0]).toMatchObject({ unitPrice: 232500, factor: 93.75, baseQty: 140.625, amount: 348750 });
    expect(order.totals).toMatchObject({ taxable: 348750, vat: 26156, total: 374906, ratePct: 7.5 });
    const line = order.lines[0]!;

    as('store');
    // 0.4 t = 37.5 bars; cost 37.5 × 2.300 = 86.250
    const dc1 = ok(api.createDeliveryChallan(order.id, [{ lineId: line.id, qty: 0.4 }], DISPATCH));
    expect(dc1.lines[0]).toMatchObject({ qty: 0.4, baseQty: 37.5, unitCost: 2300, cost: 86250 });
    expect(sku(f.rebar.id).stockQty).toBe(462.5);
    // Over-delivery by one ten-thousandth of a ton is refused.
    expect(errorOf(api.createDeliveryChallan(order.id, [{ lineId: line.id, qty: 1.1001 }], DISPATCH))).toBe('exceeds_ordered');
    // 1.1 t = 103.125 bars; cost 103.125 × 2.300 = 237.1875 → 237.188
    const dc2 = ok(api.createDeliveryChallan(order.id, [{ lineId: line.id, qty: 1.1 }], DISPATCH));
    expect(dc2.lines[0]).toMatchObject({ baseQty: 103.125, cost: 237188 });
    expect(sku(f.rebar.id).stockQty).toBe(359.375);
    expect(data().salesOrders.find((o) => o.id === order.id)!.status).toBe('delivered');

    as('sales');
    setVat(true, 5); // the rate changed before invoicing: the invoice carries the rate in force NOW
    // Invoice 1 (first challan only): 0.4 × 232.500 = 93.000, VAT 5 % = 4.650
    const inv1 = ok(api.createInvoiceFromOrder(order.id, { paymentType: 'credit', challanIds: [dc1.id] }));
    expect(inv1.totals).toMatchObject({ taxable: 93000, vat: 4650, total: 97650, ratePct: 5 });
    expect(inv1.cogs).toBe(86250);
    expect(inv1.dueDate).toBe(addDays(today(), 30));
    // Invoice 2: 1.1 × 232.500 = 255.750, VAT = 12.7875 → 12.788
    const inv2 = ok(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }));
    expect(inv2.totals).toMatchObject({ taxable: 255750, vat: 12788, total: 268538 });
    expect(inv2.cogs).toBe(237188);
    expect(data().salesOrders.find((o) => o.id === order.id)!.status).toBe('closed');
    // Revenue of the two invoices is the order's net value; nothing is left to invoice.
    expect(inv1.totals.taxable + inv2.totals.taxable).toBe(order.totals.taxable);
    expect(errorOf(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }))).toBe('nothing_to_invoice');
    expect(sumLedger(ledger().filter((e) => e.category === LEDGER.MATERIAL_SALES))).toEqual({ amount: 348750, vat: 4650 + 12788 });
    expect(sumLedger(ledger().filter((e) => e.category === LEDGER.MATERIAL_COGS))).toEqual({ amount: 86250 + 237188, vat: 0 });
    expect(api.customerBalance(data(), f.creditCustomer.id)).toBe(97650 + 268538);
  });

  it('moving-average cost over two receipts in different units, bills and input VAT', () => {
    as('proc');
    const po = ok(
      api.createPurchaseOrder({
        supplierId: f.supplier.id,
        expectedDate: addDays(today(), 3),
        lines: [
          { skuId: f.cement.id, unit: 'ton', qty: 15, unitCost: omr(26) },
          { skuId: f.cement.id, unit: 'pallet', qty: 7, unitCost: omr(49.99) },
        ],
      }),
    );
    // 15 × 26.000 = 390.000; 7 × 49.990 = 349.930; net 739.930; VAT 5 % = 36.9965 → 36.997
    expect(po).toMatchObject({ subtotal: 739930, vat: 36997, total: 776927, status: 'draft' });
    ok(api.submitPurchaseOrder(po.id));
    as('mgr');
    ok(api.approvePurchaseOrder(po.id));
    as('store');
    // Receipt 1: 15 t = 300 bags for 390.000 → (1000 × 1.270 + 390.000) / 1300 = 1.276923 → 1.277
    const g1 = ok(api.receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 15 }], { supplierInvoiceNo: 'S-1' }));
    expect(g1.lines[0]).toMatchObject({ baseQty: 300, amount: 390000, stockBefore: 1000, stockAfter: 1300, avgCostBefore: 1270, avgCostAfter: 1277 });
    expect(g1).toMatchObject({ net: 390000, vat: 19500, total: 409500 });
    expect(sku(f.cement.id)).toMatchObject({ stockQty: 1300, avgCost: 1277, lastPurchaseCost: 1300 });
    // Receipt 2: 7 pallets = 280 bags for 349.930 → (1300 × 1.277 + 349.930) / 1580 = 2010.030 / 1580 = 1.272171 → 1.272
    const g2 = ok(api.receiveGoods(po.id, [{ lineId: po.lines[1]!.id, qty: 7 }], { supplierInvoiceNo: 'S-2' }));
    expect(g2.lines[0]).toMatchObject({ baseQty: 280, amount: 349930, avgCostBefore: 1277, avgCostAfter: 1272, stockAfter: 1580 });
    // VAT 5 % of 349.930 = 17.4965 → 17.497
    expect(g2).toMatchObject({ net: 349930, vat: 17497, total: 367427 });
    expect(sku(f.cement.id)).toMatchObject({ stockQty: 1580, avgCost: 1272 });
    expect(data().purchaseOrders.find((o) => o.id === po.id)!.status).toBe('received');

    const bills = data().supplierBills;
    expect(bills.map((b) => [b.net, b.vat, b.total, b.status, b.dueDate])).toEqual([
      [390000, 19500, 409500, 'unpaid', addDays(today(), 30)],
      [349930, 17497, 367427, 'unpaid', addDays(today(), 30)],
    ]);
    // Purchases are not P&L: only the input VAT is posted.
    expect(sumLedger(ledgerFor(g1.number))).toEqual({ amount: 0, vat: 19500 });
    expect(sumLedger(ledgerFor(g2.number))).toEqual({ amount: 0, vat: 17497 });
    expect(profitAndLoss(ledger(), { sector: 'construction' })).toMatchObject({ revenue: 0, directCost: 0, inputVat: 36997 });

    // A sale after the receipts costs out at the NEW average: 100 bags × 1.272 = 127.200
    as('sales');
    const sale = ok(api.counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 100 }], payment: { method: 'cash' } }));
    expect(sale.cogs).toBe(127200);
    // Retail bag 1.450; 100 bags (two and a half pallets) = 145.000
    expect(sale.totals.taxable).toBe(145000);
  });

  it('requisition issue posts stock value at the average cost in force, no VAT, to the right project and BOQ item', () => {
    const made = project([['M1', 1, 5000, 2000, 1000]]);
    as('site');
    // 2 t cement = 40 bags, 30 bars, 12.75 m³ sand
    const mr = ok(
      api.createRequisition({
        projectId: made.project.id,
        boqItemId: made.items[0]!.id,
        neededBy: addDays(today(), 1),
        lines: [
          { skuId: f.cement.id, qty: 2, unit: 'ton' },
          { skuId: f.rebar.id, qty: 30 },
          { skuId: f.sand.id, qty: 12.75 },
        ],
      }),
    );
    expect(mr.lines.map((l) => [l.qty, l.unit])).toEqual([[40, 'bag'], [30, 'bar'], [12.75, 'm3']]);
    as('mgr');
    ok(api.approveRequisition(mr.id));
    as('store');
    // Partial: 25 bags (31.750) + 12.75 m³ (40.800) = 72.550
    const first = ok(api.issueRequisition(mr.id, [{ lineId: mr.lines[0]!.id, qty: 25 }, { lineId: mr.lines[2]!.id, qty: 12.75 }]));
    expect(first).toMatchObject({ status: 'partially_issued', issuedCost: 72550 });
    expect(first.issues[0]!.lines.map((l) => [l.qty, l.unitCost, l.cost, l.stockBefore, l.stockAfter])).toEqual([
      [25, 1270, 31750, 1000, 975],
      [12.75, 3200, 40800, 100, 87.25],
    ]);
    // Rest: 15 bags (19.050) + 30 bars (69.000) = 88.050
    const second = ok(api.issueRequisition(mr.id));
    expect(second).toMatchObject({ status: 'issued', issuedCost: 160600 });
    expect(sku(f.cement.id).stockQty).toBe(960);
    expect(sku(f.rebar.id).stockQty).toBe(470);
    expect(sku(f.sand.id).stockQty).toBe(87.25);
    const posted = ledgerFor(mr.number);
    expect(posted.map((e) => [e.category, e.amount, e.vat, e.dimension, e.kind])).toEqual([
      [LEDGER.SITE_MATERIALS, 72550, 0, made.project.code, 'direct_cost'],
      [LEDGER.SITE_MATERIALS, 88050, 0, made.project.code, 'direct_cost'],
    ]);
    const costs = data().projectCosts.filter((c) => c.ref === mr.number);
    expect(costs.map((c) => c.amount).sort((a, b) => a - b)).toEqual([19050, 31750, 40800, 69000]);
    expect(costs.every((c) => c.type === 'material' && c.boqItemId === made.items[0]!.id && c.projectId === made.project.id)).toBe(true);
    // No revenue, no VAT anywhere.
    expect(profitAndLoss(ledger(), { sector: 'construction' })).toMatchObject({ revenue: 0, outputVat: 0, inputVat: 0, directCost: 160600 });
    expect(errorOf(api.issueRequisition(mr.id))).toBe('invalid_status');
  });

  it('site log labour, its amendment, equipment and subcontract certificate', () => {
    const made = project([['L1', 1, 9000, 1000, 3000]]);
    const item = made.items[0]!;
    as('site');
    // mason 3 × 9.500 × 6.5/8 = 23.15625 → 23.156; labourer 7 × 5.500 = 38.500; foreman 1 × 12.000 × 10/8 = 15.000
    const log = ok(
      api.addSiteLog({
        projectId: made.project.id,
        weather: 'hot',
        progress_en: 'Blockwork to first lift',
        progress_ar: 'بناء الطابوق حتى المدماك الأول',
        manpower: [
          { trade: 'mason', count: 3, hours: 6.5, dailyRate: omr(9.5), boqItemId: item.id },
          { trade: 'labourer', count: 7, hours: 8, dailyRate: omr(5.5), boqItemId: item.id },
          { trade: 'foreman', count: 1, hours: 10, dailyRate: omr(12) },
        ],
        progressUpdates: [{ boqItemId: item.id, progressPct: 12.5 }],
      }),
    );
    expect(log.laborCost).toBe(23156 + 38500 + 15000);
    expect(sumLedger(ledgerFor(log.number))).toEqual({ amount: 76656, vat: 0 });
    expect(data().boqItems.find((b) => b.id === item.id)!.progressPct).toBe(12.5);
    // Amend: 5 labourers instead of 7 → −11.000
    const amended = ok(api.updateSiteLog(log.id, { manpower: log.manpower.map((m) => (m.trade === 'labourer' ? { ...m, count: 5 } : m)) }));
    expect(amended.laborCost).toBe(65656);
    expect(sumLedger(ledgerFor(log.number))).toEqual({ amount: 65656, vat: 0 });
    const labour = data().projectCosts.filter((c) => c.ref === log.number);
    expect(labour.reduce((s, c) => s + c.amount, 0)).toBe(65656);
    expect(labour.filter((c) => c.boqItemId === item.id).reduce((s, c) => s + c.amount, 0)).toBe(23156 + 27500);

    // Equipment: on site from 9 days ago to today = 10 chargeable days × 18.500 = 185.000
    as('mgr');
    const machine = ok(api.addEquipment({ code: 'EQ-T1', name_en: 'Mixer', name_ar: 'خلاطة', type: 'mixer', ownership: 'owned', dailyRate: omr(18.5) }));
    const allocation = ok(api.allocateEquipment({ equipmentId: machine.id, projectId: made.project.id, boqItemId: item.id, from: addDays(today(), -9) }));
    expect(api.allocationCostToDate(allocation)).toBe(185000);
    expect(ledgerFor(allocation.number)).toHaveLength(0); // accrual only until released
    as('site');
    const released = ok(api.releaseEquipment(allocation.id));
    expect(released).toMatchObject({ status: 'released', cost: 185000, to: today() });
    expect(sumLedger(ledgerFor(allocation.number))).toEqual({ amount: 185000, vat: 0 });
    expect(errorOf(api.releaseEquipment(allocation.id))).toBe('invalid_status');

    // Subcontract 3,333.333 at 7.5 % retention, VAT-registered.
    as('qs');
    const sub = ok(api.addSubcontractor({ name_en: 'Gulf Glazing', name_ar: 'الخليج للزجاج', trade_en: 'Aluminium', trade_ar: 'ألمنيوم', phone: '+968 9000 1111', vatRegistered: true }));
    const swo = ok(api.createSubcontractOrder({ projectId: made.project.id, subcontractorId: sub.id, boqItemId: item.id, value: 3333333, retentionPct: 7.5, scope_en: 'Windows', scope_ar: 'النوافذ' }));
    // gross 1,111.111: retention 83.333325 → 83.333; net 1,027.778; VAT 5 % = 55.55555 → 55.556; payable 1,083.334
    const c1 = ok(api.certifySubcontractPayment(swo.id, { grossAmount: 1111111, reference: 'APP-1' }));
    expect(c1).toMatchObject({ gross: 1111111, retention: 83333, net: 1027778, vat: 55556, payable: 1083334, status: 'unpaid' });
    expect(sumLedger(ledgerFor(c1.number))).toEqual({ amount: 1111111, vat: 55556 });
    // One baisa over the order value is refused; exactly the balance is accepted.
    expect(errorOf(api.certifySubcontractPayment(swo.id, { grossAmount: 2222223, reference: 'APP-2' }))).toBe('exceeds_order_value');
    const c2 = ok(api.certifySubcontractPayment(swo.id, { grossAmount: 2222222, reference: 'APP-2' }));
    // retention 166.66665 → 166.667; net 2,055.555; VAT 111.1111 → 111.111; payable 2,166.666
    expect(c2).toMatchObject({ retention: 166667, net: 2055555, vat: 111111, payable: 2166666 });
    expect(errorOf(api.certifySubcontractPayment(swo.id, { grossAmount: 1, reference: 'APP-3' }))).toBe('exceeds_order_value');
    expect(errorOf(api.recordSubcontractPayment(c1.id, { amount: 1083335, method: 'bank_transfer' }))).toBe('overpayment');
    ok(api.recordSubcontractPayment(c1.id, { amount: 1083334, method: 'bank_transfer' }));
    expect(api.subcontractSummary(data(), swo.id)).toMatchObject({
      value: 3333333, certified: 3333333, uncertified: 0, retentionHeld: 250000, payable: 3250000, paid: 1083334, balance: 2166666,
    });

    // Job cost of the project by type = what was posted.
    const summary = api.projectSummary(data(), made.project.id)!;
    expect(summary.actual).toMatchObject({ labor: 65656, equipment: 185000, subcontract: 3333333, material: 0, other: 0, total: 3583989 });
    expect(profitAndLoss(ledger(), { sector: 'construction' }).directCost).toBe(3583989);
  });

  /**
   * Contract 250,000.000. Advance 15 % = 37,500.000 (received in two instalments), recovered at 20 % of each
   * certificate. Retention 7.5 %, capped at 5 % of the contract = 12,500.000. VAT 5 %.
   * BOQ (baisa): X1 = 333.333 × 45.125 = 15,041,651.6 → 15,041,652; X2 = 120,000,000; X3 = 77 × 1,499.999 = 115,499,923.
   * Variations: V1 +12,345.678 and V2 −2,000.001 (both approved), V3 +9,999.999 (rejected — never billed).
   */
  describe('interim payment certificates', () => {
    let p: Project;
    let x1: BoqItem;
    let x2: BoqItem;
    let x3: BoqItem;
    let v1 = '';
    let v2 = '';
    const certify = (): Ipc => {
      as('qs');
      const draft = ok(api.draftIpc(p.id));
      ok(api.submitIpc(draft.id));
      return ok(api.certifyIpc(draft.id));
    };
    beforeEach(() => {
      const made = project(
        [['X1', 333.333, 45.125, 5000, 2000], ['X2', 1, 120000, 60000, 20000], ['X3', 77, 1499.999, 50000, 20000]],
        { contractValue: omr(250000), advancePct: 15, advanceRecoveryPct: 20, retentionPct: 7.5, retentionCapPct: 5, dlpMonths: 12, paymentTermsDays: 45 },
      );
      p = made.project;
      [x1, x2, x3] = made.items as [BoqItem, BoqItem, BoqItem];
      expect([x1.amount, x2.amount, x3.amount]).toEqual([15041652, 120000000, 115499923]);
      as('qs');
      ok(api.recordAdvanceReceived(p.id, { amount: omr(20000), method: 'bank_transfer' }));
      expect(errorOf(api.recordAdvanceReceived(p.id, { amount: 17500001, method: 'bank_transfer' }))).toBe('advance_exceeds_contract');
      ok(api.recordAdvanceReceived(p.id, { amount: omr(17500), method: 'cheque', reference: 'CHQ-9' }));
      v1 = ok(api.proposeVariation({ projectId: p.id, amount: 12345678, description_en: 'Extra shade', description_ar: 'مظلة إضافية' })).id;
      v2 = ok(api.proposeVariation({ projectId: p.id, amount: -2000001, description_en: 'Omit ceiling', description_ar: 'إلغاء السقف' })).id;
      const v3 = ok(api.proposeVariation({ projectId: p.id, amount: 9999999, description_en: 'Lighting', description_ar: 'إنارة' })).id;
      as('mgr');
      ok(api.approveVariation(v1));
      ok(api.approveVariation(v2));
      ok(api.rejectVariation(v3, 'Client declined'));
      expect(api.revisedContractValue(data(), p)).toBe(250000000 + 12345678 - 2000001);
    });

    it('three certificates: advance exhausted, retention capped, VAT, ledger, payments and both retention releases', () => {
      as('qs');
      ok(api.setBoqProgress(x1.id, 33.33));
      ok(api.setBoqProgress(x2.id, 10));
      const c1 = certify();
      // X1: 15,041,652 × 33.33 % = 5,013,382.6 → 5,013,383; X2: 12,000,000 → gross 17,013,383
      // advance 20 % = 3,402,676.6 → 3,402,677; retention 7.5 % = 1,276,003.7 → 1,276,004
      // net = 17,013,383 − 3,402,677 − 1,276,004 = 12,334,702; VAT 5 % = 850,669.15 → 850,669
      expect(c1).toMatchObject({
        seq: 1, boqWorkDone: 17013383, variationWorkDone: 0, grossCumulative: 17013383, previousCertified: 0, thisGross: 17013383,
        advanceReceived: 37500000, advanceRecoveredBefore: 0, advanceOutstandingBefore: 37500000, advanceRecovery: 3402677,
        retentionHeldBefore: 0, retentionCap: 12500000, retentionCapped: false, retention: 1276004,
        netCertified: 12334702, vatRatePct: 5, vat: 850669, totalReceivable: 13185371, status: 'certified',
      });
      expect(c1.dueDate).toBe(addDays(today(), 45));
      expect(c1.items.map((i) => [i.code, i.previousValue, i.cumulativePct, i.cumulativeValue, i.thisValue])).toEqual([
        ['X1', 0, 33.33, 5013383, 5013383], ['X2', 0, 10, 12000000, 12000000], ['X3', 0, 0, 0, 0],
      ]);

      ok(api.setBoqProgress(x1.id, 80));
      ok(api.setBoqProgress(x2.id, 55));
      ok(api.setBoqProgress(x3.id, 41.5));
      ok(api.setVariationProgress(v1, 50));
      ok(api.setVariationProgress(v2, 100));
      const c2 = certify();
      // X1 80 % = 12,033,321.6 → 12,033,322; X2 = 66,000,000; X3 41.5 % = 47,932,468.045 → 47,932,468 → BOQ 125,965,790
      // V1 50 % = 6,172,839; V2 = −2,000,001 → 4,172,838; cumulative 130,138,628; this = 113,125,245
      // advance 20 % = 22,625,049 (outstanding 34,097,323); retention 7.5 % = 8,484,393.4 → 8,484,393 (room 11,223,996)
      // net = 82,015,803; VAT = 5,656,262.25 → 5,656,262; receivable 87,672,065
      expect(c2).toMatchObject({
        seq: 2, boqWorkDone: 125965790, variationWorkDone: 4172838, grossCumulative: 130138628, previousCertified: 17013383,
        thisGross: 113125245, advanceRecoveredBefore: 3402677, advanceOutstandingBefore: 34097323, advanceRecovery: 22625049,
        retentionHeldBefore: 1276004, retentionCapped: false, retention: 8484393, netCertified: 82015803, vat: 5656262,
        totalReceivable: 87672065,
      });
      expect(c2.items.find((i) => i.code === 'X1')).toMatchObject({ previousPct: 33.33, previousValue: 5013383, cumulativeValue: 12033322, thisValue: 7019939 });
      expect(c2.variations.map((v) => [v.amount, v.completionPct, v.value])).toEqual([[12345678, 50, 6172839], [-2000001, 100, -2000001]]);

      ok(api.setBoqProgress(x1.id, 100));
      ok(api.setBoqProgress(x2.id, 100));
      ok(api.setBoqProgress(x3.id, 100));
      ok(api.setVariationProgress(v1, 100));
      const c3 = certify();
      // BOQ 250,541,575 + variations 10,345,677 = 260,887,252; this = 130,748,624
      // advance 20 % = 26,149,724.8 → limited to the 11,472,274 still outstanding
      // retention 7.5 % = 9,806,146.8 → limited to the cap room 12,500,000 − 9,760,397 = 2,739,603
      // net = 130,748,624 − 11,472,274 − 2,739,603 = 116,536,747; VAT = 6,537,431.2 → 6,537,431
      expect(c3).toMatchObject({
        seq: 3, grossCumulative: 260887252, previousCertified: 130138628, thisGross: 130748624,
        advanceOutstandingBefore: 11472274, advanceRecovery: 11472274, retentionHeldBefore: 9760397, retentionCapped: true,
        retention: 2739603, netCertified: 116536747, vat: 6537431, totalReceivable: 123074178,
      });

      // Ledger: one CONTRACT_REVENUE posting per certificate = its gross + VAT, tagged with the project.
      for (const c of [c1, c2, c3]) {
        const posted = ledgerFor(c.number);
        expect(posted).toHaveLength(1);
        expect(posted[0]).toMatchObject({ category: LEDGER.CONTRACT_REVENUE, kind: 'revenue', amount: c.thisGross, vat: c.vat, dimension: p.code });
      }
      expect(profitAndLoss(ledger(), { sector: 'construction' })).toMatchObject({ revenue: 260887252, outputVat: 850669 + 5656262 + 6537431 });

      // Position of the project.
      const summary = api.projectSummary(data(), p.id)!;
      expect(summary).toMatchObject({
        revisedContractValue: 260345677, certifiedToDate: 260887252, uncertifiedWork: 0, invoicedToDate: 13185371 + 87672065 + 123074178,
        receivedToDate: 0, retentionHeld: 12500000, retentionReleased: 0, advanceReceived: 37500000, advanceRecovered: 37500000,
        advanceOutstanding: 0, progressPct: 100,
      });
      expect(errorOf(api.draftIpc(p.id))).toBe('nothing_to_certify');

      // Payments: no overpayment, to the baisa.
      expect(errorOf(api.recordIpcPayment(c1.id, { amount: 13185372, method: 'bank_transfer' }))).toBe('overpayment');
      expect(ok(api.recordIpcPayment(c1.id, { amount: 13185370, method: 'bank_transfer' })).status).toBe('partially_paid');
      expect(ok(api.recordIpcPayment(c1.id, { amount: 1, method: 'cash' })).status).toBe('paid');
      expect(errorOf(api.recordIpcPayment(c1.id, { amount: 1, method: 'cash' }))).toBe('invalid_status');

      // Retention: nothing before practical completion; half then; the rest only once the DLP has ended.
      expect(errorOf(api.releaseRetention(p.id, 'practical_completion'))).toBe('practical_completion_not_reached');
      as('mgr');
      ok(api.setProjectStatus(p.id, 'completed', { practicalCompletionDate: addDays(today(), -30) }));
      as('qs');
      expect(errorOf(api.releaseRetention(p.id, 'dlp_end'))).toBe('dlp_not_ended');
      expect(ok(api.releaseRetention(p.id, 'practical_completion')).amount).toBe(6250000);
      expect(errorOf(api.releaseRetention(p.id, 'practical_completion'))).toBe('already_released');
      expect(api.retentionLedger(data(), p.id)).toMatchObject({ held: 12500000, released: 6250000, balance: 6250000, capReached: true, dlpEndDate: addMonths(addDays(today(), -30), 12) });
      vi.useFakeTimers();
      vi.setSystemTime(new Date(Date.now() + 300 * 86_400_000)); // still inside the 12-month DLP
      expect(errorOf(api.releaseRetention(p.id, 'dlp_end'))).toBe('dlp_not_ended');
      vi.setSystemTime(new Date(Date.now() + 40 * 86_400_000));
      expect(ok(api.releaseRetention(p.id, 'dlp_end')).amount).toBe(6250000);
      expect(errorOf(api.releaseRetention(p.id, 'dlp_end'))).toBe('already_released');
      expect(api.retentionLedger(data(), p.id)).toMatchObject({ released: 12500000, balance: 0 });
      // Retention release is cash, not revenue: the ledger is unchanged.
      expect(profitAndLoss(ledger(), { sector: 'construction' }).revenue).toBe(260887252);
    });

    it('charges no VAT on a certificate when VAT is disabled, and uses another rate when it changes', () => {
      as('qs');
      ok(api.setBoqProgress(x2.id, 10)); // 12,000,000
      setVat(false);
      const off = ok(api.draftIpc(p.id));
      expect(off).toMatchObject({ thisGross: 12000000, vatRatePct: 0, vat: 0, totalReceivable: 12000000 - 2400000 - 900000 });
      setVat(true, 12.5);
      // A draft computed at another rate does not go to the client until it is recalculated.
      expect(errorOf(api.submitIpc(off.id))).toBe('vat_rate_changed');
      const re = ok(api.recalculateIpc(off.id));
      // VAT 12.5 % of 12,000,000 = 1,500,000
      expect(re).toMatchObject({ vatRatePct: 12.5, vat: 1500000, netCertified: 8700000, totalReceivable: 10200000 });
      ok(api.submitIpc(re.id));
      // Certification is the tax point: a rate changed after submission is charged on certification, on the same
      // submitted work (5 % of 12,000,000 = 600,000); gross, advance recovery and retention stay as submitted.
      setVat(true, 5);
      const certified = ok(api.certifyIpc(re.id));
      expect(certified).toMatchObject({ thisGross: 12000000, netCertified: 8700000, vatRatePct: 5, vat: 600000, totalReceivable: 9300000 });
      expect(sumLedger(ledgerFor(certified.number))).toEqual({ amount: 12000000, vat: 600000 });
    });

    it('never certifies the same work twice and keeps one open certificate per project', () => {
      as('qs');
      ok(api.setBoqProgress(x2.id, 10));
      const first = ok(api.draftIpc(p.id));
      expect(errorOf(api.draftIpc(p.id))).toBe('ipc_in_progress');
      expect(errorOf(api.certifyIpc(first.id))).toBe('invalid_status'); // must be submitted first
      ok(api.submitIpc(first.id));
      expect(errorOf(api.submitIpc(first.id))).toBe('invalid_status');
      expect(errorOf(api.discardIpcDraft(first.id))).toBe('invalid_status');
      ok(api.certifyIpc(first.id));
      expect(errorOf(api.certifyIpc(first.id))).toBe('invalid_status');
      expect(errorOf(api.recalculateIpc(first.id))).toBe('invalid_status');
      expect(ledgerFor(first.number)).toHaveLength(1);
      expect(errorOf(api.draftIpc(p.id))).toBe('nothing_to_certify');
      // Progress going backwards never produces a negative certificate.
      ok(api.setBoqProgress(x2.id, 5));
      expect(errorOf(api.draftIpc(p.id))).toBe('nothing_to_certify');
      expect(api.previewIpc(data(), p.id, 5)!.thisGross).toBe(-6000000);
    });
  });
});

/* -------------------------------------------------------------------------- */
/*  B. Refusals change nothing                                                */
/* -------------------------------------------------------------------------- */

describe('B. illegal requests are refused and leave no trace', () => {
  let order: SalesOrder;
  let invoice: SalesInvoice;
  let po: PurchaseOrder;
  let mr: Requisition;
  let prj: Project;
  let boq: BoqItem;

  beforeEach(() => {
    const made = project([['R1', 1, 20000, 8000, 4000]]);
    prj = made.project;
    boq = made.items[0]!;
    as('sales');
    order = ok(api.createSalesOrder({ customerId: f.creditCustomer.id, lpoNumber: 'LPO-B', lines: [{ skuId: f.cement.id, unit: 'bag', qty: 100 }, { skuId: f.sand.id, unit: 'm3', qty: 10 }] }));
    ok(api.createDeliveryChallan(order.id, [{ lineId: order.lines[0]!.id, qty: 60 }], DISPATCH));
    invoice = ok(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }));
    as('proc');
    po = ok(api.createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: addDays(today(), 2), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 200, unitCost: 1300 }] }));
    ok(api.submitPurchaseOrder(po.id));
    as('mgr');
    ok(api.approvePurchaseOrder(po.id));
    as('site');
    mr = ok(api.createRequisition({ projectId: prj.id, boqItemId: boq.id, neededBy: today(), lines: [{ skuId: f.sand.id, qty: 30 }] }));
    as('mgr');
    ok(api.approveRequisition(mr.id));
  });

  it('over-delivery, over-issue, over-receipt, over-payment, double invoicing and stock shortfalls', () => {
    as('mgr');
    const before = fingerprint();
    const [cementLine, sandLine] = order.lines as [SalesOrder['lines'][number], SalesOrder['lines'][number]];
    refused(api.createDeliveryChallan(order.id, [{ lineId: cementLine.id, qty: 40.0001 }], DISPATCH), 'exceeds_ordered', before);
    refused(api.createDeliveryChallan(order.id, [{ lineId: cementLine.id, qty: 20 }, { lineId: cementLine.id, qty: 20 }], DISPATCH), 'invalid_lines', before);
    refused(api.createDeliveryChallan(order.id, [{ lineId: sandLine.id, qty: 0 }], DISPATCH), 'invalid_lines', before);
    refused(api.createDeliveryChallan(order.id, [{ lineId: sandLine.id, qty: -1 }], DISPATCH), 'invalid_lines', before);
    refused(api.createDeliveryChallan(order.id, [{ lineId: sandLine.id, qty: Number.NaN }], DISPATCH), 'invalid_lines', before);
    refused(api.createDeliveryChallan(order.id, [{ lineId: 'nope', qty: 1 }], DISPATCH), 'invalid_lines', before);
    refused(api.createDeliveryChallan(order.id, [{ lineId: sandLine.id, qty: 1 }], { ...DISPATCH, driverName: ' ' }), 'dispatch_details_required', before);
    refused(api.createDeliveryChallan(order.id, [{ lineId: sandLine.id, qty: 1 }], { ...DISPATCH, date: addDays(today(), 1) }), 'future_date', before);
    refused(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }), 'nothing_to_invoice', before);
    refused(api.createInvoiceFromOrder(order.id, { paymentType: 'credit', challanIds: invoice.challanIds }), 'not_found', before);
    refused(api.recordCustomerPayment(invoice.id, { amount: invoice.totals.total + 1, method: 'cash' }), 'overpayment', before);
    refused(api.recordCustomerPayment(invoice.id, { amount: 0, method: 'cash' }), 'invalid_amount', before);
    refused(api.recordCustomerPayment(invoice.id, { amount: -5, method: 'cash' }), 'invalid_amount', before);
    refused(api.recordCustomerPayment(invoice.id, { amount: 10.5, method: 'cash' }), 'invalid_amount', before);
    refused(api.recordCustomerPayment(invoice.id, { amount: 1000, method: 'cash', date: addDays(today(), 1) }), 'future_date', before);
    refused(api.recordCustomerPayment(invoice.id, { amount: 1000, method: 'cash', date: addDays(today(), -1) }), 'invalid_date', before);
    refused(api.receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 200.0001 }], { supplierInvoiceNo: 'X' }), 'exceeds_outstanding', before);
    refused(api.receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 10 }], { supplierInvoiceNo: '' }), 'supplier_invoice_required', before);
    refused(api.receiveGoods(po.id, [], { supplierInvoiceNo: 'X' }), 'invalid_lines', before);
    refused(api.issueRequisition(mr.id, [{ lineId: mr.lines[0]!.id, qty: 30.0001 }]), 'exceeds_requested', before);
    // Sand: 100 on hand. A challan for 10 is fine on its own, but not 71 + the requisition's 30 … each is checked on its own.
    refused(api.adjustStock(f.sand.id, -100.0001, 'lost'), 'insufficient_stock:AGG-SND-W', before);
    refused(api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'trip', qty: 5.01 }], payment: { method: 'cash' } }), 'insufficient_stock:AGG-SND-W', before);
    // The same SKU on two lines is summed before the stock check (60 + 41 > 100).
    refused(api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 60 }, { skuId: f.sand.id, unit: 'trip', qty: 2.05 }], payment: { method: 'cash' } }), 'insufficient_stock:AGG-SND-W', before);
    refused(api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } }), 'invalid_unit', before);
    refused(api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 1, unitPrice: 4500.5 }], payment: { method: 'cash' } }), 'invalid_lines', before);
    refused(api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 1, discountPct: 100.01 }], payment: { method: 'cash' } }), 'invalid_lines', before);
    refused(api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 1 }], payment: { method: 'cash', tendered: 4724 } }), 'insufficient_tender', before);
    refused(api.counterSale({ lines: [], payment: { method: 'cash' } }), 'invalid_lines', before);
    refused(api.recordProjectExpense(prj.id, { type: 'material', amount: 100.25, reference: 'X', description_en: 'x', description_ar: 'س' }), 'invalid_amount', before);
    refused(api.setSupplierPrice({ supplierId: f.supplier.id, skuId: f.cement.id, unitCost: 1299.9 }), 'invalid_amount', before);
    refused(api.proposeVariation({ projectId: prj.id, amount: 0.5, description_en: 'x', description_ar: 'س' }), 'invalid_amount', before);
    refused(api.addSiteLog({ projectId: prj.id, weather: 'clear', progress_en: 'x', progress_ar: 'س', manpower: [{ trade: 'mason', count: 1.5, hours: 8, dailyRate: 9500 }] }), 'invalid_input', before);
    refused(api.addSiteLog({ projectId: prj.id, weather: 'clear', progress_en: 'x', progress_ar: 'س', manpower: [{ trade: 'mason', count: 2, hours: 8, dailyRate: 9500.5 }] }), 'invalid_input', before);
    refused(api.setBoqProgress(boq.id, 100.5), 'invalid_input', before);
    refused(api.setBoqProgress(boq.id, -0.1), 'invalid_input', before);
  });

  it('stock can be sold down to exactly zero and not one unit further, across every outflow', () => {
    as('mgr');
    // Sand: 100 m³. Issue the requisition (30), sell 3 trips (60), deliver the order's 10 → 0.
    ok(api.issueRequisition(mr.id));
    ok(api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'trip', qty: 3 }], payment: { method: 'cash' } }));
    ok(api.createDeliveryChallan(order.id, [{ lineId: order.lines[1]!.id, qty: 10 }], DISPATCH));
    expect(sku(f.sand.id).stockQty).toBe(0);
    const before = fingerprint();
    refused(api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 0.0001 }], payment: { method: 'cash' } }), 'insufficient_stock:AGG-SND-W', before);
    refused(api.adjustStock(f.sand.id, -0.0001, 'lost'), 'insufficient_stock:AGG-SND-W', before);
    const movements = api.skuMovements(data(), f.sand.id);
    expect(movements.every((m) => m.balanceAfter >= 0)).toBe(true);
    expect(movements[0]!.balanceAfter).toBe(0);
    // Stock found again comes back at the average cost and is a negative cost in the ledger.
    const found = ok(api.adjustStock(f.sand.id, 2.5, 'found'));
    expect(found).toMatchObject({ qty: 2.5, value: 8000, balanceAfter: 2.5 });
    expect(sumLedger(ledgerFor(found.ref))).toEqual({ amount: -8000, vat: 0 });
  });

  it('voids net the ledger to zero, give counter stock back and can never be repeated', () => {
    as('sales');
    const sale = ok(api.counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 12 }, { skuId: f.rebar.id, unit: 'bar', qty: 7 }], payment: { method: 'cash' } }));
    expect(errorOf(api.voidInvoice(sale.id, 'mistake'))).toBe('forbidden');
    as('mgr');
    expect(errorOf(api.voidInvoice(sale.id, '  '))).toBe('reason_required');
    const voided = ok(api.voidInvoice(sale.id, 'Wrong customer'));
    expect(voided.status).toBe('void');
    expect(sumLedger(ledgerFor(sale.number))).toEqual({ amount: 0, vat: 0 });
    expect(ledgerFor(sale.number)).toHaveLength(4);
    expect(sku(f.cement.id)).toMatchObject({ stockQty: 940, avgCost: 1270 }); // 1000 − 60 delivered; the 12 are back
    expect(sku(f.rebar.id)).toMatchObject({ stockQty: 500, avgCost: 2300 });
    expect(errorOf(api.voidInvoice(sale.id, 'again'))).toBe('invalid_status');
    expect(errorOf(api.recordCustomerPayment(sale.id, { amount: 1, method: 'cash' }))).toBe('invalid_status');
    expect(ledgerFor(sale.number)).toHaveLength(4);

    // A credit invoice with a receipt against it cannot be voided; without one it can, and the delivery is invoiceable again.
    as('sales');
    ok(api.recordCustomerPayment(invoice.id, { amount: 1000, method: 'cash' }));
    as('mgr');
    expect(errorOf(api.voidInvoice(invoice.id, 'x'))).toBe('has_payments');
    const dc = ok(api.createDeliveryChallan(order.id, [{ lineId: order.lines[1]!.id, qty: 4 }], DISPATCH));
    const second = ok(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }));
    expect(second.challanIds).toEqual([dc.id]);
    ok(api.voidInvoice(second.id, 'Wrong LPO reference'));
    expect(sumLedger(ledgerFor(second.number))).toEqual({ amount: 0, vat: 0 });
    expect(sku(f.sand.id).stockQty).toBe(96); // goods stay delivered
    const again = ok(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }));
    expect(again.totals.total).toBe(second.totals.total);
    expect(again.number).not.toBe(second.number);
    // Receivables and daily sales ignore the void documents.
    expect(api.customerBalance(data(), f.creditCustomer.id)).toBe(invoice.totals.total - 1000 + again.totals.total);
    const todayRow = api.todaySales(data());
    expect(todayRow.total).toBe(invoice.totals.taxable + again.totals.taxable);
    expect(todayRow.counterCount).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/*  C. Status machines                                                        */
/* -------------------------------------------------------------------------- */

describe('C. status machines reject illegal transitions', () => {
  it('quotation → order → challan → invoice', () => {
    as('sales');
    const q = ok(api.createQuotation({ customerId: f.creditCustomer.id, validUntil: addDays(today(), 5), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }] }));
    expect(errorOf(api.acceptQuotation(q.id, {}))).toBe('lpo_required');
    ok(api.sendQuotation(q.id));
    expect(errorOf(api.sendQuotation(q.id))).toBe('invalid_status');
    const so = ok(api.acceptQuotation(q.id, { lpoNumber: 'LPO-Q' }));
    for (const again of [() => api.acceptQuotation(q.id, { lpoNumber: 'LPO-Q' }), () => api.sendQuotation(q.id), () => api.rejectQuotation(q.id), () => api.updateQuotation(q.id, { notes: 'x' })]) {
      expect(errorOf(again())).toBe('invalid_status');
    }
    expect(data().salesOrders.filter((o) => o.quotationId === q.id)).toHaveLength(1);
    expect(errorOf(api.createInvoiceFromOrder(so.id, { paymentType: 'credit' }))).toBe('nothing_to_invoice');
    expect(errorOf(api.closeSalesOrder(so.id))).toBe('invalid_status');
    ok(api.cancelSalesOrder(so.id, 'Customer changed plans'));
    expect(errorOf(api.cancelSalesOrder(so.id, 'again'))).toBe('invalid_status');
    expect(errorOf(api.createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 1 }], DISPATCH))).toBe('invalid_status');
    expect(errorOf(api.createInvoiceFromOrder(so.id, { paymentType: 'credit' }))).toBe('invalid_status');

    const rejected = ok(api.createQuotation({ customerId: f.cashCustomer.id, validUntil: today(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }] }));
    ok(api.rejectQuotation(rejected.id, 'Too expensive'));
    expect(errorOf(api.acceptQuotation(rejected.id, {}))).toBe('invalid_status');

    const so2 = ok(api.createSalesOrder({ customerId: f.cashCustomer.id, lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }] }));
    ok(api.createDeliveryChallan(so2.id, [{ lineId: so2.lines[0]!.id, qty: 10 }], DISPATCH));
    expect(errorOf(api.cancelSalesOrder(so2.id, 'x'))).toBe('has_deliveries');
    expect(errorOf(api.createInvoiceFromOrder(so2.id, { paymentType: 'credit' }))).toBe('credit_not_allowed');
    expect(errorOf(api.closeSalesOrder(so2.id))).toBe('uninvoiced_deliveries');
    const inv = ok(api.createInvoiceFromOrder(so2.id, { paymentType: 'cash', paymentMethod: 'card' }));
    expect(inv).toMatchObject({ status: 'paid', paidAmount: inv.totals.total });
    expect(data().salesOrders.find((o) => o.id === so2.id)!.status).toBe('closed');
    expect(errorOf(api.createDeliveryChallan(so2.id, [{ lineId: so2.lines[0]!.id, qty: 1 }], DISPATCH))).toBe('invalid_status');
    expect(errorOf(api.recordCustomerPayment(inv.id, { amount: 1, method: 'cash' }))).toBe('invalid_status');
  });

  it('purchase order, requisition, project, equipment and subcontract', () => {
    as('proc');
    const po = ok(api.createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: today(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10, unitCost: 1300 }] }));
    const receive = () => api.receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 5 }], { supplierInvoiceNo: 'INV' });
    expect(errorOf(receive())).toBe('invalid_status'); // draft
    as('mgr');
    expect(errorOf(api.approvePurchaseOrder(po.id))).toBe('invalid_status'); // not submitted
    as('proc');
    ok(api.submitPurchaseOrder(po.id));
    expect(errorOf(api.submitPurchaseOrder(po.id))).toBe('invalid_status');
    expect(errorOf(api.updatePurchaseOrder(po.id, { notes: 'x' }))).toBe('invalid_status');
    expect(errorOf(receive())).toBe('invalid_status'); // pending approval
    expect(errorOf(api.approvePurchaseOrder(po.id))).toBe('forbidden');
    as('mgr');
    ok(api.approvePurchaseOrder(po.id));
    expect(errorOf(api.approvePurchaseOrder(po.id))).toBe('invalid_status');
    expect(errorOf(api.rejectPurchaseOrder(po.id, 'late'))).toBe('invalid_status');
    ok(receive());
    expect(errorOf(api.cancelPurchaseOrder(po.id, 'x'))).toBe('invalid_status'); // goods received
    ok(receive());
    expect(errorOf(receive())).toBe('invalid_status'); // fully received
    expect(errorOf(api.closePurchaseOrder(po.id, 'x'))).toBe('invalid_status');

    const made = project([['S1', 1, 1000, 400, 200]], { status: 'planning' });
    as('site');
    const raise = () => api.createRequisition({ projectId: made.project.id, neededBy: today(), lines: [{ skuId: f.cement.id, qty: 5 }] });
    expect(errorOf(raise())).toBe('project_not_active'); // planning
    as('mgr');
    expect(errorOf(api.setProjectStatus(made.project.id, 'completed'))).toBe('invalid_status');
    expect(errorOf(api.setProjectStatus(made.project.id, 'closed'))).toBe('invalid_status');
    expect(errorOf(api.draftIpc(made.project.id))).toBe('project_not_billable');
    ok(api.setProjectStatus(made.project.id, 'active'));
    expect(errorOf(api.setProjectStatus(made.project.id, 'planning'))).toBe('invalid_status');
    as('site');
    const mr = ok(raise());
    as('store');
    expect(errorOf(api.issueRequisition(mr.id))).toBe('invalid_status'); // not approved yet
    expect(errorOf(api.approveRequisition(mr.id))).toBe('forbidden');
    as('mgr');
    ok(api.setProjectStatus(made.project.id, 'on_hold'));
    ok(api.approveRequisition(mr.id));
    expect(errorOf(api.approveRequisition(mr.id))).toBe('invalid_status');
    expect(errorOf(api.rejectRequisition(mr.id, 'x'))).toBe('invalid_status');
    as('store');
    expect(errorOf(api.issueRequisition(mr.id))).toBe('project_not_active'); // on hold
    as('site');
    expect(errorOf(raise())).toBe('project_not_active');
    expect(errorOf(api.addSiteLog({ projectId: made.project.id, weather: 'clear', progress_en: 'x', progress_ar: 'س', manpower: [] }))).toBe('project_not_active');
    as('mgr');
    ok(api.setProjectStatus(made.project.id, 'active'));
    as('store');
    ok(api.issueRequisition(mr.id));
    expect(errorOf(api.issueRequisition(mr.id))).toBe('invalid_status');
    as('site');
    expect(errorOf(api.cancelRequisition(mr.id))).toBe('invalid_status');
    ok(api.addSiteLog({ projectId: made.project.id, weather: 'clear', progress_en: 'x', progress_ar: 'س', manpower: [] }));
    expect(errorOf(api.addSiteLog({ projectId: made.project.id, weather: 'clear', progress_en: 'x', progress_ar: 'س', manpower: [] }))).toBe('duplicate_site_log');

    // A machine is on one site at a time.
    as('mgr');
    const machine = ok(api.addEquipment({ code: 'EQ-X', name_en: 'Compactor', name_ar: 'دكاكة', type: 'compactor', ownership: 'owned', dailyRate: 7000 }));
    const a1 = ok(api.allocateEquipment({ equipmentId: machine.id, projectId: made.project.id }));
    expect(errorOf(api.allocateEquipment({ equipmentId: machine.id, projectId: made.project.id }))).toBe('equipment_unavailable');
    expect(errorOf(api.setEquipmentStatus(machine.id, 'maintenance'))).toBe('equipment_unavailable');
    as('site');
    const request = ok(api.requestEquipment({ equipmentId: machine.id, projectId: made.project.id }));
    expect(errorOf(api.approveEquipmentRequest(request.id))).toBe('forbidden');
    as('mgr');
    expect(errorOf(api.approveEquipmentRequest(request.id))).toBe('equipment_unavailable');
    ok(api.releaseEquipment(a1.id));
    ok(api.approveEquipmentRequest(request.id));
    expect(errorOf(api.approveEquipmentRequest(request.id))).toBe('invalid_status');
    expect(errorOf(api.rejectEquipmentRequest(request.id, 'x'))).toBe('invalid_status');

    // Subcontract: cannot close before it is complete and paid.
    as('qs');
    const sub = ok(api.addSubcontractor({ name_en: 'Sub', name_ar: 'مقاول', trade_en: 'Paint', trade_ar: 'دهان', phone: '+968 9000 2222', vatRegistered: false }));
    const swo = ok(api.createSubcontractOrder({ projectId: made.project.id, subcontractorId: sub.id, value: 100000, retentionPct: 10, scope_en: 'Paint', scope_ar: 'دهان' }));
    expect(errorOf(api.closeSubcontractOrder(swo.id))).toBe('invalid_status');
    const cert = ok(api.certifySubcontractPayment(swo.id, { grossAmount: 100000, reference: 'A1' }));
    ok(api.updateSubcontractProgress(swo.id, 100));
    expect(errorOf(api.closeSubcontractOrder(swo.id))).toBe('unpaid_certificates');
    ok(api.recordSubcontractPayment(cert.id, { amount: 90000, method: 'cheque' }));
    expect(errorOf(api.recordSubcontractPayment(cert.id, { amount: 1, method: 'cheque' }))).toBe('invalid_status');
    expect(ok(api.closeSubcontractOrder(swo.id))).toMatchObject({ status: 'closed', retentionReleased: 10000 });
    expect(errorOf(api.closeSubcontractOrder(swo.id))).toBe('invalid_status');
    expect(errorOf(api.certifySubcontractPayment(swo.id, { grossAmount: 1, reference: 'A2' }))).toBe('invalid_status');
    expect(errorOf(api.updateSubcontractProgress(swo.id, 50))).toBe('invalid_status');

    // A project cannot be closed while retention is held or a certificate is open.
    as('qs');
    ok(api.setBoqProgress(made.items[0]!.id, 50));
    const ipc = ok(api.draftIpc(made.project.id));
    ok(api.submitIpc(ipc.id));
    ok(api.certifyIpc(ipc.id));
    as('mgr');
    ok(api.setProjectStatus(made.project.id, 'completed'));
    expect(errorOf(api.setProjectStatus(made.project.id, 'closed'))).toBe('retention_outstanding');
    expect(errorOf(api.setProjectStatus(made.project.id, 'active'))).toBe('invalid_status');
  });
});

/* -------------------------------------------------------------------------- */
/*  D. Roles — signed in through the real login                               */
/* -------------------------------------------------------------------------- */

type Staff = 'mgr' | 'sales' | 'proc' | 'store' | 'site' | 'qs';
const CREDENTIALS: Record<Staff | 'owner', [string, string]> = {
  mgr: ['CN-2001', 'Build@2026'],
  sales: ['CN-2002', 'Sales@2026'],
  proc: ['CN-2003', 'Procure@2026'],
  store: ['CN-2004', 'Store@2026'],
  site: ['CN-2005', 'Site@2026'],
  qs: ['CN-2006', 'Survey@2026'],
  owner: ['DH-0001', 'Darwas@2026'],
};
function signIn(who: Staff | 'owner'): void {
  logout();
  const [id, password] = CREDENTIALS[who];
  ok(login('construction', id, password));
}

describe('D. role checks cannot be bypassed', () => {
  it('department staff are refused everything outside their brief; the manager and the owner pass', () => {
    const made = project([['Q1', 1, 50000, 20000, 10000]]);
    as('mgr');
    const machine = ok(api.addEquipment({ code: 'EQ-R', name_en: 'Loader', name_ar: 'شيول', type: 'loader', ownership: 'owned', dailyRate: 30000 }));
    const sub = ok(api.addSubcontractor({ name_en: 'Sub', name_ar: 'مقاول', trade_en: 'MEP', trade_ar: 'كهروميكانيك', phone: '+968 9000 3333', vatRegistered: false }));
    const quotationInput = { customerId: f.cashCustomer.id, validUntil: addDays(today(), 3), lines: [{ skuId: f.cement.id, unit: 'bag' as const, qty: 1 }] };
    const projectInput = { ...made.project, status: 'active' as const };
    const skuInput = (n: number) => ({ code: `NEW-${n}`, name_en: 'New', name_ar: 'جديد', category: 'hardware' as const, baseUnit: 'pcs' as const, retailPrice: 1000, wholesalePrice: 900, minStock: 0, reorderQty: 0 });
    let n = 0;

    /**
     * Each probe is an action that would SUCCEED for an authorised user on fresh state; the list beside it is who
     * the product brief authorises (the manager and the owner always are).
     */
    const probes: { name: string; allowed: Staff[]; run: () => Result<unknown, string> }[] = [
      { name: 'addSku', allowed: ['store'], run: () => api.addSku(skuInput(++n)) },
      { name: 'updateSku', allowed: ['store'], run: () => api.updateSku(f.exempt.id, { minStock: 6 }) },
      { name: 'adjustStock', allowed: ['store'], run: () => api.adjustStock(f.exempt.id, 1, 'found') },
      { name: 'addCustomer (cash)', allowed: ['sales'], run: () => api.addCustomer({ name_en: 'C', name_ar: 'ع', address_en: '', address_ar: '', type: 'cash', priceTier: 'retail', phone: '9' }) },
      { name: 'addCustomer (credit)', allowed: [], run: () => api.addCustomer({ name_en: 'C', name_ar: 'ع', address_en: '', address_ar: '', type: 'credit', priceTier: 'retail', phone: '9', creditLimit: 1000 }) },
      { name: 'updateCustomer (limit)', allowed: [], run: () => api.updateCustomer(f.creditCustomer.id, { creditLimit: f.creditCustomer.creditLimit + ++n }) },
      { name: 'createQuotation', allowed: ['sales'], run: () => api.createQuotation(quotationInput) },
      { name: 'createSalesOrder', allowed: ['sales'], run: () => api.createSalesOrder({ customerId: f.cashCustomer.id, lines: quotationInput.lines }) },
      { name: 'counterSale', allowed: ['sales'], run: () => api.counterSale({ lines: quotationInput.lines, payment: { method: 'cash' } }) },
      { name: 'addSupplier', allowed: ['proc'], run: () => api.addSupplier({ name_en: 'S', name_ar: 'م', address_en: '', address_ar: '', phone: '9', vatRegistered: true, paymentTermsDays: 30, categories: ['cement'], leadTimeDays: 1 }) },
      { name: 'setSupplierPrice', allowed: ['proc'], run: () => api.setSupplierPrice({ supplierId: f.supplier.id, skuId: f.cement.id, unitCost: 1250 }) },
      { name: 'createPurchaseOrder', allowed: ['proc'], run: () => api.createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: today(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }] }) },
      { name: 'createProject', allowed: ['qs'], run: () => api.createProject(projectInput) },
      { name: 'updateProject', allowed: ['qs'], run: () => api.updateProject(made.project.id, { clientContact: `Contact ${++n}` }) },
      { name: 'addBoqItem', allowed: ['qs'], run: () => api.addBoqItem(made.project.id, { code: `Z${++n}`, section_en: 'S', section_ar: 'ق', description_en: 'D', description_ar: 'و', unit: 'ls', quantity: 1, rate: 1000, budget: { material: 0, labor: 0, equipment: 0, subcontract: 0 } }) },
      { name: 'setBoqProgress', allowed: ['qs'], run: () => api.setBoqProgress(made.items[0]!.id, 1) },
      { name: 'recordProjectExpense', allowed: ['qs'], run: () => api.recordProjectExpense(made.project.id, { type: 'other', amount: 1000, reference: 'R', description_en: 'Permit', description_ar: 'تصريح' }) },
      { name: 'createRequisition', allowed: ['site'], run: () => api.createRequisition({ projectId: made.project.id, neededBy: today(), lines: [{ skuId: f.cement.id, qty: 1 }] }) },
      { name: 'requestEquipment', allowed: ['site'], run: () => api.requestEquipment({ equipmentId: machine.id, projectId: made.project.id }) },
      { name: 'addEquipment', allowed: [], run: () => api.addEquipment({ code: `EQ-${++n}`, name_en: 'M', name_ar: 'م', type: 'other', ownership: 'owned', dailyRate: 1000 }) },
      { name: 'addSubcontractor', allowed: ['qs'], run: () => api.addSubcontractor({ name_en: 'S', name_ar: 'م', trade_en: 'T', trade_ar: 'ت', phone: '9', vatRegistered: false }) },
      { name: 'createSubcontractOrder', allowed: ['qs'], run: () => api.createSubcontractOrder({ projectId: made.project.id, subcontractorId: sub.id, value: 1000, retentionPct: 10, scope_en: 'S', scope_ar: 'ن' }) },
      { name: 'proposeVariation', allowed: ['qs'], run: () => api.proposeVariation({ projectId: made.project.id, amount: 1000, description_en: 'V', description_ar: 'ت' }) },
      { name: 'recordAdvanceReceived', allowed: ['qs'], run: () => api.recordAdvanceReceived(made.project.id, { amount: 1, method: 'cash' }) },
    ];

    const everyone: Staff[] = ['sales', 'proc', 'store', 'site', 'qs'];
    for (const probe of probes) {
      for (const who of everyone) {
        signIn(who);
        const before = fingerprint();
        const result = probe.run();
        if (probe.allowed.includes(who)) {
          expect(result.ok, `${probe.name} as ${who} should be allowed`).toBe(true);
        } else {
          expect(result.ok ? 'ok' : result.error, `${probe.name} as ${who}`).toBe(probe.name.includes('credit') || probe.name.includes('limit') ? (who === 'sales' ? 'credit_terms_manager_only' : 'forbidden') : 'forbidden');
          expect(fingerprint(), `${probe.name} as ${who} left a trace`).toBe(before);
        }
      }
      signIn('mgr');
      expect(probe.run().ok, `${probe.name} as manager`).toBe(true);
      signIn('owner');
      expect(probe.run().ok, `${probe.name} as owner`).toBe(true);
      // Signed out, or signed in to another department: nothing works.
      logout();
      expect(errorOf(probe.run())).toBe('forbidden');
      ok(login('logistics', 'LG-1001', 'Logistics@2026'));
      expect(errorOf(probe.run()), `${probe.name} as the logistics manager`).toBe('forbidden');
    }
    expect(verifyAuditChain().valid).toBe(true);
  });

  it('approvals, voids and issues: only the roles the brief names', () => {
    const made = project([['Q1', 1, 50000, 20000, 10000]]);
    as('proc');
    const po = ok(api.createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: today(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10, unitCost: 1300 }] }));
    ok(api.submitPurchaseOrder(po.id));
    as('site');
    const mr = ok(api.createRequisition({ projectId: made.project.id, neededBy: today(), lines: [{ skuId: f.cement.id, qty: 4 }] }));
    as('qs');
    const vo = ok(api.proposeVariation({ projectId: made.project.id, amount: 5000, description_en: 'V', description_ar: 'ت' }));
    ok(api.setBoqProgress(made.items[0]!.id, 20));
    const ipc = ok(api.draftIpc(made.project.id));
    as('sales');
    const sale = ok(api.counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 2 }], payment: { method: 'cash' } }));
    const so = ok(api.createSalesOrder({ customerId: f.cashCustomer.id, lines: [{ skuId: f.cement.id, unit: 'bag', qty: 6 }] }));

    const denied = (who: Staff[], run: () => Result<unknown, string>, label: string) => {
      for (const w of who) {
        signIn(w);
        const before = fingerprint();
        expect(errorOf(run()), `${label} as ${w}`).toBe('forbidden');
        expect(fingerprint()).toBe(before);
      }
    };
    const all: Staff[] = ['sales', 'proc', 'store', 'site', 'qs'];
    denied(all, () => api.approvePurchaseOrder(po.id), 'approvePurchaseOrder');
    denied(all, () => api.rejectPurchaseOrder(po.id, 'no'), 'rejectPurchaseOrder');
    denied(all, () => api.approveRequisition(mr.id), 'approveRequisition');
    denied(all, () => api.rejectRequisition(mr.id, 'no'), 'rejectRequisition');
    denied(all, () => api.approveVariation(vo.id), 'approveVariation');
    denied(all, () => api.rejectVariation(vo.id, 'no'), 'rejectVariation');
    denied(all, () => api.voidInvoice(sale.id, 'no'), 'voidInvoice');
    denied(['sales', 'proc', 'store', 'site'], () => api.submitIpc(ipc.id), 'submitIpc');
    denied(['sales', 'proc', 'store', 'site'], () => api.draftIpc(made.project.id), 'draftIpc');
    denied(['proc', 'site', 'qs'], () => api.createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 1 }], DISPATCH), 'createDeliveryChallan');
    denied(['proc', 'store', 'site', 'qs'], () => api.createInvoiceFromOrder(so.id, { paymentType: 'cash' }), 'createInvoiceFromOrder');
    denied(['sales', 'site', 'qs'], () => api.receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 1 }], { supplierInvoiceNo: 'X' }), 'receiveGoods');

    signIn('mgr');
    ok(api.approvePurchaseOrder(po.id));
    ok(api.approveRequisition(mr.id));
    ok(api.approveVariation(vo.id));
    denied(['sales', 'proc', 'site', 'qs'], () => api.issueRequisition(mr.id), 'issueRequisition');
    signIn('store');
    ok(api.issueRequisition(mr.id));
    ok(api.receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 10 }], { supplierInvoiceNo: 'X' }));
    ok(api.createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 6 }], DISPATCH));
    const bill = data().supplierBills[0]!;
    denied(['sales', 'store', 'site', 'qs'], () => api.recordSupplierPayment(bill.id, { amount: 1, method: 'cash' }), 'recordSupplierPayment');
    signIn('proc');
    ok(api.recordSupplierPayment(bill.id, { amount: 1, method: 'cash' }));
    signIn('qs');
    ok(api.submitIpc(ipc.id));
    ok(api.certifyIpc(ipc.id));
    denied(['sales', 'proc', 'store', 'site'], () => api.recordIpcPayment(ipc.id, { amount: 1, method: 'cash' }), 'recordIpcPayment');
    denied(['sales', 'proc', 'store', 'site'], () => api.releaseRetention(made.project.id, 'practical_completion'), 'releaseRetention');
  });

  it('a credit-limit override needs a manager: flag, PIN of a manager of THIS division, nothing else', () => {
    signIn('sales');
    // Limit 5,000.000. Order: 40 t rebar wholesale = 40 × 232.500 = 9,300.000 + 5 % = 9,765.000
    const big = { customerId: f.creditCustomer.id, lpoNumber: 'LPO-BIG', lines: [{ skuId: f.rebar.id, unit: 'ton' as const, qty: 4 }, { skuId: f.cement.id, unit: 'ton' as const, qty: 30 }] };
    // 4 t rebar = 930.000; 30 t cement = 30 × 27.600 = 828.000; net 1,758.000; VAT 87.900; total 1,845.900 — under the limit.
    const first = ok(api.createSalesOrder(big));
    expect(first.totals.total).toBe(1845900);
    ok(api.createSalesOrder(big)); // 3,691.800 used
    const before = fingerprint();
    // Third: 5,537.700 > 5,000.000 → refused, with every bypass a sales officer could try.
    refused(api.createSalesOrder(big), 'credit_limit_exceeded', before);
    refused(api.createSalesOrder(big, { managerOverride: true }), 'credit_limit_exceeded', before);
    refused(api.createSalesOrder(big, { managerPin: '0000' }), 'credit_limit_exceeded', before);
    refused(api.createSalesOrder(big, { managerPin: '1313' }), 'credit_limit_exceeded', before); // logistics manager's PIN
    refused(api.createSalesOrder(big, { managerPin: '1234' }), 'credit_limit_exceeded', before); // restaurant manager's PIN
    refused(api.createSalesOrder(big, { managerPin: '' }), 'credit_limit_exceeded', before);
    expect(api.customerCreditStatus(data(), f.creditCustomer.id, 1845900)).toMatchObject({
      limit: 5000000, receivables: 0, openOrders: 3691800, used: 3691800, available: 1308200, wouldBe: 5537700, wouldExceed: true, exceededBy: 537700,
    });
    // The division manager's PIN, typed at the sales officer's screen, approves it — and is audited once.
    const audits = auditCount();
    const approved = ok(api.createSalesOrder(big, { managerPin: '4263' }));
    expect(approved.creditOverride).toMatchObject({ approvedBy: 'CN-2001', limit: 5000000, exposureBefore: 3691800, exceededBy: 537700 });
    expect(approved.createdBy).toBe('CN-2002');
    expect(auditCount()).toBe(audits + 1);
    const entry = useAudit.getState().entries.at(-1)!;
    expect(entry).toMatchObject({ action: 'approve', entity: 'sales_order', entityId: approved.number, actorId: 'CN-2002' });
    expect(entry.meta).toMatchObject({ creditOverride: true, approvedBy: 'CN-2001', exceededBy: 537700 });
    // The owner's PIN works too; an order within the limit never records an override.
    expect(ok(api.createSalesOrder(big, { managerPin: '9999' })).creditOverride).toMatchObject({ approvedBy: 'DH-0001' });
    const small = ok(api.createSalesOrder({ customerId: f.cashCustomer.id, lines: big.lines }, { managerOverride: true }));
    expect(small.creditOverride).toBeUndefined();
  });
});

/* -------------------------------------------------------------------------- */
/*  E + F. One working month: audit trail and ledger integrity                */
/* -------------------------------------------------------------------------- */

describe('E/F. a scripted month keeps the audit trail and the ledger exact', () => {
  it('writes exactly one audit entry per successful action, and the ledger equals the documents', () => {
    const made = project([['W1', 10, 2000, 6000, 3000], ['W2', 1, 30000, 10000, 5000]], { contractValue: omr(50000), retentionCapPct: 5 });
    const [w1, w2] = made.items as [BoqItem, BoqItem];
    const baseline = auditCount();
    let successes = 0;
    const run = <T>(who: Parameters<typeof as>[0], action: () => Result<T, string>): T => {
      as(who);
      const before = auditCount();
      const value = ok(action());
      expect(auditCount(), 'one audit entry per successful action').toBe(before + 1);
      const entry = useAudit.getState().entries.at(-1)!;
      expect(entry.workspace).toBe('construction');
      expect(entry.summary_en.length).toBeGreaterThan(8);
      expect(/[؀-ۿ]/.test(entry.summary_ar)).toBe(true);
      successes += 1;
      return value;
    };

    // Trading.
    const q = run('sales', () => api.createQuotation({ customerId: f.creditCustomer.id, validUntil: addDays(today(), 7), lines: [{ skuId: f.cement.id, unit: 'pallet', qty: 5, discountPct: 2.5 }, { skuId: f.exempt.id, unit: 'pcs', qty: 4 }] }));
    run('sales', () => api.updateQuotation(q.id, { notes: 'Delivery to site' }));
    run('sales', () => api.sendQuotation(q.id));
    const so = run('sales', () => api.acceptQuotation(q.id, { lpoNumber: 'LPO-900', lpoDate: today() }));
    const dc = run('store', () => api.createDeliveryChallan(so.id, so.lines.map((l) => ({ lineId: l.id, qty: l.qty })), DISPATCH));
    const inv = run('sales', () => api.createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    run('sales', () => api.recordCustomerPayment(inv.id, { amount: 100000, method: 'cheque', reference: 'CHQ-1' }));
    const cs1 = run('sales', () => api.counterSale({ customerId: f.cashCustomer.id, lines: [{ skuId: f.rebar.id, unit: 'bar', qty: 33 }], payment: { method: 'card', reference: 'POS-9' } }));
    const cs2 = run('sales', () => api.counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 1.25 }], payment: { method: 'cash', tendered: 6000 } }));
    run('mgr', () => api.voidInvoice(cs2.id, 'Customer returned the sand'));
    const adj = run('store', () => api.adjustStock(f.cement.id, -3, 'damaged', 'Torn bags'));
    run('mgr', () => api.updateSku(f.cement.id, { retailPrice: 1500 }));
    run('mgr', () => api.updateCustomer(f.creditCustomer.id, { creditLimit: omr(6000) }));

    // Procurement.
    run('proc', () => api.setSupplierPrice({ supplierId: f.supplier.id, skuId: f.rebar.id, unitCost: 2350 }));
    const po = run('proc', () => api.createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: addDays(today(), 4), lines: [{ skuId: f.rebar.id, unit: 'ton', qty: 2 }] }));
    run('proc', () => api.submitPurchaseOrder(po.id));
    run('mgr', () => api.approvePurchaseOrder(po.id));
    const grn = run('store', () => api.receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 1.2 }], { supplierInvoiceNo: 'TI-1' }));
    run('proc', () => api.closePurchaseOrder(po.id, 'Supplier out of stock'));
    const bill = data().supplierBills.find((b) => b.grnId === grn.id)!;
    run('proc', () => api.recordSupplierPayment(bill.id, { amount: bill.total, method: 'bank_transfer' }));

    // Contracting.
    const mr = run('site', () => api.createRequisition({ projectId: made.project.id, boqItemId: w1.id, neededBy: addDays(today(), 1), lines: [{ skuId: f.cement.id, qty: 1, unit: 'pallet' }, { skuId: f.sand.id, qty: 6 }] }));
    run('mgr', () => api.approveRequisition(mr.id));
    run('store', () => api.issueRequisition(mr.id, [{ lineId: mr.lines[0]!.id, qty: 40 }]));
    run('store', () => api.closeRequisition(mr.id));
    const log = run('site', () => api.addSiteLog({ projectId: made.project.id, weather: 'windy', progress_en: 'Footings cast', progress_ar: 'صب القواعد', manpower: [{ trade: 'carpenter', count: 4, hours: 9, dailyRate: omr(9), boqItemId: w1.id }], progressUpdates: [{ boqItemId: w1.id, progressPct: 40 }] }));
    run('site', () => api.updateSiteLog(log.id, { issues_en: 'Pump late', issues_ar: 'تأخر المضخة' }));
    const machine = run('mgr', () => api.addEquipment({ code: 'EQ-M', name_en: 'Pump', name_ar: 'مضخة', type: 'pump', ownership: 'rented', dailyRate: omr(95), rentedFrom: 'Sur Plant Hire' }));
    const alloc = run('mgr', () => api.allocateEquipment({ equipmentId: machine.id, projectId: made.project.id, boqItemId: w2.id, from: addDays(today(), -1) }));
    run('site', () => api.releaseEquipment(alloc.id));
    const sub = run('qs', () => api.addSubcontractor({ name_en: 'Sur Waterproofing', name_ar: 'صور للعزل', trade_en: 'Waterproofing', trade_ar: 'العزل', phone: '+968 9000 4444', vatRegistered: true }));
    const swo = run('qs', () => api.createSubcontractOrder({ projectId: made.project.id, subcontractorId: sub.id, boqItemId: w2.id, value: omr(4000), retentionPct: 10, scope_en: 'Membrane', scope_ar: 'أغشية العزل' }));
    run('site', () => api.updateSubcontractProgress(swo.id, 30));
    const spc = run('qs', () => api.certifySubcontractPayment(swo.id, { grossAmount: omr(1200), reference: 'APP-1' }));
    const pex = run('qs', () => api.recordProjectExpense(made.project.id, { boqItemId: w2.id, type: 'material', amount: omr(840), vat: omr(42), reference: 'RMX-1', description_en: 'Ready-mix C30, 28 m³', description_ar: 'خرسانة جاهزة C30 بكمية 28 م³' }));
    const fee = run('qs', () => api.recordProjectExpense(made.project.id, { type: 'other', amount: omr(60), reference: 'MUN-7', description_en: 'Municipality permit', description_ar: 'تصريح البلدية' }));

    // Billing.
    run('qs', () => api.recordAdvanceReceived(made.project.id, { amount: omr(5000), method: 'bank_transfer' }));
    const vo = run('qs', () => api.proposeVariation({ projectId: made.project.id, amount: omr(1500), description_en: 'Extra manhole', description_ar: 'غرفة تفتيش إضافية' }));
    run('mgr', () => api.approveVariation(vo.id));
    run('qs', () => api.setVariationProgress(vo.id, 50));
    run('qs', () => api.setBoqProgress(w2.id, 25));
    const draft = run('qs', () => api.draftIpc(made.project.id));
    run('qs', () => api.submitIpc(draft.id));
    const ipc = run('qs', () => api.certifyIpc(draft.id));
    run('qs', () => api.recordIpcPayment(ipc.id, { amount: omr(1000), method: 'bank_transfer' }));

    expect(auditCount()).toBe(baseline + successes);
    expect(successes).toBeGreaterThanOrEqual(40);
    expect(verifyAuditChain().valid).toBe(true);
    // The trail is tamper-evident: changing one stored summary breaks the chain.
    const entries = useAudit.getState().entries;
    const forged = entries.map((e, i) => (i === entries.length - 5 ? { ...e, summary_en: `${e.summary_en}!` } : e));
    expect(verifyAuditChain(forged).valid).toBe(false);

    /* ---- ledger by document reference ---- */
    const net = (i: SalesInvoice) => i.totals.taxable + i.totals.exempt;
    // Quotation: 5 pallets × (1.380 × 40 = 55.200) = 276.000 − 2.5 % (6.900) = 269.100; 4 × 9.000 = 36.000 exempt.
    expect(inv.totals).toMatchObject({ taxable: 269100, exempt: 36000, vat: 13455, total: 318555 });
    expect(inv.cogs).toBe(200 * 1270 + 4 * 7000);
    expect(inv.challanIds).toEqual([dc.id]);
    expect(sumLedger(ledgerFor(inv.number).filter((e) => e.category === LEDGER.MATERIAL_SALES))).toEqual({ amount: 305100, vat: 13455 });
    expect(sumLedger(ledgerFor(inv.number).filter((e) => e.category === LEDGER.MATERIAL_COGS))).toEqual({ amount: 282000, vat: 0 });
    // Counter sale 33 bars × 2.600 = 85.800 + 4.290 VAT; cost 33 × 2.300 = 75.900.
    expect(cs1.totals).toMatchObject({ taxable: 85800, vat: 4290, total: 90090 });
    expect(sumLedger(ledgerFor(cs1.number).filter((e) => e.kind === 'revenue'))).toEqual({ amount: 85800, vat: 4290 });
    expect(sumLedger(ledgerFor(cs2.number))).toEqual({ amount: 0, vat: 0 });
    expect(sumLedger(ledgerFor(adj.ref))).toEqual({ amount: 3810, vat: 0 });
    // GRN: 1.2 t at list price 2.350 × 93.75 = 220.3125 → 220.313 per ton → 264.3756 → 264.376; VAT 13.2188 → 13.219
    expect(po.lines[0]!.unitCost).toBe(220313);
    expect(grn).toMatchObject({ net: 264376, vat: 13219 });
    expect(sumLedger(ledgerFor(grn.number))).toEqual({ amount: 0, vat: 13219 });
    // Requisition: 40 bags × 1.270 = 50.800 (the sand line was dropped when the requisition was closed).
    expect(sumLedger(ledgerFor(mr.number))).toEqual({ amount: 50800, vat: 0 });
    expect(sku(f.sand.id).stockQty).toBe(100);
    // Site log: 4 × 9.000 × 9/8 = 40.500.
    expect(sumLedger(ledgerFor(log.number))).toEqual({ amount: 40500, vat: 0 });
    // Pump: yesterday + today = 2 days × 95.000.
    expect(sumLedger(ledgerFor(alloc.number))).toEqual({ amount: 190000, vat: 0 });
    // Subcontract certificate 1,200.000 + 5 % input VAT.
    expect(sumLedger(ledgerFor(spc.number))).toEqual({ amount: 1200000, vat: 60000 });
    expect(sumLedger(ledgerFor(pex.ref))).toEqual({ amount: 840000, vat: 42000 });
    expect(ledgerFor(pex.ref)[0]).toMatchObject({ category: LEDGER.SITE_MATERIALS, dimension: made.project.code });
    expect(ledgerFor(fee.ref)[0]).toMatchObject({ category: LEDGER.SITE_EXPENSES, amount: 60000, vat: 0 });
    // IPC: W1 40 % of 20,000 = 8,000; W2 25 % of 30,000 = 7,500; VO 50 % of 1,500 = 750 → 16,250.000
    // advance 25 % = 4,062.500; retention 10 % = 1,625.000; net 10,562.500; VAT 812.500
    expect(ipc).toMatchObject({ thisGross: 16250000, advanceRecovery: 4062500, retention: 1625000, netCertified: 10562500, vat: 812500, totalReceivable: 11375000, status: 'certified' });
    expect(data().ipcs.find((i) => i.id === ipc.id)).toMatchObject({ status: 'partially_paid', paidAmount: 1000000 });
    expect(sumLedger(ledgerFor(ipc.number))).toEqual({ amount: 16250000, vat: 812500 });

    /* ---- nothing is posted twice: every ledger entry belongs to exactly one of the documents above ---- */
    const refs = [inv.number, cs1.number, cs2.number, adj.ref, grn.number, mr.number, log.number, alloc.number, spc.number, pex.ref, fee.ref, ipc.number];
    expect(new Set(ledger().map((e) => e.ref))).toEqual(new Set(refs));
    expect(ledger().every((e) => e.sector === 'construction' && e.source === 'live' && Number.isInteger(e.amount) && Number.isInteger(e.vat))).toBe(true);
    // Postings are stamped with whoever made them.
    expect(ledgerFor(ipc.number)[0]!.postedBy).toBe('CN-2006');
    expect(ledgerFor(cs1.number)[0]!.postedBy).toBe('CN-2002');

    /* ---- the division P&L of the month is what the documents imply ---- */
    const pnl = api.divisionPnl(ledger());
    const revenue = net(inv) + net(cs1) + ipc.thisGross;
    const cogs = inv.cogs + cs1.cogs;
    const jobCost = data().projectCosts.reduce((s, c) => s + c.amount, 0);
    expect(jobCost).toBe(50800 + 40500 + 190000 + 1200000 + 840000 + 60000);
    expect(pnl.from).toBe(startOfMonth(today()));
    expect(pnl).toMatchObject({
      revenue,
      directCost: cogs + jobCost + 3810,
      grossProfit: revenue - cogs - jobCost - 3810,
      overhead: 0,
      outputVat: 13455 + 4290 + 812500,
      inputVat: 13219 + 60000 + 42000,
    });
    const byCategory = Object.fromEntries(pnl.categories.map((c) => [c.code, c.amount]));
    expect(byCategory).toEqual({
      CONTRACT_REVENUE: 16250000, MATERIAL_SALES: 305100 + 85800, MATERIAL_COGS: 282000 + 75900, SITE_MATERIALS: 50800 + 840000,
      SITE_LABOR: 40500, EQUIPMENT: 190000, SUBCONTRACT: 1200000, SITE_EXPENSES: 60000, STOCK_ADJUSTMENT: 3810, PURCHASE_VAT: 0,
    });
    // And the project's own figures agree with the ledger's project dimension.
    const projectLedger = ledger().filter((e) => e.dimension === made.project.code && e.kind === 'direct_cost');
    expect(sumLedger(projectLedger).amount).toBe(api.projectSummary(data(), made.project.id)!.actual.total);
  });
});

/* -------------------------------------------------------------------------- */
/*  G. Long sequence: integers everywhere, persisted state included           */
/* -------------------------------------------------------------------------- */

describe('G. a long mixed sequence never produces a fractional baisa or negative stock', () => {
  it('holds through 600 actions with awkward quantities, discounts and VAT rates', () => {
    const made = project([['G1', 123.456, 78.9, 3000, 1500], ['G2', 7, 1234.567, 3000, 2000]], { contractValue: omr(18000), retentionPct: 7.5, advancePct: 12.5, advanceRecoveryPct: 33.3 });
    as('owner');
    const sub = ok(api.addSubcontractor({ name_en: 'Sub', name_ar: 'مقاول', trade_en: 'T', trade_ar: 'ت', phone: '9', vatRegistered: true }));
    const swo = ok(api.createSubcontractOrder({ projectId: made.project.id, subcontractorId: sub.id, value: omr(5000), retentionPct: 7.5, scope_en: 'S', scope_ar: 'ن' }));
    ok(api.updateCustomer(f.creditCustomer.id, { creditLimit: omr(500000) }));
    const r = seededTools(20261212);
    const skus = [f.cement, f.rebar, f.sand, f.exempt];
    const units = { [f.cement.id]: ['bag', 'ton', 'pallet'], [f.rebar.id]: ['bar', 'ton'], [f.sand.id]: ['m3', 'trip'], [f.exempt.id]: ['pcs'] } as Record<string, api.Unit[]>;
    const qty = () => r.pick([0.3333, 1, 1.75, 2.5, 3, 7, 0.0001, 11.1111]);
    const line = () => {
      const s = r.pick(skus);
      return { skuId: s.id, unit: r.pick(units[s.id]!), qty: qty(), ...(r.chance(0.4) ? { discountPct: r.pick([2.5, 7, 33.33, 12.345]) } : {}), ...(r.chance(0.2) ? { unitPrice: r.int(1, 99999) } : {}) };
    };
    const lines = () => Array.from({ length: r.int(1, 3) }, line);
    let ok_ = 0;
    const count = (result: Result<unknown, string>) => {
      if (result.ok) ok_ += 1;
    };
    for (let step = 0; step < 600; step++) {
      if (step % 37 === 0) setVat(r.chance(0.8), r.pick([5, 7.5, 12.5, 3.33]));
      const d = data();
      const dice = r.int(0, 15);
      if (dice <= 2) count(api.counterSale({ lines: lines(), payment: { method: 'cash' } }));
      else if (dice === 3) count(api.createSalesOrder({ customerId: f.creditCustomer.id, lpoNumber: 'L', lines: lines() }));
      else if (dice === 4) {
        const order = r.pick(d.salesOrders.length ? d.salesOrders : [undefined]);
        if (order) count(api.createDeliveryChallan(order.id, order.lines.map((l) => ({ lineId: l.id, qty: r.chance(0.5) ? l.qty - l.deliveredQty : (l.qty - l.deliveredQty) / 3 })).filter((l) => l.qty > 0), DISPATCH));
      } else if (dice === 5) {
        const order = r.pick(d.salesOrders.length ? d.salesOrders : [undefined]);
        if (order) count(api.createInvoiceFromOrder(order.id, { paymentType: r.pick(['cash', 'credit'] as const) }));
      } else if (dice === 6) {
        const invoice = r.pick(d.invoices.length ? d.invoices : [undefined]);
        if (invoice) count(r.chance(0.3) ? api.voidInvoice(invoice.id, 'fuzz') : api.recordCustomerPayment(invoice.id, { amount: r.int(1, 50000), method: 'cash' }));
      } else if (dice === 7) {
        const s = r.pick(skus);
        const po = api.createPurchaseOrder({ supplierId: r.pick([f.supplier.id, f.smallSupplier.id]), expectedDate: today(), lines: [{ skuId: s.id, unit: r.pick(units[s.id]!), qty: qty() * 10, unitCost: r.int(500, 300000) }] });
        if (po.ok) {
          ok(api.submitPurchaseOrder(po.value.id));
          ok(api.approvePurchaseOrder(po.value.id));
          count(api.receiveGoods(po.value.id, [{ lineId: po.value.lines[0]!.id, qty: r.chance(0.5) ? po.value.lines[0]!.qty : po.value.lines[0]!.qty / 3 }], { supplierInvoiceNo: 'F' }));
        }
      } else if (dice === 8) count(api.adjustStock(r.pick(skus).id, r.pick([-2.5, -0.3333, 1.1111, 4]), 'count_correction'));
      else if (dice === 9) {
        const mr = api.createRequisition({ projectId: made.project.id, boqItemId: made.items[0]!.id, neededBy: today(), lines: [{ skuId: r.pick(skus).id, qty: qty() }] });
        if (mr.ok) {
          ok(api.approveRequisition(mr.value.id));
          count(api.issueRequisition(mr.value.id));
        }
      } else if (dice === 10) {
        const log = d.siteLogs[0];
        const manpower = [{ trade: 'mason' as const, count: r.int(1, 9), hours: r.pick([3.5, 7.25, 8, 11]), dailyRate: r.int(3000, 15000), boqItemId: made.items[1]!.id }];
        count(log ? api.updateSiteLog(log.id, { manpower }) : api.addSiteLog({ projectId: made.project.id, weather: 'clear', progress_en: 'x', progress_ar: 'س', manpower }));
      } else if (dice === 11) count(api.certifySubcontractPayment(swo.id, { grossAmount: r.int(1, 99999), reference: 'F' }));
      else if (dice === 12) count(api.recordProjectExpense(made.project.id, { type: r.pick(['material', 'other', 'equipment'] as const), amount: r.int(1, 99999), vat: r.int(0, 4999), reference: 'F', description_en: 'x', description_ar: 'س' }));
      else if (dice === 13) count(api.setBoqProgress(r.pick(made.items).id, Math.min(100, (d.boqItems.find((b) => b.id === made.items[0]!.id)!.progressPct + r.pick([0.37, 1.5, 3.333])))));
      else if (dice === 14) {
        const open = d.ipcs.find((i) => i.status === 'draft' || i.status === 'submitted');
        if (!open) count(api.draftIpc(made.project.id));
        else if (open.status === 'draft') {
          const submitted = api.submitIpc(open.id);
          // A draft computed at a VAT rate no longer in force is recalculated first, as the certificate screen asks.
          count(!submitted.ok && submitted.error === 'vat_rate_changed' ? api.recalculateIpc(open.id) : submitted);
        } else count(api.certifyIpc(open.id));
      } else {
        const ipc = r.pick(d.ipcs.length ? d.ipcs : [undefined]);
        if (ipc) count(api.recordIpcPayment(ipc.id, { amount: r.int(1, 999999), method: 'bank_transfer' }));
        else count(api.recordAdvanceReceived(made.project.id, { amount: r.int(1, 500000), method: 'cash' }));
      }
    }
    expect(ok_).toBeGreaterThan(250);

    // The store, the ledger and — most importantly — what was actually written to storage.
    const persisted = JSON.parse(localStorage.getItem('darwas:v1:construction')!) as { state: ConstructionData; version: number };
    expect(persisted.version).toBe(1);
    expect(JSON.stringify(persisted.state)).toBe(JSON.stringify(data()));
    expect(nonIntegerMoney(persisted.state)).toEqual([]);
    expect(nonIntegerMoney(JSON.parse(localStorage.getItem('darwas:v1:ledger')!))).toEqual([]);
    const d = data();
    expect(d.ipcs.filter(api.isCertified).length).toBeGreaterThan(3);
    expect(d.invoices.filter((i) => i.status === 'void').length).toBeGreaterThan(3);

    // Stock ledger reconciles to the last decimal and never dipped below zero.
    const running = new Map<string, number>();
    for (const m of d.stockMovements) {
      const balance = Math.round(((running.get(m.skuId) ?? 0) + m.qty) * 10000) / 10000;
      expect(m.balanceAfter).toBe(balance);
      expect(balance).toBeGreaterThanOrEqual(0);
      // Outflows and adjustments are valued at qty × unit cost, rounded half away from zero.
      if (m.type !== 'grn' && m.type !== 'return') expect(m.value).toBe(Math.sign(m.qty) * Math.round(Math.abs(m.qty * m.unitCost) + 1e-9) || 0);
      running.set(m.skuId, balance);
    }
    for (const s of d.skus) expect(running.get(s.id) ?? 0).toBe(s.stockQty);

    // Every document's stored totals equal the totals recomputed from its lines.
    for (const invoice of d.invoices) {
      const taxable = invoice.lines.filter((l) => l.vatable).reduce((s, l) => s + l.amount, 0);
      const exempt = invoice.lines.filter((l) => !l.vatable).reduce((s, l) => s + l.amount, 0);
      const vat = Math.round((taxable * invoice.totals.ratePct) / 100 + 1e-9);
      expect(invoice.totals).toMatchObject({ taxable, exempt, vat, total: taxable + exempt + vat });
      expect(invoice.cogs).toBe(invoice.lines.reduce((s, l) => s + l.cost, 0));
      for (const l of invoice.lines) {
        const gross = Math.round(l.unitPrice * l.qty + 1e-9);
        expect(l.amount).toBe(gross - Math.round((gross * l.discountPct) / 100 + 1e-9));
      }
    }
    // The month's P&L from the ledger equals the documents.
    const live = d.invoices.filter((i) => i.status !== 'void');
    const certified = d.ipcs.filter(api.isCertified);
    const pnl = api.divisionPnl(ledger());
    expect(pnl.revenue).toBe(live.reduce((s, i) => s + i.totals.taxable + i.totals.exempt, 0) + certified.reduce((s, i) => s + i.thisGross, 0));
    expect(pnl.outputVat).toBe(live.reduce((s, i) => s + i.totals.vat, 0) + certified.reduce((s, i) => s + i.vat, 0));
    const adjustments = d.stockMovements.filter((m) => m.type === 'adjustment').reduce((s, m) => s - m.value, 0);
    expect(pnl.directCost).toBe(live.reduce((s, i) => s + i.cogs, 0) + d.projectCosts.reduce((s, c) => s + c.amount, 0) + adjustments);
    expect(pnl.inputVat).toBe(
      d.grns.reduce((s, g) => s + g.vat, 0) + d.subcontractPayments.reduce((s, c) => s + c.vat, 0) + ledger().filter((e) => e.refType === 'project_expense').reduce((s, e) => s + e.vat, 0),
    );
    expect(verifyAuditChain().valid).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/*  H. API for screen builders                                                */
/* -------------------------------------------------------------------------- */

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

describe('H. the API screens are built on', () => {
  it('exports every action, helper and selector the build brief names', () => {
    const names = [
      // trading
      'toBaseQty', 'fromBaseQty', 'unitPriceFor', 'createQuotation', 'updateQuotation', 'sendQuotation', 'acceptQuotation',
      'createSalesOrder', 'createDeliveryChallan', 'createInvoiceFromOrder', 'counterSale', 'recordCustomerPayment', 'voidInvoice',
      'adjustStock', 'addSku', 'updateSku', 'findSkuByBarcode',
      // procurement
      'setSupplierPrice', 'createPurchaseOrder', 'submitPurchaseOrder', 'approvePurchaseOrder', 'rejectPurchaseOrder', 'receiveGoods',
      'recordSupplierPayment',
      // contracting
      'createProject', 'updateProject', 'addBoqItem', 'updateBoqItem', 'setBoqProgress', 'createRequisition', 'approveRequisition',
      'rejectRequisition', 'issueRequisition', 'addSiteLog', 'updateSiteLog', 'allocateEquipment', 'releaseEquipment',
      'createSubcontractOrder', 'updateSubcontractProgress', 'certifySubcontractPayment', 'proposeVariation', 'approveVariation',
      'rejectVariation', 'draftIpc', 'submitIpc', 'certifyIpc', 'recordIpcPayment', 'releaseRetention',
      // selectors
      'stockValuation', 'lowStockSkus', 'skuMovements', 'dailySales', 'todaySales', 'pendingCustomerLpos', 'pendingPurchaseOrders',
      'customerBalance', 'customerCreditStatus', 'receivablesAging', 'payablesAging', 'supplierPriceComparison', 'orderFulfilment',
      'projectSummary', 'boqBudgetVsActual', 'budgetAlerts', 'projectCostBreakdown', 'requisitionsAwaiting', 'siteManpowerSummary',
      'equipmentUtilisation', 'subcontractSummary', 'retentionLedger', 'ipcHistory',
      // plumbing
      'useConstruction', 'getConstruction', 'errorMessage',
    ];
    const missing = names.filter((name) => typeof (api as Record<string, unknown>)[name] !== 'function');
    expect(missing).toEqual([]);
    expect(Object.keys(api.LEDGER)).toEqual(expect.arrayContaining([
      'MATERIAL_SALES', 'CONTRACT_REVENUE', 'MATERIAL_COGS', 'SITE_MATERIALS', 'SITE_LABOR', 'EQUIPMENT', 'SUBCONTRACT', 'STOCK_ADJUSTMENT',
      'SALARIES', 'RENT_UTILITIES', 'ADMIN',
    ]));
  });

  it('selectors are pure (they work on a deep-frozen data set) and cheap on the full demo data', () => {
    const seed = api.buildSeed();
    expect(seed.errors).toEqual([]);
    const d = deepFreeze(seed.data);
    const snapshot = JSON.stringify(d);
    const first = d.projects.find((p) => p.status === 'active')!;
    const order = d.salesOrders[0]!;
    const timings: [string, number][] = [];
    // Best of five runs, so a stall of the test machine cannot fail the check.
    const time = (name: string, run: () => unknown) => {
      let best = Infinity;
      for (let i = 0; i < 5; i++) {
        const started = performance.now();
        run();
        best = Math.min(best, performance.now() - started);
      }
      timings.push([name, best]);
    };
    time('divisionDashboard', () => api.divisionDashboard(d));
    time('stockValuation', () => api.stockValuation(d));
    time('lowStockSkus', () => api.lowStockSkus(d));
    time('skuMovements', () => d.skus.forEach((s) => api.skuMovements(d, s.id)));
    time('skuStockSeries', () => api.skuStockSeries(d, d.skus[0]!.id));
    time('dailySales', () => api.dailySales(d, 30));
    time('todaySales', () => api.todaySales(d));
    time('pendingCustomerLpos', () => api.pendingCustomerLpos(d));
    time('pendingPurchaseOrders', () => api.pendingPurchaseOrders(d));
    time('customerRows', () => api.customerRows(d));
    time('customerAccount', () => d.customers.forEach((c) => api.customerAccount(d, c.id)));
    time('customerCreditStatus', () => d.customers.forEach((c) => api.customerCreditStatus(d, c.id, 1000)));
    time('receivablesAging', () => api.receivablesAging(d));
    time('payablesAging', () => api.payablesAging(d));
    time('supplierRows', () => api.supplierRows(d));
    time('supplierPriceComparison', () => d.skus.forEach((s) => api.supplierPriceComparison(d, s.id)));
    time('basketComparison', () => api.basketComparison(d, d.skus.slice(0, 10).map((s) => ({ skuId: s.id, qty: 10 }))));
    time('orderFulfilment', () => d.salesOrders.forEach((o) => api.orderFulfilment(o, d)));
    time('orderDocuments', () => api.orderDocuments(d, order));
    time('projectSummary', () => d.projects.forEach((p) => api.projectSummary(d, p)));
    time('boqBudgetVsActual', () => api.boqBudgetVsActual(d, first.id));
    time('budgetAlerts', () => api.budgetAlerts(d));
    time('projectCostBreakdown', () => api.projectCostBreakdown(d, first.id));
    time('projectCostLedger', () => api.projectCostLedger(d, first.id));
    time('progressTrend', () => api.progressTrend(d, first.id));
    time('requisitionsAwaiting', () => api.requisitionsAwaiting(d, 'construction_manager'));
    time('requisitionEstimate', () => d.requisitions.forEach((r) => api.requisitionEstimate(d, r)));
    time('siteManpowerSummary', () => api.siteManpowerSummary(d, first.id));
    time('equipmentAllocationRows', () => api.equipmentAllocationRows(d));
    time('equipmentUtilisation', () => api.equipmentUtilisation(d));
    time('subcontractSummaries', () => api.subcontractSummaries(d));
    time('ipcHistory', () => api.ipcHistory(d, first.id));
    time('previewIpc', () => api.previewIpc(d, first.id, 5));
    time('retentionLedger', () => api.retentionLedger(d, first.id));
    time('retentionOverview', () => api.retentionOverview(d));
    seedLedgerOnce('adversarial-purity', seed.ledger);
    const entries = deepFreeze(structuredClone(ledger()));
    expect(entries.length).toBeGreaterThan(20);
    time('divisionPnl', () => api.divisionPnl(entries));
    expect(JSON.stringify(d)).toBe(snapshot);
    // Generous ceiling (they measure well under 1 ms): every selector fits many times over in one frame.
    const slow = timings.filter(([, ms]) => ms > 25);
    expect(slow).toEqual([]);
  });

  it('keeps the store state reference stable when an action is refused, so components do not re-render', () => {
    as('sales');
    const before = getConstruction();
    const collections = { skus: before.skus, invoices: before.invoices, customers: before.customers };
    errorOf(api.counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 99999 }], payment: { method: 'cash' } }));
    expect(getConstruction()).toBe(before);
    // A successful action replaces only the collections it touched.
    ok(api.counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } }));
    const after = getConstruction();
    expect(after.skus).not.toBe(collections.skus);
    expect(after.invoices).not.toBe(collections.invoices);
    expect(after.customers).toBe(collections.customers);
    expect(after.projects).toBe(before.projects);
    // Untouched records keep their identity (cheap memoisation per row).
    expect(after.skus.find((s) => s.id === f.rebar.id)).toBe(before.skus.find((s) => s.id === f.rebar.id));
  });

  it('maps every error code a refusal can produce to a real bilingual message', () => {
    const generic = api.errorMessage('definitely_not_a_code');
    const codes = Object.keys(api.errorMessages);
    expect(codes.length).toBeGreaterThanOrEqual(45);
    for (const code of [...codes, 'insufficient_stock:CEM-OPC-50']) {
      const message = api.errorMessage(code);
      expect(message.en, code).not.toBe(generic.en);
      expect(/[؀-ۿ]/.test(message.ar), code).toBe(true);
      expect(/[؀-ۿ]/.test(message.en), code).toBe(false);
    }
    expect(api.errorMessage('insufficient_stock:CEM-OPC-50').en).toContain('CEM-OPC-50');
  });
});
