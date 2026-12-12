/** Building blocks shared by the SVG charts: bidi-safe text, the empty state, axis label placement. */
import { createContext, useContext, useEffect } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '@/core/i18n';
import { cn } from './cn';
import { chartMessages } from './messages';
import { labelStride } from './scale';
import { fitText, maxTextWidth, textDirection, type TextStyle } from './text';
import type { LegendMark } from './types';

/* ------------------------------ card context ----------------------------- */

export interface ChartCardContextValue {
  /** The enclosing ChartCard already shows a legend — charts inside skip their own. */
  hasLegend: boolean;
  /** Charts tell the card which swatch mirrors their marks (box for bars / areas, line for lines). */
  setLegendMark: (mark: LegendMark) => void;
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

/**
 * Lay category labels along a horizontal axis: thin them out when bands are
 * narrower than the labels, shorten what still does not fit with an ellipsis,
 * and keep the outermost labels inside `[min, max]`.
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
  const natural = Math.min(maxTextWidth(labels, style), COMFORTABLE_LABEL);
  const stride = labelStride(count, step, natural);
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
