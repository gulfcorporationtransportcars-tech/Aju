/**
 * The seeded documents describe ONE business: the size the ledger baseline claims.
 *
 * Each block loads the data layer into a clean module registry on a fixed day (the 3rd, the 13th and the 28th of
 * a month, and the first week of January) and checks, with figures worked out here from the raw records:
 *
 *  1. revenue runs at the rate of the last three baseline months, so the month to date is in step with the calendar;
 *  2. fuel, driver allowances, gate fees and maintenance take the share of revenue they take in the baseline;
 *  3. the fleet was as busy over the last 30 days as the live board says it is today;
 *  4. the history is physically possible (one trip at a time, odometers, consumption, fuel links, PODs, lanes, prices);
 *  5. receivables are those of a company that bills and collects, with every hand-made demo state still in place;
 *  6. the persisted store stays within its budget;
 *  7. the seed is deterministic, dated relative to today and numbered without gaps, across a year end too.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LedgerEntry } from '@/core/ledger';
import type { FuelLog, Invoice, LogisticsData, Trip, Vehicle } from '..';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LOGISTICS_KEY = 'darwas:v1:logistics';
const ON_ROAD = ['dispatched', 'in_transit', 'at_checkpoint'];

const omanDate = (instant: string | number) => new Date((typeof instant === 'number' ? instant : Date.parse(instant)) + 4 * HOUR).toISOString().slice(0, 10);
const dayMs = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
const addDays = (date: string, days: number) => new Date(dayMs(date) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((dayMs(to) - dayMs(from)) / DAY);
const monthOf = (date: string) => date.slice(0, 7);
const daysInMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
/** The `count` months before the month of `today`, latest first. */
const monthsBefore = (today: string, count: number) =>
  Array.from({ length: count }, (_, i) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2 - i, 1)).toISOString().slice(0, 7));
const sum = <T>(items: readonly T[], pick: (item: T) => number) => items.reduce((total, item) => total + pick(item), 0);
const paidOn = (invoice: Invoice) => sum(invoice.payments.filter((p) => !p.reversedAt), (p) => p.amount);

interface Booted {
  api: typeof import('..');
  lanes: typeof import('../seed/lanes');
  numbering: typeof import('@/core/numbering');
  data: LogisticsData;
  entries: LedgerEntry[];
  now: number;
  raw: string;
}

/** Load the data layer the way a new browser tab does on a first visit at `at`. */
async function boot(at: string): Promise<Booted> {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(at));
  vi.resetModules();
  const api = await import('..');
  const ledger = await import('@/core/ledger');
  return {
    api,
    lanes: await import('../seed/lanes'),
    numbering: await import('@/core/numbering'),
    data: api.getLogistics(),
    entries: ledger.useLedger.getState().entries,
    now: Date.now(),
    raw: window.localStorage.getItem(LOGISTICS_KEY) ?? '',
  };
}

/** Figures of the three baseline months before the current one, straight from the ledger. */
function baselineFigures(entries: readonly LedgerEntry[], today: string) {
  const months = monthsBefore(today, 3);
  const rows = entries.filter((e) => e.sector === 'logistics' && e.source === 'baseline' && months.includes(monthOf(e.date)));
  const of = (category: string) => sum(rows.filter((e) => e.category === category), (e) => e.amount);
  const revenue = sum(rows.filter((e) => e.kind === 'revenue'), (e) => e.amount);
  const costs = sum(rows.filter((e) => e.kind !== 'revenue'), (e) => e.amount);
  return {
    months,
    revenue,
    daily: revenue / sum(months, daysInMonth),
    fuel: of('FUEL') / revenue,
    allowance: of('DRIVER_ALLOWANCE') / revenue,
    gate: of('GATE_FEES') / revenue,
    maintenance: of('MAINTENANCE') / revenue,
    margin: (revenue - costs) / revenue,
    previousMonthRevenue: sum(rows.filter((e) => e.kind === 'revenue' && monthOf(e.date) === months[0]), (e) => e.amount),
  };
}

/** What the documents of the trailing 30 days (today included) put into the P&L, summed from the raw records. */
function trailingFigures(data: LogisticsData, today: string) {
  const from = addDays(today, -29);
  const within = (date: string | null) => !!date && date >= from && date <= today;
  const invoices = data.invoices.filter((i) => i.status !== 'void' && within(i.date));
  const delivered = data.trips.filter((t) => t.status === 'delivered' && within(omanDate(t.deliveredAt!)));
  const revenue = sum(invoices, (i) => sum(i.lines, (l) => l.amount));
  return {
    from,
    revenue,
    contractRevenue: sum(invoices.filter((i) => i.source === 'contract'), (i) => sum(i.lines, (l) => l.amount)),
    deliveredFreight: sum(delivered, (t) => t.freightCharge),
    deliveries: delivered.length,
    fuel: sum(data.fuelLogs.filter((l) => within(l.date)), (l) => l.net),
    allowance: sum(delivered, (t) => t.costs.driverAllowance),
    gate: sum(delivered, (t) => t.costs.gateFees),
    other: sum(delivered, (t) => t.costs.otherCosts),
    maintenance: sum(data.maintenanceJobs.filter((j) => j.status === 'completed' && within(j.completedDate)), (j) => j.labourCost + j.partsCost),
  };
}

/** Full-to-full consumption of one truck, oldest interval first. */
function consumption(logs: readonly FuelLog[]): { kmPerLitre: number; log: FuelLog }[] {
  const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date) || a.odometerKm - b.odometerKm);
  const intervals: { kmPerLitre: number; log: FuelLog }[] = [];
  let lastFull: FuelLog | null = null;
  let litres = 0;
  for (const log of sorted) {
    litres += log.litres;
    if (!log.fullTank) continue;
    if (lastFull && log.odometerKm > lastFull.odometerKm) intervals.push({ kmPerLitre: (log.odometerKm - lastFull.odometerKm) / litres, log });
    lastFull = log;
    litres = 0;
  }
  return intervals;
}

const MOMENTS = [
  { label: 'the 3rd of a month, just after midnight', at: '2027-03-02T20:40:00Z', today: '2027-03-03' },
  { label: 'the 13th of a 31-day month', at: '2026-12-13T06:00:00Z', today: '2026-12-13' },
  { label: 'the 28th of a month', at: '2027-06-28T11:15:00Z', today: '2027-06-28' },
  { label: 'the first week of January', at: '2027-01-05T07:00:00Z', today: '2027-01-05' },
] as const;

/** What must not depend on the calendar, collected on each date and compared at the end. */
const fingerprints: { label: string; value: unknown }[] = [];

describe.each(MOMENTS)('seeded on $label', ({ label, at, today }) => {
  let app: Booted;
  beforeAll(async () => {
    app = await boot(at);
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  const truckOf = (code: string): Vehicle => app.data.vehicles.find((v) => v.code === code)!;
  const codeOf = (vehicleId: string | null) => app.data.vehicles.find((v) => v.id === vehicleId)?.code ?? '';
  const daysAgo = (date: string) => daysBetween(date.slice(0, 10), today);

  it('boots on that day with a consistent store', () => {
    expect(omanDate(app.now)).toBe(today);
    expect(app.api.validateLogisticsData(app.data)).toEqual([]);
    expect(JSON.parse(app.raw).state).toEqual(app.data);
  });

  /* ------------------------------------------------------------------ 1 */

  it('1. earns at the rate of the ledger baseline, and the month to date is in step with the calendar', () => {
    const { data, entries, api } = app;
    const base = baselineFigures(entries, today);
    const docs = trailingFigures(data, today);
    expect(base.months).toHaveLength(3);
    expect(base.revenue).toBeGreaterThan(100_000_000); // three months at 39,000–49,000 OMR: the baseline was not shrunk

    // Revenue as `documentPostings` attributes it: by invoice date, freight and contract invoices alike.
    const posted = api.documentPostings(data, { from: docs.from, to: today }).filter((p) => p.category === 'FREIGHT' || p.category === 'CONTRACT');
    expect(sum(posted, (p) => p.amount)).toBe(docs.revenue);
    const runRate = docs.revenue / 30 / base.daily;
    expect(runRate, `document revenue per day ÷ baseline revenue per day = ${runRate.toFixed(3)}`).toBeGreaterThanOrEqual(0.8);
    expect(runRate).toBeLessThanOrEqual(1.2);
    // The freight the fleet delivered in those 30 days, plus the contract billing, tells the same story.
    const earned = (docs.deliveredFreight + docs.contractRevenue) / 30 / base.daily;
    expect(earned, `delivered freight + contract billing ÷ baseline = ${earned.toFixed(3)}`).toBeGreaterThanOrEqual(0.8);
    expect(earned).toBeLessThanOrEqual(1.2);

    // Month to date, as the ledger (and so the dashboard and the group P&L) shows it.
    const monthStart = `${monthOf(today)}-01`;
    const month = entries.filter((e) => e.sector === 'logistics' && e.date >= monthStart && e.date <= today);
    const revenueMtd = sum(month.filter((e) => e.kind === 'revenue'), (e) => e.amount);
    expect(revenueMtd).toBe(sum(data.invoices.filter((i) => i.date >= monthStart), (i) => i.totals.taxable));
    const elapsed = Number(today.slice(8, 10));
    const calendarShare = elapsed / daysInMonth(monthOf(today));
    const share = revenueMtd / base.previousMonthRevenue;
    expect(share / calendarShare, `month to date is ${(share * 100).toFixed(1)}% of last month after ${(calendarShare * 100).toFixed(1)}% of the days`).toBeGreaterThanOrEqual(0.6);
    expect(share / calendarShare).toBeLessThanOrEqual(1.5);
    if (elapsed === 13 && daysInMonth(monthOf(today)) === 31) {
      expect(share).toBeGreaterThanOrEqual(0.33);
      expect(share).toBeLessThanOrEqual(0.5);
    }
    // The dashboard tiles read the same ledger.
    const kpis = api.dashboardKpis(data, entries, app.now);
    expect(kpis.revenueMtd).toBe(revenueMtd);
    expect(kpis.fuelSpendMtd).toBe(sum(data.fuelLogs.filter((l) => l.date >= monthStart), (l) => l.net));
  });

  /* ------------------------------------------------------------------ 2 */

  it('2. spends on fuel, allowances, gate fees and maintenance in the proportions of the baseline', () => {
    const { data, entries, api } = app;
    const base = baselineFigures(entries, today);
    const docs = trailingFigures(data, today);
    const posted = api.documentPostings(data, { from: docs.from, to: today });
    const postedOf = (category: string) => sum(posted.filter((p) => p.category === category), (p) => p.amount);
    expect(postedOf('FUEL')).toBe(docs.fuel);
    expect(postedOf('DRIVER_ALLOWANCE')).toBe(docs.allowance);
    expect(postedOf('GATE_FEES')).toBe(docs.gate);
    expect(postedOf('MAINTENANCE')).toBe(docs.maintenance);
    expect(postedOf('TRIP_OTHER')).toBe(docs.other);

    const points = (documents: number, baseline: number) => Math.abs(documents / docs.revenue - baseline) * 100;
    expect(points(docs.fuel, base.fuel), `fuel ${((docs.fuel / docs.revenue) * 100).toFixed(1)}% vs ${(base.fuel * 100).toFixed(1)}%`).toBeLessThanOrEqual(6);
    expect(points(docs.allowance, base.allowance), `allowances ${((docs.allowance / docs.revenue) * 100).toFixed(1)}% vs ${(base.allowance * 100).toFixed(1)}%`).toBeLessThanOrEqual(6);
    expect(points(docs.gate, base.gate), `gate fees ${((docs.gate / docs.revenue) * 100).toFixed(1)}% vs ${(base.gate * 100).toFixed(1)}%`).toBeLessThanOrEqual(6);
    expect(points(docs.maintenance, base.maintenance), `maintenance ${((docs.maintenance / docs.revenue) * 100).toFixed(1)}% vs ${(base.maintenance * 100).toFixed(1)}%`).toBeLessThanOrEqual(6);
    // No direct cost is merely "inside the band" by being absent.
    expect(docs.fuel / docs.revenue).toBeGreaterThan(0.18);
    expect(docs.allowance / docs.revenue).toBeGreaterThan(0.04);
    expect(docs.gate / docs.revenue).toBeGreaterThan(0.015);
    expect(docs.maintenance / docs.revenue).toBeGreaterThan(0.05);

    // The current month's net margin in the ledger (documents + overheads accrued to date).
    const monthStart = `${monthOf(today)}-01`;
    const month = entries.filter((e) => e.sector === 'logistics' && e.date >= monthStart && e.date <= today);
    const revenue = sum(month.filter((e) => e.kind === 'revenue'), (e) => e.amount);
    const costs = sum(month.filter((e) => e.kind !== 'revenue'), (e) => e.amount);
    const margin = (revenue - costs) / revenue;
    if (Number(today.slice(8, 10)) >= 10) {
      expect(Math.abs(margin - base.margin) * 100, `net margin ${(margin * 100).toFixed(1)}% vs ${(base.margin * 100).toFixed(1)}% in the baseline`).toBeLessThanOrEqual(8);
    }
    // Whatever the day, the month is not shown at a loss: the overheads are accrued in step with the revenue.
    expect(margin).toBeGreaterThan(0.1);
  });

  /* ------------------------------------------------------------------ 3 */

  it('3. was as busy over the last 30 days as the live board says it is today', () => {
    const { data, api, now } = app;
    const trucks = data.vehicles.filter((v) => v.kind === 'truck' && v.status !== 'out_of_service');
    const first = addDays(today, -29);
    const worked = new Set<string>();
    for (const trip of data.trips) {
      if (!trip.dispatchedAt || !trip.truckId) continue;
      const end = Math.min(Date.parse(trip.deliveredAt ?? trip.cancelledAt ?? new Date(now).toISOString()), now);
      for (let date = omanDate(trip.dispatchedAt); date <= omanDate(end); date = addDays(date, 1)) {
        if (date >= first && date <= today) worked.add(`${trip.truckId}:${date}`);
      }
    }
    const trailing = (worked.size / (trucks.length * 30)) * 100;
    const live = (trucks.filter((v) => v.status === 'on_trip').length / trucks.length) * 100;
    expect(api.fleetUtilizationTrailing(data, 30, now).pct).toBeCloseTo(trailing, 6);
    expect(api.dashboardKpis(data, app.entries, now).utilizationTrailing30Pct).toBeCloseTo(trailing, 6);
    expect(live).toBe(70);
    expect(trailing, `trailing 30 days ${trailing.toFixed(1)}%`).toBeGreaterThanOrEqual(45);
    expect(trailing).toBeLessThanOrEqual(80);
    expect(Math.abs(trailing - live)).toBeLessThanOrEqual(25);
    // Every truck earned its keep: none sat out the month, none was out every single day.
    for (const truck of trucks) {
      const days = Array.from(worked).filter((key) => key.startsWith(`${truck.id}:`)).length;
      expect(days, truck.code).toBeGreaterThanOrEqual(8);
      expect(days, truck.code).toBeLessThanOrEqual(27);
    }
  });

  /* ------------------------------------------------------------------ 4 */

  it('4a. never has a truck, a trailer or a driver on two trips at once, and keeps a driver within a day’s driving', () => {
    const { data, api, now } = app;
    const busy = new Map<string, { from: number; to: number; waybill: string }[]>();
    for (const trip of data.trips) {
      if (!trip.dispatchedAt) continue;
      const interval = { from: Date.parse(trip.dispatchedAt), to: Date.parse(trip.deliveredAt ?? trip.cancelledAt ?? new Date(now).toISOString()), waybill: trip.waybillNo };
      expect(interval.to, trip.waybillNo).toBeGreaterThan(interval.from);
      for (const id of [trip.truckId, trip.trailerId, trip.driverId]) if (id) busy.set(id, [...(busy.get(id) ?? []), interval]);
    }
    expect(busy.size).toBeGreaterThanOrEqual(10 + 5 + 10);
    for (const [id, intervals] of busy) {
      intervals.sort((a, b) => a.from - b.from);
      for (let i = 1; i < intervals.length; i++) {
        expect(intervals[i].from, `${id}: ${intervals[i - 1].waybill} overlaps ${intervals[i].waybill}`).toBeGreaterThanOrEqual(intervals[i - 1].to);
      }
    }
    // A truck is driven by one driver at a time, and loads no more in a day than one driver can haul.
    const hours = (trip: Trip) => api.routeBetween(trip.originId, trip.destinationId)!.hours;
    const perDay = new Map<string, Trip[]>();
    for (const trip of data.trips.filter((t) => t.status === 'delivered')) {
      const key = `${trip.truckId}:${omanDate(trip.pickupAt)}`;
      perDay.set(key, [...(perDay.get(key) ?? []), trip]);
    }
    for (const [key, trips] of perDay) {
      if (trips.length > 1) expect(sum(trips, hours), key).toBeLessThanOrEqual(10.5);
      expect(trips.length, key).toBeLessThanOrEqual(3);
    }
    // Loaded running time matches the road: nobody arrives faster than the route allows, and a long haul includes a night's rest.
    for (const trip of data.trips.filter((t) => t.status === 'delivered')) {
      const took = (Date.parse(trip.deliveredAt!) - Date.parse(trip.pickupAt)) / HOUR;
      expect(took, trip.waybillNo).toBeGreaterThan(hours(trip) * 0.95);
      if (hours(trip) > 9) expect(took, trip.waybillNo).toBeGreaterThan(hours(trip) + 7);
      expect(Date.parse(trip.pickupAt), trip.waybillNo).toBeGreaterThan(Date.parse(trip.dispatchedAt!));
    }
  });

  it('4b. moves each odometer forward only, in step with the distances driven', () => {
    const { data } = app;
    for (const truck of data.vehicles.filter((v) => v.kind === 'truck')) {
      const logs = data.fuelLogs.filter((l) => l.vehicleId === truck.id).sort((a, b) => a.date.localeCompare(b.date) || a.odometerKm - b.odometerKm);
      expect(logs.length, truck.code).toBeGreaterThanOrEqual(5);
      const readings = [
        ...logs.map((l) => ({ date: l.date, km: l.odometerKm })),
        ...data.maintenanceJobs.filter((j) => j.vehicleId === truck.id).map((j) => ({ date: j.date, km: j.odometerKm })),
      ].sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
      for (let i = 1; i < readings.length; i++) expect(readings[i].km, `${truck.code} on ${readings[i].date}`).toBeGreaterThanOrEqual(readings[i - 1].km);
      expect(readings[readings.length - 1].km, truck.code).toBeLessThanOrEqual(truck.odometerKm);

      const runs = data.trips.filter((t) => t.truckId === truck.id && t.status === 'delivered' && omanDate(t.pickupAt) >= logs[0].date);
      // Between two fills the truck covered at least the loads it carried from start to finish in between …
      for (let i = 1; i < logs.length; i++) {
        const between = runs.filter((t) => omanDate(t.pickupAt) > logs[i - 1].date && omanDate(t.deliveredAt!) < logs[i].date);
        expect(logs[i].odometerKm - logs[i - 1].odometerKm, `${truck.code} ${logs[i - 1].date} → ${logs[i].date}`).toBeGreaterThanOrEqual(sum(between, (t) => t.distanceKm));
      }
      // … and over the whole history: every loaded km is on the clock, with empty running no worse than a return leg per load.
      const covered = truck.odometerKm - logs[0].odometerKm;
      const loaded = sum(runs, (t) => t.distanceKm);
      const days = daysBetween(logs[0].date, today);
      expect(covered, truck.code).toBeGreaterThanOrEqual(loaded);
      expect(covered, `${truck.code}: ${covered} km for ${loaded} km loaded`).toBeLessThanOrEqual(loaded * 2.6 + 1_500);
      expect(covered / days, `${truck.code} km a day`).toBeLessThanOrEqual(560);
      expect(covered / days, `${truck.code} km a day`).toBeGreaterThanOrEqual(100);
    }
    // A trailer's odometer on a job card is behind today's by what it has hauled since.
    for (const job of data.maintenanceJobs) {
      const vehicle = data.vehicles.find((v) => v.id === job.vehicleId)!;
      if (vehicle.kind !== 'trailer') continue;
      const hauled = sum(data.trips.filter((t) => t.trailerId === vehicle.id && t.deliveredAt && omanDate(t.deliveredAt) >= job.date), (t) => t.distanceKm);
      expect(vehicle.odometerKm - job.odometerKm, job.number).toBe(hauled);
    }
  });

  it('4c. burns fuel as its vehicle classes do, with one truck clearly off', () => {
    const { data } = app;
    const faulty: string[] = [];
    for (const truck of data.vehicles.filter((v) => v.kind === 'truck')) {
      const intervals = consumption(data.fuelLogs.filter((l) => l.vehicleId === truck.id));
      expect(intervals.length, truck.code).toBeGreaterThanOrEqual(4);
      const [low, high] = truck.type === 'tractor_head' ? [2.45, 2.95] : [2.8, 3.55];
      const off = intervals.filter((i) => i.kmPerLitre < low);
      if (off.length) {
        faulty.push(truck.code);
        // The fault shows on the latest fills only, and is unmistakable.
        expect(off).toEqual(intervals.slice(-off.length));
        expect(off.length).toBe(3);
        for (const interval of off) expect(interval.kmPerLitre).toBeLessThan(low * 0.88);
      }
      for (const interval of intervals.slice(0, intervals.length - off.length)) {
        expect(interval.kmPerLitre, `${truck.code} on ${interval.log.date}`).toBeGreaterThanOrEqual(low);
        expect(interval.kmPerLitre, `${truck.code} on ${interval.log.date}`).toBeLessThanOrEqual(high);
      }
    }
    expect(faulty).toEqual(['TR-02']);
    for (const log of data.fuelLogs) {
      expect(log.cost / log.litres).toBeGreaterThanOrEqual(250);
      expect(log.cost / log.litres).toBeLessThanOrEqual(270);
      // One tank at a time: a tractor head carries up to 800 litres, a rigid truck 400.
      expect(log.litres, log.number).toBeLessThanOrEqual(data.vehicles.find((v) => v.id === log.vehicleId)!.type === 'tractor_head' ? 800 : 400);
      expect(log.date <= today).toBe(true);
    }
  });

  it('4d. links fuel fills only to trips the API would accept, and to the run they paid for', () => {
    const { data, api } = app;
    const linked = data.fuelLogs.filter((l) => l.tripId);
    expect(linked.length).toBeGreaterThanOrEqual(20);
    expect(new Set(linked.map((l) => l.tripId)).size).toBe(linked.length);
    for (const log of linked) {
      const trip = data.trips.find((t) => t.id === log.tripId)!;
      expect(trip, log.number).toBeDefined();
      expect(trip.truckId).toBe(log.vehicleId);
      expect([...ON_ROAD, 'delivered']).toContain(trip.status);
      expect(api.fuelLinkableTrips(data, log.vehicleId).map((t) => t.id)).toContain(trip.id);
      // Filled at the destination on arrival, with what the run (and the empty approach) burnt.
      expect(log.date >= omanDate(trip.deliveredAt!) && log.date <= addDays(omanDate(trip.deliveredAt!), 1), log.number).toBe(true);
      expect(log.driverId).toBe(trip.driverId);
      expect(log.litres, log.number).toBeGreaterThanOrEqual(trip.distanceKm / 3.6);
      expect(log.litres, log.number).toBeLessThanOrEqual((trip.distanceKm + 700) / 2.4);
    }
    // Linked fills price the long hauls with real figures; the rest are estimated — and every spot load made money.
    const margins = api.tripMargins(data, data.trips, today);
    for (const trip of data.trips.filter((t) => t.status === 'delivered')) {
      const margin = margins.get(trip.id)!;
      expect(margin.fuelSource).toBe(linked.some((l) => l.tripId === trip.id) ? 'actual' : 'estimate');
      if (!trip.contractId) {
        expect(margin.margin, trip.waybillNo).toBeGreaterThan(0);
        expect(margin.marginPct!, trip.waybillNo).toBeLessThan(90);
      }
    }
  });

  it('4e. has the proof of delivery of every delivered trip and a legal status history on every waybill', () => {
    const { data, now } = app;
    const next: Record<string, string[]> = {
      booked: ['dispatched', 'cancelled'],
      dispatched: ['in_transit', 'cancelled'],
      in_transit: ['at_checkpoint', 'delivered', 'cancelled'],
      at_checkpoint: ['in_transit', 'delivered', 'cancelled'],
    };
    for (const trip of data.trips) {
      const history = trip.statusHistory;
      expect(history[0].status).toBe('booked');
      expect(history[history.length - 1].status).toBe(trip.status);
      for (let i = 1; i < history.length; i++) {
        expect(next[history[i - 1].status], `${trip.waybillNo} step ${i}`).toContain(history[i].status);
        expect(history[i].at >= history[i - 1].at, trip.waybillNo).toBe(true);
      }
      expect(Date.parse(history[history.length - 1].at)).toBeLessThanOrEqual(now);
      if (trip.status !== 'delivered') {
        expect(trip.pod).toBeNull();
        continue;
      }
      const pod = trip.pod!;
      expect(pod.receiverName_ar && pod.receiverName_en && pod.receiverId && pod.receiverPhone, trip.waybillNo).toBeTruthy();
      expect(pod.receivedAt).toBe(trip.deliveredAt);
      expect(['good', 'damaged', 'shortage']).toContain(pod.condition);
      expect(pod.condition === 'good' ? pod.remarks_en === '' : pod.remarks_en.length > 10).toBe(true);
      expect(pod.recordedBy).toBe('LG-1002');
      expect(Date.parse(pod.recordedAt)).toBeGreaterThanOrEqual(Date.parse(pod.receivedAt));
      expect(trip.costsPosted).toEqual(trip.costs);
      if (pod.signature !== null) {
        expect(pod.signature.startsWith('data:image/svg+xml,')).toBe(true);
        expect(pod.signature.length).toBeLessThan(700);
      }
      // The receivers of the last days signed on the screen; older PODs keep the name and the ID only.
      expect(pod.signature !== null, trip.waybillNo).toBe(daysAgo(omanDate(trip.pickupAt)) <= 4);
    }
    const delivered = data.trips.filter((t) => t.status === 'delivered');
    expect(delivered.filter((t) => t.pod!.signature).length).toBeGreaterThanOrEqual(8);
    expect(delivered.some((t) => t.pod!.condition === 'damaged') && delivered.some((t) => t.pod!.condition === 'shortage')).toBe(true);
    const late = delivered.filter((t) => Date.parse(t.deliveredAt!) > Date.parse(t.promisedDeliveryAt));
    expect(late.length / delivered.length).toBeGreaterThanOrEqual(0.08);
    expect(late.length / delivered.length).toBeLessThanOrEqual(0.15);
    // A late delivery says why.
    for (const trip of late) expect(trip.statusHistory.some((e) => e.status === 'at_checkpoint' && e.note_en), trip.waybillNo).toBe(true);
  });

  it('4f. runs the seeded lanes for the seeded clients at a believable price for the distance', () => {
    const { data, api, lanes } = app;
    const laneList = Object.values(lanes.LANES);
    const clientOf = (key: string) => data.clients.find((c) => c.code === `CL-${key.slice(1).padStart(3, '0')}`)!;
    const used = new Set<string>();
    for (const trip of data.trips) {
      const lane = laneList.find(
        (l) =>
          l.from === trip.originId &&
          l.to === trip.destinationId &&
          clientOf(l.client).id === trip.clientId &&
          l.shipper.name_en === trip.shipper.name_en &&
          l.consignee.name_en === trip.consignee.name_en &&
          l.cargo.some((c) => c.description_en === trip.cargo.description_en && c.type === trip.cargo.type),
      );
      expect(lane, `${trip.waybillNo}: ${trip.originId} → ${trip.destinationId}, ${trip.cargo.description_en}`).toBeDefined();
      used.add(`${trip.originId}>${trip.destinationId}`);
      expect(trip.distanceKm).toBe(api.routeDistance(trip.originId, trip.destinationId));
      // A lane under a monthly contract carries no freight once the contract has started, and only then.
      expect(!!trip.contractId, trip.waybillNo).toBe(!!lane!.contract && omanDate(trip.pickupAt) >= data.contracts[lane!.contract === 'A' ? 0 : 1].startDate);
      const truck = data.vehicles.find((v) => v.id === trip.truckId);
      const trailer = data.vehicles.find((v) => v.id === trip.trailerId);
      if (truck) {
        // A tractor head pulls its trailer, a rigid truck runs alone, and nobody is overloaded.
        expect(!!trailer, trip.waybillNo).toBe(truck.type === 'tractor_head');
        expect(trip.cargo.weightTons).toBeLessThanOrEqual(trailer ? Math.min(truck.capacityTons, trailer.capacityTons) : truck.capacityTons);
      }
      if (trip.contractId) {
        expect(trip.freightCharge).toBe(0);
        continue;
      }
      expect(trip.freightCharge % 500).toBe(0);
      expect(trip.freightCharge).toBeGreaterThanOrEqual(60_000);
      expect(trip.freightCharge).toBeLessThanOrEqual(700_000);
      if (trip.distanceKm >= 200) {
        const perKm = trip.freightCharge / trip.distanceKm; // baisa per km
        const [low, high] = !truck || trailer ? [550, 1_300] : [450, 850];
        expect(perKm, `${trip.waybillNo}: ${Math.round(perKm)} baisa per km`).toBeGreaterThanOrEqual(low);
        expect(perKm, `${trip.waybillNo}: ${Math.round(perKm)} baisa per km`).toBeLessThanOrEqual(high);
      }
    }
    // The corridors of the brief are all worked, in volume: Sur, Muscat, Sohar, Duqm, Salalah, Nizwa and the borders.
    const runs = (from: string, to: string) => data.trips.filter((t) => (t.originId === from && t.destinationId === to) || (t.originId === to && t.destinationId === from)).length;
    expect(runs('muscat', 'sur')).toBeGreaterThanOrEqual(15);
    expect(runs('sur', 'sohar')).toBeGreaterThanOrEqual(15);
    expect(runs('muscat', 'duqm')).toBeGreaterThanOrEqual(15);
    expect(runs('muscat', 'salalah')).toBeGreaterThanOrEqual(8);
    expect(runs('muscat', 'nizwa')).toBeGreaterThanOrEqual(8);
    expect(runs('muscat', 'sohar')).toBeGreaterThanOrEqual(3);
    expect(runs('sohar', 'buraimi')).toBeGreaterThanOrEqual(3);
    const borders = new Set(api.LOCATIONS.filter((l) => l.kind === 'border').map((l) => l.id));
    expect(new Set(data.trips.filter((t) => borders.has(t.destinationId)).map((t) => t.destinationId))).toEqual(new Set(['al_wajajah', 'khatmat_malaha', 'rub_al_khali', 'hafeet']));
    // No lane is listed that the fleet never runs.
    for (const lane of laneList) expect(used.has(`${lane.from}>${lane.to}`), `${lane.from} → ${lane.to}`).toBe(true);
    expect(used.size).toBeGreaterThanOrEqual(18);
    // Every client ships, and every truck and driver works.
    for (const client of data.clients) expect(data.trips.filter((t) => t.clientId === client.id).length, client.code).toBeGreaterThanOrEqual(5);
    for (const truck of data.vehicles.filter((v) => v.kind === 'truck')) expect(data.trips.filter((t) => t.truckId === truck.id).length, truck.code).toBeGreaterThanOrEqual(9);
    for (const driver of data.drivers) expect(data.trips.some((t) => t.driverId === driver.id), driver.code).toBe(true);
    // Trip allowances follow the driver's rule, gate fees are never below what the two ends charge.
    for (const trip of data.trips) {
      const driver = data.drivers.find((d) => d.id === trip.driverId);
      if (driver) expect(trip.costs.driverAllowance).toBe(driver.allowance.perTrip + Math.round(driver.allowance.perKm * trip.distanceKm));
      expect(trip.costs.gateFees).toBeGreaterThanOrEqual(api.defaultGateFees(trip.originId, trip.destinationId));
      expect(trip.costs.gateFees).toBeLessThanOrEqual(api.defaultGateFees(trip.originId, trip.destinationId) + 10_000);
    }
  });

  /* ------------------------------------------------------------------ 5 */

  it('5a. bills what it delivers and collects what falls due', () => {
    const { data, api } = app;
    const billable = data.trips.filter((t) => t.status === 'delivered' && !t.contractId && t.freightCharge > 0);
    const invoicedShare = (olderThan: number) => {
      const old = billable.filter((t) => daysAgo(omanDate(t.deliveredAt!)) > olderThan);
      return old.filter((t) => t.invoiceId).length / old.length;
    };
    expect(invoicedShare(6)).toBe(1); // nothing older than a week is waiting
    expect(invoicedShare(3), `invoiced share of deliveries older than three days: ${invoicedShare(3).toFixed(2)}`).toBeGreaterThanOrEqual(0.9);
    const waiting = billable.filter((t) => !t.invoiceId);
    expect(waiting.length).toBeGreaterThanOrEqual(5); // the accountant still has something to invoice
    expect(waiting.length).toBeLessThanOrEqual(25);
    expect(api.uninvoicedDeliveredTrips(data).map((t) => t.id).sort()).toEqual(waiting.map((t) => t.id).sort());

    let receivable = 0;
    for (const invoice of data.invoices) {
      const net = sum(invoice.lines, (l) => l.amount);
      const vat = Math.round((net * 5) / 100);
      expect(invoice.totals, invoice.number).toEqual({ subtotal: net, discount: 0, taxable: net, exempt: 0, vat, total: net + vat, ratePct: 5 });
      const client = data.clients.find((c) => c.id === invoice.clientId)!;
      expect(invoice.dueDate).toBe(addDays(invoice.date, client.paymentTermsDays));
      for (const line of invoice.lines) {
        if (!line.tripId) continue;
        const trip = data.trips.find((t) => t.id === line.tripId)!;
        expect(trip.invoiceId).toBe(invoice.id);
        expect(line.amount).toBe(trip.freightCharge);
        expect(omanDate(trip.deliveredAt!) <= invoice.date, `${invoice.number} bills ${trip.waybillNo} before delivery`).toBe(true);
      }
      const paid = paidOn(invoice);
      expect(invoice.status).toBe(paid === 0 ? 'unpaid' : paid < invoice.totals.total ? 'partially_paid' : 'paid');
      for (const payment of invoice.payments) expect(payment.date >= invoice.date && payment.date <= today, payment.receiptNo).toBe(true);
      receivable += invoice.totals.total - paid;
    }
    // Older invoices are mostly paid: of everything that has fallen due, at least four fifths has been collected.
    const due = data.invoices.filter((i) => i.dueDate <= today);
    expect(due.length).toBeGreaterThanOrEqual(8);
    expect(sum(due, paidOn) / sum(due, (i) => i.totals.total)).toBeGreaterThanOrEqual(0.8);
    expect(due.filter((i) => i.status === 'paid').length).toBeGreaterThanOrEqual(4);
    // Clients on 30-day terms have settled what was invoiced four weeks ago.
    for (const invoice of data.invoices.filter((i) => i.paymentTermsDays === 30 && i.source === 'waybills' && daysAgo(i.date) >= 27 && daysAgo(i.date) <= 31)) {
      expect(invoice.status, invoice.number).toBe('paid');
    }
    // Receivables are what a company of this size carries: between three and seven weeks of revenue.
    const base = baselineFigures(app.entries, today);
    expect(receivable / (base.daily * 1.05)).toBeGreaterThanOrEqual(21);
    expect(receivable / (base.daily * 1.05)).toBeLessThanOrEqual(49);
    const aging = api.receivablesAging(data, today);
    expect(aging.totals.total).toBe(receivable);
    expect(api.dashboardKpis(data, app.entries, app.now).receivables).toBe(receivable);
  });

  it('5b. keeps the aging buckets, the client balances and the overdue invoices of the demo', () => {
    const { data, api } = app;
    const open = data.invoices.map((i) => ({ invoice: i, balance: i.totals.total - paidOn(i), pastDue: Math.max(0, daysAgo(i.dueDate)) })).filter((o) => o.balance > 0);
    const bucket = (low: number, high: number) => sum(open.filter((o) => o.pastDue >= low && o.pastDue <= high), (o) => o.balance);
    const aging = api.receivablesAging(data, today);
    expect(aging.totals).toMatchObject({ current: bucket(0, 0), d1_30: bucket(1, 30), d31_60: bucket(31, 60), d61_90: bucket(61, 90), d90_plus: bucket(91, 9_999) });
    expect(aging.totals.current).toBeGreaterThan(aging.totals.overdue * 10); // overdue money is the exception
    expect(aging.totals.d61_90).toBe(0);
    // The five overdue invoices of the demo, by client, age and payment status — and no others.
    const clientCode = (invoice: Invoice) => data.clients.find((c) => c.id === invoice.clientId)!.code;
    expect(open.filter((o) => o.pastDue > 0).sort((a, b) => a.pastDue - b.pastDue).map((o) => [clientCode(o.invoice), o.pastDue, o.invoice.status])).toEqual([
      ['CL-008', 4, 'partially_paid'],
      ['CL-006', 11, 'unpaid'],
      ['CL-009', 35, 'unpaid'],
      ['CL-007', 41, 'partially_paid'],
      ['CL-009', 95, 'partially_paid'],
    ]);
    expect(new Set(data.invoices.map((i) => i.status))).toEqual(new Set(['unpaid', 'partially_paid', 'paid']));
    expect(data.invoices.filter((i) => i.status === 'partially_paid').length).toBeGreaterThanOrEqual(4);

    // Client balances: exposure worked out by hand equals the selector, and only the slow payer is over its limit.
    const over: string[] = [];
    for (const client of data.clients) {
      const balance = sum(data.invoices.filter((i) => i.clientId === client.id), (i) => i.totals.total - paidOn(i));
      const unbilled = sum(data.trips.filter((t) => t.clientId === client.id && t.status === 'delivered' && !t.contractId && !t.invoiceId), (t) => t.freightCharge);
      const position = api.clientBalance(data, client.id, today);
      expect(position).toMatchObject({ balance, unbilled, exposure: balance + unbilled });
      expect(balance, client.code).toBeGreaterThan(0);
      if (balance + unbilled > client.creditLimit) over.push(client.code);
      else expect((balance + unbilled) / client.creditLimit, `${client.code} uses its credit line sensibly`).toBeLessThanOrEqual(0.92);
    }
    expect(over).toEqual(['CL-009']);
    expect(data.clients.find((c) => c.code === 'CL-009')!.creditLimit).toBe(750_000);
  });

  it('5c. still shows every hand-made state of the demo scenario', () => {
    const { data, api, now } = app;
    const live = data.trips.filter((t) => ON_ROAD.includes(t.status));
    const board = Object.fromEntries(live.map((t) => [codeOf(t.truckId), [t.status, t.originId, t.destinationId]]));
    expect(board).toEqual({
      'TR-01': ['in_transit', 'sohar', 'muscat'],
      'TR-02': ['in_transit', 'sur', 'sohar'],
      'TR-03': ['at_checkpoint', 'sohar', 'al_wajajah'],
      'TR-04': ['in_transit', 'muscat', 'salalah'],
      'TR-05': ['in_transit', 'muscat', 'duqm'],
      'TR-06': ['dispatched', 'muscat', 'nizwa'],
      'TR-07': ['dispatched', 'sur', 'muscat'],
    });
    const liveOf = (code: string) => live.find((t) => t.truckId === truckOf(code).id)!;
    expect(live.filter((t) => Date.parse(t.promisedDeliveryAt) < now).map((t) => codeOf(t.truckId))).toEqual(['TR-02']); // the one delayed trip
    expect(liveOf('TR-05').dispatchOverride).toMatchObject({ by: 'LG-1001', issues: ['gate_pass_expired'] });
    expect(live.filter((t) => t.dispatchOverride)).toHaveLength(1);
    expect(liveOf('TR-06')).toMatchObject({ contractId: 'ctr_b', freightCharge: 0 });
    expect(liveOf('TR-04').statusHistory.map((e) => e.status)).toEqual(['booked', 'dispatched', 'in_transit', 'at_checkpoint', 'in_transit']);
    expect(liveOf('TR-04').statusHistory[3].locationId).toBe('haima');

    expect(data.vehicles.filter((v) => v.kind === 'truck').map((v) => [v.code, v.status])).toEqual([
      ['TR-01', 'on_trip'], ['TR-02', 'on_trip'], ['TR-03', 'on_trip'], ['TR-04', 'on_trip'], ['TR-05', 'on_trip'],
      ['TR-06', 'on_trip'], ['TR-07', 'on_trip'], ['TR-08', 'in_workshop'], ['TR-09', 'available'], ['TR-10', 'available'],
    ]);
    const openJobs = data.maintenanceJobs.filter((j) => j.status === 'open');
    expect(openJobs.map((j) => [codeOf(j.vehicleId), j.type, daysAgo(j.date), j.description_en])).toEqual([['TR-08', 'repair', 2, 'Gearbox overhaul']]);
    expect(new Set(data.maintenanceJobs.map((j) => j.type))).toEqual(new Set(['service', 'tires', 'repair', 'inspection', 'accident']));
    expect(daysAgo(truckOf('TR-09').documents.find((d) => d.type === 'mulkiya')!.expiryDate)).toBe(6);
    // TR-09 has not turned a wheel since its Mulkiya ran out, TR-08 since it went into the workshop.
    const lastRun = (code: string) => Math.min(...data.trips.filter((t) => t.truckId === truckOf(code).id && t.deliveredAt).map((t) => daysAgo(omanDate(t.deliveredAt!))));
    expect(lastRun('TR-09')).toBeGreaterThan(6);
    expect(lastRun('TR-08')).toBeGreaterThan(2);
    // TR-05 kept clear of Duqm from the day its gate pass lapsed until today's override.
    expect(daysAgo(truckOf('TR-05').documents.find((d) => d.type === 'gate_pass_duqm')!.expiryDate)).toBe(12);
    for (const trip of data.trips.filter((t) => t.truckId === truckOf('TR-05').id && t.status === 'delivered' && [t.originId, t.destinationId].includes('duqm'))) {
      expect(daysAgo(omanDate(trip.pickupAt)), trip.waybillNo).toBeGreaterThanOrEqual(12);
    }

    // Two waybills booked for tomorrow: one ready on TR-10 with TR-09's driver, one still without a truck.
    const booked = data.trips.filter((t) => t.status === 'booked');
    expect(booked.map((t) => [codeOf(t.truckId), data.drivers.find((d) => d.id === t.driverId)?.code ?? '', t.originId, t.destinationId, daysAgo(omanDate(t.pickupAt))]).sort()).toEqual([
      ['', '', 'sohar', 'muscat', -1],
      ['TR-10', 'DRV-09', 'muscat', 'sur', -1],
    ]);
    // Two cancelled: a booking the client postponed, and a load called off at the gate and carried the next day.
    const cancelled = data.trips.filter((t) => t.status === 'cancelled');
    expect(cancelled.map((t) => !!t.dispatchedAt).sort()).toEqual([false, true]);
    const calledOff = cancelled.find((t) => t.dispatchedAt)!;
    const carried = data.trips.find((t) => t.truckId === calledOff.truckId && t.status === 'delivered' && t.originId === calledOff.originId && t.destinationId === calledOff.destinationId && omanDate(t.pickupAt) === addDays(omanDate(calledOff.pickupAt), 1));
    expect(carried, 'the called-off load went out the next morning').toBeDefined();

    // Drivers: one licence lapsed nine days ago (its holder has not driven since), the relief driver is on leave.
    const lapsed = data.drivers.filter((d) => d.licenseExpiry < today);
    expect(lapsed.map((d) => [d.code, daysAgo(d.licenseExpiry), d.status])).toEqual([['DRV-10', 9, 'available']]);
    for (const trip of data.trips.filter((t) => t.driverId === lapsed[0].id)) expect(omanDate(trip.pickupAt) <= lapsed[0].licenseExpiry, trip.waybillNo).toBe(true);
    expect(data.drivers.filter((d) => d.status === 'on_leave').map((d) => d.code)).toEqual(['DRV-11']);
    expect(data.drivers.filter((d) => d.status === 'on_trip')).toHaveLength(7);

    // Compliance alerts: the seventeen documents inside 30 days, spread as designed.
    const expiries = [
      ...data.vehicles.flatMap((v) => v.documents.map((d) => d.expiryDate)),
      ...data.drivers.flatMap((d) => [d.licenseExpiry, d.idCardExpiry, d.portPassExpiry].filter((date): date is string => !!date)),
    ].map((date) => -daysAgo(date));
    expect(expiries.filter((left) => left < 0)).toHaveLength(4);
    expect(expiries.filter((left) => left >= 0 && left <= 7)).toHaveLength(5);
    expect(expiries.filter((left) => left > 7 && left <= 30)).toHaveLength(8);
    expect(api.expiringDocuments(data, 30, today)).toHaveLength(17);

    // Service by odometer: TR-05 overdue by 1,800 km, TR-01 due in 1,100 km, nobody else near.
    const serviceLeft = data.vehicles.filter((v) => v.kind === 'truck').map((v) => [v.code, v.lastServiceOdometerKm + v.serviceIntervalKm - v.odometerKm] as const);
    expect(serviceLeft.filter(([, left]) => left < 1_500)).toEqual([['TR-01', 1_100], ['TR-05', -1_800]]);
    for (const [code, left] of serviceLeft) if (code !== 'TR-05') expect(left, code).toBeGreaterThan(0);
    // The last service on record is either a job card of the history (same date, same odometer) or older than the history.
    for (const truck of data.vehicles.filter((v) => v.kind === 'truck')) {
      const services = data.maintenanceJobs.filter((j) => j.vehicleId === truck.id && j.type === 'service' && j.status === 'completed').sort((a, b) => a.date.localeCompare(b.date));
      const firstReading = Math.min(...data.fuelLogs.filter((l) => l.vehicleId === truck.id).map((l) => l.odometerKm));
      if (services.length) {
        const latest = services[services.length - 1];
        expect([truck.lastServiceDate, truck.lastServiceOdometerKm], truck.code).toEqual([latest.date, latest.odometerKm]);
      } else {
        expect(truck.lastServiceOdometerKm, truck.code).toBeLessThan(firstReading);
        expect(daysAgo(truck.lastServiceDate!), truck.code).toBeGreaterThan(30);
      }
    }
    expect(api.fleetFuelEfficiency(data).alertVehicleIds).toEqual([truckOf('TR-02').id]);

    // Contracts: A invoiced for the last two months and this one, B for last month only — this month is still to bill.
    const month = monthOf(today);
    const [previous, before] = monthsBefore(today, 2);
    const [a, b] = data.contracts;
    expect([a.id, a.monthlyRate, [...a.invoicedMonths].sort()]).toEqual(['ctr_a', 3_400_000, [before, previous, month]]);
    expect([b.id, b.monthlyRate, b.invoicedMonths]).toEqual(['ctr_b', 3_100_000, [previous]]);
    expect(data.invoices.filter((i) => i.source === 'contract').map((i) => [i.contractId, i.contractMonth, i.date, i.totals.taxable]).sort()).toEqual(
      [
        ['ctr_a', before, `${before}-01`, 3_400_000],
        ['ctr_a', previous, `${previous}-01`, 3_400_000],
        ['ctr_a', month, `${month}-01`, 3_400_000],
        ['ctr_b', previous, `${previous}-01`, 3_100_000],
      ].sort(),
    );
    expect(api.contractMonths(data, b, today).find((m) => m.month === month)!.state).toBe('billable');
    // The contract trucks earn their monthly rate on the road: the contract lanes are worked week in, week out.
    const contractRuns = data.trips.filter((t) => t.contractId && t.status === 'delivered');
    expect(contractRuns.filter((t) => t.contractId === 'ctr_a').length).toBeGreaterThanOrEqual(12);
    expect(contractRuns.filter((t) => t.contractId === 'ctr_b').length).toBeGreaterThanOrEqual(8);
  });

  /* ------------------------------------------------------------------ 6 */

  it('6. fits the storage budget: compact history, signatures on the latest PODs only', () => {
    const { data, raw } = app;
    expect(raw.length).toBeGreaterThan(400_000); // the volume is really there …
    expect(raw.length, `persisted logistics store: ${raw.length} characters`).toBeLessThan(650_000); // … and inside the budget
    expect(JSON.stringify(data).length).toBeLessThan(650_000);
    const delivered = data.trips.filter((t) => t.status === 'delivered');
    expect(delivered.length).toBeGreaterThanOrEqual(170);
    expect(delivered.filter((t) => t.pod!.signature).length).toBeLessThanOrEqual(30);
    // Short status histories: four steps as a rule, more only where something happened on the way.
    expect(delivered.filter((t) => t.statusHistory.length === 4).length / delivered.length).toBeGreaterThanOrEqual(0.65);
    for (const trip of delivered) {
      expect(trip.statusHistory.length, trip.waybillNo).toBeLessThanOrEqual(7);
      expect(trip.notes_ar + trip.notes_en).toBe('');
      for (const event of trip.statusHistory) expect(event.note_en.length).toBeLessThan(80);
    }
    expect(raw.length / data.trips.length).toBeLessThan(3_400); // everything a waybill drags along, per waybill
  });

  /* ------------------------------------------------------------------ 7 */

  it('7. is deterministic, and numbers every document once, in date order, starting again at 1 in a new year', () => {
    const { data, api, numbering, now } = app;
    const again = api.buildLogisticsSeed(now);
    expect(again.data).toEqual(data);
    expect(api.buildLogisticsSeed(now)).toEqual(again);

    const year = today.slice(0, 4);
    const documents: [string, { number: string; date: string }[]][] = [
      ['WB', data.trips.map((t) => ({ number: t.waybillNo, date: omanDate(t.createdAt) }))],
      ['FL', data.fuelLogs.map((l) => ({ number: l.number, date: l.date }))],
      ['MJ', data.maintenanceJobs.map((j) => ({ number: j.number, date: j.date }))],
      ['FINV', data.invoices.map((i) => ({ number: i.number, date: i.date }))],
      ['RCPT', data.invoices.flatMap((i) => i.payments.map((p) => ({ number: p.receiptNo, date: p.date })))],
      ['CTR', data.contracts.map((c) => ({ number: c.number, date: omanDate(c.createdAt) }))],
    ];
    for (const [prefix, list] of documents) {
      expect(new Set(list.map((d) => d.number)).size, prefix).toBe(list.length);
      const byYear = new Map<string, { seq: number; date: string }[]>();
      for (const document of list) {
        const match = new RegExp(`^${prefix}-(\\d{4})-(\\d{5})$`).exec(document.number);
        expect(match, document.number).not.toBeNull();
        expect(match![1], document.number).toBe(document.date.slice(0, 4)); // the fiscal year of the document's own date
        byYear.set(match![1], [...(byYear.get(match![1]) ?? []), { seq: Number(match![2]), date: document.date }]);
      }
      for (const [documentYear, numbered] of byYear) {
        numbered.sort((x, y) => x.seq - y.seq);
        expect(numbered.map((n) => n.seq), `${prefix}-${documentYear} has no gaps`).toEqual(numbered.map((_, i) => numbered[0].seq + i));
        expect(numbered.map((n) => n.date), `${prefix}-${documentYear} follows the dates`).toEqual([...numbered.map((n) => n.date)].sort());
        // A year that began inside the seeded history starts at 1.
        if (documentYear === year && today.slice(5, 7) === '01' && prefix !== 'CTR') expect(numbered[0].seq, `${prefix}-${documentYear}`).toBe(1);
        // The next document continues after the last one on record.
        if (documentYear === year) expect(numbering.peekDocNumber(prefix)).toBe(`${prefix}-${year}-${String(numbered[numbered.length - 1].seq + 1).padStart(5, '0')}`);
      }
      if (prefix !== 'CTR' && prefix !== 'RCPT' && prefix !== 'MJ') expect(byYear.has(year), `${prefix} has documents this year`).toBe(true);
    }
    // In the first days of January the history straddles the year end: both years are numbered, each on its own.
    if (today.slice(5, 7) === '01') {
      const waybillYears = new Set(data.trips.map((t) => t.waybillNo.slice(3, 7)));
      expect(waybillYears).toEqual(new Set([year, String(Number(year) - 1)]));
      expect(data.invoices.some((i) => i.number.startsWith(`FINV-${year}-00001`) && i.source === 'contract' && i.date === `${year}-01-01`)).toBe(true);
    }

    // Dated relative to today: what the fleet did, as offsets in days.
    const history = data.trips.filter((t) => t.status === 'delivered' || t.status === 'cancelled');
    fingerprints.push({
      label,
      value: {
        counts: { trips: data.trips.length, fuelLogs: data.fuelLogs.length, jobs: data.maintenanceJobs.length, invoices: data.invoices.length },
        statuses: api.tripStatusCounts(data),
        history: history.map((t) => [codeOf(t.truckId), t.originId, t.destinationId, t.status, daysAgo(omanDate(t.pickupAt)), t.deliveredAt ? daysAgo(omanDate(t.deliveredAt)) : null, t.cargo.weightTons]),
        fuel: data.fuelLogs.filter((l) => daysAgo(l.date) >= 2).map((l) => [codeOf(l.vehicleId), daysAgo(l.date), l.litres, l.fullTank, !!l.tripId]),
        jobs: data.maintenanceJobs.map((j) => [codeOf(j.vehicleId), j.type, daysAgo(j.date), j.labourCost + j.partsCost]),
        waybillInvoices: data.invoices.filter((i) => i.source === 'waybills').map((i) => [i.client.code, daysAgo(i.date), daysAgo(i.dueDate), i.status]),
        // Contract invoices are dated the first of the month, so whether one is settled yet depends on the calendar; waybill invoices do not.
        receipts: data.invoices.filter((i) => i.source === 'waybills').flatMap((i) => i.payments.map((p) => [i.client.code, daysAgo(p.date), p.method])),
        expiries: data.vehicles.flatMap((v) => v.documents.map((d) => [v.code, d.type, daysAgo(d.expiryDate)])),
      },
    });
  });
});

describe('the same business on every date', () => {
  it('differs between the four dates only by the calendar', () => {
    expect(fingerprints.map((f) => f.label)).toEqual(MOMENTS.map((m) => m.label));
    for (const fingerprint of fingerprints.slice(1)) expect(fingerprint.value, fingerprint.label).toEqual(fingerprints[0].value);
  });
});
