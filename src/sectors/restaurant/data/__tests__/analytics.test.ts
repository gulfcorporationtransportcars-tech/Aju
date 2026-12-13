import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, atOmanTime, omanWeekday, todayISO } from '@/core/date';
import {
  addLine,
  archiveOldOrders,
  averageTicket,
  bestSellers,
  closeShift,
  dailyRevenue,
  findOrderByNumberOrReceipt,
  foodCostPct,
  hourlyToday,
  lastDays,
  MAX_RETAINED_ORDERS,
  menuEngineering,
  monthToDate,
  openOrder,
  ORDER_RETENTION_DAYS,
  payOrder,
  peakHours,
  recentReceipts,
  revenueOf,
  revenueToday,
  salesByCategory,
  salesByMode,
  todayPeriod,
  useRestaurant,
  voidOrder,
  zReport,
  type DaySales,
  type Order,
} from '..';
import { BIRYANI, CAKE, data, KARAK, LATTE, must, orderById, resetAll, shiftOpen, takeaway } from './helpers';

const DAY0 = '2026-12-10'; // a Thursday
const clock = (date: string, hour: number, minute = 0) => vi.setSystemTime(Date.parse(atOmanTime(date, hour, minute)));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  clock(DAY0, 9, 15);
  resetAll();
});
afterEach(() => vi.useRealTimers());

/** Sell a basket as a paid takeaway (or delivery) order at the current fake time. */
function sell(lines: Parameters<typeof takeaway>[0], mode: 'takeaway' | 'delivery' = 'takeaway'): Order {
  const order = mode === 'delivery' ? must(openOrder({ mode: 'delivery', channel: 'talabat' })) : takeaway();
  for (const line of lines ?? []) must(addLine(order.id, line));
  const total = lines!.reduce((sum, l) => sum + ({ biryani: 2200, cake: 2000, latte: 1500, karak: 300, water: 200 }[l.itemId] ?? 0) * (l.qty ?? 1), 0);
  return must(payOrder(order.id, [mode === 'delivery' ? { method: 'delivery_app', amount: total } : { method: 'card', amount: total }]));
}

describe('sales analytics', () => {
  beforeEach(() => {
    shiftOpen();
    sell([BIRYANI, LATTE]); // 09:15 — 3.700
    clock(DAY0, 9, 40);
    sell([{ ...KARAK, qty: 4 }]); // 09:40 — 1.200
    clock(DAY0, 13, 5);
    sell([{ ...BIRYANI, qty: 2 }, CAKE], 'delivery'); // 13:05 — 6.400
    clock(DAY0, 20, 30);
    sell([LATTE, LATTE, CAKE]); // 20:30 — 5.000
  });

  it('totals today by receipts issued, net of VAT', () => {
    const today = revenueToday(data());
    expect(today).toEqual({ orders: 4, net: 3524 + 1143 + 6095 + 4762, vat: 176 + 57 + 305 + 238, total: 16_300, cogs: 750 + 108 + 1024 + 796 });
    expect(revenueOf(data(), todayPeriod())).toEqual(today);
    expect(averageTicket(data())).toBe(Math.round(today.net / 4));
    expect(foodCostPct(data(), todayPeriod())).toBeCloseTo((today.cogs / today.net) * 100, 6);
    expect(foodCostPct(data(), { from: '2020-01-01', to: '2020-01-31' })).toBe(0);
  });

  it('leaves refunded and open orders out', () => {
    const refunded = sell([CAKE]);
    must(voidOrder(refunded.id, { reason: 'Refund' }));
    takeaway([BIRYANI]); // still open
    expect(revenueToday(data()).orders).toBe(4);
  });

  it('breaks sales down by mode, by category and by dish', () => {
    const modes = salesByMode(data(), todayPeriod());
    expect(modes.map((m) => [m.mode, m.orders, m.net])).toEqual([
      ['dine_in', 0, 0],
      ['takeaway', 3, 3524 + 1143 + 4762],
      ['drive_up', 0, 0],
      ['delivery', 1, 6095],
    ]);
    expect(modes.reduce((sum, m) => sum + m.sharePct, 0)).toBeCloseTo(100, 6);

    const categories = salesByCategory(data(), todayPeriod());
    expect(categories.map((c) => [c.categoryId, c.revenueClass, c.qty])).toEqual([
      ['cat_food', 'food', 5],
      ['cat_drinks', 'beverage', 7],
    ]);
    expect(categories.reduce((sum, c) => sum + c.net, 0)).toBe(revenueToday(data()).net);

    const best = bestSellers(data(), todayPeriod(), 3);
    expect(best.map((b) => [b.itemId, b.name_en, b.qty])).toEqual([
      ['karak', 'Karak', 4],
      ['biryani', 'Chicken biryani', 3],
      ['latte', 'Latte', 3],
    ]);
    expect(best[1]!.net).toBeGreaterThan(best[2]!.net); // revenue breaks the tie
    expect(bestSellers(data(), todayPeriod(), 10)).toHaveLength(4);
    expect(bestSellers(data(), { from: '2020-01-01', to: '2020-01-02' })).toEqual([]);
  });

  it('buckets today by Oman hour', () => {
    const hours = hourlyToday(data());
    expect(hours).toHaveLength(24);
    expect(hours.filter((h) => h.orders > 0).map((h) => [h.hour, h.orders, h.net])).toEqual([
      [9, 2, 3524 + 1143],
      [13, 1, 6095],
      [20, 1, 4762],
    ]);
  });

  it('returns one dense row per day, oldest first', () => {
    clock(addDays(DAY0, 2), 8, 0);
    sell([KARAK]);
    const days = dailyRevenue(data(), 5);
    expect(days.map((d) => [d.date, d.orders])).toEqual([
      [addDays(DAY0, -2), 0],
      [addDays(DAY0, -1), 0],
      [DAY0, 4],
      [addDays(DAY0, 1), 0],
      [addDays(DAY0, 2), 1],
    ]);
    expect(revenueOf(data(), monthToDate()).orders).toBe(5);
    expect(revenueOf(data(), lastDays(2)).orders).toBe(1);
  });

  it('builds a 7 × 24 peak-hour matrix over whole weeks ending yesterday', () => {
    clock(addDays(DAY0, 3), 10, 0); // Sunday — the sales above were three days ago, on a Thursday
    const peak = peakHours(data(), 2);
    expect(peak.weeks).toBe(2);
    expect(peak.period).toEqual({ from: addDays(todayISO(), -14), to: addDays(todayISO(), -1) });
    expect(peak.orders).toHaveLength(7);
    expect(peak.revenue).toHaveLength(7);
    expect(peak.orders.every((row) => row.length === 24)).toBe(true);
    expect(peak.revenue.every((row) => row.length === 24)).toBe(true);
    const thursday = omanWeekday(DAY0);
    expect(thursday).toBe(4);
    expect(peak.orders[thursday]![9]).toBe(2);
    expect(peak.orders[thursday]![13]).toBe(1);
    expect(peak.revenue[thursday]![20]).toBe(4762);
    expect(peak.averageOrders[thursday]![9]).toBe(1);
    expect(peak.orders.flat().reduce((a, b) => a + b, 0)).toBe(4);
    expect(peak).toMatchObject({ maxOrders: 2, maxRevenue: 6095, peak: { weekday: 4, hour: 9, orders: 2 } });
    // A period without sales is an empty matrix.
    expect(peakHours(data(), 1, undefined, addDays(DAY0, 30)).maxOrders).toBe(0);
  });

  it('classifies the menu by popularity and margin', () => {
    const { rows, averageMargin, popularityThresholdPct } = menuEngineering(data(), todayPeriod());
    expect(rows).toHaveLength(5); // every available item, sold or not
    expect(popularityThresholdPct).toBeCloseTo(14, 6);
    const byId = Object.fromEntries(rows.map((r) => [r.itemId, r]));
    expect(byId.karak).toMatchObject({ qty: 4, unitCost: 27, class: 'plowhorse' });
    expect(byId.biryani).toMatchObject({ qty: 3, unitCost: 432, class: 'star' });
    expect(byId.water).toMatchObject({ qty: 0, class: 'dog' });
    expect(byId.biryani!.unitMargin).toBeGreaterThan(averageMargin);
    expect(rows.reduce((sum, r) => sum + r.mixPct, 0)).toBeCloseTo(100, 6);
    expect(rows[0]!.totalMargin).toBeGreaterThanOrEqual(rows[1]!.totalMargin);
  });

  it('finds an order by order number, receipt number or their digits', () => {
    const [first] = data().orders;
    expect(findOrderByNumberOrReceipt(data(), first!.number)?.id).toBe(first!.id);
    expect(findOrderByNumberOrReceipt(data(), ` ${first!.receiptNo!.toLowerCase()} `)?.id).toBe(first!.id);
    expect(findOrderByNumberOrReceipt(data(), '3')?.receiptNo).toMatch(/-00003$/);
    const open = takeaway([KARAK]); // ORD-…-00005, no receipt
    expect(findOrderByNumberOrReceipt(data(), '5')?.id).toBe(open.id);
    expect(findOrderByNumberOrReceipt(data(), '999')).toBeUndefined();
    expect(findOrderByNumberOrReceipt(data(), '')).toBeUndefined();
    expect(recentReceipts(data(), 2).map((o) => o.receiptNo!.slice(-1))).toEqual(['4', '3']);
  });
});

describe('archiveOldOrders', () => {
  it('folds orders that left the retention window into day aggregates without changing a single figure', () => {
    const shift = shiftOpen();
    sell([BIRYANI, LATTE]);
    clock(DAY0, 21, 10);
    sell([{ ...KARAK, qty: 2 }, CAKE], 'delivery');
    const refunded = sell([CAKE]);
    must(voidOrder(refunded.id, { reason: 'Refund' }));
    must(closeShift(shift.id, { countedCash: 50_000 }));

    const later = addDays(DAY0, ORDER_RETENTION_DAYS + 1);
    clock(later, 8, 0);
    shiftOpen();
    sell([KARAK]);
    const period = lastDays(10);
    const before = {
      revenue: revenueOf(data(), period),
      modes: salesByMode(data(), period),
      best: bestSellers(data(), period, 10),
      days: dailyRevenue(data(), 6),
      peak: peakHours(data(), 1),
    };
    expect(data().orders).toHaveLength(4);

    expect(archiveOldOrders()).toBe(3);
    expect(data().orders.map((o) => o.status)).toEqual(['paid']); // today's receipt stays a document
    const archive: DaySales[] = data().archive;
    expect(archive).toHaveLength(1);
    expect(archive[0]).toMatchObject({ date: DAY0, branchId: 'BR1-MAWALEH' });
    // [hour, mode, orders, net, vat, cogs] and [item, qty, net] — the refunded receipt is not a sale.
    expect(archive[0]!.cells).toEqual([
      [9, 1, 1, 3524, 176, 750],
      [21, 3, 1, 2476, 124, 214],
    ]);
    expect(archive[0]!.items.map((i) => [i[0], i[1]])).toEqual([
      ['biryani', 1],
      ['cake', 1],
      ['karak', 2],
      ['latte', 1],
    ]);
    expect(archive[0]!.items.reduce((sum, i) => sum + i[2], 0)).toBe(3524 + 2476);

    expect({
      revenue: revenueOf(data(), period),
      modes: salesByMode(data(), period),
      best: bestSellers(data(), period, 10),
      days: dailyRevenue(data(), 6),
      peak: peakHours(data(), 1),
    }).toEqual(before);
    // The closed shift keeps its frozen Z-report.
    expect(zReport(data(), shift.id)).toMatchObject({ receiptsIssued: 3, orders: 2, refunds: { count: 1 } });
    expect(archiveOldOrders()).toBe(0);
  });

  it('never archives open orders or the receipts of a shift that is still open', () => {
    shiftOpen();
    const paid = sell([KARAK]);
    const open = takeaway([BIRYANI]);
    clock(addDays(DAY0, 30), 8, 0);
    expect(archiveOldOrders()).toBe(0);
    expect(orderById(paid.id).status).toBe('paid');
    expect(orderById(open.id).status).toBe('open');
  });

  it('caps the number of retained documents by archiving the oldest days first', () => {
    const shift = shiftOpen();
    const template = sell([KARAK]);
    must(closeShift(shift.id, { countedCash: 50_000 }));
    // Yesterday was very busy: more receipts than the cap.
    const yesterday = Date.parse(atOmanTime(addDays(DAY0, -1), 12, 0));
    const many: Order[] = Array.from({ length: MAX_RETAINED_ORDERS + 20 }, (_, i) => ({
      ...template,
      id: `bulk_${i}`,
      number: `ORD-2026-9${String(i).padStart(4, '0')}`,
      receiptNo: `RC-2026-9${String(i).padStart(4, '0')}`,
      shiftId: 'shf_old',
      openedAt: new Date(yesterday + i * 1000).toISOString(),
      paidAt: new Date(yesterday + i * 1000).toISOString(),
    }));
    useRestaurant.setState({ orders: [...data().orders, ...many] });
    const before = revenueOf(data(), lastDays(3));
    expect(archiveOldOrders()).toBe(21); // down to the cap; today's receipt is never folded early
    expect(data().orders).toHaveLength(MAX_RETAINED_ORDERS);
    expect(orderById(template.id).status).toBe('paid');
    expect(revenueOf(data(), lastDays(3))).toEqual(before);
  });
});
