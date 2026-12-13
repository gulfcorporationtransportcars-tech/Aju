/**
 * The statement of profit or loss on screen. The line names stay pinned at the
 * inline start while the columns scroll; every amount opens the group ledger
 * filtered to the postings behind it.
 */
import { useI18n } from '@/core/i18n';
import type { Baisa } from '@/core/types';
import { Money, cn } from '@/core/ui';
import type { Statement, StatementColumn, StatementRow } from '../lib/statement';
import { rowChange } from '../lib/statement';
import { fm } from '../messages';
import { AmountLink } from './AmountLink';
import { Delta } from './Delta';
import { commaJoin } from '@/group/shared/format';
import { SectorChip } from '@/group/shared/SectorChip';

export interface StatementTableProps {
  statement: Statement;
  caption: string;
  /** False when the comparison period holds no postings: its columns then show dashes. */
  hasComparison: boolean;
  /** Ledger explorer link for the amount of `row` in `column`. */
  hrefFor: (row: StatementRow, column: StatementColumn) => string;
}

const NUMERIC = 'tabular whitespace-nowrap ltr:text-end rtl:text-start';
const CELL = 'px-3 py-2 align-middle';

/** Row surfaces are opaque so the pinned first column can cover what scrolls under it. */
const ROW_SURFACE: Record<StatementRow['type'], string> = {
  section: 'bg-canvas',
  category: 'bg-surface',
  total: 'bg-surface',
  profit: 'bg-sunken',
  margin: 'bg-surface',
};

const dash = <span className="text-ink-3">—</span>;

export function StatementTable({ statement, caption, hasComparison, hrefFor }: StatementTableProps) {
  const { tr, lang, pct } = useI18n();
  const { layout, rows } = statement;
  const compared = Boolean(layout.previous);
  const span = layout.columns.length + 1 + (compared ? 3 : 0);

  const figure = (row: StatementRow, value: number | null, column: StatementColumn, emphasised: boolean) => {
    if (value === null) return dash;
    if (row.type === 'margin') return <span className="num">{pct(value)}</span>;
    if (row.type === 'category' && value === 0) return dash;
    const strong = emphasised || row.type !== 'category';
    return <AmountLink value={value as Baisa} to={hrefFor(row, column)} strong={strong} label={commaJoin(lang, tr(row.label), tr(column.label))} />;
  };

  return (
    // `relative` makes the scroller the containing block of the visually hidden texts inside the
    // cells; otherwise those that sit past its edge would widen the page itself.
    <div className="scrollbar-thin relative overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky start-0 z-[2] min-w-40 border-e border-b border-line bg-canvas px-3 py-2 text-start text-xs font-semibold text-ink-2 sm:min-w-56"
            >
              {tr(fm.line)}
            </th>
            {layout.columns.map((column) => (
              <th
                key={column.id}
                scope="col"
                className={cn(
                  'border-b border-line bg-canvas px-3 py-2 text-xs font-semibold text-ink-2',
                  NUMERIC,
                  // A sector name may take two lines so its column stays as narrow as its figures.
                  column.sector && !layout.sector && 'w-36 min-w-32 whitespace-normal',
                )}
              >
                {column.sector && !layout.sector ? (
                  <SectorChip sector={column.sector} size="sm" className="text-start font-semibold [&_span]:text-xs" />
                ) : (
                  tr(column.label)
                )}
              </th>
            ))}
            <th scope="col" className={cn('border-s border-b border-line bg-canvas px-3 py-2 text-xs font-semibold text-ink', NUMERIC)}>
              {tr(layout.total.label)}
            </th>
            {compared ? (
              <>
                <th scope="col" className={cn('border-s border-b border-line bg-canvas px-3 py-2 text-xs font-semibold text-ink-2', NUMERIC)}>
                  {tr(fm.previousYear)}
                </th>
                <th scope="col" className={cn('border-b border-line bg-canvas px-3 py-2 text-xs font-semibold text-ink-2', NUMERIC)}>
                  {tr(fm.change)}
                </th>
                <th scope="col" className={cn('border-b border-line bg-canvas px-3 py-2 text-xs font-semibold text-ink-2', NUMERIC)}>
                  {tr(fm.changePct)}
                </th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const surface = ROW_SURFACE[row.type];
            const border = row.type === 'total' || row.type === 'profit' ? 'border-t border-line-strong' : 'border-t border-line';
            const weight = row.type === 'total' || row.type === 'profit' ? 'font-semibold text-ink' : row.type === 'margin' ? 'text-[13px] text-ink-2' : 'text-ink';
            if (row.type === 'section') {
              return (
                <tr key={row.id}>
                  <th
                    scope="row"
                    className={cn('sticky start-0 z-[1] border-t border-line-strong px-3 pt-3 pb-1.5 text-start text-[13px] font-semibold text-ink', surface)}
                  >
                    {tr(row.label)}
                  </th>
                  <td colSpan={span} className={cn('border-t border-line-strong', surface)} />
                </tr>
              );
            }
            const change = rowChange(row);
            return (
              <tr key={row.id} data-row={row.id} className={weight}>
                <th
                  scope="row"
                  className={cn(
                    'sticky start-0 z-[1] border-e border-line text-start font-[inherit]',
                    CELL,
                    border,
                    surface,
                    row.type === 'category' && 'ps-6 font-normal',
                    row.type === 'margin' && 'ps-6 font-normal',
                    row.id === 'net' && 'text-[15px]',
                  )}
                >
                  {tr(row.label)}
                </th>
                {layout.columns.map((column, index) => (
                  <td key={column.id} data-col={column.id} className={cn(CELL, NUMERIC, border, surface)}>
                    {figure(row, row.values[index] ?? null, column, false)}
                  </td>
                ))}
                <td data-col="total" className={cn('border-s', CELL, NUMERIC, border, surface, row.id === 'net' && 'text-[15px]')}>
                  {figure(row, row.total, layout.total, true)}
                </td>
                {compared && layout.previous ? (
                  <>
                    <td data-col="previous" className={cn('border-s', CELL, NUMERIC, border, surface)}>
                      {hasComparison ? figure(row, row.previous, layout.previous, false) : dash}
                    </td>
                    <td className={cn(CELL, NUMERIC, border, surface)}>
                      {!hasComparison || change.amount === null ? (
                        dash
                      ) : row.type === 'margin' ? (
                        <Delta value={change.amount} unit="pts" goodWhen={row.goodWhen} />
                      ) : (
                        <Money value={change.amount} plain tone="none" />
                      )}
                    </td>
                    <td className={cn(CELL, NUMERIC, border, surface)}>
                      {!hasComparison || row.type === 'margin' ? dash : <Delta value={change.pct} goodWhen={row.goodWhen} />}
                    </td>
                  </>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
