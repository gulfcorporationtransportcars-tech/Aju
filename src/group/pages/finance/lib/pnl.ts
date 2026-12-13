/**
 * Consolidated profit and loss derived from the group ledger. Everything here
 * is a pure function of the ledger entries, so the portal always agrees with
 * what the three sectors posted.
 */
import {
  filterLedger,
  getLedgerCategory,
  listLedgerCategories,
  profitAndLoss,
  type LedgerEntry,
  type LedgerKind,
  type ProfitAndLoss,
} from '@/core/ledger';
import { SECTOR_IDS, WORKSPACES } from '@/core/sectors';
import type { Baisa, Lang, SectorId } from '@/core/types';
import type { DateRange } from './period';

export const LEDGER_KINDS: readonly LedgerKind[] = ['revenue', 'direct_cost', 'overhead'];

/** Percentage change from `previous` to `current`; `null` when there is nothing to compare with. */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** `part / whole × 100`, or `null` when the whole is zero (a margin on no revenue means nothing). */
export function ratioOrNull(part: number, whole: number): number | null {
  return whole ? (part / whole) * 100 : null;
}

/** Entries dated inside a range. Slice once, then aggregate the slice per sector. */
export function entriesInRange(entries: readonly LedgerEntry[], range: DateRange): LedgerEntry[] {
  return filterLedger(entries, { from: range.from, to: range.to });
}

export interface SectorPnl {
  sector: SectorId;
  pnl: ProfitAndLoss;
  /** Share of the group's revenue in percent; `null` when the group has no revenue. */
  revenueSharePct: number | null;
}

export interface GroupPnl {
  group: ProfitAndLoss;
  sectors: SectorPnl[];
  /** Number of postings behind the figures. */
  count: number;
}

/** Group and per-sector P&L of a set of entries (already limited to the period). */
export function groupPnl(slice: readonly LedgerEntry[]): GroupPnl {
  const group = profitAndLoss(slice);
  const sectors = SECTOR_IDS.map((sector) => {
    const pnl = profitAndLoss(slice, { sector });
    return { sector, pnl, revenueSharePct: ratioOrNull(pnl.revenue, group.revenue) };
  });
  return { group, sectors, count: slice.length };
}

/* ------------------------------ statement matrix -------------------------- */

/** One column of a statement: a sector (or the whole group) over a date range. */
export interface PnlColumn {
  id: string;
  sector?: SectorId;
  range: DateRange;
  /**
   * The postings this column reads, when they are not the ledger itself: the
   * comparison period reads its like-for-like slice (see `comparisonSlice`).
   */
  entries?: readonly LedgerEntry[];
}

/** One category line: a ledger category code within a kind, merged across the sectors that use it. */
export interface PnlLine {
  key: string;
  kind: LedgerKind;
  code: string;
  /** Sectors that posted to this category in any column. */
  sectors: SectorId[];
  values: Baisa[];
}

export interface PnlMatrix {
  columns: readonly PnlColumn[];
  lines: PnlLine[];
  /** Totals per kind, one value per column. */
  totals: Record<LedgerKind, Baisa[]>;
  grossProfit: Baisa[];
  netProfit: Baisa[];
  /** Margins in percent; `null` where the column has no revenue. */
  grossMarginPct: (number | null)[];
  netMarginPct: (number | null)[];
}

/**
 * Aggregate the ledger into a statement: one line per category, one value per
 * column. A single pass over the entries for the columns that read the ledger
 * itself, whatever their number, and one over its own postings for a column
 * that has them.
 */
export function buildPnlMatrix(entries: readonly LedgerEntry[], columns: readonly PnlColumn[]): PnlMatrix {
  const width = columns.length;
  const zeros = () => new Array<number>(width).fill(0);
  const lines = new Map<string, PnlLine>();
  const totals: Record<LedgerKind, Baisa[]> = { revenue: zeros(), direct_cost: zeros(), overhead: zeros() };

  const lineOf = (entry: LedgerEntry): PnlLine => {
    const key = `${entry.kind}:${entry.category}`;
    let line = lines.get(key);
    if (!line) {
      line = { key, kind: entry.kind, code: entry.category, sectors: [], values: zeros() };
      lines.set(key, line);
    }
    if (!line.sectors.includes(entry.sector)) line.sectors.push(entry.sector);
    return line;
  };
  const accumulate = (source: readonly LedgerEntry[], indexes: readonly number[]) => {
    for (const entry of source) {
      let line: PnlLine | undefined;
      for (const c of indexes) {
        const column = columns[c]!;
        if (column.sector && column.sector !== entry.sector) continue;
        if (entry.date < column.range.from || entry.date > column.range.to) continue;
        line ??= lineOf(entry);
        line.values[c]! += entry.amount;
        totals[entry.kind][c]! += entry.amount;
      }
    }
  };
  const shared: number[] = [];
  columns.forEach((column, c) => {
    if (column.entries) accumulate(column.entries, [c]);
    else shared.push(c);
  });
  accumulate(entries, shared);

  const grossProfit = totals.revenue.map((revenue, c) => revenue - totals.direct_cost[c]!);
  const netProfit = grossProfit.map((gross, c) => gross - totals.overhead[c]!);
  return {
    columns,
    lines: Array.from(lines.values()),
    totals,
    grossProfit,
    netProfit,
    grossMarginPct: grossProfit.map((gross, c) => ratioOrNull(gross, totals.revenue[c]!)),
    netMarginPct: netProfit.map((net, c) => ratioOrNull(net, totals.revenue[c]!)),
  };
}

/**
 * The category lines of one kind, largest first by the value in `sortColumn`.
 * Lines that are zero in every column are left out: VAT-only postings (input
 * VAT on stock purchases) carry no P&L amount.
 */
export function linesOfKind(matrix: PnlMatrix, kind: LedgerKind, sortColumn: number): PnlLine[] {
  return matrix.lines
    .filter((line) => line.kind === kind && line.values.some((value) => value !== 0))
    .sort((a, b) => b.values[sortColumn]! - a.values[sortColumn]! || a.code.localeCompare(b.code));
}

const SECTOR_ORDER: Record<SectorId, number> = { logistics: 0, construction: 1, restaurant: 2 };

/**
 * Label of a category in the current language. A code shared by several
 * sectors (salaries, administration) takes the wording of the first sector
 * that defines it, in the order the sectors are listed everywhere else.
 */
export function categoryLabel(code: string, lang: Lang, sectors?: readonly SectorId[]): string {
  const candidates = sectors && sectors.length > 0 ? [...sectors].sort((a, b) => SECTOR_ORDER[a] - SECTOR_ORDER[b]) : SECTOR_IDS;
  const registered = listLedgerCategories();
  for (const sector of candidates) {
    const found = registered.find((category) => category.sector === sector && category.code === code);
    if (found) return found[lang];
  }
  const any = registered.find((category) => category.code === code);
  if (any) return any[lang];
  // An unregistered code has no Arabic wording: a readable name beats the raw code in either language.
  return getLedgerCategory(candidates[0] ?? 'logistics', code).en;
}

/**
 * Labels for several category lines shown side by side (a statement, a chart,
 * a filter). Two sectors may word different categories the same way — the cost
 * of goods sold of the materials trade and of the cafés — and a reader could
 * not tell two such lines apart, so each is followed by the short name of the
 * sector (or sectors) it belongs to.
 */
export function distinctCategoryLabels<K>(
  lines: readonly { key: K; code: string; sectors?: readonly SectorId[] }[],
  lang: Lang,
): Map<K, string> {
  const labels = new Map<K, string>();
  const sameWording = new Map<string, number>();
  for (const line of lines) {
    const label = categoryLabel(line.code, lang, line.sectors);
    labels.set(line.key, label);
    sameWording.set(label, (sameWording.get(label) ?? 0) + 1);
  }
  for (const line of lines) {
    const label = labels.get(line.key)!;
    if ((sameWording.get(label) ?? 0) < 2 || !line.sectors || line.sectors.length === 0) continue;
    const owners = [...line.sectors].sort((a, b) => SECTOR_ORDER[a] - SECTOR_ORDER[b]).map((sector) => WORKSPACES[sector].shortName[lang]);
    labels.set(line.key, `${label} (${owners.join(lang === 'ar' ? '، ' : ', ')})`);
  }
  return labels;
}

/* --------------------------------- trends --------------------------------- */

export interface MonthPoint {
  /** `YYYY-MM` */
  month: string;
  revenueBySector: Record<SectorId, Baisa>;
  expensesBySector: Record<SectorId, Baisa>;
  revenue: Baisa;
  expenses: Baisa;
  netProfit: Baisa;
  /** Whether anything was posted in the month. */
  hasData: boolean;
}

/** Twelve months of a fiscal year with revenue and expenses per sector — one pass. */
export function monthlyTrend(entries: readonly LedgerEntry[], months: readonly string[]): MonthPoint[] {
  const blank = (): Record<SectorId, Baisa> => ({ logistics: 0, construction: 0, restaurant: 0 });
  const index = new Map<string, MonthPoint>();
  const points = months.map((month) => {
    const point: MonthPoint = { month, revenueBySector: blank(), expensesBySector: blank(), revenue: 0, expenses: 0, netProfit: 0, hasData: false };
    index.set(month, point);
    return point;
  });
  for (const entry of entries) {
    const point = index.get(entry.date.slice(0, 7));
    if (!point) continue;
    point.hasData = true;
    if (entry.kind === 'revenue') {
      point.revenueBySector[entry.sector] += entry.amount;
      point.revenue += entry.amount;
    } else {
      point.expensesBySector[entry.sector] += entry.amount;
      point.expenses += entry.amount;
    }
  }
  for (const point of points) point.netProfit = point.revenue - point.expenses;
  return points;
}

export interface ExpenseLine {
  code: string;
  kind: Exclude<LedgerKind, 'revenue'>;
  bySector: Record<SectorId, Baisa>;
  total: Baisa;
  sectors: SectorId[];
}

/** Expense categories (direct costs and overheads) across the group, largest first. */
export function expenseStructure(slice: readonly LedgerEntry[], sector?: SectorId): ExpenseLine[] {
  const lines = new Map<string, ExpenseLine>();
  for (const entry of slice) {
    if (entry.kind === 'revenue') continue;
    if (sector && entry.sector !== sector) continue;
    let line = lines.get(entry.category);
    if (!line) {
      line = { code: entry.category, kind: entry.kind, bySector: { logistics: 0, construction: 0, restaurant: 0 }, total: 0, sectors: [] };
      lines.set(entry.category, line);
    }
    line.bySector[entry.sector] += entry.amount;
    line.total += entry.amount;
    if (!line.sectors.includes(entry.sector)) line.sectors.push(entry.sector);
  }
  return Array.from(lines.values())
    .filter((line) => line.total > 0)
    .sort((a, b) => b.total - a.total || a.code.localeCompare(b.code));
}
