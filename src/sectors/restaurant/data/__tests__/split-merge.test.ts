import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyDiscount,
  mergeOrders,
  moveOrderToTable,
  openOrder,
  orderTotals,
  payOrder,
  shiftRunningTotals,
  splitOrderByLines,
  splitOrderEvenly,
  tableStates,
} from '..';
import { BIRYANI, CAKE, data, dineIn, errorOf, fire, KARAK, lastAudit, LATTE, must, orderById, resetAll, shiftOpen, signIn, T, takeaway } from './helpers';

beforeEach(resetAll);

describe('splitOrderByLines', () => {
  it('moves whole lines and parts of a quantity to new bills on the same table', () => {
    const order = dineIn(1, [{ ...BIRYANI, qty: 3 }, LATTE, CAKE, KARAK], 4); // 6.600 + 1.500 + 2.000 + 0.300 = 10.400
    const batch = fire(order.id);
    const [biryani, latte, cake] = orderById(order.id).lines;
    const before = orderTotals(orderById(order.id)).total;

    const { order: parent, children } = must(splitOrderByLines(order.id, [[latte!.id, { lineId: biryani!.id, qty: 1 }], [cake!.id, { lineId: biryani!.id, qty: 1 }]]));

    expect(children).toHaveLength(2);
    expect(parent.lines.map((l) => [l.itemId, l.qty])).toEqual([
      ['biryani', 1],
      ['karak', 1],
    ]);
    expect(children[0]!.lines.map((l) => [l.itemId, l.qty])).toEqual([
      ['latte', 1],
      ['biryani', 1],
    ]);
    // A whole line keeps its identity; a part of one is a new line with the same kitchen history.
    expect(children[0]!.lines[0]!.id).toBe(latte!.id);
    expect(children[0]!.lines[1]!.id).not.toBe(biryani!.id);
    expect(children[0]!.lines[1]).toMatchObject({ status: 'sent', batchId: batch });
    for (const child of children) {
      expect(child).toMatchObject({ status: 'open', tableId: T(1), parentOrderId: order.id, ticketNo: order.ticketNo, openedAt: order.openedAt });
      expect(child.number).not.toBe(order.number);
    }
    // No baisa lost between the bills.
    const totals = [parent, ...children].map((o) => orderTotals(orderById(o.id)).total);
    expect(totals).toEqual([2500, 3700, 4200]);
    expect(totals.reduce((a, b) => a + b, 0)).toBe(before);

    // The table shows all three bills; opening it returns the original; its four guests are counted once.
    const state = tableStates(data())[0]!;
    expect(state.orders.map((o) => o.id)).toEqual([order.id, children[0]!.id, children[1]!.id]);
    expect(state.total).toBe(before);
    expect(state.guests).toBe(4);
    expect(must(openOrder({ mode: 'dine_in', tableId: T(1) })).id).toBe(order.id);
    expect(lastAudit()).toMatchObject({ action: 'update', entity: 'pos_order', entityId: order.number });
  });

  it('lets each bill be paid on its own and frees the table with the last one', () => {
    shiftOpen();
    const order = dineIn(2, [BIRYANI, LATTE]);
    const { children } = must(splitOrderByLines(order.id, [[orderById(order.id).lines[1]!.id]]));
    const paidChild = must(payOrder(children[0]!.id, [{ method: 'card', amount: 1500 }]));
    expect(tableStates(data())[1]!.status).toBe('occupied');
    must(payOrder(order.id, [{ method: 'cash', amount: 2200 }]));
    expect(tableStates(data())[1]!.status).toBe('free');
    expect(shiftRunningTotals(data(), paidChild.shiftId!)).toMatchObject({ orders: 2, guests: 2, total: 3700 });
  });

  it('carries a percentage discount over and refuses to split an amount discount', () => {
    const order = takeaway([BIRYANI, LATTE]);
    must(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular' }));
    const { order: parent, children } = must(splitOrderByLines(order.id, [[orderById(order.id).lines[1]!.id]]));
    expect(orderTotals(parent).total).toBe(1980);
    expect(orderTotals(children[0]!).total).toBe(1350);

    const other = takeaway([BIRYANI, LATTE]);
    must(applyDiscount(other.id, { kind: 'amount', value: 500, reason: 'Voucher' }));
    expect(errorOf(splitOrderByLines(other.id, [[orderById(other.id).lines[0]!.id]]))).toBe('discount_blocks_split');
  });

  it('refuses empty groups, unknown lines, too large quantities and an emptied original', () => {
    const order = takeaway([{ ...KARAK, qty: 2 }, LATTE]);
    const [karak, latte] = order.lines;
    expect(errorOf(splitOrderByLines(order.id, []))).toBe('invalid_split');
    expect(errorOf(splitOrderByLines(order.id, [[]]))).toBe('invalid_split');
    expect(errorOf(splitOrderByLines(order.id, [['nope']]))).toBe('line_not_found');
    expect(errorOf(splitOrderByLines(order.id, [[{ lineId: karak!.id, qty: 3 }]]))).toBe('invalid_split_qty');
    expect(errorOf(splitOrderByLines(order.id, [[karak!.id], [{ lineId: karak!.id, qty: 1 }]]))).toBe('invalid_split_qty');
    expect(errorOf(splitOrderByLines(order.id, [[karak!.id, latte!.id]]))).toBe('invalid_split');
    expect(data().orders).toHaveLength(1);
    signIn('chef');
    expect(errorOf(splitOrderByLines(order.id, [[karak!.id]]))).toBe('forbidden');
  });
});

describe('splitOrderEvenly', () => {
  it('returns shares that add up to the total exactly', () => {
    const order = dineIn(1, [BIRYANI, BIRYANI, LATTE, KARAK]); // 6.200
    const shares = must(splitOrderEvenly(order.id, 3));
    expect(shares).toEqual([2067, 2067, 2066]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(orderTotals(orderById(order.id)).total);
    expect(must(splitOrderEvenly(order.id, 7)).reduce((a, b) => a + b, 0)).toBe(6200);
    expect(errorOf(splitOrderEvenly(order.id, 1))).toBe('invalid_parts');
    expect(errorOf(splitOrderEvenly(order.id, 2.5))).toBe('invalid_parts');
    expect(errorOf(splitOrderEvenly(takeaway().id, 2))).toBe('empty_order');
    // Nothing is stored.
    expect(orderById(order.id).lines).toHaveLength(3);
  });

  it('lets each guest pay their share as a separate tender on the same order', () => {
    signIn('cashier');
    const shift = shiftOpen();
    const order = dineIn(1, [BIRYANI, BIRYANI, LATTE, KARAK], 3);
    const shares = must(splitOrderEvenly(order.id, 3));
    const paid = must(
      payOrder(order.id, [
        { method: 'card', amount: shares[0]!, part: 1 },
        { method: 'cash', amount: 2100, part: 2 },
        { method: 'card', amount: shares[2]!, part: 3 },
      ]),
    );
    expect(paid.payments.map((p) => [p.part, p.method, p.amount, p.change ?? 0])).toEqual([
      [1, 'card', 2067, 0],
      [2, 'cash', 2067, 33],
      [3, 'card', 2066, 0],
    ]);
    expect(shiftRunningTotals(data(), shift.id)!.tenders).toEqual({ cash: 2067, card: 4133, delivery_app: 0 });
  });
});

describe('mergeOrders', () => {
  it('moves every line to the target bill and frees the source table', () => {
    const a = dineIn(1, [BIRYANI, KARAK], 2);
    const b = dineIn(3, [LATTE, CAKE], 3);
    fire(b.id);
    const merged = must(mergeOrders(a.id, b.id));
    expect(merged.lines.map((l) => [l.itemId, l.status])).toEqual([
      ['biryani', 'draft'],
      ['karak', 'draft'],
      ['latte', 'sent'],
      ['cake', 'sent'],
    ]);
    expect(merged.guests).toBe(5);
    expect(merged.sentAt).toBeDefined();
    expect(orderTotals(merged).total).toBe(2500 + 3500);
    expect(orderById(b.id)).toMatchObject({ status: 'void', mergedInto: a.id, lines: [] });
    const states = tableStates(data());
    expect(states[0]).toMatchObject({ status: 'occupied', guests: 5, total: 6000 });
    expect(states[2]!.status).toBe('free');
    expect(lastAudit()).toMatchObject({ action: 'update', entityId: a.number });
    // A merged-away order is not a cancellation.
    const shift = shiftOpen();
    expect(shiftRunningTotals(data(), shift.id)!.voidedOrders.count).toBe(0);
  });

  it('refuses the same order, closed orders and discounted bills', () => {
    const a = dineIn(1, [BIRYANI]);
    const b = dineIn(2, [LATTE]);
    expect(errorOf(mergeOrders(a.id, a.id))).toBe('same_order');
    expect(errorOf(mergeOrders(a.id, 'missing'))).toBe('order_not_found');
    must(applyDiscount(b.id, { kind: 'percent', value: 10, reason: 'Regular' }));
    expect(errorOf(mergeOrders(a.id, b.id))).toBe('discount_blocks_merge');
    expect(orderById(b.id).status).toBe('open');
  });
});

describe('moveOrderToTable', () => {
  it('moves the party with its split bills to a free table', () => {
    const order = dineIn(1, [BIRYANI, LATTE]);
    const { children } = must(splitOrderByLines(order.id, [[order.lines[1]!.id]]));
    dineIn(2, [KARAK]);
    expect(errorOf(moveOrderToTable(order.id, T(2)))).toBe('table_occupied');
    expect(errorOf(moveOrderToTable(order.id, 'nope'))).toBe('table_not_found');
    expect(errorOf(moveOrderToTable(takeaway([KARAK]).id, T(4)))).toBe('not_dine_in');
    expect(must(moveOrderToTable(order.id, T(4))).tableId).toBe(T(4));
    expect(orderById(children[0]!.id).tableId).toBe(T(4));
    const states = tableStates(data());
    expect(states.map((s) => s.status)).toEqual(['free', 'occupied', 'free', 'occupied']);
    expect(states[3]!.orders).toHaveLength(2);
    // Moving to the table it is already on changes nothing.
    expect(must(moveOrderToTable(order.id, T(4))).tableId).toBe(T(4));
  });
});
