/**
 * Rules added while fixing the audited findings of the trips and dashboard screens: the pickup of a trip
 * never falls after its departure or delivery, an estimated arrival distinct from the promised time, and
 * the workshop trucks counted inside "trucks in service".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { minutesFromNow } from '@/core/date';
import {
  addMaintenanceJob,
  advanceTrip,
  assignTrip,
  dispatchTrip,
  fleetUtilization,
  getLogistics,
  recordPod,
  routeBetween,
  tripEta,
  tripProgress,
  useLogistics,
  validateLogisticsData,
  type Trip,
} from '..';
import { book, makeTruck, must, resetAll, tripById, world } from './helpers';

beforeEach(() => {
  vi.useRealTimers();
  resetAll();
});

const HOUR = 3_600_000;

describe('a trip that leaves before its planned pickup', () => {
  it('records the pickup at the departure, so it never falls after the delivery', () => {
    const w = world();
    // Booked for tomorrow morning, dispatched and driven away today.
    const planned = minutesFromNow(22 * 60);
    const trip = book(w.client.id, { pickupAt: planned, promisedDeliveryAt: minutesFromNow(30 * 60) });
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    // Dispatching ahead of the pickup is normal (the truck drives to the loading point): nothing moves yet.
    expect(tripById(trip.id).pickupAt).toBe(planned);

    const departed = must(advanceTrip(trip.id, 'in_transit'));
    expect(Date.parse(departed.pickupAt)).toBeLessThan(Date.parse(planned));
    expect(departed.pickupAt).toBe(departed.statusHistory[departed.statusHistory.length - 1]!.at);
    // The promised delivery is untouched and still after the pickup.
    expect(departed.promisedDeliveryAt).toBe(trip.promisedDeliveryAt);

    const delivered = must(recordPod(trip.id, { receiverName: 'Receiver' }));
    expect(Date.parse(delivered.pickupAt)).toBeLessThanOrEqual(Date.parse(delivered.deliveredAt!));
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('leaves a pickup that already happened as planned', () => {
    const w = world();
    const planned = minutesFromNow(-45);
    const trip = book(w.client.id, { pickupAt: planned });
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    must(advanceTrip(trip.id, 'in_transit'));
    const delivered = must(recordPod(trip.id, { receiverName: 'Receiver' }));
    expect(delivered.pickupAt).toBe(planned);
  });

  it('corrects a trip recorded on the road before this rule, at delivery', () => {
    const w = world();
    const trip = book(w.client.id, { pickupAt: minutesFromNow(20 * 60), promisedDeliveryAt: minutesFromNow(30 * 60) });
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    const dispatched = must(dispatchTrip(trip.id));
    const departedAt = dispatched.dispatchedAt!;
    // A trip saved by an earlier version: in transit, its pickup still tomorrow.
    useLogistics.setState((state) => ({
      trips: state.trips.map((candidate): Trip =>
        candidate.id === trip.id
          ? { ...candidate, status: 'in_transit', statusHistory: [...candidate.statusHistory, { status: 'in_transit', at: departedAt, by: 'LG-1001', note_ar: '', note_en: '', locationId: null }] }
          : candidate,
      ),
    }));
    expect(validateLogisticsData(getLogistics())).toEqual([]);
    const delivered = must(recordPod(trip.id, { receiverName: 'Receiver' }));
    expect(delivered.pickupAt).toBe(departedAt);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('is flagged by the integrity check when a delivery predates its pickup', () => {
    const w = world();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    must(advanceTrip(trip.id, 'in_transit'));
    const delivered = must(recordPod(trip.id, { receiverName: 'Receiver' }));
    useLogistics.setState((state) => ({
      trips: state.trips.map((candidate) => (candidate.id === trip.id ? { ...candidate, pickupAt: new Date(Date.parse(delivered.deliveredAt!) + HOUR).toISOString(), promisedDeliveryAt: new Date(Date.parse(delivered.deliveredAt!) + 2 * HOUR).toISOString() } : candidate)),
    }));
    expect(validateLogisticsData(getLogistics()).some((problem) => problem.includes('delivered before pickup'))).toBe(true);
  });
});

describe('estimated arrival', () => {
  it('adds the driving time still ahead to now for a truck on the road, apart from the promised time', () => {
    const w = world();
    const trip = book(w.client.id, { pickupAt: minutesFromNow(-120), promisedDeliveryAt: minutesFromNow(-10) });
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    const onRoad = must(advanceTrip(trip.id, 'in_transit'));
    const now = Date.now() + 30 * 60_000;
    const route = routeBetween(onRoad.originId, onRoad.destinationId)!;
    const left = (1 - tripProgress(onRoad, now).pct / 100) * route.hours * HOUR;
    const eta = Date.parse(tripEta(onRoad, now)!);
    expect(eta).toBeGreaterThanOrEqual(now + left);
    expect(eta - (now + left)).toBeLessThan(60_000);
    // Running late: the estimate lies after the promised time, which is still the promise.
    expect(eta).toBeGreaterThan(Date.parse(onRoad.promisedDeliveryAt));
  });

  it('starts a trip that has not left at its pickup time, and gives the delivery time once delivered', () => {
    const w = world();
    const pickup = minutesFromNow(5 * 60);
    const trip = book(w.client.id, { pickupAt: pickup, promisedDeliveryAt: minutesFromNow(12 * 60) });
    const route = routeBetween(trip.originId, trip.destinationId)!;
    const now = Date.now();
    expect(Date.parse(tripEta(trip, now)!)).toBe(Math.ceil((Date.parse(pickup) + route.hours * HOUR) / 60_000) * 60_000);

    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    must(advanceTrip(trip.id, 'in_transit'));
    const delivered = must(recordPod(trip.id, { receiverName: 'Receiver' }));
    expect(tripEta(delivered, now)).toBe(delivered.deliveredAt);
    expect(tripEta({ ...delivered, status: 'cancelled' }, now)).toBeNull();
  });
});

describe('fleet utilisation', () => {
  it('says how many of the trucks in service are in the workshop', () => {
    const w = world();
    const second = makeTruck();
    must(addMaintenanceJob({ vehicleId: second.id, type: 'repair', description_en: 'Gearbox' }));
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    expect(fleetUtilization(getLogistics())).toEqual({ onTrip: 1, inService: 2, inWorkshop: 1, totalTrucks: 2, pct: 50 });
  });
});
