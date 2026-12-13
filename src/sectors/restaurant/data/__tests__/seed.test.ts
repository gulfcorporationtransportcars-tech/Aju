import { describe, expect, it } from 'vitest';
import { useAudit, verifyAuditChain } from '@/core/audit';
import { DEMO_ACCOUNTS } from '@/core/auth';
import { addDays, atOmanTime, daysBetween, monthKey, omanWeekday, startOfMonth, toOmanDate } from '@/core/date';
import { profitAndLoss, totalsByCategory, useLedger } from '@/core/ledger';
import { useNumbering } from '@/core/numbering';
import {
  activeLines,
  buildRestaurantSeed,
  buildSeedHistory,
  complianceAlerts,
  complianceDocs,
  currentShift,
  dailyRevenue,
  expiredBatches,
  expiringBatches,
  findRecipe,
  getRestaurant,
  itemCosting,
  kdsCounts,
  kdsTickets,
  lastDays,
  LEDGER,
  lowStockIngredients,
  MONTHLY,
  peakHours,
  persistedRestaurantState,
  restaurantBaselineLedger,
  revenueOf,
  SEED_HISTORY_DAYS,
  SEED_INGREDIENTS,
  SEED_ITEMS,
  SEED_VAT,
  shiftRunningTotals,
  supplierPayables,
  tableStates,
  wastageSummary,
  zReport,
  type RestaurantData,
  type RestaurantSeed,
} from '..';
import { nonIntegerMoney } from './helpers';

// What the store looked like right after it was imported, before any test touched it.
const initialStore = getRestaurant();
const initialLedgerKeys = [...useLedger.getState().seededKeys];
const initialLedger = [...useLedger.getState().entries];
const initialAudit = [...useAudit.getState().entries];
const initialCounters = { ...useNumbering.getState().counters };

const ARABIC = /[؀-ۿ]/;
const DAY = '2026-12-12'; // a Saturday
const at = (hour: number, minute = 0, date = DAY) => Date.parse(atOmanTime(date, hour, minute));

const MORNING = at(10, 30);
const seeds = new Map<number, RestaurantSeed>();
const seedAt = (now: number): RestaurantSeed => {
  let seed = seeds.get(now);
  if (!seed) seeds.set(now, (seed = buildRestaurantSeed(now)));
  return seed;
};
const morning = () => seedAt(MORNING).data;
const staffIds = new Set(DEMO_ACCOUNTS.map((a) => a.employeeId));
const restaurantStaff = DEMO_ACCOUNTS.filter((a) => a.employeeId.startsWith('RC-'));

/** Everything that must hold for a seeded data set whatever the time of day. */
function expectIntegrity(d: RestaurantData, now: number): void {
  const today = toOmanDate(now);
  const itemIds = new Set(d.items.map((i) => i.id));
  const ingredientIds = new Set(d.ingredients.map((i) => i.id));
  const tableIds = new Set(d.branches.flatMap((b) => b.tables.map((t) => t.id)));
  const shiftIds = new Set(d.shifts.map((s) => s.id));
  const branchIds = new Set(d.branches.map((b) => b.id));

  expect(nonIntegerMoney(persistedRestaurantState(d))).toEqual([]);
  expect(new Set(d.orders.map((o) => o.id)).size).toBe(d.orders.length);
  expect(new Set(d.orders.map((o) => o.number)).size).toBe(d.orders.length);
  const receipts = d.orders.filter((o) => o.receiptNo).map((o) => o.receiptNo);
  expect(new Set(receipts).size).toBe(receipts.length);

  for (const order of d.orders) {
    expect(branchIds.has(order.branchId)).toBe(true);
    expect(staffIds.has(order.waiterId)).toBe(true);
    expect(Date.parse(order.openedAt)).toBeLessThanOrEqual(now);
    if (order.mode === 'dine_in') expect(tableIds.has(order.tableId!)).toBe(true);
    if (order.mode === 'delivery') expect(d.deliveryChannels.some((c) => c.id === order.channel)).toBe(true);
    for (const line of order.lines) {
      expect(itemIds.has(line.itemId)).toBe(true);
      expect(line.name_ar).toMatch(ARABIC);
      for (const stamp of [line.sentAt, line.startedAt, line.readyAt, line.servedAt]) if (stamp) expect(Date.parse(stamp)).toBeLessThanOrEqual(now);
    }
    if (order.status === 'paid' || order.refund) {
      expect(order.receiptNo).toMatch(/^RC-\d{4}-\d{5}$/);
      expect(shiftIds.has(order.shiftId!)).toBe(true);
      expect(staffIds.has(order.cashierId!)).toBe(true);
      expect(order.payments.reduce((sum, p) => sum + p.amount, 0)).toBe(order.totals!.total);
      expect(order.totals!.taxable + order.totals!.exempt + order.totals!.vat).toBe(order.totals!.total);
      expect(Date.parse(order.paidAt!)).toBeLessThanOrEqual(now);
    }
  }
  // One party per table.
  const seated = d.orders.filter((o) => o.status === 'open' && o.tableId).map((o) => o.tableId);
  expect(new Set(seated).size).toBe(seated.length);

  for (const row of d.stock) {
    expect(ingredientIds.has(row.ingredientId)).toBe(true);
    expect(row.stockQty).toBeGreaterThanOrEqual(0);
    expect(Math.abs(row.batches.reduce((sum, b) => sum + b.qty, 0) - row.stockQty)).toBeLessThan(0.01);
    expect(row.costMilli).toBeGreaterThan(0);
  }
  for (const entry of d.wastage) {
    expect(entry.ingredientId ? ingredientIds.has(entry.ingredientId) : itemIds.has(entry.menuItemId!)).toBe(true);
    expect(entry.components.every((c) => ingredientIds.has(c.ingredientId))).toBe(true);
    expect(entry.components.reduce((sum, c) => sum + c.cost, 0)).toBe(entry.cost);
    expect(staffIds.has(entry.by)).toBe(true);
    expect(toOmanDate(entry.at) < today).toBe(true);
  }
  for (const invoice of d.restocks) {
    expect(invoice.lines.every((l) => ingredientIds.has(l.ingredientId))).toBe(true);
    expect(invoice.net + invoice.vat).toBe(invoice.total);
    expect(invoice.lines.reduce((sum, l) => sum + l.packCost, 0)).toBe(invoice.net);
    expect(invoice.supplierName_ar).toMatch(ARABIC);
  }
  for (const doc of d.compliance) {
    expect(branchIds.has(doc.branchId)).toBe(true);
    expect(doc.title_ar).toMatch(ARABIC);
    expect(doc.expiryDate > doc.issueDate).toBe(true);
    if (doc.holderId) expect(staffIds.has(doc.holderId)).toBe(true);
  }
}

describe('seeded menu', () => {
  const d = morning();

  it('offers at least 60 bilingual items across the six categories', () => {
    expect(d.categories.map((c) => c.name_en)).toEqual(['Breakfast', 'Main Meals', 'Sandwiches & Grills', 'Specialty Coffee', 'Cold Drinks', 'Desserts']);
    expect(d.categories.map((c) => c.station)).toEqual(['kitchen', 'kitchen', 'kitchen', 'barista', 'barista', 'kitchen']);
    expect(d.items.length).toBeGreaterThanOrEqual(60);
    expect(d.items.length).toBe(SEED_ITEMS.length);
    for (const category of d.categories) {
      expect(category.name_ar).toMatch(ARABIC);
      expect(d.items.filter((i) => i.categoryId === category.id).length).toBeGreaterThanOrEqual(8);
    }
    expect(new Set(d.items.map((i) => i.id)).size).toBe(d.items.length);
    for (const item of d.items) {
      expect(item.name_ar).toMatch(ARABIC);
      expect(item.description_ar).toMatch(ARABIC);
      expect(item.name_en).toMatch(/^[A-Z]/);
      expect(item.description_en.length).toBeGreaterThan(5);
      expect(d.categories.some((c) => c.id === item.categoryId)).toBe(true);
      expect(item.modifierGroupIds.every((id) => d.modifierGroups.some((g) => g.id === id))).toBe(true);
      expect(item.prepMinutes).toBeGreaterThan(0);
      // Real 3-decimal OMR shelf prices: whole baisa, to the nearest 50.
      for (const price of [item.price, ...(item.sizes ?? []).map((s) => s.price)]) {
        expect(Number.isInteger(price)).toBe(true);
        expect(price % 50).toBe(0);
        expect(price).toBeGreaterThanOrEqual(200);
        expect(price).toBeLessThanOrEqual(8500);
      }
      if (item.sizes) expect(item.sizes.some((s) => s.id === item.defaultSizeId)).toBe(true);
    }
    // The dishes the owner asked for are on the menu.
    const names = d.items.map((i) => i.name_en.toLowerCase()).join(' | ');
    for (const dish of ['omani breakfast', 'khubz rakhal', 'balaleet', 'shakshuka', 'foul', 'chicken biryani', 'shuwa', 'majboos', 'kingfish', 'mishkak', 'mandi', 'shawarma', 'zinger', 'club sandwich', 'halloumi wrap', 'spanish latte', 'v60', 'qahwa', 'karak', 'turkish coffee', 'lemon mint', 'mojito', 'laban', 'halwa', 'luqaimat', 'kunafa', 'saffron milk cake', 'date pudding', 'cheesecake']) {
      expect(names).toContain(dish);
    }
    expect(d.items.filter((i) => i.sizes?.length).length).toBeGreaterThanOrEqual(15);
    expect(d.modifierGroups.map((g) => g.name_en)).toEqual(['Milk type', 'Coffee extras', 'Sugar level', 'Spice level', 'Add-ons', 'Leave out', 'Ice', 'Dessert extras']);
    expect(d.modifierGroups.flatMap((g) => g.options).filter((o) => o.price > 0).length).toBeGreaterThanOrEqual(8);
  });

  it('has a recipe for every item and size, and every recipe resolves its ingredients', () => {
    const ingredientIds = new Set(d.ingredients.map((i) => i.id));
    for (const item of d.items) {
      for (const sizeId of item.sizes?.length ? item.sizes.map((s) => s.id) : [null]) {
        const recipe = findRecipe(d.recipes, item.id, sizeId);
        expect(recipe, `${item.id} ${sizeId ?? ''}`).toBeDefined();
        expect(recipe!.lines.length).toBeGreaterThan(0);
        for (const line of recipe!.lines) {
          expect(ingredientIds.has(line.ingredientId), `${item.id} → ${line.ingredientId}`).toBe(true);
          expect(line.qty).toBeGreaterThan(0);
        }
      }
    }
    for (const recipe of d.recipes) expect(d.items.some((i) => i.id === recipe.itemId)).toBe(true);
    for (const option of d.modifierGroups.flatMap((g) => g.options)) {
      for (const line of option.recipe ?? []) expect(ingredientIds.has(line.ingredientId)).toBe(true);
    }
    // A larger portion never costs less to make.
    for (const row of itemCosting(d, SEED_VAT)) expect(row.hasRecipe).toBe(true);
  });

  it('gives sensible food-cost percentages and flags a few items above the 35% target', () => {
    const rows = itemCosting(d, SEED_VAT);
    const beverageCategories = new Set(d.categories.filter((c) => c.revenueClass === 'beverage').map((c) => c.id));
    const drinks = rows.filter((r) => beverageCategories.has(r.categoryId));
    const food = rows.filter((r) => !beverageCategories.has(r.categoryId));
    for (const row of drinks) {
      expect(row.foodCostPct, row.itemId).toBeGreaterThan(12);
      expect(row.foodCostPct, row.itemId).toBeLessThan(27);
    }
    for (const row of food) {
      expect(row.foodCostPct, row.itemId).toBeGreaterThan(24);
      expect(row.foodCostPct, row.itemId).toBeLessThan(40);
    }
    const mean = (list: typeof rows) => list.reduce((sum, r) => sum + r.foodCostPct, 0) / list.length;
    expect(mean(drinks)).toBeGreaterThan(15);
    expect(mean(drinks)).toBeLessThan(25);
    expect(mean(food)).toBeGreaterThan(28);
    expect(mean(food)).toBeLessThan(38);
    const flagged = rows.filter((r) => r.overTarget);
    expect(new Set(flagged.map((r) => r.itemId)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(flagged.map((r) => r.itemId)).size).toBeLessThanOrEqual(6);
    expect(flagged.every((r) => !beverageCategories.has(r.categoryId))).toBe(true);
  });

  it('stocks about fifty ingredients with pack costs, reorder points and lots', () => {
    expect(d.ingredients.length).toBeGreaterThanOrEqual(45);
    expect(d.ingredients.length).toBe(SEED_INGREDIENTS.length);
    expect(new Set(d.ingredients.map((i) => i.category)).size).toBe(8);
    for (const ingredient of d.ingredients) {
      expect(ingredient.name_ar).toMatch(ARABIC);
      expect(ingredient.pack_ar).toMatch(ARABIC);
      expect(ingredient.packQty).toBeGreaterThan(0);
      const row = d.stock.find((s) => s.ingredientId === ingredient.id)!;
      expect(row.minQty).toBeGreaterThan(0);
      expect(Number.isInteger(row.costMilli)).toBe(true);
    }
    // Flour at 0.400 OMR/kg is 400 milli-baisa per gram; an egg at 0.060 OMR is 60,000 per piece.
    expect(d.stock.find((s) => s.ingredientId === 'ing_flour')!.costMilli).toBe(400);
    expect(d.stock.find((s) => s.ingredientId === 'ing_eggs')!.costMilli).toBe(60_000);
    // Every ingredient is used by some recipe or modifier.
    const used = new Set([...d.recipes.flatMap((r) => r.lines), ...d.modifierGroups.flatMap((g) => g.options.flatMap((o) => o.recipe ?? []))].map((l) => l.ingredientId));
    expect(d.ingredients.filter((i) => !used.has(i.id)).map((i) => i.id)).toEqual([]);
  });
});

describe('seeded branch and compliance', () => {
  const d = morning();

  it('pre-configures Branch 1 in South Al Mawaleh with its licence and a sixteen-table floor plan', () => {
    expect(d.branches).toHaveLength(1);
    const branch = d.branches[0]!;
    expect(branch).toMatchObject({ id: 'BR1-MAWALEH', licenseNo: 'L3326069', activityCode: '561007', active: true });
    expect(d.activeBranchId).toBe('BR1-MAWALEH');
    expect(branch.address_en).toContain('South Al Mawaleh');
    expect(branch.receiptFooter_ar).toMatch(ARABIC);
    expect(branch.tables).toHaveLength(16);
    expect(new Set(branch.tables.map((t) => t.zone))).toEqual(new Set(['indoor', 'family', 'terrace']));
    expect(new Set(branch.tables.map((t) => t.label)).size).toBe(16);
    for (const table of branch.tables) {
      expect(table.x).toBeGreaterThanOrEqual(0);
      expect(table.y).toBeGreaterThanOrEqual(0);
      expect(table.x + table.w).toBeLessThanOrEqual(100);
      expect(table.y + table.h).toBeLessThanOrEqual(100);
    }
    // No two tables overlap on the map.
    for (const a of branch.tables) {
      for (const b of branch.tables) {
        if (a.id >= b.id) continue;
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, `${a.label} overlaps ${b.label}`).toBe(true);
      }
    }
    expect(d.deliveryChannels.map((c) => [c.id, c.settlement])).toEqual([
      ['talabat', 'app'],
      ['akeed', 'app'],
      ['own_driver', 'direct'],
    ]);
  });

  it('raises the renewal alerts the owner expects', () => {
    const today = toOmanDate(MORNING);
    const docs = complianceDocs(d, undefined, today);
    const byType = (type: string) => docs.filter((a) => a.doc.type === type);
    expect(byType('municipal_license')[0]).toMatchObject({ daysLeft: 40, doc: { number: 'L3326069' } });
    expect(byType('tenancy_contract')[0]).toMatchObject({ daysLeft: 75 });
    expect(byType('civil_defense')).toHaveLength(1);
    expect(byType('pest_control')).toHaveLength(1);

    const cards = byType('health_card');
    expect(cards.map((c) => c.doc.holderId).sort()).toEqual(restaurantStaff.map((a) => a.employeeId).sort());
    expect(cards.filter((c) => c.status === 'expired')).toHaveLength(1);
    expect(cards.filter((c) => c.status === 'critical')).toHaveLength(1);
    expect(cards.filter((c) => c.status === 'warning')).toHaveLength(1);
    for (const card of cards) expect(card.doc.holderName_en).toBe(restaurantStaff.find((a) => a.employeeId === card.doc.holderId)!.name_en);

    const alerts = complianceAlerts(d, 60, undefined, today);
    expect(alerts.map((a) => a.daysLeft)).toEqual([-6, 5, 24, 40]);
    expect(complianceAlerts(d, 90, undefined, today).map((a) => a.doc.type)).toContain('tenancy_contract');
  });
});

describe('seeded live state', () => {
  const d = morning();
  const today = toOmanDate(MORNING);

  it('is internally consistent', () => {
    expectIntegrity(d, MORNING);
    expect(d.seededOn).toBe(today);
  });

  it('has an open shift for the cashier with a 50.000 float and one cash drop', () => {
    const shift = currentShift(d)!;
    expect(shift).toMatchObject({ cashierId: 'RC-3002', openingFloat: 50_000, status: 'open' });
    expect(toOmanDate(shift.openedAt)).toBe(today);
    expect(shift.openedAt).toBe(atOmanTime(today, 6, 30));
    expect(shift.movements.map((m) => m.kind)).toEqual(['drop']);
    expect(shift.expectedCash).toBeUndefined();
    const totals = shiftRunningTotals(d, shift.id)!;
    expect(totals.orders).toBeGreaterThanOrEqual(40);
    expect(totals.tenders.cash).toBeGreaterThan(0);
    expect(totals.tenders.card).toBeGreaterThan(0);
    expect(totals.tenders.delivery_app).toBeGreaterThan(0);
    expect(totals.tenders.cash + totals.tenders.card + totals.tenders.delivery_app).toBe(totals.total + totals.refunds.total);
    expect(totals.refunds.count).toBe(1);
    // The shift card on the dashboard and the "net sales today" tile count the same way.
    const day = dailyRevenue(d, 1, undefined, today)[0]!;
    expect([totals.orders, totals.netSales, totals.vat]).toEqual([day.orders, day.net, day.vat]);
    expect(totals.voidedOrders.count).toBe(1);
    expect(totals.voidedLines.count).toBeGreaterThanOrEqual(2);
    expect(totals.discountCount).toBe(1);
    expect(totals.cashDrops).toBeGreaterThanOrEqual(20_000);
  });

  it("closed yesterday's shift with a small variance and a Z-report that agrees with the day's sales", () => {
    const yesterday = addDays(today, -1);
    const shift = d.shifts.find((s) => s.status === 'closed')!;
    const z = zReport(d, shift.id)!;
    expect(toOmanDate(shift.openedAt)).toBe(yesterday);
    expect(z.variance).toBe(-350);
    expect(z.countedCash - z.expectedCash).toBe(z.variance);
    expect(z.expectedCash).toBe(z.openingFloat + z.cashSales - z.cashRefunds - z.cashDrops - z.payOuts + z.payIns);
    expect(z.cashDrops).toBe(shift.movements.filter((m) => m.kind === 'drop').reduce((sum, m) => sum + m.amount, 0));
    expect(z.grossSales - z.discounts - (z.refunds.net ?? 0)).toBe(z.netSales);
    expect(z.netSales + z.vat).toBe(z.total);
    expect(z.tenders.cash + z.tenders.card + z.tenders.delivery_app).toBe(z.total + z.refunds.total);
    const day = dailyRevenue(d, 2, undefined, today)[0]!;
    expect(day.date).toBe(yesterday);
    expect([z.orders, z.netSales, z.vat]).toEqual([day.orders, day.net, day.vat]);
    expect(Object.values(z.byMode).reduce((sum, m) => sum + m.orders, 0)).toBe(z.orders);
    expect(nonIntegerMoney(z)).toEqual([]);
    expect(shift.number < currentShift(d)!.number).toBe(true);
  });

  it('seats five parties, one of them with the bill printed', () => {
    const occupied = tableStates(d, undefined, SEED_VAT).filter((t) => t.status !== 'free');
    expect(occupied.map((t) => [t.table.label, t.status])).toEqual([
      ['T1', 'occupied'],
      ['T3', 'bill_printed'],
      ['T6', 'occupied'],
      ['F2', 'occupied'],
      ['O2', 'occupied'],
    ]);
    for (const state of occupied) {
      const minutes = (MORNING - Date.parse(state.occupiedSince!)) / 60_000;
      expect(minutes).toBeGreaterThanOrEqual(5);
      expect(minutes).toBeLessThanOrEqual(70);
      expect(state.total).toBeGreaterThan(0);
      expect(state.guests).toBeGreaterThanOrEqual(2);
    }
    expect(occupied[0]!.unsentCount).toBe(1); // T1 still has an unsent dessert
    expect(occupied.find((t) => t.table.label === 'O2')!.readyCount).toBeGreaterThan(0);
    const open = d.orders.filter((o) => o.status === 'open');
    expect(open.filter((o) => o.mode === 'dine_in')).toHaveLength(5);
    expect(open.filter((o) => o.mode === 'drive_up')).toHaveLength(1);
    expect(open.find((o) => o.mode === 'drive_up')).toMatchObject({ carPlate: '54321 BH' });
    expect(open.find((o) => o.mode === 'delivery')).toMatchObject({ channel: 'talabat', externalRef: 'TLB-4810273' });
    expect(open.filter((o) => o.mode === 'takeaway')).toHaveLength(0);
    // A line that was voided after it was fired, with its approval.
    const t6 = open.find((o) => o.tableId === 'BR1-T6')!;
    expect(t6.lines.find((l) => l.status === 'void')).toMatchObject({ void: { approvedBy: 'RC-3001', by: 'RC-3003' } });
  });

  it('shows tickets in every urgency state at both stations', () => {
    const counts = kdsCounts(d, MORNING);
    for (const station of ['kitchen', 'barista'] as const) {
      expect(counts[station].new, `${station} new`).toBeGreaterThanOrEqual(1);
      expect(counts[station].preparing, `${station} preparing`).toBeGreaterThanOrEqual(1);
      expect(counts[station].delayed, `${station} delayed`).toBeGreaterThanOrEqual(1);
      expect(counts[station].ready, `${station} ready`).toBeGreaterThanOrEqual(1);
    }
    const kitchen = kdsTickets(d, 'kitchen', MORNING);
    expect(kitchen.find((t) => t.state === 'delayed')).toMatchObject({ tableLabel: 'T6', started: true });
    expect(kitchen[kitchen.length - 1]).toMatchObject({ state: 'ready', mode: 'delivery', channel: 'talabat' });
    const barista = kdsTickets(d, 'barista', MORNING);
    expect(barista.find((t) => t.mode === 'drive_up')).toMatchObject({ state: 'delayed', carPlate: '54321 BH' });
    expect(barista.every((t) => t.lines.every((l) => l.station === 'barista'))).toBe(true);
  });

  it('holds a usual Saturday morning of receipts across every mode and tender, with a split tender, a discount and a refund', () => {
    const paid = d.orders.filter((o) => o.status === 'paid');
    // About 55 by 10:30 on a Saturday, small hours included (the demand curve of the seeded history).
    expect(paid.length).toBeGreaterThanOrEqual(45);
    expect(paid.length).toBeLessThanOrEqual(65);
    expect(new Set(paid.map((o) => o.mode))).toEqual(new Set(['dine_in', 'takeaway', 'drive_up', 'delivery']));
    expect(new Set(paid.flatMap((o) => o.payments.map((p) => p.method)))).toEqual(new Set(['cash', 'card', 'delivery_app']));
    expect(paid.every((o) => toOmanDate(o.paidAt!) === today)).toBe(true);
    expect(paid.some((o) => new Set(o.payments.map((p) => p.method)).size === 2 && !o.payments.some((p) => p.part))).toBe(true); // split tender
    expect(paid.some((o) => o.payments.length === 3 && o.payments.every((p, i) => p.part === i + 1))).toBe(true); // bill split evenly
    const discounted = paid.filter((o) => o.discount);
    expect(discounted).toHaveLength(1);
    expect(discounted[0]).toMatchObject({ discount: { kind: 'percent', value: 10, approvedBy: 'RC-3001' } });
    expect(discounted[0]!.totals!.discount).toBeGreaterThan(0);
    expect(paid.some((o) => o.payments.some((p) => (p.change ?? 0) > 0))).toBe(true);
    expect(paid.every((o) => (o.cogs ?? 0) > 0)).toBe(true);

    const refunded = d.orders.filter((o) => o.refund);
    expect(refunded).toHaveLength(1);
    expect(refunded[0]).toMatchObject({ status: 'void', refund: { restocked: false }, void: { approvedBy: 'RC-3001' } });
    expect(refunded[0]!.refund!.cash).toBe(refunded[0]!.totals!.total);
    expect(d.orders.filter((o) => o.status === 'void' && !o.refund && o.void)).toHaveLength(1); // cancelled before payment

    // Ticket numbers restart each day; order and receipt numbers run on.
    const todays = d.orders.filter((o) => toOmanDate(o.openedAt) === today).map((o) => o.ticketNo);
    expect(Math.min(...todays)).toBe(1);
    expect(new Set(todays).size).toBe(todays.length);
    // Everything paid long ago has left the kitchen.
    expect(paid.flatMap((o) => activeLines(o)).every((l) => l.status === 'served')).toBe(true);
  });

  it('keeps a few ingredients below their reorder point, a few lots about to expire and one expired', () => {
    const low = lowStockIngredients(d, undefined, today).map((r) => r.id);
    for (const id of ['ing_oat_milk', 'ing_halloumi', 'ing_mango_pulp', 'ing_saffron', 'ing_filter_beans']) expect(low).toContain(id);
    expect(low.length).toBeLessThanOrEqual(8);
    const soon = expiringBatches(d, 3, undefined, today);
    expect(soon.length).toBeGreaterThanOrEqual(3);
    expect(soon.length).toBeLessThanOrEqual(9);
    // Which lots are still on the shelf depends on what the morning sold (they are used first-expiry-first-out).
    expect(soon.map((a) => a.ingredient.id)).toEqual(expect.arrayContaining(['ing_kingfish', 'ing_mint', 'ing_chicken']));
    expect(new Set(soon.map((a) => a.ingredient.id)).size).toBeGreaterThanOrEqual(4);
    expect(expiredBatches(d, undefined, today).map((a) => [a.ingredient.id, a.daysLeft])).toEqual([['ing_laban', -1]]);
  });

  it('logged wastage on each of the last fourteen days and received eight deliveries, two still unpaid', () => {
    const days = new Set(d.wastage.map((w) => toOmanDate(w.at)));
    for (let ago = 1; ago <= 14; ago++) expect(days.has(addDays(today, -ago)), `wastage ${ago} days ago`).toBe(true);
    expect(d.wastage.every((w) => daysBetween(toOmanDate(w.at), today) <= 14)).toBe(true);
    const summary = wastageSummary(d, lastDays(15, today));
    expect(summary.count).toBe(d.wastage.length);
    expect(summary.byReason.filter((r) => r.count > 0).length).toBeGreaterThanOrEqual(5);
    expect(summary.total).toBeGreaterThan(80_000);
    expect(summary.total).toBeLessThan(250_000);

    expect(d.restocks).toHaveLength(8);
    expect(d.restocks.filter((r) => r.paymentStatus === 'unpaid')).toHaveLength(2);
    expect(d.restocks.filter((r) => r.paymentStatus === 'paid').every((r) => r.payments.reduce((sum, p) => sum + p.amount, 0) === r.total)).toBe(true);
    expect(supplierPayables(d).invoices).toHaveLength(2);
    expect(supplierPayables(d).total).toBe(d.restocks.filter((r) => r.paymentStatus === 'unpaid').reduce((sum, r) => sum + r.total, 0));
    expect(d.restocks.every((r) => r.date < today && /^RST-\d{4}-\d{5}$/.test(r.number))).toBe(true);
  });
});

describe('seeded sales history', () => {
  const d = morning();
  const today = toOmanDate(MORNING);

  it('covers the previous eight weeks, every day', () => {
    expect(SEED_HISTORY_DAYS).toBe(56);
    expect(d.seedHistory).toHaveLength(56);
    expect(d.seedHistory[0]!.date).toBe(addDays(today, -56));
    expect(d.seedHistory[55]!.date).toBe(addDays(today, -1));
    expect(d.archive).toEqual([]);
    for (const day of d.seedHistory) {
      const net = day.cells.reduce((sum, c) => sum + c[3], 0);
      expect(net).toBeGreaterThan(500_000);
      expect(net).toBeLessThan(1_600_000);
      expect(day.items.reduce((sum, i) => sum + i[2], 0)).toBe(net);
      expect(day.cells.every((c) => c.every(Number.isInteger) && c[0] >= 0 && c[0] <= 23 && c[1] >= 0 && c[1] <= 3)).toBe(true);
    }
    expect(buildSeedHistory(today, 'BR1-MAWALEH').days).toBe(d.seedHistory); // memoised, regenerated on load
  });

  it('is busier from Thursday to Saturday and peaks at breakfast and in the evening', () => {
    const days = dailyRevenue(d, 57, undefined, today).slice(0, 56);
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const weekend = mean(days.filter((x) => [4, 5, 6].includes(omanWeekday(x.date))).map((x) => x.net));
    const weekdays = mean(days.filter((x) => [0, 1, 2, 3].includes(omanWeekday(x.date))).map((x) => x.net));
    expect(weekend).toBeGreaterThan(weekdays * 1.15);
    // About 29,500 OMR a month, as in the ledger baseline.
    const monthly = mean(days.map((x) => x.net)) * 30.4;
    expect(monthly).toBeGreaterThan(26_500_000);
    expect(monthly).toBeLessThan(32_500_000);

    const peak = peakHours(d, 8, undefined, today);
    expect(peak.weeks).toBe(8);
    const byHour = Array.from({ length: 24 }, (_, hour) => peak.orders.reduce((sum, row) => sum + row[hour]!, 0));
    expect(byHour[8]).toBeGreaterThan(byHour[11]! * 1.5); // breakfast peak
    expect(byHour[21]).toBeGreaterThan(byHour[15]! * 1.8); // evening peak
    expect(byHour[3]).toBeLessThan(byHour[8]! * 0.15); // quiet small hours
    expect(peak.orders[5]!.reduce((a, b) => a + b, 0)).toBeGreaterThan(peak.orders[1]!.reduce((a, b) => a + b, 0)); // Friday > Monday
    expect(peak.maxOrders).toBeGreaterThan(0);
  });
});

describe('seeded ledger and audit trail', () => {
  const seed = seedAt(MORNING);
  const today = toOmanDate(MORNING);

  it('posts the current month so that the ledger agrees with the screens', () => {
    const month = monthKey(today);
    expect(seed.ledgerCurrent.every((input) => monthKey(input.date!) === month && input.sector === 'restaurant')).toBe(true);
    const sum = (category: string, field: 'amount' | 'vat') => seed.ledgerCurrent.filter((i) => i.category === category).reduce((total, i) => total + (i[field] ?? 0), 0);
    const monthToDate = revenueOf(seed.data, { from: startOfMonth(today), to: today });
    const sales = [LEDGER.FOOD_SALES, LEDGER.BEVERAGE_SALES, LEDGER.DELIVERY_SALES];
    expect(sales.reduce((total, c) => total + sum(c, 'amount'), 0)).toBe(monthToDate.net);
    expect(sales.reduce((total, c) => total + sum(c, 'vat'), 0)).toBe(monthToDate.vat);
    expect(sum(LEDGER.FOOD_COST, 'amount')).toBe(monthToDate.cogs);
    expect(sum(LEDGER.DELIVERY_COMMISSION, 'amount')).toBeGreaterThan(0);

    // Wastage logged this month, plus the food made for today's refunded receipt.
    const refunded = seed.data.orders.find((o) => o.refund)!;
    const wastage = seed.data.wastage.filter((w) => monthKey(toOmanDate(w.at)) === month).reduce((total, w) => total + w.cost, 0);
    expect(sum(LEDGER.WASTAGE, 'amount')).toBe(wastage + refunded.cogs!);
    // Input VAT of this month's deliveries.
    expect(sum(LEDGER.STOCK_PURCHASES, 'vat')).toBe(seed.data.restocks.filter((r) => monthKey(r.date) === month).reduce((total, r) => total + r.vat, 0));
    // Overheads accrued to date: 12 of 31 days.
    expect(sum(LEDGER.SALARIES, 'amount')).toBe(Math.round((MONTHLY.SALARIES * 12) / 31));
    expect(sum(LEDGER.RENT, 'amount')).toBe(Math.round((MONTHLY.RENT * 12) / 31));
    // Summaries, not a posting per demo receipt.
    expect(seed.ledgerCurrent.length).toBeLessThan(200);
    expect(seed.ledgerCurrent.every((i) => Number.isInteger(i.amount) && Number.isInteger(i.vat ?? 0))).toBe(true);
  });

  it('generates a baseline around the monthly magnitudes of the business', () => {
    const baseline = restaurantBaselineLedger();
    const months = new Set(baseline.map((i) => i.date!.slice(0, 7)));
    expect(months.size).toBe(23);
    const perMonth = (category: string) => baseline.filter((i) => i.category === category).reduce((total, i) => total + i.amount, 0) / months.size;
    for (const category of Object.keys(MONTHLY) as (keyof typeof MONTHLY)[]) {
      expect(perMonth(LEDGER[category]), category).toBeGreaterThan(MONTHLY[category] * 0.75);
      expect(perMonth(LEDGER[category]), category).toBeLessThan(MONTHLY[category] * 1.15);
    }
    expect(baseline.every((i) => i.source === 'baseline' && i.date! < startOfMonth(toOmanDate(Date.now())))).toBe(true);
  });

  it('seeds plausible audit history: discounts, voids, shifts and deliveries', () => {
    const actions = seed.auditEvents.map((e) => e.action);
    expect(seed.auditEvents.length).toBeGreaterThanOrEqual(12);
    for (const action of ['discount', 'void', 'shift', 'stock', 'status']) expect(actions).toContain(action);
    expect(actions).not.toContain('payment'); // routine receipts are left out
    for (const event of seed.auditEvents) {
      expect(event.workspace).toBe('restaurant');
      expect(event.summary.ar).toMatch(ARABIC);
      expect(event.summary.en.length).toBeGreaterThan(10);
      expect(staffIds.has(event.actor!.id)).toBe(true);
      expect(Date.parse(event.at!)).toBeLessThanOrEqual(MORNING);
    }
    expect(seed.auditEvents.some((e) => e.summary.en.startsWith('Closed shift') && e.meta?.variance === -350)).toBe(true);
  });

  it('continues the document sequences after the seeded documents', () => {
    const last = (prefix: string) => seed.sequences.find((s) => s.prefix === prefix && s.year === 2026)!.seq;
    const seqOf = (number: string) => Number(number.slice(-5));
    expect(last('ORD')).toBe(Math.max(...seed.data.orders.map((o) => seqOf(o.number))));
    expect(last('RC')).toBe(Math.max(...seed.data.orders.filter((o) => o.receiptNo).map((o) => seqOf(o.receiptNo!))));
    expect(last('SHF')).toBe(Math.max(...seed.data.shifts.map((s) => seqOf(s.number))));
    expect(last('RST')).toBe(Math.max(...seed.data.restocks.map((r) => seqOf(r.number))));
    expect(last('WST')).toBe(Math.max(...seed.data.wastage.map((w) => seqOf(w.number))));
    expect(last('ORD')).toBeGreaterThan(50_000); // a business that has traded all year
  });
});

describe('seed robustness', () => {
  it('is deterministic for a given instant', () => {
    const again = buildRestaurantSeed(MORNING);
    expect(again.data).toEqual(seedAt(MORNING).data);
    expect(again.ledgerCurrent).toEqual(seedAt(MORNING).ledgerCurrent);
    expect(again.auditEvents).toEqual(seedAt(MORNING).auditEvents);
  });

  it('tracks a normal day as the day goes on, and stays lively after midnight', () => {
    const count = (now: number) => seedAt(now).data.orders.filter((o) => o.status === 'paid').length;
    const lateNight = at(2, 17);
    const afternoon = at(14, 0);
    const evening = at(23, 45);
    // The scripted bills (discount, refund, split tender, app order …) are there whatever the hour.
    expect(count(lateNight)).toBeGreaterThanOrEqual(7);
    expect(count(afternoon)).toBeGreaterThan(count(MORNING));
    expect(count(evening)).toBeGreaterThan(count(afternoon));
    // By closing time today looks like one of the seeded days.
    const typical = dailyRevenue(seedAt(evening).data, 8, undefined, DAY).slice(0, 7).map((x) => x.net);
    const todayNet = revenueOf(seedAt(evening).data, { from: DAY, to: DAY }).net;
    expect(todayNet).toBeGreaterThan(Math.min(...typical) * 0.7);
    expect(todayNet).toBeLessThan(Math.max(...typical) * 1.2);

    for (const now of [lateNight, afternoon, evening, at(7, 10), at(0, 40), at(9, 0, '2027-01-01'), at(3, 0, '2027-01-02')]) {
      const d = seedAt(now).data;
      expectIntegrity(d, now);
      const counts = kdsCounts(d, now);
      for (const station of ['kitchen', 'barista'] as const) {
        expect([counts[station].new, counts[station].preparing, counts[station].delayed, counts[station].ready].every((n) => n >= 1)).toBe(true);
      }
      expect(tableStates(d, undefined, SEED_VAT).filter((t) => t.status !== 'free')).toHaveLength(5);
      expect(currentShift(d)).toMatchObject({ cashierId: 'RC-3002', openingFloat: 50_000 });
      expect(expiredBatches(d, undefined, toOmanDate(now))).toHaveLength(1);
    }
  }, 120_000);

  it('starts the day on a usual day\'s pace, so "vs a usual day by this hour" reads near 0% in the morning', () => {
    // The seeded morning used to pack 45 receipts into the first hours of the shift (+100% at 08:46).
    const deltas: number[] = [];
    for (const [hour, minute] of [
      [8, 46],
      [9, 6],
      [9, 26],
      [9, 46],
      [10, 26],
      [11, 0],
      [15, 30],
    ] as const) {
      const d = seedAt(at(hour, minute)).data;
      const peak = peakHours(d, 8, undefined, DAY);
      const weekday = omanWeekday(DAY);
      const local = hour + minute / 60;
      let usual = 0;
      let usualOrders = 0;
      for (let h = 0; h < 24; h++) {
        const share = Math.max(0, Math.min(1, local - h));
        usual += ((peak.revenue[weekday]![h] ?? 0) / Math.max(1, peak.weeks)) * share;
        usualOrders += (peak.averageOrders[weekday]![h] ?? 0) * share;
      }
      const today = revenueOf(d, { from: DAY, to: DAY });
      // As many receipts as a usual day by this hour (the refund of the day takes one back out) …
      expect(Math.abs(today.orders - usualOrders), `${hour}:${minute} receipts`).toBeLessThanOrEqual(4);
      // … and takings within the spread of a few dozen baskets.
      const delta = (today.net - usual) / usual;
      expect(Math.abs(delta), `${hour}:${minute} net`).toBeLessThan(0.4);
      deltas.push(delta);
    }
    expect(Math.abs(deltas.reduce((a, b) => a + b, 0) / deltas.length)).toBeLessThan(0.2);
  }, 120_000);

  it('builds a coherent, lively demo at any time of day', () => {
    const problems: string[] = [];
    for (const date of [DAY, '2026-12-31', '2028-02-29']) {
      for (let minute = 150; minute < 24 * 60; minute += date === DAY ? 43 : 211) {
        const now = at(0, minute, date) + (minute % 5) * 11_000;
        const label = `${date} +${minute}m`;
        const d = buildRestaurantSeed(now).data;
        const today = toOmanDate(now);
        const counts = kdsCounts(d, now);
        const paid = d.orders.filter((o) => o.status === 'paid');
        if (d.stock.some((row) => row.stockQty < 0)) problems.push(`${label}: negative stock`);
        for (const station of ['kitchen', 'barista'] as const) {
          if (![counts[station].new, counts[station].preparing, counts[station].delayed, counts[station].ready].every((n) => n >= 1)) problems.push(`${label}: ${station} board`);
        }
        if (tableStates(d, undefined, SEED_VAT).filter((t) => t.status !== 'free').length !== 5) problems.push(`${label}: tables`);
        if (paid.length < 7) problems.push(`${label}: ${paid.length} receipts`);
        if (!paid.some((o) => o.discount)) problems.push(`${label}: no discount`);
        if (!paid.some((o) => o.payments.length === 2 && o.payments[0]!.method !== o.payments[1]!.method)) problems.push(`${label}: no split tender`);
        if (d.orders.filter((o) => o.refund).length !== 1) problems.push(`${label}: refund`);
        if (expiredBatches(d, undefined, today).length !== 1) problems.push(`${label}: expired lots`);
        if (lowStockIngredients(d, undefined, today).length < 5) problems.push(`${label}: low stock`);
        if (d.orders.some((o) => Date.parse(o.openedAt) > now || (o.paidAt !== undefined && Date.parse(o.paidAt) > now))) problems.push(`${label}: future timestamp`);
        if (JSON.stringify(persistedRestaurantState(d)).length >= 1_000_000) problems.push(`${label}: over 1 MB`);
      }
    }
    expect(problems).toEqual([]);
  }, 120_000);

  it('builds even in the first minutes of the day, when nothing has been sold yet', () => {
    const d = seedAt(at(0, 3)).data;
    expectIntegrity(d, at(0, 3));
    expect(d.orders.filter((o) => o.status === 'paid')).toHaveLength(0);
    expect(d.orders.filter((o) => o.status === 'open')).toHaveLength(7);
    expect(currentShift(d)).toBeDefined();
  });

  it('numbers documents correctly across the turn of the year', () => {
    const d = seedAt(at(9, 0, '2027-01-01')).data;
    expect(d.orders.every((o) => o.number.startsWith('ORD-2027-'))).toBe(true);
    expect(currentShift(d)!.number).toBe('SHF-2027-00001');
    expect(d.shifts.find((s) => s.status === 'closed')!.number).toBe('SHF-2026-00365');
    expect(d.restocks.every((r) => r.number.startsWith('RST-2026-'))).toBe(true);
  });

  it('keeps the persisted state well under 1 MB, even at the end of a busy day', () => {
    for (const now of [MORNING, at(23, 55)]) {
      const d = seedAt(now).data;
      const json = JSON.stringify({ state: persistedRestaurantState(d), version: 1 });
      expect(json).not.toContain('seedHistory');
      expect(json.length).toBeLessThan(1_000_000);
      expect(new TextEncoder().encode(json).length).toBeLessThan(1_000_000);
    }
    // The regenerated history alone would have been a fifth of the budget.
    expect(JSON.stringify(seedAt(MORNING).data.seedHistory).length).toBeGreaterThan(150_000);
  });
});

describe('store on first load', () => {
  it('seeds the store, the group ledger, the audit trail and the document sequences once', () => {
    expect(initialStore.branches.map((b) => b.id)).toEqual(['BR1-MAWALEH']);
    expect(initialStore.seededOn).toBe(toOmanDate(Date.now()));
    expect(initialStore.seedHistory).toHaveLength(56);
    expect(initialStore.items.length).toBe(SEED_ITEMS.length);
    expect(initialLedgerKeys).toEqual(expect.arrayContaining(['restaurant-baseline', 'restaurant-current']));
    expect(useAudit.getState().seededKeys).toContain('restaurant-seed');
    expect(initialAudit.filter((e) => e.workspace === 'restaurant').length).toBeGreaterThanOrEqual(12);
    expect(verifyAuditChain(initialAudit, useAudit.getState().anchorHash).valid).toBe(true);

    const year = Number(initialStore.seededOn!.slice(0, 4));
    const maxOrder = Math.max(...initialStore.orders.filter((o) => o.number.startsWith(`ORD-${year}`)).map((o) => Number(o.number.slice(-5))));
    expect(initialCounters[`ORD-${year}`]).toBe(maxOrder);
    expect(initialCounters[`SHF-${year}`]).toBeGreaterThan(0);
  });

  it('gives the group P&L the same current-month revenue as the restaurant screens', () => {
    const today = initialStore.seededOn!;
    const period = { from: startOfMonth(today), to: today };
    const pnl = profitAndLoss(initialLedger, { sector: 'restaurant', ...period });
    const screens = revenueOf(initialStore, period);
    expect(pnl.revenue).toBe(screens.net);
    expect(pnl.outputVat).toBe(screens.vat);
    const categories = totalsByCategory(initialLedger, { sector: 'restaurant', ...period });
    expect(categories.find((c) => c.code === 'FOOD_COST')?.amount ?? 0).toBe(screens.cogs);
    expect(categories.map((c) => c.code)).toEqual(expect.arrayContaining(['SALARIES', 'RENT', 'UTILITIES', 'LICENSES_OTHER']));
    // In the first minutes of a month nothing has been sold in it yet.
    if (screens.orders > 60) {
      expect(categories.map((c) => c.code)).toEqual(expect.arrayContaining(['FOOD_SALES', 'BEVERAGE_SALES', 'DELIVERY_SALES', 'WASTAGE']));
      expect(categories.find((c) => c.code === 'FOOD_SALES')).toMatchObject({ en: 'Food sales', ar: 'مبيعات الأطعمة', kind: 'revenue' });
    }
    // Earlier months come from the baseline.
    const lastMonth = addDays(startOfMonth(today), -1);
    expect(profitAndLoss(initialLedger, { sector: 'restaurant', from: startOfMonth(lastMonth), to: lastMonth }).revenue).toBeGreaterThan(20_000_000);
  });
});
