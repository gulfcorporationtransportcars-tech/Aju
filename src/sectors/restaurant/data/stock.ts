/**
 * Pure stock arithmetic: recipes exploded into ingredient usage, first-expiry-
 * first-out batch consumption, receipts.
 *
 * Invariant kept by every function here: the batches of a stock row add up to
 * `max(0, stockQty)`. A negative `stockQty` means more was sold than the
 * records say was on the shelf — the POS never blocks a sale for it; the next
 * delivery or stock count absorbs the deficit.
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
 * Returns the new row and the lots that were drawn from.
 */
export function consumeStock(
  item: StockItem,
  qty: number,
  today: ISODate,
  mode: 'sale' | 'writeoff' = 'sale',
): { item: StockItem; taken: { batchId: string; qty: number }[] } {
  if (!(qty > 0)) return { item, taken: [] };
  const ordered = [...item.batches].sort((a, b) => {
    const ea = isExpired(a, today);
    const eb = isExpired(b, today);
    if (ea !== eb) return mode === 'sale' ? (ea ? 1 : -1) : ea ? -1 : 1;
    return fefo(a, b);
  });
  let remaining = qty;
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
  return { item: { ...item, stockQty: roundQty(item.stockQty - qty), batches }, taken };
}

/** Put a delivery lot on the shelf. A deficit (negative stock) is absorbed by the new lot. */
export function receiveStock(item: StockItem, batch: StockBatch): StockItem {
  if (!(batch.qty > 0)) return item;
  const stockQty = roundQty(item.stockQty + batch.qty);
  const lotQty = item.stockQty < 0 ? Math.max(0, stockQty) : batch.qty;
  return { ...item, stockQty, batches: lotQty > 0 ? [...item.batches, { ...batch, qty: roundQty(lotQty) }] : item.batches };
}

/** Lots of a stock row whose expiry date has passed. */
export function expiredLots(item: StockItem, today: ISODate): StockBatch[] {
  return item.batches.filter((batch) => isExpired(batch, today));
}
