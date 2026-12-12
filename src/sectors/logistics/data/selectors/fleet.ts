/**
 * Fleet, compliance, fuel and workshop selectors (pure — see `operations.ts`
 * for how to call them from components).
 */
import { todayISO, toOmanDate, type ExpiryStatus } from '@/core/date';
import { roundBaisa } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import {
  EFFICIENCY_ALERT_DROP_PCT,
  EFFICIENCY_MIN_INTERVALS,
  EFFICIENCY_TRAILING_INTERVALS,
  MAINTENANCE_RATE_WINDOW_DAYS,
  SERVICE_DUE_SOON_KM,
  type ComplianceDocType,
  type Driver,
  type FuelLog,
  type LogisticsData,
  type MaintenanceJob,
  type MaintenanceType,
  type Period,
  type Vehicle,
} from '../types';
import { currentDocument, daysLeftOn, expiryStatusOn, inPeriod, isExpiredOn, lastDays, roundQuantity } from './shared';

/* -------------------------------- compliance ------------------------------ */

/** One expiring document of a vehicle or a driver, ready for the compliance register. */
export interface ComplianceItem {
  /** Stable row key. */
  key: string;
  ownerKind: 'vehicle' | 'driver';
  ownerId: string;
  /** Fleet number or staff number. */
  ownerCode: string;
  /** Vehicle make and model, or the driver's name. */
  ownerName_ar: string;
  ownerName_en: string;
  /** Vehicle plate (empty for a driver). */
  plate_ar: string;
  plate_en: string;
  docType: ComplianceDocType;
  /** Vehicle document id (pass to `renewDocument`); `null` for driver documents. */
  docId: string | null;
  number: string;
  /** Issue date of a vehicle document; `null` for driver documents (only their expiry is recorded). */
  issueDate: ISODate | null;
  expiryDate: ISODate;
  /** Days until expiry; negative once expired. */
  daysLeft: number;
  /** `expired`, `critical` (≤ 7 days), `warning` (≤ 30 days) or `ok` as of the given day. */
  expiryStatus: ExpiryStatus;
  /**
   * The document has expired and `dispatchTrip` refuses its holder because of
   * it: a vehicle's Mulkiya, a truck's insurance or a driver's licence.
   */
  blocksDispatch: boolean;
}

/** Every vehicle document and driver licence / ID card / port pass with its expiry status, soonest expiry first. */
export function complianceDocuments(data: LogisticsData, today: ISODate = todayISO()): ComplianceItem[] {
  const items: ComplianceItem[] = [];
  for (const vehicle of data.vehicles) {
    for (const document of vehicle.documents) {
      items.push({
        key: `v:${vehicle.id}:${document.id}`,
        ownerKind: 'vehicle',
        ownerId: vehicle.id,
        ownerCode: vehicle.code,
        ownerName_ar: vehicle.name_ar,
        ownerName_en: vehicle.name_en,
        plate_ar: vehicle.plate_ar,
        plate_en: vehicle.plate_en,
        docType: document.type,
        docId: document.id,
        number: document.number,
        issueDate: document.issueDate,
        expiryDate: document.expiryDate,
        daysLeft: daysLeftOn(document.expiryDate, today),
        expiryStatus: expiryStatusOn(document.expiryDate, today),
        blocksDispatch:
          isExpiredOn(document.expiryDate, today) && (document.type === 'mulkiya' || (document.type === 'insurance' && vehicle.kind === 'truck')),
      });
    }
  }
  for (const driver of data.drivers) {
    const documents: { type: ComplianceDocType; number: string; expiry: ISODate | null }[] = [
      { type: 'driving_license', number: driver.licenseNo, expiry: driver.licenseExpiry },
      { type: 'id_card', number: driver.idCardNo, expiry: driver.idCardExpiry },
      { type: 'port_pass', number: '', expiry: driver.portPassExpiry },
    ];
    for (const document of documents) {
      if (!document.expiry) continue;
      items.push({
        key: `d:${driver.id}:${document.type}`,
        ownerKind: 'driver',
        ownerId: driver.id,
        ownerCode: driver.code,
        ownerName_ar: driver.name_ar,
        ownerName_en: driver.name_en,
        plate_ar: '',
        plate_en: '',
        docType: document.type,
        docId: null,
        number: document.number,
        issueDate: null,
        expiryDate: document.expiry,
        daysLeft: daysLeftOn(document.expiry, today),
        expiryStatus: expiryStatusOn(document.expiry, today),
        blocksDispatch: document.type === 'driving_license' && isExpiredOn(document.expiry, today),
      });
    }
  }
  return items.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.key.localeCompare(b.key));
}

/**
 * The expiry alert list: every document already expired or expiring within
 * `withinDays` (default 30), across vehicles and drivers, soonest first.
 */
export function expiringDocuments(data: LogisticsData, withinDays = 30, today: ISODate = todayISO()): ComplianceItem[] {
  return complianceDocuments(data, today).filter((item) => item.daysLeft <= withinDays);
}

/**
 * The most urgent document of each vehicle and driver (the one expiring
 * soonest, or longest expired), keyed by vehicle / driver id — the "worst
 * document" badge of the fleet and driver registers. Holders without any
 * dated document have no entry.
 */
export function soonestExpiryByOwner(data: LogisticsData, today: ISODate = todayISO()): Map<string, ComplianceItem> {
  const soonest = new Map<string, ComplianceItem>();
  // `complianceDocuments` is sorted by expiry date, so the first item of each holder is its most urgent one.
  for (const item of complianceDocuments(data, today)) if (!soonest.has(item.ownerId)) soonest.set(item.ownerId, item);
  return soonest;
}

/**
 * `true` when the vehicle's papers allow a dispatch as of `today`: a valid
 * Mulkiya and, for a truck, valid insurance. A missing document counts as
 * expired, exactly as `dispatchTrip` treats it.
 */
export function vehicleDocumentsValid(vehicle: Vehicle, today: ISODate = todayISO()): boolean {
  const valid = (type: 'mulkiya' | 'insurance') => {
    const document = currentDocument(vehicle, type);
    return !!document && !isExpiredOn(document.expiryDate, today);
  };
  return valid('mulkiya') && (vehicle.kind === 'trailer' || valid('insurance'));
}

/** `true` when the driver's licence is valid as of `today` (an expired licence stops `dispatchTrip`). */
export function driverLicenceValid(driver: Pick<Driver, 'licenseExpiry'>, today: ISODate = todayISO()): boolean {
  return !isExpiredOn(driver.licenseExpiry, today);
}

/** How many documents are in each expiry state. */
export function complianceCounts(data: LogisticsData, today: ISODate = todayISO()): Record<ExpiryStatus, number> {
  const counts: Record<ExpiryStatus, number> = { expired: 0, critical: 0, warning: 0, ok: 0 };
  for (const item of complianceDocuments(data, today)) counts[item.expiryStatus] += 1;
  return counts;
}

/* ---------------------------------- service -------------------------------- */

export type ServiceState = 'overdue' | 'due_soon' | 'ok';

/** Service position of one vehicle by odometer. */
export interface ServiceDue {
  vehicleId: string;
  kmSinceService: number;
  nextServiceAtKm: number;
  /** Km left before the next service; negative when overdue. */
  kmRemaining: number;
  status: ServiceState;
  lastServiceDate: ISODate | null;
}

/** Service position of one vehicle by odometer; `null` when it has no km interval. */
export function serviceStatus(vehicle: Vehicle): ServiceDue | null {
  if (vehicle.serviceIntervalKm <= 0) return null;
  const kmSinceService = Math.max(0, vehicle.odometerKm - vehicle.lastServiceOdometerKm);
  const kmRemaining = vehicle.serviceIntervalKm - kmSinceService;
  return {
    vehicleId: vehicle.id,
    kmSinceService,
    nextServiceAtKm: vehicle.lastServiceOdometerKm + vehicle.serviceIntervalKm,
    kmRemaining,
    status: kmRemaining < 0 ? 'overdue' : kmRemaining <= SERVICE_DUE_SOON_KM ? 'due_soon' : 'ok',
    lastServiceDate: vehicle.lastServiceDate,
  };
}

/**
 * Vehicles whose service is overdue or due soon by odometer interval, the most
 * overdue first. Pass `{ includeOk: true }` for the whole fleet.
 */
export function vehicleServiceDue(data: LogisticsData, opts: { includeOk?: boolean } = {}): ServiceDue[] {
  const rows: ServiceDue[] = [];
  for (const vehicle of data.vehicles) {
    const row = serviceStatus(vehicle);
    if (row && (opts.includeOk || row.status !== 'ok')) rows.push(row);
  }
  return rows.sort((a, b) => a.kmRemaining - b.kmRemaining);
}

/* ----------------------------------- fuel ---------------------------------- */

export interface FuelFill {
  log: FuelLog;
  /** Km since the previous full fill; `null` for a partial fill or the first full fill. */
  km: number | null;
  /** Litres added since the previous full fill, this fill included. */
  litres: number | null;
  /** Full-to-full consumption; `null` when it cannot be measured. */
  kmPerLitre: number | null;
  /** Pump price of this fill in whole baisa per litre (gross, as paid). */
  pricePerLitre: Baisa;
  /** The vehicle's trailing average before this fill; `null` until enough history exists. */
  trailingAverage: number | null;
  /** How far below the trailing average this fill is, in percent (negative = better). */
  dropPct: number | null;
  /** `true` when the fill is more than `EFFICIENCY_ALERT_DROP_PCT` below the trailing average. */
  alert: boolean;
}

/**
 * Per-fill consumption for the fuel logs of ONE vehicle (any order in, date
 * order out). Uses the full-to-full method: the km driven between two full
 * fills divided by every litre added since the first of them.
 */
export function fuelSeries(logs: readonly FuelLog[]): FuelFill[] {
  const sorted = [...logs].sort(
    (a, b) => a.date.localeCompare(b.date) || a.odometerKm - b.odometerKm || a.createdAt.localeCompare(b.createdAt),
  );
  const measured: { km: number; litres: number }[] = [];
  const fills: FuelFill[] = [];
  let lastFull: FuelLog | null = null;
  let litresSinceFull = 0;
  for (const log of sorted) {
    litresSinceFull += log.litres;
    const fill: FuelFill = {
      log,
      km: null,
      litres: null,
      kmPerLitre: null,
      pricePerLitre: log.litres > 0 ? roundBaisa(log.cost / log.litres) : 0,
      trailingAverage: null,
      dropPct: null,
      alert: false,
    };
    if (log.fullTank) {
      if (lastFull) {
        const km = log.odometerKm - lastFull.odometerKm;
        fill.km = km;
        fill.litres = litresSinceFull;
        if (km > 0 && litresSinceFull > 0) {
          const kmPerLitre = km / litresSinceFull;
          fill.kmPerLitre = kmPerLitre;
          const window = measured.slice(-EFFICIENCY_TRAILING_INTERVALS);
          if (window.length >= EFFICIENCY_MIN_INTERVALS) {
            const windowKm = window.reduce((sum, m) => sum + m.km, 0);
            const windowLitres = window.reduce((sum, m) => sum + m.litres, 0);
            const trailing = windowKm / windowLitres;
            fill.trailingAverage = trailing;
            fill.dropPct = (1 - kmPerLitre / trailing) * 100;
            fill.alert = kmPerLitre < trailing * (1 - EFFICIENCY_ALERT_DROP_PCT / 100) - 1e-9;
          }
          measured.push({ km, litres: litresSinceFull });
        }
      }
      lastFull = log;
      litresSinceFull = 0;
    }
    fills.push(fill);
  }
  return fills;
}

/** Fuel efficiency of one vehicle (see `fuelEfficiency`). */
export interface FuelEfficiency {
  vehicleId: string;
  /** Per-fill series in date order. */
  fills: FuelFill[];
  /** Km ÷ litres over every measured interval; `null` without two full fills. */
  averageKmPerLitre: number | null;
  /** Net baisa per litre over all fills; `null` without fills. */
  averageCostPerLitre: number | null;
  totalLitres: number;
  /** Net fuel cost (what the ledger carries). */
  totalCost: Baisa;
  /** Gross amount paid at the pump. */
  totalGross: Baisa;
  /** Fills flagged for low efficiency. */
  alerts: FuelFill[];
  /** The latest fill with a measured consumption. */
  latest: FuelFill | null;
  /** The latest measured fill is itself an alert. */
  hasActiveAlert: boolean;
}

function summariseFuel(vehicleId: string, fills: FuelFill[]): FuelEfficiency {
  let km = 0;
  let measuredLitres = 0;
  let totalLitres = 0;
  let totalCost = 0;
  let totalGross = 0;
  let latest: FuelFill | null = null;
  for (const fill of fills) {
    totalLitres += fill.log.litres;
    totalCost += fill.log.net;
    totalGross += fill.log.cost;
    if (fill.kmPerLitre !== null && fill.km !== null && fill.litres !== null) {
      km += fill.km;
      measuredLitres += fill.litres;
      latest = fill;
    }
  }
  return {
    vehicleId,
    fills,
    averageKmPerLitre: measuredLitres > 0 ? km / measuredLitres : null,
    averageCostPerLitre: totalLitres > 0 ? totalCost / totalLitres : null,
    totalLitres: roundQuantity(totalLitres),
    totalCost,
    totalGross,
    alerts: fills.filter((fill) => fill.alert),
    latest,
    hasActiveAlert: !!latest?.alert,
  };
}

/**
 * Fuel efficiency of one vehicle: the per-fill km/L series, the average and
 * the alerts. With a `period`, consumption is still measured against earlier
 * fills but only fills dated inside the period are reported.
 */
export function fuelEfficiency(data: LogisticsData, vehicleId: string, period?: Period): FuelEfficiency {
  const series = fuelSeries(data.fuelLogs.filter((log) => log.vehicleId === vehicleId));
  return summariseFuel(vehicleId, period ? series.filter((fill) => inPeriod(fill.log.date, period)) : series);
}

/** Fuel efficiency of the whole fleet (see `fleetFuelEfficiency`). */
export interface FleetFuelEfficiency {
  /** One entry per truck, including trucks with no fuel logs yet. */
  vehicles: FuelEfficiency[];
  averageKmPerLitre: number | null;
  averageCostPerLitre: number | null;
  totalLitres: number;
  totalCost: Baisa;
  totalGross: Baisa;
  /** Trucks whose latest measured fill is an efficiency alert. */
  alertVehicleIds: string[];
}

/** Fuel efficiency of every truck plus fleet averages (one pass over the fuel logs). */
export function fleetFuelEfficiency(data: LogisticsData, period?: Period): FleetFuelEfficiency {
  const byVehicle = new Map<string, FuelLog[]>();
  for (const log of data.fuelLogs) {
    const list = byVehicle.get(log.vehicleId);
    if (list) list.push(log);
    else byVehicle.set(log.vehicleId, [log]);
  }
  const vehicles: FuelEfficiency[] = [];
  let km = 0;
  let measuredLitres = 0;
  let totalLitres = 0;
  let totalCost = 0;
  let totalGross = 0;
  for (const vehicle of data.vehicles) {
    if (vehicle.kind !== 'truck') continue;
    const series = fuelSeries(byVehicle.get(vehicle.id) ?? []);
    const summary = summariseFuel(vehicle.id, period ? series.filter((fill) => inPeriod(fill.log.date, period)) : series);
    vehicles.push(summary);
    for (const fill of summary.fills) {
      if (fill.kmPerLitre !== null && fill.km !== null && fill.litres !== null) {
        km += fill.km;
        measuredLitres += fill.litres;
      }
    }
    totalLitres += summary.totalLitres;
    totalCost += summary.totalCost;
    totalGross += summary.totalGross;
  }
  return {
    vehicles,
    averageKmPerLitre: measuredLitres > 0 ? km / measuredLitres : null,
    averageCostPerLitre: totalLitres > 0 ? totalCost / totalLitres : null,
    totalLitres: roundQuantity(totalLitres),
    totalCost,
    totalGross,
    alertVehicleIds: vehicles.filter((v) => v.hasActiveAlert).map((v) => v.vehicleId),
  };
}

/* ------------------------------ km and running cost ------------------------ */

interface OdometerReading {
  date: ISODate;
  km: number;
}

/** Dated odometer readings per vehicle, from fuel logs and job cards, oldest first. */
function odometerReadings(data: LogisticsData): Map<string, OdometerReading[]> {
  const readings = new Map<string, OdometerReading[]>();
  const add = (vehicleId: string, date: ISODate, km: number) => {
    if (!(km > 0)) return;
    const list = readings.get(vehicleId);
    if (list) list.push({ date, km });
    else readings.set(vehicleId, [{ date, km }]);
  };
  for (const log of data.fuelLogs) add(log.vehicleId, log.date, log.odometerKm);
  for (const job of data.maintenanceJobs) add(job.vehicleId, job.date, job.odometerKm);
  for (const list of readings.values()) list.sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
  return readings;
}

/** Km a vehicle covered inside `period`, from its odometer readings (the live odometer closes a period that reaches today). */
function odometerKmInPeriod(vehicle: Vehicle, readings: readonly OdometerReading[], period: Period, today: ISODate): number {
  let start: number | null = null;
  let end: number | null = null;
  for (const reading of readings) {
    if (reading.date < period.from) start = reading.km;
    else if (reading.date <= period.to) {
      if (start === null) start = reading.km;
      end = reading.km;
    }
  }
  if (period.to >= today) end = Math.max(end ?? 0, vehicle.odometerKm);
  if (start === null || end === null) return 0;
  return Math.max(0, end - start);
}

/** Loaded km of delivered trips per truck (and per trailer) inside `period`, by Oman delivery date. */
function deliveredKmByVehicle(data: LogisticsData, period: Period): Map<string, number> {
  const km = new Map<string, number>();
  for (const trip of data.trips) {
    if (trip.status !== 'delivered' || !trip.deliveredAt || !inPeriod(toOmanDate(trip.deliveredAt), period)) continue;
    for (const id of [trip.truckId, trip.trailerId]) if (id) km.set(id, (km.get(id) ?? 0) + trip.distanceKm);
  }
  return km;
}

const jobCost = (job: MaintenanceJob): Baisa => job.labourCost + job.partsCost;

/** Running costs of one vehicle over a period (see `vehicleCostSummary`). */
export interface VehicleCostSummary {
  vehicleId: string;
  period: Period;
  /** Net fuel cost of fills dated in the period. */
  fuelCost: Baisa;
  fuelLitres: number;
  /** Net labour + parts of jobs completed in the period. */
  maintenanceCost: Baisa;
  /** Fuel + maintenance. */
  runningCost: Baisa;
  /** Km covered in the period (odometer readings, never less than the delivered trip distance). */
  km: number;
  /** Running cost per km in baisa; `null` when no km were recorded. */
  costPerKm: number | null;
  /** Trips delivered in the period. */
  trips: number;
  /** Freight charged on those trips (net). */
  revenue: Baisa;
  /** Driver allowances, gate fees and other costs of those trips. */
  tripCosts: Baisa;
}

/** Fuel, maintenance and cost per km of one vehicle over a period. */
export function vehicleCostSummary(
  data: LogisticsData,
  vehicleId: string,
  period: Period,
  today: ISODate = todayISO(),
): VehicleCostSummary {
  const vehicle = data.vehicles.find((v) => v.id === vehicleId);
  let fuelCost = 0;
  let fuelLitres = 0;
  for (const log of data.fuelLogs) {
    if (log.vehicleId === vehicleId && inPeriod(log.date, period)) {
      fuelCost += log.net;
      fuelLitres += log.litres;
    }
  }
  let maintenanceCost = 0;
  for (const job of data.maintenanceJobs) {
    if (job.vehicleId === vehicleId && job.status === 'completed' && inPeriod(job.completedDate, period)) maintenanceCost += jobCost(job);
  }
  let trips = 0;
  let revenue = 0;
  let tripCosts = 0;
  let tripKm = 0;
  for (const trip of data.trips) {
    if (trip.status !== 'delivered' || !trip.deliveredAt || !inPeriod(toOmanDate(trip.deliveredAt), period)) continue;
    if (trip.truckId !== vehicleId && trip.trailerId !== vehicleId) continue;
    trips += 1;
    tripKm += trip.distanceKm;
    if (trip.truckId === vehicleId) {
      revenue += trip.freightCharge;
      tripCosts += trip.costs.driverAllowance + trip.costs.gateFees + trip.costs.otherCosts;
    }
  }
  const odometerKm = vehicle ? odometerKmInPeriod(vehicle, odometerReadings(data).get(vehicleId) ?? [], period, today) : 0;
  const km = roundQuantity(Math.max(odometerKm, tripKm));
  const runningCost = fuelCost + maintenanceCost;
  return {
    vehicleId,
    period,
    fuelCost,
    fuelLitres: roundQuantity(fuelLitres),
    maintenanceCost,
    runningCost,
    km,
    costPerKm: km > 0 ? runningCost / km : null,
    trips,
    revenue,
    tripCosts,
  };
}

/** Running costs of every vehicle over a period (see `fleetCostSummary`). */
export interface FleetCostSummary {
  period: Period;
  /** One row per truck and trailer, the highest running cost first. */
  rows: VehicleCostSummary[];
  totals: {
    fuelCost: Baisa;
    fuelLitres: number;
    maintenanceCost: Baisa;
    runningCost: Baisa;
    /** Km covered by the trucks (trailers run with them and are not counted twice). */
    km: number;
    /** Fleet running cost per truck km in baisa; `null` when no km were recorded. */
    costPerKm: number | null;
  };
}

/** Fuel, maintenance and cost per km of every truck and trailer over a period, with fleet totals. */
export function fleetCostSummary(data: LogisticsData, period: Period, today: ISODate = todayISO()): FleetCostSummary {
  const rows = data.vehicles.map((vehicle) => vehicleCostSummary(data, vehicle.id, period, today));
  const kinds = new Map(data.vehicles.map((vehicle) => [vehicle.id, vehicle.kind]));
  const totals: FleetCostSummary['totals'] = { fuelCost: 0, fuelLitres: 0, maintenanceCost: 0, runningCost: 0, km: 0, costPerKm: null };
  for (const row of rows) {
    totals.fuelCost += row.fuelCost;
    totals.fuelLitres += row.fuelLitres;
    totals.maintenanceCost += row.maintenanceCost;
    totals.runningCost += row.runningCost;
    if (kinds.get(row.vehicleId) === 'truck') totals.km += row.km;
  }
  totals.fuelLitres = roundQuantity(totals.fuelLitres);
  totals.km = roundQuantity(totals.km);
  totals.costPerKm = totals.km > 0 ? totals.runningCost / totals.km : null;
  rows.sort((a, b) => b.runningCost - a.runningCost || a.vehicleId.localeCompare(b.vehicleId));
  return { period, rows, totals };
}

/** The fleet maintenance cost per km and what it was computed from. */
export interface MaintenanceRate {
  period: Period;
  /** Net maintenance spend of the whole fleet (trucks and trailers) in the window. */
  cost: Baisa;
  /** Km covered by the trucks in the window. */
  km: number;
  /** Baisa per km (not rounded); 0 when no km were recorded. */
  perKm: number;
}

/**
 * Fleet maintenance cost per km over the trailing window (default
 * `MAINTENANCE_RATE_WINDOW_DAYS` = 90 days): completed job cards ÷ km covered
 * by the trucks. This is the rate a trip's maintenance allocation uses.
 */
export function maintenanceCostPerKm(
  data: LogisticsData,
  opts: { days?: number; today?: ISODate } = {},
): MaintenanceRate {
  const today = opts.today ?? todayISO();
  const period = lastDays(opts.days ?? MAINTENANCE_RATE_WINDOW_DAYS, today);
  let cost = 0;
  for (const job of data.maintenanceJobs) {
    if (job.status === 'completed' && inPeriod(job.completedDate, period)) cost += jobCost(job);
  }
  const readings = odometerReadings(data);
  const tripKm = deliveredKmByVehicle(data, period);
  let km = 0;
  for (const vehicle of data.vehicles) {
    if (vehicle.kind !== 'truck') continue;
    km += Math.max(odometerKmInPeriod(vehicle, readings.get(vehicle.id) ?? [], period, today), tripKm.get(vehicle.id) ?? 0);
  }
  km = roundQuantity(km);
  return { period, cost, km, perKm: km > 0 ? cost / km : 0 };
}

/* --------------------------------- workshop -------------------------------- */

/** Open job cards, oldest first. */
export function openMaintenanceJobs(data: LogisticsData): MaintenanceJob[] {
  return data.maintenanceJobs.filter((job) => job.status === 'open').sort((a, b) => a.date.localeCompare(b.date));
}

/** Maintenance spend of one job type. */
export interface MaintenanceTypeTotal {
  type: MaintenanceType;
  jobs: number;
  labourCost: Baisa;
  partsCost: Baisa;
  total: Baisa;
}

/** Completed maintenance spend by job type for a period (optionally one vehicle), largest first. */
export function maintenanceByType(data: LogisticsData, period: Period, vehicleId?: string): MaintenanceTypeTotal[] {
  const totals = new Map<MaintenanceType, MaintenanceTypeTotal>();
  for (const job of data.maintenanceJobs) {
    if (job.status !== 'completed' || !inPeriod(job.completedDate, period)) continue;
    if (vehicleId && job.vehicleId !== vehicleId) continue;
    const row = totals.get(job.type) ?? { type: job.type, jobs: 0, labourCost: 0, partsCost: 0, total: 0 };
    row.jobs += 1;
    row.labourCost += job.labourCost;
    row.partsCost += job.partsCost;
    row.total += jobCost(job);
    totals.set(job.type, row);
  }
  return Array.from(totals.values()).sort((a, b) => b.total - a.total);
}
