/**
 * Adversarial review of the logistics data layer: every test here tries to
 * break a business rule, bypass a role check, post something twice or make the
 * books disagree with the documents. Expected figures are worked out by hand
 * (see the comments) rather than by calling the code under test.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useAudit, verifyAuditChain, type AuditEntry } from '@/core/audit';
import { useAuth, type Role } from '@/core/auth';
import { addDays, daysFromToday, minutesFromNow, monthKey, startOfMonth, todayISO } from '@/core/date';
import { profitAndLoss, totalsByCategory, type LedgerEntry } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import { useSettings } from '@/core/settings';
import type { Result } from '@/core/types';
import * as api from '..';
import {
  addClient,
  addContract,
  addDriver,
  addFuelLog,
  addMaintenanceJob,
  addVehicle,
  addVehicleDocument,
  advanceTrip,
  ALL_TIME,
  assignTrip,
  cancelMaintenanceJob,
  cancelTrip,
  clientBalance,
  clientStatement,
  completeMaintenanceJob,
  createContractInvoice,
  createInvoiceFromTrips,
  createTrip,
  dispatchTrip,
  documentPostings,
  getLogistics,
  invoiceBalance,
  LEDGER,
  LOGISTICS_ROLES,
  receivablesAging,
  recordPayment,
  recordPod,
  removeFuelLog,
  renewDocument,
  renewDriverDocument,
  renewDriverIdCard,
  renewDriverLicense,
  renewDriverPortPass,
  reversePayment,
  setDriverStatus,
  setVehicleStatus,
  tripMargin,
  TRIP_STATUSES,
  unassignTrip,
  updateClient,
  updateContract,
  updateDriver,
  updateMaintenanceJob,
  updateTrip,
  updateTripCosts,
  updateVehicle,
  uninvoicedDeliveredTrips,
  validateLogisticsData,
  voidInvoice,
  type LogisticsData,
  type Trip,
  type TripStatus,
} from '..';
import { book, ledger, ledgerByRef, makeClient, makeDriver, makeTruck, must, resetAll, signIn, signOut, tripById, validDocs, vehicleById, world, type World } from './helpers';

const ARABIC = /[؀-ۿ]/;

/** Assert a refusal with exactly this code. */
function refused(result: Result<unknown, string>, code: string): void {
  expect(result).toEqual({ ok: false, error: code });
}

/** Numeric fields that are quantities, not money — every other number in the persisted state must be an integer. */
const QUANTITY_KEYS = new Set([
  'year',
  'capacityTons',
  'capacityCbm',
  'odometerKm',
  'serviceIntervalKm',
  'lastServiceOdometerKm',
  'distanceKm',
  'weightTons',
  'volumeCbm',
  'litres',
  'ratePct',
]);

/** Paths of every number in `value` that is not an integer, quantities aside. Stricter than a list of known money keys. */
function fractionalNumbers(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => fractionalNumbers(item, `${path}[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => {
      const childPath = path ? `${path}.${key}` : key;
      if (typeof child === 'number') return QUANTITY_KEYS.has(key) || Number.isInteger(child) ? [] : [`${childPath}=${child}`];
      return fractionalNumbers(child, childPath);
    });
  }
  return [];
}

const persistedLogistics = (): LogisticsData => (JSON.parse(window.localStorage.getItem('darwas:v1:logistics')!) as { state: LogisticsData }).state;
/** The department's own audit entries, without sign-ins and sign-outs. */
const logisticsAudit = (): AuditEntry[] => useAudit.getState().entries.filter((entry) => entry.workspace === 'logistics' && entry.entity !== 'session');

/** Take a booked trip to the given status with the world's truck and driver. */
function bring(w: World, status: TripStatus): Trip {
  const trip = book(w.client.id);
  if (status === 'booked') return trip;
  if (status === 'cancelled') return must(cancelTrip(trip.id, 'Called off'));
  must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
  must(dispatchTrip(trip.id));
  if (status === 'dispatched') return tripById(trip.id);
  must(advanceTrip(trip.id, 'in_transit'));
  if (status === 'in_transit') return tripById(trip.id);
  if (status === 'at_checkpoint') return must(advanceTrip(trip.id, 'at_checkpoint', { locationId: 'ibra' }));
  return must(recordPod(trip.id, { receiverName: 'Receiver' }));
}

beforeEach(resetAll);

/* -------------------------------------------------------------------------- */
/*                                 role checks                                */
/* -------------------------------------------------------------------------- */

describe('role checks cannot be bypassed', () => {
  type Permission = 'trips' | 'tripCosts' | 'fleet' | 'billing' | 'clients';

  /** Who may do what, written down from the brief — independent of `LOGISTICS_ROLES`. */
  const ALLOWED: Record<Permission, Role[]> = {
    trips: ['logistics_manager', 'dispatcher'],
    tripCosts: ['logistics_manager', 'dispatcher', 'logistics_accountant'],
    fleet: ['logistics_manager', 'fleet_supervisor'],
    billing: ['logistics_manager', 'logistics_accountant'],
    clients: ['logistics_manager', 'dispatcher', 'logistics_accountant'],
  };

  /** Every action of the data layer, called with identifiers that do not exist. */
  const CALLS: [name: string, permission: Permission, run: () => Result<unknown, string>][] = [
    ['createTrip', 'trips', () => createTrip({ clientId: 'nope' } as never)],
    ['updateTrip', 'trips', () => updateTrip('nope', {})],
    ['assignTrip', 'trips', () => assignTrip('nope', { truckId: 'x', driverId: 'y' })],
    ['unassignTrip', 'trips', () => unassignTrip('nope')],
    ['dispatchTrip', 'trips', () => dispatchTrip('nope', { override: true })],
    ['advanceTrip', 'trips', () => advanceTrip('nope', 'in_transit')],
    ['recordPod', 'trips', () => recordPod('nope', { receiverName: 'x' })],
    ['cancelTrip', 'trips', () => cancelTrip('nope', 'x')],
    ['updateTripCosts', 'tripCosts', () => updateTripCosts('nope', { freightCharge: 1000 })],
    ['addVehicle', 'fleet', () => addVehicle({} as never)],
    ['updateVehicle', 'fleet', () => updateVehicle('nope', {})],
    ['setVehicleStatus', 'fleet', () => setVehicleStatus('nope', 'available')],
    ['addVehicleDocument', 'fleet', () => addVehicleDocument('nope', { type: 'mulkiya', number: '1', issueDate: todayISO(), expiryDate: todayISO() })],
    ['renewDocument', 'fleet', () => renewDocument('nope', 'nope', { issueDate: todayISO(), expiryDate: todayISO() })],
    ['addDriver', 'fleet', () => addDriver({} as never)],
    ['updateDriver', 'fleet', () => updateDriver('nope', {})],
    ['setDriverStatus', 'fleet', () => setDriverStatus('nope', 'on_leave')],
    ['renewDriverDocument', 'fleet', () => renewDriverDocument('nope', 'driving_license', { expiryDate: todayISO() })],
    ['renewDriverLicense', 'fleet', () => renewDriverLicense('nope', { expiryDate: todayISO() })],
    ['renewDriverIdCard', 'fleet', () => renewDriverIdCard('nope', { expiryDate: todayISO() })],
    ['renewDriverPortPass', 'fleet', () => renewDriverPortPass('nope', { expiryDate: todayISO() })],
    ['addFuelLog', 'fleet', () => addFuelLog({ vehicleId: 'nope', litres: 1, cost: 1, odometerKm: 1 })],
    ['removeFuelLog', 'fleet', () => removeFuelLog('nope', 'x')],
    ['addMaintenanceJob', 'fleet', () => addMaintenanceJob({ vehicleId: 'nope', type: 'repair', description_en: 'x' })],
    ['updateMaintenanceJob', 'fleet', () => updateMaintenanceJob('nope', {})],
    ['completeMaintenanceJob', 'fleet', () => completeMaintenanceJob('nope')],
    ['cancelMaintenanceJob', 'fleet', () => cancelMaintenanceJob('nope')],
    ['addClient', 'clients', () => addClient({})],
    ['updateClient', 'clients', () => updateClient('nope', {})],
    ['addContract', 'billing', () => addContract({ clientId: 'nope' } as never)],
    ['updateContract', 'billing', () => updateContract('nope', {})],
    ['createInvoiceFromTrips', 'billing', () => createInvoiceFromTrips('nope', ['x'])],
    ['createContractInvoice', 'billing', () => createContractInvoice('nope', monthKey(todayISO()))],
    ['recordPayment', 'billing', () => recordPayment('nope', { amount: 1000, method: 'cash' })],
    ['reversePayment', 'billing', () => reversePayment('nope', 'nope', 'x')],
    ['voidInvoice', 'billing', () => voidInvoice('nope', 'x')],
  ];

  it('covers every action the data layer exports', () => {
    for (const [name] of CALLS) expect(typeof (api as Record<string, unknown>)[name], name).toBe('function');
    // Anything exported that looks like a writer must be in the matrix above (three look-alikes only read).
    const READ_ONLY = new Set(['createMarginContext', 'dispatchIssueMessage', 'dispatchReadiness']);
    const writers = Object.keys(api).filter(
      (key) =>
        /^(add|update|create|record|reverse|void|cancel|remove|renew|set|assign|unassign|dispatch|advance|complete)[A-Z]/.test(key) &&
        typeof (api as Record<string, unknown>)[key] === 'function' &&
        !READ_ONLY.has(key),
    );
    expect(writers.sort()).toEqual(CALLS.map(([name]) => name).sort());
    expect(LOGISTICS_ROLES).toMatchObject(ALLOWED);
    expect(LOGISTICS_ROLES.approve).toEqual(['logistics_manager']);
  });

  const DEPARTMENT: Role[] = ['logistics_manager', 'dispatcher', 'fleet_supervisor', 'logistics_accountant'];
  const OUTSIDERS: Role[] = ['construction_manager', 'storekeeper', 'restaurant_manager', 'cashier'];

  it.each(DEPARTMENT)('%s can run exactly the actions of the role', (role) => {
    signIn(role);
    const before = { data: getLogistics(), ledger: ledger().length, audit: logisticsAudit().length };
    for (const [name, permission, run] of CALLS) {
      const result = run();
      expect(result.ok, name).toBe(false);
      const forbidden = !result.ok && result.error === 'forbidden';
      expect(forbidden, `${role} → ${name}`).toBe(!ALLOWED[permission].includes(role));
    }
    // Refusals of either kind change nothing.
    expect(getLogistics()).toBe(before.data);
    expect(ledger()).toHaveLength(before.ledger);
    expect(logisticsAudit()).toHaveLength(before.audit);
  });

  it.each(OUTSIDERS)('%s (another department) is refused everywhere', (role) => {
    signIn(role);
    for (const [name, , run] of CALLS) expect(run(), name).toEqual({ ok: false, error: 'forbidden' });
  });

  it('nobody signed in and a deactivated manager are refused everywhere; the group owner is not', () => {
    signOut();
    for (const [, , run] of CALLS) refused(run(), 'forbidden');

    signIn('logistics_manager');
    useAuth.setState((state) => ({ users: state.users.map((user) => (user.role === 'logistics_manager' ? { ...user, active: false } : user)) }));
    for (const [, , run] of CALLS) refused(run(), 'forbidden');
    useAuth.setState((state) => ({ users: state.users.map((user) => (user.role === 'logistics_manager' ? { ...user, active: true } : user)) }));

    signIn('super_admin');
    for (const [name, , run] of CALLS) {
      const result = run();
      expect(!result.ok && result.error !== 'forbidden', name).toBe(true);
    }
  });

  it('holds on real records too: each role is stopped at the edge of its job', () => {
    const w = world();
    const delivered = bring(w, 'delivered');
    const booked = book(w.client.id, { originId: 'muscat', destinationId: 'sohar' }); // Sohar Port needs a gate pass the truck lacks
    must(assignTrip(booked.id, { truckId: w.truck.id, driverId: w.driver.id }));
    const invoice = must(createInvoiceFromTrips(w.client.id, [delivered.id]));
    const job = must(addMaintenanceJob({ vehicleId: makeTruck().id, type: 'repair', description_en: 'Brakes', labourCost: 5000 }));
    const snapshot = getLogistics();
    const ledgerRows = ledger().length;

    signIn('dispatcher');
    refused(voidInvoice(invoice.id, 'I can do this, surely'), 'forbidden');
    refused(recordPayment(invoice.id, { amount: 1000, method: 'cash' }), 'forbidden');
    refused(createContractInvoice('any', monthKey(todayISO())), 'forbidden');
    refused(completeMaintenanceJob(job.id), 'forbidden');
    refused(addFuelLog({ vehicleId: w.truck.id, litres: 100, cost: 26000, odometerKm: 200_000 }), 'forbidden');
    refused(renewDocument(w.truck.id, w.truck.documents[0].id, { issueDate: todayISO(), expiryDate: daysFromToday(365) }), 'forbidden');
    // A dispatcher may dispatch, but may not wave a truck through a gate-pass check …
    refused(dispatchTrip(booked.id), 'gate_pass_missing');
    refused(dispatchTrip(booked.id, { override: true }), 'override_forbidden');
    // … nor grant credit: terms and limits stay with finance.
    refused(updateClient(w.client.id, { creditLimit: 5_000_000 }), 'forbidden');
    refused(updateClient(w.client.id, { paymentTermsDays: 90 }), 'forbidden');
    const walkIn = must(addClient({ name_en: 'Walk-in shipper', paymentTermsDays: 120, creditLimit: 9_000_000 }));
    expect(walkIn).toMatchObject({ paymentTermsDays: 30, creditLimit: 0 });

    signIn('logistics_accountant');
    refused(dispatchTrip(booked.id, { override: true }), 'forbidden');
    refused(recordPod(booked.id, { receiverName: 'x' }), 'forbidden');
    refused(cancelTrip(booked.id, 'x'), 'forbidden');
    refused(assignTrip(booked.id, { truckId: w.truck.id, driverId: w.driver.id }), 'forbidden');
    refused(setVehicleStatus(w.truck.id, 'out_of_service'), 'forbidden');

    signIn('fleet_supervisor');
    refused(createTrip({ clientId: w.client.id } as never), 'forbidden');
    refused(updateTripCosts(delivered.id, { otherCosts: 1 }), 'forbidden');
    refused(voidInvoice(invoice.id, 'x'), 'forbidden');
    refused(addClient({ name_en: 'x' }), 'forbidden');

    // Apart from the dispatcher's walk-in client, nothing moved.
    expect(getLogistics().trips).toBe(snapshot.trips);
    expect(getLogistics().invoices).toBe(snapshot.invoices);
    expect(getLogistics().vehicles).toBe(snapshot.vehicles);
    expect(getLogistics().maintenanceJobs).toBe(snapshot.maintenanceJobs);
    expect(ledger()).toHaveLength(ledgerRows);

    // The manager — and only the manager or the owner — can override.
    signIn('logistics_manager');
    expect(must(dispatchTrip(booked.id, { override: true })).dispatchOverride).toMatchObject({ by: 'LG-1001', issues: ['gate_pass_missing'] });
  });
});

/* -------------------------------------------------------------------------- */
/*                          status machine and refusals                       */
/* -------------------------------------------------------------------------- */

describe('the trip status machine', () => {
  const LEGAL: Partial<Record<TripStatus, TripStatus>> = { dispatched: 'in_transit', in_transit: 'at_checkpoint', at_checkpoint: 'in_transit' };

  it.each(TRIP_STATUSES)('from %s, advanceTrip only takes the legal step', (from) => {
    for (const to of TRIP_STATUSES) {
      const w = world();
      const trip = bring(w, from);
      const before = tripById(trip.id);
      const result = advanceTrip(trip.id, to);
      if (LEGAL[from] === to) {
        expect(result.ok, `${from} → ${to}`).toBe(true);
        expect(tripById(trip.id).status).toBe(to);
      } else {
        const podFirst = to === 'delivered' && (from === 'in_transit' || from === 'at_checkpoint');
        refused(result, podFirst ? 'pod_required' : 'illegal_transition');
        expect(tripById(trip.id), `${from} → ${to}`).toBe(before); // untouched
      }
    }
  });

  it.each(TRIP_STATUSES)('from %s, the dedicated actions are open only where the pipeline allows', (from) => {
    const expectOnly = (allowed: TripStatus[], run: (trip: Trip, w: World) => Result<unknown, string>, code: string) => {
      const w = world();
      const trip = bring(w, from);
      const result = run(trip, w);
      if (allowed.includes(from)) expect(result.ok, from).toBe(true);
      else refused(result, code);
    };
    expectOnly(['booked'], (trip, w) => assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }), 'trip_not_booked');
    expectOnly(['booked'], (trip) => unassignTrip(trip.id), 'trip_not_booked');
    expectOnly(['in_transit', 'at_checkpoint'], (trip) => recordPod(trip.id, { receiverName: 'Receiver' }), 'illegal_transition');
    expectOnly(['booked', 'dispatched', 'in_transit', 'at_checkpoint'], (trip) => cancelTrip(trip.id, 'Called off'), 'trip_closed');
    expectOnly(['booked', 'dispatched', 'in_transit', 'at_checkpoint'], (trip) => updateTrip(trip.id, { notes: 'Call ahead' }), 'trip_closed');
    // Dispatch needs a booked trip (and, for the booked one here, an assignment).
    const w = world();
    const trip = bring(w, from);
    refused(dispatchTrip(trip.id), from === 'booked' ? 'truck_required' : 'trip_not_booked');
  });

  it('never skips to delivered: a dispatched trip cannot take a POD, a delivered one cannot take a second', () => {
    const w = world();
    const trip = bring(w, 'dispatched');
    refused(recordPod(trip.id, { receiverName: 'Receiver' }), 'illegal_transition');
    refused(advanceTrip(trip.id, 'delivered'), 'illegal_transition');
    must(advanceTrip(trip.id, 'in_transit'));
    must(recordPod(trip.id, { receiverName: 'Receiver' }));
    const rows = ledgerByRef(trip.waybillNo).length;
    const odometer = vehicleById(w.truck.id).odometerKm;
    refused(recordPod(trip.id, { receiverName: 'Someone else' }), 'illegal_transition');
    expect(ledgerByRef(trip.waybillNo)).toHaveLength(rows); // costs posted once
    expect(vehicleById(w.truck.id).odometerKm).toBe(odometer); // distance added once
    expect(tripById(trip.id).pod!.receiverName_en).toBe('Receiver');
  });

  it('keeps odometers free of float drift over fractional distances', () => {
    const w = world();
    for (const distanceKm of [215.3, 215.3, 215.3, 0.1, 0.2]) {
      const trip = book(w.client.id, { distanceKm });
      must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
      must(dispatchTrip(trip.id));
      must(advanceTrip(trip.id, 'in_transit'));
      must(recordPod(trip.id, { receiverName: 'Receiver' }));
    }
    // 100,000 + 3 × 215.3 + 0.1 + 0.2 = 100,646.2 exactly (plain addition gives 100646.20000000001).
    expect(vehicleById(w.truck.id).odometerKm).toBe(100_646.2);
  });
});

describe('nothing can be posted, paid or invoiced twice', () => {
  it('refuses double invoicing, double contract months, overpayment and second voids', () => {
    const w = world();
    const a = bring(w, 'delivered');
    const b = bring(w, 'delivered');

    refused(createInvoiceFromTrips(w.client.id, [a.id, a.id]), 'duplicate_trip');
    const invoice = must(createInvoiceFromTrips(w.client.id, [a.id]));
    refused(createInvoiceFromTrips(w.client.id, [a.id]), 'trip_already_invoiced');
    refused(createInvoiceFromTrips(w.client.id, [b.id, a.id]), 'trip_already_invoiced');
    expect(tripById(b.id).invoiceId).toBeNull(); // a refused selection invoices none of its trips
    expect(ledgerByRef(invoice.number)).toHaveLength(1);
    expect(getLogistics().invoices).toHaveLength(1);

    // 100.000 + 5% = 105.000
    expect(invoice.totals.total).toBe(105_000);
    refused(recordPayment(invoice.id, { amount: 105_001, method: 'cash' }), 'overpayment');
    refused(recordPayment(invoice.id, { amount: 0, method: 'cash' }), 'invalid_amount');
    refused(recordPayment(invoice.id, { amount: -5, method: 'cash' }), 'invalid_amount');
    refused(recordPayment(invoice.id, { amount: 10.5, method: 'cash' }), 'invalid_amount');
    refused(recordPayment(invoice.id, { amount: Number.NaN, method: 'cash' }), 'invalid_amount');
    const part = must(recordPayment(invoice.id, { amount: 104_999, method: 'cheque' }));
    expect(part.status).toBe('partially_paid');
    refused(recordPayment(invoice.id, { amount: 2, method: 'cash' }), 'overpayment'); // one baisa too many
    refused(voidInvoice(invoice.id, 'Has money on it'), 'invoice_has_payments');
    const paid = must(recordPayment(invoice.id, { amount: 1, method: 'cash' }));
    expect(paid.status).toBe('paid');
    refused(recordPayment(invoice.id, { amount: 1, method: 'cash' }), 'overpayment');

    // Reverse both payments, then void: the revenue leaves the ledger exactly once.
    must(reversePayment(invoice.id, paid.payments[0].id, 'Cheque bounced'));
    refused(reversePayment(invoice.id, paid.payments[0].id, 'Again'), 'payment_already_reversed');
    must(reversePayment(invoice.id, paid.payments[1].id, 'Wrong invoice'));
    expect(getLogistics().invoices[0].status).toBe('unpaid');
    must(voidInvoice(invoice.id, 'Raised in error'));
    refused(voidInvoice(invoice.id, 'Again'), 'invoice_already_void');
    refused(recordPayment(invoice.id, { amount: 1, method: 'cash' }), 'invoice_void');
    expect(ledgerByRef(invoice.number).map((entry) => [entry.amount, entry.vat])).toEqual([
      [100_000, 5_000],
      [-100_000, -5_000],
    ]);

    // The released waybill is invoiced again under a new number; the old number stays at zero.
    const again = must(createInvoiceFromTrips(w.client.id, [a.id, b.id]));
    expect(again.number).not.toBe(invoice.number);
    expect(ledgerByRef(again.number).map((entry) => [entry.amount, entry.vat])).toEqual([[200_000, 10_000]]);
    expect(profitAndLoss(ledger(), { sector: 'logistics' })).toMatchObject({ revenue: 200_000, outputVat: 10_000 });

    const contract = must(addContract({ clientId: w.client.id, title_en: 'Monthly haulage', monthlyRate: 1_000_000, startDate: startOfMonth(todayISO()), endDate: daysFromToday(200) }));
    const month = monthKey(todayISO());
    const first = must(createContractInvoice(contract.id, month));
    refused(createContractInvoice(contract.id, month), 'month_already_invoiced');
    expect(ledgerByRef(first.number)).toHaveLength(1);
    expect(getLogistics().invoices.filter((i) => i.contractId === contract.id)).toHaveLength(1);
  });

  it('refuses to complete, cancel or remove the same record twice', () => {
    const w = world();
    const job = must(addMaintenanceJob({ vehicleId: w.truck.id, type: 'tires', description_en: 'Two tyres', partsCost: 180_000 }));
    const done = must(completeMaintenanceJob(job.id));
    refused(completeMaintenanceJob(job.id, { partsCost: 999_000 }), 'job_already_completed');
    refused(cancelMaintenanceJob(job.id), 'job_already_completed');
    refused(updateMaintenanceJob(job.id, { partsCost: 1 }), 'job_already_completed');
    expect(ledgerByRef(done.number).map((entry) => [entry.amount, entry.vat])).toEqual([[180_000, 9_000]]);

    const fuel = must(addFuelLog({ vehicleId: w.truck.id, litres: 100, cost: 26_250, odometerKm: 100_400 }));
    must(removeFuelLog(fuel.log.id, 'Entered twice'));
    refused(removeFuelLog(fuel.log.id, 'Entered twice'), 'fuel_log_not_found');
    expect(ledgerByRef(fuel.log.number).map((entry) => [entry.amount, entry.vat])).toEqual([
      [25_000, 1_250],
      [-25_000, -1_250],
    ]);

    const trip = bring(w, 'dispatched');
    refused(dispatchTrip(trip.id), 'trip_not_booked');
    must(cancelTrip(trip.id, 'Client cancelled'));
    refused(cancelTrip(trip.id, 'Client cancelled'), 'trip_closed');
    expect(ledgerByRef(trip.waybillNo)).toEqual([]); // a cancelled trip never posts its costs
    expect(vehicleById(w.truck.id).status).toBe('available');
  });

  it('never links fuel to a trip whose truck can still change', () => {
    const w = world();
    const other = makeTruck();
    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    // Linking fuel to a booked trip and then re-assigning it would book one truck's diesel on another truck's trip.
    refused(addFuelLog({ vehicleId: w.truck.id, litres: 100, cost: 26_000, odometerKm: 100_100, tripId: trip.id }), 'trip_not_dispatched');
    must(assignTrip(trip.id, { truckId: other.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    refused(addFuelLog({ vehicleId: w.truck.id, litres: 100, cost: 26_000, odometerKm: 100_100, tripId: trip.id }), 'trip_vehicle_mismatch');
    must(addFuelLog({ vehicleId: other.id, litres: 100, cost: 26_000, odometerKm: 100_100, tripId: trip.id }));
    refused(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }), 'trip_not_booked');
    refused(unassignTrip(trip.id), 'trip_not_booked');
    expect(validateLogisticsData(getLogistics())).toEqual([]);

    const cancelled = bring(world(), 'cancelled');
    refused(addFuelLog({ vehicleId: w.truck.id, litres: 50, cost: 13_000, odometerKm: 100_200, tripId: cancelled.id }), 'trip_vehicle_mismatch');
  });

  it('keeps one document per type on a vehicle, however it is entered', () => {
    const dated = { issueDate: daysFromToday(-10), expiryDate: daysFromToday(300) };
    refused(
      addVehicle({ type: 'rigid_truck', plate_en: '9001 XY', make: 'Hino', model: '500', capacityTons: 10, documents: [{ type: 'mulkiya', number: 'A', ...dated }, { type: 'mulkiya', number: 'B', ...dated }] }),
      'duplicate_document',
    );
    refused(addVehicle({ type: 'rigid_truck', plate_en: '9001 XY', make: 'Hino', model: '500', capacityTons: 10, documents: [{ type: 'mulkiya', number: ' ', ...dated }] }), 'number_required');
    refused(
      addVehicle({ type: 'rigid_truck', plate_en: '9001 XY', make: 'Hino', model: '500', capacityTons: 10, documents: [{ type: 'mulkiya', number: 'A', issueDate: daysFromToday(5), expiryDate: daysFromToday(-5) }] }),
      'invalid_dates',
    );
    expect(getLogistics().vehicles).toHaveLength(0);
    const truck = makeTruck();
    refused(addVehicleDocument(truck.id, { type: 'insurance', number: 'INS-2', ...dated }), 'duplicate_document');
    expect(vehicleById(truck.id).documents.map((d) => d.type)).toEqual(['mulkiya', 'insurance']);
  });

  it('turns malformed input into an error code instead of throwing', () => {
    const w = world();
    const trip = bring(w, 'in_transit');
    const booked = book(w.client.id);
    // Saving an empty patch is a harmless no-op; everything else below must come back as a refusal.
    const NOOP = new Set(['updateTrip(null)', 'updateTripCosts()', 'updateVehicle(null)', 'updateDriver(null)', 'updateClient(null)']);
    const attempts: [string, () => Result<unknown, string>][] = [
      ['createTrip()', () => createTrip(undefined as never)],
      ['createTrip without cargo', () => createTrip({ clientId: w.client.id, shipper: { name_en: 'a' }, consignee: { name_en: 'b' }, originId: 'muscat', destinationId: 'sur', cargo: null, pickupAt: minutesFromNow(1), promisedDeliveryAt: minutesFromNow(2) } as never)],
      ['updateTrip(null)', () => updateTrip(booked.id, null as never)],
      ['assignTrip()', () => assignTrip(booked.id, undefined as never)],
      ['dispatchTrip(null)', () => dispatchTrip(booked.id, null as never)],
      ['advanceTrip(null)', () => advanceTrip(trip.id, 'banana' as never, null as never)],
      ['recordPod()', () => recordPod(trip.id, undefined as never)],
      ['recordPod with a non-image signature', () => recordPod(trip.id, { receiverName: 'x', signature: 12345 as never })],
      ['updateTripCosts()', () => updateTripCosts(trip.id, undefined as never)],
      ['cancelTrip()', () => cancelTrip(trip.id, undefined as never)],
      ['addVehicle()', () => addVehicle(undefined as never)],
      ['updateVehicle(null)', () => updateVehicle(w.truck.id, null as never)],
      ['addVehicleDocument()', () => addVehicleDocument(w.truck.id, undefined as never)],
      ['renewDocument()', () => renewDocument(w.truck.id, w.truck.documents[0].id, undefined as never)],
      ['addDriver()', () => addDriver(undefined as never)],
      ['updateDriver(null)', () => updateDriver(w.driver.id, null as never)],
      ['renewDriverDocument()', () => renewDriverDocument(w.driver.id, 'driving_license', undefined as never)],
      ['addFuelLog()', () => addFuelLog(undefined as never)],
      ['addMaintenanceJob()', () => addMaintenanceJob(undefined as never)],
      ['addClient()', () => addClient(undefined as never)],
      ['updateClient(null)', () => updateClient(w.client.id, null as never)],
      ['addContract()', () => addContract(undefined as never)],
      ['createInvoiceFromTrips without a list', () => createInvoiceFromTrips(w.client.id, undefined as never)],
      ['createInvoiceFromTrips with a string', () => createInvoiceFromTrips(w.client.id, 'abc' as never)],
      ['createContractInvoice()', () => createContractInvoice('x', undefined as never, null as never)],
      ['recordPayment()', () => recordPayment('x', undefined as never)],
    ];
    const state = getLogistics();
    for (const [label, run] of attempts) {
      let result: Result<unknown, string> | undefined;
      expect(() => (result = run()), label).not.toThrow();
      if (!NOOP.has(label)) expect(result?.ok, label).toBe(false);
    }
    expect(getLogistics().trips.map((t) => t.status)).toEqual(state.trips.map((t) => t.status));
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/*                         selectors: pure, cheap, complete                   */
/* -------------------------------------------------------------------------- */

describe('selectors are pure and cheap enough to call on every render', () => {
  const deepFreeze = <T>(value: T): T => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) deepFreeze(child);
    }
    return value;
  };

  /** Every selector a screen calls, against one data set. */
  function runEverySelector(data: LogisticsData, entries: readonly LedgerEntry[]): void {
    const today = todayISO();
    const period = api.lastDays(90, today);
    api.activeTrips(data);
    api.tripsByStatus(data);
    api.tripStatusCounts(data);
    api.pendingWaybills(data);
    api.uninvoicedDeliveredTrips(data);
    api.uninvoicedByClient(data);
    api.delayedTrips(data);
    api.onTimeDeliveryRate(data, period);
    api.driverStats(data, period);
    api.fleetUtilization(data);
    api.fleetUtilizationTrailing(data, 30);
    api.currentTripByResource(data);
    api.lookups(data);
    api.complianceDocuments(data, today);
    api.expiringDocuments(data, 30, today);
    api.complianceCounts(data, today);
    api.soonestExpiryByOwner(data, today);
    api.vehicleServiceDue(data, { includeOk: true });
    api.fleetFuelEfficiency(data, period);
    api.fleetCostSummary(data, period, today);
    api.maintenanceCostPerKm(data, { today });
    api.openMaintenanceJobs(data);
    api.maintenanceByType(data, period);
    api.receivablesAging(data, today);
    api.tripMargins(data, data.trips, today);
    for (const dimension of ['client', 'vehicle', 'corridor', 'driver'] as const) api.profitabilityBy(data, dimension, period, today);
    api.dashboardKpis(data, entries);
    api.fuelVsRevenueByMonth(entries, Number(today.slice(0, 4)));
    api.documentPostings(data, period);
    api.documentSequences(data);
    for (const client of data.clients) {
      api.clientBalance(data, client.id, today);
      api.clientStatement(data, client.id);
      api.tripsOf(data, { clientId: client.id });
    }
    for (const vehicle of data.vehicles) {
      api.fuelLinkableTrips(data, vehicle.id);
      api.serviceStatus(vehicle);
      api.vehicleDocumentsValid(vehicle, today);
      api.fuelEfficiency(data, vehicle.id);
      api.vehicleCostSummary(data, vehicle.id, period, today);
    }
    for (const contract of data.contracts) api.contractMonths(data, contract, today);
    for (const invoice of data.invoices) api.invoiceStatusOn(invoice, today);
    const open = data.trips.filter((trip) => api.isOpenTrip(trip));
    for (const trip of open) {
      api.tripProgress(trip);
      api.publicTrackingView(trip);
      api.dispatchReadiness(data, trip, today);
      api.tripNextActions(trip);
    }
    if (open[0]) api.assignmentCandidates(data, open[0], today);
    api.estimateTripMargin(data, { originId: 'muscat', destinationId: 'salalah', freightCharge: 400_000, truckId: data.vehicles[0]?.id ?? null });
    api.validateLogisticsData(data);
  }

  it('never mutates the store data or the ledger they are given', () => {
    const data = deepFreeze(api.seedLogisticsData());
    const entries = deepFreeze(api.logisticsCurrentMonthLedger(data).map((input, index) => ({ ...input, id: `led_${index}`, seq: index + 1, kind: 'revenue' as const, vat: input.vat ?? 0, source: 'seed' as const, postedAt: '', date: input.date ?? todayISO() })));
    // In strict mode (every ES module) writing to a frozen object throws.
    expect(() => runEverySelector(data, entries)).not.toThrow();
    expect(validateLogisticsData(data)).toEqual([]);
  });

  it('gives equal answers for equal inputs', () => {
    const now = Date.now();
    const data = api.seedLogisticsData(now);
    const today = todayISO();
    expect(api.receivablesAging(data, today)).toEqual(api.receivablesAging(data, today));
    expect(api.profitabilityBy(data, 'corridor', ALL_TIME, today)).toEqual(api.profitabilityBy(data, 'corridor', ALL_TIME, today));
    expect(api.dashboardKpis(data, [], now)).toEqual(api.dashboardKpis(data, [], now));
    expect([...api.tripMargins(data, data.trips, today)]).toEqual([...api.tripMargins(data, data.trips, today)]);
  });

  it('stays fast on twenty times the seeded history', () => {
    const seed = api.seedLogisticsData();
    // About 3,900 trips, 2,400 fuel logs and 1,050 invoices: more than a year and a half of this fleet's work.
    const big: LogisticsData = { ...seed, trips: [], fuelLogs: [], invoices: [], maintenanceJobs: [] };
    for (let copy = 0; copy < 20; copy++) {
      const tag = `_${copy}`;
      big.trips.push(...seed.trips.map((trip) => ({ ...trip, id: trip.id + tag, waybillNo: `${trip.waybillNo}${copy}`, trackingCode: `${trip.trackingCode}${copy}`, invoiceId: trip.invoiceId ? trip.invoiceId + tag : null })));
      big.fuelLogs.push(...seed.fuelLogs.map((log) => ({ ...log, id: log.id + tag, number: `${log.number}${copy}`, tripId: log.tripId ? log.tripId + tag : null })));
      big.maintenanceJobs.push(...seed.maintenanceJobs.map((job) => ({ ...job, id: job.id + tag, number: `${job.number}${copy}` })));
      big.invoices.push(
        ...seed.invoices.map((invoice) => ({
          ...invoice,
          id: invoice.id + tag,
          number: `${invoice.number}${copy}`,
          lines: invoice.lines.map((line) => ({ ...line, tripId: line.tripId ? line.tripId + tag : null })),
        })),
      );
    }
    expect(big.trips.length).toBeGreaterThan(3_500);

    // Timed against the seeded data in the same run, so a busy machine slows both sides alike: the best of a
    // few runs each (the first run of each is a warm-up and is not counted).
    const best = (data: LogisticsData, runs: number): number => {
      let fastest = Infinity;
      for (let run = 0; run <= runs; run++) {
        const started = performance.now();
        runEverySelector(data, []);
        if (run > 0) fastest = Math.min(fastest, performance.now() - started);
      }
      return fastest;
    };
    const small = best(seed, 5);
    const large = best(big, 2);
    // Twenty times the data: linear selectors take about 20 times as long, a quadratic one about 400 times.
    // The floor keeps a sub-millisecond seeded run from making the ratio meaningless.
    expect(large / Math.max(small, 5)).toBeLessThan(60);
    // A backstop that only a pathological slowdown reaches, however loaded the machine.
    expect(large).toBeLessThan(15_000);
    // Room for three runs of the large set at the backstop's pace on a loaded machine.
  }, 90_000);
});

/* -------------------------------------------------------------------------- */
/*                     one month of work, checked to the baisa                */
/* -------------------------------------------------------------------------- */

describe('a month of work reconciles to the baisa', () => {
  it('documents, VAT, ledger, margins, receivables and audit all agree with hand arithmetic', () => {
    const today = todayISO();
    let accepted = 0;
    const done = <T>(result: Result<T, string>): T => {
      accepted += 1;
      return must(result);
    };
    const auditBefore = logisticsAudit().length;

    // Fixtures (3 audited actions): a 45-day client, a 10 t rigid truck holding a Sohar gate pass, a driver on 4.000 + 0.016/km.
    const client = makeClient({ paymentTermsDays: 45 });
    const truck = makeTruck({
      documents: validDocs([{ type: 'gate_pass_sohar', number: 'GP-1', issueDate: daysFromToday(-10), expiryDate: daysFromToday(300) }]),
    });
    const driver = makeDriver();
    accepted += 3;
    const run = (overrides: Parameters<typeof book>[1]): Trip => {
      const trip = book(client.id, overrides);
      done(assignTrip(trip.id, { truckId: truck.id, driverId: driver.id }));
      done(dispatchTrip(trip.id));
      done(advanceTrip(trip.id, 'in_transit'));
      accepted += 1; // the booking itself
      return done(recordPod(trip.id, { receiverName: { ar: 'خلفان الراشدي', en: 'Khalfan Al Rashdi' } }));
    };

    /* ---- VAT 5% ---- */
    // Job card first, while the truck stands at 100,000 km: labour 12.345 + parts 67.891 = 80.236; VAT 5% = 4.0118 → 4.012.
    const job1 = done(addMaintenanceJob({ vehicleId: truck.id, type: 'repair', description_en: 'Clutch', labourCost: 12_345, partsCost: 67_891 }));
    const job1Done = done(completeMaintenanceJob(job1.id));
    expect(job1Done.vat).toBe(4_012);

    // T1 Muscat → Sur 215 km: allowance 4.000 + 215 × 0.016 = 7.440; other costs 2.750; no gate fees.
    const t1 = run({ freightCharge: 123_455, otherCosts: 2_750 });
    expect(t1.costs).toEqual({ driverAllowance: 7_440, gateFees: 0, otherCosts: 2_750 });
    // T2 Muscat → Sohar Port 215 km: allowance 7.440; Sohar gate fee 5.000.
    const t2 = run({ originId: 'muscat', destinationId: 'sohar', freightCharge: 77_777 });
    expect(t2.costs).toEqual({ driverAllowance: 7_440, gateFees: 5_000, otherCosts: 0 });

    // Invoice A: 123.455 + 77.777 = 201.232; VAT 5% = 10.0616 → 10.062; total 211.294; due in 45 days.
    const invoiceA = done(createInvoiceFromTrips(client.id, [t2.id, t1.id]));
    expect(invoiceA.totals).toEqual({ subtotal: 201_232, discount: 0, taxable: 201_232, exempt: 0, vat: 10_062, total: 211_294, ratePct: 5 });
    expect(invoiceA.dueDate).toBe(addDays(today, 45));
    expect(invoiceA.lines.map((line) => line.amount)).toEqual([123_455, 77_777]); // in delivery order, whatever order was ticked

    // Fuel F1: 31.237 at the pump, VAT inclusive → net 31237 ÷ 1.05 = 29749.52 → 29.750, VAT 1.487.
    const f1 = done(addFuelLog({ vehicleId: truck.id, litres: 120.5, cost: 31_237, odometerKm: 100_500 }));
    expect([f1.log.net, f1.log.vat]).toEqual([29_750, 1_487]);

    /* ---- VAT 7.5% ---- */
    useSettings.setState({ vatEnabled: true, vatRatePct: 7.5 });
    // Fuel F2: 31237 ÷ 1.075 = 29057.67 → 29.058, VAT 2.179.
    const f2 = done(addFuelLog({ vehicleId: truck.id, litres: 130, cost: 31_237, odometerKm: 100_700 }));
    expect([f2.log.net, f2.log.vat]).toEqual([29_058, 2_179]);
    // Contract invoice C: 3,333.333 × 7.5% = 249.999975 → 250.000; total 3,583.333.
    const contract = done(addContract({ clientId: client.id, title_en: 'Monthly haulage', monthlyRate: 3_333_333, startDate: startOfMonth(today), endDate: daysFromToday(300) }));
    const invoiceC = done(createContractInvoice(contract.id, monthKey(today)));
    expect(invoiceC.totals).toMatchObject({ taxable: 3_333_333, vat: 250_000, total: 3_583_333, ratePct: 7.5 });
    // T3 Muscat → Nizwa 140 km: allowance 4.000 + 140 × 0.016 = 6.240. Invoice B: 50.001 × 7.5% = 3.750075 → 3.750.
    const t3 = run({ originId: 'muscat', destinationId: 'nizwa', freightCharge: 50_001 });
    expect(t3.costs.driverAllowance).toBe(6_240);
    const invoiceB = done(createInvoiceFromTrips(client.id, [t3.id]));
    expect(invoiceB.totals).toMatchObject({ taxable: 50_001, vat: 3_750, total: 53_751, ratePct: 7.5 });

    /* ---- VAT disabled ---- */
    useSettings.setState({ vatEnabled: false, vatRatePct: 7.5 });
    // Fuel F3: nothing to split.
    const f3 = done(addFuelLog({ vehicleId: truck.id, litres: 125, cost: 31_237, odometerKm: 100_900 }));
    expect([f3.log.net, f3.log.vat]).toEqual([31_237, 0]);
    const t4 = run({ originId: 'muscat', destinationId: 'ibra', freightCharge: 10_000 });
    const invoiceD = done(createInvoiceFromTrips(client.id, [t4.id]));
    expect(invoiceD.totals).toMatchObject({ taxable: 10_000, vat: 0, total: 10_000, ratePct: 0 });
    const job2 = done(addMaintenanceJob({ vehicleId: truck.id, type: 'service', description_en: 'Oil and filters', labourCost: 1_000, partsCost: 2_000 }));
    expect(done(completeMaintenanceJob(job2.id)).vat).toBe(0);
    useSettings.setState({ vatEnabled: true, vatRatePct: 5 });

    /* ---- corrections ---- */
    done(voidInvoice(invoiceB.id, 'Wrong rate agreed')); // reverses 50.001 + 3.750 at the rate it was issued with
    done(updateTripCosts(t1.id, { gateFees: 1_500 })); // posts only the 1.500 difference
    done(removeFuelLog(f2.log.id, 'Entered twice')); // takes 29.058 + 2.179 back out

    /* ---- the ledger, entry by entry ---- */
    const rows = (ref: string) => ledgerByRef(ref).map((entry) => [entry.category, entry.amount, entry.vat]);
    expect(rows(t1.waybillNo)).toEqual([
      [LEDGER.DRIVER_ALLOWANCE, 7_440, 0],
      [LEDGER.TRIP_OTHER, 2_750, 0],
      [LEDGER.GATE_FEES, 1_500, 0],
    ]);
    expect(rows(t2.waybillNo)).toEqual([
      [LEDGER.DRIVER_ALLOWANCE, 7_440, 0],
      [LEDGER.GATE_FEES, 5_000, 0],
    ]);
    expect(rows(invoiceA.number)).toEqual([[LEDGER.FREIGHT, 201_232, 10_062]]);
    expect(rows(invoiceC.number)).toEqual([[LEDGER.CONTRACT, 3_333_333, 250_000]]);
    expect(rows(invoiceB.number)).toEqual([
      [LEDGER.FREIGHT, 50_001, 3_750],
      [LEDGER.FREIGHT, -50_001, -3_750],
    ]);
    expect(rows(invoiceD.number)).toEqual([[LEDGER.FREIGHT, 10_000, 0]]);
    expect(rows(f1.log.number)).toEqual([[LEDGER.FUEL, 29_750, 1_487]]);
    expect(rows(f2.log.number)).toEqual([
      [LEDGER.FUEL, 29_058, 2_179],
      [LEDGER.FUEL, -29_058, -2_179],
    ]);
    expect(rows(f3.log.number)).toEqual([[LEDGER.FUEL, 31_237, 0]]);
    expect(rows(job1.number)).toEqual([[LEDGER.MAINTENANCE, 80_236, 4_012]]);
    expect(rows(job2.number)).toEqual([[LEDGER.MAINTENANCE, 3_000, 0]]);
    // Every posting carries a document reference, and nothing else was posted.
    expect(ledger().every((entry) => entry.ref && entry.sector === 'logistics' && entry.date === today)).toBe(true);
    // job1 1 + T1 3 + T2 2 + A 1 + F1 1 + F2 2 + C 1 + T3 1 + B 2 + F3 1 + T4 1 + D 1 + job2 1
    expect(ledger()).toHaveLength(18);

    /* ---- the month's P&L ----
     * revenue      201.232 + 3,333.333 + 10.000 (+50.001 −50.001)            = 3,544.565
     * output VAT   10.062 + 250.000 + 0 (+3.750 −3.750)                       =   260.062
     * trip costs   T1 7.440+2.750+1.500, T2 7.440+5.000, T3 6.240, T4 6.240   =    36.610
     * fuel         29.750 + 31.237 (+29.058 −29.058)                          =    60.987
     * maintenance  80.236 + 3.000                                             =    83.236
     * direct cost  36.610 + 60.987 + 83.236                                   =   180.833
     * input VAT    1.487 + 0 + 4.012 + 0 (+2.179 −2.179)                      =     5.499
     */
    const month = { from: startOfMonth(today), to: today };
    const pnl = profitAndLoss(ledger(), { sector: 'logistics', ...month });
    expect(pnl).toMatchObject({
      revenue: 3_544_565,
      directCost: 180_833,
      grossProfit: 3_363_732,
      overhead: 0,
      netProfit: 3_363_732,
      outputVat: 260_062,
      inputVat: 5_499,
      netVatPayable: 254_563,
    });
    const byCategory = Object.fromEntries(totalsByCategory(ledger(), { sector: 'logistics', ...month }).map((row) => [row.code, row.amount]));
    expect(byCategory).toEqual({
      [LEDGER.CONTRACT]: 3_333_333,
      [LEDGER.FREIGHT]: 211_232,
      [LEDGER.MAINTENANCE]: 83_236,
      [LEDGER.FUEL]: 60_987,
      [LEDGER.DRIVER_ALLOWANCE]: 27_360,
      [LEDGER.GATE_FEES]: 6_500,
      [LEDGER.TRIP_OTHER]: 2_750,
    });
    // … which is exactly what the documents on file imply.
    const implied = documentPostings(getLogistics(), month);
    const impliedTotal = (kinds: string[], field: 'amount' | 'vat') =>
      implied.filter((posting) => kinds.includes(posting.category)).reduce((sum, posting) => sum + (posting[field] ?? 0), 0);
    expect(impliedTotal([LEDGER.FREIGHT, LEDGER.CONTRACT], 'amount')).toBe(pnl.revenue);
    expect(impliedTotal([LEDGER.FREIGHT, LEDGER.CONTRACT], 'vat')).toBe(pnl.outputVat);
    expect(impliedTotal([LEDGER.FUEL, LEDGER.MAINTENANCE, LEDGER.DRIVER_ALLOWANCE, LEDGER.GATE_FEES, LEDGER.TRIP_OTHER], 'amount')).toBe(pnl.directCost);
    expect(impliedTotal([LEDGER.FUEL, LEDGER.MAINTENANCE], 'vat')).toBe(pnl.inputVat);

    /* ---- trip margin, by hand ----
     * The truck's fills are F1 (full, 100,500 km) and F3 (full, 100,900 km, 125 L): 400 km ÷ 125 L = 3.2 km/L.
     * Net price per litre = (29.750 + 31.237) ÷ (120.5 + 125) L = 60987 ÷ 245.5 = 248.41955 baisa.
     * T1 fuel = 215 ÷ 3.2 × 248.41955 = 16690.69 → 16.691.
     * Fleet maintenance = 83.236 over 1,040 km (odometer 100,000 → 101,040) = 80.03462 baisa/km; × 215 = 17207.44 → 17.207.
     * T1 cost = 16.691 + 7.440 + 1.500 + 17.207 + 2.750 = 45.588; margin = 123.455 − 45.588 = 77.867.
     */
    expect(vehicleById(truck.id).odometerKm).toBe(101_040);
    expect(tripMargin(tripById(t1.id), getLogistics())).toEqual({
      tripId: t1.id,
      revenue: 123_455,
      fuel: 16_691,
      fuelSource: 'estimate',
      driverAllowance: 7_440,
      gateFees: 1_500,
      maintenanceAllocation: 17_207,
      otherCosts: 2_750,
      totalCost: 45_588,
      margin: 77_867,
      marginPct: (77_867 / 123_455) * 100,
      underContract: false,
    });
    // A fill linked to T4 replaces the estimate with the real cost: 9.999 at 5% → 9999 ÷ 1.05 = 9522.86 → 9.523.
    done(addFuelLog({ vehicleId: truck.id, litres: 38, cost: 9_999, odometerKm: 101_030, tripId: t4.id, fullTank: false }));
    expect(tripMargin(tripById(t4.id), getLogistics())).toMatchObject({ fuel: 9_523, fuelSource: 'actual' });

    /* ---- receivables ---- */
    // A is settled in two payments; C (3,583.333) and D (10.000) stay open; B is void and its waybill is billable again.
    done(recordPayment(invoiceA.id, { amount: 100_000, method: 'bank_transfer', reference: 'TRF 1' }));
    refused(recordPayment(invoiceA.id, { amount: 111_295, method: 'cash' }), 'overpayment');
    expect(done(recordPayment(invoiceA.id, { amount: 111_294, method: 'cheque' })).status).toBe('paid');
    expect(uninvoicedDeliveredTrips(getLogistics()).map((trip) => trip.id)).toEqual([t3.id]);
    expect(clientBalance(getLogistics(), client.id, today)).toMatchObject({
      invoiced: 211_294 + 3_583_333 + 10_000,
      paid: 211_294,
      balance: 3_593_333,
      overdue: 0,
      openInvoices: 2,
      unbilled: 50_001,
      unbilledTrips: 1,
      exposure: 3_643_334,
    });
    const agingOn = (days: number) => receivablesAging(getLogistics(), addDays(today, days)).totals;
    expect(agingOn(45)).toMatchObject({ current: 3_593_333, overdue: 0, total: 3_593_333 }); // due date itself is not overdue
    expect(agingOn(46)).toMatchObject({ current: 0, d1_30: 3_593_333 });
    expect(agingOn(75)).toMatchObject({ d1_30: 3_593_333, d31_60: 0 });
    expect(agingOn(76)).toMatchObject({ d1_30: 0, d31_60: 3_593_333 });
    expect(agingOn(105)).toMatchObject({ d31_60: 3_593_333, d61_90: 0 });
    expect(agingOn(106)).toMatchObject({ d31_60: 0, d61_90: 3_593_333 });
    expect(agingOn(135)).toMatchObject({ d61_90: 3_593_333, d90_plus: 0 });
    expect(agingOn(136)).toMatchObject({ d61_90: 0, d90_plus: 3_593_333, overdue: 3_593_333 });
    const statement = clientStatement(getLogistics(), client.id);
    expect(statement).toMatchObject({ opening: 0, totalDebit: 3_804_627, totalCredit: 211_294, closing: 3_593_333 });
    expect(statement.entries.map((entry) => entry.balance).pop()).toBe(3_593_333);
    expect(statement.entries.some((entry) => entry.ref === invoiceB.number)).toBe(false); // the void invoice is not owed

    /* ---- audit: one entry per accepted action, attributed and bilingual ---- */
    const trail = logisticsAudit().slice(auditBefore);
    expect(trail).toHaveLength(accepted);
    expect(trail.every((entry) => entry.actorId === 'LG-1001' && entry.actorRole === 'logistics_manager')).toBe(true);
    expect(trail.every((entry) => ARABIC.test(entry.summary_ar) && !ARABIC.test(entry.summary_en) && entry.entityId)).toBe(true);
    const audited = (entityId: string) => trail.filter((entry) => entry.entityId === entityId).map((entry) => entry.action);
    expect(audited(invoiceA.number)).toEqual(['post', 'payment', 'payment']);
    expect(audited(invoiceB.number)).toEqual(['post', 'void']);
    expect(audited(t1.waybillNo)).toEqual(['create', 'update', 'status', 'status', 'status', 'update']);
    expect(audited(f2.log.number)).toEqual(['create', 'delete']);
    expect(audited(job1.number)).toEqual(['create', 'post']);
    expect(verifyAuditChain().valid).toBe(true);

    /* ---- and the state on disk ---- */
    expect(validateLogisticsData(getLogistics())).toEqual([]);
    expect(persistedLogistics()).toEqual(getLogistics());
    expect(fractionalNumbers(persistedLogistics())).toEqual([]);
    expect(fractionalNumbers(JSON.parse(window.localStorage.getItem('darwas:v1:ledger')!))).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/*                 a long careless run with every role taking turns           */
/* -------------------------------------------------------------------------- */

describe('money stays integer and the books stay balanced through a long mixed run', () => {
  it('survives 1,500 steps of valid, invalid and unauthorised calls', { timeout: 120_000 }, () => {
    const tools = seededTools(90210);
    const pick = <T>(items: readonly T[]): T | undefined => (items.length ? items[Math.floor(tools.rnd() * items.length)] : undefined);
    const data = () => getLogistics();
    // Amounts as a careless form might send them: mostly sound, sometimes fractional, negative or not a number.
    const amount = (): number => {
      const roll = tools.rnd();
      if (roll < 0.05) return tools.int(1, 900) + 0.5;
      if (roll < 0.08) return -tools.int(1, 900);
      if (roll < 0.1) return Number.NaN;
      return tools.int(0, 3_000) * 125 + tools.int(0, 124);
    };

    signIn('logistics_manager');
    const clients = [makeClient({ paymentTermsDays: 30 }), makeClient({ paymentTermsDays: 45 }), makeClient({ paymentTermsDays: 60 })];
    const trucks = [makeTruck(), makeTruck(), makeTruck({ capacityTons: 14 }), makeTruck({ capacityTons: 9 })];
    for (let i = 0; i < 5; i++) makeDriver();
    const contract = must(addContract({ clientId: clients[0].id, title_en: 'Monthly haulage', monthlyRate: 2_750_125, startDate: daysFromToday(-100), endDate: daysFromToday(200) }));

    // The manager takes half of the turns so that the run gets real work done between the refusals.
    const ROLES: Role[] = ['logistics_manager', 'logistics_manager', 'logistics_manager', 'logistics_manager', 'dispatcher', 'fleet_supervisor', 'logistics_accountant', 'cashier'];
    let accepted = 0;
    let refusedCount = 0;
    let forbidden = 0;
    const auditStart = logisticsAudit().length;

    const steps: (() => Result<unknown, string> | undefined)[] = [
      () =>
        createTrip({
          clientId: pick(clients)!.id,
          ...(tools.chance(0.15) ? { contractId: contract.id } : {}),
          shipper: { name_en: 'Shipper', name_ar: 'الشاحن' },
          consignee: { name_en: 'Consignee', name_ar: 'المستلم' },
          originId: pick(['muscat', 'sur', 'nizwa', 'ibra'] as const)!,
          destinationId: pick(['muscat', 'sur', 'nizwa', 'ibra', 'sinaw'] as const)!,
          cargo: { description_en: 'Mixed goods', type: 'general', weightTons: tools.int(1, 12) + tools.int(0, 9) / 10 },
          pickupAt: minutesFromNow(-tools.int(0, 600)),
          promisedDeliveryAt: minutesFromNow(tools.int(-60, 900)),
          freightCharge: amount(),
          otherCosts: tools.chance(0.3) ? amount() : 0,
          ...(tools.chance(0.2) ? { distanceKm: tools.int(50, 400) + tools.int(0, 9) / 10 } : {}),
        }),
      () => {
        const trip = pick(data().trips.filter((t) => t.status === 'booked'));
        const truck = pick(data().vehicles);
        const driver = pick(data().drivers);
        return trip && truck && driver ? assignTrip(trip.id, { truckId: truck.id, driverId: driver.id, ...(tools.chance(0.2) ? { driverAllowance: amount() } : {}) }) : undefined;
      },
      () => {
        const trip = pick(data().trips.filter((t) => t.status === 'booked' && t.truckId));
        return trip ? dispatchTrip(trip.id, { override: tools.chance(0.5) }) : undefined;
      },
      () => {
        const trip = pick(data().trips.filter((t) => t.status !== 'booked'));
        return trip ? advanceTrip(trip.id, pick(TRIP_STATUSES)!) : undefined;
      },
      () => {
        const trip = pick(data().trips);
        return trip ? recordPod(trip.id, { receiverName: 'Receiver', ...(tools.chance(0.1) ? { receivedAt: minutesFromNow(tools.int(-5000, 5000)) } : {}) }) : undefined;
      },
      () => {
        const trip = pick(data().trips);
        return trip && tools.chance(0.15) ? cancelTrip(trip.id, 'Called off') : undefined;
      },
      () => {
        const trip = pick(data().trips);
        return trip ? updateTripCosts(trip.id, { freightCharge: amount(), driverAllowance: amount(), gateFees: amount(), otherCosts: amount() }) : undefined;
      },
      () => {
        const truck = pick(trucks)!;
        const litres = tools.int(30, 300) + tools.int(0, 9) / 10;
        const trip = tools.chance(0.4) ? pick(data().trips.filter((t) => t.truckId === truck.id)) : undefined;
        return addFuelLog({
          vehicleId: truck.id,
          litres,
          cost: tools.chance(0.9) ? Math.round(litres * tools.int(250, 270)) : amount(),
          odometerKm: vehicleById(truck.id).odometerKm + tools.int(-40, 600),
          fullTank: tools.chance(0.8),
          date: daysFromToday(-tools.int(0, 2)),
          ...(trip ? { tripId: trip.id } : {}),
        });
      },
      () => {
        const log = pick(data().fuelLogs);
        return log && tools.chance(0.2) ? removeFuelLog(log.id, 'Entered twice') : undefined;
      },
      () => addMaintenanceJob({ vehicleId: pick(trucks)!.id, type: pick(['service', 'tires', 'repair'] as const)!, description_en: 'Workshop job', labourCost: amount(), partsCost: amount(), vatable: tools.chance(0.6) }),
      () => {
        const job = pick(data().maintenanceJobs.filter((j) => j.status === 'open'));
        return job ? completeMaintenanceJob(job.id, tools.chance(0.5) ? { partsCost: amount() } : {}) : undefined;
      },
      () => {
        const client = pick(clients)!;
        const selection = data()
          .trips.filter((t) => t.clientId === client.id && t.status === 'delivered' && tools.chance(0.7))
          .map((t) => t.id);
        return createInvoiceFromTrips(client.id, selection);
      },
      () => createContractInvoice(contract.id, monthKey(daysFromToday(-tools.int(0, 120)))),
      () => {
        const invoice = pick(data().invoices);
        if (!invoice) return undefined;
        const balance = invoiceBalance(invoice);
        return recordPayment(invoice.id, { amount: tools.chance(0.4) ? balance : tools.chance(0.5) ? Math.floor(balance * tools.rnd()) : amount(), method: pick(['cash', 'cheque', 'bank_transfer', 'card'] as const)! });
      },
      () => {
        const invoice = pick(data().invoices.filter((i) => i.payments.length));
        const payment = invoice ? pick(invoice.payments) : undefined;
        return invoice && payment && tools.chance(0.3) ? reversePayment(invoice.id, payment.id, 'Returned by the bank') : undefined;
      },
      () => {
        const invoice = pick(data().invoices);
        return invoice && tools.chance(0.25) ? voidInvoice(invoice.id, 'Raised in error') : undefined;
      },
      () => {
        const client = pick(clients)!;
        return updateClient(client.id, { creditLimit: amount(), paymentTermsDays: pick([30, 45, 60, 400, 12.5])! });
      },
      () => {
        if (tools.chance(0.2)) useSettings.setState({ vatEnabled: tools.chance(0.8), vatRatePct: pick([5, 5, 7.5, 12.5, 0])! });
        return undefined;
      },
    ];

    for (let step = 1; step <= 1500; step++) {
      if (step % 7 === 1) signIn(pick(ROLES)!);
      const result = pick(steps)!();
      if (result) {
        if (result.ok) accepted += 1;
        else if (result.error === 'forbidden') forbidden += 1;
        else refusedCount += 1;
      }
      if (step % 150 === 0) expect(validateLogisticsData(data()), `after step ${step}`).toEqual([]);
    }
    useSettings.setState({ vatEnabled: true, vatRatePct: 5 });
    signIn('logistics_manager');

    // All three outcomes really happened.
    expect(accepted).toBeGreaterThan(150);
    expect(refusedCount).toBeGreaterThan(100);
    expect(forbidden).toBeGreaterThan(100);
    expect(data().invoices.some((i) => i.status === 'void')).toBe(true);
    expect(new Set(data().invoices.map((i) => i.totals.ratePct)).size).toBeGreaterThan(2);

    // Integers everywhere, in memory, on disk and in the ledger.
    expect(validateLogisticsData(data())).toEqual([]);
    expect(fractionalNumbers(persistedLogistics())).toEqual([]);
    expect(persistedLogistics()).toEqual(data());
    expect(ledger().every((entry) => Number.isInteger(entry.amount) && Number.isInteger(entry.vat))).toBe(true);

    // One audit entry per accepted action, none for a refusal, chain intact.
    expect(logisticsAudit().length - auditStart).toBe(accepted);
    expect(verifyAuditChain().valid).toBe(true);

    // The ledger equals what the surviving documents imply, category by category, net and VAT.
    const implied = documentPostings(data(), ALL_TIME);
    const categories = [LEDGER.FREIGHT, LEDGER.CONTRACT, LEDGER.FUEL, LEDGER.MAINTENANCE, LEDGER.DRIVER_ALLOWANCE, LEDGER.GATE_FEES, LEDGER.TRIP_OTHER];
    for (const category of categories) {
      const inLedger = ledger().filter((entry) => entry.category === category);
      const inDocuments = implied.filter((posting) => posting.category === category);
      expect(inLedger.reduce((sum, entry) => sum + entry.amount, 0), `${category} net`).toBe(inDocuments.reduce((sum, posting) => sum + posting.amount, 0));
      expect(inLedger.reduce((sum, entry) => sum + entry.vat, 0), `${category} VAT`).toBe(inDocuments.reduce((sum, posting) => sum + (posting.vat ?? 0), 0));
    }
    expect(ledger().every((entry) => categories.includes(entry.category as (typeof categories)[number]))).toBe(true);

    // No document is in the ledger twice: per reference, live entries net of reversals leave at most one posting per category.
    const byRef = new Map<string, number>();
    for (const entry of ledger()) {
      if (entry.refType === 'waybill') continue; // trip costs legitimately take correction entries
      const key = `${entry.ref}:${entry.category}`;
      byRef.set(key, (byRef.get(key) ?? 0) + (entry.reversalOf ? -1 : 1));
    }
    expect([...byRef.values()].every((count) => count === 0 || count === 1)).toBe(true);

    // Receivables add up invoice by invoice and nobody paid more than they were billed.
    const aging = receivablesAging(data());
    expect(aging.totals.total).toBe(data().invoices.reduce((sum, invoice) => sum + invoiceBalance(invoice), 0));
    for (const invoice of data().invoices) {
      const paid = invoice.payments.filter((p) => !p.reversedAt).reduce((sum, p) => sum + p.amount, 0);
      expect(paid).toBeLessThanOrEqual(invoice.totals.total);
      expect(invoice.totals.total).toBe(invoice.totals.taxable + invoice.totals.vat);
      expect(invoice.totals.taxable).toBe(invoice.lines.reduce((sum, line) => sum + line.amount, 0));
    }
    // Every delivered trip sits on at most one live invoice.
    const billed = data()
      .invoices.filter((i) => i.status !== 'void')
      .flatMap((i) => i.lines.map((line) => line.tripId))
      .filter(Boolean);
    expect(new Set(billed).size).toBe(billed.length);
  });
});
