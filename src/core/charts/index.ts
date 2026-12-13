/**
 * Chart kit — responsive inline-SVG charts with no chart library.
 *
 * Import everything from `@/core/charts`. Callers pass already-translated
 * labels and formatters; the kit handles RTL mirroring, dark mode, tooltips,
 * keyboard traversal and the empty state. Colours live in `charts.css`.
 *
 * Colour follows the series id: a chart keeps the survivors' colours when a
 * series is filtered out, so callers never pin colours for a single chart.
 */
export type { ChartColor, ChartDatum, ChartSeries, LegendMark, ValueFormat } from './types';

export { BarChart, CHART_OTHER_KEY } from './BarChart';
export type { BarChartProps } from './BarChart';
export { LineChart } from './LineChart';
export type { LineChartProps, LineMark } from './LineChart';
export { Sparkline } from './Sparkline';
export type { SparklineProps } from './Sparkline';
export { HeatmapChart, heatScale } from './HeatmapChart';
export type { HeatmapChartProps, HeatScale } from './HeatmapChart';
export { SHARE_OTHER_ID, ShareBar, roundShares } from './ShareBar';
export type { ShareBarProps, ShareSegment } from './ShareBar';
export { Meter } from './Meter';
export type { MeterProps, MeterTone } from './Meter';
export { ChartCard } from './ChartCard';
export type { ChartCardProps } from './ChartCard';
export { ChartLegend } from './ChartLegend';
export type { ChartLegendProps } from './ChartLegend';

export { CHART_SLOT_COUNT, chartColorVar, chartOnColorVar, createSeriesColorMemory, pinSeriesColors, resolveChartColor } from './colors';
export type { SeriesColorMemory } from './colors';
export { chartTable } from './table';
export type { ChartTable } from './table';
export {
  axisAware,
  bandCenter,
  barGeometry,
  formatAxis,
  formatAxisOMR,
  formatCompact,
  formatValue,
  labelStride,
  pointPosition,
  valueScale,
} from './scale';
export type { AxisAwareFormat, ValueScale, ValueScaleOptions } from './scale';
