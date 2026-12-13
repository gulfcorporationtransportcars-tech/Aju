/**
 * Sales facts: one uniform view over the paid order documents that are still
 * retained and the compact day aggregates (`DaySales`) that replace older
 * documents — the seeded demo history and the archive of aged live orders.
 *
 * A sale belongs to the Oman calendar day and hour its receipt was issued in.
 * A refund takes the receipt back out on the day and hour it was refunded —
 * exactly as the group ledger does (the reversal is dated the refund day) —
 * so a receipt refunded the same day leaves no trace in the figures, while a
 * refund of an earlier day's receipt never rewrites that day.
 */
import { addDays, daysBetween, omanHour, startOfMonth, toOmanDate, todayISO } from '@/core/date';
import type { Baisa, ISODate } from '@/core/types';
import { activeLines, netByLine } from './pricing';
import { ORDER_MODES, type DaySales, type HourModeCell, type ItemCell, type Order, type OrderMode, type Period, type RestaurantData } from './types';

const MODE_COUNT = ORDER_MODES.length;
const MODE_INDEX: Record<OrderMode, number> = { dine_in: 0, takeaway: 1, drive_up: 2, delivery: 3 };

/** Index of an order mode in `ORDER_MODES` (the mode column of an `HourModeCell`). */
export const modeIndex = (mode: OrderMode): number => MODE_INDEX[mode];

/* -------------------------------------------------------------------------- */
/*  Periods                                                                   */
/* -------------------------------------------------------------------------- */

/** The last `days` calendar days ending today (inclusive). `lastDays(1)` is today. */
export function lastDays(days: number, today: ISODate = todayISO()): Period {
  return { from: addDays(today, -(Math.max(1, Math.floor(days)) - 1)), to: today };
}

/** Today only. */
export function todayPeriod(today: ISODate = todayISO()): Period {
  return { from: today, to: today };
}

/** From the first of the month to today. */
export function monthToDate(today: ISODate = todayISO()): Period {
  return { from: startOfMonth(today), to: today };
}

/** Every date of a period, oldest first. */
export function datesOf(period: Period): ISODate[] {
  const count = daysBetween(period.from, period.to) + 1;
  return count > 0 ? Array.from({ length: count }, (_, i) => addDays(period.from, i)) : [];
}

export const inPeriod = (date: ISODate, period: Period): boolean => date >= period.from && date <= period.to;

/* -------------------------------------------------------------------------- */
/*  Day accumulation                                                          */
/* -------------------------------------------------------------------------- */

/** Mutable accumulation of one branch's sales on one day. */
export interface DayAgg {
  date: ISODate;
  branchId: string;
  /** `hour × 4 + mode index` → `[orders, net, vat, cost of goods]`. */
  cells: Map<number, [number, Baisa, Baisa, Baisa]>;
  /** menu item id → `[quantity, net revenue]`. */
  items: Map<string, [number, Baisa]>;
}

export function emptyDay(date: ISODate, branchId: string): DayAgg {
  return { date, branchId, cells: new Map(), items: new Map() };
}

function addCell(day: DayAgg, hour: number, mode: number, orders: number, net: Baisa, vat: Baisa, cogs: Baisa): void {
  const key = hour * MODE_COUNT + mode;
  const cell = day.cells.get(key);
  if (cell) {
    cell[0] += orders;
    cell[1] += net;
    cell[2] += vat;
    cell[3] += cogs;
  } else day.cells.set(key, [orders, net, vat, cogs]);
}

function addItem(day: DayAgg, itemId: string, qty: number, net: Baisa): void {
  const cell = day.items.get(itemId);
  if (cell) {
    cell[0] += qty;
    cell[1] += net;
  } else day.items.set(itemId, [qty, net]);
}

/** A paid order counts as a sale; open, voided and refunded orders do not. */
export const isSale = (order: Order): order is Order & { paidAt: string; totals: NonNullable<Order['totals']> } =>
  order.status === 'paid' && !!order.paidAt && !!order.totals;

/** A receipt was issued for the order — it is a sale, or was one until it was refunded. */
const hasReceipt = (order: Order): order is Order & { paidAt: string; totals: NonNullable<Order['totals']> } =>
  !!order.paidAt && !!order.totals && (order.status === 'paid' || !!order.refund);

/** Net sales of a paid order: after discount, excluding VAT. */
export const netSalesOf = (order: Pick<Order, 'totals'>): Baisa => (order.totals ? order.totals.taxable + order.totals.exempt : 0);

/**
 * Add a receipt to a day accumulation at the instant it was issued — or, with
 * `sign` −1, take it back out at the instant it was refunded.
 */
function addReceiptToDay(day: DayAgg, order: Order & { totals: NonNullable<Order['totals']> }, at: string, sign: 1 | -1): void {
  addCell(day, omanHour(at), MODE_INDEX[order.mode], sign, sign * netSalesOf(order), sign * order.totals.vat, sign * (order.cogs ?? 0));
  const lines = activeLines(order);
  const nets = netByLine(lines, order.totals);
  lines.forEach((line, i) => addItem(day, line.itemId, sign * line.qty, sign * (nets[i] ?? 0)));
}

/** Add a paid order to a day accumulation. */
export function addOrderToDay(day: DayAgg, order: Order): void {
  if (isSale(order)) addReceiptToDay(day, order, order.paidAt, 1);
}

/**
 * The sales events of an order: its receipt on the day it was paid and, when
 * it was refunded, the receipt taken back out on the day of the refund.
 */
function forEachSalesEvent(order: Order, visit: (date: ISODate, apply: (day: DayAgg) => void) => void): void {
  if (!hasReceipt(order)) return;
  visit(toOmanDate(order.paidAt), (day) => addReceiptToDay(day, order, order.paidAt, 1));
  const refund = order.refund;
  if (refund) visit(toOmanDate(refund.at), (day) => addReceiptToDay(day, order, refund.at, -1));
}

/** Add a stored day aggregate to a day accumulation. */
export function addDaySales(day: DayAgg, sales: DaySales): void {
  for (const [hour, mode, orders, net, vat, cogs] of sales.cells) addCell(day, hour, mode, orders, net, vat, cogs);
  for (const [itemId, qty, net] of sales.items) addItem(day, itemId, qty, net);
}

/** Freeze a day accumulation into its compact stored form (cells a refund emptied again are left out). */
export function toDaySales(day: DayAgg): DaySales {
  const cells: HourModeCell[] = Array.from(day.cells.entries())
    .filter(([, cell]) => cell.some((value) => value !== 0))
    .sort((a, b) => a[0] - b[0])
    .map(([key, [orders, net, vat, cogs]]) => [Math.floor(key / MODE_COUNT), key % MODE_COUNT, orders, net, vat, cogs]);
  const items: ItemCell[] = Array.from(day.items.entries())
    .filter(([, [qty, net]]) => qty !== 0 || net !== 0)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([itemId, [qty, net]]) => [itemId, qty, net]);
  return { date: day.date, branchId: day.branchId, cells, items };
}

const dayKey = (branchId: string, date: ISODate) => `${branchId}|${date}`;

/**
 * Fold orders into a list of stored day aggregates (used when order documents
 * leave the retention window): receipts on the day they were paid, refunds on
 * the day they were refunded. Returns a new list sorted by date.
 */
export function foldOrdersIntoArchive(archive: readonly DaySales[], orders: readonly Order[]): DaySales[] {
  const touched = new Map<string, DayAgg>();
  const untouched = new Map<string, DaySales>();
  for (const day of archive) untouched.set(dayKey(day.branchId, day.date), day);
  for (const order of orders) {
    forEachSalesEvent(order, (date, apply) => {
      const key = dayKey(order.branchId, date);
      let day = touched.get(key);
      if (!day) {
        day = emptyDay(date, order.branchId);
        const stored = untouched.get(key);
        if (stored) {
          addDaySales(day, stored);
          untouched.delete(key);
        }
        touched.set(key, day);
      }
      apply(day);
    });
  }
  return [...untouched.values(), ...Array.from(touched.values(), toDaySales)]
    .filter((day) => day.cells.length > 0 || day.items.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.branchId.localeCompare(b.branchId));
}

/* -------------------------------------------------------------------------- */
/*  Unified index                                                             */
/* -------------------------------------------------------------------------- */

export interface DayTotals {
  orders: number;
  /** Net sales: after discount, excluding VAT. */
  net: Baisa;
  vat: Baisa;
  /** Receipt totals including VAT. */
  total: Baisa;
  /** Cost of goods sold. */
  cogs: Baisa;
}

export const ZERO_TOTALS: Readonly<DayTotals> = Object.freeze({ orders: 0, net: 0, vat: 0, total: 0, cogs: 0 });

/** Every sale the store knows about, by branch and day. */
export interface SalesIndex {
  byDay: Map<string, DayAgg>;
}

type IndexSource = Pick<RestaurantData, 'orders' | 'archive' | 'seedHistory'>;
const indexCache = new WeakMap<object, { archive: DaySales[]; seedHistory: DaySales[]; index: SalesIndex }>();

/**
 * Sales of every branch-day: seeded history + archived aggregates + the
 * receipts (and refunds) still held as order documents. Memoised on the
 * identity of the three source collections, so selectors can call it freely.
 */
export function salesIndex(data: IndexSource): SalesIndex {
  const cached = indexCache.get(data.orders);
  if (cached && cached.archive === data.archive && cached.seedHistory === data.seedHistory) return cached.index;
  const byDay = new Map<string, DayAgg>();
  const dayFor = (branchId: string, date: ISODate): DayAgg => {
    const key = dayKey(branchId, date);
    let day = byDay.get(key);
    if (!day) {
      day = emptyDay(date, branchId);
      byDay.set(key, day);
    }
    return day;
  };
  for (const sales of data.seedHistory) addDaySales(dayFor(sales.branchId, sales.date), sales);
  for (const sales of data.archive) addDaySales(dayFor(sales.branchId, sales.date), sales);
  for (const order of data.orders) forEachSalesEvent(order, (date, apply) => apply(dayFor(order.branchId, date)));
  const index: SalesIndex = { byDay };
  indexCache.set(data.orders, { archive: data.archive, seedHistory: data.seedHistory, index });
  return index;
}

/** Sales of one branch on one day, if any. */
export function dayOf(index: SalesIndex, branchId: string, date: ISODate): DayAgg | undefined {
  return index.byDay.get(dayKey(branchId, date));
}

/** Days of a period that have sales, oldest first. */
export function daysIn(index: SalesIndex, branchId: string, period: Period): DayAgg[] {
  const days: DayAgg[] = [];
  for (const date of datesOf(period)) {
    const day = index.byDay.get(dayKey(branchId, date));
    if (day) days.push(day);
  }
  return days;
}

/** Totals of a day accumulation (optionally of one order mode). */
export function totalsOfDay(day: DayAgg | undefined, mode?: OrderMode): DayTotals {
  if (!day) return { ...ZERO_TOTALS };
  const totals: DayTotals = { orders: 0, net: 0, vat: 0, total: 0, cogs: 0 };
  const wanted = mode === undefined ? -1 : MODE_INDEX[mode];
  for (const [key, [orders, net, vat, cogs]] of day.cells) {
    if (wanted >= 0 && key % MODE_COUNT !== wanted) continue;
    totals.orders += orders;
    totals.net += net;
    totals.vat += vat;
    totals.cogs += cogs;
  }
  totals.total = totals.net + totals.vat;
  return totals;
}

/** Totals of several days. */
export function totalsOfDays(days: readonly DayAgg[], mode?: OrderMode): DayTotals {
  const sum: DayTotals = { orders: 0, net: 0, vat: 0, total: 0, cogs: 0 };
  for (const day of days) {
    const t = totalsOfDay(day, mode);
    sum.orders += t.orders;
    sum.net += t.net;
    sum.vat += t.vat;
    sum.cogs += t.cogs;
  }
  sum.total = sum.net + sum.vat;
  return sum;
}

/** Split a cell key into its hour and order mode. */
export function cellKeyParts(key: number): { hour: number; mode: OrderMode } {
  return { hour: Math.floor(key / MODE_COUNT), mode: ORDER_MODES[key % MODE_COUNT]! };
}
