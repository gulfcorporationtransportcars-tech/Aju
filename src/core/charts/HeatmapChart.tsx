/**
 * Heatmap — magnitude over a grid (e.g. weekday × hour peak-hours map).
 * Colour is sequential: one hue in seven steps, more is darker (lighter on a
 * dark surface), with a scale legend. `scale="diverging"` centres on zero with
 * a red arm below, a blue arm above and a neutral grey midpoint.
 */
import { useId, useMemo } from 'react';
import type { PointerEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { ChartTooltip } from './Tooltip';
import { cn } from './cn';
import { useActiveMark, useChartWidth } from './hooks';
import { chartMessages } from './messages';
import { EmptyPlot, LiveRegion, PlotLayer, SvgText, placeCategoryLabels } from './parts';
import { bandCenter, bandIndexAt, formatValue } from './scale';
import { fitText, maxTextWidth, useFontEpoch, type TextStyle } from './text';
import type { ValueFormat } from './types';

export interface HeatmapChartProps {
  /** Row names, top to bottom. */
  rows: readonly string[];
  /** Column names, in reading order. */
  columns: readonly string[];
  /** `values[row][column]`. A missing or non-finite entry renders as "no value". */
  values: readonly (readonly number[])[];
  /** Tooltip, legend and table precision. Default: grouped thousands. */
  valueFormat?: ValueFormat;
  ariaLabel: string;
  /** Row height in px (at least 4). Default 24. */
  cellHeight?: number;
  className?: string;
  /** Words for the two ends of the scale legend. Default "Less" / "More". */
  legendLabel?: { low: string; high: string };
  /** `sequential` (default) for magnitude; `diverging` for values either side of zero. */
  scale?: 'sequential' | 'diverging';
}

const TICK: TextStyle = { size: 12, weight: 400 };
const LABEL_BAND = 22;
const STEPS = 7;
/** Closest two row names may sit (12px text); tighter rows show every n-th name. */
const TEXT_PITCH = 14;

/** Half the surface gap around a cell: the full 2px between roomy cells, less when cells get small. */
const cellInset = (size: number): number => (size >= 10 ? 1 : size >= 5 ? 0.5 : 0);

const SEQUENTIAL = Array.from({ length: STEPS }, (_, i) => `var(--chart-seq-${i + 1})`);
const DIVERGING = [
  'var(--chart-div-neg-3)',
  'var(--chart-div-neg-2)',
  'var(--chart-div-neg-1)',
  'var(--chart-div-mid)',
  'var(--chart-div-pos-1)',
  'var(--chart-div-pos-2)',
  'var(--chart-div-pos-3)',
];

export interface HeatScale {
  /** Lowest and highest value the legend spans. */
  min: number;
  max: number;
  /** Seven CSS colours, lowest first. */
  colors: readonly string[];
  /** Step (0–6) a value falls in. */
  step: (value: number) => number;
}

/**
 * Classify values into the seven colour steps. Sequential scales anchor at
 * zero when the data is non-negative, so the lightest step always means
 * "near none"; diverging scales are symmetric around zero.
 */
export function heatScale(values: Iterable<number>, kind: 'sequential' | 'diverging' = 'sequential'): HeatScale {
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
  if (kind === 'diverging') {
    const reach = Math.max(Math.abs(lo), Math.abs(hi));
    return {
      min: -reach,
      max: reach,
      colors: DIVERGING,
      step: (v) => (reach === 0 ? 3 : 3 + Math.min(3, Math.max(-3, Math.round((v / reach) * 3)))),
    };
  }
  const min = Math.min(lo, 0);
  const span = hi - min;
  return {
    min,
    max: hi,
    colors: SEQUENTIAL,
    step: (v) => (span <= 0 ? 0 : Math.min(STEPS - 1, Math.max(0, Math.floor(((v - min) / span) * STEPS)))),
  };
}

export function HeatmapChart({
  rows,
  columns,
  values,
  valueFormat = formatValue,
  ariaLabel,
  cellHeight: requestedCellHeight = 24,
  className,
  legendLabel,
  scale = 'sequential',
}: HeatmapChartProps) {
  const { tr, isRTL } = useI18n();
  const [containerRef, width] = useChartWidth();
  const fontEpoch = useFontEpoch();
  const textureId = `chart-heat-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const cellHeight = Math.max(4, Number.isFinite(requestedCellHeight) ? requestedCellHeight : 24);
  const rowCount = rows.length;
  const columnCount = columns.length;
  const gridHeight = rowCount * cellHeight;
  const height = gridHeight + LABEL_BAND;

  const cell = (r: number, c: number): number | null => {
    const v = values[r]?.[c];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const heat = useMemo(() => heatScale(values.flat(), scale), [values, scale]);
  const hasValues = useMemo(() => values.some((row) => row.some((v) => Number.isFinite(v))), [values]);
  const empty = rowCount === 0 || columnCount === 0 || !hasValues;
  const hasGaps = useMemo(
    () => rows.some((_, r) => columns.some((__, c) => !Number.isFinite(values[r]?.[c]))),
    [rows, columns, values],
  );

  const layout = useMemo(() => {
    if (empty || width <= 0) return null;
    const nameWidth = Math.ceil(Math.min(maxTextWidth(rows, TICK), Math.max(48, Math.min(width * 0.3, 140))));
    const left = isRTL ? 0 : nameWidth + 8;
    const right = Math.max(left + 1, isRTL ? width - nameWidth - 8 : width);
    const plotWidth = right - left;
    const cellWidth = plotWidth / columnCount;
    /** Pixel edges of column `c` (mirrored in RTL), snapped so every gap is the same width. */
    const edges = (c: number): [number, number] => {
      const a = Math.round(isRTL ? right - (c + 1) * cellWidth : left + c * cellWidth);
      const b = Math.round(isRTL ? right - c * cellWidth : left + (c + 1) * cellWidth);
      return [a, b];
    };
    // Rows tighter than a line of text name every n-th row, like a crowded axis.
    const nameStride = cellHeight >= TEXT_PITCH ? 1 : Math.ceil(TEXT_PITCH / cellHeight);
    return {
      left,
      plotWidth,
      edges,
      insetX: cellInset(cellWidth),
      names: rows.flatMap((name, r) => (r % nameStride === 0 ? [{ r, text: fitText(name, nameWidth, TICK).text }] : [])),
      nameX: isRTL ? width : 0,
      columnLabels: placeCategoryLabels(columns, (c) => bandCenter(c, columnCount, left, plotWidth, isRTL), cellWidth, { min: left, max: right }, TICK),
    };
    // fontEpoch is a dependency on purpose: labels are re-measured once the web font has loaded.
  }, [empty, width, rows, columns, columnCount, cellHeight, isRTL, fontEpoch]);

  const { ref, active, activate, handlers } = useActiveMark<SVGSVGElement>({
    count: rowCount * columnCount,
    navigate: (key, index) => {
      const r = Math.floor(index / columnCount);
      const c = index % columnCount;
      const clampColumn = (next: number) => r * columnCount + Math.min(columnCount - 1, Math.max(0, next));
      if (key === 'ArrowRight') return clampColumn(c + (isRTL ? -1 : 1));
      if (key === 'ArrowLeft') return clampColumn(c + (isRTL ? 1 : -1));
      if (key === 'ArrowDown') return r < rowCount - 1 ? index + columnCount : index;
      if (key === 'ArrowUp') return r > 0 ? index - columnCount : index;
      return undefined;
    },
  });

  const onPointer = (event: PointerEvent<SVGRectElement>) => {
    if (!layout) return;
    const rect = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const r = Math.min(rowCount - 1, Math.max(0, Math.floor((event.clientY - rect.top) / cellHeight)));
    const c = bandIndexAt(event.clientX - rect.left, columnCount, layout.left, layout.plotWidth, isRTL);
    activate(r * columnCount + c, 'pointer');
  };

  const activeRow = active ? Math.floor(active.index / columnCount) : 0;
  const activeColumn = active ? active.index % columnCount : 0;
  const activeValue = active ? cell(activeRow, activeColumn) : null;
  const activeText = activeValue === null ? tr(chartMessages.noValue) : valueFormat(activeValue);
  const activeEdges = layout && active ? layout.edges(activeColumn) : null;
  const low = legendLabel?.low ?? tr(chartMessages.less);
  const high = legendLabel?.high ?? tr(chartMessages.more);
  const insetY = cellInset(cellHeight);
  const radius = layout && Math.min(cellHeight, layout.plotWidth / columnCount) >= 10 ? 2 : 0;
  const description = `${tr(chartMessages.describeGrid, { rows: rowCount, columns: columnCount })} ${tr(chartMessages.describeRange, {
    min: valueFormat(heat.min),
    max: valueFormat(heat.max),
  })} ${tr(chartMessages.keyboardHint)}`;

  return (
    <div className={cn('w-full min-w-0', className)}>
      <div ref={containerRef} className="relative w-full" style={{ height: empty ? Math.max(3, rowCount) * cellHeight + LABEL_BAND : height }}>
        {empty ? (
          <EmptyPlot height={Math.max(3, rowCount) * cellHeight + LABEL_BAND} ariaLabel={ariaLabel} />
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
              {rows.map((_, r) =>
                columns.map((__, c) => {
                  const [a, b] = layout.edges(c);
                  const v = cell(r, c);
                  const x = a + layout.insetX;
                  const y = r * cellHeight + insetY;
                  const w = Math.max(1, b - a - layout.insetX * 2);
                  const h = Math.max(1, cellHeight - insetY * 2);
                  // No value: a hollow cell. It cannot be mistaken for any step of the scale, zero included.
                  return v === null ? (
                    <rect
                      key={`${r}-${c}`}
                      x={x + 0.5}
                      y={y + 0.5}
                      width={Math.max(0, w - 1)}
                      height={Math.max(0, h - 1)}
                      rx={radius}
                      fill="none"
                      stroke={w >= 4 && h >= 4 ? 'var(--chart-empty)' : 'none'}
                      data-chart-cell={`${r}-${c}`}
                      data-chart-cell-empty=""
                    />
                  ) : (
                    <rect key={`${r}-${c}`} x={x} y={y} width={w} height={h} rx={radius} fill={heat.colors[heat.step(v)]} data-chart-cell={`${r}-${c}`} />
                  );
                }),
              )}
              {scale === 'diverging' ? (
                // Where hue cannot be trusted the arm's sign is carried by the angle: 45° below zero, 135° above.
                <g className="chart-texture" aria-hidden="true">
                  <defs>
                    {[45, 135].map((angle, i) => (
                      <pattern key={angle} id={`${textureId}-${i}`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform={`rotate(${angle})`}>
                        <rect width={2} height={6} fill="var(--chart-texture)" />
                      </pattern>
                    ))}
                  </defs>
                  {rows.map((_, r) =>
                    columns.map((__, c) => {
                      const v = cell(r, c);
                      const side = v === null ? 3 : heat.step(v);
                      if (side === 3) return null;
                      const [a, b] = layout.edges(c);
                      return (
                        <rect
                          key={`${r}-${c}`}
                          x={a + layout.insetX}
                          y={r * cellHeight + insetY}
                          width={Math.max(1, b - a - layout.insetX * 2)}
                          height={Math.max(1, cellHeight - insetY * 2)}
                          rx={radius}
                          fill={`url(#${textureId}-${side < 3 ? 0 : 1})`}
                        />
                      );
                    }),
                  )}
                </g>
              ) : null}
              {activeEdges ? (
                <rect
                  x={activeEdges[0]}
                  y={activeRow * cellHeight}
                  width={activeEdges[1] - activeEdges[0]}
                  height={cellHeight}
                  rx={3}
                  fill="none"
                  stroke="var(--chart-ink)"
                  strokeWidth={2}
                />
              ) : null}
              {layout.names.map((name) => (
                <SvgText key={name.r} x={layout.nameX} y={name.r * cellHeight + cellHeight / 2} align={isRTL ? 'right' : 'left'} middle className="chart-label">
                  {name.text}
                </SvgText>
              ))}
              {layout.columnLabels.map((label) => (
                <SvgText key={label.index} x={label.position} y={gridHeight + 16} align={label.align} className="chart-tick">
                  {label.text}
                </SvgText>
              ))}
              <rect x={layout.left} y={0} width={layout.plotWidth} height={gridHeight} fill="transparent" onPointerMove={onPointer} onPointerDown={onPointer} />
            </PlotLayer>
          </svg>
        ) : null}
      </div>
      {empty ? null : (
        // Each end keeps its word and its number together when the legend wraps on a narrow card.
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3" data-chart-scale="">
          <span className="inline-flex items-center gap-x-2 whitespace-nowrap">
            <span>{low}</span>
            <span dir="auto" className="tabular text-ink-2">
              {valueFormat(heat.min)}
            </span>
          </span>
          <span aria-hidden="true" className="flex gap-0.5">
            {heat.colors.map((color, i) => (
              <span
                key={color}
                className={cn('chart-fill h-2 w-4 rounded-[2px]', scale === 'diverging' && i !== 3 && `chart-hatch-${i < 3 ? 0 : 1}`)}
                style={{ backgroundColor: color }}
              />
            ))}
          </span>
          <span className="inline-flex items-center gap-x-2 whitespace-nowrap">
            <span dir="auto" className="tabular text-ink-2">
              {valueFormat(heat.max)}
            </span>
            <span>{high}</span>
          </span>
          {hasGaps ? (
            <span className="ms-2 inline-flex items-center gap-x-1.5 whitespace-nowrap" data-chart-scale-empty="">
              <span aria-hidden="true" className="h-2 w-4 rounded-[2px] border border-[color:var(--chart-empty)]" />
              <span>{tr(chartMessages.noValue)}</span>
            </span>
          ) : null}
        </div>
      )}
      <LiveRegion>{active?.via === 'keyboard' ? `${rows[activeRow]}${isRTL ? '، ' : ', '}${columns[activeColumn]}: ${activeText}` : ''}</LiveRegion>
      {active && activeEdges ? (
        <ChartTooltip
          hostRef={ref}
          content={{ title: rows[activeRow], rows: [{ id: 'cell', label: columns[activeColumn]!, value: activeText }] }}
          anchor={{
            x: active.originX + (activeEdges[0] + activeEdges[1]) / 2,
            y: active.originY + activeRow * cellHeight,
            placement: 'top',
            avoid: { top: active.originY + activeRow * cellHeight, bottom: active.originY + (activeRow + 1) * cellHeight },
          }}
        />
      ) : null}
    </div>
  );
}
