import { beforeEach, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@/core/audit';
import { todayISO } from '@/core/date';
import {
  addLine,
  applyDiscount,
  markBillPrinted,
  openOrder,
  openOrders,
  orderTotals,
  removeDiscount,
  removeLine,
  sendToKitchen,
  setItemAvailability,
  setOrderDetails,
  tableStates,
  updateLine,
  voidLine,
  voidOrder,
} from '..';
import { audits, BIRYANI, CAKE, data, dineIn, errorOf, fire, KARAK, lastAudit, LATTE, MANAGER_PIN, must, orderById, resetAll, signIn, signOut, T, takeaway } from './helpers';

beforeEach(resetAll);

describe('openOrder', () => {
  it('numbers orders and restarts the ticket number every day', () => {
    const a = must(openOrder({ mode: 'takeaway', customer: { name: ' Salim ', phone: '+968 9123 4567' } }));
    const b = must(openOrder({ mode: 'drive_up', carPlate: '54321 BH', carDescription: 'White Land Cruiser' }));
    expect(a.number).toMatch(/^ORD-\d{4}-00001$/);
    expect(b.number).toMatch(/^ORD-\d{4}-00002$/);
    expect([a.ticketNo, b.ticketNo]).toEqual([1, 2]);
    expect(a).toMatchObject({ status: 'open', branchId: 'BR1-MAWALEH', customerName: 'Salim', waiterId: 'RC-3001', lines: [], payments: [] });
    expect(b).toMatchObject({ carPlate: '54321 BH', carDescription: 'White Land Cruiser' });
    expect(data().ticketCounters['BR1-MAWALEH']).toEqual({ date: todayISO(), last: 2 });
  });

  it('seats one bill per table: opening an occupied table returns the order already there', () => {
    const first = must(openOrder({ mode: 'dine_in', tableId: T(1), guests: 3 }));
    const again = must(openOrder({ mode: 'dine_in', tableId: T(1), guests: 5 }));
    expect(again.id).toBe(first.id);
    expect(again.guests).toBe(3);
    expect(data().orders).toHaveLength(1);
    expect(must(openOrder({ mode: 'dine_in', tableId: T(2) })).guests).toBe(1);
  });

  it('validates the mode, the table, the guests and the delivery channel', () => {
    expect(errorOf(openOrder({ mode: 'dine_in' }))).toBe('table_required');
    expect(errorOf(openOrder({ mode: 'dine_in', tableId: 'nope' }))).toBe('table_not_found');
    expect(errorOf(openOrder({ mode: 'dine_in', tableId: T(1), guests: 0 }))).toBe('invalid_guests');
    expect(errorOf(openOrder({ mode: 'delivery' }))).toBe('channel_required');
    expect(errorOf(openOrder({ mode: 'delivery', channel: 'akeed' }))).toBe('channel_not_found'); // switched off
    expect(errorOf(openOrder({ mode: 'picnic' as never }))).toBe('invalid_mode');
    const delivery = must(openOrder({ mode: 'delivery', channel: 'talabat', externalRef: 'TLB-1' }));
    expect(delivery).toMatchObject({ channel: 'talabat', externalRef: 'TLB-1' });
  });

  it('is for order-taking roles only', () => {
    signIn('chef');
    expect(errorOf(openOrder({ mode: 'takeaway' }))).toBe('forbidden');
    signIn('waiter');
    expect(openOrder({ mode: 'takeaway' }).ok).toBe(true);
    signIn('super_admin');
    expect(openOrder({ mode: 'takeaway' }).ok).toBe(true);
    signOut();
    expect(errorOf(openOrder({ mode: 'takeaway' }))).toBe('forbidden');
    signIn('logistics_manager' as never);
    expect(errorOf(openOrder({ mode: 'takeaway' }))).toBe('forbidden');
  });
});

describe('order lines', () => {
  it('freezes names, size, modifiers and price on the line', () => {
    const order = takeaway();
    const line = must(addLine(order.id, { itemId: 'latte', sizeId: 'large', modifierOptionIds: ['opt_shot', 'opt_cheese'], qty: 2, note: ' extra hot ' }));
    expect(line).toMatchObject({
      itemId: 'latte',
      categoryId: 'cat_drinks',
      name_en: 'Latte',
      name_ar: 'لاتيه',
      size: { id: 'large', name_en: 'Large' },
      qty: 2,
      unitPrice: 1800 + 300 + 200,
      note: 'extra hot',
      station: 'barista',
      prepMinutes: 4,
      status: 'draft',
    });
    expect(line.modifiers.map((m) => [m.optionId, m.price])).toEqual([
      ['opt_shot', 300],
      ['opt_cheese', 200],
    ]);
    expect(orderTotals(orderById(order.id)).total).toBe(4600);
  });

  it('defaults to the default size and a quantity of one', () => {
    const order = takeaway();
    expect(must(addLine(order.id, LATTE))).toMatchObject({ size: { id: 'regular' }, qty: 1, unitPrice: 1500 });
  });

  it('refuses sold-out items, unknown sizes, bad quantities and modifier violations', () => {
    const order = takeaway();
    expect(errorOf(addLine(order.id, { itemId: 'nope' }))).toBe('item_not_found');
    expect(errorOf(addLine(order.id, { itemId: 'latte', sizeId: 'huge' }))).toBe('size_not_found');
    expect(errorOf(addLine(order.id, { itemId: 'karak', qty: 0 }))).toBe('invalid_qty');
    expect(errorOf(addLine(order.id, { itemId: 'karak', qty: 1.5 }))).toBe('invalid_qty');
    expect(errorOf(addLine(order.id, { itemId: 'biryani' }))).toBe('modifier_min');
    expect(errorOf(addLine(order.id, { itemId: 'biryani', modifierOptionIds: ['opt_mild', 'opt_hot'] }))).toBe('modifier_max');
    expect(errorOf(addLine(order.id, { itemId: 'latte', modifierOptionIds: ['opt_shot', 'opt_cheese', 'opt_syrup'] }))).toBe('modifier_max');
    expect(errorOf(addLine(order.id, { itemId: 'karak', modifierOptionIds: ['opt_shot'] }))).toBe('modifier_not_found');
    must(setItemAvailability('cake', false));
    expect(errorOf(addLine(order.id, CAKE))).toBe('item_unavailable');
    must(setItemAvailability('cake', true));
    expect(addLine(order.id, CAKE).ok).toBe(true);
    expect(errorOf(addLine('missing', KARAK))).toBe('order_not_found');
  });

  it('raises the quantity when the same selection is tapped again, and keeps different selections apart', () => {
    const order = takeaway([KARAK, KARAK, { itemId: 'karak', note: 'no sugar' }, BIRYANI, { itemId: 'biryani', modifierOptionIds: ['opt_hot'] }]);
    expect(order.lines.map((l) => [l.itemId, l.qty, l.note ?? ''])).toEqual([
      ['karak', 2, ''],
      ['karak', 1, 'no sugar'],
      ['biryani', 1, ''],
      ['biryani', 1, ''],
    ]);
  });

  it('edits and removes lines only until they are sent to the kitchen', () => {
    const order = takeaway([LATTE, KARAK]);
    const [latte, karak] = order.lines;
    const updated = must(updateLine(order.id, latte!.id, { qty: 3, sizeId: 'large', modifierOptionIds: ['opt_shot'], note: 'to go' }));
    expect(updated).toMatchObject({ id: latte!.id, qty: 3, unitPrice: 2100, note: 'to go', size: { id: 'large' } });
    expect(errorOf(updateLine(order.id, latte!.id, { qty: 100 }))).toBe('invalid_qty');
    expect(must(removeLine(order.id, karak!.id)).lines).toHaveLength(1);

    const sent = must(sendToKitchen(order.id));
    expect(sent.lineIds).toEqual([latte!.id]);
    expect(sent.order.lines[0]).toMatchObject({ status: 'sent', batchId: sent.batchId });
    expect(sent.order.sentAt).toBeDefined();
    expect(errorOf(updateLine(order.id, latte!.id, { qty: 1 }))).toBe('line_already_sent');
    expect(errorOf(removeLine(order.id, latte!.id))).toBe('line_already_sent');
    expect(errorOf(sendToKitchen(order.id))).toBe('nothing_to_send');

    // A second round is a second batch.
    must(addLine(order.id, CAKE));
    const second = must(sendToKitchen(order.id));
    expect(second.batchId).not.toBe(sent.batchId);
    expect(orderById(order.id).lines.map((l) => l.status)).toEqual(['sent', 'sent']);
  });

  it('updates the order details', () => {
    const order = dineIn(1, [KARAK], 2);
    expect(must(setOrderDetails(order.id, { guests: 4, customerName: 'Maryam', note: 'birthday' }))).toMatchObject({ guests: 4, customerName: 'Maryam', note: 'birthday' });
    expect(must(setOrderDetails(order.id, { customerName: '' })).customerName).toBeUndefined();
    expect(errorOf(setOrderDetails(order.id, { guests: 0 }))).toBe('invalid_guests');
  });
});

describe('voidLine', () => {
  it('removes an unsent line freely, without approval or audit', () => {
    signIn('waiter');
    const order = takeaway([KARAK, LATTE]);
    const before = audits().length;
    const after = must(voidLine(order.id, order.lines[0]!.id, { reason: '' }));
    expect(after.lines.map((l) => l.itemId)).toEqual(['latte']);
    expect(audits().length).toBe(before);
  });

  it('needs manager approval once the line was sent, and keeps it on the order as void', () => {
    signIn('cashier');
    const order = takeaway([BIRYANI, KARAK]);
    fire(order.id);
    const [biryani] = orderById(order.id).lines;

    expect(errorOf(voidLine(order.id, biryani!.id, { reason: '' }))).toBe('reason_required');
    expect(errorOf(voidLine(order.id, biryani!.id, { reason: 'Guest changed their mind' }))).toBe('approval_required');
    expect(errorOf(voidLine(order.id, biryani!.id, { reason: 'Guest changed their mind', managerPin: '1111' }))).toBe('invalid_pin'); // the cashier's own PIN
    expect(orderById(order.id).lines[0]!.status).toBe('sent');

    const before = audits().length;
    const after = must(voidLine(order.id, biryani!.id, { reason: 'Guest changed their mind', managerPin: MANAGER_PIN }));
    expect(after.lines[0]).toMatchObject({ status: 'void', void: { reason: 'Guest changed their mind', approvedBy: 'RC-3001', by: 'RC-3002', from: 'sent' } });
    expect(orderTotals(after).total).toBe(300);
    expect(audits().length).toBe(before + 1);
    expect(lastAudit()).toMatchObject({ action: 'void', entity: 'pos_order', entityId: order.number, actorId: 'RC-3002', workspace: 'restaurant' });
    expect(lastAudit().meta).toMatchObject({ amount: 2200, approvedBy: 'RC-3001' });
    expect(lastAudit().summary_ar).toMatch(/[؀-ۿ]/);
    expect(errorOf(voidLine(order.id, biryani!.id, { reason: 'again', managerPin: MANAGER_PIN }))).toBe('line_already_void');
    expect(verifyAuditChain().valid).toBe(true);
  });

  it('lets a signed-in manager void without a PIN', () => {
    const order = takeaway([KARAK]);
    fire(order.id);
    expect(must(voidLine(order.id, orderById(order.id).lines[0]!.id, { reason: 'Spilled' })).lines[0]!.void?.approvedBy).toBe('RC-3001');
  });
});

describe('discounts', () => {
  it('always needs manager approval: a cashier is refused, a manager PIN is accepted and audited', () => {
    signIn('cashier');
    const order = takeaway([BIRYANI, LATTE]); // 3.700
    expect(errorOf(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular guest' }))).toBe('approval_required');
    expect(errorOf(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular guest', managerPin: '0000' }))).toBe('invalid_pin');
    expect(orderById(order.id).discount).toBeUndefined();

    const before = audits().length;
    const discounted = must(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular guest', managerPin: MANAGER_PIN }));
    expect(discounted.discount).toMatchObject({ kind: 'percent', value: 10, reason: 'Regular guest', approvedBy: 'RC-3001' });
    expect(orderTotals(discounted)).toMatchObject({ gross: 3700, discountGross: 370, total: 3330 });
    expect(audits().length).toBe(before + 1);
    expect(lastAudit()).toMatchObject({ action: 'discount', entityId: order.number, actorId: 'RC-3002' });
    expect(lastAudit().meta).toMatchObject({ kind: 'percent', value: 10, amount: 370, approvedBy: 'RC-3001' });
  });

  it('bounds percentages to 0–100 and amounts to the bill', () => {
    const order = takeaway([BIRYANI]);
    const reason = 'Complaint';
    expect(errorOf(applyDiscount(order.id, { kind: 'percent', value: 0, reason }))).toBe('invalid_discount');
    expect(errorOf(applyDiscount(order.id, { kind: 'percent', value: 101, reason }))).toBe('invalid_discount');
    expect(errorOf(applyDiscount(order.id, { kind: 'amount', value: 2201, reason }))).toBe('discount_exceeds_subtotal');
    expect(errorOf(applyDiscount(order.id, { kind: 'amount', value: 500.5, reason }))).toBe('invalid_discount');
    expect(errorOf(applyDiscount(order.id, { kind: 'amount', value: 500, reason: ' ' }))).toBe('reason_required');
    expect(errorOf(applyDiscount(takeaway().id, { kind: 'percent', value: 10, reason }))).toBe('empty_order');
    expect(orderTotals(must(applyDiscount(order.id, { kind: 'amount', value: 2200, reason }))).total).toBe(0);
    expect(orderTotals(must(applyDiscount(order.id, { kind: 'amount', value: 200, reason }))).total).toBe(2000);
  });

  it('can be taken off again', () => {
    const order = takeaway([BIRYANI]);
    expect(errorOf(removeDiscount(order.id))).toBe('no_discount');
    must(applyDiscount(order.id, { kind: 'percent', value: 50, reason: 'Staff' }));
    expect(must(removeDiscount(order.id)).discount).toBeUndefined();
    expect(orderTotals(orderById(order.id)).total).toBe(2200);
  });
});

describe('voidOrder — open orders', () => {
  it('cancels an open order with approval and frees its table', () => {
    signIn('waiter');
    const order = dineIn(2, [BIRYANI, KARAK]);
    fire(order.id);
    expect(errorOf(voidOrder(order.id, { reason: 'Guests left' }))).toBe('approval_required');
    const cancelled = must(voidOrder(order.id, { reason: 'Guests left', managerPin: MANAGER_PIN }));
    expect(cancelled).toMatchObject({ status: 'void', void: { reason: 'Guests left', approvedBy: 'RC-3001', by: 'RC-3003', amount: 2500 } });
    expect(cancelled.refund).toBeUndefined();
    expect(tableStates(data()).find((t) => t.table.id === T(2))!.status).toBe('free');
    expect(lastAudit()).toMatchObject({ action: 'void', entity: 'pos_order', entityId: order.number });
    expect(errorOf(voidOrder(order.id, { reason: 'again', managerPin: MANAGER_PIN }))).toBe('order_already_void');
    expect(errorOf(addLine(order.id, KARAK))).toBe('order_not_open');
  });
});

describe('floor map', () => {
  it('shows each table as free, occupied or bill printed with its timer and running total', () => {
    const order = dineIn(1, [BIRYANI, LATTE], 3);
    let states = tableStates(data());
    expect(states.map((s) => s.status)).toEqual(['occupied', 'free', 'free', 'free']);
    expect(states[0]).toMatchObject({ orderId: order.id, occupiedSince: order.openedAt, guests: 3, total: 3700, itemCount: 2, unsentCount: 2, readyCount: 0 });

    fire(order.id);
    must(markBillPrinted(order.id));
    states = tableStates(data());
    expect(states[0]).toMatchObject({ status: 'bill_printed', unsentCount: 0 });
    expect(states[0]!.billPrintedAt).toBeDefined();

    // Changing the bill makes the printed copy stale.
    must(addLine(order.id, KARAK));
    expect(tableStates(data())[0]).toMatchObject({ status: 'occupied', total: 4000 });
    expect(errorOf(markBillPrinted(dineIn(3).id))).toBe('empty_order');
  });

  it('lists open orders by mode, oldest first', () => {
    const a = takeaway([KARAK]);
    dineIn(1, [KARAK]);
    const c = takeaway([LATTE]);
    expect(openOrders(data(), 'takeaway').map((o) => o.id)).toEqual([a.id, c.id]);
    expect(openOrders(data())).toHaveLength(3);
    expect(openOrders(data(), 'delivery')).toEqual([]);
  });
});
