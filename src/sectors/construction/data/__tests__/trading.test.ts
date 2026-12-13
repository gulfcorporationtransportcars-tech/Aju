import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAuditChain } from '@/core/audit';
import { login, logout } from '@/core/auth';
import { addDays, todayISO } from '@/core/date';
import { profitAndLoss, useLedger } from '@/core/ledger';
import { omr } from '@/core/money';
import { useSettings } from '@/core/settings';
import {
  LEDGER,
  WALK_IN_CUSTOMER_ID,
  acceptQuotation,
  addCustomer,
  adjustStock,
  approvePurchaseOrder,
  cancelSalesOrder,
  closeSalesOrder,
  counterSale,
  createDeliveryChallan,
  createInvoiceFromOrder,
  createPurchaseOrder,
  createQuotation,
  createSalesOrder,
  customerBalance,
  customerCreditStatus,
  getConstruction,
  quotationStatus,
  receiveGoods,
  recordCustomerPayment,
  rejectQuotation,
  sendQuotation,
  skuMovements,
  submitPurchaseOrder,
  updateCustomer,
  updateQuotation,
  voidInvoice,
  DISCOUNT_APPROVAL_PCT,
  isWholeUnit,
  previewSale,
  type SalesOrder,
} from '../index';
import { as, auditCount, errorOf, fixture, lastAudit, ledger, ledgerFor, ok, resetAll, sku, type Fixture } from './helpers';

let f: Fixture;
beforeEach(() => {
  resetAll();
  f = fixture();
  as('sales');
});
afterEach(() => vi.useRealTimers());

const DISPATCH = { vehiclePlate: '7214 AS', driverName: 'Abdullah', receiverName: 'Site store' };
const order = (id: string): SalesOrder => getConstruction().salesOrders.find((o) => o.id === id)!;

/** Credit order: 5 t cement (138.000) + 2 t rebar (465.000) = 603.000 net, 633.150 with 5 % VAT. */
function standardOrder(): SalesOrder {
  return ok(
    createSalesOrder({
      customerId: f.creditCustomer.id,
      lpoNumber: 'LPO-1001',
      lines: [
        { skuId: f.cement.id, unit: 'ton', qty: 5 },
        { skuId: f.rebar.id, unit: 'ton', qty: 2 },
      ],
    }),
  );
}

describe('sales orders and delivery challans', () => {
  it('prices lines by the customer tier and unit, and totals with the configured VAT', () => {
    const so = standardOrder();
    expect(so.number).toMatch(/^SO-\d{4}-00001$/);
    expect(so.lines.map((l) => [l.unitPrice, l.baseQty, l.amount])).toEqual([
      [omr(27.6), 100, omr(138)],
      [omr(232.5), 187.5, omr(465)],
    ]);
    expect(so.totals).toMatchObject({ subtotal: omr(603), taxable: omr(603), vat: omr(30.15), total: omr(633.15), ratePct: 5 });
    expect(so).toMatchObject({ status: 'open', lpoNumber: 'LPO-1001', lpoDate: todayISO() });
  });

  it('deducts stock at average cost when a challan is dispatched and tracks the order status', () => {
    const so = standardOrder();
    as('store');
    const [cementLine, rebarLine] = so.lines;
    const dc = ok(createDeliveryChallan(so.id, [{ lineId: cementLine!.id, qty: 3 }, { lineId: rebarLine!.id, qty: 1 }], DISPATCH));
    expect(sku(f.cement.id).stockQty).toBe(940);
    expect(sku(f.rebar.id).stockQty).toBe(406.25);
    expect(dc.lines.map((l) => [l.baseQty, l.unitCost, l.cost])).toEqual([[60, omr(1.27), omr(76.2)], [93.75, omr(2.3), omr(215.625)]]);
    const move = skuMovements(getConstruction(), f.cement.id)[0]!;
    expect(move).toMatchObject({ type: 'sale', qty: -60, unitCost: omr(1.27), value: -omr(76.2), ref: dc.number, refType: 'challan', balanceAfter: 940, userId: 'CN-2004' });
    expect(order(so.id).status).toBe('partially_delivered');
    expect(order(so.id).lines.map((l) => l.deliveredQty)).toEqual([3, 1]);
    // No revenue yet: goods are delivered but not invoiced.
    expect(ledger()).toHaveLength(0);

    ok(createDeliveryChallan(so.id, [{ lineId: cementLine!.id, qty: 2 }, { lineId: rebarLine!.id, qty: 1 }], DISPATCH));
    expect(order(so.id).status).toBe('delivered');
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: cementLine!.id, qty: 1 }], DISPATCH))).toBe('invalid_status');
  });

  it('refuses over-delivery, missing dispatch details and bad lines without touching stock', () => {
    const so = standardOrder();
    const line = so.lines[0]!;
    const before = auditCount();
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: line.id, qty: 5.5 }], DISPATCH))).toBe('exceeds_ordered');
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: line.id, qty: 1 }], { ...DISPATCH, driverName: ' ' }))).toBe('dispatch_details_required');
    expect(errorOf(createDeliveryChallan(so.id, [], DISPATCH))).toBe('invalid_lines');
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: line.id, qty: 0 }], DISPATCH))).toBe('invalid_lines');
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: line.id, qty: 1 }, { lineId: line.id, qty: 1 }], DISPATCH))).toBe('invalid_lines');
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: 'nope', qty: 1 }], DISPATCH))).toBe('invalid_lines');
    expect(errorOf(createDeliveryChallan('nope', [{ lineId: line.id, qty: 1 }], DISPATCH))).toBe('not_found');
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: line.id, qty: 1 }], { ...DISPATCH, date: addDays(todayISO(), 1) }))).toBe('future_date');
    expect(sku(f.cement.id).stockQty).toBe(1000);
    expect(getConstruction().challans).toHaveLength(0);
    expect(auditCount()).toBe(before);
  });

  it('refuses a challan that exceeds stock on hand, naming the SKU', () => {
    const so = ok(createSalesOrder({ customerId: f.cashCustomer.id, lines: [{ skuId: f.sand.id, unit: 'trip', qty: 6 }, { skuId: f.cement.id, unit: 'bag', qty: 10 }] }));
    const [sandLine, cementLine] = so.lines;
    const result = createDeliveryChallan(so.id, [{ lineId: cementLine!.id, qty: 10 }, { lineId: sandLine!.id, qty: 6 }], DISPATCH);
    expect(errorOf(result)).toBe('insufficient_stock:AGG-SND-W');
    // All-or-nothing: the cement line was not dispatched either.
    expect(sku(f.cement.id).stockQty).toBe(1000);
    expect(sku(f.sand.id).stockQty).toBe(100);
    expect(getConstruction().stockMovements.filter((m) => m.type === 'sale')).toHaveLength(0);
    ok(createDeliveryChallan(so.id, [{ lineId: sandLine!.id, qty: 5 }], DISPATCH));
    expect(sku(f.sand.id).stockQty).toBe(0);
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: sandLine!.id, qty: 0.05 }], DISPATCH))).toBe('insufficient_stock:AGG-SND-W');
  });

  it('cancels only undelivered orders and closes part-delivered ones once invoiced', () => {
    const so = standardOrder();
    expect(errorOf(cancelSalesOrder(so.id, ''))).toBe('reason_required');
    const other = standardOrder();
    expect(ok(cancelSalesOrder(other.id, 'Customer withdrew the LPO')).status).toBe('cancelled');
    expect(errorOf(cancelSalesOrder(other.id, 'again'))).toBe('invalid_status');
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 1 }], DISPATCH));
    expect(errorOf(cancelSalesOrder(so.id, 'too late'))).toBe('has_deliveries');
    expect(errorOf(closeSalesOrder(so.id))).toBe('uninvoiced_deliveries');
    ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    expect(ok(closeSalesOrder(so.id)).status).toBe('closed');
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 1 }], DISPATCH))).toBe('invalid_status');
  });
});

describe('tax invoices', () => {
  it('invoices delivered quantities, posts revenue + VAT and COGS, and never invoices twice', () => {
    const so = standardOrder();
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 3 }, { lineId: so.lines[1]!.id, qty: 1 }], DISPATCH));
    const inv = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    expect(inv.number).toMatch(/^SINV-\d{4}-00001$/);
    expect(inv.lines.map((l) => [l.qty, l.amount, l.cost])).toEqual([[3, omr(82.8), omr(76.2)], [1, omr(232.5), omr(215.625)]]);
    expect(inv.totals).toMatchObject({ taxable: omr(315.3), vat: omr(15.765), total: omr(331.065) });
    expect(inv).toMatchObject({ kind: 'order', paymentType: 'credit', status: 'unpaid', paidAmount: 0, cogs: omr(291.825), dueDate: addDays(todayISO(), 30) });
    const posted = ledgerFor(inv.number);
    expect(posted.map((e) => [e.category, e.kind, e.amount, e.vat])).toEqual([
      [LEDGER.MATERIAL_SALES, 'revenue', omr(315.3), omr(15.765)],
      [LEDGER.MATERIAL_COGS, 'direct_cost', omr(291.825), 0],
    ]);
    expect(order(so.id).lines.map((l) => l.invoicedQty)).toEqual([3, 1]);
    expect(errorOf(createInvoiceFromOrder(so.id, { paymentType: 'credit' }))).toBe('nothing_to_invoice');
    expect(ledger()).toHaveLength(2);

    // The rest is delivered and invoiced: the order closes itself.
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 2 }, { lineId: so.lines[1]!.id, qty: 1 }], DISPATCH));
    const second = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    expect(second.totals.taxable).toBe(omr(603) - omr(315.3));
    expect(order(so.id).status).toBe('closed');
    const pnl = profitAndLoss(ledger(), { sector: 'construction' });
    expect(pnl.revenue).toBe(omr(603));
    expect(pnl.outputVat).toBe(inv.totals.vat + second.totals.vat);
    expect(pnl.directCost).toBe(omr(100 * 1.27 + 187.5 * 2.3));
  });

  it('costs goods at the average cost on the day they were delivered', () => {
    const so = standardOrder();
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 1 }], DISPATCH)); // 20 bags at 1.270
    as('proc');
    const po = ok(createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: todayISO(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 500, unitCost: omr(1.5) }] }));
    ok(submitPurchaseOrder(po.id));
    as('mgr');
    ok(approvePurchaseOrder(po.id));
    ok(receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 500 }], { supplierInvoiceNo: 'S-1' }));
    expect(sku(f.cement.id).avgCost).toBeGreaterThan(omr(1.27));
    as('sales');
    const inv = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    expect(inv.cogs).toBe(omr(25.4));
    expect(ledgerFor(inv.number).find((e) => e.category === LEDGER.MATERIAL_COGS)!.amount).toBe(omr(25.4));
  });

  it('follows the VAT setting: disabled, or a different rate', () => {
    useSettings.setState({ vatEnabled: false });
    const noVat = ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }], payment: { method: 'cash' } }));
    expect(noVat.totals).toMatchObject({ taxable: omr(14.5), vat: 0, total: omr(14.5), ratePct: 0 });
    expect(ledgerFor(noVat.number)[0]).toMatchObject({ amount: omr(14.5), vat: 0 });

    useSettings.setState({ vatEnabled: true, vatRatePct: 10 });
    const ten = ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }], payment: { method: 'cash' } }));
    expect(ten.totals).toMatchObject({ taxable: omr(14.5), vat: omr(1.45), total: omr(15.95), ratePct: 10 });
    expect(ledgerFor(ten.number)[0]).toMatchObject({ amount: omr(14.5), vat: omr(1.45) });

    // An order quoted at 10 % is invoiced at the rate in force on the invoice date.
    const so = standardOrder();
    expect(so.totals.vat).toBe(omr(60.3));
    ok(createDeliveryChallan(so.id, so.lines.map((l) => ({ lineId: l.id, qty: l.qty })), DISPATCH));
    useSettings.setState({ vatRatePct: 5 });
    expect(ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' })).totals).toMatchObject({ vat: omr(30.15), total: omr(633.15) });
  });

  it('keeps zero-rated lines out of the taxable amount', () => {
    const sale = ok(
      counterSale({
        lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }, { skuId: f.exempt.id, unit: 'pcs', qty: 2, discountPct: 10 }],
        payment: { method: 'card', reference: 'POS-1' },
        // 10 % is beyond what a sales officer may give on their own: the manager's PIN approves it.
        approval: { managerPin: '4263' },
      }),
    );
    expect(sale.totals).toMatchObject({ taxable: omr(14.5), exempt: omr(18), vat: omr(0.725), total: omr(33.225) });
    expect(ledgerFor(sale.number)[0]).toMatchObject({ amount: omr(32.5), vat: omr(0.725) });
  });

  it('issues cash invoices as paid and refuses credit invoices to cash customers', () => {
    const so = ok(createSalesOrder({ customerId: f.cashCustomer.id, lines: [{ skuId: f.cement.id, unit: 'bag', qty: 40 }] }));
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 40 }], DISPATCH));
    expect(errorOf(createInvoiceFromOrder(so.id, { paymentType: 'credit' }))).toBe('credit_not_allowed');
    const inv = ok(createInvoiceFromOrder(so.id, { paymentType: 'cash', paymentMethod: 'card' }));
    expect(inv).toMatchObject({ status: 'paid', paidAmount: inv.totals.total, dueDate: todayISO() });
    expect(inv.payments).toMatchObject([{ amount: omr(60.9), method: 'card' }]);
    expect(errorOf(recordCustomerPayment(inv.id, { amount: 1000, method: 'cash' }))).toBe('invalid_status');
  });

  it('records customer payments without ever overpaying', () => {
    const so = standardOrder();
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 3 }, { lineId: so.lines[1]!.id, qty: 1 }], DISPATCH));
    const inv = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' })); // 331.065
    expect(errorOf(recordCustomerPayment(inv.id, { amount: 0, method: 'cash' }))).toBe('invalid_amount');
    expect(errorOf(recordCustomerPayment(inv.id, { amount: 1.5, method: 'cash' }))).toBe('invalid_amount');
    expect(errorOf(recordCustomerPayment(inv.id, { amount: omr(331.066), method: 'cash' }))).toBe('overpayment');
    expect(errorOf(recordCustomerPayment(inv.id, { amount: omr(10), method: 'cash', date: addDays(todayISO(), 1) }))).toBe('future_date');
    const part = ok(recordCustomerPayment(inv.id, { amount: omr(131.065), method: 'bank_transfer', reference: 'TRF-1' }));
    expect(part).toMatchObject({ status: 'partially_paid', paidAmount: omr(131.065) });
    expect(customerBalance(getConstruction(), f.creditCustomer.id)).toBe(omr(200));
    expect(errorOf(recordCustomerPayment(inv.id, { amount: omr(200.001), method: 'cash' }))).toBe('overpayment');
    expect(ok(recordCustomerPayment(inv.id, { amount: omr(200), method: 'cheque' })).status).toBe('paid');
    expect(errorOf(recordCustomerPayment(inv.id, { amount: 1, method: 'cash' }))).toBe('invalid_status');
    // Payments are not P&L: only the invoice posted.
    expect(ledger()).toHaveLength(2);
  });

  it('voids an order invoice (manager only): ledger nets to zero and the delivery can be invoiced again', () => {
    const so = standardOrder();
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 5 }, { lineId: so.lines[1]!.id, qty: 2 }], DISPATCH));
    const inv = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    expect(order(so.id).status).toBe('closed');
    expect(errorOf(voidInvoice(inv.id, 'Wrong customer'))).toBe('forbidden');
    as('mgr');
    expect(errorOf(voidInvoice(inv.id, '  '))).toBe('reason_required');
    const voided = ok(voidInvoice(inv.id, 'Wrong LPO reference'));
    expect(voided).toMatchObject({ status: 'void', voidedBy: 'CN-2001', voidReason: 'Wrong LPO reference' });
    const entries = ledgerFor(inv.number);
    expect(entries).toHaveLength(4);
    expect(entries.reduce((s, e) => s + e.amount, 0)).toBe(0);
    expect(entries.reduce((s, e) => s + e.vat, 0)).toBe(0);
    expect(order(so.id)).toMatchObject({ status: 'delivered' });
    expect(order(so.id).lines.every((l) => l.invoicedQty === 0)).toBe(true);
    // Goods stay delivered — stock is not touched.
    expect(sku(f.cement.id).stockQty).toBe(900);
    expect(errorOf(voidInvoice(inv.id, 'again'))).toBe('invalid_status');
    const again = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    expect(again.totals.total).toBe(inv.totals.total);
    expect(profitAndLoss(ledger()).revenue).toBe(omr(603));

    ok(recordCustomerPayment(again.id, { amount: omr(100), method: 'cash' }));
    expect(errorOf(voidInvoice(again.id, 'has a payment'))).toBe('has_payments');
  });
});

describe('counter sales', () => {
  it('deducts stock, issues a paid cash invoice and posts revenue, VAT and COGS in one step', () => {
    const sale = ok(
      counterSale({
        lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }, { skuId: f.sand.id, unit: 'm3', qty: 2.5 }],
        payment: { method: 'cash', tendered: omr(30) },
      }),
    );
    expect(sale).toMatchObject({ kind: 'counter', customerId: WALK_IN_CUSTOMER_ID, status: 'paid', paymentType: 'cash', tendered: omr(30), change: omr(2.962) });
    // 14.500 + 11.250 = 25.750; VAT 1.2875 rounds half-up to 1.288.
    expect(sale.totals).toMatchObject({ taxable: omr(25.75), vat: 1288, total: 27038 });
    expect(sale.cogs).toBe(omr(12.7 + 8));
    expect(sku(f.cement.id).stockQty).toBe(990);
    expect(sku(f.sand.id).stockQty).toBe(97.5);
    expect(ledgerFor(sale.number).map((e) => [e.category, e.amount, e.vat])).toEqual([
      [LEDGER.MATERIAL_SALES, omr(25.75), 1288],
      [LEDGER.MATERIAL_COGS, omr(20.7), 0],
    ]);
    expect(skuMovements(getConstruction(), f.sand.id)[0]).toMatchObject({ type: 'sale', qty: -2.5, refType: 'counter_sale', ref: sale.number, balanceAfter: 97.5 });
  });

  it('uses the price tier of a named customer and refuses short tender, bad lines and stock shortfalls', () => {
    const wholesale = ok(counterSale({ customerId: f.creditCustomer.id, lines: [{ skuId: f.cement.id, unit: 'pallet', qty: 1 }], payment: { method: 'card' } }));
    expect(wholesale.lines[0]).toMatchObject({ unitPrice: omr(55.2), baseQty: 40 });
    expect(errorOf(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }], payment: { method: 'cash', tendered: omr(15) } }))).toBe('insufficient_tender');
    expect(errorOf(counterSale({ lines: [], payment: { method: 'cash' } }))).toBe('invalid_lines');
    expect(errorOf(counterSale({ lines: [{ skuId: f.cement.id, unit: 'trip', qty: 1 }], payment: { method: 'cash' } }))).toBe('invalid_unit');
    expect(errorOf(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: -1 }], payment: { method: 'cash' } }))).toBe('invalid_lines');
    expect(errorOf(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1, discountPct: 101 }], payment: { method: 'cash' } }))).toBe('invalid_lines');
    expect(errorOf(counterSale({ lines: [{ skuId: 'nope', unit: 'bag', qty: 1 }], payment: { method: 'cash' } }))).toBe('not_found');
    // Two lines of the same SKU are checked together against stock.
    expect(
      errorOf(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 500 }, { skuId: f.cement.id, unit: 'ton', qty: 23.1 }], payment: { method: 'cash' } })),
    ).toBe('insufficient_stock:CEM-OPC-50');
    expect(sku(f.cement.id).stockQty).toBe(960);
  });

  it('void returns the goods to stock at the cost they left at and reverses the ledger', () => {
    const sale = ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }, { skuId: f.sand.id, unit: 'm3', qty: 2.5 }], payment: { method: 'cash' } }));
    as('mgr');
    ok(voidInvoice(sale.id, 'Customer returned the goods'));
    expect(sku(f.cement.id)).toMatchObject({ stockQty: 1000, avgCost: omr(1.27) });
    expect(sku(f.sand.id)).toMatchObject({ stockQty: 100, avgCost: omr(3.2) });
    expect(skuMovements(getConstruction(), f.cement.id)[0]).toMatchObject({ type: 'return', qty: 10, refType: 'void', value: omr(12.7), balanceAfter: 1000 });
    const pnl = profitAndLoss(ledger());
    expect([pnl.revenue, pnl.directCost, pnl.outputVat]).toEqual([0, 0, 0]);
    expect(getConstruction().invoices[0]).toMatchObject({ status: 'void', paidAmount: 0 });
  });
});

describe('voiding an invoice the ledger only knows through the opening baseline', () => {
  it('posts negative entries today so the correction still reaches the P&L', () => {
    const sale = ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }], payment: { method: 'cash' } }));
    // Simulate an invoice of an earlier month: its revenue sits in a monthly summary, not under its own reference.
    useLedger.setState({ entries: [] });
    as('mgr');
    ok(voidInvoice(sale.id, 'Returned'));
    expect(ledgerFor(sale.number).map((e) => [e.category, e.amount, e.vat, e.date])).toEqual([
      [LEDGER.MATERIAL_SALES, -omr(14.5), -omr(0.725), todayISO()],
      [LEDGER.MATERIAL_COGS, -omr(12.7), 0, todayISO()],
    ]);
  });
});

describe('credit-limit enforcement', () => {
  const big = () => ({ customerId: f.creditCustomer.id, lpoNumber: 'LPO-9', lines: [{ skuId: f.rebar.id, unit: 'ton' as const, qty: 15 }] }); // 3,661.875 incl. VAT
  const extra = () => ({ customerId: f.creditCustomer.id, lpoNumber: 'LPO-10', lines: [{ skuId: f.rebar.id, unit: 'ton' as const, qty: 6 }] }); // 1,464.750 incl. VAT

  it('refuses an order that takes receivables + open orders + the order over the limit', () => {
    ok(createSalesOrder(big()));
    const status = customerCreditStatus(getConstruction(), f.creditCustomer.id, omr(1464.75));
    expect(status).toMatchObject({
      limit: omr(5000), receivables: 0, openOrders: omr(3661.875), used: omr(3661.875), available: omr(1338.125),
      wouldBe: omr(5126.625), wouldExceed: true, exceededBy: omr(126.625), overLimit: false,
    });
    const before = auditCount();
    expect(errorOf(createSalesOrder(extra()))).toBe('credit_limit_exceeded');
    // A sales officer cannot approve their own override.
    expect(errorOf(createSalesOrder(extra(), { managerOverride: true }))).toBe('credit_limit_exceeded');
    expect(errorOf(createSalesOrder(extra(), { managerPin: '0000' }))).toBe('credit_limit_exceeded');
    expect(getConstruction().salesOrders).toHaveLength(1);
    expect(auditCount()).toBe(before);
    // An order that fits exactly is accepted: 5.48 t → 1,274.1 + VAT = 1,337.805 ≤ 1,338.125 available.
    ok(createSalesOrder({ ...extra(), lines: [{ skuId: f.rebar.id, unit: 'ton', qty: 5.48 }] }));
  });

  it('lets the manager approve the excess, stores the override and audits it once', () => {
    ok(createSalesOrder(big()));
    as('mgr');
    const before = auditCount();
    const so = ok(createSalesOrder(extra(), { managerOverride: true }));
    expect(so.creditOverride).toMatchObject({ approvedBy: 'CN-2001', limit: omr(5000), exposureBefore: omr(3661.875), exceededBy: omr(126.625) });
    expect(auditCount()).toBe(before + 1);
    expect(lastAudit()).toMatchObject({
      action: 'approve', entity: 'sales_order', entityId: so.number, actorId: 'CN-2001', workspace: 'construction',
      meta: { creditOverride: true, exceededBy: omr(126.625), approvedBy: 'CN-2001', creditLimit: omr(5000), total: omr(1464.75) },
    });
    expect(lastAudit().summary_en).toContain('credit limit override');
    expect(customerCreditStatus(getConstruction(), f.creditCustomer.id)).toMatchObject({ overLimit: true, available: 0 });
    expect(verifyAuditChain().valid).toBe(true);
  });

  it('accepts a manager PIN typed at the sales officer screen', () => {
    ok(createSalesOrder(big()));
    const so = ok(createSalesOrder(extra(), { managerPin: '9999' }));
    expect(so.creditOverride?.approvedBy).toBe('DH-0001');
    expect(so.createdBy).toBe('CN-2002');
  });

  it('counts invoiced balances and frees credit on payment or cancellation; cash customers have no limit', () => {
    const so = ok(createSalesOrder(big()));
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 4 }], DISPATCH));
    const inv = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    expect(customerCreditStatus(getConstruction(), f.creditCustomer.id)).toMatchObject({
      receivables: omr(976.5), openOrders: omr(2685.375), used: omr(3661.875),
    });
    expect(errorOf(createSalesOrder(extra()))).toBe('credit_limit_exceeded');
    ok(recordCustomerPayment(inv.id, { amount: omr(976.5), method: 'bank_transfer' }));
    const second = ok(createSalesOrder(extra()));
    expect(errorOf(createSalesOrder(extra()))).toBe('credit_limit_exceeded');
    ok(cancelSalesOrder(second.id, 'Customer changed the order'));
    ok(createSalesOrder(extra()));
    ok(createSalesOrder({ customerId: f.cashCustomer.id, lines: [{ skuId: f.rebar.id, unit: 'ton', qty: 80 }] }));
  });

  it('reserves credit limits and terms for the manager', () => {
    expect(errorOf(addCustomer({ name_en: 'New Co', name_ar: 'شركة جديدة', address_en: '', address_ar: '', type: 'credit', priceTier: 'wholesale', phone: '1', creditLimit: omr(1000) }))).toBe('credit_terms_manager_only');
    ok(addCustomer({ name_en: 'New Co', name_ar: 'شركة جديدة', address_en: '', address_ar: '', type: 'cash', priceTier: 'retail', phone: '1' }));
    expect(errorOf(updateCustomer(f.creditCustomer.id, { creditLimit: omr(9000) }))).toBe('credit_terms_manager_only');
    expect(ok(updateCustomer(f.creditCustomer.id, { phone: '+968 2554 1111' })).creditLimit).toBe(omr(5000));
    expect(errorOf(updateCustomer(WALK_IN_CUSTOMER_ID, { phone: '1' }))).toBe('walk_in_customer');
    as('mgr');
    expect(ok(updateCustomer(f.creditCustomer.id, { creditLimit: omr(9000), paymentTermsDays: 45 }))).toMatchObject({ creditLimit: omr(9000), paymentTermsDays: 45 });
  });
});

describe('discount approval', () => {
  const tenBags = (discountPct: number, unitPrice?: number) => ({
    lines: [{ skuId: f.cement.id, unit: 'bag' as const, qty: 10, discountPct, ...(unitPrice !== undefined ? { unitPrice } : {}) }],
  });

  it('lets a sales officer give up to 5 % and refuses more, a price below cost or a free sale without a manager', () => {
    const before = getConstruction();
    const stock = sku(f.cement.id).stockQty;
    expect(DISCOUNT_APPROVAL_PCT).toBe(5);
    ok(counterSale({ ...tenBags(5), payment: { method: 'cash' } }));
    expect(errorOf(counterSale({ ...tenBags(5.5), payment: { method: 'cash' } }))).toBe('discount_approval_required');
    // 100 % at the counter: the case the audit found going through as a 0.000 tax invoice.
    const after = getConstruction();
    expect(errorOf(counterSale({ ...tenBags(100), payment: { method: 'cash' } }))).toBe('discount_approval_required');
    // A unit price typed below the list price counts as a discount; below the average cost it always needs the manager.
    expect(errorOf(counterSale({ ...tenBags(0, omr(1.36)), payment: { method: 'cash' } }))).toBe('discount_approval_required');
    expect(errorOf(counterSale({ ...tenBags(0, omr(1.2)), payment: { method: 'cash' } }))).toBe('discount_approval_required');
    expect(getConstruction()).toBe(after); // refusals change nothing
    expect(sku(f.cement.id).stockQty).toBe(stock - 10);
    expect(before).not.toBe(after);
    // The same rule on quotations and orders, priced through the preview first.
    const preview = previewSale(getConstruction(), { customerId: f.cashCustomer.id, ...tenBags(10) }, { vatEnabled: true, ratePct: 5 });
    expect(preview.discount).toMatchObject({ maxDiscountPct: 10, belowCost: false, zeroTotal: false, needsApproval: true });
    expect(previewSale(getConstruction(), { customerId: f.cashCustomer.id, ...tenBags(20) }, { vatEnabled: true, ratePct: 5 }).discount.belowCost).toBe(true);
    expect(errorOf(createQuotation({ customerId: f.cashCustomer.id, validUntil: addDays(todayISO(), 7), ...tenBags(10) }))).toBe('discount_approval_required');
    expect(errorOf(createSalesOrder({ customerId: f.cashCustomer.id, ...tenBags(10) }))).toBe('discount_approval_required');
  });

  it('takes a manager PIN at the counter (a wrong PIN is refused), records the approval and audits it', () => {
    expect(errorOf(counterSale({ ...tenBags(100), approval: { managerPin: '0000' }, payment: { method: 'cash' } }))).toBe('discount_approval_required');
    const free = ok(counterSale({ ...tenBags(100), approval: { managerPin: '4263' }, payment: { method: 'cash' } }));
    expect(free.totals.total).toBe(0);
    expect(free.discountApproval).toMatchObject({ approvedBy: 'CN-2001', maxDiscountPct: 100, zeroTotal: true, belowCost: true });
    expect(lastAudit()).toMatchObject({ action: 'discount', entityId: free.number });
    expect(lastAudit().summary_en).toContain('approved by CN-2001');
    // A signed-in manager is the approver.
    as('mgr');
    const quotation = ok(createQuotation({ customerId: f.cashCustomer.id, validUntil: addDays(todayISO(), 7), ...tenBags(20) }));
    expect(quotation.discountApproval).toMatchObject({ approvedBy: 'CN-2001', maxDiscountPct: 20 });
    // The approval travels with the quoted prices: the sales officer can accept it without asking again.
    as('sales');
    const accepted = ok(acceptQuotation(quotation.id, {}));
    expect(accepted.discountApproval).toMatchObject({ approvedBy: 'CN-2001' });
    // Re-pricing the lines checks again.
    const fresh = ok(createQuotation({ customerId: f.cashCustomer.id, validUntil: addDays(todayISO(), 7), ...tenBags(2) }));
    expect(errorOf(updateQuotation(fresh.id, tenBags(30)))).toBe('discount_approval_required');
    expect(ok(updateQuotation(fresh.id, tenBags(30), { managerPin: '4263' })).discountApproval).toMatchObject({ maxDiscountPct: 30 });
  });

  it('sells counted units whole: 3 bags, never 3.5 (measured units keep their decimals)', () => {
    expect(errorOf(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 3.5 }], payment: { method: 'cash' } }))).toBe('invalid_lines');
    expect(errorOf(counterSale({ lines: [{ skuId: f.rebar.id, unit: 'bar', qty: 3.333 }], payment: { method: 'cash' } }))).toBe('invalid_lines');
    expect(ok(counterSale({ lines: [{ skuId: f.rebar.id, unit: 'ton', qty: 0.5 }], payment: { method: 'cash' } })).lines[0]!.baseQty).toBe(46.875);
    expect(ok(counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 1.25 }], payment: { method: 'cash' } })).lines[0]!.qty).toBe(1.25);
    expect([isWholeUnit('bag'), isWholeUnit('pallet'), isWholeUnit('ton'), isWholeUnit('m3')]).toEqual([true, true, false, false]);
    // A delivery of a counted unit is whole too.
    const so = ok(createSalesOrder({ customerId: f.cashCustomer.id, lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }] }));
    expect(errorOf(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 2.5 }], DISPATCH))).toBe('invalid_lines');
    expect(ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 3 }], DISPATCH)).lines[0]!.qty).toBe(3);
  });
});

describe('quotations', () => {
  const input = () => ({ customerId: f.creditCustomer.id, validUntil: addDays(todayISO(), 7), lines: [{ skuId: f.cement.id, unit: 'ton' as const, qty: 10, discountPct: 5 }] });

  it('runs draft → sent → accepted against the customer LPO, creating the sales order at the quoted prices', () => {
    const q = ok(createQuotation(input()));
    expect(q).toMatchObject({ status: 'draft', totals: { taxable: omr(262.2), vat: omr(13.11), total: omr(275.31) } });
    expect(q.number).toMatch(/^QT-\d{4}-00001$/);
    expect(ok(sendQuotation(q.id)).status).toBe('sent');
    expect(errorOf(sendQuotation(q.id))).toBe('invalid_status');
    expect(errorOf(acceptQuotation(q.id, { lpoNumber: ' ' }))).toBe('lpo_required');
    const so = ok(acceptQuotation(q.id, { lpoNumber: 'LPO-77', lpoDate: todayISO() }));
    expect(so).toMatchObject({ quotationId: q.id, lpoNumber: 'LPO-77', lpoDate: todayISO(), status: 'open', totals: { total: omr(275.31) } });
    expect(so.lines[0]).toMatchObject({ unitPrice: omr(27.6), discountPct: 5, deliveredQty: 0, invoicedQty: 0 });
    const stored = getConstruction().quotations[0]!;
    expect(stored).toMatchObject({ status: 'accepted', salesOrderId: so.id });
    expect(errorOf(acceptQuotation(q.id, { lpoNumber: 'LPO-78' }))).toBe('invalid_status');
    expect(errorOf(updateQuotation(q.id, { notes: 'x' }))).toBe('invalid_status');
  });

  it('derives expiry from the validity date and refuses to send or accept an expired quotation', () => {
    expect(errorOf(createQuotation({ ...input(), validUntil: addDays(todayISO(), -1) }))).toBe('invalid_date');
    const q = ok(createQuotation({ ...input(), validUntil: todayISO() }));
    expect(quotationStatus(q)).toBe('draft');
    expect(quotationStatus(q, addDays(todayISO(), 1))).toBe('expired');
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 2 * 86_400_000);
    expect(quotationStatus(getConstruction().quotations[0]!)).toBe('expired');
    expect(errorOf(sendQuotation(q.id))).toBe('quotation_expired');
    expect(errorOf(acceptQuotation(q.id, { lpoNumber: 'LPO-1' }))).toBe('quotation_expired');
    // Extending the validity revives it.
    const revised = ok(updateQuotation(q.id, { validUntil: addDays(todayISO(), 5) }));
    expect(quotationStatus(revised)).toBe('draft');
    ok(acceptQuotation(q.id, { lpoNumber: 'LPO-1' }));
  });

  it('applies the credit limit on acceptance and records a rejection', () => {
    const q = ok(createQuotation({ ...input(), lines: [{ skuId: f.rebar.id, unit: 'ton', qty: 21 }] })); // 5,126.625
    expect(errorOf(acceptQuotation(q.id, { lpoNumber: 'LPO-5' }))).toBe('credit_limit_exceeded');
    expect(getConstruction().quotations[0]!.status).toBe('draft');
    expect(ok(rejectQuotation(q.id, 'Price too high')).rejectionReason).toBe('Price too high');
    const cash = ok(createQuotation({ ...input(), customerId: f.cashCustomer.id }));
    expect(ok(acceptQuotation(cash.id, {})).lpoNumber).toBeUndefined();
  });
});

describe('stock adjustments', () => {
  it('writes the movement and posts the value difference as a stock adjustment cost', () => {
    as('store');
    const loss = ok(adjustStock(f.cement.id, -12, 'damaged', 'Torn bags'));
    expect(loss).toMatchObject({ type: 'adjustment', qty: -12, value: -omr(15.24), balanceAfter: 988, reason: 'damaged' });
    expect(loss.ref).toMatch(/^ADJ-\d{4}-00001$/);
    expect(ledgerFor(loss.ref)).toMatchObject([{ category: LEDGER.STOCK_ADJUSTMENT, kind: 'direct_cost', amount: omr(15.24), vat: 0 }]);
    const gain = ok(adjustStock(f.cement.id, 5, 'found'));
    expect(ledgerFor(gain.ref)[0]!.amount).toBe(-omr(6.35));
    expect(sku(f.cement.id)).toMatchObject({ stockQty: 993, avgCost: omr(1.27) });
    expect(errorOf(adjustStock(f.cement.id, -994, 'lost'))).toBe('insufficient_stock:CEM-OPC-50');
    expect(errorOf(adjustStock(f.cement.id, 0, 'lost'))).toBe('invalid_input');
    expect(errorOf(adjustStock(f.cement.id, -1, 'other'))).toBe('reason_required');
    ok(adjustStock(f.cement.id, -993, 'count_correction'));
    expect(sku(f.cement.id).stockQty).toBe(0);
    as('sales');
    expect(errorOf(adjustStock(f.cement.id, 1, 'found'))).toBe('forbidden');
  });
});

describe('roles and audit', () => {
  it('re-checks the role inside every action', () => {
    const q = () => createQuotation({ customerId: f.cashCustomer.id, validUntil: todayISO(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }] });
    const sale = () => counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } });
    for (const who of ['store', 'proc', 'site', 'qs', 'dispatcher', 'nobody'] as const) {
      as(who);
      expect(errorOf(q())).toBe('forbidden');
      expect(errorOf(sale())).toBe('forbidden');
    }
    for (const who of ['sales', 'mgr', 'owner'] as const) {
      as(who);
      ok(q());
      ok(sale());
    }
    expect(sku(f.cement.id).stockQty).toBe(997);
  });

  it('enforces roles for users signed in through the real login', () => {
    logout();
    ok(login('construction', 'CN-2004', 'Store@2026'));
    expect(errorOf(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } }))).toBe('forbidden');
    ok(adjustStock(f.cement.id, -1, 'damaged'));
    logout();
    ok(login('construction', 'CN-2002', 'Sales@2026'));
    ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } }));
    logout();
    expect(errorOf(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } }))).toBe('forbidden');
  });

  it('writes exactly one audit entry per successful action and none for refusals', () => {
    const steps: (() => unknown)[] = [];
    let so!: SalesOrder;
    let invoiceId = '';
    steps.push(() => (so = standardOrder()));
    steps.push(() => ok(createDeliveryChallan(so.id, so.lines.map((l) => ({ lineId: l.id, qty: l.qty })), DISPATCH)));
    steps.push(() => (invoiceId = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' })).id));
    steps.push(() => ok(recordCustomerPayment(invoiceId, { amount: omr(100), method: 'cash' })));
    steps.push(() => ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } })));
    steps.push(() => ok(createQuotation({ customerId: f.cashCustomer.id, validUntil: todayISO(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }] })));
    for (const step of steps) {
      const before = auditCount();
      step();
      expect(auditCount()).toBe(before + 1);
      expect(lastAudit()).toMatchObject({ workspace: 'construction', actorId: 'CN-2002', actorRole: 'sales_officer' });
    }
    const before = auditCount();
    errorOf(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    errorOf(recordCustomerPayment(invoiceId, { amount: omr(99999), method: 'cash' }));
    expect(auditCount()).toBe(before);
    expect(verifyAuditChain().valid).toBe(true);
  });
});
