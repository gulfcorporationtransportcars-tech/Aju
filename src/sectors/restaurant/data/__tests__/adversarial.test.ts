/**
 * Adversarial review of the restaurant business rules: every test tries to
 * break a rule, and every expected figure is worked out by hand in the test
 * (to the baisa), never taken from the code under test.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyAuditChain, type AuditEntry } from '@/core/audit';
import { atOmanTime, toOmanDate, todayISO } from '@/core/date';
import { profitAndLoss, useLedger, type LedgerEntry } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import { STORAGE_PREFIX } from '@/core/lib/persist';
import { useNumbering } from '@/core/numbering';
import { useSettings } from '@/core/settings';
import {
  addBranch,
  addCashMovement,
  addCategory,
  addComplianceDoc,
  addIngredient,
  addLine,
  addMenuItem,
  addModifierGroup,
  adjustIngredientStock,
  applyDiscount,
  applyTenders,
  archiveOldOrders,
  averageTicket,
  baseRestaurantData,
  liveRestaurantData,
  bestSellers,
  buildRestaurantSeed,
  bumpTicket,
  closedShifts,
  closeShift,
  complianceAlerts,
  currentShift,
  dailyRevenue,
  discardExpiredBatches,
  emptyRestaurantData,
  errorMessage,
  expiredBatches,
  expiringBatches,
  findOrderByNumberOrReceipt,
  foodCostPct,
  hourlyToday,
  ingredientId,
  ingredientUsage,
  inventoryRows,
  itemCosting,
  itemId,
  kdsCounts,
  kdsTickets,
  lastDays,
  LEDGER,
  logWastage,
  lowStockIngredients,
  markBillPrinted,
  menuByCategory,
  menuEngineering,
  mergeOrders,
  moveOrderToTable,
  openOrder,
  openOrders,
  openShift,
  orderNeedsVoidApproval,
  orderTenders,
  orderTotals,
  payOrder,
  payRestockInvoice,
  peakHours,
  persistedRestaurantState,
  recallTicket,
  receiptLines,
  receiveRestock,
  recentReceipts,
  recordExpense,
  removeDiscount,
  removeLine,
  renewComplianceDoc,
  revenueOf,
  revenueToday,
  salesByCategory,
  salesByMode,
  sendToKitchen,
  serveTicket,
  setActiveBranch,
  setItemAvailability,
  setLineStatus,
  setOrderDetails,
  setRecipe,
  shiftRunningTotals,
  splitOrderByLines,
  splitOrderEvenly,
  startLines,
  stockValue,
  supplierPayables,
  tableStates,
  todayPeriod,
  updateBranch,
  updateCategory,
  updateComplianceDoc,
  updateDeliveryChannel,
  updateIngredient,
  updateLine,
  updateMenuItem,
  updateModifierGroup,
  useRestaurant,
  useRestaurantQuery,
  voidLine,
  voidOrder,
  wastageSummary,
  zReport,
  type AddLineInput,
  type Order,
  type PaymentInput,
  type RestaurantError,
} from '..';
import {
  audits,
  BIRYANI,
  CAKE,
  data,
  dineIn,
  errorOf,
  fire,
  KARAK,
  LATTE,
  ledger,
  ledgerByRef,
  ledgerTotal,
  MANAGER_PIN,
  must,
  nonIntegerMoney,
  orderById,
  resetAll,
  setLots,
  shiftOpen,
  signIn,
  signOut,
  stockOf,
  T,
  takeaway,
  WATER,
} from './helpers';

beforeEach(resetAll);
afterEach(() => vi.useRealTimers());

const LATTE_LARGE_SHOT: AddLineInput = { itemId: 'latte', sizeId: 'large', modifierOptionIds: ['opt_shot'] };

/** Freeze a value all the way down, so any in-place change throws. */
function deepFreeze<X>(value: X): X {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
const setVat = (patch: { vatEnabled?: boolean; vatRatePct?: number; menuPricesIncludeVat?: boolean }) => useSettings.setState(patch);
const sumBy = <X,>(list: readonly X[], pick: (x: X) => number) => list.reduce((sum, x) => sum + pick(x), 0);
const byCategory = (entries: readonly LedgerEntry[], category: string) => entries.filter((e) => e.category === category);
const net = (entries: readonly LedgerEntry[]) => sumBy(entries, (e) => e.amount);
const vat = (entries: readonly LedgerEntry[]) => sumBy(entries, (e) => e.vat);

/** A bill of 7.100 at menu prices: 6.500 vatable (4.400 food + 2.100 beverage) and 0.600 exempt (water). */
function mixedBill(tableNo = 1): Order {
  return dineIn(tableNo, [{ ...BIRYANI, qty: 2 }, LATTE_LARGE_SHOT, { ...WATER, qty: 3 }], 3);
}

/* -------------------------------------------------------------------------- */
/*  Arithmetic to the baisa                                                   */
/* -------------------------------------------------------------------------- */

describe('order totals follow the VAT settings, to the baisa', () => {
  it('splits 5% VAT out of inclusive menu prices', () => {
    // 6500 × 100 / 105 = 6190.476 → 6190 net, 310 VAT; the water (600) carries none.
    expect(orderTotals(mixedBill())).toEqual({
      subtotal: 6790,
      discount: 0,
      taxable: 6190,
      exempt: 600,
      vat: 310,
      total: 7100,
      ratePct: 5,
      gross: 7100,
      discountGross: 0,
      itemCount: 6,
    });
  });

  it('spreads a 10% discount over vatable and exempt lines before splitting the VAT', () => {
    const order = mixedBill();
    must(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular' }));
    // 710 off: 650 from the vatable part, 60 from the water. 5850 × 100 / 105 = 5571.43 → 5571 net, 279 VAT.
    expect(orderTotals(orderById(order.id))).toMatchObject({ subtotal: 6790, discount: 679, taxable: 5571, exempt: 540, vat: 279, total: 6390, gross: 7100, discountGross: 710 });
  });

  it('adds VAT on top of exclusive prices, rounding half a baisa up', () => {
    setVat({ menuPricesIncludeVat: false });
    const order = mixedBill();
    must(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular' }));
    // 5850 × 5% = 292.5 → 293.
    expect(orderTotals(orderById(order.id))).toMatchObject({ subtotal: 7100, discount: 710, taxable: 5850, exempt: 540, vat: 293, total: 6683 });
  });

  it('charges no VAT at all when VAT is disabled, whatever the stored rate', () => {
    setVat({ vatEnabled: false, vatRatePct: 5 });
    const order = mixedBill();
    must(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular' }));
    expect(orderTotals(orderById(order.id))).toMatchObject({ subtotal: 7100, discount: 710, taxable: 5850, exempt: 540, vat: 0, total: 6390, ratePct: 0 });
  });

  it('uses whatever rate the settings hold', () => {
    setVat({ vatRatePct: 7.5 });
    // 6500 × 100 / 107.5 = 6046.51 → 6047 net, 453 VAT.
    expect(orderTotals(mixedBill())).toMatchObject({ taxable: 6047, exempt: 600, vat: 453, total: 7100, ratePct: 7.5 });
    setVat({ vatRatePct: 10, menuPricesIncludeVat: false });
    expect(orderTotals(mixedBill(2))).toMatchObject({ taxable: 6500, exempt: 600, vat: 650, total: 7750, ratePct: 10 });
  });

  it('takes an amount discount off the bill without losing a baisa', () => {
    const order = mixedBill();
    must(applyDiscount(order.id, { kind: 'amount', value: 1000, reason: 'Voucher' }));
    // 1000 shared 6500 : 600 → 915.49 / 84.51 → 915 + 85. 5585 × 100 / 105 = 5319.05 → 5319 net, 266 VAT; water 515.
    expect(orderTotals(orderById(order.id))).toMatchObject({ taxable: 5319, exempt: 515, vat: 266, total: 6100, discountGross: 1000 });
  });

  it('recomputes an open bill when the settings change and freezes a paid one', () => {
    shiftOpen();
    const open = mixedBill(1);
    const paid = must(payOrder(mixedBill(2).id, [{ method: 'card', amount: 7100 }]));
    setVat({ vatRatePct: 10, menuPricesIncludeVat: false });
    expect(orderTotals(orderById(open.id)).total).toBe(7750);
    expect(tableStates(data()).find((t) => t.table.id === T(1))!.total).toBe(7750);
    expect(orderTotals(orderById(paid.id))).toMatchObject({ vat: 310, total: 7100, ratePct: 5 });
  });
});

/* -------------------------------------------------------------------------- */
/*  Payment: documents, stock and ledger                                      */
/* -------------------------------------------------------------------------- */

describe('a paid receipt and the group ledger agree to the baisa', () => {
  it('posts exactly what the receipt shows: revenue and VAT by category, the recipe cost, nothing twice', () => {
    const shift = shiftOpen();
    const order = mixedBill();
    must(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular' }));
    const paid = must(payOrder(order.id, [{ method: 'cash', amount: 10_000 }]));

    expect(paid).toMatchObject({ status: 'paid', shiftId: shift.id, cashierId: 'RC-3001' });
    expect(paid.receiptNo).toMatch(/^RC-\d{4}-00001$/);
    expect(paid.payments).toEqual([expect.objectContaining({ method: 'cash', amount: 6390, tendered: 10_000, change: 3610 })]);
    expect(paid.totals).toMatchObject({ taxable: 5571, exempt: 540, vat: 279, total: 6390 });
    // Chicken 640 g × 1.350 + beans 27 g × 11 + milk 280 ml × 0.600 = 864 + 297 + 168.
    expect(paid.cogs).toBe(1329);

    const posted = ledgerByRef(paid.receiptNo!);
    expect(posted.map((e) => e.category).sort()).toEqual(['BEVERAGE_SALES', 'FOOD_COST', 'FOOD_SALES']);
    // Net 5571 shared 4400 : 2100 → 3771 + 1800; VAT 279 → 189 + 90; the exempt water (540) is a beverage.
    expect(byCategory(posted, LEDGER.FOOD_SALES)[0]).toMatchObject({ amount: 3771, vat: 189, kind: 'revenue', refType: 'pos_receipt', dimension: 'BR1-MAWALEH', date: todayISO(), postedBy: 'RC-3001' });
    expect(byCategory(posted, LEDGER.BEVERAGE_SALES)[0]).toMatchObject({ amount: 2340, vat: 90, kind: 'revenue' });
    expect(byCategory(posted, LEDGER.FOOD_COST)[0]).toMatchObject({ amount: 1329, vat: 0, kind: 'direct_cost' });
    expect(ledger()).toHaveLength(3);

    // Stock went down by exactly the recipes.
    expect(stockOf('ing_chicken').stockQty).toBe(19_360);
    expect(stockOf('ing_beans').stockQty).toBe(2973);
    expect(stockOf('ing_milk').stockQty).toBe(9720);
    expect(stockOf('ing_flour').stockQty).toBe(20_000);

    // The screens and the group P&L tell the same story.
    expect(revenueOf(data(), todayPeriod())).toEqual({ orders: 1, net: 6111, vat: 279, total: 6390, cogs: 1329 });
    expect(profitAndLoss(ledger(), { sector: 'restaurant' })).toMatchObject({ revenue: 6111, directCost: 1329, outputVat: 279, inputVat: 0 });
  });

  it('posts a delivery-app order to delivery sales with the commission and its input VAT', () => {
    shiftOpen();
    const order = must(openOrder({ mode: 'delivery', channel: 'talabat', externalRef: 'TLB-1' }));
    must(addLine(order.id, BIRYANI));
    const paid = must(payOrder(order.id, [{ method: 'delivery_app', amount: 2200, reference: 'TLB-1' }]));
    // 2200 × 100 / 105 = 2095.24 → 2095 net, 105 VAT. Commission 25% of 2095 = 523.75 → 524, its VAT 26.2 → 26.
    expect(paid.commission).toBe(524);
    const posted = ledgerByRef(paid.receiptNo!);
    expect(posted.map((e) => [e.category, e.amount, e.vat]).sort()).toEqual([
      ['DELIVERY_COMMISSION', 524, 26],
      ['DELIVERY_SALES', 2095, 105],
      ['FOOD_COST', 432, 0],
    ]);
    expect(profitAndLoss(ledger(), { sector: 'restaurant' })).toMatchObject({ revenue: 2095, directCost: 956, outputVat: 105, inputVat: 26 });
  });

  it('refuses to take the same money twice, more than is due, or less', () => {
    shiftOpen();
    const order = takeaway([BIRYANI, LATTE]); // 3.700
    const before = { ledger: ledger().length, audit: audits().length, counters: { ...useNumbering.getState().counters } };
    expect(errorOf(payOrder(order.id, [{ method: 'card', amount: 3701 }]))).toBe('tender_exceeds_balance');
    expect(errorOf(payOrder(order.id, [{ method: 'card', amount: 3699 }]))).toBe('underpaid');
    expect(errorOf(payOrder(order.id, [{ method: 'card', amount: 3700 }, { method: 'cash', amount: 1 }]))).toBe('tender_exceeds_balance');
    expect(errorOf(payOrder(order.id, [{ method: 'delivery_app', amount: 3700 }]))).toBe('invalid_tender');
    for (const amount of [0, -100, 12.5, Number.NaN, Number.POSITIVE_INFINITY, '3700' as unknown as number]) {
      expect(errorOf(payOrder(order.id, [{ method: 'card', amount }]))).toBe('invalid_payment');
    }
    expect(errorOf(payOrder(order.id, [{ method: 'cheque' as 'card', amount: 3700 }]))).toBe('invalid_payment');
    expect(errorOf(payOrder(order.id, null as unknown as PaymentInput[]))).toBe('invalid_payment');
    // A refusal changes nothing and burns no receipt number.
    expect(orderById(order.id)).toMatchObject({ status: 'open', payments: [] });
    expect(ledger()).toHaveLength(before.ledger);
    expect(audits()).toHaveLength(before.audit);
    expect(useNumbering.getState().counters).toEqual(before.counters);

    const paid = must(payOrder(order.id, [{ method: 'card', amount: 3700 }]));
    expect(paid.receiptNo).toMatch(/-00001$/);
    expect(errorOf(payOrder(order.id, [{ method: 'card', amount: 3700 }]))).toBe('order_not_open');
    expect(ledgerByRef(paid.receiptNo!)).toHaveLength(3);
    expect(stockOf('ing_chicken').stockQty).toBe(19_680); // deducted once
  });

  it('lets each guest of an even split pay cash and take their own change', () => {
    const shift = shiftOpen();
    const order = dineIn(1, [BIRYANI, LATTE], 3); // 3.700
    const shares = must(splitOrderEvenly(order.id, 3));
    expect(shares).toEqual([1234, 1233, 1233]);
    const tenders: PaymentInput[] = [
      { method: 'cash', amount: 5000, part: 1, share: shares[0]! },
      { method: 'cash', amount: 2000, part: 2, share: shares[1]! },
      { method: 'card', amount: shares[2]!, part: 3, reference: 'APP1' },
    ];
    expect(must(applyTenders(3700, tenders))).toMatchObject({ paid: 3700, balance: 0, change: 3766 + 767 });
    const paid = must(payOrder(order.id, tenders));
    expect(paid.payments.map((p) => [p.method, p.amount, p.tendered, p.change, p.part])).toEqual([
      ['cash', 1234, 5000, 3766, 1],
      ['cash', 1233, 2000, 767, 2],
      ['card', 1233, undefined, undefined, 3],
    ]);
    expect(shiftRunningTotals(data(), shift.id)!.tenders).toEqual({ cash: 2467, card: 1233, delivery_app: 0 });
    // A guest who hands over less than their share leaves the bill short.
    const other = dineIn(2, [BIRYANI, LATTE], 2);
    expect(errorOf(payOrder(other.id, [{ method: 'cash', amount: 1000, share: 1850 }, { method: 'cash', amount: 2000, share: 1850 }]))).toBe('underpaid');
    expect(errorOf(payOrder(other.id, [{ method: 'cash', amount: 2000, share: 0 }]))).toBe('invalid_payment');
  });
});

describe('a refund nets the receipt to zero', () => {
  it('reverses revenue, VAT and cost under the receipt number and writes the made food off once', () => {
    shiftOpen();
    const paid = must(payOrder(mixedBill().id, [{ method: 'cash', amount: 7100 }]));
    const refunded = must(voidOrder(paid.id, { reason: 'Cold food' }));
    expect(refunded).toMatchObject({ status: 'void', refund: { total: 7100, cash: 7100, card: 0, delivery_app: 0, restocked: false }, void: { amount: 7100, approvedBy: 'RC-3001' } });

    const posted = ledgerByRef(paid.receiptNo!);
    expect(posted).toHaveLength(6);
    for (const category of [LEDGER.FOOD_SALES, LEDGER.BEVERAGE_SALES, LEDGER.FOOD_COST]) {
      expect(net(byCategory(posted, category))).toBe(0);
      expect(vat(byCategory(posted, category))).toBe(0);
    }
    // The food was made: its cost is wastage now, under the order number.
    expect(ledgerByRef(paid.number).map((e) => [e.category, e.amount, e.refType])).toEqual([['WASTAGE', 1329, 'pos_refund']]);
    expect(profitAndLoss(ledger(), { sector: 'restaurant' })).toMatchObject({ revenue: 0, outputVat: 0, directCost: 1329 });
    expect(stockOf('ing_chicken').stockQty).toBe(19_360); // not returned
    expect(revenueOf(data(), todayPeriod())).toEqual({ orders: 0, net: 0, vat: 0, total: 0, cogs: 0 });

    // No second refund, no payment of a refunded bill, nothing reversed twice.
    expect(errorOf(voidOrder(paid.id, { reason: 'Again' }))).toBe('order_already_void');
    expect(errorOf(payOrder(paid.id, [{ method: 'cash', amount: 7100 }]))).toBe('order_not_open');
    expect(ledger()).toHaveLength(7);
  });

  it('returns unopened goods to the shelf instead, at no cost', () => {
    shiftOpen();
    const paid = must(payOrder(takeaway([{ ...WATER, qty: 2 }, KARAK]).id, [{ method: 'card', amount: 700 }]));
    expect(stockOf('ing_milk').stockQty).toBe(9955);
    must(voidOrder(paid.id, { reason: 'Changed mind', restock: true }));
    expect(stockOf('ing_milk').stockQty).toBe(10_000);
    expect(profitAndLoss(ledger(), { sector: 'restaurant' })).toMatchObject({ revenue: 0, outputVat: 0, directCost: 0 });
    expect(ledgerTotal(LEDGER.WASTAGE)).toBe(0);
  });

  it('pays the cash back out of the open drawer only', () => {
    const shift = shiftOpen(0);
    const paid = must(payOrder(takeaway([BIRYANI]).id, [{ method: 'cash', amount: 5000 }]));
    must(addCashMovement(shift.id, { kind: 'drop', amount: 2000, reason: 'Safe' }));
    // 2.200 was taken in cash and 2.000 dropped: 0.200 is left.
    expect(errorOf(voidOrder(paid.id, { reason: 'Wrong order' }))).toBe('insufficient_drawer_cash');
    must(addCashMovement(shift.id, { kind: 'pay_in', amount: 2000, reason: 'Change from the safe' }));
    must(voidOrder(paid.id, { reason: 'Wrong order' }));
    const closed = must(closeShift(shift.id, { countedCash: 0 }));
    // 0 + 2200 − 2200 refund − 2000 drop + 2000 pay-in = 0.
    expect(closed).toMatchObject({ expectedCash: 0, variance: 0 });
  });
});

/* -------------------------------------------------------------------------- */
/*  Stock                                                                     */
/* -------------------------------------------------------------------------- */

describe('stock never goes negative', () => {
  it('stops the shelf at zero, carries the shortfall and lets the next delivery absorb it', () => {
    shiftOpen();
    setLots('ing_chicken', [{ qty: 500 }]);
    const paid = must(payOrder(takeaway([{ ...BIRYANI, qty: 3 }]).id, [{ method: 'card', amount: 6600 }]));
    // 960 g needed, 500 on record: the sale goes through, costed in full.
    expect(paid.cogs).toBe(1296);
    expect(stockOf('ing_chicken')).toMatchObject({ stockQty: 0, shortQty: 460, batches: [] });
    const row = inventoryRows(data()).find((r) => r.id === 'ing_chicken')!;
    expect(row).toMatchObject({ stockQty: 0, shortQty: 460, value: 0, status: 'out' });
    expect(stockValue(data()).byCategory.meat_poultry).toBe(0);

    // 1 kg arrives: 460 g of it was already cooked.
    must(receiveRestock({ supplier: 'Butcher', supplierInvoiceNo: 'B-1', date: todayISO(), lines: [{ ingredientId: 'ing_chicken', qty: 1000, packCost: 1500 }] }));
    const after = stockOf('ing_chicken');
    expect(after.stockQty).toBe(540);
    expect(after.shortQty).toBeUndefined();
    expect(after.batches.map((b) => b.qty)).toEqual([540]);
    expect(after.costMilli).toBe(1500); // nothing was left to average with
  });

  it('values a count against the books, shortfall included, and clears it', () => {
    shiftOpen();
    setLots('ing_chicken', [{ qty: 100 }]);
    must(payOrder(takeaway([BIRYANI]).id, [{ method: 'card', amount: 2200 }]));
    expect(stockOf('ing_chicken')).toMatchObject({ stockQty: 0, shortQty: 220 });
    const before = ledger().length;
    // The books say −220 g, the cook counts 300 g: 520 g were never recorded → a gain of 520 × 1.350 = 702.
    const counted = must(adjustIngredientStock('ing_chicken', { countedQty: 300 }));
    expect(counted.stockQty).toBe(300);
    expect(counted.shortQty).toBeUndefined();
    expect(counted.batches.map((b) => b.qty)).toEqual([300]);
    expect(ledger().slice(before).map((e) => [e.category, e.amount, e.refType])).toEqual([['STOCK_VARIANCE', -702, 'stock_count']]);
    // Counting what the books already say posts nothing.
    const again = ledger().length;
    must(adjustIngredientStock('ing_chicken', { countedQty: 300 }));
    expect(ledger()).toHaveLength(again);
    // A loss is a cost: 300 → 120 = 180 g × 1.350 = 243.
    must(adjustIngredientStock('ing_chicken', { countedQty: 120 }));
    expect(ledger()[ledger().length - 1]).toMatchObject({ category: 'STOCK_VARIANCE', amount: 243 });
  });

  it('gives a refunded sale back to a shortfall before it becomes stock again', () => {
    shiftOpen();
    setLots('ing_milk', [{ qty: 30 }]);
    const paid = must(payOrder(takeaway([{ ...KARAK, qty: 2 }]).id, [{ method: 'card', amount: 600 }]));
    expect(stockOf('ing_milk')).toMatchObject({ stockQty: 0, shortQty: 60 });
    must(voidOrder(paid.id, { reason: 'Never made', restock: true }));
    // 90 ml come back: 60 cancel the shortfall, 30 return to the shelf.
    const milk = stockOf('ing_milk');
    expect(milk.stockQty).toBe(30);
    expect(milk.shortQty).toBeUndefined();
    expect(milk.batches.reduce((sum, b) => sum + b.qty, 0)).toBe(30);
  });

  it('refuses to write off more of an ingredient than the records hold, but never a dish that was cooked', () => {
    signIn('chef');
    const before = { stock: data().stock, ledger: ledger().length, audit: audits().length };
    expect(errorOf(logWastage({ ingredientId: 'ing_flour', qty: 20_001, reason: 'spoiled' }))).toBe('insufficient_stock');
    expect(errorOf(logWastage({ ingredientId: 'ing_flour', qty: 200_000, reason: 'spoiled' }))).toBe('insufficient_stock');
    for (const qty of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(errorOf(logWastage({ ingredientId: 'ing_flour', qty, reason: 'spoiled' }))).toBe('invalid_qty');
    expect(data().stock).toBe(before.stock);
    expect(ledger()).toHaveLength(before.ledger);
    expect(audits()).toHaveLength(before.audit);

    // Exactly what is there can go.
    const all = must(logWastage({ ingredientId: 'ing_flour', qty: 20_000, reason: 'spoiled' }));
    expect(all.cost).toBe(8000);
    expect(stockOf('ing_flour')).toMatchObject({ stockQty: 0, batches: [] });
    // A dropped cake was baked from flour the records no longer hold: logged, costed, shortfall carried.
    const cake = must(logWastage({ menuItemId: 'cake', qty: 1, reason: 'dropped' }));
    expect(cake.cost).toBe(160);
    expect(stockOf('ing_flour')).toMatchObject({ stockQty: 0, shortQty: 100 });
    expect(stockOf('ing_eggs').stockQty).toBe(118);
    expect(errorMessage('insufficient_stock').ar).toMatch(/[؀-ۿ]/);
  });

  it('refuses deliveries and counts with impossible quantities or amounts', () => {
    const line = { ingredientId: 'ing_flour', qty: 1000, packCost: 400 };
    const invoice = { supplier: 'Mills', supplierInvoiceNo: 'M-1', date: todayISO() };
    for (const qty of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(errorOf(receiveRestock({ ...invoice, lines: [{ ...line, qty }] }))).toBe('invalid_qty');
    for (const packCost of [-1, 12.5, Number.NaN]) expect(errorOf(receiveRestock({ ...invoice, lines: [{ ...line, packCost }] }))).toBe('invalid_amount');
    for (const countedQty of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(errorOf(adjustIngredientStock('ing_flour', { countedQty }))).toBe('invalid_qty');
    expect(stockOf('ing_flour').stockQty).toBe(20_000);
    expect(data().restocks).toHaveLength(0);
  });

  it('takes a supplier invoice once and never more money than it is for', () => {
    const invoice = must(receiveRestock({ supplier: { ar: 'مطاحن', en: 'Mills' }, supplierInvoiceNo: 'M-77', date: todayISO(), lines: [{ ingredientId: 'ing_flour', qty: 10_000, packCost: 4200 }] }));
    // 4200 net + 5% = 210 → 4410; flour: (20000 × 400 + 4200 × 1000) / 30000 = 406.67 → 407.
    expect(invoice).toMatchObject({ net: 4200, vat: 210, total: 4410, paymentStatus: 'unpaid' });
    expect(stockOf('ing_flour')).toMatchObject({ stockQty: 30_000, costMilli: 407 });
    expect(ledgerByRef(invoice.number).map((e) => [e.category, e.amount, e.vat])).toEqual([['STOCK_PURCHASES', 0, 210]]);
    expect(errorOf(receiveRestock({ supplier: 'mills', supplierInvoiceNo: 'm-77', date: todayISO(), lines: [{ ingredientId: 'ing_flour', qty: 1, packCost: 1 }] }))).toBe('duplicate_invoice');
    expect(stockOf('ing_flour').stockQty).toBe(30_000);

    expect(errorOf(payRestockInvoice(invoice.id, { amount: 4411, method: 'cash' }))).toBe('exceeds_balance');
    expect(must(payRestockInvoice(invoice.id, { amount: 4000, method: 'bank_transfer' })).paymentStatus).toBe('partial');
    expect(errorOf(payRestockInvoice(invoice.id, { amount: 411, method: 'cash' }))).toBe('exceeds_balance');
    expect(must(payRestockInvoice(invoice.id, { amount: 410, method: 'cash' })).paymentStatus).toBe('paid');
    expect(errorOf(payRestockInvoice(invoice.id, { amount: 1, method: 'cash' }))).toBe('exceeds_balance');
    // Paying a supplier moves cash, not profit: the ledger still holds only the input VAT.
    expect(ledger()).toHaveLength(1);
  });

  it('writes expired lots off once', () => {
    setLots('ing_milk', [
      { qty: 400, expiryDate: '2020-01-01' },
      { qty: 600, expiryDate: '2999-01-01' },
    ]);
    const entries = must(discardExpiredBatches());
    expect(entries.map((e) => [e.ingredientId, e.qty, e.cost, e.reason])).toEqual([['ing_milk', 400, 240, 'expired']]);
    expect(stockOf('ing_milk')).toMatchObject({ stockQty: 600 });
    expect(must(discardExpiredBatches())).toEqual([]);
    expect(ledgerTotal(LEDGER.WASTAGE)).toBe(240);
  });
});

describe('fractional quantities do not drift', () => {
  it('uses 0.03 g of saffron a portion, two hundred and ten times, and still knows exactly what is left', () => {
    useRestaurant.setState(baseRestaurantData(), true);
    const saffron = ingredientId('saffron');
    // Two 5 g tins and a loose gram at 9.000 a tin: 1800 baisa a gram.
    must(receiveRestock({ supplier: 'Spice souq', supplierInvoiceNo: 'SP-1', date: todayISO(), lines: [{ ingredientId: saffron, qty: 11, packCost: 19_800 }] }));
    expect(stockOf(saffron)).toMatchObject({ stockQty: 11, costMilli: 1_800_000 });
    shiftOpen(0);
    let sold = 0;
    for (let n = 0; n < 30; n++) {
      const order = must(openOrder({ mode: 'takeaway' }));
      must(addLine(order.id, { itemId: itemId('balaleet'), qty: 7 }));
      const paid = must(payOrder(order.id, [{ method: 'card', amount: orderTotals(orderById(order.id)).total }]));
      sold += 7;
      expect(Number.isInteger(paid.cogs)).toBe(true);
      // Exact to the milligram after every sale: no 4.699999999 on the shelf.
      const row = stockOf(saffron);
      expect(row.stockQty).toBe(Math.round((11 - 0.03 * sold) * 1000) / 1000);
      expect(row.batches.map((b) => b.qty)).toEqual([row.stockQty]);
    }
    expect(stockOf(saffron).stockQty).toBe(4.7);
    // 0.21 g a receipt at 1.800 a gram is 378 baisa of saffron — the rest of the recipe is costed with it.
    const first = data().orders[0]!;
    const rates = new Map(data().stock.map((row) => [row.ingredientId, row.costMilli]));
    const recipe = data().recipes.find((r) => r.itemId === itemId('balaleet') && r.sizeId === null)!;
    const milli = recipe.lines.reduce((total, line) => total + line.qty * 7 * rates.get(line.ingredientId)!, 0);
    expect(first.cogs).toBe(Math.round(milli / 1000));
    expect(ledgerTotal(LEDGER.FOOD_COST)).toBe(30 * first.cogs!);
    expect(inventoryRows(data()).find((row) => row.id === saffron)).toMatchObject({ stockQty: 4.7, value: 8460, status: 'low' });
    expect(nonIntegerMoney(persistedRestaurantState(data()))).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/*  Discounts, voids and approvals                                            */
/* -------------------------------------------------------------------------- */

describe('discounts cannot exceed the bill', () => {
  it('bounds a discount when it is keyed and again when the bill shrinks', () => {
    const order = dineIn(1, [BIRYANI, KARAK]); // 2.500
    for (const value of [0, -5, 100.01, Number.NaN]) expect(errorOf(applyDiscount(order.id, { kind: 'percent', value, reason: 'x' }))).toBe('invalid_discount');
    for (const value of [0, -1, 10.5]) expect(errorOf(applyDiscount(order.id, { kind: 'amount', value, reason: 'x' }))).toBe('invalid_discount');
    expect(errorOf(applyDiscount(order.id, { kind: 'amount', value: 2501, reason: 'x' }))).toBe('discount_exceeds_subtotal');
    expect(errorOf(applyDiscount(order.id, { kind: 'bogus' as 'amount', value: 10, reason: 'x' }))).toBe('invalid_discount');
    expect(errorOf(applyDiscount(order.id, { kind: 'amount', value: 500, reason: '   ' }))).toBe('reason_required');

    must(applyDiscount(order.id, { kind: 'amount', value: 2400, reason: 'Complaint' }));
    expect(orderTotals(orderById(order.id)).total).toBe(100);
    // The biryani is removed: the 2.400 discount can no longer be more than the 0.300 left.
    must(voidLine(order.id, orderById(order.id).lines[0]!.id, { reason: 'x' }));
    expect(orderTotals(orderById(order.id))).toMatchObject({ gross: 300, discountGross: 300, total: 0, vat: 0 });
  });
});

describe('roles cannot be bypassed', () => {
  const firedOrder = (): Order => {
    signIn('restaurant_manager');
    const order = takeaway([BIRYANI, KARAK]);
    fire(order.id);
    return orderById(order.id);
  };

  it('keeps payment, refunds and the drawer away from waiters and the kitchen', () => {
    const shift = shiftOpen();
    const order = firedOrder();
    const paidElsewhere = must(payOrder(takeaway([KARAK]).id, [{ method: 'cash', amount: 300 }]));
    for (const role of ['waiter', 'chef', 'barista'] as const) {
      signIn(role);
      expect(errorOf(payOrder(order.id, [{ method: 'cash', amount: 2500 }]))).toBe('forbidden');
      expect(errorOf(voidOrder(paidElsewhere.id, { reason: 'x', managerPin: MANAGER_PIN }))).toBe('forbidden');
      expect(errorOf(openShift({ openingFloat: 0 }))).toBe('forbidden');
      expect(errorOf(addCashMovement(shift.id, { kind: 'pay_out', amount: 100, reason: 'x' }))).toBe('forbidden');
      expect(errorOf(closeShift(shift.id, { countedCash: 0, force: true, managerPin: MANAGER_PIN }))).toBe('forbidden');
    }
    expect(orderById(order.id).status).toBe('open');
    expect(orderById(paidElsewhere.id).status).toBe('paid');
    expect(data().shifts[0]).toMatchObject({ status: 'open', movements: [] });
  });

  it('keeps the kitchen away from orders and each station to its own tickets', () => {
    const order = firedOrder();
    const batch = order.lines[0]!.batchId!;
    for (const role of ['chef', 'barista'] as const) {
      signIn(role);
      expect(errorOf(openOrder({ mode: 'takeaway' }))).toBe('forbidden');
      expect(errorOf(addLine(order.id, KARAK))).toBe('forbidden');
      expect(errorOf(voidLine(order.id, order.lines[0]!.id, { reason: 'x', managerPin: MANAGER_PIN }))).toBe('forbidden');
      expect(errorOf(applyDiscount(order.id, { kind: 'percent', value: 5, reason: 'x', managerPin: MANAGER_PIN }))).toBe('forbidden');
      expect(errorOf(voidOrder(order.id, { reason: 'x', managerPin: MANAGER_PIN }))).toBe('forbidden');
      expect(errorOf(splitOrderByLines(order.id, [[order.lines[0]!.id]]))).toBe('forbidden');
      expect(errorOf(markBillPrinted(order.id))).toBe('forbidden');
    }
    signIn('chef');
    expect(errorOf(bumpTicket(order.id, batch, 'barista'))).toBe('forbidden');
    expect(errorOf(setLineStatus(order.id, order.lines[1]!.id, 'preparing'))).toBe('forbidden');
    signIn('barista');
    expect(errorOf(startLines(order.id, batch, 'kitchen'))).toBe('forbidden');
    for (const role of ['cashier', 'waiter'] as const) {
      signIn(role);
      expect(errorOf(startLines(order.id, batch, 'kitchen'))).toBe('forbidden');
      expect(errorOf(bumpTicket(order.id, batch, 'barista'))).toBe('forbidden');
      expect(errorOf(recallTicket(order.id, batch, 'kitchen'))).toBe('forbidden');
    }
    expect(orderById(order.id).lines.map((l) => l.status)).toEqual(['sent', 'sent']);
  });

  it('leaves the menu, the stock room, the paperwork and the books to the manager', () => {
    const invoice = must(receiveRestock({ supplier: 'Mills', supplierInvoiceNo: 'M-1', date: todayISO(), lines: [{ ingredientId: 'ing_flour', qty: 1000, packCost: 400 }] }));
    const doc = must(addComplianceDoc({ type: 'municipal_license', title_ar: 'ترخيص', title_en: 'Licence', number: 'L1', issueDate: '2026-01-01', expiryDate: '2027-01-01' }));
    for (const role of ['cashier', 'waiter', 'chef', 'barista'] as const) {
      signIn(role);
      const refused: { ok: boolean; error?: string }[] = [
        addMenuItem({ categoryId: 'cat_food', name_ar: 'صنف', name_en: 'Item', price: 100 }),
        updateMenuItem('karak', { price: 1 }),
        addCategory({ name_ar: 'فئة', name_en: 'Category', station: 'kitchen' }),
        updateCategory('cat_food', { active: false }),
        addModifierGroup({ name_ar: 'م', name_en: 'G', min: 0, max: 1, options: [{ name_ar: 'خ', name_en: 'O', price: 0 }] }),
        updateModifierGroup('mod_spice', { min: 0 }),
        // The chef keeps the dish recipes and receives deliveries (checked below).
        ...(role === 'chef' ? [] : [setRecipe('karak', null, [])]),
        addIngredient({ name_ar: 'ملح', name_en: 'Salt', unit: 'g', category: 'dry_goods', packQty: 1000 }),
        updateIngredient('ing_milk', { minQty: 0 }),
        ...(role === 'chef' ? [] : [receiveRestock({ supplier: 'Mills', supplierInvoiceNo: 'M-2', date: todayISO(), lines: [{ ingredientId: 'ing_flour', qty: 1000, packCost: 400 }] })]),
        payRestockInvoice(invoice.id, { amount: 100, method: 'cash' }),
        adjustIngredientStock('ing_milk', { countedQty: 0 }),
        addComplianceDoc({ type: 'health_card', title_ar: 'بطاقة', title_en: 'Card', number: 'H1', issueDate: '2026-01-01', expiryDate: '2027-01-01' }),
        updateComplianceDoc(doc.id, { notes: 'x' }),
        renewComplianceDoc(doc.id, { issueDate: '2027-01-01', expiryDate: '2028-01-01', fee: 1000 }),
        addBranch({ id: 'BR9', name_ar: 'فرع', name_en: 'Branch', address_ar: 'ع', address_en: 'A', licenseNo: 'L9', activityCode: '561007' }),
        updateBranch('BR1-MAWALEH', { receiptFooter_en: 'x' }),
        setActiveBranch('BR1-MAWALEH'),
        updateDeliveryChannel('talabat', { commissionPct: 0 }),
        recordExpense({ category: 'RENT', amount: 1000, memo: 'x' }),
      ];
      expect(refused.map((r) => (r.ok ? 'ok' : r.error))).toEqual(refused.map(() => 'forbidden'));
    }
    // The kitchen records deliveries on account and keeps its recipes; paying at the door stays with the manager.
    signIn('chef');
    expect(errorOf(receiveRestock({ supplier: 'Mills', supplierInvoiceNo: 'M-3', date: todayISO(), lines: [{ ingredientId: 'ing_flour', qty: 1000, packCost: 400 }], paid: 'cash' }))).toBe('forbidden');
    must(receiveRestock({ supplier: 'Mills', supplierInvoiceNo: 'M-3', date: todayISO(), lines: [{ ingredientId: 'ing_flour', qty: 1000, packCost: 400 }] }));
    must(setRecipe('karak', null, []));
    // The floor may not log wastage or 86 a dish; the kitchen may.
    signIn('waiter');
    expect(errorOf(logWastage({ ingredientId: 'ing_milk', qty: 10, reason: 'spoiled' }))).toBe('forbidden');
    expect(errorOf(discardExpiredBatches())).toBe('forbidden');
    expect(errorOf(setItemAvailability('karak', false))).toBe('forbidden');
    signIn('cashier');
    expect(errorOf(logWastage({ ingredientId: 'ing_milk', qty: 10, reason: 'spoiled' }))).toBe('forbidden');
    signIn('barista');
    must(logWastage({ ingredientId: 'ing_milk', qty: 10, reason: 'spoiled' }));
    must(setItemAvailability('karak', false));
  });

  it('refuses everybody who is not signed in to the restaurant', () => {
    const order = firedOrder();
    const attempt = (): (string | undefined)[] =>
      [
        openOrder({ mode: 'takeaway' }),
        addLine(order.id, KARAK),
        sendToKitchen(order.id),
        payOrder(order.id, [{ method: 'cash', amount: 2500 }]),
        voidOrder(order.id, { reason: 'x', managerPin: MANAGER_PIN }),
        applyDiscount(order.id, { kind: 'percent', value: 50, reason: 'x', managerPin: MANAGER_PIN }),
        openShift({ openingFloat: 0 }),
        bumpTicket(order.id, order.lines[0]!.batchId!, 'kitchen'),
        logWastage({ ingredientId: 'ing_milk', qty: 1, reason: 'other' }),
        recordExpense({ category: 'RENT', amount: 1, memo: 'x' }),
        updateMenuItem('karak', { price: 1 }),
      ].map((r) => (r.ok ? undefined : r.error));
    signOut();
    expect(attempt()).toEqual(new Array(11).fill('forbidden'));
    // Managers of other departments are strangers here, PIN or not.
    signIn('logistics_manager');
    expect(attempt()).toEqual(new Array(11).fill('forbidden'));
    signIn('construction_manager');
    expect(attempt()).toEqual(new Array(11).fill('forbidden'));
    expect(orderById(order.id)).toMatchObject({ status: 'open' });
    expect(ledger()).toHaveLength(0);
    // The group owner passes every check.
    signIn('super_admin');
    must(applyDiscount(order.id, { kind: 'percent', value: 50, reason: 'Owner guest' }));
    expect(orderById(order.id).discount!.approvedBy).toBe('DH-0001');
  });
});

describe('manager approval', () => {
  it('accepts only the PIN of a restaurant manager or the group owner, and records who approved', () => {
    const order = takeaway([BIRYANI]);
    fire(order.id);
    signIn('cashier');
    const discount = (managerPin?: string) => applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular', ...(managerPin !== undefined ? { managerPin } : {}) });
    expect(errorOf(discount())).toBe('approval_required');
    expect(errorOf(discount(''))).toBe('approval_required');
    // The cashier's own PIN, a waiter's, and the PINs of managers of other departments are not approvals.
    for (const pin of ['1111', '2222', '4263', '1313']) expect(errorOf(discount(pin))).toBe('invalid_pin');
    expect(orderById(order.id).discount).toBeUndefined();

    const before = audits().length;
    must(discount(MANAGER_PIN));
    expect(orderById(order.id).discount).toMatchObject({ approvedBy: 'RC-3001', reason: 'Regular' });
    expect(audits()).toHaveLength(before + 1);
    expect(audits()[before]).toMatchObject({ action: 'discount', actorId: 'RC-3002', actorRole: 'cashier', workspace: 'restaurant', entityId: order.number, meta: { approvedBy: 'RC-3001', amount: 220 } });

    // The group owner's PIN approves in any department.
    must(removeDiscount(order.id));
    must(discount('9999'));
    expect(orderById(order.id).discount!.approvedBy).toBe('DH-0001');
  });

  it('locks approval by PIN for a minute after five wrong PINs in a row', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.now());
    const order = takeaway([BIRYANI]);
    fire(order.id);
    signIn('cashier');
    const voidIt = (managerPin: string) => voidOrder(order.id, { reason: 'Guess', managerPin });
    for (const pin of ['0000', '0001', '0002', '0003']) expect(errorOf(voidIt(pin))).toBe('invalid_pin');
    expect(errorOf(voidIt('0004'))).toBe('pin_locked');
    // Even the right PIN has to wait — guessing does not pay.
    expect(errorOf(voidIt(MANAGER_PIN))).toBe('pin_locked');
    expect(orderById(order.id).status).toBe('open');
    expect(errorMessage('pin_locked').en).toMatch(/locked/i);
    // A manager who signs in needs no PIN, lock or not.
    signIn('restaurant_manager');
    must(applyDiscount(order.id, { kind: 'percent', value: 5, reason: 'Sorry' }));
    signIn('cashier');
    vi.advanceTimersByTime(61_000);
    must(voidIt(MANAGER_PIN));
    expect(orderById(order.id)).toMatchObject({ status: 'void', void: { approvedBy: 'RC-3001', by: 'RC-3002' } });
  });

  it('asks for approval exactly when food was made', () => {
    shiftOpen();
    signIn('waiter');
    // Nothing fired: the bill is simply discarded.
    const empty = must(openOrder({ mode: 'dine_in', tableId: T(1), guests: 2 }));
    expect(orderNeedsVoidApproval(empty)).toBe(false);
    const before = audits().length;
    const discarded = must(voidOrder(empty.id, { reason: '' }));
    expect(discarded).toMatchObject({ status: 'void' });
    expect(discarded.void).toBeUndefined();
    expect(tableStates(data()).find((t) => t.table.id === T(1))!.status).toBe('free');
    expect(audits().slice(before).map((a) => [a.action, a.entity, a.entityId, a.actorId])).toEqual([['void', 'pos_order', empty.number, 'RC-3003']]);
    const drafts = dineIn(1, [BIRYANI, KARAK]);
    expect(orderNeedsVoidApproval(drafts)).toBe(false);
    must(voidOrder(drafts.id, { reason: '' }));

    // Fired: a reason and a manager.
    const fired = dineIn(2, [BIRYANI, KARAK]);
    fire(fired.id);
    expect(orderNeedsVoidApproval(orderById(fired.id))).toBe(true);
    expect(errorOf(voidOrder(fired.id, { reason: '' }))).toBe('reason_required');
    expect(errorOf(voidOrder(fired.id, { reason: 'Left' }))).toBe('approval_required');
    expect(errorOf(voidLine(fired.id, orderById(fired.id).lines[0]!.id, { reason: 'Left' }))).toBe('approval_required');
    // Once every fired line was voided with approval, closing the empty bill needs no second approval.
    for (const line of orderById(fired.id).lines) must(voidLine(fired.id, line.id, { reason: 'Left', managerPin: MANAGER_PIN }));
    expect(orderNeedsVoidApproval(orderById(fired.id))).toBe(false);
    expect(errorOf(payOrder(fired.id, []))).toBe('forbidden'); // a waiter still cannot settle it
    must(voidOrder(fired.id, { reason: '' }));
    expect(errorOf(voidOrder(fired.id, { reason: '' }))).toBe('order_already_void');

    // A paid order is always a refund.
    signIn('cashier');
    const paid = must(payOrder(takeaway([{ ...WATER }]).id, [{ method: 'cash', amount: 200 }]));
    expect(orderNeedsVoidApproval(paid)).toBe(true);
    expect(errorOf(voidOrder(paid.id, { reason: 'x' }))).toBe('approval_required');
    // Discards are not voids on the shift report; the two voided lines are.
    signIn('restaurant_manager');
    expect(shiftRunningTotals(data(), data().shifts[0]!.id)).toMatchObject({ voidedOrders: { count: 0, amount: 0 }, voidedLines: { count: 2, amount: 2500 } });
  });
});

/* -------------------------------------------------------------------------- */
/*  Status machines                                                           */
/* -------------------------------------------------------------------------- */

describe('status machines reject illegal moves', () => {
  it('freezes a bill once it is paid, cancelled or discarded', () => {
    shiftOpen();
    const other = dineIn(4, [KARAK]);
    const paid = dineIn(1, [BIRYANI, KARAK]);
    must(payOrder(paid.id, [{ method: 'card', amount: 2500 }]));
    const cancelled = dineIn(2, [BIRYANI]);
    fire(cancelled.id);
    must(voidOrder(cancelled.id, { reason: 'Left' }));
    const discarded = dineIn(3, [BIRYANI]);
    must(voidOrder(discarded.id, { reason: '' }));

    for (const id of [paid.id, cancelled.id, discarded.id]) {
      const order = orderById(id);
      const lineId = order.lines[0]!.id;
      const refused: { ok: boolean; error?: string }[] = [
        addLine(id, KARAK),
        updateLine(id, lineId, { qty: 5 }),
        removeLine(id, lineId),
        setOrderDetails(id, { guests: 9 }),
        sendToKitchen(id),
        markBillPrinted(id),
        voidLine(id, lineId, { reason: 'x' }),
        applyDiscount(id, { kind: 'percent', value: 10, reason: 'x' }),
        removeDiscount(id),
        payOrder(id, [{ method: 'card', amount: 2500 }]),
        splitOrderByLines(id, [[lineId]]),
        splitOrderEvenly(id, 2),
        mergeOrders(id, other.id),
        mergeOrders(other.id, id),
        moveOrderToTable(id, T(3)),
      ];
      expect(refused.map((r) => (r.ok ? 'ok' : r.error))).toEqual(refused.map(() => 'order_not_open'));
      expect(orderById(id)).toBe(order);
    }
    expect(errorOf(voidOrder(cancelled.id, { reason: 'x' }))).toBe('order_already_void');
    expect(errorOf(voidOrder('ord_missing', { reason: 'x' }))).toBe('order_not_found');
    expect(errorOf(addLine('ord_missing', KARAK))).toBe('order_not_found');
  });

  it('moves a line only along draft → sent → preparing → ready → served, one step back at most', () => {
    const order = takeaway([BIRYANI, CAKE]);
    const [first, second] = orderById(order.id).lines;
    const status = () => orderById(order.id).lines.map((l) => l.status);
    for (const to of ['sent', 'preparing', 'ready', 'served', 'void', 'draft'] as const) expect(errorOf(setLineStatus(order.id, first!.id, to))).toBe('invalid_transition');
    fire(order.id);
    for (const to of ['served', 'draft', 'void', 'sent'] as const) expect(errorOf(setLineStatus(order.id, first!.id, to))).toBe('invalid_transition');
    must(setLineStatus(order.id, first!.id, 'preparing'));
    for (const to of ['served', 'draft', 'void', 'preparing'] as const) expect(errorOf(setLineStatus(order.id, first!.id, to))).toBe('invalid_transition');
    must(setLineStatus(order.id, first!.id, 'ready'));
    for (const to of ['sent', 'draft', 'void', 'ready'] as const) expect(errorOf(setLineStatus(order.id, first!.id, to))).toBe('invalid_transition');
    must(setLineStatus(order.id, first!.id, 'served'));
    for (const to of ['sent', 'preparing', 'draft', 'void', 'served'] as const) expect(errorOf(setLineStatus(order.id, first!.id, to))).toBe('invalid_transition');
    expect(status()).toEqual(['served', 'sent']);
    // A voided line is out of the flow for good.
    must(voidLine(order.id, second!.id, { reason: 'x' }));
    for (const to of ['sent', 'preparing', 'ready', 'served'] as const) expect(errorOf(setLineStatus(order.id, second!.id, to))).toBe('invalid_transition');
    expect(errorOf(voidLine(order.id, second!.id, { reason: 'x' }))).toBe('line_already_void');
    expect(errorOf(updateLine(order.id, first!.id, { qty: 2 }))).toBe('line_already_sent');
    expect(errorOf(removeLine(order.id, first!.id))).toBe('line_already_sent');
    expect(errorOf(setLineStatus(order.id, 'ln_missing', 'ready'))).toBe('line_not_found');
  });

  it('walks a ticket through start, bump, recall and serve in order only', () => {
    const order = takeaway([BIRYANI]);
    expect(errorOf(startLines(order.id, 'bat_none', 'kitchen'))).toBe('ticket_not_found');
    const batch = fire(order.id);
    expect(errorOf(serveTicket(order.id, batch, 'kitchen'))).toBe('nothing_to_serve');
    expect(errorOf(recallTicket(order.id, batch, 'kitchen'))).toBe('nothing_to_recall');
    expect(errorOf(startLines(order.id, batch, 'barista'))).toBe('ticket_not_found');
    must(startLines(order.id, batch, 'kitchen'));
    expect(errorOf(startLines(order.id, batch, 'kitchen'))).toBe('nothing_to_start');
    must(bumpTicket(order.id, batch, 'kitchen'));
    expect(errorOf(bumpTicket(order.id, batch, 'kitchen'))).toBe('nothing_to_bump');
    must(recallTicket(order.id, batch, 'kitchen'));
    must(bumpTicket(order.id, batch, 'kitchen'));
    must(serveTicket(order.id, batch, 'kitchen'));
    for (const action of [startLines, bumpTicket, recallTicket, serveTicket]) expect(action(order.id, batch, 'kitchen').ok).toBe(false);
    expect(kdsTickets(data(), 'kitchen')).toEqual([]);
  });

  it('opens one shift at a time and never touches a closed one', () => {
    const shift = shiftOpen(10_000);
    expect(errorOf(openShift({ openingFloat: 0 }))).toBe('shift_already_open');
    for (const openingFloat of [-1, 0.5, Number.NaN]) expect(errorOf(openShift({ openingFloat }))).toBe('shift_already_open');
    expect(errorOf(closeShift(shift.id, { countedCash: -1 }))).toBe('invalid_amount');
    expect(errorOf(closeShift(shift.id, { countedCash: 10.5 }))).toBe('invalid_amount');
    const closed = must(closeShift(shift.id, { countedCash: 9000 }));
    expect(closed).toMatchObject({ status: 'closed', expectedCash: 10_000, variance: -1000 });
    expect(errorOf(closeShift(shift.id, { countedCash: 10_000 }))).toBe('shift_not_open');
    expect(errorOf(addCashMovement(shift.id, { kind: 'pay_in', amount: 100, reason: 'x' }))).toBe('shift_not_open');
    expect(errorOf(closeShift('shf_missing', { countedCash: 0 }))).toBe('shift_not_found');
    expect(data().shifts[0]).toBe(closed);
    // No shift, no payment and no refund.
    const order = takeaway([KARAK]);
    expect(errorOf(payOrder(order.id, [{ method: 'cash', amount: 300 }]))).toBe('no_open_shift');
    for (const openingFloat of [-1, 0.5, Number.NaN]) expect(errorOf(openShift({ openingFloat }))).toBe('invalid_amount');
    expect(must(openShift({ openingFloat: 0 })).number).toMatch(/-00002$/);
  });

  it('takes an item off the menu without losing its history', () => {
    shiftOpen();
    const sold = must(payOrder(takeaway([CAKE]).id, [{ method: 'card', amount: 2000 }]));
    const open = takeaway([CAKE]);
    const retired = must(updateMenuItem('cake', { active: false }));
    expect(retired.active).toBe(false);
    expect(audits()[audits().length - 1]).toMatchObject({ action: 'update', entity: 'menu_item', summary_en: 'Took Cake off the menu', meta: { active: false } });
    // Gone from the POS, the costing sheet and the till …
    expect(menuByCategory(data()).flatMap((group) => group.items.map((item) => item.id))).toEqual(['biryani', 'latte', 'karak', 'water']);
    expect(itemCosting(data()).some((row) => row.itemId === 'cake')).toBe(false);
    expect(errorOf(addLine(open.id, CAKE))).toBe('item_not_found');
    // … but the bill that already holds it can still be changed and settled, and the sale keeps its name.
    must(updateLine(open.id, orderById(open.id).lines[0]!.id, { qty: 2 }));
    must(payOrder(open.id, [{ method: 'card', amount: 4000 }]));
    // Two receipts: 2000 → 1905 net, 4000 → 3810 net.
    expect(bestSellers(data(), todayPeriod())).toEqual([{ itemId: 'cake', categoryId: 'cat_food', name_ar: 'كيكة', name_en: 'Cake', qty: 3, net: 5715 }]);
    expect(menuEngineering(data(), todayPeriod()).rows.find((row) => row.itemId === 'cake')).toMatchObject({ qty: 3 });
    expect(sold.lines[0]!.name_en).toBe('Cake');
    // Back on the menu.
    expect(must(updateMenuItem('cake', { active: true })).active).toBeUndefined(); // absent = on the menu
    must(addLine(takeaway().id, CAKE));
  });

  it('keeps a branch that is trading from being switched off', () => {
    expect(errorOf(updateBranch('BR1-MAWALEH', { active: false }))).toBe('branch_in_use');
    must(addBranch({ id: 'BR2-QURUM', name_ar: 'فرع القرم', name_en: 'Qurum branch', address_ar: 'القرم', address_en: 'Qurum', licenseNo: 'L2', activityCode: '561007' }));
    const order = dineIn(1, [KARAK]);
    must(setActiveBranch('BR2-QURUM'));
    expect(errorOf(updateBranch('BR1-MAWALEH', { active: false }))).toBe('branch_has_open_orders');
    must(voidOrder(order.id, { reason: '' }));
    must(updateBranch('BR1-MAWALEH', { active: false }));
    expect(errorOf(setActiveBranch('BR1-MAWALEH'))).toBe('branch_inactive');
    expect(errorMessage('branch_in_use').ar).toMatch(/[؀-ۿ]/);
  });
});

/* -------------------------------------------------------------------------- */
/*  Kitchen tickets across split and merge                                    */
/* -------------------------------------------------------------------------- */

describe('a kitchen ticket survives what happens to the bill', () => {
  it('stays one ticket with the same key when the bill is split, and moves as one', () => {
    const order = dineIn(1, [{ ...BIRYANI, qty: 2 }, CAKE, KARAK], 3);
    const batch = fire(order.id);
    const before = kdsTickets(data(), 'kitchen');
    expect(before.map((t) => t.key)).toEqual([`${batch}:kitchen`]);
    const lines = orderById(order.id).lines;
    const { children } = must(splitOrderByLines(order.id, [[{ lineId: lines[0]!.id, qty: 1 }], [lines[1]!.id]]));

    const after = kdsTickets(data(), 'kitchen');
    expect(after.map((t) => t.key)).toEqual(before.map((t) => t.key));
    expect(after[0]).toMatchObject({ orderId: order.id, orderIds: [order.id, children[0]!.id, children[1]!.id], ticketNo: 1, tableLabel: 'T1', guests: 3, state: 'new' });
    expect(after[0]!.lines.map((l) => [l.itemId, l.qty]).sort()).toEqual([['biryani', 1], ['biryani', 1], ['cake', 1]]);

    signIn('chef');
    must(startLines(order.id, batch, 'kitchen'));
    must(bumpTicket(children[1]!.id, batch, 'kitchen')); // any of its bills names the ticket
    const kitchenLines = [order.id, children[0]!.id, children[1]!.id].flatMap((id) => orderById(id).lines.filter((l) => l.station === 'kitchen'));
    expect(kitchenLines.map((l) => l.status)).toEqual(['ready', 'ready', 'ready']);
    expect(kdsTickets(data(), 'kitchen').map((t) => [t.key, t.state])).toEqual([[`${batch}:kitchen`, 'ready']]);
    must(serveTicket(order.id, batch, 'kitchen'));
    expect(kdsTickets(data(), 'kitchen')).toEqual([]);
    expect(kdsTickets(data(), 'barista').map((t) => t.state)).toEqual(['new']);
  });

  it('keeps its key when two tables are merged', () => {
    const a = dineIn(1, [BIRYANI]);
    const b = dineIn(2, [CAKE]);
    const batchA = fire(a.id);
    const batchB = fire(b.id);
    const keys = () => kdsTickets(data(), 'kitchen').map((t) => t.key).sort();
    expect(keys()).toEqual([`${batchA}:kitchen`, `${batchB}:kitchen`].sort());
    must(mergeOrders(a.id, b.id));
    expect(keys()).toEqual([`${batchA}:kitchen`, `${batchB}:kitchen`].sort());
    expect(kdsTickets(data(), 'kitchen').every((t) => t.orderId === a.id && t.tableLabel === 'T1')).toBe(true);
    must(bumpTicket(b.id, batchB, 'kitchen')); // the stale bill id still finds the ticket
    expect(orderById(a.id).lines.map((l) => l.status)).toEqual(['sent', 'ready']);
  });

  it('strikes through what a cancelled split bill still had in the kitchen and tells the cook when nothing is left', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.now());
    const order = dineIn(1, [BIRYANI, CAKE]);
    const batch = fire(order.id);
    const { children } = must(splitOrderByLines(order.id, [[orderById(order.id).lines[1]!.id]]));
    must(voidOrder(children[0]!.id, { reason: 'One guest left' }));
    vi.advanceTimersByTime(60_000);
    const [ticket] = kdsTickets(data(), 'kitchen');
    expect(ticket).toMatchObject({ key: `${batch}:kitchen`, cancelled: false, state: 'new' });
    expect(ticket!.lines.map((l) => [l.itemId, l.status]).sort()).toEqual([['biryani', 'sent'], ['cake', 'void']]);
    // Bumping the ticket leaves the cancelled bill alone.
    must(bumpTicket(order.id, batch, 'kitchen'));
    expect(orderById(children[0]!.id).lines[0]!.status).toBe('sent');
    must(serveTicket(order.id, batch, 'kitchen'));
    expect(kdsTickets(data(), 'kitchen')).toEqual([]);

    // A ticket with a served line whose last line is voided at the pass: the cook is told.
    const second = takeaway([BIRYANI, CAKE]);
    const batch2 = fire(second.id);
    const [biryani, cake] = orderById(second.id).lines;
    must(setLineStatus(second.id, biryani!.id, 'ready'));
    must(setLineStatus(second.id, biryani!.id, 'served'));
    vi.advanceTimersByTime(60_000);
    must(setLineStatus(second.id, cake!.id, 'preparing'));
    must(voidLine(second.id, cake!.id, { reason: 'Changed mind' }));
    expect(kdsTickets(data(), 'kitchen').map((t) => [t.key, t.cancelled])).toEqual([[`${batch2}:kitchen`, true]]);
    vi.advanceTimersByTime(181_000);
    expect(kdsTickets(data(), 'kitchen')).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/*  Audit trail                                                               */
/* -------------------------------------------------------------------------- */

describe('audit trail', () => {
  /** Run an action and return the audit entries it wrote. */
  function written(action: () => { ok: boolean }): AuditEntry[] {
    const before = audits().length;
    const result = action();
    expect(result.ok, JSON.stringify(result)).toBe(true);
    return audits().slice(before);
  }
  const kinds = (entries: AuditEntry[]) => entries.map((e) => `${e.action}/${e.entity}`);

  it('writes exactly one entry for every action that changes money, stock or a document', () => {
    signIn('cashier');
    const trail: [string, string[]][] = [];
    const log = (name: string, action: () => { ok: boolean }) => trail.push([name, kinds(written(action))]);

    let shiftId = '';
    log('openShift', () => {
      const r = openShift({ openingFloat: 50_000 });
      if (r.ok) shiftId = r.value.id;
      return r;
    });
    const order = dineIn(1, [BIRYANI, CAKE, KARAK, LATTE]);
    const lines = () => orderById(order.id).lines;
    // Taking and firing an order, printing the bill and moving the party are not audited.
    log('openOrder', () => openOrder({ mode: 'takeaway' }));
    log('addLine', () => addLine(order.id, WATER));
    log('updateLine', () => updateLine(order.id, lines()[4]!.id, { qty: 2 }));
    log('removeLine', () => removeLine(order.id, lines()[4]!.id));
    log('setOrderDetails', () => setOrderDetails(order.id, { guests: 4 }));
    log('sendToKitchen', () => sendToKitchen(order.id));
    log('markBillPrinted', () => markBillPrinted(order.id));
    log('moveOrderToTable', () => moveOrderToTable(order.id, T(2)));
    log('voidLine', () => voidLine(order.id, lines()[2]!.id, { reason: 'Spilled', managerPin: MANAGER_PIN }));
    log('applyDiscount', () => applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Wait', managerPin: MANAGER_PIN }));
    log('removeDiscount', () => removeDiscount(order.id));
    let childId = '';
    log('splitOrderByLines', () => {
      const r = splitOrderByLines(order.id, [[lines()[1]!.id]]);
      if (r.ok) childId = r.value.children[0]!.id;
      return r;
    });
    log('mergeOrders', () => mergeOrders(order.id, childId));
    log('payOrder', () => payOrder(order.id, [{ method: 'cash', amount: 10_000 }]));
    log('voidOrder (refund)', () => voidOrder(order.id, { reason: 'Complaint', managerPin: MANAGER_PIN }));
    const fired = takeaway([KARAK]);
    fire(fired.id);
    log('voidOrder (cancel)', () => voidOrder(fired.id, { reason: 'Left', managerPin: MANAGER_PIN }));
    log('voidOrder (discard)', () => voidOrder(takeaway([KARAK]).id, { reason: '' }));
    log('addCashMovement', () => addCashMovement(shiftId, { kind: 'drop', amount: 1000, reason: 'Safe' }));
    log('closeShift', () => closeShift(shiftId, { countedCash: 49_000, force: true, managerPin: MANAGER_PIN }));

    signIn('chef');
    log('logWastage', () => logWastage({ menuItemId: 'cake', qty: 1, reason: 'dropped' }));
    log('setItemAvailability', () => setItemAvailability('cake', false));
    setLots('ing_milk', [{ qty: 100, expiryDate: '2020-01-01' }, { qty: 900 }]);
    setLots('ing_eggs', [{ qty: 6, expiryDate: '2020-01-01' }]);
    const discard = written(() => discardExpiredBatches());

    signIn('restaurant_manager');
    let itemId = '';
    log('addMenuItem', () => {
      const r = addMenuItem({ categoryId: 'cat_food', name_ar: 'شوربة', name_en: 'Soup', price: 900 });
      if (r.ok) itemId = r.value.id;
      return r;
    });
    log('updateMenuItem', () => updateMenuItem(itemId, { price: 950 }));
    log('addCategory', () => addCategory({ name_ar: 'مقبلات', name_en: 'Starters', station: 'kitchen' }));
    log('updateCategory', () => updateCategory('cat_food', { sortOrder: 5 }));
    log('addModifierGroup', () => addModifierGroup({ name_ar: 'الخبز', name_en: 'Bread', min: 0, max: 1, options: [{ name_ar: 'أسمر', name_en: 'Brown', price: 0 }] }));
    log('updateModifierGroup', () => updateModifierGroup('mod_extras', { max: 3 }));
    log('setRecipe', () => setRecipe(itemId, null, [{ ingredientId: 'ing_chicken', qty: 80 }]));
    let ingredientId = '';
    log('addIngredient', () => {
      const r = addIngredient({ name_ar: 'ملح', name_en: 'Salt', unit: 'g', category: 'dry_goods', packQty: 1000, packCost: 150 });
      if (r.ok) ingredientId = r.value.id;
      return r;
    });
    log('updateIngredient', () => updateIngredient(ingredientId, { minQty: 500 }));
    let invoiceId = '';
    log('receiveRestock', () => {
      const r = receiveRestock({ supplier: 'Salt works', supplierInvoiceNo: 'S-1', date: todayISO(), lines: [{ ingredientId, qty: 5000, packCost: 750 }] });
      if (r.ok) invoiceId = r.value.id;
      return r;
    });
    log('payRestockInvoice', () => payRestockInvoice(invoiceId, { amount: 500, method: 'cash' }));
    log('adjustIngredientStock', () => adjustIngredientStock(ingredientId, { countedQty: 4000 }));
    let docId = '';
    log('addComplianceDoc', () => {
      const r = addComplianceDoc({ type: 'pest_control', title_ar: 'عقد مكافحة', title_en: 'Pest contract', number: 'PC-1', issueDate: '2026-01-01', expiryDate: '2026-07-01' });
      if (r.ok) docId = r.value.id;
      return r;
    });
    log('updateComplianceDoc', () => updateComplianceDoc(docId, { notes: 'Quarterly visits' }));
    log('renewComplianceDoc', () => renewComplianceDoc(docId, { issueDate: '2026-07-01', expiryDate: '2027-01-01', fee: 25_000 }));
    log('addBranch', () => addBranch({ id: 'BR2-QURUM', name_ar: 'فرع القرم', name_en: 'Qurum branch', address_ar: 'القرم', address_en: 'Qurum', licenseNo: 'L2', activityCode: '561007' }));
    log('updateBranch', () => updateBranch('BR2-QURUM', { receiptFooter_ar: 'شكراً', receiptFooter_en: 'Thanks' }));
    log('setActiveBranch', () => setActiveBranch('BR2-QURUM'));
    log('updateDeliveryChannel', () => updateDeliveryChannel('talabat', { commissionPct: 22.5 }));
    log('recordExpense', () => recordExpense({ category: 'UTILITIES', amount: 42_000, vat: 2100, memo: { ar: 'فاتورة الكهرباء', en: 'Electricity bill' } }));

    expect(Object.fromEntries(trail)).toEqual({
      openShift: ['shift/pos_shift'],
      openOrder: [],
      addLine: [],
      updateLine: [],
      removeLine: [],
      setOrderDetails: [],
      sendToKitchen: [],
      markBillPrinted: [],
      moveOrderToTable: [],
      voidLine: ['void/pos_order'],
      applyDiscount: ['discount/pos_order'],
      removeDiscount: ['discount/pos_order'],
      splitOrderByLines: ['update/pos_order'],
      mergeOrders: ['update/pos_order'],
      payOrder: ['payment/pos_receipt'],
      'voidOrder (refund)': ['void/pos_receipt'],
      'voidOrder (cancel)': ['void/pos_order'],
      'voidOrder (discard)': ['void/pos_order'],
      addCashMovement: ['shift/pos_shift'],
      closeShift: ['shift/pos_shift'],
      logWastage: ['stock/wastage'],
      setItemAvailability: ['status/menu_item'],
      addMenuItem: ['create/menu_item'],
      updateMenuItem: ['update/menu_item'],
      addCategory: ['create/menu_category'],
      updateCategory: ['update/menu_category'],
      addModifierGroup: ['create/modifier_group'],
      updateModifierGroup: ['update/modifier_group'],
      setRecipe: ['update/recipe'],
      addIngredient: ['create/ingredient'],
      updateIngredient: ['update/ingredient'],
      receiveRestock: ['stock/restock_invoice'],
      payRestockInvoice: ['payment/restock_invoice'],
      adjustIngredientStock: ['stock/ingredient'],
      addComplianceDoc: ['create/compliance_doc'],
      updateComplianceDoc: ['update/compliance_doc'],
      renewComplianceDoc: ['update/compliance_doc'],
      addBranch: ['create/branch'],
      updateBranch: ['update/branch'],
      setActiveBranch: ['settings/branch'],
      updateDeliveryChannel: ['settings/delivery_channel'],
      recordExpense: ['post/expense'],
    });
    // One wastage document — and one entry — per ingredient that had expired lots.
    expect(kinds(discard)).toEqual(['stock/wastage', 'stock/wastage']);

    const mine = audits().filter((e) => e.action !== 'login');
    expect(mine.every((e) => e.workspace === 'restaurant')).toBe(true);
    expect(mine.every((e) => /^(RC-300[1-5])$/.test(e.actorId))).toBe(true);
    expect(mine.every((e) => e.summary_en.length > 8 && /[؀-ۿ]/.test(e.summary_ar))).toBe(true);
    expect(nonIntegerMoney(mine.map((e) => e.meta ?? {}))).toEqual([]);
    expect(verifyAuditChain()).toMatchObject({ valid: true, checked: audits().length });
  });

  it('writes nothing — and changes nothing — when an action is refused', () => {
    shiftOpen();
    const order = dineIn(1, [BIRYANI]);
    fire(order.id);
    signIn('cashier');
    const snapshot = { state: data(), ledger: useLedger.getState().entries, audit: audits().length, counters: JSON.stringify(useNumbering.getState().counters) };
    const refused: { ok: boolean }[] = [
      applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'x' }),
      applyDiscount(order.id, { kind: 'amount', value: 99_999, reason: 'x', managerPin: MANAGER_PIN }),
      voidLine(order.id, orderById(order.id).lines[0]!.id, { reason: '', managerPin: MANAGER_PIN }),
      voidOrder(order.id, { reason: 'x' }),
      payOrder(order.id, [{ method: 'card', amount: 1 }]),
      splitOrderByLines(order.id, [[orderById(order.id).lines[0]!.id]]),
      mergeOrders(order.id, order.id),
      moveOrderToTable(order.id, 'BR1-T99'),
      openOrder({ mode: 'dine_in' }),
      openOrder({ mode: 'delivery', channel: 'akeed' }),
      addLine(order.id, { itemId: 'biryani' }),
      addLine(order.id, { itemId: 'latte', modifierOptionIds: ['opt_mild'] }),
      addCashMovement(data().shifts[0]!.id, { kind: 'drop', amount: 60_000, reason: '  ' }),
      closeShift(data().shifts[0]!.id, { countedCash: 50_000 }),
      receiveRestock({ supplier: '', supplierInvoiceNo: '1', date: todayISO(), lines: [] }),
      logWastage({ ingredientId: 'ing_milk', qty: 1, reason: 'spoiled' }),
      recordExpense({ category: 'RENT', amount: 1, memo: 'x' }),
    ];
    expect(refused.every((r) => !r.ok)).toBe(true);
    expect(data()).toBe(snapshot.state);
    expect(useLedger.getState().entries).toBe(snapshot.ledger);
    expect(audits()).toHaveLength(snapshot.audit);
    expect(JSON.stringify(useNumbering.getState().counters)).toBe(snapshot.counters);
  });

  it('explains every refusal in both languages', () => {
    const codes: RestaurantError[] = ['insufficient_stock', 'pin_locked', 'branch_in_use', 'order_not_open', 'tender_exceeds_balance', 'underpaid', 'approval_required'];
    for (const code of codes) {
      const message = errorMessage(code);
      expect(message.en).toMatch(/^[A-Z]/);
      expect(message.en).not.toMatch(/[؀-ۿ]/);
      expect(message.ar).toMatch(/[؀-ۿ]/);
    }
  });
});

/* -------------------------------------------------------------------------- */
/*  A long, hostile day                                                       */
/* -------------------------------------------------------------------------- */

describe('a long day of random trading', () => {
  /** What one portion uses, written down independently of the recipes in the store. */
  const USES: Record<string, Record<string, number>> = {
    biryani: { ing_chicken: 320 },
    cake: { ing_flour: 100, ing_eggs: 2 },
    'latte:regular': { ing_beans: 18, ing_milk: 200 },
    'latte:large': { ing_beans: 18, ing_milk: 280 },
    karak: { ing_milk: 45 },
    water: {},
    opt_shot: { ing_beans: 9 },
  };
  const COST_MILLI: Record<string, number> = { ing_flour: 400, ing_eggs: 60_000, ing_milk: 600, ing_beans: 11_000, ing_chicken: 1350 };
  const INGREDIENTS = Object.keys(COST_MILLI);

  function usageOf(order: Order): Record<string, number> {
    const usage: Record<string, number> = {};
    const add = (uses: Record<string, number>, qty: number) => {
      for (const [id, each] of Object.entries(uses)) usage[id] = (usage[id] ?? 0) + each * qty;
    };
    for (const line of order.lines) {
      if (line.status === 'void') continue;
      add(USES[line.size ? `${line.itemId}:${line.size.id}` : line.itemId]!, line.qty);
      for (const modifier of line.modifiers) add(USES[modifier.optionId] ?? {}, line.qty);
    }
    return usage;
  }

  it('keeps every figure whole, every shelf at or above zero, and the ledger equal to the documents', () => {
    const t = seededTools(1_248_706);
    const shift = shiftOpen(200_000);
    // The books, kept by hand alongside the store.
    const book: Record<string, number> = { ing_flour: 20_000, ing_eggs: 120, ing_milk: 10_000, ing_beans: 3000, ing_chicken: 20_000 };
    const cost = { ...COST_MILLI };
    let variance = 0;
    let wastage = 0;
    let inputVat = 0;
    let expenses = 0;
    const move = (usage: Record<string, number>, sign: 1 | -1) => {
      for (const [id, qty] of Object.entries(usage)) book[id] = Math.round((book[id]! + sign * qty) * 1000) / 1000;
    };
    const costOf = (usage: Record<string, number>) => Math.round(Object.entries(usage).reduce((sum, [id, qty]) => sum + qty * cost[id]!, 0) / 1000);

    const MENU: AddLineInput[] = [BIRYANI, { itemId: 'biryani', modifierOptionIds: ['opt_hot'] }, CAKE, LATTE, LATTE_LARGE_SHOT, { itemId: 'latte', modifierOptionIds: ['opt_cheese'] }, KARAK, WATER];
    const open = () => data().orders.filter((o) => o.status === 'open');
    const pick = <X,>(list: readonly X[]): X | undefined => (list.length ? list[Math.floor(t.rnd() * list.length)] : undefined);
    const done: Record<string, number> = {};
    const count = (name: string) => (done[name] = (done[name] ?? 0) + 1);

    for (let step = 0; step < 900; step++) {
      // Records are replaced, never edited in place: a frozen store must survive every action.
      if (step % 25 === 0) deepFreeze(data());
      const roll = t.rnd();
      const order = pick(open());
      if (roll < 0.14) {
        const mode = t.pick(['dine_in', 'takeaway', 'drive_up', 'delivery'] as const);
        const r = openOrder(mode === 'dine_in' ? { mode, tableId: T(t.int(1, 4)), guests: t.int(1, 5) } : mode === 'delivery' ? { mode, channel: t.pick(['talabat', 'own_driver'] as const) } : { mode });
        if (r.ok) count('open');
      } else if (roll < 0.4 && order) {
        if (addLine(order.id, { ...t.pick(MENU), qty: t.int(1, 4) }).ok) count('line');
      } else if (roll < 0.48 && order) {
        if (sendToKitchen(order.id).ok) count('send');
      } else if (roll < 0.53) {
        const station = t.pick(['kitchen', 'barista'] as const);
        const ticket = pick(kdsTickets(data(), station).filter((k) => !k.cancelled));
        if (ticket && (ticket.state === 'ready' ? serveTicket : t.chance(0.6) ? bumpTicket : startLines)(ticket.orderId, ticket.batchId, station).ok) count('kds');
      } else if (roll < 0.57 && order && order.lines.length) {
        if (voidLine(order.id, t.pick(order.lines).id, { reason: 'Changed mind' }).ok) count('voidLine');
      } else if (roll < 0.61 && order) {
        const r = order.discount ? removeDiscount(order.id) : applyDiscount(order.id, t.chance(0.5) ? { kind: 'percent', value: t.pick([5, 12.5, 33.3, 100]), reason: 'Promo' } : { kind: 'amount', value: t.int(1, 9) * 111, reason: 'Voucher' });
        if (r.ok) count('discount');
      } else if (roll < 0.65 && order) {
        const line = pick(order.lines.filter((l) => l.status !== 'void'));
        if (line && splitOrderByLines(order.id, [[line.qty > 1 ? { lineId: line.id, qty: 1 } : line.id]]).ok) count('split');
      } else if (roll < 0.68 && order) {
        const other = pick(open().filter((o) => o.id !== order.id));
        if (other && mergeOrders(order.id, other.id).ok) count('merge');
      } else if (roll < 0.84 && order) {
        const total = orderTotals(order).total;
        const kind = t.int(0, 3);
        const tenders: PaymentInput[] =
          total === 0
            ? []
            : order.mode === 'delivery' && order.channel === 'talabat'
              ? [{ method: 'delivery_app', amount: total }]
              : kind === 0
                ? [{ method: 'card', amount: total }]
                : kind === 1
                  ? [{ method: 'cash', amount: Math.ceil(total / 500) * 500 }]
                  : kind === 2 && total > 2
                    ? [{ method: 'card', amount: Math.floor(total / 3) }, { method: 'cash', amount: total }]
                    : must(splitOrderEvenly(order.id, 2)).map((share, i) => ({ method: 'cash' as const, amount: Math.ceil(share / 1000) * 1000, part: i + 1, share }));
        const r = payOrder(order.id, tenders);
        if (r.ok) {
          count('pay');
          const usage = usageOf(r.value);
          // Independent check of the cost of goods of this very receipt.
          expect(r.value.cogs, r.value.receiptNo).toBe(costOf(usage));
          move(usage, -1);
        }
      } else if (roll < 0.875) {
        const target = t.chance(0.6) ? pick(data().orders.filter((o) => o.status === 'paid')) : order;
        if (target) {
          const restock = t.chance(0.4);
          const r = voidOrder(target.id, { reason: 'Complaint', restock });
          if (r.ok) {
            count(target.status === 'paid' ? 'refund' : 'cancel');
            if (target.status === 'paid') {
              if (restock) move(usageOf(target), 1);
              else wastage += target.cogs!;
            }
          }
        }
      } else if (roll < 0.9) {
        if (addCashMovement(shift.id, { kind: t.pick(['drop', 'pay_in', 'pay_out'] as const), amount: t.int(1, 40) * 250, reason: 'Till' }).ok) count('cash');
      } else if (roll < 0.93) {
        if (t.chance(0.5)) {
          const qty = t.int(1, 1200);
          const r = logWastage({ ingredientId: 'ing_milk', qty, reason: 'spoiled' });
          if (r.ok) {
            count('wastage');
            move({ ing_milk: qty }, -1);
            expect(r.value.cost).toBe(Math.round((qty * cost.ing_milk!) / 1000));
            wastage += r.value.cost;
          } else expect(r.error).toBe('insufficient_stock');
        } else {
          const r = must(logWastage({ menuItemId: 'cake', qty: 2, reason: 'overcooked' }));
          count('wastage');
          move({ ing_flour: 200, ing_eggs: 4 }, -1);
          wastage += r.cost;
        }
      } else if (roll < 0.96) {
        const id = t.pick(['ing_milk', 'ing_chicken', 'ing_beans', 'ing_eggs']);
        const qty = t.int(1, 6) * (id === 'ing_eggs' ? 30 : 1000);
        const packCost = t.int(3, 70) * 137;
        const held = Math.max(0, stockOf(id).stockQty);
        const r = must(receiveRestock({ supplier: 'Supplier', supplierInvoiceNo: `S-${step}`, date: todayISO(), lines: [{ ingredientId: id, qty, packCost }] }));
        count('restock');
        cost[id] = Math.round((held * cost[id]! + packCost * 1000) / (held + qty));
        expect(stockOf(id).costMilli).toBe(cost[id]);
        move({ [id]: qty }, 1);
        inputVat += r.vat;
        expect(r.vat).toBe(Math.round(packCost * 0.05 + 1e-9));
      } else if (roll < 0.98) {
        const id = t.pick(INGREDIENTS);
        const counted = t.int(0, 300) * 10;
        const before = book[id]!;
        const ledgerBefore = ledger().length;
        must(adjustIngredientStock(id, { countedQty: counted }));
        count('count');
        const value = Math.round((Math.abs(counted - before) * cost[id]!) / 1000);
        variance += counted < before ? value : -value;
        expect(ledger().length - ledgerBefore).toBe(counted === before || value === 0 ? 0 : 1);
        book[id] = counted;
      } else {
        const amount = t.int(1, 50) * 1000;
        must(recordExpense({ category: t.pick(['SALARIES', 'RENT', 'UTILITIES', 'LICENSES_OTHER'] as const), amount, vat: 50, memo: 'Expense' }));
        count('expense');
        expenses += amount;
        inputVat += 50;
      }

      if (step % 30 === 0 || step === 899) {
        const d = data();
        // Shelves: never negative, lots add up, and the books (shelf − shortfall) match the hand-kept books.
        for (const row of d.stock) {
          expect(row.stockQty, row.ingredientId).toBeGreaterThanOrEqual(0);
          expect(row.shortQty ?? 0, row.ingredientId).toBeGreaterThanOrEqual(0);
          expect(row.batches.every((b) => b.qty > 0)).toBe(true);
          expect(Math.abs(row.batches.reduce((sum, b) => sum + b.qty, 0) - row.stockQty)).toBeLessThan(0.0005);
          if ((row.shortQty ?? 0) > 0) expect(row.stockQty).toBe(0);
          expect(Math.abs(row.stockQty - (row.shortQty ?? 0) - book[row.ingredientId]!), `${row.ingredientId} at step ${step}`).toBeLessThan(0.0005);
        }
        // Money is whole baisa everywhere it is stored.
        expect(nonIntegerMoney(persistedRestaurantState(d))).toEqual([]);
        expect(ledger().every((e) => Number.isInteger(e.amount) && Number.isInteger(e.vat))).toBe(true);
        expect(nonIntegerMoney(audits().map((e) => e.meta ?? {}))).toEqual([]);
      }
    }
    for (const name of ['open', 'line', 'send', 'kds', 'voidLine', 'discount', 'split', 'merge', 'pay', 'refund', 'cancel', 'cash', 'wastage', 'restock', 'count', 'expense']) {
      expect(done[name] ?? 0, name).toBeGreaterThan(0);
    }
    expect(done.pay).toBeGreaterThan(40);

    // Every receipt: the ledger under its number is exactly the document — or nets to zero once refunded.
    const d = data();
    const receipts = d.orders.filter((o) => o.receiptNo);
    expect(new Set(receipts.map((o) => o.receiptNo)).size).toBe(receipts.length);
    expect(new Set(d.orders.map((o) => o.number)).size).toBe(d.orders.length);
    const revenueCodes: string[] = [LEDGER.FOOD_SALES, LEDGER.BEVERAGE_SALES, LEDGER.DELIVERY_SALES];
    for (const order of receipts) {
      const posted = ledgerByRef(order.receiptNo!);
      const revenue = posted.filter((e) => revenueCodes.includes(e.category));
      const live = order.status === 'paid';
      const totals = order.totals!;
      expect(order.payments.reduce((sum, p) => sum + p.amount, 0)).toBe(totals.total);
      expect(order.payments.every((p) => p.method !== 'cash' || p.tendered! - p.change! === p.amount)).toBe(true);
      expect(net(revenue), order.receiptNo).toBe(live ? totals.taxable + totals.exempt : 0);
      expect(vat(revenue), order.receiptNo).toBe(live ? totals.vat : 0);
      expect(net(byCategory(posted, LEDGER.FOOD_COST))).toBe(live ? order.cogs : 0);
      expect(net(byCategory(posted, LEDGER.DELIVERY_COMMISSION))).toBe(live ? (order.commission ?? 0) : 0);
      // Posted once: one entry per category, plus its mirror after a refund.
      for (const category of new Set(posted.map((e) => e.category))) expect(byCategory(posted, category).length).toBe(live ? 1 : 2);
      if (order.mode === 'delivery') expect(revenue.every((e) => e.category === LEDGER.DELIVERY_SALES)).toBe(true);
      else expect(revenue.some((e) => e.category === LEDGER.DELIVERY_SALES)).toBe(false);
    }

    // The sector P&L of the month, computed from the ledger, is what the documents imply.
    const paid = d.orders.filter((o) => o.status === 'paid');
    const sales = sumBy(paid, (o) => o.totals!.taxable + o.totals!.exempt);
    const outputVat = sumBy(paid, (o) => o.totals!.vat);
    const cogs = sumBy(paid, (o) => o.cogs!);
    const commission = sumBy(paid, (o) => o.commission ?? 0);
    const month = { sector: 'restaurant' as const, from: `${todayISO().slice(0, 7)}-01`, to: todayISO() };
    const pnl = profitAndLoss(ledger(), month);
    expect(pnl.revenue).toBe(sales);
    expect(pnl.outputVat).toBe(outputVat);
    expect(ledgerTotal(LEDGER.FOOD_COST)).toBe(cogs);
    expect(ledgerTotal(LEDGER.DELIVERY_COMMISSION)).toBe(commission);
    expect(ledgerTotal(LEDGER.WASTAGE)).toBe(wastage);
    expect(sumBy(d.wastage, (w) => w.cost) + sumBy(d.orders.filter((o) => o.refund && !o.refund.restocked), (o) => o.cogs!)).toBe(wastage);
    expect(ledgerTotal(LEDGER.STOCK_VARIANCE)).toBe(variance);
    expect(pnl.directCost).toBe(cogs + commission + wastage + variance);
    expect(pnl.overhead).toBe(expenses);
    expect(pnl.inputVat).toBe(inputVat + sumBy(paid, (o) => (o.commission ? Math.round(o.commission * 0.05 + 1e-9) : 0)));
    expect(pnl.netProfit).toBe(sales - cogs - commission - wastage - variance - expenses);
    expect(revenueOf(d, todayPeriod())).toEqual({ orders: paid.length, net: sales, vat: outputVat, total: sales + outputVat, cogs });

    // The drawer, counted independently.
    const cashIn = sumBy(d.orders.filter((o) => o.shiftId === shift.id), (o) => sumBy(o.payments.filter((p) => p.method === 'cash'), (p) => p.amount));
    const cashBack = sumBy(d.orders, (o) => o.refund?.cash ?? 0);
    const moved = (kind: string) => sumBy(d.shifts[0]!.movements.filter((m) => m.kind === kind), (m) => m.amount);
    const expected = 200_000 + cashIn - cashBack - moved('drop') - moved('pay_out') + moved('pay_in');
    expect(expected).toBeGreaterThanOrEqual(0);
    const closed = must(closeShift(shift.id, { countedCash: expected - 125, force: true }));
    expect(closed).toMatchObject({ expectedCash: expected, variance: -125 });
    const z = zReport(data(), shift.id)!;
    // The Z-report counts sales as the day's figures and the ledger do: refunds taken back out.
    expect(z.receiptsIssued).toBe(receipts.length);
    expect(z.orders).toBe(receipts.length - z.refunds.count);
    expect(z.orders).toBe(revenueOf(d, todayPeriod()).orders);
    expect(z.tenders.cash + z.tenders.card + z.tenders.delivery_app).toBe(z.total + z.refunds.total);
    expect(z.total).toBe(sales + outputVat);
    expect([z.netSales, z.vat]).toEqual([sales, outputVat]);
    expect(z.grossSales - z.discounts - z.refunds.net!).toBe(z.netSales);
    expect(z.netSales + z.vat).toBe(z.total);
    expect(nonIntegerMoney(z)).toEqual([]);
    expect(verifyAuditChain()).toMatchObject({ valid: true });
  }, 120_000);
});

/* -------------------------------------------------------------------------- */
/*  Across days and months                                                    */
/* -------------------------------------------------------------------------- */

describe('across midnight and month end', () => {
  const at = (date: string, hour: number, minute = 0) => vi.setSystemTime(Date.parse(atOmanTime(date, hour, minute)));
  const JAN31 = '2027-01-31';
  const FEB1 = '2027-02-01';

  it('keeps each day, each shift and each month true when yesterday\'s receipt is refunded today', () => {
    vi.useFakeTimers();
    at(JAN31, 10);
    const shiftA = shiftOpen(50_000);
    const first = must(payOrder(takeaway([BIRYANI]).id, [{ method: 'cash', amount: 5000 }])); // 2.200 = 2095 + 105, cost 432
    const table = dineIn(1, [CAKE]); // 2.000 = 1905 + 95, cost 160
    fire(table.id);
    expect(first.ticketNo).toBe(1);
    expect(table.ticketNo).toBe(2);
    at(JAN31, 23);
    expect(errorOf(closeShift(shiftA.id, { countedCash: 52_200 }))).toBe('open_orders');
    expect(must(closeShift(shiftA.id, { countedCash: 52_200, force: true }))).toMatchObject({ expectedCash: 52_200, variance: 0 });

    at(FEB1, 9, 20);
    const shiftB = shiftOpen(20_000);
    const walkIn = takeaway([KARAK]);
    expect(walkIn.ticketNo).toBe(1); // a new day
    expect(walkIn.number).toBe('ORD-2027-00003');
    const second = must(payOrder(table.id, [{ method: 'card', amount: 2000 }]));
    expect(second).toMatchObject({ shiftId: shiftB.id, receiptNo: 'RC-2027-00002' });
    must(voidOrder(first.id, { reason: 'Found a hair, came back the next day' }));

    const january = { from: '2027-01-01', to: JAN31 };
    const february = { from: FEB1, to: FEB1 };
    const check = () => {
      // The day the receipt was issued keeps it; the refund belongs to the day it was paid back.
      expect(revenueOf(data(), january)).toEqual({ orders: 1, net: 2095, vat: 105, total: 2200, cogs: 432 });
      expect(revenueOf(data(), february)).toEqual({ orders: 0, net: 1905 - 2095, vat: 95 - 105, total: -200, cogs: 160 - 432 });
      expect(dailyRevenue(data(), 2).map((day) => [day.date, day.orders, day.net])).toEqual([
        [JAN31, 1, 2095],
        [FEB1, 0, -190],
      ]);
      expect(hourlyToday(data()).filter((h) => h.orders !== 0 || h.net !== 0)).toEqual([{ hour: 9, orders: 0, net: -190 }]);
      // Only what actually sold in the period is a seller; a refund alone is not.
      expect(bestSellers(data(), february).map((row) => [row.itemId, row.qty, row.net])).toEqual([['cake', 1, 1905]]);
      expect(bestSellers(data(), { from: JAN31, to: FEB1 }).map((row) => row.itemId)).toEqual(['cake']);
      expect(salesByMode(data(), february).map((row) => [row.mode, row.orders, row.net])).toEqual([
        ['dine_in', 1, 1905],
        ['takeaway', -1, -2095],
        ['drive_up', 0, 0],
        ['delivery', 0, 0],
      ]);
      expect(peakHours(data(), 1, undefined, '2027-02-02').orders.flat().every((n) => n >= 0)).toBe(true);
      // Ratios stay presentable on a day that took back more than it sold.
      expect(salesByMode(data(), february).map((row) => row.sharePct)).toEqual([0, 0, 0, 0]);
      expect(averageTicket(data(), february)).toBe(0);
      expect(foodCostPct(data(), february)).toBe(0);
      expect(averageTicket(data(), january)).toBe(2095);
      expect(salesByCategory(data(), { from: JAN31, to: FEB1 }).map((row) => [row.categoryId, row.net, Math.round(row.sharePct)])).toEqual([
        ['cat_food', 1905, 100],
        ['cat_drinks', 0, 0],
      ]);
    };
    check();
    // The ledger tells the same story month by month — a closed month is never rewritten.
    expect(profitAndLoss(ledger(), { sector: 'restaurant', ...january })).toMatchObject({ revenue: 2095, outputVat: 105, directCost: 432 });
    expect(profitAndLoss(ledger(), { sector: 'restaurant', ...february })).toMatchObject({ revenue: -190, outputVat: -10, directCost: 160 - 432 + 432 });
    expect(ledgerByRef(first.receiptNo!).map((e) => [e.date, e.amount]).sort()).toEqual(
      [
        [JAN31, 2095],
        [JAN31, 432],
        [FEB1, -2095],
        [FEB1, -432],
      ].sort(),
    );

    // Each shift reports what happened in it.
    expect(zReport(data(), shiftA.id)).toMatchObject({ orders: 1, total: 2200, refunds: { count: 0, total: 0 }, openOrdersAtClose: 1 });
    // Shift B sold 2.000 and refunded yesterday's 2.200: like the day's figures, it shows −0.200 after refunds.
    expect(shiftRunningTotals(data(), shiftB.id)).toMatchObject({
      orders: 0,
      receiptsIssued: 1,
      total: -200,
      tenders: { cash: 0, card: 2000, delivery_app: 0 },
      refunds: { count: 1, cash: 2200, total: 2200 },
    });
    at(FEB1, 23, 30);
    must(voidOrder(walkIn.id, { reason: '' }));
    expect(must(closeShift(shiftB.id, { countedCash: 17_800 }))).toMatchObject({ expectedCash: 17_800, variance: 0 });

    // Four days on the documents are folded into aggregates: not a figure moves.
    at('2027-02-05', 8);
    const januaryBooks = profitAndLoss(ledger(), { sector: 'restaurant', ...january });
    const februaryBooks = profitAndLoss(ledger(), { sector: 'restaurant', ...february });
    const postingsBefore = ledger().length;
    expect(archiveOldOrders()).toBe(3);
    expect(data().orders).toEqual([]);
    expect(data().archive.map((day) => day.date)).toEqual([JAN31, FEB1]);
    expect(findOrderByNumberOrReceipt(data(), first.receiptNo!)).toBeUndefined();
    // The receipt postings of those days are now daily summaries in the group ledger — same books, fewer lines.
    expect(ledgerByRef(first.receiptNo!)).toEqual([]);
    expect(ledgerByRef(second.receiptNo!)).toEqual([]);
    expect(ledger().length).toBeLessThan(postingsBefore);
    expect(ledger().filter((e) => e.refType === 'pos_receipt')).toEqual([]);
    expect(ledger().filter((e) => e.source === 'compaction').every((e) => e.sector === 'restaurant' && e.refType === 'daily_summary' && e.dimension === 'BR1-MAWALEH')).toBe(true);
    expect(profitAndLoss(ledger(), { sector: 'restaurant', ...january })).toEqual(januaryBooks);
    expect(profitAndLoss(ledger(), { sector: 'restaurant', ...february })).toEqual(februaryBooks);
    // The write-off of the refunded food is not a receipt posting: it keeps its own line.
    expect(ledgerByRef(first.number).map((e) => [e.category, e.amount])).toEqual([['WASTAGE', 432]]);
    expect(audits()[audits().length - 1]).toMatchObject({ action: 'post', entity: 'ledger', workspace: 'restaurant' });
    vi.setSystemTime(Date.parse(atOmanTime(FEB1, 12)));
    check();
    expect(nonIntegerMoney(persistedRestaurantState(data()))).toEqual([]);
    expect(zReport(data(), shiftA.id)).toMatchObject({ orders: 1, total: 2200 });
    expect(archiveOldOrders()).toBe(0);
  });

  it('still refunds a receipt whose ledger postings were folded into a daily summary', () => {
    vi.useFakeTimers();
    at('2027-03-10', 12);
    const shift = shiftOpen(50_000);
    const paid = must(payOrder(takeaway([BIRYANI]).id, [{ method: 'cash', amount: 2200 }]));
    at('2027-03-12', 9);
    expect(archiveOldOrders()).toBe(0); // the open shift still needs the document
    expect(ledgerByRef(paid.receiptNo!)).toEqual([]);
    expect(profitAndLoss(ledger(), { sector: 'restaurant' })).toMatchObject({ revenue: 2095, outputVat: 105, directCost: 432 });
    // The guest comes back two days later: the refund cannot reverse by number any more and posts mirror entries.
    must(voidOrder(paid.id, { reason: 'Allergic reaction reported' }));
    expect(ledgerByRef(paid.receiptNo!).map((e) => [e.category, e.amount, e.vat, e.date]).sort()).toEqual(
      [
        ['FOOD_SALES', -2095, -105, '2027-03-12'],
        ['FOOD_COST', -432, 0, '2027-03-12'],
      ].sort(),
    );
    expect(profitAndLoss(ledger(), { sector: 'restaurant' })).toMatchObject({ revenue: 0, outputVat: 0, directCost: 432 }); // the food is wastage
    expect(revenueOf(data(), { from: '2027-03-10', to: '2027-03-10' }).net).toBe(2095);
    expect(revenueOf(data(), { from: '2027-03-12', to: '2027-03-12' }).net).toBe(-2095);
    expect(errorOf(voidOrder(paid.id, { reason: 'Again' }))).toBe('order_already_void');
    // Folding again changes nothing, and the mirror entries are folded with the day they belong to later on.
    const lines = ledger().length;
    archiveOldOrders();
    expect(ledger()).toHaveLength(lines);
    expect(must(closeShift(shift.id, { countedCash: 50_000 }))).toMatchObject({ expectedCash: 50_000, variance: 0 });
    at('2027-03-20', 9);
    archiveOldOrders();
    expect(ledger().filter((e) => e.refType === 'pos_receipt')).toEqual([]);
    expect(profitAndLoss(ledger(), { sector: 'restaurant', from: '2027-03-12', to: '2027-03-12' })).toMatchObject({ revenue: -2095, outputVat: -105, directCost: 0 });
    expect(profitAndLoss(ledger(), { sector: 'restaurant', from: '2027-03-10', to: '2027-03-10' })).toMatchObject({ revenue: 2095, outputVat: 105, directCost: 432 });
  });

  it('refuses a document dated in the future', () => {
    const tomorrow = toOmanDate(Date.now() + 86_400_000);
    expect(errorOf(receiveRestock({ supplier: 'Mills', supplierInvoiceNo: 'M-1', date: tomorrow, lines: [{ ingredientId: 'ing_flour', qty: 1, packCost: 1 }] }))).toBe('invalid_date');
    expect(errorOf(receiveRestock({ supplier: 'Mills', supplierInvoiceNo: 'M-1', date: '2026-02-30', lines: [{ ingredientId: 'ing_flour', qty: 1, packCost: 1 }] }))).toBe('invalid_date');
    expect(errorOf(recordExpense({ category: 'RENT', amount: 1000, memo: 'Rent', date: tomorrow }))).toBe('invalid_date');
    const invoice = must(receiveRestock({ supplier: 'Mills', supplierInvoiceNo: 'M-1', date: todayISO(), lines: [{ ingredientId: 'ing_flour', qty: 1000, packCost: 400, expiryDate: todayISO() }] }));
    expect(errorOf(payRestockInvoice(invoice.id, { amount: 1, method: 'cash', date: tomorrow }))).toBe('invalid_date');
    expect(errorOf(receiveRestock({ supplier: 'Mills', supplierInvoiceNo: 'M-2', date: todayISO(), lines: [{ ingredientId: 'ing_flour', qty: 1, packCost: 1, expiryDate: '2020-01-01' }] }))).toBe('invalid_date');
    expect(errorOf(addComplianceDoc({ type: 'health_card', title_ar: 'بطاقة', title_en: 'Card', number: 'H1', issueDate: '2027-01-01', expiryDate: '2026-01-01' }))).toBe('invalid_dates');
  });
});

/* -------------------------------------------------------------------------- */
/*  A store with nothing in it                                                */
/* -------------------------------------------------------------------------- */

describe('before anything has happened', () => {
  it('starts a live café with its branch, tables and delivery channels but an empty menu', () => {
    const live = liveRestaurantData();
    expect(live.branches).toHaveLength(1);
    expect(live.branches[0]!.tables.length).toBeGreaterThan(0);
    expect(live.deliveryChannels.length).toBeGreaterThan(0);
    for (const list of [live.categories, live.items, live.modifierGroups, live.recipes, live.ingredients, live.stock, live.orders, live.shifts]) expect(list).toEqual([]);
  });

  it('lets a live café build its first menu item and sell it before any recipe exists', () => {
    useRestaurant.setState(liveRestaurantData(), true);
    const category = must(addCategory({ name_ar: 'مشروبات ساخنة', name_en: 'Hot drinks', station: 'barista', revenueClass: 'beverage' }));
    const tea = must(addMenuItem({ categoryId: category.id, name_ar: 'كرك', name_en: 'Karak', price: 300, prepMinutes: 3 }));
    shiftOpen();
    const order = takeaway([{ itemId: tea.id, qty: 2 }]);
    const paid = must(payOrder(order.id, [{ method: 'cash', amount: 600 }]));
    expect(paid).toMatchObject({ status: 'paid', cogs: 0 });
    expect(orderTotals(paid)).toMatchObject({ total: 600, vat: 29 });
  });

  it('answers every selector on an empty store and on the bare pre-configured branch', () => {
    for (const state of [emptyRestaurantData(), liveRestaurantData(), baseRestaurantData()]) {
      useRestaurant.setState(state, true);
      const d = data();
      const period = lastDays(30);
      expect(tableStates(d).every((t) => t.status === 'free')).toBe(true);
      expect(openOrders(d)).toEqual([]);
      expect(kdsTickets(d, 'kitchen')).toEqual([]);
      expect(kdsCounts(d)).toEqual({ kitchen: { new: 0, preparing: 0, delayed: 0, ready: 0, active: 0 }, barista: { new: 0, preparing: 0, delayed: 0, ready: 0, active: 0 } });
      expect(currentShift(d)).toBeUndefined();
      expect(closedShifts(d)).toEqual([]);
      expect(shiftRunningTotals(d, 'none')).toBeNull();
      expect(zReport(d, 'none')).toBeNull();
      expect(revenueToday(d)).toEqual({ orders: 0, net: 0, vat: 0, total: 0, cogs: 0 });
      expect(dailyRevenue(d, 7)).toHaveLength(7);
      expect(averageTicket(d)).toBe(0);
      expect(foodCostPct(d, period)).toBe(0);
      expect(salesByMode(d, period).map((row) => row.sharePct)).toEqual([0, 0, 0, 0]);
      expect(salesByCategory(d, period).every((row) => row.net === 0 && row.sharePct === 0)).toBe(true);
      expect(bestSellers(d, period)).toEqual([]);
      expect(hourlyToday(d)).toHaveLength(24);
      const peaks = peakHours(d);
      expect(peaks.orders).toHaveLength(7);
      expect(peaks.orders.every((row) => row.length === 24)).toBe(true);
      expect(peaks).toMatchObject({ maxOrders: 0, maxRevenue: 0 });
      expect(peaks.peak).toBeUndefined();
      const matrix = menuEngineering(d, period);
      expect(matrix.rows.every((row) => row.qty === 0 && Number.isFinite(row.mixPct))).toBe(true);
      expect(stockValue(d).total).toBe(0);
      expect(lowStockIngredients(d).every((row) => row.stockQty === 0)).toBe(true);
      expect(expiringBatches(d, 3)).toEqual([]);
      expect(expiredBatches(d)).toEqual([]);
      expect(ingredientUsage(d, period)).toEqual([]);
      expect(wastageSummary(d, period)).toMatchObject({ total: 0, count: 0 });
      expect(supplierPayables(d)).toEqual({ total: 0, invoices: [] });
      expect(complianceAlerts(d)).toEqual([]);
      expect(recentReceipts(d)).toEqual([]);
      expect(findOrderByNumberOrReceipt(d, '1')).toBeUndefined();
      expect(itemCosting(d).every((row) => Number.isFinite(row.foodCostPct))).toBe(true);
      expect(inventoryRows(d).every((row) => row.value === 0 && row.status === 'out' && row.shortQty === 0)).toBe(true);
    }
  });

  it('derives everything without touching the data it is given', () => {
    const now = Date.parse(atOmanTime(todayISO(), 15, 5));
    const d = deepFreeze(buildRestaurantSeed(now).data);
    const today = todayISO();
    const period = lastDays(30, today);
    // A selector that sorted or patched a stored array in place would throw on the frozen data.
    const results = [
      menuByCategory(d),
      tableStates(d),
      openOrders(d),
      kdsTickets(d, 'kitchen', now),
      kdsTickets(d, 'barista', now),
      kdsCounts(d, now),
      itemCosting(d),
      menuEngineering(d, period),
      inventoryRows(d, undefined, today),
      lowStockIngredients(d, undefined, today),
      expiringBatches(d, 3, undefined, today),
      expiredBatches(d, undefined, today),
      stockValue(d),
      ingredientUsage(d, period),
      wastageSummary(d, period),
      supplierPayables(d),
      closedShifts(d),
      shiftRunningTotals(d, currentShift(d)!.id),
      zReport(d, closedShifts(d)[0]!.id),
      revenueToday(d, undefined, today),
      dailyRevenue(d, 30, undefined, today),
      salesByMode(d, period),
      salesByCategory(d, period),
      bestSellers(d, period, 10),
      peakHours(d, 8, undefined, today),
      hourlyToday(d, undefined, today),
      complianceAlerts(d, 60, undefined, today),
      recentReceipts(d, 10),
      findOrderByNumberOrReceipt(d, '1'),
      d.orders.filter((o) => o.totals).map((o) => [receiptLines(o), orderTenders(o), orderTotals(o)]),
    ];
    expect(results).toHaveLength(30);
    expect(Object.isFrozen(d.orders) && Object.isFrozen(d.orders[0]!.lines)).toBe(true);
    // Called twice on the same data they give the same answer (no hidden state).
    expect(kdsTickets(d, 'kitchen', now)).toEqual(kdsTickets(d, 'kitchen', now));
    expect(bestSellers(d, period, 5)).toEqual(bestSellers(d, period, 5));
    expect(bestSellers(d, period, 5)).toHaveLength(5);
    expect(peakHours(d, 8, undefined, today).peak).toBeDefined();
  });

  it('trades from the bare branch: the first sale needs no stock on record', () => {
    useRestaurant.setState(baseRestaurantData(), true);
    const shift = shiftOpen(0);
    const order = must(openOrder({ mode: 'takeaway' }));
    must(addLine(order.id, { itemId: itemId('karak') }));
    const total = orderTotals(orderById(order.id)).total;
    expect(total).toBeGreaterThan(0);
    const paid = must(payOrder(order.id, [{ method: 'cash', amount: total }]));
    expect(paid.cogs).toBeGreaterThan(0);
    expect(data().stock.every((row) => row.stockQty === 0 && row.batches.length === 0)).toBe(true);
    expect(data().stock.filter((row) => (row.shortQty ?? 0) > 0).length).toBeGreaterThan(0);
    // The cost of the sale is in the books although nothing was on the shelves.
    expect(ledgerTotal(LEDGER.FOOD_COST)).toBe(paid.cogs);
    expect(must(closeShift(shift.id, { countedCash: total }))).toMatchObject({ variance: 0 });
  });
});

/* -------------------------------------------------------------------------- */
/*  React binding                                                             */
/* -------------------------------------------------------------------------- */

describe('useRestaurantQuery', () => {
  it('memoises a selector that builds new arrays and re-runs only when the data or its inputs change', () => {
    let runs = 0;
    const { result, rerender } = renderHook(
      ({ now }: { now: number }) =>
        useRestaurantQuery(
          (d) => {
            runs += 1;
            return kdsTickets(d, 'kitchen', now);
          },
          [now],
        ),
      { initialProps: { now: 1000 } },
    );
    expect(runs).toBe(1);
    const first = result.current;
    rerender({ now: 1000 });
    expect(result.current).toBe(first); // same array: no render loop
    expect(runs).toBe(1);
    rerender({ now: 2000 });
    expect(runs).toBe(2);
    act(() => {
      const order = takeaway([BIRYANI]);
      fire(order.id);
    });
    expect(result.current).toHaveLength(1);
    const afterFire = runs;
    rerender({ now: 2000 });
    expect(runs).toBe(afterFire);
  });
});

/* -------------------------------------------------------------------------- */
/*  Two windows on one device                                                 */
/* -------------------------------------------------------------------------- */

describe('the POS and the kitchen display in two windows', () => {
  const KEY = `${STORAGE_PREFIX}restaurant`;
  type Stored = { state: { orders: Order[] }; version: number };
  const stored = (): Stored => JSON.parse(window.localStorage.getItem(KEY)!) as Stored;
  /** What the other window does: change the saved state — its storage event is still on its way. */
  function otherWindowSaves(change: (state: Stored['state']) => void): void {
    const saved = stored();
    change(saved.state);
    window.localStorage.setItem(KEY, JSON.stringify(saved));
  }

  it('never overwrites what the other window saved a moment ago', () => {
    shiftOpen();
    const order = dineIn(1, [BIRYANI]);
    fire(order.id);
    // The chef bumps the ticket on the kitchen display …
    otherWindowSaves((state) => {
      const line = state.orders.find((o) => o.id === order.id)!.lines[0]!;
      line.status = 'ready';
      line.readyAt = new Date().toISOString();
    });
    expect(orderById(order.id).lines[0]!.status).toBe('sent'); // … and this window has not heard yet
    // … when the waiter adds a line here.
    must(addLine(order.id, KARAK));
    expect(orderById(order.id).lines.map((l) => l.status)).toEqual(['ready', 'draft']);
    expect(stored().state.orders.find((o) => o.id === order.id)!.lines.map((l) => l.status)).toEqual(['ready', 'draft']);

    // The other way round: the bill is paid on a second till while this window still shows it open.
    otherWindowSaves((state) => {
      const saved = state.orders.find((o) => o.id === order.id)!;
      saved.status = 'paid';
    });
    expect(orderById(order.id).status).toBe('open');
    expect(errorOf(payOrder(order.id, [{ method: 'card', amount: 2500 }]))).toBe('order_not_open'); // no second receipt
    expect(errorOf(addLine(order.id, KARAK))).toBe('order_not_open');
    expect(ledger()).toHaveLength(0);
    // Its own next action finds nothing new and simply goes ahead.
    const next = must(openOrder({ mode: 'takeaway' }));
    expect(stored().state.orders.map((o) => o.id)).toContain(next.id);
    expect(window.localStorage.getItem(`${KEY}:rev`)).toBeNull(); // no marker of its own: the core storage layer tracks revisions
  });

  it('keeps its own unsaved work when nothing else was saved', () => {
    const order = takeaway([KARAK]);
    const before = data();
    must(addLine(order.id, CAKE));
    expect(data()).not.toBe(before);
    // A saved state that did not change is not a reason to reload.
    const state = data();
    expect(errorOf(addLine(order.id, { itemId: 'nothing' }))).toBe('item_not_found');
    expect(data()).toBe(state);
  });
});
