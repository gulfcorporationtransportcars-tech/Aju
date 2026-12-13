/** Chart cards of the analytics screen. Every chart sits in a `ChartCard` with its table twin. */
import { useMemo, type ReactNode } from 'react';
import {
  BarChart,
  ChartCard,
  HeatmapChart,
  LineChart,
  Meter,
  ShareBar,
  chartTable,
  formatAxisOMR,
  type ChartDatum,
  type ChartSeries,
} from '@/core/charts';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { ratioPct } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import { EmptyState, KeyValue, LinkButton, Money, Panel } from '@/core/ui';
import {
  FOOD_COST_TARGET_PCT,
  ORDER_MODE_LABELS,
  WASTAGE_REASON_LABELS,
  WEEKDAY_LABELS,
  type CategorySales,
  type HourSales,
  type ItemSales,
  type MenuCategory,
  type ModeSales,
  type PeakHours,
  type WastageSummary,
} from '@/sectors/restaurant/data';
import { barValueOMR, foodCostTone, hourLabel, hourWindow, type Adjustments, type CategoryFoodCost, type DailyRow } from '../lib';
import { COUNTS, an } from '../messages';
import { countText } from './shared';

/** `2026-12-13` → `13/12`: a day on a chart axis. */
const axisDay = (date: ISODate): string => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/* --------------------------------- revenue -------------------------------- */

/** Net sales per day of the period — or per hour when the period is today alone. */
export function RevenueCard({ rows, hourly, className }: { rows: readonly DailyRow[]; hourly: readonly HourSales[] | null; className?: string }) {
  const { tr, money, num, date } = useI18n();
  const series: ChartSeries[] = [{ id: 'net', label: tr(an.netSales) }];

  if (hourly) {
    const window = hourWindow([hourly.map((row) => row.net), hourly.map((row) => row.orders)]);
    const hours = hourly.slice(window.from, window.to + 1);
    const data: ChartDatum[] = hours.map((row) => ({ label: hourLabel(row.hour), values: { net: row.net } }));
    return (
      <ChartCard
        title={tr(an.hourlyTitle)}
        subtitle={tr(an.hourlySubtitle)}
        table={{ headers: [tr(an.hour), tr(an.receipts), tr(an.netSales)], rows: hours.map((row) => [hourLabel(row.hour), num(row.orders), money(row.net)]) }}
        className={className}
      >
        <BarChart data={data} series={series} valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(an.hourlyAria)} height={280} />
      </ChartCard>
    );
  }

  const data: ChartDatum[] = rows.map((row) => ({ key: row.date, label: axisDay(row.date), values: { net: row.net } }));
  return (
    <ChartCard
      title={tr(an.dailyTitle)}
      subtitle={tr(an.dailySubtitle)}
      table={{ headers: [tr(an.day), tr(an.receipts), tr(an.netSales)], rows: rows.map((row) => [date(row.date), num(row.orders), money(row.net)]) }}
      footer={rows.some((row) => row.net < 0) ? tr(an.refundNote) : undefined}
      className={className}
    >
      <BarChart data={data} series={series} valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(an.dailyAria)} height={280} />
    </ChartCard>
  );
}

/** Net sales per receipt, day by day. Days without receipts have no point. */
export function TicketTrendCard({ rows, widenedTo, className }: { rows: readonly DailyRow[]; widenedTo: number | null; className?: string }) {
  const { tr, money, lang } = useI18n();
  const series: ChartSeries[] = [{ id: 'ticket', label: tr(an.ticketTitle) }];
  const data: ChartDatum[] = rows.map((row) => {
    const values: Record<string, number> = {};
    if (row.averageTicket !== null) values.ticket = row.averageTicket;
    return { key: row.date, label: axisDay(row.date), values };
  });
  return (
    <ChartCard
      title={tr(an.ticketTitle)}
      subtitle={tr(an.ticketSubtitle)}
      table={chartTable(data, series, { categoryHeader: tr(an.day), format: money })}
      footer={widenedTo ? tr(an.widened, { days: countText(widenedTo, COUNTS.days, lang) }) : undefined}
      className={className}
    >
      <LineChart data={data} series={series} area valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(an.ticketAria)} height={280} />
    </ChartCard>
  );
}

/* ------------------------------- best sellers ------------------------------ */

export interface TopDishesCardProps {
  by: 'qty' | 'revenue';
  items: readonly ItemSales[];
  categories: readonly MenuCategory[];
  /** Net sales of the whole period, for each dish's share. */
  periodNet: Baisa;
  className?: string;
}

/** The ten best sellers as horizontal bars, by portions sold or by net sales. */
export function TopDishesCard({ by, items, categories, periodNet, className }: TopDishesCardProps) {
  const { tr, L, money, num, pct } = useI18n();
  const byQty = by === 'qty';
  const series: ChartSeries[] = [{ id: 'value', label: tr(byQty ? an.portions : an.revenue) }];
  const data: ChartDatum[] = items.map((item) => ({ key: item.itemId, label: L(item), values: { value: byQty ? item.qty : item.net } }));
  const categoryName = (id: string) => {
    const category = categories.find((candidate) => candidate.id === id);
    return category ? L(category) : '—';
  };
  return (
    <ChartCard
      title={tr(byQty ? an.topQtyTitle : an.topRevenueTitle)}
      subtitle={tr(byQty ? an.topQtySubtitle : an.topRevenueSubtitle)}
      table={{
        headers: [tr(an.dish), tr(an.category), tr(an.qty), tr(an.revenue), tr(an.share)],
        rows: items.map((item) => [L(item), categoryName(item.categoryId), num(item.qty), money(item.net), periodNet > 0 ? pct(ratioPct(item.net, periodNet)) : '—']),
      }}
      className={className}
    >
      <BarChart
        data={data}
        series={series}
        orientation="horizontal"
        showValues
        valueFormat={byQty ? undefined : barValueOMR}
        tooltipFormat={byQty ? (value) => num(value) : money}
        ariaLabel={tr(byQty ? an.topQtyAria : an.topRevenueAria)}
      />
    </ChartCard>
  );
}

/* --------------------------------- food cost ------------------------------- */

/** Food cost % per day with the target as a flat line. Days without net sales have no point. */
export function CostTrendCard({ rows, widenedTo, className }: { rows: readonly DailyRow[]; widenedTo: number | null; className?: string }) {
  const { tr, pct, lang } = useI18n();
  const series: ChartSeries[] = [
    { id: 'cost', label: tr(an.costSeries) },
    { id: 'target', label: tr(an.targetSeries, { pct: ltr(pct(FOOD_COST_TARGET_PCT, 0)) }), color: 'neutral' },
  ];
  const data: ChartDatum[] = rows.map((row) => ({
    key: row.date,
    label: axisDay(row.date),
    values: { ...(row.foodCostPct === null ? {} : { cost: row.foodCostPct }), target: FOOD_COST_TARGET_PCT },
  }));
  return (
    <ChartCard
      title={tr(an.costTrendTitle)}
      subtitle={tr(an.costTrendSubtitle)}
      legend={series}
      table={chartTable(data, series, { categoryHeader: tr(an.day), format: (value) => pct(value) })}
      footer={widenedTo ? tr(an.widened, { days: countText(widenedTo, COUNTS.days, lang) }) : undefined}
      className={className}
    >
      <LineChart data={data} series={series} valueFormat={(value) => pct(value, 0)} tooltipFormat={(value) => pct(value)} ariaLabel={tr(an.costTrendAria)} height={280} />
    </ChartCard>
  );
}

/** Food cost % of each menu category as meters against the target. */
export function CostByCategoryCard({ rows, className }: { rows: readonly CategoryFoodCost[]; className?: string }) {
  const { tr, L, money, pct } = useI18n();
  const { path } = useWorkspace();
  return (
    <ChartCard
      title={tr(an.costCategoryTitle)}
      subtitle={tr(an.costCategorySubtitle)}
      actions={
        <LinkButton to={path('recipes')} size="sm" variant="ghost">
          {tr(an.seeRecipes)}
        </LinkButton>
      }
      table={{
        headers: [tr(an.category), tr(an.netSales), tr(an.recipeCost), tr(an.costPct)],
        rows: rows.map((row) => [L(row), money(row.net), money(row.cost), row.pct === null ? '—' : pct(row.pct)]),
      }}
      footer={tr(an.targetSeries, { pct: ltr(pct(FOOD_COST_TARGET_PCT, 0)) })}
      className={className}
    >
      <div className="flex flex-col gap-4 py-1">
        {rows.map((row) =>
          row.pct === null ? (
            <div key={row.categoryId} className="flex items-baseline justify-between gap-3 text-xs">
              <span className="text-ink-2">{L(row)}</span>
              <span className="text-ink-3">{tr(an.noSalesInCategory)}</span>
            </div>
          ) : (
            <Meter
              key={row.categoryId}
              size="sm"
              label={L(row)}
              value={row.pct}
              target={FOOD_COST_TARGET_PCT}
              valueLabel={pct(row.pct)}
              targetLabel={pct(FOOD_COST_TARGET_PCT, 0)}
              tone={foodCostTone(row.pct, FOOD_COST_TARGET_PCT)}
            />
          ),
        )}
      </div>
    </ChartCard>
  );
}

/* ----------------------------------- mix ----------------------------------- */

export function ModeMixCard({ modes, className }: { modes: readonly ModeSales[]; className?: string }) {
  const { tr, money, num, pct } = useI18n();
  return (
    <ChartCard
      title={tr(an.modesTitle)}
      subtitle={tr(an.mixSubtitle)}
      table={{
        headers: [tr(an.mode), tr(an.receipts), tr(an.netSales), tr(an.share)],
        rows: modes.map((row) => [tr(ORDER_MODE_LABELS[row.mode]), num(row.orders), money(row.net), pct(row.sharePct)]),
      }}
      className={className}
    >
      <ShareBar segments={modes.map((row) => ({ id: row.mode, label: tr(ORDER_MODE_LABELS[row.mode]), value: row.net }))} valueFormat={money} ariaLabel={tr(an.modesAria)} height={24} />
    </ChartCard>
  );
}

export function CategoryMixCard({ categories, className }: { categories: readonly CategorySales[]; className?: string }) {
  const { tr, L, money, num, pct } = useI18n();
  return (
    <ChartCard
      title={tr(an.categoriesTitle)}
      subtitle={tr(an.mixSubtitle)}
      table={{
        headers: [tr(an.category), tr(an.qty), tr(an.netSales), tr(an.share)],
        rows: categories.map((row) => [L(row), num(row.qty), money(row.net), pct(row.sharePct)]),
      }}
      className={className}
    >
      <ShareBar segments={categories.map((row) => ({ id: row.categoryId, label: L(row), value: row.net }))} valueFormat={money} ariaLabel={tr(an.categoriesAria)} height={24} />
    </ChartCard>
  );
}

/* --------------------------------- peak hours ------------------------------ */

export type PeakMetric = 'orders' | 'revenue';

/** Weekday × hour heatmap of an average day: receipts or net sales per hour. */
export function PeakCard({ peak, metric, className }: { peak: PeakHours; metric: PeakMetric; className?: string }) {
  const { tr, lang, money, num, date } = useI18n();
  const view = useMemo(() => {
    const window = hourWindow(peak.orders);
    const hours = Array.from({ length: window.to - window.from + 1 }, (_, index) => window.from + index);
    const source = metric === 'orders' ? peak.averageOrders : peak.revenue.map((row) => row.map((value) => Math.round(value / peak.weeks)));
    return { hours, values: source.map((row) => hours.map((hour) => row[hour] ?? 0)) };
  }, [peak, metric]);
  const format = metric === 'orders' ? (value: number) => num(value, 1) : (value: number) => money(Math.round(value));
  const weekdays = WEEKDAY_LABELS.map((label) => tr(label));
  const range = tr(an.periodRange, { from: date(peak.period.from), to: date(peak.period.to) });
  const busiest = peak.peak;

  return (
    <ChartCard
      title={tr(an.peakTitle)}
      subtitle={tr(metric === 'orders' ? an.peakSubtitleOrders : an.peakSubtitleRevenue, { range })}
      table={{
        headers: [tr(an.weekday), ...view.hours.map(hourLabel)],
        rows: view.values.map((row, weekday) => [weekdays[weekday]!, ...row.map(format)]),
      }}
      footer={
        busiest
          ? tr(an.peakBusiest, {
              weekday: weekdays[busiest.weekday]!,
              hour: ltr(hourLabel(busiest.hour)),
              orders: countText(Math.round(busiest.orders / peak.weeks), COUNTS.receipts, lang),
              revenue: money(Math.round(busiest.revenue / peak.weeks)),
            })
          : undefined
      }
      className={className}
    >
      <HeatmapChart
        rows={weekdays}
        columns={view.hours.map((hour) => String(hour).padStart(2, '0'))}
        values={view.values}
        valueFormat={format}
        cellHeight={30}
        legendLabel={{ low: tr(an.quiet), high: tr(an.busy) }}
        ariaLabel={tr(an.peakAria)}
      />
    </ChartCard>
  );
}

/* --------------------------- discounts, voids, wastage --------------------- */

/** Discounts, cancellations and refunds totalled from the shifts of the period. */
export function AdjustmentsPanel({ adjustments, className }: { adjustments: Adjustments; className?: string }) {
  const { tr, lang } = useI18n();
  const { path } = useWorkspace();
  const counted = (count: number, text: string) => (count > 0 ? <span className="text-[13px] text-ink-2">{text}</span> : null);
  const row = (amount: Baisa, note: ReactNode) => (
    <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
      {note}
      <Money value={amount} />
    </span>
  );
  return (
    <Panel
      title={tr(an.adjustTitle)}
      subtitle={adjustments.shifts > 0 ? tr(an.adjustSubtitle, { shifts: countText(adjustments.shifts, COUNTS.shifts, lang) }) : undefined}
      actions={
        <LinkButton to={path('orders')} size="sm" variant="ghost">
          {tr(an.seeOrders)}
        </LinkButton>
      }
      className={className}
    >
      {adjustments.shifts === 0 ? (
        <p className="text-sm text-ink-2">{tr(an.adjustNoShifts)}</p>
      ) : (
        <KeyValue
          columns={1}
          items={[
            {
              label: tr(an.discounts),
              value: row(adjustments.discounts, counted(adjustments.discountCount, tr(an.onReceipts, { n: countText(adjustments.discountCount, COUNTS.receipts, lang) }))),
            },
            {
              label: tr(an.cancelledOrders),
              value: row(adjustments.voidedOrders.amount, counted(adjustments.voidedOrders.count, countText(adjustments.voidedOrders.count, COUNTS.times, lang))),
            },
            {
              label: tr(an.voidedLines),
              value: row(adjustments.voidedLines.amount, counted(adjustments.voidedLines.count, countText(adjustments.voidedLines.count, COUNTS.times, lang))),
            },
            {
              label: tr(an.refunds),
              value: row(adjustments.refunds.total, counted(adjustments.refunds.count, countText(adjustments.refunds.count, COUNTS.times, lang))),
            },
          ]}
        />
      )}
    </Panel>
  );
}

/** What was written off in the period by reason, and how it compares with net sales. */
export function WastageCard({ summary, periodNet, className }: { summary: WastageSummary; periodNet: Baisa; className?: string }) {
  const { tr, money, num, pct } = useI18n();
  const { path } = useWorkspace();
  // The register's reasons plus the food of refunded receipts: together the ledger's wastage line.
  const segments = [
    ...summary.byReason.filter((row) => row.cost > 0).map((row) => ({ id: row.reason, label: tr(WASTAGE_REASON_LABELS[row.reason]), value: row.cost })),
    ...(summary.refunds.cost > 0 ? [{ id: 'refunds', label: tr(an.refundedFood), value: summary.refunds.cost }] : []),
  ];
  const any = summary.count > 0 || summary.refunds.count > 0;
  return (
    <ChartCard
      title={tr(an.wastageTitle)}
      subtitle={tr(an.wastageSubtitle)}
      actions={
        <LinkButton to={path('wastage')} size="sm" variant="ghost">
          {tr(an.seeWastage)}
        </LinkButton>
      }
      table={
        any
          ? {
              headers: [tr(an.reason), tr(an.entries), tr(an.cost)],
              rows: [
                ...summary.byReason.map((row) => [tr(WASTAGE_REASON_LABELS[row.reason]), num(row.count), money(row.cost)]),
                ...(summary.refunds.count > 0 ? [[tr(an.refundedFood), num(summary.refunds.count), money(summary.refunds.cost)]] : []),
              ],
            }
          : undefined
      }
      footer={
        any ? (
          <span className="flex flex-wrap gap-x-3">
            <span>{tr(an.wastageHint, { amount: money(summary.total) })}</span>
            {periodNet > 0 ? <span>{tr(an.wastageOfSales, { pct: ltr(pct(ratioPct(summary.total, periodNet))) })}</span> : null}
          </span>
        ) : undefined
      }
      className={className}
    >
      {!any ? (
        <EmptyState title={tr(an.wastageEmpty)} className="py-6" />
      ) : (
        <ShareBar segments={segments} valueFormat={money} ariaLabel={tr(an.wastageAria)} height={24} />
      )}
    </ChartCard>
  );
}
