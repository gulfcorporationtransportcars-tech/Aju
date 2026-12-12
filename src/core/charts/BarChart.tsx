/**
 * Bar chart — grouped or stacked, vertical or horizontal.
 *
 * Thin bars (≤ 24px) grow from one zero baseline with a 4px rounded data end;
 * a 2px surface gap separates touching bars and stacked segments. The value
 * axis is always anchored at zero; negative values extend below it. In RTL
 * the category axis runs right-to-left, the value axis sits on the right and
 * horizontal bars grow leftwards.
 */
import { useMemo } from 'react';
import type { PointerEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { ChartLegend } from './ChartLegend';
import { ChartTooltip, type TooltipContent } from './Tooltip';
import { cn } from './cn';
import { chartColorVar } from './colors';
import { linearNavigation, useActiveMark, useChartWidth } from './hooks';
import { chartMessages } from './messages';
import { EmptyPlot, LiveRegion, SvgText, placeCategoryLabels, useCardLegend, type Align, type PlacedLabel } from './parts';
import {
  SURFACE_GAP,
  axisFormatFor,
  bandCenter,
  bandIndexAt,
  barGeometry,
  barPath,
  crisp,
  formatValue,
  scaleValue,
  valueScale,
} from './scale';
import { fitText, maxTextWidth, useFontEpoch, type TextStyle } from './text';
import type { ChartDatum, ChartSeries, ValueFormat } from './types';

/** `key` of the bar that folds the categories beyond `maxBars`. */
export const CHART_OTHER_KEY = '__other__';

export interface BarChartProps {
  data: readonly ChartDatum[];
  series: readonly ChartSeries[];
  /** `grouped` (default): series side by side. `stacked`: series on top of each other, with a total. */
  mode?: 'grouped' | 'stacked';
  /** `vertical` columns (default) or `horizontal` bars — use horizontal for long or many category names. */
  orientation?: 'vertical' | 'horizontal';
  /** Total height in px including the axis band. Default 260 (vertical) or 32px per row (horizontal). */
  height?: number;
  /** Axis tick text (compact). Default: full under 10,000, compact above. */
  valueFormat?: ValueFormat;
  /** Tooltip and value-label precision. Default: grouped thousands. */
  tooltipFormat?: ValueFormat;
  ariaLabel: string;
  /** Print one value at each bar end (the stack total when stacked) where it fits. */
  showValues?: boolean;
  /** Keep the first `maxBars − 1` categories and fold the rest into one "Other" bar. */
  maxBars?: number;
  className?: string;
  /** Makes bars selectable (click, or Enter on the focused bar). */
  onSelect?: (datum: ChartDatum) => void;
  /** Set `false` to hide the built-in legend (shown for 2+ series unless a ChartCard already shows one). */
  legend?: boolean;
}

const TICK: TextStyle = { size: 12, weight: 400 };
const VALUE: TextStyle = { size: 12, weight: 500 };
const AXIS_BAND = 26;

interface Row {
  datum: ChartDatum;
  other: boolean;
}

interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Label {
  key: string;
  x: number;
  y: number;
  text: string;
  align: Align;
  middle?: boolean;
}

interface Band {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Where the tooltip points, in chart coordinates. */
  anchorX: number;
  anchorY: number;
}

interface BarLayout {
  grid: Line[];
  baseline: Line;
  ticks: Label[];
  categories: Label[];
  bars: { key: string; d: string; fill: string }[];
  values: Label[];
  bands: Band[];
  hit: { x: number; y: number; width: number; height: number };
  indexAt: (x: number, y: number) => number;
}

const valueOf = (datum: ChartDatum, id: string): number => {
  const v = datum.values[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
};

function foldRows(data: readonly ChartDatum[], series: readonly ChartSeries[], maxBars: number | undefined, otherLabel: (n: number) => string): Row[] {
  const limit = maxBars === undefined ? Infinity : Math.max(1, Math.floor(maxBars));
  if (data.length <= limit) return data.map((datum) => ({ datum, other: false }));
  const keep = Math.max(0, limit - 1);
  const rest = data.slice(keep);
  const values: Record<string, number> = {};
  for (const s of series) values[s.id] = rest.reduce((sum, datum) => sum + valueOf(datum, s.id), 0);
  return [
    ...data.slice(0, keep).map((datum) => ({ datum, other: false })),
    { datum: { label: otherLabel(rest.length), key: CHART_OTHER_KEY, values }, other: true },
  ];
}

interface LayoutInput {
  rows: readonly Row[];
  series: readonly ChartSeries[];
  colors: readonly string[];
  stacked: boolean;
  width: number;
  height: number;
  isRTL: boolean;
  showValues: boolean;
  tickFormat: ValueFormat | undefined;
  valueLabelFormat: ValueFormat;
}

/** Positive and negative extent of every row (stack sums when stacked). */
function extents(rows: readonly Row[], series: readonly ChartSeries[], stacked: boolean): number[] {
  const out: number[] = [];
  for (const { datum } of rows) {
    if (stacked) {
      let positive = 0;
      let negative = 0;
      for (const s of series) {
        const v = valueOf(datum, s.id);
        if (v >= 0) positive += v;
        else negative += v;
      }
      out.push(positive, negative);
    } else {
      for (const s of series) out.push(valueOf(datum, s.id));
    }
  }
  return out;
}

function layoutBars(input: LayoutInput, horizontal: boolean): BarLayout {
  const { rows, series, colors, stacked, width, height, isRTL, showValues, tickFormat, valueLabelFormat } = input;
  const count = rows.length;
  const perBand = stacked ? 1 : series.length;
  const all = extents(rows, series, stacked);
  const hasNegative = all.some((v) => v < 0);
  const hasPositive = all.some((v) => v > 0);

  // One value label per bar end: the bar's value, or the stack total.
  const labelTexts = showValues
    ? rows.map(({ datum }) =>
        stacked || series.length === 1
          ? [valueLabelFormat(series.reduce((sum, s) => sum + valueOf(datum, s.id), 0))]
          : series.map((s) => valueLabelFormat(valueOf(datum, s.id))),
      )
    : [];
  const labelWidth = showValues ? Math.ceil(maxTextWidth(labelTexts.flat(), VALUE)) : 0;

  const bars: BarLayout['bars'] = [];
  const values: Label[] = [];
  const bands: Band[] = [];

  if (!horizontal) {
    const top = 8 + (showValues && hasPositive ? 18 : 0);
    const bottom = height - AXIS_BAND - (showValues && hasNegative ? 18 : 0);
    const plotHeight = Math.max(1, bottom - top);
    const scale = valueScale(all, { tickCount: Math.min(6, Math.max(2, Math.floor(plotHeight / 44))) });
    const format = tickFormat ?? axisFormatFor(scale.domain);
    const tickTexts = scale.ticks.map(format);
    const axisWidth = Math.ceil(maxTextWidth(tickTexts, TICK)) + 8;
    const left = isRTL ? 8 : axisWidth;
    const right = Math.max(left + 1, isRTL ? width - axisWidth : width - 8);
    const plotWidth = right - left;
    const y = (v: number) => scaleValue(v, scale.domain, bottom, top);
    const zero = Math.round(y(0));
    const step = plotWidth / Math.max(1, count);
    const { thickness, gap } = barGeometry(step, perBand);
    const groupWidth = perBand * thickness + (perBand - 1) * gap;
    const showLabels = showValues && labelWidth <= (perBand === 1 ? step - 4 : thickness + gap);

    rows.forEach(({ datum, other }, index) => {
      const center = bandCenter(index, count, left, plotWidth, isRTL);
      const groupLeft = Math.round(center - groupWidth / 2);
      let topMost = zero;
      let bottomMost = zero;
      if (stacked) {
        let positive = 0;
        let negative = 0;
        const lastPositive = series.reduce((last, s, i) => (valueOf(datum, s.id) > 0 ? i : last), -1);
        const lastNegative = series.reduce((last, s, i) => (valueOf(datum, s.id) < 0 ? i : last), -1);
        series.forEach((s, i) => {
          const v = valueOf(datum, s.id);
          if (v === 0) return;
          const from = v > 0 ? positive : negative;
          const to = from + v;
          if (v > 0) positive = to;
          else negative = to;
          const inner = from === 0 ? 0 : SURFACE_GAP;
          if (v > 0) {
            const base = Math.round(y(from)) - inner;
            const tip = Math.min(Math.round(y(to)), base - 1);
            bars.push({ key: `${index}-${s.id}`, d: barPath(groupLeft, tip, thickness, base - tip, i === lastPositive ? 'top' : 'none'), fill: colors[i]! });
            topMost = Math.min(topMost, tip);
          } else {
            const base = Math.round(y(from)) + inner;
            const tip = Math.max(Math.round(y(to)), base + 1);
            bars.push({ key: `${index}-${s.id}`, d: barPath(groupLeft, base, thickness, tip - base, i === lastNegative ? 'bottom' : 'none'), fill: colors[i]! });
            bottomMost = Math.max(bottomMost, tip);
          }
        });
        if (showLabels) {
          const below = topMost === zero && bottomMost > zero;
          values.push({ key: `v${index}`, x: groupLeft + thickness / 2, y: below ? bottomMost + 15 : topMost - 6, text: labelTexts[index]![0]!, align: 'center' });
        }
      } else {
        series.forEach((s, i) => {
          const v = valueOf(datum, s.id);
          const slot = isRTL ? perBand - 1 - i : i;
          const x = groupLeft + slot * (thickness + gap);
          if (v !== 0) {
            const tip = v > 0 ? Math.min(Math.round(y(v)), zero - 1) : Math.max(Math.round(y(v)), zero + 1);
            const fill = other && series.length === 1 ? 'var(--chart-neutral)' : colors[i]!;
            bars.push({
              key: `${index}-${s.id}`,
              d: v > 0 ? barPath(x, tip, thickness, zero - tip, 'top') : barPath(x, zero, thickness, tip - zero, 'bottom'),
              fill,
            });
            topMost = Math.min(topMost, tip);
            bottomMost = Math.max(bottomMost, tip);
          }
          if (showLabels) {
            const tip = v === 0 ? zero : v > 0 ? Math.min(Math.round(y(v)), zero - 1) : Math.max(Math.round(y(v)), zero + 1);
            values.push({ key: `v${index}-${s.id}`, x: x + thickness / 2, y: v < 0 ? tip + 15 : tip - 6, text: labelTexts[index]![i]!, align: 'center' });
          }
        });
      }
      bands.push({
        x: center - step / 2,
        y: top,
        width: step,
        height: plotHeight,
        anchorX: center,
        anchorY: topMost < zero ? topMost : zero,
      });
    });

    const placed: PlacedLabel[] = placeCategoryLabels(
      rows.map((r) => r.datum.label),
      (i) => bandCenter(i, count, left, plotWidth, isRTL),
      step,
      { min: 0, max: width },
      TICK,
    );
    const labelY = height - 8;
    return {
      grid: scale.ticks.filter((t) => t !== 0).map((t) => ({ x1: left, x2: right, y1: crisp(y(t)), y2: crisp(y(t)) })),
      baseline: { x1: left, x2: right, y1: crisp(y(0)), y2: crisp(y(0)) },
      ticks: scale.ticks.map((t, i) => ({
        key: `t${t}`,
        x: isRTL ? right + 8 : left - 8,
        y: y(t),
        text: tickTexts[i]!,
        align: isRTL ? 'left' : 'right',
        middle: true,
      })),
      categories: placed.map((p) => ({ key: `c${p.index}`, x: p.position, y: labelY, text: p.text, align: p.align })),
      bars,
      values,
      bands,
      hit: { x: left, y: 0, width: plotWidth, height },
      indexAt: (px) => bandIndexAt(px, count, left, plotWidth, isRTL),
    };
  }

  /* ------------------------------ horizontal ----------------------------- */
  const top = 4;
  const bottom = height - AXIS_BAND;
  const plotHeight = Math.max(1, bottom - top);
  const names = rows.map((r) => r.datum.label);
  const nameWidth = Math.ceil(Math.min(maxTextWidth(names, TICK), Math.max(64, Math.min(width * 0.38, 200))));
  const provisional = Math.max(1, width - nameWidth - 8 - 16);
  const scale = valueScale(all, { tickCount: Math.min(8, Math.max(2, Math.floor(provisional / 84))) });
  const format = tickFormat ?? axisFormatFor(scale.domain);
  const tickTexts = scale.ticks.map(format);
  const tickHalf = Math.ceil(maxTextWidth(tickTexts, TICK) / 2) + 2;
  const farPad = Math.max(8, tickHalf, showValues && hasPositive ? labelWidth + 10 : 0);
  const nearPad = showValues && hasNegative ? labelWidth + 10 : 0;
  // LTR: [names][plot →]      RTL: [← plot][names]
  const left = isRTL ? farPad : nameWidth + 8 + nearPad;
  const right = Math.max(left + 1, isRTL ? width - nameWidth - 8 - nearPad : width - farPad);
  const x = (v: number) => (isRTL ? scaleValue(v, scale.domain, right, left) : scaleValue(v, scale.domain, left, right));
  const zero = Math.round(x(0));
  const step = plotHeight / Math.max(1, count);
  const { thickness, gap } = barGeometry(step, perBand);
  const groupHeight = perBand * thickness + (perBand - 1) * gap;
  const showLabels = showValues && (perBand === 1 || thickness + gap >= 13);
  /** Draw a bar between two pixel positions on the value axis; `outward` is the data end. */
  const segment = (key: string, from: number, to: number, y0: number, fill: string, rounded: boolean) => {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const end = !rounded ? 'none' : to < from ? 'left' : 'right';
    bars.push({ key, d: barPath(lo, y0, hi - lo, thickness, end), fill });
  };
  /** Pixel position `distance` further along the growth direction of a bar ending at `tip`. */
  const outward = (tip: number, positive: boolean, distance: number) => (positive !== isRTL ? tip + distance : tip - distance);
  const tipAlign = (positive: boolean): Align => (positive !== isRTL ? 'left' : 'right');

  rows.forEach(({ datum, other }, index) => {
    const center = bandCenter(index, count, top, plotHeight);
    const groupTop = Math.round(center - groupHeight / 2);
    let farthest = zero;
    const reach = (tip: number) => {
      if (Math.abs(tip - zero) > Math.abs(farthest - zero)) farthest = tip;
    };
    if (stacked) {
      let positive = 0;
      let negative = 0;
      let positiveTip = zero;
      let negativeTip = zero;
      const lastPositive = series.reduce((last, s, i) => (valueOf(datum, s.id) > 0 ? i : last), -1);
      const lastNegative = series.reduce((last, s, i) => (valueOf(datum, s.id) < 0 ? i : last), -1);
      series.forEach((s, i) => {
        const v = valueOf(datum, s.id);
        if (v === 0) return;
        const from = v > 0 ? positive : negative;
        const to = from + v;
        if (v > 0) positive = to;
        else negative = to;
        const growsRight = v > 0 !== isRTL;
        const inner = from === 0 ? 0 : SURFACE_GAP;
        const base = Math.round(x(from)) + (growsRight ? inner : -inner);
        const raw = Math.round(x(to));
        const tip = growsRight ? Math.max(raw, base + 1) : Math.min(raw, base - 1);
        segment(`${index}-${s.id}`, base, tip, groupTop, colors[i]!, i === (v > 0 ? lastPositive : lastNegative));
        if (v > 0) positiveTip = tip;
        else negativeTip = tip;
        reach(tip);
      });
      if (showLabels) {
        const positiveEnd = positiveTip !== zero || negativeTip === zero;
        const tip = positiveEnd ? positiveTip : negativeTip;
        values.push({ key: `v${index}`, x: outward(tip, positiveEnd, 6), y: groupTop + thickness / 2, text: labelTexts[index]![0]!, align: tipAlign(positiveEnd), middle: true });
      }
    } else {
      series.forEach((s, i) => {
        const v = valueOf(datum, s.id);
        const y0 = groupTop + i * (thickness + gap);
        let tip = zero;
        if (v !== 0) {
          const growsRight = v > 0 !== isRTL;
          const raw = Math.round(x(v));
          tip = growsRight ? Math.max(raw, zero + 1) : Math.min(raw, zero - 1);
          segment(`${index}-${s.id}`, zero, tip, y0, other && series.length === 1 ? 'var(--chart-neutral)' : colors[i]!, true);
          reach(tip);
        }
        if (showLabels) {
          values.push({ key: `v${index}-${s.id}`, x: outward(tip, v >= 0, 6), y: y0 + thickness / 2, text: labelTexts[index]![i]!, align: tipAlign(v >= 0), middle: true });
        }
      });
    }
    bands.push({ x: 0, y: center - step / 2, width, height: step, anchorX: farthest, anchorY: center });
  });

  const labelY = height - 8;
  return {
    grid: scale.ticks.filter((t) => t !== 0).map((t) => ({ x1: crisp(x(t)), x2: crisp(x(t)), y1: top, y2: bottom })),
    baseline: { x1: crisp(x(0)), x2: crisp(x(0)), y1: top, y2: bottom },
    ticks: scale.ticks.map((t, i) => ({ key: `t${t}`, x: x(t), y: labelY, text: tickTexts[i]!, align: 'center' })),
    categories: names.map((name, index) => ({
      key: `c${index}`,
      x: isRTL ? width : 0,
      y: bandCenter(index, count, top, plotHeight),
      text: fitText(name, nameWidth, TICK).text,
      align: isRTL ? 'right' : 'left',
      middle: true,
    })),
    bars,
    values,
    bands,
    hit: { x: 0, y: top, width, height: plotHeight },
    indexAt: (_px, py) => bandIndexAt(py, count, top, plotHeight),
  };
}

export function BarChart({
  data,
  series,
  mode = 'grouped',
  orientation = 'vertical',
  height,
  valueFormat,
  tooltipFormat = formatValue,
  ariaLabel,
  showValues = false,
  maxBars,
  className,
  onSelect,
  legend = true,
}: BarChartProps) {
  const { tr, isRTL } = useI18n();
  const [containerRef, width] = useChartWidth();
  const fontEpoch = useFontEpoch();
  const cardHasLegend = useCardLegend('box');
  const horizontal = orientation === 'horizontal';
  const stacked = mode === 'stacked' && series.length > 1;

  const rows = useMemo(
    () => foldRows(data, series, maxBars, (n) => tr(chartMessages.other, { n })),
    [data, series, maxBars, tr],
  );
  const colors = useMemo(() => series.map((s, i) => chartColorVar(s.color, i)), [series]);
  const perRow = stacked || series.length <= 1 ? 32 : Math.max(32, series.length * 14 + 14);
  const totalHeight = height ?? (horizontal ? Math.max(96, rows.length * perRow + AXIS_BAND + 4) : 260);
  const empty = rows.length === 0 || series.length === 0;

  const layout = useMemo(
    () =>
      empty || width <= 0
        ? null
        : layoutBars(
            { rows, series, colors, stacked, width, height: totalHeight, isRTL, showValues, tickFormat: valueFormat, valueLabelFormat: valueFormat ?? tooltipFormat },
            horizontal,
          ),
    // fontEpoch is a dependency on purpose: labels are re-measured once the web font has loaded.
    [empty, width, rows, series, colors, stacked, totalHeight, isRTL, showValues, valueFormat, tooltipFormat, horizontal, fontEpoch],
  );

  const { ref, active, activate, handlers } = useActiveMark<SVGSVGElement>({
    count: rows.length,
    navigate: linearNavigation(horizontal ? 'y' : 'x', isRTL),
    onActivate: onSelect ? (index) => onSelect(rows[index]!.datum) : undefined,
  });

  const tooltip = useMemo<TooltipContent | null>(() => {
    if (!active) return null;
    const datum = rows[active.index]!.datum;
    return {
      title: datum.label,
      rows: series.map((s, i) => ({ id: s.id, label: s.label, value: tooltipFormat(valueOf(datum, s.id)), color: colors[i] })),
      footer: stacked
        ? { label: tr(chartMessages.total), value: tooltipFormat(series.reduce((sum, s) => sum + valueOf(datum, s.id), 0)) }
        : undefined,
    };
  }, [active, rows, series, colors, stacked, tooltipFormat, tr]);

  const indexUnder = (event: { clientX: number; clientY: number; currentTarget: SVGRectElement }): number => {
    const rect = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    return layout ? layout.indexAt(event.clientX - rect.left, event.clientY - rect.top) : 0;
  };
  const onPointer = (event: PointerEvent<SVGRectElement>) => activate(indexUnder(event), 'pointer');

  const showLegend = legend && series.length >= 2 && !cardHasLegend;
  const separator = isRTL ? '، ' : ', ';
  const description = `${tr(chartMessages.describeSeries, { count: rows.length, series: series.map((s) => s.label).join(separator) })} ${tr(chartMessages.keyboardHint)}`;
  const activeBand = layout && active ? layout.bands[active.index] : undefined;

  return (
    <div className={cn('w-full min-w-0', className)}>
      {showLegend ? <ChartLegend series={series} className="mb-3" /> : null}
      <div ref={containerRef} className="relative w-full" style={{ height: totalHeight }}>
        {empty ? (
          <EmptyPlot height={totalHeight} ariaLabel={ariaLabel} />
        ) : layout ? (
          <svg
            ref={ref}
            role="img"
            aria-label={ariaLabel}
            tabIndex={0}
            width={width}
            height={totalHeight}
            viewBox={`0 0 ${width} ${totalHeight}`}
            className="chart-svg"
            {...handlers}
          >
            <title>{ariaLabel}</title>
            <desc>{description}</desc>
            {layout.grid.map((line, i) => (
              <line key={i} {...line} className="chart-grid" />
            ))}
            {activeBand ? (
              <rect x={activeBand.x} y={activeBand.y} width={activeBand.width} height={activeBand.height} fill="var(--chart-ink)" opacity={0.06} />
            ) : null}
            {layout.bars.map((bar) => (
              <path key={bar.key} d={bar.d} fill={bar.fill} data-chart-bar={bar.key} />
            ))}
            <line {...layout.baseline} className="chart-axis" />
            {layout.ticks.map((t) => (
              <SvgText key={t.key} x={t.x} y={t.y} align={t.align} middle={t.middle} className="chart-tick">
                {t.text}
              </SvgText>
            ))}
            {layout.categories.map((c) => (
              <SvgText key={c.key} x={c.x} y={c.y} align={c.align} middle={c.middle} className="chart-label">
                {c.text}
              </SvgText>
            ))}
            {layout.values.map((v) => (
              <SvgText key={v.key} x={v.x} y={v.y} align={v.align} middle={v.middle} className="chart-value">
                {v.text}
              </SvgText>
            ))}
            <rect
              {...layout.hit}
              fill="transparent"
              style={onSelect ? { cursor: 'pointer' } : undefined}
              onPointerMove={onPointer}
              onPointerDown={onPointer}
              onClick={onSelect ? (event) => onSelect(rows[indexUnder(event)]!.datum) : undefined}
            />
          </svg>
        ) : null}
      </div>
      <LiveRegion>
        {active?.via === 'keyboard' && tooltip
          ? `${tooltip.title}: ${tooltip.rows.map((r) => `${r.label} ${r.value}`).join(separator)}`
          : ''}
      </LiveRegion>
      {active && tooltip && activeBand ? (
        <ChartTooltip
          hostRef={ref}
          content={tooltip}
          anchor={{ x: active.originX + activeBand.anchorX, y: active.originY + activeBand.anchorY, placement: horizontal ? 'side' : 'top' }}
        />
      ) : null}
    </div>
  );
}
