/**
 * Pure layout maths shared by every chart: value domains with round ticks,
 * band / point positions (mirrored for RTL), bar thickness and label thinning.
 */
import { scaleLinear } from 'd3-scale';
import { formatNumber } from '@/core/date';
import { BAISA_PER_OMR } from '@/core/money';
import type { ValueFormat } from './types';

export interface ValueScale {
  /** Rounded `[min, max]` the axis spans. */
  domain: [number, number];
  /** Round tick values inside the domain, ascending. */
  ticks: number[];
}

export interface ValueScaleOptions {
  /** Approximate number of ticks (d3 picks 1 / 2 / 5 × 10ⁿ steps). Default 5. */
  tickCount?: number;
  /** Anchor the axis at zero (bars must; lines default to it). Default true. */
  includeZero?: boolean;
  /** Start the axis at this value instead of zero (it still widens to include lower data). */
  min?: number;
}

/**
 * Domain and ticks for a value axis. Bars are anchored to a zero baseline, so
 * zero is part of the domain unless `includeZero` is off or `min` is given;
 * negative data extends the domain below zero.
 */
export function valueScale(values: Iterable<number>, options: ValueScaleOptions = {}): ValueScale {
  const { tickCount = 5, includeZero = true, min } = options;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (lo === Infinity) {
    lo = 0;
    hi = 0;
  }
  if (min !== undefined && Number.isFinite(min)) {
    lo = Math.min(lo, min);
    hi = Math.max(hi, min);
  } else if (includeZero) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  if (lo === hi) {
    // Nothing to scale: all-zero data keeps a quiet 0 baseline, a lone value gets air around it.
    if (lo === 0) return { domain: [0, 1], ticks: [0] };
    const pad = Math.abs(lo) * 0.1;
    lo -= pad;
    hi += pad;
  }
  const count = Math.max(2, Math.round(tickCount));
  const scale = scaleLinear().domain([lo, hi]).nice(count);
  const [d0, d1] = scale.domain() as [number, number];
  return { domain: [d0, d1], ticks: scale.ticks(count) };
}

/** Map a value to a pixel position along `[from, to]` (pass them swapped to invert or mirror). */
export function scaleValue(value: number, domain: readonly [number, number], from: number, to: number): number {
  const span = domain[1] - domain[0];
  if (span === 0) return from;
  return from + ((value - domain[0]) / span) * (to - from);
}

/** Centre of band `index` when `count` equal bands share `[start, start + size]`. `reverse` mirrors for RTL. */
export function bandCenter(index: number, count: number, start: number, size: number, reverse = false): number {
  if (count <= 0) return start + size / 2;
  const offset = (size / count) * (index + 0.5);
  return reverse ? start + size - offset : start + offset;
}

/** Band index under a pixel position (inverse of `bandCenter`), clamped to the valid range. */
export function bandIndexAt(position: number, count: number, start: number, size: number, reverse = false): number {
  if (count <= 0 || size <= 0) return 0;
  const offset = reverse ? start + size - position : position - start;
  return Math.min(count - 1, Math.max(0, Math.floor((offset / size) * count)));
}

/**
 * Position of point `index` on a line chart: points run edge to edge with a
 * small inset so end markers are not clipped. `reverse` mirrors for RTL.
 */
export function pointPosition(index: number, count: number, start: number, size: number, reverse = false, inset = 8): number {
  if (count <= 1) return start + size / 2;
  const pad = Math.min(inset, size / 4);
  const offset = pad + ((size - pad * 2) * index) / (count - 1);
  return reverse ? start + size - offset : start + offset;
}

/** Index of the point nearest to a pixel position (inverse of `pointPosition`). */
export function nearestPointIndex(position: number, count: number, start: number, size: number, reverse = false, inset = 8): number {
  if (count <= 1) return 0;
  const pad = Math.min(inset, size / 4);
  const offset = reverse ? start + size - position : position - start;
  const index = Math.round(((offset - pad) / (size - pad * 2)) * (count - 1));
  return Math.min(count - 1, Math.max(0, index));
}

export const BAR_MAX_THICKNESS = 24;
export const SURFACE_GAP = 2;

/**
 * Thickness of each bar and the gap between side-by-side bars for a band of
 * `step` pixels holding `perBand` bars. Bars never fill the band (the rest is
 * air) and never exceed 24px; crowded bands tighten the gap rather than vanish.
 */
export function barGeometry(step: number, perBand = 1): { thickness: number; gap: number } {
  const bars = Math.max(1, perBand);
  const available = step >= 14 ? step * (bars === 1 ? 0.56 : 0.72) : step - SURFACE_GAP;
  let gap = SURFACE_GAP;
  let thickness = (available - gap * (bars - 1)) / bars;
  if (thickness < 3) {
    gap = thickness >= 1.5 || bars === 1 ? 1 : 0;
    thickness = (Math.max(available, bars) - gap * (bars - 1)) / bars;
  }
  return { thickness: Math.min(BAR_MAX_THICKNESS, Math.max(1, Math.floor(thickness))), gap };
}

/** Show every n-th axis label so neighbours never touch. */
export function labelStride(count: number, step: number, labelWidth: number, gap = 8): number {
  if (count <= 1 || step <= 0) return 1;
  return Math.max(1, Math.ceil((labelWidth + gap) / step));
}

/** Decimals needed to tell apart values that are `step` apart (0 for whole steps, capped at 8). */
export function decimalsForStep(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  // 0.25 → 2, 0.5 → 1, 0.0005 → 4; the epsilon absorbs binary noise such as 0.30000000000000004
  for (let decimals = 0; decimals <= 8; decimals += 1) {
    const scaled = step * 10 ** decimals;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6 * Math.max(1, scaled)) return decimals;
  }
  return 8;
}

/**
 * Default value text: grouped thousands, up to two decimals. A value below 1
 * keeps two significant digits instead (0.0004, not "0"), so a small ratio is
 * never shown as nothing.
 */
export const formatValue: ValueFormat = (value) => {
  const abs = Math.abs(value);
  const maxDecimals = abs > 0 && abs < 1 ? Math.min(8, Math.max(2, Math.ceil(-Math.log10(abs)) + 1)) : 2;
  return formatNumber(value, { decimals: 0, maxDecimals });
};

/** `12500` → `"12.5K"`, `1250000` → `"1.25M"`. */
export const formatCompact: ValueFormat = (value) => {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${formatNumber(value / 1_000_000_000, { decimals: 0, maxDecimals: 2 })}B`;
  if (abs >= 1_000_000) return `${formatNumber(value / 1_000_000, { decimals: 0, maxDecimals: 2 })}M`;
  if (abs >= 1_000) return `${formatNumber(value / 1_000, { decimals: 0, maxDecimals: 1 })}K`;
  return formatValue(value);
};

/**
 * A formatter that can also be told how far its axis reaches, so every tick on
 * one axis shares a style (0 / 5K / 10K, never 5,000 beside 10K), and how far
 * apart its ticks are, so neighbours never round to the same text. It is still
 * a plain `(value) => string`, so it works anywhere a `ValueFormat` does.
 */
export interface AxisAwareFormat extends ValueFormat {
  forAxis: (reach: number, step?: number) => ValueFormat;
}

/**
 * Build an axis-aware formatter from `style(value, reach, step)`; without an
 * axis the value is its own reach and `step` is undefined.
 */
export function axisAware(style: (value: number, reach: number, step?: number) => string): AxisAwareFormat {
  return Object.assign((value: number) => style(value, Math.abs(value)), {
    forAxis: (reach: number, step?: number) => (value: number) => style(value, reach, step),
  });
}

/** Default axis text: in full below 10,000 and compact on an axis that reaches it. */
export const formatAxis: AxisAwareFormat = axisAware((value, reach, step) => {
  if (reach >= 10_000) return formatCompact(value);
  if (step === undefined) return formatValue(value);
  return formatNumber(value, { decimals: 0, maxDecimals: Math.max(2, decimalsForStep(step)) });
});

/**
 * Axis text for money held in baisa, shown in rials: `0`, `2,500`, `12.5K`,
 * `1.25M`. Pass as `valueFormat`; keep `formatOMR` / `money` for tooltips.
 */
export const formatAxisOMR: AxisAwareFormat = axisAware((baisa, reach) => {
  const rials = baisa / BAISA_PER_OMR;
  return reach / BAISA_PER_OMR >= 10_000 ? formatCompact(rials) : formatNumber(rials, { decimals: 0, maxDecimals: 3 });
});

/**
 * The tick formatter for an axis spanning `domain`: the caller's (told the
 * reach and tick step when it can use them) or the default.
 */
export function tickFormatFor(format: ValueFormat | undefined, domain: readonly [number, number], ticks?: readonly number[]): ValueFormat {
  const reach = Math.max(Math.abs(domain[0]), Math.abs(domain[1]));
  const step = ticks && ticks.length >= 2 ? Math.abs(ticks[1]! - ticks[0]!) : undefined;
  const chosen: ValueFormat = format ?? formatAxis;
  const forAxis = (chosen as Partial<AxisAwareFormat>).forAxis;
  return typeof forAxis === 'function' ? forAxis(reach, step) : chosen;
}

/**
 * Drop ticks until neighbours are at least `minGap` pixels apart, so tick
 * labels never touch on a short or narrow axis. Zero survives when it is a
 * tick (bars are read from it); `position` maps a tick to its pixel.
 */
export function thinTicks(ticks: readonly number[], position: (tick: number) => number, minGap: number): number[] {
  if (ticks.length <= 2) {
    if (ticks.length === 2 && Math.abs(position(ticks[1]!) - position(ticks[0]!)) < minGap) return [ticks.includes(0) ? 0 : ticks[0]!];
    return [...ticks];
  }
  const spacing = Math.abs(position(ticks[1]!) - position(ticks[0]!));
  if (spacing >= minGap) return [...ticks];
  const stride = spacing > 0 ? Math.ceil(minGap / spacing) : ticks.length;
  const zero = ticks.indexOf(0);
  const offset = zero >= 0 ? zero % stride : 0;
  const kept = ticks.filter((_, index) => index % stride === offset);
  return kept.length ? kept : [ticks[zero >= 0 ? zero : 0]!];
}

/** Pixel-snap a 1px rule so it stays crisp at any device pixel ratio. */
export const crisp = (position: number): number => Math.round(position) + 0.5;

/**
 * SVG path of a bar: a rectangle whose DATA end is rounded and whose baseline
 * end is square. `end` names the side the data end faces.
 */
export function barPath(x: number, y: number, width: number, height: number, end: 'top' | 'bottom' | 'left' | 'right' | 'none', radius = 4): string {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const along = end === 'top' || end === 'bottom' ? h : w;
  const across = end === 'top' || end === 'bottom' ? w : h;
  const r = end === 'none' ? 0 : Math.max(0, Math.min(radius, across / 2, along));
  const x1 = x + w;
  const y1 = y + h;
  if (r === 0) return `M${x},${y}H${x1}V${y1}H${x}Z`;
  switch (end) {
    case 'top':
      return `M${x},${y1}V${y + r}Q${x},${y} ${x + r},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${y1}Z`;
    case 'bottom':
      return `M${x},${y}H${x1}V${y1 - r}Q${x1},${y1} ${x1 - r},${y1}H${x + r}Q${x},${y1} ${x},${y1 - r}Z`;
    case 'right':
      return `M${x},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${y1 - r}Q${x1},${y1} ${x1 - r},${y1}H${x}Z`;
    default:
      return `M${x1},${y}V${y1}H${x + r}Q${x},${y1} ${x},${y1 - r}V${y + r}Q${x},${y} ${x + r},${y}Z`;
  }
}
