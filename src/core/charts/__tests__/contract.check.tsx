/**
 * Compile-time contract of the chart kit (brief F2).
 *
 * This file is never run and never bundled — it only has to TYPE-CHECK
 * (`npx tsc --noEmit -p tsconfig.core.json`). It uses every export and every
 * prop the contract promises, with the exact types the contract gives them,
 * so renaming an export, dropping a prop or narrowing a type breaks the build
 * here before it breaks a sector screen. `@ts-expect-error` lines pin down
 * what must NOT compile.
 */
import type { JSX, ReactNode } from 'react';
import {
  BarChart,
  ChartCard,
  ChartLegend,
  HeatmapChart,
  LineChart,
  Meter,
  ShareBar,
  Sparkline,
  chartColorVar,
  type BarChartProps,
  type ChartCardProps,
  type ChartColor,
  type ChartDatum,
  type ChartLegendProps,
  type ChartSeries,
  type HeatmapChartProps,
  type LineChartProps,
  type MeterProps,
  type ShareBarProps,
  type SparklineProps,
} from '../index';

/* ----------------------------- type utilities ----------------------------- */

/** `true` only when `Actual` is assignable to `Expected` AND `Expected` to `Actual`. */
type Same<Actual, Expected> = [Actual] extends [Expected] ? ([Expected] extends [Actual] ? true : false) : false;
/** `true` only when a value of type `Given` can be passed where `Wanted` is expected. */
type Accepts<Wanted, Given> = [Given] extends [Wanted] ? true : false;
/** The keys of `T` that are optional. */
type OptionalKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T];
type RequiredKeys<T> = Exclude<keyof T, OptionalKeys<T>>;
/** Compiles only for `true`: a failed comparison is `false`, which the constraint rejects. */
const ok = <T extends true>(): T => true as T;

/* ------------------------------- data shapes ------------------------------ */

export const colors = [
  ok<Same<ChartColor, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 'accent' | 'good' | 'warn' | 'bad' | 'neutral'>>(),
  ok<Same<ChartSeries, { id: string; label: string; color?: ChartColor }>>(),
  ok<Same<ChartDatum, { label: string; values: Record<string, number>; key?: string }>>(),
];

const slot: ChartColor = 8;
// @ts-expect-error — there are exactly eight categorical slots; a ninth colour does not exist
const ninth: ChartColor = 9;
// @ts-expect-error — only the documented names are colours
const unknownName: ChartColor = 'primary';

const series: readonly ChartSeries[] = [
  { id: 'revenue', label: 'Freight revenue' },
  { id: 'fuel', label: 'Fuel', color: 2 },
  { id: 'target', label: 'Target', color: 'neutral' },
];
const data: readonly ChartDatum[] = [
  { label: 'Jan', values: { revenue: 42_000, fuel: 11_000 } },
  { label: 'Feb', key: '2026-02', values: { revenue: 51_500, fuel: 12_400 } },
];
const format = (v: number): string => String(v);

/* ---------------------------- required / optional -------------------------- */

export const requiredProps = [
  ok<Same<RequiredKeys<BarChartProps>, 'data' | 'series' | 'ariaLabel'>>(),
  ok<Same<RequiredKeys<LineChartProps>, 'data' | 'series' | 'ariaLabel'>>(),
  ok<Same<RequiredKeys<SparklineProps>, 'values' | 'ariaLabel'>>(),
  ok<Same<RequiredKeys<HeatmapChartProps>, 'rows' | 'columns' | 'values' | 'ariaLabel'>>(),
  ok<Same<RequiredKeys<ShareBarProps>, 'segments' | 'ariaLabel'>>(),
  ok<Same<RequiredKeys<MeterProps>, 'value' | 'label'>>(),
  ok<Same<RequiredKeys<ChartCardProps>, 'title' | 'children'>>(),
  ok<Same<RequiredKeys<ChartLegendProps>, 'series'>>(),
];

/* ------------------------------ prop by prop ------------------------------ */

export const propTypes = [
  // BarChart
  ok<Accepts<BarChartProps['data'], readonly ChartDatum[]>>(),
  ok<Accepts<BarChartProps['series'], readonly ChartSeries[]>>(),
  ok<Same<BarChartProps['mode'], 'grouped' | 'stacked' | undefined>>(),
  ok<Same<BarChartProps['orientation'], 'vertical' | 'horizontal' | undefined>>(),
  ok<Same<BarChartProps['height'], number | undefined>>(),
  ok<Accepts<BarChartProps['valueFormat'], (v: number) => string>>(),
  ok<Accepts<BarChartProps['tooltipFormat'], (v: number) => string>>(),
  ok<Same<BarChartProps['ariaLabel'], string>>(),
  ok<Same<BarChartProps['showValues'], boolean | undefined>>(),
  ok<Same<BarChartProps['maxBars'], number | undefined>>(),
  ok<Same<BarChartProps['className'], string | undefined>>(),
  ok<Accepts<BarChartProps['onSelect'], (datum: ChartDatum) => void>>(),
  // LineChart
  ok<Accepts<LineChartProps['data'], readonly ChartDatum[]>>(),
  ok<Accepts<LineChartProps['series'], readonly ChartSeries[]>>(),
  ok<Same<LineChartProps['area'], boolean | undefined>>(),
  ok<Same<LineChartProps['height'], number | undefined>>(),
  ok<Accepts<LineChartProps['valueFormat'], (v: number) => string>>(),
  ok<Accepts<LineChartProps['tooltipFormat'], (v: number) => string>>(),
  ok<Same<LineChartProps['ariaLabel'], string>>(),
  ok<Same<LineChartProps['yMin'], number | undefined>>(),
  ok<Same<LineChartProps['className'], string | undefined>>(),
  // Sparkline
  ok<Accepts<SparklineProps['values'], readonly number[]>>(),
  ok<Same<SparklineProps['color'], ChartColor | undefined>>(),
  ok<Same<SparklineProps['width'], number | undefined>>(),
  ok<Same<SparklineProps['height'], number | undefined>>(),
  ok<Same<SparklineProps['ariaLabel'], string>>(),
  ok<Same<SparklineProps['area'], boolean | undefined>>(),
  ok<Same<SparklineProps['className'], string | undefined>>(),
  // HeatmapChart
  ok<Accepts<HeatmapChartProps['rows'], readonly string[]>>(),
  ok<Accepts<HeatmapChartProps['columns'], readonly string[]>>(),
  ok<Accepts<HeatmapChartProps['values'], readonly (readonly number[])[]>>(),
  ok<Accepts<HeatmapChartProps['valueFormat'], (v: number) => string>>(),
  ok<Same<HeatmapChartProps['ariaLabel'], string>>(),
  ok<Same<HeatmapChartProps['cellHeight'], number | undefined>>(),
  ok<Same<HeatmapChartProps['className'], string | undefined>>(),
  ok<Same<HeatmapChartProps['legendLabel'], { low: string; high: string } | undefined>>(),
  // ShareBar
  ok<Accepts<ShareBarProps['segments'], readonly { id: string; label: string; value: number; color?: ChartColor }[]>>(),
  ok<Accepts<ShareBarProps['valueFormat'], (v: number) => string>>(),
  ok<Same<ShareBarProps['ariaLabel'], string>>(),
  ok<Same<ShareBarProps['height'], number | undefined>>(),
  ok<Same<ShareBarProps['showLegend'], boolean | undefined>>(),
  ok<Same<ShareBarProps['className'], string | undefined>>(),
  // Meter
  ok<Same<MeterProps['value'], number>>(),
  ok<Same<MeterProps['max'], number | undefined>>(),
  ok<Same<MeterProps['target'], number | undefined>>(),
  ok<Same<MeterProps['label'], string>>(),
  ok<Same<MeterProps['valueLabel'], string | undefined>>(),
  ok<Same<MeterProps['tone'], 'accent' | 'good' | 'warn' | 'bad' | undefined>>(),
  ok<Same<MeterProps['size'], 'sm' | 'md' | undefined>>(),
  ok<Same<MeterProps['className'], string | undefined>>(),
  // ChartCard
  ok<Same<ChartCardProps['title'], string>>(),
  ok<Same<ChartCardProps['subtitle'], string | undefined>>(),
  ok<Same<ChartCardProps['actions'], ReactNode>>(),
  ok<Same<ChartCardProps['children'], ReactNode>>(),
  ok<Accepts<ChartCardProps['legend'], readonly ChartSeries[]>>(),
  ok<Accepts<ChartCardProps['table'], { headers: readonly string[]; rows: readonly (readonly (string | number)[])[] }>>(),
  ok<Same<ChartCardProps['className'], string | undefined>>(),
  ok<Same<ChartCardProps['footer'], ReactNode>>(),
  // ChartLegend
  ok<Accepts<ChartLegendProps['series'], readonly ChartSeries[]>>(),
  ok<Same<ChartLegendProps['className'], string | undefined>>(),
];

/* --------------------------- function signatures --------------------------- */

const colorVar: (color: ChartColor | undefined, index: number) => string = chartColorVar;
const bar: (props: BarChartProps) => JSX.Element = BarChart;
const line: (props: LineChartProps) => JSX.Element = LineChart;
const spark: (props: SparklineProps) => JSX.Element = Sparkline;
const heat: (props: HeatmapChartProps) => JSX.Element = HeatmapChart;
const share: (props: ShareBarProps) => JSX.Element = ShareBar;
const meter: (props: MeterProps) => JSX.Element = Meter;
const card: (props: ChartCardProps) => JSX.Element = ChartCard;
// A legend with no series renders nothing, so its return type also admits `null`.
const legend: (props: ChartLegendProps) => JSX.Element | null = ChartLegend;
export const signatures = [colorVar, bar, line, spark, heat, share, meter, card, legend, slot, ninth, unknownName];

/* ------------------------- every prop, as a caller ------------------------- */

export function ContractUsage(): JSX.Element {
  return (
    <ChartCard
      title="Freight revenue and fuel spend"
      subtitle="Last 12 months"
      actions={<button type="button">Export</button>}
      legend={series}
      table={{ headers: ['Month', 'Revenue'], rows: [['Jan', 42_000], ['Feb', '51,500.000']] }}
      className="col-span-2"
      footer="Source: group ledger"
    >
      <BarChart
        data={data}
        series={series}
        mode="stacked"
        orientation="horizontal"
        height={240}
        valueFormat={format}
        tooltipFormat={format}
        ariaLabel="Revenue and fuel by month"
        showValues
        maxBars={8}
        className="mt-2"
        onSelect={(datum) => void datum.label}
      />
      <BarChart data={data} series={series} mode="grouped" orientation="vertical" ariaLabel="Minimal" />
      <LineChart data={data} series={series} area height={200} valueFormat={format} tooltipFormat={format} ariaLabel="Daily revenue" yMin={80} className="mt-2" />
      <Sparkline values={[3, 5, 4, 8]} color="accent" width={96} height={32} ariaLabel="Trips over 12 weeks" area className="ms-2" />
      <Sparkline values={[3, 5]} color={chartColorVar(1, 0) === '' ? 1 : 2} ariaLabel="Minimal" />
      <HeatmapChart
        rows={['Sun', 'Mon']}
        columns={['08:00', '09:00']}
        values={[
          [1, 2],
          [3, 4],
        ]}
        valueFormat={format}
        ariaLabel="Peak hours"
        cellHeight={24}
        className="mt-2"
        legendLabel={{ low: 'Quiet', high: 'Busy' }}
      />
      <ShareBar
        segments={[
          { id: 'dine', label: 'Dine-in', value: 60 },
          { id: 'take', label: 'Takeaway', value: 40, color: 'neutral' },
        ]}
        valueFormat={format}
        ariaLabel="Sales by channel"
        height={28}
        showLegend={false}
        className="mt-2"
      />
      <Meter value={78} max={100} target={85} label="Fleet utilisation" valueLabel="78%" tone="warn" size="sm" className="mt-2" />
      <Meter value={31} label="Minimal" />
      <ChartLegend series={series} className="mt-2" />

      {/* what must not compile */}
      {/* @ts-expect-error — every chart needs an accessible name */}
      <BarChart data={data} series={series} />
      {/* @ts-expect-error — every chart needs an accessible name */}
      <LineChart data={data} series={series} />
      {/* @ts-expect-error — every chart needs an accessible name */}
      <Sparkline values={[1, 2]} />
      {/* @ts-expect-error — every chart needs an accessible name */}
      <HeatmapChart rows={[]} columns={[]} values={[]} />
      {/* @ts-expect-error — every chart needs an accessible name */}
      <ShareBar segments={[]} />
      {/* @ts-expect-error — a meter is named by its label */}
      <Meter value={1} />
      {/* @ts-expect-error — there is no second value axis: one chart, one scale */}
      <LineChart data={data} series={series} ariaLabel="x" secondaryAxis />
      {/* @ts-expect-error — bars are grouped or stacked, nothing else */}
      <BarChart data={data} series={series} ariaLabel="x" mode="overlay" />
      {/* @ts-expect-error — `neutral` is not a meter tone: a tone states a status or stays the accent */}
      <Meter value={1} label="x" tone="neutral" />
    </ChartCard>
  );
}
