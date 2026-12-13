/**
 * Presentation-only derivations of the dashboard module: rows for the live
 * trips board, the attention list and the compliance register, chart series,
 * and the geometry of the corridor map. Business rules stay in the data
 * layer — everything here joins, groups or lays out what its selectors return.
 */
import type { Role } from '@/core/auth';
import { addDays, addMonths, fiscalYearOf, monthKey, toOmanDate, type ExpiryStatus } from '@/core/date';
import type { LedgerEntry } from '@/core/ledger';
import type { Baisa, ISODate, ISODateTime, Msg } from '@/core/types';
import {
  ACTIVE_TRIP_STATUSES,
  complianceDocuments,
  currentDocument,
  dispatchReadiness,
  driverLicenceValid,
  fleetFuelEfficiency,
  fuelVsRevenueByMonth,
  getLocation,
  indexById,
  isExpiredOn,
  isTripDelayed,
  lastDays,
  LOGISTICS_ROLES,
  onTimeDeliveryRate,
  receivablesAging,
  routePath,
  tripDelayMinutes,
  tripProgress,
  vehicleDocumentsValid,
  vehicleServiceDue,
  wasDeliveredLate,
  type Client,
  type ComplianceDocType,
  type ComplianceItem,
  type DispatchIssue,
  type Driver,
  type Location,
  type LogisticsData,
  type OnTimeRate,
  type Period,
  type ServiceDue,
  type Trip,
  type TripStatus,
  type Vehicle,
} from '@/sectors/logistics/data';

/* ---------------------------------- roles ---------------------------------- */

/** Revenue, receivables and invoicing figures: the roles that may open the billing screens. */
export const FINANCE_ROLES: readonly Role[] = LOGISTICS_ROLES.billing;
/** Fuel and maintenance money: the roles that may open the fuel and workshop registers. */
export const COST_ROLES: readonly Role[] = ['logistics_manager', 'fleet_supervisor', 'logistics_accountant'];

/* ---------------------------------- periods -------------------------------- */

/** The period of the same length that ends the day before `period` starts. */
export function previousPeriod(period: Period): Period {
  const days = Math.round((Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000) + 1;
  const to = addDays(period.from, -1);
  return { from: addDays(to, -(days - 1)), to };
}

/** On-time delivery over the last 30 days against the 30 days before them. */
export interface OnTimeComparison {
  current: OnTimeRate;
  previous: OnTimeRate;
  /** Change in percentage points; `null` when either period has no delivery. */
  deltaPts: number | null;
}

export function onTimeComparison(data: LogisticsData, today: ISODate): OnTimeComparison {
  const period = lastDays(30, today);
  const current = onTimeDeliveryRate(data, period);
  const previous = onTimeDeliveryRate(data, previousPeriod(period));
  return {
    current,
    previous,
    deltaPts: current.ratePct !== null && previous.ratePct !== null ? current.ratePct - previous.ratePct : null,
  };
}

/* ------------------------------- live trips board --------------------------- */

/** An active trip joined to everything a board row or a map popover shows. */
export interface LiveTrip {
  trip: Trip;
  client: Client | undefined;
  truck: Vehicle | undefined;
  trailer: Vehicle | undefined;
  driver: Driver | undefined;
  origin: Location | undefined;
  destination: Location | undefined;
  delayed: boolean;
  /** Minutes past the promised delivery time (0 when on schedule). */
  delayMinutes: number;
  /** When the current status was recorded. */
  statusAt: ISODateTime;
  /** 0–100 along the route. */
  progressPct: number;
  /** Estimated position on the schematic map (0–100 box). */
  position: { x: number; y: number } | null;
  /** The last corridor node the truck was recorded at. */
  lastPlace: Location | undefined;
}

/** Every trip on the road, the delayed ones first, then by promised delivery time. */
export function buildLiveTrips(data: LogisticsData, now: number): LiveTrip[] {
  const clients = indexById(data.clients);
  const vehicles = indexById(data.vehicles);
  const drivers = indexById(data.drivers);
  return data.trips
    .filter((trip) => ACTIVE_TRIP_STATUSES.includes(trip.status))
    .map((trip): LiveTrip => {
      const progress = tripProgress(trip, now);
      const last = trip.statusHistory[trip.statusHistory.length - 1];
      return {
        trip,
        client: clients.get(trip.clientId),
        truck: trip.truckId ? vehicles.get(trip.truckId) : undefined,
        trailer: trip.trailerId ? vehicles.get(trip.trailerId) : undefined,
        driver: trip.driverId ? drivers.get(trip.driverId) : undefined,
        origin: getLocation(trip.originId),
        destination: getLocation(trip.destinationId),
        delayed: isTripDelayed(trip, now),
        delayMinutes: tripDelayMinutes(trip, now),
        statusAt: last?.at ?? trip.dispatchedAt ?? trip.updatedAt,
        progressPct: progress.pct,
        position: progress.position,
        lastPlace: getLocation(progress.lastLocationId),
      };
    })
    .sort(
      (a, b) =>
        Number(b.delayed) - Number(a.delayed) ||
        a.trip.promisedDeliveryAt.localeCompare(b.trip.promisedDeliveryAt) ||
        a.trip.waybillNo.localeCompare(b.trip.waybillNo),
    );
}

/** The board's groups, in pipeline order; every active status has a group, also an empty one. */
export function groupLiveTrips(trips: readonly LiveTrip[]): { status: TripStatus; trips: LiveTrip[] }[] {
  return ACTIVE_TRIP_STATUSES.map((status) => ({ status, trips: trips.filter((row) => row.trip.status === status) }));
}

/** Whole minutes since an instant, never negative. */
export function minutesAgo(instant: ISODateTime, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(instant)) / 60_000));
}

/** `WB-2026-02075` → `02075`: the running number alone, for a map label on a narrow screen. */
export function shortWaybill(waybillNo: string): string {
  const tail = waybillNo.split('-').pop();
  return tail && tail !== waybillNo ? tail : waybillNo;
}

/* -------------------------------- attention list ---------------------------- */

/** A booked trip and what stands between it and dispatch. */
export interface AwaitingTrip {
  trip: Trip;
  client: Client | undefined;
  origin: Location | undefined;
  destination: Location | undefined;
  ready: boolean;
  /** Only overridable issues remain: the manager can release it. */
  needsApproval: boolean;
  /** The first thing to fix (a blocking issue before an overridable one); `null` when ready. */
  issue: DispatchIssue | null;
  /** Past its promised delivery time while still not dispatched. */
  delayed: boolean;
}

export interface ServiceAlert {
  vehicle: Vehicle;
  due: ServiceDue;
}

export interface FuelAlert {
  vehicle: Vehicle;
  kmPerLitre: number;
  /** Percent below the truck's trailing average; `null` when it cannot be measured. */
  dropPct: number | null;
  date: ISODate;
}

export interface OverdueReceivables {
  overdue: Baisa;
  total: Baisa;
  /** Clients with an amount past due. */
  clients: number;
}

export interface Attention {
  awaiting: AwaitingTrip[];
  service: ServiceAlert[];
  fuel: FuelAlert[];
  receivables: OverdueReceivables;
}

/** What the attention list shows: booked trips, service due by odometer, fuel alerts and overdue receivables. */
export function buildAttention(data: LogisticsData, now: number): Attention {
  const today = toOmanDate(now);
  const clients = indexById(data.clients);
  const vehicles = indexById(data.vehicles);

  const awaiting = data.trips
    .filter((trip) => trip.status === 'booked')
    .sort((a, b) => a.pickupAt.localeCompare(b.pickupAt) || a.waybillNo.localeCompare(b.waybillNo))
    .map((trip): AwaitingTrip => {
      const readiness = dispatchReadiness(data, trip, today);
      return {
        trip,
        client: clients.get(trip.clientId),
        origin: getLocation(trip.originId),
        destination: getLocation(trip.destinationId),
        ready: readiness.ready,
        needsApproval: !readiness.ready && readiness.readyWithOverride,
        issue: readiness.blocking[0] ?? readiness.overridable[0] ?? null,
        delayed: isTripDelayed(trip, now),
      };
    });

  const service: ServiceAlert[] = [];
  for (const due of vehicleServiceDue(data)) {
    const vehicle = vehicles.get(due.vehicleId);
    // A vehicle taken out of service is not waiting for anything.
    if (vehicle && vehicle.status !== 'out_of_service') service.push({ vehicle, due });
  }

  const fuel: FuelAlert[] = [];
  for (const efficiency of fleetFuelEfficiency(data).vehicles) {
    const vehicle = vehicles.get(efficiency.vehicleId);
    const latest = efficiency.latest;
    if (!vehicle || !efficiency.hasActiveAlert || !latest || latest.kmPerLitre === null) continue;
    fuel.push({ vehicle, kmPerLitre: latest.kmPerLitre, dropPct: latest.dropPct, date: latest.log.date });
  }
  fuel.sort((a, b) => (b.dropPct ?? 0) - (a.dropPct ?? 0) || a.vehicle.code.localeCompare(b.vehicle.code));

  const aging = receivablesAging(data, today);
  return {
    awaiting,
    service,
    fuel,
    receivables: { overdue: aging.totals.overdue, total: aging.totals.total, clients: aging.rows.filter((row) => row.overdue > 0).length },
  };
}

/* ----------------------------------- charts --------------------------------- */

/** One month of the fuel-against-revenue chart; `null` figures for a month that has not started. */
export interface FuelRevenueMonth {
  month: string;
  revenue: Baisa | null;
  fuel: Baisa | null;
  fuelPct: number | null;
}

export interface FuelRevenueYear {
  fy: number;
  months: FuelRevenueMonth[];
  revenue: Baisa;
  fuel: Baisa;
  fuelPct: number | null;
}

/**
 * Freight revenue (waybills + contracts) and fuel spend for each month of a
 * fiscal year, from the group ledger. Months after `today` carry no value, so
 * the chart shows them as not yet reached rather than as zero.
 */
export function fuelRevenueYear(entries: readonly LedgerEntry[], fy: number, today: ISODate): FuelRevenueYear {
  const currentMonth = monthKey(today);
  let revenue = 0;
  let fuel = 0;
  const months = fuelVsRevenueByMonth(entries, fy).map((row): FuelRevenueMonth => {
    if (row.month > currentMonth) return { month: row.month, revenue: null, fuel: null, fuelPct: null };
    revenue += row.revenue;
    fuel += row.fuel;
    return { month: row.month, revenue: row.revenue, fuel: row.fuel, fuelPct: row.fuelPct };
  });
  return { fy, months, revenue, fuel, fuelPct: revenue > 0 ? (fuel / revenue) * 100 : null };
}

/** The fiscal years the chart offers: the current one and the one before. */
export function chartFiscalYears(today: ISODate): { current: number; previous: number } {
  const current = fiscalYearOf(today);
  return { current, previous: current - 1 };
}

/** Deliveries of one Oman calendar day. */
export interface DeliveryDay {
  date: ISODate;
  onTime: number;
  late: number;
}

/** Deliveries per day, on time and late, for the last `days` days (oldest first, today last). */
export function deliveriesByDay(data: LogisticsData, days: number, today: ISODate): DeliveryDay[] {
  const rows = new Map<ISODate, DeliveryDay>();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset);
    rows.set(date, { date, onTime: 0, late: 0 });
  }
  for (const trip of data.trips) {
    if (trip.status !== 'delivered' || !trip.deliveredAt) continue;
    const row = rows.get(toOmanDate(trip.deliveredAt));
    if (!row) continue;
    if (wasDeliveredLate(trip)) row.late += 1;
    else row.onTime += 1;
  }
  return Array.from(rows.values());
}

/* --------------------------------- compliance ------------------------------- */

/** A document of the compliance register, flagged when its holder cannot be dispatched. */
export interface ComplianceRow extends ComplianceItem {
  /** The vehicle or driver holding this document is refused by dispatch (for this or another document). */
  holderBlocked: boolean;
}

/** Why dispatch refuses a vehicle or a driver. */
export type BlockReason = 'mulkiya' | 'insurance' | 'driving_license';

/** A vehicle or driver that `dispatchTrip` refuses because of its papers. */
export interface BlockedHolder {
  kind: 'vehicle' | 'driver';
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  plate_ar: string;
  plate_en: string;
  reasons: BlockReason[];
}

/**
 * Vehicles without a valid Mulkiya (or, for a truck, valid insurance) and
 * drivers with an expired licence — the same test dispatch applies, so a
 * vehicle whose Mulkiya was never recorded is listed too.
 */
export function blockedHolders(data: LogisticsData, today: ISODate): BlockedHolder[] {
  const holders: BlockedHolder[] = [];
  for (const vehicle of data.vehicles) {
    if (vehicleDocumentsValid(vehicle, today)) continue;
    const lapsed = (type: 'mulkiya' | 'insurance') => {
      const document = currentDocument(vehicle, type);
      return !document || isExpiredOn(document.expiryDate, today);
    };
    const reasons: BlockReason[] = [];
    if (lapsed('mulkiya')) reasons.push('mulkiya');
    if (vehicle.kind === 'truck' && lapsed('insurance')) reasons.push('insurance');
    holders.push({
      kind: 'vehicle',
      id: vehicle.id,
      code: vehicle.code,
      name_ar: vehicle.name_ar,
      name_en: vehicle.name_en,
      plate_ar: vehicle.plate_ar,
      plate_en: vehicle.plate_en,
      reasons,
    });
  }
  for (const driver of data.drivers) {
    if (driverLicenceValid(driver, today)) continue;
    holders.push({
      kind: 'driver',
      id: driver.id,
      code: driver.code,
      name_ar: driver.name_ar,
      name_en: driver.name_en,
      plate_ar: '',
      plate_en: '',
      reasons: ['driving_license'],
    });
  }
  return holders;
}

/** Every document of the register, soonest expiry first, with the holder's dispatch flag. */
export function buildComplianceRows(data: LogisticsData, today: ISODate): ComplianceRow[] {
  const blocked = new Set(blockedHolders(data, today).map((holder) => holder.id));
  return complianceDocuments(data, today).map((item) => ({ ...item, holderBlocked: blocked.has(item.ownerId) }));
}

/** The register's state filter: an expiry state, or the documents that stop a dispatch. */
export type StateFilter = '' | ExpiryStatus | 'blocked';
export const STATE_FILTERS: readonly Exclude<StateFilter, ''>[] = ['expired', 'critical', 'warning', 'ok', 'blocked'];
export type HolderKindFilter = 'all' | 'vehicle' | 'driver';

export interface ComplianceFilters {
  state: StateFilter;
  docType: ComplianceDocType | '';
  holderKind: HolderKindFilter;
  holderId: string | null;
}

export const NO_COMPLIANCE_FILTERS: ComplianceFilters = { state: '', docType: '', holderKind: 'all', holderId: null };

export function hasComplianceFilters(filters: ComplianceFilters): boolean {
  return filters.state !== '' || filters.docType !== '' || filters.holderKind !== 'all' || filters.holderId !== null;
}

export function filterComplianceRows(rows: readonly ComplianceRow[], filters: ComplianceFilters): ComplianceRow[] {
  return rows.filter(
    (row) =>
      (filters.state === '' || (filters.state === 'blocked' ? row.blocksDispatch : row.expiryStatus === filters.state)) &&
      (filters.docType === '' || row.docType === filters.docType) &&
      (filters.holderKind === 'all' || row.ownerKind === filters.holderKind) &&
      (filters.holderId === null || row.ownerId === filters.holderId),
  );
}

/** Documents per expiry state, split by who holds them — the figures on the summary tiles. */
export type ComplianceSummary = Record<ExpiryStatus | 'blocked', { total: number; vehicles: number; drivers: number }>;

export function summariseCompliance(rows: readonly ComplianceRow[], blocked: readonly BlockedHolder[]): ComplianceSummary {
  const empty = () => ({ total: 0, vehicles: 0, drivers: 0 });
  const summary: ComplianceSummary = { expired: empty(), critical: empty(), warning: empty(), ok: empty(), blocked: empty() };
  for (const row of rows) {
    const bucket = summary[row.expiryStatus];
    bucket.total += 1;
    if (row.ownerKind === 'vehicle') bucket.vehicles += 1;
    else bucket.drivers += 1;
  }
  // The "cannot be dispatched" tile counts holders, not documents.
  for (const holder of blocked) {
    summary.blocked.total += 1;
    if (holder.kind === 'vehicle') summary.blocked.vehicles += 1;
    else summary.blocked.drivers += 1;
  }
  return summary;
}

/** The fields of the renew form. */
export interface RenewalDraft {
  number: string;
  issueDate: ISODate | '';
  expiryDate: ISODate | '';
}

/** One year after a date: the usual validity of a Mulkiya, an insurance policy or a pass. */
export function oneYearFrom(date: ISODate): ISODate {
  return addMonths(date, 12);
}

/**
 * A renewal as it usually goes: the same number, issued where the old validity
 * ends (or today, when it has lapsed) and valid for a year.
 */
export function defaultRenewal(item: Pick<ComplianceItem, 'number' | 'expiryDate'>, today: ISODate): RenewalDraft {
  const issueDate = item.expiryDate < today ? today : item.expiryDate;
  return { number: item.number, issueDate, expiryDate: oneYearFrom(issueDate) };
}

/** Does this document carry a number / an issue date in the data layer? */
export function renewalFields(item: Pick<ComplianceItem, 'ownerKind' | 'docType'>): { number: boolean; numberRequired: boolean; issueDate: boolean } {
  if (item.ownerKind === 'vehicle') return { number: true, numberRequired: true, issueDate: true };
  return { number: item.docType !== 'port_pass', numberRequired: item.docType === 'driving_license', issueDate: false };
}

export interface RenewalProblems {
  number?: 'number_required' | 'license_required';
  issueDate?: 'required';
  expiryDate?: 'required';
  dates?: 'invalid_dates';
}

/** What is wrong with a renewal before it is sent to the store (the store re-checks). */
export function renewalProblems(item: Pick<ComplianceItem, 'ownerKind' | 'docType'>, draft: RenewalDraft): RenewalProblems {
  const fields = renewalFields(item);
  const problems: RenewalProblems = {};
  if (fields.numberRequired && draft.number.trim() === '') problems.number = item.ownerKind === 'driver' ? 'license_required' : 'number_required';
  if (fields.issueDate && draft.issueDate === '') problems.issueDate = 'required';
  if (draft.expiryDate === '') problems.expiryDate = 'required';
  if (fields.issueDate && draft.issueDate !== '' && draft.expiryDate !== '' && draft.issueDate > draft.expiryDate) problems.dates = 'invalid_dates';
  return problems;
}

/* ------------------------------- corridor map ------------------------------- */

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The part of the schematic 0–100 box the map draws (all nodes and the outline fit inside). */
export const MAP_EXTENT = { minX: 2, maxX: 100, minY: 0, maxY: 100 } as const;

/**
 * Outline of the Sultanate in the same schematic box as the corridor nodes
 * (north coast at the top, Salalah bottom-left, Sur on the eastern tip). It is
 * drawn around the nodes, not from survey data: ports sit on the coast and
 * border crossings on the border.
 */
export const OMAN_OUTLINE: readonly (readonly [number, number])[] = [
  // Sea of Oman coast, from the UAE border down to Ras al Hadd
  [60, 9],
  [61.5, 14],
  [62, 18.5],
  [65.5, 21],
  [70.5, 22.5],
  [75.5, 24],
  [80.5, 26],
  [84.5, 28],
  [88.5, 31.5],
  [92.5, 35.5],
  [96, 37.5],
  [98.5, 39],
  // Arabian Sea coast down to Dhofar
  [97.5, 42.5],
  [95, 47],
  [91, 52],
  [87, 56.5],
  [84.5, 58.5],
  [82, 61.5],
  [77.5, 60.5],
  [75, 63.5],
  [74.5, 67.5],
  [76, 74],
  [69.5, 76.5],
  [63.5, 79.5],
  [59.5, 83.5],
  [55, 85.5],
  [48.5, 86.5],
  [44.5, 90.5],
  [41, 95],
  [36, 97],
  [28, 98],
  [21, 98.8],
  [15.5, 99],
  // Land border: Yemen, Saudi Arabia, the UAE
  [11, 92],
  [7.5, 85],
  [4, 72.5],
  [37.5, 62.5],
  [37.5, 43.5],
  [35.5, 37],
  [40.5, 28.5],
  [44.5, 20.5],
  [46, 16],
  [49.5, 11.5],
  [54, 10],
  [57, 8],
];

/** The Musandam exclave, north of the UAE's east coast. */
export const MUSANDAM_OUTLINE: readonly (readonly [number, number])[] = [
  [56.5, 5],
  [55.6, 2.6],
  [57.2, 0.8],
  [59.2, 1.6],
  [59.6, 4],
  [58.2, 5.6],
];

/** Short names for the map, where the full name of a node would not fit beside its dot. */
export const MAP_NAMES: Readonly<Record<string, Msg>> = {
  muscat: { en: 'Muscat', ar: 'مسقط' },
  khazaen: { en: 'Khazaen', ar: 'خزائن' },
  sohar: { en: 'Sohar Port', ar: 'ميناء صحار' },
  khatmat_malaha: { en: 'Khatmat Malaha', ar: 'خطمة ملاحة' },
  al_wajajah: { en: 'Al Wajajah', ar: 'الوجاجة' },
  hafeet: { en: 'Hafeet', ar: 'حفيت' },
  rub_al_khali: { en: 'Rub’ al Khali', ar: 'الربع الخالي' },
  duqm: { en: 'Duqm Port', ar: 'ميناء الدقم' },
  salalah: { en: 'Salalah Port', ar: 'ميناء صلالة' },
  al_mazyunah: { en: 'Al Mazyunah', ar: 'المزيونة' },
};

/** Nodes that keep their name on a narrow map; the rest are named only when a trip starts or ends there. */
export const MAP_HUBS: readonly string[] = ['sur', 'muscat', 'sohar', 'nizwa', 'duqm', 'salalah'];

export type Side = 'E' | 'W' | 'N' | 'S' | 'NE' | 'NW' | 'SE' | 'SW';
export const SIDES: readonly Side[] = ['E', 'W', 'N', 'S', 'NE', 'NW', 'SE', 'SW'];

/** Where each node's name sits when there is room: towards the sea or the empty side of its corridors. */
export const MAP_LABEL_SIDES: Readonly<Record<string, readonly Side[]>> = {
  sur: ['S', 'N', 'SW'],
  muscat: ['NE', 'N', 'E'],
  khazaen: ['N', 'NE', 'NW'],
  sohar: ['E', 'NE', 'SE'],
  khatmat_malaha: ['E', 'NE', 'N'],
  al_wajajah: ['N', 'NW', 'W'],
  buraimi: ['W', 'SW', 'NW'],
  hafeet: ['W', 'SW', 'S'],
  ibri: ['S', 'SW', 'W'],
  rub_al_khali: ['W', 'SW', 'S'],
  nizwa: ['SW', 'S', 'W'],
  ibra: ['S', 'SE', 'E'],
  sinaw: ['E', 'SE', 'S'],
  adam: ['SW', 'W', 'S'],
  haima: ['W', 'NW', 'SW'],
  duqm: ['E', 'SE', 'NE'],
  thumrait: ['E', 'NE', 'W'],
  salalah: ['E', 'SE', 'W'],
  al_mazyunah: ['N', 'NE', 'E'],
};

/** Height of the map for a container width: taller than wide on a phone, a wide panel on a desk. */
export function mapHeightFor(width: number): number {
  if (width <= 0) return 0;
  if (width < 520) return Math.round(width * 1.1);
  return Math.round(Math.min(640, Math.max(420, width * 0.78)));
}

/** Schematic coordinates → pixels inside a `width × height` drawing with `pad` px of margin. */
export function createProjection(width: number, height: number, pad = 18): (point: Point) => Point {
  const sx = (width - pad * 2) / (MAP_EXTENT.maxX - MAP_EXTENT.minX);
  const sy = (height - pad * 2) / (MAP_EXTENT.maxY - MAP_EXTENT.minY);
  return (point) => ({
    x: Math.round((pad + (point.x - MAP_EXTENT.minX) * sx) * 10) / 10,
    y: Math.round((pad + (point.y - MAP_EXTENT.minY) * sy) * 10) / 10,
  });
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Index of the leg (`path[i] → path[i + 1]`) a point lies closest to. */
export function nearestLeg(path: readonly Point[], point: Point): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let index = 0; index < path.length - 1; index += 1) {
    const a = path[index];
    const b = path[index + 1];
    const lengthSq = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / lengthSq));
    const d = distance(point, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    // A truck standing on a node is equally close to the legs on both sides of it: either answer draws the same split.
    if (d <= bestDistance) {
      best = index;
      bestDistance = d;
    }
  }
  return best;
}

/** A trip to draw: where it is and the route it follows, in pixels. */
export interface MarkerInput {
  id: string;
  position: Point;
  /** Route nodes from origin to destination. */
  path: readonly Point[];
}

export interface MarkerLayout {
  id: string;
  /** Centre of the marker after it has been moved clear of nodes and other markers. */
  x: number;
  y: number;
  /** The estimated position itself (where the travelled part of the route ends). */
  at: Point;
  /** The leg of the route the trip is on. */
  leg: number;
}

/**
 * Place the trip markers. A truck standing at a node (not yet departed, held
 * at a checkpoint, waiting at the gate) is drawn on its leg just outside the
 * node so both stay visible, and markers that would cover each other are
 * pushed apart.
 */
export function layoutMarkers(
  inputs: readonly MarkerInput[],
  bounds: { width: number; height: number },
  options: { radius?: number; nodeClearance?: number } = {},
): MarkerLayout[] {
  const radius = options.radius ?? 12;
  const clearance = options.nodeClearance ?? radius + 6;
  const markers = inputs.map((input): MarkerLayout => {
    const { path, position } = input;
    let x = position.x;
    let y = position.y;
    let nearest = -1;
    let nearestDistance = Infinity;
    path.forEach((node, index) => {
      const d = distance(node, position);
      if (d < nearestDistance) {
        nearest = index;
        nearestDistance = d;
      }
    });
    if (nearest >= 0 && nearestDistance < clearance && path.length > 1) {
      // At the origin the truck sits on the first leg; anywhere else on the leg it arrived by.
      const node = path[nearest];
      const towards = nearest === 0 ? path[1] : path[nearest - 1];
      const legLength = distance(node, towards);
      if (legLength > 0) {
        const step = Math.min(clearance, legLength / 2);
        x = node.x + ((towards.x - node.x) / legLength) * step;
        y = node.y + ((towards.y - node.y) / legLength) * step;
      }
    }
    return { id: input.id, x, y, at: { ...position }, leg: path.length > 1 ? nearestLeg(path, position) : 0 };
  });

  const minGap = radius * 2 + 2;
  for (let pass = 0; pass < 12; pass += 1) {
    let moved = false;
    for (let i = 0; i < markers.length; i += 1) {
      for (let j = i + 1; j < markers.length; j += 1) {
        const a = markers[i];
        const b = markers[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= minGap) continue;
        if (d < 0.01) {
          // Two trucks on the same spot: part them in a direction fixed by their order, so the layout is stable.
          const angle = (i * 7 + j * 13) * 0.6;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          d = 1;
        }
        const push = (minGap - d) / 2;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  for (const marker of markers) {
    marker.x = Math.round(Math.min(bounds.width - radius, Math.max(radius, marker.x)) * 10) / 10;
    marker.y = Math.round(Math.min(bounds.height - radius, Math.max(radius, marker.y)) * 10) / 10;
  }
  return markers;
}

/** A label to place beside an anchor point. */
export interface LabelRequest {
  id: string;
  /** Anchor centre. */
  cx: number;
  cy: number;
  /** Label size. */
  w: number;
  h: number;
  /** Distance from the anchor centre to the label's nearest edge. */
  gap: number;
  /** Sides to try first, in order. */
  prefer?: readonly Side[];
  /** Width of a shorter form of the label, used when the full one cannot be placed clear of everything. */
  compactW?: number;
}

export interface LabelPlacement extends Box {
  id: string;
  side: Side;
  /** Share of the label's area that collides with something (0 = clear). */
  overlap: number;
  /** The shorter form of the label was placed (`compactW`). */
  compact: boolean;
}

/** Something a label should keep off; `weight` below 1 makes it a soft obstacle (a corridor line). */
export interface Obstacle extends Box {
  weight?: number;
}

function labelBox(request: LabelRequest, side: Side): Box {
  const { cx, cy, w, h, gap } = request;
  const diagonal = gap * 0.75;
  switch (side) {
    case 'E':
      return { x: cx + gap, y: cy - h / 2, w, h };
    case 'W':
      return { x: cx - gap - w, y: cy - h / 2, w, h };
    case 'N':
      return { x: cx - w / 2, y: cy - gap - h, w, h };
    case 'S':
      return { x: cx - w / 2, y: cy + gap, w, h };
    case 'NE':
      return { x: cx + diagonal, y: cy - diagonal - h, w, h };
    case 'NW':
      return { x: cx - diagonal - w, y: cy - diagonal - h, w, h };
    case 'SE':
      return { x: cx + diagonal, y: cy + diagonal, w, h };
    default:
      return { x: cx - diagonal - w, y: cy + diagonal, w, h };
  }
}

function intersection(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Greedy label placement: each label takes the first of its preferred sides
 * (then the remaining ones) where it collides with nothing and stays inside
 * the drawing; when no side is clear it takes the least bad one. Labels placed
 * earlier become obstacles for the later ones, so pass them most important first.
 */
export function placeLabels(
  requests: readonly LabelRequest[],
  obstacles: readonly Obstacle[],
  bounds: { width: number; height: number },
): LabelPlacement[] {
  const taken: Obstacle[] = [...obstacles];
  const frame: Box = { x: 0, y: 0, w: bounds.width, h: bounds.height };
  const bestFor = (request: LabelRequest, compact: boolean): LabelPlacement | null => {
    const sized = compact && request.compactW !== undefined ? { ...request, w: request.compactW } : request;
    const order = [...(request.prefer ?? []), ...SIDES.filter((side) => !request.prefer?.includes(side))];
    const area = Math.max(1, sized.w * sized.h);
    let best: LabelPlacement | null = null;
    // Right beside the anchor first; when every side there is taken, one label-height further out.
    for (const gap of [sized.gap, sized.gap + sized.h * 0.8]) {
      for (const side of order) {
        const box = labelBox({ ...sized, gap }, side);
        let cost = 0;
        for (const obstacle of taken) cost += intersection(box, obstacle) * (obstacle.weight ?? 1);
        // What hangs outside the drawing is worse than any collision inside it.
        cost += (area - intersection(box, frame)) * 4;
        const overlap = cost / area;
        if (!best || overlap < best.overlap - 1e-6) best = { id: request.id, side, overlap, compact, ...box };
        if (overlap <= 1e-6) return best;
      }
    }
    return best;
  };

  const placed: LabelPlacement[] = [];
  for (const request of requests) {
    let best = bestFor(request, false);
    if (best && best.overlap > 1e-6 && request.compactW !== undefined) {
      const compact = bestFor(request, true);
      // The short form wins only when it actually collides with less (weighed by area, so it is not favoured for being small).
      if (compact && compact.overlap * compact.w < best.overlap * best.w) best = compact;
    }
    if (!best) continue;
    best.x = Math.round(best.x * 10) / 10;
    best.y = Math.round(best.y * 10) / 10;
    placed.push(best);
    taken.push({ x: best.x, y: best.y, w: best.w, h: best.h });
  }
  return placed;
}

/** `true` when two boxes share any area. */
export function boxesOverlap(a: Box, b: Box): boolean {
  return intersection(a, b) > 0;
}

/**
 * An SVG path through the points of a closed outline with every corner eased
 * by `radius` px, so a hand-drawn coast does not look like a cut-out.
 */
export function roundedOutline(points: readonly Point[], radius: number): string {
  const count = points.length;
  if (count < 3) return '';
  const round = (value: number) => Math.round(value * 10) / 10;
  let path = '';
  for (let index = 0; index < count; index += 1) {
    const previous = points[(index + count - 1) % count];
    const corner = points[index];
    const next = points[(index + 1) % count];
    const inLength = distance(previous, corner);
    const outLength = distance(corner, next);
    const inStep = Math.min(radius, inLength / 2) / (inLength || 1);
    const outStep = Math.min(radius, outLength / 2) / (outLength || 1);
    const start = { x: corner.x + (previous.x - corner.x) * inStep, y: corner.y + (previous.y - corner.y) * inStep };
    const end = { x: corner.x + (next.x - corner.x) * outStep, y: corner.y + (next.y - corner.y) * outStep };
    path += `${index === 0 ? 'M' : 'L'}${round(start.x)} ${round(start.y)} Q${round(corner.x)} ${round(corner.y)} ${round(end.x)} ${round(end.y)} `;
  }
  return `${path}Z`;
}

/** Small soft obstacles along a line, so labels prefer not to sit on a corridor. */
export function lineObstacles(a: Point, b: Point, spacing = 9, size = 5, weight = 0.4): Obstacle[] {
  const length = distance(a, b);
  const steps = Math.max(1, Math.floor(length / spacing));
  const boxes: Obstacle[] = [];
  for (let step = 1; step < steps; step += 1) {
    const t = step / steps;
    boxes.push({ x: a.x + (b.x - a.x) * t - size / 2, y: a.y + (b.y - a.y) * t - size / 2, w: size, h: size, weight });
  }
  return boxes;
}

/** Width of a label when the browser cannot measure it (tests, first paint): a fair guess per script. */
export function estimateTextWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const char of text) {
    if (char === ' ') width += 0.28;
    else if (/[0-9]/.test(char)) width += 0.6;
    else if (/[؀-ۿ]/.test(char)) width += 0.5;
    else if (/[A-Z]/.test(char)) width += 0.66;
    else if (/[-.,'’()]/.test(char)) width += 0.32;
    else width += 0.54;
  }
  return Math.ceil(width * fontSize);
}

/** The route nodes of a trip in schematic coordinates (empty when the route is unknown). */
export function tripPathNodes(trip: Pick<Trip, 'originId' | 'destinationId'>): Location[] {
  return routePath(trip.originId, trip.destinationId)
    .map((id) => getLocation(id))
    .filter((location): location is Location => location !== undefined);
}
