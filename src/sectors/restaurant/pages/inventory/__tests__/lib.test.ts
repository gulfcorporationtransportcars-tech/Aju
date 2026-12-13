import { beforeEach, describe, expect, it } from 'vitest';
import { GENESIS_HASH, useAudit } from '@/core/audit';
import { DEMO_ACCOUNTS, login, useAuth, type Role } from '@/core/auth';
import { addDays, todayISO } from '@/core/date';
import { useLedger } from '@/core/ledger';
import { useNumbering } from '@/core/numbering';
import { useSettings } from '@/core/settings';
import {
  addLine,
  adjustIngredientStock,
  baseRestaurantData,
  buildRestaurantSeed,
  getRestaurant,
  inventoryRows,
  logWastage,
  lowStockIngredients,
  openOrder,
  openShift,
  payOrder,
  receiveRestock,
  setRecipe,
  useRestaurant,
  type RestaurantData,
  type VatMode,
} from '@/sectors/restaurant/data';
import {
  bigUnitOf,
  costChanges,
  costingOf,
  dailyUsage,
  dayLabel,
  displayUnitFor,
  draftChanged,
  draftLines,
  draftProblems,
  fromDisplay,
  ingredientMovements,
  knownSuppliers,
  lastPurchase,
  portionsFromStock,
  pctText,
  presetPeriod,
  priceForFoodCost,
  rateText,
  recipesUsing,
  packCostAt,
  reorderSuggestion,
  restockLineCost,
  restockLineProblems,
  restockLineQty,
  smartQty,
  toDisplay,
  toDraft,
  unitChoices,
  unitRate,
  wastageByDay,
  wastageByReason,
  wastageRows,
  type DraftLine,
  type RestockDraftLine,
} from '../lib';

const INCLUSIVE: VatMode = { vatEnabled: true, ratePct: 5, menuPricesIncludeVat: true };
const EXCLUSIVE: VatMode = { vatEnabled: true, ratePct: 5, menuPricesIncludeVat: false };
/** Mid-morning in Oman, so the seeded day already holds receipts. */
const NOW = Date.parse(`${todayISO()}T06:30:00.000Z`);

function signIn(role: Role): void {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role)!;
  useAuth.setState({ session: null });
  const result = login('restaurant', account.employeeId, account.password);
  if (!result.ok) throw new Error(`sign-in failed: ${result.error}`);
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`expected success, got "${result.error}"`);
  return result.value;
}

/** A clean platform around a restaurant data set, with the manager signed in. */
function reset(data: RestaurantData): void {
  useRestaurant.setState(data, true);
  useLedger.setState({ entries: [], seededKeys: [] });
  useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] });
  useNumbering.setState({ counters: {} });
  useSettings.setState({ vatEnabled: true, vatRatePct: 5, menuPricesIncludeVat: true });
  signIn('restaurant_manager');
}

const data = () => getRestaurant();
const row = (id: string) => inventoryRows(data()).find((r) => r.id === id)!;
const line = (ingredientId: string | null, qty: number | null, key = `${ingredientId}-${qty}`): DraftLine => ({ key, ingredientId, qty });

describe('units', () => {
  it('reads large quantities in kilograms and litres, small ones in the base unit', () => {
    expect(smartQty(2600, 'g')).toMatchObject({ text: '2.6', unit: 'kg' });
    expect(smartQty(634, 'g')).toMatchObject({ text: '634', unit: 'g' });
    expect(smartQty(45_720, 'ml')).toMatchObject({ text: '45.72', unit: 'l' });
    expect(smartQty(511, 'pcs')).toMatchObject({ text: '511', unit: 'pcs' });
    expect(smartQty(0.03, 'g')).toMatchObject({ text: '0.03', unit: 'g' });
    expect(smartQty(123_456, 'g')).toMatchObject({ text: '123.5', unit: 'kg' });
    expect(smartQty(1500, 'pcs')).toMatchObject({ text: '1,500', unit: 'pcs' });
  });

  it('converts typed quantities to base units and back without drift', () => {
    expect(fromDisplay(2.5, 'kg')).toBe(2500);
    expect(fromDisplay(0.03, 'g')).toBe(0.03);
    expect(toDisplay(2500, 'kg')).toBe(2.5);
    expect(fromDisplay(toDisplay(1234.567, 'kg'), 'kg')).toBe(1235);
    expect(fromDisplay(1.1, 'l')).toBe(1100);
    expect(bigUnitOf('g')).toBe('kg');
    expect(bigUnitOf('pcs')).toBe('pcs');
    expect(unitChoices('ml')).toEqual(['ml', 'l']);
    expect(unitChoices('pcs')).toEqual(['pcs']);
    expect(displayUnitFor(999, 'g')).toBe('g');
    expect(displayUnitFor(1000, 'g')).toBe('kg');
  });

  it('prices an ingredient per kilogram, litre or piece from its cost rate', () => {
    // Flour at 0.400 OMR/kg is 400 thousandths of a baisa per gram.
    expect(unitRate(400, 'g')).toMatchObject({ per: 'kg', baisa: 400, text: '0.400' });
    // An egg at 60 baisa.
    expect(unitRate(60_000, 'pcs')).toMatchObject({ per: 'pcs', baisa: 60, text: '0.060' });
    // A sheet of wrap paper at 7.5 baisa keeps its half baisa.
    expect(unitRate(7500, 'pcs')).toMatchObject({ baisa: 7.5, text: '0.0075' });
    // Saffron at 9 OMR for 5 g.
    expect(unitRate(1_800_000, 'g').text).toBe('1,800.000');
  });

  it('labels a chart day the same way in both languages', () => {
    expect(dayLabel('2026-12-03')).toBe('03/12');
  });

  it('writes rates and percentages whole and left to right for Arabic sentences', () => {
    // A VAT rate reads as the settings screen writes it: 5%, 7.5%.
    expect(rateText(5)).toBe('\u20665%\u2069');
    expect(rateText(7.5)).toBe('\u20667.5%\u2069');
    expect(rateText(35)).toBe('\u206635%\u2069');
    expect(pctText(57.64, 1)).toBe('\u206657.6%\u2069');
    expect(pctText(12, 0)).toBe('\u206612%\u2069');
  });
});

describe('periods', () => {
  it('builds the preset periods ending today', () => {
    expect(presetPeriod('14', '2026-12-13')).toEqual({ from: '2026-11-30', to: '2026-12-13' });
    expect(presetPeriod('7', '2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(presetPeriod('month', '2026-12-13')).toEqual({ from: '2026-12-01', to: '2026-12-13' });
  });

  it('keeps a custom range in order and inside the past', () => {
    expect(presetPeriod('custom', '2026-12-13', { from: '2026-12-01', to: '2026-12-05' })).toEqual({ from: '2026-12-01', to: '2026-12-05' });
    expect(presetPeriod('custom', '2026-12-13', { from: '2026-12-10', to: '2027-01-01' })).toEqual({ from: '2026-12-10', to: '2026-12-13' });
    // A start after the end falls back to the two weeks before the end.
    expect(presetPeriod('custom', '2026-12-13', { from: '2026-12-12', to: '2026-12-05' })).toEqual({ from: '2026-11-22', to: '2026-12-05' });
    expect(presetPeriod('custom', '2026-12-13', { from: '', to: '' })).toEqual({ from: '2026-11-30', to: '2026-12-13' });
  });
});

describe('recipe drafts', () => {
  it('flags rows that cannot be saved', () => {
    const lines = [line('a', 10, 'k1'), line(null, 5, 'k2'), line('b', null, 'k3'), line('a', 2, 'k4'), line('c', 0, 'k5'), line('d', -3, 'k6')];
    expect(Object.fromEntries(draftProblems(lines))).toEqual({ k2: 'ingredient', k3: 'qty', k4: 'duplicate', k5: 'qty', k6: 'qty' });
    // An add-on may take an ingredient out, but never carries a zero.
    expect(Object.fromEntries(draftProblems(lines, true))).toEqual({ k2: 'ingredient', k3: 'qty', k4: 'duplicate', k5: 'qty' });
    expect(draftLines(lines)).toEqual([{ ingredientId: 'a', qty: 10 }]);
    expect(draftLines(lines, true)).toEqual([
      { ingredientId: 'a', qty: 10 },
      { ingredientId: 'd', qty: -3 },
    ]);
  });

  it('knows whether the draft differs from the stored recipe, whatever the order', () => {
    const stored = [
      { ingredientId: 'a', qty: 10 },
      { ingredientId: 'b', qty: 2 },
    ];
    expect(draftChanged(toDraft(stored), stored)).toBe(false);
    expect(draftChanged(toDraft([...stored].reverse()), stored)).toBe(false);
    expect(draftChanged([line('a', 10), line('b', 3)], stored)).toBe(true);
    expect(draftChanged([line('a', 10)], stored)).toBe(true);
    expect(draftChanged([line('a', 10), line(null, null)], stored)).toBe(true);
    expect(new Set(toDraft(stored).map((l) => l.key)).size).toBe(2);
  });

  it('costs a portion against the net price', () => {
    const costOf = (id: string) => ({ beans: 11_000, milk: 600 })[id] ?? 0;
    const lines = [
      { ingredientId: 'beans', qty: 18 },
      { ingredientId: 'milk', qty: 200 },
    ];
    // 18 g × 11 + 200 ml × 0.6 = 198 + 120 = 318 baisa against 1.500 incl. 5% VAT (1.429 net).
    const figures = costingOf(lines, costOf, 1500, true, INCLUSIVE);
    expect(figures).toMatchObject({ cost: 318, priceNet: 1429, margin: 1111, overTarget: false });
    expect(figures.foodCostPct).toBeCloseTo(22.25, 1);
    expect(figures.marginPct).toBeCloseTo(77.75, 1);
    // VAT on top: the menu price is the net price.
    expect(costingOf(lines, costOf, 1500, true, EXCLUSIVE).priceNet).toBe(1500);
    // A dish that costs 40% of its price is over the 35% target.
    expect(costingOf([{ ingredientId: 'beans', qty: 60 }], costOf, 1650, false, INCLUSIVE)).toMatchObject({ cost: 660, priceNet: 1650, overTarget: true });
  });

  it('suggests the lowest 50-baisa menu price that brings food cost to the target', () => {
    // Cost 1.987: 30% needs 6.624 net, 6.955 with VAT, so 7.000 on the menu.
    const hint = priceForFoodCost(1987, 30, true, INCLUSIVE)!;
    expect(hint.price).toBe(7000);
    expect(hint.price % 50).toBe(0);
    expect(hint.foodCostPct).toBeLessThanOrEqual(30);
    // One step lower would miss the target.
    expect((1987 / Math.round(((hint.price - 50) * 100) / 105)) * 100).toBeGreaterThan(30);
    // Without VAT in the price, the net price is the menu price.
    expect(priceForFoodCost(300, 30, true, EXCLUSIVE)).toMatchObject({ price: 1000, priceNet: 1000, foodCostPct: 30 });
    expect(priceForFoodCost(300, 30, false, INCLUSIVE)).toMatchObject({ price: 1000, priceNet: 1000 });
    expect(priceForFoodCost(0, 30, true, INCLUSIVE)).toBeNull();
    for (const cost of [1, 37, 318, 999, 3054]) {
      const result = priceForFoodCost(cost, 30, true, INCLUSIVE)!;
      expect(result.foodCostPct).toBeLessThanOrEqual(30);
    }
  });

  it('counts the portions the stock can make and names the ingredient that runs out first', () => {
    const stock = new Map([
      ['beans', { stockQty: 1000, expiredQty: 0 }],
      ['milk', { stockQty: 3000, expiredQty: 1000 }],
    ]);
    const lines = [
      { ingredientId: 'beans', qty: 18 },
      { ingredientId: 'milk', qty: 200 },
    ];
    // 1000 / 18 = 55 portions of beans; only 2 L of milk is usable (1 L is past its date): 10 portions.
    expect(portionsFromStock(lines, stock)).toEqual({ portions: 10, limitingId: 'milk' });
    expect(portionsFromStock([...lines, { ingredientId: 'ice', qty: 50 }], stock)).toEqual({ portions: 0, limitingId: 'ice' });
    expect(portionsFromStock([], stock)).toBeNull();
    // An add-on line that takes an ingredient out limits nothing.
    expect(portionsFromStock([{ ingredientId: 'beans', qty: 18 }, { ingredientId: 'milk', qty: -200 }], stock)).toEqual({ portions: 55, limitingId: 'beans' });
  });
});

describe('where an ingredient is used', () => {
  it('lists dishes with the sizes each recipe serves, and add-ons', () => {
    const base = baseRestaurantData();
    const uses = recipesUsing(base, 'ing_milk');
    const latte = uses.filter((use) => use.id === 'itm_latte');
    expect(latte.length).toBeGreaterThanOrEqual(2);
    // Every latte recipe names the size (or sizes) it serves and opens the editor on it.
    for (const use of latte) {
      expect(use.detail_en).toBeTruthy();
      expect(use.sizeId).toBeTruthy();
      expect(use.qty).toBeGreaterThan(0);
    }
    // Oat milk takes fresh milk out of the cup.
    const oat = uses.find((use) => use.kind === 'option' && use.id === 'opt_oat_milk');
    expect(oat).toMatchObject({ kind: 'option', retired: false });
    expect(oat!.qty).toBeLessThan(0);
    expect(recipesUsing(base, 'ing_nothing')).toEqual([]);
  });

  it('drops a general recipe no size falls back on', () => {
    const base = baseRestaurantData();
    const item = base.items.find((i) => i.id === 'itm_latte')!;
    // Give every size its own recipe: the general one is then dead weight.
    const recipes = [...base.recipes.filter((r) => r.itemId !== 'itm_latte'), { itemId: 'itm_latte', sizeId: null, lines: [{ ingredientId: 'ing_milk', qty: 999 }] }];
    for (const size of item.sizes!) recipes.push({ itemId: 'itm_latte', sizeId: size.id, lines: [{ ingredientId: 'ing_milk', qty: 200 }] });
    const uses = recipesUsing({ ...base, recipes }, 'ing_milk').filter((use) => use.id === 'itm_latte');
    expect(uses.map((use) => use.qty)).toEqual(item.sizes!.map(() => 200));
  });
});

describe('stock movements of an ingredient', () => {
  beforeEach(() => reset(buildRestaurantSeed(NOW).data));

  it('shows the day’s sales as one deduction, deliveries, wastage and counts, newest first', () => {
    const before = row('ing_milk').stockQty;
    // A latte sold now.
    must(openShiftIfNeeded());
    const order = must(openOrder({ mode: 'takeaway' }));
    must(addLine(order.id, { itemId: 'itm_latte' }));
    const paid = must(payOrder(order.id, [{ method: 'cash', amount: 5000 }]));
    const used = before - row('ing_milk').stockQty;
    expect(used).toBeGreaterThan(0);

    must(logWastage({ ingredientId: 'ing_milk', qty: 500, reason: 'spoiled', note: 'left out' }));
    must(receiveRestock({ supplier: 'Test Dairy', supplierInvoiceNo: 'TD-1', date: todayISO(), lines: [{ ingredientId: 'ing_milk', qty: 4000, packCost: 2400 }] }));
    const onRecord = row('ing_milk').stockQty;
    must(adjustIngredientStock('ing_milk', { countedQty: onRecord - 250, note: 'spill' }));

    const movements = ingredientMovements(data(), 'ing_milk', useAudit.getState().entries);
    const today = todayISO();
    const sale = movements.find((m) => m.kind === 'sale' && m.date === today)!;
    expect(sale.qty).toBeLessThan(0);
    expect(sale.receipts).toBeGreaterThanOrEqual(1);
    expect(paid.paidAt! <= sale.at).toBe(true);

    expect(movements.find((m) => m.kind === 'wastage' && m.note === 'left out')).toMatchObject({ qty: -500, reason: 'spoiled', by: 'RC-3001' });
    expect(movements.find((m) => m.kind === 'restock' && m.supplier_en === 'Test Dairy')).toMatchObject({ qty: 4000, by: 'RC-3001' });
    expect(movements.find((m) => m.kind === 'count')).toMatchObject({ qty: -250, before: onRecord, after: onRecord - 250, note: 'spill', by: 'RC-3001' });
    // Newest first.
    const times = movements.map((m) => m.at);
    expect([...times].sort((a, b) => b.localeCompare(a))).toEqual(times);
    // Another branch sees none of it.
    expect(ingredientMovements(data(), 'ing_milk', useAudit.getState().entries, 'BR9-NOWHERE')).toEqual([]);
  });

  it('a recipe saved in the editor is what the next sale takes from the shelf', () => {
    must(openShiftIfNeeded());
    must(setRecipe('itm_water', null, [{ ingredientId: 'ing_water', qty: 3 }]));
    const before = row('ing_water').stockQty;
    const order = must(openOrder({ mode: 'takeaway' }));
    must(addLine(order.id, { itemId: 'itm_water', qty: 2 }));
    must(payOrder(order.id, [{ method: 'card', amount: must(openOrderTotal(order.id)) }]));
    expect(before - row('ing_water').stockQty).toBe(6);
    const sale = ingredientMovements(data(), 'ing_water').find((m) => m.kind === 'sale' && m.date === todayISO())!;
    expect(sale.qty).toBeLessThanOrEqual(-6);
  });

  it('wastage of a prepared dish shows inside the dish', () => {
    must(logWastage({ menuItemId: 'itm_latte', qty: 2, reason: 'dropped' }));
    const movement = ingredientMovements(data(), 'ing_milk').find((m) => m.kind === 'wastage' && m.dish_en === 'Latte');
    expect(movement).toBeDefined();
    expect(movement!.qty).toBeLessThan(0);
  });

  it('reports seven days of theoretical usage ending today', () => {
    const usage = dailyUsage(data(), 'ing_milk', 7);
    expect(usage).toHaveLength(7);
    expect(usage[6]!.date).toBe(todayISO());
    expect(usage[0]!.date).toBe(addDays(todayISO(), -6));
    // The seeded history sells milk drinks every day.
    expect(usage.slice(0, 6).every((day) => day.qty > 0)).toBe(true);
    expect(dailyUsage(data(), 'ing_unknown', 3).map((day) => day.qty)).toEqual([0, 0, 0]);
  });
});

/** The seeded day has an open shift; a bare data set has none. */
function openShiftIfNeeded() {
  const open = data().shifts.find((s) => s.status === 'open' && s.branchId === data().activeBranchId);
  return open ? { ok: true as const, value: open } : openShift({ openingFloat: 50_000 });
}

/** Total of an open order as the checkout would charge it. */
function openOrderTotal(orderId: string) {
  const order = data().orders.find((o) => o.id === orderId)!;
  const total = order.lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
  return { ok: true as const, value: total };
}

describe('wastage slices', () => {
  beforeEach(() => reset(buildRestaurantSeed(NOW).data));

  it('filters by period, reason and ingredient, counting only the ingredient’s part of a dish', () => {
    const today = todayISO();
    const fortnight = { from: addDays(today, -13), to: today };
    const all = wastageRows(data(), { period: fortnight, reason: 'all', ingredientId: null });
    expect(all.length).toBeGreaterThan(20);
    expect(all.every((r) => r.date >= fortnight.from && r.date <= fortnight.to)).toBe(true);
    // Newest first.
    expect(all[0]!.entry.at >= all[all.length - 1]!.entry.at).toBe(true);

    const expired = wastageRows(data(), { period: fortnight, reason: 'expired', ingredientId: null });
    expect(expired.length).toBeGreaterThan(0);
    expect(expired.every((r) => r.entry.reason === 'expired')).toBe(true);

    const entry = must(logWastage({ menuItemId: 'itm_latte', qty: 1, reason: 'dropped' }));
    const milkPart = entry.components.find((c) => c.ingredientId === 'ing_milk')!.cost;
    const milk = wastageRows(data(), { period: { from: today, to: today }, reason: 'all', ingredientId: 'ing_milk' });
    const found = milk.find((r) => r.entry.id === entry.id)!;
    expect(found.cost).toBe(milkPart);
    expect(found.cost).toBeLessThan(entry.cost);
    expect(wastageRows(data(), { period: { from: today, to: today }, reason: 'all', ingredientId: 'ing_saffron' }).some((r) => r.entry.id === entry.id)).toBe(false);
    expect(wastageRows(data(), { period: fortnight, reason: 'all', ingredientId: null }, 'BR9-NOWHERE')).toEqual([]);
  });

  it('adds up per day and per reason to the same total', () => {
    const today = todayISO();
    const period = { from: addDays(today, -13), to: today };
    const rows = wastageRows(data(), { period, reason: 'all', ingredientId: null });
    const total = rows.reduce((sum, r) => sum + r.cost, 0);
    const days = wastageByDay(rows, period);
    expect(days).toHaveLength(14);
    expect(days[0]!.date).toBe(period.from);
    expect(days.reduce((sum, d) => sum + d.cost, 0)).toBe(total);
    expect(days.reduce((sum, d) => sum + d.count, 0)).toBe(rows.length);
    const reasons = wastageByReason(rows);
    expect(reasons.reduce((sum, r) => sum + r.cost, 0)).toBe(total);
    // Costliest first.
    expect(reasons.map((r) => r.cost)).toEqual([...reasons.map((r) => r.cost)].sort((a, b) => b - a));
    expect(wastageByReason([])).toEqual([]);
  });
});

describe('restock helpers', () => {
  beforeEach(() => reset(buildRestaurantSeed(NOW).data));

  it('knows the suppliers of the branch, the most recent first, and the last delivery of an ingredient', () => {
    const suppliers = knownSuppliers(data().restocks, data().activeBranchId);
    expect(suppliers.length).toBeGreaterThanOrEqual(5);
    expect(suppliers.map((s) => s.lastDate)).toEqual([...suppliers.map((s) => s.lastDate)].sort((a, b) => b.localeCompare(a)));
    expect(new Set(suppliers.map((s) => s.key)).size).toBe(suppliers.length);
    expect(suppliers.reduce((sum, s) => sum + s.invoices, 0)).toBe(data().restocks.length);
    expect(knownSuppliers(data().restocks, 'BR9-NOWHERE')).toEqual([]);

    const invoice = must(receiveRestock({ supplier: 'Test Dairy', supplierInvoiceNo: 'TD-9', date: todayISO(), lines: [{ ingredientId: 'ing_milk', qty: 2000, packCost: 1300 }] }));
    expect(lastPurchase(data().restocks, 'ing_milk', data().activeBranchId)).toMatchObject({ invoice: { id: invoice.id }, costMilli: 650 });
    expect(lastPurchase(data().restocks, 'ing_unknown', data().activeBranchId)).toBeUndefined();
  });

  it('suggests whole packs that bring a low ingredient back to twice its minimum', () => {
    const low = lowStockIngredients(data());
    expect(low.length).toBeGreaterThanOrEqual(5);
    for (const item of low) {
      const suggestion = reorderSuggestion(item);
      expect(Number.isInteger(suggestion.packs)).toBe(true);
      expect(suggestion.packs).toBeGreaterThanOrEqual(1);
      expect(suggestion.orderQty).toBeCloseTo(suggestion.packs * item.packQty, 3);
      // Enough to reach the par level, and not a pack more than needed.
      expect(item.stockQty + suggestion.orderQty).toBeGreaterThanOrEqual(suggestion.parQty - 1e-6);
      expect(item.stockQty + suggestion.orderQty - item.packQty).toBeLessThan(suggestion.parQty);
      expect(suggestion.estimatedCost).toBeGreaterThan(0);
      // Priced per pack to the baisa, as the invoice it starts is prefilled: the two totals agree.
      expect(suggestion.estimatedCost).toBe(suggestion.packs * packCostAt(item.packQty, item.costMilli)!);
    }
    // 8 packs of 0.85 kg at 1.118 a kg: 0.950 a pack, 7.600 — not 6.8 kg × 1.118 = 7.602.
    const mango = { ...low[0]!, packQty: 850, costMilli: 1118, minQty: 5000, stockQty: 3200, shortQty: 0 };
    expect(reorderSuggestion(mango)).toMatchObject({ packs: 8, estimatedCost: 7600 });
    expect(reorderSuggestion(mango, 1200).estimatedCost).toBe(8 * 1020);
  });

  it('works out a form line from packs, pack size and pack cost', () => {
    const base: RestockDraftLine = { key: 'k', ingredientId: 'ing_milk', packs: 2, packSize: 5000, packCost: 1250, expiryDate: '' };
    expect(restockLineQty(base)).toBe(10_000);
    expect(restockLineCost(base)).toBe(2500);
    expect(restockLineQty({ packs: 1.5, packSize: 1000 })).toBe(1500);
    expect(restockLineCost({ packs: 1.5, packCost: 333 })).toBe(500);
    expect(restockLineQty({ packs: 0, packSize: 1000 })).toBeNull();
    expect(restockLineQty({ packs: 2, packSize: null })).toBeNull();
    expect(restockLineCost({ packs: 2, packCost: null })).toBeNull();
    // A free sample is still a delivery.
    expect(restockLineCost({ packs: 2, packCost: 0 })).toBe(0);

    const lines: RestockDraftLine[] = [
      base,
      { ...base, key: 'a', ingredientId: null },
      { ...base, key: 'b', packs: null },
      { ...base, key: 'c', packCost: null },
      { ...base, key: 'd', expiryDate: '2026-12-01' },
      { ...base, key: 'e', expiryDate: '2026-12-20' },
    ];
    expect(Object.fromEntries(restockLineProblems(lines, '2026-12-13'))).toEqual({ a: 'ingredient', b: 'qty', c: 'cost', d: 'expiry' });
  });

  it('previews exactly the stock and average cost the delivery leaves behind', () => {
    const rows = new Map(inventoryRows(data()).map((r) => [r.id, r]));
    const lines = [
      { ingredientId: 'ing_halloumi', qty: 4000, cost: 18_000 },
      { ingredientId: 'ing_milk', qty: 10_000, cost: 6500 },
      { ingredientId: 'ing_halloumi', qty: 1000, cost: 4000 },
    ];
    const preview = costChanges(data(), rows, lines);
    expect(preview.map((c) => c.ingredient.id)).toEqual(['ing_halloumi', 'ing_milk']);
    must(
      receiveRestock({
        supplier: 'Test Dairy',
        supplierInvoiceNo: 'TD-2',
        date: todayISO(),
        lines: lines.map((l) => ({ ingredientId: l.ingredientId, qty: l.qty, packCost: l.cost })),
      }),
    );
    for (const change of preview) {
      const after = row(change.ingredient.id);
      expect(change.stockAfter).toBeCloseTo(after.stockQty, 3);
      expect(change.costAfter).toBe(after.costMilli);
      expect(change.stockBefore).toBe(rows.get(change.ingredient.id)!.stockQty);
      expect(change.costBefore).toBe(rows.get(change.ingredient.id)!.costMilli);
    }
    expect(preview[0]!.qty).toBe(5000);
    // Dearer halloumi pulls the average up.
    expect(preview[0]!.costAfter).toBeGreaterThan(preview[0]!.costBefore);
  });

  it('lets a delivery absorb what was used beyond the records first', () => {
    // A wasted dish takes more mutton than the shelf holds.
    must(logWastage({ menuItemId: 'itm_mutton_shuwa', qty: 99, reason: 'other' }));
    const short = row('ing_mutton');
    expect(short.stockQty).toBe(0);
    expect(short.shortQty).toBeGreaterThan(0);
    const qty = short.shortQty + 5000;
    const preview = costChanges(data(), new Map([[short.id, short]]), [{ ingredientId: short.id, qty, cost: 20_000 }]);
    must(receiveRestock({ supplier: 'Test Butchery', supplierInvoiceNo: 'TB-1', date: todayISO(), lines: [{ ingredientId: short.id, qty, packCost: 20_000 }] }));
    expect(preview[0]!.stockAfter).toBeCloseTo(row('ing_mutton').stockQty, 3);
    expect(row('ing_mutton').stockQty).toBeCloseTo(5000, 3);
    expect(row('ing_mutton').shortQty).toBe(0);
  });
});
