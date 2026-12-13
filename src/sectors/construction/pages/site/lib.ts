/**
 * Presentation helpers of the site-operations module (pure): status tones and icons, number formatting, the
 * site diary calendar, the manpower chart series, attendance drafts of the daily-report form and the roll-ups
 * shown on the equipment and subcontract screens. Money and business figures come from the data layer — the
 * helpers here only group, sort and shape them for a table, a calendar or a chart.
 */
import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleX,
  CloudRain,
  CloudSun,
  Droplets,
  Flag,
  HardHat,
  Hourglass,
  Lock,
  Sun,
  ThermometerSun,
  Truck,
  Wind,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { addDays, daysBetween, endOfMonth, formatNumber, omanWeekday, startOfMonth } from '@/core/date';
import type { Baisa, ISODate } from '@/core/types';
import type { Tone } from '@/core/ui';
import type {
  AllocationRow,
  AllocationStatus,
  BoqProgressUpdate,
  EquipmentStatus,
  ManpowerRow,
  ManpowerSummary,
  Project,
  SettlementStatus,
  SiteLog,
  SubcontractStatus,
  SubcontractSummary,
  Subcontractor,
  Trade,
  Weather,
} from '@/sectors/construction/data';

/* -------------------------------- numbers -------------------------------- */

/** A quantity or a day count: grouped, at most 2 decimals, no trailing zeros. */
export const formatQty = (value: number, maxDecimals = 2): string => formatNumber(value, { maxDecimals });

/**
 * Keep a figure in reading order inside an Arabic sentence (a leading sign or a trailing `%` would otherwise
 * jump to the other side of the digits): wraps it in a left-to-right isolate.
 */
export const ltr = (text: string): string => `⁦${text}⁩`;

/** A percentage with at most one decimal — `55.7%`, `100%` — safe to place inside text of either direction. */
export const formatPct = (value: number): string => ltr(`${formatNumber(value, { maxDecimals: 1 })}%`);

/** A signed change in percentage points: `+3.2`, `−1`, `0`. */
export const formatPoints = (value: number): string => {
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return ltr(`${sign}${formatNumber(Math.abs(rounded), { maxDecimals: 1 })}`);
};

/* -------------------------------- statuses ------------------------------- */

export const WEATHER_ICON: Record<Weather, LucideIcon> = {
  clear: Sun,
  hot: ThermometerSun,
  humid: Droplets,
  windy: Wind,
  dusty: CloudSun,
  rain: CloudRain,
};

export const EQUIPMENT_STATUS_TONE: Record<EquipmentStatus, Tone> = { available: 'good', allocated: 'accent', maintenance: 'warn' };
export const EQUIPMENT_STATUS_ICON: Record<EquipmentStatus, LucideIcon> = { available: CircleCheck, allocated: HardHat, maintenance: Wrench };

export const ALLOCATION_STATUSES: readonly AllocationStatus[] = ['requested', 'active', 'released', 'rejected'];
export const ALLOCATION_STATUS_TONE: Record<AllocationStatus, Tone> = { requested: 'warn', active: 'accent', released: 'neutral', rejected: 'bad' };
export const ALLOCATION_STATUS_ICON: Record<AllocationStatus, LucideIcon> = { requested: Hourglass, active: HardHat, released: Truck, rejected: CircleX };

export const SUBCONTRACT_STATUSES: readonly SubcontractStatus[] = ['issued', 'in_progress', 'completed', 'closed'];
export const SUBCONTRACT_STATUS_TONE: Record<SubcontractStatus, Tone> = { issued: 'info', in_progress: 'accent', completed: 'good', closed: 'neutral' };
export const SUBCONTRACT_STATUS_ICON: Record<SubcontractStatus, LucideIcon> = { issued: CircleDashed, in_progress: HardHat, completed: Flag, closed: Lock };

export const SETTLEMENT_TONE: Record<SettlementStatus, Tone> = { unpaid: 'warn', partially_paid: 'info', paid: 'good' };

export const INACTIVE_ICON = Ban;

/* ---------------------------- project selection --------------------------- */

/**
 * The project a site screen opens on: the one named in the address (`?project=` — an id or a project code),
 * otherwise the signed-in site engineer's own live project, otherwise the first project on site, otherwise the
 * first of the candidates.
 */
export function pickProject(candidates: readonly Project[], param: string | null, employeeId: string): Project | undefined {
  if (param) {
    const named = candidates.find((project) => project.id === param || project.code === param);
    if (named) return named;
  }
  const live = candidates.filter((project) => project.status === 'active');
  return live.find((project) => project.siteEngineerId === employeeId) ?? live[0] ?? candidates[0];
}

/** Projects in the order a site screen lists them: on site first, then by project code. */
export function sortProjects(projects: readonly Project[]): Project[] {
  return [...projects].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || a.code.localeCompare(b.code));
}

/* ------------------------------- site diary ------------------------------ */

/** Friday is the rest day on the company's sites: no report is expected. */
export const isRestDay = (date: ISODate): boolean => omanWeekday(date) === 5;

/** `YYYY-MM` of the month before / after. */
export function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split('-').map(Number) as [number, number];
  const total = year * 12 + (index - 1) + by;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export const isMonthKey = (value: string | null): value is string => value !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Weekday columns of the diary, Saturday first: six working days and the Friday rest day at the end of the row. */
export const WEEK_COLUMNS: readonly number[] = [6, 0, 1, 2, 3, 4, 5];

/**
 * The weeks of a month for the diary calendar. Each week has seven slots in `WEEK_COLUMNS` order; a slot outside
 * the month is `null`.
 */
export function monthWeeks(month: string): (ISODate | null)[][] {
  const first = startOfMonth(`${month}-01`);
  const last = endOfMonth(first);
  const lead = WEEK_COLUMNS.indexOf(omanWeekday(first));
  const cells: (ISODate | null)[] = Array.from({ length: lead }, () => null);
  for (let day = first; day <= last; day = addDays(day, 1)) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (ISODate | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

/** What a day of the diary is for a project. */
export type DiaryDayKind = 'logged' | 'missing' | 'due' | 'rest' | 'before_start' | 'future' | 'idle';

/**
 * Classify a calendar day of a project's diary: a report exists; a past working day on a live site with no
 * report (`missing`); today, whose report is still to come (`due`); a Friday; before the project started; in the
 * future; or a day nobody is expected to report (the project is not on site).
 */
export function diaryDayKind(date: ISODate, project: Pick<Project, 'status' | 'startDate'>, hasLog: boolean, today: ISODate): DiaryDayKind {
  if (hasLog) return 'logged';
  if (date > today) return 'future';
  if (date < project.startDate) return 'before_start';
  if (isRestDay(date)) return 'rest';
  if (project.status !== 'active') return 'idle';
  return date === today ? 'due' : 'missing';
}

/**
 * Past working days of a live project between two dates (inclusive) that have no site report, oldest first.
 * Today is never missing: its report is written at the end of the shift.
 */
export function missingLogDays(
  project: Pick<Project, 'status' | 'startDate'>,
  loggedDates: ReadonlySet<ISODate>,
  from: ISODate,
  to: ISODate,
  today: ISODate,
): ISODate[] {
  const missing: ISODate[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (diaryDayKind(day, project, loggedDates.has(day), today) === 'missing') missing.push(day);
  }
  return missing;
}

/** Every calendar day from `from` to `to`, inclusive. */
export function daysInRange(from: ISODate, to: ISODate): ISODate[] {
  const days: ISODate[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/* ----------------------------- manpower chart ---------------------------- */

/** Series id of the folded tail of the manpower chart. */
export const OTHER_TRADES = 'other';

/**
 * Which trades get a colour of their own in the manpower chart. A chart reads up to eight series: when more
 * trades attended, the busiest `max − 1` keep their own series (in the fixed trade order) and the rest fold
 * into one "other trades" series.
 */
export function foldTrades(byTrade: ManpowerSummary['byTrade'], max = 8): { shown: Trade[]; folded: Trade[] } {
  const present = byTrade.filter((row) => row.headcount > 0);
  if (present.length <= max) return { shown: present.map((row) => row.trade), folded: [] };
  const keep = new Set(
    [...present]
      .sort((a, b) => b.headcount - a.headcount)
      .slice(0, max - 1)
      .map((row) => row.trade),
  );
  return {
    shown: present.filter((row) => keep.has(row.trade)).map((row) => row.trade),
    folded: present.filter((row) => !keep.has(row.trade)).map((row) => row.trade),
  };
}

/** Headcount per chart series for one logged day (`OTHER_TRADES` carries the folded trades). */
export function manpowerChartValues(byTrade: Record<Trade, number>, shown: readonly Trade[], folded: readonly Trade[]): Record<string, number> {
  const values: Record<string, number> = {};
  for (const trade of shown) values[trade] = byTrade[trade] ?? 0;
  if (folded.length > 0) values[OTHER_TRADES] = folded.reduce((sum, trade) => sum + (byTrade[trade] ?? 0), 0);
  return values;
}

/* --------------------------- attendance drafts --------------------------- */

/** One row of the attendance grid while it is being typed. */
export interface CrewDraft {
  key: number;
  trade: Trade | '';
  boqItemId: string | null;
  count: number | null;
  hours: number | null;
  dailyRate: Baisa | null;
}

export const blankCrewRow = (key: number): CrewDraft => ({ key, trade: '', boqItemId: null, count: null, hours: 8, dailyRate: null });

/** Nothing typed yet (the default 8 hours do not count): the row is dropped when the report is saved. */
export const isBlankCrewRow = (row: CrewDraft): boolean => row.trade === '' && row.count === null && row.dailyRate === null && row.boqItemId === null;

/** The row has everything the data layer asks for: a trade, a whole headcount, hours within a day and a rate. */
export const isCompleteCrewRow = (row: CrewDraft): boolean =>
  row.trade !== '' &&
  row.count !== null &&
  Number.isInteger(row.count) &&
  row.count > 0 &&
  row.hours !== null &&
  row.hours > 0 &&
  row.hours <= 24 &&
  row.dailyRate !== null &&
  row.dailyRate >= 0;

/** The attendance rows ready for the store: complete rows only, in the order typed. */
export function crewRows(drafts: readonly CrewDraft[]): ManpowerRow[] {
  return drafts.filter(isCompleteCrewRow).map((row) => ({
    trade: row.trade as Trade,
    count: row.count!,
    hours: row.hours!,
    dailyRate: row.dailyRate!,
    ...(row.boqItemId ? { boqItemId: row.boqItemId } : {}),
  }));
}

/** Attendance drafts from a saved report (amending it, or copying yesterday's crew). */
export function crewDraftsFrom(rows: readonly ManpowerRow[], firstKey = 1): CrewDraft[] {
  return rows.map((row, index) => ({
    key: firstKey + index,
    trade: row.trade,
    boqItemId: row.boqItemId ?? null,
    count: row.count,
    hours: row.hours,
    dailyRate: row.dailyRate,
  }));
}

/**
 * The usual daily rate of each trade, read from the most recent reports: the project's own reports first, then
 * any other site's. Used to fill the rate when a trade is picked.
 */
export function usualRates(siteLogs: readonly SiteLog[], projectId: string): Partial<Record<Trade, Baisa>> {
  const rates: Partial<Record<Trade, Baisa>> = {};
  const newestFirst = [...siteLogs].sort((a, b) => b.date.localeCompare(a.date));
  for (const own of [true, false]) {
    for (const log of newestFirst) {
      if ((log.projectId === projectId) !== own) continue;
      for (const row of log.manpower) if (rates[row.trade] === undefined) rates[row.trade] = row.dailyRate;
    }
  }
  return rates;
}

/** The latest report of a project dated before `date` — the crew a new report can start from. */
export function previousLog(siteLogs: readonly SiteLog[], projectId: string, date: ISODate): SiteLog | undefined {
  let latest: SiteLog | undefined;
  for (const log of siteLogs) {
    if (log.projectId !== projectId || log.date >= date) continue;
    if (!latest || log.date > latest.date) latest = log;
  }
  return latest;
}

/** One row of the BOQ progress section while it is being typed. */
export interface ProgressDraft {
  key: number;
  boqItemId: string | null;
  progressPct: number | null;
}

export const isCompleteProgressRow = (row: ProgressDraft): boolean =>
  row.boqItemId !== null && row.progressPct !== null && row.progressPct >= 0 && row.progressPct <= 100;

export const isBlankProgressRow = (row: ProgressDraft): boolean => row.boqItemId === null && row.progressPct === null;

export function progressRows(drafts: readonly ProgressDraft[]): BoqProgressUpdate[] {
  return drafts.filter(isCompleteProgressRow).map((row) => ({ boqItemId: row.boqItemId!, progressPct: row.progressPct! }));
}

/* -------------------------------- equipment ------------------------------- */

export interface ProjectEquipmentTotals {
  project: Project;
  /** Stays that are or were on site (requests and rejections are left out). */
  allocations: number;
  onSite: number;
  days: number;
  /** Cost posted to the project by released machines. */
  posted: Baisa;
  /** Accrual of the machines still on site. */
  accruing: Baisa;
  total: Baisa;
}

/** Equipment days and cost per project from the allocation rows of the data layer, largest cost first. */
export function equipmentTotalsByProject(rows: readonly AllocationRow[]): ProjectEquipmentTotals[] {
  const totals = new Map<string, ProjectEquipmentTotals>();
  for (const row of rows) {
    const { allocation, project } = row;
    if (!project || (allocation.status !== 'active' && allocation.status !== 'released')) continue;
    let entry = totals.get(project.id);
    if (!entry) {
      entry = { project, allocations: 0, onSite: 0, days: 0, posted: 0, accruing: 0, total: 0 };
      totals.set(project.id, entry);
    }
    entry.allocations += 1;
    entry.days += row.days;
    if (allocation.status === 'active') {
      entry.onSite += 1;
      entry.accruing += row.costToDate;
    } else {
      entry.posted += row.costToDate;
    }
    entry.total += row.costToDate;
  }
  return [...totals.values()].sort((a, b) => b.total - a.total || a.project.code.localeCompare(b.project.code));
}

/** Days a machine has stayed past the day it was planned to leave (0 when it has no plan or is within it). */
export function daysPastPlan(plannedTo: ISODate | undefined, today: ISODate): number {
  return plannedTo && plannedTo < today ? daysBetween(plannedTo, today) : 0;
}

/* ------------------------------ subcontracts ------------------------------ */

export interface SubcontractorRollup {
  subcontractor: Subcontractor;
  orders: number;
  openOrders: number;
  value: Baisa;
  certified: Baisa;
  retentionBalance: Baisa;
  /** Certified and not yet paid. */
  balance: Baisa;
}

/** One row per subcontractor of the directory with the totals of their work orders. */
export function subcontractorRollups(subcontractors: readonly Subcontractor[], summaries: readonly SubcontractSummary[]): SubcontractorRollup[] {
  const rollups = new Map<string, SubcontractorRollup>(
    subcontractors.map((subcontractor) => [
      subcontractor.id,
      { subcontractor, orders: 0, openOrders: 0, value: 0, certified: 0, retentionBalance: 0, balance: 0 },
    ]),
  );
  for (const summary of summaries) {
    const entry = rollups.get(summary.order.subcontractorId);
    if (!entry) continue;
    entry.orders += 1;
    if (summary.order.status !== 'closed') entry.openOrders += 1;
    entry.value += summary.value;
    entry.certified += summary.certified;
    entry.retentionBalance += summary.retentionBalance;
    entry.balance += summary.balance;
  }
  return [...rollups.values()];
}

/** Totals of a list of work-order summaries, for the KPI tiles and the totals row of the register. */
export function subcontractTotalsOf(summaries: readonly SubcontractSummary[]): {
  value: Baisa;
  certified: Baisa;
  retentionHeld: Baisa;
  retentionBalance: Baisa;
  paid: Baisa;
  balance: Baisa;
  unpaidCertificates: number;
} {
  const totals = { value: 0, certified: 0, retentionHeld: 0, retentionBalance: 0, paid: 0, balance: 0, unpaidCertificates: 0 };
  for (const summary of summaries) {
    totals.value += summary.value;
    totals.certified += summary.certified;
    totals.retentionHeld += summary.retentionHeld;
    totals.retentionBalance += summary.retentionBalance;
    totals.paid += summary.paid;
    totals.balance += summary.balance;
    totals.unpaidCertificates += summary.certificateList.filter((certificate) => certificate.status !== 'paid').length;
  }
  return totals;
}

/* ------------------------------- url params ------------------------------- */

export type DiaryView = 'calendar' | 'list';
export const parseDiaryView = (value: string | null): DiaryView => (value === 'list' ? 'list' : 'calendar');

export const PERIODS = [14, 30, 60] as const;
export type PeriodDays = (typeof PERIODS)[number];
export const parsePeriod = (value: string | null): PeriodDays => (value === '30' ? 30 : value === '60' ? 60 : 14);

export type EquipmentTab = 'board' | 'register' | 'history';
export const parseEquipmentTab = (value: string | null): EquipmentTab => (value === 'register' || value === 'history' ? value : 'board');

export type SubcontractTab = 'orders' | 'directory';
export const parseSubcontractTab = (value: string | null): SubcontractTab =>
  value === 'directory' || value === 'subcontractors' ? 'directory' : 'orders';
