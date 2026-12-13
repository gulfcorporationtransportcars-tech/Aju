import { beforeEach, describe, expect, it } from 'vitest';
import {
  addCashMovement,
  addLine,
  applyDiscount,
  closeShift,
  closedShifts,
  currentShift,
  openOrder,
  openShift,
  payOrder,
  shiftRunningTotals,
  voidLine,
  voidOrder,
  zReport,
} from '..';
import {
  audits,
  BIRYANI,
  CAKE,
  data,
  dineIn,
  errorOf,
  fire,
  KARAK,
  lastAudit,
  LATTE,
  MANAGER_PIN,
  must,
  nonIntegerMoney,
  orderById,
  resetAll,
  shiftById,
  shiftOpen,
  signIn,
  takeaway,
} from './helpers';
beforeEach(resetAll);

describe('openShift', () => {
  it('opens one shift per branch with an opening float', () => {
    signIn('cashier');
    const shift = must(openShift({ openingFloat: 50_000 }));
    expect(shift).toMatchObject({ status: 'open', branchId: 'BR1-MAWALEH', cashierId: 'RC-3002', openingFloat: 50_000, movements: [] });
    expect(shift.number).toMatch(/^SHF-\d{4}-00001$/);
    expect(currentShift(data())?.id).toBe(shift.id);
    expect(lastAudit()).toMatchObject({ action: 'shift', entity: 'pos_shift', entityId: shift.number });
    expect(errorOf(openShift({ openingFloat: 10_000 }))).toBe('shift_already_open');
  });

  it('is for the cashier and the manager, with a whole-baisa float', () => {
    signIn('waiter');
    expect(errorOf(openShift({ openingFloat: 50_000 }))).toBe('forbidden');
    signIn('restaurant_manager');
    expect(errorOf(openShift({ openingFloat: -1 }))).toBe('invalid_amount');
    expect(errorOf(openShift({ openingFloat: 50.5 }))).toBe('invalid_amount');
    expect(openShift({ openingFloat: 0 }).ok).toBe(true);
  });
});

describe('addCashMovement', () => {
  it('records drops, pay-ins and pay-outs with a reason', () => {
    signIn('cashier');
    const shift = shiftOpen();
    const before = audits().length;
    must(addCashMovement(shift.id, { kind: 'drop', amount: 20_000, reason: 'To the safe' }));
    must(addCashMovement(shift.id, { kind: 'pay_out', amount: 6500, reason: 'Ice from next door' }));
    const after = must(addCashMovement(shift.id, { kind: 'pay_in', amount: 10_000, reason: 'Change for 50s' }));
    expect(after.movements.map((m) => [m.kind, m.amount, m.reason, m.by])).toEqual([
      ['drop', 20_000, 'To the safe', 'RC-3002'],
      ['pay_out', 6500, 'Ice from next door', 'RC-3002'],
      ['pay_in', 10_000, 'Change for 50s', 'RC-3002'],
    ]);
    expect(audits().length).toBe(before + 3);
    expect(shiftRunningTotals(data(), shift.id)).toMatchObject({ cashDrops: 20_000, payOuts: 6500, payIns: 10_000 });
  });

  it('records any drop or pay-out, so a refusal never reveals the drawer, and the count shows the shortfall', () => {
    signIn('cashier');
    const shift = shiftOpen(10_000);
    // More than the drawer should hold is recorded all the same: no refusal brackets the expected cash.
    must(addCashMovement(shift.id, { kind: 'drop', amount: 10_001, reason: 'Safe' }));
    must(addCashMovement(shift.id, { kind: 'pay_out', amount: 500_000, reason: 'Supplier' }));
    must(payOrder(takeaway([BIRYANI]).id, [{ method: 'cash', amount: 5000 }])); // 2.200 in, 2.800 change
    must(addCashMovement(shift.id, { kind: 'drop', amount: 1, reason: 'Safe' }));
    // 10.000 + 2.200 − 10.001 − 500.000 − 0.001 = −497.802 expected; the drawer counts 1.000.
    const closed = must(closeShift(shift.id, { countedCash: 1000 }));
    expect(closed).toMatchObject({ expectedCash: -497_802, variance: 498_802 });
  });

  it('validates its input', () => {
    const shift = shiftOpen();
    expect(errorOf(addCashMovement(shift.id, { kind: 'drop', amount: 0, reason: 'Safe' }))).toBe('invalid_amount');
    expect(errorOf(addCashMovement(shift.id, { kind: 'drop', amount: 1000, reason: '  ' }))).toBe('reason_required');
    expect(errorOf(addCashMovement(shift.id, { kind: 'loan' as never, amount: 1000, reason: 'x' }))).toBe('invalid_kind');
    expect(errorOf(addCashMovement('missing', { kind: 'drop', amount: 1000, reason: 'x' }))).toBe('shift_not_found');
  });
});

describe('closeShift — blind count', () => {
  it('never reveals the expected cash before the count is submitted', () => {
    const shift = shiftOpen();
    must(payOrder(takeaway([BIRYANI]).id, [{ method: 'cash', amount: 2200 }]));
    const open = shiftById(shift.id);
    expect(open.expectedCash).toBeUndefined();
    expect(open.variance).toBeUndefined();
    expect(open.zReport).toBeUndefined();
    expect(zReport(data(), shift.id)).toBeNull();
    const running = shiftRunningTotals(data(), shift.id)!;
    expect(running).not.toHaveProperty('expectedCash');
    expect(running).not.toHaveProperty('variance');
    expect(JSON.stringify(data().shifts)).not.toContain('expectedCash');
  });

  it('computes float + cash sales − cash refunds − drops − pay-outs + pay-ins, then the variance', () => {
    signIn('cashier');
    const shift = shiftOpen(50_000);

    // Receipts: cash 4.000 (5.000 tendered), card 3.700, split 2.000 cash + 2.200 card, discounted cash 1.980.
    must(payOrder(takeaway([BIRYANI, LATTE, KARAK]).id, [{ method: 'cash', amount: 5000 }]));
    must(payOrder(takeaway([BIRYANI, LATTE]).id, [{ method: 'card', amount: 3700 }]));
    const split = dineIn(1, [BIRYANI, CAKE], 2);
    must(
      payOrder(split.id, [
        { method: 'cash', amount: 2000 },
        { method: 'card', amount: 2200 },
      ]),
    );
    const discounted = takeaway([BIRYANI]);
    must(applyDiscount(discounted.id, { kind: 'percent', value: 10, reason: 'Regular', managerPin: MANAGER_PIN }));
    must(payOrder(discounted.id, [{ method: 'cash', amount: 1980 }]));

    // A cash receipt that is refunded, an open order that is cancelled and a voided line.
    const refunded = must(payOrder(takeaway([CAKE]).id, [{ method: 'cash', amount: 2000 }]));
    must(voidOrder(refunded.id, { reason: 'Hair in the cake', managerPin: MANAGER_PIN }));
    const cancelled = takeaway([KARAK, KARAK]);
    fire(cancelled.id);
    must(voidOrder(cancelled.id, { reason: 'Walked out', managerPin: MANAGER_PIN }));
    // An order discarded before anything was fired is not a void on the report.
    must(voidOrder(takeaway([KARAK]).id, { reason: '' }));
    const kept = dineIn(2, [LATTE, KARAK]);
    fire(kept.id);
    must(voidLine(kept.id, orderById(kept.id).lines[1]!.id, { reason: 'Spilled', managerPin: MANAGER_PIN }));
    must(payOrder(kept.id, [{ method: 'card', amount: 1500 }]));

    must(addCashMovement(shift.id, { kind: 'drop', amount: 30_000, reason: 'Safe' }));
    must(addCashMovement(shift.id, { kind: 'pay_out', amount: 1500, reason: 'Milk run' }));
    must(addCashMovement(shift.id, { kind: 'pay_in', amount: 5000, reason: 'Coins' }));

    // 50.000 + (4.000 + 2.000 + 1.980 + 2.000) − 2.000 refund − 30.000 − 1.500 + 5.000 = 31.480
    const expected = 31_480;
    const closed = must(closeShift(shift.id, { countedCash: 31_300, note: 'Short a few coins' }));
    expect(closed).toMatchObject({ status: 'closed', closedBy: 'RC-3002', countedCash: 31_300, expectedCash: expected, variance: -180, note: 'Short a few coins' });

    const z = zReport(data(), shift.id)!;
    expect(z).toMatchObject({
      shiftNumber: shift.number,
      cashierId: 'RC-3002',
      receiptsIssued: 6, // the refunded one included
      orders: 5, // the refunded receipt taken back out, as the day's figures do
      openingFloat: 50_000,
      cashSales: 9980,
      cashRefunds: 2000,
      cashDrops: 30_000,
      payOuts: 1500,
      payIns: 5000,
      expectedCash: expected,
      countedCash: 31_300,
      variance: -180,
      tenders: { cash: 9980, card: 7400, delivery_app: 0 },
      refunds: { count: 1, total: 2000, cash: 2000, card: 0, delivery_app: 0, vat: 95, net: 1905 },
      voidedOrders: { count: 1, amount: 600 },
      voidedLines: { count: 1, amount: 300 },
      discountCount: 1,
      openOrdersAtClose: 0,
    });
    // Gross − discounts − refunds = net; net + VAT = receipts total after refunds = collected − refunded.
    expect(z.grossSales - z.discounts - z.refunds.net!).toBe(z.netSales);
    expect(z.netSales + z.vat).toBe(z.total);
    expect(z.total).toBe(4000 + 3700 + 4200 + 1980 + 2000 + 1500 - 2000);
    expect(z.tenders.cash + z.tenders.card + z.tenders.delivery_app).toBe(z.total + z.refunds.total);
    expect(z.discounts).toBe(209); // 0.220 off the menu price: 2.095 net before, 1.886 net after
    expect(z.byMode.takeaway.orders).toBe(3); // 4 issued, 1 refunded
    expect(z.byMode.dine_in).toMatchObject({ orders: 2, total: 5700 });
    expect(z.guests).toBe(4 + 2 + 2);
    expect(z.averageTicket).toBe(Math.round(z.netSales / 5));
    expect(nonIntegerMoney(z)).toEqual([]);

    expect(lastAudit()).toMatchObject({ action: 'shift', entityId: shift.number });
    expect(lastAudit().meta).toMatchObject({ counted: 31_300, expected, variance: -180, receipts: 6 });
    expect(currentShift(data())).toBeUndefined();
    expect(closedShifts(data()).map((s) => s.id)).toEqual([shift.id]);
    // The running totals of a closed shift are the frozen ones.
    expect(shiftRunningTotals(data(), shift.id)).toMatchObject({ orders: 5, receiptsIssued: 6, total: z.total });
    expect(errorOf(closeShift(shift.id, { countedCash: 0 }))).toBe('shift_not_open');
    expect(errorOf(addCashMovement(shift.id, { kind: 'pay_in', amount: 100, reason: 'x' }))).toBe('shift_not_open');
  });

  it('shows a refund of an earlier shift in the shift that pays it out', () => {
    const first = shiftOpen(20_000);
    const paid = must(payOrder(takeaway([BIRYANI]).id, [{ method: 'cash', amount: 2200 }]));
    must(closeShift(first.id, { countedCash: 22_200 }));
    expect(zReport(data(), first.id)).toMatchObject({ variance: 0, orders: 1 });

    const second = shiftOpen(20_000);
    must(voidOrder(paid.id, { reason: 'Came back the next day' }));
    const closed = must(closeShift(second.id, { countedCash: 17_800 }));
    // The refund is taken out of the shift that pays it, as the ledger dates it on the refund day.
    expect(closed.zReport).toMatchObject({ receiptsIssued: 0, orders: -1, total: -2200, cashRefunds: 2200, expectedCash: 17_800, variance: 0 });
    // The first shift's report is a frozen snapshot.
    expect(zReport(data(), first.id)).toMatchObject({ orders: 1, cashRefunds: 0, expectedCash: 22_200 });
  });

  it('refuses while orders are open unless a manager forces it', () => {
    signIn('cashier');
    const shift = shiftOpen();
    const order = must(openOrder({ mode: 'takeaway' }));
    must(addLine(order.id, KARAK));
    expect(errorOf(closeShift(shift.id, { countedCash: 50_000 }))).toBe('open_orders');
    expect(errorOf(closeShift(shift.id, { countedCash: 50_000, force: true }))).toBe('approval_required');
    expect(errorOf(closeShift(shift.id, { countedCash: 50_000, force: true, managerPin: '9876' }))).toBe('invalid_pin');
    expect(shiftById(shift.id).status).toBe('open');
    const closed = must(closeShift(shift.id, { countedCash: 50_000, force: true, managerPin: MANAGER_PIN }));
    // The Z-report names the manager who approved closing with the order still open.
    expect(closed.zReport).toMatchObject({ openOrdersAtClose: 1, variance: 0, forceApprovedBy: 'RC-3001' });
    expect(lastAudit().summary_ar).toContain('الفرق مطابق');
  });

  it('validates the count and the role', () => {
    const shift = shiftOpen();
    expect(errorOf(closeShift(shift.id, { countedCash: -1 }))).toBe('invalid_amount');
    expect(errorOf(closeShift(shift.id, { countedCash: 10.5 }))).toBe('invalid_amount');
    expect(errorOf(closeShift('missing', { countedCash: 0 }))).toBe('shift_not_found');
    signIn('waiter');
    expect(errorOf(closeShift(shift.id, { countedCash: 50_000 }))).toBe('forbidden');
  });
});
