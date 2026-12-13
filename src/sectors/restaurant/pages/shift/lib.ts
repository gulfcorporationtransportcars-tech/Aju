/**
 * Pure helpers of the shift & orders-history module: the Omani cash denominations of the drawer count, the
 * rows of the orders register (receipts, and refunds as negative rows on the day they were paid out), its
 * filters and totals, the kitchen timings of an order, and the lines of the Z-report shared by the screen
 * and the 80mm slip. No store access.
 */
import { addDays, toOmanDate } from '@/core/date';
import type { Msg } from '@/core/i18n';
import type { Baisa, ISODate, ISODateTime } from '@/core/types';
import { matchesSearch } from '@/core/ui';
import {
  ORDER_MODES,
  ORDER_MODE_LABELS,
  ORDER_RETENTION_DAYS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  netSalesOf,
  orderTotals,
  rc,
  ticketTargetMinutes,
  type CashMovement,
  type Order,
  type OrderLine,
  type OrderMode,
  type PaymentMethod,
  type Period,
  type Station,
  type VatMode,
  type ZReport,
} from '@/sectors/restaurant/data';
import { m } from './messages';

/* -------------------------------------------------------------------------- */
/*  Cash denominations                                                        */
/* -------------------------------------------------------------------------- */

export interface Denomination {
  id: string;
  /** Face value in baisa. */
  value: Baisa;
  kind: 'note' | 'coin';
  label: Msg;
}

/** Omani notes and coins a café drawer holds, largest first. */
export const DENOMINATIONS: readonly Denomination[] = [
  { id: 'n50', value: 50_000, kind: 'note', label: { en: '50 rials', ar: '50 ريالاً' } },
  { id: 'n20', value: 20_000, kind: 'note', label: { en: '20 rials', ar: '20 ريالاً' } },
  { id: 'n10', value: 10_000, kind: 'note', label: { en: '10 rials', ar: '10 ريالات' } },
  { id: 'n5', value: 5_000, kind: 'note', label: { en: '5 rials', ar: '5 ريالات' } },
  { id: 'n1', value: 1_000, kind: 'note', label: { en: '1 rial', ar: 'ريال واحد' } },
  { id: 'n500b', value: 500, kind: 'note', label: { en: '500 baisa', ar: '500 بيسة' } },
  { id: 'n100b', value: 100, kind: 'note', label: { en: '100 baisa', ar: '100 بيسة' } },
  { id: 'c50b', value: 50, kind: 'coin', label: { en: '50 baisa', ar: '50 بيسة' } },
  { id: 'c25b', value: 25, kind: 'coin', label: { en: '25 baisa', ar: '25 بيسة' } },
  { id: 'c10b', value: 10, kind: 'coin', label: { en: '10 baisa', ar: '10 بيسات' } },
  { id: 'c5b', value: 5, kind: 'coin', label: { en: '5 baisa', ar: '5 بيسات' } },
];

/** How many pieces of each denomination were counted, by denomination id. */
export type DenominationCounts = Readonly<Record<string, number>>;

/** Largest number of pieces accepted for one denomination. */
export const MAX_PIECES = 9999;

const pieces = (counts: DenominationCounts, id: string): number => {
  const value = counts[id];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(MAX_PIECES, Math.floor(value)) : 0;
};

/** Pieces counted of one denomination (0 when none). */
export const piecesOf = pieces;

/** Value of the counted pieces of one denomination. */
export function denominationSubtotal(denomination: Denomination, counts: DenominationCounts): Baisa {
  return denomination.value * pieces(counts, denomination.id);
}

/** Total of a drawer count. */
export function countedTotal(counts: DenominationCounts): Baisa {
  let total = 0;
  for (const denomination of DENOMINATIONS) total += denominationSubtotal(denomination, counts);
  return total;
}

/** Number of notes and coins in a drawer count. */
export function countedPieces(counts: DenominationCounts): number {
  let total = 0;
  for (const denomination of DENOMINATIONS) total += pieces(counts, denomination.id);
  return total;
}

/** Quick opening floats offered on the "Open shift" form. */
export const QUICK_FLOATS: readonly Baisa[] = [20_000, 50_000, 100_000];

/* -------------------------------------------------------------------------- */
/*  Variance                                                                  */
/* -------------------------------------------------------------------------- */

export type VarianceState = 'balanced' | 'over' | 'short';

/** Counted − expected: zero is balanced, positive is over, negative is short. */
export function varianceState(variance: Baisa): VarianceState {
  return variance === 0 ? 'balanced' : variance > 0 ? 'over' : 'short';
}

/* -------------------------------------------------------------------------- */
/*  Orders register                                                           */
/* -------------------------------------------------------------------------- */

/** State of an order document as the register names it. */
export type DocumentStatus = 'open' | 'paid' | 'refunded' | 'cancelled' | 'discarded' | 'merged';

/** State of a register row: a document state, or `refund` for the row that takes a receipt back out. */
export type RowStatus = DocumentStatus | 'refund';

/** What became of an order: still open, paid, refunded, cancelled with approval, discarded unsent, or merged. */
export function documentStatus(order: Pick<Order, 'status' | 'refund' | 'mergedInto' | 'void'>): DocumentStatus {
  if (order.status === 'open') return 'open';
  if (order.status === 'paid') return 'paid';
  if (order.refund) return 'refunded';
  if (order.mergedInto) return 'merged';
  return order.void ? 'cancelled' : 'discarded';
}

/** What a row adds to the sales of its day. */
export interface SalesEffect {
  receipts: number;
  net: Baisa;
  vat: Baisa;
  total: Baisa;
}

const NO_SALE: SalesEffect = Object.freeze({ receipts: 0, net: 0, vat: 0, total: 0 });

export interface OrderRow {
  key: string;
  order: Order;
  /**
   * `order`: the document, dated when it was paid (or opened, or cancelled).
   * `refund`: the refund of its receipt, dated when the money went back — its figures are negative, as in the ledger.
   */
  kind: 'order' | 'refund';
  status: RowStatus;
  at: ISODateTime;
  date: ISODate;
  /**
   * Bill total including VAT as the register shows it: the receipt total, the running bill of an open order,
   * the bill at the moment of cancellation, minus the receipt total on a refund row, `null` when there was no bill.
   */
  total: Baisa | null;
  sales: SalesEffect;
}

const receiptEffect = (order: Order, sign: 1 | -1): SalesEffect =>
  order.totals ? { receipts: sign, net: sign * netSalesOf(order), vat: sign * order.totals.vat, total: sign * order.totals.total } : NO_SALE;

/**
 * The register: one row per order document of the branch and, for every refunded receipt, a second row on the
 * moment of the refund with negative figures. A receipt refunded on the day it was issued therefore nets to
 * nothing, and a refund of an earlier day's receipt shows as negative sales on the refund day — exactly as
 * the sales figures and the ledger have it. Newest first.
 */
export function orderRows(orders: readonly Order[], vat: VatMode, branchId: string): OrderRow[] {
  const rows: OrderRow[] = [];
  for (const order of orders) {
    if (order.branchId !== branchId) continue;
    const status = documentStatus(order);
    const hasReceipt = (status === 'paid' || status === 'refunded') && !!order.paidAt && !!order.totals;
    const at =
      status === 'open' ? order.openedAt : status === 'paid' || status === 'refunded' ? (order.paidAt ?? order.openedAt) : (order.voidedAt ?? order.openedAt);
    const total =
      status === 'open'
        ? orderTotals(order, vat).total
        : hasReceipt
          ? order.totals!.total
          : status === 'cancelled'
            ? (order.void?.amount ?? 0)
            : null;
    rows.push({ key: order.id, order, kind: 'order', status, at, date: toOmanDate(at), total, sales: hasReceipt ? receiptEffect(order, 1) : NO_SALE });
    if (order.refund && hasReceipt) {
      rows.push({
        key: `${order.id}:refund`,
        order,
        kind: 'refund',
        status: 'refund',
        at: order.refund.at,
        date: toOmanDate(order.refund.at),
        total: -order.refund.total,
        sales: receiptEffect(order, -1),
      });
    }
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at) || b.order.number.localeCompare(a.order.number) || a.kind.localeCompare(b.kind));
}

export type StatusFilter = 'all' | 'open' | 'paid' | 'refunded' | 'void';
export const STATUS_FILTERS: readonly StatusFilter[] = ['all', 'open', 'paid', 'refunded', 'void'];

const STATUS_GROUP: Record<RowStatus, Exclude<StatusFilter, 'all'>> = {
  open: 'open',
  paid: 'paid',
  refunded: 'refunded',
  refund: 'refunded',
  cancelled: 'void',
  discarded: 'void',
  merged: 'void',
};

/** The status filter a row falls under. */
export const statusGroup = (status: RowStatus): Exclude<StatusFilter, 'all'> => STATUS_GROUP[status];

export const parseStatusFilter = (value: string | null): StatusFilter =>
  STATUS_FILTERS.includes(value as StatusFilter) ? (value as StatusFilter) : 'all';

export type ModeFilter = OrderMode | 'all';
export type TenderFilter = PaymentMethod | 'all';

/** Tenders of an order in the fixed order cash, card, delivery app (each once). */
export function tenderMethods(order: Pick<Order, 'payments'>): PaymentMethod[] {
  return PAYMENT_METHODS.filter((method) => order.payments.some((payment) => payment.method === method));
}

export interface OrderFilters {
  period: Period;
  mode: ModeFilter;
  status: StatusFilter;
  tender: TenderFilter;
  query: string;
}

/** Everything a cashier may type to find an order: its numbers, the table, the guest, the car, the app reference, who served it. */
export function rowSearchText(row: OrderRow, extra: string): string {
  const o = row.order;
  return [o.number, o.receiptNo, `#${o.ticketNo}`, o.customerName, o.customerPhone, o.carPlate, o.carDescription, o.externalRef, extra]
    .filter(Boolean)
    .join(' ');
}

/** Rows that pass the period, mode, status, tender and search filters. `extraText` adds searchable words (table label, staff names). */
export function filterRows(rows: readonly OrderRow[], filters: OrderFilters, extraText: (row: OrderRow) => string = () => ''): OrderRow[] {
  const query = filters.query.trim();
  return rows.filter((row) => {
    if (row.date < filters.period.from || row.date > filters.period.to) return false;
    if (filters.mode !== 'all' && row.order.mode !== filters.mode) return false;
    if (filters.status !== 'all' && statusGroup(row.status) !== filters.status) return false;
    if (filters.tender !== 'all' && !row.order.payments.some((payment) => payment.method === filters.tender)) return false;
    return query === '' || matchesSearch(rowSearchText(row, extraText(row)), query);
  });
}

/** Sales of the listed rows: receipts minus refunds. */
export function salesOfRows(rows: readonly OrderRow[]): SalesEffect {
  const sum: SalesEffect = { receipts: 0, net: 0, vat: 0, total: 0 };
  for (const row of rows) {
    sum.receipts += row.sales.receipts;
    sum.net += row.sales.net;
    sum.vat += row.sales.vat;
    sum.total += row.sales.total;
  }
  return sum;
}

/** How many rows of each kind the register holds — the hints under the totals strip. */
export function rowCounts(rows: readonly OrderRow[]): Record<RowStatus, number> {
  const counts: Record<RowStatus, number> = { open: 0, paid: 0, refunded: 0, refund: 0, cancelled: 0, discarded: 0, merged: 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

/* ---------------------------------- period -------------------------------- */

export type PeriodPreset = 'today' | 'yesterday' | 'recent' | 'day';
export const PERIOD_PRESETS: readonly PeriodPreset[] = ['today', 'yesterday', 'recent', 'day'];

/** First day whose order documents may still be on the device. */
export const earliestKeptDay = (today: ISODate): ISODate => addDays(today, -ORDER_RETENTION_DAYS);

/** The dates a preset covers. `day` is only used by the `day` preset and is kept inside the retention window. */
export function presetPeriod(preset: PeriodPreset, today: ISODate, day?: ISODate | ''): Period {
  if (preset === 'yesterday') {
    const yesterday = addDays(today, -1);
    return { from: yesterday, to: yesterday };
  }
  if (preset === 'recent') return { from: earliestKeptDay(today), to: today };
  if (preset === 'day' && day) {
    const earliest = earliestKeptDay(today);
    const clamped = day < earliest ? earliest : day > today ? today : day;
    return { from: clamped, to: clamped };
  }
  return { from: today, to: today };
}

/* -------------------------------------------------------------------------- */
/*  Kitchen timings of an order                                               */
/* -------------------------------------------------------------------------- */

export type TicketStage = 'sent' | 'preparing' | 'ready' | 'served' | 'void';

export interface TicketTiming {
  key: string;
  station: Station;
  /** Lines of the ticket that were made (voided ones left out). */
  lines: OrderLine[];
  voidedLines: number;
  stage: TicketStage;
  sentAt: ISODateTime;
  startedAt?: ISODateTime;
  readyAt?: ISODateTime;
  servedAt?: ISODateTime;
  targetMinutes: number;
  /** Seconds from firing to ready — only once every line is ready. */
  prepSeconds?: number;
  /** Ready later than the target. */
  late: boolean;
}

const earliest = (values: (ISODateTime | undefined)[]): ISODateTime | undefined => {
  let first: ISODateTime | undefined;
  for (const value of values) if (value && (!first || value < first)) first = value;
  return first;
};

const latestWhenAll = (values: (ISODateTime | undefined)[]): ISODateTime | undefined => {
  if (values.length === 0 || values.some((value) => !value)) return undefined;
  return values.reduce((last, value) => (value! > last! ? value : last), values[0]);
};

/** The kitchen and barista tickets of an order (one per fired batch and station) with their timings, oldest first. */
export function kitchenTimings(order: Pick<Order, 'lines'>): TicketTiming[] {
  const groups = new Map<string, OrderLine[]>();
  for (const line of order.lines) {
    if (!line.batchId || !line.sentAt) continue;
    const key = `${line.batchId}:${line.station}`;
    const group = groups.get(key);
    if (group) group.push(line);
    else groups.set(key, [line]);
  }
  const tickets: TicketTiming[] = [];
  for (const [key, all] of groups) {
    const lines = all.filter((line) => line.status !== 'void');
    const station = all[0]!.station;
    const sentAt = earliest(all.map((line) => line.sentAt))!;
    const startedAt = earliest(lines.map((line) => line.startedAt));
    const readyAt = latestWhenAll(lines.map((line) => line.readyAt));
    const servedAt = latestWhenAll(lines.map((line) => line.servedAt));
    const targetMinutes = ticketTargetMinutes(all, station);
    const prepSeconds = readyAt ? Math.max(0, Math.round((Date.parse(readyAt) - Date.parse(sentAt)) / 1000)) : undefined;
    const stage: TicketStage = lines.length === 0 ? 'void' : servedAt ? 'served' : readyAt ? 'ready' : startedAt ? 'preparing' : 'sent';
    tickets.push({
      key,
      station,
      lines,
      voidedLines: all.length - lines.length,
      stage,
      sentAt,
      ...(startedAt ? { startedAt } : {}),
      ...(readyAt ? { readyAt } : {}),
      ...(servedAt ? { servedAt } : {}),
      targetMinutes,
      ...(prepSeconds !== undefined ? { prepSeconds } : {}),
      late: prepSeconds !== undefined && prepSeconds > targetMinutes * 60,
    });
  }
  return tickets.sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.station.localeCompare(b.station));
}

/* -------------------------------------------------------------------------- */
/*  Z-report lines                                                            */
/* -------------------------------------------------------------------------- */

export interface ReportLine {
  label: Msg;
  /** Count shown in brackets after the label (receipts of a mode, voided lines …). */
  count?: number;
  value: number;
  /** `money` prints 3 decimals; `count` prints a whole number. */
  kind: 'money' | 'count';
  emphasis?: boolean;
}

export interface ReportSection {
  id: 'sales' | 'tenders' | 'modes' | 'voids' | 'drawer';
  heading: Msg;
  lines: ReportLine[];
}

const money = (label: Msg, value: Baisa, extra: Partial<ReportLine> = {}): ReportLine => ({ label, value, kind: 'money', ...extra });

const REFUND_BY: Record<PaymentMethod, Msg> = { cash: m.refundsCash, card: m.refundsCard, delivery_app: m.refundsApp };

/**
 * The Z-report as sections of labelled figures, in the order they are read out: sales, tenders, order modes,
 * voids and refunds, and the cash drawer reconciliation. Deductions carry a minus sign.
 */
export function zReportSections(z: ZReport): ReportSection[] {
  const tendersTotal = z.tenders.cash + z.tenders.card + z.tenders.delivery_app;
  const refundLines = PAYMENT_METHODS.filter((method) => z.refunds[method] > 0).map((method) => money(REFUND_BY[method], -z.refunds[method]));
  // Reports closed before refunds were taken out of the sales carry no refund net / VAT: they print as they were.
  const legacy = z.refunds.net === undefined;
  const refundNet = z.refunds.net ?? 0;
  const refundVat = z.refunds.vat ?? 0;
  const salesLines: ReportLine[] = legacy
    ? [
        money(m.grossSalesNet, z.grossSales),
        money(rc.discounts, -z.discounts, z.discountCount > 0 ? { count: z.discountCount } : {}),
        money(m.netSalesNet, z.netSales),
        money(m.vatCollected, z.vat),
        money(m.totalInclVat, z.total, { emphasis: true }),
        { label: m.receiptsIssued, value: z.orders, kind: 'count' },
      ]
    : [
        money(m.grossSalesNet, z.grossSales),
        money(rc.discounts, -z.discounts, z.discountCount > 0 ? { count: z.discountCount } : {}),
        money(m.netBeforeRefunds, z.grossSales - z.discounts),
        money(m.refundsExclVat, -refundNet, { count: z.refunds.count }),
        money(m.netAfterRefunds, z.netSales, { emphasis: true }),
        money(m.vatOnSales, z.vat + refundVat),
        money(m.vatRefunded, -refundVat),
        money(m.vatAfterRefunds, z.vat),
        money(m.totalAfterRefunds, z.total, { emphasis: true }),
        { label: m.receiptsIssued, value: z.receiptsIssued ?? z.orders, kind: 'count' },
      ];
  return [
    {
      id: 'sales',
      heading: m.zSales,
      lines: [...salesLines, { label: rc.guests, value: z.guests, kind: 'count' }, money(rc.averageTicket, z.averageTicket)],
    },
    {
      id: 'tenders',
      heading: m.zTenders,
      lines: [
        ...PAYMENT_METHODS.map((method) => money(PAYMENT_METHOD_LABELS[method], z.tenders[method])),
        money(m.totalCollected, tendersTotal, { emphasis: z.refunds.total === 0 }),
        ...(z.refunds.total > 0
          ? [money(m.refundedOut, -z.refunds.total, { count: z.refunds.count }), money(m.netCollected, tendersTotal - z.refunds.total, { emphasis: true })]
          : []),
      ],
    },
    {
      id: 'modes',
      heading: m.zModes,
      lines: ORDER_MODES.map((mode) => money(ORDER_MODE_LABELS[mode], z.byMode[mode].total, { count: z.byMode[mode].orders })),
    },
    {
      id: 'voids',
      heading: m.zVoids,
      lines: [
        money(m.voidedLines, z.voidedLines.amount, { count: z.voidedLines.count }),
        money(m.cancelledOrders, z.voidedOrders.amount, { count: z.voidedOrders.count }),
        money(rc.refunds, -z.refunds.total, { count: z.refunds.count }),
        ...refundLines,
      ],
    },
    {
      id: 'drawer',
      heading: rc.cashDrawer,
      lines: [
        money(rc.openingFloat, z.openingFloat),
        money(m.cashSales, z.cashSales),
        money(m.cashRefunds, -z.cashRefunds),
        money(m.cashDrops, -z.cashDrops),
        money(m.payOuts, -z.payOuts),
        money(m.payIns, z.payIns),
        money(rc.expectedCash, z.expectedCash, { emphasis: true }),
        money(rc.countedCash, z.countedCash),
        money(rc.variance, z.variance, { emphasis: true }),
      ],
    },
  ];
}

/** Signed amount of a drawer movement: drops and pay-outs take cash out. */
export function movementSigned(movement: Pick<CashMovement, 'kind' | 'amount'>): Baisa {
  return movement.kind === 'pay_in' ? movement.amount : -movement.amount;
}

/** Totals of a shift's drawer movements by kind. */
export function movementTotals(movements: readonly CashMovement[]): Record<CashMovement['kind'], Baisa> {
  const totals = { drop: 0, pay_in: 0, pay_out: 0 };
  for (const movement of movements) totals[movement.kind] += movement.amount;
  return totals;
}

/** Whole minutes between two instants (0 when the end is missing or earlier). */
export function minutesBetween(from: ISODateTime, to: ISODateTime | number): number {
  const end = typeof to === 'number' ? to : Date.parse(to);
  return Math.max(0, Math.floor((end - Date.parse(from)) / 60_000));
}
