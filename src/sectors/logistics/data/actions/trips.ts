/**
 * Trip, dispatch and waybill actions. Each returns `Result<T, ErrorCode>`;
 * a success updates the store, posts to the ledger where money is incurred
 * and writes exactly one audit entry.
 */
import { verifyManagerPin } from '@/core/auth';
import { nowISO, todayISO, toOmanDate } from '@/core/date';
import { postLedgerMany } from '@/core/ledger';
import { uid } from '@/core/lib/ids';
import { nextDocNumber } from '@/core/numbering';
import { err, ok, type Baisa, type ISODateTime, type Result } from '@/core/types';
import type {
  AdvanceTripError,
  AssignTripError,
  CancelTripError,
  CreateTripError,
  DispatchTripError,
  RecordPodError,
  TripCostsError,
  TripInputError,
  UpdateTripError,
} from '../errors';
import { tripCostPostings } from '../ledger';
import { defaultGateFees, getLocation, routeDistance } from '../locations';
import { isContractActiveOn } from '../selectors/finance';
import { defaultDriverAllowance, dispatchReadiness } from '../selectors/operations';
import { useLogistics } from '../state';
import {
  CARGO_TYPES,
  PACKAGE_UNITS,
  POD_CONDITIONS,
  type Cargo,
  type CargoType,
  type LogisticsData,
  type PackageUnit,
  type Party,
  type PodCondition,
  type TextInput,
  type Trip,
  type TripCosts,
  type TripStatus,
  type TripStatusEvent,
} from '../types';
import { actorId, bilingual, can, isInstant, isMoney, isNonNegative, isPositive, pair, record } from './shared';

/* ---------------------------------- inputs --------------------------------- */

export interface PartyInput {
  name_ar?: string;
  name_en?: string;
  phone?: string;
  address_ar?: string;
  address_en?: string;
}

/** Cargo as entered. Give the description in at least one language. */
export interface CargoInput {
  description_ar?: string;
  description_en?: string;
  type: CargoType;
  weightTons: number;
  volumeCbm?: number;
  packages?: number;
  packageUnit?: PackageUnit;
}

/** Input of `createTrip`. */
export interface NewTripInput {
  clientId: string;
  /** Run the trip under one of the client's monthly contracts (it is then billed by the contract, not by waybill). */
  contractId?: string | null;
  shipper: PartyInput;
  consignee: PartyInput;
  originId: string;
  destinationId: string;
  /** Defaults to the shortest route in the corridor table. */
  distanceKm?: number;
  cargo: CargoInput;
  pickupAt: ISODateTime;
  promisedDeliveryAt: ISODateTime;
  /** Freight charge net of VAT. Ignored (0) for a contract trip. */
  freightCharge?: Baisa;
  /** Defaults to the typical gate / port / border fees of the origin and destination. */
  gateFees?: Baisa;
  otherCosts?: Baisa;
  notes?: TextInput;
}

/** Fields of a trip that `updateTrip` can change (charges and costs go through `updateTripCosts`). */
export interface TripPatch {
  clientId?: string;
  contractId?: string | null;
  shipper?: PartyInput;
  consignee?: PartyInput;
  originId?: string;
  destinationId?: string;
  distanceKm?: number;
  cargo?: Partial<CargoInput>;
  pickupAt?: ISODateTime;
  promisedDeliveryAt?: ISODateTime;
  notes?: TextInput;
}

/** Input of `assignTrip`. */
export interface AssignmentInput {
  truckId: string;
  trailerId?: string | null;
  driverId: string;
  /** Defaults to the driver's allowance rule for the trip distance. */
  driverAllowance?: Baisa;
}

/** Proof of delivery as captured from the receiver. */
export interface PodInput {
  /** Receiver's name as signed (typed once, or in both languages). */
  receiverName: TextInput;
  receiverId?: string;
  receiverPhone?: string;
  /** Signature image data URL from the signature pad. */
  signature?: string | null;
  /** When the goods were received. Defaults to now. */
  receivedAt?: ISODateTime;
  /** Defaults to `good`. */
  condition?: PodCondition;
  remarks?: TextInput;
}

/** Input of `updateTripCosts` — only the amounts given are changed. */
export interface TripCostsPatch {
  freightCharge?: Baisa;
  driverAllowance?: Baisa;
  gateFees?: Baisa;
  otherCosts?: Baisa;
}

/* --------------------------------- helpers --------------------------------- */

const MAX_SIGNATURE_LENGTH = 400_000;
const TRACKING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A 10-character token from an unambiguous alphabet (about 50 bits) — not guessable from the waybill number. */
function newTrackingCode(taken: ReadonlySet<string>): string {
  for (;;) {
    const bytes = new Uint8Array(10);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    const code = Array.from(bytes, (byte) => TRACKING_ALPHABET[byte % TRACKING_ALPHABET.length]).join('');
    if (!taken.has(code)) return code;
  }
}

function toParty(input: PartyInput | undefined): Party | null {
  const name = pair(input?.name_ar, input?.name_en);
  if (!name.ar) return null;
  const address = pair(input?.address_ar, input?.address_en);
  return { name_ar: name.ar, name_en: name.en, phone: (input?.phone ?? '').trim(), address_ar: address.ar, address_en: address.en };
}

function toCargo(input: CargoInput | null | undefined): Result<Cargo, TripInputError> {
  if (!input || typeof input !== 'object') return err('cargo_required');
  const description = pair(input.description_ar, input.description_en);
  if (!description.ar) return err('cargo_required');
  if (!CARGO_TYPES.includes(input.type)) return err('invalid_cargo');
  if (!isPositive(input.weightTons)) return err('invalid_weight');
  const volumeCbm = input.volumeCbm ?? 0;
  const packages = input.packages ?? 0;
  const packageUnit = input.packageUnit ?? 'pieces';
  if (!isNonNegative(volumeCbm) || !isNonNegative(packages) || !Number.isInteger(packages) || !PACKAGE_UNITS.includes(packageUnit)) {
    return err('invalid_cargo');
  }
  return ok({
    description_ar: description.ar,
    description_en: description.en,
    type: input.type,
    weightTons: input.weightTons,
    volumeCbm,
    packages,
    packageUnit,
  });
}

interface TripCore {
  clientId: string;
  contractId: string | null;
  shipper: Party;
  consignee: Party;
  originId: string;
  destinationId: string;
  distanceKm: number;
  cargo: Cargo;
  pickupAt: ISODateTime;
  promisedDeliveryAt: ISODateTime;
}

/** Validate the commercial and routing part of a trip (shared by create and update). */
function resolveTripCore(data: LogisticsData, input: NewTripInput): Result<TripCore, TripInputError> {
  const client = data.clients.find((c) => c.id === input.clientId);
  if (!client) return err('client_not_found');
  if (!client.active) return err('client_inactive');

  const shipper = toParty(input.shipper);
  if (!shipper) return err('shipper_required');
  const consignee = toParty(input.consignee);
  if (!consignee) return err('consignee_required');

  if (!getLocation(input.originId) || !getLocation(input.destinationId) || input.originId === input.destinationId) return err('invalid_route');
  const distanceKm = input.distanceKm ?? routeDistance(input.originId, input.destinationId);
  if (!isPositive(distanceKm)) return err('invalid_route');

  const cargo = toCargo(input.cargo);
  if (!cargo.ok) return cargo;

  if (!isInstant(input.pickupAt) || !isInstant(input.promisedDeliveryAt)) return err('invalid_schedule');
  if (Date.parse(input.promisedDeliveryAt) < Date.parse(input.pickupAt)) return err('invalid_schedule');

  let contractId: string | null = null;
  if (input.contractId) {
    const contract = data.contracts.find((c) => c.id === input.contractId);
    if (!contract) return err('contract_not_found');
    if (contract.clientId !== client.id) return err('contract_client_mismatch');
    if (!isContractActiveOn(contract, toOmanDate(input.pickupAt))) return err('contract_not_active');
    contractId = contract.id;
  }

  return ok({
    clientId: client.id,
    contractId,
    shipper,
    consignee,
    originId: input.originId,
    destinationId: input.destinationId,
    distanceKm: Math.round(distanceKm * 10) / 10,
    cargo: cargo.value,
    pickupAt: new Date(input.pickupAt).toISOString(),
    promisedDeliveryAt: new Date(input.promisedDeliveryAt).toISOString(),
  });
}

function event(status: TripStatus, at: ISODateTime, note: TextInput | undefined, locationId: string | null): TripStatusEvent {
  const text = bilingual(note);
  return { status, at, by: actorId(), note_ar: text.ar, note_en: text.en, locationId };
}

const replaceTrip = (trips: readonly Trip[], next: Trip): Trip[] => trips.map((trip) => (trip.id === next.id ? next : trip));

/** Odometers are kept to one decimal so repeated additions never drift (`100645.90000000001`). */
const roundKm = (km: number) => Math.round(km * 10) / 10;

/** Free a trip's truck, trailer and driver (optionally adding the distance run to the odometers). */
function releaseResources(data: LogisticsData, trip: Trip, addKm: number): Pick<LogisticsData, 'vehicles' | 'drivers'> {
  const inWorkshop = new Set(data.maintenanceJobs.filter((job) => job.status === 'open').map((job) => job.vehicleId));
  return {
    vehicles: data.vehicles.map((vehicle) => {
      if (vehicle.id !== trip.truckId && vehicle.id !== trip.trailerId) return vehicle;
      return {
        ...vehicle,
        status: vehicle.status === 'on_trip' ? (inWorkshop.has(vehicle.id) ? 'in_workshop' : 'available') : vehicle.status,
        odometerKm: roundKm(vehicle.odometerKm + addKm),
      };
    }),
    drivers: data.drivers.map((driver) =>
      driver.id === trip.driverId && driver.status === 'on_trip' ? { ...driver, status: 'available' as const } : driver,
    ),
  };
}

/* ---------------------------------- actions -------------------------------- */

/**
 * Book a shipment: validates parties, cargo, route and schedule, defaults the
 * distance from the corridor table and the gate fees from the nodes, issues
 * the waybill number and the public tracking code. Status `booked`.
 */
export function createTrip(input: NewTripInput): Result<Trip, CreateTripError> {
  if (!can('trips')) return err('forbidden');
  if (!input || typeof input !== 'object') return err('client_not_found');
  const data = useLogistics.getState();
  const core = resolveTripCore(data, input);
  if (!core.ok) return core;
  const freightCharge = core.value.contractId ? 0 : (input.freightCharge ?? 0);
  const gateFees = input.gateFees ?? defaultGateFees(core.value.originId, core.value.destinationId);
  const otherCosts = input.otherCosts ?? 0;
  if (!isMoney(freightCharge) || !isMoney(gateFees) || !isMoney(otherCosts)) return err('invalid_amount');

  const now = nowISO();
  const by = actorId();
  const notes = bilingual(input.notes);
  const trip: Trip = {
    id: uid('trip'),
    waybillNo: nextDocNumber('WB'),
    trackingCode: newTrackingCode(new Set(data.trips.map((t) => t.trackingCode))),
    ...core.value,
    truckId: null,
    trailerId: null,
    driverId: null,
    status: 'booked',
    statusHistory: [event('booked', now, undefined, null)],
    dispatchedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    cancelReason_ar: '',
    cancelReason_en: '',
    dispatchOverride: null,
    pod: null,
    freightCharge,
    costs: { driverAllowance: 0, gateFees, otherCosts },
    costsPosted: null,
    invoiceId: null,
    notes_ar: notes.ar,
    notes_en: notes.en,
    createdAt: now,
    createdBy: by,
    updatedAt: now,
    updatedBy: by,
  };
  useLogistics.setState((state) => ({ trips: [...state.trips, trip] }));
  record({
    action: 'create',
    entity: 'trip',
    entityId: trip.waybillNo,
    summary: { en: `Created waybill ${trip.waybillNo}`, ar: `إنشاء بوليصة الشحن ${trip.waybillNo}` },
    meta: { client: trip.clientId, origin: trip.originId, destination: trip.destinationId, freight: trip.freightCharge },
  });
  return ok(trip);
}

/**
 * Edit a trip until it is delivered. The client, contract, route, distance,
 * cargo weight and pickup time can only change while the trip is still
 * `booked` (`trip_locked` afterwards); parties, cargo description, the
 * promised time and notes stay editable on the road. A new route resets the
 * distance and the default gate fees, and re-applies the driver's allowance rule.
 */
export function updateTrip(tripId: string, patch: TripPatch): Result<Trip, UpdateTripError> {
  if (!can('trips')) return err('forbidden');
  patch = patch ?? {};
  const data = useLogistics.getState();
  const trip = data.trips.find((t) => t.id === tripId);
  if (!trip) return err('trip_not_found');
  if (trip.status === 'delivered' || trip.status === 'cancelled') return err('trip_closed');

  const routeChanged =
    (patch.originId !== undefined && patch.originId !== trip.originId) ||
    (patch.destinationId !== undefined && patch.destinationId !== trip.destinationId);
  if (trip.status !== 'booked') {
    const locked =
      routeChanged ||
      (patch.clientId !== undefined && patch.clientId !== trip.clientId) ||
      (patch.contractId !== undefined && patch.contractId !== trip.contractId) ||
      (patch.distanceKm !== undefined && patch.distanceKm !== trip.distanceKm) ||
      (patch.cargo?.weightTons !== undefined && patch.cargo.weightTons !== trip.cargo.weightTons) ||
      (patch.pickupAt !== undefined && Date.parse(patch.pickupAt) !== Date.parse(trip.pickupAt));
    if (locked) return err('trip_locked');
  }

  const core = resolveTripCore(data, {
    clientId: patch.clientId ?? trip.clientId,
    contractId: patch.contractId !== undefined ? patch.contractId : trip.contractId,
    shipper: { ...trip.shipper, ...patch.shipper },
    consignee: { ...trip.consignee, ...patch.consignee },
    originId: patch.originId ?? trip.originId,
    destinationId: patch.destinationId ?? trip.destinationId,
    ...(patch.distanceKm !== undefined ? { distanceKm: patch.distanceKm } : routeChanged ? {} : { distanceKm: trip.distanceKm }),
    cargo: { ...trip.cargo, ...patch.cargo },
    pickupAt: patch.pickupAt ?? trip.pickupAt,
    promisedDeliveryAt: patch.promisedDeliveryAt ?? trip.promisedDeliveryAt,
  });
  if (!core.ok) return core;

  const driver = trip.driverId ? data.drivers.find((d) => d.id === trip.driverId) : undefined;
  const distanceChanged = core.value.distanceKm !== trip.distanceKm;
  const notes = patch.notes !== undefined ? bilingual(patch.notes) : { ar: trip.notes_ar, en: trip.notes_en };
  const updated: Trip = {
    ...trip,
    ...core.value,
    freightCharge: core.value.contractId ? 0 : trip.freightCharge,
    costs: {
      ...trip.costs,
      gateFees: routeChanged ? defaultGateFees(core.value.originId, core.value.destinationId) : trip.costs.gateFees,
      driverAllowance: distanceChanged && driver ? defaultDriverAllowance(driver, core.value.distanceKm) : trip.costs.driverAllowance,
    },
    notes_ar: notes.ar,
    notes_en: notes.en,
    updatedAt: nowISO(),
    updatedBy: actorId(),
  };
  useLogistics.setState((state) => ({ trips: replaceTrip(state.trips, updated) }));
  record({
    action: 'update',
    entity: 'trip',
    entityId: updated.waybillNo,
    summary: { en: `Updated waybill ${updated.waybillNo}`, ar: `تعديل بوليصة الشحن ${updated.waybillNo}` },
  });
  return ok(updated);
}

/**
 * Assign a truck, an optional trailer and a driver to a booked trip. A tractor
 * head needs a trailer; other trucks cannot take one. The driver's allowance
 * is set from his rule unless one is given. Availability and compliance are
 * checked at dispatch (see `assignmentIssues` to preview them).
 */
export function assignTrip(tripId: string, assignment: AssignmentInput): Result<Trip, AssignTripError> {
  if (!can('trips')) return err('forbidden');
  const data = useLogistics.getState();
  const trip = data.trips.find((t) => t.id === tripId);
  if (!trip) return err('trip_not_found');
  if (trip.status !== 'booked') return err('trip_not_booked');
  assignment = assignment ?? ({} as AssignmentInput);
  const truck = data.vehicles.find((v) => v.id === assignment.truckId && v.kind === 'truck');
  if (!truck) return err('truck_not_found');
  const trailerId = assignment.trailerId ?? null;
  const trailer = trailerId ? data.vehicles.find((v) => v.id === trailerId && v.kind === 'trailer') : undefined;
  if (trailerId && !trailer) return err('trailer_not_found');
  const driver = data.drivers.find((d) => d.id === assignment.driverId);
  if (!driver) return err('driver_not_found');
  if (truck.type === 'tractor_head' && !trailer) return err('trailer_required');
  if (truck.type !== 'tractor_head' && trailer) return err('trailer_not_supported');
  const driverAllowance = assignment.driverAllowance ?? defaultDriverAllowance(driver, trip.distanceKm);
  if (!isMoney(driverAllowance)) return err('invalid_amount');

  const updated: Trip = {
    ...trip,
    truckId: truck.id,
    trailerId: trailer?.id ?? null,
    driverId: driver.id,
    costs: { ...trip.costs, driverAllowance },
    updatedAt: nowISO(),
    updatedBy: actorId(),
  };
  useLogistics.setState((state) => ({ trips: replaceTrip(state.trips, updated) }));
  record({
    action: 'update',
    entity: 'trip',
    entityId: updated.waybillNo,
    summary: {
      en: `Assigned ${truck.plate_en} and ${driver.name_en} to waybill ${updated.waybillNo}`,
      ar: `إسناد المركبة ${truck.plate_ar} والسائق ${driver.name_ar} إلى بوليصة الشحن ${updated.waybillNo}`,
    },
    meta: { truck: truck.code, trailer: trailer?.code ?? null, driver: driver.code },
  });
  return ok(updated);
}

/** Clear the truck, trailer and driver of a booked trip. */
export function unassignTrip(tripId: string): Result<Trip, 'forbidden' | 'trip_not_found' | 'trip_not_booked'> {
  if (!can('trips')) return err('forbidden');
  const trip = useLogistics.getState().trips.find((t) => t.id === tripId);
  if (!trip) return err('trip_not_found');
  if (trip.status !== 'booked') return err('trip_not_booked');
  const updated: Trip = {
    ...trip,
    truckId: null,
    trailerId: null,
    driverId: null,
    costs: { ...trip.costs, driverAllowance: 0 },
    updatedAt: nowISO(),
    updatedBy: actorId(),
  };
  useLogistics.setState((state) => ({ trips: replaceTrip(state.trips, updated) }));
  record({
    action: 'update',
    entity: 'trip',
    entityId: updated.waybillNo,
    summary: { en: `Removed the assignment of waybill ${updated.waybillNo}`, ar: `إلغاء إسناد بوليصة الشحن ${updated.waybillNo}` },
  });
  return ok(updated);
}

/**
 * Dispatch a booked trip. Refused (first blocking issue is the error code)
 * when the trip has no truck or driver, the truck or trailer is not
 * available, the truck's Mulkiya or insurance (or the trailer's Mulkiya) is
 * missing or expired, the driver's licence is expired, the driver is on
 * another trip or on leave, or the cargo is heavier than the payload.
 *
 * A gated port / free zone at the origin or destination additionally needs a
 * valid gate pass for that port on the truck (`gate_pass_missing`,
 * `gate_pass_expired`), and a driver whose recorded port pass has lapsed is
 * stopped too (`driver_port_pass_expired`). Only these can be overridden: a
 * logistics manager passes `{ override: true }`; anyone else gets
 * `override_forbidden` — unless a manager approves at the dispatcher's desk
 * by keying in an approval PIN (`{ override: true, managerPin }`, checked
 * with `verifyManagerPin`). The override records the approving manager.
 *
 * On success the truck, trailer and driver go `on_trip`.
 */
export function dispatchTrip(
  tripId: string,
  opts: { override?: boolean; note?: TextInput; managerPin?: string } = {},
): Result<Trip, DispatchTripError> {
  if (!can('trips')) return err('forbidden');
  opts = opts ?? {};
  const data = useLogistics.getState();
  const trip = data.trips.find((t) => t.id === tripId);
  if (!trip) return err('trip_not_found');
  if (trip.status !== 'booked') return err('trip_not_booked');

  const readiness = dispatchReadiness(data, trip, todayISO());
  if (readiness.blocking.length) return err(readiness.blocking[0].code);
  const overridden = readiness.overridable;
  /** Employee id of the manager who approves the override: the signed-in manager, or the one whose PIN was keyed in. */
  let approvedBy: string | null = null;
  if (overridden.length) {
    if (!opts.override) return err(overridden[0].code);
    if (can('approve')) approvedBy = actorId();
    else if (typeof opts.managerPin === 'string') approvedBy = verifyManagerPin('logistics', opts.managerPin)?.employeeId ?? null;
    if (!approvedBy) return err('override_forbidden');
  }

  const now = nowISO();
  const by = actorId();
  const updated: Trip = {
    ...trip,
    status: 'dispatched',
    dispatchedAt: now,
    dispatchOverride: approvedBy ? { by: approvedBy, at: now, issues: overridden.map((issue) => issue.code) } : null,
    statusHistory: [...trip.statusHistory, event('dispatched', now, opts.note, trip.originId)],
    updatedAt: now,
    updatedBy: by,
  };
  useLogistics.setState((state) => ({
    trips: replaceTrip(state.trips, updated),
    vehicles: state.vehicles.map((vehicle) =>
      vehicle.id === updated.truckId || vehicle.id === updated.trailerId ? { ...vehicle, status: 'on_trip' as const } : vehicle,
    ),
    drivers: state.drivers.map((driver) => (driver.id === updated.driverId ? { ...driver, status: 'on_trip' as const } : driver)),
  }));
  record(
    overridden.length
      ? {
          action: 'approve',
          entity: 'trip',
          entityId: updated.waybillNo,
          summary: {
            en: `Dispatched waybill ${updated.waybillNo} with a manager override`,
            ar: `إرسال بوليصة الشحن ${updated.waybillNo} بموافقة المدير`,
          },
          meta: { override: true, issues: overridden.map((issue) => issue.code).join(','), approvedBy },
        }
      : {
          action: 'status',
          entity: 'trip',
          entityId: updated.waybillNo,
          summary: { en: `Dispatched waybill ${updated.waybillNo}`, ar: `إرسال بوليصة الشحن ${updated.waybillNo}` },
          meta: { status: 'dispatched' },
        },
  );
  return ok(updated);
}

const LEGAL_STEPS: Partial<Record<TripStatus, readonly TripStatus[]>> = {
  dispatched: ['in_transit'],
  in_transit: ['at_checkpoint'],
  at_checkpoint: ['in_transit'],
};

/**
 * Move a trip along the pipeline: `dispatched → in_transit`, then
 * `in_transit ⇄ at_checkpoint` any number of times. Booking, dispatch,
 * delivery and cancellation have their own actions: asking for `delivered`
 * returns `pod_required`, every other jump `illegal_transition`.
 */
export function advanceTrip(
  tripId: string,
  status: TripStatus,
  opts: { note?: TextInput; locationId?: string | null } = {},
): Result<Trip, AdvanceTripError> {
  if (!can('trips')) return err('forbidden');
  opts = opts ?? {};
  const trip = useLogistics.getState().trips.find((t) => t.id === tripId);
  if (!trip) return err('trip_not_found');
  if (status === 'delivered' && (trip.status === 'in_transit' || trip.status === 'at_checkpoint')) return err('pod_required');
  if (!LEGAL_STEPS[trip.status]?.includes(status)) return err('illegal_transition');
  const locationId = opts.locationId ?? null;
  if (locationId && !getLocation(locationId)) return err('location_not_found');

  const now = nowISO();
  // A truck on the road has its load: leaving before the planned pickup time means the goods were picked up
  // earlier than planned, so the pickup is recorded as now (it can never fall after the departure or the delivery).
  const pickedUpEarly = Date.parse(now) < Date.parse(trip.pickupAt);
  const updated: Trip = {
    ...trip,
    ...(pickedUpEarly ? { pickupAt: now } : {}),
    status,
    statusHistory: [...trip.statusHistory, event(status, now, opts.note, locationId)],
    updatedAt: now,
    updatedBy: actorId(),
  };
  useLogistics.setState((state) => ({ trips: replaceTrip(state.trips, updated) }));
  const place = getLocation(locationId);
  record({
    action: 'status',
    entity: 'trip',
    entityId: updated.waybillNo,
    summary:
      status === 'at_checkpoint'
        ? {
            en: `Waybill ${updated.waybillNo} reached a checkpoint${place ? ` (${place.name_en})` : ''}`,
            ar: `وصول بوليصة الشحن ${updated.waybillNo} إلى نقطة توقف${place ? ` (${place.name_ar})` : ''}`,
          }
        : { en: `Waybill ${updated.waybillNo} is in transit`, ar: `بوليصة الشحن ${updated.waybillNo} في الطريق` },
    meta: { status, location: locationId, ...(pickedUpEarly ? { plannedPickupAt: trip.pickupAt } : {}) },
  });
  return ok(updated);
}

/**
 * Record the proof of delivery of a trip that is in transit or at a
 * checkpoint: the trip becomes `delivered`, its truck, trailer and driver are
 * freed, the trip distance is added to the truck and trailer odometers, and
 * the driver allowance, gate / port fees and other costs are posted to the
 * ledger as direct costs under the waybill number.
 */
export function recordPod(tripId: string, input: PodInput): Result<Trip, RecordPodError> {
  if (!can('trips')) return err('forbidden');
  const data = useLogistics.getState();
  const trip = data.trips.find((t) => t.id === tripId);
  if (!trip) return err('trip_not_found');
  if (trip.status !== 'in_transit' && trip.status !== 'at_checkpoint') return err('illegal_transition');
  input = input ?? ({} as PodInput);
  const receiver = bilingual(input.receiverName);
  if (!receiver.ar) return err('receiver_required');

  const now = nowISO();
  const receivedAt = input.receivedAt === undefined ? now : input.receivedAt;
  if (!isInstant(receivedAt)) return err('invalid_received_at');
  const receivedMs = Date.parse(receivedAt);
  const lastStep = trip.statusHistory[trip.statusHistory.length - 1];
  if (receivedMs > Date.parse(now) + 5 * 60_000 || (lastStep && receivedMs < Date.parse(lastStep.at))) return err('invalid_received_at');
  const signature = input.signature ?? null;
  if (signature !== null && (typeof signature !== 'string' || !signature.startsWith('data:image/') || signature.length > MAX_SIGNATURE_LENGTH)) {
    return err('invalid_signature');
  }
  const condition = input.condition ?? 'good';
  if (!POD_CONDITIONS.includes(condition)) return err('invalid_condition');

  const by = actorId();
  const deliveredAt = new Date(receivedMs).toISOString();
  const remarks = bilingual(input.remarks);
  // A trip that left before its planned pickup (recorded before `advanceTrip` moved the pickup) is corrected here:
  // the goods were picked up when the truck first left the origin, and never after they were delivered.
  const departedAt = trip.statusHistory.find((step) => step.status === 'in_transit')?.at;
  const actualPickupAt = receivedMs < Date.parse(trip.pickupAt) ? (departedAt && Date.parse(departedAt) <= receivedMs ? departedAt : deliveredAt) : null;
  const delivered: Trip = {
    ...trip,
    ...(actualPickupAt ? { pickupAt: actualPickupAt } : {}),
    status: 'delivered',
    deliveredAt,
    pod: {
      receiverName_ar: receiver.ar,
      receiverName_en: receiver.en,
      receiverId: (input.receiverId ?? '').trim(),
      receiverPhone: (input.receiverPhone ?? '').trim(),
      signature,
      receivedAt: deliveredAt,
      condition,
      remarks_ar: remarks.ar,
      remarks_en: remarks.en,
      recordedBy: by,
      recordedAt: now,
    },
    costsPosted: { ...trip.costs },
    statusHistory: [...trip.statusHistory, event('delivered', deliveredAt, input.remarks, trip.destinationId)],
    updatedAt: now,
    updatedBy: by,
  };
  const truck = data.vehicles.find((v) => v.id === trip.truckId);
  useLogistics.setState((state) => ({ trips: replaceTrip(state.trips, delivered), ...releaseResources(state, trip, trip.distanceKm) }));
  postLedgerMany(tripCostPostings(delivered, truck));
  record({
    action: 'status',
    entity: 'trip',
    entityId: delivered.waybillNo,
    summary: {
      en: `Recorded proof of delivery for waybill ${delivered.waybillNo} (received by ${receiver.en})`,
      ar: `تسجيل إثبات التسليم لبوليصة الشحن ${delivered.waybillNo} (المستلم: ${receiver.ar})`,
    },
    meta: {
      status: 'delivered',
      condition,
      costs: delivered.costs.driverAllowance + delivered.costs.gateFees + delivered.costs.otherCosts,
      ...(actualPickupAt ? { plannedPickupAt: trip.pickupAt } : {}),
    },
  });
  return ok(delivered);
}

/** Cancel a trip that has not been delivered. A dispatched trip frees its truck, trailer and driver. */
export function cancelTrip(tripId: string, reason: TextInput): Result<Trip, CancelTripError> {
  if (!can('trips')) return err('forbidden');
  const data = useLogistics.getState();
  const trip = data.trips.find((t) => t.id === tripId);
  if (!trip) return err('trip_not_found');
  if (trip.status === 'delivered' || trip.status === 'cancelled') return err('trip_closed');
  const text = bilingual(reason);
  if (!text.ar) return err('reason_required');

  const now = nowISO();
  const cancelled: Trip = {
    ...trip,
    status: 'cancelled',
    cancelledAt: now,
    cancelReason_ar: text.ar,
    cancelReason_en: text.en,
    statusHistory: [...trip.statusHistory, event('cancelled', now, reason, null)],
    updatedAt: now,
    updatedBy: actorId(),
  };
  const wasOnRoad = trip.status !== 'booked';
  useLogistics.setState((state) => ({
    trips: replaceTrip(state.trips, cancelled),
    ...(wasOnRoad ? releaseResources(state, trip, 0) : {}),
  }));
  record({
    action: 'status',
    entity: 'trip',
    entityId: cancelled.waybillNo,
    summary: { en: `Cancelled waybill ${cancelled.waybillNo}`, ar: `إلغاء بوليصة الشحن ${cancelled.waybillNo}` },
    meta: { status: 'cancelled', reason: text.en },
  });
  return ok(cancelled);
}

/**
 * Change a trip's freight charge or its costs (driver allowance, gate / port
 * fees, other costs). The freight charge is frozen once the waybill is
 * invoiced, and a contract trip never carries one. Costs can still be
 * corrected after delivery: the difference is posted to the ledger today
 * under the waybill number.
 */
export function updateTripCosts(tripId: string, patch: TripCostsPatch): Result<Trip, TripCostsError> {
  if (!can('tripCosts')) return err('forbidden');
  const data = useLogistics.getState();
  const trip = data.trips.find((t) => t.id === tripId);
  if (!trip) return err('trip_not_found');
  if (trip.status === 'cancelled') return err('trip_cancelled');
  patch = patch ?? {};
  const freightCharge = patch.freightCharge ?? trip.freightCharge;
  const costs: TripCosts = {
    driverAllowance: patch.driverAllowance ?? trip.costs.driverAllowance,
    gateFees: patch.gateFees ?? trip.costs.gateFees,
    otherCosts: patch.otherCosts ?? trip.costs.otherCosts,
  };
  if (![freightCharge, costs.driverAllowance, costs.gateFees, costs.otherCosts].every(isMoney)) return err('invalid_amount');
  if (freightCharge !== trip.freightCharge) {
    if (trip.invoiceId) return err('trip_invoiced');
    if (trip.contractId) return err('trip_under_contract');
  }

  const delivered = trip.status === 'delivered';
  const posted = trip.costsPosted ?? { driverAllowance: 0, gateFees: 0, otherCosts: 0 };
  const updated: Trip = {
    ...trip,
    freightCharge,
    costs,
    costsPosted: delivered ? { ...costs } : trip.costsPosted,
    updatedAt: nowISO(),
    updatedBy: actorId(),
  };
  useLogistics.setState((state) => ({ trips: replaceTrip(state.trips, updated) }));
  if (delivered) {
    const delta: TripCosts = {
      driverAllowance: costs.driverAllowance - posted.driverAllowance,
      gateFees: costs.gateFees - posted.gateFees,
      otherCosts: costs.otherCosts - posted.otherCosts,
    };
    postLedgerMany(tripCostPostings(updated, data.vehicles.find((v) => v.id === trip.truckId), delta, todayISO()));
  }
  record({
    action: 'update',
    entity: 'trip',
    entityId: updated.waybillNo,
    summary: { en: `Updated the charges of waybill ${updated.waybillNo}`, ar: `تعديل رسوم وتكاليف بوليصة الشحن ${updated.waybillNo}` },
    meta: { freight: freightCharge, driverAllowance: costs.driverAllowance, gateFees: costs.gateFees, otherCosts: costs.otherCosts },
  });
  return ok(updated);
}
