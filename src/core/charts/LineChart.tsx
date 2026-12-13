/**
 * Line chart — one line per series over ordered categories (usually time),
 * with an optional soft area wash. A crosshair snaps to the nearest point and
 * one tooltip lists every series there, so nobody has to aim at a 2px line.
 * In RTL time runs right-to-left and the value axis sits on the right.
 */
import { useMemo } from 'react';
import type { PointerEvent } from 'react';
import { area as areaShape, line as lineShape } from 'd3-shape';
import { useI18n } from '@/core/i18n';
import { ChartLegend } from './ChartLegend';
import { ChartTooltip, type TooltipContent } from './Tooltip';
import { cn } from './cn';
import { chartColorVar } from './colors';
import { linearNavigation, useActiveMark, useChartWidth } from './hooks';
import { chartMessages } from './messages';
import { EmptyPlot, LiveRegion, PlotLayer, SvgText, placeCategoryLabels, useCardLegend, useSeriesColors } from './parts';
import { crisp, formatValue, nearestPointIndex, pointPosition, scaleValue, thinTicks, tickFormatFor, valueScale } from './scale';
import { fitText, maxTextWidth, useFontEpoch, type TextStyle } from './text';
import type { ChartDatum, ChartSeries, ValueFormat } from './types';

export interface LineChartProps {
  data: readonly ChartDatum[];
  series: readonly ChartSeries[];
  /** Fill under each line with a ~10% wash of its colour. Best with a single series. */
  area?: boolean;
  /** Total height in px including the axis band (at least 56). Default 260. */
  height?: number;
  /** Axis tick text (compact). Default: full under 10,000, compact above. */
  valueFormat?: ValueFormat;
  /** Tooltip precision. Default: grouped thousands. */
  tooltipFormat?: ValueFormat;
  ariaLabel: string;
  /** Start the value axis here instead of at zero (e.g. 80 for an on-time % that lives between 85 and 100). */
  yMin?: number;
  className?: string;
  /** Set `false` to hide the built-in legend (shown for 2+ series unless a ChartCard already shows one). */
  legend?: boolean;
  /** Name each line at its end when 2–4 series end well apart and there is room. Default true. */
  endLabels?: boolean;
  /**
   * Points to flag on a line (a fuel fill under the expected km/L, a late delivery): each gets a ringed
   * dot in the status colour, consecutive ones included. `seriesId` defaults to the first series. Status is
   * never colour alone: say what a flag means beside the chart, and in the table view.
   */
  marks?: readonly LineMark[];
}

export interface LineMark {
  /** Index of the datum (bucket) in `data`. */
  index: number;
  seriesId?: string;
  tone: 'warn' | 'bad';
}

const TICK: TextStyle = { size: 12, weight: 400 };
const AXIS_BAND = 26;
const POINT_INSET = 8;
/** Below this the plot has no room left for a line; a smaller `height` is raised to it. */
const MIN_HEIGHT = 56;
/** Closest two tick labels may sit on the value axis (12px text). */
const TICK_PITCH = 18;
/** Line ends closer than this would need stacked labels — the legend carries identity instead. */
const END_LABEL_CLEARANCE = 16;

const pointValue = (datum: ChartDatum, id: string): number | null => {
  const v = datum.values[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

interface LineLayout {
  left: number;
  right: number;
  top: number;
  bottom: number;
  x: (index: number) => number;
  y: (value: number) => number;
  gridY: number[];
  baselineY: number;
  ticks: { key: string; x: number; y: number; text: string }[];
  categories: ReturnType<typeof placeCategoryLabels>;
  lines: { id: string; color: string; path: string; area: string | null; dots: { x: number; y: number }[] }[];
  endLabels: { id: string; x: number; y: number; text: string; dotX: number }[];
  values: (number | null)[][];
}

export function LineChart({
  data,
  series,
  area = false,
  height: requestedHeight = 260,
  valueFormat,
  tooltipFormat = formatValue,
  ariaLabel,
  yMin,
  className,
  legend = true,
  endLabels = true,
  marks,
}: LineChartProps) {
  const { tr, isRTL } = useI18n();
  const [containerRef, width] = useChartWidth();
  const fontEpoch = useFontEpoch();
  const cardHasLegend = useCardLegend(area ? 'box' : 'line');
  const height = Math.max(MIN_HEIGHT, Number.isFinite(requestedHeight) ? Math.round(requestedHeight) : 260);
  const count = data.length;
  // Colour follows the series, not its position: survivors of a filter keep theirs.
  const seriesColors = useSeriesColors(series);
  const colors = useMemo(() => seriesColors.map((color) => chartColorVar(color, 0)), [seriesColors]);
  const legendSeries = useMemo(() => series.map((s, i) => ({ ...s, color: seriesColors[i]! })), [series, seriesColors]);
  // Categories whose every reading is missing leave nothing to plot — that is "no data", not an empty axis.
  const hasPoints = useMemo(() => data.some((datum) => series.some((s) => pointValue(datum, s.id) !== null)), [data, series]);
  const empty = count === 0 || series.length === 0 || !hasPoints;

  const layout = useMemo<LineLayout | null>(() => {
    if (empty || width <= 0) return null;
    const values = series.map((s) => data.map((datum) => pointValue(datum, s.id)));
    const defined = values.flat().filter((v): v is number => v !== null);
    const top = 10;
    const bottom = height - AXIS_BAND;
    const plotHeight = Math.max(1, bottom - top);
    const scale = valueScale(defined, { tickCount: Math.min(6, Math.max(2, Math.floor(plotHeight / 44))), min: yMin });
    const y = (v: number) => scaleValue(v, scale.domain, bottom, top);
    const ticks = thinTicks(scale.ticks, y, TICK_PITCH);
    const tickTexts = ticks.map(tickFormatFor(valueFormat, scale.domain, scale.ticks));
    const axisWidth = Math.ceil(maxTextWidth(tickTexts, TICK)) + 8;
    const baselineValue = Math.min(Math.max(0, scale.domain[0]), scale.domain[1]);

    // Direct labels only when few series end well apart; never nudged or stacked.
    const lastIndex = count - 1;
    let named: { id: string; text: string; y: number }[] = [];
    if (endLabels && series.length >= 2 && series.length <= 4 && count >= 2) {
      const limit = Math.min(112, width * 0.24);
      const ends = series.map((s, i) => ({ s, last: values[i]![lastIndex] ?? null }));
      if (ends.every((e) => e.last !== null)) {
        const candidates = ends.map((e) => ({ id: e.s.id, text: fitText(e.s.label, limit, TICK).text, y: y(e.last!) }));
        const sorted = [...candidates].sort((a, b) => a.y - b.y);
        const apart = sorted.every((c, i) => i === 0 || c.y - sorted[i - 1]!.y >= END_LABEL_CLEARANCE);
        if (apart && candidates.every((c) => c.text)) named = candidates;
      }
    }
    let endWidth = named.length ? Math.ceil(maxTextWidth(named.map((n) => n.text), TICK)) + 12 : 0;
    if (endWidth && width - axisWidth - endWidth < 240) {
      named = [];
      endWidth = 0;
    }
    const farPad = Math.max(10, endWidth);
    const left = isRTL ? farPad : axisWidth;
    const right = Math.max(left + 1, isRTL ? width - axisWidth : width - farPad);
    const plotWidth = right - left;
    const x = (index: number) => pointPosition(index, count, left, plotWidth, isRTL, POINT_INSET);

    const baseY = y(baselineValue);
    const lines = series.map((s, i) => {
      const points = values[i]!;
      const path = lineShape<number | null>()
        .defined((v) => v !== null)
        .x((_, index) => x(index))
        .y((v) => y(v ?? 0))(points);
      const fill = area
        ? areaShape<number | null>()
            .defined((v) => v !== null)
            .x((_, index) => x(index))
            .y0(baseY)
            .y1((v) => y(v ?? 0))(points)
        : null;
      // A point with no neighbour draws no segment — show it as a dot so it is not lost.
      const dots = points.flatMap((v, index) =>
        v !== null && (points[index - 1] ?? null) === null && (points[index + 1] ?? null) === null ? [{ x: x(index), y: y(v) }] : [],
      );
      return { id: s.id, color: colors[i]!, path: path ?? '', area: fill, dots };
    });

    const step = count > 1 ? (plotWidth - POINT_INSET * 2) / (count - 1) : plotWidth;
    const endX = x(lastIndex);
    return {
      left,
      right,
      top,
      bottom,
      x,
      y,
      gridY: ticks.filter((t) => t !== baselineValue).map((t) => crisp(y(t))),
      baselineY: crisp(baseY),
      ticks: ticks.map((t, i) => ({ key: `t${t}`, x: isRTL ? right + 8 : left - 8, y: y(t), text: tickTexts[i]! })),
      categories: placeCategoryLabels(
        data.map((d) => d.label),
        x,
        step,
        { min: 0, max: width },
        TICK,
      ),
      lines,
      endLabels: named.map((n) => ({ id: n.id, x: isRTL ? endX - 10 : endX + 10, y: n.y, text: n.text, dotX: endX })),
      values,
    };
    // fontEpoch is a dependency on purpose: labels are re-measured once the web font has loaded.
  }, [empty, width, series, colors, data, height, yMin, valueFormat, endLabels, count, isRTL, area, fontEpoch]);

  const { ref, active, activate, handlers } = useActiveMark<SVGSVGElement>({
    count,
    navigate: linearNavigation('x', isRTL),
  });

  const tooltip = useMemo<TooltipContent | null>(() => {
    if (!active) return null;
    const datum = data[active.index]!;
    return {
      title: datum.label,
      rows: series.map((s, i) => {
        const v = pointValue(datum, s.id);
        return { id: s.id, label: s.label, value: v === null ? '—' : tooltipFormat(v), color: colors[i] };
      }),
    };
  }, [active, data, series, colors, tooltipFormat]);

  const onPointer = (event: PointerEvent<SVGRectElement>) => {
    if (!layout) return;
    const rect = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    activate(nearestPointIndex(event.clientX - rect.left, count, layout.left, layout.right - layout.left, isRTL, POINT_INSET), 'pointer');
  };

  const showLegend = legend && !empty && series.length >= 2 && !cardHasLegend;
  const separator = isRTL ? '، ' : ', ';
  const description = `${tr(chartMessages.describeSeries, { count, series: series.map((s) => s.label).join(separator) })} ${tr(chartMessages.keyboardHint)}`;

  const activeX = layout && active ? layout.x(active.index) : 0;
  const markers =
    layout && active
      ? layout.lines.flatMap((l, i) => {
          const v = layout.values[i]![active.index] ?? null;
          return v === null ? [] : [{ id: l.id, color: l.color, y: layout.y(v) }];
        })
      : [];
  const anchorY = layout ? (markers.length ? Math.min(...markers.map((m) => m.y)) : (layout.top + layout.bottom) / 2) : 0;
  const lowestY = layout ? (markers.length ? Math.max(...markers.map((m) => m.y)) : anchorY) : 0;

  return (
    <div className={cn('w-full min-w-0', className)}>
      {showLegend ? <ChartLegend series={legendSeries} mark={area ? 'box' : 'line'} className="mb-3" /> : null}
      <div ref={containerRef} className="relative w-full" style={{ height }}>
        {empty ? (
          <EmptyPlot height={height} ariaLabel={ariaLabel} />
        ) : layout ? (
          <svg
            ref={ref}
            role="img"
            aria-label={ariaLabel}
            tabIndex={0}
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            className="chart-svg"
            {...handlers}
          >
            <title>{ariaLabel}</title>
            <desc>{description}</desc>
            <PlotLayer width={width} height={height}>
              {layout.gridY.map((gy) => (
                <line key={gy} x1={layout.left} x2={layout.right} y1={gy} y2={gy} className="chart-grid" />
              ))}
              <line x1={layout.left} x2={layout.right} y1={layout.baselineY} y2={layout.baselineY} className="chart-axis" />
              {layout.lines.map((l) => (l.area ? <path key={l.id} d={l.area} fill={l.color} opacity={0.1} /> : null))}
              {active ? <line x1={crisp(activeX)} x2={crisp(activeX)} y1={layout.top} y2={layout.bottom} className="chart-axis" /> : null}
              {layout.lines.map((l) => (
                <g key={l.id}>
                  <path d={l.path} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" data-chart-line={l.id} />
                  {l.dots.map((dot) => (
                    <circle key={dot.x} cx={dot.x} cy={dot.y} r={4} fill={l.color} stroke="var(--chart-surface)" strokeWidth={2} />
                  ))}
                </g>
              ))}
              {(marks ?? []).map((mark) => {
                const seriesIndex = mark.seriesId ? series.findIndex((candidate) => candidate.id === mark.seriesId) : 0;
                const value = seriesIndex >= 0 ? layout.values[seriesIndex]?.[mark.index] : null;
                if (value === null || value === undefined) return null;
                return (
                  <circle
                    key={`${mark.seriesId ?? ''}:${mark.index}`}
                    data-chart-mark={mark.tone}
                    cx={layout.x(mark.index)}
                    cy={layout.y(value)}
                    r={5}
                    fill={chartColorVar(mark.tone, 0)}
                    stroke="var(--chart-surface)"
                    strokeWidth={2}
                  />
                );
              })}
              {layout.endLabels.map((label) => {
                const line = layout.lines.find((l) => l.id === label.id);
                return (
                  <g key={label.id}>
                    <circle cx={label.dotX} cy={label.y} r={4} fill={line?.color} stroke="var(--chart-surface)" strokeWidth={2} />
                    <SvgText x={label.x} y={label.y} align={isRTL ? 'right' : 'left'} middle className="chart-label">
                      {label.text}
                    </SvgText>
                  </g>
                );
              })}
              {markers.map((m) => (
                <circle key={m.id} cx={activeX} cy={m.y} r={5} fill={m.color} stroke="var(--chart-surface)" strokeWidth={2} />
              ))}
              {layout.ticks.map((t) => (
                <SvgText key={t.key} x={t.x} y={t.y} align={isRTL ? 'left' : 'right'} middle className="chart-tick">
                  {t.text}
                </SvgText>
              ))}
              {layout.categories.map((c) => (
                <SvgText key={c.index} x={c.position} y={height - 8} align={c.align} className="chart-label">
                  {c.text}
                </SvgText>
              ))}
              <rect
                x={layout.left}
                y={0}
                width={layout.right - layout.left}
                height={height}
                fill="transparent"
                onPointerMove={onPointer}
                onPointerDown={onPointer}
              />
            </PlotLayer>
          </svg>
        ) : null}
      </div>
      <LiveRegion>
        {active?.via === 'keyboard' && tooltip
          ? `${tooltip.title}: ${tooltip.rows.map((r) => `${r.label} ${r.value}`).join(separator)}`
          : ''}
      </LiveRegion>
      {active && tooltip && layout ? (
        <ChartTooltip
          hostRef={ref}
          content={tooltip}
          anchor={{
            x: active.originX + activeX,
            y: active.originY + anchorY,
            placement: 'side',
            // with no room beside the crosshair (a phone) the tooltip clears every hovered point
            avoid: { top: active.originY + anchorY - 8, bottom: active.originY + lowestY + 8 },
          }}
        />
      ) : null}
    </div>
  );
}
