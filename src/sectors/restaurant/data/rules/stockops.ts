/** Stock movements shared by the rules: deduct a usage map, write it off, return it. */
import type { Baisa } from '@/core/types';
import { ingredientCost } from '../pricing';
import { consumeStock, costLookup, returnStock, usageCost, type Usage } from '../stock';
import type { Tx } from '../tx';
import type { StockItem, WastageComponent } from '../types';

/** Apply a change to the stock rows a usage map touches (rows the branch has never held are created). */
function applyUsage(tx: Tx, branchId: string, usage: Usage, change: (row: StockItem, qty: number) => StockItem): void {
  const pending = new Map(usage);
  const next: StockItem[] = tx.data.stock.map((row) => {
    if (row.branchId !== branchId) return row;
    const qty = pending.get(row.ingredientId);
    if (qty === undefined) return row;
    pending.delete(row.ingredientId);
    return change(row, qty);
  });
  for (const [ingredientId, qty] of pending) {
    if (!tx.data.ingredients.some((i) => i.id === ingredientId)) continue;
    next.push(change(tx.stock(branchId, ingredientId), qty));
  }
  tx.set('stock', next);
}

/**
 * Deduct a usage map from a branch's stock, first-expiry-first-out, and
 * return its cost at the current cost rates. The shelf never goes negative:
 * what the records cannot cover is carried on the row as `shortQty` until the
 * next delivery or stock count.
 */
export function deductUsage(tx: Tx, branchId: string, usage: Usage, mode: 'sale' | 'writeoff'): Baisa {
  if (usage.size === 0) return 0;
  const cost = usageCost(usage, costLookup(tx.data, branchId));
  const today = tx.today;
  applyUsage(tx, branchId, usage, (row, qty) => consumeStock(row, qty, today, mode).item);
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
 * Return a usage map to stock (refund of unopened items): a shortfall carried
 * by a row swallows the returned quantity first; the rest goes back into the
 * lot that expires first, or a new undated lot.
 */
export function returnUsage(tx: Tx, branchId: string, usage: Usage): void {
  if (usage.size === 0) return;
  const today = tx.today;
  applyUsage(tx, branchId, usage, (row, qty) => returnStock(row, qty, today, tx.id('bat')));
}
