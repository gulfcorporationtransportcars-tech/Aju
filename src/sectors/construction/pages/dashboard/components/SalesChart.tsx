/** Counter and wholesale sales of the last 14 days as stacked bars, with the same figures as a table. */
import { useMemo } from 'react';
import { BarChart, ChartCard, formatAxisOMR, type ChartDatum, type ChartSeries, type ChartTable } from '@/core/charts';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { vocab, type DailySales } from '@/sectors/construction/data';
import { dayLabel, inlineMoney, salesPeriodTotals } from '../lib';
import { m } from '../messages';

export function SalesChart({ days, className }: { days: readonly DailySales[]; className?: string }) {
  const { tr, money, month, date, num } = useI18n();

  const series = useMemo<ChartSeries[]>(
    () => [
      { id: 'counter', label: tr(m.seriesCounter) },
      { id: 'wholesale', label: tr(m.seriesWholesale) },
    ],
    [tr],
  );
  const data = useMemo<ChartDatum[]>(
    () => days.map((day) => ({ key: day.date, label: dayLabel(day.date, month), values: { counter: day.counter, wholesale: day.wholesale } })),
    [days, month],
  );
  const totals = useMemo(() => salesPeriodTotals(days), [days]);
  const table = useMemo<ChartTable>(
    () => ({
      headers: [tr(m.colDay), tr(m.seriesCounter), tr(m.seriesWholesale), tr(common.total), tr(vocab.invoices)],
      rows: [
        ...days.map((day) => [date(day.date, 'medium'), money(day.counter), money(day.wholesale), money(day.total), num(day.counterCount + day.wholesaleCount)]),
        [tr(common.total), money(totals.counter), money(totals.wholesale), money(totals.total), num(totals.invoices)],
      ],
    }),
    [days, totals, tr, date, money, num],
  );

  return (
    <ChartCard
      title={tr(m.salesChartTitle)}
      subtitle={tr(m.salesChartSubtitle)}
      legend={series}
      table={table}
      className={className}
      footer={
        totals.total > 0
          ? tr(m.salesChartFooter, {
              counter: inlineMoney(money(totals.counter)),
              wholesale: inlineMoney(money(totals.wholesale)),
              total: inlineMoney(money(totals.total)),
              n: num(totals.invoices),
            })
          : tr(m.salesChartEmpty)
      }
    >
      <BarChart
        data={totals.total > 0 ? data : []}
        series={series}
        mode="stacked"
        height={280}
        valueFormat={formatAxisOMR}
        tooltipFormat={money}
        ariaLabel={tr(m.salesChartAria)}
      />
    </ChartCard>
  );
}
