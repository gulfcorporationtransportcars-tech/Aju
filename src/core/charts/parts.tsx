/** Building blocks shared by the SVG charts: bidi-safe text, the empty state, axis label placement. */
import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '@/core/i18n';
import { cn } from './cn';
import { createSeriesColorMemory, type ColorKeyed, type SeriesColorMemory } from './colors';
import { chartMessages } from './messages';
import { labelStride } from './scale';
import { fitText, maxTextWidth, textDirection, type TextStyle } from './text';
import type { ChartColor, LegendMark } from './types';

/* ------------------------------ card context ----------------------------- */

export interface ChartCardContextValue {
  /** The enclosing ChartCard already shows a legend — charts inside skip their own. */
  hasLegend: boolean;
  /** Charts tell the card which swatch mirrors their marks (box for bars / areas, line for lines). */
  setLegendMark: (mark: LegendMark) => void;
  /** One colour memory for the card, so its legend and its chart always agree — also across the table view. */
  colors: SeriesColorMemory;
}

export const ChartCardContext = createContext<ChartCardContextValue | null>(null);

/** Report the chart's mark to an enclosing ChartCard and learn whether it owns the legend. */
export function useCardLegend(mark: LegendMark): boolean {
  const card = useContext(ChartCardContext);
  const setLegendMark = card?.setLegendMark;
  useEffect(() => {
    setLegendMark?.(mark);
  }, [setLegendMark, mark]);
  return card?.hasLegend ?? false;
}

/**
 * The colour of every series (or ShareBar part), in order. Colour follows the
 * entity: a series keeps its colour when another one is filtered out. Inside a
 * ChartCard the memory is the card's, so chart and legend never disagree.
 */
export function useSeriesColors(series: readonly ColorKeyed[]): ChartColor[] {
  const card = useContext(ChartCardContext);
  const own = useRef<SeriesColorMemory | null>(null);
  if (own.current === null) own.current = createSeriesColorMemory();
  const memory = card?.colors ?? own.current;
  // Resolving is idempotent for an unchanged list, so re-running it on a re-render is safe.
  return useMemo(() => memory.resolve(series), [memory, series]);
}

/**
 * Keeps the browser from showing a chart's <title> as its own native tooltip
 * on top of the kit's. Browsers take the tooltip from the nearest <title>
 * around the pointer; an empty one on the group that holds every mark ends
 * that search, while the chart's real <title> / <desc> stay on the <svg> for
 * assistive technology. The backdrop makes sure the pointer is always over
 * the group, never over bare <svg>.
 */
export function PlotLayer({ width, height, children }: { width: number; height: number; children: ReactNode }) {
  return (
    <g data-chart-plot="">
      <title />
      <rect width={width} height={height} fill="none" pointerEvents="all" />
      {children}
    </g>
  );
}

/* --------------------------------- text ---------------------------------- */

export type Align = 'left' | 'center' | 'right';

/**
 * SVG text with PHYSICAL alignment. `text-anchor` is relative to the text's
 * own direction, so the anchor is derived from the label's content: Arabic
 * names shape right-to-left, numbers and codes stay left-to-right, and either
 * can be pinned to a left or right edge.
 */
export function SvgText({
  x,
  y,
  align = 'center',
  middle = false,
  className,
  children,
}: {
  x: number;
  y: number;
  align?: Align;
  /** Centre the text vertically on `y` instead of sitting on it. */
  middle?: boolean;
  className?: string;
  children: string;
}) {
  const direction = textDirection(children);
  const anchor = align === 'center' ? 'middle' : (align === 'left') === (direction === 'ltr') ? 'start' : 'end';
  return (
    <text x={x} y={y} dy={middle ? '0.35em' : undefined} textAnchor={anchor} direction={direction} className={className}>
      {children}
    </text>
  );
}

/* ------------------------------ empty state ------------------------------ */

/** Quiet placeholder that keeps the chart's height when there is nothing to plot. */
export function EmptyPlot({ height, ariaLabel, className }: { height: number; ariaLabel: string; className?: string }) {
  const { tr } = useI18n();
  const message = tr(chartMessages.noData);
  return (
    <div
      role="img"
      aria-label={`${ariaLabel}: ${message}`}
      data-chart-empty=""
      className={cn('flex w-full items-center justify-center border-b border-line px-4 text-center text-sm text-ink-3', className)}
      style={{ height }}
    >
      {message}
    </div>
  );
}

/** Visually hidden live region that speaks the active mark during keyboard traversal. */
export function LiveRegion({ children }: { children: ReactNode }) {
  return (
    <span className="sr-only" aria-live="polite" aria-atomic="true">
      {children}
    </span>
  );
}

/* ----------------------------- category labels --------------------------- */

export interface PlacedLabel {
  index: number;
  text: string;
  /** Anchor position along the axis. */
  position: number;
  align: Align;
}

/** Labels narrower than this are never thinned out in favour of truncation. */
const COMFORTABLE_LABEL = 64;
/** A truncated name needs at least this much room to still say something. */
const READABLE_SLOT = 40;

/**
 * Lay category labels along a horizontal axis and keep the outermost ones
 * inside `[min, max]`.
 *
 * Short labels (dates, months) that are wider than their band are thinned
 * out — every n-th one is shown, whole. Long names would be cut even after
 * thinning, and a bar without a name cannot be identified at all, so they
 * keep one label per band, shortened with an ellipsis, for as long as each
 * band still has room for a readable stub; only then are they thinned too.
 */
export function placeCategoryLabels(
  labels: readonly string[],
  center: (index: number) => number,
  step: number,
  bounds: { min: number; max: number },
  style?: TextStyle,
): PlacedLabel[] {
  const count = labels.length;
  if (count === 0) return [];
  const widest = maxTextWidth(labels, style);
  const thinned = labelStride(count, step, Math.min(widest, COMFORTABLE_LABEL));
  const stride = thinned > 1 && widest > thinned * step - 8 && step - 8 >= READABLE_SLOT ? 1 : thinned;
  const slot = Math.min(Math.max(16, stride * step - 8), bounds.max - bounds.min);
  const placed: (PlacedLabel & { from: number; to: number })[] = [];
  for (let index = 0; index < count; index += stride) {
    const fitted = fitText(labels[index]!, slot, style);
    if (!fitted.text) continue;
    const half = fitted.width / 2;
    const c = center(index);
    let position = c;
    let align: Align = 'center';
    let from = c - half;
    if (from < bounds.min) {
      position = bounds.min;
      align = 'left';
      from = bounds.min;
    } else if (c + half > bounds.max) {
      position = bounds.max;
      align = 'right';
      from = bounds.max - fitted.width;
    }
    const to = from + fitted.width;
    const collides = placed.some((other) => from < other.to + 4 && to > other.from - 4);
    if (!collides) placed.push({ index, text: fitted.text, position, align, from, to });
  }
  return placed.map(({ index, text, position, align }) => ({ index, text, position, align }));
}
