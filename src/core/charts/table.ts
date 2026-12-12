/** Build the table-view twin of a categorical chart — the accessible equivalent every chart ships with. */
import { formatValue } from './scale';
import type { ChartDatum, ChartSeries, ValueFormat } from './types';

export interface ChartTable {
  headers: readonly string[];
  rows: readonly (readonly (string | number)[])[];
}

/**
 * `{ headers, rows }` for `ChartCard`'s `table` prop from the same `data` and
 * `series` a BarChart / LineChart takes. Pass the chart's `tooltipFormat` as
 * `format` so the table shows the same precision as the tooltip.
 */
export function chartTable(
  data: readonly ChartDatum[],
  series: readonly ChartSeries[],
  options: { categoryHeader: string; format?: ValueFormat; total?: string },
): ChartTable {
  const { categoryHeader, format = formatValue, total } = options;
  const cell = (datum: ChartDatum, id: string): number | null => {
    const v = datum.values[id];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  return {
    headers: [categoryHeader, ...series.map((s) => s.label), ...(total ? [total] : [])],
    rows: data.map((datum) => {
      const values = series.map((s) => cell(datum, s.id));
      return [
        datum.label,
        ...values.map((v) => (v === null ? '—' : format(v))),
        ...(total ? [format(values.reduce<number>((sum, v) => sum + (v ?? 0), 0))] : []),
      ];
    }),
  };
}
