/**
 * Workshop: job cards for services, tyres and repairs (open first, then
 * history), vehicles due for service by odometer, and what each vehicle
 * costs to keep on the road over a period.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, ClipboardList, Fuel, Gauge, Plus, Wallet, Wrench } from 'lucide-react';
import { BarChart, ChartCard, chartTable, formatAxisOMR, type ChartDatum, type ChartSeries } from '@/core/charts';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { scrollToInPage } from '@/core/lib/scroll';
import { Badge, Button, Combobox, DataTable, EmptyState, Money, PageHeader, Panel, SegmentedControl, Select, StatTile, type Column } from '@/core/ui';
import {
  fleetCostSummary,
  inPeriod,
  MAINTENANCE_TYPES,
  maintenanceStatus,
  maintenanceType,
  SERVICE_DUE_SOON_KM,
  useLogistics,
  useLogisticsQuery,
  vehicleServiceDue,
  type MaintenanceStatus,
  type MaintenanceType,
  type ServiceDue,
  type Vehicle,
  type VehicleCostSummary,
} from '@/sectors/logistics/data';
import { RecordsNotice, useRecordsStart } from '@/sectors/logistics/shared';
import { Plate, ServiceProgress, VehicleStatusBadge } from './components/bits';
import { useJobActions } from './components/JobActions';
import { JobsTable } from './components/JobsTable';
import { PeriodFilter } from './components/PeriodFilter';
import { useFleetPermissions, usePeriodFilter } from './hooks';
import { buildJobRows, csvMoney, defaultFleetPeriod } from './lib';
import { m } from './messages';

type StatusFilter = 'all' | MaintenanceStatus;
const STATUS_FILTERS: readonly StatusFilter[] = ['all', 'open', 'completed'];

interface CostRow extends VehicleCostSummary {
  vehicle: Vehicle;
  jobs: number;
}

interface ServiceRow {
  service: ServiceDue;
  vehicle: Vehicle;
  /** An open periodic-service job card of this vehicle, if one exists. */
  openServiceJob: string | null;
}

export default function WorkshopPage() {
  const { tr, L, num, money } = useI18n();
  const { path } = useWorkspace();
  const [params, patchQuery] = useQueryParams();
  const { canManage } = useFleetPermissions();
  const jobs = useJobActions(canManage);
  const today = todayISO();
  const recordsStart = useRecordsStart('fleet');
  const filter = usePeriodFilter(defaultFleetPeriod(recordsStart, today));
  useDocumentTitle(tr(m.workshopTitle));

  const vehicles = useLogistics((state) => state.vehicles);
  const maintenanceJobs = useLogistics((state) => state.maintenanceJobs);
  const { period } = filter;

  /* -------------------------------- job cards -------------------------------- */
  const statusParam = params.get('status');
  const status: StatusFilter = STATUS_FILTERS.includes(statusParam as StatusFilter) ? (statusParam as StatusFilter) : 'all';
  const requestedVehicle = params.get('vehicle');
  const vehicleId = vehicles.some((vehicle) => vehicle.id === requestedVehicle) ? requestedVehicle : null;
  const [type, setType] = useState<MaintenanceType | ''>('');
  // Each change patches the live address, so two changes made in quick succession both survive.
  const setFilter = (patch: { status?: StatusFilter; vehicle?: string | null }) => {
    const query: Record<string, string> = {};
    if (patch.status !== undefined) query.status = patch.status === 'all' ? '' : patch.status;
    if (patch.vehicle !== undefined) query.vehicle = patch.vehicle ?? '';
    patchQuery(query);
  };

  const allRows = useMemo(() => buildJobRows({ maintenanceJobs, vehicles }), [maintenanceJobs, vehicles]);
  const rows = useMemo(
    () => allRows.filter((row) => (status === 'all' || row.job.status === status) && (!vehicleId || row.job.vehicleId === vehicleId) && (type === '' || row.job.type === type)),
    [allRows, status, vehicleId, type],
  );
  const openRows = useMemo(() => allRows.filter((row) => row.job.status === 'open'), [allRows]);
  const openEstimate = openRows.reduce((sum, row) => sum + row.total, 0);
  const inWorkshop = vehicles.filter((vehicle) => vehicle.status === 'in_workshop').length;
  const filtered = status !== 'all' || vehicleId !== null || type !== '';

  /* ------------------------------ cost per vehicle ---------------------------- */
  const costs = useLogisticsQuery((data) => fleetCostSummary(data, period, today), [period, today]);
  const costRows = useMemo<CostRow[]>(() => {
    const byId = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));
    const jobsByVehicle = new Map<string, number>();
    for (const job of maintenanceJobs) {
      if (job.status === 'completed' && inPeriod(job.completedDate, period)) jobsByVehicle.set(job.vehicleId, (jobsByVehicle.get(job.vehicleId) ?? 0) + 1);
    }
    return costs.rows
      .filter((row) => byId.has(row.vehicleId) && (row.runningCost > 0 || row.km > 0))
      .map((row) => ({ ...row, vehicle: byId.get(row.vehicleId)!, jobs: jobsByVehicle.get(row.vehicleId) ?? 0 }));
  }, [costs.rows, vehicles, maintenanceJobs, period]);
  const completedInPeriod = costRows.reduce((sum, row) => sum + row.jobs, 0);

  const costSeries = useMemo<ChartSeries[]>(
    () => [
      { id: 'maintenance', label: tr(m.seriesMaintenance) },
      { id: 'fuel', label: tr(m.seriesFuel) },
    ],
    [tr],
  );
  const costData = useMemo<ChartDatum[]>(
    () =>
      costRows
        .filter((row) => row.runningCost > 0)
        .map((row) => ({ key: row.vehicleId, label: `${row.vehicle.code}  ${L(row.vehicle, 'plate')}`, values: { maintenance: row.maintenanceCost, fuel: row.fuelCost } })),
    [costRows, L],
  );

  const costColumns = useMemo<Column<CostRow>[]>(
    () => [
      {
        key: 'vehicle',
        header: tr(m.vehicleHeader),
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
        key: 'jobs',
        header: tr(m.colJobsCount),
        align: 'end',
        cell: ({ jobs: count }) => <span className="num">{count}</span>,
        sortValue: ({ jobs: count }) => count,
        footer: <span className="num">{completedInPeriod}</span>,
      },
      {
        key: 'maintenance',
        header: tr(m.colMaintenance),
        align: 'end',
        cell: (row) => <Money value={row.maintenanceCost} plain />,
        sortValue: (row) => row.maintenanceCost,
        footer: <Money value={costs.totals.maintenanceCost} plain />,
      },
      {
        key: 'fuel',
        header: tr(m.colFuel),
        align: 'end',
        cell: (row) => (row.vehicle.kind === 'truck' ? <Money value={row.fuelCost} plain /> : <span className="text-ink-3">—</span>),
        sortValue: (row) => row.fuelCost,
        footer: <Money value={costs.totals.fuelCost} plain />,
      },
      {
        key: 'running',
        header: tr(m.colRunning),
        align: 'end',
        cell: (row) => <Money value={row.runningCost} plain strong />,
        sortValue: (row) => row.runningCost,
        footer: <Money value={costs.totals.runningCost} plain />,
      },
      {
        key: 'km',
        header: tr(m.colKm),
        align: 'end',
        cell: (row) => <span className="num">{num(row.km, row.km % 1 ? 1 : 0)}</span>,
        sortValue: (row) => row.km,
        footer: <span className="num">{num(costs.totals.km, costs.totals.km % 1 ? 1 : 0)}</span>,
      },
      {
        key: 'perKm',
        header: tr(m.colCostPerKm),
        align: 'end',
        cell: (row) => (row.costPerKm !== null ? <Money value={Math.round(row.costPerKm)} plain /> : <span className="text-ink-3">—</span>),
        sortValue: (row) => row.costPerKm,
        footer: costs.totals.costPerKm !== null ? <Money value={Math.round(costs.totals.costPerKm)} plain /> : '—',
      },
    ],
    [tr, num, path, costs.totals, completedInPeriod],
  );

  /* -------------------------------- service due ------------------------------- */
  const serviceDue = useLogisticsQuery((data) => vehicleServiceDue(data));
  const serviceRows = useMemo<ServiceRow[]>(() => {
    const byId = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));
    return serviceDue
      .filter((service) => byId.has(service.vehicleId))
      .map((service) => ({
        service,
        vehicle: byId.get(service.vehicleId)!,
        openServiceJob: maintenanceJobs.find((job) => job.vehicleId === service.vehicleId && job.status === 'open' && job.type === 'service')?.number ?? null,
      }));
  }, [serviceDue, vehicles, maintenanceJobs]);
  const overdue = serviceRows.filter((row) => row.service.status === 'overdue').length;

  return (
    <>
      <PageHeader
        title={tr(m.workshopTitle)}
        subtitle={tr(m.workshopSubtitle)}
        actions={
          canManage ? (
            <Button variant="primary" icon={Plus} onClick={() => jobs.create(vehicleId ? { vehicleId } : undefined)}>
              {tr(m.newJob)}
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile
          label={tr(m.tileOpenJobs)}
          value={openRows.length}
          hint={tr(m.tileOpenJobsHint, { n: inWorkshop })}
          icon={Wrench}
          tone={openRows.length > 0 ? 'warn' : 'good'}
          onClick={() => setFilter({ status: status === 'open' ? 'all' : 'open' })}
          className={status === 'open' ? 'border-accent bg-accent-soft/40 hover:border-accent' : undefined}
        />
        <StatTile label={tr(m.tileOpenEstimate)} value={<Money value={openEstimate} />} hint={tr(m.tileOpenEstimateHint)} icon={ClipboardList} tone="neutral" />
        <StatTile
          className="col-span-2 lg:col-span-1"
          label={tr(m.tileServiceDue)}
          value={serviceRows.length}
          hint={tr(m.tileServiceDueHint, { n: overdue })}
          icon={Gauge}
          tone={overdue > 0 ? 'bad' : serviceRows.length > 0 ? 'warn' : 'good'}
          onClick={() => scrollToInPage(document.getElementById('service-due'))}
        />
      </div>

      <Panel title={tr(m.jobsTitle)} subtitle={tr(m.jobsSubtitle)} padding="none" className="mb-5">
        <JobsTable
          bare
          rows={rows}
          actions={jobs}
          canManage={canManage}
          showVehicle
          csvName={`workshop-jobs-${today}`}
          toolbar={
            <>
              <SegmentedControl
                label={tr(m.jobStatusFilter)}
                size="sm"
                value={status}
                onChange={(value) => setFilter({ status: value })}
                options={[
                  { value: 'all', label: tr(m.jobStatusAll) },
                  { value: 'open', label: `${tr(maintenanceStatus.open)} (${openRows.length})` },
                  { value: 'completed', label: tr(maintenanceStatus.completed) },
                ]}
              />
              <Combobox
                aria-label={tr(m.jobFilterVehicle)}
                className="w-full sm:w-56"
                options={vehicles.map((vehicle) => ({ value: vehicle.id, label: `${L(vehicle, 'plate')}  ${L(vehicle)}`, hint: vehicle.code }))}
                value={vehicleId}
                onChange={(value) => setFilter({ vehicle: value })}
                placeholder={tr(m.allVehicles)}
                clearable
              />
              <Select
                aria-label={tr(m.jobFilterType)}
                className="w-full sm:w-44"
                value={type}
                onChange={(value) => setType(value as MaintenanceType | '')}
                options={[{ value: '', label: tr(m.jobTypeAll) }, ...MAINTENANCE_TYPES.map((value) => ({ value, label: tr(maintenanceType[value]) }))]}
              />
              {filtered ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setType('');
                    setFilter({ status: 'all', vehicle: null });
                  }}
                >
                  {tr(m.clearFilters)}
                </Button>
              ) : null}
            </>
          }
          empty={
            allRows.length === 0 ? (
              <EmptyState
                icon={Wrench}
                title={tr(m.noJobsTitle)}
                description={tr(m.noJobsBody)}
                action={
                  canManage ? (
                    <Button variant="primary" icon={Plus} onClick={() => jobs.create()}>
                      {tr(m.newJob)}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <EmptyState icon={Wrench} title={tr(m.noJobMatchTitle)} description={tr(m.noJobMatchBody)} />
            )
          }
        />
      </Panel>

      <Panel
        title={
          <span className="flex flex-wrap items-center gap-2">
            {tr(m.serviceDueTitle)}
            {serviceRows.length > 0 ? <span className="num rounded-full bg-sunken px-2 text-xs leading-5 font-medium text-ink-2">{serviceRows.length}</span> : null}
            {overdue > 0 ? (
              <Badge tone="bad" size="sm">
                {tr(m.tileServiceDueHint, { n: overdue })}
              </Badge>
            ) : null}
          </span>
        }
        subtitle={tr(m.serviceDueSubtitle, { km: num(SERVICE_DUE_SOON_KM) })}
        padding="none"
        className="mb-6 scroll-mt-4"
        id="service-due"
      >
        {serviceRows.length === 0 ? (
          <EmptyState icon={CircleCheck} title={tr(m.serviceDueEmpty)} className="py-8" />
        ) : (
          <ul className="divide-y divide-line">
            {serviceRows.map(({ service, vehicle, openServiceJob }) => (
              <li key={vehicle.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
                <div className="min-w-0 flex-1 basis-56">
                  <Link to={path(`fleet/${vehicle.id}`)} className="rounded-sm font-medium text-accent-ink hover:underline">
                    <Plate vehicle={vehicle} />
                  </Link>
                  <span className="ms-2 text-sm text-ink-2">{L(vehicle)}</span>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
                    <VehicleStatusBadge status={vehicle.status} size="sm" />
                    <span>{tr(m.sinceService, { km: num(service.kmSinceService, service.kmSinceService % 1 ? 1 : 0) })}</span>
                  </p>
                </div>
                <ServiceProgress vehicle={vehicle} service={service} className="w-full sm:w-56" />
                <div className="flex min-w-40 justify-end">
                  {openServiceJob ? (
                    <span className="text-[13px] text-ink-2">{tr(m.serviceJobOpen, { number: openServiceJob })}</span>
                  ) : canManage ? (
                    <Button size="sm" icon={Wrench} onClick={() => jobs.create({ vehicleId: vehicle.id, type: 'service' })}>
                      {tr(m.openServiceJob)}
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-[15px] font-semibold text-ink">{tr(m.costPerTruckTitle)}</h2>
          <p className="mt-0.5 text-[13px] text-ink-2">{tr(m.costSectionHint)}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <PeriodFilter filter={filter} />
        </div>
      </div>
      <RecordsNotice kind="fleet" period={period} recordsStart={recordsStart} className="mb-4" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile
          label={tr(m.tileMaintenanceSpend)}
          value={<Money value={costs.totals.maintenanceCost} />}
          hint={tr(m.tileMaintenanceSpendHint, { n: completedInPeriod })}
          icon={Wallet}
        />
        <StatTile
          label={tr(m.tileFuelSpend)}
          value={<Money value={costs.totals.fuelCost} />}
          hint={tr(m.tileFuelSpendHint, { litres: num(costs.totals.fuelLitres, 0) })}
          icon={Fuel}
        />
        <StatTile
          className="col-span-2 lg:col-span-1"
          label={tr(m.tileRunningPerKm)}
          value={costs.totals.costPerKm !== null ? <Money value={Math.round(costs.totals.costPerKm)} /> : '—'}
          hint={tr(m.tileRunningPerKmHint, { km: num(costs.totals.km, 0) })}
          icon={Gauge}
        />
      </div>
      {costRows.length === 0 ? (
        <Panel>
          <EmptyState icon={Wallet} title={tr(m.noCostsTitle)} description={tr(m.noCostsBody)} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-4">
          <ChartCard
            title={tr(m.costChartTitle)}
            subtitle={filter.label}
            legend={costSeries}
            table={chartTable(costData, costSeries, { categoryHeader: tr(m.vehicleHeader), format: money, total: tr(m.costRunning) })}
          >
            <BarChart
              data={costData}
              series={costSeries}
              mode="stacked"
              orientation="horizontal"
              valueFormat={formatAxisOMR}
              tooltipFormat={money}
              ariaLabel={tr(m.costPerTruckAria)}
            />
          </ChartCard>
          <Panel title={tr(m.costTableTitle)} subtitle={filter.label} padding="none">
            <DataTable
              bare
              caption={tr(m.costTableTitle)}
              rows={costRows}
              rowKey={(row) => row.vehicleId}
              columns={costColumns}
              pageSize={0}
              csv={{
                filename: `fleet-costs-${today}.csv`,
                headers: [tr(m.csvFleetNo), tr(m.colPlate), tr(m.colJobsCount), tr(m.colMaintenance), tr(m.colFuel), tr(m.colRunning), tr(m.colKm), tr(m.colCostPerKm)],
                row: (row) => [
                  row.vehicle.code,
                  L(row.vehicle, 'plate'),
                  row.jobs,
                  csvMoney(row.maintenanceCost),
                  csvMoney(row.fuelCost),
                  csvMoney(row.runningCost),
                  row.km,
                  row.costPerKm !== null ? csvMoney(Math.round(row.costPerKm)) : '',
                ],
              }}
            />
          </Panel>
        </div>
      )}

      {jobs.dialogs}
    </>
  );
}
