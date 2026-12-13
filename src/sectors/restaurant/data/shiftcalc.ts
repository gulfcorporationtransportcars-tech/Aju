/**
 * Shift arithmetic: what was sold, collected, refunded and moved in and out
 * of the drawer during a shift, and the cash the drawer should hold.
 *
 * `expectedCash` and `buildZReport` are used by the store when a shift is
 * closed (and to check drops and pay-outs against the drawer). Screens must
 * not show them while the shift is open — the count is blind; use
 * `shiftRunningTotals` and `zReport` from the selectors instead.
 */
import type { Baisa, ISODateTime } from '@/core/types';
import { lineAmount } from './pricing';
import { ORDER_MODES, type ModeTotals, type Order, type OrderMode, type RestaurantData, type Shift, type ShiftTotals, type ZReport } from './types';

const emptyModes = (): Record<OrderMode, ModeTotals> =>
  Object.fromEntries(ORDER_MODES.map((mode) => [mode, { orders: 0, net: 0, total: 0 }])) as Record<OrderMode, ModeTotals>;

/** Was this instant inside the shift (open shifts have no end)? */
function during(shift: Shift, at: ISODateTime | undefined): boolean {
  if (!at) return false;
  return at >= shift.openedAt && (!shift.closedAt || at <= shift.closedAt);
}

/** Sales, tenders, refunds, voids and drawer movements of a shift, from the retained order documents. */
export function computeShiftTotals(data: Pick<RestaurantData, 'orders'>, shift: Shift): ShiftTotals {
  const totals: ShiftTotals = {
    shiftId: shift.id,
    orders: 0,
    receiptsIssued: 0,
    guests: 0,
    grossSales: 0,
    discounts: 0,
    discountCount: 0,
    netSales: 0,
    vat: 0,
    total: 0,
    tenders: { cash: 0, card: 0, delivery_app: 0 },
    byMode: emptyModes(),
    refunds: { count: 0, total: 0, net: 0, vat: 0, cash: 0, card: 0, delivery_app: 0 },
    voidedOrders: { count: 0, amount: 0 },
    voidedLines: { count: 0, amount: 0 },
    cashDrops: 0,
    payIns: 0,
    payOuts: 0,
    averageTicket: 0,
    cogs: 0,
  };

  for (const order of data.orders) {
    if (order.shiftId === shift.id && order.paidAt && order.totals) addReceipt(totals, order);
    if (order.refund?.shiftId === shift.id) {
      totals.refunds.count += 1;
      totals.refunds.total += order.refund.total;
      totals.refunds.cash += order.refund.cash;
      totals.refunds.card += order.refund.card;
      totals.refunds.delivery_app += order.refund.delivery_app;
      if (order.totals) takeBackOut(totals, order);
    }
    if (order.branchId !== shift.branchId) continue;
    if (order.status === 'void' && order.void && !order.refund && !order.mergedInto && during(shift, order.void.at)) {
      totals.voidedOrders.count += 1;
      totals.voidedOrders.amount += order.void.amount;
    }
    for (const line of order.lines) {
      if (!line.void || !during(shift, line.void.at)) continue;
      totals.voidedLines.count += 1;
      totals.voidedLines.amount += lineAmount(line);
    }
  }

  for (const movement of shift.movements) {
    if (movement.kind === 'drop') totals.cashDrops += movement.amount;
    else if (movement.kind === 'pay_in') totals.payIns += movement.amount;
    else totals.payOuts += movement.amount;
  }
  // Refunds are taken back out of the sales the way the daily figures and the ledger take them out.
  totals.netSales = totals.grossSales - totals.discounts - totals.refunds.net!;
  totals.total = totals.netSales + totals.vat;
  totals.averageTicket = totals.orders ? Math.round(totals.netSales / totals.orders) : 0;
  return totals;
}

/** A receipt refunded during the shift leaves the receipts, VAT, order types and cost of goods (its net is subtracted at the end). */
function takeBackOut(totals: ShiftTotals, order: Order): void {
  const t = order.totals!;
  const net = t.taxable + t.exempt;
  totals.refunds.net! += net;
  totals.refunds.vat! += t.vat;
  totals.orders -= 1;
  totals.vat -= t.vat;
  totals.cogs -= order.cogs ?? 0;
  const mode = totals.byMode[order.mode];
  mode.orders -= 1;
  mode.net -= net;
  mode.total -= t.total;
}

function addReceipt(totals: ShiftTotals, order: Order): void {
  const t = order.totals!;
  const net = t.taxable + t.exempt;
  totals.orders += 1;
  totals.receiptsIssued! += 1;
  // A split bill's guests are counted on the bill it was split from.
  totals.guests += order.mode === 'dine_in' ? (order.parentOrderId ? 0 : (order.guests ?? 1)) : 1;
  totals.grossSales += t.subtotal;
  totals.discounts += t.discount;
  if (t.discount > 0) totals.discountCount += 1;
  totals.vat += t.vat;
  totals.cogs += order.cogs ?? 0;
  for (const payment of order.payments) totals.tenders[payment.method] += payment.amount;
  const mode = totals.byMode[order.mode];
  mode.orders += 1;
  mode.net += net;
  mode.total += t.total;
}

/** Cash the drawer should hold given a shift's totals: float + cash sales − cash refunds − drops − pay-outs + pay-ins. */
export function expectedCashOf(shift: Pick<Shift, 'openingFloat'>, totals: ShiftTotals): Baisa {
  return shift.openingFloat + totals.tenders.cash - totals.refunds.cash - totals.cashDrops - totals.payOuts + totals.payIns;
}

/** Cash the drawer should hold right now. Internal — never show it before the shift is closed. */
export function expectedCash(data: Pick<RestaurantData, 'orders'>, shift: Shift): Baisa {
  return expectedCashOf(shift, computeShiftTotals(data, shift));
}

/** Build the end-of-shift report for a counted drawer. */
export function buildZReport(
  data: Pick<RestaurantData, 'orders'>,
  shift: Shift,
  close: { countedCash: Baisa; closedAt: ISODateTime; closedBy: string; openOrdersAtClose: number; forceApprovedBy?: string },
): ZReport {
  const totals = computeShiftTotals(data, { ...shift, closedAt: close.closedAt });
  const expected = expectedCashOf(shift, totals);
  return {
    ...totals,
    shiftNumber: shift.number,
    branchId: shift.branchId,
    cashierId: shift.cashierId,
    openedAt: shift.openedAt,
    closedAt: close.closedAt,
    closedBy: close.closedBy,
    openingFloat: shift.openingFloat,
    cashSales: totals.tenders.cash,
    cashRefunds: totals.refunds.cash,
    expectedCash: expected,
    countedCash: close.countedCash,
    variance: close.countedCash - expected,
    openOrdersAtClose: close.openOrdersAtClose,
    ...(close.forceApprovedBy ? { forceApprovedBy: close.forceApprovedBy } : {}),
  };
}
