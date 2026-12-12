import { it } from 'vitest';
import { buildSeedHistory } from '../history';

it('history calibration', () => {
  const t0 = performance.now();
  const h = buildSeedHistory('2026-12-13', 'BR1-MAWALEH');
  const ms = performance.now() - t0;
  let food = 0, bev = 0, del = 0, cogs = 0, comm = 0, orders = 0;
  for (const d of h.ledger) { food += d.food.net; bev += d.beverage.net; del += d.delivery.net; cogs += d.cogs; comm += d.commission; orders += d.orders; }
  const n = h.ledger.length; const net = food + bev + del;
  const f = (x: number) => (x / 1000).toFixed(0);
  console.log(`days ${n} ms ${ms.toFixed(1)} orders/day ${(orders / n).toFixed(1)} net/day ${f(net / n)} monthly(30.4) ${f(net / n * 30.4)} food ${f(food / n * 30.4)} bev ${f(bev / n * 30.4)} del ${f(del / n * 30.4)} cogs ${f(cogs / n * 30.4)} (${(cogs / net * 100).toFixed(1)}%) comm ${f(comm / n * 30.4)} avgTicket ${(net / orders / 1000).toFixed(3)}`);
  const byWd = new Map<number, number[]>();
  for (const d of h.ledger) { const wd = new Date(d.date + 'T00:00:00Z').getUTCDay(); const a = byWd.get(wd) ?? []; a.push((d.food.net + d.beverage.net + d.delivery.net) / 1000); byWd.set(wd, a); }
  console.log([...byWd.entries()].sort((a, b) => a[0] - b[0]).map(([wd, a]) => `${wd}:${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(0)}`).join(' '));
  const size = JSON.stringify(h.days).length;
  console.log('history json bytes', size, 'cells/day', (h.days.reduce((s, d) => s + d.cells.length, 0) / n).toFixed(1), 'items/day', (h.days.reduce((s, d) => s + d.items.length, 0) / n).toFixed(1));
});
