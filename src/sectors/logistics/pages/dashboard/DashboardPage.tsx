/**
 * Logistics command dashboard — the control-room view: figures, the corridor
 * map with every trip on the road, the live trips board, what needs
 * attention, the documents about to expire and the fuel-against-revenue chart.
 */
import { Plus, Route } from 'lucide-react';
import { toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useLedgerEntries } from '@/core/ledger';
import { useDocumentTitle } from '@/core/lib/hooks';
import { LinkButton, PageHeader, Panel } from '@/core/ui';
import { dashboardKpis, expiringDocuments, useLogisticsQuery } from '@/sectors/logistics/data';
import { AttentionList } from './components/AttentionList';
import { CorridorMap } from './components/CorridorMap';
import { DeliveriesChart, FuelRevenueChart } from './components/DashboardCharts';
import { ExpiringDocuments } from './components/ExpiringDocuments';
import { KpiRow } from './components/KpiRow';
import { LiveTripsBoard } from './components/LiveTripsBoard';
import { useDashboardNow, useDashboardPermissions } from './hooks';
import { buildAttention, buildLiveTrips, deliveriesByDay, onTimeComparison } from './lib';
import { m } from './messages';

export default function DashboardPage() {
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const permissions = useDashboardPermissions();
  const now = useDashboardNow();
  const today = toOmanDate(now);
  const entries = useLedgerEntries();
  useDocumentTitle(tr(m.title));

  const kpis = useLogisticsQuery((data) => dashboardKpis(data, entries, now), [entries, now]);
  const onTime = useLogisticsQuery((data) => onTimeComparison(data, today), [today]);
  const liveTrips = useLogisticsQuery((data) => buildLiveTrips(data, now), [now]);
  const attention = useLogisticsQuery((data) => buildAttention(data, now), [now]);
  const expiring = useLogisticsQuery((data) => expiringDocuments(data, 30, today), [today]);
  const deliveries = useLogisticsQuery((data) => (permissions.canSeeFinance ? [] : deliveriesByDay(data, 14, today)), [today, permissions.canSeeFinance]);

  return (
    <>
      <PageHeader
        title={tr(m.title)}
        subtitle={tr(permissions.canSeeFinance ? m.subtitle : m.subtitleOperations)}
        actions={
          <>
            <LinkButton to={path('trips')} icon={Route}>
              {tr(m.dispatchBoard)}
            </LinkButton>
            {permissions.canOperate ? (
              <LinkButton to={path('trips/new')} variant="primary" icon={Plus}>
                {tr(m.newShipment)}
              </LinkButton>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <KpiRow kpis={kpis} onTime={onTime} permissions={permissions} />

        <div className="grid gap-4 xl:grid-cols-12">
          <Panel
            title={tr(m.mapTitle)}
            subtitle={liveTrips.length > 0 ? tr(m.mapSubtitle, { n: liveTrips.length }) : tr(m.mapEmpty)}
            className="xl:col-span-7"
          >
            <CorridorMap trips={liveTrips} />
          </Panel>
          <Panel
            title={tr(m.boardTitle)}
            subtitle={tr(m.boardSubtitle)}
            padding="none"
            className="flex flex-col xl:col-span-5"
            // On a wide screen the board takes the height of the map beside it and scrolls inside.
            bodyClassName="relative flex-1 xl:min-h-80"
          >
            <LiveTripsBoard trips={liveTrips} now={now} canOperate={permissions.canOperate} className="xl:absolute xl:inset-0" />
          </Panel>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <AttentionList attention={attention} permissions={permissions} className="xl:col-span-7" />
          <ExpiringDocuments items={expiring} counts={kpis.documents} limit={6} className="xl:col-span-5" />
        </div>

        {permissions.canSeeFinance ? <FuelRevenueChart entries={entries} today={today} /> : <DeliveriesChart days={deliveries} />}
      </div>
    </>
  );
}
