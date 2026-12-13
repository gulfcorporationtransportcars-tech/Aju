/**
 * The statement of profit or loss as rows and columns, ready for the screen,
 * the printed sheet and the CSV file: Revenue → Total revenue → Direct costs →
 * Gross profit (and margin) → Overheads → Net profit (and margin).
 */
import { formatMonth } from '@/core/date';
import type { LedgerEntry, LedgerKind } from '@/core/ledger';
import { SECTOR_IDS, WORKSPACES } from '@/core/sectors';
import type { Msg, SectorId } from '@/core/types';
import { fm, KIND_SECTION, KIND_TOTAL } from '../messages';
import { clipMonth, monthsInRange, type DateRange } from './period';
import { buildPnlMatrix, distinctCategoryLabels, LEDGER_KINDS, linesOfKind, pctChange, type PnlColumn } from './pnl';

/** More months than this and a single-sector statement shows the total only. */
export const MAX_MONTH_COLUMNS = 12;

export interface StatementColumn {
  id: string;
  label: Msg;
  sector?: SectorId;
  range: DateRange;
}

export interface StatementLayout {
  /** The sector the whole statement is limited to; `undefined` = consolidated. */
  sector?: SectorId;
  /** Detail columns: the three sectors (consolidated) or the months of the period (one sector). */
  columns: StatementColumn[];
  /** The total column. */
  total: StatementColumn;
  /** The same period of the previous fiscal year, when the comparison is on. */
  previous?: StatementColumn;
  /** Months the period covers (a one-sector statement folds them into the total past `MAX_MONTH_COLUMNS`). */
  monthCount: number;
}

/** Columns of a statement for a period: by sector when consolidated, by month for one sector. */
export function statementLayout(options: { sector?: SectorId; range: DateRange; compare?: DateRange }): StatementLayout {
  const { sector, range, compare } = options;
  const months = monthsInRange(range);
  let columns: StatementColumn[];
  if (sector) {
    // One month is its own total; a very long range would not fit any screen or page.
    columns =
      months.length > 1 && months.length <= MAX_MONTH_COLUMNS
        ? months.map((month) => ({
            id: month,
            label: { en: formatMonth(month, 'en', 'short'), ar: formatMonth(month, 'ar', 'short') },
            sector,
            range: clipMonth(month, range),
          }))
        : [];
  } else {
    columns = SECTOR_IDS.map((id) => ({ id, label: WORKSPACES[id].shortName, sector: id, range }));
  }
  return {
    ...(sector ? { sector } : {}),
    columns,
    total: { id: 'total', label: sector ? fm.totalColumn : fm.groupTotal, ...(sector ? { sector } : {}), range },
    ...(compare ? { previous: { id: 'previous', label: fm.previousYear, ...(sector ? { sector } : {}), range: compare } } : {}),
    monthCount: months.length,
  };
}

export type StatementRowType = 'section' | 'category' | 'total' | 'profit' | 'margin';

export interface StatementRow {
  id: string;
  type: StatementRowType;
  label: Msg;
  /** Set on section, category and kind-total rows. */
  kind?: LedgerKind;
  /** Category code, on category rows. */
  code?: string;
  /** Money in baisa, or a percentage on margin rows; `null` = nothing to show. One per detail column. */
  values: (number | null)[];
  total: number | null;
  previous: number | null;
  /** Which direction of change is good news for this line. */
  goodWhen: 'up' | 'down';
}

export interface Statement {
  layout: StatementLayout;
  rows: StatementRow[];
  /** False when nothing was posted in the period or the comparison period. */
  hasPostings: boolean;
}

/**
 * Build the statement of a layout from the ledger. `previousEntries` are the
 * postings the comparison column reads — the like-for-like slice of the
 * previous year; without them it reads the ledger as it is.
 */
export function buildStatement(entries: readonly LedgerEntry[], layout: StatementLayout, previousEntries?: readonly LedgerEntry[]): Statement {
  const matrixColumns: PnlColumn[] = [
    ...layout.columns,
    layout.total,
    ...(layout.previous ? [previousEntries ? { ...layout.previous, entries: previousEntries } : layout.previous] : []),
  ];
  const matrix = buildPnlMatrix(entries, matrixColumns);
  const detail = layout.columns.length;
  const totalAt = detail;
  const previousAt = layout.previous ? detail + 1 : -1;
  const split = <T,>(values: readonly T[]) => ({
    values: values.slice(0, detail),
    total: values[totalAt]!,
    previous: previousAt >= 0 ? values[previousAt]! : null,
  });

  // Lines that are zero everywhere are not shown, so they must not make a shown line look like a duplicate.
  const shown = LEDGER_KINDS.flatMap((kind) => linesOfKind(matrix, kind, totalAt));
  const labels = { en: distinctCategoryLabels(shown, 'en'), ar: distinctCategoryLabels(shown, 'ar') };

  const rows: StatementRow[] = [];
  for (const kind of LEDGER_KINDS) {
    const goodWhen = kind === 'revenue' ? 'up' : 'down';
    rows.push({ id: `section:${kind}`, type: 'section', kind, label: KIND_SECTION[kind], values: [], total: null, previous: null, goodWhen });
    for (const line of linesOfKind(matrix, kind, totalAt)) {
      rows.push({
        id: line.key,
        type: 'category',
        kind,
        code: line.code,
        label: { en: labels.en.get(line.key) ?? line.code, ar: labels.ar.get(line.key) ?? line.code },
        ...split(line.values),
        goodWhen,
      });
    }
    rows.push({ id: `total:${kind}`, type: 'total', kind, label: KIND_TOTAL[kind], ...split(matrix.totals[kind]), goodWhen });
    if (kind === 'direct_cost') {
      rows.push({ id: 'gross', type: 'profit', label: fm.grossProfit, ...split(matrix.grossProfit), goodWhen: 'up' });
      rows.push({ id: 'gross-margin', type: 'margin', label: fm.grossMargin, ...split(matrix.grossMarginPct), goodWhen: 'up' });
    }
    if (kind === 'overhead') {
      rows.push({ id: 'net', type: 'profit', label: fm.netProfit, ...split(matrix.netProfit), goodWhen: 'up' });
      rows.push({ id: 'net-margin', type: 'margin', label: fm.netMargin, ...split(matrix.netMarginPct), goodWhen: 'up' });
    }
  }
  return { layout, rows, hasPostings: matrix.lines.length > 0 };
}

/** Change of a row against the previous year: an amount (or percentage points for a margin) and a percentage. */
export function rowChange(row: StatementRow): { amount: number | null; pct: number | null } {
  if (row.total === null || row.previous === null) return { amount: null, pct: null };
  const amount = row.total - row.previous;
  return { amount, pct: row.type === 'margin' ? null : pctChange(row.total, row.previous) };
}
