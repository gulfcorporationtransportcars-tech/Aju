/**
 * Presentation helpers of the trips module: joining a trip to its client,
 * truck and driver for tables and cards, the shared filter logic of the
 * board, the list and the waybill register, and the conversions between the
 * form's Oman-local date + time inputs and the instants the store keeps.
 */
import { atOmanTime, toOmanDate } from '@/core/date';
import { matchesSearch } from '@/core/ui';
import type { ISODate, ISODateTime, Lang } from '@/core/types';
import {
  getLocation,
  isTripDelayed,
  type Client,
  type Driver,
  type Location,
  type LogisticsData,
  type Trip,
  type TripStatus,
  type Vehicle,
} from '@/sectors/logistics/data';

const OMAN_OFFSET_MS = 4 * 60 * 60 * 1000;

/* --------------------------------- places --------------------------------- */

/** A corridor node's name without its bracketed qualifier: "Muscat (Rusayl logistics)" → "Muscat". */
export function shortPlaceName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/u, '').trim() || name;
}

/** Localised name of a corridor node (the id itself when the node is unknown). */
export function placeName(id: string | null | undefined, lang: Lang, short = false): string {
  const location = getLocation(id);
  if (!location) return id ?? '';
  const name = lang === 'ar' ? location.name_ar : location.name_en;
  return short ? shortPlaceName(name) : name;
}

/* ------------------------------ date and time ----------------------------- */

/** Oman-local calendar date and `HH:MM` of an instant, for a date input next to a time input. */
export function toLocalParts(instant: ISODateTime | number): { date: ISODate; time: string } {
  const ms = typeof instant === 'number' ? instant : Date.parse(instant);
  if (!Number.isFinite(ms)) return { date: '', time: '' };
  return { date: toOmanDate(ms), time: new Date(ms + OMAN_OFFSET_MS).toISOString().slice(11, 16) };
}

/** The instant of an Oman-local date + `HH:MM`, or `null` while either part is missing or malformed. */
export function fromLocalParts(date: ISODate | '', time: string): ISODateTime | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  const instant = atOmanTime(date, hour, minute);
  return Number.isFinite(Date.parse(instant)) ? instant : null;
}

/** Round an instant up to the next multiple of `stepMinutes` (a tidy default for a time input). */
export function roundUpMinutes(ms: number, stepMinutes: number): number {
  const step = stepMinutes * 60_000;
  return Math.ceil(ms / step) * step;
}

/* ------------------------------- trip rows -------------------------------- */

/** A trip joined to the records a table or card shows beside it. */
export interface TripRow {
  trip: Trip;
  client: Client | undefined;
  truck: Vehicle | undefined;
  trailer: Vehicle | undefined;
  driver: Driver | undefined;
  origin: Location | undefined;
  destination: Location | undefined;
  /** Everything the search box looks through, in both languages. */
  searchText: string;
}

/** Join every trip to its client, vehicles, driver and places. */
export function buildTripRows(data: Pick<LogisticsData, 'trips' | 'clients' | 'vehicles' | 'drivers'>): TripRow[] {
  const clients = new Map(data.clients.map((client) => [client.id, client]));
  const vehicles = new Map(data.vehicles.map((vehicle) => [vehicle.id, vehicle]));
  const drivers = new Map(data.drivers.map((driver) => [driver.id, driver]));
  return data.trips.map((trip) => {
    const client = clients.get(trip.clientId);
    const truck = trip.truckId ? vehicles.get(trip.truckId) : undefined;
    const trailer = trip.trailerId ? vehicles.get(trip.trailerId) : undefined;
    const driver = trip.driverId ? drivers.get(trip.driverId) : undefined;
    const origin = getLocation(trip.originId);
    const destination = getLocation(trip.destinationId);
    const searchText = [
      trip.waybillNo,
      trip.trackingCode,
      client?.code,
      client?.name_ar,
      client?.name_en,
      trip.shipper.name_ar,
      trip.shipper.name_en,
      trip.consignee.name_ar,
      trip.consignee.name_en,
      trip.cargo.description_ar,
      trip.cargo.description_en,
      truck?.code,
      truck?.plate_ar,
      truck?.plate_en,
      trailer?.code,
      trailer?.plate_ar,
      trailer?.plate_en,
      driver?.code,
      driver?.name_ar,
      driver?.name_en,
      origin?.name_ar,
      origin?.name_en,
      destination?.name_ar,
      destination?.name_en,
    ]
      .filter(Boolean)
      .join(' ');
    return { trip, client, truck, trailer, driver, origin, destination, searchText };
  });
}

/* --------------------------------- filters -------------------------------- */

/** The shared filters of the dispatch board and the trip list. Empty strings mean "any". */
export interface TripFilters {
  q: string;
  status: TripStatus | '';
  clientId: string;
  originId: string;
  destinationId: string;
  /** Pickup date range (Oman calendar dates, inclusive). */
  from: ISODate | '';
  to: ISODate | '';
  delayedOnly: boolean;
}

export const NO_FILTERS: TripFilters = { q: '', status: '', clientId: '', originId: '', destinationId: '', from: '', to: '', delayedOnly: false };

/** How many filters besides the search text are set. */
export function activeFilterCount(filters: TripFilters): number {
  return [filters.status, filters.clientId, filters.originId, filters.destinationId, filters.from, filters.to, filters.delayedOnly].filter(Boolean).length;
}

/** Apply the filters; `ignoreStatus` leaves the status filter to the caller (the board lays statuses out as columns). */
export function filterTripRows(rows: readonly TripRow[], filters: TripFilters, now: number, opts: { ignoreStatus?: boolean } = {}): TripRow[] {
  return rows.filter(({ trip, searchText }) => {
    if (!opts.ignoreStatus && filters.status && trip.status !== filters.status) return false;
    if (filters.clientId && trip.clientId !== filters.clientId) return false;
    if (filters.originId && trip.originId !== filters.originId) return false;
    if (filters.destinationId && trip.destinationId !== filters.destinationId) return false;
    if (filters.from || filters.to) {
      const pickup = toOmanDate(trip.pickupAt);
      if (filters.from && pickup < filters.from) return false;
      if (filters.to && pickup > filters.to) return false;
    }
    if (filters.delayedOnly && !isTripDelayed(trip, now)) return false;
    return !filters.q || matchesSearch(searchText, filters.q);
  });
}

/* ------------------------------ status history ----------------------------- */

/** When the trip last entered each pipeline status (for the captions of the status pipeline). */
export function lastEnteredAt(trip: Trip): Partial<Record<TripStatus, ISODateTime>> {
  const entered: Partial<Record<TripStatus, ISODateTime>> = {};
  for (const event of trip.statusHistory) entered[event.status] = event.at;
  return entered;
}

/** The last pipeline status a cancelled trip had reached (so its pipeline still shows how far it got). */
export function lastPipelineStatus(trip: Trip): TripStatus {
  if (trip.status !== 'cancelled') return trip.status;
  for (let index = trip.statusHistory.length - 1; index >= 0; index -= 1) {
    const status = trip.statusHistory[index]!.status;
    if (status !== 'cancelled') return status;
  }
  return 'booked';
}

/** Tonnes, m³ and km are shown with up to this many decimals and no trailing zeros. */
export const QUANTITY_DECIMALS = 2;

/** `24` → "24", `7.5` → "7.5", `12.345` → "12.35". */
export function formatQuantity(value: number, maxDecimals: number = QUANTITY_DECIMALS): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals }).format(value);
}

/** Shrink a signature image so every saved proof of delivery stays small in the persisted store. */
export async function shrinkSignature(dataUrl: string, maxWidth = 520): Promise<string> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) return dataUrl;
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('signature image failed to load'));
      image.src = dataUrl;
    });
    if (!image.naturalWidth || image.naturalWidth <= maxWidth) return dataUrl;
    const scale = maxWidth / image.naturalWidth;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) return dataUrl;
    // The pad's image already carries its white paper, so the copy needs no background of its own.
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const shrunk = canvas.toDataURL('image/png');
    return shrunk.length < dataUrl.length ? shrunk : dataUrl;
  } catch {
    return dataUrl;
  }
}

/** Copy text to the clipboard; resolves `false` when the browser refuses (no permission, insecure origin). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the selection-based copy */
  }
  if (typeof document === 'undefined') return false;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  field.remove();
  return copied;
}
