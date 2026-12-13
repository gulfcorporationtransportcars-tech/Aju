/**
 * Café analytics: sales, best sellers, food cost, the sales mix, the peak-hour heatmap, discounts and voids,
 * wastage, and the daily table with its CSV export.
 *
 * The period lives in the address bar (`?period=today|7d|30d|month|custom&from=&to=`), as do the heatmap's
 * metric and span (`?heat=revenue&weeks=4`) and the branch (`?branch=<id>`).
 */
import { useMemo, type ReactNode } from 'react';
import { Banknote, HandCoins, Percent, ReceiptText, Scale, Trash2 } from 'lucide-react';
import { addDays, omanWeekday, toOmanDate, todayISO } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { formatAmount, ratioPct } from '@/core/money';
import { useVat } from '@/core/settings';
import { DataTable, DateInput, Field, Money, PageHeader, Panel, SegmentedControl, StatTile, type Column } from '@/core/ui';
import {
  FOOD_COST_TARGET_PCT,
  WEEKDAY_LABELS,
  bestSellers,
  dailyRevenue,
  hourlyToday,
  inPeriod,
  menuEngineering,
  peakHours,
  rc,
  revenueOf,
  salesByCategory,
  salesByMode,
  shiftRunningTotals,
  useRestaurant,
  wastageSummary,
  type ShiftTotals,
} from '@/sectors/restaurant/data';
import {
  AdjustmentsPanel,
  CategoryMixCard,
  CostByCategoryCard,
  CostTrendCard,
  ModeMixCard,
  PeakCard,
  RevenueCard,
  TicketTrendCard,
  TopDishesCard,
  WastageCard,
  type PeakMetric,
} from './components/AnalyticsCharts';
import { BranchSelect, OtherBranchNote, countText, useBranchChoice } from './components/shared';
import {
  MAX_PERIOD_DAYS,
  categoryFoodCost,
  dailyRows,
  foodCostTone,
  parsePreset,
  periodDays,
  resolvePeriod,
  sumAdjustments,
  topByRevenue,
  trendPeriod,
  type DailyRow,
  type PeriodPreset,
} from './lib';
import { COUNTS, an } from './messages';

const TREND_MIN_DAYS = 7;

function Section({ title, note, controls, children }: { title: string; note?: string; controls?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          {note ? <p className="mt-0.5 max-w-3xl text-[13px] text-ink-2">{note}</p> : null}
        </div>
        {controls ? <div className="flex flex-wrap items-center gap-2">{controls}</div> : null}
      </div>
      {children}
    </section>
  );
}

export default function AnalyticsPage() {
  const { tr, lang, money, num, pct, date } = useI18n();
  useDocumentTitle(tr(an.title));
  const data = useRestaurant();
  const vat = useVat();
  const choice = useBranchChoice();
  const { branchId } = choice;
  const [params, patch] = useQueryParams();
  const today = todayISO();

  const preset = parsePreset(params.get('period'));
  const fromParam = params.get('from');
  const toParam = params.get('to');
  const period = useMemo(() => resolvePeriod(preset, fromParam, toParam, today), [preset, fromParam, toParam, today]);
  const days = periodDays(period);
  const metric: PeakMetric = params.get('heat') === 'revenue' ? 'revenue' : 'orders';
  const weeks = params.get('weeks') === '4' ? 4 : 8;

  const choosePreset = (next: PeriodPreset) => {
    // A custom period starts from the dates that were on screen.
    patch(next === 'custom' ? { period: next, from: period.from, to: period.to } : { period: next, from: '', to: '' });
  };

  const sales = useMemo(() => {
    const totals = revenueOf(data, period, branchId);
    const rows = dailyRows(dailyRevenue(data, days, branchId, period.to));
    const trend = trendPeriod(period, TREND_MIN_DAYS);
    const trendRows = trend.from === period.from ? rows : dailyRows(dailyRevenue(data, periodDays(trend), branchId, trend.to));
    const sellers = bestSellers(data, period, 500, branchId);
    const categories = salesByCategory(data, period, branchId);
    const engineering = menuEngineering(data, period, branchId, { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, menuPricesIncludeVat: vat.menuPricesIncludeVat });
    const shifts = data.shifts
      .filter((shift) => shift.branchId === branchId && inPeriod(toOmanDate(shift.openedAt), period))
      .map((shift) => shiftRunningTotals(data, shift.id))
      .filter((totals): totals is ShiftTotals => totals !== null);
    return {
      totals,
      rows,
      trendRows,
      widenedTo: trend.from === period.from ? null : periodDays(trend),
      hourly: preset === 'today' ? hourlyToday(data, branchId, today) : null,
      topQty: sellers.slice(0, 10),
      topRevenue: topByRevenue(sellers, 10),
      modes: salesByMode(data, period, branchId),
      categories,
      costByCategory: categoryFoodCost(engineering.rows, categories),
      adjustments: sumAdjustments(shifts),
      wastage: wastageSummary(data, period, branchId),
    };
  }, [data, period, days, branchId, preset, today, vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat]);

  const peak = useMemo(() => peakHours(data, weeks, branchId, today), [data, weeks, branchId, today]);

  const { totals } = sales;
  const hasSales = totals.net > 0;
  const foodCost = hasSales ? Math.max(0, ratioPct(totals.cogs, totals.net)) : 0;
  const ticket = totals.orders > 0 && hasSales ? Math.round(totals.net / totals.orders) : 0;
  const rangeText = tr(an.periodSpan, { range: tr(an.periodRange, { from: date(period.from), to: date(period.to) }), days: countText(days, COUNTS.days, lang) });

  const sum = (rows: readonly DailyRow[], pick: (row: DailyRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const columns: Column<DailyRow>[] = [
    {
      key: 'date',
      header: tr(an.colDate),
      cell: (row) => (
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium whitespace-nowrap">{date(row.date)}</span>
          <span className="text-[13px] text-ink-2">{tr(WEEKDAY_LABELS[omanWeekday(row.date)]!)}</span>
        </span>
      ),
      sortValue: (row) => row.date,
      footer: tr(an.totalRow),
    },
    {
      key: 'orders',
      header: tr(an.colReceipts),
      align: 'end',
      cell: (row) => num(row.orders),
      sortValue: (row) => row.orders,
      footer: (rows) => num(sum(rows, (row) => row.orders)),
    },
    {
      key: 'net',
      header: tr(an.colNet),
      align: 'end',
      cell: (row) => <Money value={row.net} plain />,
      sortValue: (row) => row.net,
      footer: (rows) => <Money value={sum(rows, (row) => row.net)} plain />,
    },
    {
      key: 'vat',
      header: tr(an.colVat),
      align: 'end',
      cell: (row) => <Money value={row.vat} plain />,
      sortValue: (row) => row.vat,
      footer: (rows) => <Money value={sum(rows, (row) => row.vat)} plain />,
      hideBelow: 'md',
    },
    {
      key: 'total',
      header: tr(an.colTotal),
      align: 'end',
      cell: (row) => <Money value={row.total} plain />,
      sortValue: (row) => row.total,
      footer: (rows) => <Money value={sum(rows, (row) => row.total)} plain />,
      hideBelow: 'sm',
    },
    {
      key: 'cogs',
      header: tr(an.colCogs),
      align: 'end',
      cell: (row) => <Money value={row.cogs} plain />,
      sortValue: (row) => row.cogs,
      footer: (rows) => <Money value={sum(rows, (row) => row.cogs)} plain />,
      hideBelow: 'lg',
    },
    {
      key: 'foodCost',
      header: tr(an.colFoodCost),
      align: 'end',
      cell: (row) => (row.foodCostPct === null ? <span className="text-ink-3">—</span> : pct(row.foodCostPct)),
      sortValue: (row) => row.foodCostPct,
      footer: (rows) => {
        const net = sum(rows, (row) => row.net);
        return net > 0 ? pct(Math.max(0, ratioPct(sum(rows, (row) => row.cogs), net))) : '—';
      },
      hideBelow: 'md',
    },
    {
      key: 'ticket',
      header: tr(an.colTicket),
      align: 'end',
      cell: (row) => (row.averageTicket === null ? <span className="text-ink-3">—</span> : <Money value={row.averageTicket} plain />),
      sortValue: (row) => row.averageTicket,
      footer: (rows) => {
        const orders = sum(rows, (row) => row.orders);
        const net = sum(rows, (row) => row.net);
        return orders > 0 && net > 0 ? <Money value={Math.round(net / orders)} plain /> : '—';
      },
      hideBelow: 'lg',
    },
  ];

  return (
    <>
      <PageHeader title={tr(an.title)} subtitle={tr(an.subtitle)} actions={<BranchSelect choice={choice} />} />

      <div className="flex flex-col gap-6">
        <OtherBranchNote choice={choice} />

        <div className="flex flex-wrap items-end gap-x-4 gap-y-3" data-testid="analytics-filters">
          <SegmentedControl<PeriodPreset>
            label={tr(an.period)}
            value={preset}
            onChange={choosePreset}
            options={[
              { value: 'today', label: tr(an.presetToday), testId: 'period-today' },
              { value: '7d', label: tr(an.preset7), testId: 'period-7d' },
              { value: '30d', label: tr(an.preset30), testId: 'period-30d' },
              { value: 'month', label: tr(an.presetMonth), testId: 'period-month' },
              { value: 'custom', label: tr(an.presetCustom), testId: 'period-custom' },
            ]}
            className="max-w-full"
          />
          {preset === 'custom' ? (
            <>
              <Field label={tr(an.from)} className="w-40">
                <DateInput value={period.from} onChange={(value) => patch({ from: value })} min={addDays(period.to, -(MAX_PERIOD_DAYS - 1))} max={period.to} name="from" />
              </Field>
              <Field label={tr(an.to)} className="w-40">
                <DateInput value={period.to} onChange={(value) => patch({ to: value })} min={period.from} max={today} name="to" />
              </Field>
            </>
          ) : null}
          <p className="pb-2 text-sm text-ink-2" data-testid="analytics-range">
            {rangeText}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6" data-testid="analytics-tiles">
          <StatTile label={tr(an.netSales)} icon={Banknote} value={<Money value={totals.net} />} hint={tr(an.inclVatHint, { total: money(totals.total) })} />
          <StatTile
            label={tr(an.receipts)}
            icon={ReceiptText}
            value={totals.orders}
            hint={days > 1 ? tr(an.perDay, { n: num(totals.orders / days, 1) }) : undefined}
          />
          <StatTile label={tr(rc.averageTicket)} icon={Scale} value={<Money value={ticket} />} hint={tr(an.ticketHint)} />
          <StatTile
            label={tr(an.foodCost)}
            icon={hasSales ? undefined : Percent}
            tone={hasSales ? foodCostTone(foodCost, FOOD_COST_TARGET_PCT) : undefined}
            value={hasSales ? pct(foodCost) : '—'}
            hint={hasSales ? tr(an.foodCostHint, { cogs: money(totals.cogs), pct: ltr(pct(FOOD_COST_TARGET_PCT, 0)) }) : tr(an.noSalesHint)}
          />
          <StatTile
            label={tr(an.margin)}
            icon={HandCoins}
            value={<Money value={totals.net - totals.cogs} />}
            hint={hasSales ? tr(an.marginHint, { pct: ltr(pct(ratioPct(totals.net - totals.cogs, totals.net))) }) : tr(an.noSalesHint)}
          />
          <StatTile
            label={tr(an.wastage)}
            icon={Trash2}
            value={hasSales ? pct(ratioPct(sales.wastage.total, totals.net)) : '—'}
            hint={sales.wastage.total > 0 ? tr(an.wastageHint, { amount: money(sales.wastage.total) }) : tr(an.wastageNone)}
          />
        </div>

        <Section title={tr(an.salesSection)}>
          <div className="grid gap-4 xl:grid-cols-2">
            <RevenueCard rows={sales.rows} hourly={sales.hourly} />
            <TicketTrendCard rows={sales.trendRows} widenedTo={sales.widenedTo} />
          </div>
        </Section>

        <Section title={tr(an.dishesSection)}>
          <div className="grid gap-4 xl:grid-cols-2">
            <TopDishesCard by="qty" items={sales.topQty} categories={data.categories} periodNet={totals.net} />
            <TopDishesCard by="revenue" items={sales.topRevenue} categories={data.categories} periodNet={totals.net} />
          </div>
        </Section>

        <Section title={tr(an.costSection)}>
          <div className="grid gap-4 xl:grid-cols-2">
            <CostTrendCard rows={sales.trendRows} widenedTo={sales.widenedTo} />
            <CostByCategoryCard rows={sales.costByCategory} />
          </div>
        </Section>

        <Section title={tr(an.mixSection)}>
          <div className="grid gap-4 xl:grid-cols-2">
            <ModeMixCard modes={sales.modes} />
            <CategoryMixCard categories={sales.categories} />
          </div>
        </Section>

        <Section
          title={tr(an.peakSection)}
          note={tr(an.peakNote)}
          controls={
            <>
              <SegmentedControl<PeakMetric>
                label={tr(an.peakMetric)}
                size="sm"
                value={metric}
                onChange={(next) => patch({ heat: next === 'orders' ? '' : next })}
                options={[
                  { value: 'orders', label: tr(an.metricOrders), testId: 'heat-orders' },
                  { value: 'revenue', label: tr(an.metricRevenue), testId: 'heat-revenue' },
                ]}
              />
              <SegmentedControl<'4' | '8'>
                label={tr(an.peakSpan)}
                size="sm"
                value={weeks === 4 ? '4' : '8'}
                onChange={(next) => patch({ weeks: next === '8' ? '' : next })}
                options={[
                  { value: '4', label: countText(4, COUNTS.weeks, lang), testId: 'heat-weeks-4' },
                  { value: '8', label: countText(8, COUNTS.weeks, lang), testId: 'heat-weeks-8' },
                ]}
              />
            </>
          }
        >
          <PeakCard peak={peak} metric={metric} />
        </Section>

        <Section title={tr(an.adjustSection)}>
          <div className="grid gap-4 xl:grid-cols-2">
            <AdjustmentsPanel adjustments={sales.adjustments} />
            <WastageCard summary={sales.wastage} periodNet={totals.net} />
          </div>
        </Section>

        <Section title={tr(an.tableSection)}>
          <Panel padding="none">
            <DataTable
              bare
              caption={tr(an.tableCaption)}
              columns={columns}
              rows={sales.rows}
              rowKey={(row) => row.date}
              initialSort={{ key: 'date', dir: 'desc' }}
              pageSize={31}
              csv={{
                filename: `${tr(an.csvName)}-${period.from}-${period.to}`,
                headers: [tr(an.colDate), tr(an.colWeekday), tr(an.colReceipts), tr(an.colNet), tr(an.colVat), tr(an.colTotal), tr(an.colCogs), tr(an.colFoodCost), tr(an.colTicket)],
                row: (row) => [
                  row.date,
                  tr(WEEKDAY_LABELS[omanWeekday(row.date)]!),
                  row.orders,
                  formatAmount(row.net, { grouping: false }),
                  formatAmount(row.vat, { grouping: false }),
                  formatAmount(row.total, { grouping: false }),
                  formatAmount(row.cogs, { grouping: false }),
                  row.foodCostPct === null ? '' : row.foodCostPct.toFixed(1),
                  row.averageTicket === null ? '' : formatAmount(row.averageTicket, { grouping: false }),
                ],
              }}
            />
          </Panel>
        </Section>
      </div>
    </>
  );
}
