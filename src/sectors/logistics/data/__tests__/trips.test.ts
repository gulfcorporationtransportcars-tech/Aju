import { beforeEach, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@/core/audit';
import { daysFromToday, minutesFromNow, todayISO, toOmanDate } from '@/core/date';
import { profitAndLoss } from '@/core/ledger';
import { omr } from '@/core/money';
import { peekDocNumber } from '@/core/numbering';
import {
  activeTrips,
  addMaintenanceJob,
  advanceTrip,
  assignmentIssues,
  assignTrip,
  cancelTrip,
  createTrip,
  dispatchReadiness,
  dispatchTrip,
  getLogistics,
  LEDGER,
  recordPod,
  renewDocument,
  renewDriverLicense,
  renewDriverPortPass,
  setDriverStatus,
  trackingPath,
  unassignTrip,
  updateTrip,
  updateTripCosts,
  validateLogisticsData,
} from '..';
import {
  auditCount,
  book,
  deliver,
  driverById,
  ledger,
  ledgerByRef,
  makeClient,
  makeDriver,
  makeTractor,
  makeTrailer,
  makeTruck,
  must,
  resetAll,
  signIn,
  signOut,
  tripById,
  validDocs,
  vehicleById,
  world,
} from './helpers';

beforeEach(resetAll);

describe('createTrip', () => {
  it('books a trip with a waybill number, a tracking code and route defaults', () => {
    const client = makeClient();
    const expectedNumber = peekDocNumber('WB');
    const trip = book(client.id, { originId: 'muscat', destinationId: 'sohar' });
    expect(trip.waybillNo).toBe(expectedNumber);
    expect(trip.waybillNo).toMatch(/^WB-\d{4}-\d{5}$/);
    expect(trip.trackingCode).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
    expect(trackingPath(trip)).toBe(`/track/${trip.trackingCode}`);
    expect(trip.status).toBe('booked');
    expect(trip.statusHistory.map((e) => e.status)).toEqual(['booked']);
    expect(trip.distanceKm).toBe(215); // Muscat → Khazaen → Sohar from the route table
    expect(trip.costs).toEqual({ driverAllowance: 0, gateFees: omr(5), otherCosts: 0 }); // Sohar Port gate fee
    expect(trip.freightCharge).toBe(omr(100));
    expect(trip.truckId).toBeNull();
    expect(trip.createdBy).toBe('LG-1001');
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('issues consecutive waybill numbers and distinct tracking codes', () => {
    const client = makeClient();
    const trips = Array.from({ length: 25 }, () => book(client.id));
    const numbers = trips.map((t) => Number(t.waybillNo.slice(-5)));
    expect(numbers).toEqual(Array.from({ length: 25 }, (_, i) => numbers[0] + i));
    expect(new Set(trips.map((t) => t.trackingCode)).size).toBe(25);
  });

  it('accepts an explicit distance and mirrors a name typed in one language', () => {
    const client = makeClient();
    const trip = book(client.id, { distanceKm: 250.4, consignee: { name_ar: 'مؤسسة البحر' } });
    expect(trip.distanceKm).toBe(250.4);
    expect(trip.consignee.name_ar).toBe('مؤسسة البحر');
    expect(trip.consignee.name_en).toBe('مؤسسة البحر');
  });

  it('refuses incomplete or inconsistent bookings', () => {
    const client = makeClient();
    const base = {
      clientId: client.id,
      shipper: { name_en: 'S' },
      consignee: { name_en: 'C' },
      originId: 'muscat',
      destinationId: 'sur',
      cargo: { description_en: 'Goods', type: 'general' as const, weightTons: 5 },
      pickupAt: minutesFromNow(60),
      promisedDeliveryAt: minutesFromNow(600),
      freightCharge: omr(80),
    };
    expect(createTrip({ ...base, clientId: 'nope' })).toEqual({ ok: false, error: 'client_not_found' });
    expect(createTrip({ ...base, shipper: { name_en: '  ' } })).toEqual({ ok: false, error: 'shipper_required' });
    expect(createTrip({ ...base, consignee: {} })).toEqual({ ok: false, error: 'consignee_required' });
    expect(createTrip({ ...base, destinationId: 'muscat' })).toEqual({ ok: false, error: 'invalid_route' });
    expect(createTrip({ ...base, destinationId: 'mars' })).toEqual({ ok: false, error: 'invalid_route' });
    expect(createTrip({ ...base, distanceKm: 0 })).toEqual({ ok: false, error: 'invalid_route' });
    expect(createTrip({ ...base, cargo: { ...base.cargo, description_en: '' } })).toEqual({ ok: false, error: 'cargo_required' });
    expect(createTrip({ ...base, cargo: { ...base.cargo, weightTons: 0 } })).toEqual({ ok: false, error: 'invalid_weight' });
    expect(createTrip({ ...base, cargo: { ...base.cargo, weightTons: Number.NaN } })).toEqual({ ok: false, error: 'invalid_weight' });
    expect(createTrip({ ...base, cargo: { ...base.cargo, packages: 1.5 } })).toEqual({ ok: false, error: 'invalid_cargo' });
    expect(createTrip({ ...base, promisedDeliveryAt: minutesFromNow(30) })).toEqual({ ok: false, error: 'invalid_schedule' });
    expect(createTrip({ ...base, pickupAt: 'tomorrow' })).toEqual({ ok: false, error: 'invalid_schedule' });
    expect(createTrip({ ...base, freightCharge: 80.5 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(createTrip({ ...base, freightCharge: -1 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(createTrip({ ...base, gateFees: 0.1 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(getLogistics().trips).toHaveLength(0);
  });
});

describe('assignment', () => {
  it('assigns truck and driver and applies the driver allowance rule', () => {
    const w = world();
    const trip = book(w.client.id);
    const assigned = must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    // 4.000 per trip + 0.016 per km × 215 km = 7.440
    expect(assigned.costs.driverAllowance).toBe(omr(4) + 16 * 215);
    expect(assigned.costs.driverAllowance).toBe(7440);
    expect(must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id, driverAllowance: omr(9) })).costs.driverAllowance).toBe(omr(9));
    const cleared = must(unassignTrip(trip.id));
    expect([cleared.truckId, cleared.driverId, cleared.costs.driverAllowance]).toEqual([null, null, 0]);
  });

  it('checks the vehicle combination', () => {
    const w = world();
    const tractor = makeTractor();
    const trailer = makeTrailer();
    const trip = book(w.client.id);
    expect(assignTrip(trip.id, { truckId: trailer.id, driverId: w.driver.id })).toEqual({ ok: false, error: 'truck_not_found' });
    expect(assignTrip(trip.id, { truckId: tractor.id, driverId: w.driver.id })).toEqual({ ok: false, error: 'trailer_required' });
    expect(assignTrip(trip.id, { truckId: tractor.id, trailerId: w.truck.id, driverId: w.driver.id })).toEqual({ ok: false, error: 'trailer_not_found' });
    expect(assignTrip(trip.id, { truckId: w.truck.id, trailerId: trailer.id, driverId: w.driver.id })).toEqual({ ok: false, error: 'trailer_not_supported' });
    expect(assignTrip(trip.id, { truckId: w.truck.id, driverId: 'ghost' })).toEqual({ ok: false, error: 'driver_not_found' });
    expect(assignTrip('ghost', { truckId: w.truck.id, driverId: w.driver.id })).toEqual({ ok: false, error: 'trip_not_found' });
    expect(must(assignTrip(trip.id, { truckId: tractor.id, trailerId: trailer.id, driverId: w.driver.id })).trailerId).toBe(trailer.id);
  });
});

describe('dispatchTrip refusals', () => {
  it('needs a truck and a driver', () => {
    const w = world();
    const trip = book(w.client.id);
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'truck_required' });
    expect(dispatchReadiness(getLogistics(), tripById(trip.id)).blocking.map((i) => i.code)).toEqual(['truck_required', 'driver_required']);
  });

  it('refuses a truck whose Mulkiya is expired, then dispatches once it is renewed', () => {
    const w = world();
    const expired = makeTruck({
      documents: [
        { type: 'mulkiya', number: 'MK-OLD', issueDate: daysFromToday(-366), expiryDate: daysFromToday(-1) },
        { type: 'insurance', number: 'INS', issueDate: daysFromToday(-10), expiryDate: daysFromToday(355) },
      ],
    });
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: expired.id, driverId: w.driver.id }));
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'mulkiya_expired' });
    expect(dispatchTrip(trip.id, { override: true })).toEqual({ ok: false, error: 'mulkiya_expired' }); // not overridable, even by the manager
    expect(tripById(trip.id).status).toBe('booked');
    expect(vehicleById(expired.id).status).toBe('available');

    const mulkiya = expired.documents.find((d) => d.type === 'mulkiya')!;
    must(renewDocument(expired.id, mulkiya.id, { issueDate: todayISO(), expiryDate: daysFromToday(365) }));
    expect(must(dispatchTrip(trip.id)).status).toBe('dispatched');
  });

  it('treats a document that expires today as still valid', () => {
    const w = world();
    const truck = makeTruck({
      documents: [
        { type: 'mulkiya', number: 'MK', issueDate: daysFromToday(-365), expiryDate: todayISO() },
        { type: 'insurance', number: 'INS', issueDate: daysFromToday(-365), expiryDate: todayISO() },
      ],
    });
    const driver = makeDriver({ licenseExpiry: todayISO() });
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: truck.id, driverId: driver.id }));
    expect(dispatchTrip(trip.id).ok).toBe(true);
  });

  it('refuses expired or missing insurance', () => {
    const w = world();
    const uninsured = makeTruck({ documents: [validDocs()[0]] });
    const lapsed = makeTruck({
      documents: [validDocs()[0], { type: 'insurance', number: 'INS', issueDate: daysFromToday(-400), expiryDate: daysFromToday(-35) }],
    });
    for (const truck of [uninsured, lapsed]) {
      const trip = book(w.client.id);
      must(assignTrip(trip.id, { truckId: truck.id, driverId: w.driver.id }));
      expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'insurance_expired' });
    }
  });

  it('refuses a driver whose licence is expired, then dispatches once it is renewed', () => {
    const w = world();
    const driver = makeDriver({ licenseExpiry: daysFromToday(-1) });
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: driver.id }));
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'license_expired' });
    must(renewDriverLicense(driver.id, { expiryDate: daysFromToday(730) }));
    expect(dispatchTrip(trip.id).ok).toBe(true);
  });

  it('refuses cargo heavier than the truck, or than the tractor and trailer together', () => {
    const w = world();
    const heavy = book(w.client.id, { cargo: { description_en: 'Steel', type: 'steel', weightTons: 10.1 } });
    must(assignTrip(heavy.id, { truckId: w.truck.id, driverId: w.driver.id })); // 10 t rigid
    expect(dispatchTrip(heavy.id)).toEqual({ ok: false, error: 'overweight' });
    const issue = dispatchReadiness(getLogistics(), tripById(heavy.id)).issues.find((i) => i.code === 'overweight')!;
    expect(issue.detail).toEqual({ capacityTons: 10, weightTons: 10.1 });

    const exact = book(w.client.id, { cargo: { description_en: 'Steel', type: 'steel', weightTons: 10 } });
    must(assignTrip(exact.id, { truckId: w.truck.id, driverId: w.driver.id }));
    expect(dispatchTrip(exact.id).ok).toBe(true);

    // 40 t tractor + 32 t trailer carries 32 t, not 40.
    const tractor = makeTractor();
    const trailer = makeTrailer();
    const driver = makeDriver();
    const over = book(w.client.id, { cargo: { description_en: 'Rebar', type: 'steel', weightTons: 33 } });
    must(assignTrip(over.id, { truckId: tractor.id, trailerId: trailer.id, driverId: driver.id }));
    expect(dispatchTrip(over.id)).toEqual({ ok: false, error: 'overweight' });
    must(updateTrip(over.id, { cargo: { weightTons: 32 } }));
    expect(dispatchTrip(over.id).ok).toBe(true);
  });

  it('refuses a driver or a truck that is already on a trip', () => {
    const w = world();
    const first = book(w.client.id);
    must(assignTrip(first.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(first.id));

    const otherTruck = makeTruck();
    const second = book(w.client.id);
    must(assignTrip(second.id, { truckId: otherTruck.id, driverId: w.driver.id }));
    expect(dispatchTrip(second.id)).toEqual({ ok: false, error: 'driver_busy' });

    const otherDriver = makeDriver();
    const third = book(w.client.id);
    must(assignTrip(third.id, { truckId: w.truck.id, driverId: otherDriver.id }));
    expect(dispatchTrip(third.id)).toEqual({ ok: false, error: 'truck_unavailable' });
    expect(driverById(otherDriver.id).status).toBe('available');
  });

  it('refuses a truck in the workshop, a trailer on a trip and a driver on leave', () => {
    const w = world();
    const inWorkshop = makeTruck();
    must(addMaintenanceJob({ vehicleId: inWorkshop.id, type: 'repair', description_en: 'Clutch' }));
    const a = book(w.client.id);
    must(assignTrip(a.id, { truckId: inWorkshop.id, driverId: w.driver.id }));
    expect(dispatchTrip(a.id)).toEqual({ ok: false, error: 'truck_unavailable' });

    const tractor1 = makeTractor();
    const tractor2 = makeTractor();
    const trailer = makeTrailer();
    const d1 = makeDriver();
    const d2 = makeDriver();
    const b = book(w.client.id);
    must(assignTrip(b.id, { truckId: tractor1.id, trailerId: trailer.id, driverId: d1.id }));
    must(dispatchTrip(b.id));
    const c = book(w.client.id);
    must(assignTrip(c.id, { truckId: tractor2.id, trailerId: trailer.id, driverId: d2.id }));
    expect(dispatchTrip(c.id)).toEqual({ ok: false, error: 'trailer_unavailable' });

    const expiredTrailer = makeTrailer({ documents: [{ type: 'mulkiya', number: 'T', issueDate: daysFromToday(-400), expiryDate: daysFromToday(-2) }] });
    must(assignTrip(c.id, { truckId: tractor2.id, trailerId: expiredTrailer.id, driverId: d2.id }));
    expect(dispatchTrip(c.id)).toEqual({ ok: false, error: 'trailer_mulkiya_expired' });

    const onLeave = makeDriver();
    must(setDriverStatus(onLeave.id, 'on_leave'));
    const rigid = makeTruck();
    const d = book(w.client.id);
    must(assignTrip(d.id, { truckId: rigid.id, driverId: onLeave.id }));
    expect(dispatchTrip(d.id)).toEqual({ ok: false, error: 'driver_unavailable' });
    expect(dispatchReadiness(getLogistics(), tripById(d.id)).issues.map((i) => i.subject)).toEqual(['driver']);
    must(setDriverStatus(onLeave.id, 'available'));
    expect(dispatchTrip(d.id).ok).toBe(true);
  });

  it('cannot dispatch twice or dispatch a cancelled trip', () => {
    const w = world();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'trip_not_booked' });
    expect(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id })).toEqual({ ok: false, error: 'trip_not_booked' });
    const other = book(w.client.id);
    must(cancelTrip(other.id, 'Client cancelled'));
    expect(dispatchTrip(other.id)).toEqual({ ok: false, error: 'trip_not_booked' });
  });
});

describe('gate passes and the manager override', () => {
  function portTrip() {
    const w = world(); // truck has Mulkiya + insurance but no Sohar gate pass
    const trip = book(w.client.id, { originId: 'muscat', destinationId: 'sohar' });
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    return { w, trip };
  }

  it('returns a specific code when the truck has no gate pass for the port', () => {
    const { trip } = portTrip();
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'gate_pass_missing' });
    const readiness = dispatchReadiness(getLogistics(), tripById(trip.id));
    expect(readiness.ready).toBe(false);
    expect(readiness.readyWithOverride).toBe(true);
    expect(readiness.overridable).toEqual([
      { code: 'gate_pass_missing', subject: 'truck', overridable: true, detail: { documentType: 'gate_pass_sohar', locationId: 'sohar' } },
    ]);
  });

  it('lets the manager override, and records who approved what', () => {
    const { w, trip } = portTrip();
    const before = auditCount();
    const dispatched = must(dispatchTrip(trip.id, { override: true, note: 'Day pass arranged at the gate' }));
    expect(dispatched.status).toBe('dispatched');
    expect(dispatched.dispatchOverride).toMatchObject({ by: 'LG-1001', issues: ['gate_pass_missing'] });
    expect(dispatched.statusHistory[1]).toMatchObject({ status: 'dispatched', note_en: 'Day pass arranged at the gate', locationId: 'muscat' });
    expect(vehicleById(w.truck.id).status).toBe('on_trip');
    expect(auditCount()).toBe(before + 1);
  });

  it('does not let a dispatcher override', () => {
    const { w, trip } = portTrip();
    signIn('dispatcher');
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'gate_pass_missing' });
    expect(dispatchTrip(trip.id, { override: true })).toEqual({ ok: false, error: 'override_forbidden' });
    expect(tripById(trip.id).status).toBe('booked');
    expect(vehicleById(w.truck.id).status).toBe('available');
    signIn('super_admin');
    expect(dispatchTrip(trip.id, { override: true }).ok).toBe(true);
  });

  it('distinguishes an expired pass, checks the origin too and the driver port pass', () => {
    const client = makeClient();
    const truck = makeTruck({
      documents: validDocs([{ type: 'gate_pass_sohar', number: 'GP', issueDate: daysFromToday(-400), expiryDate: daysFromToday(-3) }]),
    });
    const driver = makeDriver({ portPassExpiry: daysFromToday(-1) });
    // Collecting FROM Sohar Port needs the pass as well.
    const trip = book(client.id, { originId: 'sohar', destinationId: 'muscat' });
    must(assignTrip(trip.id, { truckId: truck.id, driverId: driver.id }));
    expect(dispatchReadiness(getLogistics(), tripById(trip.id)).overridable.map((i) => i.code)).toEqual(['gate_pass_expired', 'driver_port_pass_expired']);
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'gate_pass_expired' });

    const pass = truck.documents.find((d) => d.type === 'gate_pass_sohar')!;
    must(renewDocument(truck.id, pass.id, { issueDate: todayISO(), expiryDate: daysFromToday(365) }));
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'driver_port_pass_expired' });
    must(renewDriverPortPass(driver.id, { expiryDate: daysFromToday(180) }));
    const dispatched = must(dispatchTrip(trip.id));
    expect(dispatched.dispatchOverride).toBeNull();

    // A driver with no port pass on record is not held back.
    const other = makeTruck({ documents: validDocs([{ type: 'gate_pass_sohar', number: 'GP2', issueDate: todayISO(), expiryDate: daysFromToday(300) }]) });
    const noPass = makeDriver({ portPassExpiry: null });
    const second = book(client.id, { originId: 'muscat', destinationId: 'sohar' });
    must(assignTrip(second.id, { truckId: other.id, driverId: noPass.id }));
    expect(dispatchTrip(second.id).ok).toBe(true);
  });

  it('an override never bypasses a blocking issue', () => {
    const client = makeClient();
    const truck = makeTruck({ documents: [validDocs()[0]] }); // no insurance, no gate pass
    const driver = makeDriver();
    const trip = book(client.id, { destinationId: 'duqm' });
    must(assignTrip(trip.id, { truckId: truck.id, driverId: driver.id }));
    expect(dispatchTrip(trip.id, { override: true })).toEqual({ ok: false, error: 'insurance_expired' });
  });

  it('previews issues for any candidate assignment', () => {
    const w = world();
    const trip = book(w.client.id, { cargo: { description_en: 'Rebar', type: 'steel', weightTons: 20 } });
    const tractor = makeTractor();
    expect(assignmentIssues(getLogistics(), trip, { truckId: w.truck.id, trailerId: null, driverId: w.driver.id }).map((i) => i.code)).toEqual(['overweight']);
    expect(assignmentIssues(getLogistics(), trip, { truckId: tractor.id, trailerId: null, driverId: w.driver.id }).map((i) => i.code)).toEqual(['trailer_required']);
    const trailer = makeTrailer();
    expect(assignmentIssues(getLogistics(), trip, { truckId: tractor.id, trailerId: trailer.id, driverId: w.driver.id })).toEqual([]);
  });
});

describe('pipeline', () => {
  it('only moves along the legal steps', () => {
    const w = world();
    const trip = book(w.client.id);
    // Nothing but dispatch moves a booked trip.
    for (const status of ['dispatched', 'in_transit', 'at_checkpoint', 'delivered', 'cancelled', 'booked'] as const) {
      expect(advanceTrip(trip.id, status)).toEqual({ ok: false, error: 'illegal_transition' });
    }
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));

    expect(advanceTrip(trip.id, 'at_checkpoint')).toEqual({ ok: false, error: 'illegal_transition' });
    expect(advanceTrip(trip.id, 'delivered')).toEqual({ ok: false, error: 'illegal_transition' });
    expect(recordPod(trip.id, { receiverName: 'X' })).toEqual({ ok: false, error: 'illegal_transition' }); // not yet on the road
    must(advanceTrip(trip.id, 'in_transit'));
    expect(advanceTrip(trip.id, 'in_transit')).toEqual({ ok: false, error: 'illegal_transition' });
    expect(advanceTrip(trip.id, 'dispatched')).toEqual({ ok: false, error: 'illegal_transition' });
    expect(advanceTrip(trip.id, 'booked')).toEqual({ ok: false, error: 'illegal_transition' });
    expect(advanceTrip(trip.id, 'delivered')).toEqual({ ok: false, error: 'pod_required' });

    // Several checkpoints are fine.
    must(advanceTrip(trip.id, 'at_checkpoint', { locationId: 'ibra', note: 'Weighbridge' }));
    expect(advanceTrip(trip.id, 'at_checkpoint')).toEqual({ ok: false, error: 'illegal_transition' });
    expect(advanceTrip(trip.id, 'delivered')).toEqual({ ok: false, error: 'pod_required' });
    must(advanceTrip(trip.id, 'in_transit'));
    expect(advanceTrip(trip.id, 'at_checkpoint', { locationId: 'atlantis' })).toEqual({ ok: false, error: 'location_not_found' });
    must(advanceTrip(trip.id, 'at_checkpoint', { locationId: 'sur' }));

    const delivered = must(recordPod(trip.id, { receiverName: 'Khalfan' }));
    expect(delivered.statusHistory.map((e) => e.status)).toEqual([
      'booked',
      'dispatched',
      'in_transit',
      'at_checkpoint',
      'in_transit',
      'at_checkpoint',
      'delivered',
    ]);
    expect(delivered.statusHistory[3]).toMatchObject({ locationId: 'ibra', note_en: 'Weighbridge', note_ar: 'Weighbridge', by: 'LG-1001' });

    // A delivered trip is final.
    expect(advanceTrip(trip.id, 'in_transit')).toEqual({ ok: false, error: 'illegal_transition' });
    expect(recordPod(trip.id, { receiverName: 'Again' })).toEqual({ ok: false, error: 'illegal_transition' });
    expect(cancelTrip(trip.id, 'Too late')).toEqual({ ok: false, error: 'trip_closed' });
    expect(updateTrip(trip.id, { notes: 'x' })).toEqual({ ok: false, error: 'trip_closed' });
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('lists active trips while they are on the road', () => {
    const w = world();
    const trip = book(w.client.id);
    expect(activeTrips(getLogistics())).toHaveLength(0);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    expect(activeTrips(getLogistics()).map((t) => t.id)).toEqual([trip.id]);
    must(advanceTrip(trip.id, 'in_transit'));
    must(recordPod(trip.id, { receiverName: 'R' }));
    expect(activeTrips(getLogistics())).toHaveLength(0);
  });
});

describe('recordPod', () => {
  it('frees the resources, moves the odometers and posts the trip costs', () => {
    const client = makeClient();
    const tractor = makeTractor({ odometerKm: 250_000 });
    const trailer = makeTrailer({ odometerKm: 80_000 });
    const driver = makeDriver();
    const trip = book(client.id, { originId: 'sohar', destinationId: 'al_wajajah', otherCosts: omr(6.5) });
    must(assignTrip(trip.id, { truckId: tractor.id, trailerId: trailer.id, driverId: driver.id }));
    must(dispatchTrip(trip.id, { override: true })); // no Sohar gate pass on the test truck
    must(advanceTrip(trip.id, 'in_transit'));
    expect([vehicleById(tractor.id).status, vehicleById(trailer.id).status, driverById(driver.id).status]).toEqual(['on_trip', 'on_trip', 'on_trip']);
    expect(ledger()).toHaveLength(0); // nothing is posted before delivery

    const before = auditCount();
    const delivered = must(
      recordPod(trip.id, {
        receiverName: { ar: 'خلفان الراشدي', en: 'Khalfan Al Rashdi' },
        receiverId: '12345678',
        receiverPhone: '+968 9900 1122',
        signature: 'data:image/png;base64,iVBORw0KGgo=',
        condition: 'damaged',
        remarks: 'One bundle bent',
      }),
    );
    expect(auditCount()).toBe(before + 1);
    expect(delivered.status).toBe('delivered');
    expect(delivered.pod).toMatchObject({
      receiverName_ar: 'خلفان الراشدي',
      receiverName_en: 'Khalfan Al Rashdi',
      receiverId: '12345678',
      condition: 'damaged',
      remarks_en: 'One bundle bent',
      recordedBy: 'LG-1001',
    });
    expect(delivered.deliveredAt).toBe(delivered.pod!.receivedAt);

    // Resources are free again and the 85 km are on both odometers.
    expect([vehicleById(tractor.id).status, vehicleById(trailer.id).status, driverById(driver.id).status]).toEqual(['available', 'available', 'available']);
    expect(vehicleById(tractor.id).odometerKm).toBe(250_085);
    expect(vehicleById(trailer.id).odometerKm).toBe(80_085);

    // Driver allowance 4.000 + 0.016 × 85 = 5.360; gate fees Sohar 5 + Al Wajajah 12 = 17.000; other 6.500.
    const postings = ledgerByRef(delivered.waybillNo);
    expect(postings.map((p) => [p.category, p.amount, p.vat, p.kind]).sort()).toEqual(
      [
        [LEDGER.DRIVER_ALLOWANCE, 5360, 0, 'direct_cost'],
        [LEDGER.GATE_FEES, 17000, 0, 'direct_cost'],
        [LEDGER.TRIP_OTHER, 6500, 0, 'direct_cost'],
      ].sort(),
    );
    expect(postings.every((p) => p.date === toOmanDate(delivered.deliveredAt!) && p.dimension === tractor.plate_en && p.refType === 'waybill')).toBe(true);
    expect(profitAndLoss(ledger(), { sector: 'logistics' }).directCost).toBe(5360 + 17000 + 6500);
    expect(delivered.costsPosted).toEqual(delivered.costs);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('validates the receiver, the time and the signature', () => {
    const w = world();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    must(advanceTrip(trip.id, 'in_transit'));
    expect(recordPod(trip.id, { receiverName: '  ' })).toEqual({ ok: false, error: 'receiver_required' });
    expect(recordPod(trip.id, { receiverName: 'R', receivedAt: minutesFromNow(60) })).toEqual({ ok: false, error: 'invalid_received_at' });
    expect(recordPod(trip.id, { receiverName: 'R', receivedAt: minutesFromNow(-600) })).toEqual({ ok: false, error: 'invalid_received_at' });
    expect(recordPod(trip.id, { receiverName: 'R', receivedAt: 'yesterday' })).toEqual({ ok: false, error: 'invalid_received_at' });
    expect(recordPod(trip.id, { receiverName: 'R', signature: 'javascript:alert(1)' })).toEqual({ ok: false, error: 'invalid_signature' });
    expect(recordPod(trip.id, { receiverName: 'R', signature: `data:image/png;base64,${'A'.repeat(400_001)}` })).toEqual({ ok: false, error: 'invalid_signature' });
    expect(recordPod(trip.id, { receiverName: 'R', condition: 'lost' as never })).toEqual({ ok: false, error: 'invalid_condition' });
    expect(tripById(trip.id).status).toBe('in_transit');
    expect(ledger()).toHaveLength(0);
    expect(must(recordPod(trip.id, { receiverName: 'R' })).pod).toMatchObject({ condition: 'good', signature: null, receiverName_ar: 'R' });
  });

  it('sends a truck with an open roadside job to the workshop instead of making it available', () => {
    const w = world();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    must(advanceTrip(trip.id, 'in_transit'));
    must(addMaintenanceJob({ vehicleId: w.truck.id, type: 'tires', description_en: 'Puncture repaired on the road' }));
    expect(vehicleById(w.truck.id).status).toBe('on_trip');
    must(recordPod(trip.id, { receiverName: 'R' }));
    expect(vehicleById(w.truck.id).status).toBe('in_workshop');
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });
});

describe('cancelTrip', () => {
  it('cancels a booked trip without touching any resource', () => {
    const w = world();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    expect(cancelTrip(trip.id, '')).toEqual({ ok: false, error: 'reason_required' });
    const cancelled = must(cancelTrip(trip.id, { ar: 'أجّل العميل الطلب', en: 'Client postponed' }));
    expect(cancelled).toMatchObject({ status: 'cancelled', cancelReason_ar: 'أجّل العميل الطلب', cancelReason_en: 'Client postponed' });
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(vehicleById(w.truck.id).status).toBe('available');
    expect(cancelTrip(trip.id, 'again')).toEqual({ ok: false, error: 'trip_closed' });
  });

  it('frees the truck and the driver of a trip already on the road, posting nothing', () => {
    const w = world();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    must(advanceTrip(trip.id, 'in_transit'));
    must(cancelTrip(trip.id, 'Shipper recalled the load'));
    expect([vehicleById(w.truck.id).status, driverById(w.driver.id).status]).toEqual(['available', 'available']);
    expect(vehicleById(w.truck.id).odometerKm).toBe(100_000);
    expect(ledger()).toHaveLength(0);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
    // The truck can go straight out again.
    const next = book(w.client.id);
    must(assignTrip(next.id, { truckId: w.truck.id, driverId: w.driver.id }));
    expect(dispatchTrip(next.id).ok).toBe(true);
  });
});

describe('updateTrip and updateTripCosts', () => {
  it('re-routes a booked trip and resets distance, gate fees and allowance', () => {
    const w = world();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    const updated = must(updateTrip(trip.id, { destinationId: 'sohar', notes: 'Deliver to gate 3' }));
    expect(updated.distanceKm).toBe(215);
    expect(updated.costs.gateFees).toBe(omr(5));
    expect(updated.notes_en).toBe('Deliver to gate 3');
    const further = must(updateTrip(trip.id, { destinationId: 'nizwa' }));
    expect(further.distanceKm).toBe(140);
    expect(further.costs).toMatchObject({ gateFees: 0, driverAllowance: omr(4) + 16 * 140 });
    expect(updateTrip(trip.id, { destinationId: 'muscat' })).toEqual({ ok: false, error: 'invalid_route' });
    expect(updateTrip(trip.id, { cargo: { weightTons: -2 } })).toEqual({ ok: false, error: 'invalid_weight' });
  });

  it('locks route, weight, client and pickup once dispatched but keeps the rest editable', () => {
    const w = world();
    const other = makeClient();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    expect(updateTrip(trip.id, { destinationId: 'nizwa' })).toEqual({ ok: false, error: 'trip_locked' });
    expect(updateTrip(trip.id, { cargo: { weightTons: 9.9 } })).toEqual({ ok: false, error: 'trip_locked' });
    expect(updateTrip(trip.id, { clientId: other.id })).toEqual({ ok: false, error: 'trip_locked' });
    expect(updateTrip(trip.id, { pickupAt: minutesFromNow(5) })).toEqual({ ok: false, error: 'trip_locked' });
    const edited = must(updateTrip(trip.id, { consignee: { phone: '+968 9911 2233' }, cargo: { packages: 12 }, promisedDeliveryAt: minutesFromNow(900) }));
    expect(edited.consignee.phone).toBe('+968 9911 2233');
    expect(edited.consignee.name_en).toBe('Consignee Co.');
    expect(edited.cargo.packages).toBe(12);
    expect(edited.cargo.weightTons).toBe(8);
  });

  it('posts only the difference when costs change after delivery', () => {
    const w = world();
    const trip = deliver(w);
    // Posted at delivery: allowance 7.440 (no gate fees, no other costs).
    expect(ledgerByRef(trip.waybillNo).map((p) => [p.category, p.amount])).toEqual([[LEDGER.DRIVER_ALLOWANCE, 7440]]);

    must(updateTripCosts(trip.id, { driverAllowance: omr(9), gateFees: omr(3), otherCosts: omr(2.25) }));
    const sum = (category: string) => ledgerByRef(trip.waybillNo).filter((p) => p.category === category).reduce((s, p) => s + p.amount, 0);
    expect(sum(LEDGER.DRIVER_ALLOWANCE)).toBe(9000);
    expect(sum(LEDGER.GATE_FEES)).toBe(3000);
    expect(sum(LEDGER.TRIP_OTHER)).toBe(2250);

    // Lowering a cost posts a negative adjustment; the totals follow the trip.
    must(updateTripCosts(trip.id, { driverAllowance: omr(7), otherCosts: 0 }));
    expect(sum(LEDGER.DRIVER_ALLOWANCE)).toBe(7000);
    expect(sum(LEDGER.TRIP_OTHER)).toBe(0);
    expect(profitAndLoss(ledger(), { sector: 'logistics' }).directCost).toBe(7000 + 3000);
    expect(tripById(trip.id).costsPosted).toEqual({ driverAllowance: 7000, gateFees: 3000, otherCosts: 0 });

    // No change → no posting.
    const count = ledger().length;
    must(updateTripCosts(trip.id, {}));
    expect(ledger()).toHaveLength(count);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('posts nothing for cost changes before delivery and validates amounts', () => {
    const w = world();
    const trip = book(w.client.id);
    must(updateTripCosts(trip.id, { freightCharge: omr(120.5), gateFees: omr(4) }));
    expect(tripById(trip.id)).toMatchObject({ freightCharge: 120500, costs: { gateFees: 4000 } });
    expect(ledger()).toHaveLength(0);
    expect(updateTripCosts(trip.id, { otherCosts: 1.5 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(updateTripCosts(trip.id, { freightCharge: -5 })).toEqual({ ok: false, error: 'invalid_amount' });
    must(cancelTrip(trip.id, 'x'));
    expect(updateTripCosts(trip.id, { gateFees: 0 })).toEqual({ ok: false, error: 'trip_cancelled' });
  });
});

describe('roles and audit', () => {
  it('lets only trip roles run trip actions', () => {
    const w = world();
    const trip = book(w.client.id);
    for (const role of ['fleet_supervisor', 'logistics_accountant', 'cashier', 'construction_manager'] as const) {
      signIn(role);
      expect(book.bind(null, w.client.id)).toThrow(/forbidden/);
      expect(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id })).toEqual({ ok: false, error: 'forbidden' });
      expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'forbidden' });
      expect(advanceTrip(trip.id, 'in_transit')).toEqual({ ok: false, error: 'forbidden' });
      expect(recordPod(trip.id, { receiverName: 'R' })).toEqual({ ok: false, error: 'forbidden' });
      expect(cancelTrip(trip.id, 'x')).toEqual({ ok: false, error: 'forbidden' });
      expect(updateTrip(trip.id, { notes: 'x' })).toEqual({ ok: false, error: 'forbidden' });
    }
    signOut();
    expect(dispatchTrip(trip.id)).toEqual({ ok: false, error: 'forbidden' });
    expect(updateTripCosts(trip.id, { gateFees: 0 })).toEqual({ ok: false, error: 'forbidden' });

    // The accountant may adjust charges but not move the trip; the fleet supervisor may do neither.
    signIn('logistics_accountant');
    expect(updateTripCosts(trip.id, { freightCharge: omr(90) }).ok).toBe(true);
    signIn('fleet_supervisor');
    expect(updateTripCosts(trip.id, { freightCharge: omr(95) })).toEqual({ ok: false, error: 'forbidden' });

    signIn('dispatcher');
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    must(advanceTrip(trip.id, 'in_transit'));
    const delivered = must(recordPod(trip.id, { receiverName: 'R' }));
    expect(delivered.pod!.recordedBy).toBe('LG-1002');
    expect(delivered.statusHistory.slice(1).every((e) => e.by === 'LG-1002')).toBe(true);
  });

  it('writes exactly one audit entry per successful action and none for a refusal', () => {
    const w = world();
    let count = auditCount();
    const step = (run: () => { ok: boolean }, expected: 0 | 1) => {
      const result = run();
      expect(result.ok).toBe(expected === 1);
      expect(auditCount()).toBe(count + expected);
      count = auditCount();
    };
    let tripId = '';
    step(() => {
      const r = createTrip({
        clientId: w.client.id,
        shipper: { name_en: 'S' },
        consignee: { name_en: 'C' },
        originId: 'muscat',
        destinationId: 'sur',
        cargo: { description_en: 'Goods', type: 'general', weightTons: 5 },
        pickupAt: minutesFromNow(-5),
        promisedDeliveryAt: minutesFromNow(600),
        freightCharge: omr(70),
      });
      if (r.ok) tripId = r.value.id;
      return r;
    }, 1);
    step(() => dispatchTrip(tripId), 0);
    step(() => assignTrip(tripId, { truckId: w.truck.id, driverId: w.driver.id }), 1);
    step(() => updateTrip(tripId, { notes: 'Call before arrival' }), 1);
    step(() => updateTripCosts(tripId, { otherCosts: omr(1) }), 1);
    step(() => dispatchTrip(tripId), 1);
    step(() => advanceTrip(tripId, 'delivered'), 0);
    step(() => advanceTrip(tripId, 'in_transit'), 1);
    step(() => advanceTrip(tripId, 'at_checkpoint', { locationId: 'sur' }), 1);
    step(() => recordPod(tripId, { receiverName: '' }), 0);
    step(() => recordPod(tripId, { receiverName: 'R' }), 1);
    step(() => updateTripCosts(tripId, { otherCosts: omr(2) }), 1);
    step(() => cancelTrip(tripId, 'x'), 0);
    expect(verifyAuditChain().valid).toBe(true);
  });
});
