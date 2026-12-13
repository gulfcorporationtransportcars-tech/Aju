/**
 * Adversarial review of the seeded demo environment and of persistence: the
 * store is loaded fresh (empty storage, modules re-imported) at a chosen
 * instant, and everything it holds is checked against figures recomputed
 * independently in the test.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays, addMonths, atOmanTime, daysBetween, endOfMonth, monthKey, startOfMonth, toOmanDate } from '@/core/date';
import type { LedgerEntry } from '@/core/ledger';
import { STORAGE_PREFIX } from '@/core/lib/persist';
import type { Order, RestaurantData } from '..';

type Restaurant = typeof import('..');
interface Loaded {
  m: Restaurant;
  ledger: typeof import('@/core/ledger');
  audit: typeof import('@/core/audit');
  numbering: typeof import('@/core/numbering');
  auth: typeof import('@/core/auth');
}

/** What a browser does on a page load: a fresh copy of every module, hydrated from whatever storage holds. */
async function load(): Promise<Loaded> {
  vi.resetModules();
  const m = await import('..');
  return {
    m,
    ledger: await import('@/core/ledger'),
    audit: await import('@/core/audit'),
    numbering: await import('@/core/numbering'),
    auth: await import('@/core/auth'),
  };
}

const KEY = `${STORAGE_PREFIX}restaurant`;
const ARABIC = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;
const sum = <X,>(list: readonly X[], pick: (x: X) => number) => list.reduce((total, x) => total + pick(x), 0);
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const seqOf = (number: string) => Number(number.slice(number.lastIndexOf('-') + 1));

/** Ingredients one order used, from the recipes and modifier recipes in the data (written here, not imported). */
function usageOf(d: RestaurantData, order: Order): Map<string, number> {
  const usage = new Map<string, number>();
  for (const line of order.lines) {
    if (line.status === 'void') continue;
    const recipe = d.recipes.find((r) => r.itemId === line.itemId && r.sizeId === (line.size?.id ?? null)) ?? d.recipes.find((r) => r.itemId === line.itemId && r.sizeId === null);
    const portion = new Map<string, number>();
    for (const part of recipe?.lines ?? []) portion.set(part.ingredientId, (portion.get(part.ingredientId) ?? 0) + part.qty);
    for (const modifier of line.modifiers) {
      const option = d.modifierGroups.flatMap((g) => g.options).find((o) => o.id === modifier.optionId);
      for (const part of option?.recipe ?? []) portion.set(part.ingredientId, (portion.get(part.ingredientId) ?? 0) + part.qty);
    }
    for (const [id, each] of portion) if (each > 0) usage.set(id, round3((usage.get(id) ?? 0) + round3(each * line.qty)));
  }
  return usage;
}

/** Every key ending in `_ar` / `_en` anywhere in a value, with its text. */
function bilingualFields(value: unknown, path = '', out: [string, string][] = []): [string, string][] {
  if (Array.isArray(value)) value.forEach((entry, i) => bilingualFields(entry, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const here = path ? `${path}.${key}` : key;
      if (typeof child === 'string' && /_(ar|en)$/.test(key)) out.push([here, child]);
      else bilingualFields(child, here, out);
    }
  }
  return out;
}

/** Every `YYYY-MM-DD` date and ISO instant anywhere in a value. */
function datesIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/.test(value)) out.push(value);
  } else if (Array.isArray(value)) value.forEach((entry) => datesIn(entry, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((entry) => datesIn(entry, out));
  return out;
}

const REAL_TODAY = toOmanDate(Date.now());

/* -------------------------------------------------------------------------- */
/*  A fresh load this afternoon                                               */
/* -------------------------------------------------------------------------- */

describe('the demo environment, loaded fresh at 14:40 today', () => {
  const NOW = Date.parse(atOmanTime(REAL_TODAY, 14, 40));
  const today = REAL_TODAY;
  const year = Number(today.slice(0, 4));
  let app: Loaded;
  let d: RestaurantData;
  let ledgerAtLoad: LedgerEntry[];
  const mine = () => ledgerAtLoad.filter((e) => e.sector === 'restaurant');

  beforeAll(async () => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    app = await load();
    d = app.m.getRestaurant();
    ledgerAtLoad = [...app.ledger.useLedger.getState().entries];
  });
  afterAll(() => vi.useRealTimers());

  it('resolves every reference', () => {
    const branchIds = new Set(d.branches.map((b) => b.id));
    const tableIds = new Set(d.branches.flatMap((b) => b.tables.map((t) => t.id)));
    const categoryIds = new Set(d.categories.map((c) => c.id));
    const groups = new Map(d.modifierGroups.map((g) => [g.id, g]));
    const items = new Map(d.items.map((i) => [i.id, i]));
    const ingredientIds = new Set(d.ingredients.map((i) => i.id));
    const shiftIds = new Set(d.shifts.map((s) => s.id));
    const staff = new Set(app.auth.DEMO_ACCOUNTS.filter((a) => a.employeeId.startsWith('RC-')).map((a) => a.employeeId));
    const orderIds = new Set(d.orders.map((o) => o.id));

    expect(branchIds.has(d.activeBranchId)).toBe(true);
    expect(tableIds.size).toBe(d.branches.reduce((n, b) => n + b.tables.length, 0));
    for (const item of d.items) {
      expect(categoryIds.has(item.categoryId), item.id).toBe(true);
      expect(item.modifierGroupIds.every((id) => groups.has(id)), item.id).toBe(true);
      if (item.sizes) expect(item.sizes.some((s) => s.id === item.defaultSizeId), item.id).toBe(true);
    }
    for (const recipe of d.recipes) {
      const item = items.get(recipe.itemId);
      expect(item, recipe.itemId).toBeDefined();
      if (recipe.sizeId !== null) expect(item!.sizes?.some((s) => s.id === recipe.sizeId), `${recipe.itemId}:${recipe.sizeId}`).toBe(true);
      expect(recipe.lines.length).toBeGreaterThan(0);
      expect(recipe.lines.every((l) => ingredientIds.has(l.ingredientId) && l.qty > 0), recipe.itemId).toBe(true);
    }
    for (const option of d.modifierGroups.flatMap((g) => g.options)) expect((option.recipe ?? []).every((l) => ingredientIds.has(l.ingredientId))).toBe(true);
    for (const row of d.stock) expect(branchIds.has(row.branchId) && ingredientIds.has(row.ingredientId)).toBe(true);
    expect(d.stock).toHaveLength(d.ingredients.length);

    for (const order of d.orders) {
      expect(branchIds.has(order.branchId)).toBe(true);
      expect(staff.has(order.waiterId), order.number).toBe(true);
      if (order.mode === 'dine_in') expect(tableIds.has(order.tableId!), order.number).toBe(true);
      else expect(order.tableId).toBeUndefined();
      if (order.mode === 'delivery') expect(d.deliveryChannels.some((c) => c.id === order.channel)).toBe(true);
      if (order.parentOrderId) expect(orderIds.has(order.parentOrderId)).toBe(true);
      if (order.shiftId) expect(shiftIds.has(order.shiftId)).toBe(true);
      if (order.cashierId) expect(staff.has(order.cashierId)).toBe(true);
      if (order.refund) expect(shiftIds.has(order.refund.shiftId)).toBe(true);
      for (const approver of [order.discount?.approvedBy, order.void?.approvedBy, order.void?.by]) if (approver) expect(staff.has(approver)).toBe(true);
      for (const line of order.lines) {
        const item = items.get(line.itemId);
        expect(item, line.itemId).toBeDefined();
        expect(line.categoryId).toBe(item!.categoryId);
        expect(line.station).toBe(item!.station);
        expect(line.name_en).toBe(item!.name_en);
        if (line.size) expect(item!.sizes!.some((s) => s.id === line.size!.id)).toBe(true);
        else expect(item!.sizes).toBeUndefined();
        for (const modifier of line.modifiers) {
          const group = groups.get(modifier.groupId);
          expect(item!.modifierGroupIds).toContain(modifier.groupId);
          expect(group?.options.find((o) => o.id === modifier.optionId)?.price).toBe(modifier.price);
        }
        // The price on the line is the menu price of the size (or the item) plus its paid add-ons.
        const listed = line.size ? item!.sizes!.find((s) => s.id === line.size!.id)!.price : item!.price;
        expect(line.unitPrice).toBe(listed + sum(line.modifiers, (mod) => mod.price));
        if (line.void) expect(staff.has(line.void.approvedBy) && staff.has(line.void.by)).toBe(true);
      }
    }
    for (const entry of d.wastage) {
      expect(branchIds.has(entry.branchId) && staff.has(entry.by)).toBe(true);
      expect(entry.ingredientId ? ingredientIds.has(entry.ingredientId) : items.has(entry.menuItemId!)).toBe(true);
      expect(entry.components.every((c) => ingredientIds.has(c.ingredientId))).toBe(true);
    }
    for (const invoice of d.restocks) {
      expect(branchIds.has(invoice.branchId) && staff.has(invoice.receivedBy)).toBe(true);
      expect(invoice.lines.every((l) => ingredientIds.has(l.ingredientId))).toBe(true);
    }
    for (const doc of d.compliance) {
      expect(branchIds.has(doc.branchId)).toBe(true);
      if (doc.holderId) expect(staff.has(doc.holderId)).toBe(true);
    }
    for (const shift of d.shifts) {
      expect(branchIds.has(shift.branchId) && staff.has(shift.cashierId)).toBe(true);
      expect(shift.movements.every((mv) => staff.has(mv.by))).toBe(true);
    }
  });

  it('numbers every document once, in this fiscal year', () => {
    const numbered: [string, string[]][] = [
      ['ORD', d.orders.map((o) => o.number)],
      ['RC', d.orders.filter((o) => o.receiptNo).map((o) => o.receiptNo!)],
      ['SHF', d.shifts.map((s) => s.number)],
      ['RST', d.restocks.map((r) => r.number)],
      ['WST', d.wastage.map((w) => w.number)],
    ];
    for (const [prefix, numbers] of numbered) {
      expect(numbers.length, prefix).toBeGreaterThan(0);
      expect(new Set(numbers).size, prefix).toBe(numbers.length);
      for (const number of numbers) expect(number).toMatch(new RegExp(`^${prefix}-(${year}|${year - 1})-\\d{5}$`));
    }
    expect(d.orders.every((o) => o.number.startsWith(`ORD-${toOmanDate(o.openedAt).slice(0, 4)}-`))).toBe(true);
    // Receipts are issued in the order they were paid, without a gap.
    const receipts = d.orders.filter((o) => o.receiptNo).sort((a, b) => a.paidAt!.localeCompare(b.paidAt!));
    const first = seqOf(receipts[0]!.receiptNo!);
    expect(receipts.map((o) => seqOf(o.receiptNo!))).toEqual(receipts.map((_, i) => first + i));
    // Ticket numbers restart with the day and are never reused on it (a split bill would share its parent's).
    const todays = d.orders.filter((o) => toOmanDate(o.openedAt) === today && !o.parentOrderId).map((o) => o.ticketNo);
    expect(new Set(todays).size).toBe(todays.length);
    expect(Math.min(...todays)).toBe(1);
    expect(d.ticketCounters[d.activeBranchId]).toEqual({ date: today, last: Math.max(...todays) });
  });

  it('stores totals that equal an independent recomputation, to the baisa', () => {
    const costMilli = new Map(d.stock.map((s) => [s.ingredientId, s.costMilli]));
    const settled = d.orders.filter((o) => o.totals);
    expect(settled.length).toBeGreaterThanOrEqual(40);
    for (const order of settled) {
      const lines = order.lines.filter((l) => l.status !== 'void');
      const gross = sum(lines, (l) => l.unitPrice * l.qty);
      const off = order.discount ? (order.discount.kind === 'percent' ? Math.round((gross * order.discount.value) / 100) : order.discount.value) : 0;
      // The seed menu is all vatable at 5%, prices inclusive.
      const netOf = (amount: number) => Math.round((amount * 100) / 105);
      const total = gross - off;
      expect(order.totals, order.number).toEqual({
        subtotal: netOf(gross),
        discount: netOf(gross) - netOf(total),
        taxable: netOf(total),
        exempt: 0,
        vat: total - netOf(total),
        total,
        ratePct: 5,
        gross,
        discountGross: off,
        itemCount: sum(lines, (l) => l.qty),
      });
      expect(sum(order.payments, (p) => p.amount), order.number).toBe(total);
      for (const payment of order.payments) {
        expect(payment.amount).toBeGreaterThan(0);
        if (payment.method === 'cash') expect(payment.tendered! - payment.change!).toBe(payment.amount);
        else expect(payment.tendered === undefined && payment.change === undefined).toBe(true);
        if (payment.method === 'delivery_app') expect(order.mode === 'delivery' && order.channel !== 'own_driver').toBe(true);
      }
      // Cost of goods: the recipes of what was sold at the cost rates on the shelves.
      const milli = sum(Array.from(usageOf(d, order)), ([id, qty]) => qty * costMilli.get(id)!);
      expect(order.cogs, order.number).toBe(Math.round(milli / 1000));
      const channel = d.deliveryChannels.find((c) => c.id === order.channel);
      const commission = order.mode === 'delivery' && channel!.settlement === 'app' ? Math.round((netOf(total) * channel!.commissionPct) / 100 + 1e-9) : 0;
      expect(order.commission ?? 0, order.number).toBe(commission);
      expect(order.receiptNo && order.paidAt && order.cashierId && order.shiftId).toBeTruthy();
      if (order.refund) {
        expect(order.status).toBe('void');
        expect(order.refund.cash + order.refund.card + order.refund.delivery_app).toBe(order.refund.total);
        expect(order.refund.total).toBe(total);
      } else expect(order.status).toBe('paid');
    }
    for (const invoice of d.restocks) {
      expect(invoice.net).toBe(sum(invoice.lines, (l) => l.packCost));
      expect(invoice.vat).toBe(Math.round(invoice.net * 0.05 + 1e-9));
      expect(invoice.total).toBe(invoice.net + invoice.vat);
      const paid = sum(invoice.payments, (p) => p.amount);
      expect(invoice.paymentStatus).toBe(paid === 0 ? 'unpaid' : paid < invoice.total ? 'partial' : 'paid');
      expect(paid).toBeLessThanOrEqual(invoice.total);
      for (const line of invoice.lines) expect(line.costMilli).toBe(Math.round((line.packCost * 1000) / line.qty));
    }
    for (const entry of d.wastage) {
      expect(entry.cost).toBe(sum(entry.components, (c) => c.cost));
      expect(entry.cost).toBeGreaterThan(0);
      expect(!!entry.ingredientId !== !!entry.menuItemId).toBe(true);
    }
    expect(app.m.supplierPayables(d).total).toBe(sum(d.restocks.filter((r) => r.paymentStatus !== 'paid'), (r) => r.total - sum(r.payments, (p) => p.amount)));
  });

  it('reconciles the shelves with what was sold today', () => {
    const used = new Map<string, number>();
    for (const order of d.orders.filter((o) => o.receiptNo && !o.refund?.restocked)) {
      for (const [id, qty] of usageOf(d, order)) used.set(id, round3((used.get(id) ?? 0) + qty));
    }
    for (const seed of app.m.SEED_INGREDIENTS) {
      const row = d.stock.find((s) => s.ingredientId === app.m.ingredientId(seed.key))!;
      expect(row.stockQty, seed.key).toBeGreaterThan(0);
      expect(row.shortQty, seed.key).toBeUndefined();
      expect(Math.abs(row.stockQty - (seed.stockQty - (used.get(row.ingredientId) ?? 0))), seed.key).toBeLessThan(0.0005);
      expect(Math.abs(sum(row.batches, (b) => b.qty) - row.stockQty), seed.key).toBeLessThan(0.0005);
      expect(row.batches.every((b) => b.qty > 0 && b.receivedAt <= today)).toBe(true);
      expect(row.costMilli).toBe(Math.round((seed.packCost * 1000) / seed.packQty));
      expect(row.minQty).toBe(seed.minQty);
    }
    // The stock value on the dashboard is the sum of the rows.
    expect(app.m.stockValue(d).total).toBe(sum(d.stock, (s) => Math.round((s.stockQty * s.costMilli) / 1000)));
  });

  it('gives the open shift and yesterday\'s Z-report arithmetic that holds', () => {
    const open = d.shifts.filter((s) => s.status === 'open');
    expect(open).toHaveLength(1);
    const shift = open[0]!;
    expect(shift).toMatchObject({ cashierId: 'RC-3002', openingFloat: 50_000, branchId: 'BR1-MAWALEH' });
    expect(toOmanDate(shift.openedAt)).toBe(today);
    expect(shift.expectedCash === undefined && shift.variance === undefined && shift.zReport === undefined && shift.countedCash === undefined).toBe(true);
    expect(shift.movements.map((mv) => mv.kind)).toEqual(['drop']);
    const receipts = d.orders.filter((o) => o.shiftId === shift.id);
    const running = app.m.shiftRunningTotals(d, shift.id)!;
    expect(running).not.toHaveProperty('expectedCash');
    // Receipts refunded in the shift are taken back out, as the day's figures take them out.
    const refundedHere = d.orders.filter((o) => o.refund?.shiftId === shift.id);
    expect(running.receiptsIssued).toBe(receipts.length);
    expect(running.orders).toBe(receipts.length - refundedHere.length);
    expect(running.total).toBe(sum(receipts, (o) => o.totals!.total) - sum(refundedHere, (o) => o.totals!.total));
    expect(running.tenders).toEqual({
      cash: sum(receipts, (o) => sum(o.payments.filter((p) => p.method === 'cash'), (p) => p.amount)),
      card: sum(receipts, (o) => sum(o.payments.filter((p) => p.method === 'card'), (p) => p.amount)),
      delivery_app: sum(receipts, (o) => sum(o.payments.filter((p) => p.method === 'delivery_app'), (p) => p.amount)),
    });
    expect(running.cashDrops).toBe(shift.movements[0]!.amount);
    // The drawer never went below zero.
    expect(50_000 + running.tenders.cash - running.refunds.cash - running.cashDrops).toBeGreaterThanOrEqual(0);
    expect(app.m.zReport(d, shift.id)).toBeNull();

    const closed = d.shifts.filter((s) => s.status === 'closed');
    expect(closed).toHaveLength(1);
    const z = closed[0]!.zReport!;
    expect(toOmanDate(closed[0]!.openedAt)).toBe(addDays(today, -1));
    expect(closed[0]!.closedAt! < shift.openedAt).toBe(true);
    expect(z.expectedCash).toBe(z.openingFloat + z.tenders.cash - z.refunds.cash - z.cashDrops - z.payOuts + z.payIns);
    expect(z.variance).toBe(z.countedCash - z.expectedCash);
    expect(z.variance).not.toBe(0);
    expect(Math.abs(z.variance)).toBeLessThan(1000);
    expect(closed[0]).toMatchObject({ expectedCash: z.expectedCash, countedCash: z.countedCash, variance: z.variance });
    expect(z.tenders.cash + z.tenders.card + z.tenders.delivery_app).toBe(z.total + z.refunds.total);
    expect(z.netSales + z.vat).toBe(z.total);
    expect(z.grossSales - z.discounts - z.refunds.net!).toBe(z.netSales);
    expect(sum(Object.values(z.byMode), (mode) => mode.total)).toBe(z.total);
    expect(sum(Object.values(z.byMode), (mode) => mode.orders)).toBe(z.orders);
    expect(z.cashDrops).toBe(sum(closed[0]!.movements.filter((mv) => mv.kind === 'drop'), (mv) => mv.amount));
    expect(z.payOuts).toBe(sum(closed[0]!.movements.filter((mv) => mv.kind === 'pay_out'), (mv) => mv.amount));
    // … and it is yesterday's sales.
    const yesterday = app.m.dailyRevenue(d, 2, undefined, today)[0]!;
    expect({ orders: z.orders, net: z.netSales, vat: z.vat, cogs: z.cogs }).toEqual({ orders: yesterday.orders, net: yesterday.net, vat: yesterday.vat, cogs: yesterday.cogs });
  });

  it('posts a ledger that says what the documents say', () => {
    const entries = mine();
    const month = { from: startOfMonth(today), to: today };
    const inMonth = entries.filter((e) => e.date >= month.from && e.date <= month.to);
    const of = (category: string, list = inMonth) => list.filter((e) => e.category === category);
    const amount = (list: LedgerEntry[]) => sum(list, (e) => e.amount);

    // Month to date: revenue, VAT and cost of goods equal the sales the screens report.
    const screens = app.m.revenueOf(d, month);
    const revenue = [...of('FOOD_SALES'), ...of('BEVERAGE_SALES'), ...of('DELIVERY_SALES')];
    expect(amount(revenue)).toBe(screens.net);
    expect(sum(revenue, (e) => e.vat)).toBe(screens.vat);
    expect(amount(of('FOOD_COST'))).toBe(screens.cogs);
    expect(app.ledger.profitAndLoss(ledgerAtLoad, { sector: 'restaurant', ...month })).toMatchObject({ revenue: screens.net, outputVat: screens.vat });

    // Today: the postings equal today's receipts, added up here.
    const paid = d.orders.filter((o) => o.status === 'paid');
    const todays = entries.filter((e) => e.date === today);
    const netOf = (o: Order) => o.totals!.taxable + o.totals!.exempt;
    expect(amount([...of('FOOD_SALES', todays), ...of('BEVERAGE_SALES', todays), ...of('DELIVERY_SALES', todays)])).toBe(sum(paid, netOf));
    expect(amount(of('DELIVERY_SALES', todays))).toBe(sum(paid.filter((o) => o.mode === 'delivery'), netOf));
    expect(sum(of('DELIVERY_SALES', todays), (e) => e.vat)).toBe(sum(paid.filter((o) => o.mode === 'delivery'), (o) => o.totals!.vat));
    expect(amount(of('FOOD_COST', todays))).toBe(sum(paid, (o) => o.cogs!));
    expect(amount(of('DELIVERY_COMMISSION', todays))).toBe(sum(paid, (o) => o.commission ?? 0));
    expect(amount(of('BEVERAGE_SALES', todays))).toBeGreaterThan(0);
    expect(amount(of('FOOD_SALES', todays))).toBeGreaterThan(amount(of('BEVERAGE_SALES', todays)));

    // Wastage: the documents of the month plus the food made for today's refunded receipt.
    const wastedInMonth = d.wastage.filter((w) => toOmanDate(w.at) >= month.from);
    const writtenOff = d.orders.filter((o) => o.refund && !o.refund.restocked);
    expect(amount(of('WASTAGE'))).toBe(sum(wastedInMonth, (w) => w.cost) + sum(writtenOff, (o) => o.cogs!));
    for (const entry of wastedInMonth) expect(amount(inMonth.filter((e) => e.ref === entry.number))).toBe(entry.cost);
    // Input VAT of the month's deliveries, one posting per invoice, no purchase amount in the P&L.
    const invoicesInMonth = d.restocks.filter((r) => r.date >= month.from);
    expect(of('STOCK_PURCHASES').map((e) => [e.ref, e.amount, e.vat]).sort()).toEqual(invoicesInMonth.map((r) => [r.number, 0, r.vat]).sort());

    // Overheads accrued to today, once.
    const day = Number(today.slice(8, 10));
    const days = Number(endOfMonth(today).slice(8, 10));
    for (const category of ['SALARIES', 'RENT', 'UTILITIES', 'LICENSES_OTHER'] as const) {
      expect(of(category).map((e) => [e.amount, e.date, e.kind])).toEqual([[Math.round((app.m.MONTHLY[category] * day) / days), today, 'overhead']]);
    }
    // Earlier months come from the baseline: each of the 23 months before this one, never this one.
    const baseline = entries.filter((e) => e.source === 'baseline');
    expect(baseline.every((e) => e.date < month.from)).toBe(true);
    const months = new Set(baseline.map((e) => monthKey(e.date)));
    expect(months.size).toBe(23);
    expect(months.has(monthKey(addMonths(month.from, -1))) && months.has(monthKey(addMonths(month.from, -23)))).toBe(true);
    expect(entries.filter((e) => e.source !== 'baseline').every((e) => e.date >= month.from && e.date <= today)).toBe(true);
    // Nothing fractional, nothing unregistered, nothing seeded twice.
    expect(entries.every((e) => Number.isInteger(e.amount) && Number.isInteger(e.vat))).toBe(true);
    const known = new Set(app.ledger.listLedgerCategories('restaurant').map((c) => c.code));
    expect(entries.every((e) => known.has(e.category))).toBe(true);
    const keys = app.ledger.useLedger.getState().seededKeys;
    expect(keys.filter((k) => k.startsWith('restaurant-')).sort()).toEqual(['restaurant-baseline', 'restaurant-current']);
  });

  it('holds every demo state the brief asks for', () => {
    const m = app.m;
    // Menu: six categories, 60+ items, sizes, modifiers, routing, a recipe for every item and size.
    expect(d.categories.map((c) => c.name_en)).toEqual(['Breakfast', 'Main Meals', 'Sandwiches & Grills', 'Specialty Coffee', 'Cold Drinks', 'Desserts']);
    expect(d.items.length).toBeGreaterThanOrEqual(60);
    for (const category of d.categories) expect(d.items.filter((i) => i.categoryId === category.id).length, category.name_en).toBeGreaterThanOrEqual(8);
    expect(d.items.filter((i) => i.sizes).length).toBeGreaterThanOrEqual(10);
    expect(d.items.every((i) => i.price > 0 && i.price % 50 === 0 && i.prepMinutes > 0 && i.vatable && i.available)).toBe(true);
    expect(d.modifierGroups.length).toBeGreaterThanOrEqual(6);
    expect(Object.fromEntries(d.modifierGroups.flatMap((g) => g.options).map((o) => [o.name_en, o.price]))).toMatchObject({ 'Extra shot': 300, 'Oat milk': 400, 'Extra cheese': 200, 'Add egg': 150, 'No onion': 0 });
    expect(new Set(d.items.filter((i) => ['cat_coffee', 'cat_cold'].includes(i.categoryId)).map((i) => i.station))).toEqual(new Set(['barista']));
    expect(new Set(d.items.filter((i) => !['cat_coffee', 'cat_cold'].includes(i.categoryId)).map((i) => i.station))).toEqual(new Set(['kitchen']));
    const costing = m.itemCosting(d, m.SEED_VAT);
    expect(costing.every((row) => row.hasRecipe && row.cost > 0 && row.margin > 0)).toBe(true);
    const flagged = costing.filter((row) => row.overTarget);
    expect(flagged.length).toBeGreaterThanOrEqual(2);
    expect(flagged.length).toBeLessThanOrEqual(8);
    expect(flagged.every((row) => row.foodCostPct > 35 && row.foodCostPct < 60)).toBe(true);

    // Branch 1 and its floor.
    expect(d.branches).toHaveLength(1);
    expect(d.branches[0]).toMatchObject({ id: 'BR1-MAWALEH', licenseNo: 'L3326069', activityCode: '561007', active: true });
    expect(d.branches[0]!.tables).toHaveLength(16);
    expect(new Set(d.branches[0]!.tables.map((t) => t.zone))).toEqual(new Set(['indoor', 'family', 'terrace']));
    expect(d.branches[0]!.tables.every((t) => t.x >= 0 && t.y >= 0 && t.x + t.w <= 100 && t.y + t.h <= 100)).toBe(true);

    // Inventory: ~45+ ingredients, a few below minimum, a few lots about to expire, one expired.
    expect(d.ingredients.length).toBeGreaterThanOrEqual(45);
    const low = m.lowStockIngredients(d, undefined, today);
    expect(low.length).toBeGreaterThanOrEqual(3);
    expect(low.length).toBeLessThanOrEqual(10);
    const expiring = m.expiringBatches(d, 3, undefined, today);
    expect(new Set(expiring.map((a) => a.ingredient.id)).size).toBeGreaterThanOrEqual(3);
    expect(m.expiredBatches(d, undefined, today)).toHaveLength(1);

    // Right now: five tables seated 5–70 minutes ago, one with the bill printed; a car and a delivery-app order.
    const openOrders = d.orders.filter((o) => o.status === 'open');
    const seated = openOrders.filter((o) => o.mode === 'dine_in');
    expect(seated).toHaveLength(5);
    for (const order of seated) {
      const minutes = (NOW - Date.parse(order.openedAt)) / 60_000;
      expect(minutes).toBeGreaterThanOrEqual(5);
      expect(minutes).toBeLessThanOrEqual(70);
    }
    const floor = m.tableStates(d, undefined, m.SEED_VAT);
    expect(floor.filter((t) => t.status === 'bill_printed')).toHaveLength(1);
    expect(floor.filter((t) => t.status === 'occupied')).toHaveLength(4);
    expect(floor.filter((t) => t.status === 'free')).toHaveLength(11);
    expect(floor.some((t) => t.unsentCount > 0) && floor.some((t) => t.readyCount > 0)).toBe(true);
    expect(openOrders.filter((o) => o.mode === 'drive_up' && o.carPlate)).toHaveLength(1);
    expect(openOrders.filter((o) => o.mode === 'delivery' && o.channel === 'talabat' && o.externalRef)).toHaveLength(1);
    expect(openOrders).toHaveLength(7);

    // The kitchen and the bar each show every urgency state, and a struck-through line.
    const counts = m.kdsCounts(d, NOW);
    for (const station of ['kitchen', 'barista'] as const) {
      for (const state of ['new', 'preparing', 'delayed', 'ready'] as const) expect(counts[station][state], `${station} ${state}`).toBeGreaterThanOrEqual(1);
    }
    expect(m.kdsTickets(d, 'kitchen', NOW).some((t) => !t.cancelled && t.lines.some((l) => l.status === 'void'))).toBe(true);

    // Today's receipts: every mode and tender, the scripted bills, one refund, one cancellation.
    const paid = d.orders.filter((o) => o.status === 'paid');
    expect(paid.length).toBeGreaterThanOrEqual(40);
    expect(paid.every((o) => toOmanDate(o.paidAt!) === today && Date.parse(o.paidAt!) <= NOW)).toBe(true);
    expect(new Set(paid.map((o) => o.mode))).toEqual(new Set(['dine_in', 'takeaway', 'drive_up', 'delivery']));
    expect(new Set(paid.flatMap((o) => o.payments.map((p) => p.method)))).toEqual(new Set(['cash', 'card', 'delivery_app']));
    expect(paid.filter((o) => o.discount?.kind === 'percent' && o.discount.approvedBy === 'RC-3001').length).toBeGreaterThanOrEqual(1);
    expect(paid.some((o) => !o.payments.some((p) => p.part) && new Set(o.payments.map((p) => p.method)).size === 2)).toBe(true);
    expect(paid.some((o) => o.payments.length === 3 && o.payments.every((p, i) => p.part === i + 1))).toBe(true);
    expect(paid.some((o) => o.lines.some((l) => l.status === 'void' && l.void?.approvedBy === 'RC-3001'))).toBe(true);
    expect(paid.some((o) => o.payments.some((p) => (p.change ?? 0) > 0))).toBe(true);
    expect(d.orders.filter((o) => o.refund)).toHaveLength(1);
    expect(d.orders.filter((o) => o.status === 'void' && !o.refund && o.void)).toHaveLength(1);

    // History, wastage, deliveries.
    expect(d.seedHistory).toHaveLength(56);
    expect(d.seedHistory.map((day) => day.date)).toEqual(Array.from({ length: 56 }, (_, i) => addDays(today, i - 56)));
    for (let back = 1; back <= 14; back++) expect(d.wastage.filter((w) => toOmanDate(w.at) === addDays(today, -back)).length, `wastage ${back} days ago`).toBeGreaterThanOrEqual(1);
    expect(new Set(d.wastage.map((w) => w.reason)).size).toBe(7);
    expect(d.restocks.length).toBeGreaterThanOrEqual(6);
    expect(d.restocks.length).toBeLessThanOrEqual(8);
    expect(d.restocks.filter((r) => r.paymentStatus === 'unpaid')).toHaveLength(2);
    expect(d.restocks.every((r) => r.date < today)).toBe(true);

    // Compliance: the licence in ~40 days, the tenancy in ~75, and the health cards.
    const days = (type: string) => d.compliance.filter((c) => c.type === type).map((c) => daysBetween(today, c.expiryDate));
    expect(d.compliance.find((c) => c.type === 'municipal_license')).toMatchObject({ number: 'L3326069' });
    expect(days('municipal_license')).toEqual([40]);
    expect(days('tenancy_contract')).toEqual([75]);
    expect(days('civil_defense')).toHaveLength(1);
    expect(days('pest_control')).toHaveLength(1);
    const cards = d.compliance.filter((c) => c.type === 'health_card');
    expect(cards.map((c) => c.holderId).sort()).toEqual(['RC-3001', 'RC-3002', 'RC-3003', 'RC-3004', 'RC-3005']);
    const statuses = m.complianceDocs(d, undefined, today).filter((a) => a.doc.type === 'health_card').map((a) => a.status).sort();
    expect(statuses).toEqual(['critical', 'expired', 'ok', 'ok', 'warning']);
    const alerts = m.complianceAlerts(d, 60, undefined, today);
    expect(alerts.map((a) => a.daysLeft)).toEqual([...alerts.map((a) => a.daysLeft)].sort((a, b) => a - b));
    expect(alerts.map((a) => a.doc.type)).toEqual(['health_card', 'health_card', 'health_card', 'municipal_license']);
  });

  it('is bilingual throughout: Arabic in the Arabic fields, none in the English ones', () => {
    const fields = bilingualFields(app.m.persistedRestaurantState(d));
    expect(fields.length).toBeGreaterThan(500);
    const wrong = fields.filter(([path, text]) => (path.endsWith('_ar') ? !ARABIC.test(text) : !text.trim() || ARABIC.test(text) || !LATIN.test(text)));
    expect(wrong).toEqual([]);
    // Every Arabic field has its English twin and the other way round.
    const paths = new Set(fields.map(([path]) => path));
    expect(fields.filter(([path]) => !paths.has(path.endsWith('_ar') ? path.replace(/_ar$/, '_en') : path.replace(/_en$/, '_ar')))).toEqual([]);

    const trail = app.audit.useAudit.getState().entries.filter((e) => e.workspace === 'restaurant');
    expect(trail.length).toBeGreaterThanOrEqual(12);
    expect(trail.filter((e) => !ARABIC.test(e.summary_ar) || ARABIC.test(e.summary_en) || !LATIN.test(e.summary_en) || !ARABIC.test(e.actorName_ar))).toEqual([]);
    const memos = mine().filter((e) => (e.memo_ar !== undefined && !ARABIC.test(e.memo_ar)) || (e.memo_en !== undefined && ARABIC.test(e.memo_en)));
    expect(memos).toEqual([]);
    for (const category of app.ledger.listLedgerCategories('restaurant')) {
      expect(ARABIC.test(category.ar) && !ARABIC.test(category.en) && LATIN.test(category.en), category.code).toBe(true);
    }
  });

  it('writes an audit history that verifies and lies in the past', () => {
    const { entries, anchorHash } = app.audit.useAudit.getState();
    expect(app.audit.verifyAuditChain(entries, anchorHash)).toMatchObject({ valid: true, checked: entries.length });
    const trail = entries.filter((e) => e.workspace === 'restaurant');
    expect(trail.every((e) => Date.parse(e.at) <= NOW && Date.parse(e.at) > NOW - 400 * 86_400_000)).toBe(true);
    expect(trail.map((e) => e.at)).toEqual(trail.map((e) => e.at).sort());
    expect(trail.every((e) => /^RC-300[1-5]$/.test(e.actorId))).toBe(true);
    const actions = new Set(trail.map((e) => e.action));
    for (const action of ['discount', 'void', 'shift', 'stock', 'status', 'update']) expect(actions.has(action as never), action).toBe(true);
    // Today's approvals are in it, by the cashier with the manager approving.
    expect(trail.some((e) => e.action === 'discount' && toOmanDate(e.at) === today && e.actorId === 'RC-3002' && e.meta?.approvedBy === 'RC-3001')).toBe(true);
    expect(app.audit.useAudit.getState().seededKeys).toContain('restaurant-seed');
  });

  it('dates everything relative to today', () => {
    const state = app.m.persistedRestaurantState(d);
    const dates = datesIn({ ...state, branches: [] }); // branch configuration is stamped at the epoch on purpose
    expect(dates.length).toBeGreaterThan(1000);
    const earliest = addDays(today, -400);
    const latest = addDays(today, 400);
    expect(dates.filter((value) => value.slice(0, 10) < earliest || value.slice(0, 10) > latest)).toEqual([]);
    // Nothing that has happened is stamped in the future.
    const happened = datesIn([d.orders, d.shifts, d.wastage, d.restocks.map((r) => [r.date, r.createdAt, r.payments]), d.archive, d.ticketCounters]);
    expect(happened.filter((value) => (value.length > 10 ? Date.parse(value) > NOW : value > today))).toEqual([]);
    expect(d.seededOn).toBe(today);
  });

  it('fits the storage budget and survives a reload byte for byte', async () => {
    const stored = window.localStorage.getItem(KEY)!;
    expect(stored.length).toBeLessThan(1_000_000);
    expect(new TextEncoder().encode(stored).length).toBeLessThan(1_000_000);
    const saved = JSON.parse(stored) as { state: Record<string, unknown>; version: number };
    expect(saved.version).toBe(1);
    expect(saved.state).not.toHaveProperty('seedHistory');
    expect(saved.state).toEqual(JSON.parse(JSON.stringify(app.m.persistedRestaurantState(d))));

    const before = {
      ledger: app.ledger.useLedger.getState().entries.length,
      ledgerKeys: [...app.ledger.useLedger.getState().seededKeys],
      audit: app.audit.useAudit.getState().entries.length,
      counters: { ...app.numbering.useNumbering.getState().counters },
      revenue: app.m.revenueOf(d, { from: addDays(today, -56), to: today }),
    };
    // A second page load: nothing is seeded again, nothing is lost.
    const again = await load();
    const reloaded = again.m.getRestaurant();
    expect(again.m.persistedRestaurantState(reloaded)).toEqual(JSON.parse(JSON.stringify(app.m.persistedRestaurantState(d))));
    expect(reloaded.seedHistory).toEqual(d.seedHistory);
    expect(again.ledger.useLedger.getState().entries).toHaveLength(before.ledger);
    expect(again.ledger.useLedger.getState().seededKeys).toEqual(before.ledgerKeys);
    expect(again.audit.useAudit.getState().entries).toHaveLength(before.audit);
    expect(again.audit.verifyAuditChain().valid).toBe(true);
    expect(again.numbering.useNumbering.getState().counters).toEqual(before.counters);
    expect(again.m.revenueOf(reloaded, { from: addDays(today, -56), to: today })).toEqual(before.revenue);
    expect(window.localStorage.getItem(KEY)).toBe(stored);
    // A load on which the café's own data reads back empty (the device database did not open in time) on a
    // device the café has run on: nothing is seeded over it, nothing is posted twice, every action refuses.
    window.localStorage.removeItem(KEY);
    const unread = await load();
    expect(unread.m.restaurantDataUnavailable()).toBe(true);
    expect(unread.m.getRestaurant().branches).toHaveLength(0);
    expect(unread.m.getRestaurant().orders).toHaveLength(0);
    expect(unread.ledger.useLedger.getState().entries).toHaveLength(before.ledger);
    expect(unread.audit.useAudit.getState().entries).toHaveLength(before.audit);
    expect(unread.numbering.useNumbering.getState().counters).toEqual(before.counters);
    expect(unread.auth.login('restaurant', 'RC-3001', 'Cafe@2026').ok).toBe(true);
    expect(unread.m.openOrder({ mode: 'takeaway' })).toEqual({ ok: false, error: 'data_unavailable' });
    expect(unread.m.openShift({ openingFloat: 0 })).toEqual({ ok: false, error: 'data_unavailable' });
    expect(unread.m.archiveOldOrders()).toBe(0);
    expect(window.localStorage.getItem(KEY)).toBeNull();
    unread.auth.logout();
    // The next load that reads the data back trades on it as before.
    window.localStorage.setItem(KEY, stored);
    const restored = await load();
    expect(restored.m.restaurantDataUnavailable()).toBe(false);
    expect(restored.m.getRestaurant().orders.length).toBe(d.orders.length);
    // A cleared numbering store (it lives in localStorage, the documents in the device database) is raised back
    // to the stored documents on load, so no seeded number is issued again.
    window.localStorage.removeItem(`${STORAGE_PREFIX}numbering`);
    const renumbered = await load();
    const counters = renumbered.numbering.useNumbering.getState().counters;
    for (const prefix of ['ORD', 'RC', 'SHF', 'RST', 'WST']) expect(counters[`${prefix}-${year}`]).toBe(before.counters[`${prefix}-${year}`]);
    app = renumbered;
    d = renumbered.m.getRestaurant();
  });

  it('continues every document sequence after the seeded documents', () => {
    const { m, auth } = app;
    const max = (numbers: string[]) => Math.max(0, ...numbers.filter((n) => n.includes(`-${year}-`)).map(seqOf));
    const last = {
      ORD: max(d.orders.map((o) => o.number)),
      RC: max(d.orders.filter((o) => o.receiptNo).map((o) => o.receiptNo!)),
      SHF: max(d.shifts.map((s) => s.number)),
      RST: max(d.restocks.map((r) => r.number)),
      WST: max(d.wastage.map((w) => w.number)),
    };
    const ok = <T,>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
      if (!result.ok) throw new Error(result.error);
      return result.value;
    };
    ok(auth.login('restaurant', 'RC-3001', 'Cafe@2026'));
    const order = ok(m.openOrder({ mode: 'takeaway' }));
    expect(seqOf(order.number)).toBe(last.ORD + 1);
    expect(order.ticketNo).toBe(d.ticketCounters[d.activeBranchId]!.last + 1);
    ok(m.addLine(order.id, { itemId: m.itemId('karak') }));
    const paid = ok(m.payOrder(order.id, [{ method: 'cash', amount: 1000 }]));
    expect(seqOf(paid.receiptNo!)).toBe(last.RC + 1);
    expect(paid.shiftId).toBe(d.shifts.find((s) => s.status === 'open')!.id);
    const invoice = ok(m.receiveRestock({ supplier: 'Test', supplierInvoiceNo: 'T-1', date: today, lines: [{ ingredientId: m.ingredientId('milk'), qty: 2000, packCost: 1200 }] }));
    expect(seqOf(invoice.number)).toBe(last.RST + 1);
    const waste = ok(m.logWastage({ ingredientId: m.ingredientId('milk'), qty: 100, reason: 'spoiled' }));
    expect(seqOf(waste.number)).toBe(last.WST + 1);
    ok(m.closeShift(paid.shiftId!, { countedCash: 0, force: true }));
    expect(seqOf(ok(m.openShift({ openingFloat: 0 })).number)).toBe(last.SHF + 1);
    expect(ok(m.recordExpense({ category: 'RENT', amount: 1000, memo: 'x' })).number).toBe(`EXP-${year}-00001`);

    // The live receipt is in the ledger under its own number, and the month still reconciles.
    const live = app.ledger.useLedger.getState().entries;
    expect(live.filter((e) => e.ref === paid.receiptNo).map((e) => e.category).sort()).toEqual(['BEVERAGE_SALES', 'FOOD_COST']);
    const month = { from: startOfMonth(today), to: today };
    const screens = m.revenueOf(m.getRestaurant(), month);
    expect(app.ledger.profitAndLoss(live, { sector: 'restaurant', ...month })).toMatchObject({ revenue: screens.net, outputVat: screens.vat });
    // A seeded receipt has no postings of its own: refunding it posts mirror entries that net it out of the month.
    const seeded = m.getRestaurant().orders.find((o) => o.status === 'paid' && o.id !== paid.id && o.payments.every((p) => p.method === 'card'))!;
    ok(m.voidOrder(seeded.id, { reason: 'Test refund' }));
    const after = m.revenueOf(m.getRestaurant(), month);
    expect(after.net).toBe(screens.net - (seeded.totals!.taxable + seeded.totals!.exempt));
    expect(app.ledger.profitAndLoss(app.ledger.useLedger.getState().entries, { sector: 'restaurant', ...month })).toMatchObject({ revenue: after.net, outputVat: after.vat });
    expect(app.audit.verifyAuditChain().valid).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/*  Another year, another weekday                                             */
/* -------------------------------------------------------------------------- */

describe('the demo environment loaded in another year', () => {
  const DAY = '2031-07-10';
  const NOW = Date.parse(atOmanTime(DAY, 20, 15));
  let app: Loaded;
  let d: RestaurantData;

  beforeAll(async () => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    app = await load();
    d = app.m.getRestaurant();
  });
  afterAll(() => vi.useRealTimers());

  it('carries no date from the day it was written', () => {
    expect(d.seededOn).toBe(DAY);
    const dates = datesIn({ ...app.m.persistedRestaurantState(d), branches: [] });
    expect(dates.filter((value) => value.slice(0, 10) < addDays(DAY, -400) || value.slice(0, 10) > addDays(DAY, 400))).toEqual([]);
    expect(d.orders.every((o) => o.number.startsWith('ORD-2031-'))).toBe(true);
    expect(d.orders.filter((o) => o.receiptNo).every((o) => o.receiptNo!.startsWith('RC-2031-'))).toBe(true);
    expect(d.shifts.every((s) => s.number.startsWith('SHF-2031-'))).toBe(true);
    const entries = app.ledger.useLedger.getState().entries.filter((e) => e.sector === 'restaurant');
    expect(entries.every((e) => e.date <= DAY && e.date >= '2029-08-01')).toBe(true);
    expect(entries.filter((e) => e.source !== 'baseline').every((e) => e.date.startsWith('2031-07-'))).toBe(true);
    expect(app.audit.useAudit.getState().entries.filter((e) => e.workspace === 'restaurant').every((e) => e.at.startsWith('2031-0'))).toBe(true);
    expect(JSON.stringify(app.m.persistedRestaurantState(d))).not.toMatch(/202[0-9]-\d\d-\d\d/);
  });

  it('is as complete in the evening as in the afternoon', () => {
    const paid = d.orders.filter((o) => o.status === 'paid');
    expect(paid.length).toBeGreaterThan(80);
    expect(new Set(paid.map((o) => o.mode)).size).toBe(4);
    expect(new Set(paid.flatMap((o) => o.payments.map((p) => p.method))).size).toBe(3);
    expect(d.orders.filter((o) => o.status === 'open')).toHaveLength(7);
    expect(d.stock.every((s) => s.stockQty >= 0 && s.shortQty === undefined)).toBe(true);
    const counts = app.m.kdsCounts(d, NOW);
    expect(Object.values(counts).every((c) => c.new && c.preparing && c.delayed && c.ready)).toBe(true);
    expect(window.localStorage.getItem(KEY)!.length).toBeLessThan(1_000_000);
    const month = { from: startOfMonth(DAY), to: DAY };
    const screens = app.m.revenueOf(d, month);
    expect(app.ledger.profitAndLoss(app.ledger.useLedger.getState().entries, { sector: 'restaurant', ...month })).toMatchObject({ revenue: screens.net, outputVat: screens.vat });
    expect(screens.orders).toBeGreaterThan(9 * 120);
  });
});

/* -------------------------------------------------------------------------- */
/*  A live deployment                                                         */
/* -------------------------------------------------------------------------- */

describe('with demo mode switched off', () => {
  afterAll(() => vi.unstubAllEnvs());

  it('starts from the pre-configured Branch 1 with no transactions, no ledger postings and no audit history', async () => {
    vi.useRealTimers();
    window.localStorage.clear();
    vi.stubEnv('VITE_DEMO_MODE', 'false');
    const app = await load();
    const d = app.m.getRestaurant();
    expect(d.seededOn).toBeNull();
    expect(d.seedHistory).toEqual([]);
    expect(d.branches.map((b) => [b.id, b.licenseNo, b.activityCode, b.tables.length])).toEqual([['BR1-MAWALEH', 'L3326069', '561007', 16]]);
    expect(d.items.length).toBeGreaterThanOrEqual(60);
    expect(d.recipes.length).toBeGreaterThanOrEqual(d.items.length);
    expect(d.ingredients.length).toBeGreaterThanOrEqual(45);
    expect(d.stock.every((s) => s.stockQty === 0 && s.batches.length === 0 && s.costMilli > 0)).toBe(true);
    expect([d.orders, d.shifts, d.wastage, d.restocks, d.compliance, d.archive].every((list) => list.length === 0)).toBe(true);
    expect(app.ledger.useLedger.getState().entries.filter((e) => e.sector === 'restaurant')).toEqual([]);
    expect(app.audit.useAudit.getState().entries.filter((e) => e.workspace === 'restaurant')).toEqual([]);
    expect(Object.keys(app.numbering.useNumbering.getState().counters).filter((key) => /^(ORD|RC|SHF|RST|WST|EXP)-/.test(key))).toEqual([]);
    expect(app.m.revenueToday(d)).toEqual({ orders: 0, net: 0, vat: 0, total: 0, cogs: 0 });
    expect(window.localStorage.getItem(KEY)!.length).toBeLessThan(200_000);
  });
});

/* -------------------------------------------------------------------------- */
/*  Seeds at awkward instants                                                 */
/* -------------------------------------------------------------------------- */

describe('the seed builder at awkward instants', () => {
  let m: Restaurant;
  beforeAll(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    m = (await load()).m;
  });

  it('always shows every order mode and tender once the day has twenty receipts', () => {
    const missing: string[] = [];
    for (const date of ['2026-12-13', '2027-03-04', '2027-08-20']) {
      for (let minute = 60; minute < 1440; minute += 37) {
        const now = Date.parse(atOmanTime(date, 0, minute));
        const seed = m.buildRestaurantSeed(now).data;
        const paid = seed.orders.filter((o) => o.status === 'paid');
        if (paid.length < 20) continue;
        const label = `${date} +${minute}m (${paid.length} receipts)`;
        if (new Set(paid.map((o) => o.mode)).size < 4) missing.push(`${label}: modes`);
        if (new Set(paid.flatMap((o) => o.payments.map((p) => p.method))).size < 3) missing.push(`${label}: tenders`);
        if (seed.stock.some((s) => s.stockQty < 0 || s.shortQty !== undefined)) missing.push(`${label}: stock`);
        if (seed.orders.filter((o) => o.status === 'open').length !== 7) missing.push(`${label}: open orders`);
      }
    }
    expect(missing).toEqual([]);
  }, 120_000);

  it('numbers the orders opened before midnight on New Year\'s Eve in the old year\'s sequence', () => {
    const seed = m.buildRestaurantSeed(Date.parse(atOmanTime('2027-01-01', 0, 25))).data;
    const old = seed.orders.filter((o) => o.number.startsWith('ORD-2026-'));
    // The two parties that sat down more than 25 minutes ago.
    expect(old).toHaveLength(2);
    expect(old.every((o) => toOmanDate(o.openedAt) === '2026-12-31' && seqOf(o.number) > 60_000)).toBe(true);
    expect(seed.orders.filter((o) => o.number.startsWith('ORD-2027-')).every((o) => toOmanDate(o.openedAt) === '2027-01-01')).toBe(true);
    expect(new Set(seed.orders.map((o) => o.number)).size).toBe(seed.orders.length);
  });
});
