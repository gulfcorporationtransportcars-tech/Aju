/** The reporting period of a finance page, read from and written to the URL. */
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { todayISO } from '@/core/date';
import { ledgerFiscalYears, useLedgerEntries, type LedgerEntry } from '@/core/ledger';
import { liveSearchParams } from '@/group/shared/query';
import { comparisonSlice, comparisonStatus, ledgerCoverageStart, type ComparisonSlice, type ComparisonStatus } from './compare';
import {
  comparisonRange,
  fiscalYearState,
  parsePeriod,
  periodParams,
  resolveRange,
  type DateRange,
  type PeriodSelection,
} from './period';

const PERIOD_KEYS = ['fy', 'period', 'month', 'from', 'to'] as const;

export interface PeriodState {
  entries: LedgerEntry[];
  /** Today's date in Oman. */
  today: string;
  /** Fiscal years offered by the selector, newest first. */
  years: number[];
  selection: PeriodSelection;
  range: DateRange;
  /** The same period of the previous fiscal year. */
  compare: DateRange;
  /** The postings of `compare`, read like for like (month-end summaries apportioned where needed). */
  comparison: ComparisonSlice;
  /** Whether the comparison can be shown in full, only in part, or not at all. */
  comparisonStatus: ComparisonStatus;
  /** The first day the ledger has figures for (`null` while it is empty). */
  ledgerStart: string | null;
  /** True when `comparisonStatus` is `complete`: the change against the previous year can be shown. */
  hasComparison: boolean;
  /** Query string (without `?`) that reopens another finance page on the same period. */
  query: string;
  update: (patch: Partial<PeriodSelection>) => void;
}

/**
 * Fiscal years present in the ledger, newest first — plus the year in
 * progress, so a new fiscal year can be opened before its first posting.
 */
export function fiscalYearsOf(entries: readonly LedgerEntry[], today: string): number[] {
  const years = new Set(ledgerFiscalYears(entries));
  years.add(Number(today.slice(0, 4)));
  return Array.from(years).sort((a, b) => b - a);
}

export function usePeriod(options: { allowCustom?: boolean } = {}): PeriodState {
  const { allowCustom = true } = options;
  const entries = useLedgerEntries();
  const today = todayISO();
  const [params, setParams] = useSearchParams();

  const years = useMemo(() => fiscalYearsOf(entries, today), [entries, today]);
  const fy = params.get('fy');
  const mode = params.get('period');
  const month = params.get('month');
  const from = params.get('from');
  const to = params.get('to');
  const selection = useMemo(
    () => parsePeriod({ fy, period: mode, month, from, to }, years, today, allowCustom),
    [fy, mode, month, from, to, years, today, allowCustom],
  );
  const range = useMemo(() => resolveRange(selection, today), [selection, today]);
  const compare = useMemo(() => comparisonRange(selection, range, today), [selection, range, today]);
  const comparison = useMemo(() => comparisonSlice(entries, compare), [entries, compare]);
  const ledgerStart = useMemo(() => ledgerCoverageStart(entries), [entries]);
  const status =
    selection.mode !== 'custom' && fiscalYearState(selection.fy, today) === 'upcoming' ? 'not_started' : comparisonStatus(comparison, compare, ledgerStart);
  const query = useMemo(() => new URLSearchParams(periodParams(selection)).toString(), [selection]);

  const update = useCallback(
    (patch: Partial<PeriodSelection>) => {
      // Start from the address bar, not from the last render: two changes made in quick succession
      // (a date typed right after a switch) must both survive.
      const next = liveSearchParams();
      const current = parsePeriod(
        { fy: next.get('fy'), period: next.get('period'), month: next.get('month'), from: next.get('from'), to: next.get('to') },
        years,
        today,
        allowCustom,
      );
      // A period nobody chose keeps following the fiscal year: year to date for the year in progress, the full year for a closed one.
      const explicitMode = next.has('period') || patch.mode !== undefined;
      const merged = { ...current, ...patch };
      for (const key of PERIOD_KEYS) next.delete(key);
      for (const [key, value] of Object.entries(periodParams(merged))) {
        if (key === 'period' && !explicitMode) continue;
        next.set(key, value);
      }
      setParams(next, { replace: true });
    },
    [setParams, years, today, allowCustom],
  );

  return {
    entries,
    today,
    years,
    selection,
    range,
    compare,
    comparison,
    comparisonStatus: status,
    ledgerStart,
    hasComparison: status === 'complete',
    query,
    update,
  };
}
