/** Point-of-sale rules: orders, lines, kitchen firing, discounts, voids, payment, refunds, split, merge, tables. */
import { toOmanDate } from '@/core/date';
import { allocate, percentOf } from '@/core/money';
import { err, ok, type Baisa, type Msg, type Result } from '@/core/types';
import type {
  AddLineError,
  BillError,
  DiscountError,
  EvenSplitError,
  LineInputError,
  MergeError,
  MoveTableError,
  OpenOrderError,
  OrderDetailsError,
  PayError,
  RemoveDiscountError,
  RemoveLineError,
  SendError,
  SplitError,
  UpdateLineError,
  VoidLineError,
  VoidOrderError,
} from '../errors';
import { LEDGER, REF_TYPES } from '../ledger';
import {
  activeLines,
  applyTenders,
  computeOrderTotals,
  evenShares,
  grossOfLines,
  lineAmount,
  MAX_LINE_QTY,
  orderNeedsVoidApproval,
  resolveSize,
  unitPriceOf,
  validateModifiers,
} from '../pricing';
import { expectedCash } from '../shiftcalc';
import { addUsage, lineUsage, type Usage } from '../stock';
import type { Tx } from '../tx';
import {
  DELIVERY_CHANNELS,
  ORDER_MODES,
  type AddLineInput,
  type DiningTable,
  type DiscountInput,
  type ApprovalInput,
  type OpenOrderInput,
  type Order,
  type OrderDetailsInput,
  type OrderLine,
  type OrderTotals,
  type PaymentInput,
  type PaymentMethod,
  type RestaurantData,
  type RevenueClass,
  type SplitLineRef,
  type UpdateLineInput,
  type VoidOrderInput,
} from '../types';
import { clean, moneyText, summary } from './shared';
import { deductUsage, returnUsage } from './stockops';

const MAX_GUESTS = 60;

const TENDER_LABEL: Record<PaymentMethod, Msg> = {
  cash: { en: 'cash', ar: 'نقداً' },
  card: { en: 'card', ar: 'بطاقة' },
  delivery_app: { en: 'delivery app', ar: 'تطبيق التوصيل' },
};

/* -------------------------------------------------------------------------- */
/*  Lookups                                                                   */
/* -------------------------------------------------------------------------- */

function openOrderOf(tx: Tx, orderId: string): Result<Order, 'order_not_found' | 'order_not_open'> {
  const order = tx.order(orderId);
  if (!order) return err('order_not_found');
  if (order.status !== 'open') return err('order_not_open');
  return ok(order);
}

/** Open orders seated at a table, the original bill first, then its splits in the order they were made. */
export function openOrdersAtTable(data: Pick<RestaurantData, 'orders'>, tableId: string): Order[] {
  return data.orders
    .filter((o) => o.status === 'open' && o.tableId === tableId)
    .sort(
      (a, b) =>
        Number(!!a.parentOrderId) - Number(!!b.parentOrderId) || a.openedAt.localeCompare(b.openedAt) || a.number.localeCompare(b.number),
    );
}

function tableOf(tx: Tx, branchId: string, tableId: string | undefined): DiningTable | undefined {
  return tableId ? tx.branch(branchId)?.tables.find((t) => t.id === tableId) : undefined;
}

function nextTicketNo(tx: Tx, branchId: string): number {
  const counter = tx.data.ticketCounters[branchId];
  const last = counter && counter.date === tx.today ? counter.last : 0;
  tx.set('ticketCounters', { ...tx.data.ticketCounters, [branchId]: { date: tx.today, last: last + 1 } });
  return last + 1;
}

const validGuests = (guests: unknown): guests is number =>
  typeof guests === 'number' && Number.isInteger(guests) && guests >= 1 && guests <= MAX_GUESTS;

/** Set or drop an optional text field. */
function withText<T extends object, K extends keyof T>(target: T, key: K, value: string | undefined, max = 80): void {
  if (value === undefined) return;
  const text = clean(value, max);
  if (text) target[key] = text as T[K];
  else delete target[key];
}

/* -------------------------------------------------------------------------- */
/*  Orders & lines                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Open an order in the active branch. A dine-in table holds one bill at a
 * time: opening an occupied table returns the order already seated there.
 */
export function openOrder(tx: Tx, input: OpenOrderInput): Result<Order, OpenOrderError> {
  if (!tx.can('orders')) return err('forbidden');
  if (!ORDER_MODES.includes(input.mode)) return err('invalid_mode');
  const branch = tx.branch();
  if (!branch) return err('branch_not_found');

  let table: DiningTable | undefined;
  let guests: number | undefined;
  if (input.mode === 'dine_in') {
    if (!input.tableId) return err('table_required');
    table = tableOf(tx, branch.id, input.tableId);
    if (!table) return err('table_not_found');
    const seated = openOrdersAtTable(tx.data, table.id)[0];
    if (seated) return ok(seated);
    guests = input.guests ?? 1;
    if (!validGuests(guests)) return err('invalid_guests');
  }
  if (input.mode === 'delivery') {
    if (!input.channel) return err('channel_required');
    if (!tx.data.deliveryChannels.some((c) => c.id === input.channel && c.active)) return err('channel_not_found');
  }

  const order: Order = {
    id: tx.id('ord'),
    number: tx.nextNumber('ORD'),
    ticketNo: nextTicketNo(tx, branch.id),
    branchId: branch.id,
    mode: input.mode,
    lines: [],
    status: 'open',
    payments: [],
    openedAt: tx.now,
    waiterId: tx.userId,
  };
  if (table) {
    order.tableId = table.id;
    order.guests = guests!;
  }
  withText(order, 'customerName', input.customer?.name);
  withText(order, 'customerPhone', input.customer?.phone, 24);
  if (input.mode === 'drive_up') {
    withText(order, 'carPlate', input.carPlate, 24);
    withText(order, 'carDescription', input.carDescription);
  }
  if (input.mode === 'delivery') {
    order.channel = input.channel!;
    withText(order, 'externalRef', input.externalRef, 40);
    withText(order, 'deliveryAddress', input.deliveryAddress, 160);
  }
  withText(order, 'note', input.note, 200);
  tx.put('orders', order);
  return ok(order);
}

/** Build a line from the menu: checks the item, size, modifiers and quantity, and freezes names and prices. */
function buildLine(
  tx: Tx,
  input: { itemId: string; sizeId?: string; modifierOptionIds?: readonly string[]; qty?: number; note?: string },
  id: string,
  opts: { allowUnavailable?: boolean } = {},
): Result<OrderLine, LineInputError> {
  const item = tx.data.items.find((i) => i.id === input.itemId);
  if (!item || (item.active === false && !opts.allowUnavailable)) return err('item_not_found');
  if (!item.available && !opts.allowUnavailable) return err('item_unavailable');
  const size = resolveSize(item, input.sizeId);
  if (input.sizeId && !size) return err('size_not_found');
  const qty = input.qty ?? 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_LINE_QTY) return err('invalid_qty');
  const chosen = validateModifiers(item, tx.data.modifierGroups, input.modifierOptionIds ?? []);
  if (!chosen.ok) return chosen;

  const line: OrderLine = {
    id,
    itemId: item.id,
    categoryId: item.categoryId,
    name_ar: item.name_ar,
    name_en: item.name_en,
    modifiers: chosen.value.map(({ group, option }) => ({
      groupId: group.id,
      optionId: option.id,
      name_ar: option.name_ar,
      name_en: option.name_en,
      price: option.price,
    })),
    qty,
    unitPrice: unitPriceOf(
      item,
      size,
      chosen.value.map((c) => c.option),
    ),
    vatable: item.vatable,
    station: item.station,
    prepMinutes: item.prepMinutes,
    status: 'draft',
  };
  if (size) line.size = { id: size.id, name_ar: size.name_ar, name_en: size.name_en };
  const note = clean(input.note);
  if (note) line.note = note;
  return ok(line);
}

const sameSelection = (a: OrderLine, b: OrderLine): boolean =>
  a.itemId === b.itemId &&
  a.size?.id === b.size?.id &&
  (a.note ?? '') === (b.note ?? '') &&
  a.unitPrice === b.unitPrice &&
  a.modifiers.length === b.modifiers.length &&
  a.modifiers.every((m, i) => m.optionId === b.modifiers[i]!.optionId);

/** A changed bill is no longer the one that was printed. */
function touchBill(order: Order): Order {
  if (!order.billPrintedAt) return order;
  const { billPrintedAt: _printed, ...rest } = order;
  return rest;
}

/**
 * Add a line to an open order. Tapping the same item with the same size,
 * modifiers and note again raises the quantity of the unsent line instead of
 * adding a second one.
 */
export function addLine(tx: Tx, orderId: string, input: AddLineInput): Result<OrderLine, AddLineError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const order = found.value;
  const built = buildLine(tx, input, tx.id('ln'));
  if (!built.ok) return built;

  const twin = order.lines.find((l) => l.status === 'draft' && sameSelection(l, built.value));
  if (twin) {
    if (twin.qty + built.value.qty > MAX_LINE_QTY) return err('invalid_qty');
    const merged: OrderLine = { ...twin, qty: twin.qty + built.value.qty };
    tx.put('orders', touchBill({ ...order, lines: order.lines.map((l) => (l.id === twin.id ? merged : l)) }));
    return ok(merged);
  }
  tx.put('orders', touchBill({ ...order, lines: [...order.lines, built.value] }));
  return ok(built.value);
}

/** Change quantity, note, size or modifiers of a line that has not been sent to the kitchen yet. */
export function updateLine(tx: Tx, orderId: string, lineId: string, patch: UpdateLineInput): Result<OrderLine, UpdateLineError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const order = found.value;
  const line = order.lines.find((l) => l.id === lineId);
  if (!line) return err('line_not_found');
  if (line.status !== 'draft') return err('line_already_sent');
  const sizeId = patch.sizeId ?? line.size?.id;
  const built = buildLine(
    tx,
    {
      itemId: line.itemId,
      ...(sizeId ? { sizeId } : {}),
      modifierOptionIds: patch.modifierOptionIds ?? line.modifiers.map((m) => m.optionId),
      qty: patch.qty ?? line.qty,
      note: patch.note ?? line.note ?? '',
    },
    line.id,
    { allowUnavailable: true },
  );
  if (!built.ok) return built;
  tx.put('orders', touchBill({ ...order, lines: order.lines.map((l) => (l.id === lineId ? built.value : l)) }));
  return ok(built.value);
}

/** Remove a line that has not been sent to the kitchen yet. */
export function removeLine(tx: Tx, orderId: string, lineId: string): Result<Order, RemoveLineError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const order = found.value;
  const line = order.lines.find((l) => l.id === lineId);
  if (!line) return err('line_not_found');
  if (line.status !== 'draft') return err('line_already_sent');
  const next = touchBill({ ...order, lines: order.lines.filter((l) => l.id !== lineId) });
  tx.put('orders', next);
  return ok(next);
}

/** Guests, customer, car and delivery details of an open order. An empty string clears a text field. */
export function setOrderDetails(tx: Tx, orderId: string, patch: OrderDetailsInput): Result<Order, OrderDetailsError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const next: Order = { ...found.value };
  if (patch.guests !== undefined) {
    if (!validGuests(patch.guests)) return err('invalid_guests');
    next.guests = patch.guests;
  }
  if (patch.channel !== undefined) {
    if (!DELIVERY_CHANNELS.includes(patch.channel) || !tx.data.deliveryChannels.some((c) => c.id === patch.channel && c.active)) {
      return err('channel_not_found');
    }
    if (next.mode === 'delivery') next.channel = patch.channel;
  }
  withText(next, 'customerName', patch.customerName);
  withText(next, 'customerPhone', patch.customerPhone, 24);
  withText(next, 'carPlate', patch.carPlate, 24);
  withText(next, 'carDescription', patch.carDescription);
  withText(next, 'externalRef', patch.externalRef, 40);
  withText(next, 'deliveryAddress', patch.deliveryAddress, 160);
  withText(next, 'note', patch.note, 200);
  tx.put('orders', next);
  return ok(next);
}

/** Stamp every unsent line `sent` with one batch id and time. Returns the order unchanged when nothing is unsent. */
function fireDrafts(tx: Tx, order: Order): { order: Order; batchId: string | null; lineIds: string[] } {
  const drafts = order.lines.filter((l) => l.status === 'draft');
  if (drafts.length === 0) return { order, batchId: null, lineIds: [] };
  const batchId = tx.id('bat');
  const now = tx.now;
  const lines = order.lines.map((l) => (l.status === 'draft' ? { ...l, status: 'sent' as const, batchId, sentAt: now } : l));
  return { order: { ...order, lines, sentAt: order.sentAt ?? now }, batchId, lineIds: drafts.map((l) => l.id) };
}

/** Fire the unsent lines of an order to the kitchen and barista displays as one batch. */
export function sendToKitchen(tx: Tx, orderId: string): Result<{ order: Order; batchId: string; lineIds: string[] }, SendError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const fired = fireDrafts(tx, found.value);
  if (!fired.batchId) return err('nothing_to_send');
  tx.put('orders', fired.order);
  return ok({ order: fired.order, batchId: fired.batchId, lineIds: fired.lineIds });
}

/** Record that the bill was printed for the guest (the table shows as "bill printed" until the order changes). */
export function markBillPrinted(tx: Tx, orderId: string): Result<Order, BillError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  if (activeLines(found.value).length === 0) return err('empty_order');
  const next: Order = { ...found.value, billPrintedAt: tx.now };
  tx.put('orders', next);
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Voids & discounts                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Void a line. An unsent line is simply removed. A line already sent to the
 * kitchen needs a reason and manager approval; it stays on the order as
 * `void`, is excluded from the totals and shows as cancelled on the KDS.
 */
export function voidLine(tx: Tx, orderId: string, lineId: string, input: ApprovalInput): Result<Order, VoidLineError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const order = found.value;
  const line = order.lines.find((l) => l.id === lineId);
  if (!line) return err('line_not_found');
  if (line.status === 'void') return err('line_already_void');
  if (line.status === 'draft') {
    const next = touchBill({ ...order, lines: order.lines.filter((l) => l.id !== lineId) });
    tx.put('orders', next);
    return ok(next);
  }
  const reason = clean(input.reason);
  if (!reason) return err('reason_required');
  const approval = tx.approve(input.managerPin);
  if (!approval.ok) return approval;

  const voided: OrderLine = {
    ...line,
    status: 'void',
    void: { reason, approvedBy: approval.value.id, by: tx.userId, at: tx.now, from: line.status },
  };
  const next = touchBill({ ...order, lines: order.lines.map((l) => (l.id === lineId ? voided : l)) });
  tx.put('orders', next);
  const amount = lineAmount(line);
  tx.audit(
    'void',
    'pos_order',
    order.number,
    summary('Voided {qty} × {item} on order {order} ({amount}): {reason}', 'إلغاء {qty} × {item} من الطلب {order} ({amount}): {reason}', {
      qty: line.qty,
      item: { en: line.name_en, ar: line.name_ar },
      order: order.number,
      amount: moneyText(amount),
      reason,
    }),
    { amount, approvedBy: approval.value.id, lineStatus: line.status },
  );
  return ok(next);
}

/** Apply a bill discount. Always needs a reason and manager approval. */
export function applyDiscount(tx: Tx, orderId: string, input: DiscountInput): Result<Order, DiscountError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const order = found.value;
  const lines = activeLines(order);
  if (lines.length === 0) return err('empty_order');
  const gross = grossOfLines(lines);
  if (input.kind === 'percent') {
    if (typeof input.value !== 'number' || !(input.value > 0) || input.value > 100) return err('invalid_discount');
  } else if (input.kind === 'amount') {
    if (!Number.isInteger(input.value) || input.value <= 0) return err('invalid_discount');
    if (input.value > gross) return err('discount_exceeds_subtotal');
  } else return err('invalid_discount');
  const reason = clean(input.reason);
  if (!reason) return err('reason_required');
  const approval = tx.approve(input.managerPin);
  if (!approval.ok) return approval;

  const next = touchBill({
    ...order,
    discount: { kind: input.kind, value: input.value, reason, approvedBy: approval.value.id, at: tx.now },
  });
  tx.put('orders', next);
  const totals = computeOrderTotals(next.lines, next.discount, tx.vat);
  tx.audit(
    'discount',
    'pos_order',
    order.number,
    summary('Discount of {amount}{vatNote} on order {order}: {reason}', 'خصم بقيمة {amount}{vatNote} على الطلب {order}: {reason}', {
      amount: moneyText(totals.discountGross),
      // The amount off the bill the guest pays; the receipt lists the discount net of VAT.
      vatNote: totals.vat > 0 ? { en: ' incl. VAT', ar: ' شاملاً الضريبة' } : '',
      order: order.number,
      reason,
    }),
    { kind: input.kind, value: input.value, amount: totals.discountGross, approvedBy: approval.value.id },
  );
  return ok(next);
}

/** Take the discount off an open order. */
export function removeDiscount(tx: Tx, orderId: string): Result<Order, RemoveDiscountError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  if (!found.value.discount) return err('no_discount');
  const { discount: _discount, ...rest } = found.value;
  const next = touchBill(rest);
  tx.put('orders', next);
  tx.audit(
    'discount',
    'pos_order',
    next.number,
    summary('Removed the discount from order {order}', 'إزالة الخصم من الطلب {order}', { order: next.number }),
  );
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Payment                                                                   */
/* -------------------------------------------------------------------------- */

function revenueClassOf(tx: Tx, line: OrderLine): RevenueClass {
  const category = tx.data.categories.find((c) => c.id === line.categoryId);
  return category?.revenueClass ?? (line.station === 'barista' ? 'beverage' : 'food');
}

/** Ingredients used by the active lines of an order. */
function orderUsage(tx: Tx, lines: readonly OrderLine[]): Usage {
  const usage: Usage = new Map();
  for (const line of lines) addUsage(usage, lineUsage(tx.data, line));
  return usage;
}

type Posting = Parameters<Tx['post']>[0];

/** The ledger postings of a receipt: revenue + output VAT by category, cost of goods, delivery commission. */
function receiptPostings(tx: Tx, order: Order, lines: readonly OrderLine[], totals: OrderTotals, cogs: Baisa, commission: Baisa): Posting[] {
  const base = { ref: order.receiptNo!, refType: REF_TYPES.receipt, dimension: order.branchId, date: toOmanDate(order.paidAt!) };
  const postings: Posting[] = [];
  if (order.mode === 'delivery') {
    postings.push({ ...base, category: LEDGER.DELIVERY_SALES, amount: totals.taxable + totals.exempt, vat: totals.vat });
  } else {
    const classes: RevenueClass[] = ['food', 'beverage'];
    const vatable = classes.map((c) => grossOfLines(lines.filter((l) => l.vatable && revenueClassOf(tx, l) === c)));
    const exempt = classes.map((c) => grossOfLines(lines.filter((l) => !l.vatable && revenueClassOf(tx, l) === c)));
    const taxableParts = vatable.some((v) => v > 0) ? allocate(totals.taxable, vatable) : [0, 0];
    const vatParts = vatable.some((v) => v > 0) ? allocate(totals.vat, vatable) : [0, 0];
    const exemptParts = exempt.some((v) => v > 0) ? allocate(totals.exempt, exempt) : [0, 0];
    postings.push({ ...base, category: LEDGER.FOOD_SALES, amount: taxableParts[0]! + exemptParts[0]!, vat: vatParts[0]! });
    postings.push({ ...base, category: LEDGER.BEVERAGE_SALES, amount: taxableParts[1]! + exemptParts[1]!, vat: vatParts[1]! });
  }
  postings.push({ ...base, category: LEDGER.FOOD_COST, amount: cogs });
  if (commission > 0) {
    postings.push({
      ...base,
      category: LEDGER.DELIVERY_COMMISSION,
      amount: commission,
      vat: totals.ratePct > 0 ? percentOf(commission, totals.ratePct) : 0,
    });
  }
  return postings;
}

/**
 * Take payment for an order and issue its receipt.
 *
 * Needs an open shift in the order's branch and a user allowed to take
 * payment. Any mix of tenders is accepted (split tender): card and
 * delivery-app tenders may not exceed what is due, cash may — the change is
 * computed to the baisa — and together they must settle the total exactly.
 *
 * On success the order is `paid`, unsent lines are fired to the kitchen,
 * ingredient stock is deducted through the recipes (FEFO), the cost of goods
 * is recorded and the group ledger receives revenue, VAT, cost of goods and
 * any delivery commission under the receipt number.
 */
export function payOrder(tx: Tx, orderId: string, tenders: readonly PaymentInput[]): Result<Order, PayError> {
  if (!tx.can('payments')) return err('forbidden');
  if (!Array.isArray(tenders) || tenders.some((t) => !t || typeof t !== 'object')) return err('invalid_payment');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  let order = found.value;
  const lines = activeLines(order);
  if (lines.length === 0) return err('empty_order');
  const shift = tx.openShift(order.branchId);
  if (!shift) return err('no_open_shift');

  const channel = order.mode === 'delivery' ? tx.data.deliveryChannels.find((c) => c.id === order.channel) : undefined;
  if (tenders.some((t) => t.method === 'delivery_app') && channel?.settlement !== 'app') return err('invalid_tender');

  const totals = computeOrderTotals(order.lines, order.discount, tx.vat);
  const applied = applyTenders(totals.total, tenders);
  if (!applied.ok) return applied;
  if (applied.value.balance > 0) return err('underpaid');

  // Every check has passed — from here on the payment happens.
  order = fireDrafts(tx, order).order;
  const sold = activeLines(order);
  const usage = orderUsage(tx, sold);
  const cogs = deductUsage(tx, order.branchId, usage, 'sale');
  const net = totals.taxable + totals.exempt;
  const commission = channel?.settlement === 'app' && channel.commissionPct > 0 ? percentOf(net, channel.commissionPct) : 0;

  const paid: Order = {
    ...order,
    status: 'paid',
    payments: applied.value.payments.map((p) => ({ id: tx.id('pay'), ...p })),
    receiptNo: tx.nextNumber('RC'),
    paidAt: tx.now,
    cashierId: tx.userId,
    shiftId: shift.id,
    totals,
    cogs,
    ...(commission > 0 ? { commission } : {}),
  };
  tx.put('orders', paid);
  for (const posting of receiptPostings(tx, paid, sold, totals, cogs, commission)) tx.post(posting);

  const methods = Array.from(new Set(paid.payments.map((p) => p.method)));
  tx.audit(
    'payment',
    'pos_receipt',
    paid.receiptNo!,
    summary('Receipt {receipt} for order {order}: {total} ({tenders})', 'إيصال {receipt} للطلب {order}: {total} ({tenders})', {
      receipt: paid.receiptNo!,
      order: paid.number,
      total: moneyText(totals.total),
      tenders: {
        en: methods.map((m) => TENDER_LABEL[m].en).join(' + ') || 'no charge',
        ar: methods.map((m) => TENDER_LABEL[m].ar).join(' + ') || 'بدون مقابل',
      },
    }),
    { total: totals.total, order: paid.number, mode: paid.mode, change: applied.value.change },
  );
  return ok(paid);
}

/**
 * Void an order.
 *
 *  - an open order nothing of which was made (it holds only unsent or already
 *    voided lines) is simply discarded: no reason, no approval, and it does
 *    not count as a void on the shift report;
 *  - an open order with lines fired to the kitchen needs a reason and manager
 *    approval and is cancelled (its tickets show as cancelled on the KDS);
 *  - a paid order needs a reason and manager approval and is refunded out of
 *    the open shift: the receipt's ledger postings are reversed, the cash
 *    part of the refund lowers the drawer's expected cash, and the stock is
 *    NOT returned (the food was made — its cost moves to wastage) unless
 *    `restock` is set.
 */
export function voidOrder(tx: Tx, orderId: string, input: VoidOrderInput): Result<Order, VoidOrderError> {
  const order = tx.order(orderId);
  if (!order) return err('order_not_found');
  if (order.status === 'void') return err('order_already_void');
  const paid = order.status === 'paid';
  if (!tx.can(paid ? 'payments' : 'orders')) return err('forbidden');
  const now = tx.now;
  const reason = clean(input?.reason);

  if (!orderNeedsVoidApproval(order)) {
    // Nothing reached the kitchen: the bill is thrown away like an unsent line is.
    const next: Order = { ...touchBill(order), status: 'void', voidedAt: now };
    tx.put('orders', next);
    tx.audit(
      'void',
      'pos_order',
      order.number,
      summary('Discarded order {order} before anything was sent to the kitchen', 'استبعاد الطلب {order} قبل إرسال أي صنف إلى المطبخ', {
        order: order.number,
      }),
      { amount: 0, unsentLines: order.lines.filter((l) => l.status === 'draft').length, ...(reason ? { reason } : {}) },
    );
    return ok(next);
  }

  if (!reason) return err('reason_required');
  const approval = tx.approve(input.managerPin);
  if (!approval.ok) return approval;

  if (!paid) {
    const amount = computeOrderTotals(order.lines, order.discount, tx.vat).total;
    const next: Order = {
      ...touchBill(order),
      status: 'void',
      voidedAt: now,
      void: { reason, approvedBy: approval.value.id, by: tx.userId, at: now, amount },
    };
    tx.put('orders', next);
    tx.audit(
      'void',
      'pos_order',
      order.number,
      summary('Cancelled order {order} ({amount}): {reason}', 'إلغاء الطلب {order} ({amount}): {reason}', {
        order: order.number,
        amount: moneyText(amount),
        reason,
      }),
      { amount, approvedBy: approval.value.id },
    );
    return ok(next);
  }

  const shift = tx.openShift(order.branchId);
  if (!shift) return err('no_open_shift');
  const refunded = { cash: 0, card: 0, delivery_app: 0 };
  for (const payment of order.payments) refunded[payment.method] += payment.amount;
  if (refunded.cash > expectedCash(tx.data, shift)) return err('insufficient_drawer_cash');

  const total = order.totals?.total ?? 0;
  const restocked = input.restock === true;
  const next: Order = {
    ...order,
    status: 'void',
    voidedAt: now,
    void: { reason, approvedBy: approval.value.id, by: tx.userId, at: now, amount: total },
    refund: { shiftId: shift.id, at: now, total, ...refunded, restocked },
  };
  tx.put('orders', next);
  if (order.receiptNo && order.totals) {
    tx.reverse(
      order.receiptNo,
      { en: `Refund of receipt ${order.receiptNo}`, ar: `استرداد الإيصال ${order.receiptNo}` },
      receiptPostings(tx, order, activeLines(order), order.totals, order.cogs ?? 0, order.commission ?? 0),
    );
  }
  if (restocked) returnUsage(tx, order.branchId, orderUsage(tx, activeLines(order)));
  else if (order.cogs) {
    tx.post({
      category: LEDGER.WASTAGE,
      amount: order.cogs,
      ref: order.number,
      refType: REF_TYPES.refund,
      dimension: order.branchId,
      memo_en: `Food made for refunded receipt ${order.receiptNo ?? order.number}`,
      memo_ar: `أصناف محضّرة للإيصال المسترد ${order.receiptNo ?? order.number}`,
    });
  }
  tx.audit(
    'void',
    'pos_receipt',
    order.receiptNo ?? order.number,
    summary('Refunded receipt {receipt} ({amount}): {reason}', 'استرداد الإيصال {receipt} ({amount}): {reason}', {
      receipt: order.receiptNo ?? order.number,
      amount: moneyText(total),
      reason,
    }),
    { amount: total, cash: refunded.cash, approvedBy: approval.value.id, restocked },
  );
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Split, merge, move                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Split a bill by lines: every group of lines (or parts of a line's quantity)
 * moves to a new order on the same table. The original order keeps the rest,
 * which may not be empty. A percentage discount carries over to the new
 * bills; an amount discount has to be removed first.
 */
export function splitOrderByLines(
  tx: Tx,
  orderId: string,
  groups: readonly (readonly SplitLineRef[])[],
): Result<{ order: Order; children: Order[] }, SplitError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const order = found.value;
  if (!Array.isArray(groups) || groups.length === 0 || groups.some((g) => !Array.isArray(g) || g.length === 0)) return err('invalid_split');
  if (order.discount?.kind === 'amount') return err('discount_blocks_split');

  // Quantity of every line that leaves the original bill, per group.
  const remaining = new Map(order.lines.filter((l) => l.status !== 'void').map((l) => [l.id, l.qty]));
  const plan: { lineId: string; qty: number }[][] = [];
  for (const group of groups) {
    const moves: { lineId: string; qty: number }[] = [];
    for (const ref of group) {
      if (!ref) return err('line_not_found');
      const lineId = typeof ref === 'string' ? ref : ref.lineId;
      const left = remaining.get(lineId);
      if (left === undefined) return err('line_not_found');
      const qty = typeof ref === 'string' ? left : ref.qty;
      if (!Number.isInteger(qty) || qty < 1 || qty > left) return err('invalid_split_qty');
      remaining.set(lineId, left - qty);
      moves.push({ lineId, qty });
    }
    plan.push(moves);
  }
  if (!Array.from(remaining.values()).some((qty) => qty > 0)) return err('invalid_split');

  const lineById = new Map(order.lines.map((l) => [l.id, l]));
  const children: Order[] = plan.map((moves) => {
    const lines: OrderLine[] = moves.map(({ lineId, qty }) => {
      const line = lineById.get(lineId)!;
      // A whole line keeps its identity; a part of one becomes a new line with the same kitchen history.
      return qty === line.qty ? line : { ...line, id: tx.id('ln'), qty };
    });
    const child: Order = {
      id: tx.id('ord'),
      number: '',
      ticketNo: order.ticketNo,
      branchId: order.branchId,
      mode: order.mode,
      lines,
      status: 'open',
      payments: [],
      openedAt: order.openedAt,
      waiterId: order.waiterId,
      parentOrderId: order.parentOrderId ?? order.id,
    };
    // The guests stay counted on the original bill, so the table and the shift never count them twice.
    if (order.tableId) child.tableId = order.tableId;
    if (order.sentAt) child.sentAt = order.sentAt;
    if (order.customerName) child.customerName = order.customerName;
    if (order.customerPhone) child.customerPhone = order.customerPhone;
    if (order.carPlate) child.carPlate = order.carPlate;
    if (order.carDescription) child.carDescription = order.carDescription;
    if (order.channel) child.channel = order.channel;
    if (order.externalRef) child.externalRef = order.externalRef;
    if (order.discount) child.discount = { ...order.discount };
    return child;
  });

  const kept: OrderLine[] = [];
  for (const line of order.lines) {
    if (line.status === 'void') kept.push(line);
    else {
      const qty = remaining.get(line.id) ?? 0;
      if (qty > 0) kept.push(qty === line.qty ? line : { ...line, qty });
    }
  }
  const parent = touchBill({ ...order, lines: kept });
  tx.put('orders', parent);
  for (const child of children) {
    child.number = tx.nextNumber('ORD');
    tx.put('orders', child);
  }
  tx.audit(
    'update',
    'pos_order',
    order.number,
    summary('Split order {order} into {children}', 'تقسيم الطلب {order} إلى {children}', {
      order: order.number,
      children: children.map((c) => c.number).join(', '),
    }),
    { bills: children.length + 1 },
  );
  return ok({ order: parent, children });
}

/**
 * Equal shares of an open bill for `parts` guests (they add up to the total
 * exactly). Nothing is changed: pay the order with one tender per share —
 * `payOrder(orderId, shares.map((amount, i) => ({ method, amount, part: i + 1 })))`.
 */
export function splitOrderEvenly(tx: Tx, orderId: string, parts: number): Result<Baisa[], EvenSplitError> {
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  if (activeLines(found.value).length === 0) return err('empty_order');
  if (!Number.isInteger(parts) || parts < 2 || parts > MAX_GUESTS) return err('invalid_parts');
  return ok(evenShares(computeOrderTotals(found.value.lines, found.value.discount, tx.vat).total, parts));
}

/**
 * Merge two open orders into one bill (two tables joining): every line of the
 * source moves to the target and the source table is freed. Neither order may
 * carry a discount — remove it first and re-apply it to the merged bill.
 */
export function mergeOrders(tx: Tx, targetOrderId: string, sourceOrderId: string): Result<Order, MergeError> {
  if (!tx.can('orders')) return err('forbidden');
  if (targetOrderId === sourceOrderId) return err('same_order');
  const target = openOrderOf(tx, targetOrderId);
  if (!target.ok) return target;
  const source = openOrderOf(tx, sourceOrderId);
  if (!source.ok) return source;
  if (target.value.branchId !== source.value.branchId) return err('branch_mismatch');
  if (target.value.discount || source.value.discount) return err('discount_blocks_merge');

  const merged: Order = touchBill({ ...target.value, lines: [...target.value.lines, ...source.value.lines] });
  if (merged.mode === 'dine_in') merged.guests = Math.min(MAX_GUESTS, (target.value.guests ?? 1) + (source.value.guests ?? 0));
  const firstSent = [target.value.sentAt, source.value.sentAt].filter((v): v is string => !!v).sort()[0];
  if (firstSent) merged.sentAt = firstSent;
  const closed: Order = { ...touchBill(source.value), lines: [], status: 'void', voidedAt: tx.now, mergedInto: target.value.id };
  tx.put('orders', merged);
  tx.put('orders', closed);
  tx.audit(
    'update',
    'pos_order',
    merged.number,
    summary('Merged order {source} into {target}', 'دمج الطلب {source} في الطلب {target}', {
      source: source.value.number,
      target: merged.number,
    }),
    { lines: source.value.lines.length },
  );
  return ok(merged);
}

/** Move a dine-in party — the order and any split bills seated with it — to a free table. */
export function moveOrderToTable(tx: Tx, orderId: string, tableId: string): Result<Order, MoveTableError> {
  if (!tx.can('orders')) return err('forbidden');
  const found = openOrderOf(tx, orderId);
  if (!found.ok) return found;
  const order = found.value;
  if (order.mode !== 'dine_in' || !order.tableId) return err('not_dine_in');
  if (!tableOf(tx, order.branchId, tableId)) return err('table_not_found');
  if (order.tableId === tableId) return ok(order);
  if (openOrdersAtTable(tx.data, tableId).length > 0) return err('table_occupied');
  const from = order.tableId;
  tx.set(
    'orders',
    tx.data.orders.map((o) => (o.status === 'open' && o.tableId === from ? { ...o, tableId } : o)),
  );
  return ok(tx.order(orderId)!);
}
