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
 * Pin every series to the colour of its position. A chart already keeps the
 * survivors' colours when one of its series is filtered out, so reach for
 * this only when SEVERAL charts must agree on an entity's colour — pin once
 * on the full list, then filter:
 *
 * ```ts
 * const all = pinSeriesColors(series);           // once, on the full list
 * const visible = all.filter((s) => !hidden.has(s.id));
 * ```
 */
export function pinSeriesColors<T extends ChartSeries>(series: readonly T[]): (T & { color: ChartColor })[] {
  return series.map((s, index) => ({ ...s, color: resolveChartColor(s.color, index) }));
}

/**
 * Which of the two textures (45° or its 135° mirror) a fill takes where colour
 * cannot be trusted. It follows the colour slot, so — like the colour — it
 * stays with the series when another one is filtered out.
 */
export function chartHatch(color: ChartColor, index: number): 0 | 1 {
  const turn = typeof color === 'number' ? color - 1 : index;
  return turn % 2 === 0 ? 0 : 1;
}

/* ------------------------------ colour memory ----------------------------- */

/** Anything that takes a colour by identity: a series, or a part of a ShareBar. */
export interface ColorKeyed {
  id: string;
  color?: ChartColor;
}

/**
 * Remembers which colour each series wears, so colour follows the ENTITY and
 * never its rank: when a filter removes a series the survivors keep their
 * colours, and a series that comes back gets its old colour back.
 */
export interface SeriesColorMemory {
  /** The colour of every series in `series`, in order. Safe to call on every render. */
  resolve: (series: readonly ColorKeyed[]) => ChartColor[];
}

const REMEMBERED_LIMIT = 64;

/**
 * Create a colour memory (every chart keeps one; a ChartCard shares its own
 * with the chart and the legend inside it).
 *
 * - A list seen for the first time is coloured by position — slot 1, 2, 3 … —
 *   exactly like `chartColorVar(series.color, index)`.
 * - A series already on the chart keeps its colour whatever its new position.
 * - A newcomer takes the colour it last wore if that is free, otherwise the
 *   slot of its position, otherwise the lowest free slot; with all eight on
 *   the chart it takes the neutral "Other" grey. Slots are never cycled.
 * - An explicit `color` always wins and is never remembered.
 */
export function createSeriesColorMemory(): SeriesColorMemory {
  let current = new Map<string, ChartColor>();
  const remembered = new Map<string, ChartColor>();

  return {
    resolve(series) {
      // A fully pinned list has nothing to remember — and must not make the memory forget what it holds
      // (a chart hands its own legend such a list).
      if (series.every((s) => s.color !== undefined)) return series.map((s) => s.color!);
      const next = new Map<string, ChartColor>();
      const taken = new Set<ChartColor>();
      const explicit = new Set<ChartColor>();
      for (const s of series) {
        if (s.color !== undefined) {
          explicit.add(s.color);
          continue;
        }
        const held = current.get(s.id);
        if (held !== undefined && !next.has(s.id)) {
          next.set(s.id, held);
          taken.add(held);
        }
      }
      const isFree = (color: ChartColor) => color !== 'neutral' && !taken.has(color);
      series.forEach((s, index) => {
        if (s.color !== undefined || next.has(s.id)) return;
        const worn = remembered.get(s.id);
        const positional = resolveChartColor(undefined, index);
        let color: ChartColor = 'neutral';
        if (worn !== undefined && isFree(worn)) color = worn;
        else if (isFree(positional)) color = positional;
        else {
          for (let slot = 1; slot <= CHART_SLOT_COUNT; slot += 1) {
            if (isFree(slot as ChartColor) && !explicit.has(slot as ChartColor)) {
              color = slot as ChartColor;
              break;
            }
          }
        }
        next.set(s.id, color);
        taken.add(color);
      });
      for (const [id, color] of current) {
        if (next.has(id)) continue;
        remembered.delete(id);
        remembered.set(id, color);
      }
      for (const id of next.keys()) remembered.delete(id);
      while (remembered.size > REMEMBERED_LIMIT) remembered.delete(remembered.keys().next().value as string);
      current = next;
      return series.map((s) => s.color ?? next.get(s.id) ?? 'neutral');
    },
  };
}
