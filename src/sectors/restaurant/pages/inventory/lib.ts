/**
 * Presentation helpers of the kitchen module (recipes, inventory, wastage, restock): smart units, cost rates,
 * recipe drafts, stock movements of an ingredient, wastage slices and reorder suggestions.
 *
 * Everything here is pure and reads the data layer only through its exported selectors and arithmetic; the
 * store actions stay the only writers.
 */
import type { AuditEntry } from '@/core/audit';
import { addDays, startOfMonth, toOmanDate, todayISO } from '@/core/date';
import { ltr } from '@/core/i18n';
import { ratioPct } from '@/core/money';
import type { Baisa, ISODate, ISODateTime } from '@/core/types';
import {
  FOOD_COST_TARGET_PCT,
  datesOf,
  ingredientUsage,
  lastDays,
  lineUsage,
  movingAverageCostMilli,
  netPrice,
  recipeCostOf,
  type Ingredient,
  type IngredientUnit,
  type InventoryRow,
  type MilliBaisa,
  type Period,
  type RecipeLine,
  type RestaurantData,
  type RestockInvoice,
  type VatMode,
  type WastageEntry,
  type WastageReason,
} from '@/sectors/restaurant/data';

/** Lots expiring within this many days count as "expiring" on the inventory screens and the sidebar badge. */
export const EXPIRY_ALERT_DAYS = 3;

/* -------------------------------------------------------------------------- */
/*  Units                                                                     */
/* -------------------------------------------------------------------------- */

/** A unit a quantity is shown or typed in: the base units plus the kilogram and the litre. */
export type DisplayUnit = 'g' | 'kg' | 'ml' | 'l' | 'pcs';

/** The large unit of a base unit: grams → kilograms, millilitres → litres, pieces stay pieces. */
export function bigUnitOf(unit: IngredientUnit): DisplayUnit {
  return unit === 'g' ? 'kg' : unit === 'ml' ? 'l' : 'pcs';
}

/** Units a quantity of an ingredient can be typed in, small first. */
export function unitChoices(unit: IngredientUnit): DisplayUnit[] {
  return unit === 'g' ? ['g', 'kg'] : unit === 'ml' ? ['ml', 'l'] : ['pcs'];
}

const FACTOR: Record<DisplayUnit, number> = { g: 1, kg: 1000, ml: 1, l: 1000, pcs: 1 };

/** A quantity in base units, expressed in a display unit. */
export function toDisplay(qty: number, display: DisplayUnit): number {
  return round3(qty / FACTOR[display]);
}

/** A typed quantity in a display unit, back in base units (3 decimals, as the stock keeps them). */
export function fromDisplay(value: number, display: DisplayUnit): number {
  return round3(value * FACTOR[display]);
}

function round3(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

/** The unit a quantity reads best in: kilograms / litres from 1,000 base units up. */
export function displayUnitFor(qty: number, unit: IngredientUnit): DisplayUnit {
  return unit !== 'pcs' && Math.abs(qty) >= 1000 ? bigUnitOf(unit) : unit;
}

/** Digits kept after the point: fewer as the number grows, so `12.35 kg`, `2.6 kg`, `0.03 g`. */
function decimalsFor(value: number): number {
  const abs = Math.abs(value);
  return abs >= 100 ? 1 : abs >= 10 ? 2 : 3;
}

const plain = (value: number, maxDecimals: number): string =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals }).format(value);

/** A stock quantity as a number and the unit it reads best in: `2600 g` → `{ text: '2.6', unit: 'kg' }`. */
export function smartQty(qty: number, unit: IngredientUnit): { value: number; text: string; unit: DisplayUnit } {
  const display = displayUnitFor(qty, unit);
  const value = toDisplay(qty, display);
  return { value, text: plain(value, decimalsFor(value)), unit: display };
}

/** A quantity as text in a fixed unit (no unit switch), for inputs and CSV cells. */
export function qtyText(qty: number): string {
  return plain(qty, 3);
}

/**
 * Cost rate of an ingredient per kilogram, litre or piece. `costMilli` is thousandths of a baisa per base unit,
 * so the rate per kilogram / litre is exactly `costMilli` baisa; a piece costs `costMilli / 1000` baisa, which
 * can carry a fraction of a baisa (a sheet of wrap paper at 7.5 baisa).
 */
export function unitRate(costMilli: MilliBaisa, unit: IngredientUnit): { per: DisplayUnit; baisa: number; text: string } {
  const per = bigUnitOf(unit);
  const baisa = unit === 'pcs' ? costMilli / 1000 : costMilli;
  const rials = baisa / 1000;
  return { per, baisa, text: plainFixed(rials, Number.isInteger(baisa) ? 3 : 4) };
}

function plainFixed(value: number, decimals: number): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
}

/**
 * A rate as the settings screen writes it: whole numbers without decimals, others with up to two
 * (`5%`, `7.5%`), kept left to right so the sign stays after the number inside an Arabic sentence.
 */
export function rateText(ratePct: number): string {
  return ltr(`${plain(ratePct, 2)}%`);
}

/** A percentage with a fixed number of decimals, kept left to right inside an Arabic sentence (`57.6%`). */
export function pctText(value: number, decimals = 1): string {
  return ltr(`${plainFixed(value, decimals)}%`);
}

/* -------------------------------------------------------------------------- */
/*  Periods                                                                   */
/* -------------------------------------------------------------------------- */

export type PeriodPreset = '7' | '14' | '30' | 'month' | 'custom';
export const PERIOD_PRESETS: readonly PeriodPreset[] = ['7', '14', '30', 'month', 'custom'];

/** The period a preset stands for; a custom range is put in order and never reaches past today. */
export function presetPeriod(preset: PeriodPreset, today: ISODate = todayISO(), custom?: { from: ISODate | ''; to: ISODate | '' }): Period {
  if (preset === 'month') return { from: startOfMonth(today), to: today };
  if (preset === 'custom') {
    const to = custom?.to && custom.to <= today ? custom.to : today;
    const from = custom?.from && custom.from <= to ? custom.from : addDays(to, -13);
    return { from, to };
  }
  return lastDays(Number(preset), today);
}

/** Day and month of a calendar date for a chart axis: `2026-12-13` → `13/12` (the same in both languages). */
export function dayLabel(date: ISODate): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/* -------------------------------------------------------------------------- */
/*  Recipe drafts                                                             */
/* -------------------------------------------------------------------------- */

/** One row of the recipe editor: an ingredient and a quantity in its base unit, both possibly still empty. */
export interface DraftLine {
  key: string;
  ingredientId: string | null;
  qty: number | null;
}

let draftSeq = 0;
/** A key for a new editor row (stable for the life of the row). */
export const draftKey = (): string => `line-${++draftSeq}`;

/** Editor rows of a stored recipe. */
export function toDraft(lines: readonly RecipeLine[]): DraftLine[] {
  return lines.map((line) => ({ key: draftKey(), ingredientId: line.ingredientId, qty: line.qty }));
}

/** Why an editor row cannot be saved yet. */
export type DraftProblem = 'ingredient' | 'qty' | 'duplicate';

/** The problem of each editor row (rows that are fine are absent). An option recipe may carry negative quantities. */
export function draftProblems(lines: readonly DraftLine[], allowNegative = false): Map<string, DraftProblem> {
  const problems = new Map<string, DraftProblem>();
  const seen = new Set<string>();
  for (const line of lines) {
    if (!line.ingredientId) problems.set(line.key, 'ingredient');
    else if (seen.has(line.ingredientId)) problems.set(line.key, 'duplicate');
    else if (line.qty === null || !Number.isFinite(line.qty) || line.qty === 0 || (!allowNegative && line.qty < 0)) problems.set(line.key, 'qty');
    if (line.ingredientId) seen.add(line.ingredientId);
  }
  return problems;
}

/** The rows that already make sense, as recipe lines (used for the live cost while the cook is still typing). */
export function draftLines(lines: readonly DraftLine[], allowNegative = false): RecipeLine[] {
  const problems = draftProblems(lines, allowNegative);
  return lines.filter((line) => !problems.has(line.key)).map((line) => ({ ingredientId: line.ingredientId!, qty: line.qty! }));
}

/** Do the editor rows differ from the stored recipe? Order does not matter. */
export function draftChanged(lines: readonly DraftLine[], stored: readonly RecipeLine[]): boolean {
  if (lines.length !== stored.length) return true;
  const byId = new Map(stored.map((line) => [line.ingredientId, line.qty]));
  return lines.some((line) => !line.ingredientId || byId.get(line.ingredientId) !== line.qty);
}

export interface CostingFigures {
  cost: Baisa;
  priceNet: Baisa;
  margin: Baisa;
  /** Margin as a share of the net price, in percent. */
  marginPct: number;
  foodCostPct: number;
  overTarget: boolean;
}

/** Cost, margin and food-cost % of a portion at a menu price. */
export function costingOf(
  lines: readonly RecipeLine[],
  costMilliOf: (ingredientId: string) => MilliBaisa,
  price: Baisa,
  vatable: boolean,
  vat: VatMode,
): CostingFigures {
  const cost = recipeCostOf(lines, costMilliOf);
  const priceNet = netPrice(price, vatable, vat);
  const foodCostPct = ratioPct(cost, priceNet);
  return { cost, priceNet, margin: priceNet - cost, marginPct: ratioPct(priceNet - cost, priceNet), foodCostPct, overTarget: foodCostPct > FOOD_COST_TARGET_PCT };
}

/** Menu prices are set in steps of 50 baisa. */
export const PRICE_STEP: Baisa = 50;

/**
 * The lowest menu price (in steps of 50 baisa) at which a portion's food cost is at or below `targetPct`,
 * with the food cost it then gives. `null` when the portion costs nothing.
 */
export function priceForFoodCost(cost: Baisa, targetPct: number, vatable: boolean, vat: VatMode): { price: Baisa; priceNet: Baisa; foodCostPct: number } | null {
  if (!(cost > 0) || !(targetPct > 0)) return null;
  const netNeeded = Math.ceil((cost * 100) / targetPct);
  const inclusive = vat.vatEnabled && vatable && vat.menuPricesIncludeVat;
  let price = Math.ceil((inclusive ? (netNeeded * (100 + vat.ratePct)) / 100 : netNeeded) / PRICE_STEP) * PRICE_STEP;
  // Splitting a VAT-inclusive price rounds to the baisa: step up until the target really holds.
  for (let guard = 0; guard < 4 && ratioPct(cost, netPrice(price, vatable, vat)) > targetPct; guard++) price += PRICE_STEP;
  const priceNet = netPrice(price, vatable, vat);
  return { price, priceNet, foodCostPct: ratioPct(cost, priceNet) };
}

/**
 * How many portions the stock on the shelf can make: the ingredient that runs out first sets the number.
 * Lots past their date do not count. `null` for a recipe without ingredients.
 */
export function portionsFromStock(
  lines: readonly RecipeLine[],
  stock: ReadonlyMap<string, Pick<InventoryRow, 'stockQty' | 'expiredQty'>>,
): { portions: number; limitingId: string } | null {
  let best: { portions: number; limitingId: string } | null = null;
  for (const line of lines) {
    if (!(line.qty > 0)) continue;
    const row = stock.get(line.ingredientId);
    const usable = row ? Math.max(0, row.stockQty - row.expiredQty) : 0;
    const portions = Math.floor(usable / line.qty + 1e-9);
    if (!best || portions < best.portions) best = { portions, limitingId: line.ingredientId };
  }
  return best;
}

/* -------------------------------------------------------------------------- */
/*  Where an ingredient is used                                               */
/* -------------------------------------------------------------------------- */

export interface RecipeUse {
  key: string;
  kind: 'item' | 'option';
  /** Menu item id for a dish; modifier option id for an add-on. */
  id: string;
  name_ar: string;
  name_en: string;
  /** Portion size or sizes the recipe serves (dishes), or the modifier group (add-ons). */
  detail_ar?: string;
  detail_en?: string;
  /** Portion size to open the recipe editor on. */
  sizeId?: string;
  /** Quantity per portion, in the ingredient's base unit (negative when an add-on takes the ingredient out). */
  qty: number;
  /** The dish is off the menu. */
  retired: boolean;
}

/** Every recipe and add-on that uses an ingredient: dishes first, in menu order. */
export function recipesUsing(data: Pick<RestaurantData, 'recipes' | 'items' | 'modifierGroups' | 'categories'>, ingredientId: string): RecipeUse[] {
  const uses: RecipeUse[] = [];
  const categoryOrder = new Map(data.categories.map((category) => [category.id, category.sortOrder]));
  const items = [...data.items].sort(
    (a, b) => (categoryOrder.get(a.categoryId) ?? 0) - (categoryOrder.get(b.categoryId) ?? 0) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
  );
  for (const item of items) {
    for (const recipe of data.recipes) {
      if (recipe.itemId !== item.id) continue;
      const line = recipe.lines.find((l) => l.ingredientId === ingredientId);
      if (!line) continue;
      const size = recipe.sizeId ? item.sizes?.find((s) => s.id === recipe.sizeId) : undefined;
      // A recipe of a size the item is no longer sold in is dead weight, not a use.
      if (recipe.sizeId && !size) continue;
      // The general recipe serves the sizes that have none of their own; with none left it is not used either.
      const served =
        recipe.sizeId === null && item.sizes?.length
          ? item.sizes.filter((s) => !data.recipes.some((r) => r.itemId === item.id && r.sizeId === s.id))
          : [];
      if (recipe.sizeId === null && item.sizes?.length && served.length === 0) continue;
      const use: RecipeUse = {
        key: `${item.id}:${recipe.sizeId ?? ''}`,
        kind: 'item',
        id: item.id,
        name_ar: item.name_ar,
        name_en: item.name_en,
        qty: line.qty,
        retired: item.active === false,
      };
      if (size) {
        use.detail_ar = size.name_ar;
        use.detail_en = size.name_en;
        use.sizeId = size.id;
      } else if (served.length > 0) {
        use.detail_ar = served.map((s) => s.name_ar).join(' / ');
        use.detail_en = served.map((s) => s.name_en).join(' / ');
        use.sizeId = served[0]!.id;
      }
      uses.push(use);
    }
  }
  for (const group of data.modifierGroups) {
    for (const option of group.options) {
      const line = option.recipe?.find((l) => l.ingredientId === ingredientId);
      if (!line) continue;
      uses.push({
        key: `opt:${option.id}`,
        kind: 'option',
        id: option.id,
        name_ar: option.name_ar,
        name_en: option.name_en,
        detail_ar: group.name_ar,
        detail_en: group.name_en,
        qty: line.qty,
        retired: false,
      });
    }
  }
  return uses;
}

/* -------------------------------------------------------------------------- */
/*  Stock movements of an ingredient                                          */
/* -------------------------------------------------------------------------- */

export type MovementKind = 'sale' | 'restock' | 'wastage' | 'count' | 'return';

export interface StockMovement {
  key: string;
  kind: MovementKind;
  /** When it happened (sort key). */
  at: ISODateTime;
  date: ISODate;
  /** Change of the stock in base units: negative out, positive in. */
  qty: number;
  /** Document number: restock invoice, wastage entry. */
  ref?: string;
  /** Employee id. */
  by?: string;
  /** Receipts that used the ingredient (sales of one day are one movement). */
  receipts?: number;
  reason?: WastageReason;
  supplier_ar?: string;
  supplier_en?: string;
  /** Prepared dish that was wasted, when the ingredient left the shelf inside one. */
  dish_ar?: string;
  dish_en?: string;
  note?: string;
  /** Stock count: quantity on the books before and after. */
  before?: number;
  after?: number;
}

const round = (qty: number) => Math.round(qty * 1000) / 1000;

/**
 * What moved an ingredient's stock in a branch, newest first: the sales of each day still held as receipts
 * (through today's recipes, sizes and add-ons included), supplier deliveries, wastage entries, goods put back
 * by a refund, and stock counts (from the audit trail, where the count is recorded with its figures).
 */
export function ingredientMovements(
  data: Pick<RestaurantData, 'orders' | 'restocks' | 'wastage' | 'recipes' | 'modifierGroups' | 'items' | 'activeBranchId'>,
  ingredientId: string,
  auditEntries: readonly AuditEntry[] = [],
  branchId: string = data.activeBranchId,
): StockMovement[] {
  const movements: StockMovement[] = [];

  const sales = new Map<ISODate, { qty: number; receipts: number; at: ISODateTime }>();
  for (const order of data.orders) {
    if (order.branchId !== branchId || !order.paidAt || !(order.status === 'paid' || order.refund)) continue;
    let used = 0;
    for (const line of order.lines) {
      if (line.status === 'void') continue;
      used += lineUsage(data, line).get(ingredientId) ?? 0;
    }
    if (!(used > 0)) continue;
    const date = toOmanDate(order.paidAt);
    const day = sales.get(date);
    if (day) {
      day.qty += used;
      day.receipts += 1;
      if (order.paidAt > day.at) day.at = order.paidAt;
    } else sales.set(date, { qty: used, receipts: 1, at: order.paidAt });
    if (order.refund?.restocked) {
      movements.push({ key: `return:${order.id}`, kind: 'return', at: order.refund.at, date: toOmanDate(order.refund.at), qty: round(used), ref: order.receiptNo ?? order.number });
    }
  }
  for (const [date, day] of sales) movements.push({ key: `sale:${date}`, kind: 'sale', at: day.at, date, qty: -round(day.qty), receipts: day.receipts });

  for (const invoice of data.restocks) {
    if (invoice.branchId !== branchId) continue;
    let qty = 0;
    for (const line of invoice.lines) if (line.ingredientId === ingredientId) qty += line.qty;
    if (!(qty > 0)) continue;
    movements.push({
      key: `restock:${invoice.id}`,
      kind: 'restock',
      at: invoice.createdAt,
      date: invoice.date,
      qty: round(qty),
      ref: invoice.number,
      by: invoice.receivedBy,
      supplier_ar: invoice.supplierName_ar,
      supplier_en: invoice.supplierName_en,
    });
  }

  for (const entry of data.wastage) {
    if (entry.branchId !== branchId) continue;
    let qty = 0;
    for (const component of entry.components) if (component.ingredientId === ingredientId) qty += component.qty;
    if (!(qty > 0)) continue;
    const movement: StockMovement = { key: `wastage:${entry.id}`, kind: 'wastage', at: entry.at, date: toOmanDate(entry.at), qty: -round(qty), ref: entry.number, by: entry.by, reason: entry.reason };
    if (entry.note) movement.note = entry.note;
    if (entry.menuItemId) {
      const item = data.items.find((i) => i.id === entry.menuItemId);
      if (item) {
        movement.dish_ar = item.name_ar;
        movement.dish_en = item.name_en;
      }
    }
    movements.push(movement);
  }

  for (const entry of auditEntries) {
    if (entry.workspace !== 'restaurant' || entry.action !== 'stock' || entry.entity !== 'ingredient' || entry.entityId !== ingredientId) continue;
    const before = entry.meta?.before;
    const after = entry.meta?.after;
    if (typeof before !== 'number' || typeof after !== 'number') continue;
    const branch = entry.meta?.branch;
    if (typeof branch === 'string' && branch !== branchId) continue;
    const movement: StockMovement = { key: `count:${entry.seq}`, kind: 'count', at: entry.at, date: toOmanDate(entry.at), qty: round(after - before), by: entry.actorId, before, after };
    const note = entry.meta?.note;
    if (typeof note === 'string' && note) movement.note = note;
    movements.push(movement);
  }

  return movements.sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
}

/** Theoretical usage of an ingredient on each of the last `days` days (oldest first, today last), in base units. */
export function dailyUsage(data: RestaurantData, ingredientId: string, days = 7, today: ISODate = todayISO()): { date: ISODate; qty: number }[] {
  return datesOf(lastDays(days, today)).map((date) => ({
    date,
    qty: ingredientUsage(data, { from: date, to: date }).find((row) => row.ingredientId === ingredientId)?.qty ?? 0,
  }));
}

/* -------------------------------------------------------------------------- */
/*  Wastage                                                                   */
/* -------------------------------------------------------------------------- */

export interface WastageFilter {
  period: Period;
  reason: WastageReason | 'all';
  /** Only what was written off of this ingredient (also inside prepared dishes). */
  ingredientId: string | null;
}

export interface WastageRow {
  entry: WastageEntry;
  date: ISODate;
  /** Cost counted under the filter: the whole entry, or only the chosen ingredient's part of it. */
  cost: Baisa;
}

/** Wastage entries of a branch under a filter, newest first. */
export function wastageRows(data: Pick<RestaurantData, 'wastage' | 'activeBranchId'>, filter: WastageFilter, branchId: string = data.activeBranchId): WastageRow[] {
  const rows: WastageRow[] = [];
  for (const entry of data.wastage) {
    if (entry.branchId !== branchId) continue;
    const date = toOmanDate(entry.at);
    if (date < filter.period.from || date > filter.period.to) continue;
    if (filter.reason !== 'all' && entry.reason !== filter.reason) continue;
    let cost = entry.cost;
    if (filter.ingredientId) {
      const parts = entry.components.filter((component) => component.ingredientId === filter.ingredientId);
      if (parts.length === 0) continue;
      cost = parts.reduce((sum, part) => sum + part.cost, 0);
    }
    rows.push({ entry, date, cost });
  }
  return rows.sort((a, b) => b.entry.at.localeCompare(a.entry.at) || b.entry.number.localeCompare(a.entry.number));
}

/** Wastage cost of each day of a period (dense, oldest first). */
export function wastageByDay(rows: readonly WastageRow[], period: Period): { date: ISODate; cost: Baisa; count: number }[] {
  const days = new Map(datesOf(period).map((date) => [date, { date, cost: 0, count: 0 }]));
  for (const row of rows) {
    const day = days.get(row.date);
    if (!day) continue;
    day.cost += row.cost;
    day.count += 1;
  }
  return Array.from(days.values());
}

/** Wastage cost per reason, the costliest first (reasons without wastage are left out). */
export function wastageByReason(rows: readonly WastageRow[]): { reason: WastageReason; cost: Baisa; count: number }[] {
  const reasons = new Map<WastageReason, { reason: WastageReason; cost: Baisa; count: number }>();
  for (const row of rows) {
    const found = reasons.get(row.entry.reason);
    if (found) {
      found.cost += row.cost;
      found.count += 1;
    } else reasons.set(row.entry.reason, { reason: row.entry.reason, cost: row.cost, count: 1 });
  }
  return Array.from(reasons.values()).sort((a, b) => b.cost - a.cost || a.reason.localeCompare(b.reason));
}

/* -------------------------------------------------------------------------- */
/*  Restock                                                                   */
/* -------------------------------------------------------------------------- */

export interface KnownSupplier {
  key: string;
  name_ar: string;
  name_en: string;
  invoices: number;
  lastDate: ISODate;
}

/** Suppliers the branch has bought from, the most recent first. */
export function knownSuppliers(restocks: readonly RestockInvoice[], branchId: string): KnownSupplier[] {
  const suppliers = new Map<string, KnownSupplier>();
  for (const invoice of restocks) {
    if (invoice.branchId !== branchId) continue;
    const key = invoice.supplierName_en.trim().toLowerCase();
    const found = suppliers.get(key);
    if (found) {
      found.invoices += 1;
      if (invoice.date > found.lastDate) found.lastDate = invoice.date;
    } else suppliers.set(key, { key, name_ar: invoice.supplierName_ar, name_en: invoice.supplierName_en, invoices: 1, lastDate: invoice.date });
  }
  return Array.from(suppliers.values()).sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.name_en.localeCompare(b.name_en));
}

/** The latest delivery of an ingredient: who supplied it, when and at what cost rate. */
export function lastPurchase(
  restocks: readonly RestockInvoice[],
  ingredientId: string,
  branchId: string,
): { invoice: RestockInvoice; costMilli: MilliBaisa } | undefined {
  let best: { invoice: RestockInvoice; costMilli: MilliBaisa } | undefined;
  for (const invoice of restocks) {
    if (invoice.branchId !== branchId) continue;
    const line = invoice.lines.find((l) => l.ingredientId === ingredientId);
    if (!line) continue;
    if (!best || invoice.date > best.invoice.date || (invoice.date === best.invoice.date && invoice.createdAt > best.invoice.createdAt)) {
      best = { invoice, costMilli: line.costMilli };
    }
  }
  return best;
}

export interface ReorderSuggestion {
  row: InventoryRow;
  /** Level to restock to: twice the reorder point. */
  parQty: number;
  packs: number;
  /** `packs` × the purchase pack, in base units. */
  orderQty: number;
  /** `packs` × the pack price rounded to the baisa — exactly what the invoice it starts is prefilled with. */
  estimatedCost: Baisa;
}

/** Price of one purchase pack at a cost rate (milli-baisa per base unit), to the baisa; `null` without a rate. */
export function packCostAt(packQty: number, rateMilli: MilliBaisa): Baisa | null {
  return rateMilli > 0 ? Math.round((packQty * rateMilli) / 1000) : null;
}

/**
 * How much of a low ingredient to order: whole purchase packs that bring the shelf back to twice its reorder
 * point. Priced per pack at `rateMilli` (the restock form passes the price it was last bought at, falling back
 * to the average cost), so the estimate and the prefilled invoice agree to the baisa.
 */
export function reorderSuggestion(row: InventoryRow, rateMilli: MilliBaisa = row.costMilli): ReorderSuggestion {
  const parQty = row.minQty * 2;
  const needed = Math.max(0, parQty - row.stockQty + row.shortQty);
  const packs = Math.max(1, Math.ceil(needed / Math.max(row.packQty, 0.001) - 1e-9));
  const orderQty = round(packs * row.packQty);
  return { row, parQty, packs, orderQty, estimatedCost: packs * (packCostAt(row.packQty, rateMilli) ?? 0) };
}

/** One line of the restock form, with the pack helper: `packs` × `packSize` (base units) at `packCost` each. */
export interface RestockDraftLine {
  key: string;
  ingredientId: string | null;
  packs: number | null;
  /** Base units in one pack as delivered. */
  packSize: number | null;
  /** Net cost of one pack. */
  packCost: Baisa | null;
  expiryDate: ISODate | '';
}

/** Quantity received on a form line, in base units (`null` until packs and pack size are typed). */
export function restockLineQty(line: Pick<RestockDraftLine, 'packs' | 'packSize'>): number | null {
  if (line.packs === null || line.packSize === null || !(line.packs > 0) || !(line.packSize > 0)) return null;
  return round(line.packs * line.packSize);
}

/** Net cost of a form line: packs × pack cost, to the baisa. */
export function restockLineCost(line: Pick<RestockDraftLine, 'packs' | 'packCost'>): Baisa | null {
  if (line.packs === null || line.packCost === null || !(line.packs > 0) || line.packCost < 0) return null;
  return Math.round(line.packs * line.packCost);
}

export type RestockLineProblem = 'ingredient' | 'qty' | 'cost' | 'expiry';

/** What is still missing on each line of the restock form (lines that are complete are absent). */
export function restockLineProblems(lines: readonly RestockDraftLine[], date: ISODate): Map<string, RestockLineProblem> {
  const problems = new Map<string, RestockLineProblem>();
  for (const line of lines) {
    if (!line.ingredientId) problems.set(line.key, 'ingredient');
    else if (restockLineQty(line) === null) problems.set(line.key, 'qty');
    else if (restockLineCost(line) === null) problems.set(line.key, 'cost');
    else if (line.expiryDate && date && line.expiryDate < date) problems.set(line.key, 'expiry');
  }
  return problems;
}

export interface CostChange {
  ingredient: Ingredient;
  /** Quantity added, in base units. */
  qty: number;
  stockBefore: number;
  stockAfter: number;
  costBefore: MilliBaisa;
  costAfter: MilliBaisa;
}

/**
 * What a delivery does to each ingredient: stock before → after and the moving-average cost before → after.
 * Lines of the same ingredient are applied one after the other, as the store does.
 */
export function costChanges(
  data: Pick<RestaurantData, 'ingredients'>,
  rows: ReadonlyMap<string, Pick<InventoryRow, 'stockQty' | 'shortQty' | 'costMilli'>>,
  lines: readonly { ingredientId: string; qty: number; cost: Baisa }[],
): CostChange[] {
  const changes = new Map<string, CostChange>();
  for (const line of lines) {
    const ingredient = data.ingredients.find((i) => i.id === line.ingredientId);
    if (!ingredient) continue;
    const row = rows.get(line.ingredientId);
    const current = changes.get(line.ingredientId);
    const stockNow = current ? current.stockAfter : (row?.stockQty ?? 0);
    const costNow = current ? current.costAfter : (row?.costMilli ?? 0);
    // A shortfall carried from sales swallows the delivery first (only for the first line; it is gone after that).
    const absorbed = current ? 0 : Math.min(row?.shortQty ?? 0, line.qty);
    const next: CostChange = {
      ingredient,
      qty: round((current?.qty ?? 0) + line.qty),
      stockBefore: current ? current.stockBefore : (row?.stockQty ?? 0),
      stockAfter: round(stockNow + line.qty - absorbed),
      costBefore: current ? current.costBefore : (row?.costMilli ?? 0),
      costAfter: movingAverageCostMilli(stockNow, costNow, line.qty, line.cost),
    };
    changes.set(line.ingredientId, next);
  }
  return Array.from(changes.values());
}
