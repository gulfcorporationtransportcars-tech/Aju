import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { currentFiscalYear, daysBetween, daysFromToday, endOfMonth, minutesFromNow, monthKey, startOfMonth, todayISO } from '@/core/date';
import { postLedger, totalsByCategory } from '@/core/ledger';
import { allocate, omr } from '@/core/money';
import {
  addContract,
  addFuelLog,
  addMaintenanceJob,
  advanceTrip,
  assignTrip,
  cancelTrip,
  completeMaintenanceJob,
  createContractInvoice,
  createInvoiceFromTrips,
  createMarginContext,
  currentTripByResource,
  dashboardKpis,
  delayedTrips,
  dispatchTrip,
  findTripByTrackingCode,
  findTripByWaybillNo,
  fleetUtilization,
  fleetUtilizationPct,
  fleetUtilizationTrailing,
  fuelVsRevenueByMonth,
  getLogistics,
  isTripDelayed,
  lastDays,
  LEDGER,
  onTimeDeliveryRate,
  pendingWaybills,
  profitabilityBy,
  publicTrackingView,
  recordPod,
  setVehicleStatus,
  tripDelayMinutes,
  tripMargin,
  tripMargins,
  tripProgress,
  tripsByStatus,
  tripsOf,
  tripStatusCounts,
  uninvoicedDeliveredTrips,
  updateTripCosts,
  useLogisticsQuery,
  wasDeliveredLate,
  type Trip,
} from '..';
import { book, deliver, ledger, makeClient, makeDriver, makeTrailer, makeTruck, must, resetAll, tripById, world } from './helpers';

beforeEach(resetAll);

describe('tripMargin', () => {
  /** Truck with two full fills 600 km apart (3.0 km/L, 250 baisa net per litre) and one 60.000 repair. */
  function costedWorld() {
    const w = world(); // odometer 100,000
    const job = must(
      addMaintenanceJob({ vehicleId: w.truck.id, type: 'repair', description_en: 'Brake pads', date: daysFromToday(-8), labourCost: omr(10), partsCost: omr(50), vatable: false }),
    );
    must(completeMaintenanceJob(job.id, { completedDate: daysFromToday(-8) }));
    must(addFuelLog({ vehicleId: w.truck.id, date: daysFromToday(-10), odometerKm: 100_000, litres: 200, cost: omr(52.5) }));
    must(addFuelLog({ vehicleId: w.truck.id, date: daysFromToday(-5), odometerKm: 100_600, litres: 200, cost: omr(52.5) }));
    return w;
  }

  it('is exact to the baisa with estimated fuel', () => {
    const w = costedWorld();
    const trip = deliver(w); // Muscat → Sur, 215 km, freight 100.000; odometer → 100,815
    must(updateTripCosts(trip.id, { otherCosts: omr(2.5) }));
    const margin = tripMargin(tripById(trip.id), getLogistics());

    // Fuel: 215 km ÷ 3.0 km/L × 250 baisa/L = 17,916.67 → 17,917
    // Driver allowance: 4.000 + 0.016 × 215 = 7.440
    // Maintenance: 60,000 baisa ÷ 815 km × 215 km = 15,828.22 → 15,828
    expect(margin).toEqual({
      tripId: trip.id,
      revenue: 100_000,
      fuel: 17_917,
      fuelSource: 'estimate',
      driverAllowance: 7_440,
      gateFees: 0,
      maintenanceAllocation: 15_828,
      otherCosts: 2_500,
      totalCost: 43_685,
      margin: 56_315,
      marginPct: expect.closeTo(56.315, 8),
      underContract: false,
    });
    expect(margin.totalCost).toBe(margin.fuel + margin.driverAllowance + margin.gateFees + margin.maintenanceAllocation + margin.otherCosts);
    expect(margin.margin).toBe(margin.revenue - margin.totalCost);

    const context = createMarginContext(getLogistics());
    expect(context.truckFuel.get(w.truck.id)).toEqual({ kmPerLitre: 3, costPerLitre: 250 });
    expect(context.maintenancePerKm).toBeCloseTo(60_000 / 815, 10);
    expect(tripMargin(tripById(trip.id), context)).toEqual(margin);
    expect(tripMargins(getLogistics()).get(trip.id)).toEqual(margin);
  });

  it('uses the net cost of linked fuel logs when there are any', () => {
    const w = costedWorld();
    const trip = deliver(w);
    must(updateTripCosts(trip.id, { otherCosts: omr(2.5) }));
    // 18.480 at the pump → 17.600 net + 0.880 VAT
    must(addFuelLog({ vehicleId: w.truck.id, odometerKm: 100_815, litres: 70, cost: 18_480, tripId: trip.id }));
    const margin = tripMargin(tripById(trip.id), getLogistics());
    expect(margin).toMatchObject({ fuel: 17_600, fuelSource: 'actual', maintenanceAllocation: 15_828, totalCost: 43_368, margin: 56_632 });
    expect(margin.marginPct).toBeCloseTo(56.632, 10);
    // Two linked fills add up.
    must(addFuelLog({ vehicleId: w.truck.id, odometerKm: 100_815, litres: 10, cost: 2_625, tripId: trip.id, fullTank: false }));
    expect(tripMargin(tripById(trip.id), getLogistics()).fuel).toBe(17_600 + 2_500);
  });

  it('falls back to fleet averages, then to no fuel cost at all', () => {
    const w = costedWorld();
    const second = { client: w.client, truck: makeTruck(), driver: makeDriver() }; // no fuel history
    const trip = deliver(second, { originId: 'muscat', destinationId: 'nizwa' });
    // Fleet averages are the first truck's: 140 km ÷ 3.0 × 250 = 11,666.67 → 11,667
    expect(tripMargin(tripById(trip.id), getLogistics())).toMatchObject({ fuel: 11_667, fuelSource: 'estimate' });

    resetAll();
    const bare = world();
    const lonely = deliver(bare);
    expect(tripMargin(tripById(lonely.id), getLogistics())).toMatchObject({
      fuel: 0,
      maintenanceAllocation: 0,
      driverAllowance: 7_440,
      totalCost: 7_440,
      margin: 92_560,
      marginPct: expect.closeTo(92.56, 8),
    });
  });

  it('handles contract, cancelled and unassigned trips', () => {
    const w = world();
    const contract = must(
      addContract({ clientId: w.client.id, title_en: 'Haulage', monthlyRate: omr(1000), startDate: daysFromToday(-40), endDate: daysFromToday(300) }),
    );
    const underContract = deliver(w, { contractId: contract.id });
    expect(tripMargin(tripById(underContract.id), getLogistics())).toMatchObject({ revenue: 0, underContract: true, marginPct: null, margin: -7_440 });

    const cancelled = book(w.client.id, { otherCosts: omr(5) });
    must(cancelTrip(cancelled.id, 'No cargo'));
    expect(tripMargin(tripById(cancelled.id), getLogistics())).toMatchObject({ revenue: 0, totalCost: 0, margin: 0, marginPct: null });

    const booked = book(w.client.id, { originId: 'muscat', destinationId: 'sohar' });
    // Projected margin of a booked, unassigned trip: freight − default gate fees (no fuel history, no driver yet).
    expect(tripMargin(booked, getLogistics())).toMatchObject({ revenue: 100_000, gateFees: 5_000, driverAllowance: 0, margin: 95_000 });
  });
});

describe('profitabilityBy', () => {
  it('groups delivered trips by client, truck, corridor and driver and attributes contract revenue', () => {
    const a = world();
    const b = { client: makeClient(), truck: makeTruck(), driver: makeDriver() };
    deliver(a, {}, { freight: omr(100) }); // Muscat → Sur
    deliver(a, { originId: 'sur', destinationId: 'muscat' }, { freight: omr(120) }); // same corridor, other direction
    deliver(b, { originId: 'muscat', destinationId: 'nizwa' }, { freight: omr(75) });
    book(a.client.id, { freightCharge: omr(999) }); // not delivered: ignored
    // A contract for client B over both trucks, invoiced for this month at 1,000.001.
    const contract = must(
      addContract({
        clientId: b.client.id,
        title_en: 'Haulage',
        monthlyRate: 1_000_001,
        startDate: startOfMonth(todayISO()),
        endDate: endOfMonth(todayISO()),
        vehicleIds: [a.truck.id, b.truck.id],
      }),
    );
    must(createContractInvoice(contract.id, monthKey(todayISO())));
    const period = lastDays(7);
    // Every trip on record was delivered today, so contract revenue is earned for today only: one day of the month.
    const monthDays = daysBetween(startOfMonth(todayISO()), endOfMonth(todayISO())) + 1;
    const earned = Math.round(1_000_001 / monthDays);
    const [shareA, shareB] = allocate(earned, [1, 1]) as [number, number];

    // No fuel or workshop history → the only cost is the driver allowance: 7.440 per 215 km, 6.240 per 140 km.
    const byClient = profitabilityBy(getLogistics(), 'client', period);
    expect(byClient.recordsStart).toBe(todayISO());
    expect(byClient.contractWindow).toEqual({ from: todayISO(), to: todayISO() });
    expect(byClient.rows.map((r) => [r.key, r.code, r.trips, r.distanceKm, r.revenue, r.contractRevenue, r.totalCost, r.margin])).toEqual([
      [a.client.id, a.client.code, 2, 430, 220_000, 0, 14_880, 205_120],
      [b.client.id, b.client.code, 1, 140, 75_000, earned, 6_240, 68_760 + earned],
    ]);
    expect(byClient.rows[0].marginPct).toBeCloseTo((205_120 / 220_000) * 100, 10);
    expect(byClient.totals).toMatchObject({ trips: 3, distanceKm: 570, revenue: 295_000, contractRevenue: earned, totalCost: 21_120, margin: 273_880 + earned });
    expect(byClient.totals.marginPct).toBeCloseTo(((273_880 + earned) / (295_000 + earned)) * 100, 10);
    expect(byClient.unattributedContractRevenue).toBe(0);
    expect(byClient.rows[1].name_en).toBe(b.client.name_en);

    const byVehicle = profitabilityBy(getLogistics(), 'vehicle', period);
    const truckA = byVehicle.rows.find((r) => r.key === a.truck.id)!;
    const truckB = byVehicle.rows.find((r) => r.key === b.truck.id)!;
    expect([truckA.trips, truckA.revenue, truckA.contractRevenue, truckA.margin]).toEqual([2, 220_000, shareA, 205_120 + shareA]);
    expect([truckB.trips, truckB.revenue, truckB.contractRevenue, truckB.margin]).toEqual([1, 75_000, shareB, 68_760 + shareB]);
    expect(truckA.name_en).toContain(a.truck.plate_en);
    expect(byVehicle.totals.contractRevenue).toBe(earned); // nothing lost in the split

    const byCorridor = profitabilityBy(getLogistics(), 'corridor', period);
    expect(byCorridor.rows.map((r) => [r.key, r.trips, r.revenue, r.contractRevenue])).toEqual([
      ['sur~muscat', 2, 220_000, 0],
      ['muscat~nizwa', 1, 75_000, 0],
    ]);
    expect(byCorridor.rows[0].name_en).toBe('Sur – Muscat (Rusayl logistics)');
    expect(byCorridor.rows[0].name_ar).toBe('صور – مسقط (الرسيل اللوجستية)');
    expect(byCorridor.unattributedContractRevenue).toBe(earned);

    const byDriver = profitabilityBy(getLogistics(), 'driver', period);
    expect(byDriver.rows.map((r) => [r.key, r.code, r.trips])).toEqual([
      [a.driver.id, a.driver.code, 2],
      [b.driver.id, b.driver.code, 1],
    ]);
    expect(byDriver.totals.revenue).toBe(295_000);

    // A period with no deliveries, before the trip records start, earns no contract revenue either.
    const empty = profitabilityBy(getLogistics(), 'client', { from: daysFromToday(-60), to: daysFromToday(-30) });
    expect(empty.rows).toEqual([]);
    expect(empty.totals).toMatchObject({ trips: 0, revenue: 0, margin: 0, marginPct: null });
    expect(empty.contractWindow).toBeNull();
  });
});

describe('delivery performance', () => {
  it('counts a delivery at or before the promised time as on time', () => {
    const w = world();
    deliver(w, { promisedDeliveryAt: minutesFromNow(600) });
    const late = deliver(w, { pickupAt: minutesFromNow(-180), promisedDeliveryAt: minutesFromNow(-60) });
    expect(wasDeliveredLate(tripById(late.id))).toBe(true);
    expect(tripDelayMinutes(tripById(late.id))).toBeGreaterThanOrEqual(59);

    // Delivered exactly at the promised instant → on time.
    const promised = minutesFromNow(2);
    const exact = book(w.client.id, { promisedDeliveryAt: promised });
    must(assignTrip(exact.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(exact.id));
    must(advanceTrip(exact.id, 'in_transit'));
    must(recordPod(exact.id, { receiverName: 'R', receivedAt: promised }));
    expect(wasDeliveredLate(tripById(exact.id))).toBe(false);

    const rate = onTimeDeliveryRate(getLogistics(), lastDays(30));
    expect(rate).toEqual({ delivered: 3, onTime: 2, late: 1, ratePct: (2 / 3) * 100 });
    expect(onTimeDeliveryRate(getLogistics(), { from: daysFromToday(-90), to: daysFromToday(-60) })).toEqual({ delivered: 0, onTime: 0, late: 0, ratePct: null });
  });

  it('lists open trips past their promised time as delayed', () => {
    const w = world();
    const overdueBooking = book(w.client.id, { pickupAt: minutesFromNow(-300), promisedDeliveryAt: minutesFromNow(-90) });
    const onRoad = book(w.client.id, { promisedDeliveryAt: minutesFromNow(120) });
    must(assignTrip(onRoad.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(onRoad.id));
    expect(delayedTrips(getLogistics()).map((t) => t.id)).toEqual([overdueBooking.id]);
    expect(isTripDelayed(tripById(onRoad.id))).toBe(false);
    expect(tripDelayMinutes(tripById(onRoad.id))).toBe(0);

    // Three hours later the trip on the road is late as well; the most overdue comes first.
    const later = Date.now() + 180 * 60_000;
    expect(delayedTrips(getLogistics(), later).map((t) => t.id)).toEqual([overdueBooking.id, onRoad.id]);
    expect(tripDelayMinutes(tripById(onRoad.id), later)).toBeGreaterThanOrEqual(59);

    // Once delivered or cancelled a trip is no longer "delayed".
    must(advanceTrip(onRoad.id, 'in_transit'));
    must(recordPod(onRoad.id, { receiverName: 'R' }));
    must(cancelTrip(overdueBooking.id, 'Client withdrew'));
    expect(delayedTrips(getLogistics(), later)).toEqual([]);
  });

  it('groups and lists trips by status', () => {
    const w = world();
    const delivered = deliver(w);
    const booked = book(w.client.id, { pickupAt: minutesFromNow(60) });
    const active = book(w.client.id, { pickupAt: minutesFromNow(-10) });
    must(assignTrip(active.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(active.id));
    const cancelled = book(w.client.id);
    must(cancelTrip(cancelled.id, 'x'));

    expect(tripStatusCounts(getLogistics())).toEqual({ booked: 1, dispatched: 1, in_transit: 0, at_checkpoint: 0, delivered: 1, cancelled: 1 });
    const groups = tripsByStatus(getLogistics());
    expect(groups.delivered.map((t) => t.id)).toEqual([delivered.id]);
    expect(groups.in_transit).toEqual([]);
    expect(pendingWaybills(getLogistics()).map((t) => t.id)).toEqual([active.id, booked.id]); // earliest pickup first
    expect(uninvoicedDeliveredTrips(getLogistics()).map((t) => t.id)).toEqual([delivered.id]);
    expect(uninvoicedDeliveredTrips(getLogistics(), 'another-client')).toEqual([]);
    must(createInvoiceFromTrips(w.client.id, [delivered.id]));
    expect(uninvoicedDeliveredTrips(getLogistics())).toEqual([]);

    expect(currentTripByResource(getLogistics()).get(w.truck.id)?.id).toBe(active.id);
    expect(currentTripByResource(getLogistics()).get(w.driver.id)?.id).toBe(active.id);
    expect(tripsOf(getLogistics(), { vehicleId: w.truck.id })).toHaveLength(2);
    expect(tripsOf(getLogistics(), { clientId: w.client.id })).toHaveLength(4);
    expect(findTripByWaybillNo(getLogistics(), ` ${delivered.waybillNo.toLowerCase()} `)?.id).toBe(delivered.id);
  });
});

describe('fleet utilisation', () => {
  it('is trucks on trip ÷ trucks in service, ignoring trailers', () => {
    const w = world();
    makeTruck(); // idle
    const retired = makeTruck();
    makeTrailer();
    must(setVehicleStatus(retired.id, 'out_of_service'));
    expect(fleetUtilization(getLogistics())).toEqual({ onTrip: 0, inService: 2, inWorkshop: 0, totalTrucks: 3, pct: 0 });

    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    expect(fleetUtilization(getLogistics())).toEqual({ onTrip: 1, inService: 2, inWorkshop: 0, totalTrucks: 3, pct: 50 });
    expect(fleetUtilizationPct(getLogistics())).toBe(50);

    // Trailing 30 days: one truck worked today → 1 truck-day of 2 trucks × 30 days.
    expect(fleetUtilizationTrailing(getLogistics(), 30)).toEqual({ days: 30, tripDays: 1, capacityDays: 60, pct: (1 / 60) * 100 });
    // Still out three days later → four truck-days.
    expect(fleetUtilizationTrailing(getLogistics(), 30, Date.now() + 3 * 86_400_000).tripDays).toBe(4);
    expect(fleetUtilization({ ...getLogistics(), vehicles: [] })).toMatchObject({ pct: 0, inService: 0 });
  });
});

describe('public tracking', () => {
  it('finds a trip by its code and exposes only safe fields', () => {
    const w = world();
    const trip = book(w.client.id, { originId: 'muscat', destinationId: 'sohar', notes: 'Internal: client is price sensitive' });
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id, { override: true, note: 'Gate pass waived by manager' }));
    must(advanceTrip(trip.id, 'in_transit'));
    must(advanceTrip(trip.id, 'at_checkpoint', { locationId: 'khazaen', note: 'Driver called: queue at the weighbridge' }));

    expect(findTripByTrackingCode(getLogistics(), `  ${trip.trackingCode.toLowerCase()} `)?.id).toBe(trip.id);
    expect(findTripByTrackingCode(getLogistics(), 'NOPE')).toBeUndefined();
    expect(findTripByTrackingCode(getLogistics(), '')).toBeUndefined();
    expect(findTripByTrackingCode(getLogistics(), trip.waybillNo)).toBeUndefined(); // the waybill number is not a tracking code

    const view = publicTrackingView(tripById(trip.id));
    expect(Object.keys(view).sort()).toEqual(
      [
        'delayed',
        'deliveredAt',
        'destination',
        'distanceKm',
        'eta',
        'history',
        'lastPlace',
        'origin',
        'path',
        'pickupAt',
        'position',
        'progressPct',
        'receivedBy',
        'status',
        'waybillNo',
      ].sort(),
    );
    expect(view.receivedBy).toBeNull(); // nobody has signed for it yet
    expect(view).toMatchObject({
      waybillNo: trip.waybillNo,
      status: 'at_checkpoint',
      eta: trip.promisedDeliveryAt,
      deliveredAt: null,
      delayed: false,
      distanceKm: 215,
      origin: { id: 'muscat', name_en: 'Muscat (Rusayl logistics)' },
      destination: { id: 'sohar', kind: 'port' },
      lastPlace: { id: 'khazaen' },
    });
    expect(view.path.map((p) => p.id)).toEqual(['muscat', 'khazaen', 'sohar']);
    expect(view.history.map((e) => [e.status, e.place?.id ?? null])).toEqual([
      ['booked', null],
      ['dispatched', 'muscat'],
      ['in_transit', null],
      ['at_checkpoint', 'khazaen'],
    ]);
    expect(Object.keys(view.history[0]).sort()).toEqual(['at', 'place', 'status']);

    // Nothing commercial or personal leaks: no charge, client, parties, cargo, staff, vehicle, driver or notes.
    const json = JSON.stringify(view);
    for (const secret of [
      '100000',
      w.client.name_en,
      w.client.id,
      'Shipper Co.',
      'Consignee Co.',
      'Tiles',
      w.truck.plate_en,
      w.truck.id,
      w.driver.name_en,
      w.driver.id,
      'LG-1001',
      'price sensitive',
      'waived',
      'weighbridge',
      trip.trackingCode,
      trip.id,
    ]) {
      expect(json, secret).not.toContain(secret);
    }
  });

  it('estimates progress from checkpoints and driving time', () => {
    const w = world();
    const start = Date.parse('2026-05-10T04:00:00.000Z');
    const hour = 3_600_000;
    const at = (h: number) => new Date(start + h * hour).toISOString();
    const base = book(w.client.id, { originId: 'muscat', destinationId: 'salalah' }); // 1,055 km, 13.2 h
    const event = (status: Trip['status'], h: number, locationId: string | null) => ({ status, at: at(h), by: 'x', note_ar: '', note_en: '', locationId });
    const trip: Trip = {
      ...base,
      status: 'in_transit',
      statusHistory: [event('booked', -5, null), event('dispatched', -1, 'muscat'), event('in_transit', 0, 'muscat')],
    };
    expect(tripProgress({ ...trip, status: 'booked', statusHistory: trip.statusHistory.slice(0, 1) }, start).pct).toBe(0);
    expect(tripProgress({ ...trip, status: 'dispatched', statusHistory: trip.statusHistory.slice(0, 2) }, start + hour)).toMatchObject({ pct: 0, lastLocationId: 'muscat' });
    // 3.3 h of 13.2 h driven → 25%.
    expect(tripProgress(trip, start + 3.3 * hour).pct).toBeCloseTo(25, 5);
    // Never claims arrival before the POD.
    expect(tripProgress(trip, start + 40 * hour).pct).toBe(97);

    // Stopped at Haima (560 of 1,055 km) — progress snaps to the checkpoint and waits there.
    const atHaima: Trip = { ...trip, status: 'at_checkpoint', statusHistory: [...trip.statusHistory, event('at_checkpoint', 7, 'haima')] };
    const stopped = tripProgress(atHaima, start + 9 * hour);
    expect(stopped.pct).toBeCloseTo((560 / 1055) * 100, 1);
    expect(stopped).toMatchObject({ lastLocationId: 'haima', position: { x: 55, y: 65 } });

    // Moving again for 1.32 h (10% of the route) → 53.1% + 10%.
    const moving: Trip = { ...atHaima, status: 'in_transit', statusHistory: [...atHaima.statusHistory, event('in_transit', 9, 'haima')] };
    expect(tripProgress(moving, start + 10.32 * hour).pct).toBeCloseTo((560 / 1055) * 100 + 10, 1);

    const delivered: Trip = { ...moving, status: 'delivered', statusHistory: [...moving.statusHistory, event('delivered', 16, 'salalah')] };
    expect(tripProgress(delivered, start + 20 * hour)).toMatchObject({ pct: 100, lastLocationId: 'salalah', position: { x: 27, y: 95 } });
    expect(publicTrackingView(delivered, start + 20 * hour)).toMatchObject({ progressPct: 100, delayed: false });
  });
});

describe('ledger reporting and dashboard', () => {
  it('reports fuel against revenue by month straight from the group ledger', () => {
    const w = world();
    const contract = must(
      addContract({ clientId: w.client.id, title_en: 'Haulage', monthlyRate: omr(2000), startDate: startOfMonth(todayISO()), endDate: daysFromToday(200) }),
    );
    must(createInvoiceFromTrips(w.client.id, [deliver(w, {}, { freight: omr(300) }).id]));
    must(createContractInvoice(contract.id, monthKey(todayISO())));
    must(addFuelLog({ vehicleId: w.truck.id, litres: 200, cost: omr(52.5), odometerKm: 100_900 }));
    // Another sector's revenue must not leak in.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    postLedger({ sector: 'restaurant', category: 'FOOD_SALES', amount: omr(9999) });
    warn.mockRestore();

    const fy = currentFiscalYear();
    const rows = fuelVsRevenueByMonth(ledger(), fy);
    expect(rows).toHaveLength(12);
    expect(rows.map((r) => r.month)).toEqual(Array.from({ length: 12 }, (_, i) => `${fy}-${String(i + 1).padStart(2, '0')}`));
    const month = monthKey(todayISO());
    const current = rows.find((r) => r.month === month)!;
    expect(current).toEqual({ month, freight: 300_000, contract: 2_000_000, revenue: 2_300_000, fuel: 50_000, fuelPct: (50_000 / 2_300_000) * 100 });
    for (const row of rows.filter((r) => r.month !== month)) expect(row).toMatchObject({ revenue: 0, fuel: 0, fuelPct: null });

    // Same figures as the core ledger report for the month.
    const core = totalsByCategory(ledger(), { sector: 'logistics', from: startOfMonth(todayISO()), to: endOfMonth(todayISO()) });
    const amount = (code: string) => core.find((c) => c.code === code)?.amount ?? 0;
    expect([amount(LEDGER.FREIGHT), amount(LEDGER.CONTRACT), amount(LEDGER.FUEL)]).toEqual([current.freight, current.contract, current.fuel]);
    expect(fuelVsRevenueByMonth(ledger(), fy - 1).every((r) => r.revenue === 0 && r.fuel === 0)).toBe(true);
  });

  it('summarises the command dashboard', () => {
    const w = world();
    const second = { client: w.client, truck: makeTruck({ documents: [{ type: 'mulkiya', number: 'M', issueDate: daysFromToday(-370), expiryDate: daysFromToday(-2) }] }), driver: makeDriver({ licenseExpiry: daysFromToday(10) }) };
    const delivered = deliver(w, {}, { freight: omr(200) });
    must(createInvoiceFromTrips(w.client.id, [delivered.id]));
    deliver(w, {}, { freight: omr(80) }); // delivered, not invoiced
    must(addFuelLog({ vehicleId: w.truck.id, litres: 100, cost: omr(26.25), odometerKm: 100_500 }));
    const late = book(w.client.id, { pickupAt: minutesFromNow(-200), promisedDeliveryAt: minutesFromNow(-30) });
    must(assignTrip(late.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(late.id));
    must(advanceTrip(late.id, 'in_transit'));
    book(w.client.id);
    must(addMaintenanceJob({ vehicleId: second.truck.id, type: 'repair', description_en: 'Starter motor' }));

    const kpis = dashboardKpis(getLogistics(), ledger());
    expect(kpis).toMatchObject({
      today: todayISO(),
      month: monthKey(todayISO()),
      activeTrips: 1,
      booked: 1,
      dispatched: 0,
      inTransit: 1,
      atCheckpoint: 0,
      pendingWaybills: 2,
      delayedTrips: 1,
      // The second truck is in the workshop: still in service, and counted as such.
      fleet: { onTrip: 1, inService: 2, inWorkshop: 1, totalTrucks: 2, pct: 50 },
      onTime: { delivered: 2, onTime: 2, late: 0, ratePct: 100 },
      documents: { expired: 1, critical: 0, warning: 1 },
      documentsToRenew: 2,
      serviceDue: 0,
      efficiencyAlerts: 0,
      openJobs: 1,
      revenueMtd: 200_000,
      freightRevenueMtd: 200_000,
      contractRevenueMtd: 0,
      fuelSpendMtd: 25_000,
      fuelPctOfRevenue: 12.5,
      uninvoicedTrips: 1,
      uninvoicedAmount: 80_000,
      receivables: 210_000,
      overdueReceivables: 0,
    });
  });
});

describe('useLogisticsQuery', () => {
  it('memoises selector results and follows store changes', () => {
    const w = world();
    let runs = 0;
    const { result, rerender } = renderHook(() =>
      useLogisticsQuery((data) => {
        runs += 1;
        return pendingWaybills(data).map((t) => t.waybillNo);
      }),
    );
    expect(result.current).toEqual([]);
    const first = result.current;
    rerender();
    expect(result.current).toBe(first); // same array instance → no render loop
    expect(runs).toBe(1);

    let waybillNo = '';
    act(() => {
      waybillNo = book(w.client.id).waybillNo;
    });
    expect(result.current).toEqual([waybillNo]);
    expect(runs).toBe(2);
  });
});
