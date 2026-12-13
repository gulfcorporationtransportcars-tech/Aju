/**
 * Pure derived-data functions for the construction screens.
 *
 * Every selector takes the data set (`useConstruction()` / `getConstruction()`)
 * and returns plain values — no store access, no side effects — so they can be
 * memoised with `useMemo(() => selector(data, …), [data, …])` and unit-tested.
 * Anything that depends on the calendar takes `today` as its last argument
 * (default: today in Oman).
 *
 * Money is integer baisa; "net" means net of VAT.
 */
import type { Role } from '@/core/auth/roles';
import { addDays, daysBetween, monthKey, startOfMonth, todayISO } from '@/core/date';
import { profitAndLoss, totalsByCategory, type CategoryTotal, type LedgerEntry, type ProfitAndLoss } from '@/core/ledger';
import { roundBaisa, type DocumentTotals } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import {
  allocationCostToDate,
  allocationDays,
  approvedVariationsValue,
  budgetTotal,
  certifiedIpcs,
  computeIpc,
  coversStock,
  creditExposure,
  discountCheck,
  dlpEndDate,
  documentTotals,
  invoiceBalance,
  invoiceLinesFor,
  isCertified,
  manDaysOf,
  manpowerRowCost,
  orderDeliveredUninvoicedValue,
  orderUndeliveredValue,
  orderUninvoicedValue,
  pricePurchaseLine,
  priceSalesLine,
  purchaseTotals,
  requisitionBaseQty,
  retentionPosition,
  subcontractCertificateAmounts,
  subcontractTotals,
  type SubcontractCertificateAmounts,
  type SubcontractTotals,
} from './calc';
import { SECTOR } from './ledger';
import { WALK_IN_CUSTOMER_ID } from './state';
import type {
  BoqItem,
  BudgetType,
  ConstructionData,
  CostBudget,
  CostSource,
  CostType,
  Customer,
  DeliveryChallan,
  DiscountCheck,
  Equipment,
  EquipmentAllocation,
  InsufficientStockError,
  Ipc,
  IpcComputation,
  LineError,
  PricedInvoiceLine,
  PricedPurchaseLine,
  PricedSalesLine,
  PriceTier,
  Project,
  ProjectCost,
  PurchaseLineInput,
  PurchaseOrder,
  Quotation,
  Requisition,
  RequisitionLine,
  RequisitionLineInput,
  RetentionRelease,
  RetentionReleaseKind,
  SalesInvoice,
  SalesLineInput,
  SalesOrder,
  SalesOrderLine,
  SiteLog,
  Sku,
  SkuCategory,
  StockMovement,
  StockMovementType,
  Subcontractor,
  SubcontractOrder,
  SubcontractPayment,
  Supplier,
  SupplierBill,
  SupplierPrice,
  Trade,
  VatSetting,
} from './types';
import { roundQty, unitPriceFor } from './units';

const byId = <T extends { id: string }>(list: readonly T[]): Map<string, T> => new Map(list.map((item) => [item.id, item]));

/**
 * `part ÷ whole` as a percentage, 0 for a zero denominator. Multiplies before dividing so that round figures stay
 * round (550 of 1,000 is exactly 55, not 55.00000000000001) — the alert thresholds compare these numbers.
 */
const pct = (part: number, whole: number): number => (whole ? (part * 100) / whole : 0);

/* -------------------------------------------------------------------------- */
/*  Stock                                                                     */
/* -------------------------------------------------------------------------- */

export type StockStatus = 'ok' | 'low' | 'out';

/** `out` when nothing is on hand, `low` when below the minimum stock, else `ok`. */
export function stockStatus(sku: Pick<Sku, 'stockQty' | 'minStock'>): StockStatus {
  if (sku.stockQty <= 0) return 'out';
  return sku.stockQty < sku.minStock ? 'low' : 'ok';
}

/** Value of a SKU's stock on hand at moving-average cost. */
export const skuStockValue = (sku: Pick<Sku, 'stockQty' | 'avgCost'>): Baisa => roundBaisa(sku.stockQty * sku.avgCost);

export interface StockValuation {
  /** Σ stockQty × avgCost. */
  total: Baisa;
  /** SKUs with stock on hand. */
  skuCount: number;
  lowStockCount: number;
  byCategory: { category: SkuCategory; value: Baisa; skuCount: number; sharePct: number }[];
}

/** Warehouse stock valuation at moving-average cost, in total and by category (largest first). */
export function stockValuation(data: Pick<ConstructionData, 'skus'>): StockValuation {
  const groups = new Map<SkuCategory, { value: Baisa; skuCount: number }>();
  let total = 0;
  let skuCount = 0;
  let lowStockCount = 0;
  for (const sku of data.skus) {
    const value = skuStockValue(sku);
    total += value;
    if (sku.stockQty > 0) skuCount += 1;
    if (sku.active && sku.stockQty < sku.minStock) lowStockCount += 1;
    const group = groups.get(sku.category) ?? { value: 0, skuCount: 0 };
    group.value += value;
    group.skuCount += 1;
    groups.set(sku.category, group);
  }
  const byCategory = [...groups.entries()]
    .map(([category, g]) => ({ category, value: g.value, skuCount: g.skuCount, sharePct: pct(g.value, total) }))
    .sort((a, b) => b.value - a.value);
  return { total, skuCount, lowStockCount, byCategory };
}

export interface SupplierOffer {
  price: SupplierPrice;
  supplier: Supplier;
  /** Baisa per base unit. */
  unitCost: Baisa;
  minOrderQty: number;
  leadTimeDays: number;
  updatedAt: ISODate;
  isBestPrice: boolean;
  isFastest: boolean;
  /** % above the best price (0 for the best). */
  abovePct: number;
}

function offersFor(data: Pick<ConstructionData, 'supplierPrices' | 'suppliers'>, skuId: string): SupplierOffer[] {
  const suppliers = byId(data.suppliers);
  const offers: SupplierOffer[] = [];
  for (const price of data.supplierPrices) {
    if (price.skuId !== skuId) continue;
    const supplier = suppliers.get(price.supplierId);
    if (!supplier || !supplier.active) continue;
    offers.push({
      price,
      supplier,
      unitCost: price.unitCost,
      minOrderQty: price.minOrderQty,
      leadTimeDays: price.leadTimeDays,
      updatedAt: price.updatedAt,
      isBestPrice: false,
      isFastest: false,
      abovePct: 0,
    });
  }
  if (offers.length === 0) return offers;
  offers.sort((a, b) => a.unitCost - b.unitCost || a.leadTimeDays - b.leadTimeDays);
  const best = offers[0]!.unitCost;
  const fastest = Math.min(...offers.map((o) => o.leadTimeDays));
  let fastestFlagged = false;
  for (const offer of offers) {
    offer.isBestPrice = offer.unitCost === best;
    // One "fastest" flag: the cheapest among the quickest.
    if (!fastestFlagged && offer.leadTimeDays === fastest) {
      offer.isFastest = true;
      fastestFlagged = true;
    }
    offer.abovePct = pct(offer.unitCost - best, best);
  }
  return offers;
}

export interface SupplierPriceComparison {
  sku: Sku;
  /** Offers from active suppliers, cheapest first. */
  offers: SupplierOffer[];
  bestPrice?: SupplierOffer;
  fastest?: SupplierOffer;
  /** Current moving-average cost per base unit. */
  avgCost: Baisa;
  lastPurchaseCost?: Baisa;
  lastPurchaseDate?: ISODate;
  lastSupplier?: Supplier;
}

/** Side-by-side supplier offers for a SKU, cheapest first, with best-price and fastest-delivery flags. */
export function supplierPriceComparison(
  data: Pick<ConstructionData, 'skus' | 'supplierPrices' | 'suppliers'>,
  skuId: string,
): SupplierPriceComparison | undefined {
  const sku = data.skus.find((s) => s.id === skuId);
  if (!sku) return undefined;
  const offers = offersFor(data, skuId);
  const bestPrice = offers.find((o) => o.isBestPrice);
  const fastest = offers.find((o) => o.isFastest);
  const lastSupplier = sku.lastSupplierId ? data.suppliers.find((s) => s.id === sku.lastSupplierId) : undefined;
  return {
    sku,
    offers,
    ...(bestPrice ? { bestPrice } : {}),
    ...(fastest ? { fastest } : {}),
    avgCost: sku.avgCost,
    ...(sku.lastPurchaseCost !== undefined ? { lastPurchaseCost: sku.lastPurchaseCost } : {}),
    ...(sku.lastPurchaseDate ? { lastPurchaseDate: sku.lastPurchaseDate } : {}),
    ...(lastSupplier ? { lastSupplier } : {}),
  };
}

export interface BasketComparison {
  /** Per supplier: what it can supply of the basket and at what total. Suppliers covering more lines first, then cheaper. */
  suppliers: {
    supplier: Supplier;
    lines: { skuId: string; qty: number; unitCost: Baisa; amount: Baisa }[];
    total: Baisa;
    covered: number;
    coversAll: boolean;
    maxLeadTimeDays: number;
  }[];
  /** Cheapest supplier able to supply the whole basket, if any. */
  cheapestSingle?: Supplier;
  /** Cheapest split: each SKU from its best-priced supplier. */
  split: {
    lines: { skuId: string; qty: number; supplier: Supplier; unitCost: Baisa; amount: Baisa }[];
    total: Baisa;
    /** SKUs no active supplier lists. */
    unsupplied: string[];
  };
}

/** Compare suppliers for a basket of SKUs (`qty` in base units): total per supplier, cheapest single source and cheapest split. */
export function basketComparison(
  data: Pick<ConstructionData, 'supplierPrices' | 'suppliers'>,
  items: readonly { skuId: string; qty: number }[],
): BasketComparison {
  const perSupplier = new Map<string, BasketComparison['suppliers'][number]>();
  const split: BasketComparison['split'] = { lines: [], total: 0, unsupplied: [] };
  for (const item of items) {
    const offers = offersFor(data, item.skuId);
    if (offers.length === 0) {
      split.unsupplied.push(item.skuId);
      continue;
    }
    for (const offer of offers) {
      const amount = roundBaisa(offer.unitCost * item.qty);
      const row = perSupplier.get(offer.supplier.id) ?? {
        supplier: offer.supplier,
        lines: [],
        total: 0,
        covered: 0,
        coversAll: false,
        maxLeadTimeDays: 0,
      };
      row.lines.push({ skuId: item.skuId, qty: item.qty, unitCost: offer.unitCost, amount });
      row.total += amount;
      row.covered += 1;
      row.maxLeadTimeDays = Math.max(row.maxLeadTimeDays, offer.leadTimeDays);
      perSupplier.set(offer.supplier.id, row);
    }
    const best = offers[0]!;
    const amount = roundBaisa(best.unitCost * item.qty);
    split.lines.push({ skuId: item.skuId, qty: item.qty, supplier: best.supplier, unitCost: best.unitCost, amount });
    split.total += amount;
  }
  const suppliers = [...perSupplier.values()];
  for (const row of suppliers) row.coversAll = row.covered === items.length;
  suppliers.sort((a, b) => b.covered - a.covered || a.total - b.total);
  const cheapestSingle = suppliers.find((s) => s.coversAll)?.supplier;
  return { suppliers, ...(cheapestSingle ? { cheapestSingle } : {}), split };
}

/** Base-unit quantities of each SKU still to arrive on purchase orders, keyed by SKU id. */
function incomingBySku(data: Pick<ConstructionData, 'purchaseOrders'>): Map<string, { approved: number; awaitingApproval: number }> {
  const map = new Map<string, { approved: number; awaitingApproval: number }>();
  for (const order of data.purchaseOrders) {
    const approved = order.status === 'approved' || order.status === 'partially_received';
    if (!approved && order.status !== 'pending_approval') continue;
    for (const line of order.lines) {
      const outstanding = (line.qty - line.receivedQty) * line.factor;
      if (outstanding <= 0) continue;
      const entry = map.get(line.skuId) ?? { approved: 0, awaitingApproval: 0 };
      if (approved) entry.approved += outstanding;
      else entry.awaitingApproval += outstanding;
      map.set(line.skuId, entry);
    }
  }
  return map;
}

export interface LowStockRow {
  sku: Sku;
  status: Exclude<StockStatus, 'ok'>;
  /** `minStock − stockQty`. */
  shortfall: number;
  /** The SKU's reorder quantity (at least the shortfall). */
  suggestedOrderQty: number;
  /** Outstanding on approved purchase orders (base units). */
  onOrderQty: number;
  /** On purchase orders still awaiting approval (base units). */
  awaitingApprovalQty: number;
  bestOffer?: SupplierOffer;
}

/** Active SKUs below their minimum stock, most depleted first, with what is already on order and the best supplier price. */
export function lowStockSkus(
  data: Pick<ConstructionData, 'skus' | 'purchaseOrders' | 'supplierPrices' | 'suppliers'>,
): LowStockRow[] {
  const incoming = incomingBySku(data);
  const rows: LowStockRow[] = [];
  for (const sku of data.skus) {
    if (!sku.active || sku.stockQty >= sku.minStock) continue;
    const shortfall = sku.minStock - sku.stockQty;
    const bestOffer = offersFor(data, sku.id)[0];
    rows.push({
      sku,
      status: sku.stockQty <= 0 ? 'out' : 'low',
      shortfall,
      suggestedOrderQty: Math.max(sku.reorderQty, shortfall),
      onOrderQty: incoming.get(sku.id)?.approved ?? 0,
      awaitingApprovalQty: incoming.get(sku.id)?.awaitingApproval ?? 0,
      ...(bestOffer ? { bestOffer } : {}),
    });
  }
  return rows.sort((a, b) => a.sku.stockQty / (a.sku.minStock || 1) - b.sku.stockQty / (b.sku.minStock || 1));
}

/** Stock ledger of a SKU, newest first, optionally filtered by movement type and date range. */
export function skuMovements(
  data: Pick<ConstructionData, 'stockMovements'>,
  skuId: string,
  filter: { type?: StockMovementType; from?: ISODate; to?: ISODate } = {},
): StockMovement[] {
  const rows: StockMovement[] = [];
  for (let i = data.stockMovements.length - 1; i >= 0; i--) {
    const m = data.stockMovements[i]!;
    if (m.skuId !== skuId) continue;
    if (filter.type && m.type !== filter.type) continue;
    if (filter.from && m.date < filter.from) continue;
    if (filter.to && m.date > filter.to) continue;
    rows.push(m);
  }
  return rows;
}

/** Daily closing stock of a SKU for the last `days` days (oldest first), with the quantities in and out each day. */
export function skuStockSeries(
  data: Pick<ConstructionData, 'stockMovements' | 'skus'>,
  skuId: string,
  days = 30,
  today: ISODate = todayISO(),
): { date: ISODate; balance: number; qtyIn: number; qtyOut: number }[] {
  const from = addDays(today, -(days - 1));
  const perDay = new Map<ISODate, { balance: number; qtyIn: number; qtyOut: number }>();
  let opening = 0;
  for (const m of data.stockMovements) {
    if (m.skuId !== skuId) continue;
    if (m.date < from) {
      opening = m.balanceAfter;
      continue;
    }
    const day = perDay.get(m.date) ?? { balance: 0, qtyIn: 0, qtyOut: 0 };
    day.balance = m.balanceAfter;
    if (m.qty >= 0) day.qtyIn += m.qty;
    else day.qtyOut += -m.qty;
    perDay.set(m.date, day);
  }
  const series: { date: ISODate; balance: number; qtyIn: number; qtyOut: number }[] = [];
  let balance = opening;
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const day = perDay.get(date);
    if (day) balance = day.balance;
    series.push({ date, balance, qtyIn: day?.qtyIn ?? 0, qtyOut: day?.qtyOut ?? 0 });
  }
  return series;
}

/* -------------------------------------------------------------------------- */
/*  Sales                                                                     */
/* -------------------------------------------------------------------------- */

export interface DailySales {
  date: ISODate;
  /** Counter sales, net of VAT. */
  counter: Baisa;
  /** Order (wholesale) invoices, net of VAT. */
  wholesale: Baisa;
  total: Baisa;
  vat: Baisa;
  counterCount: number;
  wholesaleCount: number;
}

const invoiceNet = (invoice: SalesInvoice): Baisa => invoice.totals.taxable + invoice.totals.exempt;

/** Counter vs wholesale sales per day for the last `days` days including today (oldest first). Void invoices are excluded. */
export function dailySales(data: Pick<ConstructionData, 'invoices'>, days = 14, today: ISODate = todayISO()): DailySales[] {
  const from = addDays(today, -(days - 1));
  const rows = new Map<ISODate, DailySales>();
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    rows.set(date, { date, counter: 0, wholesale: 0, total: 0, vat: 0, counterCount: 0, wholesaleCount: 0 });
  }
  for (const invoice of data.invoices) {
    if (invoice.status === 'void') continue;
    const row = rows.get(invoice.date);
    if (!row) continue;
    const net = invoiceNet(invoice);
    if (invoice.kind === 'counter') {
      row.counter += net;
      row.counterCount += 1;
    } else {
      row.wholesale += net;
      row.wholesaleCount += 1;
    }
    row.total += net;
    row.vat += invoice.totals.vat;
  }
  return [...rows.values()];
}

export interface TodaySales extends DailySales {
  /** Average daily sales (net) over the 14 days before today. */
  average14: Baisa;
  /** Today vs that average, in %. 0 when there is no history. */
  deltaPct: number;
}

/** Today's counter and wholesale sales, with the change against the previous 14-day daily average. */
export function todaySales(data: Pick<ConstructionData, 'invoices'>, today: ISODate = todayISO()): TodaySales {
  const series = dailySales(data, 15, today);
  const current = series[series.length - 1]!;
  const previous = series.slice(0, -1);
  const average14 = roundBaisa(previous.reduce((s, d) => s + d.total, 0) / previous.length);
  return { ...current, average14, deltaPct: average14 ? pct(current.total - average14, average14) : 0 };
}

export interface SalesSoFar extends TodaySales {
  /** Oman time of day the comparison is made at, `HH:MM`. */
  asOf: string;
  /** Average net sales of the previous 14 days up to the same time of day. */
  averageSoFar14: Baisa;
  /** Today so far against that like-for-like average, in %. 0 without history. */
  deltaSoFarPct: number;
}

/** Minutes past midnight, Oman time (UTC+4 all year), of an instant. */
const omanMinuteOfDay = (instant: string): number => Math.floor(((Date.parse(instant) + 4 * 3_600_000) % 86_400_000) / 60_000);

/**
 * Today's sales so far compared like for like: with the average of the previous 14 days UP TO THE SAME TIME OF
 * DAY (by the time each invoice was issued), so a morning is not measured against whole days.
 */
export function salesSoFarToday(data: Pick<ConstructionData, 'invoices'>, now: string = new Date().toISOString()): SalesSoFar {
  const today = new Date(Date.parse(now) + 4 * 3_600_000).toISOString().slice(0, 10) as ISODate;
  const base = todaySales(data, today);
  const cutoff = omanMinuteOfDay(now);
  const from = addDays(today, -14);
  let earlier = 0;
  for (const invoice of data.invoices) {
    if (invoice.status === 'void' || invoice.date < from || invoice.date >= today) continue;
    if (omanMinuteOfDay(invoice.issuedAt) <= cutoff) earlier += invoiceNet(invoice);
  }
  const averageSoFar14 = roundBaisa(earlier / 14);
  const hh = String(Math.floor(cutoff / 60)).padStart(2, '0');
  const mm = String(cutoff % 60).padStart(2, '0');
  return {
    ...base,
    asOf: `${hh}:${mm}`,
    averageSoFar14,
    deltaSoFarPct: averageSoFar14 ? pct(base.total - averageSoFar14, averageSoFar14) : 0,
  };
}

export interface OrderLineFulfilment {
  line: SalesOrderLine;
  /** Still to deliver / to invoice, in the line's unit. */
  toDeliver: number;
  toInvoice: number;
  deliveredPct: number;
  /** Stock on hand of the SKU, expressed in the line's unit (when `data` is given). */
  onHand?: number;
  /** How much of `toDeliver` the stock on hand covers (when `data` is given). */
  deliverable?: number;
}

export interface OrderFulfilment {
  lines: OrderLineFulfilment[];
  /** Share of the ordered quantity delivered / invoiced, weighted by line value. */
  deliveredPct: number;
  invoicedPct: number;
  /** Values include VAT. */
  toDeliverValue: Baisa;
  toInvoiceValue: Baisa;
  /** Delivered but not yet invoiced. */
  deliveredUninvoicedValue: Baisa;
  /** Every outstanding line can be delivered in full from stock (when `data` is given). */
  fullyDeliverable?: boolean;
}

/** Ordered / delivered / invoiced position of a sales order, line by line. Pass `data` to add stock availability. */
export function orderFulfilment(order: SalesOrder, data?: Pick<ConstructionData, 'skus'>): OrderFulfilment {
  const skus = data ? byId(data.skus) : undefined;
  let value = 0;
  let delivered = 0;
  let invoiced = 0;
  let fullyDeliverable = true;
  const lines = order.lines.map((line): OrderLineFulfilment => {
    const toDeliver = Math.max(0, line.qty - line.deliveredQty);
    const toInvoice = Math.max(0, line.deliveredQty - line.invoicedQty);
    value += line.amount;
    delivered += line.amount * (line.qty ? line.deliveredQty / line.qty : 0);
    invoiced += line.amount * (line.qty ? line.invoicedQty / line.qty : 0);
    const row: OrderLineFulfilment = { line, toDeliver, toInvoice, deliveredPct: pct(line.deliveredQty, line.qty) };
    const sku = skus?.get(line.skuId);
    if (sku) {
      row.onHand = Math.floor((sku.stockQty / line.factor) * 10000) / 10000;
      row.deliverable = Math.min(toDeliver, row.onHand);
      if (row.deliverable + 1e-6 < toDeliver) fullyDeliverable = false;
    }
    return row;
  });
  return {
    lines,
    deliveredPct: pct(delivered, value),
    invoicedPct: pct(invoiced, value),
    toDeliverValue: orderUndeliveredValue(order),
    toInvoiceValue: orderDeliveredUninvoicedValue(order),
    deliveredUninvoicedValue: orderDeliveredUninvoicedValue(order),
    ...(skus ? { fullyDeliverable } : {}),
  };
}

export interface PendingLpo {
  order: SalesOrder;
  customer?: Customer;
  /** `awaiting_delivery` while goods are still to be dispatched, else `awaiting_invoice`. */
  stage: 'awaiting_delivery' | 'awaiting_invoice';
  /** Value (incl. VAT) still to deliver. */
  toDeliverValue: Baisa;
  /** Value (incl. VAT) delivered but not invoiced. */
  toInvoiceValue: Baisa;
}

/** Customer LPOs / sales orders still awaiting delivery or invoicing, oldest first. */
export function pendingCustomerLpos(data: Pick<ConstructionData, 'salesOrders' | 'customers'>): PendingLpo[] {
  const customers = byId(data.customers);
  const rows: PendingLpo[] = [];
  for (const order of data.salesOrders) {
    if (order.status === 'cancelled' || order.status === 'closed') continue;
    const toDeliverValue = orderUndeliveredValue(order);
    const toInvoiceValue = orderDeliveredUninvoicedValue(order);
    if (toDeliverValue <= 0 && toInvoiceValue <= 0) continue;
    const customer = customers.get(order.customerId);
    rows.push({
      order,
      ...(customer ? { customer } : {}),
      stage: toDeliverValue > 0 ? 'awaiting_delivery' : 'awaiting_invoice',
      toDeliverValue,
      toInvoiceValue,
    });
  }
  return rows.sort((a, b) => a.order.date.localeCompare(b.order.date));
}

/* -------------------------------------------------------------------------- */
/*  Customers & receivables                                                   */
/* -------------------------------------------------------------------------- */

/** Unpaid balance of a customer's invoices (incl. VAT). */
export function customerBalance(data: Pick<ConstructionData, 'invoices'>, customerId: string): Baisa {
  let balance = 0;
  for (const invoice of data.invoices) if (invoice.customerId === customerId) balance += invoiceBalance(invoice);
  return balance;
}

export interface CreditStatus {
  /** Credit limit (0 for cash customers). */
  limit: Baisa;
  receivables: Baisa;
  openOrders: Baisa;
  /** `receivables + openOrders`. */
  used: Baisa;
  /** `limit − used`, never negative. */
  available: Baisa;
  usagePct: number;
  /** The account is already over its limit. */
  overLimit: boolean;
  /** The order being considered (incl. VAT). */
  orderTotal: Baisa;
  /** `used + orderTotal`. */
  wouldBe: Baisa;
  /** The order would be refused with `credit_limit_exceeded` (credit customers only). */
  wouldExceed: boolean;
  /** By how much the order would take the account over its limit. */
  exceededBy: Baisa;
}

/**
 * Credit position of a customer and whether an order of `orderTotal` (incl. VAT) would breach the limit —
 * the same test `createSalesOrder` / `acceptQuotation` apply.
 */
export function customerCreditStatus(
  data: Pick<ConstructionData, 'customers' | 'invoices' | 'salesOrders'>,
  customerId: string,
  orderTotal: Baisa = 0,
): CreditStatus {
  const customer = data.customers.find((c) => c.id === customerId);
  const exposure = creditExposure(data, customerId);
  const limit = customer?.type === 'credit' ? customer.creditLimit : 0;
  const wouldBe = exposure.used + orderTotal;
  const credit = customer?.type === 'credit';
  return {
    limit,
    receivables: exposure.receivables,
    openOrders: exposure.openOrders,
    used: exposure.used,
    available: Math.max(0, limit - exposure.used),
    usagePct: limit ? pct(exposure.used, limit) : 0,
    overLimit: !!credit && exposure.used > limit,
    orderTotal,
    wouldBe,
    wouldExceed: !!credit && wouldBe > limit,
    exceededBy: credit ? Math.max(0, wouldBe - limit) : 0,
  };
}

export interface AgingBuckets {
  /** Not yet due. */
  current: Baisa;
  /** 1–30 days overdue. */
  d1_30: Baisa;
  d31_60: Baisa;
  d61_90: Baisa;
  /** More than 90 days overdue. */
  d90plus: Baisa;
  total: Baisa;
  /** Everything past its due date. */
  overdue: Baisa;
}

const emptyAging = (): AgingBuckets => ({ current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0, total: 0, overdue: 0 });

function addToAging(buckets: AgingBuckets, balance: Baisa, dueDate: ISODate, today: ISODate): void {
  const late = daysBetween(dueDate, today);
  if (late <= 0) buckets.current += balance;
  else {
    if (late <= 30) buckets.d1_30 += balance;
    else if (late <= 60) buckets.d31_60 += balance;
    else if (late <= 90) buckets.d61_90 += balance;
    else buckets.d90plus += balance;
    buckets.overdue += balance;
  }
  buckets.total += balance;
}

export interface ReceivablesAging {
  /** Customers with an open balance, largest first. */
  rows: (AgingBuckets & { customer: Customer; invoices: SalesInvoice[]; oldestDueDate: ISODate })[];
  totals: AgingBuckets;
}

/** Open customer invoices aged by days past due: current, 1–30, 31–60, 61–90, 90+. */
export function receivablesAging(
  data: Pick<ConstructionData, 'invoices' | 'customers'>,
  today: ISODate = todayISO(),
): ReceivablesAging {
  const customers = byId(data.customers);
  const rows = new Map<string, ReceivablesAging['rows'][number]>();
  const totals = emptyAging();
  for (const invoice of data.invoices) {
    const balance = invoiceBalance(invoice);
    if (balance <= 0) continue;
    const customer = customers.get(invoice.customerId);
    if (!customer) continue;
    const row = rows.get(customer.id) ?? { ...emptyAging(), customer, invoices: [], oldestDueDate: invoice.dueDate };
    addToAging(row, balance, invoice.dueDate, today);
    addToAging(totals, balance, invoice.dueDate, today);
    row.invoices.push(invoice);
    if (invoice.dueDate < row.oldestDueDate) row.oldestDueDate = invoice.dueDate;
    rows.set(customer.id, row);
  }
  return { rows: [...rows.values()].sort((a, b) => b.total - a.total), totals };
}

export interface StatementLine {
  date: ISODate;
  /** Invoice number (and payment reference for receipts). */
  ref: string;
  kind: 'invoice' | 'payment';
  invoiceId: string;
  /** Invoice total (incl. VAT). */
  debit: Baisa;
  /** Amount received. */
  credit: Baisa;
  /** Running balance after this line. */
  balance: Baisa;
}

export interface CustomerAccount {
  customer: Customer;
  credit: CreditStatus;
  /** Non-void invoices, newest first. */
  invoices: SalesInvoice[];
  /** Orders still open (not cancelled / closed). */
  openOrders: SalesOrder[];
  /** Amount past due. */
  overdue: Baisa;
  lastPurchaseDate?: ISODate;
  /** Total invoiced (incl. VAT), excluding void invoices. */
  invoicedTotal: Baisa;
  /** Chronological statement of invoices and receipts with a running balance. */
  statement: StatementLine[];
}

/** Everything the customer file shows: credit position, invoices, open orders and a running statement. */
export function customerAccount(
  data: Pick<ConstructionData, 'customers' | 'invoices' | 'salesOrders'>,
  customerId: string,
  today: ISODate = todayISO(),
): CustomerAccount | undefined {
  const customer = data.customers.find((c) => c.id === customerId);
  if (!customer) return undefined;
  const invoices = data.invoices.filter((i) => i.customerId === customerId && i.status !== 'void');
  const events: Omit<StatementLine, 'balance'>[] = [];
  let overdue = 0;
  let invoicedTotal = 0;
  let lastPurchaseDate: ISODate | undefined;
  for (const invoice of invoices) {
    invoicedTotal += invoice.totals.total;
    if (!lastPurchaseDate || invoice.date > lastPurchaseDate) lastPurchaseDate = invoice.date;
    if (invoice.dueDate < today) overdue += invoiceBalance(invoice);
    events.push({ date: invoice.date, ref: invoice.number, kind: 'invoice', invoiceId: invoice.id, debit: invoice.totals.total, credit: 0 });
    for (const payment of invoice.payments) {
      events.push({
        date: payment.date,
        ref: payment.reference ? `${invoice.number} / ${payment.reference}` : invoice.number,
        kind: 'payment',
        invoiceId: invoice.id,
        debit: 0,
        credit: payment.amount,
      });
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'invoice' ? -1 : 1));
  let balance = 0;
  const statement = events.map((event) => {
    balance += event.debit - event.credit;
    return { ...event, balance };
  });
  return {
    customer,
    credit: customerCreditStatus(data, customerId),
    invoices: [...invoices].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)),
    openOrders: data.salesOrders.filter((o) => o.customerId === customerId && o.status !== 'cancelled' && o.status !== 'closed'),
    overdue,
    ...(lastPurchaseDate ? { lastPurchaseDate } : {}),
    invoicedTotal,
    statement,
  };
}

export interface CustomerRow {
  customer: Customer;
  credit: CreditStatus;
  /** Unpaid invoice balance (incl. VAT). */
  outstanding: Baisa;
  /** Part of it past due. */
  overdue: Baisa;
  lastPurchaseDate?: ISODate;
  openOrders: number;
}

/** One row per customer for the customers register: credit position, outstanding, overdue and last purchase. */
export function customerRows(
  data: Pick<ConstructionData, 'customers' | 'invoices' | 'salesOrders'>,
  today: ISODate = todayISO(),
): CustomerRow[] {
  const stats = new Map<string, { receivables: Baisa; overdue: Baisa; openOrderValue: Baisa; openOrders: number; last?: ISODate }>();
  const of = (customerId: string) => {
    let entry = stats.get(customerId);
    if (!entry) {
      entry = { receivables: 0, overdue: 0, openOrderValue: 0, openOrders: 0 };
      stats.set(customerId, entry);
    }
    return entry;
  };
  for (const invoice of data.invoices) {
    if (invoice.status === 'void') continue;
    const entry = of(invoice.customerId);
    const balance = invoiceBalance(invoice);
    entry.receivables += balance;
    if (invoice.dueDate < today) entry.overdue += balance;
    if (!entry.last || invoice.date > entry.last) entry.last = invoice.date;
  }
  for (const order of data.salesOrders) {
    if (order.status === 'cancelled' || order.status === 'closed') continue;
    const entry = of(order.customerId);
    entry.openOrders += 1;
    entry.openOrderValue += orderUninvoicedValue(order);
  }
  return data.customers.map((customer) => {
    const entry = stats.get(customer.id);
    const credit = customer.type === 'credit';
    const limit = credit ? customer.creditLimit : 0;
    const used = (entry?.receivables ?? 0) + (entry?.openOrderValue ?? 0);
    return {
      customer,
      credit: {
        limit,
        receivables: entry?.receivables ?? 0,
        openOrders: entry?.openOrderValue ?? 0,
        used,
        available: Math.max(0, limit - used),
        usagePct: limit ? pct(used, limit) : 0,
        overLimit: credit && used > limit,
        orderTotal: 0,
        wouldBe: used,
        wouldExceed: credit && used > limit,
        exceededBy: credit ? Math.max(0, used - limit) : 0,
      },
      outstanding: entry?.receivables ?? 0,
      overdue: entry?.overdue ?? 0,
      ...(entry?.last ? { lastPurchaseDate: entry.last } : {}),
      openOrders: entry?.openOrders ?? 0,
    };
  });
}

/** The documents hanging off a sales order: the quotation it came from, its challans and its invoices (oldest first). */
export function orderDocuments(
  data: Pick<ConstructionData, 'quotations' | 'challans' | 'invoices'>,
  order: Pick<SalesOrder, 'id' | 'quotationId'>,
): { quotation?: Quotation; challans: DeliveryChallan[]; invoices: SalesInvoice[] } {
  const quotation = order.quotationId ? data.quotations.find((q) => q.id === order.quotationId) : undefined;
  return {
    ...(quotation ? { quotation } : {}),
    challans: data.challans.filter((c) => c.salesOrderId === order.id),
    invoices: data.invoices.filter((i) => i.salesOrderId === order.id),
  };
}

/* -------------------------------------------------------------------------- */
/*  Procurement & payables                                                    */
/* -------------------------------------------------------------------------- */

export interface PendingPurchaseOrder {
  order: PurchaseOrder;
  supplier?: Supplier;
  stage: 'awaiting_approval' | 'awaiting_receipt';
  /** Net value still to be received. */
  outstandingValue: Baisa;
  /** Share of the ordered value already received, in %. */
  receivedPct: number;
  /** Days past the expected date (0 when not late). */
  daysLate: number;
}

/** Net value received so far and its share of the order. */
export function purchaseOrderReceipt(order: PurchaseOrder): { receivedValue: Baisa; outstandingValue: Baisa; receivedPct: number } {
  let receivedValue = 0;
  for (const line of order.lines) receivedValue += roundBaisa(line.unitCost * line.receivedQty);
  const open = order.status !== 'cancelled' && order.status !== 'received';
  return {
    receivedValue,
    outstandingValue: open ? Math.max(0, order.subtotal - receivedValue) : 0,
    receivedPct: pct(receivedValue, order.subtotal),
  };
}

/** Purchase orders awaiting the manager's approval or awaiting (the rest of) their goods, oldest first. */
export function pendingPurchaseOrders(
  data: Pick<ConstructionData, 'purchaseOrders' | 'suppliers'>,
  today: ISODate = todayISO(),
): PendingPurchaseOrder[] {
  const suppliers = byId(data.suppliers);
  const rows: PendingPurchaseOrder[] = [];
  for (const order of data.purchaseOrders) {
    const awaitingApproval = order.status === 'pending_approval';
    if (!awaitingApproval && order.status !== 'approved' && order.status !== 'partially_received') continue;
    const receipt = purchaseOrderReceipt(order);
    const supplier = suppliers.get(order.supplierId);
    rows.push({
      order,
      ...(supplier ? { supplier } : {}),
      stage: awaitingApproval ? 'awaiting_approval' : 'awaiting_receipt',
      outstandingValue: receipt.outstandingValue,
      receivedPct: receipt.receivedPct,
      daysLate: awaitingApproval ? 0 : Math.max(0, daysBetween(order.expectedDate, today)),
    });
  }
  return rows.sort((a, b) => a.order.date.localeCompare(b.order.date));
}

/** Unpaid balance of a supplier's bills (incl. VAT). */
export function supplierBalance(data: Pick<ConstructionData, 'supplierBills'>, supplierId: string): Baisa {
  let balance = 0;
  for (const bill of data.supplierBills) if (bill.supplierId === supplierId) balance += bill.total - bill.paidAmount;
  return balance;
}

export interface SupplierRow {
  supplier: Supplier;
  /** Unpaid bill balance (incl. VAT). */
  payable: Baisa;
  /** Part of it past due. */
  overdue: Baisa;
  /** Purchase orders not yet fully received or cancelled (draft, pending approval, approved, partially received). */
  openOrders: number;
  /** SKUs on the supplier's price list. */
  pricedSkus: number;
  lastOrderDate?: ISODate;
}

/** One row per supplier for the supplier register: payable balance, overdue, open orders and price-list size. */
export function supplierRows(
  data: Pick<ConstructionData, 'suppliers' | 'supplierBills' | 'purchaseOrders' | 'supplierPrices'>,
  today: ISODate = todayISO(),
): SupplierRow[] {
  const rows = new Map<string, SupplierRow>(
    data.suppliers.map((supplier) => [supplier.id, { supplier, payable: 0, overdue: 0, openOrders: 0, pricedSkus: 0 }]),
  );
  for (const bill of data.supplierBills) {
    const row = rows.get(bill.supplierId);
    if (!row) continue;
    const balance = bill.total - bill.paidAmount;
    row.payable += balance;
    if (bill.dueDate < today) row.overdue += balance;
  }
  for (const order of data.purchaseOrders) {
    const row = rows.get(order.supplierId);
    if (!row) continue;
    if (order.status !== 'cancelled' && order.status !== 'received') row.openOrders += 1;
    if (!row.lastOrderDate || order.date > row.lastOrderDate) row.lastOrderDate = order.date;
  }
  for (const price of data.supplierPrices) {
    const row = rows.get(price.supplierId);
    if (row) row.pricedSkus += 1;
  }
  return [...rows.values()];
}

export interface PayablesAging {
  /** Suppliers with an open balance, largest first. */
  rows: (AgingBuckets & { supplier: Supplier; bills: SupplierBill[]; oldestDueDate: ISODate })[];
  totals: AgingBuckets;
}

/** Open supplier bills aged by days past due: current, 1–30, 31–60, 61–90, 90+. */
export function payablesAging(
  data: Pick<ConstructionData, 'supplierBills' | 'suppliers'>,
  today: ISODate = todayISO(),
): PayablesAging {
  const suppliers = byId(data.suppliers);
  const rows = new Map<string, PayablesAging['rows'][number]>();
  const totals = emptyAging();
  for (const bill of data.supplierBills) {
    const balance = bill.total - bill.paidAmount;
    if (balance <= 0) continue;
    const supplier = suppliers.get(bill.supplierId);
    if (!supplier) continue;
    const row = rows.get(supplier.id) ?? { ...emptyAging(), supplier, bills: [], oldestDueDate: bill.dueDate };
    addToAging(row, balance, bill.dueDate, today);
    addToAging(totals, balance, bill.dueDate, today);
    row.bills.push(bill);
    if (bill.dueDate < row.oldestDueDate) row.oldestDueDate = bill.dueDate;
    rows.set(supplier.id, row);
  }
  return { rows: [...rows.values()].sort((a, b) => b.total - a.total), totals };
}

/* -------------------------------------------------------------------------- */
/*  Projects                                                                  */
/* -------------------------------------------------------------------------- */

type CostTotals = Record<CostType, Baisa> & { total: Baisa };
const zeroCosts = (): CostTotals => ({ material: 0, labor: 0, equipment: 0, subcontract: 0, other: 0, total: 0 });

function projectOf(data: Pick<ConstructionData, 'projects'>, project: string | Project): Project | undefined {
  return typeof project === 'string' ? data.projects.find((p) => p.id === project) : project;
}

/** Physical progress of a project: Σ(BOQ amount × progress %) ÷ Σ BOQ amount, in %. */
export function weightedProgress(data: Pick<ConstructionData, 'boqItems'>, projectId: string): number {
  let amount = 0;
  let done = 0;
  for (const item of data.boqItems) {
    if (item.projectId !== projectId) continue;
    amount += item.amount;
    done += item.amount * item.progressPct;
  }
  return amount ? done / amount : 0;
}

export type BudgetAlertKind = 'over_budget' | 'ahead_of_progress';

/** Cost used % may run this many points ahead of progress % before an alert is raised. */
export const AHEAD_OF_PROGRESS_POINTS = 10;

function alertKind(budget: Baisa, actual: Baisa, usedPct: number, progressPct: number): BudgetAlertKind | null {
  if (actual > budget) return 'over_budget';
  if (budget > 0 && usedPct - progressPct > AHEAD_OF_PROGRESS_POINTS) return 'ahead_of_progress';
  return null;
}

export interface BoqBudgetRow {
  item: BoqItem;
  /** Contract value of the work done (`amount × progress %`). */
  workDone: Baisa;
  budget: CostBudget;
  budgetTotal: Baisa;
  /** `amount − budgetTotal`. */
  plannedMargin: Baisa;
  actual: CostTotals;
  /** `budgetTotal − actual.total` (negative = over budget). */
  variance: Baisa;
  /** Actual cost as % of the budget. */
  usedPct: number;
  progressPct: number;
  /** `usedPct − progressPct`. */
  aheadPts: number;
  alert: BudgetAlertKind | null;
}

export interface BoqBudgetVsActual {
  rows: BoqBudgetRow[];
  /** Costs booked to the project without a BOQ item (e.g. the site foreman). */
  unallocated: CostTotals;
  totals: {
    amount: Baisa;
    workDone: Baisa;
    budget: CostBudget & { total: Baisa };
    actual: CostTotals;
    variance: Baisa;
    usedPct: number;
    progressPct: number;
  };
}

/** Budget vs actual per BOQ item — budget, actual by cost type, variance, cost-used % vs progress % and alert flags. */
export function boqBudgetVsActual(data: Pick<ConstructionData, 'boqItems' | 'projectCosts'>, projectId: string): BoqBudgetVsActual {
  const actualByItem = new Map<string, CostTotals>();
  const unallocated = zeroCosts();
  const actualTotal = zeroCosts();
  for (const cost of data.projectCosts) {
    if (cost.projectId !== projectId) continue;
    let bucket = unallocated;
    if (cost.boqItemId) {
      bucket = actualByItem.get(cost.boqItemId) ?? zeroCosts();
      actualByItem.set(cost.boqItemId, bucket);
    }
    bucket[cost.type] += cost.amount;
    bucket.total += cost.amount;
    actualTotal[cost.type] += cost.amount;
    actualTotal.total += cost.amount;
  }
  const budget = { material: 0, labor: 0, equipment: 0, subcontract: 0, total: 0 };
  let amount = 0;
  let workDone = 0;
  const rows: BoqBudgetRow[] = [];
  for (const item of data.boqItems) {
    if (item.projectId !== projectId) continue;
    const itemBudget = budgetTotal(item.budget);
    const actual = actualByItem.get(item.id) ?? zeroCosts();
    const usedPct = pct(actual.total, itemBudget);
    const done = roundBaisa((item.amount * item.progressPct) / 100);
    rows.push({
      item,
      workDone: done,
      budget: item.budget,
      budgetTotal: itemBudget,
      plannedMargin: item.amount - itemBudget,
      actual,
      variance: itemBudget - actual.total,
      usedPct,
      progressPct: item.progressPct,
      aheadPts: usedPct - item.progressPct,
      alert: alertKind(itemBudget, actual.total, usedPct, item.progressPct),
    });
    amount += item.amount;
    workDone += done;
    for (const type of ['material', 'labor', 'equipment', 'subcontract'] as const) budget[type] += item.budget[type];
    budget.total += itemBudget;
  }
  rows.sort((a, b) => a.item.sort - b.item.sort);
  return {
    rows,
    unallocated,
    totals: {
      amount,
      workDone,
      budget,
      actual: actualTotal,
      variance: budget.total - actualTotal.total,
      usedPct: pct(actualTotal.total, budget.total),
      progressPct: pct(workDone, amount),
    },
  };
}

export interface ProjectSummary {
  project: Project;
  /** Original contract value. */
  contractValue: Baisa;
  /** Net value of approved variation orders. */
  approvedVariations: Baisa;
  /** `contractValue + approvedVariations`. */
  revisedContractValue: Baisa;
  /** Variations proposed and awaiting a decision (net). */
  pendingVariations: Baisa;
  /** Σ BOQ amounts (may differ from the contract value while the bill is being built). */
  boqTotal: Baisa;
  /** Weighted physical progress, %. */
  progressPct: number;
  /** Contract value of work done to date incl. approved variations. */
  workDone: Baisa;
  budget: CostBudget & { total: Baisa };
  actual: CostTotals;
  /** Budget − actual per cost type (`other` has no budget). */
  variance: CostTotals;
  /** Actual cost as % of the total budget. */
  costUsedPct: number;
  /** Cost of machines still on site, accrued to today and not yet posted. */
  accruedEquipment: Baisa;
  /** Σ gross of certified certificates (value of work certified, net of VAT). */
  certifiedToDate: Baisa;
  /** Work done but not yet certified. */
  uncertifiedWork: Baisa;
  /** Σ total receivable of certified certificates (net of deductions, incl. VAT). */
  invoicedToDate: Baisa;
  /** Client payments received against certificates. */
  receivedToDate: Baisa;
  /** `invoicedToDate − receivedToDate`. */
  outstanding: Baisa;
  retentionHeld: Baisa;
  retentionReleased: Baisa;
  /** `retentionHeld − retentionReleased`. */
  retentionBalance: Baisa;
  advanceReceived: Baisa;
  advanceRecovered: Baisa;
  /** `advanceReceived − advanceRecovered`. */
  advanceOutstanding: Baisa;
  /** Days until the handover date (negative = overdue). */
  daysToHandover: number;
  /** Open budget alerts on the project's items (and one for the project when its total cost runs ahead). */
  alertCount: number;
  ipcCount: number;
}

/** The financial and progress position of a project — everything the project card and overview tab show. */
export function projectSummary(
  data: Pick<
    ConstructionData,
    'projects' | 'boqItems' | 'projectCosts' | 'variations' | 'ipcs' | 'retentionReleases' | 'equipmentAllocations'
  >,
  project: string | Project,
  today: ISODate = todayISO(),
): ProjectSummary | undefined {
  const p = projectOf(data, project);
  if (!p) return undefined;
  const bva = boqBudgetVsActual(data, p.id);
  const approvedVariations = approvedVariationsValue(data, p.id);
  let pendingVariations = 0;
  let variationWorkDone = 0;
  for (const vo of data.variations) {
    if (vo.projectId !== p.id) continue;
    if (vo.status === 'proposed') pendingVariations += vo.amount;
    if (vo.status === 'approved') variationWorkDone += roundBaisa((vo.amount * vo.completionPct) / 100);
  }
  let certifiedToDate = 0;
  let invoicedToDate = 0;
  let receivedToDate = 0;
  let advanceRecovered = 0;
  let ipcCount = 0;
  for (const ipc of data.ipcs) {
    if (ipc.projectId !== p.id) continue;
    ipcCount += 1;
    if (!isCertified(ipc)) continue;
    certifiedToDate += ipc.thisGross;
    invoicedToDate += ipc.totalReceivable;
    receivedToDate += ipc.paidAmount;
    advanceRecovered += ipc.advanceRecovery;
  }
  let accruedEquipment = 0;
  for (const allocation of data.equipmentAllocations) {
    if (allocation.projectId === p.id && allocation.status === 'active') accruedEquipment += allocationCostToDate(allocation, today);
  }
  const retention = retentionPosition(data, p.id);
  const workDone = bva.totals.workDone + variationWorkDone;
  const variance = zeroCosts();
  for (const type of ['material', 'labor', 'equipment', 'subcontract'] as const) variance[type] = bva.totals.budget[type] - bva.totals.actual[type];
  variance.other = -bva.totals.actual.other;
  variance.total = bva.totals.budget.total - bva.totals.actual.total;
  const projectAlert = alertKind(bva.totals.budget.total, bva.totals.actual.total, bva.totals.usedPct, bva.totals.progressPct);
  return {
    project: p,
    contractValue: p.contractValue,
    approvedVariations,
    revisedContractValue: p.contractValue + approvedVariations,
    pendingVariations,
    boqTotal: bva.totals.amount,
    progressPct: bva.totals.progressPct,
    workDone,
    budget: bva.totals.budget,
    actual: bva.totals.actual,
    variance,
    costUsedPct: bva.totals.usedPct,
    accruedEquipment,
    certifiedToDate,
    uncertifiedWork: workDone - certifiedToDate,
    invoicedToDate,
    receivedToDate,
    outstanding: invoicedToDate - receivedToDate,
    retentionHeld: retention.held,
    retentionReleased: retention.released,
    retentionBalance: retention.balance,
    advanceReceived: p.advanceReceived,
    advanceRecovered,
    advanceOutstanding: Math.max(0, p.advanceReceived - advanceRecovered),
    daysToHandover: daysBetween(today, p.handoverDate),
    alertCount: bva.rows.filter((r) => r.alert).length + (projectAlert ? 1 : 0),
    ipcCount,
  };
}

export interface BudgetAlert {
  level: 'item' | 'project';
  kind: BudgetAlertKind;
  project: Project;
  /** Present for item-level alerts. */
  item?: BoqItem;
  budget: Baisa;
  actual: Baisa;
  /** `budget − actual` (negative = over budget). */
  variance: Baisa;
  usedPct: number;
  progressPct: number;
}

/**
 * Budget-vs-actual alerts across projects that are not closed: BOQ items and whole projects whose actual cost
 * exceeds the budget (`over_budget`) or whose cost-used % runs more than 10 points ahead of progress %
 * (`ahead_of_progress`). Over-budget first, then by the size of the overrun.
 */
export function budgetAlerts(data: Pick<ConstructionData, 'projects' | 'boqItems' | 'projectCosts'>): BudgetAlert[] {
  const alerts: BudgetAlert[] = [];
  for (const project of data.projects) {
    if (project.status === 'closed' || project.status === 'planning') continue;
    const bva = boqBudgetVsActual(data, project.id);
    const projectKind = alertKind(bva.totals.budget.total, bva.totals.actual.total, bva.totals.usedPct, bva.totals.progressPct);
    if (projectKind) {
      alerts.push({
        level: 'project',
        kind: projectKind,
        project,
        budget: bva.totals.budget.total,
        actual: bva.totals.actual.total,
        variance: bva.totals.variance,
        usedPct: bva.totals.usedPct,
        progressPct: bva.totals.progressPct,
      });
    }
    for (const row of bva.rows) {
      if (!row.alert) continue;
      alerts.push({
        level: 'item',
        kind: row.alert,
        project,
        item: row.item,
        budget: row.budgetTotal,
        actual: row.actual.total,
        variance: row.variance,
        usedPct: row.usedPct,
        progressPct: row.progressPct,
      });
    }
  }
  const rank = (a: BudgetAlert) => (a.kind === 'over_budget' ? 0 : 1);
  return alerts.sort((a, b) => rank(a) - rank(b) || a.variance - b.variance || b.usedPct - b.progressPct - (a.usedPct - a.progressPct));
}

export interface ProjectCostBreakdown {
  /** Budget, actual and variance per cost type (`other` has no budget). */
  byType: { type: CostType; budget: Baisa; actual: Baisa; variance: Baisa }[];
  /** Actual cost by where it came from. */
  bySource: { source: CostSource; amount: Baisa; count: number }[];
  /** Actual cost per month (`YYYY-MM`, oldest first). */
  byMonth: (CostTotals & { month: string })[];
  budget: Baisa;
  actual: Baisa;
}

/** Actual job cost of a project by cost type (against budget), by source document type and by month. */
export function projectCostBreakdown(data: Pick<ConstructionData, 'boqItems' | 'projectCosts'>, projectId: string): ProjectCostBreakdown {
  const budget: Record<BudgetType, Baisa> = { material: 0, labor: 0, equipment: 0, subcontract: 0 };
  for (const item of data.boqItems) {
    if (item.projectId !== projectId) continue;
    for (const type of ['material', 'labor', 'equipment', 'subcontract'] as const) budget[type] += item.budget[type];
  }
  const actual = zeroCosts();
  const sources = new Map<CostSource, { amount: Baisa; count: number }>();
  const months = new Map<string, CostTotals & { month: string }>();
  for (const cost of data.projectCosts) {
    if (cost.projectId !== projectId) continue;
    actual[cost.type] += cost.amount;
    actual.total += cost.amount;
    const source = sources.get(cost.source) ?? { amount: 0, count: 0 };
    source.amount += cost.amount;
    source.count += 1;
    sources.set(cost.source, source);
    const key = monthKey(cost.date);
    const month = months.get(key) ?? { ...zeroCosts(), month: key };
    month[cost.type] += cost.amount;
    month.total += cost.amount;
    months.set(key, month);
  }
  const types: CostType[] = ['material', 'labor', 'equipment', 'subcontract', 'other'];
  const budgetOf = (type: CostType) => (type === 'other' ? 0 : budget[type]);
  return {
    byType: types.map((type) => ({ type, budget: budgetOf(type), actual: actual[type], variance: budgetOf(type) - actual[type] })),
    bySource: [...sources.entries()].map(([source, s]) => ({ source, ...s })).sort((a, b) => b.amount - a.amount),
    byMonth: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    budget: budget.material + budget.labor + budget.equipment + budget.subcontract,
    actual: actual.total,
  };
}

/** Job-cost ledger of a project, newest first, each row with its BOQ item (when it has one). */
export function projectCostLedger(
  data: Pick<ConstructionData, 'boqItems' | 'projectCosts'>,
  projectId: string,
  filter: { type?: CostType; source?: CostSource; boqItemId?: string } = {},
): { cost: ProjectCost; item?: BoqItem }[] {
  const items = byId(data.boqItems);
  const rows: { cost: ProjectCost; item?: BoqItem }[] = [];
  for (const cost of data.projectCosts) {
    if (cost.projectId !== projectId) continue;
    if (filter.type && cost.type !== filter.type) continue;
    if (filter.source && cost.source !== filter.source) continue;
    if (filter.boqItemId && cost.boqItemId !== filter.boqItemId) continue;
    const item = cost.boqItemId ? items.get(cost.boqItemId) : undefined;
    rows.push({ cost, ...(item ? { item } : {}) });
  }
  return rows.sort((a, b) => b.cost.date.localeCompare(a.cost.date));
}

export interface ProgressPoint {
  date: ISODate;
  /** Weighted physical progress of the project on that day, %. */
  progressPct: number;
  /** What recorded the progress: a certificate's snapshot, a daily site report, or the current BOQ figures. */
  source: 'ipc' | 'site_log' | 'today';
}

/**
 * Progress trend of a project (oldest first), rebuilt from what recorded it: the progress snapshots of its
 * certificates, the BOQ progress updates of the daily site reports, and the current figures as of today.
 */
export function progressTrend(
  data: Pick<ConstructionData, 'boqItems' | 'ipcs' | 'siteLogs'>,
  projectId: string,
  today: ISODate = todayISO(),
): ProgressPoint[] {
  const items = data.boqItems.filter((b) => b.projectId === projectId);
  const total = items.reduce((s, b) => s + b.amount, 0);
  if (!total) return [];
  const events: { date: ISODate; source: 'ipc' | 'site_log'; updates: { boqItemId: string; pct: number }[] }[] = [];
  for (const log of data.siteLogs) {
    if (log.projectId !== projectId || log.progressUpdates.length === 0) continue;
    events.push({ date: log.date, source: 'site_log', updates: log.progressUpdates.map((u) => ({ boqItemId: u.boqItemId, pct: u.progressPct })) });
  }
  for (const ipc of data.ipcs) {
    if (ipc.projectId !== projectId) continue;
    events.push({ date: ipc.periodEnd, source: 'ipc', updates: ipc.items.map((i) => ({ boqItemId: i.boqItemId, pct: i.cumulativePct })) });
  }
  // On the same day the certificate's survey has the last word.
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.source === b.source ? 0 : a.source === 'site_log' ? -1 : 1));
  const reading = new Map<string, number>();
  const weighted = () => items.reduce((s, b) => s + b.amount * (reading.get(b.id) ?? 0), 0) / total;
  const points: ProgressPoint[] = [];
  for (const event of events) {
    for (const update of event.updates) reading.set(update.boqItemId, update.pct);
    const point: ProgressPoint = { date: event.date, progressPct: weighted(), source: event.source };
    if (points.length && points[points.length - 1]!.date === event.date) points[points.length - 1] = point;
    else points.push(point);
  }
  const current: ProgressPoint = { date: today, progressPct: weightedProgress(data, projectId), source: 'today' };
  if (points.length && points[points.length - 1]!.date >= today) points[points.length - 1] = current;
  else points.push(current);
  return points;
}

/* -------------------------------------------------------------------------- */
/*  Requisitions                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Requisitions waiting for the given role to act: the manager (and the owner) sees those awaiting approval;
 * the storekeeper sees those approved and waiting to be issued (incl. partially issued). Oldest first.
 */
export function requisitionsAwaiting(data: Pick<ConstructionData, 'requisitions'>, role: Role): Requisition[] {
  const wanted: Requisition['status'][] =
    role === 'construction_manager' || role === 'super_admin'
      ? ['submitted']
      : role === 'storekeeper'
        ? ['approved', 'partially_issued']
        : [];
  return data.requisitions
    .filter((r) => wanted.includes(r.status))
    .sort((a, b) => a.neededBy.localeCompare(b.neededBy) || a.number.localeCompare(b.number));
}

export interface RequisitionEstimate {
  lines: {
    line: RequisitionLine;
    sku?: Sku;
    /** Still to issue, base units. */
    outstanding: number;
    /** Warehouse stock on hand, base units. */
    onHand: number;
    /** How much of `outstanding` the stock does not cover. */
    shortBy: number;
    /** Current average cost per base unit. */
    unitCost: Baisa;
    /** `outstanding × unitCost`. */
    estimatedCost: Baisa;
  }[];
  /** Cost of what is still to issue, at today's average cost. */
  estimatedCost: Baisa;
  /** Cost already issued to the project. */
  issuedCost: Baisa;
  /** `issuedCost + estimatedCost`. */
  totalCost: Baisa;
  /** Every outstanding line is covered by stock. */
  inStock: boolean;
  /** Material budget position of the BOQ item, when the requisition names one. */
  budget?: {
    item: BoqItem;
    materialBudget: Baisa;
    materialActual: Baisa;
    /** Budget left before this requisition's outstanding quantities. */
    remaining: Baisa;
    /** Budget left after issuing them (negative = it would overrun). */
    remainingAfter: Baisa;
  };
}

/** Estimated cost of a requisition at current average cost, stock availability per line and its budget impact. */
export function requisitionEstimate(
  data: Pick<ConstructionData, 'skus' | 'boqItems' | 'projectCosts'>,
  requisition: Requisition,
): RequisitionEstimate {
  const skus = byId(data.skus);
  let estimatedCost = 0;
  let inStock = true;
  const needed = new Map<string, number>();
  const lines = requisition.lines.map((line) => {
    const sku = skus.get(line.skuId);
    const outstanding = Math.max(0, line.qty - line.issuedQty);
    const onHand = sku?.stockQty ?? 0;
    const already = needed.get(line.skuId) ?? 0;
    needed.set(line.skuId, already + outstanding);
    const shortBy = Math.max(0, already + outstanding - onHand);
    if (shortBy > 1e-6) inStock = false;
    const unitCost = sku?.avgCost ?? 0;
    const cost = roundBaisa(outstanding * unitCost);
    estimatedCost += cost;
    return { line, ...(sku ? { sku } : {}), outstanding, onHand, shortBy, unitCost, estimatedCost: cost };
  });
  const open = requisition.status === 'submitted' || requisition.status === 'approved' || requisition.status === 'partially_issued';
  if (!open) estimatedCost = 0;
  const item = requisition.boqItemId ? data.boqItems.find((b) => b.id === requisition.boqItemId) : undefined;
  let budget: RequisitionEstimate['budget'];
  if (item) {
    let materialActual = 0;
    for (const cost of data.projectCosts) if (cost.boqItemId === item.id && cost.type === 'material') materialActual += cost.amount;
    const remaining = item.budget.material - materialActual;
    budget = { item, materialBudget: item.budget.material, materialActual, remaining, remainingAfter: remaining - estimatedCost };
  }
  return {
    lines,
    estimatedCost,
    issuedCost: requisition.issuedCost,
    totalCost: requisition.issuedCost + estimatedCost,
    inStock,
    ...(budget ? { budget } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/*  Site operations                                                           */
/* -------------------------------------------------------------------------- */

export const TRADES: readonly Trade[] = [
  'foreman',
  'mason',
  'carpenter',
  'steel_fixer',
  'labourer',
  'electrician',
  'plumber',
  'painter',
  'operator',
];

export interface ManpowerSummary {
  /** One row per logged day in the period, oldest first. */
  days: { date: ISODate; log: SiteLog; headcount: number; manDays: number; cost: Baisa; byTrade: Record<Trade, number> }[];
  /** Totals per trade over the period (trades with no attendance are omitted). */
  byTrade: { trade: Trade; headcount: number; manDays: number; cost: Baisa }[];
  logCount: number;
  totalManDays: number;
  totalCost: Baisa;
  /** Average headcount per logged day. */
  averageHeadcount: number;
}

/** Manpower attendance of a project over a period: headcount by trade per day, man-days and labour cost. */
export function siteManpowerSummary(
  data: Pick<ConstructionData, 'siteLogs'>,
  projectId: string,
  period: { from?: ISODate; to?: ISODate } = {},
): ManpowerSummary {
  const perTrade = new Map<Trade, { headcount: number; manDays: number; cost: Baisa }>();
  const days: ManpowerSummary['days'] = [];
  let totalManDays = 0;
  let totalCost = 0;
  let totalHeadcount = 0;
  for (const log of data.siteLogs) {
    if (log.projectId !== projectId) continue;
    if (period.from && log.date < period.from) continue;
    if (period.to && log.date > period.to) continue;
    const byTrade = Object.fromEntries(TRADES.map((t) => [t, 0])) as Record<Trade, number>;
    let headcount = 0;
    for (const row of log.manpower) {
      byTrade[row.trade] += row.count;
      headcount += row.count;
      const trade = perTrade.get(row.trade) ?? { headcount: 0, manDays: 0, cost: 0 };
      trade.headcount += row.count;
      trade.manDays += (row.count * row.hours) / 8;
      trade.cost += manpowerRowCost(row);
      perTrade.set(row.trade, trade);
    }
    const manDays = manDaysOf(log.manpower);
    days.push({ date: log.date, log, headcount, manDays, cost: log.laborCost, byTrade });
    totalManDays += manDays;
    totalCost += log.laborCost;
    totalHeadcount += headcount;
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  return {
    days,
    byTrade: TRADES.filter((t) => perTrade.has(t)).map((trade) => {
      const t = perTrade.get(trade)!;
      return { trade, headcount: t.headcount, manDays: Math.round(t.manDays * 100) / 100, cost: t.cost };
    }),
    logCount: days.length,
    totalManDays: Math.round(totalManDays * 100) / 100,
    totalCost,
    averageHeadcount: days.length ? Math.round((totalHeadcount / days.length) * 10) / 10 : 0,
  };
}

export interface AllocationRow {
  allocation: EquipmentAllocation;
  equipment?: Equipment;
  project?: Project;
  /** Days on site so far (to the release date, or to today while active). */
  days: number;
  /** Posted cost once released, otherwise the accrual to today. */
  costToDate: Baisa;
}

/** Equipment allocations (optionally of one project / one status), newest first, with days on site and cost to date. */
export function equipmentAllocationRows(
  data: Pick<ConstructionData, 'equipmentAllocations' | 'equipment' | 'projects'>,
  filter: { projectId?: string; status?: EquipmentAllocation['status'] } = {},
  today: ISODate = todayISO(),
): AllocationRow[] {
  const equipment = byId(data.equipment);
  const projects = byId(data.projects);
  const rows: AllocationRow[] = [];
  for (const allocation of data.equipmentAllocations) {
    if (filter.projectId && allocation.projectId !== filter.projectId) continue;
    if (filter.status && allocation.status !== filter.status) continue;
    const end = allocation.to ?? today;
    const eq = equipment.get(allocation.equipmentId);
    const project = projects.get(allocation.projectId);
    rows.push({
      allocation,
      ...(eq ? { equipment: eq } : {}),
      ...(project ? { project } : {}),
      days: allocation.status === 'active' || allocation.status === 'released' ? (allocation.from > end ? 0 : allocationDays(allocation.from, end)) : 0,
      costToDate: allocationCostToDate(allocation, today),
    });
  }
  return rows.sort((a, b) => b.allocation.from.localeCompare(a.allocation.from));
}

export interface EquipmentUtilisationRow {
  equipment: Equipment;
  /** Days on a site within the window. */
  daysAllocated: number;
  /** `daysAllocated ÷ window`, in %. */
  utilisationPct: number;
  /** Charge-out value of those days (`days × daily rate of each allocation`). */
  value: Baisa;
  /** The allocation it is on now, if any. */
  current?: { allocation: EquipmentAllocation; project?: Project; days: number; costToDate: Baisa };
}

/** Utilisation of every active machine over the last `days` days (default 30), busiest first. */
export function equipmentUtilisation(
  data: Pick<ConstructionData, 'equipment' | 'equipmentAllocations' | 'projects'>,
  days = 30,
  today: ISODate = todayISO(),
): EquipmentUtilisationRow[] {
  const windowStart = addDays(today, -(days - 1));
  const projects = byId(data.projects);
  const usage = new Map<string, { daysAllocated: number; value: Baisa; current?: EquipmentAllocation }>();
  for (const allocation of data.equipmentAllocations) {
    if (allocation.status !== 'active' && allocation.status !== 'released') continue;
    const from = allocation.from > windowStart ? allocation.from : windowStart;
    const end = allocation.to ?? today;
    const to = end < today ? end : today;
    const entry = usage.get(allocation.equipmentId) ?? { daysAllocated: 0, value: 0 };
    if (to >= from) {
      const overlap = allocationDays(from, to);
      entry.daysAllocated += overlap;
      entry.value += overlap * allocation.dailyRate;
    }
    if (allocation.status === 'active') entry.current = allocation;
    usage.set(allocation.equipmentId, entry);
  }
  return data.equipment
    .filter((e) => e.active)
    .map((equipment): EquipmentUtilisationRow => {
      const entry = usage.get(equipment.id);
      const daysAllocated = Math.min(days, entry?.daysAllocated ?? 0);
      const current = entry?.current;
      const project = current ? projects.get(current.projectId) : undefined;
      return {
        equipment,
        daysAllocated,
        utilisationPct: pct(daysAllocated, days),
        value: entry?.value ?? 0,
        ...(current
          ? {
              current: {
                allocation: current,
                ...(project ? { project } : {}),
                days: current.from > today ? 0 : allocationDays(current.from, today),
                costToDate: allocationCostToDate(current, today),
              },
            }
          : {}),
      };
    })
    .sort((a, b) => b.utilisationPct - a.utilisationPct || a.equipment.code.localeCompare(b.equipment.code));
}

/* -------------------------------------------------------------------------- */
/*  Subcontracts                                                              */
/* -------------------------------------------------------------------------- */

export interface SubcontractSummary extends SubcontractTotals {
  order: SubcontractOrder;
  subcontractor?: Subcontractor;
  project?: Project;
  /** Certified as % of the order value. */
  certifiedPct: number;
  /** Retention still held from the subcontractor (`retentionHeld − retentionReleased`). */
  retentionBalance: Baisa;
  /** Certificates of the order, oldest first. */
  certificateList: SubcontractPayment[];
}

/** Value, certified to date, retention held, paid and balances of a subcontract work order. */
export function subcontractSummary(
  data: Pick<ConstructionData, 'subcontractOrders' | 'subcontractPayments' | 'subcontractors' | 'projects'>,
  order: string | SubcontractOrder,
): SubcontractSummary | undefined {
  const o = typeof order === 'string' ? data.subcontractOrders.find((x) => x.id === order) : order;
  if (!o) return undefined;
  const totals = subcontractTotals(data, o);
  const subcontractor = data.subcontractors.find((s) => s.id === o.subcontractorId);
  const project = data.projects.find((p) => p.id === o.projectId);
  return {
    ...totals,
    order: o,
    ...(subcontractor ? { subcontractor } : {}),
    ...(project ? { project } : {}),
    certifiedPct: pct(totals.certified, o.value),
    retentionBalance: totals.retentionHeld - totals.retentionReleased,
    certificateList: data.subcontractPayments
      .filter((c) => c.orderId === o.id)
      .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number)),
  };
}

/** Summaries of every subcontract work order (optionally of one project), newest first. */
export function subcontractSummaries(
  data: Pick<ConstructionData, 'subcontractOrders' | 'subcontractPayments' | 'subcontractors' | 'projects'>,
  projectId?: string,
): SubcontractSummary[] {
  const rows: SubcontractSummary[] = [];
  for (const order of data.subcontractOrders) {
    if (projectId && order.projectId !== projectId) continue;
    const summary = subcontractSummary(data, order);
    if (summary) rows.push(summary);
  }
  return rows.sort((a, b) => b.order.date.localeCompare(a.order.date) || b.order.number.localeCompare(a.order.number));
}

/* -------------------------------------------------------------------------- */
/*  Progress billing & retention                                              */
/* -------------------------------------------------------------------------- */

export interface IpcHistoryRow {
  ipc: Ipc;
  /** Running totals over CERTIFIED certificates up to and including this one. */
  cumulativeGross: Baisa;
  cumulativeAdvanceRecovered: Baisa;
  cumulativeRetention: Baisa;
  cumulativeNet: Baisa;
  /** `totalReceivable − paidAmount` (0 until certified). */
  balance: Baisa;
  /** Certified, unpaid and past its due date. */
  overdue: boolean;
}

/** Certificates of a project in sequence, with running totals, balance and overdue flag. */
export function ipcHistory(data: Pick<ConstructionData, 'ipcs'>, projectId: string, today: ISODate = todayISO()): IpcHistoryRow[] {
  let gross = 0;
  let advance = 0;
  let retention = 0;
  let net = 0;
  return data.ipcs
    .filter((ipc) => ipc.projectId === projectId)
    .sort((a, b) => a.seq - b.seq)
    .map((ipc) => {
      const certified = isCertified(ipc);
      if (certified) {
        gross += ipc.thisGross;
        advance += ipc.advanceRecovery;
        retention += ipc.retention;
        net += ipc.netCertified;
      }
      const balance = certified ? ipc.totalReceivable - ipc.paidAmount : 0;
      return {
        ipc,
        cumulativeGross: gross,
        cumulativeAdvanceRecovered: advance,
        cumulativeRetention: retention,
        cumulativeNet: net,
        balance,
        overdue: balance > 0 && !!ipc.dueDate && ipc.dueDate < today,
      };
    });
}

/**
 * What the next certificate of a project would contain if it were drafted now, from current BOQ progress and
 * approved-variation completion (`vatRatePct`: pass `useVat().ratePct`). `thisGross ≤ 0` means there is nothing
 * new to certify.
 */
export function previewIpc(
  data: Pick<ConstructionData, 'projects' | 'boqItems' | 'variations' | 'ipcs'>,
  projectId: string,
  vatRatePct: number,
): IpcComputation | undefined {
  const project = data.projects.find((p) => p.id === projectId);
  return project ? computeIpc(data, project, vatRatePct) : undefined;
}

export interface RetentionScheduleRow {
  kind: RetentionReleaseKind;
  /** When this release falls due — unknown until practical completion is recorded. */
  dueDate?: ISODate;
  /** Amount released, or expected to be released. */
  amount: Baisa;
  /** `released` · `due` (date reached, action available) · `scheduled` (date known, not reached) · `pending` (awaiting practical completion). */
  status: 'released' | 'due' | 'scheduled' | 'pending';
  release?: RetentionRelease;
}

export interface RetentionLedger {
  project: Project;
  retentionPct: number;
  retentionCapPct?: number;
  /** Retention ceiling in baisa, when the contract has one. */
  capAmount?: Baisa;
  /** The ceiling has been reached — later certificates hold nothing more. */
  capReached: boolean;
  /** Retention held per certified certificate, with the running total. */
  rows: { ipc: Ipc; retention: Baisa; cumulative: Baisa }[];
  held: Baisa;
  releases: RetentionRelease[];
  released: Baisa;
  /** `held − released`. */
  balance: Baisa;
  practicalCompletionDate?: ISODate;
  dlpEndDate?: ISODate;
  /** Half at practical completion, the remainder at the end of the DLP. */
  schedule: RetentionScheduleRow[];
  /** The next release that has not happened yet. */
  nextRelease?: RetentionScheduleRow;
}

/** Retention ledger of a project: held per IPC and cumulative, releases, balance and the release schedule. */
export function retentionLedger(
  data: Pick<ConstructionData, 'projects' | 'ipcs' | 'retentionReleases'>,
  project: string | Project,
  today: ISODate = todayISO(),
): RetentionLedger | undefined {
  const p = projectOf(data, project);
  if (!p) return undefined;
  let cumulative = 0;
  const rows = certifiedIpcs(data, p.id).map((ipc) => {
    cumulative += ipc.retention;
    return { ipc, retention: ipc.retention, cumulative };
  });
  const releases = data.retentionReleases.filter((r) => r.projectId === p.id).sort((a, b) => a.date.localeCompare(b.date));
  const released = releases.reduce((s, r) => s + r.amount, 0);
  const held = cumulative;
  const capAmount = p.retentionCapPct !== undefined ? roundBaisa((p.contractValue * p.retentionCapPct) / 100) : undefined;
  const dlpEnd = dlpEndDate(p);

  const first = releases.find((r) => r.kind === 'practical_completion');
  const second = releases.find((r) => r.kind === 'dlp_end');
  const half = roundBaisa(held / 2);
  const stage = (release: RetentionRelease | undefined, dueDate: ISODate | undefined): RetentionScheduleRow['status'] =>
    release ? 'released' : !dueDate ? 'pending' : dueDate <= today ? 'due' : 'scheduled';
  const schedule: RetentionScheduleRow[] = [
    {
      kind: 'practical_completion',
      ...(p.practicalCompletionDate ? { dueDate: p.practicalCompletionDate } : {}),
      amount: first ? first.amount : second ? 0 : half,
      status: second && !first ? 'released' : stage(first, p.practicalCompletionDate),
      ...(first ? { release: first } : {}),
    },
    {
      kind: 'dlp_end',
      ...(dlpEnd ? { dueDate: dlpEnd } : {}),
      amount: second ? second.amount : held - (first ? first.amount : half),
      status: stage(second, dlpEnd),
      ...(second ? { release: second } : {}),
    },
  ];
  const nextRelease = schedule.find((s) => s.status !== 'released' && s.amount > 0);
  return {
    project: p,
    retentionPct: p.retentionPct,
    ...(p.retentionCapPct !== undefined ? { retentionCapPct: p.retentionCapPct } : {}),
    ...(capAmount !== undefined ? { capAmount } : {}),
    capReached: capAmount !== undefined && held >= capAmount,
    rows,
    held,
    releases,
    released,
    balance: held - released,
    ...(p.practicalCompletionDate ? { practicalCompletionDate: p.practicalCompletionDate } : {}),
    ...(dlpEnd ? { dlpEndDate: dlpEnd } : {}),
    schedule,
    ...(nextRelease ? { nextRelease } : {}),
  };
}

export interface RetentionOverview {
  /** One ledger per project that has held retention (or is not closed), in project-code order. */
  projects: RetentionLedger[];
  /** Retention the clients hold from us, across projects. */
  totals: { held: Baisa; released: Baisa; balance: Baisa };
  /** Retention WE hold from subcontractors, per work order with a balance. */
  subcontracts: { summary: SubcontractSummary; held: Baisa; released: Baisa; balance: Baisa }[];
  subcontractTotals: { held: Baisa; released: Baisa; balance: Baisa };
}

/** Group retention picture: client retention per project with totals, and the retention held from subcontractors. */
export function retentionOverview(
  data: Pick<
    ConstructionData,
    'projects' | 'ipcs' | 'retentionReleases' | 'subcontractOrders' | 'subcontractPayments' | 'subcontractors'
  >,
  today: ISODate = todayISO(),
): RetentionOverview {
  const projects: RetentionLedger[] = [];
  const totals = { held: 0, released: 0, balance: 0 };
  for (const project of [...data.projects].sort((a, b) => a.code.localeCompare(b.code))) {
    const ledger = retentionLedger(data, project, today);
    if (!ledger || (ledger.held === 0 && project.status === 'closed')) continue;
    projects.push(ledger);
    totals.held += ledger.held;
    totals.released += ledger.released;
    totals.balance += ledger.balance;
  }
  const subcontracts: RetentionOverview['subcontracts'] = [];
  const subTotals = { held: 0, released: 0, balance: 0 };
  for (const summary of subcontractSummaries(data)) {
    if (summary.retentionHeld === 0) continue;
    subcontracts.push({
      summary,
      held: summary.retentionHeld,
      released: summary.retentionReleased,
      balance: summary.retentionBalance,
    });
    subTotals.held += summary.retentionHeld;
    subTotals.released += summary.retentionReleased;
    subTotals.balance += summary.retentionBalance;
  }
  return { projects, totals, subcontracts, subcontractTotals: subTotals };
}

/* -------------------------------------------------------------------------- */
/*  Previews — what an action would produce, before it is taken               */
/* -------------------------------------------------------------------------- */
/*
 * Forms call these on every keystroke to show priced lines, totals with VAT, stock cover and credit position.
 * They run the SAME pricing functions as the store actions (`calc.ts`), so the preview is to the baisa what the
 * action will store — a screen never has to multiply, discount or add VAT itself. `vat` is `useVat()`.
 */

export interface SalePreviewLine {
  input: SalesLineInput;
  sku?: Sku;
  /** The priced line exactly as the action would store it (absent when the line would be refused). */
  line?: PricedSalesLine;
  /** Why the line would be refused. */
  error?: LineError;
  /** The customer's tier price for the chosen unit — what `unitPrice` defaults to. */
  listPrice?: Baisa;
  /** Stock on hand of the SKU, in base units and expressed in the line's unit. */
  onHand: number;
  onHandInUnit: number;
  /** Base units by which the whole document's demand for this SKU exceeds stock (0 when covered). */
  shortBy: number;
}

export interface SalePreview {
  /** The customer the document is priced for (the walk-in customer when none is given). */
  customer?: Customer;
  /** The sales actions would refuse this customer: unknown id, or an inactive account. */
  customerError?: 'not_found' | 'customer_inactive';
  tier: PriceTier;
  lines: SalePreviewLine[];
  /** Totals of the valid lines at the VAT configuration given. */
  totals: DocumentTotals;
  /** First reason any sales action would refuse these lines (`invalid_lines` when there are none). */
  lineError?: LineError;
  /** What `counterSale` would add to that: the first SKU the warehouse cannot cover. Quotations and orders do not check stock. */
  stockError?: InsufficientStockError;
  /** Every valid line is covered by stock on hand. */
  inStock: boolean;
  /**
   * Credit accounts only: the credit position including this document. `credit.wouldExceed` means
   * `createSalesOrder` / `acceptQuotation` will answer `credit_limit_exceeded` unless a manager approves.
   */
  credit?: CreditStatus;
  /**
   * The discount rule (`discountCheck`) on the valid lines: `discount.needsApproval` means every sales action
   * answers `discount_approval_required` unless a manager approves (a signed-in manager is the approver).
   */
  discount: DiscountCheck;
}

/**
 * Price the lines of a quotation, sales order or counter sale for a customer: tier prices per unit, line
 * discounts, totals with VAT, stock cover per line and (credit accounts) the credit position with this document.
 */
export function previewSale(
  data: Pick<ConstructionData, 'skus' | 'customers' | 'invoices' | 'salesOrders'>,
  input: { customerId?: string; lines: readonly SalesLineInput[] },
  vat: VatSetting,
): SalePreview {
  const customer = data.customers.find((c) => c.id === (input.customerId ?? WALK_IN_CUSTOMER_ID));
  const tier: PriceTier = customer?.priceTier ?? 'retail';
  const skus = byId(data.skus);
  const needs = new Map<string, number>();
  let lineError: LineError | undefined = input.lines.length === 0 ? 'invalid_lines' : undefined;
  const lines = input.lines.map((line): SalePreviewLine => {
    const sku = line ? skus.get(line.skuId) : undefined;
    const priced = priceSalesLine(sku, line, tier);
    const listPrice = sku ? unitPriceFor(sku, line.unit, tier) : Number.NaN;
    const onHand = sku?.stockQty ?? 0;
    const row: SalePreviewLine = { input: line, onHand, onHandInUnit: 0, shortBy: 0 };
    if (sku) row.sku = sku;
    if (!Number.isNaN(listPrice)) row.listPrice = listPrice;
    if (priced.ok) {
      row.line = priced.value;
      row.onHandInUnit = Math.floor((onHand / priced.value.factor) * 10000 + 1e-6) / 10000;
      needs.set(priced.value.skuId, roundQty((needs.get(priced.value.skuId) ?? 0) + priced.value.baseQty));
    } else {
      row.error = priced.error;
      lineError ??= priced.error;
    }
    return row;
  });
  let stockError: InsufficientStockError | undefined;
  for (const row of lines) {
    if (!row.line) continue;
    const required = needs.get(row.line.skuId) ?? 0;
    if (coversStock(row.onHand, required)) continue;
    row.shortBy = roundQty(required - row.onHand);
    stockError ??= `insufficient_stock:${row.line.skuCode}`;
  }
  const priced = lines.flatMap((row) => (row.line ? [row.line] : []));
  const totals = documentTotals(priced, vat);
  const discount = discountCheck(priced, skus, tier);
  const customerError = !customer ? 'not_found' : !customer.active ? 'customer_inactive' : undefined;
  return {
    ...(customer ? { customer } : {}),
    ...(customerError ? { customerError } : {}),
    tier,
    lines,
    totals,
    ...(lineError ? { lineError } : {}),
    ...(stockError ? { stockError } : {}),
    inStock: !stockError,
    ...(customer?.type === 'credit' ? { credit: customerCreditStatus(data, customer.id, totals.total) } : {}),
    discount,
  };
}

export interface OrderInvoicePreview {
  order: SalesOrder;
  customer?: Customer;
  /** The delivered, not yet invoiced challans the invoice would cover. */
  challans: DeliveryChallan[];
  lines: PricedInvoiceLine[];
  totals: DocumentTotals;
  /** Cost of goods sold the invoice would post. */
  cogs: Baisa;
  /** A credit invoice is possible (credit account). Cash is always possible. */
  creditAllowed: boolean;
  /** `createInvoiceFromOrder` would answer `nothing_to_invoice`. */
  nothingToInvoice: boolean;
}

/**
 * The tax invoice `createInvoiceFromOrder` would issue now for an order's delivered-but-uninvoiced challans
 * (all of them, or the `challanIds` given): lines, totals at the VAT in force and cost of goods sold.
 */
export function previewOrderInvoice(
  data: Pick<ConstructionData, 'salesOrders' | 'challans' | 'customers'>,
  orderId: string,
  vat: VatSetting,
  challanIds?: readonly string[],
): OrderInvoicePreview | undefined {
  const order = data.salesOrders.find((o) => o.id === orderId);
  if (!order) return undefined;
  const customer = data.customers.find((c) => c.id === order.customerId);
  const open = order.status === 'cancelled' ? [] : data.challans.filter((c) => c.salesOrderId === order.id && !c.invoiceId);
  const challans = challanIds ? open.filter((c) => challanIds.includes(c.id)) : open;
  const lines = invoiceLinesFor(order, challans);
  let cogs = 0;
  for (const line of lines) cogs += line.cost;
  return {
    order,
    ...(customer ? { customer } : {}),
    challans,
    lines,
    totals: documentTotals(lines, vat),
    cogs,
    creditAllowed: customer?.type === 'credit',
    nothingToInvoice: challans.length === 0,
  };
}

export interface PurchasePreviewLine {
  input: PurchaseLineInput;
  sku?: Sku;
  /** The costed line exactly as `createPurchaseOrder` would store it. */
  line?: PricedPurchaseLine;
  error?: LineError;
  /** The supplier's list price per BASE unit, when the SKU is on its price list. */
  listedUnitCost?: Baisa;
}

export interface PurchasePreview {
  supplier?: Supplier;
  lines: PurchasePreviewLine[];
  /** Net value, input VAT (only for a VAT-registered supplier) and total of the valid lines. */
  subtotal: Baisa;
  vat: Baisa;
  total: Baisa;
  /** First reason `createPurchaseOrder` would refuse these lines. */
  lineError?: LineError;
}

/** Cost the lines of a purchase order for a supplier: list-price defaults per unit, line amounts, input VAT and total. */
export function previewPurchase(
  data: Pick<ConstructionData, 'skus' | 'suppliers' | 'supplierPrices'>,
  input: { supplierId: string; lines: readonly PurchaseLineInput[] },
  vat: VatSetting,
): PurchasePreview {
  const supplier = data.suppliers.find((s) => s.id === input.supplierId);
  const skus = byId(data.skus);
  const listed = new Map<string, Baisa>();
  for (const price of data.supplierPrices) if (price.supplierId === input.supplierId) listed.set(price.skuId, price.unitCost);
  let lineError: LineError | undefined = input.lines.length === 0 ? 'invalid_lines' : undefined;
  const lines = input.lines.map((line): PurchasePreviewLine => {
    const sku = line ? skus.get(line.skuId) : undefined;
    const listedUnitCost = sku ? listed.get(sku.id) : undefined;
    const priced = pricePurchaseLine(sku, line, listedUnitCost);
    if (!priced.ok) lineError ??= priced.error;
    return {
      input: line,
      ...(sku ? { sku } : {}),
      ...(priced.ok ? { line: priced.value } : { error: priced.error }),
      ...(listedUnitCost !== undefined ? { listedUnitCost } : {}),
    };
  });
  const money = purchaseTotals(lines.flatMap((row) => (row.line ? [row.line] : [])), supplier?.vatRegistered ?? false, vat);
  return { ...(supplier ? { supplier } : {}), lines, ...money, ...(lineError ? { lineError } : {}) };
}

export interface RequisitionPreview {
  lines: {
    input: RequisitionLineInput;
    sku?: Sku;
    error?: LineError;
    /** Requested quantity in base units. */
    qty: number;
    /** Warehouse stock on hand, base units. */
    onHand: number;
    /** Base units by which the whole request for this SKU exceeds stock. */
    shortBy: number;
    /** Current average cost per base unit, and the cost this line would post to the project. */
    unitCost: Baisa;
    estimatedCost: Baisa;
  }[];
  /** Cost the request would post to the project at today's average cost. */
  estimatedCost: Baisa;
  /** Every line is covered by stock on hand. */
  inStock: boolean;
  /** First reason `createRequisition` would refuse these lines. */
  lineError?: LineError;
  /** Material budget position of the BOQ item the request is for. */
  budget?: { item: BoqItem; materialBudget: Baisa; materialActual: Baisa; remaining: Baisa; remainingAfter: Baisa };
}

/**
 * What a site material requisition would cost before it is raised: base-unit quantities, stock cover, cost at
 * today's average cost and the remaining material budget of the BOQ item it is for.
 */
export function previewRequisition(
  data: Pick<ConstructionData, 'skus' | 'boqItems' | 'projectCosts'>,
  input: { boqItemId?: string; lines: readonly RequisitionLineInput[] },
): RequisitionPreview {
  const skus = byId(data.skus);
  const needs = new Map<string, number>();
  let lineError: LineError | undefined = input.lines.length === 0 ? 'invalid_lines' : undefined;
  let estimatedCost = 0;
  const lines = input.lines.map((line): RequisitionPreview['lines'][number] => {
    const sku = line ? skus.get(line.skuId) : undefined;
    const base = requisitionBaseQty(sku, line);
    const qty = base.ok ? base.value : 0;
    if (!base.ok) lineError ??= base.error;
    else needs.set(line.skuId, roundQty((needs.get(line.skuId) ?? 0) + qty));
    const unitCost = sku?.avgCost ?? 0;
    const cost = roundBaisa(qty * unitCost);
    estimatedCost += cost;
    return { input: line, ...(sku ? { sku } : {}), ...(base.ok ? {} : { error: base.error }), qty, onHand: sku?.stockQty ?? 0, shortBy: 0, unitCost, estimatedCost: cost };
  });
  let inStock = true;
  for (const row of lines) {
    if (row.error) continue;
    const required = needs.get(row.input.skuId) ?? 0;
    if (coversStock(row.onHand, required)) continue;
    row.shortBy = roundQty(required - row.onHand);
    inStock = false;
  }
  const item = input.boqItemId ? data.boqItems.find((b) => b.id === input.boqItemId) : undefined;
  let budget: RequisitionPreview['budget'];
  if (item) {
    let materialActual = 0;
    for (const cost of data.projectCosts) if (cost.boqItemId === item.id && cost.type === 'material') materialActual += cost.amount;
    const remaining = item.budget.material - materialActual;
    budget = { item, materialBudget: item.budget.material, materialActual, remaining, remainingAfter: remaining - estimatedCost };
  }
  return { lines, estimatedCost, inStock, ...(lineError ? { lineError } : {}), ...(budget ? { budget } : {}) };
}

export interface SubcontractCertificatePreview extends SubcontractCertificateAmounts {
  order: SubcontractOrder;
  /** Σ gross certified before this certificate. */
  certifiedBefore: Baisa;
  /** Order value still uncertified — the most this certificate can be for. */
  remaining: Baisa;
  /** `certifySubcontractPayment` would answer `exceeds_order_value`. */
  exceedsOrderValue: boolean;
}

/**
 * The arithmetic of a subcontract payment certificate before it is issued: retention held, net, input VAT
 * (VAT-registered subcontractors, at `vatRatePct` — pass `useVat().ratePct`) and the amount payable now.
 */
export function previewSubcontractCertificate(
  data: Pick<ConstructionData, 'subcontractOrders' | 'subcontractPayments' | 'subcontractors'>,
  orderId: string,
  grossAmount: Baisa,
  vatRatePct: number,
): SubcontractCertificatePreview | undefined {
  const order = data.subcontractOrders.find((o) => o.id === orderId);
  if (!order) return undefined;
  const subcontractor = data.subcontractors.find((s) => s.id === order.subcontractorId);
  const totals = subcontractTotals(data, order);
  return {
    ...subcontractCertificateAmounts(grossAmount, order.retentionPct, subcontractor?.vatRegistered ?? false, vatRatePct),
    order,
    certifiedBefore: totals.certified,
    remaining: totals.uncertified,
    exceedsOrderValue: totals.certified + grossAmount > order.value,
  };
}

/* -------------------------------------------------------------------------- */
/*  Division dashboard                                                        */
/* -------------------------------------------------------------------------- */

export interface DivisionDashboard {
  /** Active projects with their summaries, by project code. */
  activeProjects: ProjectSummary[];
  /** Progress of the active projects weighted by revised contract value, %. */
  averageProgressPct: number;
  stock: StockValuation;
  sales: TodaySales;
  /** Customer LPOs awaiting delivery or invoicing. */
  pendingLpos: { count: number; toDeliverValue: Baisa; toInvoiceValue: Baisa };
  purchaseOrders: { awaitingApproval: number; awaitingReceipt: number; outstandingValue: Baisa };
  requisitions: { awaitingApproval: number; awaitingIssue: number };
  budgetAlertCount: number;
  receivables: { total: Baisa; overdue: Baisa };
  payables: { total: Baisa; overdue: Baisa };
  /** Client certificates certified and not yet fully paid. */
  certificatesOutstanding: Baisa;
}

/** The headline figures of the division dashboard in one call. */
export function divisionDashboard(data: ConstructionData, today: ISODate = todayISO()): DivisionDashboard {
  const activeProjects: ProjectSummary[] = [];
  let weight = 0;
  let weighted = 0;
  let certificatesOutstanding = 0;
  for (const project of [...data.projects].sort((a, b) => a.code.localeCompare(b.code))) {
    const summary = projectSummary(data, project, today);
    if (!summary) continue;
    certificatesOutstanding += summary.outstanding;
    if (project.status !== 'active') continue;
    activeProjects.push(summary);
    weight += summary.revisedContractValue;
    weighted += summary.revisedContractValue * summary.progressPct;
  }
  const lpos = pendingCustomerLpos(data);
  const pos = pendingPurchaseOrders(data, today);
  const receivables = receivablesAging(data, today).totals;
  const payables = payablesAging(data, today).totals;
  return {
    activeProjects,
    averageProgressPct: weight ? weighted / weight : 0,
    stock: stockValuation(data),
    sales: todaySales(data, today),
    pendingLpos: {
      count: lpos.length,
      toDeliverValue: lpos.reduce((s, r) => s + r.toDeliverValue, 0),
      toInvoiceValue: lpos.reduce((s, r) => s + r.toInvoiceValue, 0),
    },
    purchaseOrders: {
      awaitingApproval: pos.filter((r) => r.stage === 'awaiting_approval').length,
      awaitingReceipt: pos.filter((r) => r.stage === 'awaiting_receipt').length,
      outstandingValue: pos.reduce((s, r) => s + r.outstandingValue, 0),
    },
    requisitions: {
      awaitingApproval: data.requisitions.filter((r) => r.status === 'submitted').length,
      awaitingIssue: data.requisitions.filter((r) => r.status === 'approved' || r.status === 'partially_issued').length,
    },
    budgetAlertCount: budgetAlerts(data).length,
    receivables: { total: receivables.total, overdue: receivables.overdue },
    payables: { total: payables.total, overdue: payables.overdue },
    certificatesOutstanding,
  };
}

export interface DivisionPnl extends ProfitAndLoss {
  from: ISODate;
  to: ISODate;
  /** Totals per ledger category of the division, revenue first. */
  categories: CategoryTotal[];
}

/**
 * Profit and loss of the division from the GROUP LEDGER (`useLedgerEntries()`), month to date by default —
 * the same figures the Group Executive Portal consolidates.
 */
export function divisionPnl(
  entries: readonly LedgerEntry[],
  range: { from?: ISODate; to?: ISODate } = {},
  today: ISODate = todayISO(),
): DivisionPnl {
  const from = range.from ?? startOfMonth(today);
  const to = range.to ?? today;
  const filter = { sector: SECTOR, from, to };
  return { ...profitAndLoss(entries, filter), from, to, categories: totalsByCategory(entries, filter) };
}

