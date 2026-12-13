/** The reporting period of a finance page, read from and written to the URL. */
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { todayISO } from '@/core/date';
import { ledgerFiscalYears, useLedgerEntries, type LedgerEntry } from '@/core/ledger';
import {
  comparisonRange,
  parsePeriod,
  periodParams,
  resolveRange,
  type DateRange,
  type PeriodSelection,
} from './period';

const PERIOD_KEYS = ['fy', 'period', 'month', 'from', 'to'] as const;

/**
 * The query string as the address bar has it right now. The router publishes a
 * change to components a moment after writing it to the address bar, so an
 * update built from the last render could drop a change made just before it.
 */
export function liveSearchParams(): URLSearchParams {
  return new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
}

/** Change query parameters in place (replacing the history entry), starting from the live address bar. */
export function useQueryUpdate(): (mutate: (params: URLSearchParams) => void) => void {
  const [, setParams] = useSearchParams();
  return useCallback(
    (mutate) => {
      const next = liveSearchParams();
      mutate(next);
      setParams(next, { replace: true });
    },
    [setParams],
  );
}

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
  /** Whether the ledger holds any posting dated inside `compare`. */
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
  const compare = useMemo(() => comparisonRange(selection, range), [selection, range]);
  const hasComparison = useMemo(
    () => entries.some((entry) => entry.date >= compare.from && entry.date <= compare.to),
    [entries, compare],
  );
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

  return { entries, today, years, selection, range, compare, hasComparison, query, update };
}
