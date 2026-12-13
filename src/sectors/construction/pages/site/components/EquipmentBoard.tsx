/**
 * The allocation board: requests waiting for the manager, then — site by site — which machine is where, since
 * when, for how many days and what it has accrued so far; under it the machines that are free or in the workshop
 * and the utilisation of every machine over the last 30 days.
 */
import { useMemo } from 'react';
import { Check, CircleAlert, Tractor, Truck, Undo2, X } from 'lucide-react';
import { BarChart, ChartCard, type ChartDatum, type ChartSeries } from '@/core/charts';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { formatAmount } from '@/core/money';
import { Badge, Button, DataTable, EmptyState, Money, Panel, type Column } from '@/core/ui';
import {
  bilingualText,
  equipmentTypeLabels,
  vocab,
  type AllocationRow,
  type BoqItem,
  type Equipment,
  type EquipmentUtilisationRow,
  type Project,
} from '@/sectors/construction/data';
import { useCounted, useDayCount, usePermissions, useUserName } from '../hooks';
import { daysPastPlan, formatPct } from '../lib';
import { m } from '../messages';
import { BoqItemCell, EquipmentStatusBadge, ProjectCell } from './bits';

export interface EquipmentActions {
  openMachine: (equipmentId: string) => void;
  allocate: (equipmentId?: string) => void;
  release: (allocationId: string) => void;
  approve: (allocationId: string) => void;
  reject: (allocationId: string) => void;
  toggleMaintenance: (equipment: Equipment) => void;
}

export interface EquipmentBoardProps {
  /** Active allocations in scope (the project filter). */
  onSite: readonly AllocationRow[];
  /** Requests awaiting approval in scope. */
  requests: readonly AllocationRow[];
  /** Active machines that are not on a site: available or in maintenance. */
  idle: readonly Equipment[];
  utilisation: readonly EquipmentUtilisationRow[];
  boqItems: ReadonlyMap<string, BoqItem>;
  actions: EquipmentActions;
}

function MachineName({ equipment, onOpen }: { equipment: Equipment | undefined; onOpen: (id: string) => void }) {
  const { tr, L } = useI18n();
  if (!equipment) return <span className="text-ink-3">—</span>;
  return (
    <span className="flex max-w-56 min-w-44 flex-col">
      <button type="button" onClick={() => onOpen(equipment.id)} className="w-fit text-start font-medium text-accent-ink hover:underline">
        {L(equipment)}
      </button>
      <span className="text-xs text-ink-2">
        <span className="num">{equipment.code}</span> <span className="ms-1">{tr(equipmentTypeLabels[equipment.type])}</span>
      </span>
    </span>
  );
}

export function EquipmentBoard({ onSite, requests, idle, utilisation, boqItems, actions }: EquipmentBoardProps) {
  const { tr, L, date, money, lang } = useI18n();
  const permissions = usePermissions();
  const userName = useUserName();
  const dayCount = useDayCount();
  const counted = useCounted();
  const today = todayISO();

  /* -------------------------------- by project ------------------------------ */
  const groups = useMemo(() => {
    const byProject = new Map<string, { project: Project | undefined; rows: AllocationRow[]; accrued: number }>();
    for (const row of onSite) {
      const key = row.allocation.projectId;
      const group = byProject.get(key) ?? { project: row.project, rows: [], accrued: 0 };
      group.rows.push(row);
      group.accrued += row.costToDate;
      byProject.set(key, group);
    }
    return [...byProject.values()].sort((a, b) => (a.project?.code ?? '').localeCompare(b.project?.code ?? ''));
  }, [onSite]);

  const siteColumns = (accrued: number): Column<AllocationRow>[] => [
    {
      key: 'machine',
      header: tr(m.machine),
      cell: ({ equipment, allocation }) => (
        <span className="flex flex-col items-start gap-1.5">
          <MachineName equipment={equipment} onOpen={actions.openMachine} />
          {/* On a phone the date and action columns give way, so they ride along with the machine. */}
          <span className="tabular text-xs whitespace-nowrap text-ink-2 sm:hidden">{tr(m.fromDate, { date: date(allocation.from, 'medium') })}</span>
          {permissions.canRequestEquipment ? (
            <Button size="sm" icon={Truck} className="sm:hidden" onClick={() => actions.release(allocation.id)}>
              {tr(m.release)}
            </Button>
          ) : null}
        </span>
      ),
      footer: tr(m.totalRow),
    },
    {
      key: 'item',
      header: tr(m.chargeToItem),
      cell: ({ allocation }) => <BoqItemCell item={allocation.boqItemId ? boqItems.get(allocation.boqItemId) : undefined} />,
      hideBelow: 'md',
    },
    {
      key: 'since',
      header: tr(m.onSiteSince),
      cell: ({ allocation }) => {
        const over = daysPastPlan(allocation.plannedTo, today);
        return (
          <span className="flex flex-col items-start gap-1">
            <span className="tabular whitespace-nowrap">{date(allocation.from, 'medium')}</span>
            {allocation.from > today ? (
              <Badge tone="info" size="sm">
                {tr(m.reserved)}
              </Badge>
            ) : null}
            {allocation.plannedTo ? (
              over > 0 ? (
                <Badge tone="warn" size="sm">
                  {tr(m.pastPlan, { days: dayCount(over) })}
                </Badge>
              ) : (
                <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.plannedUntilDate, { date: date(allocation.plannedTo, 'short') })}</span>
              )
            ) : null}
          </span>
        );
      },
      sortValue: ({ allocation }) => allocation.from,
      hideBelow: 'sm',
    },
    { key: 'days', header: tr(m.daysOnSite), align: 'end', cell: ({ days }) => <span className="num">{days}</span>, sortValue: ({ days }) => days, hideBelow: 'sm' },
    {
      key: 'rate',
      header: tr(vocab.dailyRate),
      align: 'end',
      cell: ({ allocation }) => <Money value={allocation.dailyRate} plain />,
      sortValue: ({ allocation }) => allocation.dailyRate,
      hideBelow: 'sm',
    },
    {
      key: 'accrued',
      header: tr(m.accruedOmr),
      align: 'end',
      cell: ({ costToDate }) => <Money value={costToDate} plain strong />,
      sortValue: ({ costToDate }) => costToDate,
      footer: <Money value={accrued} plain />,
    },
    ...(permissions.canRequestEquipment
      ? ([
          {
            key: 'action',
            header: tr(common.actions),
            cell: ({ allocation }) => (
              <Button size="sm" icon={Truck} onClick={() => actions.release(allocation.id)}>
                {tr(m.release)}
              </Button>
            ),
            hideBelow: 'sm',
          },
        ] satisfies Column<AllocationRow>[])
      : []),
  ];

  /* --------------------------------- requests ------------------------------- */
  const requestColumns: Column<AllocationRow>[] = [
    {
      key: 'machine',
      header: tr(m.machine),
      cell: ({ equipment, allocation }) => (
        <span className="flex flex-col items-start gap-1.5">
          <MachineName equipment={equipment} onOpen={actions.openMachine} />
          {equipment && (equipment.status !== 'available' || !equipment.active) ? (
            <Badge tone="warn" icon={CircleAlert} size="sm">
              {tr(m.notFreeNow)}
            </Badge>
          ) : null}
          {permissions.canManageEquipment ? (
            <span className="flex flex-wrap gap-2 sm:hidden">
              <Button size="sm" variant="primary" icon={Check} onClick={() => actions.approve(allocation.id)}>
                {tr(common.approve)}
              </Button>
              <Button size="sm" variant="danger" icon={X} onClick={() => actions.reject(allocation.id)}>
                {tr(common.reject)}
              </Button>
            </span>
          ) : null}
        </span>
      ),
    },
    { key: 'project', header: tr(vocab.project), cell: ({ project }) => <ProjectCell project={project} /> },
    {
      key: 'dates',
      header: tr(m.requestedDays),
      cell: ({ allocation }) => (
        <span className="flex flex-col text-[13px]">
          <span className="tabular whitespace-nowrap">{tr(m.fromDate, { date: date(allocation.from, 'medium') })}</span>
          {allocation.plannedTo ? <span className="tabular whitespace-nowrap text-ink-2">{tr(m.untilDate, { date: date(allocation.plannedTo, 'medium') })}</span> : null}
        </span>
      ),
    },
    { key: 'rate', header: tr(vocab.dailyRate), align: 'end', cell: ({ allocation }) => <Money value={allocation.dailyRate} plain />, hideBelow: 'sm' },
    {
      key: 'by',
      header: tr(m.requestedBy),
      cell: ({ allocation }) => (
        <span className="flex max-w-56 flex-col">
          <span className="whitespace-nowrap">{userName(allocation.requestedBy)}</span>
          {allocation.note ? (
            <span className="text-xs text-ink-2" dir="auto">
              {bilingualText(allocation, 'note', lang)}
            </span>
          ) : null}
        </span>
      ),
      hideBelow: 'md',
    },
    ...(permissions.canManageEquipment
      ? ([
          {
            key: 'action',
            header: tr(common.actions),
            cell: ({ allocation }) => (
              <span className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" icon={Check} onClick={() => actions.approve(allocation.id)}>
                  {tr(common.approve)}
                </Button>
                <Button size="sm" variant="danger" icon={X} onClick={() => actions.reject(allocation.id)}>
                  {tr(common.reject)}
                </Button>
              </span>
            ),
            hideBelow: 'sm',
          },
        ] satisfies Column<AllocationRow>[])
      : []),
  ];

  /* ---------------------------------- idle ---------------------------------- */
  const idleAction = (equipment: Equipment, className?: string) =>
    equipment.status === 'maintenance' ? (
      permissions.canManageEquipment ? (
        <Button size="sm" icon={Undo2} className={className} onClick={() => actions.toggleMaintenance(equipment)}>
          {tr(m.returnToService)}
        </Button>
      ) : null
    ) : permissions.canManageEquipment || permissions.canRequestEquipment ? (
      <Button size="sm" className={className} onClick={() => actions.allocate(equipment.id)}>
        {permissions.canManageEquipment ? tr(m.allocate) : tr(m.request)}
      </Button>
    ) : null;
  const idleColumns: Column<Equipment>[] = [
    {
      key: 'machine',
      header: tr(m.machine),
      cell: (equipment) => (
        <span className="flex flex-col items-start gap-1.5">
          <MachineName equipment={equipment} onOpen={actions.openMachine} />
          {/* In a narrow table (a phone, or the half-width panel at 1280–1440) the status rides along here; on a phone the action column gives way to a button too. */}
          <span className="@min-[40rem]:hidden">
            <EquipmentStatusBadge equipment={equipment} size="sm" />
          </span>
          {idleAction(equipment, 'sm:hidden')}
        </span>
      ),
      sortValue: (equipment) => equipment.code,
    },
    { key: 'rate', header: tr(vocab.dailyRate), align: 'end', cell: (equipment) => <Money value={equipment.dailyRate} plain />, sortValue: (equipment) => equipment.dailyRate },
    { key: 'status', header: tr(common.status), cell: (equipment) => <EquipmentStatusBadge equipment={equipment} size="sm" />, sortValue: (equipment) => equipment.status, hideBelowWidth: 640 },
    ...(permissions.canManageEquipment || permissions.canRequestEquipment
      ? ([{ key: 'action', header: tr(common.actions), cell: (equipment) => idleAction(equipment), hideBelow: 'sm' }] satisfies Column<Equipment>[])
      : []),
  ];

  /* ------------------------------- utilisation ------------------------------ */
  const utilisationSeries = useMemo<ChartSeries[]>(() => [{ id: 'pct', label: tr(m.utilisationSeries), color: 'accent' }], [tr]);
  const utilisationData = useMemo<ChartDatum[]>(
    () => utilisation.map((row) => ({ key: row.equipment.id, label: `${row.equipment.code} ${L(row.equipment)}`, values: { pct: Math.round(row.utilisationPct * 10) / 10 } })),
    [utilisation, L],
  );

  return (
    <div className="flex flex-col gap-4">
      {requests.length > 0 ? (
        <Panel
          title={tr(m.requestsTitle)}
          subtitle={permissions.canManageEquipment ? tr(m.requestsSubtitleManager) : tr(m.requestsSubtitle)}
          padding="none"
          id="equipment-requests"
        >
          <DataTable bare caption={tr(m.requestsTitle)} columns={requestColumns} rows={requests} rowKey={(row) => row.allocation.id} pageSize={0} />
        </Panel>
      ) : null}

      {groups.length > 0 ? (
        groups.map((group) => (
          <Panel
            key={group.project?.id ?? 'unknown'}
            title={group.project ? `${group.project.code} ${L(group.project)}` : '—'}
            subtitle={`${counted(group.rows.length, m.machinesOnSiteOne, m.machinesOnSite)}${tr(m.listSeparator)}${tr(m.accruedSoFar, { amount: money(group.accrued) })}`}
            padding="none"
          >
            <DataTable
              bare
              caption={group.project ? L(group.project) : tr(m.tabBoard)}
              columns={siteColumns(group.accrued)}
              rows={group.rows}
              rowKey={(row) => row.allocation.id}
              pageSize={0}
              initialSort={{ key: 'since', dir: 'asc' }}
            />
          </Panel>
        ))
      ) : (
        <Panel>
          <EmptyState
            icon={Tractor}
            title={tr(m.noneOnSiteTitle)}
            description={permissions.canManageEquipment ? tr(m.noneOnSiteBodyManager) : tr(m.noneOnSiteBody)}
            action={
              permissions.canManageEquipment || permissions.canRequestEquipment ? (
                <Button size="sm" onClick={() => actions.allocate()}>
                  {permissions.canManageEquipment ? tr(m.allocateEquipment) : tr(m.requestEquipment)}
                </Button>
              ) : undefined
            }
          />
        </Panel>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={tr(m.idleTitle)} subtitle={tr(m.idleSubtitle)} padding="none">
          <DataTable
            bare
            caption={tr(m.idleTitle)}
            columns={idleColumns}
            rows={idle}
            rowKey={(equipment) => equipment.id}
            pageSize={0}
            initialSort={{ key: 'machine', dir: 'asc' }}
            empty={<EmptyState icon={Tractor} title={tr(m.noIdleMachines)} />}
          />
        </Panel>

        <ChartCard
          title={tr(m.utilisationTitle)}
          subtitle={tr(m.utilisationSubtitle)}
          table={{
            headers: [tr(m.machine), tr(m.daysOnSite), tr(m.utilisationSeries), tr(m.chargeOutValueOmr)],
            rows: utilisation.map((row) => [`${row.equipment.code} ${L(row.equipment)}`, row.daysAllocated, formatPct(row.utilisationPct), formatAmount(row.value)]),
          }}
        >
          <BarChart
            data={utilisationData}
            series={utilisationSeries}
            orientation="horizontal"
            valueFormat={(value) => `${value}%`}
            tooltipFormat={(value) => formatPct(value)}
            showValues
            onSelect={(datum) => (datum.key ? actions.openMachine(datum.key) : undefined)}
            ariaLabel={tr(m.utilisationAria)}
          />
        </ChartCard>
      </div>
    </div>
  );
}
