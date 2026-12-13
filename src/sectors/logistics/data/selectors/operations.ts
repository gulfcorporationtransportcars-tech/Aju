/**
 * Trip, dispatch and tracking selectors. Every function is pure: it takes the
 * store data (and, where time matters, an explicit `now` / `today`) and
 * returns freshly computed values — call them inside `useMemo` or through
 * `useLogisticsQuery`, never directly as a Zustand selector.
 */
import { todayISO, toOmanDate } from '@/core/date';
import { roundBaisa } from '@/core/money';
import type { Baisa, ISODate, ISODateTime } from '@/core/types';
import { gatedStops, getLocation, routeBetween } from '../locations';
import {
  ACTIVE_TRIP_STATUSES,
  OPEN_TRIP_STATUSES,
  TRIP_STATUSES,
  type DispatchIssue,
  type Driver,
  type LocationKind,
  type LogisticsData,
  type Period,
  type Trip,
  type TripStatus,
  type Vehicle,
} from '../types';
import { currentDocument, daysLeftOn, inPeriod, indexById, roundQuantity } from './shared';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/* --------------------------------- pipeline ------------------------------- */

/** Dispatched, in transit or at a checkpoint. */
export function isActiveTrip(trip: Pick<Trip, 'status'>): boolean {
  return ACTIVE_TRIP_STATUSES.includes(trip.status);
}

/** Not yet delivered and not cancelled (booked or active). */
export function isOpenTrip(trip: Pick<Trip, 'status'>): boolean {
  return OPEN_TRIP_STATUSES.includes(trip.status);
}

/** Trips on the road, the one promised soonest first. */
export function activeTrips(data: LogisticsData): Trip[] {
  return data.trips.filter(isActiveTrip).sort((a, b) => a.promisedDeliveryAt.localeCompare(b.promisedDeliveryAt));
}

/** Trips grouped by pipeline status (every status key is present), newest pickup first. */
export function tripsByStatus(data: LogisticsData): Record<TripStatus, Trip[]> {
  const groups = Object.fromEntries(TRIP_STATUSES.map((status) => [status, [] as Trip[]])) as Record<TripStatus, Trip[]>;
  for (const trip of data.trips) groups[trip.status].push(trip);
  for (const status of TRIP_STATUSES) groups[status].sort((a, b) => b.pickupAt.localeCompare(a.pickupAt));
  return groups;
}

/** How many trips are in each pipeline status (every status key is present). */
export function tripStatusCounts(data: LogisticsData): Record<TripStatus, number> {
  const counts = Object.fromEntries(TRIP_STATUSES.map((status) => [status, 0])) as Record<TripStatus, number>;
  for (const trip of data.trips) counts[trip.status] += 1;
  return counts;
}

/** Waybills still to be delivered (booked or on the road), earliest pickup first. */
export function pendingWaybills(data: LogisticsData): Trip[] {
  return data.trips.filter(isOpenTrip).sort((a, b) => a.pickupAt.localeCompare(b.pickupAt));
}

/** A step a user can take on a trip from its current status (see `tripNextActions`). */
export type TripAction = 'assign' | 'unassign' | 'dispatch' | 'depart' | 'checkpoint' | 'deliver' | 'cancel';

/**
 * The legal next steps of a trip, the primary one first — the single source
 * for the buttons on a trip card or the trip detail header:
 *
 * | Action       | Store call                                   | Offered when                          |
 * | ------------ | -------------------------------------------- | ------------------------------------- |
 * | `assign`     | `assignTrip`                                 | booked                                |
 * | `unassign`   | `unassignTrip`                               | booked with a truck or driver         |
 * | `dispatch`   | `dispatchTrip`                               | booked with a truck and a driver      |
 * | `depart`     | `advanceTrip(id, 'in_transit')`              | dispatched, or waiting at a checkpoint |
 * | `checkpoint` | `advanceTrip(id, 'at_checkpoint')`           | in transit                            |
 * | `deliver`    | `recordPod`                                  | in transit or at a checkpoint         |
 * | `cancel`     | `cancelTrip`                                 | any time before delivery              |
 *
 * A delivered or cancelled trip has none. Role checks are separate
 * (`LOGISTICS_ROLES.trips`), and `dispatch` can still be refused by the
 * pre-dispatch checklist (`dispatchReadiness`).
 */
export function tripNextActions(trip: Pick<Trip, 'status' | 'truckId' | 'driverId'>): TripAction[] {
  switch (trip.status) {
    case 'booked':
      if (trip.truckId && trip.driverId) return ['dispatch', 'assign', 'unassign', 'cancel'];
      return trip.truckId || trip.driverId ? ['assign', 'unassign', 'cancel'] : ['assign', 'cancel'];
    case 'dispatched':
      return ['depart', 'cancel'];
    case 'in_transit':
      return ['deliver', 'checkpoint', 'cancel'];
    case 'at_checkpoint':
      return ['depart', 'deliver', 'cancel'];
    default:
      return [];
  }
}

/** A delivered waybill that can go on a freight invoice: not invoiced, not under a contract, with a charge. */
export function isInvoiceable(trip: Trip): boolean {
  return trip.status === 'delivered' && !trip.invoiceId && !trip.contractId && trip.freightCharge > 0;
}

/** Delivered waybills waiting to be invoiced (optionally for one client), oldest delivery first. */
export function uninvoicedDeliveredTrips(data: LogisticsData, clientId?: string): Trip[] {
  return data.trips
    .filter((trip) => isInvoiceable(trip) && (!clientId || trip.clientId === clientId))
    .sort((a, b) => (a.deliveredAt ?? '').localeCompare(b.deliveredAt ?? ''));
}

/** A client's delivered waybills that are waiting for an invoice. */
export interface UninvoicedClient {
  clientId: string;
  code: string;
  name_ar: string;
  name_en: string;
  /** Oldest delivery first. */
  trips: Trip[];
  /** Net freight of those waybills. */
  amount: Baisa;
}

/** Clients with delivered, un-invoiced waybills — the pick-list of "create invoice from waybills" — largest amount first. */
export function uninvoicedByClient(data: LogisticsData): UninvoicedClient[] {
  const clients = indexById(data.clients);
  const rows = new Map<string, UninvoicedClient>();
  for (const trip of uninvoicedDeliveredTrips(data)) {
    let row = rows.get(trip.clientId);
    if (!row) {
      const client = clients.get(trip.clientId);
      row = { clientId: trip.clientId, code: client?.code ?? '', name_ar: client?.name_ar ?? '', name_en: client?.name_en ?? '', trips: [], amount: 0 };
      rows.set(trip.clientId, row);
    }
    row.trips.push(trip);
    row.amount += trip.freightCharge;
  }
  return Array.from(rows.values()).sort((a, b) => b.amount - a.amount || a.code.localeCompare(b.code));
}

/** Minutes past the promised delivery time: for an open trip as of `now`, for a delivered trip at delivery. 0 when on time. */
export function tripDelayMinutes(trip: Trip, now: number = Date.now()): number {
  const promised = Date.parse(trip.promisedDeliveryAt);
  const reference = trip.status === 'delivered' && trip.deliveredAt ? Date.parse(trip.deliveredAt) : isOpenTrip(trip) ? now : promised;
  return Math.max(0, Math.floor((reference - promised) / 60_000));
}

/** An open trip (booked or on the road) whose promised delivery time has passed. */
export function isTripDelayed(trip: Trip, now: number = Date.now()): boolean {
  return isOpenTrip(trip) && now > Date.parse(trip.promisedDeliveryAt);
}

/** Open trips past their promised delivery time, the most overdue first. */
export function delayedTrips(data: LogisticsData, now: number = Date.now()): Trip[] {
  return data.trips
    .filter((trip) => isTripDelayed(trip, now))
    .sort((a, b) => a.promisedDeliveryAt.localeCompare(b.promisedDeliveryAt));
}

/** `true` when a delivered trip arrived after its promised time. */
export function wasDeliveredLate(trip: Trip): boolean {
  return trip.status === 'delivered' && !!trip.deliveredAt && Date.parse(trip.deliveredAt) > Date.parse(trip.promisedDeliveryAt);
}

/** On-time delivery figures for a period. */
export interface OnTimeRate {
  /** Trips delivered in the period. */
  delivered: number;
  onTime: number;
  late: number;
  /** On-time share in percent; `null` when nothing was delivered in the period. */
  ratePct: number | null;
}

/** Share of trips delivered in `period` (by Oman delivery date) at or before the promised time. */
export function onTimeDeliveryRate(data: LogisticsData, period: Period): OnTimeRate {
  let delivered = 0;
  let late = 0;
  for (const trip of data.trips) {
    if (trip.status !== 'delivered' || !trip.deliveredAt || !inPeriod(toOmanDate(trip.deliveredAt), period)) continue;
    delivered += 1;
    if (wasDeliveredLate(trip)) late += 1;
  }
  const onTime = delivered - late;
  return { delivered, onTime, late, ratePct: delivered ? (onTime / delivered) * 100 : null };
}

/** Delivery record of one driver over a period (see `driverStats`). */
export interface DriverStats {
  driverId: string;
  /** Trips the driver delivered in the period. */
  trips: number;
  onTime: number;
  late: number;
  /** On-time share in percent; `null` when the driver delivered nothing in the period. */
  onTimePct: number | null;
  distanceKm: number;
  /** Delivery time of the driver's latest delivered trip in the period. */
  lastDeliveredAt: ISODateTime | null;
}

/**
 * Trips delivered, on-time share and distance per driver for the trips
 * delivered in `period` (Oman delivery date). Every driver has an entry, also
 * one who delivered nothing.
 */
export function driverStats(data: LogisticsData, period: Period): Map<string, DriverStats> {
  const stats = new Map<string, DriverStats>(
    data.drivers.map((driver) => [driver.id, { driverId: driver.id, trips: 0, onTime: 0, late: 0, onTimePct: null, distanceKm: 0, lastDeliveredAt: null }]),
  );
  for (const trip of data.trips) {
    if (trip.status !== 'delivered' || !trip.deliveredAt || !trip.driverId || !inPeriod(toOmanDate(trip.deliveredAt), period)) continue;
    const row = stats.get(trip.driverId);
    if (!row) continue;
    row.trips += 1;
    if (wasDeliveredLate(trip)) row.late += 1;
    else row.onTime += 1;
    row.distanceKm = roundQuantity(row.distanceKm + trip.distanceKm);
    if (!row.lastDeliveredAt || trip.deliveredAt > row.lastDeliveredAt) row.lastDeliveredAt = trip.deliveredAt;
  }
  for (const row of stats.values()) row.onTimePct = row.trips ? (row.onTime / row.trips) * 100 : null;
  return stats;
}

/* ------------------------------ fleet utilisation -------------------------- */

export interface FleetUtilization {
  /** Trucks currently on a trip. */
  onTrip: number;
  /** Trucks in service: every truck that is not out of service (a truck in the workshop still counts). */
  inService: number;
  /** Of the trucks in service, those in the workshop now (they count in `inService`, so a screen can say so). */
  inWorkshop: number;
  totalTrucks: number;
  pct: number;
}

/** Trucks on a trip ÷ trucks in service, right now. Trailers are not counted. */
export function fleetUtilization(data: LogisticsData): FleetUtilization {
  let onTrip = 0;
  let inService = 0;
  let inWorkshop = 0;
  let totalTrucks = 0;
  for (const vehicle of data.vehicles) {
    if (vehicle.kind !== 'truck') continue;
    totalTrucks += 1;
    if (vehicle.status !== 'out_of_service') inService += 1;
    if (vehicle.status === 'on_trip') onTrip += 1;
    if (vehicle.status === 'in_workshop') inWorkshop += 1;
  }
  return { onTrip, inService, inWorkshop, totalTrucks, pct: inService ? (onTrip / inService) * 100 : 0 };
}

/** Shorthand for `fleetUtilization(data).pct`. */
export function fleetUtilizationPct(data: LogisticsData): number {
  return fleetUtilization(data).pct;
}

/** Fleet utilisation over a trailing window. */
export interface TrailingUtilization {
  days: number;
  /** Truck-days on which a truck was out on a trip (any time between dispatch and delivery). */
  tripDays: number;
  /** Trucks in service × days. */
  capacityDays: number;
  pct: number;
}

/**
 * Days worked ÷ days available over the trailing `days` (default 30, today
 * included): a truck-day counts when the truck was on a trip at any time
 * that Oman calendar day.
 */
export function fleetUtilizationTrailing(data: LogisticsData, days = 30, now: number = Date.now()): TrailingUtilization {
  const lastDay = toOmanDate(now);
  const firstDay = toOmanDate(now - (days - 1) * DAY_MS);
  const trucks = new Set(data.vehicles.filter((v) => v.kind === 'truck' && v.status !== 'out_of_service').map((v) => v.id));
  const worked = new Set<string>();
  for (const trip of data.trips) {
    if (!trip.dispatchedAt || !trip.truckId || !trucks.has(trip.truckId)) continue;
    const endAt = trip.deliveredAt ?? trip.cancelledAt;
    const from = toOmanDate(trip.dispatchedAt);
    const to = endAt ? toOmanDate(Math.min(Date.parse(endAt), now)) : lastDay;
    if (to < firstDay || from > lastDay) continue;
    let cursor = Date.parse(`${from < firstDay ? firstDay : from}T00:00:00Z`);
    const end = Date.parse(`${to > lastDay ? lastDay : to}T00:00:00Z`);
    for (; cursor <= end; cursor += DAY_MS) worked.add(`${trip.truckId}:${cursor}`);
  }
  const capacityDays = trucks.size * days;
  return { days, tripDays: worked.size, capacityDays, pct: capacityDays ? (worked.size / capacityDays) * 100 : 0 };
}

/* ---------------------------- assignment & dispatch ------------------------ */

/** Usable payload of a truck, or of a tractor head with its trailer (the smaller of the two ratings). */
export function payloadCapacityTons(truck: Vehicle, trailer?: Vehicle | null): number {
  if (trailer) return truck.capacityTons > 0 ? Math.min(truck.capacityTons, trailer.capacityTons) : trailer.capacityTons;
  return truck.type === 'tractor_head' ? 0 : truck.capacityTons;
}

/** Default allowance for a trip of `distanceKm` under the driver's rule. */
export function defaultDriverAllowance(driver: Pick<Driver, 'allowance'>, distanceKm: number): Baisa {
  return driver.allowance.perTrip + roundBaisa(driver.allowance.perKm * Math.max(0, distanceKm));
}

/** A truck, trailer and driver considered for a trip (any may be missing). */
export interface TripAssignment {
  truckId: string | null;
  trailerId: string | null;
  driverId: string | null;
}

/**
 * Everything that would stop `trip` from being dispatched with the given
 * truck / trailer / driver, as of `today`. Use it to annotate the options in
 * an assignment dialog — each issue names its `subject`, so a truck option
 * shows only `issues.filter((i) => i.subject === 'truck')`.
 * `dispatchReadiness` applies it to the trip's own assignment and
 * `dispatchTrip` enforces it.
 *
 * Gate passes are checked for the origin as well as the destination: a truck
 * collecting from Sohar Port needs the Sohar pass just like one delivering
 * there. Gate-pass issues (and a driver's lapsed port pass) are the only
 * `overridable` ones.
 */
export function assignmentIssues(
  data: LogisticsData,
  trip: Pick<Trip, 'originId' | 'destinationId' | 'cargo'>,
  assignment: TripAssignment,
  today: ISODate = todayISO(),
): DispatchIssue[] {
  const issues: DispatchIssue[] = [];
  type Subject = DispatchIssue['subject'];
  const block = (subject: Subject, code: DispatchIssue['code'], detail: DispatchIssue['detail'] = {}) =>
    issues.push({ code, subject, overridable: false, detail });
  const soft = (subject: Subject, code: DispatchIssue['code'], detail: DispatchIssue['detail'] = {}) =>
    issues.push({ code, subject, overridable: true, detail });

  const truck = assignment.truckId ? data.vehicles.find((v) => v.id === assignment.truckId && v.kind === 'truck') : undefined;
  const trailer = assignment.trailerId ? data.vehicles.find((v) => v.id === assignment.trailerId && v.kind === 'trailer') : undefined;
  const driver = assignment.driverId ? data.drivers.find((d) => d.id === assignment.driverId) : undefined;
  const stops = gatedStops(trip.originId, trip.destinationId);

  if (!truck) block('trip', 'truck_required');
  if (!driver) block('trip', 'driver_required');

  if (truck) {
    const needsTrailer = truck.type === 'tractor_head';
    if (needsTrailer && !trailer) block('truck', 'trailer_required');
    if (!needsTrailer && assignment.trailerId) block('trailer', 'trailer_not_supported');
    if (truck.status !== 'available') block('truck', 'truck_unavailable');

    const mulkiya = currentDocument(truck, 'mulkiya');
    if (!mulkiya || daysLeftOn(mulkiya.expiryDate, today) < 0) {
      block('truck', 'mulkiya_expired', { documentType: 'mulkiya', ...(mulkiya ? { expiryDate: mulkiya.expiryDate } : {}) });
    }
    const insurance = currentDocument(truck, 'insurance');
    if (!insurance || daysLeftOn(insurance.expiryDate, today) < 0) {
      block('truck', 'insurance_expired', { documentType: 'insurance', ...(insurance ? { expiryDate: insurance.expiryDate } : {}) });
    }

    if (!needsTrailer || trailer) {
      const capacityTons = payloadCapacityTons(truck, trailer);
      if (trip.cargo.weightTons > capacityTons) block('truck', 'overweight', { capacityTons, weightTons: trip.cargo.weightTons });
    }

    for (const stop of stops) {
      const pass = currentDocument(truck, stop.documentType);
      if (!pass) soft('truck', 'gate_pass_missing', { documentType: stop.documentType, locationId: stop.locationId });
      else if (daysLeftOn(pass.expiryDate, today) < 0) {
        soft('truck', 'gate_pass_expired', { documentType: stop.documentType, locationId: stop.locationId, expiryDate: pass.expiryDate });
      }
    }
  }

  if (trailer) {
    if (trailer.status !== 'available') block('trailer', 'trailer_unavailable');
    const mulkiya = currentDocument(trailer, 'mulkiya');
    if (!mulkiya || daysLeftOn(mulkiya.expiryDate, today) < 0) {
      block('trailer', 'trailer_mulkiya_expired', { documentType: 'mulkiya', ...(mulkiya ? { expiryDate: mulkiya.expiryDate } : {}) });
    }
  }

  if (driver) {
    if (driver.status === 'on_trip') block('driver', 'driver_busy');
    else if (driver.status === 'on_leave') block('driver', 'driver_unavailable');
    if (daysLeftOn(driver.licenseExpiry, today) < 0) block('driver', 'license_expired', { expiryDate: driver.licenseExpiry });
    // A driver with no port pass on record is not checked; one whose recorded pass has lapsed is.
    if (stops.length && driver.portPassExpiry && daysLeftOn(driver.portPassExpiry, today) < 0) {
      soft('driver', 'driver_port_pass_expired', { locationId: stops[0].locationId, expiryDate: driver.portPassExpiry });
    }
  }
  return issues;
}

/** The pre-dispatch checklist of a trip (see `dispatchReadiness`). */
export interface DispatchReadiness {
  issues: DispatchIssue[];
  /** Issues nobody can override. */
  blocking: DispatchIssue[];
  /** Issues a logistics manager may override. */
  overridable: DispatchIssue[];
  /** No issue at all — anyone allowed to dispatch can dispatch. */
  ready: boolean;
  /** Only overridable issues remain — a manager can dispatch with `{ override: true }`. */
  readyWithOverride: boolean;
}

/** Pre-dispatch checklist for a booked trip with its current assignment. */
export function dispatchReadiness(data: LogisticsData, trip: Trip, today: ISODate = todayISO()): DispatchReadiness {
  const issues = assignmentIssues(data, trip, trip, today);
  const blocking = issues.filter((issue) => !issue.overridable);
  const overridable = issues.filter((issue) => issue.overridable);
  return { issues, blocking, overridable, ready: issues.length === 0, readyWithOverride: blocking.length === 0 };
}

/** A truck, trailer or driver offered for a trip, with what would stop it (see `assignmentCandidates`). */
export interface AssignmentCandidate<T> {
  record: T;
  /** Issues about this candidate alone (availability, documents, payload, gate passes). */
  issues: DispatchIssue[];
  /** `true` when an issue nobody can override rules the candidate out. */
  blocked: boolean;
}

/** The pick-lists of an assignment dialog (see `assignmentCandidates`). */
export interface AssignmentCandidates {
  trucks: AssignmentCandidate<Vehicle>[];
  trailers: AssignmentCandidate<Vehicle>[];
  drivers: AssignmentCandidate<Driver>[];
}

/**
 * Every truck, trailer and driver as a candidate for `trip`, each with the
 * issues that concern it alone — so an assignment dialog can offer the usable
 * ones first and say why the others are not: not available, Mulkiya /
 * insurance / licence expired, cargo too heavy, gate pass missing. Candidates
 * with nothing against them come first, then those that need the manager's
 * override (a gate or port pass), then the blocked ones; within each group by
 * fleet / staff number.
 *
 * The combined check (a tractor head with its trailer, the payload of the
 * pair) is still `assignmentIssues` with the final selection. Works for a
 * shipment that is not saved yet: pass its route and cargo.
 */
export function assignmentCandidates(
  data: LogisticsData,
  trip: Pick<Trip, 'originId' | 'destinationId' | 'cargo'>,
  today: ISODate = todayISO(),
): AssignmentCandidates {
  const none: TripAssignment = { truckId: null, trailerId: null, driverId: null };
  // A clean pick first, then one that needs the manager's override, then the blocked ones.
  const rank = <T>(candidate: AssignmentCandidate<T>) => (candidate.blocked ? 2 : candidate.issues.length > 0 ? 1 : 0);
  const order = <T extends { code: string }>(a: AssignmentCandidate<T>, b: AssignmentCandidate<T>) =>
    rank(a) - rank(b) || a.record.code.localeCompare(b.record.code, undefined, { numeric: true });
  const candidate = <T>(record: T, issues: DispatchIssue[]): AssignmentCandidate<T> => ({
    record,
    issues,
    blocked: issues.some((issue) => !issue.overridable),
  });

  const trucks: AssignmentCandidate<Vehicle>[] = [];
  const trailers: AssignmentCandidate<Vehicle>[] = [];
  for (const vehicle of data.vehicles) {
    if (vehicle.kind === 'truck') {
      // A tractor head is offered without its trailer here, so "needs a trailer" is not held against it.
      const issues = assignmentIssues(data, trip, { ...none, truckId: vehicle.id }, today).filter(
        (issue) => issue.subject === 'truck' && issue.code !== 'trailer_required',
      );
      trucks.push(candidate(vehicle, issues));
    } else {
      const issues = assignmentIssues(data, trip, { ...none, trailerId: vehicle.id }, today).filter((issue) => issue.subject === 'trailer');
      if (trip.cargo.weightTons > vehicle.capacityTons) {
        issues.push({ code: 'overweight', subject: 'trailer', overridable: false, detail: { capacityTons: vehicle.capacityTons, weightTons: trip.cargo.weightTons } });
      }
      trailers.push(candidate(vehicle, issues));
    }
  }
  const drivers = data.drivers.map((driver) =>
    candidate(driver, assignmentIssues(data, trip, { ...none, driverId: driver.id }, today).filter((issue) => issue.subject === 'driver')),
  );
  return { trucks: trucks.sort(order), trailers: trailers.sort(order), drivers: drivers.sort(order) };
}

/* --------------------------------- tracking ------------------------------- */

/** Path of the public tracking page for a waybill — the content of the QR code on the printed waybill. */
export function trackingPath(trip: Pick<Trip, 'trackingCode'>): string {
  return `/track/${trip.trackingCode}`;
}

/** Look a trip up by its public tracking code (case-insensitive, surrounding spaces ignored). */
export function findTripByTrackingCode(data: LogisticsData, code: string | null | undefined): Trip | undefined {
  const needle = (code ?? '').trim().toUpperCase();
  if (!needle) return undefined;
  return data.trips.find((trip) => trip.trackingCode.toUpperCase() === needle);
}

/** Look a trip up by its waybill number (case-insensitive, surrounding spaces ignored). */
export function findTripByWaybillNo(data: LogisticsData, waybillNo: string | null | undefined): Trip | undefined {
  const needle = (waybillNo ?? '').trim().toUpperCase();
  if (!needle) return undefined;
  return data.trips.find((trip) => trip.waybillNo.toUpperCase() === needle);
}

/** Estimated progress of a trip along its route. */
export interface TripProgress {
  /** 0–100 along the route. */
  pct: number;
  /** Last node the truck was recorded at. */
  lastLocationId: string | null;
  /** Estimated position on the schematic corridor map (`null` when the route is unknown). */
  position: { x: number; y: number } | null;
}

/**
 * Estimated progress of a trip along its route: snapped to the last recorded
 * checkpoint and, while in transit, advanced by the driving time since.
 */
export function tripProgress(trip: Trip, now: number = Date.now()): TripProgress {
  const route = routeBetween(trip.originId, trip.destinationId);
  const path = route?.path ?? [];
  const totalKm = route?.km ?? 0;
  const kmAt = new Map<string, number>();
  let runningKm = 0;
  path.forEach((id, index) => {
    if (index > 0) runningKm += routeBetween(path[index - 1], id)?.km ?? 0;
    kmAt.set(id, runningKm);
  });

  let fraction = 0;
  let movingSince: number | null = null;
  let lastLocationId: string | null = null;
  const advance = (until: number) => {
    if (movingSince !== null && route && route.hours > 0) {
      fraction = Math.min(0.97, fraction + Math.max(0, until - movingSince) / HOUR_MS / route.hours);
    }
    movingSince = null;
  };
  for (const event of trip.statusHistory) {
    const at = Date.parse(event.at);
    advance(at);
    if (event.locationId) {
      lastLocationId = event.locationId;
      const km = kmAt.get(event.locationId);
      if (km !== undefined && totalKm > 0) fraction = km / totalKm;
    }
    if (event.status === 'in_transit') movingSince = at;
    if (event.status === 'delivered') fraction = 1;
  }
  if (trip.status === 'in_transit') advance(now);
  // Only a proof of delivery completes a trip: a truck waiting at the destination gate shows 97%.
  fraction = trip.status === 'delivered' ? 1 : Math.min(fraction, 0.97);

  let position: TripProgress['position'] = null;
  if (path.length) {
    const targetKm = fraction * totalKm;
    let index = 0;
    while (index < path.length - 2 && (kmAt.get(path[index + 1]) ?? 0) < targetKm) index += 1;
    const from = getLocation(path[index]);
    const to = getLocation(path[Math.min(index + 1, path.length - 1)]);
    if (from && to) {
      const startKm = kmAt.get(from.id) ?? 0;
      const legKm = (kmAt.get(to.id) ?? startKm) - startKm;
      const t = legKm > 0 ? Math.min(1, Math.max(0, (targetKm - startKm) / legKm)) : 0;
      position = { x: Math.round((from.x + (to.x - from.x) * t) * 10) / 10, y: Math.round((from.y + (to.y - from.y) * t) * 10) / 10 };
    }
  }
  return { pct: Math.round(fraction * 1000) / 10, lastLocationId, position };
}

/**
 * Estimated arrival of a trip, as distinct from the promised delivery time:
 * for a truck on the road, now plus the driving time left on its route (the
 * route table's typical hours × the share of the route still ahead, see
 * `tripProgress`); for a trip that has not left yet, the later of now and the
 * pickup time plus the whole driving time. A delivered trip gives its
 * delivery time; a cancelled trip or an unknown route gives `null`. Rounded up
 * to the minute.
 */
export function tripEta(trip: Trip, now: number = Date.now()): ISODateTime | null {
  if (trip.status === 'delivered') return trip.deliveredAt;
  if (trip.status === 'cancelled') return null;
  const route = routeBetween(trip.originId, trip.destinationId);
  if (!route || !(route.hours > 0)) return null;
  const onRoad = trip.status === 'in_transit' || trip.status === 'at_checkpoint';
  const start = onRoad ? now : Math.max(now, Date.parse(trip.pickupAt));
  const share = onRoad ? Math.max(0, 1 - tripProgress(trip, now).pct / 100) : 1;
  return new Date(Math.ceil((start + share * route.hours * HOUR_MS) / 60_000) * 60_000).toISOString();
}

/** A corridor node as shown on the public tracking page. */
export interface PublicPlace {
  id: string;
  name_ar: string;
  name_en: string;
  kind: LocationKind;
  x: number;
  y: number;
}

/** One status step on the public tracking page: what, when and where — never who or why. */
export interface PublicTrackingEvent {
  status: TripStatus;
  at: ISODateTime;
  place: PublicPlace | null;
}

/** What the public tracking page may show for a waybill. */
export interface PublicTrackingView {
  waybillNo: string;
  status: TripStatus;
  origin: PublicPlace | null;
  destination: PublicPlace | null;
  /** Route nodes from origin to destination, for the corridor map. */
  path: PublicPlace[];
  distanceKm: number;
  pickupAt: ISODateTime;
  /** Estimated time of arrival: the promised delivery time. */
  eta: ISODateTime;
  deliveredAt: ISODateTime | null;
  /** Name of the person who signed for the goods, once delivered — the name only, never an ID, a phone number or the signature. */
  receivedBy: { name_ar: string; name_en: string } | null;
  /** Still on the way after the promised time. */
  delayed: boolean;
  progressPct: number;
  position: { x: number; y: number } | null;
  lastPlace: PublicPlace | null;
  history: PublicTrackingEvent[];
}

function publicPlace(id: string | null | undefined): PublicPlace | null {
  const location = getLocation(id);
  if (!location) return null;
  return { id: location.id, name_ar: location.name_ar, name_en: location.name_en, kind: location.kind, x: location.x, y: location.y };
}

/**
 * The publicly safe projection of a trip for `/track/<code>`: waybill number,
 * status steps with places and times, origin, destination, ETA and — once
 * delivered — the name of the person who signed for the goods. It carries no
 * prices, no client or party details, no cargo, no staff names, no notes, no
 * receiver ID / phone / signature and no vehicle or driver identity.
 */
export function publicTrackingView(trip: Trip, now: number = Date.now()): PublicTrackingView {
  const progress = tripProgress(trip, now);
  return {
    waybillNo: trip.waybillNo,
    status: trip.status,
    origin: publicPlace(trip.originId),
    destination: publicPlace(trip.destinationId),
    path: (routeBetween(trip.originId, trip.destinationId)?.path ?? [])
      .map((id) => publicPlace(id))
      .filter((place): place is PublicPlace => place !== null),
    distanceKm: trip.distanceKm,
    pickupAt: trip.pickupAt,
    eta: trip.promisedDeliveryAt,
    deliveredAt: trip.deliveredAt,
    receivedBy: trip.status === 'delivered' && trip.pod ? { name_ar: trip.pod.receiverName_ar, name_en: trip.pod.receiverName_en } : null,
    delayed: isTripDelayed(trip, now),
    progressPct: progress.pct,
    position: progress.position,
    lastPlace: publicPlace(progress.lastLocationId),
    history: trip.statusHistory.map((event) => ({ status: event.status, at: event.at, place: publicPlace(event.locationId) })),
  };
}

/* ------------------------------ trip resources ----------------------------- */

export interface TripResources {
  truck: Vehicle | undefined;
  trailer: Vehicle | undefined;
  driver: Driver | undefined;
}

/** Resolve a trip's truck, trailer and driver records. */
export function tripResources(data: LogisticsData, trip: Pick<Trip, 'truckId' | 'trailerId' | 'driverId'>): TripResources {
  return {
    truck: trip.truckId ? data.vehicles.find((v) => v.id === trip.truckId) : undefined,
    trailer: trip.trailerId ? data.vehicles.find((v) => v.id === trip.trailerId) : undefined,
    driver: trip.driverId ? data.drivers.find((d) => d.id === trip.driverId) : undefined,
  };
}

/** The open trip (dispatched / in transit / at checkpoint) each vehicle and driver is on, keyed by their id. */
export function currentTripByResource(data: LogisticsData): Map<string, Trip> {
  const map = new Map<string, Trip>();
  for (const trip of data.trips) {
    if (!isActiveTrip(trip)) continue;
    for (const id of [trip.truckId, trip.trailerId, trip.driverId]) if (id) map.set(id, trip);
  }
  return map;
}

/** Trips of one client, vehicle (truck or trailer) or driver, newest pickup first. */
export function tripsOf(data: LogisticsData, by: { clientId?: string; vehicleId?: string; driverId?: string }): Trip[] {
  return data.trips
    .filter(
      (trip) =>
        (!by.clientId || trip.clientId === by.clientId) &&
        (!by.vehicleId || trip.truckId === by.vehicleId || trip.trailerId === by.vehicleId) &&
        (!by.driverId || trip.driverId === by.driverId),
    )
    .sort((a, b) => b.pickupAt.localeCompare(a.pickupAt));
}

/**
 * Trips a fuel fill of this truck can be linked to (`addFuelLog({ tripId })`):
 * the truck's trips that are on the road or delivered, newest pickup first.
 * Booked and cancelled trips are left out — `addFuelLog` refuses them.
 */
export function fuelLinkableTrips(data: LogisticsData, vehicleId: string): Trip[] {
  return data.trips
    .filter((trip) => trip.truckId === vehicleId && (isActiveTrip(trip) || trip.status === 'delivered'))
    .sort((a, b) => b.pickupAt.localeCompare(a.pickupAt));
}

/** Records by id for a screen that joins trips to clients, vehicles and drivers. */
export function lookups(data: LogisticsData) {
  return {
    clients: indexById(data.clients),
    vehicles: indexById(data.vehicles),
    drivers: indexById(data.drivers),
    trips: indexById(data.trips),
    contracts: indexById(data.contracts),
    invoices: indexById(data.invoices),
  };
}
