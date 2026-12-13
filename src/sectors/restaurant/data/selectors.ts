/**
 * Pure derived data of the restaurant: floor map, kitchen display tickets,
 * recipe costing, inventory alerts, shift figures, sales analytics and
 * compliance alerts.
 *
 * Every selector takes the store data first — call it on `getRestaurant()`,
 * or reactively through `useRestaurantQuery((data) => tableStates(data))`.
 * Selectors that depend on the time or the date take `now` / `today` so they
 * stay pure and testable; they default to the current instant.
 *
 * Sales figures are **net of VAT, after discounts**, unless a field says
 * otherwise, and count a sale on the Oman calendar day and hour its receipt
 * was issued; a refund takes the receipt back out on the day and hour of the
 * refund, as the group ledger does. They combine the retained order documents
 * with the compact history aggregates, so they also cover days whose
 * documents were archived.
 */
import { addDays, daysBetween, omanWeekday, toOmanDate, todayISO, type ExpiryStatus } from '@/core/date';
import { ratioPct, splitGross } from '@/core/money';
import type { Baisa, ISODate, ISODateTime } from '@/core/types';
import {
  computeOrderTotals,
  currentVatMode,
  FOOD_COST_TARGET_PCT,
  ingredientCost,
  recipeCostOf,
  resolveSize,
  roundQty,
  ticketTargetMinutes,
} from './pricing';
import { cellKeyParts, datesOf, dayOf, daysIn, lastDays, salesIndex, todayPeriod, totalsOfDay, totalsOfDays, type DayTotals } from './sales';
import { computeShiftTotals } from './shiftcalc';
import { addUsage, costLookup, findRecipe, portionUsage, shortOf, stockRow, type Usage } from './stock';
import {
  INGREDIENT_CATEGORIES,
  ORDER_MODES,
  STATIONS,
  WASTAGE_REASONS,
  type BranchConfig,
  type ComplianceDoc,
  type DiningTable,
  type Ingredient,
  type IngredientCategory,
  type IngredientUnit,
  type KdsState,
  type KdsStationCounts,
  type KdsTicket,
  type MenuCategory,
  type MenuItem,
  type Order,
  type OrderLine,
  type OrderMode,
  type Period,
  type RestaurantData,
  type RestockInvoice,
  type RevenueClass,
  type Shift,
  type ShiftTotals,
  type Station,
  type StockBatch,
  type StockItem,
  type VatMode,
  type WastageReason,
  type ZReport,
} from './types';

/* -------------------------------------------------------------------------- */
/*  Lookups                                                                   */
/* -------------------------------------------------------------------------- */

/** A branch by id (the active branch by default). */
export function findBranch(data: RestaurantData, branchId: string = data.activeBranchId): BranchConfig | undefined {
  return data.branches.find((b) => b.id === branchId);
}

export const findOrder = (data: RestaurantData, orderId: string): Order | undefined => data.orders.find((o) => o.id === orderId);
export const findMenuItem = (data: RestaurantData, itemId: string): MenuItem | undefined => data.items.find((i) => i.id === itemId);
export const findIngredient = (data: RestaurantData, ingredientId: string): Ingredient | undefined =>
  data.ingredients.find((i) => i.id === ingredientId);
export const findShift = (data: RestaurantData, shiftId: string): Shift | undefined => data.shifts.find((s) => s.id === shiftId);

/** A table of a branch's floor plan. */
export function findTable(data: RestaurantData, tableId: string | undefined, branchId: string = data.activeBranchId): DiningTable | undefined {
  return tableId ? findBranch(data, branchId)?.tables.find((t) => t.id === tableId) : undefined;
}

/**
 * The menu as the POS shows it: active categories in order, each with its
 * items in order. Sold-out items are included (`available: false` — show them
 * disabled); items taken off the menu (`active: false`) are not.
 */
export function menuByCategory(data: RestaurantData): { category: MenuCategory; items: MenuItem[] }[] {
  return data.categories
    .filter((c) => c.active)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((category) => ({
      category,
      items: data.items.filter((i) => i.categoryId === category.id && i.active !== false).sort((a, b) => a.sortOrder - b.sortOrder),
    }));
}

/**
 * Find an order by what is printed on a ticket or receipt: the full order
 * number (`ORD-2026-00042`), the full receipt number (`RC-2026-00017`) or
 * just the digits of either (`17`). Case and surrounding spaces are ignored;
 * with digits only, the newest matching receipt wins.
 */
export function findOrderByNumberOrReceipt(data: RestaurantData, query: string): Order | undefined {
  const needle = query.trim().toUpperCase();
  if (!needle) return undefined;
  const exact = data.orders.find((o) => o.number.toUpperCase() === needle || o.receiptNo?.toUpperCase() === needle);
  if (exact) return exact;
  if (!/^\d+$/.test(needle)) return undefined;
  const seq = Number(needle);
  const seqOf = (number: string | undefined) => (number ? Number(number.slice(number.lastIndexOf('-') + 1)) : NaN);
  const newestFirst = [...data.orders].sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  return newestFirst.find((o) => seqOf(o.receiptNo) === seq) ?? newestFirst.find((o) => seqOf(o.number) === seq);
}

/** Receipts issued (including refunded ones), newest first. */
export function recentReceipts(data: RestaurantData, limit = 25, branchId: string = data.activeBranchId): Order[] {
  return data.orders
    .filter((o) => o.branchId === branchId && !!o.receiptNo && !!o.paidAt)
    .sort((a, b) => b.paidAt!.localeCompare(a.paidAt!))
    .slice(0, limit);
}

/* -------------------------------------------------------------------------- */
/*  Receipt                                                                   */
/* -------------------------------------------------------------------------- */

export interface ReceiptLine {
  /** Item name with its size in brackets: `لاتيه (كبير)`. */
  name_ar: string;
  name_en: string;
  qty: number;
  /** Price of one unit, modifiers included. */
  unitPrice: Baisa;
  /** Line total as charged. */
  total: Baisa;
  /** Chosen options; `price` only on paid add-ons. */
  modifiers: { name_ar: string; name_en: string; price?: Baisa }[];
  note?: string;
}

/**
 * The lines of a bill as they print on the pre-bill and the 80mm receipt:
 * voided lines left out, the size folded into the name, paid add-ons with
 * their price. Pair it with `orderTotals(order)` and `order.payments`.
 */
export function receiptLines(order: Pick<Order, 'lines'>): ReceiptLine[] {
  return order.lines
    .filter((line) => line.status !== 'void')
    .map((line) => {
      const row: ReceiptLine = {
        name_ar: line.size ? `${line.name_ar} (${line.size.name_ar})` : line.name_ar,
        name_en: line.size ? `${line.name_en} (${line.size.name_en})` : line.name_en,
        qty: line.qty,
        unitPrice: line.unitPrice,
        total: line.unitPrice * line.qty,
        modifiers: line.modifiers.map((m) => ({ name_ar: m.name_ar, name_en: m.name_en, ...(m.price > 0 ? { price: m.price } : {}) })),
      };
      if (line.note) row.note = line.note;
      return row;
    });
}

/** What was collected on a paid order per tender, and the change handed back. */
export function orderTenders(order: Pick<Order, 'payments'>): { cash: Baisa; card: Baisa; delivery_app: Baisa; tendered: Baisa; change: Baisa } {
  const tenders = { cash: 0, card: 0, delivery_app: 0, tendered: 0, change: 0 };
  for (const payment of order.payments) {
    tenders[payment.method] += payment.amount;
    tenders.tendered += payment.tendered ?? payment.amount;
    tenders.change += payment.change ?? 0;
  }
  return tenders;
}

/* -------------------------------------------------------------------------- */
/*  Floor map                                                                 */
/* -------------------------------------------------------------------------- */

export type TableStatus = 'free' | 'occupied' | 'bill_printed';

export interface TableState {
  table: DiningTable;
  status: TableStatus;
  /** Open bills at the table: the original first, then its splits. */
  orders: Order[];
  /** The bill to open when the table is tapped. */
  orderId?: string;
  /** When the party sat down — drives the occupancy timer. */
  occupiedSince?: ISODateTime;
  guests: number;
  /** Running total of all open bills at the table, including VAT. */
  total: Baisa;
  itemCount: number;
  /** Lines keyed but not yet sent to the kitchen. */
  unsentCount: number;
  /** Lines ready at the pass, waiting to be served. */
  readyCount: number;
  billPrintedAt?: ISODateTime;
}

/** Every table of a branch with its state: free, occupied or bill printed. */
export function tableStates(data: RestaurantData, branchId: string = data.activeBranchId, vat: VatMode = currentVatMode()): TableState[] {
  const branch = findBranch(data, branchId);
  if (!branch) return [];
  const byTable = new Map<string, Order[]>();
  for (const order of data.orders) {
    if (order.status !== 'open' || order.branchId !== branchId || !order.tableId) continue;
    const list = byTable.get(order.tableId);
    if (list) list.push(order);
    else byTable.set(order.tableId, [order]);
  }
  return branch.tables.map((table) => {
    const orders = (byTable.get(table.id) ?? []).sort(
      (a, b) =>
        Number(!!a.parentOrderId) - Number(!!b.parentOrderId) || a.openedAt.localeCompare(b.openedAt) || a.number.localeCompare(b.number),
    );
    if (orders.length === 0) return { table, status: 'free', orders, guests: 0, total: 0, itemCount: 0, unsentCount: 0, readyCount: 0 };
    const state: TableState = {
      table,
      status: orders.every((o) => !!o.billPrintedAt) ? 'bill_printed' : 'occupied',
      orders,
      orderId: orders[0]!.id,
      occupiedSince: orders.reduce((first, o) => (o.openedAt < first ? o.openedAt : first), orders[0]!.openedAt),
      guests: 0,
      total: 0,
      itemCount: 0,
      unsentCount: 0,
      readyCount: 0,
    };
    for (const order of orders) {
      const totals = computeOrderTotals(order.lines, order.discount, vat);
      state.guests += order.guests ?? 0;
      state.total += totals.total;
      state.itemCount += totals.itemCount;
      for (const line of order.lines) {
        if (line.status === 'draft') state.unsentCount += 1;
        else if (line.status === 'ready') state.readyCount += 1;
      }
    }
    if (state.status === 'bill_printed') {
      state.billPrintedAt = orders.reduce((last, o) => (o.billPrintedAt! > last ? o.billPrintedAt! : last), orders[0]!.billPrintedAt!);
    }
    return state;
  });
}

/** Open orders of a branch, oldest first — optionally of one order mode (the takeaway, drive-up and delivery queues). */
export function openOrders(data: RestaurantData, mode?: OrderMode, branchId: string = data.activeBranchId): Order[] {
  return data.orders
    .filter((o) => o.status === 'open' && o.branchId === branchId && (!mode || o.mode === mode))
    .sort((a, b) => a.openedAt.localeCompare(b.openedAt) || a.number.localeCompare(b.number));
}

/* -------------------------------------------------------------------------- */
/*  Kitchen & barista display                                                 */
/* -------------------------------------------------------------------------- */

/** Seconds a fully cancelled ticket stays on the board so the station stops working on it. */
export const KDS_CANCEL_NOTICE_SECONDS = 180;

const IN_KITCHEN: readonly OrderLine['status'][] = ['sent', 'preparing', 'ready'];
const seconds = (from: ISODateTime, to: number) => Math.max(0, Math.floor((to - Date.parse(from)) / 1000));

/**
 * Live tickets of a station: the lines fired together in one batch, with
 * their urgency state and timers, oldest first and ready tickets last.
 *
 *  - `new`: sent, nobody has started;
 *  - `preparing`: started and within the target time;
 *  - `delayed`: not ready and waiting longer than the ticket's target minutes;
 *  - `ready`: bumped, waiting to be served (it leaves the board once served).
 *
 * A ticket is identified by its batch and station (`key`), not by the bill:
 * splitting a bill or merging two tables after firing leaves the kitchen
 * ticket whole and its `key` unchanged, so no chime sounds for it.
 *
 * Voided lines stay on their ticket with status `void` (show them struck
 * through), and so do the lines of a bill that was cancelled or refunded
 * while the station still had them. When a cancellation leaves nothing on a
 * ticket to make, the ticket stays for `KDS_CANCEL_NOTICE_SECONDS` with
 * `cancelled: true` so the cook stops.
 */
export function kdsTickets(
  data: RestaurantData,
  station: Station,
  now: number = Date.now(),
  branchId: string = data.activeBranchId,
): KdsTicket[] {
  const branch = findBranch(data, branchId);
  const batches = new Map<string, { order: Order; line: OrderLine }[]>();
  for (const order of data.orders) {
    if (order.branchId !== branchId) continue;
    for (const line of order.lines) {
      if (line.station !== station || !line.batchId || !line.sentAt) continue;
      const held = batches.get(line.batchId);
      if (held) held.push({ order, line });
      else batches.set(line.batchId, [{ order, line }]);
    }
  }

  const tickets: KdsTicket[] = [];
  for (const [batchId, held] of batches) {
    const lines: OrderLine[] = [];
    /** Lines the station still has to make or hand over. */
    const working: OrderLine[] = [];
    /** Latest moment something was cancelled while the station had it. */
    let lastCancel: ISODateTime | undefined;
    /** Latest moment something on the ticket was handed over. */
    let lastServed: ISODateTime | undefined;
    for (const { order, line } of held) {
      const atStation = IN_KITCHEN.includes(line.status);
      if (line.status === 'served' && line.servedAt && (!lastServed || line.servedAt > lastServed)) lastServed = line.servedAt;
      if (order.status === 'void') {
        // The bill was cancelled or refunded: whatever the station still had of it is off.
        if (atStation && order.voidedAt && (!lastCancel || order.voidedAt > lastCancel)) lastCancel = order.voidedAt;
        lines.push(atStation ? { ...line, status: 'void' } : line);
        continue;
      }
      lines.push(line);
      if (atStation) working.push(line);
      else if (line.status === 'void' && line.void && IN_KITCHEN.includes(line.void.from) && (!lastCancel || line.void.at > lastCancel)) {
        lastCancel = line.void.at;
      }
    }
    const cancelled = working.length === 0;
    // Nothing left to make: the ticket is done — unless a cancellation is what ended it, which the station is
    // told about for a short while (it has already seen cancellations that came before the last hand-over).
    if (cancelled && (!lastCancel || (lastServed !== undefined && lastServed > lastCancel) || seconds(lastCancel, now) > KDS_CANCEL_NOTICE_SECONDS)) continue;

    // The bill the ticket is shown under: the original bill when it still holds part of it.
    const order =
      held.find((h) => h.order.status !== 'void' && !h.order.parentOrderId)?.order ?? held.find((h) => h.order.status !== 'void')?.order ?? held[0]!.order;
    const orderIds = Array.from(new Set([order.id, ...held.map((h) => h.order.id)]));

    const sentAt = lines.reduce((first, l) => (l.sentAt! < first ? l.sentAt! : first), lines[0]!.sentAt!);
    const pending = working.filter((l) => l.status !== 'ready');
    const started = working.some((l) => l.status !== 'sent') || (cancelled && lines.some((l) => !!l.startedAt));
    const targetMinutes = ticketTargetMinutes(cancelled ? lines.map((l) => ({ ...l, status: 'sent' as const })) : lines, station);
    const ready = !cancelled && pending.length === 0;
    const readyAt = ready ? working.reduce((last, l) => (l.readyAt && l.readyAt > last ? l.readyAt : last), working[0]!.readyAt ?? sentAt) : undefined;
    const elapsedSeconds = readyAt ? Math.max(0, Math.floor((Date.parse(readyAt) - Date.parse(sentAt)) / 1000)) : seconds(sentAt, now);
    const overdueSeconds = Math.max(0, elapsedSeconds - targetMinutes * 60);
    const state: KdsState = ready ? 'ready' : overdueSeconds > 0 && !cancelled ? 'delayed' : started ? 'preparing' : 'new';
    const startedAt = lines.reduce<string | undefined>((first, l) => (l.startedAt && (!first || l.startedAt < first) ? l.startedAt : first), undefined);
    const table = order.tableId ? branch?.tables.find((t) => t.id === order.tableId) : undefined;

    const ticket: KdsTicket = {
      key: `${batchId}:${station}`,
      orderId: order.id,
      orderIds,
      orderNumber: order.number,
      ticketNo: order.ticketNo,
      batchId,
      station,
      branchId: order.branchId,
      mode: order.mode,
      waiterId: order.waiterId,
      lines,
      state,
      started,
      cancelled,
      sentAt,
      targetMinutes,
      elapsedSeconds,
      overdueSeconds,
      waitingSeconds: readyAt ? seconds(readyAt, now) : 0,
    };
    if (order.tableId) ticket.tableId = order.tableId;
    if (table) ticket.tableLabel = table.label;
    if (order.guests !== undefined) ticket.guests = order.guests;
    if (order.customerName) ticket.customerName = order.customerName;
    if (order.carPlate) ticket.carPlate = order.carPlate;
    if (order.channel) ticket.channel = order.channel;
    if (order.externalRef) ticket.externalRef = order.externalRef;
    if (startedAt) ticket.startedAt = startedAt;
    if (readyAt) ticket.readyAt = readyAt;
    tickets.push(ticket);
  }
  return tickets.sort((a, b) => {
    const readyDiff = Number(a.state === 'ready') - Number(b.state === 'ready');
    if (readyDiff !== 0) return readyDiff;
    return a.state === 'ready'
      ? (a.readyAt ?? '').localeCompare(b.readyAt ?? '') || a.key.localeCompare(b.key)
      : a.sentAt.localeCompare(b.sentAt) || a.key.localeCompare(b.key);
  });
}

/** Number of live tickets per urgency state at each station (cancelled notices are not counted). */
export function kdsCounts(data: RestaurantData, now: number = Date.now(), branchId: string = data.activeBranchId): Record<Station, KdsStationCounts> {
  const counts = {} as Record<Station, KdsStationCounts>;
  for (const station of STATIONS) {
    const tally: KdsStationCounts = { new: 0, preparing: 0, delayed: 0, ready: 0, active: 0 };
    for (const ticket of kdsTickets(data, station, now, branchId)) {
      if (ticket.cancelled) continue;
      tally[ticket.state] += 1;
      if (ticket.state !== 'ready') tally.active += 1;
    }
    counts[station] = tally;
  }
  return counts;
}

/* -------------------------------------------------------------------------- */
/*  Recipe costing                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Cost of one portion of a menu item at the branch's current ingredient cost
 * rates: `roundBaisa(Σ qty × costMilli / 1000)`. `sizeId` picks a size's own
 * recipe; without it the item's default size is costed. 0 without a recipe.
 */
export function recipeCost(data: RestaurantData, itemId: string, sizeId?: string | null, branchId: string = data.activeBranchId): Baisa {
  const item = findMenuItem(data, itemId);
  const size = sizeId ?? (item ? resolveSize(item)?.id : undefined);
  const recipe = findRecipe(data.recipes, itemId, size);
  return recipe ? recipeCostOf(recipe.lines, costLookup(data, branchId)) : 0;
}

/** A selling price net of VAT under a VAT mode. */
export function netPrice(price: Baisa, vatable: boolean, vat: VatMode = currentVatMode()): Baisa {
  return vat.vatEnabled && vatable && vat.menuPricesIncludeVat ? splitGross(price, vat.ratePct).net : price;
}

export interface ItemCostingRow {
  itemId: string;
  /** `null` for items that are not sold in sizes. */
  sizeId: string | null;
  categoryId: string;
  name_ar: string;
  name_en: string;
  sizeName_ar?: string;
  sizeName_en?: string;
  /** Menu price as listed. */
  price: Baisa;
  /** Menu price net of VAT. */
  priceNet: Baisa;
  cost: Baisa;
  /** priceNet − cost. */
  margin: Baisa;
  /** cost ÷ priceNet × 100. */
  foodCostPct: number;
  /** Food cost is above `FOOD_COST_TARGET_PCT`. */
  overTarget: boolean;
  hasRecipe: boolean;
}

/** Price, cost, margin and food-cost % of every item on the menu and each of its sizes, flagged when above the 35% target. */
export function itemCosting(data: RestaurantData, vat: VatMode = currentVatMode(), branchId: string = data.activeBranchId): ItemCostingRow[] {
  const costOf = costLookup(data, branchId);
  const rows: ItemCostingRow[] = [];
  for (const item of data.items) {
    if (item.active === false) continue;
    const variants = item.sizes?.length ? item.sizes.map((s) => ({ size: s, price: s.price })) : [{ size: undefined, price: item.price }];
    for (const { size, price } of variants) {
      const recipe = findRecipe(data.recipes, item.id, size?.id);
      const cost = recipe ? recipeCostOf(recipe.lines, costOf) : 0;
      const priceNet = netPrice(price, item.vatable, vat);
      const foodCostPct = ratioPct(cost, priceNet);
      const row: ItemCostingRow = {
        itemId: item.id,
        sizeId: size?.id ?? null,
        categoryId: item.categoryId,
        name_ar: item.name_ar,
        name_en: item.name_en,
        price,
        priceNet,
        cost,
        margin: priceNet - cost,
        foodCostPct,
        overTarget: foodCostPct > FOOD_COST_TARGET_PCT,
        hasRecipe: !!recipe,
      };
      if (size) {
        row.sizeName_ar = size.name_ar;
        row.sizeName_en = size.name_en;
      }
      rows.push(row);
    }
  }
  return rows;
}

/* -------------------------------------------------------------------------- */
/*  Sales analytics                                                           */
/* -------------------------------------------------------------------------- */

export interface DayRevenue extends DayTotals {
  date: ISODate;
}

/** Sales totals of a period. */
export function revenueOf(data: RestaurantData, period: Period, branchId: string = data.activeBranchId): DayTotals {
  return totalsOfDays(daysIn(salesIndex(data), branchId, period));
}

/** Today's sales so far: receipts, net revenue, VAT, total and cost of goods. */
export function revenueToday(data: RestaurantData, branchId: string = data.activeBranchId, today: ISODate = todayISO()): DayTotals {
  return totalsOfDay(dayOf(salesIndex(data), branchId, today));
}

/** Sales of each of the last `days` days, oldest first (today last); days without sales are zero rows. */
export function dailyRevenue(data: RestaurantData, days: number, branchId: string = data.activeBranchId, today: ISODate = todayISO()): DayRevenue[] {
  const index = salesIndex(data);
  return datesOf(lastDays(days, today)).map((date) => ({ date, ...totalsOfDay(dayOf(index, branchId, date)) }));
}

/** Average net sale per receipt in a period (today by default); 0 when the period has no net sales. */
export function averageTicket(data: RestaurantData, period: Period = todayPeriod(), branchId: string = data.activeBranchId): Baisa {
  const totals = revenueOf(data, period, branchId);
  return totals.orders > 0 && totals.net > 0 ? Math.round(totals.net / totals.orders) : 0;
}

/** Share of a total in percent, kept between 0 and 100 (a refund of an earlier day can push a row below zero). */
const sharePct = (part: Baisa, whole: Baisa): number => (whole > 0 ? Math.min(100, Math.max(0, ratioPct(part, whole))) : 0);

export interface ModeSales extends DayTotals {
  mode: OrderMode;
  /** Share of the period's net sales, in percent. */
  sharePct: number;
}

/** Sales of a period per order mode (always four rows, in `ORDER_MODES` order). */
export function salesByMode(data: RestaurantData, period: Period, branchId: string = data.activeBranchId): ModeSales[] {
  const days = daysIn(salesIndex(data), branchId, period);
  const rows = ORDER_MODES.map((mode) => ({ mode, ...totalsOfDays(days, mode), sharePct: 0 }));
  const net = rows.reduce((sum, row) => sum + row.net, 0);
  for (const row of rows) row.sharePct = sharePct(row.net, net);
  return rows;
}

export interface ItemSales {
  itemId: string;
  categoryId: string;
  name_ar: string;
  name_en: string;
  qty: number;
  /** Net revenue. */
  net: Baisa;
}

/** Quantity and net revenue of every item sold in a period (items whose only sales were refunded are left out). */
function itemSales(data: RestaurantData, period: Period, branchId: string): Map<string, { qty: number; net: Baisa }> {
  const sold = new Map<string, { qty: number; net: Baisa }>();
  for (const day of daysIn(salesIndex(data), branchId, period)) {
    for (const [itemId, [qty, net]] of day.items) {
      const row = sold.get(itemId);
      if (row) {
        row.qty += qty;
        row.net += net;
      } else sold.set(itemId, { qty, net });
    }
  }
  for (const [itemId, row] of sold) if (row.qty === 0 && row.net === 0) sold.delete(itemId);
  return sold;
}

/** The `n` best-selling dishes of a period by quantity (revenue breaks ties), with their net revenue. */
export function bestSellers(data: RestaurantData, period: Period, n = 10, branchId: string = data.activeBranchId): ItemSales[] {
  const items = new Map(data.items.map((i) => [i.id, i]));
  return Array.from(itemSales(data, period, branchId), ([itemId, { qty, net }]) => {
    const item = items.get(itemId);
    return { itemId, categoryId: item?.categoryId ?? '', name_ar: item?.name_ar ?? itemId, name_en: item?.name_en ?? itemId, qty, net };
  })
    .filter((row) => row.qty > 0) // a dish whose only movement in the period was a refund did not sell
    .sort((a, b) => b.qty - a.qty || b.net - a.net || a.itemId.localeCompare(b.itemId))
    .slice(0, Math.max(0, n));
}

export interface CategorySales {
  categoryId: string;
  name_ar: string;
  name_en: string;
  revenueClass: RevenueClass;
  qty: number;
  net: Baisa;
  sharePct: number;
}

/** Sales of a period per menu category, in menu order (categories without sales included). */
export function salesByCategory(data: RestaurantData, period: Period, branchId: string = data.activeBranchId): CategorySales[] {
  const categoryOf = new Map(data.items.map((i) => [i.id, i.categoryId]));
  const rows = new Map<string, CategorySales>(
    [...data.categories]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => [c.id, { categoryId: c.id, name_ar: c.name_ar, name_en: c.name_en, revenueClass: c.revenueClass, qty: 0, net: 0, sharePct: 0 }]),
  );
  let total = 0;
  for (const [itemId, { qty, net }] of itemSales(data, period, branchId)) {
    const row = rows.get(categoryOf.get(itemId) ?? '');
    total += net;
    if (!row) continue;
    row.qty += qty;
    row.net += net;
  }
  const list = Array.from(rows.values());
  for (const row of list) row.sharePct = sharePct(row.net, total);
  return list;
}

/** Food cost of a period: cost of goods sold ÷ net sales × 100 (0 when the period has no net sales). */
export function foodCostPct(data: RestaurantData, period: Period, branchId: string = data.activeBranchId): number {
  const totals = revenueOf(data, period, branchId);
  return totals.net > 0 ? Math.max(0, ratioPct(totals.cogs, totals.net)) : 0;
}

export interface PeakHours {
  /** Whole weeks covered, ending yesterday. */
  weeks: number;
  period: Period;
  /** `orders[weekday][hour]` — receipts in that weekday-hour over the period. Weekday 0 = Sunday; hour is Oman time. */
  orders: number[][];
  /** `revenue[weekday][hour]` — net revenue in that weekday-hour over the period. */
  revenue: Baisa[][];
  /** `averageOrders[weekday][hour]` — receipts per day in that weekday-hour. */
  averageOrders: number[][];
  maxOrders: number;
  maxRevenue: Baisa;
  /** The busiest weekday-hour, if there were any sales. */
  peak?: { weekday: number; hour: number; orders: number; revenue: Baisa };
}

/**
 * Peak-hour heatmap: a 7 × 24 matrix (weekday × Oman hour) of receipts and
 * net revenue over the last `weeks` complete weeks (the period ends
 * yesterday, so every weekday is counted the same number of times).
 */
export function peakHours(data: RestaurantData, weeks = 8, branchId: string = data.activeBranchId, today: ISODate = todayISO()): PeakHours {
  const span = Math.max(1, Math.floor(weeks));
  const period: Period = { from: addDays(today, -span * 7), to: addDays(today, -1) };
  const orders = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const revenue = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const day of daysIn(salesIndex(data), branchId, period)) {
    const weekday = omanWeekday(day.date);
    for (const [key, [count, net]] of day.cells) {
      const { hour } = cellKeyParts(key);
      orders[weekday]![hour]! += count;
      revenue[weekday]![hour]! += net;
    }
  }
  // An hour that only saw the refund of an earlier receipt is an idle hour on the heatmap, not a negative one.
  for (let weekday = 0; weekday < 7; weekday++) {
    for (let hour = 0; hour < 24; hour++) {
      if (orders[weekday]![hour]! < 0) orders[weekday]![hour] = 0;
      if (revenue[weekday]![hour]! < 0) revenue[weekday]![hour] = 0;
    }
  }
  let maxOrders = 0;
  let maxRevenue = 0;
  let peak: PeakHours['peak'];
  for (let weekday = 0; weekday < 7; weekday++) {
    for (let hour = 0; hour < 24; hour++) {
      const count = orders[weekday]![hour]!;
      const net = revenue[weekday]![hour]!;
      if (net > maxRevenue) maxRevenue = net;
      if (count > maxOrders) {
        maxOrders = count;
        peak = { weekday, hour, orders: count, revenue: net };
      }
    }
  }
  const result: PeakHours = {
    weeks: span,
    period,
    orders,
    revenue,
    averageOrders: orders.map((row) => row.map((count) => count / span)),
    maxOrders,
    maxRevenue,
  };
  if (peak) result.peak = peak;
  return result;
}

export interface HourSales {
  /** Oman hour, 0–23. */
  hour: number;
  orders: number;
  net: Baisa;
}

/** Today's receipts and net revenue per Oman hour (24 rows). */
export function hourlyToday(data: RestaurantData, branchId: string = data.activeBranchId, today: ISODate = todayISO()): HourSales[] {
  const rows: HourSales[] = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0, net: 0 }));
  const day = dayOf(salesIndex(data), branchId, today);
  if (day) {
    for (const [key, [orders, net]] of day.cells) {
      const row = rows[cellKeyParts(key).hour]!;
      row.orders += orders;
      row.net += net;
    }
  }
  return rows;
}

export type MenuClass = 'star' | 'plowhorse' | 'puzzle' | 'dog';

export interface MenuEngineeringRow extends ItemSales {
  /** Recipe cost of one portion (default size). */
  unitCost: Baisa;
  /** Average net price achieved − unit cost (list price when nothing was sold). */
  unitMargin: Baisa;
  totalMargin: Baisa;
  /** Share of all portions sold, in percent. */
  mixPct: number;
  /** star = popular and profitable · plowhorse = popular, thin margin · puzzle = profitable, slow · dog = neither. */
  class: MenuClass;
}

export interface MenuEngineering {
  rows: MenuEngineeringRow[];
  /** Contribution margin of the average portion sold — the profitability bar. */
  averageMargin: Baisa;
  /** Share of sales an item needs to count as popular (70% of an equal share), in percent. */
  popularityThresholdPct: number;
}

/**
 * Menu engineering matrix (Kasavana & Smith) of the available items over a
 * period: each item is classed by popularity (its share of portions sold
 * against 70% of an equal share) and profitability (its contribution margin
 * against the average margin of everything sold).
 */
export function menuEngineering(
  data: RestaurantData,
  period: Period,
  branchId: string = data.activeBranchId,
  vat: VatMode = currentVatMode(),
): MenuEngineering {
  const sold = itemSales(data, period, branchId);
  const items = data.items.filter((item) => (item.available && item.active !== false) || sold.has(item.id));
  let totalQty = 0;
  let totalMargin = 0;
  const rows = items.map((item) => {
    const found = sold.get(item.id);
    // More refunded than sold in the period counts as not sold.
    const sales = found && found.qty > 0 ? found : { qty: 0, net: 0 };
    const unitCost = recipeCost(data, item.id, undefined, branchId);
    const listNet = netPrice(resolveSize(item)?.price ?? item.price, item.vatable, vat);
    const unitMargin = sales.qty > 0 ? Math.round(sales.net / sales.qty) - unitCost : listNet - unitCost;
    totalQty += sales.qty;
    totalMargin += unitMargin * sales.qty;
    return {
      itemId: item.id,
      categoryId: item.categoryId,
      name_ar: item.name_ar,
      name_en: item.name_en,
      qty: sales.qty,
      net: sales.net,
      unitCost,
      unitMargin,
      totalMargin: unitMargin * sales.qty,
      mixPct: 0,
      class: 'dog' as MenuClass,
    };
  });
  const averageMargin = totalQty ? Math.round(totalMargin / totalQty) : 0;
  const popularityThresholdPct = rows.length ? (100 / rows.length) * 0.7 : 0;
  for (const row of rows) {
    row.mixPct = ratioPct(row.qty, totalQty);
    const popular = row.mixPct >= popularityThresholdPct && row.qty > 0;
    const profitable = row.unitMargin >= averageMargin;
    row.class = popular ? (profitable ? 'star' : 'plowhorse') : profitable ? 'puzzle' : 'dog';
  }
  rows.sort((a, b) => b.totalMargin - a.totalMargin || a.itemId.localeCompare(b.itemId));
  return { rows, averageMargin, popularityThresholdPct };
}

/* -------------------------------------------------------------------------- */
/*  Inventory                                                                 */
/* -------------------------------------------------------------------------- */

export type StockStatus = 'out' | 'low' | 'ok';

export interface InventoryRow extends Ingredient {
  /** On the shelf (never negative). */
  stockQty: number;
  /** Sold or used beyond the records since the last delivery or count — a stock count is due while it is above 0. */
  shortQty: number;
  minQty: number;
  costMilli: number;
  batches: StockBatch[];
  /** Stock on hand at the current cost rate. */
  value: Baisa;
  /** `out`: nothing on the shelf · `low`: at or below the reorder point · `ok`. */
  status: StockStatus;
  /** Earliest expiry date among the lots that have not expired yet. */
  nextExpiry?: ISODate;
  /** Quantity sitting in lots that are past their date. */
  expiredQty: number;
}

function inventoryRow(ingredient: Ingredient, stock: StockItem, today: ISODate): InventoryRow {
  let nextExpiry: ISODate | undefined;
  let expiredQty = 0;
  for (const batch of stock.batches) {
    if (!batch.expiryDate) continue;
    if (batch.expiryDate < today) expiredQty += batch.qty;
    else if (!nextExpiry || batch.expiryDate < nextExpiry) nextExpiry = batch.expiryDate;
  }
  const row: InventoryRow = {
    ...ingredient,
    stockQty: stock.stockQty,
    shortQty: shortOf(stock),
    minQty: stock.minQty,
    costMilli: stock.costMilli,
    batches: stock.batches,
    value: ingredientCost(stock.stockQty, stock.costMilli),
    status: stock.stockQty <= 0 ? 'out' : stock.stockQty <= stock.minQty ? 'low' : 'ok',
    expiredQty: roundQty(expiredQty),
  };
  if (nextExpiry) row.nextExpiry = nextExpiry;
  return row;
}

/** Every ingredient with its stock, cost rate, lots, value and status in a branch. */
export function inventoryRows(data: RestaurantData, branchId: string = data.activeBranchId, today: ISODate = todayISO()): InventoryRow[] {
  return data.ingredients.map((ingredient) => inventoryRow(ingredient, stockRow(data, branchId, ingredient.id), today));
}

/** Active ingredients at or below their reorder point, the most depleted first. */
export function lowStockIngredients(data: RestaurantData, branchId: string = data.activeBranchId, today: ISODate = todayISO()): InventoryRow[] {
  return inventoryRows(data, branchId, today)
    .filter((row) => row.active && row.minQty > 0 && row.stockQty <= row.minQty)
    .sort((a, b) => a.stockQty / a.minQty - b.stockQty / b.minQty || a.id.localeCompare(b.id));
}

export interface BatchAlert {
  ingredient: Ingredient;
  batch: StockBatch;
  /** Days until the lot expires (negative = already expired). */
  daysLeft: number;
  /** `expired`, `critical` (today or tomorrow), `warning` (later). */
  status: ExpiryStatus;
  /** Value of the lot at the current cost rate. */
  value: Baisa;
}

function batchAlerts(data: RestaurantData, branchId: string, today: ISODate, keep: (daysLeft: number) => boolean): BatchAlert[] {
  const alerts: BatchAlert[] = [];
  for (const stock of data.stock) {
    if (stock.branchId !== branchId) continue;
    const ingredient = findIngredient(data, stock.ingredientId);
    if (!ingredient) continue;
    for (const batch of stock.batches) {
      if (!batch.expiryDate) continue;
      const daysLeft = daysBetween(today, batch.expiryDate);
      if (!keep(daysLeft)) continue;
      alerts.push({
        ingredient,
        batch,
        daysLeft,
        status: daysLeft < 0 ? 'expired' : daysLeft <= 1 ? 'critical' : 'warning',
        value: ingredientCost(batch.qty, stock.costMilli),
      });
    }
  }
  return alerts.sort((a, b) => a.daysLeft - b.daysLeft || a.ingredient.id.localeCompare(b.ingredient.id) || a.batch.id.localeCompare(b.batch.id));
}

/** Lots that expire within `withinDays` days (today included, expired lots excluded), the soonest first. */
export function expiringBatches(data: RestaurantData, withinDays: number, branchId: string = data.activeBranchId, today: ISODate = todayISO()): BatchAlert[] {
  return batchAlerts(data, branchId, today, (daysLeft) => daysLeft >= 0 && daysLeft <= withinDays);
}

/** Lots that are past their expiry date and still on the shelf (discard them with `discardExpiredBatches`). */
export function expiredBatches(data: RestaurantData, branchId: string = data.activeBranchId, today: ISODate = todayISO()): BatchAlert[] {
  return batchAlerts(data, branchId, today, (daysLeft) => daysLeft < 0);
}

/** Value of the stock on hand in a branch, in total and per ingredient category. */
export function stockValue(data: RestaurantData, branchId: string = data.activeBranchId): { total: Baisa; byCategory: Record<IngredientCategory, Baisa> } {
  const byCategory = Object.fromEntries(INGREDIENT_CATEGORIES.map((c) => [c, 0])) as Record<IngredientCategory, Baisa>;
  let total = 0;
  for (const stock of data.stock) {
    if (stock.branchId !== branchId) continue;
    const ingredient = findIngredient(data, stock.ingredientId);
    if (!ingredient) continue;
    const value = ingredientCost(stock.stockQty, stock.costMilli);
    byCategory[ingredient.category] += value;
    total += value;
  }
  return { total, byCategory };
}

export interface IngredientUsageRow {
  ingredientId: string;
  name_ar: string;
  name_en: string;
  unit: IngredientUnit;
  category: IngredientCategory;
  /** Theoretical quantity used, in base units. */
  qty: number;
  /** At the current cost rate. */
  cost: Baisa;
}

/**
 * Theoretical ingredient usage of a period: every portion sold, exploded
 * through the recipe of the item's default size (modifiers are not counted).
 * Compare it with purchases and stock counts to spot over-portioning.
 * Largest cost first.
 */
export function ingredientUsage(data: RestaurantData, period: Period, branchId: string = data.activeBranchId): IngredientUsageRow[] {
  const usage: Usage = new Map();
  for (const [itemId, { qty }] of itemSales(data, period, branchId)) {
    if (qty <= 0) continue;
    const item = findMenuItem(data, itemId);
    addUsage(usage, portionUsage(data, itemId, item ? resolveSize(item)?.id : undefined, [], qty));
  }
  const costOf = costLookup(data, branchId);
  const rows: IngredientUsageRow[] = [];
  for (const [ingredientId, qty] of usage) {
    const ingredient = findIngredient(data, ingredientId);
    if (!ingredient) continue;
    rows.push({
      ingredientId,
      name_ar: ingredient.name_ar,
      name_en: ingredient.name_en,
      unit: ingredient.unit,
      category: ingredient.category,
      qty,
      cost: ingredientCost(qty, costOf(ingredientId)),
    });
  }
  return rows.sort((a, b) => b.cost - a.cost || a.ingredientId.localeCompare(b.ingredientId));
}

/** Food made for a refunded receipt and not returned to stock: written off to the ledger's wastage line. */
export interface RefundWriteOff {
  orderId: string;
  orderNumber: string;
  receiptNo: string | null;
  /** When the receipt was refunded (the ledger posting's date). */
  at: ISODateTime;
  /** Recipe cost of what was sold on the receipt. */
  cost: Baisa;
}

/**
 * Refunds of a period whose food was written off (not restocked), newest first. Together with the wastage
 * register these are the ledger's `WASTAGE` postings, so screens that show both agree with the P&L.
 */
export function refundWriteOffs(data: RestaurantData, period: Period, branchId: string = data.activeBranchId): RefundWriteOff[] {
  const rows: RefundWriteOff[] = [];
  for (const order of data.orders) {
    if (order.branchId !== branchId || !order.refund || order.refund.restocked || !order.cogs) continue;
    const date = toOmanDate(order.refund.at);
    if (date < period.from || date > period.to) continue;
    rows.push({ orderId: order.id, orderNumber: order.number, receiptNo: order.receiptNo ?? null, at: order.refund.at, cost: order.cogs });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

export interface WastageSummary {
  /** Total cost written off: the register's entries plus the food of refunded receipts (the ledger's wastage line). */
  total: Baisa;
  /** Cost of the register's entries alone. */
  registered: Baisa;
  /** Entries in the wastage register. */
  count: number;
  /** Refunded receipts whose food was written off rather than returned to stock. */
  refunds: { count: number; cost: Baisa };
  /** One row per reason (all seven, in `WASTAGE_REASONS` order). */
  byReason: { reason: WastageReason; count: number; cost: Baisa }[];
  /** Ingredients written off, the costliest first. */
  byIngredient: { ingredientId: string; name_ar: string; name_en: string; unit: IngredientUnit; qty: number; cost: Baisa }[];
}

/** Wastage of a period by reason and by ingredient (prepared dishes are counted by the ingredients they used). */
export function wastageSummary(data: RestaurantData, period: Period, branchId: string = data.activeBranchId): WastageSummary {
  const byReason = new Map(WASTAGE_REASONS.map((reason) => [reason, { reason, count: 0, cost: 0 }]));
  const byIngredient = new Map<string, { qty: number; cost: Baisa }>();
  let total = 0;
  let count = 0;
  for (const entry of data.wastage) {
    if (entry.branchId !== branchId) continue;
    const date = toOmanDate(entry.at);
    if (date < period.from || date > period.to) continue;
    total += entry.cost;
    count += 1;
    const reason = byReason.get(entry.reason)!;
    reason.count += 1;
    reason.cost += entry.cost;
    for (const component of entry.components) {
      const row = byIngredient.get(component.ingredientId);
      if (row) {
        row.qty = roundQty(row.qty + component.qty);
        row.cost += component.cost;
      } else byIngredient.set(component.ingredientId, { qty: component.qty, cost: component.cost });
    }
  }
  const refunds = refundWriteOffs(data, period, branchId);
  const refundCost = refunds.reduce((sum, row) => sum + row.cost, 0);
  return {
    total: total + refundCost,
    registered: total,
    count,
    refunds: { count: refunds.length, cost: refundCost },
    byReason: Array.from(byReason.values()),
    byIngredient: Array.from(byIngredient, ([ingredientId, { qty, cost }]) => {
      const ingredient = findIngredient(data, ingredientId);
      return {
        ingredientId,
        name_ar: ingredient?.name_ar ?? ingredientId,
        name_en: ingredient?.name_en ?? ingredientId,
        unit: ingredient?.unit ?? ('pcs' as IngredientUnit),
        qty,
        cost,
      };
    }).sort((a, b) => b.cost - a.cost || a.ingredientId.localeCompare(b.ingredientId)),
  };
}

/** Amount still owed on a restock invoice. */
export function restockBalance(invoice: RestockInvoice): Baisa {
  return invoice.total - invoice.payments.reduce((sum, p) => sum + p.amount, 0);
}

/** Restock invoices that are not fully paid, oldest first, with the total owed to suppliers. */
export function supplierPayables(data: RestaurantData, branchId: string = data.activeBranchId): { total: Baisa; invoices: RestockInvoice[] } {
  const invoices = data.restocks
    .filter((r) => r.branchId === branchId && r.paymentStatus !== 'paid')
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  return { total: invoices.reduce((sum, r) => sum + restockBalance(r), 0), invoices };
}

/* -------------------------------------------------------------------------- */
/*  Shift                                                                     */
/* -------------------------------------------------------------------------- */

/** The open shift of a branch, if any. */
export function currentShift(data: RestaurantData, branchId: string = data.activeBranchId): Shift | undefined {
  return data.shifts.find((s) => s.branchId === branchId && s.status === 'open');
}

/** Closed shifts of a branch, the most recent first. */
export function closedShifts(data: RestaurantData, branchId: string = data.activeBranchId): Shift[] {
  return data.shifts
    .filter((s) => s.branchId === branchId && s.status === 'closed')
    .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''));
}

/**
 * Running totals of a shift: receipts, sales, discounts, VAT, takings per
 * tender, refunds, voids and drawer movements. Deliberately WITHOUT the
 * expected cash — the end-of-shift count is blind. For a closed shift these
 * are the figures frozen in its Z-report.
 */
export function shiftRunningTotals(data: RestaurantData, shiftId: string): ShiftTotals | null {
  const shift = findShift(data, shiftId);
  if (!shift) return null;
  if (shift.status === 'closed' && shift.zReport) {
    const {
      shiftNumber: _n,
      branchId: _b,
      cashierId: _c,
      openedAt: _o,
      closedAt: _x,
      closedBy: _y,
      openingFloat: _f,
      cashSales: _s,
      cashRefunds: _r,
      expectedCash: _e,
      countedCash: _k,
      variance: _v,
      openOrdersAtClose: _a,
      forceApprovedBy: _p,
      ...totals
    } = shift.zReport;
    return totals;
  }
  return computeShiftTotals(data, shift);
}

/** The Z-report of a closed shift — `null` while the shift is open (expected cash is never revealed before the count). */
export function zReport(data: RestaurantData, shiftId: string): ZReport | null {
  const shift = findShift(data, shiftId);
  return shift?.status === 'closed' ? (shift.zReport ?? null) : null;
}

/* -------------------------------------------------------------------------- */
/*  Compliance                                                                */
/* -------------------------------------------------------------------------- */

export interface ComplianceAlert {
  doc: ComplianceDoc;
  /** Days until expiry (negative = expired). */
  daysLeft: number;
  /** `expired`, `critical` (≤ 7 days), `warning` (≤ 30 days) or `ok`. */
  status: ExpiryStatus;
}

const complianceStatus = (daysLeft: number): ExpiryStatus => (daysLeft < 0 ? 'expired' : daysLeft <= 7 ? 'critical' : daysLeft <= 30 ? 'warning' : 'ok');

/** Every compliance document of a branch with its days left and expiry status, the soonest to expire first. */
export function complianceDocs(data: RestaurantData, branchId: string = data.activeBranchId, today: ISODate = todayISO()): ComplianceAlert[] {
  return data.compliance
    .filter((doc) => doc.branchId === branchId)
    .map((doc) => {
      const daysLeft = daysBetween(today, doc.expiryDate);
      return { doc, daysLeft, status: complianceStatus(daysLeft) };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft || a.doc.id.localeCompare(b.doc.id));
}

/**
 * Renewal alerts: documents that have expired or expire within `withinDays`
 * days (municipal licence, tenancy contract, health cards …), sorted by
 * expiry, each with its `expiryStatus`.
 */
export function complianceAlerts(data: RestaurantData, withinDays = 60, branchId: string = data.activeBranchId, today: ISODate = todayISO()): ComplianceAlert[] {
  return complianceDocs(data, branchId, today).filter((alert) => alert.daysLeft <= withinDays);
}
