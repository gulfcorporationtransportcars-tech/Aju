/**
 * Vehicles & trailers master list: every truck and trailer with its status,
 * assigned driver, service position by odometer and most urgent document.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Ban, FileWarning, FolderOpen, MoreHorizontal, Pencil, Plus, RefreshCw, SearchX, ShieldAlert, Truck, Wrench, type LucideIcon } from 'lucide-react';
import { todayISO } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import {
  Button,
  cn,
  DataTable,
  DropdownMenu,
  EmptyState,
  ExpiryBadge,
  IconButton,
  LinkButton,
  PageHeader,
  Select,
  StatTile,
  Tabs,
  type Column,
  type Tone,
} from '@/core/ui';
import {
  currentDocument,
  documentType,
  fleetUtilization,
  openMaintenanceJobs,
  terms,
  useLogisticsQuery,
  VEHICLE_STATUSES,
  vehicleKind,
  vehicleStatus,
  vehicleType,
  type Vehicle,
  type VehicleKind,
  type VehicleStatus,
} from '@/sectors/logistics/data';
import { NoDispatchBadge, Plate, ServiceProgress, STACK_END, VehicleStatusBadge } from './components/bits';
import { VehicleFormDrawer } from './components/VehicleFormDrawer';
import { VehicleStatusDialog } from './components/VehicleStatusDialog';
import { useFleetPermissions, useVehicleRows } from './hooks';
import { summariseFleet, vehicleDocumentsNeedAttention, type VehicleRow } from './lib';
import { m } from './messages';

type KindFilter = 'all' | VehicleKind;
type AttentionFilter = 'all' | 'service' | 'documents';

const KINDS: readonly KindFilter[] = ['all', 'truck', 'trailer'];
const ATTENTION: readonly AttentionFilter[] = ['all', 'service', 'documents'];

const serviceNeedsAttention = (row: VehicleRow) => row.service !== null && row.service.status !== 'ok';

export default function FleetPage() {
  const { tr, L, lang, num, pct } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [params, patchQuery] = useQueryParams();
  const { canManage } = useFleetPermissions();
  useDocumentTitle(tr(m.fleetTitle));

  const rows = useVehicleRows();
  const summary = useMemo(() => summariseFleet(rows), [rows]);
  const utilisation = useLogisticsQuery((data) => fleetUtilization(data));
  const openJobs = useLogisticsQuery((data) => openMaintenanceJobs(data).length);

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [statusOf, setStatusOf] = useState<Vehicle | null>(null);

  /* --------------------------------- filters --------------------------------- */
  const kindParam = params.get('kind');
  const statusParam = params.get('status');
  const showParam = params.get('show');
  const kind: KindFilter = KINDS.includes(kindParam as KindFilter) ? (kindParam as KindFilter) : 'all';
  const status: VehicleStatus | '' = VEHICLE_STATUSES.includes(statusParam as VehicleStatus) ? (statusParam as VehicleStatus) : '';
  const attention: AttentionFilter = ATTENTION.includes(showParam as AttentionFilter) ? (showParam as AttentionFilter) : 'all';
  // Each change patches the live address, so two changes made in quick succession both survive.
  const setFilter = (patch: { kind?: KindFilter; status?: VehicleStatus | ''; show?: AttentionFilter }) => {
    const query: Record<string, string> = {};
    if (patch.kind !== undefined) query.kind = patch.kind === 'all' ? '' : patch.kind;
    if (patch.status !== undefined) query.status = patch.status;
    if (patch.show !== undefined) query.show = patch.show === 'all' ? '' : patch.show;
    patchQuery(query);
  };
  const filtered = status !== '' || attention !== 'all';

  const byKind = useMemo(() => (kind === 'all' ? rows : rows.filter((row) => row.vehicle.kind === kind)), [rows, kind]);
  const visible = useMemo(
    () =>
      byKind.filter(
        (row) =>
          (status === '' || row.vehicle.status === status) &&
          (attention === 'all' || (attention === 'service' ? serviceNeedsAttention(row) : vehicleDocumentsNeedAttention(row))),
      ),
    [byKind, status, attention],
  );

  /* ---------------------------------- columns -------------------------------- */
  const today = todayISO();
  const columns = useMemo<Column<VehicleRow>[]>(() => {
    const list: Column<VehicleRow>[] = [
      {
        key: 'plate',
        header: tr(m.colPlate),
        cell: ({ vehicle }) => (
          <span className="flex flex-col whitespace-nowrap">
            <Link to={path(`fleet/${vehicle.id}`)} className="w-fit rounded-sm font-medium text-accent-ink hover:underline">
              <Plate vehicle={vehicle} />
            </Link>
            <span className="num text-[13px] text-ink-2">{vehicle.code}</span>
          </span>
        ),
        sortValue: ({ vehicle }) => vehicle.code,
      },
      {
        key: 'model',
        header: tr(m.colVehicle),
        cell: ({ vehicle }) => (
          <span className="flex max-w-44 min-w-0 flex-col">
            <span className="truncate" title={L(vehicle)}>
              {L(vehicle)}
            </span>
            <span className="truncate text-[13px] text-ink-2">
              {tr(vehicleType[vehicle.type])}
              {lang === 'ar' ? '، ' : ', '}
              <span className="num">{vehicle.year}</span>
            </span>
          </span>
        ),
        sortValue: ({ vehicle }) => `${L(vehicle)} ${vehicle.year}`,
      },
      {
        key: 'capacity',
        header: tr(m.colCapacity),
        align: 'end',
        cell: ({ vehicle }) => (
          <span className={STACK_END}>
            <span>{tr(m.tonnesValue, { n: num(vehicle.capacityTons, vehicle.capacityTons % 1 ? 1 : 0) })}</span>
            {vehicle.capacityCbm > 0 ? <span className="text-[13px] text-ink-2">{tr(m.cbmValue, { n: num(vehicle.capacityCbm, vehicle.capacityCbm % 1 ? 1 : 0) })}</span> : null}
          </span>
        ),
        sortValue: ({ vehicle }) => vehicle.capacityTons,
      },
      {
        key: 'odometer',
        header: tr(terms.odometer),
        align: 'end',
        cell: ({ vehicle }) => <span className="whitespace-nowrap">{tr(m.kmValue, { n: num(vehicle.odometerKm) })}</span>,
        sortValue: ({ vehicle }) => vehicle.odometerKm,
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: ({ vehicle }) => <VehicleStatusBadge status={vehicle.status} />,
        sortValue: ({ vehicle }) => VEHICLE_STATUSES.indexOf(vehicle.status),
      },
      {
        key: 'driver',
        header: tr(terms.driver),
        cell: ({ driver }) =>
          driver ? (
            <span className="line-clamp-2 max-w-32 min-w-24" title={L(driver)}>
              {L(driver)}
            </span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ driver }) => (driver ? L(driver) : ''),
      },
      {
        key: 'service',
        header: tr(m.colService),
        cell: ({ vehicle, service }) => <ServiceProgress vehicle={vehicle} service={service} />,
        sortValue: ({ service }) => service?.kmRemaining,
      },
      {
        key: 'documents',
        header: tr(m.colDocuments),
        cell: (row) => (
          <span className="flex flex-col items-start gap-1">
            {row.worstDocument ? <ExpiryBadge date={row.worstDocument.expiryDate} size="sm" /> : null}
            <span
              className="max-w-32 truncate text-[13px] text-ink-2"
              title={row.worstDocument ? tr(documentType[row.worstDocument.docType]) : undefined}
            >
              {row.worstDocument ? tr(documentType[row.worstDocument.docType]) : tr(m.noDocuments)}
            </span>
            {row.documentsValid ? null : <NoDispatchBadge subject="vehicle" size="sm" />}
          </span>
        ),
        sortValue: (row) => row.worstDocument?.daysLeft,
      },
    ];
    if (canManage) {
      list.push({
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: ({ vehicle }) => (
          <DropdownMenu
            label={tr(m.rowActions, { name: L(vehicle, 'plate') })}
            trigger={<IconButton icon={MoreHorizontal} size="sm" label={tr(m.rowActions, { name: L(vehicle, 'plate') })} />}
            items={[
              { id: 'open', label: tr(m.openVehicleFile), icon: FolderOpen, onSelect: () => navigate(path(`fleet/${vehicle.id}`)) },
              { id: 'edit', label: tr(m.editVehicle), icon: Pencil, onSelect: () => setEditing(vehicle) },
              { id: 'status', label: tr(m.changeStatus), icon: RefreshCw, onSelect: () => setStatusOf(vehicle) },
            ]}
          />
        ),
      });
    }
    return list;
  }, [tr, L, lang, num, path, navigate, canManage]);

  const csv = useMemo(
    () => ({
      filename: `fleet-vehicles-${today}.csv`,
      headers: [
        tr(m.csvFleetNo),
        tr(m.csvPlateEn),
        tr(m.csvPlateAr),
        tr(m.csvKind),
        tr(m.colType),
        tr(m.csvMake),
        tr(m.csvModel),
        tr(m.csvYear),
        tr(m.csvCapacityTons),
        tr(m.csvCapacityCbm),
        tr(m.colOdometer),
        tr(m.csvServiceInterval),
        tr(m.csvLastServiceKm),
        tr(m.csvLastServiceDate),
        tr(m.csvKmToService),
        tr(common.status),
        tr(m.colAssignedDriver),
        tr(m.csvMulkiyaExpiry),
        tr(m.csvInsuranceExpiry),
        tr(m.csvSoonestDocument),
        tr(m.csvSoonestDate),
        tr(m.csvCanDispatch),
      ],
      row: (row: VehicleRow) => {
        const { vehicle } = row;
        return [
          vehicle.code,
          vehicle.plate_en,
          vehicle.plate_ar,
          tr(vehicleKind[vehicle.kind]),
          tr(vehicleType[vehicle.type]),
          vehicle.make,
          vehicle.model,
          vehicle.year,
          vehicle.capacityTons,
          vehicle.capacityCbm,
          vehicle.odometerKm,
          vehicle.serviceIntervalKm,
          vehicle.lastServiceOdometerKm,
          vehicle.lastServiceDate ?? '',
          row.service ? row.service.kmRemaining : '',
          tr(vehicleStatus[vehicle.status]),
          row.driver ? L(row.driver) : '',
          currentDocument(vehicle, 'mulkiya')?.expiryDate ?? '',
          currentDocument(vehicle, 'insurance')?.expiryDate ?? '',
          row.worstDocument ? tr(documentType[row.worstDocument.docType]) : '',
          row.worstDocument?.expiryDate ?? '',
          tr(row.documentsValid ? common.yes : common.no),
        ];
      },
    }),
    [tr, L, today],
  );

  const tile = (options: {
    label: string;
    value: number;
    hint: string;
    icon: LucideIcon;
    tone: Tone;
    active: boolean;
    onToggle: () => void;
  }) => (
    <StatTile
      label={options.label}
      value={options.value}
      hint={options.hint}
      icon={options.icon}
      tone={options.tone}
      onClick={options.onToggle}
      className={cn(options.active && 'border-accent bg-accent-soft/40 hover:border-accent')}
    />
  );
  const toggleStatus = (value: VehicleStatus) => setFilter({ status: status === value ? '' : value, show: 'all' });
  const toggleAttention = (value: AttentionFilter) => setFilter({ show: attention === value ? 'all' : value, status: '' });

  return (
    <>
      <PageHeader
        title={tr(m.fleetTitle)}
        subtitle={tr(m.fleetSubtitle)}
        actions={
          <>
            <LinkButton to={path('compliance')} icon={ShieldAlert}>
              {tr(m.complianceLink)}
            </LinkButton>
            {canManage ? (
              <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
                {tr(m.addVehicle)}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label={tr(m.tileInService)}
          value={summary.inService}
          hint={tr(m.tileInServiceHint, { trucks: summary.trucks, trailers: summary.trailers })}
          icon={Truck}
          tone="accent"
        />
        {tile({
          label: tr(m.tileOnTrip),
          value: summary.onTrip,
          hint: tr(m.tileOnTripHint, { pct: ltr(pct(utilisation.pct, 0)), onTrip: utilisation.onTrip, inService: utilisation.inService, trailers: summary.onTrip - utilisation.onTrip }),
          icon: Truck,
          tone: 'accent',
          active: status === 'on_trip',
          onToggle: () => toggleStatus('on_trip'),
        })}
        {tile({
          label: tr(m.tileInWorkshop),
          value: summary.inWorkshop,
          hint: tr(m.tileInWorkshopHint, { n: openJobs }),
          icon: Wrench,
          tone: summary.inWorkshop > 0 ? 'warn' : 'neutral',
          active: status === 'in_workshop',
          onToggle: () => toggleStatus('in_workshop'),
        })}
        {tile({
          label: tr(m.tileOutOfService),
          value: summary.outOfService,
          hint: tr(m.tileOutOfServiceHint),
          icon: Ban,
          tone: summary.outOfService > 0 ? 'bad' : 'neutral',
          active: status === 'out_of_service',
          onToggle: () => toggleStatus('out_of_service'),
        })}
        {tile({
          label: tr(m.tileServiceOverdue),
          value: summary.serviceOverdue,
          hint: tr(m.tileServiceOverdueHint, { n: summary.serviceDueSoon }),
          icon: Wrench,
          tone: summary.serviceOverdue > 0 ? 'bad' : summary.serviceDueSoon > 0 ? 'warn' : 'good',
          active: attention === 'service',
          onToggle: () => toggleAttention('service'),
        })}
        {tile({
          label: tr(m.tileDocuments),
          value: summary.documentsAttention,
          hint: tr(m.tileDocumentsHint, { n: summary.blocked }),
          icon: FileWarning,
          tone: summary.blocked > 0 ? 'bad' : summary.documentsAttention > 0 ? 'warn' : 'good',
          active: attention === 'documents',
          onToggle: () => toggleAttention('documents'),
        })}
      </div>

      <Tabs
        label={tr(m.kindTabs)}
        value={kind}
        onChange={(value) => setFilter({ kind: value })}
        tabs={[
          { id: 'all', label: tr(m.kindAll), badge: rows.length },
          { id: 'truck', label: tr(m.kindTrucks), badge: summary.trucks },
          { id: 'trailer', label: tr(m.kindTrailers), badge: summary.trailers },
        ]}
        className="mb-4"
      />

      <DataTable
        caption={tr(m.fleetTitle)}
        rows={visible}
        rowKey={(row) => row.vehicle.id}
        columns={columns}
        onRowClick={(row) => navigate(path(`fleet/${row.vehicle.id}`))}
        search={{ placeholder: tr(m.searchFleet), text: (row) => row.searchText }}
        rowClassName={(row) => (row.documentsValid ? undefined : 'bg-bad-soft/30')}
        toolbar={
          <>
            <Select
              aria-label={tr(m.filterStatus)}
              className="w-full sm:w-44"
              value={status}
              onChange={(value) => setFilter({ status: value as VehicleStatus | '' })}
              options={[{ value: '', label: tr(m.allStatuses) }, ...VEHICLE_STATUSES.map((value) => ({ value, label: tr(vehicleStatus[value]) }))]}
            />
            <Select
              aria-label={tr(m.filterAttention)}
              className="w-full sm:w-60"
              value={attention}
              onChange={(value) => setFilter({ show: value as AttentionFilter })}
              options={[
                { value: 'all', label: tr(m.attentionAll) },
                { value: 'service', label: tr(m.attentionService) },
                { value: 'documents', label: tr(m.attentionDocuments) },
              ]}
            />
            {filtered ? (
              <Button variant="ghost" size="sm" onClick={() => setFilter({ status: '', show: 'all' })}>
                {tr(m.clearFilters)}
              </Button>
            ) : null}
          </>
        }
        csv={csv}
        pageSize={20}
        empty={
          rows.length === 0 ? (
            <EmptyState
              icon={Truck}
              title={tr(m.noVehiclesTitle)}
              description={tr(m.noVehiclesBody)}
              action={
                canManage ? (
                  <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
                    {tr(m.addVehicle)}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              icon={SearchX}
              title={tr(m.noVehicleMatchTitle)}
              description={tr(m.noVehicleMatchBody)}
              action={
                <Button size="sm" onClick={() => setFilter({ kind: 'all', status: '', show: 'all' })}>
                  {tr(m.clearFilters)}
                </Button>
              }
            />
          )
        }
      />

      {adding ? <VehicleFormDrawer open onClose={() => setAdding(false)} onSaved={(vehicle) => navigate(path(`fleet/${vehicle.id}`))} /> : null}
      {editing ? <VehicleFormDrawer open vehicle={editing} onClose={() => setEditing(null)} /> : null}
      {statusOf ? <VehicleStatusDialog open vehicle={statusOf} onClose={() => setStatusOf(null)} /> : null}
    </>
  );
}
