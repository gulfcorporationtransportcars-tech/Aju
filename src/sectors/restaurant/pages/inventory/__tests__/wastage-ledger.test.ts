import { describe, expect, it } from 'vitest';
import { atOmanTime, startOfMonth, todayISO, toOmanDate } from '@/core/date';
import { LEDGER, buildRestaurantSeed, refundWriteOffs, wastageSummary } from '@/sectors/restaurant/data';

describe('wastage figures and the ledger', () => {
  const today = todayISO();
  const seed = buildRestaurantSeed(Date.parse(atOmanTime(today, 15, 5)));
  const d = seed.data;

  it('counts the food of refunded receipts that was not restocked', () => {
    const refunded = d.orders.filter((o) => o.refund && !o.refund.restocked && o.cogs && toOmanDate(o.refund.at) === today);
    expect(refunded.length).toBeGreaterThan(0);
    const rows = refundWriteOffs(d, { from: today, to: today });
    expect(rows.map((row) => row.orderId).sort()).toEqual(refunded.map((o) => o.id).sort());
    const summary = wastageSummary(d, { from: today, to: today });
    const register = d.wastage.filter((w) => toOmanDate(w.at) === today).reduce((sum, w) => sum + w.cost, 0);
    expect(summary.registered).toBe(register);
    expect(summary.refunds).toEqual({ count: refunded.length, cost: refunded.reduce((sum, o) => sum + o.cogs!, 0) });
    expect(summary.total).toBe(register + summary.refunds.cost);
  });

  it('agrees with the ledger wastage line for the month to date', () => {
    const ledger = seed.ledgerCurrent.filter((i) => i.category === LEDGER.WASTAGE).reduce((sum, i) => sum + (i.amount ?? 0), 0);
    expect(wastageSummary(d, { from: startOfMonth(today), to: today }).total).toBe(ledger);
  });
});
