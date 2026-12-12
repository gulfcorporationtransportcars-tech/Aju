/**
 * Fleet, driver, compliance, fuel and workshop actions. Each returns
 * `Result<T, ErrorCode>`; a success updates the store, posts costs to the
 * ledger where they are incurred and writes exactly one audit entry.
 */
import { currentFiscalYear, nowISO, todayISO } from '@/core/date';
import { postLedgerMany } from '@/core/ledger';
import { uid } from '@/core/lib/ids';
import { splitGross, vatOnNet } from '@/core/money';
import { nextDocNumber } from '@/core/numbering';
import { getVatConfig } from '@/core/settings';
import { err, ok, type Baisa, type ISODate, type Result } from '@/core/types';
import type {
  DocumentError,
  DriverError,
  DriverStatusError,
  FuelLogError,
  MaintenanceError,
  RemoveFuelLogError,
  VehicleError,
  VehicleStatusError,
} from '../errors';
import { fuelLogPostings, maintenancePostings } from '../ledger';
import { fuelSeries } from '../selectors/fleet';
import { isActiveTrip } from '../selectors/operations';
import { useLogistics } from '../state';
import {
  DRIVER_DOCUMENT_TYPES,
  LICENSE_CLASSES,
  MAINTENANCE_TYPES,
  VEHICLE_DOCUMENT_TYPES,
  VEHICLE_TYPE_KIND,
  type AllowanceRule,
  type Driver,
  type DriverDocumentType,
  type DriverStatus,
  type FuelLog,
  type LicenseClass,
  type LogisticsData,
  type MaintenanceJob,
  type MaintenanceType,
  type TextInput,
  type Vehicle,
  type VehicleDocument,
  type VehicleDocumentType,
  type VehicleStatus,
  type VehicleType,
} from '../types';
import { actorId, bilingual, can, isISODate, isMoney, isNonNegative, isPositive, pair, record, reverseOrCredit } from './shared';

/* ---------------------------------- inputs --------------------------------- */

export interface VehicleDocumentInput {
  type: VehicleDocumentType;
  number: string;
  issueDate: ISODate;
  expiryDate: ISODate;
}

/** Input of `addVehicle`. */
export interface VehicleInput {
  /** Fleet number; generated (`TR-11`, `TL-06` …) when omitted. */
  code?: string;
  /** Decides whether the record is a truck or a trailer. */
  type: VehicleType;
  plate_ar?: string;
  plate_en?: string;
  /** Display name; defaults to make + model. */
  name_ar?: string;
  name_en?: string;
  make?: string;
  model?: string;
  year?: number;
  capacityTons: number;
  capacityCbm?: number;
  odometerKm?: number;
  serviceIntervalKm?: number;
  lastServiceOdometerKm?: number;
  lastServiceDate?: ISODate | null;
  defaultDriverId?: string | null;
  documents?: VehicleDocumentInput[];
  notes?: TextInput;
}

/** Fields of a vehicle that `updateVehicle` can change. */
export type VehiclePatch = Partial<Omit<VehicleInput, 'documents'>>;

/** Input of `addDriver`. */
export interface DriverInput {
  /** Staff number; generated (`DRV-12` …) when omitted. */
  code?: string;
  name_ar?: string;
  name_en?: string;
  /** ISO country code; defaults to `OM`. */
  nationality?: string;
  phone?: string;
  licenseNo: string;
  licenseClass?: LicenseClass;
  licenseExpiry: ISODate;
  idCardNo?: string;
  idCardExpiry?: ISODate | null;
  portPassExpiry?: ISODate | null;
  allowance?: Partial<AllowanceRule>;
}

/** Fields of a driver that `updateDriver` can change. */
export type DriverPatch = Partial<DriverInput>;

/** Input of `addFuelLog`. */
export interface FuelLogInput {
  vehicleId: string;
  /** Defaults to the linked trip's driver, then to the vehicle's default driver. */
  driverId?: string | null;
  /** Defaults to today. */
  date?: ISODate;
  station?: TextInput;
  litres: number;
  /** Gross amount paid at the pump (VAT inclusive). */
  cost: Baisa;
  odometerKm: number;
  /** Defaults to `true`. */
  fullTank?: boolean;
  /**
   * Link the fill to a trip of the same truck so the trip's margin uses the
   * real fuel cost. The trip must be on the road or delivered
   * (`trip_not_dispatched` otherwise): a booked trip can still change trucks.
   */
  tripId?: string | null;
}

/** What `addFuelLog` returns: the saved log and the consumption it measures. */
export interface FuelLogResult {
  log: FuelLog;
  /** Full-to-full consumption measured by this fill (`null` for a partial or first fill). */
  kmPerLitre: number | null;
  /** The vehicle's trailing average before this fill. */
  trailingAverage: number | null;
  /** Percent below the trailing average (negative = better). */
  dropPct: number | null;
  /** The fill is more than 15% below the trailing average. */
  efficiencyAlert: boolean;
}

/** Input of `addMaintenanceJob`. Give the description in at least one language. */
export interface MaintenanceJobInput {
  vehicleId: string;
  type: MaintenanceType;
  description_ar?: string;
  description_en?: string;
  vendor_ar?: string;
  vendor_en?: string;
  /** Date the job is opened; defaults to today. */
  date?: ISODate;
  /** Defaults to the vehicle's odometer. */
  odometerKm?: number;
  /** Net labour cost (an estimate while the job is open). */
  labourCost?: Baisa;
  /** Net parts cost (an estimate while the job is open). */
  partsCost?: Baisa;
  /** The workshop issues a tax invoice, so input VAT is recorded at completion. Defaults to `true`. */
  vatable?: boolean;
}

/** Fields of an open job card that `updateMaintenanceJob` can change. */
export type MaintenanceJobPatch = Partial<Omit<MaintenanceJobInput, 'vehicleId'>>;

/** Final figures entered when a job card is completed (each defaults to what the job already holds). */
export interface CompleteJobInput {
  labourCost?: Baisa;
  partsCost?: Baisa;
  /** Defaults to today. */
  completedDate?: ISODate;
  odometerKm?: number;
  vatable?: boolean;
}

/* --------------------------------- helpers --------------------------------- */

const replaceById = <T extends { id: string }>(items: readonly T[], next: T): T[] => items.map((item) => (item.id === next.id ? next : item));

function nextCode(existing: readonly string[], prefix: string): string {
  let highest = 0;
  for (const code of existing) {
    if (!code.startsWith(prefix)) continue;
    const n = Number(code.slice(prefix.length));
    if (Number.isInteger(n) && n > highest) highest = n;
  }
  return `${prefix}${String(highest + 1).padStart(2, '0')}`;
}

const plateKey = (plate: string) => plate.replace(/\s+/g, '').toUpperCase();

function toDocument(input: VehicleDocumentInput): VehicleDocument | null {
  if (!VEHICLE_DOCUMENT_TYPES.includes(input.type)) return null;
  if (!isISODate(input.issueDate) || !isISODate(input.expiryDate) || input.issueDate > input.expiryDate) return null;
  return { id: uid('doc'), type: input.type, number: (input.number ?? '').trim(), issueDate: input.issueDate, expiryDate: input.expiryDate };
}

function hasActiveTrip(data: LogisticsData, id: string): boolean {
  return data.trips.some((trip) => isActiveTrip(trip) && (trip.truckId === id || trip.trailerId === id || trip.driverId === id));
}

/* --------------------------------- vehicles -------------------------------- */

/** Add a truck or a trailer (the kind follows the type). */
export function addVehicle(input: VehicleInput): Result<Vehicle, VehicleError> {
  if (!can('fleet')) return err('forbidden');
  input = input ?? ({} as VehicleInput);
  const data = useLogistics.getState();
  const kind = VEHICLE_TYPE_KIND[input.type];
  if (!kind) return err('invalid_type');
  const plate = pair(input.plate_ar, input.plate_en);
  if (!plate.ar) return err('plate_required');
  if (data.vehicles.some((v) => plateKey(v.plate_en) === plateKey(plate.en) || plateKey(v.plate_ar) === plateKey(plate.ar))) {
    return err('duplicate_plate');
  }
  const make = (input.make ?? '').trim();
  const model = (input.model ?? '').trim();
  const name = pair(input.name_ar, input.name_en);
  const fallbackName = `${make} ${model}`.trim();
  if (!name.ar && !fallbackName) return err('name_required');
  const code = (input.code ?? '').trim().toUpperCase() || nextCode(data.vehicles.map((v) => v.code), kind === 'truck' ? 'TR-' : 'TL-');
  if (data.vehicles.some((v) => v.code.toUpperCase() === code)) return err('duplicate_code');
  const year = input.year ?? currentFiscalYear();
  if (!Number.isInteger(year) || year < 1980 || year > currentFiscalYear() + 1) return err('invalid_year');
  const capacityCbm = input.capacityCbm ?? 0;
  if (!isNonNegative(input.capacityTons) || !isNonNegative(capacityCbm) || (kind === 'trailer' && !(input.capacityTons > 0))) {
    return err('invalid_capacity');
  }
  const odometerKm = input.odometerKm ?? 0;
  const lastServiceOdometerKm = input.lastServiceOdometerKm ?? odometerKm;
  if (!isNonNegative(odometerKm) || !isNonNegative(lastServiceOdometerKm) || lastServiceOdometerKm > odometerKm) return err('invalid_odometer');
  const serviceIntervalKm = input.serviceIntervalKm ?? 0;
  if (!isNonNegative(serviceIntervalKm)) return err('invalid_service_interval');
  const lastServiceDate = input.lastServiceDate ?? null;
  if (lastServiceDate !== null && !isISODate(lastServiceDate)) return err('invalid_dates');
  const defaultDriverId = input.defaultDriverId ?? null;
  if (defaultDriverId && !data.drivers.some((d) => d.id === defaultDriverId)) return err('driver_not_found');
  const documents: VehicleDocument[] = [];
  for (const documentInput of input.documents ?? []) {
    // Same rules as `addVehicleDocument`: one document per type, each with its number.
    if (documents.some((document) => document.type === documentInput?.type)) return err('duplicate_document');
    if (!(documentInput?.number ?? '').trim()) return err('number_required');
    const document = toDocument(documentInput);
    if (!document) return err('invalid_dates');
    documents.push(document);
  }
  const notes = bilingual(input.notes);

  const vehicle: Vehicle = {
    id: uid('veh'),
    code,
    kind,
    type: input.type,
    plate_ar: plate.ar,
    plate_en: plate.en,
    name_ar: name.ar || fallbackName,
    name_en: name.en || fallbackName,
    make,
    model,
    year,
    capacityTons: input.capacityTons,
    capacityCbm,
    odometerKm,
    serviceIntervalKm,
    lastServiceOdometerKm,
    lastServiceDate,
    status: 'available',
    defaultDriverId,
    documents,
    notes_ar: notes.ar,
    notes_en: notes.en,
    createdAt: nowISO(),
  };
  useLogistics.setState((state) => ({ vehicles: [...state.vehicles, vehicle] }));
  record({
    action: 'create',
    entity: 'vehicle',
    entityId: vehicle.plate_en,
    summary: { en: `Added vehicle ${vehicle.plate_en} (${vehicle.name_en})`, ar: `إضافة المركبة ${vehicle.plate_ar} (${vehicle.name_ar})` },
    meta: { code: vehicle.code, type: vehicle.type },
  });
  return ok(vehicle);
}

/**
 * Edit a vehicle's master data. The type may change only within the same kind
 * (a truck stays a truck); the odometer may be corrected but never below the
 * latest fuel reading or the last service reading. Status and documents have
 * their own actions.
 */
export function updateVehicle(vehicleId: string, patch: VehiclePatch): Result<Vehicle, VehicleError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const current = data.vehicles.find((v) => v.id === vehicleId);
  if (!current) return err('vehicle_not_found');
  patch = patch ?? {};
  const type = patch.type ?? current.type;
  if (VEHICLE_TYPE_KIND[type] !== current.kind) return err('invalid_type');
  const plate = pair(patch.plate_ar ?? current.plate_ar, patch.plate_en ?? current.plate_en);
  if (!plate.ar) return err('plate_required');
  if (
    data.vehicles.some(
      (v) => v.id !== vehicleId && (plateKey(v.plate_en) === plateKey(plate.en) || plateKey(v.plate_ar) === plateKey(plate.ar)),
    )
  ) {
    return err('duplicate_plate');
  }
  const name = pair(patch.name_ar ?? current.name_ar, patch.name_en ?? current.name_en);
  if (!name.ar) return err('name_required');
  const code = patch.code !== undefined ? patch.code.trim().toUpperCase() : current.code;
  if (!code || data.vehicles.some((v) => v.id !== vehicleId && v.code.toUpperCase() === code)) return err('duplicate_code');
  const year = patch.year ?? current.year;
  if (!Number.isInteger(year) || year < 1980 || year > currentFiscalYear() + 1) return err('invalid_year');
  const capacityTons = patch.capacityTons ?? current.capacityTons;
  const capacityCbm = patch.capacityCbm ?? current.capacityCbm;
  if (!isNonNegative(capacityTons) || !isNonNegative(capacityCbm) || (current.kind === 'trailer' && !(capacityTons > 0))) {
    return err('invalid_capacity');
  }
  const odometerKm = patch.odometerKm ?? current.odometerKm;
  const lastServiceOdometerKm = patch.lastServiceOdometerKm ?? current.lastServiceOdometerKm;
  const latestFuelReading = data.fuelLogs.reduce((max, log) => (log.vehicleId === vehicleId ? Math.max(max, log.odometerKm) : max), 0);
  if (!isNonNegative(odometerKm) || !isNonNegative(lastServiceOdometerKm) || lastServiceOdometerKm > odometerKm || odometerKm < latestFuelReading) {
    return err('invalid_odometer');
  }
  const serviceIntervalKm = patch.serviceIntervalKm ?? current.serviceIntervalKm;
  if (!isNonNegative(serviceIntervalKm)) return err('invalid_service_interval');
  const lastServiceDate = patch.lastServiceDate !== undefined ? patch.lastServiceDate : current.lastServiceDate;
  if (lastServiceDate !== null && !isISODate(lastServiceDate)) return err('invalid_dates');
  const defaultDriverId = patch.defaultDriverId !== undefined ? patch.defaultDriverId : current.defaultDriverId;
  if (defaultDriverId && !data.drivers.some((d) => d.id === defaultDriverId)) return err('driver_not_found');
  const notes = patch.notes !== undefined ? bilingual(patch.notes) : { ar: current.notes_ar, en: current.notes_en };

  const updated: Vehicle = {
    ...current,
    code,
    type,
    plate_ar: plate.ar,
    plate_en: plate.en,
    name_ar: name.ar,
    name_en: name.en,
    make: patch.make !== undefined ? patch.make.trim() : current.make,
    model: patch.model !== undefined ? patch.model.trim() : current.model,
    year,
    capacityTons,
    capacityCbm,
    odometerKm,
    serviceIntervalKm,
    lastServiceOdometerKm,
    lastServiceDate,
    defaultDriverId,
    notes_ar: notes.ar,
    notes_en: notes.en,
  };
  useLogistics.setState((state) => ({ vehicles: replaceById(state.vehicles, updated) }));
  record({
    action: 'update',
    entity: 'vehicle',
    entityId: updated.plate_en,
    summary: { en: `Updated vehicle ${updated.plate_en}`, ar: `تعديل بيانات المركبة ${updated.plate_ar}` },
  });
  return ok(updated);
}

/**
 * Take a vehicle out of service, send it to the workshop or return it to
 * service. `on_trip` is set only by dispatch; a vehicle on a trip cannot be
 * changed, and one with an open job card cannot be made `available`.
 */
export function setVehicleStatus(vehicleId: string, status: VehicleStatus): Result<Vehicle, VehicleStatusError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const current = data.vehicles.find((v) => v.id === vehicleId);
  if (!current) return err('vehicle_not_found');
  if (status !== 'available' && status !== 'in_workshop' && status !== 'out_of_service') return err('invalid_status');
  if (current.status === 'on_trip' || hasActiveTrip(data, vehicleId)) return err('vehicle_on_trip');
  if (status === 'available' && data.maintenanceJobs.some((job) => job.vehicleId === vehicleId && job.status === 'open')) {
    return err('open_maintenance_job');
  }
  const updated: Vehicle = { ...current, status };
  useLogistics.setState((state) => ({ vehicles: replaceById(state.vehicles, updated) }));
  record({
    action: 'status',
    entity: 'vehicle',
    entityId: updated.plate_en,
    summary: {
      en: `Set vehicle ${updated.plate_en} to ${status.replace(/_/g, ' ')}`,
      ar: `تغيير حالة المركبة ${updated.plate_ar} إلى ${status === 'available' ? 'متاحة' : status === 'in_workshop' ? 'في الورشة' : 'خارج الخدمة'}`,
    },
    meta: { status, from: current.status },
  });
  return ok(updated);
}

/** Add a document (Mulkiya, insurance, gate pass …) to a vehicle. One document per type — renew it instead of adding another. */
export function addVehicleDocument(vehicleId: string, input: VehicleDocumentInput): Result<Vehicle, DocumentError> {
  if (!can('fleet')) return err('forbidden');
  const current = useLogistics.getState().vehicles.find((v) => v.id === vehicleId);
  if (!current) return err('vehicle_not_found');
  input = input ?? ({} as VehicleDocumentInput);
  if (current.documents.some((document) => document.type === input.type)) return err('duplicate_document');
  if (!(input.number ?? '').trim()) return err('number_required');
  const document = toDocument(input);
  if (!document) return err('invalid_dates');
  const updated: Vehicle = { ...current, documents: [...current.documents, document] };
  useLogistics.setState((state) => ({ vehicles: replaceById(state.vehicles, updated) }));
  record({
    action: 'create',
    entity: 'vehicle_document',
    entityId: updated.plate_en,
    summary: {
      en: `Added ${input.type.replace(/_/g, ' ')} ${document.number} to ${updated.plate_en}, valid until ${document.expiryDate}`,
      ar: `إضافة وثيقة (${document.number}) للمركبة ${updated.plate_ar} سارية حتى ${document.expiryDate}`,
    },
    meta: { type: input.type, expiryDate: document.expiryDate },
  });
  return ok(updated);
}

/** Renew a vehicle document in place with its new validity (and number, when it changed). */
export function renewDocument(
  vehicleId: string,
  documentId: string,
  renewal: { number?: string; issueDate: ISODate; expiryDate: ISODate },
): Result<Vehicle, DocumentError> {
  if (!can('fleet')) return err('forbidden');
  const current = useLogistics.getState().vehicles.find((v) => v.id === vehicleId);
  if (!current) return err('vehicle_not_found');
  const document = current.documents.find((d) => d.id === documentId);
  if (!document) return err('document_not_found');
  renewal = renewal ?? ({} as typeof renewal);
  if (!isISODate(renewal.issueDate) || !isISODate(renewal.expiryDate) || renewal.issueDate > renewal.expiryDate) return err('invalid_dates');
  const number = renewal.number !== undefined ? renewal.number.trim() : document.number;
  if (!number) return err('number_required');
  const renewed: VehicleDocument = { ...document, number, issueDate: renewal.issueDate, expiryDate: renewal.expiryDate };
  const updated: Vehicle = { ...current, documents: current.documents.map((d) => (d.id === documentId ? renewed : d)) };
  useLogistics.setState((state) => ({ vehicles: replaceById(state.vehicles, updated) }));
  record({
    action: 'update',
    entity: 'vehicle_document',
    entityId: updated.plate_en,
    summary: {
      en: `Renewed ${document.type.replace(/_/g, ' ')} of ${updated.plate_en} until ${renewed.expiryDate}`,
      ar: `تجديد وثيقة المركبة ${updated.plate_ar} حتى ${renewed.expiryDate}`,
    },
    meta: { type: document.type, expiryDate: renewed.expiryDate, previousExpiry: document.expiryDate },
  });
  return ok(updated);
}

/* ---------------------------------- drivers -------------------------------- */

function validateDriverFields(
  data: LogisticsData,
  fields: Pick<Driver, 'name_ar' | 'licenseNo' | 'licenseClass' | 'licenseExpiry' | 'idCardExpiry' | 'portPassExpiry' | 'allowance' | 'code'>,
  exceptId: string | null,
): DriverError | null {
  if (!fields.name_ar) return 'name_required';
  if (!fields.licenseNo) return 'license_required';
  if (data.drivers.some((d) => d.id !== exceptId && d.licenseNo === fields.licenseNo)) return 'duplicate_license';
  if (!fields.code || data.drivers.some((d) => d.id !== exceptId && d.code.toUpperCase() === fields.code.toUpperCase())) return 'duplicate_code';
  if (!LICENSE_CLASSES.includes(fields.licenseClass) || !isISODate(fields.licenseExpiry)) return 'invalid_dates';
  if (fields.idCardExpiry !== null && !isISODate(fields.idCardExpiry)) return 'invalid_dates';
  if (fields.portPassExpiry !== null && !isISODate(fields.portPassExpiry)) return 'invalid_dates';
  if (!isMoney(fields.allowance.perTrip) || !isMoney(fields.allowance.perKm)) return 'invalid_amount';
  return null;
}

/** Add a driver with his licence, ID card, port pass and trip allowance rule. */
export function addDriver(input: DriverInput): Result<Driver, DriverError> {
  if (!can('fleet')) return err('forbidden');
  input = input ?? ({} as DriverInput);
  const data = useLogistics.getState();
  const name = pair(input.name_ar, input.name_en);
  const driver: Driver = {
    id: uid('drv'),
    code: (input.code ?? '').trim().toUpperCase() || nextCode(data.drivers.map((d) => d.code), 'DRV-'),
    name_ar: name.ar,
    name_en: name.en,
    nationality: (input.nationality ?? 'OM').trim().toUpperCase(),
    phone: (input.phone ?? '').trim(),
    licenseNo: (input.licenseNo ?? '').trim(),
    licenseClass: input.licenseClass ?? 'heavy',
    licenseExpiry: input.licenseExpiry,
    idCardNo: (input.idCardNo ?? '').trim(),
    idCardExpiry: input.idCardExpiry ?? null,
    portPassExpiry: input.portPassExpiry ?? null,
    status: 'available',
    allowance: { perTrip: input.allowance?.perTrip ?? 0, perKm: input.allowance?.perKm ?? 0 },
    createdAt: nowISO(),
  };
  const problem = validateDriverFields(data, driver, null);
  if (problem) return err(problem);
  useLogistics.setState((state) => ({ drivers: [...state.drivers, driver] }));
  record({
    action: 'create',
    entity: 'driver',
    entityId: driver.code,
    summary: { en: `Added driver ${driver.name_en}`, ar: `إضافة السائق ${driver.name_ar}` },
  });
  return ok(driver);
}

/** Edit a driver's details, documents or allowance rule. Status has its own action. */
export function updateDriver(driverId: string, patch: DriverPatch): Result<Driver, DriverError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const current = data.drivers.find((d) => d.id === driverId);
  if (!current) return err('driver_not_found');
  patch = patch ?? {};
  const name = pair(patch.name_ar ?? current.name_ar, patch.name_en ?? current.name_en);
  const updated: Driver = {
    ...current,
    code: patch.code !== undefined ? patch.code.trim().toUpperCase() : current.code,
    name_ar: name.ar,
    name_en: name.en,
    nationality: patch.nationality !== undefined ? patch.nationality.trim().toUpperCase() : current.nationality,
    phone: patch.phone !== undefined ? patch.phone.trim() : current.phone,
    licenseNo: patch.licenseNo !== undefined ? patch.licenseNo.trim() : current.licenseNo,
    licenseClass: patch.licenseClass ?? current.licenseClass,
    licenseExpiry: patch.licenseExpiry ?? current.licenseExpiry,
    idCardNo: patch.idCardNo !== undefined ? patch.idCardNo.trim() : current.idCardNo,
    idCardExpiry: patch.idCardExpiry !== undefined ? patch.idCardExpiry : current.idCardExpiry,
    portPassExpiry: patch.portPassExpiry !== undefined ? patch.portPassExpiry : current.portPassExpiry,
    allowance: { perTrip: patch.allowance?.perTrip ?? current.allowance.perTrip, perKm: patch.allowance?.perKm ?? current.allowance.perKm },
  };
  const problem = validateDriverFields(data, updated, driverId);
  if (problem) return err(problem);
  useLogistics.setState((state) => ({ drivers: replaceById(state.drivers, updated) }));
  record({
    action: 'update',
    entity: 'driver',
    entityId: updated.code,
    summary: { en: `Updated driver ${updated.name_en}`, ar: `تعديل بيانات السائق ${updated.name_ar}` },
  });
  return ok(updated);
}

/** Put a driver on leave or back to available. `on_trip` is set only by dispatch. */
export function setDriverStatus(driverId: string, status: DriverStatus): Result<Driver, DriverStatusError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const current = data.drivers.find((d) => d.id === driverId);
  if (!current) return err('driver_not_found');
  if (status !== 'available' && status !== 'on_leave') return err('invalid_status');
  if (current.status === 'on_trip' || hasActiveTrip(data, driverId)) return err('driver_on_trip');
  const updated: Driver = { ...current, status };
  useLogistics.setState((state) => ({ drivers: replaceById(state.drivers, updated) }));
  record({
    action: 'status',
    entity: 'driver',
    entityId: updated.code,
    summary:
      status === 'on_leave'
        ? { en: `${updated.name_en} marked on leave`, ar: `تسجيل السائق ${updated.name_ar} في إجازة` }
        : { en: `${updated.name_en} marked available`, ar: `تسجيل السائق ${updated.name_ar} متاحاً` },
    meta: { status, from: current.status },
  });
  return ok(updated);
}

/**
 * Renew one of a driver's expiring documents: the driving licence, the ID /
 * resident card or the port pass. `number` updates the licence or card number.
 */
export function renewDriverDocument(
  driverId: string,
  type: DriverDocumentType,
  renewal: { number?: string; expiryDate: ISODate },
): Result<Driver, DriverError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const current = data.drivers.find((d) => d.id === driverId);
  if (!current) return err('driver_not_found');
  renewal = renewal ?? ({} as typeof renewal);
  if (!DRIVER_DOCUMENT_TYPES.includes(type) || !isISODate(renewal.expiryDate)) return err('invalid_dates');
  const number = renewal.number?.trim();
  let updated: Driver;
  let previous: ISODate | null;
  if (type === 'driving_license') {
    const licenseNo = number || current.licenseNo;
    if (data.drivers.some((d) => d.id !== driverId && d.licenseNo === licenseNo)) return err('duplicate_license');
    previous = current.licenseExpiry;
    updated = { ...current, licenseNo, licenseExpiry: renewal.expiryDate };
  } else if (type === 'id_card') {
    previous = current.idCardExpiry;
    updated = { ...current, idCardNo: number || current.idCardNo, idCardExpiry: renewal.expiryDate };
  } else {
    previous = current.portPassExpiry;
    updated = { ...current, portPassExpiry: renewal.expiryDate };
  }
  useLogistics.setState((state) => ({ drivers: replaceById(state.drivers, updated) }));
  const label =
    type === 'driving_license'
      ? { en: 'driving licence', ar: 'رخصة السياقة' }
      : type === 'id_card'
        ? { en: 'ID card', ar: 'البطاقة الشخصية' }
        : { en: 'port pass', ar: 'تصريح الميناء' };
  record({
    action: 'update',
    entity: 'driver_document',
    entityId: updated.code,
    summary: {
      en: `Renewed the ${label.en} of ${updated.name_en} until ${renewal.expiryDate}`,
      ar: `تجديد ${label.ar} للسائق ${updated.name_ar} حتى ${renewal.expiryDate}`,
    },
    meta: { type, expiryDate: renewal.expiryDate, previousExpiry: previous },
  });
  return ok(updated);
}

/** Renew a driver's licence (optionally with a new licence number). */
export function renewDriverLicense(driverId: string, renewal: { licenseNo?: string; expiryDate: ISODate }): Result<Driver, DriverError> {
  return renewDriverDocument(driverId, 'driving_license', {
    expiryDate: renewal.expiryDate,
    ...(renewal.licenseNo !== undefined ? { number: renewal.licenseNo } : {}),
  });
}

/** Renew a driver's civil ID / resident card. */
export function renewDriverIdCard(driverId: string, renewal: { idCardNo?: string; expiryDate: ISODate }): Result<Driver, DriverError> {
  return renewDriverDocument(driverId, 'id_card', {
    expiryDate: renewal.expiryDate,
    ...(renewal.idCardNo !== undefined ? { number: renewal.idCardNo } : {}),
  });
}

/** Renew (or first issue) a driver's port / free-zone pass. */
export function renewDriverPortPass(driverId: string, renewal: { expiryDate: ISODate }): Result<Driver, DriverError> {
  return renewDriverDocument(driverId, 'port_pass', renewal);
}

/* ----------------------------------- fuel ---------------------------------- */

/**
 * Record a fuel fill-up for a truck. The odometer must fit the vehicle's
 * other fills (not below an earlier-dated reading, not above a later-dated
 * one). The pump amount is split into net cost + input VAT at the configured
 * rate and posted to FUEL; the vehicle odometer moves up to the reading. The
 * result carries the km/L this fill measures (against the previous full
 * fill) and whether it raises an efficiency alert. A fill can be linked to a
 * trip of the same truck once that trip has been dispatched.
 */
export function addFuelLog(input: FuelLogInput): Result<FuelLogResult, FuelLogError> {
  if (!can('fleet')) return err('forbidden');
  input = input ?? ({} as FuelLogInput);
  const data = useLogistics.getState();
  const vehicle = data.vehicles.find((v) => v.id === input.vehicleId);
  if (!vehicle) return err('vehicle_not_found');
  if (vehicle.kind !== 'truck') return err('not_a_truck');
  const tripId = input.tripId ?? null;
  const trip = tripId ? data.trips.find((t) => t.id === tripId) : undefined;
  if (tripId && !trip) return err('trip_not_found');
  if (trip && trip.truckId !== vehicle.id) return err('trip_vehicle_mismatch');
  // Only a trip that has left (its truck can no longer change) can carry fuel: a booked trip may still be re-assigned.
  if (trip && !isActiveTrip(trip) && trip.status !== 'delivered') return err('trip_not_dispatched');
  const driverId = input.driverId !== undefined ? input.driverId : (trip?.driverId ?? vehicle.defaultDriverId);
  if (driverId && !data.drivers.some((d) => d.id === driverId)) return err('driver_not_found');
  if (!isPositive(input.litres)) return err('invalid_litres');
  if (!isMoney(input.cost) || input.cost <= 0) return err('invalid_amount');
  const date = input.date ?? todayISO();
  if (!isISODate(date) || date > todayISO()) return err('invalid_date');
  if (!isPositive(input.odometerKm)) return err('invalid_odometer');
  for (const other of data.fuelLogs) {
    if (other.vehicleId !== vehicle.id) continue;
    if (other.date < date && other.odometerKm > input.odometerKm) return err('odometer_below_previous');
    if (other.date > date && other.odometerKm < input.odometerKm) return err('odometer_above_later');
  }

  const { net, vat } = splitGross(input.cost, getVatConfig().ratePct);
  const station = bilingual(input.station);
  const log: FuelLog = {
    id: uid('fuel'),
    number: nextDocNumber('FL'),
    vehicleId: vehicle.id,
    driverId: driverId ?? null,
    date,
    station_ar: station.ar,
    station_en: station.en,
    litres: input.litres,
    cost: input.cost,
    net,
    vat,
    odometerKm: input.odometerKm,
    fullTank: input.fullTank ?? true,
    tripId,
    createdAt: nowISO(),
    createdBy: actorId(),
  };
  useLogistics.setState((state) => ({
    fuelLogs: [...state.fuelLogs, log],
    vehicles: state.vehicles.map((v) => (v.id === vehicle.id ? { ...v, odometerKm: Math.max(v.odometerKm, log.odometerKm) } : v)),
  }));
  postLedgerMany(fuelLogPostings(log, vehicle));

  const series = fuelSeries(useLogistics.getState().fuelLogs.filter((entry) => entry.vehicleId === vehicle.id));
  const fill = series.find((entry) => entry.log.id === log.id);
  const result: FuelLogResult = {
    log,
    kmPerLitre: fill?.kmPerLitre ?? null,
    trailingAverage: fill?.trailingAverage ?? null,
    dropPct: fill?.dropPct ?? null,
    efficiencyAlert: fill?.alert ?? false,
  };
  record({
    action: 'create',
    entity: 'fuel_log',
    entityId: log.number,
    summary: result.efficiencyAlert
      ? {
          en: `Recorded fuel log ${log.number} for ${vehicle.plate_en} with a low-efficiency alert`,
          ar: `تسجيل تعبئة الوقود ${log.number} للمركبة ${vehicle.plate_ar} مع تنبيه انخفاض الكفاءة`,
        }
      : { en: `Recorded fuel log ${log.number} for ${vehicle.plate_en}`, ar: `تسجيل تعبئة الوقود ${log.number} للمركبة ${vehicle.plate_ar}` },
    meta: { litres: log.litres, cost: log.cost, odometerKm: log.odometerKm, alert: result.efficiencyAlert },
  });
  return ok(result);
}

/** Remove a fuel log entered by mistake and take its cost back out of the ledger. The odometer is left as it is. */
export function removeFuelLog(logId: string, reason: TextInput): Result<FuelLog, RemoveFuelLogError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const log = data.fuelLogs.find((entry) => entry.id === logId);
  if (!log) return err('fuel_log_not_found');
  const text = bilingual(reason);
  if (!text.ar) return err('reason_required');
  const vehicle = data.vehicles.find((v) => v.id === log.vehicleId);
  useLogistics.setState((state) => ({ fuelLogs: state.fuelLogs.filter((entry) => entry.id !== logId) }));
  reverseOrCredit(log.number, fuelLogPostings(log, vehicle), {
    en: `Fuel log ${log.number} removed: ${text.en}`,
    ar: `حذف تعبئة الوقود ${log.number}: ${text.ar}`,
  });
  record({
    action: 'delete',
    entity: 'fuel_log',
    entityId: log.number,
    summary: { en: `Removed fuel log ${log.number}`, ar: `حذف تعبئة الوقود ${log.number}` },
    meta: { cost: log.cost, reason: text.en },
  });
  return ok(log);
}

/* -------------------------------- maintenance ------------------------------ */

function jobFields(
  input: MaintenanceJobPatch,
  base: Pick<MaintenanceJob, 'type' | 'description_ar' | 'description_en' | 'vendor_ar' | 'vendor_en' | 'date' | 'odometerKm' | 'labourCost' | 'partsCost' | 'vatable'>,
): Result<typeof base, MaintenanceError> {
  const type = input.type ?? base.type;
  if (!MAINTENANCE_TYPES.includes(type)) return err('invalid_type');
  const description = pair(input.description_ar ?? base.description_ar, input.description_en ?? base.description_en);
  if (!description.ar) return err('description_required');
  const vendor = pair(input.vendor_ar ?? base.vendor_ar, input.vendor_en ?? base.vendor_en);
  const date = input.date ?? base.date;
  if (!isISODate(date) || date > todayISO()) return err('invalid_date');
  const odometerKm = input.odometerKm ?? base.odometerKm;
  if (!isNonNegative(odometerKm)) return err('invalid_odometer');
  const labourCost = input.labourCost ?? base.labourCost;
  const partsCost = input.partsCost ?? base.partsCost;
  if (!isMoney(labourCost) || !isMoney(partsCost)) return err('invalid_amount');
  return ok({
    type,
    description_ar: description.ar,
    description_en: description.en,
    vendor_ar: vendor.ar,
    vendor_en: vendor.en,
    date,
    odometerKm,
    labourCost,
    partsCost,
    vatable: input.vatable ?? base.vatable,
  });
}

/**
 * Open a job card. An available or out-of-service vehicle moves to
 * `in_workshop` until its last open job is completed; a vehicle that is on a
 * trip keeps its status (roadside repair). Costs entered now are estimates —
 * nothing is posted until the job is completed.
 */
export function addMaintenanceJob(input: MaintenanceJobInput): Result<MaintenanceJob, MaintenanceError> {
  if (!can('fleet')) return err('forbidden');
  input = input ?? ({} as MaintenanceJobInput);
  const vehicle = useLogistics.getState().vehicles.find((v) => v.id === input.vehicleId);
  if (!vehicle) return err('vehicle_not_found');
  const fields = jobFields(input, {
    type: input.type,
    description_ar: '',
    description_en: '',
    vendor_ar: '',
    vendor_en: '',
    date: todayISO(),
    odometerKm: vehicle.odometerKm,
    labourCost: 0,
    partsCost: 0,
    vatable: true,
  });
  if (!fields.ok) return fields;
  const job: MaintenanceJob = {
    id: uid('job'),
    number: nextDocNumber('MJ'),
    vehicleId: vehicle.id,
    ...fields.value,
    vat: 0,
    status: 'open',
    completedDate: null,
    createdAt: nowISO(),
    createdBy: actorId(),
    completedBy: null,
  };
  useLogistics.setState((state) => ({
    maintenanceJobs: [...state.maintenanceJobs, job],
    vehicles: state.vehicles.map((v) =>
      v.id === vehicle.id && (v.status === 'available' || v.status === 'out_of_service') ? { ...v, status: 'in_workshop' as const } : v,
    ),
  }));
  record({
    action: 'create',
    entity: 'maintenance_job',
    entityId: job.number,
    summary: { en: `Opened job card ${job.number} for ${vehicle.plate_en}`, ar: `فتح أمر العمل ${job.number} للمركبة ${vehicle.plate_ar}` },
    meta: { type: job.type, estimate: job.labourCost + job.partsCost },
  });
  return ok(job);
}

/** Edit an open job card (description, workshop, estimates). */
export function updateMaintenanceJob(jobId: string, patch: MaintenanceJobPatch): Result<MaintenanceJob, MaintenanceError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const job = data.maintenanceJobs.find((j) => j.id === jobId);
  if (!job) return err('job_not_found');
  if (job.status !== 'open') return err('job_already_completed');
  const fields = jobFields(patch ?? {}, job);
  if (!fields.ok) return fields;
  const updated: MaintenanceJob = { ...job, ...fields.value };
  useLogistics.setState((state) => ({ maintenanceJobs: replaceById(state.maintenanceJobs, updated) }));
  record({
    action: 'update',
    entity: 'maintenance_job',
    entityId: updated.number,
    summary: { en: `Updated job card ${updated.number}`, ar: `تعديل أمر العمل ${updated.number}` },
  });
  return ok(updated);
}

/**
 * Complete a job card with its final costs: posts MAINTENANCE (labour +
 * parts, plus input VAT for a vatable job) to the ledger under the job card
 * number, returns the vehicle to service when it has no other open job, and
 * for a `service` job resets the service reading and date.
 */
export function completeMaintenanceJob(jobId: string, completion: CompleteJobInput = {}): Result<MaintenanceJob, MaintenanceError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const job = data.maintenanceJobs.find((j) => j.id === jobId);
  if (!job) return err('job_not_found');
  if (job.status !== 'open') return err('job_already_completed');
  const vehicle = data.vehicles.find((v) => v.id === job.vehicleId);
  if (!vehicle) return err('vehicle_not_found');
  completion = completion ?? {};
  const labourCost = completion.labourCost ?? job.labourCost;
  const partsCost = completion.partsCost ?? job.partsCost;
  if (!isMoney(labourCost) || !isMoney(partsCost)) return err('invalid_amount');
  const completedDate = completion.completedDate ?? todayISO();
  if (!isISODate(completedDate) || completedDate < job.date || completedDate > todayISO()) return err('invalid_date');
  const odometerKm = completion.odometerKm ?? job.odometerKm;
  if (!isNonNegative(odometerKm)) return err('invalid_odometer');
  const vatable = completion.vatable ?? job.vatable;

  const completed: MaintenanceJob = {
    ...job,
    labourCost,
    partsCost,
    odometerKm,
    vatable,
    vat: vatable ? vatOnNet(labourCost + partsCost, getVatConfig().ratePct) : 0,
    status: 'completed',
    completedDate,
    completedBy: actorId(),
  };
  useLogistics.setState((state) => {
    const stillOpen = state.maintenanceJobs.some((j) => j.id !== jobId && j.vehicleId === vehicle.id && j.status === 'open');
    return {
      maintenanceJobs: replaceById(state.maintenanceJobs, completed),
      vehicles: state.vehicles.map((v) => {
        if (v.id !== vehicle.id) return v;
        const reading = Math.max(v.odometerKm, odometerKm);
        return {
          ...v,
          odometerKm: reading,
          status: v.status === 'in_workshop' && !stillOpen ? ('available' as const) : v.status,
          ...(completed.type === 'service'
            ? { lastServiceOdometerKm: Math.max(odometerKm, v.lastServiceOdometerKm), lastServiceDate: completedDate }
            : {}),
        };
      }),
    };
  });
  postLedgerMany(maintenancePostings(completed, vehicle));
  record({
    action: 'post',
    entity: 'maintenance_job',
    entityId: completed.number,
    summary: { en: `Completed job card ${completed.number} for ${vehicle.plate_en}`, ar: `إغلاق أمر العمل ${completed.number} للمركبة ${vehicle.plate_ar}` },
    meta: { type: completed.type, total: labourCost + partsCost, vat: completed.vat },
  });
  return ok(completed);
}

/** Discard an open job card entered by mistake. Nothing was posted, so nothing is reversed. */
export function cancelMaintenanceJob(jobId: string): Result<MaintenanceJob, MaintenanceError> {
  if (!can('fleet')) return err('forbidden');
  const data = useLogistics.getState();
  const job = data.maintenanceJobs.find((j) => j.id === jobId);
  if (!job) return err('job_not_found');
  if (job.status !== 'open') return err('job_already_completed');
  useLogistics.setState((state) => {
    const stillOpen = state.maintenanceJobs.some((j) => j.id !== jobId && j.vehicleId === job.vehicleId && j.status === 'open');
    return {
      maintenanceJobs: state.maintenanceJobs.filter((j) => j.id !== jobId),
      vehicles: state.vehicles.map((v) =>
        v.id === job.vehicleId && v.status === 'in_workshop' && !stillOpen ? { ...v, status: 'available' as const } : v,
      ),
    };
  });
  record({
    action: 'delete',
    entity: 'maintenance_job',
    entityId: job.number,
    summary: { en: `Cancelled job card ${job.number}`, ar: `إلغاء أمر العمل ${job.number}` },
  });
  return ok(job);
}
