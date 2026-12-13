/**
 * Chart card — the flat surface every chart sits on: title, optional
 * subtitle and actions, the legend, the chart, and a "View as table" toggle
 * that swaps the chart for an accessible data table (its WCAG twin).
 */
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChartColumn, Table2 } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { ChartLegend } from './ChartLegend';
import { cn } from './cn';
import { createSeriesColorMemory, type SeriesColorMemory } from './colors';
import { chartMessages } from './messages';
import { ChartCardContext, type ChartCardContextValue } from './parts';
import { formatValue } from './scale';
import type { ChartTable } from './table';
import type { ChartSeries, LegendMark } from './types';

export interface ChartCardProps {
  title: string;
  subtitle?: string;
  /**
   * Controls shown beside the title: export, print, a link to the full report.
   * Not filters — a period or dimension filter belongs in ONE row above all the
   * charts it scopes, so every chart on the page answers for the same slice.
   */
  actions?: ReactNode;
  children: ReactNode;
  /**
   * Series to list above the chart (the chart inside then skips its own legend).
   * Pass the same list the chart gets; the two share one colour memory, so they
   * agree — and keep agreeing when a series is filtered out.
   */
  legend?: readonly ChartSeries[];
  /** The chart's data as a table; adds the "View as table" toggle. */
  table?: ChartTable;
  className?: string;
  /** A note under the chart (source, period, caveat). */
  footer?: ReactNode;
}

export function ChartCard({ title, subtitle, actions, children, legend, table, className, footer }: ChartCardProps) {
  const { tr } = useI18n();
  const titleId = useId();
  const [showTable, setShowTable] = useState(false);
  const [legendMark, setLegendMark] = useState<LegendMark>('box');
  const hasLegend = Boolean(legend?.length);
  const register = useCallback((mark: LegendMark) => setLegendMark(mark), []);
  // The card outlives its chart (the table view unmounts it), so the colour memory lives here.
  const colors = useRef<SeriesColorMemory | null>(null);
  if (colors.current === null) colors.current = createSeriesColorMemory();
  const memory = colors.current;
  const context = useMemo<ChartCardContextValue>(() => ({ hasLegend, setLegendMark: register, colors: memory }), [hasLegend, register, memory]);
  const asTable = showTable && table !== undefined;
  const ToggleIcon = asTable ? ChartColumn : Table2;

  return (
    <section aria-labelledby={titleId} className={cn('min-w-0 rounded-lg border border-line bg-surface p-4', className)} data-chart-card="">
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-40">
          <h3 id={titleId} className="text-sm font-semibold text-ink">
            {title}
          </h3>
          {subtitle ? <p className="mt-0.5 text-xs text-ink-2">{subtitle}</p> : null}
        </div>
        {actions || table ? (
          <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
            {actions}
            {table ? (
              <button
                type="button"
                onClick={() => setShowTable((value) => !value)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:bg-sunken hover:text-ink"
              >
                <ToggleIcon aria-hidden="true" size={14} />
                {tr(asTable ? chartMessages.viewChart : chartMessages.viewTable)}
              </button>
            ) : null}
          </div>
        ) : null}
      </header>
      <ChartCardContext.Provider value={context}>
        {hasLegend && !asTable ? <ChartLegend series={legend!} mark={legendMark} className="mt-3" /> : null}
        <div className="mt-3">
          {asTable ? (
            <div role="region" aria-labelledby={titleId} tabIndex={0} className="scrollbar-thin max-h-80 overflow-auto rounded-md border border-line">
              <table className="w-full border-collapse text-sm">
                <caption className="sr-only">{title}</caption>
                <thead className="sticky top-0 bg-sunken text-xs text-ink-2">
                  <tr>
                    {table.headers.map((header, index) => (
                      <th key={index} scope="col" className={cn('px-3 py-2 font-medium whitespace-nowrap', index === 0 ? 'text-start' : 'text-end')}>
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, r) => (
                    <tr key={r} className="border-t border-line">
                      {row.map((cell, index) =>
                        index === 0 ? (
                          <th key={index} scope="row" className="px-3 py-1.5 text-start font-normal text-ink">
                            {typeof cell === 'number' ? formatValue(cell) : cell}
                          </th>
                        ) : (
                          <td key={index} className="px-3 py-1.5 text-end text-ink">
                            <FigureCell text={typeof cell === 'number' ? formatValue(cell) : cell} />
                          </td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            children
          )}
        </div>
      </ChartCardContext.Provider>
      {footer ? <div className="mt-3 border-t border-line pt-3 text-xs text-ink-2">{footer}</div> : null}
    </section>
  );
}

/** A number, a percentage or an amount in rials ("1,234.500 ر.ع.", "OMR 12.000", "-3.5%"). */
const FIGURE = /^(?:OMR\s*)?[-−+]?[\d.,\s%]+(?:\s*ر\.ع\.)?$/;

/**
 * A value cell of a chart's table. Figures read left to right in both languages, exactly as `<Money>`
 * writes them (currency label after the amount in Arabic too); other text keeps its own direction.
 */
export function FigureCell({ text }: { text: ReactNode }) {
  const plain = typeof text === 'string' ? text.replace(/[\u200e\u200f\u061c]/g, '').trim() : null;
  if (plain !== null && FIGURE.test(plain)) return <span className="num tabular whitespace-nowrap">{text}</span>;
  return (
    <span dir="auto" className="tabular whitespace-nowrap">
      {text}
    </span>
  );
}
