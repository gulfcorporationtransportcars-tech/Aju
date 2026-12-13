/**
 * Branch dashboard — the manager's home: today's sales against a usual day of the same weekday, the floor and
 * the kitchen right now, food cost, the open shift, what needs attention, and the way to the service screens.
 *
 * `?branch=<id>` shows another branch than the one this device works in (when there is more than one).
 */
import { useMemo } from 'react';
import { AlarmClock, Armchair, Banknote, ChefHat, MonitorSmartphone, Percent, ReceiptText, Scale, Vault } from 'lucide-react';
import type { ChartDatum } from '@/core/charts';
import { omanHour, omanWeekday, toOmanDate } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle, useNow } from '@/core/lib/hooks';
import { useVat } from '@/core/settings';
import { LinkButton, Money, PageHeader, StatTile } from '@/core/ui';
import {
  FOOD_COST_TARGET_PCT,
  WEEKDAY_LABELS,
  averageTicket,
  bestSellers,
  complianceAlerts,
  currentShift,
  expiredBatches,
  expiringBatches,
  foodCostPct,
  hourlyToday,
  inventoryRows,
  kdsCounts,
  lowStockIngredients,
  openOrders,
  peakHours,
  rc,
  revenueToday,
  salesByMode,
  shiftRunningTotals,
  supplierPayables,
  tableStates,
  todayPeriod,
  useRestaurant,
} from '@/sectors/restaurant/data';
import { AttentionPanel, HourlyChart, ModeShareCard, ShiftPanel, TopSellersPanel } from './components/DashboardPanels';
import { BranchSelect, OtherBranchNote, countText, useBranchChoice } from './components/shared';
import { changePct, foodCostTone, hourLabel, hourWindow, typicalHourly, typicalSoFar } from './lib';
import { COUNTS, dash } from './messages';

/** Lots that expire within this many days are raised on the dashboard (as on the inventory screen). */
const EXPIRY_ALERT_DAYS = 3;
/** Licences and cards due within this many days are raised. */
const COMPLIANCE_ALERT_DAYS = 30;
/** Weeks of history a usual day is averaged over. */
const TYPICAL_WEEKS = 8;

export default function DashboardPage() {
  const { tr, lang, money, pct } = useI18n();
  useDocumentTitle(tr(dash.title));
  const { path } = useWorkspace();
  const data = useRestaurant();
  const vat = useVat();
  const choice = useBranchChoice();
  const { branchId } = choice;
  // The kitchen figures age by the minute; half a minute is fresh enough for a manager's overview.
  const now = useNow(30_000);
  const today = toOmanDate(now);
  const hour = omanHour(now);
  const weekday = omanWeekday(today);

  const sales = useMemo(() => {
    const period = todayPeriod(today);
    const peak = peakHours(data, TYPICAL_WEEKS, branchId, today);
    return {
      revenue: revenueToday(data, branchId, today),
      ticket: averageTicket(data, period, branchId),
      foodCost: foodCostPct(data, period, branchId),
      modes: salesByMode(data, period, branchId),
      hourly: hourlyToday(data, branchId, today),
      typical: typicalHourly(peak, weekday),
      top: bestSellers(data, period, 5, branchId),
    };
  }, [data, branchId, today, weekday]);

  const floor = useMemo(() => {
    const tables = tableStates(data, branchId, { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, menuPricesIncludeVat: vat.menuPricesIncludeVat });
    return {
      tables: tables.length,
      occupied: tables.filter((table) => table.status !== 'free').length,
      billPrinted: tables.filter((table) => table.status === 'bill_printed').length,
      orders: openOrders(data, undefined, branchId).length,
    };
  }, [data, branchId, vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat]);

  const kitchen = useMemo(() => {
    const counts = kdsCounts(data, now, branchId);
    return {
      active: counts.kitchen.active + counts.barista.active,
      delayed: counts.kitchen.delayed + counts.barista.delayed,
      ready: counts.kitchen.ready + counts.barista.ready,
    };
  }, [data, now, branchId]);

  const shift = useMemo(() => {
    const open = currentShift(data, branchId);
    return { open, totals: open ? shiftRunningTotals(data, open.id) : null };
  }, [data, branchId]);

  const attention = useMemo(
    () => ({
      expired: expiredBatches(data, branchId, today),
      expiring: expiringBatches(data, EXPIRY_ALERT_DAYS, branchId, today),
      low: lowStockIngredients(data, branchId, today),
      toCount: inventoryRows(data, branchId, today).filter((row) => row.active && row.shortQty > 0),
      compliance: complianceAlerts(data, COMPLIANCE_ALERT_DAYS, branchId, today),
      payables: supplierPayables(data, branchId),
    }),
    [data, branchId, today],
  );

  const weekdayName = tr(WEEKDAY_LABELS[weekday]!);
  const usualSoFar = typicalSoFar(sales.typical, now);
  const change = changePct(sales.revenue.net, usualSoFar);
  const hasSales = sales.revenue.net > 0;

  const hourlyData = useMemo<ChartDatum[]>(() => {
    const window = hourWindow([sales.typical, sales.hourly.map((row) => row.net)], hour);
    const rows: ChartDatum[] = [];
    for (let h = window.from; h <= window.to; h++) {
      // Hours still to come have no figure for today: the line stops at the running hour.
      rows.push({ label: hourLabel(h), values: { ...(h <= hour ? { today: sales.hourly[h]?.net ?? 0 } : {}), typical: sales.typical[h] ?? 0 } });
    }
    return rows;
  }, [sales.typical, sales.hourly, hour]);

  return (
    <>
      <PageHeader
        title={tr(dash.title)}
        subtitle={tr(dash.subtitle)}
        actions={
          <>
            <BranchSelect choice={choice} />
            <LinkButton to={path('shift')} icon={Vault}>
              {tr(dash.openShift)}
            </LinkButton>
            <LinkButton to={path('kds')} icon={ChefHat}>
              {tr(dash.openKds)}
            </LinkButton>
            <LinkButton to={path('pos')} variant="primary" icon={MonitorSmartphone}>
              {tr(dash.openPos)}
            </LinkButton>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <OtherBranchNote choice={choice} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6" data-testid="dashboard-tiles">
          <StatTile
            label={tr(dash.revenue)}
            icon={Banknote}
            value={<Money value={sales.revenue.net} />}
            delta={change !== null ? { pct: change, label: tr(dash.vsTypical, { weekday: weekdayName }) } : undefined}
            hint={sales.revenue.net < 0 ? tr(dash.refundedMore) : change === null ? tr(dash.noTypical, { weekday: weekdayName }) : undefined}
            className="col-span-2 lg:col-span-1"
          />
          <StatTile
            label={tr(dash.receipts)}
            icon={ReceiptText}
            value={sales.revenue.orders}
            hint={tr(dash.receiptsHint, { total: money(sales.revenue.total) })}
            to={path('orders')}
          />
          <StatTile label={tr(rc.averageTicket)} icon={Scale} value={<Money value={sales.ticket} />} hint={tr(dash.ticketHint)} />
          <StatTile
            label={tr(dash.foodCost)}
            icon={hasSales ? undefined : Percent}
            tone={hasSales ? foodCostTone(sales.foodCost, FOOD_COST_TARGET_PCT) : undefined}
            value={hasSales ? pct(sales.foodCost) : '—'}
            hint={hasSales ? tr(dash.foodCostTarget, { pct: ltr(pct(FOOD_COST_TARGET_PCT, 0)) }) : tr(dash.foodCostNoSales)}
            to={path('recipes')}
          />
          <StatTile
            label={tr(dash.tables)}
            icon={Armchair}
            value={`${floor.occupied} / ${floor.tables}`}
            hint={floor.orders > 0 ? tr(dash.tablesHint, { orders: countText(floor.orders, COUNTS.orders, lang) }) : tr(dash.noOpenOrders)}
            to={path('pos')}
          />
          <StatTile
            label={tr(dash.kitchen)}
            icon={kitchen.delayed > 0 ? AlarmClock : ChefHat}
            tone={kitchen.delayed > 0 ? 'bad' : undefined}
            value={kitchen.active}
            className="col-span-2 lg:col-span-1"
            hint={
              <span className="flex flex-wrap gap-x-3">
                <span className={kitchen.delayed > 0 ? 'font-medium text-bad' : undefined}>
                  {kitchen.delayed > 0 ? tr(dash.kitchenDelayed, { n: kitchen.delayed }) : tr(dash.kitchenOnTime)}
                </span>
                {kitchen.ready > 0 ? <span>{tr(dash.kitchenReady, { n: kitchen.ready })}</span> : null}
              </span>
            }
            to={path('kds')}
          />
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          {/* What needs attention comes first when the columns stack; on a wide screen it is the side column. */}
          <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:order-last xl:col-span-4 xl:flex xl:flex-col xl:items-stretch">
            <AttentionPanel
              input={{
                ...attention,
                delayedTickets: kitchen.delayed,
                expiryDays: EXPIRY_ALERT_DAYS,
                complianceDays: COMPLIANCE_ALERT_DAYS,
                openOrders: floor.orders,
                shiftOpen: !!shift.open,
              }}
            />
            <ShiftPanel shift={shift.open} totals={shift.totals} />
          </div>
          <div className="flex min-w-0 flex-col gap-4 xl:col-span-8">
            <HourlyChart data={hourlyData} weekdayName={weekdayName} weeksText={countText(TYPICAL_WEEKS, COUNTS.weeks, lang)} />
            <ModeShareCard modes={sales.modes} />
            <TopSellersPanel items={sales.top} categories={data.categories} />
          </div>
        </div>
      </div>
    </>
  );
}
