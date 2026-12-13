/**
 * New payment certificate: choose a project and the period end, see what the data layer would draft from the
 * current BOQ progress and approved variations (`previewIpc`), then create the draft and open it.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FilePlus2, HardHat } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import { Alert, Button, Combobox, DateInput, EmptyState, Field, LinkButton, Modal, useToast } from '@/core/ui';
import { draftIpc, errorMessage, previewIpc, projectStatusLabels, useConstruction, vocab } from '@/sectors/construction/data';
import { isBillable, isOpenIpc } from '../lib';
import { m } from '../messages';
import { Computation } from './Computation';

export interface NewIpcModalProps {
  open: boolean;
  onClose: () => void;
  /** Project chosen when the dialog opens (the register's project filter). */
  initialProjectId?: string | null;
}

export function NewIpcModal({ open, onClose, initialProjectId }: NewIpcModalProps) {
  const { tr, L, date } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const formId = useId();
  const vat = useVat();
  const data = useConstruction();
  const today = todayISO();

  const [projectId, setProjectId] = useState<string | null>(null);
  const [periodEnd, setPeriodEnd] = useState<ISODate | ''>(today);
  const [failure, setFailure] = useState<string | null>(null);
  // Set once the draft exists: the dialog stays up, busy, until its page has opened, so a second click of a
  // double-click lands on this dialog and never on the register underneath.
  const [created, setCreated] = useState<string | null>(null);

  const billable = useMemo(() => [...data.projects].filter(isBillable).sort((a, b) => a.code.localeCompare(b.code)), [data.projects]);

  useEffect(() => {
    if (!open) return;
    const initial = initialProjectId && billable.some((project) => project.id === initialProjectId) ? initialProjectId : null;
    setProjectId(initial ?? (billable.length === 1 ? billable[0]!.id : null));
    setPeriodEnd(todayISO());
    setFailure(null);
    setCreated(null);
    // Start afresh each time the dialog opens — not when the data changes underneath it.
  }, [open, initialProjectId]);

  const project = projectId ? billable.find((candidate) => candidate.id === projectId) : undefined;
  const certificates = useMemo(() => (project ? data.ipcs.filter((ipc) => ipc.projectId === project.id) : []), [data.ipcs, project]);
  const openIpc = certificates.find(isOpenIpc);
  const lastPeriodEnd = certificates.reduce<ISODate | ''>((latest, ipc) => (ipc.periodEnd > latest ? ipc.periodEnd : latest), '');
  const nextSeq = certificates.reduce((max, ipc) => Math.max(max, ipc.seq), 0) + 1;
  const preview = useMemo(() => (project ? previewIpc(data, project.id, vat.ratePct) : undefined), [data, project, vat.ratePct]);
  const nothingToCertify = Boolean(preview) && preview!.thisGross <= 0;

  const periodError = !project
    ? null
    : periodEnd === ''
      ? tr(common.required)
      : periodEnd > today
        ? tr(errorMessage('future_date'))
        : periodEnd < project.startDate
          ? tr(m.periodBeforeStart, { date: date(project.startDate) })
          : lastPeriodEnd && periodEnd < lastPeriodEnd
            ? tr(m.periodBeforePrevious, { date: date(lastPeriodEnd) })
            : null;
  const valid = !created && Boolean(project) && !openIpc && !nothingToCertify && !periodError;

  const submit = () => {
    if (!project || !valid || periodEnd === '') return;
    const result = draftIpc(project.id, { periodEnd });
    if (!result.ok) {
      setFailure(tr(errorMessage(result.error)));
      return;
    }
    setCreated(result.value.id);
    toast.success(tr(m.draftCreated, { number: result.value.number }));
    // Navigate first; the register (and this dialog with it) goes away once the certificate's page is shown.
    navigate(path(`ipcs/${result.value.id}`));
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.newIpcTitle)}
      description={tr(m.newIpcIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" icon={FilePlus2} disabled={!valid} loading={Boolean(created)} data-testid="ipc-create-draft">
            {tr(m.createDraft)}
          </Button>
        </>
      }
    >
      {billable.length === 0 ? (
        <EmptyState icon={HardHat} title={tr(m.noBillableProject)} description={tr(m.notBillable)} />
      ) : (
        <form
          id={formId}
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {failure ? <Alert tone="bad">{failure}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_13rem]">
            <Field label={tr(vocab.project)} required>
              <Combobox
                value={projectId}
                onChange={(next) => {
                  setProjectId(next);
                  setFailure(null);
                }}
                placeholder={tr(m.chooseProject)}
                emptyText={tr(m.noProjectMatch)}
                options={billable.map((candidate) => ({
                  value: candidate.id,
                  label: L(candidate),
                  hint: `${candidate.code} ${tr(projectStatusLabels[candidate.status])}`,
                }))}
              />
            </Field>
            <Field label={tr(m.periodEndLabel)} required hint={periodError ? undefined : tr(m.periodEndHint)} error={periodError ?? undefined}>
              <DateInput
                name="periodEnd"
                value={periodEnd}
                onChange={(next) => {
                  setPeriodEnd(next);
                  setFailure(null);
                }}
                max={today}
                {...(project ? { min: lastPeriodEnd && lastPeriodEnd > project.startDate ? lastPeriodEnd : project.startDate } : {})}
              />
            </Field>
          </div>

          {project && openIpc && !created ? (
            <Alert
              tone="warn"
              title={tr(errorMessage('ipc_in_progress'))}
              action={
                <LinkButton to={path(`ipcs/${openIpc.id}`)} size="sm" onClick={onClose}>
                  {tr(m.openIt, { number: openIpc.number })}
                </LinkButton>
              }
            />
          ) : null}

          {project && !openIpc && !created && nothingToCertify ? (
            <Alert
              tone="warn"
              title={tr(errorMessage('nothing_to_certify'))}
              action={
                <LinkButton to={path(`projects/${project.id}?tab=boq`)} size="sm" onClick={onClose}>
                  {tr(m.updateProgressFirst)}
                </LinkButton>
              }
            />
          ) : null}

          {project && preview && (created || (!openIpc && !nothingToCertify)) ? (
            <section aria-labelledby={`${formId}-preview`} className="overflow-hidden rounded-lg border border-line">
              <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line bg-canvas px-4 py-2.5">
                <h3 id={`${formId}-preview`} className="text-sm font-semibold text-ink">
                  {tr(m.previewHeading)}
                </h3>
                <p className="text-[13px] text-ink-2">{tr(m.certificateNo, { n: nextSeq })}</p>
              </header>
              <Computation computation={preview} project={project} compact />
            </section>
          ) : null}
        </form>
      )}
    </Modal>
  );
}
