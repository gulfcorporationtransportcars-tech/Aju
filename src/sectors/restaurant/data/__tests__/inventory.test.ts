import { beforeEach, describe, expect, it } from 'vitest';
import { daysFromToday, todayISO } from '@/core/date';
import {
  addIngredient,
  adjustIngredientStock,
  discardExpiredBatches,
  expiredBatches,
  expiringBatches,
  FOOD_COST_TARGET_PCT,
  ingredientUsage,
  inventoryRows,
  itemCosting,
  lastDays,
  LEDGER,
  logWastage,
  lowStockIngredients,
  payOrder,
  payRestockInvoice,
  receiveRestock,
  recipeCost,
  restockBalance,
  setRecipe,
  stockValue,
  supplierPayables,
  updateIngredient,
  wastageSummary,
  type VatMode,
} from '..';
import { data, errorOf, lastAudit, ledger, ledgerByRef, ledgerTotal, must, resetAll, setLots, shiftOpen, signIn, stockOf, takeaway } from './helpers';

const INCLUSIVE: VatMode = { vatEnabled: true, ratePct: 5, menuPricesIncludeVat: true };

beforeEach(resetAll);

describe('receiveRestock', () => {
  it('adds dated lots, re-averages the cost rate and records the invoice with its VAT', () => {
    // 10 kg of chicken on hand at 1.350/kg… the tiny café holds 20 kg; 10 kg more at 16.500.
    const invoice = must(
      receiveRestock({
        supplier: { ar: 'ملحمة السيب الحديثة', en: 'Seeb Modern Butchery' },
        supplierInvoiceNo: 'SB-1',
        date: todayISO(),
        lines: [
          { ingredientId: 'ing_chicken', qty: 10_000, packCost: 16_500 },
          { ingredientId: 'ing_flour', qty: 20_000, packCost: 8000, expiryDate: daysFromToday(90) },
        ],
      }),
    );
    expect(invoice.number).toMatch(/^RST-\d{4}-00001$/);
    expect(invoice).toMatchObject({
      supplierName_en: 'Seeb Modern Butchery',
      supplierName_ar: 'ملحمة السيب الحديثة',
      net: 24_500,
      vat: 1225,
      total: 25_725,
      paymentStatus: 'unpaid',
      payments: [],
      receivedBy: 'RC-3001',
    });
    expect(invoice.lines[0]).toMatchObject({ qty: 10_000, packCost: 16_500, costMilli: 1650, expiryDate: daysFromToday(4) }); // shelf life 4 days

    // Moving average: (20,000 × 1,350 + 16,500,000) / 30,000 = 1,450.
    const chicken = stockOf('ing_chicken');
    expect(chicken).toMatchObject({ stockQty: 30_000, costMilli: 1450 });
    expect(chicken.batches[1]).toMatchObject({ qty: 10_000, receivedAt: todayISO(), expiryDate: daysFromToday(4), invoiceNo: invoice.number });
    // Same price as before: the rate does not move.
    expect(stockOf('ing_flour')).toMatchObject({ stockQty: 40_000, costMilli: 400 });
    expect(stockOf('ing_flour').batches[1]!.expiryDate).toBe(daysFromToday(90));

    // Only the input VAT reaches the ledger — the purchase is expensed when the stock is used.
    expect(ledgerByRef(invoice.number).map((e) => [e.category, e.amount, e.vat, e.refType])).toEqual([[LEDGER.STOCK_PURCHASES, 0, 1225, 'restock_invoice']]);
    expect(lastAudit()).toMatchObject({ action: 'stock', entity: 'restock_invoice', entityId: invoice.number });
    expect(supplierPayables(data())).toMatchObject({ total: 25_725, invoices: [{ id: invoice.id }] });
  });

  it('lets a delivery set the cost rate when the shelf was empty and absorbs a deficit', () => {
    setLots('ing_beans', []);
    must(receiveRestock({ supplier: 'Nizwa Roasters', supplierInvoiceNo: 'N-1', date: todayISO(), lines: [{ ingredientId: 'ing_beans', qty: 1000, packCost: 12_000 }], vatable: false }));
    expect(stockOf('ing_beans')).toMatchObject({ stockQty: 1000, costMilli: 12_000 });

    setLots('ing_chicken', [{ qty: 100 }]);
    shiftOpen();
    must(payOrder(takeaway([{ itemId: 'biryani', modifierOptionIds: ['opt_mild'] }]).id, [{ method: 'card', amount: 2200 }])); // −220 g
    must(receiveRestock({ supplier: 'Butcher', supplierInvoiceNo: 'B-9', date: todayISO(), lines: [{ ingredientId: 'ing_chicken', qty: 1000, packCost: 1400 }] }));
    const chicken = stockOf('ing_chicken');
    expect(chicken.stockQty).toBe(780);
    expect(chicken.batches.map((b) => b.qty)).toEqual([780]);
    expect(chicken.costMilli).toBe(1400);
  });

  it('records a delivery settled on the spot as paid, and takes part payments later', () => {
    const paid = must(receiveRestock({ supplier: 'Dairy', supplierInvoiceNo: 'D-1', date: todayISO(), lines: [{ ingredientId: 'ing_milk', qty: 4000, packCost: 2400 }], paid: true }));
    expect(paid).toMatchObject({ paymentStatus: 'paid', payments: [{ amount: 2520, method: 'cash' }] });

    const credit = must(receiveRestock({ supplier: 'Dairy', supplierInvoiceNo: 'D-2', date: daysFromToday(-2), lines: [{ ingredientId: 'ing_milk', qty: 4000, packCost: 2400 }] }));
    expect(errorOf(payRestockInvoice(credit.id, { amount: 2521, method: 'bank_transfer' }))).toBe('exceeds_balance');
    expect(errorOf(payRestockInvoice(credit.id, { amount: 0, method: 'cash' }))).toBe('invalid_amount');
    expect(errorOf(payRestockInvoice(credit.id, { amount: 100, method: 'gold' as never }))).toBe('invalid_method');
    const part = must(payRestockInvoice(credit.id, { amount: 1000, method: 'bank_transfer', reference: 'TRX-88' }));
    expect(part.paymentStatus).toBe('partial');
    expect(restockBalance(part)).toBe(1520);
    const settled = must(payRestockInvoice(credit.id, { amount: 1520, method: 'cheque' }));
    expect(settled.paymentStatus).toBe('paid');
    expect(supplierPayables(data()).total).toBe(0);
    expect(lastAudit()).toMatchObject({ action: 'payment', entity: 'restock_invoice', entityId: credit.number });
  });

  it('validates the invoice', () => {
    const line = { ingredientId: 'ing_milk', qty: 1000, packCost: 600 };
    const base = { supplier: 'Dairy', supplierInvoiceNo: 'D-1', date: todayISO(), lines: [line] };
    expect(errorOf(receiveRestock({ ...base, supplier: ' ' }))).toBe('supplier_required');
    expect(errorOf(receiveRestock({ ...base, supplierInvoiceNo: '' }))).toBe('invoice_no_required');
    expect(errorOf(receiveRestock({ ...base, date: daysFromToday(1) }))).toBe('invalid_date');
    expect(errorOf(receiveRestock({ ...base, date: '2026-02-30' }))).toBe('invalid_date');
    expect(errorOf(receiveRestock({ ...base, lines: [] }))).toBe('lines_required');
    expect(errorOf(receiveRestock({ ...base, lines: [{ ...line, ingredientId: 'nope' }] }))).toBe('ingredient_not_found');
    expect(errorOf(receiveRestock({ ...base, lines: [{ ...line, qty: 0 }] }))).toBe('invalid_qty');
    expect(errorOf(receiveRestock({ ...base, lines: [{ ...line, packCost: 1.5 }] }))).toBe('invalid_amount');
    expect(errorOf(receiveRestock({ ...base, lines: [{ ...line, expiryDate: daysFromToday(-1) }] }))).toBe('invalid_date');
    expect(data().restocks).toHaveLength(0);
    expect(stockOf('ing_milk').stockQty).toBe(10_000);
    must(receiveRestock(base));
    expect(errorOf(receiveRestock(base))).toBe('duplicate_invoice');
    // The kitchen receives deliveries, on account only; the floor does not.
    signIn('chef');
    expect(errorOf(receiveRestock({ ...base, supplierInvoiceNo: 'D-2', paid: 'cash' }))).toBe('forbidden');
    must(receiveRestock({ ...base, supplierInvoiceNo: 'D-2' }));
    signIn('cashier');
    expect(errorOf(receiveRestock({ ...base, supplierInvoiceNo: 'D-3' }))).toBe('forbidden');
  });
});

describe('logWastage', () => {
  it('writes an ingredient off the oldest lots — expired first — at the current cost rate', () => {
    setLots('ing_milk', [
      { qty: 1000, expiryDate: daysFromToday(3) },
      { qty: 600, expiryDate: daysFromToday(-1) },
    ]);
    signIn('barista');
    const entry = must(logWastage({ ingredientId: 'ing_milk', qty: 800, reason: 'expired', note: 'Left out overnight' }));
    expect(entry.number).toMatch(/^WST-\d{4}-00001$/);
    expect(entry).toMatchObject({
      ingredientId: 'ing_milk',
      qty: 800,
      reason: 'expired',
      cost: 480, // 800 ml × 0.600 baisa
      components: [{ ingredientId: 'ing_milk', qty: 800, cost: 480 }],
      by: 'RC-3005',
      note: 'Left out overnight',
    });
    expect(stockOf('ing_milk').batches.map((b) => b.qty)).toEqual([800]); // the expired lot went first
    expect(ledgerByRef(entry.number).map((e) => [e.category, e.amount, e.refType])).toEqual([[LEDGER.WASTAGE, 480, 'wastage']]);
    expect(lastAudit()).toMatchObject({ action: 'stock', entity: 'wastage', entityId: entry.number, actorId: 'RC-3005' });
  });

  it('explodes a wasted dish through its recipe', () => {
    signIn('chef');
    const entry = must(logWastage({ menuItemId: 'cake', qty: 3, reason: 'overcooked' }));
    expect(entry).toMatchObject({ menuItemId: 'cake', qty: 3, cost: 480 }); // 3 × (0.040 flour + 0.120 eggs)
    expect(entry.components).toEqual([
      { ingredientId: 'ing_flour', qty: 300, cost: 120 },
      { ingredientId: 'ing_eggs', qty: 6, cost: 360 },
    ]);
    expect(stockOf('ing_flour').stockQty).toBe(19_700);
    expect(stockOf('ing_eggs').stockQty).toBe(114);
    // A size has its own recipe.
    expect(must(logWastage({ menuItemId: 'latte', sizeId: 'large', qty: 1, reason: 'dropped' })).cost).toBe(366);
    expect(must(logWastage({ menuItemId: 'latte', qty: 1, reason: 'returned' })).cost).toBe(318);
    expect(ledgerTotal(LEDGER.WASTAGE)).toBe(480 + 366 + 318);
  });

  it('validates the target, the quantity, the reason and the role', () => {
    expect(errorOf(logWastage({ qty: 1, reason: 'spoiled' }))).toBe('invalid_target');
    expect(errorOf(logWastage({ ingredientId: 'ing_milk', menuItemId: 'cake', qty: 1, reason: 'spoiled' }))).toBe('invalid_target');
    expect(errorOf(logWastage({ ingredientId: 'nope', qty: 1, reason: 'spoiled' }))).toBe('ingredient_not_found');
    expect(errorOf(logWastage({ menuItemId: 'nope', qty: 1, reason: 'spoiled' }))).toBe('item_not_found');
    expect(errorOf(logWastage({ menuItemId: 'water', qty: 1, reason: 'dropped' }))).toBe('no_recipe');
    expect(errorOf(logWastage({ menuItemId: 'latte', sizeId: 'huge', qty: 1, reason: 'dropped' }))).toBe('size_not_found');
    expect(errorOf(logWastage({ ingredientId: 'ing_milk', qty: 0, reason: 'spoiled' }))).toBe('invalid_qty');
    expect(errorOf(logWastage({ ingredientId: 'ing_milk', qty: 1, reason: 'stolen' as never }))).toBe('invalid_reason');
    signIn('cashier');
    expect(errorOf(logWastage({ ingredientId: 'ing_milk', qty: 1, reason: 'spoiled' }))).toBe('forbidden');
    expect(ledger()).toHaveLength(0);
  });

  it('summarises wastage by reason and by ingredient', () => {
    must(logWastage({ ingredientId: 'ing_milk', qty: 1000, reason: 'expired' }));
    must(logWastage({ menuItemId: 'cake', qty: 1, reason: 'dropped' }));
    must(logWastage({ ingredientId: 'ing_flour', qty: 500, reason: 'expired' }));
    const summary = wastageSummary(data(), lastDays(7));
    expect(summary).toMatchObject({ total: 600 + 160 + 200, count: 3 });
    expect(summary.byReason.find((r) => r.reason === 'expired')).toEqual({ reason: 'expired', count: 2, cost: 800 });
    expect(summary.byReason.find((r) => r.reason === 'dropped')).toEqual({ reason: 'dropped', count: 1, cost: 160 });
    expect(summary.byReason).toHaveLength(7);
    expect(summary.byIngredient.map((r) => [r.ingredientId, r.qty, r.cost])).toEqual([
      ['ing_milk', 1000, 600],
      ['ing_flour', 600, 240],
      ['ing_eggs', 2, 120],
    ]);
    expect(wastageSummary(data(), { from: daysFromToday(-9), to: daysFromToday(-1) }).count).toBe(0);
  });
});

describe('expiry', () => {
  beforeEach(() => {
    setLots('ing_milk', [
      { qty: 500, expiryDate: daysFromToday(-2) },
      { qty: 700, expiryDate: daysFromToday(0) },
      { qty: 900, expiryDate: daysFromToday(3) },
      { qty: 1100, expiryDate: daysFromToday(8) },
    ]);
    setLots('ing_eggs', [{ qty: 30, expiryDate: daysFromToday(-1) }]);
  });

  it('lists lots expiring within a number of days and those already expired', () => {
    expect(expiringBatches(data(), 3).map((a) => [a.ingredient.id, a.batch.qty, a.daysLeft, a.status, a.value])).toEqual([
      ['ing_milk', 700, 0, 'critical', 420],
      ['ing_milk', 900, 3, 'warning', 540],
    ]);
    expect(expiringBatches(data(), 10)).toHaveLength(3);
    expect(expiredBatches(data()).map((a) => [a.ingredient.id, a.daysLeft, a.status])).toEqual([
      ['ing_milk', -2, 'expired'],
      ['ing_eggs', -1, 'expired'],
    ]);
    const milk = inventoryRows(data()).find((r) => r.id === 'ing_milk')!;
    expect(milk).toMatchObject({ stockQty: 3200, expiredQty: 500, nextExpiry: daysFromToday(0), status: 'low' });
  });

  it('discards every expired lot as wastage', () => {
    signIn('chef');
    const entries = must(discardExpiredBatches());
    expect(entries.map((e) => [e.ingredientId, e.qty, e.reason, e.cost])).toEqual([
      ['ing_eggs', 30, 'expired', 1800],
      ['ing_milk', 500, 'expired', 300],
    ]);
    expect(stockOf('ing_milk')).toMatchObject({ stockQty: 2700 });
    expect(stockOf('ing_milk').batches).toHaveLength(3);
    expect(stockOf('ing_eggs')).toMatchObject({ stockQty: 0, batches: [] });
    expect(expiredBatches(data())).toEqual([]);
    expect(ledgerTotal(LEDGER.WASTAGE)).toBe(2100);
    expect(must(discardExpiredBatches())).toEqual([]);
  });
});

describe('stock levels', () => {
  it('flags ingredients at or below their reorder point, the most depleted first', () => {
    expect(lowStockIngredients(data())).toEqual([]);
    setLots('ing_beans', [{ qty: 400 }]);
    setLots('ing_flour', [{ qty: 5000 }]);
    setLots('ing_eggs', []);
    const low = lowStockIngredients(data());
    expect(low.map((r) => [r.id, r.status])).toEqual([
      ['ing_eggs', 'out'],
      ['ing_beans', 'low'],
      ['ing_flour', 'low'],
    ]);
    must(updateIngredient('ing_flour', { minQty: 1000 }));
    expect(lowStockIngredients(data()).map((r) => r.id)).toEqual(['ing_eggs', 'ing_beans']);
  });

  it('values the stock on hand at the current cost rates', () => {
    // flour 8.000 + eggs 7.200 + milk 6.000 + beans 33.000 + chicken 27.000
    const value = stockValue(data());
    expect(value.total).toBe(8000 + 7200 + 6000 + 33_000 + 27_000);
    expect(value.byCategory).toMatchObject({ dairy: 13_200, dry_goods: 8000, coffee_tea: 33_000, meat_poultry: 27_000, seafood: 0 });
  });

  it('corrects stock to a count and posts the variance', () => {
    const down = must(adjustIngredientStock('ing_beans', { countedQty: 2800, note: 'Monthly count' }));
    expect(down).toMatchObject({ stockQty: 2800 });
    expect(down.batches.reduce((sum, b) => sum + b.qty, 0)).toBe(2800);
    expect(ledger().map((e) => [e.category, e.amount])).toEqual([[LEDGER.STOCK_VARIANCE, 2200]]); // 200 g short
    expect(lastAudit()).toMatchObject({ action: 'stock', entity: 'ingredient', entityId: 'ing_beans' });
    expect(lastAudit().meta).toMatchObject({ before: 3000, after: 2800, value: -2200 });

    const up = must(adjustIngredientStock('ing_beans', { countedQty: 2900 }));
    expect(up.stockQty).toBe(2900);
    expect(up.batches.reduce((sum, b) => sum + b.qty, 0)).toBe(2900);
    expect(ledgerTotal(LEDGER.STOCK_VARIANCE)).toBe(1100); // 100 g found
    // Counting what the system already says changes nothing.
    const before = ledger().length;
    must(adjustIngredientStock('ing_beans', { countedQty: 2900 }));
    expect(ledger().length).toBe(before);
    expect(errorOf(adjustIngredientStock('ing_beans', { countedQty: -1 }))).toBe('invalid_qty');
    expect(errorOf(adjustIngredientStock('nope', { countedQty: 1 }))).toBe('ingredient_not_found');
  });

  it('records which branch a stock count was taken in', () => {
    // The ingredient catalogue is shared by all branches: the audit entry of a count names the branch it belongs to.
    must(adjustIngredientStock('ing_beans', { countedQty: 2500, note: 'Spill' }));
    expect(lastAudit().meta).toMatchObject({ before: 3000, after: 2500, branch: data().activeBranchId, note: 'Spill' });
  });

  it('adds ingredients to the catalogue with a cost rate from the pack price', () => {
    const saffron = must(addIngredient({ name_ar: 'زعفران', name_en: 'Saffron', unit: 'g', category: 'dry_goods', packQty: 5, packCost: 9000, minQty: 10, pack_en: '5 g tin' }));
    expect(saffron).toMatchObject({ unit: 'g', perishable: false, pack_en: '5 g tin', pack_ar: '5 g tin', active: true });
    expect(stockOf(saffron.id)).toMatchObject({ stockQty: 0, minQty: 10, costMilli: 1_800_000, batches: [] });
    expect(errorOf(addIngredient({ name_ar: 'زعفران', name_en: 'saffron', unit: 'g', category: 'dry_goods', packQty: 5 }))).toBe('duplicate_ingredient');
    expect(errorOf(addIngredient({ name_ar: '', name_en: '', unit: 'g', category: 'dry_goods', packQty: 5 }))).toBe('name_required');
    expect(errorOf(addIngredient({ name_ar: 'ملح', name_en: 'Salt', unit: 'kg' as never, category: 'dry_goods', packQty: 5 }))).toBe('invalid_unit');
    expect(errorOf(addIngredient({ name_ar: 'ملح', name_en: 'Salt', unit: 'g', category: 'dry_goods', packQty: 0 }))).toBe('invalid_qty');
    expect(must(updateIngredient(saffron.id, { name_en: 'Iranian saffron', perishable: true, shelfLifeDays: 365 }))).toMatchObject({ name_en: 'Iranian saffron', name_ar: 'زعفران', shelfLifeDays: 365 });
  });
});

describe('recipe costing', () => {
  it('costs a portion at the current cost rates, per size', () => {
    expect(recipeCost(data(), 'biryani')).toBe(432);
    expect(recipeCost(data(), 'cake')).toBe(160);
    expect(recipeCost(data(), 'latte')).toBe(318); // default size
    expect(recipeCost(data(), 'latte', 'large')).toBe(366);
    expect(recipeCost(data(), 'water')).toBe(0);
    // A dearer delivery moves the recipe cost with the moving average.
    must(receiveRestock({ supplier: 'Butcher', supplierInvoiceNo: 'B-1', date: todayISO(), lines: [{ ingredientId: 'ing_chicken', qty: 20_000, packCost: 33_000 }] }));
    expect(stockOf('ing_chicken').costMilli).toBe(1500);
    expect(recipeCost(data(), 'biryani')).toBe(480);
  });

  it('reports price net of VAT, cost, margin and food-cost % and flags items above the 35% target', () => {
    const rows = itemCosting(data(), INCLUSIVE);
    expect(rows.map((r) => `${r.itemId}:${r.sizeId ?? '-'}`)).toEqual(['biryani:-', 'cake:-', 'latte:regular', 'latte:large', 'karak:-', 'water:-']);
    const biryani = rows[0]!;
    expect(biryani).toMatchObject({ price: 2200, priceNet: 2095, cost: 432, margin: 1663, overTarget: false, hasRecipe: true });
    expect(biryani.foodCostPct).toBeCloseTo(20.62, 2);
    expect(rows[3]).toMatchObject({ sizeName_en: 'Large', price: 1800, priceNet: 1714, cost: 366 });
    expect(rows[5]).toMatchObject({ itemId: 'water', priceNet: 200, cost: 0, hasRecipe: false }); // not vatable: nothing to split out
    expect(rows.every((r) => !r.overTarget)).toBe(true);

    // A richer recipe pushes the cake over the target.
    must(
      setRecipe('cake', null, [
        { ingredientId: 'ing_flour', qty: 100 },
        { ingredientId: 'ing_eggs', qty: 11 },
      ]),
    );
    const cake = itemCosting(data(), INCLUSIVE).find((r) => r.itemId === 'cake')!;
    expect(cake.cost).toBe(700);
    expect(cake.foodCostPct).toBeGreaterThan(FOOD_COST_TARGET_PCT);
    expect(cake.overTarget).toBe(true);
    // With exclusive prices the list price is already net.
    expect(itemCosting(data(), { ...INCLUSIVE, menuPricesIncludeVat: false })[0]).toMatchObject({ priceNet: 2200 });
  });

  it('derives theoretical ingredient usage from what was sold', () => {
    shiftOpen();
    must(payOrder(takeaway([{ itemId: 'biryani', modifierOptionIds: ['opt_mild'], qty: 2 }, { itemId: 'cake' }, { itemId: 'karak', qty: 4 }]).id, [{ method: 'card', amount: 7600 }]));
    const usage = ingredientUsage(data(), lastDays(1));
    expect(usage.map((r) => [r.ingredientId, r.qty, r.cost])).toEqual([
      ['ing_chicken', 640, 864],
      ['ing_eggs', 2, 120],
      ['ing_milk', 180, 108],
      ['ing_flour', 100, 40],
    ]);
  });
});
