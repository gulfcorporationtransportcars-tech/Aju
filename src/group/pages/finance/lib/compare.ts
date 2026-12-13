/**
 * Like-for-like comparison with the previous fiscal year.
 *
 * The months before the system went live are held in the group ledger as
 * month-end summaries: one posting per line, dated on the last day of the
 * month (`refType` `monthly_summary`). The months since are held posting by
 * posting. A period that stops part-way through a month — the year or the
 * month in progress — therefore meets that month in detail this year and as
 * one summary dated on the 31st last year. Counted in full, or not at all,
 * the summary would set a few days against a whole month or against nothing.
 *
 * The comparison period therefore takes such a month pro rata: the share of
 * its summary that matches the days the period covers. A month held as a
 * summary in both years is read as the ledger has it on both sides, so the two
 * periods are always read the same way. The current period is never adjusted:
 * its figures are the postings dated in it, exactly as the ledger explorer
 * lists them.
 */
import { addMonths, arabicDays, daysBetween, endOfMonth, formatMonth, formatNumber, startOfMonth } from '@/core/date';
import type { LedgerEntry } from '@/core/ledger';
import { roundBaisa } from '@/core/money';
import type { ISODate, Msg, SectorId } from '@/core/types';
import type { DateRange } from './period';

/** `refType` of the month-end opening summaries of the ledger. */
export const MONTH_SUMMARY_REF_TYPE = 'monthly_summary';

/** A posting that stands for a whole month: a month-end summary dated on the month's last day. */
export function isMonthSummary(entry: Pick<LedgerEntry, 'refType' | 'date'>): boolean {
  return entry.refType === MONTH_SUMMARY_REF_TYPE && entry.date === endOfMonth(entry.date);
}

/**
 * The first day the ledger has figures for: the first day of the month of the
 * earliest month-end summary, or the date of the earliest posting.
 */
export function ledgerCoverageStart(entries: readonly LedgerEntry[]): ISODate | null {
  let first: ISODate | null = null;
  for (const entry of entries) {
    const covers = isMonthSummary(entry) ? startOfMonth(entry.date) : entry.date;
    if (first === null || covers < first) first = covers;
  }
  return first;
}

/** A month of the comparison period that was taken pro rata. */
export interface ApportionedMonth {
  /** `YYYY-MM` */
  month: string;
  /** Days of the month inside the comparison period. */
  days: number;
  /** Days in the month. */
  daysInMonth: number;
  /** Sectors whose summary of that month was apportioned. */
  sectors: SectorId[];
}

export interface ComparisonSlice {
  /** The postings of the comparison period, month-end summaries apportioned where needed. */
  entries: LedgerEntry[];
  /** Months taken pro rata, oldest first. */
  apportioned: ApportionedMonth[];
}

const inclusiveDays = (from: ISODate, to: ISODate) => daysBetween(from, to) + 1;

/**
 * The postings to read for the comparison period `compare`. `entries` is the
 * whole ledger (the months of both years are needed to know how each is held).
 * Apportioned summaries are copies, scaled and dated inside the period; the
 * ledger itself is never changed.
 */
export function comparisonSlice(entries: readonly LedgerEntry[], compare: DateRange): ComparisonSlice {
  // Months a sector holds as a summary, in either year.
  const summarised = new Set<string>();
  for (const entry of entries) if (isMonthSummary(entry)) summarised.add(`${entry.sector}:${entry.date.slice(0, 7)}`);

  const out: LedgerEntry[] = [];
  const apportioned = new Map<string, ApportionedMonth>();
  for (const entry of entries) {
    const inside = entry.date >= compare.from && entry.date <= compare.to;
    if (!isMonthSummary(entry)) {
      if (inside) out.push(entry);
      continue;
    }
    const monthStart = startOfMonth(entry.date);
    const from = monthStart > compare.from ? monthStart : compare.from;
    const to = entry.date < compare.to ? entry.date : compare.to;
    const days = from <= to ? inclusiveDays(from, to) : 0;
    const daysInMonth = inclusiveDays(monthStart, entry.date);
    const month = entry.date.slice(0, 7);
    // The same month of the current year: held as a summary too, the ledger is read as it is on both sides.
    const counterpart = `${entry.sector}:${addMonths(monthStart, 12).slice(0, 7)}`;
    if (days === 0 || days === daysInMonth || summarised.has(counterpart)) {
      if (inside) out.push(entry);
      continue;
    }
    out.push({
      ...entry,
      date: inside ? entry.date : compare.to,
      amount: roundBaisa((entry.amount * days) / daysInMonth),
      vat: roundBaisa((entry.vat * days) / daysInMonth),
    });
    const note = apportioned.get(month);
    if (note) {
      if (!note.sectors.includes(entry.sector)) note.sectors.push(entry.sector);
    } else {
      apportioned.set(month, { month, days, daysInMonth, sectors: [entry.sector] });
    }
  }
  return { entries: out, apportioned: Array.from(apportioned.values()).sort((a, b) => a.month.localeCompare(b.month)) };
}

/**
 * Whether the comparison can be shown: `complete` when the ledger covers the
 * whole comparison period and holds postings in it, `partial` when the period
 * starts before the ledger's first figures (a growth rate would then compare
 * part of a period with a whole one), `none` when nothing was posted in it,
 * `not_started` when the fiscal year shown has not begun (whatever is dated in
 * it is posted ahead, and a change against a year would mean nothing).
 */
export type ComparisonStatus = 'complete' | 'partial' | 'none' | 'not_started';

export function comparisonStatus(slice: ComparisonSlice, compare: DateRange, coverageStart: ISODate | null): ComparisonStatus {
  if (slice.entries.length === 0 || coverageStart === null) return 'none';
  return compare.from < coverageStart ? 'partial' : 'complete';
}

/**
 * The ledger explorer range that lists every posting behind a comparison
 * figure: the comparison period, stretched to the whole of any month that was
 * taken pro rata (the summary itself is dated on the month's last day).
 */
export function comparisonLedgerRange(compare: DateRange, apportioned: readonly ApportionedMonth[]): DateRange {
  let { from, to } = compare;
  for (const month of apportioned) {
    const start = `${month.month}-01`;
    const end = endOfMonth(start);
    if (start < from) from = start;
    if (end > to) to = end;
  }
  return { from, to };
}

/**
 * What a reader must know about a month taken pro rata, in both languages:
 * "December 2025 is held in the ledger as one month-end summary, so the
 * comparison takes 13 of its 31 days, pro rata."
 */
export function apportionNote(month: ApportionedMonth): Msg {
  const en = formatMonth(month.month, 'en', 'long');
  const ar = formatMonth(month.month, 'ar', 'long');
  return {
    en: `${en} is held in the ledger as one month-end summary, so the comparison takes ${formatNumber(month.days)} of its ${formatNumber(month.daysInMonth)} days, pro rata.`,
    ar: `${ar} مسجّل في الدفتر كملخص واحد في نهاية الشهر، لذلك تأخذ المقارنة ${arabicDays(month.days)} من أصل ${arabicDays(month.daysInMonth)} بالتناسب.`,
  };
}
