/**
 * Data table with built-in search, sorting, pagination, totals and CSV export.
 *
 * ```tsx
 * <DataTable
 *   caption={tr(m.invoices)}
 *   rows={invoices}
 *   rowKey={(r) => r.id}
 *   columns={[
 *     { key: 'number', header: tr(common.number), cell: (r) => <span className="num">{r.number}</span>, sortValue: (r) => r.number },
 *     { key: 'total', header: tr(common.amountOmr), align: 'end', cell: (r) => <Money value={r.total} plain />, sortValue: (r) => r.total, footer: <Money value={sum} plain /> },
 *   ]}
 *   search={{ text: (r) => `${r.number} ${r.customer_ar} ${r.customer_en}` }}
 *   onRowClick={(r) => setSelected(r)}
 * />
 * ```
 */
import { useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Download, SearchX } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { downloadCsv } from '@/core/lib/csv';
import { Button, IconButton } from './Button';
import { cn } from './cn';
import { EmptyState } from './feedback';
import { SearchInput } from './form';

const m = defineMessages({
  of: { en: 'of', ar: 'من' },
  previousPage: { en: 'Previous page', ar: 'الصفحة السابقة' },
  nextPage: { en: 'Next page', ar: 'الصفحة التالية' },
  noMatchHint: { en: 'Check the spelling or try a shorter search.', ar: 'تحقّق من الكتابة أو جرّب بحثاً أقصر.' },
  clearSearch: { en: 'Clear search', ar: 'مسح البحث' },
});

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T, index: number) => ReactNode;
  /** The column is sortable when provided. */
  sortValue?: (row: T) => string | number | null | undefined;
  /** Use `end` for money and numbers: tabular figures, flush right in both languages so decimals line up. */
  align?: 'start' | 'end' | 'center';
  /** Hide the column when the WINDOW is narrower than that breakpoint (640 / 768 / 1024 / 1280 px). */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
  /**
   * Hide the column when the TABLE itself is narrower than this many pixels — follows the panel the table
   * sits in (sidebar open or closed, side panels), not the window. Use it for wide registers.
   */
  hideBelowWidth?: 640 | 768 | 896 | 1024 | 1152 | 1280;
  /** Extra classes for the cells (e.g. a width). */
  className?: string;
  /**
   * Cell of the totals row. Pass a function to total what the table shows: it receives the rows left
   * after the search box (every page of them), so the total follows the filter.
   */
  footer?: ReactNode | ((rows: readonly T[]) => ReactNode);
}

export interface DataTableProps<T> {
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** The row becomes clickable and keyboard-activatable (Enter / Space). */
  onRowClick?: (row: T) => void;
  /** Built-in search box (case-insensitive, Arabic-friendly). */
  search?: { placeholder?: string; text: (row: T) => string };
  /** Filters etc., rendered beside the search box. */
  toolbar?: ReactNode;
  /** Rows per page; default 15, 0 disables pagination. */
  pageSize?: number;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  /** Shown when there are no rows; defaults to a bilingual "No results" state. */
  empty?: ReactNode;
  dense?: boolean;
  /** Visually hidden table caption. */
  caption?: string;
  rowClassName?: (row: T) => string | undefined;
  /** Adds an "Export CSV" button that exports the filtered, sorted rows. */
  csv?: { filename: string; headers: string[]; row: (row: T) => (string | number | null | undefined)[] };
  /** Drop the border and background when the table sits inside a `Panel padding="none"`. */
  bare?: boolean;
  /** CSS max-height of the scrolling area (e.g. `"24rem"`); the header and the totals row stay pinned while rows scroll. */
  maxHeight?: string;
  className?: string;
}

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Fold text for searching: case, Latin accents, Arabic diacritics and tatweel,
 * hamza / alef / ya / ta-marbuta variants and Eastern digits all compare equal.
 */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFKD')
    // Combining marks are written as escapes so no editor can mangle them: Latin accents
    // (0300–036F), Arabic harakat and the hamza / madda marks NFKD splits off (064B–065F),
    // superscript alef (0670) and tatweel (0640).
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/ٱ/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_INDIC_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when every word of `query` occurs in `text` (both folded with `normalizeSearchText`). */
export function matchesSearch(text: string, query: string): boolean {
  const terms = normalizeSearchText(query).split(' ').filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = normalizeSearchText(text);
  return terms.every((term) => haystack.includes(term));
}

const HIDE_BELOW = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
  xl: 'hidden xl:table-cell',
} as const;

/** Container queries on the table's scroller (`@container`): below the width, the column is not displayed. */
const HIDE_BELOW_WIDTH = {
  640: '@max-[40rem]:hidden',
  768: '@max-3xl:hidden',
  896: '@max-4xl:hidden',
  1024: '@max-5xl:hidden',
  1152: '@max-6xl:hidden',
  1280: '@max-7xl:hidden',
} as const;

/**
 * `end` is the numeric alignment. Numbers are written left-to-right in both
 * languages, so their decimal points only line up when the column is flush with
 * the right-hand side: the inline end in English, the inline start in Arabic.
 */
const ALIGN = { start: 'text-start', end: 'tabular ltr:text-end rtl:text-start', center: 'text-center' } as const;
/** Column headers line up with their values but stay in the label face (no figures face on words). */
const HEAD_ALIGN = { start: 'text-start', end: 'ltr:text-end rtl:text-start', center: 'text-center' } as const;

/** Clicks on controls inside a row (buttons, links, menus) never count as a row click. */
const ROW_CLICK_IGNORE =
  'a, button, input, select, textarea, label, summary, [role="button"], [role="menu"], [role="menuitem"], [role="checkbox"], [role="switch"], [data-row-click-ignore]';

type SortState = { key: string; dir: 'asc' | 'desc' } | null;
type SortValue = string | number | null | undefined;

const isBlank = (value: SortValue): boolean =>
  value === null || value === undefined || value === '' || (typeof value === 'number' && Number.isNaN(value));

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  search,
  toolbar,
  pageSize = 15,
  initialSort,
  empty,
  dense = false,
  caption,
  rowClassName,
  csv,
  bare = false,
  maxHeight,
  className,
}: DataTableProps<T>) {
  const { tr, lang } = useI18n();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState>(initialSort ?? null);
  const [page, setPage] = useState(0);

  // Back to the first page when the set of rows changes (not on every new array identity).
  const signature = useMemo(() => rows.map(rowKey).join('\n'), [rows, rowKey]);
  const [seenSignature, setSeenSignature] = useState(signature);
  if (seenSignature !== signature) {
    setSeenSignature(signature);
    setPage(0);
  }

  const searchText = search?.text;
  const filtered = useMemo(() => {
    const terms = normalizeSearchText(query).split(' ').filter(Boolean);
    if (!searchText || terms.length === 0) return rows;
    return rows.filter((row) => {
      const haystack = normalizeSearchText(searchText(row));
      return terms.every((term) => haystack.includes(term));
    });
  }, [rows, query, searchText]);

  const sortColumn = sort ? columns.find((column) => column.key === sort.key && column.sortValue) : undefined;
  const sortValue = sortColumn?.sortValue;
  const sortDir = sort?.dir ?? 'asc';
  const sorted = useMemo(() => {
    if (!sortValue) return filtered;
    const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });
    const direction = sortDir === 'asc' ? 1 : -1;
    return filtered
      .map((row, index) => ({ row, index, value: sortValue(row) }))
      .sort((a, b) => {
        const aBlank = isBlank(a.value);
        const bBlank = isBlank(b.value);
        // Blank values always sort last; equal values keep their original order.
        if (aBlank || bBlank) return aBlank === bBlank ? a.index - b.index : aBlank ? 1 : -1;
        const result =
          typeof a.value === 'number' && typeof b.value === 'number'
            ? a.value - b.value
            : collator.compare(String(a.value), String(b.value));
        return result * direction || a.index - b.index;
      })
      .map((entry) => entry.row);
  }, [filtered, sortValue, sortDir, lang]);

  const total = sorted.length;
  const paginated = pageSize > 0;
  const pageCount = paginated ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  const currentPage = Math.min(page, pageCount - 1);
  const firstIndex = paginated ? currentPage * pageSize : 0;
  const visible = paginated ? sorted.slice(firstIndex, firstIndex + pageSize) : sorted;
  const showPagination = paginated && rows.length > pageSize && total > 0;
  const hasTotals = columns.some((column) => column.footer !== undefined);
  const searching = query.trim().length > 0;

  const onSearch = (value: string) => {
    setQuery(value);
    setPage(0);
  };

  const toggleSort = (key: string) => {
    setSort((current) => {
      if (!current || current.key !== key) return { key, dir: 'asc' };
      return current.dir === 'asc' ? { key, dir: 'desc' } : null;
    });
    setPage(0);
  };

  const handleRowClick = (event: MouseEvent<HTMLTableRowElement>, row: T) => {
    if (!onRowClick) return;
    const target = event.target as HTMLElement;
    // React events bubble through portals: a click inside a dialog, menu or listbox that a
    // cell renders arrives here although it never touched the row.
    if (!event.currentTarget.contains(target)) return;
    const control = target.closest(ROW_CLICK_IGNORE);
    if (control && control !== event.currentTarget) return;
    // Releasing a text selection inside the row is not a click on the row.
    if (typeof window.getSelection === 'function' && (window.getSelection()?.toString() ?? '') !== '') return;
    onRowClick(row);
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if (!onRowClick || event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onRowClick(row);
  };

  // A little tighter sideways on phones so one more column fits before the table has to scroll.
  const cellPadding = dense ? 'px-2.5 py-1.5 sm:px-3' : 'px-2.5 py-2.5 sm:px-3';
  const usesContainer = columns.some((column) => column.hideBelowWidth !== undefined);
  const columnClass = (column: Column<T>, head = false) =>
    cn(
      (head ? HEAD_ALIGN : ALIGN)[column.align ?? 'start'],
      column.hideBelow && HIDE_BELOW[column.hideBelow],
      column.hideBelowWidth && HIDE_BELOW_WIDTH[column.hideBelowWidth],
      column.className,
    );

  return (
    <div
      className={cn(
        'min-w-0 overflow-hidden',
        // Bare tables end flush with the panel that frames them, so they take its inner corner radius.
        bare ? 'rounded-b-[calc(var(--radius-lg)-1px)]' : 'rounded-lg border border-line bg-surface shadow-card',
        className,
      )}
    >
      {search || toolbar || csv ? (
        <div className="no-print flex flex-wrap items-center gap-2 border-b border-line px-3 py-3 sm:px-4">
          {search ? (
            <SearchInput
              value={query}
              onChange={onSearch}
              placeholder={search.placeholder ?? tr(common.search)}
              aria-label={search.placeholder ?? tr(common.search)}
              className="w-full sm:w-72"
            />
          ) : null}
          {toolbar}
          {csv ? (
            <Button
              size="sm"
              icon={Download}
              className="ms-auto"
              disabled={total === 0}
              onClick={() => downloadCsv(csv.filename, csv.headers, sorted.map(csv.row))}
            >
              {tr(common.exportCsv)}
            </Button>
          ) : null}
        </div>
      ) : null}

      <div
        className={cn('scrollbar-thin relative overflow-x-auto print:static', usesContainer && '@container')}
        style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}
      >
        <table className="w-full border-separate border-spacing-0 text-sm">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort?.key === column.key && Boolean(column.sortValue);
                const SortIcon = !active ? ChevronsUpDown : sort?.dir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={column.sortValue ? (active ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                    className={cn(
                      // A near-opaque veil (no blur, see `glass-cell`): rows scroll under the column headers.
                      'glass-cell sticky top-0 z-[1] border-b border-line px-2.5 py-2.5 whitespace-nowrap text-ink-3 sm:px-3',
                      'micro-label',
                      columnClass(column, true),
                    )}
                  >
                    {column.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(column.key)}
                        className={cn(
                          'group -mx-1 inline-flex items-center gap-1 rounded-sm px-1 py-0.5 [font:inherit] [letter-spacing:inherit] [text-transform:inherit] hover:text-ink',
                          // Keep the label, not the icon, on the edge the values line up with.
                          column.align === 'end' && 'ltr:flex-row-reverse',
                          active && 'text-ink',
                        )}
                      >
                        <span>{column.header}</span>
                        <SortIcon
                          className={cn('size-3.5 shrink-0', active ? 'text-accent-ink' : 'text-ink-3 group-hover:text-ink-2')}
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="[&>tr:last-child>td]:border-b-0">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-6">
                  {searching ? (
                    <EmptyState
                      icon={SearchX}
                      title={tr(common.noResults)}
                      description={tr(m.noMatchHint)}
                      action={
                        <Button size="sm" onClick={() => onSearch('')}>
                          {tr(m.clearSearch)}
                        </Button>
                      }
                    />
                  ) : (
                    (empty ?? <EmptyState title={tr(common.noResults)} />)
                  )}
                </td>
              </tr>
            ) : (
              visible.map((row, index) => (
                <tr
                  key={rowKey(row)}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? (event) => handleRowClick(event, row) : undefined}
                  onKeyDown={onRowClick ? (event) => handleRowKeyDown(event, row) : undefined}
                  className={cn(
                    onRowClick &&
                      'cursor-pointer transition-colors duration-150 hover:bg-accent-soft/40 focus-visible:bg-accent-soft/70 focus-visible:outline-offset-[-2px]',
                    rowClassName?.(row),
                  )}
                >
                  {columns.map((column) => (
                    <td key={column.key} className={cn('border-b border-line align-middle text-ink', cellPadding, columnClass(column))}>
                      {column.cell(row, firstIndex + index)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {hasTotals && total > 0 ? (
            <tfoot>
              <tr>
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(
                      'glass-cell sticky bottom-0 z-[1] border-t border-line-strong font-semibold text-ink',
                      cellPadding,
                      columnClass(column),
                    )}
                  >
                    {typeof column.footer === 'function' ? column.footer(sorted) : column.footer}
                  </td>
                ))}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      {showPagination ? (
        <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2.5 text-[13px] text-ink-3 sm:px-4">
          <p aria-live="polite">
            <span className="num">{`${firstIndex + 1}–${firstIndex + visible.length}`}</span> {tr(m.of)}{' '}
            <span className="num">{total}</span>
          </p>
          <div className="no-print flex items-center gap-1">
            <IconButton
              icon={ChevronLeft}
              flipIcon
              size="sm"
              label={tr(m.previousPage)}
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            />
            <span className="num px-1 text-ink-2" aria-hidden="true">
              {currentPage + 1} / {pageCount}
            </span>
            <IconButton
              icon={ChevronRight}
              flipIcon
              size="sm"
              label={tr(m.nextPage)}
              disabled={currentPage >= pageCount - 1}
              onClick={() => setPage(currentPage + 1)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
