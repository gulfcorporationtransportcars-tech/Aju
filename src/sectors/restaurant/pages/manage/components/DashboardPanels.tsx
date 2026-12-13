/** Panels of the branch dashboard: what needs attention, the shift, the best sellers and the sales charts. */
import { Link } from 'react-router-dom';
import {
  AlarmClock,
  CalendarClock,
  CalendarX,
  ChevronRight,
  ClipboardList,
  FileWarning,
  PackageMinus,
  PartyPopper,
  ReceiptText,
  ShieldAlert,
  Vault,
  type LucideIcon,
} from 'lucide-react';
import { ChartCard, LineChart, ShareBar, chartTable, formatAxisOMR, type ChartDatum, type ChartSeries } from '@/core/charts';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import type { Baisa } from '@/core/types';
import { Badge, EmptyState, KeyValue, LinkButton, Money, Panel, ProgressBar, TONE_SOFT, cn } from '@/core/ui';
import {
  ORDER_MODE_LABELS,
  SHIFT_STATUS_LABELS,
  type BatchAlert,
  type ComplianceAlert,
  type InventoryRow,
  type ItemSales,
  type MenuCategory,
  type ModeSales,
  type RestockInvoice,
  type Shift,
  type ShiftTotals,
} from '@/sectors/restaurant/data';
import { COUNTS, dash } from '../messages';
import { countText, staffName } from './shared';

/* --------------------------------- alerts --------------------------------- */

export interface AttentionInput {
  delayedTickets: number;
  expired: readonly BatchAlert[];
  expiring: readonly BatchAlert[];
  expiryDays: number;
  low: readonly InventoryRow[];
  toCount: readonly InventoryRow[];
  compliance: readonly ComplianceAlert[];
  complianceDays: number;
  payables: { total: Baisa; invoices: readonly RestockInvoice[] };
  openOrders: number;
  shiftOpen: boolean;
}

interface AttentionRow {
  id: string;
  tone: 'bad' | 'warn' | 'info';
  icon: LucideIcon;
  title: string;
  hint?: string;
  count: number;
  to: string;
}

const sumValue = (alerts: readonly BatchAlert[]): Baisa => alerts.reduce((sum, alert) => sum + alert.value, 0);

/** What needs the manager today, the most pressing first; each row opens the screen that deals with it. */
export function AttentionPanel({ input, className }: { input: AttentionInput; className?: string }) {
  const { tr, L, lang, money } = useI18n();
  const { path } = useWorkspace();

  const names = (rows: readonly InventoryRow[]): string => {
    const shown = rows.slice(0, 3).map((row) => L(row));
    const list = shown.join(lang === 'ar' ? '، ' : ', ');
    return rows.length > shown.length ? tr(dash.andMore, { names: list, n: rows.length - shown.length }) : list;
  };
  const expiredDocs = input.compliance.filter((alert) => alert.daysLeft < 0);
  const dueDocs = input.compliance.filter((alert) => alert.daysLeft >= 0);
  const docNames = (alerts: readonly ComplianceAlert[]): string => {
    const shown = alerts.slice(0, 2).map((alert) => L(alert.doc, 'title'));
    const list = shown.join(lang === 'ar' ? '، ' : ', ');
    return alerts.length > shown.length ? tr(dash.andMore, { names: list, n: alerts.length - shown.length }) : list;
  };

  const rows: AttentionRow[] = [];
  if (input.delayedTickets > 0) rows.push({ id: 'delayed', tone: 'bad', icon: AlarmClock, title: tr(dash.alertDelayed), count: input.delayedTickets, to: path('kds') });
  if (!input.shiftOpen && input.openOrders > 0) rows.push({ id: 'no-shift', tone: 'bad', icon: Vault, title: tr(dash.alertNoShift), count: input.openOrders, to: path('shift') });
  if (input.expired.length > 0) {
    rows.push({
      id: 'expired',
      tone: 'bad',
      icon: CalendarX,
      title: tr(dash.alertExpired),
      hint: tr(dash.alertExpiredHint, { amount: money(sumValue(input.expired)) }),
      count: input.expired.length,
      to: path('inventory?filter=expiring'),
    });
  }
  if (expiredDocs.length > 0) {
    rows.push({ id: 'compliance-expired', tone: 'bad', icon: ShieldAlert, title: tr(dash.alertComplianceExpired), hint: docNames(expiredDocs), count: expiredDocs.length, to: path('compliance?status=expired') });
  }
  if (input.expiring.length > 0) {
    rows.push({
      id: 'expiring',
      tone: 'warn',
      icon: CalendarClock,
      title: tr(dash.alertExpiring, { days: countText(input.expiryDays, COUNTS.days, lang) }),
      hint: tr(dash.alertExpiringHint, { amount: money(sumValue(input.expiring)) }),
      count: input.expiring.length,
      to: path('inventory?filter=expiring'),
    });
  }
  if (input.low.length > 0) rows.push({ id: 'low', tone: 'warn', icon: PackageMinus, title: tr(dash.alertLow), hint: names(input.low), count: input.low.length, to: path('inventory?filter=low') });
  if (dueDocs.length > 0) {
    rows.push({
      id: 'compliance-due',
      tone: 'warn',
      icon: FileWarning,
      title: tr(dash.alertComplianceDue, { days: countText(input.complianceDays, COUNTS.days, lang) }),
      hint: docNames(dueDocs),
      count: dueDocs.length,
      to: path('compliance'),
    });
  }
  if (input.toCount.length > 0) {
    rows.push({ id: 'count', tone: 'warn', icon: ClipboardList, title: tr(dash.alertCount), hint: tr(dash.alertCountHint), count: input.toCount.length, to: path('inventory?filter=count') });
  }
  if (input.payables.invoices.length > 0) {
    rows.push({
      id: 'payables',
      tone: 'info',
      icon: ReceiptText,
      title: tr(dash.alertPayables),
      hint: tr(dash.alertPayablesHint, { amount: money(input.payables.total) }),
      count: input.payables.invoices.length,
      to: path('restock'),
    });
  }

  return (
    <Panel title={tr(dash.alertsTitle)} padding="none" className={className}>
      {rows.length === 0 ? (
        <EmptyState icon={PartyPopper} title={tr(dash.alertsClearTitle)} description={tr(dash.alertsClearBody)} className="py-8" />
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.id}>
              <Link
                to={row.to}
                data-testid={`attention-${row.id}`}
                className="flex min-h-14 items-center gap-3 px-4 py-2.5 outline-none transition-[background-color] hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
              >
                <span className={cn('grid size-8 shrink-0 place-items-center rounded-md', TONE_SOFT[row.tone])}>
                  <row.icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink">{row.title}</span>
                  {row.hint ? <span className="block truncate text-[13px] text-ink-2">{row.hint}</span> : null}
                </span>
                <span className={cn('num grid h-6 min-w-6 shrink-0 place-items-center rounded-md px-1.5 text-[13px] font-semibold', TONE_SOFT[row.tone])}>{row.count}</span>
                <ChevronRight className="rtl-flip size-4 shrink-0 text-ink-3" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ---------------------------------- shift --------------------------------- */

/**
 * The open shift at a glance. The cash expected in the drawer is never shown here: the count at the end of the
 * shift is blind, so the panel only carries what `shiftRunningTotals` gives.
 */
export function ShiftPanel({ shift, totals, className }: { shift: Shift | undefined; totals: ShiftTotals | null; className?: string }) {
  const { tr, lang, time } = useI18n();
  const { path } = useWorkspace();

  if (!shift || !totals) {
    return (
      <Panel title={tr(dash.shiftTitle)} className={className}>
        <EmptyState
          icon={Vault}
          title={tr(dash.shiftNone)}
          description={tr(dash.shiftNoneBody)}
          className="py-6"
          action={
            <LinkButton to={path('shift')} variant="primary" icon={Vault}>
              {tr(dash.shiftOpenNow)}
            </LinkButton>
          }
        />
      </Panel>
    );
  }

  const drops = shift.movements.filter((movement) => movement.kind === 'drop').length;
  return (
    <Panel
      title={tr(dash.shiftTitle)}
      subtitle={<span className="num">{shift.number}</span>}
      actions={
        <LinkButton to={path('shift')} size="sm" variant="ghost">
          {tr(dash.shiftGo)}
        </LinkButton>
      }
      className={className}
    >
      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm text-ink">
        <Badge tone="good">{tr(SHIFT_STATUS_LABELS.open)}</Badge>
        <span>{tr(dash.shiftOpenSince, { time: time(shift.openedAt) })}</span>
      </p>
      <KeyValue
        columns={1}
        dense
        items={[
          { label: tr(dash.shiftCashier), value: staffName(shift.cashierId, lang) },
          { label: tr(dash.shiftFloat), value: <Money value={shift.openingFloat} /> },
          { label: tr(dash.shiftReceipts), value: <span className="num">{totals.orders}</span> },
          { label: tr(dash.shiftNet), value: <Money value={totals.netSales} strong /> },
          {
            label: tr(dash.shiftDrops),
            value:
              drops > 0 ? (
                <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
                  <span className="text-[13px] text-ink-2">{countText(drops, COUNTS.drops, lang)}</span>
                  <Money value={totals.cashDrops} />
                </span>
              ) : (
                <span className="text-ink-2">{tr(dash.shiftNoDrops)}</span>
              ),
          },
          ...(totals.payOuts > 0 ? [{ label: tr(dash.shiftPayOuts), value: <Money value={totals.payOuts} /> }] : []),
          ...(totals.refunds.count > 0 ? [{ label: tr(dash.shiftRefunds), value: <Money value={-totals.refunds.total} /> }] : []),
        ]}
      />
      <p className="mt-3 text-[13px] text-ink-2">{tr(dash.shiftBlind)}</p>
    </Panel>
  );
}

/* ------------------------------- top sellers ------------------------------ */

export function TopSellersPanel({ items, categories, className }: { items: readonly ItemSales[]; categories: readonly MenuCategory[]; className?: string }) {
  const { tr, L, num } = useI18n();
  const { path } = useWorkspace();
  const most = items[0]?.qty ?? 0;
  return (
    <Panel
      title={tr(dash.topTitle)}
      subtitle={tr(dash.topSubtitle)}
      padding="none"
      actions={
        <LinkButton to={path('analytics?period=today')} size="sm" variant="ghost">
          {tr(dash.topAll)}
        </LinkButton>
      }
      className={className}
    >
      {items.length === 0 ? (
        <EmptyState title={tr(dash.noSalesYet)} description={tr(dash.noSalesBody)} className="py-8" />
      ) : (
        <ol className="divide-y divide-line">
          {items.map((item, index) => {
            const category = categories.find((candidate) => candidate.id === item.categoryId);
            return (
              <li key={item.itemId} className="flex items-center gap-3 px-4 py-2.5">
                <span className="num grid size-7 shrink-0 place-items-center rounded-md bg-sunken text-[13px] font-semibold text-ink-2">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-sm font-medium text-ink">{L(item)}</span>
                    <Money value={item.net} className="shrink-0 text-sm" />
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[13px] text-ink-2">
                    <span className="min-w-0 truncate">{category ? L(category) : ''}</span>
                    <span className="shrink-0">{tr(dash.portionsSold, { n: num(item.qty) })}</span>
                  </div>
                  <ProgressBar value={item.qty} max={most} size="sm" aria-label={`${L(item)}: ${tr(dash.topShare)}`} className="mt-1.5" />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

/* ---------------------------------- charts -------------------------------- */

export interface HourlyChartProps {
  data: readonly ChartDatum[];
  weekdayName: string;
  weeksText: string;
  className?: string;
}

/** Today's net sales per hour against the average day of the same weekday. */
export function HourlyChart({ data, weekdayName, weeksText, className }: HourlyChartProps) {
  const { tr, money } = useI18n();
  const series: ChartSeries[] = [
    { id: 'today', label: tr(dash.seriesToday), color: 'accent' },
    { id: 'typical', label: tr(dash.seriesTypical, { weekday: weekdayName }), color: 'neutral' },
  ];
  return (
    <ChartCard
      title={tr(dash.hourlyTitle)}
      subtitle={tr(dash.hourlySubtitle, { weekday: weekdayName, weeks: weeksText })}
      legend={series}
      table={chartTable(data, series, { categoryHeader: tr(dash.hour), format: money })}
      className={className}
    >
      <LineChart data={data} series={series} valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(dash.hourlyAria, { weekday: weekdayName })} height={280} />
    </ChartCard>
  );
}

/** Today's net sales split by order mode. A mode a refund pushed below zero keeps its true figure in the table view. */
export function ModeShareCard({ modes, className }: { modes: readonly ModeSales[]; className?: string }) {
  const { tr, money, num, pct } = useI18n();
  return (
    <ChartCard
      title={tr(dash.modesTitle)}
      subtitle={tr(dash.modesSubtitle)}
      table={{
        headers: [tr(dash.mode), tr(dash.colReceipts), tr(dash.colNet), tr(dash.colShare)],
        rows: modes.map((row) => [tr(ORDER_MODE_LABELS[row.mode]), num(row.orders), money(row.net), pct(row.sharePct)]),
      }}
      className={className}
    >
      <ShareBar
        segments={modes.map((row) => ({ id: row.mode, label: tr(ORDER_MODE_LABELS[row.mode]), value: row.net }))}
        valueFormat={money}
        ariaLabel={tr(dash.modesAria)}
        height={24}
      />
    </ChartCard>
  );
}
