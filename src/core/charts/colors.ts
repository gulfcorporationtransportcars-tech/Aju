/**
 * Colour assignment. Series colours are CSS custom properties (see charts.css)
 * so light / dark and the department accent swap without re-rendering.
 */
import type { ChartColor, ChartSeries } from './types';

/** The categorical palette has exactly eight validated slots. */
export const CHART_SLOT_COUNT = 8;

const NAMED: Record<Exclude<ChartColor, number>, string> = {
  accent: 'var(--accent)',
  good: 'var(--chart-good)',
  warn: 'var(--chart-warn)',
  bad: 'var(--chart-bad)',
  neutral: 'var(--chart-neutral)',
};

const ON_NAMED: Record<Exclude<ChartColor, number>, string> = {
  accent: 'var(--accent-fg)',
  good: 'var(--chart-on-good)',
  warn: 'var(--chart-on-warn)',
  bad: 'var(--chart-on-bad)',
  neutral: 'var(--chart-on-neutral)',
};

/**
 * The colour a series resolves to: its explicit `color`, otherwise the
 * categorical slot of its position (index 0 → slot 1). Slots are never
 * cycled — a 9th series takes the neutral "Other" grey instead of a
 * repeated hue.
 */
export function resolveChartColor(color: ChartColor | undefined, index: number): ChartColor {
  if (color !== undefined) return color;
  const slot = Math.floor(index) + 1;
  return slot >= 1 && slot <= CHART_SLOT_COUNT ? (slot as ChartColor) : 'neutral';
}

/** CSS `var()` string for a series colour — use as an SVG `fill` / `stroke` or a `background`. */
export function chartColorVar(color: ChartColor | undefined, index: number): string {
  const resolved = resolveChartColor(color, index);
  return typeof resolved === 'number' ? `var(--chart-${resolved})` : NAMED[resolved];
}

/** CSS `var()` string for text printed INSIDE a fill of that colour (white or near-black). */
export function chartOnColorVar(color: ChartColor | undefined, index: number): string {
  const resolved = resolveChartColor(color, index);
  return typeof resolved === 'number' ? `var(--chart-on-${resolved})` : ON_NAMED[resolved];
}

/**
 * Pin every series to its colour BEFORE filtering, so hiding a series never
 * repaints the survivors:
 *
 * ```ts
 * const all = pinSeriesColors(series);           // once, on the full list
 * const visible = all.filter((s) => !hidden.has(s.id));
 * ```
 */
export function pinSeriesColors<T extends ChartSeries>(series: readonly T[]): (T & { color: ChartColor })[] {
  return series.map((s, index) => ({ ...s, color: resolveChartColor(s.color, index) }));
}
