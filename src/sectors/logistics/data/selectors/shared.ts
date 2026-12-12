/** Small pure helpers shared by the logistics selectors: periods, lookups, expiry classification. */
import { addDays, daysBetween, endOfMonth, fiscalYearRange, todayISO, type ExpiryStatus } from '@/core/date';
import type { ISODate } from '@/core/types';
import type { Period, Vehicle, VehicleDocument, VehicleDocumentType } from '../types';

/** The last `days` calendar days ending today (inclusive): `lastDays(30)` = today and the 29 days before. */
export function lastDays(days: number, today: ISODate = todayISO()): Period {
  return { from: addDays(today, -(Math.max(1, Math.floor(days)) - 1)), to: today };
}

/** The whole calendar month of a `YYYY-MM` key. */
export function monthPeriod(month: string): Period {
  const from = `${month.slice(0, 7)}-01`;
  return { from, to: endOfMonth(from) };
}

/** A fiscal year (1 January – 31 December). */
export function fiscalYearPeriod(fy: number): Period {
  const { start, end } = fiscalYearRange(fy);
  return { from: start, to: end };
}

/** Every date — for "all time" reports. */
export const ALL_TIME: Period = { from: '0000-01-01', to: '9999-12-31' };

/** `true` when the date falls inside the period (both ends included). */
export function inPeriod(date: ISODate | null | undefined, period: Period): boolean {
  return !!date && date >= period.from && date <= period.to;
}

/** Trim float noise from a summed quantity (km, litres): `645.9000000000001` → `645.9`. Not for money — money is integer baisa. */
export function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Records keyed by id. */
export function indexById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

/** Days from `today` until `date` (negative = already past). */
export function daysLeftOn(date: ISODate, today: ISODate): number {
  return daysBetween(today, date);
}

/**
 * Expiry classification as of `today` — same thresholds as `expiryStatus` in
 * the core (`critical` ≤ 7 days, `warning` ≤ 30 days). A document is valid
 * through its expiry date and `expired` from the day after.
 */
export function expiryStatusOn(date: ISODate | null | undefined, today: ISODate): ExpiryStatus {
  if (!date) return 'ok';
  const left = daysLeftOn(date, today);
  if (left < 0) return 'expired';
  if (left <= 7) return 'critical';
  if (left <= 30) return 'warning';
  return 'ok';
}

/** `true` when the date is before `today`. */
export function isExpiredOn(date: ISODate | null | undefined, today: ISODate): boolean {
  return !!date && daysLeftOn(date, today) < 0;
}

/** The vehicle's document of a type that runs the longest (a renewed document replaces the old one in place). */
export function currentDocument(vehicle: Vehicle, type: VehicleDocumentType): VehicleDocument | undefined {
  let best: VehicleDocument | undefined;
  for (const document of vehicle.documents) {
    if (document.type === type && (!best || document.expiryDate > best.expiryDate)) best = document;
  }
  return best;
}
