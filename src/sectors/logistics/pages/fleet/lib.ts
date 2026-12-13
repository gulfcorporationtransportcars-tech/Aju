/**
 * Presentation helpers of the fleet module: report periods, the joined rows
 * its tables show, chart series and form validation. Business rules (expiry,
 * service position, consumption, costs) come from the data-layer selectors;
 * nothing here re-derives them.
 */
import { currentFiscalYear, endOfMonth, fiscalYearOf, monthKey, startOfMonth } from '@/core/date';
import type { Baisa, ISODate } from '@/core/types';
import {
  ALL_TIME,
  currentTripByResource,
  driverLicenceValid,
  driverStats,
  fiscalYearPeriod,
  fleetFuelEfficiency,
  lastDays,
  serviceStatus,
  soonestExpiryByOwner,
  VEHICLE_TYPE_KIND,
  vehicleDocumentsValid,
  type ComplianceItem,
  type Driver,
  type DriverStats,
  type FleetFuelEfficiency,
  type FuelFill,
  type LogisticsData,
  type LogisticsErrorCode,
  type MaintenanceJob,
  type Period,
  type ServiceDue,
  type Trip,
  type Vehicle,
  type VehicleDocumentType,
  type VehicleType,
} from '@/sectors/logistics/data';

/* ---------------------------------- roles ---------------------------------- */

/**
 * Roles that see fuel and maintenance money: the roles that may open the fuel
 * and workshop registers (the fleet roles plus the freight accountant).
 */
export { COST_ROLES as FLEET_COST_ROLES, csvMoney, oneYearFrom } from '@/sectors/logistics/shared';

/* --------------------------------- periods --------------------------------- */

export type PeriodKey = 'this_month' | 'last_30' | 'last_90' | 'last_180' | 'this_year' | 'all' | 'custom';

/** Report periods offered above the fuel and workshop reports, in display order. */
export const PERIOD_KEYS: readonly PeriodKey[] = ['this_month', 'last_30', 'last_90', 'last_180', 'this_year', 'all', 'custom'];

/** The inclusive date range of a period choice. A custom range with a missing or reversed end falls back to what is usable. */
export function periodFor(key: PeriodKey, today: ISODate, custom: { from: ISODate | ''; to: ISODate | '' } = { from: '', to: '' }): Period {
  switch (key) {
    case 'this_month':
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case 'last_30':
      return lastDays(30, today);
    case 'last_90':
      return lastDays(90, today);
    case 'last_180':
      return lastDays(180, today);
    case 'this_year':
      return fiscalYearPeriod(fiscalYearOf(today));
    case 'all':
      return ALL_TIME;
    case 'custom': {
      const from = custom.from || ALL_TIME.from;
      const to = custom.to || today;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

/**
 * The report period a fleet screen opens on: the last 90 days once the fill-ups and job cards on record reach
 * that far back, otherwise the last 30 days, so the first view is never a "90-day" figure made of 30 days.
 */
export function defaultFleetPeriod(recordsStart: ISODate | null, today: ISODate): PeriodKey {
  return recordsStart && recordsStart <= lastDays(90, today).from ? 'last_90' : 'last_30';
}

/**
 * Which ends of a calendar month a report window cuts: `from` when the window starts after the 1st, `to` when
 * it ends before the last day. A chart labels such a month as partial ("Nov 2026 (from 13 Nov)") rather than
 * setting 18 days of spend beside a full month of the ledger.
 */
export function partialMonth(month: string, window: Period): { from: ISODate | null; to: ISODate | null } {
  const first = `${month.slice(0, 7)}-01`;
  const last = endOfMonth(first);
  return { from: window.from > first && window.from <= last ? window.from : null, to: window.to < last && window.to >= first ? window.to : null };
}

/** `YYYY-MM` keys from one month to another, both included. */
export function monthsBetween(fromKey: string, toKey: string): string[] {
  const months: string[] = [];
  let [year, month] = fromKey.split('-').map(Number) as [number, number];
  const [endYear, endMonth] = toKey.split('-').map(Number) as [number, number];
  // A guard against malformed keys: never more than 20 years of months.
  for (let guard = 0; guard < 240 && (year < endYear || (year === endYear && month <= endMonth)); guard += 1) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/** `05/12` for a calendar date: a compact day / month label that reads the same in both languages. */
export function dayMonth(date: ISODate): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/* ------------------------------- vehicle rows ------------------------------ */

/** A vehicle joined to what the fleet register shows beside it. */
export interface VehicleRow {
  vehicle: Vehicle;
  /** The driver normally assigned to the vehicle. */
  driver: Driver | undefined;
  /** Service position by odometer; `null` when the vehicle has no km interval. */
  service: ServiceDue | null;
  /** The document that expires soonest (or expired longest ago). */
  worstDocument: ComplianceItem | undefined;
  /** `false` when the Mulkiya (or a truck's insurance) is missing or expired: dispatch refuses the vehicle. */
  documentsValid: boolean;
  /** The trip the vehicle is out on, if any. */
  currentTrip: Trip | undefined;
  /** Everything the search box looks through, in both languages. */
  searchText: string;
}

/** `true` when a document needs renewing soon: expired, or expiring within 30 days. */
export const needsRenewal = (item: ComplianceItem | undefined): boolean => !!item && item.expiryStatus !== 'ok';

/** `true` when the vehicle's papers want attention: a blocked dispatch or a document inside its renewal window. */
export const vehicleDocumentsNeedAttention = (row: Pick<VehicleRow, 'documentsValid' | 'worstDocument'>): boolean =>
  !row.documentsValid || needsRenewal(row.worstDocument);

/** Join every vehicle to its driver, service position, most urgent document and current trip. */
export function buildVehicleRows(data: LogisticsData, today: ISODate): VehicleRow[] {
  const drivers = new Map(data.drivers.map((driver) => [driver.id, driver]));
  const soonest = soonestExpiryByOwner(data, today);
  const current = currentTripByResource(data);
  return data.vehicles.map((vehicle) => {
    const driver = vehicle.defaultDriverId ? drivers.get(vehicle.defaultDriverId) : undefined;
    return {
      vehicle,
      driver,
      service: serviceStatus(vehicle),
      worstDocument: soonest.get(vehicle.id),
      documentsValid: vehicleDocumentsValid(vehicle, today),
      currentTrip: current.get(vehicle.id),
      searchText: [
        vehicle.code,
        vehicle.plate_ar,
        vehicle.plate_en,
        vehicle.name_ar,
        vehicle.name_en,
        vehicle.make,
        vehicle.model,
        String(vehicle.year),
        driver?.name_ar,
        driver?.name_en,
        driver?.code,
      ]
        .filter(Boolean)
        .join(' '),
    };
  });
}

/** Headline counts of the fleet register. */
export interface FleetSummary {
  trucks: number;
  trailers: number;
  /** Vehicles that are not out of service. */
  inService: number;
  onTrip: number;
  inWorkshop: number;
  outOfService: number;
  serviceOverdue: number;
  serviceDueSoon: number;
  /** Vehicles whose papers block a dispatch or fall due within 30 days. */
  documentsAttention: number;
  /** Of those, vehicles that cannot be dispatched today. */
  blocked: number;
}

export function summariseFleet(rows: readonly VehicleRow[]): FleetSummary {
  const summary: FleetSummary = {
    trucks: 0,
    trailers: 0,
    inService: 0,
    onTrip: 0,
    inWorkshop: 0,
    outOfService: 0,
    serviceOverdue: 0,
    serviceDueSoon: 0,
    documentsAttention: 0,
    blocked: 0,
  };
  for (const row of rows) {
    const { vehicle } = row;
    if (vehicle.kind === 'truck') summary.trucks += 1;
    else summary.trailers += 1;
    if (vehicle.status !== 'out_of_service') summary.inService += 1;
    if (vehicle.status === 'on_trip') summary.onTrip += 1;
    if (vehicle.status === 'in_workshop') summary.inWorkshop += 1;
    if (vehicle.status === 'out_of_service') summary.outOfService += 1;
    if (row.service?.status === 'overdue') summary.serviceOverdue += 1;
    if (row.service?.status === 'due_soon') summary.serviceDueSoon += 1;
    if (vehicleDocumentsNeedAttention(row)) summary.documentsAttention += 1;
    if (!row.documentsValid) summary.blocked += 1;
  }
  return summary;
}

/* -------------------------------- driver rows ------------------------------ */

/** A driver joined to what the drivers registry shows beside him. */
export interface DriverRow {
  driver: Driver;
  /** `false` when the licence has expired: dispatch refuses the driver. */
  licenceValid: boolean;
  /** The trip the driver is out on, if any. */
  currentTrip: Trip | undefined;
  /** Deliveries of the last 30 days. */
  stats: DriverStats;
  /** The truck the driver is normally assigned to. */
  vehicle: Vehicle | undefined;
  /** The driver's most urgent document. */
  worstDocument: ComplianceItem | undefined;
  searchText: string;
}

const NO_DELIVERIES = (driverId: string): DriverStats => ({ driverId, trips: 0, onTime: 0, late: 0, onTimePct: null, distanceKm: 0, lastDeliveredAt: null });

/** Join every driver to his current trip, his last 30 days of deliveries and his usual truck. */
export function buildDriverRows(data: LogisticsData, today: ISODate): DriverRow[] {
  const current = currentTripByResource(data);
  const stats = driverStats(data, lastDays(30, today));
  const soonest = soonestExpiryByOwner(data, today);
  const vehicleOf = new Map<string, Vehicle>();
  for (const vehicle of data.vehicles) {
    if (vehicle.defaultDriverId && vehicle.kind === 'truck' && !vehicleOf.has(vehicle.defaultDriverId)) vehicleOf.set(vehicle.defaultDriverId, vehicle);
  }
  return data.drivers.map((driver) => {
    const vehicle = vehicleOf.get(driver.id);
    return {
      driver,
      licenceValid: driverLicenceValid(driver, today),
      currentTrip: current.get(driver.id),
      stats: stats.get(driver.id) ?? NO_DELIVERIES(driver.id),
      vehicle,
      worstDocument: soonest.get(driver.id),
      searchText: [driver.code, driver.name_ar, driver.name_en, driver.phone, driver.licenseNo, driver.idCardNo, vehicle?.plate_ar, vehicle?.plate_en, vehicle?.code]
        .filter(Boolean)
        .join(' '),
    };
  });
}

/* --------------------------------- fuel rows -------------------------------- */

/** One fill-up joined to its truck, driver and trip. */
export interface FuelRow {
  fill: FuelFill;
  vehicle: Vehicle;
  driver: Driver | undefined;
  trip: Trip | undefined;
  searchText: string;
}

/** The fuel register for a period (and optionally one truck): its rows, newest first, and the consumption summary behind them. */
export interface FuelReport {
  rows: FuelRow[];
  /** Per-truck summaries of the period (every truck, or the one selected). */
  efficiency: FleetFuelEfficiency;
  totals: {
    litres: number;
    /** Paid at the pump, VAT included. */
    gross: Baisa;
    /** Net cost, as posted to the ledger. */
    net: Baisa;
    vat: Baisa;
    /** Km ÷ litres over the measured intervals of the rows; `null` when nothing was measured. */
    averageKmPerLitre: number | null;
    /** Average pump price in whole baisa per litre; `null` without fills. */
    pricePerLitre: Baisa | null;
    alerts: number;
  };
}

export function buildFuelReport(data: LogisticsData, period: Period, vehicleId: string | null): FuelReport {
  const fleet = fleetFuelEfficiency(data, period);
  const vehicles = new Map(data.vehicles.map((vehicle) => [vehicle.id, vehicle]));
  const drivers = new Map(data.drivers.map((driver) => [driver.id, driver]));
  const trips = new Map(data.trips.map((trip) => [trip.id, trip]));
  const rows: FuelRow[] = [];
  let litres = 0;
  let gross = 0;
  let net = 0;
  let km = 0;
  let measuredLitres = 0;
  let alerts = 0;
  for (const summary of fleet.vehicles) {
    if (vehicleId && summary.vehicleId !== vehicleId) continue;
    const vehicle = vehicles.get(summary.vehicleId);
    if (!vehicle) continue;
    for (const fill of summary.fills) {
      const driver = fill.log.driverId ? drivers.get(fill.log.driverId) : undefined;
      const trip = fill.log.tripId ? trips.get(fill.log.tripId) : undefined;
      rows.push({
        fill,
        vehicle,
        driver,
        trip,
        searchText: [
          fill.log.number,
          vehicle.code,
          vehicle.plate_ar,
          vehicle.plate_en,
          vehicle.name_ar,
          vehicle.name_en,
          driver?.name_ar,
          driver?.name_en,
          fill.log.station_ar,
          fill.log.station_en,
          trip?.waybillNo,
        ]
          .filter(Boolean)
          .join(' '),
      });
      litres += fill.log.litres;
      gross += fill.log.cost;
      net += fill.log.net;
      if (fill.kmPerLitre !== null && fill.km !== null && fill.litres !== null) {
        km += fill.km;
        measuredLitres += fill.litres;
      }
      if (fill.alert) alerts += 1;
    }
  }
  rows.sort(
    (a, b) => b.fill.log.date.localeCompare(a.fill.log.date) || b.fill.log.odometerKm - a.fill.log.odometerKm || b.fill.log.number.localeCompare(a.fill.log.number),
  );
  const roundedLitres = Math.round(litres * 1000) / 1000;
  return {
    rows,
    efficiency: fleet,
    totals: {
      litres: roundedLitres,
      gross,
      net,
      vat: gross - net,
      averageKmPerLitre: measuredLitres > 0 ? km / measuredLitres : null,
      pricePerLitre: roundedLitres > 0 ? Math.round(gross / roundedLitres) : null,
      alerts,
    },
  };
}

/** Net fuel cost per month for the rows on show: every month from the first fill to the last, empty months included. */
export function monthlyFuelSpend(rows: readonly FuelRow[]): { month: string; net: Baisa; litres: number }[] {
  if (rows.length === 0) return [];
  const byMonth = new Map<string, { net: Baisa; litres: number }>();
  let first = monthKey(rows[0]!.fill.log.date);
  let last = first;
  for (const { fill } of rows) {
    const key = monthKey(fill.log.date);
    if (key < first) first = key;
    if (key > last) last = key;
    const bucket = byMonth.get(key) ?? { net: 0, litres: 0 };
    bucket.net += fill.log.net;
    bucket.litres += fill.log.litres;
    byMonth.set(key, bucket);
  }
  return monthsBetween(first, last).map((month) => {
    const bucket = byMonth.get(month);
    return { month, net: bucket?.net ?? 0, litres: Math.round((bucket?.litres ?? 0) * 1000) / 1000 };
  });
}

/* -------------------------------- workshop rows ----------------------------- */

/** A job card joined to its vehicle. */
export interface JobRow {
  job: MaintenanceJob;
  vehicle: Vehicle | undefined;
  /** Net labour + parts. */
  total: Baisa;
  searchText: string;
}

/** Every job card, open ones first (oldest first — the longest waiting on top), then history newest first. */
export function buildJobRows(data: Pick<LogisticsData, 'maintenanceJobs' | 'vehicles'>): JobRow[] {
  const vehicles = new Map(data.vehicles.map((vehicle) => [vehicle.id, vehicle]));
  return data.maintenanceJobs
    .map((job) => {
      const vehicle = vehicles.get(job.vehicleId);
      return {
        job,
        vehicle,
        total: job.labourCost + job.partsCost,
        searchText: [
          job.number,
          job.description_ar,
          job.description_en,
          job.vendor_ar,
          job.vendor_en,
          vehicle?.code,
          vehicle?.plate_ar,
          vehicle?.plate_en,
          vehicle?.name_ar,
          vehicle?.name_en,
        ]
          .filter(Boolean)
          .join(' '),
      };
    })
    .sort(compareJobRows);
}

/** Open before completed; open jobs oldest first; completed jobs by completion date, newest first. */
export function compareJobRows(a: Pick<JobRow, 'job'>, b: Pick<JobRow, 'job'>): number {
  if (a.job.status !== b.job.status) return a.job.status === 'open' ? -1 : 1;
  if (a.job.status === 'open') return a.job.date.localeCompare(b.job.date) || a.job.number.localeCompare(b.job.number);
  return (b.job.completedDate ?? b.job.date).localeCompare(a.job.completedDate ?? a.job.date) || b.job.number.localeCompare(a.job.number);
}

/* ---------------------------------- service -------------------------------- */

/** Share of the service interval already driven, 0–100 (100 once the service is due or overdue). */
export function serviceProgressPct(service: ServiceDue, intervalKm: number): number {
  if (intervalKm <= 0) return 0;
  return Math.min(100, Math.max(0, (service.kmSinceService / intervalKm) * 100));
}

/* ------------------------------ form validation ----------------------------- */

/** One document row of the "Add vehicle" form. */
export interface DocumentDraft {
  key: string;
  type: VehicleDocumentType;
  number: string;
  issueDate: ISODate | '';
  expiryDate: ISODate | '';
}

/** Problems of one document: the same codes `addVehicleDocument` / `renewDocument` return. */
export function documentProblems(draft: Pick<DocumentDraft, 'number' | 'issueDate' | 'expiryDate'>): {
  number?: LogisticsErrorCode;
  dates?: LogisticsErrorCode;
} {
  const problems: { number?: LogisticsErrorCode; dates?: LogisticsErrorCode } = {};
  if (!draft.number.trim()) problems.number = 'number_required';
  if (!draft.issueDate || !draft.expiryDate || draft.issueDate > draft.expiryDate) problems.dates = 'invalid_dates';
  return problems;
}

/** What the vehicle form holds while it is being filled in. */
export interface VehicleDraft {
  type: VehicleType;
  code: string;
  plate: { ar: string; en: string };
  name: { ar: string; en: string };
  make: string;
  model: string;
  year: number | null;
  capacityTons: number | null;
  capacityCbm: number | null;
  odometerKm: number | null;
  serviceIntervalKm: number | null;
  lastServiceOdometerKm: number | null;
  lastServiceDate: ISODate | '';
  defaultDriverId: string | null;
  notes: { ar: string; en: string };
  documents: DocumentDraft[];
}

export type VehicleField = 'plate' | 'name' | 'year' | 'capacityTons' | 'capacityCbm' | 'odometerKm' | 'serviceIntervalKm' | 'lastServiceOdometerKm' | 'documents';

/**
 * Field problems of the vehicle form, as the error codes `addVehicle` /
 * `updateVehicle` would return — so the inline message is the store's own.
 */
export function vehicleProblems(draft: VehicleDraft): Partial<Record<VehicleField, LogisticsErrorCode>> {
  const problems: Partial<Record<VehicleField, LogisticsErrorCode>> = {};
  if (!draft.plate.ar.trim() && !draft.plate.en.trim()) problems.plate = 'plate_required';
  if (!draft.name.ar.trim() && !draft.name.en.trim() && !`${draft.make} ${draft.model}`.trim()) problems.name = 'name_required';
  if (draft.year === null || !Number.isInteger(draft.year) || draft.year < 1980 || draft.year > currentFiscalYear() + 1) problems.year = 'invalid_year';
  const trailer = VEHICLE_TYPE_KIND[draft.type] === 'trailer';
  if (draft.capacityTons === null || draft.capacityTons < 0 || (trailer && !(draft.capacityTons > 0))) problems.capacityTons = 'invalid_capacity';
  if (draft.capacityCbm !== null && draft.capacityCbm < 0) problems.capacityCbm = 'invalid_capacity';
  if (draft.odometerKm === null || draft.odometerKm < 0) problems.odometerKm = 'invalid_odometer';
  if (draft.serviceIntervalKm !== null && draft.serviceIntervalKm < 0) problems.serviceIntervalKm = 'invalid_service_interval';
  if (draft.lastServiceOdometerKm !== null && draft.odometerKm !== null && draft.lastServiceOdometerKm > draft.odometerKm) {
    problems.lastServiceOdometerKm = 'invalid_odometer';
  }
  const seen = new Set<VehicleDocumentType>();
  for (const document of draft.documents) {
    const issue = documentProblems(document);
    if (seen.has(document.type)) problems.documents = 'duplicate_document';
    else if (issue.number) problems.documents ??= issue.number;
    else if (issue.dates) problems.documents ??= issue.dates;
    seen.add(document.type);
  }
  return problems;
}
