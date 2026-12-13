/**
 * Date & time helpers pinned to Oman (Gulf Standard Time, UTC+04:00, no DST)
 * and to the company fiscal year (1 January – 31 December).
 *
 * Conventions:
 *  - Calendar dates are `YYYY-MM-DD` strings in Oman local time (`ISODate`).
 *  - Instants are ISO-8601 UTC strings (`ISODateTime`) and are always DISPLAYED
 *    in Oman time.
 *  - Digits are always Latin (0-9) in both languages, as used on Omani
 *    commercial documents.
 */
import type { ISODate, ISODateTime, Lang } from './types';

export const OMAN_TZ = 'Asia/Muscat';
const OMAN_OFFSET_MS = 4 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const localeFor = (lang: Lang) => (lang === 'ar' ? 'ar-OM-u-nu-latn-ca-gregory' : 'en-GB');

/** Current instant as an ISO-8601 UTC string. */
export function nowISO(): ISODateTime {
  return new Date().toISOString();
}

/** Oman-local calendar date of an instant (defaults to now). */
export function toOmanDate(instant: Date | ISODateTime | number = Date.now()): ISODate {
  const ms = instant instanceof Date ? instant.getTime() : typeof instant === 'number' ? instant : Date.parse(instant);
  return new Date(ms + OMAN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Today's calendar date in Oman. */
export function todayISO(): ISODate {
  return toOmanDate(Date.now());
}

/** Oman-local hour (0-23) of an instant. */
export function omanHour(instant: Date | ISODateTime | number = Date.now()): number {
  const ms = instant instanceof Date ? instant.getTime() : typeof instant === 'number' ? instant : Date.parse(instant);
  return new Date(ms + OMAN_OFFSET_MS).getUTCHours();
}

/** Oman-local day of week of a calendar date or instant: 0 = Sunday … 6 = Saturday. */
export function omanWeekday(value: ISODate | ISODateTime): number {
  const date = value.length <= 10 ? value : toOmanDate(value);
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

const dateToMs = (date: ISODate) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);

export function addDays(date: ISODate, days: number): ISODate {
  return new Date(dateToMs(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function addMonths(date: ISODate, months: number): ISODate {
  const d = new Date(dateToMs(date));
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
}

/** Calendar date `days` from today (negative = past). Handy for seed data. */
export function daysFromToday(days: number): ISODate {
  return addDays(todayISO(), days);
}

/** Instant `minutes` from now (negative = past). Handy for seed data and timers. */
export function minutesFromNow(minutes: number): ISODateTime {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

/** Instant at a given Oman-local time on a calendar date. `atOmanTime('2026-12-12', 13, 30)`. */
export function atOmanTime(date: ISODate, hour: number, minute = 0): ISODateTime {
  return new Date(dateToMs(date) - OMAN_OFFSET_MS + hour * 3_600_000 + minute * 60_000).toISOString();
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((dateToMs(to) - dateToMs(from)) / DAY_MS);
}

/** Days until a calendar date from today (negative = already past). */
export function daysUntil(date: ISODate): number {
  return daysBetween(todayISO(), date);
}

/** Whole minutes elapsed since an instant. */
export function minutesSince(instant: ISODateTime, now: number = Date.now()): number {
  return Math.floor((now - Date.parse(instant)) / 60_000);
}

/** Whole seconds elapsed since an instant. */
export function secondsSince(instant: ISODateTime, now: number = Date.now()): number {
  return Math.floor((now - Date.parse(instant)) / 1000);
}

/** `"YYYY-MM"` key of a calendar date or instant (Oman time). */
export function monthKey(value: ISODate | ISODateTime): string {
  return (value.length <= 10 ? value : toOmanDate(value)).slice(0, 7);
}

/** First day of the month containing `date`. */
export function startOfMonth(date: ISODate): ISODate {
  return `${date.slice(0, 7)}-01`;
}

/** Last day of the month containing `date`. */
export function endOfMonth(date: ISODate): ISODate {
  const [y, m] = date.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/* ------------------------------ fiscal year ------------------------------ */

/** Fiscal year of a date. The company FY is the calendar year (closes 31/12). */
export function fiscalYearOf(value: ISODate | ISODateTime): number {
  return Number((value.length <= 10 ? value : toOmanDate(value)).slice(0, 4));
}

export function currentFiscalYear(): number {
  return fiscalYearOf(todayISO());
}

export function fiscalYearRange(fy: number): { start: ISODate; end: ISODate } {
  return { start: `${fy}-01-01`, end: `${fy}-12-31` };
}

/** The twelve `"YYYY-MM"` keys of a fiscal year, January → December. */
export function fiscalMonths(fy: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${fy}-${String(i + 1).padStart(2, '0')}`);
}

/* ------------------------------- formatting ------------------------------ */

export type DateVariant = 'short' | 'medium' | 'long' | 'weekday';

const DATE_OPTIONS: Record<DateVariant, Intl.DateTimeFormatOptions> = {
  short: { day: '2-digit', month: '2-digit', year: 'numeric' },
  medium: { day: 'numeric', month: 'short', year: 'numeric' },
  long: { day: 'numeric', month: 'long', year: 'numeric' },
  weekday: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
};

const asInstant = (value: ISODate | ISODateTime): Date =>
  value.length <= 10 ? new Date(`${value}T12:00:00+04:00`) : new Date(value);

/** Format a calendar date or instant as an Oman-local date. */
export function formatDate(value: ISODate | ISODateTime | null | undefined, lang: Lang, variant: DateVariant = 'medium'): string {
  if (!value) return '—';
  const d = asInstant(value);
  if (Number.isNaN(d.getTime())) return '—';
  const text = new Intl.DateTimeFormat(localeFor(lang), { ...DATE_OPTIONS[variant], timeZone: OMAN_TZ }).format(d);
  // The all-digit form is written day/month/year, left to right, in both languages. The Arabic locale adds
  // right-to-left marks between the parts, which scramble the date inside a left-to-right `num` span.
  return variant === 'short' ? text.replace(/[\u200E\u200F\u061C]/g, '') : text;
}

/** Format an instant as Oman-local time, e.g. `14:05` (24h) — or with seconds. */
export function formatTime(value: ISODateTime | Date | null | undefined, lang: Lang, opts: { seconds?: boolean } = {}): string {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(localeFor(lang), {
    hour: '2-digit',
    minute: '2-digit',
    second: opts.seconds ? '2-digit' : undefined,
    hour12: false,
    timeZone: OMAN_TZ,
  }).format(d);
}

/** Format an instant as Oman-local date + time. */
export function formatDateTime(value: ISODateTime | null | undefined, lang: Lang, variant: DateVariant = 'medium'): string {
  if (!value) return '—';
  return `${formatDate(value, lang, variant)} ${formatTime(value, lang)}`;
}

/** `"2026-12"` → `"Dec 2026"` / `"ديسمبر 2026"`. */
export function formatMonth(key: string, lang: Lang, style: 'short' | 'long' | 'narrow' = 'short'): string {
  const d = new Date(`${key.slice(0, 7)}-15T12:00:00+04:00`);
  if (Number.isNaN(d.getTime())) return key;
  if (style === 'narrow') {
    return new Intl.DateTimeFormat(localeFor(lang), { month: 'short', timeZone: OMAN_TZ }).format(d);
  }
  return new Intl.DateTimeFormat(localeFor(lang), { month: style, year: 'numeric', timeZone: OMAN_TZ }).format(d);
}

/** Plain number formatting with Latin digits. */
export function formatNumber(value: number, opts: { decimals?: number; maxDecimals?: number } = {}): string {
  const { decimals = 0, maxDecimals = decimals } = opts;
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: maxDecimals }).format(value);
}

/** `mm:ss` (or `h:mm:ss`) elapsed-timer text. */
export function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** `"2h 15m"` / `"2 س 15 د"` duration text. */
export function formatDuration(totalMinutes: number, lang: Lang): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (lang === 'ar') {
    if (h && m) return `${h} س ${m} د`;
    return h ? `${h} س` : `${m} د`;
  }
  if (h && m) return `${h}h ${m}m`;
  return h ? `${h}h` : `${m}m`;
}

/* --------------------------------- expiry -------------------------------- */

export type ExpiryStatus = 'expired' | 'critical' | 'warning' | 'ok';

/**
 * Classify a document expiry date (Mulkiya, insurance, licence, health card …).
 * `critical` ≤ 7 days, `warning` ≤ 30 days by default.
 */
export function expiryStatus(
  date: ISODate | null | undefined,
  opts: { warnDays?: number; criticalDays?: number } = {},
): ExpiryStatus {
  if (!date) return 'ok';
  const { warnDays = 30, criticalDays = 7 } = opts;
  const left = daysUntil(date);
  if (left < 0) return 'expired';
  if (left <= criticalDays) return 'critical';
  if (left <= warnDays) return 'warning';
  return 'ok';
}

/**
 * Arabic day count with the right plural: يومين for 2, أيام when the last two
 * digits are 3–10, يوماً for 11–99, and يوم for round hundreds (100, 201…).
 */
export function arabicDays(count: number): string {
  if (count === 1) return 'يوم واحد';
  if (count === 2) return 'يومين';
  const tail = count % 100;
  if (tail >= 3 && tail <= 10) return `${count} أيام`;
  if (tail >= 11) return `${count} يوماً`;
  return `${count} يوم`;
}

/** Human text for a due date: "Due in 12 days" / "Due today" / "3 days overdue". */
export function formatDueIn(date: ISODate, lang: Lang): string {
  const left = daysUntil(date);
  if (lang === 'ar') {
    if (left === 0) return 'مستحق اليوم';
    if (left === 1) return 'مستحق غداً';
    if (left > 1) return `مستحق بعد ${arabicDays(left)}`;
    return `متأخر ${arabicDays(Math.abs(left))}`;
  }
  if (left === 0) return 'Due today';
  if (left === 1) return 'Due tomorrow';
  if (left > 1) return `Due in ${left} days`;
  return Math.abs(left) === 1 ? '1 day overdue' : `${Math.abs(left)} days overdue`;
}

/** Human text for days remaining: "in 12 days" / "expired 3 days ago" / "today". */
export function formatDaysLeft(date: ISODate, lang: Lang): string {
  const left = daysUntil(date);
  if (lang === 'ar') {
    if (left === 0) return 'ينتهي اليوم';
    if (left === 1) return 'ينتهي غداً';
    if (left > 1) return `بعد ${arabicDays(left)}`;
    if (left === -1) return 'انتهى أمس';
    return `منتهي منذ ${arabicDays(Math.abs(left))}`;
  }
  if (left === 0) return 'expires today';
  if (left === 1) return 'expires tomorrow';
  if (left > 1) return `in ${left} days`;
  if (left === -1) return 'expired yesterday';
  return `expired ${Math.abs(left)} days ago`;
}
