/**
 * The two registers of the equipment screen: `EquipmentRegister` (every machine with its rate, status, where it
 * is and its utilisation) and `AllocationHistory` (every stay and request, with days and cost, and the totals
 * per project).
 */
import { useMemo, useState } from 'react';
import { Ellipsis, Pencil, Tractor, Truck, Undo2, Wrench } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { formatAmount } from '@/core/money';
import {
  Button,
  DataTable,
  DropdownMenu,
  EmptyState,
  IconButton,
  Money,
  Panel,
  ProgressBar,
  SearchInput,
  Select,
  matchesSearch,
  type Column,
  type MenuItem,
} from '@/core/ui';
import {
  allocationStatusLabels,
  equipmentOwnershipLabels,
  equipmentStatusLabels,
  equipmentTypeLabels,
  vocab,
  type AllocationRow,
  type AllocationStatus,
  type BoqItem,
  type Equipment,
  type EquipmentUtilisationRow,
} from '@/sectors/construction/data';
import { usePermissions, useUserName } from '../hooks';
import { ALLOCATION_STATUSES, equipmentTotalsByProject, formatPct, type ProjectEquipmentTotals } from '../lib';
import { m } from '../messages';
import { AllocationStatusBadge, EquipmentStatusBadge, ProjectCell } from './bits';
import type { EquipmentActions } from './EquipmentBoard';

/* -------------------------------- register -------------------------------- */

type RegisterFilter = '' | 'available' | 'allocated' | 'maintenance' | 'inactive';

interface RegisterRow {
  equipment: Equipment;
  usage?: EquipmentUtilisationRow;
}

const statusKey = (equipment: Equipment): Exclude<RegisterFilter, ''> => (equipment.active ? equipment.status : 'inactive');

export interface EquipmentRegisterProps {
  equipment: readonly Equipment[];
  utilisation: readonly EquipmentUtilisationRow[];
  actions: EquipmentActions & { edit: (equipmentId: string) => void; add: () => void };
}

export function EquipmentRegister({ equipment, utilisation, actions }: EquipmentRegisterProps) {
  const { tr, L, lang } = useI18n();
  const permissions = usePermissions();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RegisterFilter>('');

  const rows = useMemo<RegisterRow[]>(() => {
    const usage = new Map(utilisation.map((row) => [row.equipment.id, row]));
    return equipment.map((machine) => ({ equipment: machine, usage: usage.get(machine.id) }));
  }, [equipment, utilisation]);
  const visible = useMemo(
    () =>
      rows
        .filter((row) => !filter || statusKey(row.equipment) === filter)
        .filter(({ equipment: machine }) =>
          matchesSearch(`${machine.code} ${machine.name_ar} ${machine.name_en} ${machine.plate ?? ''} ${machine.rentedFrom ?? ''} ${tr(equipmentTypeLabels[machine.type])}`, query),
        ),
    [rows, filter, query, tr],
  );

  const columns = useMemo<Column<RegisterRow>[]>(
    () => [
      {
        key: 'code',
        header: tr(m.assetTag),
        cell: ({ equipment: machine }) => <span className="num font-medium whitespace-nowrap text-accent-ink">{machine.code}</span>,
        sortValue: ({ equipment: machine }) => machine.code,
      },
      {
        key: 'name',
        header: tr(m.machine),
        cell: ({ equipment: machine }) => (
          <span className="flex max-w-64 min-w-40 flex-col">
            <span className="font-medium">{L(machine)}</span>
            {machine.plate ? <span className="num self-start text-xs text-ink-2">{machine.plate}</span> : null}
          </span>
        ),
        sortValue: ({ equipment: machine }) => L(machine),
      },
      {
        key: 'type',
        header: tr(common.type),
        cell: ({ equipment: machine }) => <span className="whitespace-nowrap">{tr(equipmentTypeLabels[machine.type])}</span>,
        sortValue: ({ equipment: machine }) => tr(equipmentTypeLabels[machine.type]),
        hideBelow: 'md',
      },
      {
        key: 'ownership',
        header: tr(m.ownership),
        cell: ({ equipment: machine }) => (
          <span className="flex max-w-44 flex-col">
            <span>{tr(equipmentOwnershipLabels[machine.ownership])}</span>
            {machine.rentedFrom ? (
              <span className="truncate text-xs text-ink-2" title={machine.rentedFrom} dir="auto">
                {machine.rentedFrom}
              </span>
            ) : null}
          </span>
        ),
        sortValue: ({ equipment: machine }) => machine.ownership,
        hideBelowWidth: 1024,
      },
      {
        key: 'rate',
        header: tr(m.dailyRateOmr),
        align: 'end',
        cell: ({ equipment: machine }) => <Money value={machine.dailyRate} plain />,
        sortValue: ({ equipment: machine }) => machine.dailyRate,
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: ({ equipment: machine, usage }) => (
          <span className="flex flex-col items-start gap-1">
            <EquipmentStatusBadge equipment={machine} size="sm" />
            {usage?.current?.project ? <span className="num text-xs text-ink-2">{usage.current.project.code}</span> : null}
          </span>
        ),
        sortValue: ({ equipment: machine }) => statusKey(machine),
      },
      {
        key: 'utilisation',
        header: tr(m.utilisation30),
        cell: ({ usage }) =>
          usage ? (
            <span className="flex w-32 items-center gap-2">
              <ProgressBar value={usage.utilisationPct} size="sm" className="flex-1" label={undefined} />
              <span className="num w-11 text-xs text-ink-2 ltr:text-end rtl:text-start">{formatPct(usage.utilisationPct)}</span>
            </span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ usage }) => usage?.utilisationPct ?? null,
        hideBelow: 'md',
      },
      ...(permissions.canManageEquipment || permissions.canRequestEquipment
        ? ([
            {
              key: 'actions',
              header: tr(common.actions),
              cell: ({ equipment: machine, usage }) => {
                const items: MenuItem[] = [
                  { id: 'edit', label: tr(common.edit), icon: Pencil, onSelect: () => actions.edit(machine.id), hidden: !permissions.canManageEquipment },
                  {
                    id: 'allocate',
                    label: permissions.canManageEquipment ? tr(m.allocate) : tr(m.request),
                    icon: Tractor,
                    onSelect: () => actions.allocate(machine.id),
                    hidden: !machine.active || (permissions.canManageEquipment ? machine.status !== 'available' : machine.status === 'allocated'),
                  },
                  {
                    id: 'release',
                    label: tr(m.release),
                    icon: Truck,
                    onSelect: () => (usage?.current ? actions.release(usage.current.allocation.id) : undefined),
                    hidden: !permissions.canRequestEquipment || !usage?.current,
                  },
                  {
                    id: 'maintenance',
                    label: machine.status === 'maintenance' ? tr(m.returnToService) : tr(m.sendToMaintenance),
                    icon: machine.status === 'maintenance' ? Undo2 : Wrench,
                    onSelect: () => actions.toggleMaintenance(machine),
                    hidden: !permissions.canManageEquipment || !machine.active || machine.status === 'allocated',
                  },
                ];
                if (items.every((item) => 'hidden' in item && item.hidden)) return null;
                return (
                  <DropdownMenu
                    label={tr(m.actionsFor, { code: machine.code })}
                    trigger={<IconButton icon={Ellipsis} label={tr(m.actionsFor, { code: machine.code })} size="sm" />}
                    items={items}
                  />
                );
              },
            },
          ] satisfies Column<RegisterRow>[])
        : []),
    ],
    [tr, L, permissions.canManageEquipment, permissions.canRequestEquipment, actions],
  );

  return (
    <DataTable
      caption={tr(m.tabRegister)}
      columns={columns}
      rows={visible}
      rowKey={(row) => row.equipment.id}
      onRowClick={(row) => actions.openMachine(row.equipment.id)}
      initialSort={{ key: 'code', dir: 'asc' }}
      pageSize={20}
      toolbar={
        <>
          <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchEquipment)} aria-label={tr(m.searchEquipment)} className="w-full sm:w-72" />
          <Select
            className="w-full sm:w-48"
            aria-label={tr(m.filterStatus)}
            value={filter}
            onChange={(value) => setFilter(value as RegisterFilter)}
            options={[
              { value: '', label: tr(m.allStatuses) },
              ...(['available', 'allocated', 'maintenance'] as const).map((value) => ({ value, label: tr(equipmentStatusLabels[value]) })),
              { value: 'inactive', label: tr(m.inactive) },
            ]}
          />
        </>
      }
      empty={
        equipment.length === 0 ? (
          <EmptyState
            icon={Tractor}
            title={tr(m.noEquipmentTitle)}
            description={permissions.canManageEquipment ? tr(m.noEquipmentBody) : undefined}
            action={
              permissions.canManageEquipment ? (
                <Button size="sm" onClick={actions.add}>
                  {tr(m.addEquipment)}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <EmptyState
            icon={Tractor}
            title={tr(m.noEquipmentMatch)}
            action={
              <Button
                size="sm"
                onClick={() => {
                  setQuery('');
                  setFilter('');
                }}
              >
                {tr(m.showAll)}
              </Button>
            }
          />
        )
      }
      csv={{
        filename: `${tr(m.equipmentCsv)}-${lang}.csv`,
        headers: [tr(m.assetTag), tr(m.machine), tr(common.type), tr(m.ownership), tr(m.rentedFrom), tr(m.plateOrSerial), tr(m.dailyRateOmr), tr(common.status), tr(m.onSiteAtHeader), tr(m.utilisation30)],
        row: ({ equipment: machine, usage }) => [
          machine.code,
          L(machine),
          tr(equipmentTypeLabels[machine.type]),
          tr(equipmentOwnershipLabels[machine.ownership]),
          machine.rentedFrom ?? '',
          machine.plate ?? '',
          formatAmount(machine.dailyRate, { grouping: false }),
          machine.active ? tr(equipmentStatusLabels[machine.status]) : tr(m.inactive),
          usage?.current?.project?.code ?? '',
          usage ? Math.round(usage.utilisationPct * 10) / 10 : '',
        ],
      }}
    />
  );
}

/* --------------------------------- history -------------------------------- */

const isAllocationStatus = (value: string): value is AllocationStatus => (ALLOCATION_STATUSES as readonly string[]).includes(value);

export interface AllocationHistoryProps {
  /** Allocation rows in scope (the project filter), newest first. */
  rows: readonly AllocationRow[];
  boqItems: ReadonlyMap<string, BoqItem>;
  onOpenMachine: (equipmentId: string) => void;
}

export function AllocationHistory({ rows, boqItems, onOpenMachine }: AllocationHistoryProps) {
  const { tr, L, lang, date } = useI18n();
  const userName = useUserName();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<AllocationStatus | ''>('');

  const byProject = useMemo(() => equipmentTotalsByProject(rows), [rows]);
  const projectTotals = useMemo(
    () =>
      byProject.reduce(
        (sum, row) => ({
          allocations: sum.allocations + row.allocations,
          days: sum.days + row.days,
          posted: sum.posted + row.posted,
          accruing: sum.accruing + row.accruing,
          total: sum.total + row.total,
        }),
        { allocations: 0, days: 0, posted: 0, accruing: 0, total: 0 },
      ),
    [byProject],
  );

  const visible = useMemo(
    () =>
      rows
        .filter((row) => !status || row.allocation.status === status)
        .filter(({ allocation, equipment, project }) =>
          matchesSearch(
            `${allocation.number} ${equipment?.code ?? ''} ${equipment?.name_ar ?? ''} ${equipment?.name_en ?? ''} ${project?.code ?? ''} ${project?.name_ar ?? ''} ${project?.name_en ?? ''} ${allocation.note ?? ''} ${allocation.note_en ?? ''}`,
            query,
          ),
        ),
    [rows, status, query],
  );
  const totals = useMemo(
    () => ({ days: visible.reduce((sum, row) => sum + row.days, 0), cost: visible.reduce((sum, row) => sum + row.costToDate, 0) }),
    [visible],
  );

  const projectColumns: Column<ProjectEquipmentTotals>[] = [
    { key: 'project', header: tr(vocab.project), cell: (row) => <ProjectCell project={row.project} />, footer: tr(m.totalRow) },
    {
      key: 'allocations',
      header: tr(m.stays),
      align: 'end',
      cell: (row) => <span className="num">{row.allocations}</span>,
      footer: <span className="num">{projectTotals.allocations}</span>,
      hideBelow: 'sm',
    },
    { key: 'days', header: tr(m.machineDays), align: 'end', cell: (row) => <span className="num">{row.days}</span>, footer: <span className="num">{projectTotals.days}</span> },
    {
      key: 'posted',
      header: tr(m.postedOmr),
      align: 'end',
      cell: (row) => <Money value={row.posted} plain />,
      footer: <Money value={projectTotals.posted} plain />,
      hideBelow: 'sm',
    },
    {
      key: 'accruing',
      header: tr(m.accruedOmr),
      align: 'end',
      cell: (row) => <Money value={row.accruing} plain />,
      footer: <Money value={projectTotals.accruing} plain />,
      hideBelow: 'sm',
    },
    { key: 'total', header: tr(m.totalCostOmr), align: 'end', cell: (row) => <Money value={row.total} plain strong />, footer: <Money value={projectTotals.total} plain /> },
  ];

  const columns = useMemo<Column<AllocationRow>[]>(
    () => [
      {
        key: 'number',
        header: tr(m.allocationNo),
        cell: ({ allocation }) => (
          <span className="flex flex-col items-start gap-1">
            <span className="num font-medium whitespace-nowrap text-accent-ink">{allocation.number}</span>
            <span className="sm:hidden">
              <AllocationStatusBadge status={allocation.status} size="sm" />
            </span>
          </span>
        ),
        sortValue: ({ allocation }) => allocation.number,
        footer: tr(m.totalRow),
      },
      {
        key: 'machine',
        header: tr(m.machine),
        cell: ({ equipment }) =>
          equipment ? (
            <span className="flex max-w-44 min-w-36 flex-col">
              <span>{L(equipment)}</span>
              <span className="num self-start text-xs text-ink-2">{equipment.code}</span>
            </span>
          ) : (
            '—'
          ),
        sortValue: ({ equipment }) => equipment?.code ?? null,
      },
      {
        key: 'project',
        header: tr(vocab.project),
        // The project and, under its code, the BOQ item the stay is charged to.
        cell: ({ project, allocation }) => {
          const item = allocation.boqItemId ? boqItems.get(allocation.boqItemId) : undefined;
          return (
            <span className="flex flex-col items-start gap-0.5">
              <ProjectCell project={project} />
              {item ? (
                <span className="text-xs text-ink-2" title={L(item, 'description')}>
                  {tr(m.chargeToItem)} <span className="num">{item.code}</span>
                </span>
              ) : null}
            </span>
          );
        },
        sortValue: ({ project }) => project?.code ?? null,
        hideBelow: 'sm',
      },
      {
        key: 'from',
        header: tr(m.stay),
        cell: ({ allocation }) => (
          <span className="flex flex-col text-[13px]">
            <span className="tabular whitespace-nowrap">{date(allocation.from, 'short')}</span>
            {allocation.to ? (
              <span className="tabular whitespace-nowrap text-ink-2">{date(allocation.to, 'short')}</span>
            ) : allocation.status === 'active' ? (
              <span className="text-xs text-ink-2">{tr(m.stillOnSite)}</span>
            ) : allocation.plannedTo ? (
              <span className="max-w-32 text-xs text-ink-2">{tr(m.plannedUntilDate, { date: date(allocation.plannedTo, 'short') })}</span>
            ) : null}
          </span>
        ),
        sortValue: ({ allocation }) => allocation.from,
      },
      {
        key: 'days',
        header: tr(m.daysOnSite),
        align: 'end',
        cell: ({ days }) => <span className="num">{days}</span>,
        sortValue: ({ days }) => days,
        footer: <span className="num">{totals.days}</span>,
      },
      {
        key: 'cost',
        header: tr(m.costOmr),
        align: 'end',
        // The cost posted (or accruing) and, under it, the daily rate it is charged at.
        cell: ({ allocation, costToDate }) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={costToDate} plain />
            <span className="text-xs whitespace-nowrap text-ink-2">
              {allocation.status === 'active' ? `${tr(m.accruing)}${tr(m.listSeparator)}` : ''}
              {tr(m.perDay, { rate: ltr(formatAmount(allocation.dailyRate)) })}
            </span>
          </span>
        ),
        sortValue: ({ costToDate }) => costToDate,
        footer: <Money value={totals.cost} plain />,
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: ({ allocation }) => (
          <span className="flex max-w-48 flex-col items-start gap-1">
            <AllocationStatusBadge status={allocation.status} size="sm" />
            {allocation.rejectionReason ? (
              <span className="text-xs text-ink-2" dir="auto">
                {allocation.rejectionReason}
              </span>
            ) : null}
          </span>
        ),
        sortValue: ({ allocation }) => ALLOCATION_STATUSES.indexOf(allocation.status),
        hideBelow: 'sm',
      },
    ],
    [tr, L, date, boqItems, totals],
  );

  return (
    <div className="flex flex-col gap-4">
      <Panel title={tr(m.byProjectTitle)} subtitle={tr(m.byProjectSubtitle)} padding="none">
        <DataTable
          bare
          caption={tr(m.byProjectTitle)}
          columns={projectColumns}
          rows={byProject}
          rowKey={(row) => row.project.id}
          pageSize={0}
          empty={<EmptyState icon={Tractor} title={tr(m.noStaysInScope)} />}
        />
      </Panel>

      <DataTable
        caption={tr(m.tabHistory)}
        columns={columns}
        rows={visible}
        rowKey={(row) => row.allocation.id}
        onRowClick={(row) => (row.equipment ? onOpenMachine(row.equipment.id) : undefined)}
        initialSort={{ key: 'from', dir: 'desc' }}
        pageSize={15}
        toolbar={
          <>
            <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchAllocations)} aria-label={tr(m.searchAllocations)} className="w-full sm:w-72" />
            <Select
              className="w-full sm:w-52"
              aria-label={tr(m.filterStatus)}
              value={status}
              onChange={(value) => setStatus(isAllocationStatus(value) ? value : '')}
              options={[{ value: '', label: tr(m.allStatuses) }, ...ALLOCATION_STATUSES.map((value) => ({ value, label: tr(allocationStatusLabels[value]) }))]}
            />
          </>
        }
        empty={
          <EmptyState
            icon={Tractor}
            title={rows.length === 0 ? tr(m.noStaysInScope) : tr(m.noAllocationsMatch)}
            action={
              query.trim() || status ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setQuery('');
                    setStatus('');
                  }}
                >
                  {tr(m.showAll)}
                </Button>
              ) : undefined
            }
          />
        }
        csv={{
          filename: `${tr(m.allocationsCsv)}-${lang}.csv`,
          headers: [
            tr(m.allocationNo),
            tr(m.assetTag),
            tr(m.machine),
            tr(m.projectCode),
            tr(vocab.project),
            tr(m.chargeToItem),
            tr(m.firstDay),
            tr(m.lastDay),
            tr(m.daysOnSite),
            tr(m.dailyRateOmr),
            tr(m.costOmr),
            tr(common.status),
            tr(m.requestedBy),
          ],
          row: ({ allocation, equipment, project, days, costToDate }) => [
            allocation.number,
            equipment?.code ?? '',
            equipment ? L(equipment) : '',
            project?.code ?? '',
            project ? L(project) : '',
            allocation.boqItemId ? (boqItems.get(allocation.boqItemId)?.code ?? '') : '',
            allocation.from,
            allocation.to ?? '',
            days,
            formatAmount(allocation.dailyRate, { grouping: false }),
            formatAmount(costToDate, { grouping: false }),
            tr(allocationStatusLabels[allocation.status]),
            userName(allocation.requestedBy),
          ],
        }}
      />
    </div>
  );
}
