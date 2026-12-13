/**
 * Reporting periods of the Group Executive Portal: a fiscal year (1 January –
 * 31 December) narrowed to the full year, the year to date, one month or a
 * custom range — and the same period of the previous fiscal year it is
 * compared with. Pure functions; the URL is the only state.
 */
import { addMonths, endOfMonth, fiscalMonths, fiscalYearRange, formatDate, formatMonth } from '@/core/date';
import type { ISODate, Lang, Msg } from '@/core/types';

export type PeriodMode = 'fy' | 'ytd' | 'month' | 'custom';

export const PERIOD_MODES: readonly PeriodMode[] = ['fy', 'ytd', 'month', 'custom'];

export interface DateRange {
  from: ISODate;
  to: ISODate;
}

export interface PeriodSelection {
  /** Fiscal year (= calendar year, closing 31/12). */
  fy: number;
  mode: PeriodMode;
  /** `YYYY-MM` inside `fy`; used by the `month` mode. */
  month: string;
  /** Bounds of the `custom` mode. */
  from: ISODate;
  to: ISODate;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A real calendar date in `YYYY-MM-DD` form. */
export function isISODate(value: string | null | undefined): value is ISODate {
  if (!value || !ISO_DATE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** The same month and day in another year (29 February falls back to the 28th). */
export function sameDayInYear(date: ISODate, year: number): ISODate {
  const monthStart = `${year}-${date.slice(5, 7)}-01`;
  const last = endOfMonth(monthStart);
  const day = Math.min(Number(date.slice(8, 10)), Number(last.slice(8, 10)));
  return `${monthStart.slice(0, 8)}${String(day).padStart(2, '0')}`;
}

/** The month a fiscal year opens on by default: the current month of the current year, December of a closed one. */
export function defaultMonth(fy: number, today: ISODate): string {
  return fy === Number(today.slice(0, 4)) ? today.slice(0, 7) : `${fy}-12`;
}

/** Year to date for the year in progress, the full year for a closed one. */
export function defaultMode(fy: number, today: ISODate): PeriodMode {
  return fy === Number(today.slice(0, 4)) ? 'ytd' : 'fy';
}

export type FiscalYearState = 'upcoming' | 'open' | 'closed';

/** Whether a fiscal year has not started yet, is in progress (its last day included) or is over. */
export function fiscalYearState(fy: number, today: ISODate): FiscalYearState {
  const { start, end } = fiscalYearRange(fy);
  if (today < start) return 'upcoming';
  return today <= end ? 'open' : 'closed';
}

/** A month whose range stops before its last day: the month in progress, shown to date. */
export function isPartMonth(selection: PeriodSelection, range: DateRange): boolean {
  return selection.mode === 'month' && range.to !== endOfMonth(range.to);
}

export interface PeriodParams {
  fy?: string | null;
  period?: string | null;
  month?: string | null;
  from?: string | null;
  to?: string | null;
}

/**
 * Build a valid selection from raw URL parameters. `years` are the fiscal
 * years the ledger holds (newest first); anything missing or invalid falls
 * back to a sensible default, so a hand-edited link can never break a page.
 */
export function parsePeriod(params: PeriodParams, years: readonly number[], today: ISODate, allowCustom = true): PeriodSelection {
  const current = Number(today.slice(0, 4));
  const requested = Number(params.fy);
  const fallback = years.includes(current) ? current : (years[0] ?? current);
  const fy = Number.isInteger(requested) && years.includes(requested) ? requested : fallback;

  const wanted = PERIOD_MODES.find((mode) => mode === params.period);
  const mode: PeriodMode = wanted && (allowCustom || wanted !== 'custom') ? wanted : defaultMode(fy, today);

  // A month keeps its place in the calendar when the fiscal year changes.
  const monthParam = params.month && MONTH_KEY.test(params.month) ? params.month : null;
  const month = monthParam ? `${fy}-${monthParam.slice(5, 7)}` : defaultMonth(fy, today);

  const fyRange = fiscalYearRange(fy);
  let from = isISODate(params.from) ? params.from : fyRange.start;
  let to = isISODate(params.to) ? params.to : fy === current ? today : fyRange.end;
  if (from > to) [from, to] = [to, from];

  return { fy, mode, month, from, to };
}

/** URL parameters of a selection — only what its mode needs. */
export function periodParams(selection: PeriodSelection): Record<string, string> {
  const params: Record<string, string> = { fy: String(selection.fy), period: selection.mode };
  if (selection.mode === 'month') params.month = selection.month;
  if (selection.mode === 'custom') {
    params.from = selection.from;
    params.to = selection.to;
  }
  return params;
}

/**
 * The dates a selection covers. Year to date ends on today's month and day of
 * the selected year; the month in progress ends today (month to date), so it
 * is never read as a whole month.
 */
export function resolveRange(selection: PeriodSelection, today: ISODate): DateRange {
  const { start, end } = fiscalYearRange(selection.fy);
  switch (selection.mode) {
    case 'fy':
      return { from: start, to: end };
    case 'ytd':
      return { from: start, to: sameDayInYear(today, selection.fy) };
    case 'month': {
      const from = `${selection.month}-01`;
      const last = endOfMonth(from);
      return { from, to: today >= from && today < last ? today : last };
    }
    case 'custom':
      return selection.from <= selection.to ? { from: selection.from, to: selection.to } : { from: selection.to, to: selection.from };
  }
}

/**
 * The same period of the previous fiscal year, day for day. A fiscal year in
 * progress is compared with the previous year up to the same day (its figures
 * run to today), the month in progress with the same days of that month a
 * year earlier, so a part of a year or a month is never set against a whole one.
 */
export function comparisonRange(selection: PeriodSelection, range: DateRange, today: ISODate): DateRange {
  const previous = selection.fy - 1;
  switch (selection.mode) {
    case 'fy': {
      const { start, end } = fiscalYearRange(previous);
      return fiscalYearState(selection.fy, today) === 'open' && today !== range.to ? { from: start, to: sameDayInYear(today, previous) } : { from: start, to: end };
    }
    case 'ytd':
      return { from: `${previous}-01-01`, to: sameDayInYear(range.to, previous) };
    case 'month': {
      const from = `${previous}-${selection.month.slice(5, 7)}-01`;
      return { from, to: isPartMonth(selection, range) ? sameDayInYear(range.to, previous) : endOfMonth(from) };
    }
    case 'custom': {
      // A range that ends on a month end keeps ending on a month end (29 Feb ↔ 28 Feb).
      const to = range.to === endOfMonth(range.to) ? endOfMonth(addMonths(range.to, -12)) : addMonths(range.to, -12);
      return { from: addMonths(range.from, -12), to };
    }
  }
}

/** `YYYY-MM` keys of every month a range touches, in order. */
export function monthsInRange(range: DateRange): string[] {
  const months: string[] = [];
  let cursor = `${range.from.slice(0, 7)}-01`;
  const last = range.to.slice(0, 7);
  while (cursor.slice(0, 7) <= last && months.length < 120) {
    months.push(cursor.slice(0, 7));
    cursor = addMonths(cursor, 1);
  }
  return months;
}

/** The part of a month that lies inside a range. */
export function clipMonth(month: string, range: DateRange): DateRange {
  const from = `${month}-01`;
  const to = endOfMonth(from);
  return { from: from < range.from ? range.from : from, to: to > range.to ? range.to : to };
}

export interface Quarter {
  /** 1–4 */
  index: number;
  range: DateRange;
  months: string[];
}

/** The four VAT quarters of a fiscal year. */
export function fiscalQuarters(fy: number): Quarter[] {
  const months = fiscalMonths(fy);
  return [0, 1, 2, 3].map((q) => {
    const slice = months.slice(q * 3, q * 3 + 3);
    return { index: q + 1, months: slice, range: { from: `${slice[0]}-01`, to: endOfMonth(`${slice[2]}-01`) } };
  });
}

/* --------------------------------- labels --------------------------------- */

/** "FY 2026 (1 Jan – 31 Dec)" / "السنة المالية 2026 (1 يناير – 31 ديسمبر)". The company year is the calendar year. */
export function fiscalYearLabel(fy: number, lang: Lang): string {
  return lang === 'ar' ? `السنة المالية ${fy} (1 يناير – 31 ديسمبر)` : `FY ${fy} (1 Jan – 31 Dec)`;
}

/** "FY 2026" / "السنة المالية 2026". */
export function fiscalYearShort(fy: number, lang: Lang): string {
  return lang === 'ar' ? `السنة المالية ${fy}` : `FY ${fy}`;
}

/** "1 Jan 2026 – 13 Dec 2026" in the interface language. */
export function rangeLabel(range: DateRange, lang: Lang): string {
  return `${formatDate(range.from, lang, 'medium')} – ${formatDate(range.to, lang, 'medium')}`;
}

/** What the selection covers, in words: "FY 2026", "1 Jan 2026 – 13 Dec 2026", "December 2026", "December 2026 to date". */
export function periodLabel(selection: PeriodSelection, range: DateRange, lang: Lang): string {
  if (selection.mode === 'fy') return fiscalYearShort(selection.fy, lang);
  if (selection.mode === 'month') {
    const month = formatMonth(selection.month, lang, 'long');
    if (!isPartMonth(selection, range)) return month;
    return lang === 'ar' ? `${month} حتى تاريخه` : `${month} to date`;
  }
  return rangeLabel(range, lang);
}

/**
 * What the figures are compared with: "FY 2025", "FY 2025 to the same date",
 * "the same period of FY 2025", "December 2025", "the same days of December 2025".
 */
export function comparisonLabel(selection: PeriodSelection, compare: DateRange, lang: Lang): string {
  const previous = selection.fy - 1;
  switch (selection.mode) {
    case 'fy':
      if (compare.to === fiscalYearRange(previous).end) return fiscalYearShort(previous, lang);
      return lang === 'ar' ? `السنة المالية ${previous} حتى التاريخ نفسه` : `FY ${previous} to the same date`;
    case 'ytd':
      return lang === 'ar' ? `الفترة نفسها من السنة المالية ${previous}` : `the same period of FY ${previous}`;
    case 'month': {
      const month = formatMonth(compare.from.slice(0, 7), lang, 'long');
      if (compare.to === endOfMonth(compare.to)) return month;
      return lang === 'ar' ? `الأيام نفسها من ${month}` : `the same days of ${month}`;
    }
    case 'custom':
      return rangeLabel(compare, lang);
  }
}

/**
 * The comparison in full, for a caption: its name and its dates —
 * "the same period of FY 2025 (1 Jan 2025 – 13 Dec 2025)". A custom range is
 * already named by its dates, so they are not repeated.
 */
export function comparisonCaption(selection: PeriodSelection, compare: DateRange, lang: Lang): string {
  const label = comparisonLabel(selection, compare, lang);
  return selection.mode === 'custom' ? label : `${label} (${rangeLabel(compare, lang)})`;
}

/**
 * The period line of a printed statement, in both languages: "For the fiscal
 * year ended 31 December 2026", "For the month ended …", "For the period from … to …".
 * A fiscal year that is still open reads "ending" and names the date the figures run to.
 */
export function statementPeriod(selection: PeriodSelection, range: DateRange, today: ISODate): Msg {
  const long = (date: ISODate, lang: Lang) => formatDate(date, lang, 'long');
  const both = (build: (lang: Lang) => string): Msg => ({ en: build('en'), ar: build('ar') });
  if (selection.mode === 'fy') {
    if (range.to > today && range.from <= today) {
      return both((lang) =>
        lang === 'ar'
          ? `عن السنة المالية المنتهية في ${long(range.to, lang)} (الأرقام حتى ${long(today, lang)})`
          : `For the fiscal year ending ${long(range.to, lang)} (figures to ${long(today, lang)})`,
      );
    }
    return both((lang) => (lang === 'ar' ? `عن السنة المالية المنتهية في ${long(range.to, lang)}` : `For the fiscal year ended ${long(range.to, lang)}`));
  }
  if (selection.mode === 'month' && !isPartMonth(selection, range) && range.to <= today) {
    return both((lang) => (lang === 'ar' ? `عن الشهر المنتهي في ${long(range.to, lang)}` : `For the month ended ${long(range.to, lang)}`));
  }
  return both((lang) =>
    lang === 'ar' ? `عن الفترة من ${long(range.from, lang)} إلى ${long(range.to, lang)}` : `For the period from ${long(range.from, lang)} to ${long(range.to, lang)}`,
  );
}

/** A compact tag for document numbers and file names: `FY2026`, `FY2026-YTD-1213`, `2026-11`, `2026-12-MTD-13`, `20260101-20260630`. */
export function periodTag(selection: PeriodSelection, range: DateRange): string {
  switch (selection.mode) {
    case 'fy':
      return `FY${selection.fy}`;
    case 'ytd':
      return `FY${selection.fy}-YTD-${range.to.slice(5, 7)}${range.to.slice(8, 10)}`;
    case 'month':
      return isPartMonth(selection, range) ? `${selection.month}-MTD-${range.to.slice(8, 10)}` : selection.month;
    case 'custom':
      return `${range.from.replace(/-/g, '')}-${range.to.replace(/-/g, '')}`;
  }
}
