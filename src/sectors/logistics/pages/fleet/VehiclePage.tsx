/**
 * Vehicle file: one truck or trailer with its specifications and service
 * position, documents, fuel, workshop history and trips.
 */
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { FileText, Fuel, LayoutGrid, Pencil, RefreshCw, Route, SearchX, TriangleAlert, Wrench } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { Badge, Button, EmptyState, LinkButton, PageHeader, Tabs, type TabItem } from '@/core/ui';
import { soonestExpiryByOwner, useLogistics, useLogisticsQuery, vehicleDocumentsValid, vehicleType } from '@/sectors/logistics/data';
import { NoDispatchBadge, VehicleStatusBadge } from './components/bits';
import { useFuelActions } from './components/FuelTable';
import { useJobActions } from './components/JobActions';
import { VehicleFormDrawer } from './components/VehicleFormDrawer';
import { VehicleStatusDialog } from './components/VehicleStatusDialog';
import { useFleetPermissions } from './hooks';
import { needsRenewal } from './lib';
import { m } from './messages';
import { DocumentsTab } from './vehicle/DocumentsTab';
import { FuelTab } from './vehicle/FuelTab';
import { OverviewTab } from './vehicle/OverviewTab';
import { TripsTab } from './vehicle/TripsTab';
import { WorkshopTab } from './vehicle/WorkshopTab';

type VehicleTab = 'overview' | 'documents' | 'fuel' | 'workshop' | 'trips';
const PANEL_ID = 'vehicle-file-panel';

export default function VehiclePage() {
  const { id } = useParams();
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  const [params, patchQuery] = useQueryParams();
  const { canManage, canSeeCosts } = useFleetPermissions();
  const vehicle = useLogistics((state) => state.vehicles.find((entry) => entry.id === id));
  const openJobs = useLogistics((state) => state.maintenanceJobs.reduce((count, job) => count + (job.vehicleId === id && job.status === 'open' ? 1 : 0), 0));
  const today = todayISO();
  const worstDocument = useLogisticsQuery((data) => (id ? soonestExpiryByOwner(data, today).get(id) : undefined), [id, today]);
  const jobs = useJobActions(canManage);
  const fuel = useFuelActions();
  const [editing, setEditing] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  useDocumentTitle(vehicle ? `${L(vehicle, 'plate')} ${L(vehicle)}` : tr(m.vehicleNotFoundTitle));

  const documentsValid = vehicle ? vehicleDocumentsValid(vehicle, today) : true;
  const tabs = useMemo<TabItem<VehicleTab>[]>(() => {
    if (!vehicle) return [];
    const documentsFlag = !documentsValid || needsRenewal(worstDocument);
    return [
      { id: 'overview', label: tr(m.tabOverview), icon: LayoutGrid },
      {
        id: 'documents',
        label: tr(m.tabDocuments),
        icon: FileText,
        badge: documentsFlag ? <TriangleAlert className={documentsValid ? 'size-3.5 text-warn' : 'size-3.5 text-bad'} role="img" aria-hidden={false} aria-label={tr(m.tabNeedsAttention)} /> : undefined,
      },
      // Fuel is logged against trucks, and money is for the roles that may open the fuel and workshop registers.
      ...(canSeeCosts && vehicle.kind === 'truck' ? [{ id: 'fuel' as const, label: tr(m.tabFuel), icon: Fuel }] : []),
      ...(canSeeCosts ? [{ id: 'workshop' as const, label: tr(m.tabWorkshop), icon: Wrench, badge: openJobs > 0 ? openJobs : undefined }] : []),
      { id: 'trips', label: tr(m.tabTrips), icon: Route },
    ];
  }, [vehicle, documentsValid, worstDocument, canSeeCosts, openJobs, tr]);

  if (!vehicle) {
    return (
      <>
        <PageHeader title={tr(m.vehicleNotFoundTitle)} back={{ to: path('fleet'), label: tr(m.backToFleet) }} />
        <EmptyState
          icon={SearchX}
          title={tr(m.vehicleNotFoundTitle)}
          description={tr(m.vehicleNotFoundBody)}
          action={
            <LinkButton to={path('fleet')} variant="primary">
              {tr(m.backToFleet)}
            </LinkButton>
          }
        />
      </>
    );
  }

  const requested = params.get('tab');
  const tab: VehicleTab = tabs.some((item) => item.id === requested) ? (requested as VehicleTab) : 'overview';
  const setTab = (next: VehicleTab) => patchQuery({ tab: next === 'overview' ? '' : next });

  return (
    <>
      <PageHeader
        back={{ to: path('fleet'), label: tr(m.backToFleet) }}
        title={
          <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="num">{L(vehicle, 'plate')}</span>
            <span className="text-base font-normal text-ink-2 sm:text-lg">{L(vehicle)}</span>
          </span>
        }
        meta={
          <>
            <span className="num">{vehicle.code}</span>
            <Badge tone="neutral" icon={false}>
              {tr(vehicleType[vehicle.type])}
            </Badge>
            <VehicleStatusBadge status={vehicle.status} />
            {documentsValid ? null : <NoDispatchBadge subject="vehicle" />}
          </>
        }
        actions={
          canManage ? (
            <>
              <Button icon={RefreshCw} onClick={() => setChangingStatus(true)}>
                {tr(m.changeStatus)}
              </Button>
              <Button icon={Pencil} onClick={() => setEditing(true)}>
                {tr(m.editVehicle)}
              </Button>
            </>
          ) : undefined
        }
      />

      <Tabs label={tr(m.vehicleTabs)} tabs={tabs} value={tab} onChange={setTab} panelId={PANEL_ID} className="mb-4" />
      <div id={PANEL_ID} role="tabpanel">
        {tab === 'overview' ? <OverviewTab vehicle={vehicle} canManage={canManage} canSeeCosts={canSeeCosts} jobs={jobs} /> : null}
        {tab === 'documents' ? <DocumentsTab vehicle={vehicle} canManage={canManage} /> : null}
        {tab === 'fuel' ? <FuelTab vehicle={vehicle} canManage={canManage} fuel={fuel} /> : null}
        {tab === 'workshop' ? <WorkshopTab vehicle={vehicle} canManage={canManage} jobs={jobs} /> : null}
        {tab === 'trips' ? <TripsTab vehicle={vehicle} /> : null}
      </div>

      {jobs.dialogs}
      {fuel.dialogs}
      {editing ? <VehicleFormDrawer open vehicle={vehicle} onClose={() => setEditing(false)} /> : null}
      {changingStatus ? <VehicleStatusDialog open vehicle={vehicle} onClose={() => setChangingStatus(false)} /> : null}
    </>
  );
}
