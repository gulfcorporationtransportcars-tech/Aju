/**
 * How far back the documents on record reach. A device keeps a window of
 * detailed documents (waybills, fill-ups, job cards); months before it exist
 * only as monthly totals in the group ledger, plus the odd older document that
 * was still open when the records began (an unpaid invoice and the waybills
 * behind it). A report over a longer period must say that it covers only the
 * recorded part, and must not compare it with a full period.
 *
 * "Records start" is the first day of the unbroken run of documents that ends
 * today: walking back week by week from the newest document, the run stops at
 * the first week that holds almost nothing compared with a usual recent week.
 * A stray older document therefore does not pull the start back by months.
 */
import { daysBetween, todayISO, toOmanDate } from '@/core/date';
import type { ISODate } from '@/core/types';
import type { LogisticsData, Period } from '../types';

/** A week with fewer documents than this share of a usual recent week ends the unbroken run. */
export const SPARSE_WEEK_SHARE = 0.1;
/** Recent weeks averaged for "a usual week". */
const TYPICAL_WEEKS = 4;

/**
 * First day of the unbroken run of records that ends today, or `null` when
 * there are none. Dates after `today` are ignored.
 */
export function continuousRecordsStart(dates: Iterable<ISODate | null | undefined>, today: ISODate = todayISO()): ISODate | null {
  const perWeek = new Map<number, number>();
  const earliestInWeek = new Map<number, ISODate>();
  let newestWeek = Number.POSITIVE_INFINITY;
  for (const date of dates) {
    if (!date || date > today) continue;
    const week = Math.floor(daysBetween(date, today) / 7);
    perWeek.set(week, (perWeek.get(week) ?? 0) + 1);
    const earliest = earliestInWeek.get(week);
    if (!earliest || date < earliest) earliestInWeek.set(week, date);
    if (week < newestWeek) newestWeek = week;
  }
  if (!Number.isFinite(newestWeek)) return null;

  let recent = 0;
  for (let week = newestWeek; week < newestWeek + TYPICAL_WEEKS; week += 1) recent += perWeek.get(week) ?? 0;
  const floor = Math.max(1, (recent / TYPICAL_WEEKS) * SPARSE_WEEK_SHARE);

  let oldest = newestWeek;
  for (let week = newestWeek + 1; (perWeek.get(week) ?? 0) >= floor; week += 1) oldest = week;
  return earliestInWeek.get(oldest) ?? null;
}

/** First day of continuous trip records: the Oman delivery dates of delivered waybills (the basis of revenue and margins). */
export function tripRecordsStart(data: Pick<LogisticsData, 'trips'>, today: ISODate = todayISO()): ISODate | null {
  return continuousRecordsStart(
    data.trips.map((trip) => (trip.status === 'delivered' && trip.deliveredAt ? toOmanDate(trip.deliveredAt) : null)),
    today,
  );
}

/** First day of continuous fleet cost records: fill-ups and job cards together (the basis of fuel and running costs). */
export function fleetRecordsStart(data: Pick<LogisticsData, 'fuelLogs' | 'maintenanceJobs'>, today: ISODate = todayISO()): ISODate | null {
  return continuousRecordsStart([...data.fuelLogs.map((log) => log.date), ...data.maintenanceJobs.map((job) => job.date)], today);
}

/**
 * The part of a report period that the records cover: from the later of the
 * period start and the records start, to the earlier of the period end and
 * today. `null` when nothing of the period is on record.
 */
export function recordedPart(period: Period, recordsStart: ISODate | null, today: ISODate = todayISO()): Period | null {
  if (!recordsStart) return null;
  const from = period.from > recordsStart ? period.from : recordsStart;
  const to = period.to < today ? period.to : today;
  return from <= to ? { from, to } : null;
}

/** `true` when a report period starts before the records do, so its figures cover only part of it. */
export function startsBeforeRecords(period: Period, recordsStart: ISODate | null): boolean {
  return !!recordsStart && period.from < recordsStart;
}

/** Number of calendar days in a period (both ends included). */
export function periodDays(period: Period): number {
  return daysBetween(period.from, period.to) + 1;
}
