/**
 * Pure stock arithmetic: recipes exploded into ingredient usage, first-expiry-
 * first-out batch consumption, receipts.
 *
 * Invariants kept by every function here:
 *  - `stockQty` is never negative and always equals the sum of the row's lots;
 *  - the POS never blocks a sale for stock: what the records could not cover
 *    is carried in `shortQty` (a positive quantity) until the next delivery
 *    or stock count absorbs it.
 */
import { roundBaisa } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import { roundQty } from './pricing';
import type { MilliBaisa, OrderLine, Recipe, RecipeLine, RestaurantData, StockBatch, StockItem } from './types';

/** Ingredient id → quantity in base units. */
export type Usage = Map<string, number>;

/** Recipe of an item in a size: the size's own recipe, else the item's general recipe (`sizeId: null`). */
export function findRecipe(recipes: readonly Recipe[], itemId: string, sizeId?: string | null): Recipe | undefined {
  let general: Recipe | undefined;
  for (const recipe of recipes) {
    if (recipe.itemId !== itemId) continue;
    if (sizeId && recipe.sizeId === sizeId) return recipe;
    if (recipe.sizeId === null) general = recipe;
  }
  return general;
}

/** Recipe lines of a modifier option, wherever its group is. */
export function optionRecipe(data: Pick<RestaurantData, 'modifierGroups'>, optionId: string): readonly RecipeLine[] {
  for (const group of data.modifierGroups) {
    const option = group.options.find((o) => o.id === optionId);
    if (option) return option.recipe ?? [];
  }
  return [];
}

/**
 * Ingredients used by `qty` portions of a menu item in a size with the chosen
 * modifier options. A modifier may carry negative quantities (oat milk
 * replacing milk); no ingredient goes below zero.
 */
export function portionUsage(
  data: Pick<RestaurantData, 'recipes' | 'modifierGroups'>,
  itemId: string,
  sizeId: string | null | undefined,
  optionIds: readonly string[],
  qty: number,
): Usage {
  const perPortion: Usage = new Map();
  const add = (lines: readonly RecipeLine[]) => {
    for (const line of lines) perPortion.set(line.ingredientId, (perPortion.get(line.ingredientId) ?? 0) + line.qty);
  };
  add(findRecipe(data.recipes, itemId, sizeId)?.lines ?? []);
  for (const optionId of optionIds) add(optionRecipe(data, optionId));
  const usage: Usage = new Map();
  for (const [ingredientId, each] of perPortion) {
    if (each > 0) usage.set(ingredientId, roundQty(each * qty));
  }
  return usage;
}

/** Ingredients used by an order line (its recipe and its modifiers, times its quantity). */
export function lineUsage(data: Pick<RestaurantData, 'recipes' | 'modifierGroups'>, line: OrderLine): Usage {
  return portionUsage(
    data,
    line.itemId,
    line.size?.id,
    line.modifiers.map((m) => m.optionId),
    line.qty,
  );
}

/** Add one usage map into another. */
export function addUsage(target: Usage, source: Usage, factor = 1): Usage {
  for (const [ingredientId, qty] of source) target.set(ingredientId, roundQty((target.get(ingredientId) ?? 0) + qty * factor));
  return target;
}

/** Quantity sold or used beyond what the records held (0 when the records cover everything). */
export const shortOf = (item: Pick<StockItem, 'shortQty'>): number => item.shortQty ?? 0;

/** A stock row with its shortfall set (the field is dropped when there is none). */
function withShort(item: StockItem, shortQty: number): StockItem {
  const { shortQty: _previous, ...rest } = item;
  const short = roundQty(Math.max(0, shortQty));
  return short > 0 ? { ...rest, shortQty: short } : rest;
}

/** Stock row of an ingredient in a branch — a zero row when the branch has never held it. */
export function stockRow(data: Pick<RestaurantData, 'stock'>, branchId: string, ingredientId: string): StockItem {
  return (
    data.stock.find((s) => s.branchId === branchId && s.ingredientId === ingredientId) ?? {
      branchId,
      ingredientId,
      stockQty: 0,
      minQty: 0,
      costMilli: data.stock.find((s) => s.ingredientId === ingredientId)?.costMilli ?? 0,
      batches: [],
    }
  );
}

/** Cost-rate lookup for a branch: `costOf(ingredientId)` → thousandths of a baisa per base unit. */
export function costLookup(data: Pick<RestaurantData, 'stock'>, branchId: string): (ingredientId: string) => MilliBaisa {
  const own = new Map<string, MilliBaisa>();
  const any = new Map<string, MilliBaisa>();
  for (const row of data.stock) {
    if (row.branchId === branchId) own.set(row.ingredientId, row.costMilli);
    else if (!any.has(row.ingredientId)) any.set(row.ingredientId, row.costMilli);
  }
  return (ingredientId) => own.get(ingredientId) ?? any.get(ingredientId) ?? 0;
}

/** Cost in baisa of a usage map: `roundBaisa(Σ qty × costMilli / 1000)`. */
export function usageCost(usage: Usage, costMilliOf: (ingredientId: string) => MilliBaisa): Baisa {
  let milli = 0;
  for (const [ingredientId, qty] of usage) milli += qty * costMilliOf(ingredientId);
  return roundBaisa(milli / 1000);
}

const isExpired = (batch: StockBatch, today: ISODate) => !!batch.expiryDate && batch.expiryDate < today;

/** First-expiry-first-out order: dated lots by expiry, then undated lots by delivery date. */
function fefo(a: StockBatch, b: StockBatch): number {
  if (a.expiryDate && b.expiryDate) return a.expiryDate.localeCompare(b.expiryDate) || a.receivedAt.localeCompare(b.receivedAt);
  if (a.expiryDate) return -1;
  if (b.expiryDate) return 1;
  return a.receivedAt.localeCompare(b.receivedAt);
}

/**
 * Take `qty` out of a stock row, first-expiry-first-out.
 *
 *  - `sale`: lots that are already expired are left for last — they are waiting to be discarded, not cooked;
 *  - `writeoff` (wastage, discard, count correction): expired lots go first.
 *
 * The shelf never goes below zero: whatever the lots could not cover is
 * returned as `short` and added to the row's `shortQty`. Returns the new row
 * and the lots that were drawn from.
 */
export function consumeStock(
  item: StockItem,
  qty: number,
  today: ISODate,
  mode: 'sale' | 'writeoff' = 'sale',
): { item: StockItem; taken: { batchId: string; qty: number }[]; short: number } {
  if (!(qty > 0)) return { item, taken: [], short: 0 };
  const ordered = [...item.batches].sort((a, b) => {
    const ea = isExpired(a, today);
    const eb = isExpired(b, today);
    if (ea !== eb) return mode === 'sale' ? (ea ? 1 : -1) : ea ? -1 : 1;
    return fefo(a, b);
  });
  let remaining = roundQty(qty);
  const left = new Map<string, number>();
  const taken: { batchId: string; qty: number }[] = [];
  for (const batch of ordered) {
    if (remaining <= 0) break;
    const used = Math.min(batch.qty, remaining);
    if (used <= 0) continue;
    remaining = roundQty(remaining - used);
    left.set(batch.id, roundQty(batch.qty - used));
    taken.push({ batchId: batch.id, qty: used });
  }
  const batches = item.batches
    .map((batch) => (left.has(batch.id) ? { ...batch, qty: left.get(batch.id)! } : batch))
    .filter((batch) => batch.qty > 0);
  const short = Math.max(0, remaining);
  const next = withShort({ ...item, stockQty: onShelf(batches), batches }, shortOf(item) + short);
  return { item: next, taken, short };
}

/** Sum of a row's lots. */
function onShelf(batches: readonly StockBatch[]): number {
  let total = 0;
  for (const batch of batches) total += batch.qty;
  return roundQty(total);
}

/**
 * Put a quantity on the shelf as a lot. A shortfall carried by the row (sales
 * the records could not cover) swallows the quantity first; only the rest
 * becomes a lot.
 */
export function receiveStock(item: StockItem, batch: StockBatch): StockItem {
  if (!(batch.qty > 0)) return item;
  const absorbed = Math.min(shortOf(item), batch.qty);
  const lotQty = roundQty(batch.qty - absorbed);
  const batches = lotQty > 0 ? [...item.batches, { ...batch, qty: lotQty }] : item.batches;
  return withShort({ ...item, stockQty: onShelf(batches), batches }, shortOf(item) - absorbed);
}

/**
 * Set a row to a physically counted quantity: a shortfall on the shelf is
 * written off the lots (expired first), a surplus becomes a new undated lot,
 * and any carried shortfall is cleared — the count is the truth.
 */
export function countStock(item: StockItem, counted: number, today: ISODate, newLotId: string): StockItem {
  const target = roundQty(Math.max(0, counted));
  const current = onShelf(item.batches);
  let batches = item.batches;
  if (target < current) batches = consumeStock({ ...item, stockQty: current }, roundQty(current - target), today, 'writeoff').item.batches;
  else if (target > current) batches = [...item.batches, { id: newLotId, qty: roundQty(target - current), receivedAt: today }];
  return withShort({ ...item, stockQty: onShelf(batches), batches }, 0);
}

/**
 * Put returned goods back on the shelf (refund of unopened items): a carried
 * shortfall swallows them first; the rest tops up the lot that expires first,
 * or becomes a new undated lot.
 */
export function returnStock(item: StockItem, qty: number, today: ISODate, newLotId: string): StockItem {
  if (!(qty > 0)) return item;
  const absorbed = Math.min(shortOf(item), qty);
  const back = roundQty(qty - absorbed);
  let batches = item.batches;
  if (back > 0) {
    const target = batches.filter((batch) => !isExpired(batch, today)).sort(fefo)[0];
    batches = target
      ? batches.map((batch) => (batch.id === target.id ? { ...batch, qty: roundQty(batch.qty + back) } : batch))
      : [...batches, { id: newLotId, qty: back, receivedAt: today }];
  }
  return withShort({ ...item, stockQty: onShelf(batches), batches }, shortOf(item) - absorbed);
}

/** What the books say is there: the shelf minus what was already used beyond the records (may be negative). */
export const bookQty = (item: Pick<StockItem, 'stockQty' | 'shortQty'>): number => roundQty(item.stockQty - shortOf(item));

/** Lots of a stock row whose expiry date has passed. */
export function expiredLots(item: StockItem, today: ISODate): StockBatch[] {
  return item.batches.filter((batch) => isExpired(batch, today));
}
