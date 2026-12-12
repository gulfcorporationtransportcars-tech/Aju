import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayISO } from '@/core/date';
import { profitAndLoss } from '@/core/ledger';
import { omr } from '@/core/money';
import { useSettings } from '@/core/settings';
import {
  LEDGER,
  adjustStock,
  approvePurchaseOrder,
  basketComparison,
  cancelPurchaseOrder,
  closePurchaseOrder,
  createPurchaseOrder,
  getConstruction,
  lowStockSkus,
  payablesAging,
  pendingPurchaseOrders,
  receiveGoods,
  recordSupplierPayment,
  rejectPurchaseOrder,
  removeSupplierPrice,
  setSupplierPrice,
  skuMovements,
  submitPurchaseOrder,
  supplierBalance,
  supplierPriceComparison,
  supplierRows,
  updatePurchaseOrder,
  updateSupplier,
  type PurchaseLineInput,
  type PurchaseOrder,
} from '../index';
import { as, auditCount, errorOf, fixture, ledger, ledgerFor, ok, resetAll, sku, type Fixture } from './helpers';

let f: Fixture;
beforeEach(() => {
  resetAll();
  f = fixture();
  as('proc');
});

const po = (id: string): PurchaseOrder => getConstruction().purchaseOrders.find((o) => o.id === id)!;

function approvedOrder(lines: PurchaseLineInput[], supplierId = f.supplier.id): PurchaseOrder {
  as('proc');
  const order = ok(createPurchaseOrder({ supplierId, expectedDate: addDays(todayISO(), 3), lines }));
  ok(submitPurchaseOrder(order.id));
  as('mgr');
  const approved = ok(approvePurchaseOrder(order.id));
  as('store');
  return approved;
}

describe('purchase order approval flow', () => {
  it('goes draft → pending approval → approved, with approval reserved for the manager', () => {
    const order = ok(createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: todayISO(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 400, unitCost: omr(1.5) }] }));
    expect(order).toMatchObject({ status: 'draft', subtotal: omr(600), vat: omr(30), total: omr(630) });
    expect(order.number).toMatch(/^PO-\d{4}-00001$/);
    expect(errorOf(approvePurchaseOrder(order.id))).toBe('forbidden');
    as('mgr');
    expect(errorOf(approvePurchaseOrder(order.id))).toBe('invalid_status'); // not submitted yet
    as('store');
    expect(errorOf(receiveGoods(order.id, [{ lineId: order.lines[0]!.id, qty: 1 }], { supplierInvoiceNo: 'X' }))).toBe('invalid_status');
    expect(errorOf(submitPurchaseOrder(order.id))).toBe('forbidden');
    as('proc');
    expect(ok(submitPurchaseOrder(order.id)).status).toBe('pending_approval');
    expect(errorOf(updatePurchaseOrder(order.id, { notes: 'late change' }))).toBe('invalid_status');
    expect(errorOf(approvePurchaseOrder(order.id))).toBe('forbidden');
    expect(errorOf(rejectPurchaseOrder(order.id, 'no'))).toBe('forbidden');
    expect(pendingPurchaseOrders(getConstruction()).map((r) => r.stage)).toEqual(['awaiting_approval']);
    as('mgr');
    expect(ok(approvePurchaseOrder(order.id))).toMatchObject({ status: 'approved', approvedBy: 'CN-2001' });
    expect(errorOf(approvePurchaseOrder(order.id))).toBe('invalid_status');
    expect(pendingPurchaseOrders(getConstruction())[0]).toMatchObject({ stage: 'awaiting_receipt', outstandingValue: omr(600), receivedPct: 0 });
  });

  it('rejects with a reason (order becomes cancelled) and cancels only before any receipt', () => {
    const order = ok(createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: todayISO(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }] }));
    ok(submitPurchaseOrder(order.id));
    as('mgr');
    expect(errorOf(rejectPurchaseOrder(order.id, ''))).toBe('reason_required');
    expect(ok(rejectPurchaseOrder(order.id, 'Price above the list'))).toMatchObject({ status: 'cancelled', rejectedBy: 'CN-2001', rejectionReason: 'Price above the list' });
    const second = approvedOrder([{ skuId: f.cement.id, unit: 'bag', qty: 100 }]);
    ok(receiveGoods(second.id, [{ lineId: second.lines[0]!.id, qty: 40 }], { supplierInvoiceNo: 'S-9' }));
    as('proc');
    expect(errorOf(cancelPurchaseOrder(second.id, 'changed our mind'))).toBe('invalid_status');
    expect(ok(closePurchaseOrder(second.id, 'Supplier cannot deliver the rest')).status).toBe('received');
    expect(pendingPurchaseOrders(getConstruction())).toHaveLength(0);
  });

  it('defaults line cost to the supplier list price for the chosen unit', () => {
    ok(setSupplierPrice({ supplierId: f.supplier.id, skuId: f.cement.id, unitCost: omr(1.3), minOrderQty: 200, leadTimeDays: 2 }));
    const order = ok(createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: todayISO(), lines: [{ skuId: f.cement.id, unit: 'ton', qty: 2 }, { skuId: f.rebar.id, unit: 'ton', qty: 1 }] }));
    expect(order.lines.map((l) => [l.unitCost, l.amount, l.baseQty])).toEqual([[omr(26), omr(52), 40], [omr(215.625), omr(215.625), 93.75]]);
    ok(updateSupplier(f.supplier.id, { active: false }));
    expect(errorOf(createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: todayISO(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }] }))).toBe('supplier_inactive');
    expect(errorOf(createPurchaseOrder({ supplierId: f.smallSupplier.id, expectedDate: addDays(todayISO(), -1), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }] }))).toBe('invalid_date');
    expect(errorOf(createPurchaseOrder({ supplierId: f.smallSupplier.id, expectedDate: todayISO(), lines: [{ skuId: f.cement.id, unit: 'trip', qty: 1 }] }))).toBe('invalid_unit');
  });
});

describe('goods receipt', () => {
  it('adds stock and recomputes the moving average cost, rounded to the baisa', () => {
    const order = approvedOrder([{ skuId: f.cement.id, unit: 'bag', qty: 400, unitCost: omr(1.5) }]);
    const grn = ok(receiveGoods(order.id, [{ lineId: order.lines[0]!.id, qty: 400 }], { supplierInvoiceNo: 'AWC-1001' }));
    // (1000 × 1.270 + 400 × 1.500) / 1400 = 1.335714… → 1.336
    expect(sku(f.cement.id)).toMatchObject({ stockQty: 1400, avgCost: 1336, lastPurchaseCost: omr(1.5), lastPurchaseDate: todayISO(), lastSupplierId: f.supplier.id });
    expect(grn.lines[0]).toMatchObject({ stockBefore: 1000, stockAfter: 1400, avgCostBefore: omr(1.27), avgCostAfter: 1336, amount: omr(600) });
    expect(skuMovements(getConstruction(), f.cement.id)[0]).toMatchObject({ type: 'grn', qty: 400, unitCost: omr(1.5), value: omr(600), ref: grn.number, balanceAfter: 1400, userId: 'CN-2004' });
    expect(po(order.id).status).toBe('received');
  });

  it('handles receipts in an alternative unit and partial receipts', () => {
    const order = approvedOrder([{ skuId: f.rebar.id, unit: 'ton', qty: 3, unitCost: omr(240) }]);
    const line = order.lines[0]!;
    ok(receiveGoods(order.id, [{ lineId: line.id, qty: 2 }], { supplierInvoiceNo: 'S-1' }));
    // (500 × 2.300 + 480.000) / 687.5 = 2.370909… → 2.371
    expect(sku(f.rebar.id)).toMatchObject({ stockQty: 687.5, avgCost: 2371, lastPurchaseCost: omr(2.56) });
    expect(po(order.id)).toMatchObject({ status: 'partially_received' });
    expect(po(order.id).lines[0]!.receivedQty).toBe(2);
    expect(pendingPurchaseOrders(getConstruction())[0]).toMatchObject({ stage: 'awaiting_receipt', outstandingValue: omr(240) });
    expect(errorOf(receiveGoods(order.id, [{ lineId: line.id, qty: 1.01 }], { supplierInvoiceNo: 'S-2' }))).toBe('exceeds_outstanding');
    ok(receiveGoods(order.id, [{ lineId: line.id, qty: 1 }], { supplierInvoiceNo: 'S-2' }));
    // (687.5 × 2.371 + 240.000) / 781.25 = 2.39368 → 2.394
    expect(sku(f.rebar.id)).toMatchObject({ stockQty: 781.25, avgCost: 2394 });
    expect(po(order.id).status).toBe('received');
    expect(errorOf(receiveGoods(order.id, [{ lineId: line.id, qty: 1 }], { supplierInvoiceNo: 'S-3' }))).toBe('invalid_status');
    expect(getConstruction().grns).toHaveLength(2);
  });

  it('takes the receipt cost as the new average when the shelf was empty', () => {
    as('store');
    ok(adjustStock(f.sand.id, -100, 'count_correction'));
    const order = approvedOrder([{ skuId: f.sand.id, unit: 'trip', qty: 1, unitCost: omr(70) }], f.smallSupplier.id);
    ok(receiveGoods(order.id, [{ lineId: order.lines[0]!.id, qty: 1 }], { supplierInvoiceNo: 'LC-7' }));
    expect(sku(f.sand.id)).toMatchObject({ stockQty: 20, avgCost: omr(3.5) });
  });

  it('raises the supplier bill and posts only the input VAT — purchases are not P&L', () => {
    const order = approvedOrder([{ skuId: f.cement.id, unit: 'bag', qty: 400, unitCost: omr(1.5) }]);
    const before = auditCount();
    const grn = ok(receiveGoods(order.id, [{ lineId: order.lines[0]!.id, qty: 400 }], { supplierInvoiceNo: 'AWC-1001' }));
    expect(auditCount()).toBe(before + 1);
    expect(grn).toMatchObject({ net: omr(600), vat: omr(30), total: omr(630), supplierInvoiceNo: 'AWC-1001' });
    const bill = getConstruction().supplierBills.find((b) => b.id === grn.billId)!;
    expect(bill).toMatchObject({ grnId: grn.id, net: omr(600), vat: omr(30), total: omr(630), status: 'unpaid', dueDate: addDays(todayISO(), 30) });
    expect(bill.number).toMatch(/^BILL-\d{4}-00001$/);
    expect(ledgerFor(grn.number)).toMatchObject([{ category: LEDGER.PURCHASE_VAT, amount: 0, vat: omr(30) }]);
    const pnl = profitAndLoss(ledger(), { sector: 'construction' });
    expect([pnl.revenue, pnl.directCost, pnl.overhead, pnl.inputVat]).toEqual([0, 0, 0, omr(30)]);
  });

  it('charges no input VAT for a non-registered supplier or when VAT is switched off', () => {
    const small = approvedOrder([{ skuId: f.sand.id, unit: 'm3', qty: 10, unitCost: omr(3) }], f.smallSupplier.id);
    const grn = ok(receiveGoods(small.id, [{ lineId: small.lines[0]!.id, qty: 10 }], { supplierInvoiceNo: 'LC-1' }));
    expect(grn).toMatchObject({ net: omr(30), vat: 0, total: omr(30) });
    expect(getConstruction().supplierBills[0]!.dueDate).toBe(addDays(todayISO(), 15));
    expect(ledger()).toHaveLength(0);
    useSettings.setState({ vatEnabled: false });
    const order = approvedOrder([{ skuId: f.cement.id, unit: 'bag', qty: 10, unitCost: omr(1.3) }]);
    expect(ok(receiveGoods(order.id, [{ lineId: order.lines[0]!.id, qty: 10 }], { supplierInvoiceNo: 'A-2' })).vat).toBe(0);
  });

  it('validates the receipt and restricts receiving to stores, procurement and the manager', () => {
    const order = approvedOrder([{ skuId: f.cement.id, unit: 'bag', qty: 100, unitCost: omr(1.3) }]);
    const line = order.lines[0]!;
    expect(errorOf(receiveGoods(order.id, [{ lineId: line.id, qty: 10 }], { supplierInvoiceNo: '' }))).toBe('supplier_invoice_required');
    expect(errorOf(receiveGoods(order.id, [], { supplierInvoiceNo: 'A' }))).toBe('invalid_lines');
    expect(errorOf(receiveGoods(order.id, [{ lineId: line.id, qty: 10 }], { supplierInvoiceNo: 'A', date: addDays(todayISO(), 1) }))).toBe('future_date');
    as('sales');
    expect(errorOf(receiveGoods(order.id, [{ lineId: line.id, qty: 10 }], { supplierInvoiceNo: 'A' }))).toBe('forbidden');
    as('site');
    expect(errorOf(receiveGoods(order.id, [{ lineId: line.id, qty: 10 }], { supplierInvoiceNo: 'A' }))).toBe('forbidden');
    expect(sku(f.cement.id).stockQty).toBe(1000);
    as('proc');
    ok(receiveGoods(order.id, [{ lineId: line.id, qty: 10 }], { supplierInvoiceNo: 'A' }));
    expect(sku(f.cement.id).stockQty).toBe(1010);
  });
});

describe('supplier payables', () => {
  it('pays bills without overpaying and ages what is left', () => {
    const order = approvedOrder([{ skuId: f.cement.id, unit: 'bag', qty: 400, unitCost: omr(1.5) }]);
    const grn = ok(receiveGoods(order.id, [{ lineId: order.lines[0]!.id, qty: 400 }], { supplierInvoiceNo: 'AWC-1' }));
    expect(errorOf(recordSupplierPayment(grn.billId, { amount: omr(100), method: 'cash' }))).toBe('forbidden'); // storekeeper
    as('proc');
    expect(errorOf(recordSupplierPayment(grn.billId, { amount: omr(630.001), method: 'bank_transfer' }))).toBe('overpayment');
    expect(ok(recordSupplierPayment(grn.billId, { amount: omr(230), method: 'bank_transfer', reference: 'TT-1' }))).toMatchObject({ status: 'partially_paid', paidAmount: omr(230) });
    expect(supplierBalance(getConstruction(), f.supplier.id)).toBe(omr(400));
    const due = addDays(todayISO(), 30);
    const aging = (late: number) => payablesAging(getConstruction(), addDays(due, late)).totals;
    expect(aging(0)).toMatchObject({ current: omr(400), overdue: 0 });
    expect(aging(1)).toMatchObject({ current: 0, d1_30: omr(400), overdue: omr(400) });
    expect(aging(45)).toMatchObject({ d31_60: omr(400) });
    expect(aging(75)).toMatchObject({ d61_90: omr(400) });
    expect(aging(120)).toMatchObject({ d90plus: omr(400), total: omr(400) });
    expect(payablesAging(getConstruction()).rows).toMatchObject([{ supplier: { id: f.supplier.id }, total: omr(400) }]);
    expect(supplierRows(getConstruction(), addDays(due, 1)).find((r) => r.supplier.id === f.supplier.id)).toMatchObject({
      payable: omr(400), overdue: omr(400), openOrders: 0, pricedSkus: 0, lastOrderDate: todayISO(),
    });
    expect(ok(recordSupplierPayment(grn.billId, { amount: omr(400), method: 'cheque' })).status).toBe('paid');
    expect(errorOf(recordSupplierPayment(grn.billId, { amount: 1, method: 'cash' }))).toBe('invalid_status');
    expect(payablesAging(getConstruction()).rows).toHaveLength(0);
  });
});

describe('supplier price comparison', () => {
  beforeEach(() => {
    ok(setSupplierPrice({ supplierId: f.supplier.id, skuId: f.cement.id, unitCost: omr(1.3), minOrderQty: 400, leadTimeDays: 2 }));
    ok(setSupplierPrice({ supplierId: f.smallSupplier.id, skuId: f.cement.id, unitCost: omr(1.25), minOrderQty: 800, leadTimeDays: 5 }));
    ok(setSupplierPrice({ supplierId: f.supplier.id, skuId: f.rebar.id, unitCost: omr(2.35), minOrderQty: 94, leadTimeDays: 2 }));
  });

  it('sorts offers by price and flags the best price and the fastest delivery', () => {
    const comparison = supplierPriceComparison(getConstruction(), f.cement.id)!;
    expect(comparison.offers.map((o) => [o.supplier.id, o.unitCost, o.isBestPrice, o.isFastest])).toEqual([
      [f.smallSupplier.id, omr(1.25), true, false],
      [f.supplier.id, omr(1.3), false, true],
    ]);
    expect(comparison.offers[1]!.abovePct).toBeCloseTo(4, 5);
    expect(comparison).toMatchObject({ avgCost: omr(1.27), bestPrice: { supplier: { id: f.smallSupplier.id } }, fastest: { supplier: { id: f.supplier.id } } });
    expect(comparison.lastPurchaseCost).toBeUndefined();
    // Updating a price replaces the row; removing it drops the offer.
    ok(setSupplierPrice({ supplierId: f.supplier.id, skuId: f.cement.id, unitCost: omr(1.2) }));
    expect(getConstruction().supplierPrices.filter((p) => p.skuId === f.cement.id)).toHaveLength(2);
    expect(supplierPriceComparison(getConstruction(), f.cement.id)!.bestPrice!.supplier.id).toBe(f.supplier.id);
    ok(removeSupplierPrice(f.supplier.id, f.cement.id));
    expect(supplierPriceComparison(getConstruction(), f.cement.id)!.offers).toHaveLength(1);
    expect(errorOf(removeSupplierPrice(f.supplier.id, f.cement.id))).toBe('not_found');
    as('store');
    expect(errorOf(setSupplierPrice({ supplierId: f.supplier.id, skuId: f.cement.id, unitCost: omr(1) }))).toBe('forbidden');
  });

  it('compares a basket: total per supplier, cheapest single source and cheapest split', () => {
    const basket = basketComparison(getConstruction(), [{ skuId: f.cement.id, qty: 100 }, { skuId: f.rebar.id, qty: 10 }, { skuId: f.sand.id, qty: 5 }]);
    expect(basket.suppliers.map((s) => [s.supplier.id, s.covered, s.total, s.coversAll])).toEqual([
      [f.supplier.id, 2, omr(153.5), false],
      [f.smallSupplier.id, 1, omr(125), false],
    ]);
    expect(basket.cheapestSingle).toBeUndefined();
    expect(basket.split).toMatchObject({ total: omr(148.5), unsupplied: [f.sand.id] });
    const two = basketComparison(getConstruction(), [{ skuId: f.cement.id, qty: 100 }, { skuId: f.rebar.id, qty: 10 }]);
    expect(two.cheapestSingle?.id).toBe(f.supplier.id);
    expect(two.split.lines.map((l) => l.supplier.id)).toEqual([f.smallSupplier.id, f.supplier.id]);
  });

  it('lists SKUs below minimum with the shortfall, what is on order and the best offer', () => {
    expect(lowStockSkus(getConstruction())).toHaveLength(0);
    as('store');
    ok(adjustStock(f.cement.id, -700, 'count_correction'));
    const order = approvedOrder([{ skuId: f.cement.id, unit: 'ton', qty: 10 }]);
    expect(order.status).toBe('approved');
    const [row] = lowStockSkus(getConstruction());
    expect(row).toMatchObject({ sku: { id: f.cement.id }, status: 'low', shortfall: 100, suggestedOrderQty: 800, onOrderQty: 200, awaitingApprovalQty: 0, bestOffer: { supplier: { id: f.smallSupplier.id } } });
  });
});
