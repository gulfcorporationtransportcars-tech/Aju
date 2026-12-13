/**
 * The dashboard's figures. Every tile opens the screen behind its number;
 * revenue and receivables are shown to the finance roles only — the other
 * roles get an operations tile in their place.
 */
import { Link } from 'react-router-dom';
import { Clock, Fuel, Gauge, ScrollText, Timer, Truck } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, cn, Money, ProgressBar, StatTile } from '@/core/ui';
import { tripStatus, type DashboardKpis } from '@/sectors/logistics/data';
import type { DashboardPermissions } from '../hooks';
import type { OnTimeComparison } from '../lib';
import { m } from '../messages';

const FOOTER_LINK = 'font-medium text-accent-ink underline-offset-2 hover:underline';

export interface KpiRowProps {
  kpis: DashboardKpis;
  onTime: OnTimeComparison;
  permissions: DashboardPermissions;
}

export function KpiRow({ kpis, onTime, permissions }: KpiRowProps) {
  const { tr, pct, num, month, date } = useI18n();
  const { path } = useWorkspace();
  const { canSeeFinance, canSeeCosts } = permissions;
  const monthName = month(kpis.month, 'short');
  const rate = onTime.current;

  const breakdown = [
    { label: tr(tripStatus.in_transit), n: kpis.inTransit },
    { label: tr(tripStatus.dispatched), n: kpis.dispatched },
    { label: tr(tripStatus.at_checkpoint), n: kpis.atCheckpoint },
  ];

  return (
    <section aria-label={tr(m.kpiRow)} className="@container">
      <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-6 @5xl:grid-cols-5">
        <StatTile
          className="@2xl:col-span-2 @5xl:col-span-1"
          label={tr(m.kpiActive)}
          value={kpis.activeTrips}
          icon={Truck}
          to={path('trips')}
          hint={
            <span className="flex flex-col">
              {breakdown.map((item) => (
                <span key={item.label}>
                  {item.label}: <span className="num font-medium text-ink">{item.n}</span>
                </span>
              ))}
            </span>
          }
          footer={
            kpis.delayedTrips > 0 ? (
              <Link to={path('trips?delayed=1')} className="inline-flex rounded-md">
                <Badge tone="bad" icon={Clock}>
                  {tr(m.kpiDelayedCount, { n: kpis.delayedTrips })}
                </Badge>
              </Link>
            ) : (
              <Badge tone="good">{tr(m.kpiNoneDelayed)}</Badge>
            )
          }
        />

        <StatTile
          className="@2xl:col-span-2 @5xl:col-span-1"
          label={tr(m.kpiUtilisation)}
          value={pct(kpis.fleet.pct, 0)}
          icon={Gauge}
          to={path('fleet')}
          hint={tr(m.kpiUtilisationHint, { on: kpis.fleet.onTrip, total: kpis.fleet.inService })}
          footer={
            <div className="flex flex-col gap-2">
              <ProgressBar
                value={kpis.fleet.onTrip}
                max={Math.max(1, kpis.fleet.inService)}
                size="sm"
                aria-label={tr(m.kpiUtilisationHint, { on: kpis.fleet.onTrip, total: kpis.fleet.inService })}
              />
              <span>{tr(m.kpiUtilisationBase, { total: kpis.fleet.inService, workshop: kpis.fleet.inWorkshop })}</span>
              <span>{tr(m.kpiUtilisationTrailing, { pct: ltr(pct(kpis.utilizationTrailing30Pct, 0)) })}</span>
            </div>
          }
        />

        <StatTile
          className="@2xl:col-span-2 @5xl:col-span-1"
          label={tr(m.kpiOnTime)}
          value={rate.ratePct === null ? '—' : pct(rate.ratePct, 1)}
          icon={Timer}
          to={path('trips?status=delivered')}
          // The change of a rate is a difference in percentage points, not a percentage of the earlier rate.
          delta={onTime.deltaPts === null ? undefined : { pct: onTime.deltaPts, unit: 'points', label: tr(m.kpiOnTimeDelta) }}
          // No arrow when the earlier period is too thin to compare with: the tile says why instead.
          hint={
            rate.delivered === 0 ? (
              tr(m.kpiOnTimeNone)
            ) : onTime.notComparable !== null && onTime.notComparable !== 'no_current' ? (
              <span data-testid="on-time-not-comparable">
                {onTime.notComparable === 'thin_previous'
                  ? tr(m.kpiOnTimeThin, { n: num(onTime.previous.delivered) })
                  : onTime.notComparable === 'before_records' && onTime.recordsStart
                    ? tr(m.kpiOnTimeBeforeRecords, { date: date(onTime.recordsStart, 'medium') })
                    : tr(m.kpiOnTimeNoPrevious)}
              </span>
            ) : undefined
          }
          footer={rate.delivered > 0 ? tr(m.kpiOnTimeHint, { onTime: num(rate.onTime), delivered: num(rate.delivered) }) : undefined}
        />

        <StatTile
          className="@2xl:col-span-3 @5xl:col-span-1"
          label={tr(m.kpiPending)}
          value={kpis.pendingWaybills}
          icon={ScrollText}
          to={path('waybills')}
          hint={tr(m.kpiPendingHint, { booked: kpis.booked, active: kpis.activeTrips })}
          footer={
            <div className="flex flex-col gap-1">
              <span>{tr(m.kpiUninvoiced)}</span>
              {kpis.uninvoicedTrips === 0 ? (
                <span className="text-ink">{tr(m.kpiUninvoicedNone)}</span>
              ) : (
                <>
                  <span className="flex flex-wrap items-baseline gap-x-2 text-ink">
                    <span className="font-medium">{tr(m.kpiUninvoicedCount, { n: kpis.uninvoicedTrips })}</span>
                    {canSeeFinance ? <Money value={kpis.uninvoicedAmount} strong /> : null}
                  </span>
                  <Link to={path(canSeeFinance ? 'billing?new=1' : 'waybills?show=not_invoiced')} className={cn(FOOTER_LINK, 'w-fit rounded-sm')}>
                    {tr(canSeeFinance ? m.kpiInvoiceNow : m.kpiViewWaybills)}
                  </Link>
                </>
              )}
            </div>
          }
        />

        {canSeeFinance ? (
          <StatTile
            className="col-span-2 @2xl:col-span-3 @5xl:col-span-1"
            label={tr(m.kpiFuelVsRevenue, { month: monthName })}
            value={kpis.fuelPctOfRevenue === null ? '—' : pct(kpis.fuelPctOfRevenue, 1)}
            icon={Fuel}
            to={path('profitability')}
            hint={tr(kpis.fuelPctOfRevenue === null ? m.kpiNoRevenue : m.kpiFuelShare)}
            footer={
              <dl className="flex flex-col gap-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <dt>{tr(m.freightRevenue)}</dt>
                  <dd className="text-ink">
                    <Money value={kpis.revenueMtd} strong />
                  </dd>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <dt>{tr(m.fuelSpend)}</dt>
                  <dd className="text-ink">
                    <Money value={kpis.fuelSpendMtd} strong />
                  </dd>
                </div>
              </dl>
            }
          />
        ) : canSeeCosts ? (
          <StatTile
            className="col-span-2 @2xl:col-span-3 @5xl:col-span-1"
            label={tr(m.kpiFuelSpend, { month: monthName })}
            value={<Money value={kpis.fuelSpendMtd} />}
            icon={Fuel}
            to={path('fuel')}
            footer={tr(m.kpiFuelAlerts, { n: kpis.efficiencyAlerts })}
          />
        ) : (
          <StatTile
            className="col-span-2 @2xl:col-span-3 @5xl:col-span-1"
            label={tr(m.kpiDelayedTrips)}
            value={kpis.delayedTrips}
            icon={Clock}
            tone={kpis.delayedTrips > 0 ? 'bad' : 'good'}
            to={path('trips?delayed=1')}
            footer={tr(m.kpiAwaitingDispatch, { n: kpis.booked })}
          />
        )}
      </div>
    </section>
  );
}
