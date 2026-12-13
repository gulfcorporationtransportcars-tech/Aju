/**
 * The dashboard's chart. Finance roles see fuel spend against freight revenue
 * by month from the group ledger, with a fiscal-year selector; the other roles
 * see deliveries per day (on time and late) instead, since revenue is not theirs.
 */
import { useMemo, useState } from 'react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { BarChart, ChartCard, chartTable, formatAxisOMR, type ChartDatum, type ChartSeries, type ChartTable } from '@/core/charts';
import type { LedgerEntry } from '@/core/ledger';
import type { ISODate } from '@/core/types';
import { SegmentedControl } from '@/core/ui';
import { terms } from '@/sectors/logistics/data';
import { chartFiscalYears, fuelRevenueYear, type DeliveryDay } from '../lib';
import { m } from '../messages';

type YearChoice = 'current' | 'previous';

export function FuelRevenueChart({ entries, today }: { entries: readonly LedgerEntry[]; today: ISODate }) {
  const { tr, money, month, pct } = useI18n();
  const [choice, setChoice] = useState<YearChoice>('current');
  const years = chartFiscalYears(today);
  const fy = years[choice];
  const year = useMemo(() => fuelRevenueYear(entries, fy, today), [entries, fy, today]);

  const series = useMemo<ChartSeries[]>(
    () => [
      { id: 'revenue', label: tr(m.freightRevenue) },
      { id: 'fuel', label: tr(m.fuelSpend) },
    ],
    [tr],
  );
  const data = useMemo<ChartDatum[]>(
    () =>
      year.months.map((row): ChartDatum => {
        // A month that has not started carries no value at all (not a zero bar).
        const values: Record<string, number> = {};
        if (row.revenue !== null) values.revenue = row.revenue;
        if (row.fuel !== null) values.fuel = row.fuel;
        return { key: row.month, label: month(row.month, 'narrow'), values };
      }),
    [year, month],
  );
  const table = useMemo<ChartTable>(
    () => ({
      headers: [tr(m.colMonth), tr(m.freightRevenue), tr(m.fuelSpend), tr(m.colFuelShare)],
      rows: year.months.map((row) => [
        month(row.month, 'long'),
        row.revenue === null ? '—' : money(row.revenue),
        row.fuel === null ? '—' : money(row.fuel),
        row.fuelPct === null ? '—' : pct(row.fuelPct, 1),
      ]),
    }),
    [year, tr, month, money, pct],
  );
  const hasData = year.revenue !== 0 || year.fuel !== 0;

  return (
    <div className="flex flex-col gap-3" data-testid="fuel-revenue-chart">
      <SegmentedControl<YearChoice>
        label={tr(common.fiscalYear)}
        size="sm"
        value={choice}
        onChange={setChoice}
        className="self-start"
        options={[
          { value: 'current', label: tr(m.fyCurrent, { fy: years.current }), testId: 'fy-current' },
          { value: 'previous', label: tr(m.fyPrevious, { fy: years.previous }), testId: 'fy-previous' },
        ]}
      />
      <ChartCard
        title={tr(m.chartTitle)}
        subtitle={tr(m.chartSubtitle, { fy })}
        legend={series}
        table={table}
        footer={
          hasData
            ? tr(m.chartFooter, {
                revenue: money(year.revenue),
                fuel: money(year.fuel),
                pct: year.fuelPct === null ? '—' : ltr(pct(year.fuelPct, 1)),
              })
            : tr(m.chartFooterEmpty)
        }
      >
        <BarChart
          data={hasData ? data : []}
          series={series}
          mode="grouped"
          height={280}
          valueFormat={formatAxisOMR}
          tooltipFormat={money}
          ariaLabel={tr(m.chartAria, { fy })}
        />
      </ChartCard>
    </div>
  );
}

export function DeliveriesChart({ days }: { days: readonly DeliveryDay[] }) {
  const { tr, month, num } = useI18n();
  const series = useMemo<ChartSeries[]>(
    () => [
      { id: 'onTime', label: tr(terms.onTime), color: 'good' },
      { id: 'late', label: tr(terms.late), color: 'bad' },
    ],
    [tr],
  );
  const data = useMemo<ChartDatum[]>(
    () =>
      days.map((day) => ({
        key: day.date,
        label: `${Number(day.date.slice(8, 10))} ${month(day.date.slice(0, 7), 'narrow')}`,
        values: { onTime: day.onTime, late: day.late },
      })),
    [days, month],
  );
  const delivered = days.reduce((sum, day) => sum + day.onTime + day.late, 0);
  const late = days.reduce((sum, day) => sum + day.late, 0);

  return (
    <ChartCard
      title={tr(m.deliveriesTitle)}
      subtitle={tr(m.deliveriesSubtitle)}
      legend={series}
      table={chartTable(data, series, { categoryHeader: tr(m.colDay), total: tr(common.total) })}
      footer={tr(m.deliveriesFooter, { delivered: num(delivered), late: num(late) })}
    >
      <BarChart data={delivered === 0 ? [] : data} series={series} mode="stacked" height={280} ariaLabel={tr(m.deliveriesAria)} />
    </ChartCard>
  );
}
