/** Closing stock of a SKU for each of the last 30 days against its minimum, with what came in and went out as a table. */
import { useMemo } from 'react';
import { ChartCard, LineChart, formatAxis, type ChartDatum, type ChartSeries, type ChartTable } from '@/core/charts';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { roundQty, unitLabels, vocab, type Sku } from '@/sectors/construction/data';
import { dayLabel, qtyText } from '../lib';
import { m } from '../messages';

export interface StockDay {
  date: string;
  balance: number;
  qtyIn: number;
  qtyOut: number;
}

export function StockTrend({ sku, days, className }: { sku: Sku; days: readonly StockDay[]; className?: string }) {
  const { tr, month, date } = useI18n();
  const base = tr(unitLabels[sku.baseUnit]);
  const hasMinimum = sku.minStock > 0;

  const series = useMemo<ChartSeries[]>(
    () => [{ id: 'balance', label: tr(vocab.onHand) }, ...(hasMinimum ? [{ id: 'minimum', label: tr(vocab.minStock), color: 'neutral' as const }] : [])],
    [tr, hasMinimum],
  );
  const data = useMemo<ChartDatum[]>(
    () =>
      days.map((day) => ({
        key: day.date,
        label: dayLabel(day.date, month),
        values: { balance: day.balance, ...(hasMinimum ? { minimum: sku.minStock } : {}) },
      })),
    [days, month, hasMinimum, sku.minStock],
  );
  const totals = useMemo(
    () => ({ qtyIn: roundQty(days.reduce((sum, day) => sum + day.qtyIn, 0)), qtyOut: roundQty(days.reduce((sum, day) => sum + day.qtyOut, 0)) }),
    [days],
  );
  const table = useMemo<ChartTable>(
    () => ({
      headers: [tr(common.date), tr(m.colIn), tr(m.colOut), tr(common.balance)],
      rows: [...days].reverse().map((day) => [date(day.date, 'medium'), qtyText(day.qtyIn), qtyText(day.qtyOut), qtyText(day.balance)]),
    }),
    [days, tr, date],
  );

  return (
    <ChartCard
      title={tr(m.trendTitle)}
      subtitle={tr(m.trendSubtitle, { unit: base })}
      legend={hasMinimum ? series : undefined}
      table={table}
      className={className}
      footer={tr(m.trendFooter, { qtyIn: ltr(qtyText(totals.qtyIn)), qtyOut: ltr(qtyText(totals.qtyOut)), unit: base })}
    >
      <LineChart
        data={data}
        series={series}
        area={!hasMinimum}
        height={220}
        valueFormat={formatAxis}
        tooltipFormat={qtyText}
        endLabels={false}
        ariaLabel={tr(m.trendAria, { code: sku.code })}
      />
    </ChartCard>
  );
}
