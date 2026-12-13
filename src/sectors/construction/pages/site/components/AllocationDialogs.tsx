/**
 * Putting a machine on a site and taking it off again:
 *  - `AllocateDialog` — the manager allocates an available machine from today or an earlier day; a site engineer
 *    (or the manager, for a later day) sends a request for the manager to approve;
 *  - `ReleaseDialog` — the last day on site; days × daily rate posts to the project's job cost;
 *  - `RejectRequestDialog` — the manager turns a request down with a reason.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { lineTotal } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, Combobox, DateInput, Field, KeyValue, Modal, Money, MoneyInput, Select, Textarea, useToast } from '@/core/ui';
import {
  allocateEquipment,
  allocationDays,
  equipmentStatusLabels,
  errorMessage,
  rejectEquipmentRequest,
  releaseEquipment,
  requestEquipment,
  useConstruction,
  vocab,
  type AllocationInput,
  type EquipmentAllocation,
} from '@/sectors/construction/data';
import { useDayCount, usePermissions } from '../hooks';
import { sortProjects } from '../lib';
import { m } from '../messages';

/* -------------------------------- allocate -------------------------------- */

export interface AllocateDialogProps {
  onClose: () => void;
  defaultEquipmentId?: string;
  defaultProjectId?: string;
  onDone?: (allocation: EquipmentAllocation) => void;
}

export function AllocateDialog({ onClose, defaultEquipmentId, defaultProjectId, onDone }: AllocateDialogProps) {
  const { tr, L, date: formatDay, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const dayCount = useDayCount();
  const permissions = usePermissions();
  const data = useConstruction();
  const today = todayISO();

  const machines = useMemo(() => data.equipment.filter((machine) => machine.active).sort((a, b) => a.code.localeCompare(b.code)), [data.equipment]);
  const liveProjects = useMemo(() => sortProjects(data.projects.filter((project) => project.status === 'active')), [data.projects]);

  const [equipmentId, setEquipmentId] = useState<string | null>(() => (defaultEquipmentId && machines.some((machine) => machine.id === defaultEquipmentId) ? defaultEquipmentId : null));
  const [projectId, setProjectId] = useState(() => {
    if (defaultProjectId && liveProjects.some((project) => project.id === defaultProjectId)) return defaultProjectId;
    // A site engineer asks for their own site; otherwise the project is preselected only when there is no choice.
    const own = liveProjects.filter((project) => project.siteEngineerId === permissions.employeeId);
    return own.length === 1 ? own[0]!.id : liveProjects.length === 1 ? liveProjects[0]!.id : '';
  });
  const [boqItemId, setBoqItemId] = useState<string | null>(null);
  const [from, setFrom] = useState<ISODate | ''>(today);
  const [plannedTo, setPlannedTo] = useState<ISODate | ''>('');
  const [rate, setRate] = useState<Baisa | null>(() => machines.find((machine) => machine.id === defaultEquipmentId)?.dailyRate ?? null);
  const [note, setNote] = useState('');
  const [failure, setFailure] = useState<string | null>(null);

  const machine = machines.find((candidate) => candidate.id === equipmentId);
  const project = liveProjects.find((candidate) => candidate.id === projectId);
  const boqItems = useMemo(
    () => data.boqItems.filter((item) => item.projectId === projectId).sort((a, b) => a.sort - b.sort),
    [data.boqItems, projectId],
  );
  // Where each machine is now, for the picker and the notes under it.
  const whereNow = useMemo(() => {
    const projects = new Map(data.projects.map((candidate) => [candidate.id, candidate]));
    return new Map(
      data.equipmentAllocations
        .filter((allocation) => allocation.status === 'active')
        .map((allocation) => [allocation.equipmentId, projects.get(allocation.projectId)]),
    );
  }, [data.equipmentAllocations, data.projects]);

  // The manager puts a machine on site today or earlier; anything else is a request to be approved.
  const direct = permissions.canManageEquipment && from !== '' && from <= today;
  const busyAt = machine ? whereNow.get(machine.id) : undefined;

  const machineError = direct && machine && machine.status !== 'available' ? tr(errorMessage('equipment_unavailable')) : undefined;
  const fromError = !from ? tr(common.required) : project && from < project.startDate ? tr(m.errBeforeStart, { date: formatDay(project.startDate) }) : undefined;
  const plannedError = plannedTo && from && plannedTo < from ? tr(m.errPlannedBeforeFirst) : undefined;
  const valid = Boolean(machine) && Boolean(project) && !machineError && !fromError && !plannedError && rate !== null;

  const daysSoFar = direct && from ? allocationDays(from, today) : 0;
  const plannedDays = from && plannedTo && !plannedError ? allocationDays(from, plannedTo) : 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || !machine || !project || !from || rate === null) return;
    const input: AllocationInput = {
      equipmentId: machine.id,
      projectId: project.id,
      ...(boqItemId ? { boqItemId } : {}),
      from,
      ...(plannedTo ? { plannedTo } : {}),
      dailyRate: rate,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    const result = direct ? allocateEquipment(input) : requestEquipment(input);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(
      direct
        ? tr(m.allocated, { code: machine.code, project: project.code })
        : tr(m.requestSent, { number: result.value.number }),
      {
        description: direct
          ? tr(m.allocatedHint, { amount: money(rate) })
          : tr(permissions.canManageEquipment ? m.requestSentHintManager : m.requestSentHint),
      },
    );
    onClose();
    onDone?.(result.value);
  };

  const title = permissions.canManageEquipment ? tr(m.allocateEquipment) : tr(m.requestEquipment);

  if (liveProjects.length === 0) {
    return (
      <Modal open onClose={onClose} size="md" title={title} footer={<Button onClick={onClose}>{tr(common.close)}</Button>}>
        <Alert tone="info" title={tr(m.noLiveProjectsTitle)}>
          {tr(m.noLiveProjectsEquipment)}
        </Alert>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={title}
      description={permissions.canManageEquipment ? tr(m.allocateIntro) : tr(m.requestIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="allocation-submit">
            {direct ? tr(m.allocateNow) : tr(m.sendRequest)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}

        <Field
          label={tr(m.machine)}
          required
          error={machineError}
          hint={
            machine && !machineError && machine.status !== 'available'
              ? busyAt
                ? tr(m.machineBusyAt, { project: `${busyAt.code} ${L(busyAt)}` })
                : tr(m.machineInMaintenance)
              : undefined
          }
        >
          <Combobox
            value={equipmentId}
            onChange={(value) => {
              setEquipmentId(value);
              const next = machines.find((candidate) => candidate.id === value);
              if (next) setRate(next.dailyRate);
              setFailure(null);
            }}
            placeholder={tr(m.chooseMachine)}
            options={machines.map((candidate) => ({
              value: candidate.id,
              label: `${candidate.code} ${L(candidate)}`,
              hint: tr(m.machineHint, { status: tr(equipmentStatusLabels[candidate.status]), rate: money(candidate.dailyRate) }),
            }))}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(vocab.project)} required>
            <Select
              name="project"
              value={projectId}
              onChange={(value) => {
                setProjectId(value);
                setBoqItemId(null);
                setFailure(null);
              }}
              placeholder={tr(m.chooseProject)}
              options={liveProjects.map((candidate) => ({ value: candidate.id, label: `${candidate.code} ${L(candidate)}` }))}
            />
          </Field>
          <Field label={tr(m.chargeToItem)} hint={tr(m.chargeToItemHint)}>
            <Combobox
              value={boqItemId}
              onChange={(value) => {
                setBoqItemId(value);
                setFailure(null);
              }}
              clearable
              disabled={projectId === ''}
              placeholder={tr(m.generalSite)}
              options={boqItems.map((item) => ({ value: item.id, label: L(item, 'description'), hint: item.code }))}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={tr(m.firstDay)} required error={fromError}>
            <DateInput
              name="from"
              value={from}
              onChange={(value) => {
                setFrom(value);
                setFailure(null);
              }}
              {...(project ? { min: project.startDate } : {})}
            />
          </Field>
          <Field label={tr(m.plannedUntil)} error={plannedError}>
            <DateInput
              name="plannedTo"
              value={plannedTo}
              onChange={(value) => {
                setPlannedTo(value);
                setFailure(null);
              }}
              {...(from ? { min: from } : {})}
            />
          </Field>
          <Field label={tr(vocab.dailyRate)} required>
            <MoneyInput
              name="dailyRate"
              value={rate}
              onChange={(value) => {
                setRate(value);
                setFailure(null);
              }}
            />
          </Field>
        </div>

        <Field label={tr(common.notes)}>
          <Textarea name="note" value={note} onChange={(event) => setNote(event.target.value)} rows={2} dir="auto" maxLength={240} />
        </Field>

        {direct ? (
          <Alert tone="info" title={tr(m.directTitle)}>
            {rate !== null && from
              ? tr(m.directBody, { days: dayCount(daysSoFar), amount: money(lineTotal(rate, daysSoFar)), code: project?.code ?? '—' })
              : tr(m.directBodyShort)}
            {plannedDays > 0 && rate !== null ? ` ${tr(m.plannedBody, { days: dayCount(plannedDays), amount: money(lineTotal(rate, plannedDays)) })}` : ''}
          </Alert>
        ) : (
          <Alert tone="info" title={permissions.canManageEquipment ? tr(m.laterDayTitle) : tr(m.requestTitle)}>
            {permissions.canManageEquipment ? tr(m.laterDayBody) : tr(m.requestBody)}
            {plannedDays > 0 && rate !== null ? ` ${tr(m.plannedBody, { days: dayCount(plannedDays), amount: money(lineTotal(rate, plannedDays)) })}` : ''}
          </Alert>
        )}
      </form>
    </Modal>
  );
}

/* --------------------------------- release -------------------------------- */

export function ReleaseDialog({ allocationId, onClose }: { allocationId: string; onClose: () => void }) {
  const { tr, L, date: formatDay, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const dayCount = useDayCount();
  const data = useConstruction();
  const today = todayISO();
  const [to, setTo] = useState<ISODate | ''>(today);
  const [failure, setFailure] = useState<string | null>(null);

  const allocation = data.equipmentAllocations.find((candidate) => candidate.id === allocationId);
  const machine = allocation ? data.equipment.find((candidate) => candidate.id === allocation.equipmentId) : undefined;
  const project = allocation ? data.projects.find((candidate) => candidate.id === allocation.projectId) : undefined;
  const item = allocation?.boqItemId ? data.boqItems.find((candidate) => candidate.id === allocation.boqItemId) : undefined;

  if (!allocation || !machine || !project) {
    return (
      <Modal open onClose={onClose} size="md" title={tr(m.releaseEquipment)} footer={<Button onClick={onClose}>{tr(common.close)}</Button>}>
        <Alert tone="warn">{tr(errorMessage('not_found'))}</Alert>
      </Modal>
    );
  }

  // A booking approved for a later day never went to site: it can be released at no charge.
  const started = allocation.from <= today;
  const toError = !to
    ? tr(common.required)
    : to > today
      ? tr(errorMessage('future_date'))
      : started && to < allocation.from
        ? tr(m.errBeforeFirstDay, { date: formatDay(allocation.from) })
        : undefined;
  const days = started && to && !toError ? allocationDays(allocation.from, to) : 0;
  const cost = lineTotal(allocation.dailyRate, days);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (toError || !to) return;
    const result = releaseEquipment(allocation.id, { date: to });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.released, { code: machine.code }), {
      description: result.value.cost > 0 ? tr(m.releasedPosted, { amount: money(result.value.cost), code: project.code }) : tr(m.releasedNoCharge),
    });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={tr(m.releaseTitle, { code: machine.code })}
      description={L(machine)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={Boolean(toError)} data-testid="release-submit">
            {started ? tr(m.releaseAndPost) : tr(m.cancelBooking)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(vocab.project), value: `${project.code} ${L(project)}` },
            { label: tr(m.chargeToItem), value: item ? `${item.code} ${L(item, 'description')}` : tr(m.generalSite) },
            { label: started ? tr(m.onSiteSince) : tr(m.reservedFrom), value: <span className="tabular">{formatDay(allocation.from)}</span> },
            { label: tr(vocab.dailyRate), value: <Money value={allocation.dailyRate} /> },
          ]}
        />
        {started ? (
          <>
            <Field label={tr(m.lastDay)} required error={toError} hint={tr(m.lastDayHint)}>
              <DateInput
                name="to"
                value={to}
                onChange={(value) => {
                  setTo(value);
                  setFailure(null);
                }}
                min={allocation.from}
                max={today}
              />
            </Field>
            <div className="rounded-lg border border-line bg-canvas px-4 py-3">
              <p className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm">
                <span className="text-ink-2">{tr(m.costToPost, { days: dayCount(days) })}</span>
                <Money value={cost} strong className="text-base" />
              </p>
              <p className="mt-1 text-[13px] text-ink-2">{tr(m.releaseNote, { code: project.code })}</p>
            </div>
          </>
        ) : (
          <Alert tone="info" title={tr(m.bookingNotStartedTitle)}>
            {tr(m.bookingNotStartedBody)}
          </Alert>
        )}
      </form>
    </Modal>
  );
}

/* ------------------------------ reject request ---------------------------- */

export function RejectRequestDialog({ allocationId, onClose }: { allocationId: string; onClose: () => void }) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const data = useConstruction();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);

  const allocation = data.equipmentAllocations.find((candidate) => candidate.id === allocationId);
  const machine = allocation ? data.equipment.find((candidate) => candidate.id === allocation.equipmentId) : undefined;
  const number = allocation?.number ?? '';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reason.trim() === '') return;
    const result = rejectEquipmentRequest(allocationId, reason);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.requestRejected, { number }));
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={tr(m.rejectRequestTitle, { number })}
      description={machine ? `${machine.code} ${L(machine)}` : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="danger" disabled={reason.trim() === ''} data-testid="reject-request-submit">
            {tr(m.rejectRequest)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <Field label={tr(m.rejectionReason)} required hint={tr(m.rejectionReasonHint)}>
          <Textarea
            name="reason"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setFailure(null);
            }}
            rows={3}
            dir="auto"
            maxLength={240}
            autoFocus
          />
        </Field>
      </form>
    </Modal>
  );
}
