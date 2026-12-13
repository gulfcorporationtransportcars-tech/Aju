/**
 * The job-card dialogs behind one hook, shared by the workshop register and
 * the vehicle file: open a new job, edit, complete or cancel an open one, and
 * the job card drawer with every detail.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck, Pencil, Trash2 } from 'lucide-react';
import { findUser } from '@/core/auth';
import { arabicDays, daysBetween, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Alert, Button, ConfirmDialog, Drawer, KeyValue, Money, useToast } from '@/core/ui';
import { cancelMaintenanceJob, errorMessage, terms, useLogistics, type MaintenanceJob, type MaintenanceType } from '@/sectors/logistics/data';
import { m } from '../messages';
import { MaintenanceStatusBadge, MaintenanceTypeBadge, Plate } from './bits';
import { CompleteJobDialog } from './CompleteJobDialog';
import { JobDialog } from './JobDialog';

export interface JobActions {
  /** Open a new job card, optionally for a given vehicle and job type. */
  create: (preset?: { vehicleId?: string; type?: MaintenanceType }) => void;
  edit: (job: MaintenanceJob) => void;
  complete: (job: MaintenanceJob) => void;
  cancel: (job: MaintenanceJob) => void;
  /** Open the job card drawer. */
  view: (job: MaintenanceJob) => void;
  /** Render once in the page. */
  dialogs: ReactNode;
}

type Active =
  | { kind: 'create'; vehicleId?: string; type?: MaintenanceType }
  | { kind: 'edit' | 'complete' | 'cancel' | 'view'; jobId: string }
  | null;

export function useJobActions(canManage: boolean): JobActions {
  const { tr } = useI18n();
  const toast = useToast();
  const jobs = useLogistics((state) => state.maintenanceJobs);
  const [active, setActive] = useState<Active>(null);
  const close = () => setActive(null);
  // Always act on the live record: a job completed in another window is no longer "open" here.
  const job = active && active.kind !== 'create' ? jobs.find((entry) => entry.id === active.jobId) : undefined;

  const actions = useMemo(
    () => ({
      create: (preset?: { vehicleId?: string; type?: MaintenanceType }) => setActive({ kind: 'create', ...preset }),
      edit: (target: MaintenanceJob) => setActive({ kind: 'edit', jobId: target.id }),
      complete: (target: MaintenanceJob) => setActive({ kind: 'complete', jobId: target.id }),
      cancel: (target: MaintenanceJob) => setActive({ kind: 'cancel', jobId: target.id }),
      view: (target: MaintenanceJob) => setActive({ kind: 'view', jobId: target.id }),
    }),
    [],
  );

  const confirmCancel = () => {
    if (!job) return close();
    const result = cancelMaintenanceJob(job.id);
    if (result.ok) toast.success(tr(m.jobCancelled, { number: job.number }));
    else toast.error(tr(errorMessage(result.error)));
    close();
  };

  const dialogs = (
    <>
      {active?.kind === 'create' ? <JobDialog open onClose={close} vehicleId={active.vehicleId} initialType={active.type} /> : null}
      {active?.kind === 'edit' && job ? <JobDialog open onClose={close} job={job} /> : null}
      {active?.kind === 'complete' && job ? <CompleteJobDialog open onClose={close} job={job} /> : null}
      {active?.kind === 'view' && job ? (
        <JobDrawer job={job} canManage={canManage} onClose={close} onEdit={() => actions.edit(job)} onComplete={() => actions.complete(job)} onCancel={() => actions.cancel(job)} />
      ) : null}
      <ConfirmDialog
        open={active?.kind === 'cancel' && Boolean(job)}
        tone="danger"
        title={tr(m.cancelJobTitle, { number: job?.number ?? '' })}
        message={tr(m.cancelJobBody)}
        confirmLabel={tr(m.cancelJob)}
        cancelLabel={tr(m.keepJob)}
        onCancel={close}
        onConfirm={confirmCancel}
      />
    </>
  );

  return { ...actions, dialogs };
}

/** How long an open job has been waiting, in words. */
export function useDaysOpenText(): (job: MaintenanceJob) => string {
  const { tr, lang } = useI18n();
  return (job) => {
    const days = daysBetween(job.date, todayISO());
    if (days <= 0) return tr(m.jobOpenedToday);
    return tr(m.jobDaysOpen, { days: lang === 'ar' ? arabicDays(days) : days === 1 ? tr(m.oneDay) : tr(m.dayCount, { n: days }) });
  };
}

function JobDrawer({
  job,
  canManage,
  onClose,
  onEdit,
  onComplete,
  onCancel,
}: {
  job: MaintenanceJob;
  canManage: boolean;
  onClose: () => void;
  onEdit: () => void;
  onComplete: () => void;
  onCancel: () => void;
}) {
  const { tr, L, lang, num, date } = useI18n();
  const { path } = useWorkspace();
  const vehicle = useLogistics((state) => state.vehicles.find((entry) => entry.id === job.vehicleId));
  const daysOpen = useDaysOpenText();
  const open = job.status === 'open';
  const net = job.labourCost + job.partsCost;
  const person = (employeeId: string | null) => {
    if (!employeeId) return '—';
    const user = findUser(employeeId);
    return user ? (lang === 'ar' ? user.name_ar : user.name_en) : employeeId;
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={tr(m.jobDetailTitle, { number: job.number })}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <MaintenanceStatusBadge status={job.status} size="sm" />
          <MaintenanceTypeBadge type={job.type} size="sm" />
          {open ? <span>{daysOpen(job)}</span> : null}
        </span>
      }
      footer={
        open && canManage ? (
          <>
            <Button variant="danger" icon={Trash2} onClick={onCancel}>
              {tr(m.cancelJob)}
            </Button>
            <Button icon={Pencil} onClick={onEdit}>
              {tr(common.edit)}
            </Button>
            <Button variant="primary" icon={CheckCheck} onClick={onComplete}>
              {tr(m.completeJob)}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>{tr(common.close)}</Button>
        )
      }
    >
      <div className="flex flex-col gap-5">
        <KeyValue
          columns={2}
          items={[
            {
              label: tr(terms.vehicle),
              value: vehicle ? (
                <Link to={path(`fleet/${vehicle.id}?tab=workshop`)} className="rounded-sm text-accent-ink hover:underline">
                  <Plate vehicle={vehicle} /> <span className="font-normal text-ink-2">{L(vehicle)}</span>
                </Link>
              ) : (
                '—'
              ),
            },
            { label: tr(m.colJobWorkshop), value: L(job, 'vendor') || '—' },
            { label: tr(m.jobOpenedDate), value: <span className="tabular">{date(job.date)}</span> },
            { label: tr(m.jobCompletedDate), value: job.completedDate ? <span className="tabular">{date(job.completedDate)}</span> : '—' },
            { label: tr(terms.odometer), value: <span className="num">{tr(m.kmValue, { n: num(job.odometerKm, job.odometerKm % 1 ? 1 : 0) })}</span> },
            { label: tr(m.jobOpenedBy), value: person(job.createdBy) },
            ...(job.completedBy ? [{ label: tr(m.jobCompletedBy), value: person(job.completedBy) }] : []),
          ]}
        />
        <div>
          <p className="text-[13px] text-ink-2">{tr(m.colJobWork)}</p>
          <p className="mt-0.5 text-sm text-ink">{L(job, 'description')}</p>
        </div>
        <div className="rounded-lg border border-line bg-canvas px-4 py-1">
          <KeyValue
            columns={1}
            dense
            items={[
              { label: `${tr(terms.labourCost)}${open ? ` (${tr(m.jobEstimate)})` : ''}`, value: <Money value={job.labourCost} /> },
              { label: `${tr(terms.partsCost)}${open ? ` (${tr(m.jobEstimate)})` : ''}`, value: <Money value={job.partsCost} /> },
              { label: tr(m.completeNet), value: <Money value={net} strong /> },
              ...(open
                ? []
                : [
                    { label: tr(m.jobInputVat), value: job.vatable ? <Money value={job.vat} /> : tr(m.jobNoVat) },
                    { label: <span className="font-semibold text-ink">{tr(m.completeTotal)}</span>, value: <Money value={net + job.vat} strong /> },
                  ]),
            ]}
          />
        </div>
        {open ? <Alert tone="info">{tr(m.fJobEstimateHint)}</Alert> : <Alert tone="good">{tr(m.completeLedgerNote, { number: job.number })}</Alert>}
      </div>
    </Drawer>
  );
}
