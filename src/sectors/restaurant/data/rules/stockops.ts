/** Stock movements shared by the rules: deduct a usage map, return it, receive a lot. */
import type { Baisa } from '@/core/types';
import { roundQty } from '../pricing';
import { consumeStock, costLookup, usageCost, type Usage } from '../stock';
import type { Tx } from '../tx';
import type { StockItem, WastageComponent } from '../types';
import { ingredientCost } from '../pricing';

/**
 * Deduct a usage map from a branch's stock, first-expiry-first-out, and
 * return its cost at the current cost rates. Ingredients the branch has never
 * stocked get a (negative) row so the shortfall is visible.
 */
export function deductUsage(tx: Tx, branchId: string, usage: Usage, mode: 'sale' | 'writeoff'): Baisa {
  if (usage.size === 0) return 0;
  const cost = usageCost(usage, costLookup(tx.data, branchId));
  const today = tx.today;
  const pending = new Map(usage);
  const next: StockItem[] = tx.data.stock.map((row) => {
    if (row.branchId !== branchId) return row;
    const qty = pending.get(row.ingredientId);
    if (qty === undefined) return row;
    pending.delete(row.ingredientId);
    return consumeStock(row, qty, today, mode).item;
  });
  for (const [ingredientId, qty] of pending) {
    if (!tx.data.ingredients.some((i) => i.id === ingredientId)) continue;
    next.push(consumeStock(tx.stock(branchId, ingredientId), qty, today, mode).item);
  }
  tx.set('stock', next);
  return cost;
}

/** Deduct a usage map and report what was taken per ingredient with its cost (for wastage records). */
export function writeOffUsage(tx: Tx, branchId: string, usage: Usage): { cost: Baisa; components: WastageComponent[] } {
  const costOf = costLookup(tx.data, branchId);
  const components: WastageComponent[] = [];
  for (const [ingredientId, qty] of usage) components.push({ ingredientId, qty, cost: ingredientCost(qty, costOf(ingredientId)) });
  const cost = deductUsage(tx, branchId, usage, 'writeoff');
  // The parts are rounded one by one; put any rounding difference on the largest part so they add up to the cost.
  const diff = cost - components.reduce((sum, c) => sum + c.cost, 0);
  if (diff !== 0 && components.length > 0) {
    const largest = components.reduce((a, b) => (b.cost > a.cost ? b : a));
    largest.cost += diff;
  }
  return { cost, components };
}

/**
 * Return a usage map to stock (refund of unopened items): each quantity goes
 * back into the lot that expires first, or a new undated lot.
 */
export function returnUsage(tx: Tx, branchId: string, usage: Usage): void {
  if (usage.size === 0) return;
  const today = tx.today;
  const pending = new Map(usage);
  const restore = (row: StockItem, qty: number): StockItem => {
    const stockQty = roundQty(row.stockQty + qty);
    // A deficit swallows the returned quantity first.
    const toShelf = row.stockQty < 0 ? Math.max(0, stockQty) : qty;
    if (toShelf <= 0) return { ...row, stockQty };
    const target = [...row.batches]
      .filter((b) => !b.expiryDate || b.expiryDate >= today)
      .sort((a, b) => (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999') || a.receivedAt.localeCompare(b.receivedAt))[0];
    const batches = target
      ? row.batches.map((b) => (b.id === target.id ? { ...b, qty: roundQty(b.qty + toShelf) } : b))
      : [...row.batches, { id: tx.id('bat'), qty: roundQty(toShelf), receivedAt: today }];
    return { ...row, stockQty, batches };
  };
  const next: StockItem[] = tx.data.stock.map((row) => {
    if (row.branchId !== branchId) return row;
    const qty = pending.get(row.ingredientId);
    if (qty === undefined) return row;
    pending.delete(row.ingredientId);
    return restore(row, qty);
  });
  for (const [ingredientId, qty] of pending) {
    if (!tx.data.ingredients.some((i) => i.id === ingredientId)) continue;
    next.push(restore(tx.stock(branchId, ingredientId), qty));
  }
  tx.set('stock', next);
}
