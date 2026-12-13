import { describe, expect, it } from 'vitest';
import { addDays, toOmanDate } from '@/core/date';
import { omr } from '@/core/money';
import type { LedgerEntry } from '@/core/ledger';
import {
  ACTIVE_TRIP_STATUSES,
  complianceDocuments,
  driverLicenceValid,
  fleetFuelEfficiency,
  LEDGER,
  lastDays,
  LOCATIONS,
  ROUTES,
  seedLogisticsData,
  vehicleDocumentsValid,
  vehicleServiceDue,
  type ComplianceItem,
  type LogisticsData,
  type Trip,
} from '@/sectors/logistics/data';
import {
  blockedHolders,
  boxesOverlap,
  buildAttention,
  buildComplianceRows,
  buildLiveTrips,
  chartFiscalYears,
  COST_ROLES,
  createProjection,
  defaultRenewal,
  deliveriesByDay,
  estimateTextWidth,
  filterComplianceRows,
  FINANCE_ROLES,
  fuelRevenueYear,
  groupLiveTrips,
  hasComplianceFilters,
  layoutMarkers,
  lineObstacles,
  MAP_EXTENT,
  MAP_HUBS,
  MAP_LABEL_SIDES,
  MAP_NAMES,
  mapHeightFor,
  MIN_COMPARABLE_DELIVERIES,
  minutesAgo,
  MUSANDAM_OUTLINE,
  nearestLeg,
  NO_COMPLIANCE_FILTERS,
  OMAN_OUTLINE,
  oneYearFrom,
  onTimeComparison,
  placeLabels,
  previousPeriod,
  renewalFields,
  renewalProblems,
  roundedOutline,
  shortWaybill,
  summariseCompliance,
  tripPathNodes,
} from '../lib';

const NOW = Date.parse('2026-12-13T08:00:00.000Z');
const TODAY = toOmanDate(NOW);
const data = seedLogisticsData(NOW);

describe('roles', () => {
  it('keeps revenue for the manager and the accountant, and fuel money for them and the fleet supervisor', () => {
    expect([...FINANCE_ROLES].sort()).toEqual(['logistics_accountant', 'logistics_manager']);
    expect([...COST_ROLES].sort()).toEqual(['fleet_supervisor', 'logistics_accountant', 'logistics_manager']);
    expect(COST_ROLES).not.toContain('dispatcher');
  });
});

describe('periods', () => {
  it('gives the period of the same length that ends the day before', () => {
    expect(previousPeriod({ from: '2026-11-14', to: '2026-12-13' })).toEqual({ from: '2026-10-15', to: '2026-11-13' });
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-01' })).toEqual({ from: '2026-02-28', to: '2026-02-28' });
  });

  it('does not compare the seeded 30 days with the handful of older waybills before them', () => {
    // The demo keeps 30 days of documents: the 30 days before hold only the waybills carried over behind
    // older invoices, all on time. A change against those would read as a false drop of many points.
    const comparison = onTimeComparison(data, TODAY);
    expect(comparison.current.onTime + comparison.current.late).toBe(comparison.current.delivered);
    expect(comparison.current.delivered).toBeGreaterThan(100);
    expect(comparison.previous.delivered).toBeGreaterThan(0);
    expect(comparison.previous.delivered).toBeLessThan(MIN_COMPARABLE_DELIVERIES);
    expect(comparison).toMatchObject({ deltaPts: null, notComparable: 'thin_previous' });
  });

  it('compares in percentage points once the earlier period holds enough deliveries', () => {
    // Move every delivery of the last 30 days back by 30 days as a copy: both periods then hold the same work.
    const shift = (instant: string | null) => (instant ? new Date(Date.parse(instant) - 30 * 86_400_000).toISOString() : instant);
    const copies: Trip[] = data.trips
      .filter((trip) => trip.status === 'delivered' && trip.deliveredAt && toOmanDate(trip.deliveredAt) > addDays(TODAY, -30))
      .map((trip) => ({ ...trip, id: `${trip.id}_earlier`, deliveredAt: shift(trip.deliveredAt), promisedDeliveryAt: shift(trip.promisedDeliveryAt)! }));
    // Make some of the copies late, so the earlier rate differs.
    const lateCopies = copies.map((trip, index) => (index % 4 === 0 ? { ...trip, promisedDeliveryAt: new Date(Date.parse(trip.deliveredAt!) - 3_600_000).toISOString() } : trip));
    const doubled: LogisticsData = { ...data, trips: [...data.trips, ...lateCopies] };
    const comparison = onTimeComparison(doubled, TODAY);
    expect(comparison.previous.delivered).toBeGreaterThanOrEqual(MIN_COMPARABLE_DELIVERIES);
    expect(comparison.notComparable).toBeNull();
    expect(comparison.deltaPts).toBeCloseTo((comparison.current.ratePct ?? 0) - (comparison.previous.ratePct ?? 0), 6);
    expect(comparison.deltaPts).toBeGreaterThan(0);
  });

  it('needs the earlier period to hold at least half as many deliveries as the current one', () => {
    const recent = data.trips.filter((trip) => trip.status === 'delivered' && trip.deliveredAt && toOmanDate(trip.deliveredAt) > addDays(TODAY, -30));
    const base = onTimeComparison(data, TODAY);
    // Just under half of the current count, and well over the minimum: only the "half" rule can refuse it.
    const count = Math.ceil(base.current.delivered / 2) - base.previous.delivered - 1;
    expect(count + base.previous.delivered).toBeGreaterThanOrEqual(MIN_COMPARABLE_DELIVERIES);
    const earlier = recent.slice(0, count).map((trip) => ({
      ...trip,
      id: `${trip.id}_earlier`,
      deliveredAt: new Date(Date.parse(trip.deliveredAt!) - 30 * 86_400_000).toISOString(),
      promisedDeliveryAt: new Date(Date.parse(trip.promisedDeliveryAt) - 30 * 86_400_000).toISOString(),
    }));
    const comparison = onTimeComparison({ ...data, trips: [...data.trips, ...earlier] }, TODAY);
    expect(comparison.previous.delivered * 2).toBeLessThan(comparison.current.delivered);
    expect(comparison).toMatchObject({ deltaPts: null, notComparable: 'thin_previous' });
  });

  it('does not compare with a period that starts before the waybill records, however many it holds', () => {
    // Copies of the last 30 days moved back 20 days: the earlier period is well filled, but only from day 49 on.
    const shift = (instant: string) => new Date(Date.parse(instant) - 20 * 86_400_000).toISOString();
    const copies: Trip[] = data.trips
      .filter((trip) => trip.status === 'delivered' && trip.deliveredAt && toOmanDate(trip.deliveredAt) > addDays(TODAY, -30))
      .map((trip) => ({ ...trip, id: `${trip.id}_shifted`, deliveredAt: shift(trip.deliveredAt!), promisedDeliveryAt: shift(trip.promisedDeliveryAt) }));
    const comparison = onTimeComparison({ ...data, trips: [...data.trips, ...copies] }, TODAY);
    expect(comparison.previous.delivered).toBeGreaterThanOrEqual(MIN_COMPARABLE_DELIVERIES);
    expect(comparison.previous.delivered * 2).toBeGreaterThanOrEqual(comparison.current.delivered);
    expect(comparison.recordsStart! > previousPeriod(lastDays(30, TODAY)).from).toBe(true);
    expect(comparison).toMatchObject({ deltaPts: null, notComparable: 'before_records' });
  });

  it('has no delta when nothing was delivered, now or before', () => {
    const empty: LogisticsData = { ...data, trips: [] };
    expect(onTimeComparison(empty, TODAY)).toMatchObject({ deltaPts: null, notComparable: 'no_current', current: { delivered: 0, ratePct: null } });
    const recentOnly: LogisticsData = { ...data, trips: data.trips.filter((trip) => !trip.deliveredAt || toOmanDate(trip.deliveredAt) > addDays(TODAY, -30)) };
    expect(onTimeComparison(recentOnly, TODAY)).toMatchObject({ deltaPts: null, notComparable: 'no_previous', previous: { delivered: 0 } });
  });
});

describe('live trips', () => {
  const live = buildLiveTrips(data, NOW);

  it('lists exactly the trips on the road, joined to their client, truck and driver', () => {
    const expected = data.trips.filter((trip) => ACTIVE_TRIP_STATUSES.includes(trip.status));
    expect(live.map((row) => row.trip.id).sort()).toEqual(expected.map((trip) => trip.id).sort());
    for (const row of live) {
      expect(row.client?.id).toBe(row.trip.clientId);
      expect(row.truck?.id).toBe(row.trip.truckId);
      expect(row.driver?.id).toBe(row.trip.driverId);
      expect(row.origin?.id).toBe(row.trip.originId);
      expect(row.destination?.id).toBe(row.trip.destinationId);
      expect(row.position).not.toBeNull();
      expect(row.progressPct).toBeGreaterThanOrEqual(0);
      expect(row.progressPct).toBeLessThan(100);
      expect(row.statusAt).toBe(row.trip.statusHistory[row.trip.statusHistory.length - 1].at);
    }
  });

  it('estimates each arrival from the route ahead, apart from the promised time (a late trip arrives after it)', () => {
    for (const row of live) {
      expect(row.eta).not.toBeNull();
      expect(Date.parse(row.eta!)).toBeGreaterThanOrEqual(NOW);
    }
    const late = live.filter((row) => row.delayed);
    expect(late.length).toBeGreaterThan(0);
    for (const row of late) expect(Date.parse(row.eta!)).toBeGreaterThan(Date.parse(row.trip.promisedDeliveryAt));
  });

  it('puts delayed trips first, then the one promised soonest', () => {
    const firstOnTime = live.findIndex((row) => !row.delayed);
    expect(live.slice(firstOnTime === -1 ? live.length : firstOnTime).every((row) => !row.delayed)).toBe(true);
    for (const row of live) {
      expect(row.delayed).toBe(NOW > Date.parse(row.trip.promisedDeliveryAt));
      expect(row.delayMinutes > 0).toBe(row.delayed);
    }
    const onTime = live.filter((row) => !row.delayed).map((row) => row.trip.promisedDeliveryAt);
    expect(onTime).toEqual([...onTime].sort());
  });

  it('groups them by pipeline status in pipeline order, keeping empty groups', () => {
    const groups = groupLiveTrips(live);
    expect(groups.map((group) => group.status)).toEqual(['dispatched', 'in_transit', 'at_checkpoint']);
    expect(groups.reduce((sum, group) => sum + group.trips.length, 0)).toBe(live.length);
    expect(groupLiveTrips([]).every((group) => group.trips.length === 0)).toBe(true);
  });

  it('measures time since a status and shortens a waybill number for the map', () => {
    expect(minutesAgo('2026-12-13T07:00:00.000Z', NOW)).toBe(60);
    expect(minutesAgo('2026-12-13T09:00:00.000Z', NOW)).toBe(0);
    expect(shortWaybill('WB-2026-02075')).toBe('02075');
    expect(shortWaybill('02075')).toBe('02075');
  });
});

describe('attention list', () => {
  const attention = buildAttention(data, NOW);

  it('lists every booked trip with what holds it back', () => {
    const booked = data.trips.filter((trip) => trip.status === 'booked');
    expect(attention.awaiting.map((item) => item.trip.id).sort()).toEqual(booked.map((trip) => trip.id).sort());
    for (const item of attention.awaiting) {
      if (item.ready) expect(item.issue).toBeNull();
      else expect(item.issue).not.toBeNull();
      if (!item.trip.truckId) expect(item.issue?.code).toBe('truck_required');
      expect(item.needsApproval && item.ready).toBe(false);
    }
    const pickups = attention.awaiting.map((item) => item.trip.pickupAt);
    expect(pickups).toEqual([...pickups].sort());
  });

  it('lists vehicles due for service, the most overdue first, never one that is out of service', () => {
    const due = vehicleServiceDue(data).filter((row) => data.vehicles.find((vehicle) => vehicle.id === row.vehicleId)?.status !== 'out_of_service');
    expect(attention.service.map((item) => item.vehicle.id)).toEqual(due.map((row) => row.vehicleId));
    // A truck well past its interval is on the list whatever else the fleet looks like.
    const overdue: LogisticsData = {
      ...data,
      vehicles: data.vehicles.map((vehicle, index) => (index === 0 ? { ...vehicle, serviceIntervalKm: 10_000, lastServiceOdometerKm: vehicle.odometerKm - 12_500, status: 'available' as const } : vehicle)),
    };
    expect(buildAttention(overdue, NOW).service[0]).toMatchObject({ vehicle: { id: data.vehicles[0].id }, due: { status: 'overdue', kmRemaining: -2500 } });
    for (const { vehicle, due } of attention.service) {
      expect(due.status).not.toBe('ok');
      expect(vehicle.status).not.toBe('out_of_service');
      expect(due.vehicleId).toBe(vehicle.id);
    }
    const remaining = attention.service.map((item) => item.due.kmRemaining);
    expect(remaining).toEqual([...remaining].sort((a, b) => a - b));
    const parked: LogisticsData = { ...data, vehicles: data.vehicles.map((vehicle) => ({ ...vehicle, status: 'out_of_service' as const })) };
    expect(buildAttention(parked, NOW).service).toEqual([]);
  });

  it('lists trucks whose latest fill raised an efficiency alert, with the measured figure', () => {
    expect(attention.fuel.map((alert) => alert.vehicle.id).sort()).toEqual([...fleetFuelEfficiency(data).alertVehicleIds].sort());
    for (const alert of attention.fuel) {
      expect(alert.vehicle.kind).toBe('truck');
      expect(alert.kmPerLitre).toBeGreaterThan(0);
      expect(alert.dropPct ?? 100).toBeGreaterThan(15);
    }
  });

  it('totals the overdue receivables and the clients behind them', () => {
    expect(attention.receivables.total).toBeGreaterThanOrEqual(attention.receivables.overdue);
    expect(attention.receivables.overdue > 0).toBe(attention.receivables.clients > 0);
    const none = buildAttention({ ...data, invoices: [] }, NOW);
    expect(none.receivables).toEqual({ overdue: 0, total: 0, clients: 0 });
  });
});

describe('charts', () => {
  const entry = (date: string, category: string, amount: number): LedgerEntry => ({
    id: `${date}-${category}`,
    seq: 1,
    date,
    sector: 'logistics',
    category,
    kind: category === LEDGER.FUEL ? 'direct_cost' : 'revenue',
    amount,
    vat: 0,
    source: 'live',
    postedAt: `${date}T08:00:00.000Z`,
  });
  const entries = [
    entry('2026-01-10', LEDGER.FREIGHT, omr(1000)),
    entry('2026-01-20', LEDGER.CONTRACT, omr(500)),
    entry('2026-01-25', LEDGER.FUEL, omr(300)),
    entry('2026-03-05', LEDGER.FREIGHT, omr(2000)),
    entry('2026-03-06', LEDGER.FUEL, omr(500)),
    entry('2025-12-31', LEDGER.FREIGHT, omr(9000)),
  ];

  it('adds contract revenue to freight revenue and leaves future months without a value', () => {
    const year = fuelRevenueYear(entries, 2026, '2026-03-15');
    expect(year.months).toHaveLength(12);
    expect(year.months[0]).toEqual({ month: '2026-01', revenue: omr(1500), fuel: omr(300), fuelPct: 20 });
    expect(year.months[1]).toEqual({ month: '2026-02', revenue: 0, fuel: 0, fuelPct: null });
    expect(year.months[2]).toMatchObject({ revenue: omr(2000), fuel: omr(500), fuelPct: 25 });
    expect(year.months.slice(3).every((month) => month.revenue === null && month.fuel === null)).toBe(true);
    expect(year).toMatchObject({ revenue: omr(3500), fuel: omr(800) });
    expect(year.fuelPct).toBeCloseTo((800 / 3500) * 100, 6);
  });

  it('shows the whole of a past fiscal year and nothing for an empty one', () => {
    const previous = fuelRevenueYear(entries, 2025, '2026-03-15');
    expect(previous.months.every((month) => month.revenue !== null)).toBe(true);
    expect(previous.revenue).toBe(omr(9000));
    expect(fuelRevenueYear([], 2026, '2026-03-15')).toMatchObject({ revenue: 0, fuel: 0, fuelPct: null });
    expect(chartFiscalYears('2026-03-15')).toEqual({ current: 2026, previous: 2025 });
  });

  it('counts deliveries per Oman day, on time and late, for the last days', () => {
    const days = deliveriesByDay(data, 14, TODAY);
    expect(days).toHaveLength(14);
    expect(days[0].date).toBe(addDays(TODAY, -13));
    expect(days[13].date).toBe(TODAY);
    const delivered = data.trips.filter((trip) => trip.status === 'delivered' && trip.deliveredAt && toOmanDate(trip.deliveredAt) >= days[0].date);
    expect(days.reduce((sum, day) => sum + day.onTime + day.late, 0)).toBe(delivered.length);
    const late = delivered.filter((trip) => Date.parse(trip.deliveredAt!) > Date.parse(trip.promisedDeliveryAt));
    expect(days.reduce((sum, day) => sum + day.late, 0)).toBe(late.length);
  });
});

describe('compliance register', () => {
  const rows = buildComplianceRows(data, TODAY);
  const blocked = blockedHolders(data, TODAY);

  it('holds every document of the data layer, soonest expiry first', () => {
    expect(rows.map((row) => row.key)).toEqual(complianceDocuments(data, TODAY).map((item) => item.key));
    const expiries = rows.map((row) => row.expiryDate);
    expect(expiries).toEqual([...expiries].sort());
  });

  it('marks the holders dispatch refuses, for the same reasons dispatch gives', () => {
    const refused = [
      ...data.vehicles.filter((vehicle) => !vehicleDocumentsValid(vehicle, TODAY)).map((vehicle) => vehicle.id),
      ...data.drivers.filter((driver) => !driverLicenceValid(driver, TODAY)).map((driver) => driver.id),
    ];
    expect(blocked.map((holder) => holder.id)).toEqual(refused);
    const blockedIds = new Set(blocked.map((holder) => holder.id));
    for (const row of rows) {
      expect(row.holderBlocked).toBe(blockedIds.has(row.ownerId));
      // A document that blocks dispatch always belongs to a blocked holder.
      if (row.blocksDispatch) expect(row.holderBlocked).toBe(true);
    }
    for (const holder of blocked) {
      expect(holder.reasons.length).toBeGreaterThan(0);
      if (holder.kind === 'driver') expect(holder.reasons).toEqual(['driving_license']);
      else expect(holder.reasons.every((reason) => reason === 'mulkiya' || reason === 'insurance')).toBe(true);
    }
  });

  it('counts a vehicle whose Mulkiya was never recorded as blocked, and a trailer without insurance as fine', () => {
    const truck = data.vehicles.find((vehicle) => vehicle.kind === 'truck')!;
    const trailer = data.vehicles.find((vehicle) => vehicle.kind === 'trailer')!;
    const bare: LogisticsData = {
      ...data,
      drivers: [],
      vehicles: [
        { ...truck, documents: truck.documents.filter((document) => document.type !== 'mulkiya' && document.type !== 'insurance') },
        { ...trailer, documents: [{ id: 'd1', type: 'mulkiya', number: 'M-1', issueDate: addDays(TODAY, -10), expiryDate: addDays(TODAY, 300) }] },
      ],
    };
    const holders = blockedHolders(bare, TODAY);
    expect(holders.map((holder) => holder.id)).toEqual([truck.id]);
    expect(holders[0].reasons).toEqual(['mulkiya', 'insurance']);
  });

  it('filters by state, document type, holder kind and one holder', () => {
    expect(filterComplianceRows(rows, NO_COMPLIANCE_FILTERS)).toHaveLength(rows.length);
    expect(hasComplianceFilters(NO_COMPLIANCE_FILTERS)).toBe(false);
    const expired = filterComplianceRows(rows, { ...NO_COMPLIANCE_FILTERS, state: 'expired' });
    expect(expired).toHaveLength(rows.filter((row) => row.expiryStatus === 'expired').length);
    expect(expired.every((row) => row.expiryStatus === 'expired')).toBe(true);
    const stops = filterComplianceRows(rows, { ...NO_COMPLIANCE_FILTERS, state: 'blocked' });
    expect(stops).toHaveLength(rows.filter((row) => row.blocksDispatch).length);
    expect(stops.every((row) => row.blocksDispatch)).toBe(true);
    const licences = filterComplianceRows(rows, { ...NO_COMPLIANCE_FILTERS, docType: 'driving_license' });
    expect(licences).toHaveLength(data.drivers.length);
    const vehicles = filterComplianceRows(rows, { ...NO_COMPLIANCE_FILTERS, holderKind: 'vehicle' });
    expect(vehicles.every((row) => row.ownerKind === 'vehicle')).toBe(true);
    const one = filterComplianceRows(rows, { state: 'ok', docType: '', holderKind: 'all', holderId: data.vehicles[0].id });
    expect(one.every((row) => row.ownerId === data.vehicles[0].id && row.expiryStatus === 'ok')).toBe(true);
    expect(hasComplianceFilters({ ...NO_COMPLIANCE_FILTERS, holderId: 'x' })).toBe(true);
  });

  it('summarises documents per state and blocked holders per kind', () => {
    const summary = summariseCompliance(rows, blocked);
    const total = summary.expired.total + summary.critical.total + summary.warning.total + summary.ok.total;
    expect(total).toBe(rows.length);
    for (const state of ['expired', 'critical', 'warning', 'ok'] as const) {
      expect(summary[state].vehicles + summary[state].drivers).toBe(summary[state].total);
      expect(summary[state].total).toBe(rows.filter((row) => row.expiryStatus === state).length);
    }
    expect(summary.blocked).toEqual({
      total: blocked.length,
      vehicles: blocked.filter((holder) => holder.kind === 'vehicle').length,
      drivers: blocked.filter((holder) => holder.kind === 'driver').length,
    });
  });
});

describe('renewal form', () => {
  const vehicleDoc = { ownerKind: 'vehicle', docType: 'mulkiya' } as Pick<ComplianceItem, 'ownerKind' | 'docType'>;
  const licence = { ownerKind: 'driver', docType: 'driving_license' } as Pick<ComplianceItem, 'ownerKind' | 'docType'>;
  const idCard = { ownerKind: 'driver', docType: 'id_card' } as Pick<ComplianceItem, 'ownerKind' | 'docType'>;
  const portPass = { ownerKind: 'driver', docType: 'port_pass' } as Pick<ComplianceItem, 'ownerKind' | 'docType'>;

  it('starts a renewal where the old validity ends, or today when it has lapsed, for one year', () => {
    expect(defaultRenewal({ number: 'M-77', expiryDate: '2026-12-31' }, '2026-12-13')).toEqual({ number: 'M-77', issueDate: '2026-12-31', expiryDate: '2027-12-31' });
    expect(defaultRenewal({ number: 'M-77', expiryDate: '2026-12-07' }, '2026-12-13')).toEqual({ number: 'M-77', issueDate: '2026-12-13', expiryDate: '2027-12-13' });
    expect(oneYearFrom('2028-02-29')).toBe('2029-02-28');
  });

  it('knows which fields each kind of document carries', () => {
    expect(renewalFields(vehicleDoc)).toEqual({ number: true, numberRequired: true, issueDate: true });
    expect(renewalFields(licence)).toEqual({ number: true, numberRequired: true, issueDate: false });
    expect(renewalFields(idCard)).toEqual({ number: true, numberRequired: false, issueDate: false });
    expect(renewalFields(portPass)).toEqual({ number: false, numberRequired: false, issueDate: false });
  });

  it('reports a missing number, missing dates and an expiry before the issue date', () => {
    const good = { number: 'M-77', issueDate: '2026-12-13', expiryDate: '2027-12-13' };
    expect(renewalProblems(vehicleDoc, good)).toEqual({});
    expect(renewalProblems(vehicleDoc, { ...good, number: '  ' })).toEqual({ number: 'number_required' });
    expect(renewalProblems(licence, { ...good, number: '' })).toEqual({ number: 'license_required' });
    expect(renewalProblems(idCard, { ...good, number: '' })).toEqual({});
    expect(renewalProblems(vehicleDoc, { ...good, issueDate: '' })).toEqual({ issueDate: 'required' });
    expect(renewalProblems(vehicleDoc, { ...good, expiryDate: '' })).toEqual({ expiryDate: 'required' });
    expect(renewalProblems(vehicleDoc, { ...good, expiryDate: '2026-12-12' })).toEqual({ dates: 'invalid_dates' });
    // A driver document has no issue date to contradict.
    expect(renewalProblems(portPass, { number: '', issueDate: '', expiryDate: '2026-01-01' })).toEqual({});
  });
});

describe('corridor map geometry', () => {
  it('draws every corridor node, with a short name wherever the full one is long', () => {
    for (const location of LOCATIONS) {
      expect(location.x).toBeGreaterThanOrEqual(MAP_EXTENT.minX);
      expect(location.x).toBeLessThanOrEqual(MAP_EXTENT.maxX);
      expect(location.y).toBeGreaterThanOrEqual(MAP_EXTENT.minY);
      expect(location.y).toBeLessThanOrEqual(MAP_EXTENT.maxY);
      expect(MAP_LABEL_SIDES[location.id]?.length).toBeGreaterThan(0);
      if (location.name_en.length > 12) expect(MAP_NAMES[location.id]).toBeDefined();
    }
    for (const id of [...Object.keys(MAP_NAMES), ...MAP_HUBS, ...Object.keys(MAP_LABEL_SIDES)]) expect(LOCATIONS.some((location) => location.id === id)).toBe(true);
    for (const [x, y] of [...OMAN_OUTLINE, ...MUSANDAM_OUTLINE]) {
      expect(x).toBeGreaterThanOrEqual(MAP_EXTENT.minX);
      expect(x).toBeLessThanOrEqual(MAP_EXTENT.maxX);
      expect(y).toBeGreaterThanOrEqual(MAP_EXTENT.minY);
      expect(y).toBeLessThanOrEqual(MAP_EXTENT.maxY);
    }
  });

  it('keeps every node inside the outline of the Sultanate (or on its border)', () => {
    // Ray casting, with a small tolerance so ports and border posts may sit on the line itself.
    const inside = (px: number, py: number) => {
      let hit = false;
      for (let i = 0, j = OMAN_OUTLINE.length - 1; i < OMAN_OUTLINE.length; j = i++) {
        const [xi, yi] = OMAN_OUTLINE[i];
        const [xj, yj] = OMAN_OUTLINE[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
      }
      return hit;
    };
    const near = (px: number, py: number) => [-2.5, 0, 2.5].some((dx) => [-2.5, 0, 2.5].some((dy) => inside(px + dx, py + dy)));
    for (const location of LOCATIONS) expect(near(location.x, location.y), location.id).toBe(true);
  });

  it('projects the schematic box into the drawing, never mirrored', () => {
    const project = createProjection(640, 480, 20);
    expect(project({ x: MAP_EXTENT.minX, y: MAP_EXTENT.minY })).toEqual({ x: 20, y: 20 });
    expect(project({ x: MAP_EXTENT.maxX, y: MAP_EXTENT.maxY })).toEqual({ x: 620, y: 460 });
    const sur = project(LOCATIONS.find((location) => location.id === 'sur')!);
    const salalah = project(LOCATIONS.find((location) => location.id === 'salalah')!);
    // Sur is the eastern tip (right), Salalah the south-west (left and lower).
    expect(sur.x).toBeGreaterThan(salalah.x);
    expect(salalah.y).toBeGreaterThan(sur.y);
  });

  it('is taller than wide on a phone and a wide panel on a desk', () => {
    expect(mapHeightFor(0)).toBe(0);
    expect(mapHeightFor(340)).toBeGreaterThan(340);
    expect(mapHeightFor(650)).toBeLessThan(650);
    expect(mapHeightFor(2000)).toBe(640);
  });

  it('finds the leg of a route a point lies on', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    expect(nearestLeg(path, { x: 40, y: 3 })).toBe(0);
    expect(nearestLeg(path, { x: 97, y: 60 })).toBe(1);
    expect(nearestLeg(path, { x: 0, y: 0 })).toBe(0);
  });

  it('moves a truck standing on a node onto its leg and keeps markers apart', () => {
    const path = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 300 },
    ];
    const bounds = { width: 400, height: 400 };
    const [atOrigin] = layoutMarkers([{ id: 'a', position: { x: 100, y: 100 }, path }], bounds, { radius: 12 });
    expect(atOrigin.y).toBe(100);
    expect(atOrigin.x).toBeGreaterThan(110);
    expect(atOrigin.at).toEqual({ x: 100, y: 100 });
    const [atCheckpoint] = layoutMarkers([{ id: 'b', position: { x: 300, y: 100 }, path }], bounds, { radius: 12 });
    // It arrived by the first leg, so it is drawn on that leg just before the node.
    expect(atCheckpoint.x).toBeLessThan(290);
    expect(atCheckpoint.y).toBe(100);
    const [moving] = layoutMarkers([{ id: 'c', position: { x: 200, y: 100 }, path }], bounds, { radius: 12 });
    expect(moving).toMatchObject({ x: 200, y: 100, leg: 0 });

    const crowded = layoutMarkers(
      ['a', 'b', 'c', 'd'].map((id) => ({ id, position: { x: 200, y: 100 }, path })),
      bounds,
      { radius: 12 },
    );
    for (let i = 0; i < crowded.length; i += 1) {
      for (let j = i + 1; j < crowded.length; j += 1) {
        expect(Math.hypot(crowded[i].x - crowded[j].x, crowded[i].y - crowded[j].y)).toBeGreaterThan(20);
      }
      expect(crowded[i].x).toBeGreaterThanOrEqual(12);
      expect(crowded[i].y).toBeGreaterThanOrEqual(12);
    }
    // The same input always gives the same layout.
    expect(layoutMarkers(['a', 'b', 'c', 'd'].map((id) => ({ id, position: { x: 200, y: 100 }, path })), bounds, { radius: 12 })).toEqual(crowded);
  });

  it('places labels on their preferred side when it is free, elsewhere when it is taken', () => {
    const bounds = { width: 400, height: 300 };
    const request = { id: 'n', cx: 200, cy: 150, w: 60, h: 16, gap: 8, prefer: ['E', 'W'] as const };
    const [free] = placeLabels([request], [], bounds);
    expect(free).toMatchObject({ side: 'E', overlap: 0, compact: false, x: 208, y: 142 });
    const [moved] = placeLabels([request], [{ x: 205, y: 140, w: 80, h: 20 }], bounds);
    expect(moved.side).toBe('W');
    expect(moved.overlap).toBe(0);
    // Labels placed earlier are obstacles for the later ones.
    const two = placeLabels([request, { ...request, id: 'm' }], [], bounds);
    expect(two[0].side).toBe('E');
    expect(boxesOverlap(two[0], two[1])).toBe(false);
  });

  it('keeps a label inside the drawing and falls back to the short form in a crowd', () => {
    const bounds = { width: 400, height: 300 };
    const [edge] = placeLabels([{ id: 'e', cx: 392, cy: 150, w: 60, h: 16, gap: 8, prefer: ['E'] }], [], bounds);
    expect(edge.x + edge.w).toBeLessThanOrEqual(400);
    const walls = [
      { x: 0, y: 0, w: 400, h: 128 },
      { x: 0, y: 172, w: 400, h: 128 },
      { x: 0, y: 128, w: 150, h: 44 },
      { x: 262, y: 128, w: 138, h: 44 },
    ];
    const [tight] = placeLabels([{ id: 't', cx: 200, cy: 150, w: 110, h: 20, gap: 14, prefer: ['E'], compactW: 44 }], walls, bounds);
    expect(tight.compact).toBe(true);
    expect(tight.w).toBe(44);
    expect(tight.overlap).toBe(0);
    const [roomy] = placeLabels([{ id: 'r', cx: 200, cy: 150, w: 110, h: 20, gap: 14, prefer: ['E'], compactW: 44 }], [], bounds);
    expect(roomy.compact).toBe(false);
  });

  it('samples a corridor line into soft obstacles and rounds an outline into a closed path', () => {
    const boxes = lineObstacles({ x: 0, y: 0 }, { x: 90, y: 0 });
    expect(boxes.length).toBeGreaterThan(5);
    expect(boxes.every((box) => (box.weight ?? 1) < 1 && box.y < 0 && box.y + box.h > 0)).toBe(true);
    const path = roundedOutline(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
      10,
    );
    expect(path.startsWith('M')).toBe(true);
    expect(path.endsWith('Z')).toBe(true);
    expect(path.match(/Q/g)).toHaveLength(4);
    expect(roundedOutline([{ x: 0, y: 0 }], 4)).toBe('');
  });

  it('estimates label widths per script when the browser cannot measure', () => {
    expect(estimateTextWidth('WB-2026-02075', 11)).toBeGreaterThan(60);
    expect(estimateTextWidth('مسقط', 11)).toBeLessThan(estimateTextWidth('Muscat (Rusayl)', 11));
    expect(estimateTextWidth('', 11)).toBe(0);
  });

  it('follows the route table when it draws a trip', () => {
    const trip = { originId: 'muscat', destinationId: 'salalah' } as Pick<Trip, 'originId' | 'destinationId'>;
    const nodes = tripPathNodes(trip).map((location) => location.id);
    expect(nodes[0]).toBe('muscat');
    expect(nodes[nodes.length - 1]).toBe('salalah');
    for (let index = 1; index < nodes.length; index += 1) {
      expect(ROUTES.some((leg) => (leg.a === nodes[index - 1] && leg.b === nodes[index]) || (leg.b === nodes[index - 1] && leg.a === nodes[index]))).toBe(true);
    }
    expect(tripPathNodes({ originId: 'nowhere', destinationId: 'muscat' })).toEqual([]);
  });
});
