/** Selectors added during the data-layer review so that screens need no business logic of their own. */
import { beforeEach, describe, expect, it } from 'vitest';
import { daysFromToday, todayISO } from '@/core/date';
import { useLedger } from '@/core/ledger';
import { omr } from '@/core/money';
import {
  addFuelLog,
  addMaintenanceJob,
  advanceTrip,
  assignmentCandidates,
  assignmentIssues,
  assignTrip,
  cancelTrip,
  completeMaintenanceJob,
  complianceDocuments,
  createInvoiceFromTrips,
  createMarginContext,
  dashboardKpis,
  dispatchTrip,
  documentSequences,
  driverLicenceValid,
  driverStats,
  estimateTripMargin,
  fleetCostSummary,
  fuelEfficiency,
  fuelLinkableTrips,
  getLogistics,
  INVOICE_DISPLAY_TONE,
  invoiceDisplayStatus,
  invoiceStatusOn,
  lastDays,
  publicTrackingView,
  recordPayment,
  recordPod,
  soonestExpiryByOwner,
  tripAction,
  tripMargin,
  tripNextActions,
  uninvoicedByClient,
  vehicleCostSummary,
  vehicleDocumentsValid,
  voidInvoice,
  type TripAction,
} from '..';
import { book, deliver, makeClient, makeDriver, makeTractor, makeTrailer, makeTruck, must, resetAll, tripById, vehicleById, world } from './helpers';

beforeEach(resetAll);

describe('tripNextActions', () => {
  it('offers exactly the legal next steps at each stage, the primary one first', () => {
    const w = world();
    const trip = book(w.client.id);
    expect(tripNextActions(trip)).toEqual(['assign', 'cancel']);
    const assigned = must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    expect(tripNextActions(assigned)).toEqual(['dispatch', 'assign', 'unassign', 'cancel']);
    expect(tripNextActions(must(dispatchTrip(trip.id)))).toEqual(['depart', 'cancel']);
    expect(tripNextActions(must(advanceTrip(trip.id, 'in_transit')))).toEqual(['deliver', 'checkpoint', 'cancel']);
    expect(tripNextActions(must(advanceTrip(trip.id, 'at_checkpoint')))).toEqual(['depart', 'deliver', 'cancel']);
    expect(tripNextActions(must(recordPod(trip.id, { receiverName: 'Receiver' })))).toEqual([]);
    expect(tripNextActions(must(cancelTrip(book(w.client.id).id, 'Called off')))).toEqual([]);
  });

  it('has a bilingual label for every action', () => {
    const actions: TripAction[] = ['assign', 'unassign', 'dispatch', 'depart', 'checkpoint', 'deliver', 'cancel'];
    expect(Object.keys(tripAction).sort()).toEqual([...actions].sort());
    for (const action of actions) {
      expect(tripAction[action].en).toMatch(/^[A-Z]/);
      expect(tripAction[action].ar).toMatch(/[؀-ۿ]/);
    }
  });
});

describe('assignmentCandidates', () => {
  it('lists every truck, trailer and driver with the issues that concern it alone, usable ones first', () => {
    const client = makeClient();
    const good = makeTruck(); // 10 t, valid papers
    const small = makeTruck({ capacityTons: 5 });
    const expired = makeTruck({
      documents: [
        { type: 'mulkiya', number: 'MK', issueDate: daysFromToday(-400), expiryDate: daysFromToday(-3) },
        { type: 'insurance', number: 'INS', issueDate: daysFromToday(-100), expiryDate: daysFromToday(200) },
      ],
    });
    const tractor = makeTractor();
    const flatbed = makeTrailer(); // 32 t
    const lightTrailer = makeTrailer({ capacityTons: 6 });
    const driver = makeDriver();
    const lapsed = makeDriver({ licenseExpiry: daysFromToday(-1) });
    const busyTruck = makeTruck();
    const busyDriver = makeDriver();
    const onRoad = book(client.id);
    must(assignTrip(onRoad.id, { truckId: busyTruck.id, driverId: busyDriver.id }));
    must(dispatchTrip(onRoad.id));

    const trip = book(client.id); // 8 t, Muscat → Sur (no gated stop)
    const candidates = assignmentCandidates(getLogistics(), trip);
    const codes = (id: string, list: { record: { id: string }; issues: { code: string }[] }[]) => list.find((c) => c.record.id === id)!.issues.map((i) => i.code);

    expect(candidates.trucks).toHaveLength(5);
    expect(codes(good.id, candidates.trucks)).toEqual([]);
    expect(codes(tractor.id, candidates.trucks)).toEqual([]); // "needs a trailer" is not held against a tractor head here
    expect(codes(small.id, candidates.trucks)).toEqual(['overweight']);
    expect(codes(expired.id, candidates.trucks)).toEqual(['mulkiya_expired']);
    expect(codes(busyTruck.id, candidates.trucks)).toEqual(['truck_unavailable']);
    // Usable candidates first, then by fleet number.
    expect(candidates.trucks.map((c) => c.blocked)).toEqual([false, false, true, true, true]);
    expect(candidates.trucks.slice(0, 2).map((c) => c.record.id)).toEqual([good.id, tractor.id]);

    expect(codes(flatbed.id, candidates.trailers)).toEqual([]);
    expect(codes(lightTrailer.id, candidates.trailers)).toEqual(['overweight']);
    expect(candidates.trailers.find((c) => c.record.id === lightTrailer.id)!.issues[0]).toMatchObject({ subject: 'trailer', overridable: false, detail: { capacityTons: 6, weightTons: 8 } });

    expect(codes(driver.id, candidates.drivers)).toEqual([]);
    expect(codes(lapsed.id, candidates.drivers)).toEqual(['license_expired']);
    expect(codes(busyDriver.id, candidates.drivers)).toEqual(['driver_busy']);
    expect(candidates.drivers[0].record.id).toBe(driver.id);

    // A port destination adds the overridable gate-pass issue without blocking the truck …
    const port = assignmentCandidates(getLogistics(), { originId: 'muscat', destinationId: 'sohar', cargo: trip.cargo });
    const goodAtPort = port.trucks.find((c) => c.record.id === good.id)!;
    expect(goodAtPort.issues.map((i) => i.code)).toEqual(['gate_pass_missing']);
    expect(goodAtPort.blocked).toBe(false);
    // … and what a candidate shows is what the full check says about the final selection.
    expect(assignmentIssues(getLogistics(), trip, { truckId: good.id, trailerId: null, driverId: driver.id })).toEqual([]);
    expect(assignmentIssues(getLogistics(), trip, { truckId: small.id, trailerId: null, driverId: lapsed.id }).map((i) => i.code)).toEqual(['overweight', 'license_expired']);
  });
});

describe('driverStats and uninvoicedByClient', () => {
  it('counts deliveries, on-time share and distance per driver for the period', () => {
    const w = world();
    const idle = makeDriver();
    deliver(w);
    deliver(w);
    // Late: promised an hour ago.
    const late = book(w.client.id, { pickupAt: new Date(Date.now() - 5 * 3_600_000).toISOString(), promisedDeliveryAt: new Date(Date.now() - 3_600_000).toISOString() });
    must(assignTrip(late.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(late.id));
    must(advanceTrip(late.id, 'in_transit'));
    must(recordPod(late.id, { receiverName: 'Receiver' }));

    const stats = driverStats(getLogistics(), lastDays(30));
    expect(stats.get(w.driver.id)).toMatchObject({ trips: 3, onTime: 2, late: 1, distanceKm: 645 });
    expect(stats.get(w.driver.id)!.onTimePct).toBeCloseTo(66.667, 2);
    expect(stats.get(w.driver.id)!.lastDeliveredAt).toBe(tripById(late.id).deliveredAt);
    expect(stats.get(idle.id)).toEqual({ driverId: idle.id, trips: 0, onTime: 0, late: 0, onTimePct: null, distanceKm: 0, lastDeliveredAt: null });
    // Outside the period nothing counts.
    expect(driverStats(getLogistics(), { from: daysFromToday(-60), to: daysFromToday(-30) }).get(w.driver.id)!.trips).toBe(0);
  });

  it('groups the waybills waiting for an invoice by client, largest amount first', () => {
    const a = world();
    const b = { ...world(), client: makeClient() };
    const a1 = deliver(a, {}, { freight: omr(40) });
    const b1 = deliver(b, {}, { freight: omr(70) });
    const b2 = deliver(b, {}, { freight: omr(15.5) });
    deliver(a, {}, { freight: 0 }); // nothing to bill
    book(a.client.id); // not delivered

    const rows = uninvoicedByClient(getLogistics());
    expect(rows.map((row) => [row.clientId, row.amount, row.trips.map((t) => t.id)])).toEqual([
      [b.client.id, 85_500, [b1.id, b2.id]],
      [a.client.id, 40_000, [a1.id]],
    ]);
    expect(rows[0]).toMatchObject({ code: b.client.code, name_en: b.client.name_en, name_ar: b.client.name_ar });
    must(createInvoiceFromTrips(b.client.id, [b1.id, b2.id]));
    expect(uninvoicedByClient(getLogistics()).map((row) => row.clientId)).toEqual([a.client.id]);
  });
});

describe('compliance helpers', () => {
  it('flags the documents that stop a dispatch and finds the most urgent one per holder', () => {
    const today = todayISO();
    const truck = makeTruck({
      documents: [
        { type: 'mulkiya', number: 'MK', issueDate: daysFromToday(-365), expiryDate: daysFromToday(40) },
        { type: 'insurance', number: 'INS', issueDate: daysFromToday(-370), expiryDate: daysFromToday(-5) },
        { type: 'fitness_certificate', number: 'FT', issueDate: daysFromToday(-370), expiryDate: daysFromToday(-9) },
      ],
    });
    const trailer = makeTrailer({
      documents: [
        { type: 'mulkiya', number: 'MKT', issueDate: daysFromToday(-365), expiryDate: daysFromToday(3) },
        { type: 'insurance', number: 'INST', issueDate: daysFromToday(-365), expiryDate: daysFromToday(-2) },
      ],
    });
    const bare = makeTruck({ documents: [] });
    const driver = makeDriver({ licenseExpiry: daysFromToday(-1), idCardExpiry: daysFromToday(-30), portPassExpiry: daysFromToday(100) });
    const fine = makeDriver({ licenseExpiry: today });

    const items = complianceDocuments(getLogistics(), today);
    const item = (ownerId: string, docType: string) => items.find((i) => i.ownerId === ownerId && i.docType === docType)!;
    expect(item(truck.id, 'insurance')).toMatchObject({ issueDate: daysFromToday(-370), blocksDispatch: true, expiryStatus: 'expired' });
    expect(item(truck.id, 'fitness_certificate').blocksDispatch).toBe(false); // expired, but dispatch does not check it
    expect(item(truck.id, 'mulkiya').blocksDispatch).toBe(false); // still valid
    expect(item(trailer.id, 'insurance').blocksDispatch).toBe(false); // a trailer runs on the tractor's cover
    expect(item(driver.id, 'driving_license')).toMatchObject({ issueDate: null, blocksDispatch: true });
    expect(item(driver.id, 'id_card').blocksDispatch).toBe(false);
    expect(item(fine.id, 'driving_license')).toMatchObject({ blocksDispatch: false, expiryStatus: 'critical', daysLeft: 0 }); // valid through the expiry date

    const soonest = soonestExpiryByOwner(getLogistics(), today);
    expect(soonest.get(truck.id)!.docType).toBe('fitness_certificate');
    expect(soonest.get(trailer.id)!.docType).toBe('insurance');
    expect(soonest.get(driver.id)!.docType).toBe('id_card');
    expect(soonest.has(bare.id)).toBe(false);

    expect(vehicleDocumentsValid(vehicleById(truck.id), today)).toBe(false); // insurance lapsed
    expect(vehicleDocumentsValid(vehicleById(trailer.id), today)).toBe(true); // Mulkiya valid; trailer insurance is not required
    expect(vehicleDocumentsValid(vehicleById(bare.id), today)).toBe(false); // missing counts as expired
    expect(vehicleDocumentsValid(vehicleById(trailer.id), daysFromToday(4))).toBe(false);
    expect(driverLicenceValid(driver, today)).toBe(false);
    expect(driverLicenceValid(fine, today)).toBe(true);

    // The helpers agree with what dispatch enforces.
    const client = makeClient();
    const trip = book(client.id);
    const codes = assignmentIssues(getLogistics(), trip, { truckId: truck.id, trailerId: null, driverId: driver.id }, today).map((i) => i.code);
    expect(codes).toEqual(['insurance_expired', 'license_expired']);
  });
});

describe('fuelLinkableTrips', () => {
  it('offers exactly the trips addFuelLog accepts for the truck', () => {
    const w = world();
    const other = makeTruck();
    const delivered = deliver(w);
    const cancelled = must(cancelTrip(book(w.client.id).id, 'Called off'));
    const booked = book(w.client.id);
    must(assignTrip(booked.id, { truckId: w.truck.id, driverId: w.driver.id }));
    const elsewhere = book(w.client.id);
    must(assignTrip(elsewhere.id, { truckId: other.id, driverId: makeDriver().id }));
    must(dispatchTrip(elsewhere.id));

    expect(fuelLinkableTrips(getLogistics(), w.truck.id).map((t) => t.id)).toEqual([delivered.id]);
    expect(fuelLinkableTrips(getLogistics(), other.id).map((t) => t.id)).toEqual([elsewhere.id]);
    let odometer = 100_300;
    for (const trip of [delivered, cancelled, booked, elsewhere]) {
      const offered = fuelLinkableTrips(getLogistics(), w.truck.id).some((t) => t.id === trip.id);
      const result = addFuelLog({ vehicleId: w.truck.id, litres: 20, cost: 5_200, odometerKm: (odometer += 100), tripId: trip.id });
      expect(result.ok, trip.waybillNo).toBe(offered);
    }
  });
});

describe('fuel price and fleet running costs', () => {
  it('reports the pump price per litre of each fill', () => {
    const truck = makeTruck();
    must(addFuelLog({ vehicleId: truck.id, litres: 121, cost: 31_218, odometerKm: 100_400 })); // 258 baisa a litre
    must(addFuelLog({ vehicleId: truck.id, litres: 99.7, cost: 26_222, odometerKm: 100_700 })); // 26222 ÷ 99.7 = 263.009 → 263
    expect(fuelEfficiency(getLogistics(), truck.id).fills.map((fill) => fill.pricePerLitre)).toEqual([258, 263]);
  });

  it('summarises fuel, maintenance and cost per km for every vehicle with fleet totals', () => {
    const a = makeTruck();
    const b = makeTruck();
    const trailer = makeTrailer();
    // Truck A: 26.250 gross → 25.000 net of fuel over 500 km of readings, and a 10.000 repair.
    must(addFuelLog({ vehicleId: a.id, litres: 50, cost: 13_125, odometerKm: 100_100 }));
    must(addFuelLog({ vehicleId: a.id, litres: 50, cost: 13_125, odometerKm: 100_600 }));
    must(completeMaintenanceJob(must(addMaintenanceJob({ vehicleId: a.id, type: 'repair', description_en: 'Brakes', labourCost: 4_000, partsCost: 6_000 })).id));
    // Truck B: nothing. Trailer: 6.000 of tyres.
    must(completeMaintenanceJob(must(addMaintenanceJob({ vehicleId: trailer.id, type: 'tires', description_en: 'Tyres', partsCost: 6_000 })).id));

    const period = lastDays(30);
    const summary = fleetCostSummary(getLogistics(), period);
    expect(summary.rows.map((row) => row.vehicleId)).toEqual([a.id, trailer.id, b.id]); // highest running cost first
    expect(summary.rows[0]).toEqual(vehicleCostSummary(getLogistics(), a.id, period));
    expect(summary.rows[0]).toMatchObject({ fuelCost: 25_000, fuelLitres: 100, maintenanceCost: 10_000, runningCost: 35_000 });
    // Readings in the period run from the first fill at 100,100 km to the live odometer at 100,600: 500 km.
    expect(summary.rows[0].km).toBe(500);
    expect(summary.rows[0].costPerKm).toBe(70); // 35.000 ÷ 500 km
    // Fleet: 41.000 over the 500 truck km (the trailer's km are not counted twice) = 82 baisa per km.
    expect(summary.totals).toEqual({ fuelCost: 25_000, fuelLitres: 100, maintenanceCost: 16_000, runningCost: 41_000, km: 500, costPerKm: 82 });
  });
});

describe('estimateTripMargin', () => {
  it('prices a hypothetical shipment exactly as tripMargin prices the real one', () => {
    const w = world(); // driver: 4.000 + 0.016 per km
    // History: two full fills 400 km apart (125 L) → 3.2 km/L; net 26.250 → 25.000 each → 200 baisa a litre net.
    must(addFuelLog({ vehicleId: w.truck.id, litres: 125, cost: 26_250, odometerKm: 100_100 }));
    must(addFuelLog({ vehicleId: w.truck.id, litres: 125, cost: 26_250, odometerKm: 100_500 }));
    // Maintenance: 52.000 over the 500 km covered so far (job opened at 100,000) → 104 baisa per km.
    must(completeMaintenanceJob(must(addMaintenanceJob({ vehicleId: w.truck.id, type: 'repair', description_en: 'Clutch', labourCost: 12_000, partsCost: 40_000, odometerKm: 100_000 })).id));

    const estimate = estimateTripMargin(getLogistics(), {
      originId: 'muscat',
      destinationId: 'sohar',
      truckId: w.truck.id,
      driverId: w.driver.id,
      freightCharge: omr(120),
    })!;
    // 215 km: fuel 215 ÷ 3.2 × 200 = 13437.5 → 13.438 (67.2 L); allowance 4.000 + 3.440; Sohar gate 5.000; maintenance 215 × 104 = 22.360.
    expect(estimate).toEqual({
      distanceKm: 215,
      revenue: 120_000,
      fuel: 13_438,
      fuelLitres: 67.2,
      kmPerLitre: 3.2,
      costPerLitre: 200,
      fuelBasis: 'truck',
      driverAllowance: 7_440,
      gateFees: 5_000,
      maintenanceAllocation: 22_360,
      maintenancePerKm: 104,
      otherCosts: 0,
      totalCost: 48_238,
      margin: 71_762,
      marginPct: (71_762 / 120_000) * 100,
      breakEvenFreight: 48_238,
    });

    // Book that very shipment: the real trip's margin is the estimate.
    const trip = book(w.client.id, { originId: 'muscat', destinationId: 'sohar', freightCharge: omr(120) });
    const assigned = must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    expect(tripMargin(assigned, getLogistics())).toMatchObject({
      revenue: estimate.revenue,
      fuel: estimate.fuel,
      driverAllowance: estimate.driverAllowance,
      gateFees: estimate.gateFees,
      maintenanceAllocation: estimate.maintenanceAllocation,
      totalCost: estimate.totalCost,
      margin: estimate.margin,
    });
  });

  it('falls back to fleet averages, accepts overrides and refuses an unknown route', () => {
    const w = world();
    const other = makeTruck();
    must(addFuelLog({ vehicleId: w.truck.id, litres: 100, cost: 26_250, odometerKm: 100_100 }));
    must(addFuelLog({ vehicleId: w.truck.id, litres: 100, cost: 26_250, odometerKm: 100_500 })); // 4 km/L, 250 net a litre
    const context = createMarginContext(getLogistics());

    // A truck with no fuel history uses the fleet figures; no driver → no allowance; explicit costs win over the defaults.
    const estimate = estimateTripMargin(getLogistics(), { originId: 'muscat', destinationId: 'sohar', truckId: other.id, freightCharge: 50_000, gateFees: 1_250, otherCosts: 750, distanceKm: 200 }, context)!;
    expect(estimate).toMatchObject({ distanceKm: 200, fuelBasis: 'fleet', kmPerLitre: 4, fuel: 12_500, driverAllowance: 0, gateFees: 1_250, otherCosts: 750, maintenanceAllocation: 0, totalCost: 14_500, margin: 35_500, breakEvenFreight: 14_500 });
    // No freight yet: the calculator still shows the cost and the break-even charge.
    expect(estimateTripMargin(getLogistics(), { originId: 'muscat', destinationId: 'sur' })).toMatchObject({ revenue: 0, marginPct: null, gateFees: 0 });
    // Garbage amounts are treated as "not entered"; an unknown node without a distance gives no estimate.
    expect(estimateTripMargin(getLogistics(), { originId: 'muscat', destinationId: 'sur', freightCharge: Number.NaN, gateFees: -5 })).toMatchObject({ revenue: 0, gateFees: 0 });
    expect(estimateTripMargin(getLogistics(), { originId: 'muscat', destinationId: 'atlantis' })).toBeNull();
    expect(estimateTripMargin(getLogistics(), { originId: 'muscat', destinationId: 'atlantis', distanceKm: 300 })!.distanceKm).toBe(300);
  });
});

describe('invoice badge status, VAT tile and the public tracking view', () => {
  it('shows an invoice as overdue only while money is owed after the due date', () => {
    const w = world();
    const invoice = must(createInvoiceFromTrips(w.client.id, [deliver(w).id])); // 30-day terms
    const current = () => getLogistics().invoices[0];
    expect(invoiceStatusOn(current(), todayISO())).toBe('unpaid');
    expect(invoiceStatusOn(current(), daysFromToday(30))).toBe('unpaid'); // due date itself
    expect(invoiceStatusOn(current(), daysFromToday(31))).toBe('overdue');
    must(recordPayment(invoice.id, { amount: 5_000, method: 'cash' }));
    expect(invoiceStatusOn(current(), todayISO())).toBe('partially_paid');
    expect(invoiceStatusOn(current(), daysFromToday(31))).toBe('overdue');
    must(recordPayment(invoice.id, { amount: 100_000, method: 'cash' }));
    expect(invoiceStatusOn(current(), daysFromToday(31))).toBe('paid');

    const second = must(createInvoiceFromTrips(w.client.id, [deliver(w).id]));
    must(voidInvoice(second.id, 'Raised in error'));
    expect(invoiceStatusOn(getLogistics().invoices[1], daysFromToday(90))).toBe('void');
    for (const status of ['unpaid', 'partially_paid', 'paid', 'void', 'overdue'] as const) {
      expect(invoiceDisplayStatus[status].ar).toMatch(/[؀-ۿ]/);
      expect(INVOICE_DISPLAY_TONE[status]).toBeTruthy();
    }
    expect(INVOICE_DISPLAY_TONE.overdue).toBe('bad');
  });

  it('reports the output VAT of the month on the dashboard', () => {
    const w = world();
    must(createInvoiceFromTrips(w.client.id, [deliver(w, {}, { freight: 123_455 }).id])); // VAT 6172.75 → 6.173
    const voided = must(createInvoiceFromTrips(w.client.id, [deliver(w).id]));
    must(voidInvoice(voided.id, 'Raised in error'));
    must(addFuelLog({ vehicleId: w.truck.id, litres: 100, cost: 26_250, odometerKm: 101_000 })); // input VAT is not output VAT
    const kpis = dashboardKpis(getLogistics(), useLedger.getState().entries);
    expect(kpis).toMatchObject({ freightRevenueMtd: 123_455, outputVatMtd: 6_173, fuelSpendMtd: 25_000 });
  });

  it('tells the consignee who signed for the goods, and nothing else about the receiver', () => {
    const w = world();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    must(advanceTrip(trip.id, 'in_transit'));
    expect(publicTrackingView(tripById(trip.id)).receivedBy).toBeNull();
    must(
      recordPod(trip.id, {
        receiverName: { ar: 'خلفان الراشدي', en: 'Khalfan Al Rashdi' },
        receiverId: '12345678',
        receiverPhone: '+968 9123 4567',
        signature: 'data:image/png;base64,SIGNATURE',
        remarks: 'Left at gate 2',
      }),
    );
    const view = publicTrackingView(tripById(trip.id));
    expect(view).toMatchObject({ status: 'delivered', progressPct: 100, receivedBy: { name_ar: 'خلفان الراشدي', name_en: 'Khalfan Al Rashdi' } });
    const json = JSON.stringify(view);
    for (const secret of ['12345678', '9123 4567', 'SIGNATURE', 'gate 2']) expect(json).not.toContain(secret);
  });
});

describe('documentSequences', () => {
  it('finds the highest number per prefix and year across every kind of document', () => {
    const w = world();
    const invoice = must(createInvoiceFromTrips(w.client.id, [deliver(w).id, deliver(w).id]));
    must(recordPayment(invoice.id, { amount: 1_000, method: 'cash' }));
    must(recordPayment(invoice.id, { amount: 1_000, method: 'cash' }));
    must(addFuelLog({ vehicleId: w.truck.id, litres: 10, cost: 2_600, odometerKm: 100_900 }));
    const year = Number(todayISO().slice(0, 4));
    expect(documentSequences(getLogistics())).toEqual([
      { prefix: 'FINV', year, seq: 1 },
      { prefix: 'FL', year, seq: 1 },
      { prefix: 'RCPT', year, seq: 2 },
      { prefix: 'WB', year, seq: 2 },
    ]);
    // Numbers of other years are tracked separately; anything that is not a document number is ignored.
    const data = getLogistics();
    const patched = { ...data, trips: [...data.trips, { ...data.trips[0], waybillNo: 'WB-2019-00777' }, { ...data.trips[0], waybillNo: 'draft' }] };
    expect(documentSequences(patched)).toContainEqual({ prefix: 'WB', year: 2019, seq: 777 });
    expect(documentSequences(patched).filter((s) => s.prefix === 'WB')).toHaveLength(2);
  });
});
