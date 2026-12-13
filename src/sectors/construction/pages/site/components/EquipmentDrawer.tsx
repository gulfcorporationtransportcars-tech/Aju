/**
 * A machine's file: register details, where it is now (days on site and the cost accrued), its utilisation over
 * the last 30 days and every stay it has had — with the actions the signed-in role may take on it.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Ban, Pencil, RotateCcw, Truck, Undo2, Wrench } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Alert, Button, DataTable, Drawer, KeyValue, Money, ProgressBar, useToast, type Column } from '@/core/ui';
import {
  equipmentAllocationRows,
  equipmentOwnershipLabels,
  equipmentTypeLabels,
  equipmentUtilisation,
  errorMessage,
  setEquipmentStatus,
  updateEquipment,
  useConstruction,
  vocab,
  type AllocationRow,
} from '@/sectors/construction/data';
import { useDayCount, usePermissions } from '../hooks';
import { formatPct } from '../lib';
import { m } from '../messages';
import { AllocationStatusBadge, EquipmentStatusBadge } from './bits';

export interface EquipmentDrawerProps {
  equipmentId: string;
  onClose: () => void;
  onEdit: (equipmentId: string) => void;
  onAllocate: (equipmentId: string) => void;
  onRelease: (allocationId: string) => void;
}

export function EquipmentDrawer({ equipmentId, onClose, onEdit, onAllocate, onRelease }: EquipmentDrawerProps) {
  const { tr, L, date } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const dayCount = useDayCount();
  const permissions = usePermissions();
  const data = useConstruction();
  const today = todayISO();

  const machine = data.equipment.find((candidate) => candidate.id === equipmentId || candidate.code === equipmentId);
  const stays = useMemo(
    () => (machine ? equipmentAllocationRows(data).filter((row) => row.allocation.equipmentId === machine.id) : []),
    [data, machine],
  );
  const usage = useMemo(() => (machine ? equipmentUtilisation(data).find((row) => row.equipment.id === machine.id) : undefined), [data, machine]);

  if (!machine) {
    return (
      <Drawer open onClose={onClose} title={tr(vocab.equipment)} width="md">
        <Alert tone="warn">{tr(errorMessage('not_found'))}</Alert>
      </Drawer>
    );
  }

  const current = stays.find((row) => row.allocation.status === 'active');
  const totalCost = stays.reduce((sum, row) => sum + row.costToDate, 0);
  const totalDays = stays.reduce((sum, row) => sum + row.days, 0);

  const report = (result: { ok: true } | { ok: false; error: string }, success: string) => {
    if (result.ok) toast.success(success);
    else toast.error(tr(errorMessage(result.error)));
  };

  const columns: Column<AllocationRow>[] = [
    {
      key: 'number',
      header: tr(m.allocationNo),
      cell: ({ allocation }) => (
        <span className="flex flex-col items-start gap-1">
          <span className="num font-medium whitespace-nowrap">{allocation.number}</span>
          <AllocationStatusBadge status={allocation.status} size="sm" />
        </span>
      ),
      footer: tr(m.totalRow),
    },
    {
      key: 'project',
      header: tr(vocab.project),
      cell: ({ project }) =>
        project ? (
          <Link to={path(`projects/${project.id}`)} className="num whitespace-nowrap text-accent-ink hover:underline" title={L(project)}>
            {project.code}
          </Link>
        ) : (
          '—'
        ),
    },
    {
      key: 'period',
      header: tr(m.stay),
      cell: ({ allocation }) => (
        <span className="flex flex-col text-[13px]">
          <span className="tabular whitespace-nowrap">{date(allocation.from, 'short')}</span>
          <span className="tabular whitespace-nowrap text-ink-2">{allocation.to ? date(allocation.to, 'short') : allocation.status === 'active' ? tr(m.stillOnSite) : '—'}</span>
        </span>
      ),
    },
    {
      key: 'days',
      header: tr(m.daysOnSite),
      align: 'end',
      cell: ({ days }) => <span className="num">{days}</span>,
      footer: <span className="num">{totalDays}</span>,
    },
    {
      key: 'cost',
      header: tr(m.costOmr),
      align: 'end',
      cell: ({ costToDate }) => <Money value={costToDate} plain />,
      footer: <Money value={totalCost} plain />,
    },
  ];

  const footer = (
    <>
      {permissions.canManageEquipment ? (
        <Button icon={Pencil} onClick={() => onEdit(machine.id)}>
          {tr(common.edit)}
        </Button>
      ) : null}
      {permissions.canManageEquipment && machine.active && machine.status === 'available' ? (
        <Button icon={Wrench} onClick={() => report(setEquipmentStatus(machine.id, 'maintenance'), tr(m.sentToMaintenance, { code: machine.code }))}>
          {tr(m.sendToMaintenance)}
        </Button>
      ) : null}
      {permissions.canManageEquipment && machine.active && machine.status === 'maintenance' ? (
        <Button icon={Undo2} onClick={() => report(setEquipmentStatus(machine.id, 'available'), tr(m.backInService, { code: machine.code }))}>
          {tr(m.returnToService)}
        </Button>
      ) : null}
      {permissions.canManageEquipment && machine.status !== 'allocated' ? (
        machine.active ? (
          <Button icon={Ban} onClick={() => report(updateEquipment(machine.id, { active: false }), tr(m.equipmentRetired, { code: machine.code }))}>
            {tr(m.retireEquipment)}
          </Button>
        ) : (
          <Button icon={RotateCcw} onClick={() => report(updateEquipment(machine.id, { active: true }), tr(m.equipmentRestored, { code: machine.code }))}>
            {tr(m.restoreEquipment)}
          </Button>
        )
      ) : null}
      {current && permissions.canRequestEquipment ? (
        <Button variant="primary" icon={Truck} onClick={() => onRelease(current.allocation.id)}>
          {tr(m.release)}
        </Button>
      ) : null}
      {!current && machine.active && (permissions.canManageEquipment ? machine.status === 'available' : permissions.canRequestEquipment) ? (
        <Button variant="primary" onClick={() => onAllocate(machine.id)}>
          {permissions.canManageEquipment ? tr(m.allocate) : tr(m.request)}
        </Button>
      ) : null}
    </>
  );

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <span className="num">{machine.code}</span> {L(machine)}
          </span>
          <EquipmentStatusBadge equipment={machine} />
        </span>
      }
      footer={footer}
    >
      <div className="flex flex-col gap-5">
        {current ? (
          <Alert tone="accent" title={tr(m.onSiteAt, { project: `${current.project?.code ?? ''} ${current.project ? L(current.project) : ''}` })}>
            {current.allocation.from > today
              ? tr(m.reservedFromDate, { date: date(current.allocation.from) })
              : tr(m.onSiteSummary, { date: date(current.allocation.from), days: dayCount(current.days) })}{' '}
            <Money value={current.costToDate} strong />
          </Alert>
        ) : null}

        <KeyValue
          columns={2}
          items={[
            { label: tr(common.type), value: tr(equipmentTypeLabels[machine.type]) },
            {
              label: tr(m.ownership),
              value: machine.rentedFrom ? `${tr(equipmentOwnershipLabels[machine.ownership])} (${machine.rentedFrom})` : tr(equipmentOwnershipLabels[machine.ownership]),
            },
            { label: tr(vocab.dailyRate), value: <Money value={machine.dailyRate} /> },
            { label: tr(m.plateOrSerial), value: machine.plate ? <span className="num">{machine.plate}</span> : '—' },
          ]}
        />

        {usage ? (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">{tr(m.utilisation30)}</h3>
            <ProgressBar value={usage.utilisationPct} label={tr(m.utilisationDays, { days: dayCount(usage.daysAllocated) })} showValue />
            <p className="text-[13px] text-ink-2">
              {tr(m.chargeOutValue)} <Money value={usage.value} className="font-medium text-ink" />
              <span className="sr-only">{formatPct(usage.utilisationPct)}</span>
            </p>
          </section>
        ) : null}

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">{tr(m.stayHistory)}</h3>
          {stays.length > 0 ? (
            <DataTable caption={tr(m.stayHistory)} columns={columns} rows={stays} rowKey={(row) => row.allocation.id} pageSize={0} dense />
          ) : (
            <p className="rounded-lg border border-dashed border-line px-3 py-3 text-[13px] text-ink-2">{tr(m.noStaysYet)}</p>
          )}
        </section>
      </div>
    </Drawer>
  );
}
