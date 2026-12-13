/**
 * Moves a project through its life: planning → on site ⇄ on hold → practical completion → closed.
 * Only the steps the data layer allows from the current status are offered.
 */
import { useId, useState, type FormEvent } from 'react';
import { ChevronDown, CirclePause, Flag, HardHat, Lock, Play } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, Button, ConfirmDialog, DateInput, DropdownMenu, Field, Modal, useToast, type MenuItem } from '@/core/ui';
import {
  errorMessage,
  isCertified,
  projectStatusLabels,
  setProjectStatus,
  useConstruction,
  type Project,
  type ProjectStatus,
} from '@/sectors/construction/data';
import { useMonthCount } from '../hooks';
import { m } from '../messages';

type Step = 'start' | 'hold' | 'resume' | 'complete' | 'close';

const TARGET: Record<Step, ProjectStatus> = { start: 'active', hold: 'on_hold', resume: 'active', complete: 'completed', close: 'closed' };

export function ProjectStatusMenu({ project }: { project: Project }) {
  const { tr } = useI18n();
  const toast = useToast();
  const formId = useId();
  const monthCount = useMonthCount();
  const ipcs = useConstruction((state) => state.ipcs);
  const [step, setStep] = useState<Step | null>(null);
  const [completionDate, setCompletionDate] = useState<ISODate | ''>(todayISO());
  const [failure, setFailure] = useState<string | null>(null);

  const items: MenuItem[] = [
    { id: 'start', label: tr(m.startProject), icon: Play, flipIcon: true, hidden: project.status !== 'planning', onSelect: () => setStep('start') },
    { id: 'resume', label: tr(m.resumeProject), icon: HardHat, hidden: project.status !== 'on_hold', onSelect: () => setStep('resume') },
    { id: 'hold', label: tr(m.holdProject), icon: CirclePause, hidden: project.status !== 'active', onSelect: () => setStep('hold') },
    {
      id: 'complete',
      label: tr(m.completeProject),
      icon: Flag,
      hidden: project.status !== 'active' && project.status !== 'on_hold',
      onSelect: () => {
        setCompletionDate(todayISO());
        setFailure(null);
        setStep('complete');
      },
    },
    { id: 'close', label: tr(m.closeProject), icon: Lock, hidden: project.status !== 'completed', onSelect: () => setStep('close') },
  ];
  if (items.every((item) => 'hidden' in item && item.hidden)) return null;

  const close = () => setStep(null);

  const apply = (target: Step, opts?: { practicalCompletionDate?: ISODate }): boolean => {
    const result = setProjectStatus(project.id, TARGET[target], opts);
    if (result.ok) {
      toast.success(tr(m.statusChanged, { code: project.code, status: tr(projectStatusLabels[result.value.status]) }));
      return true;
    }
    // "Not available in the current status" is too vague when the real reason is an open certificate.
    const openCertificate = target === 'close' && result.error === 'invalid_status' && ipcs.some((ipc) => ipc.projectId === project.id && !isCertified(ipc));
    const message = openCertificate ? tr(m.openCertificateBlocksClose) : tr(errorMessage(result.error));
    if (target === 'complete') setFailure(message);
    else toast.error(message);
    return false;
  };

  const confirm = (target: Step) => {
    apply(target);
    close();
  };

  const today = todayISO();
  const dateValid = completionDate !== '' && completionDate >= project.startDate && completionDate <= today;
  const submitCompletion = (event: FormEvent) => {
    event.preventDefault();
    if (!dateValid) return;
    if (apply('complete', { practicalCompletionDate: completionDate })) close();
  };

  return (
    <>
      <DropdownMenu
        label={tr(m.changeStatus)}
        items={items}
        trigger={
          <Button iconEnd={ChevronDown}>
            {tr(m.changeStatus)}
          </Button>
        }
      />
      <ConfirmDialog
        open={step === 'start'}
        title={tr(m.startConfirmTitle, { code: project.code })}
        message={tr(m.startConfirmBody)}
        confirmLabel={tr(m.startProject)}
        onCancel={close}
        onConfirm={() => confirm('start')}
      />
      <ConfirmDialog
        open={step === 'hold'}
        title={tr(m.holdConfirmTitle, { code: project.code })}
        message={tr(m.holdConfirmBody)}
        confirmLabel={tr(m.holdProject)}
        onCancel={close}
        onConfirm={() => confirm('hold')}
      />
      <ConfirmDialog
        open={step === 'resume'}
        title={tr(m.resumeConfirmTitle, { code: project.code })}
        message={tr(m.resumeConfirmBody)}
        confirmLabel={tr(m.resumeProject)}
        onCancel={close}
        onConfirm={() => confirm('resume')}
      />
      <ConfirmDialog
        open={step === 'close'}
        tone="danger"
        title={tr(m.closeConfirmTitle, { code: project.code })}
        message={tr(m.closeConfirmBody)}
        confirmLabel={tr(m.closeProject)}
        onCancel={close}
        onConfirm={() => confirm('close')}
      />
      <Modal
        open={step === 'complete'}
        onClose={close}
        size="md"
        title={tr(m.completeTitle, { code: project.code })}
        description={tr(m.completeBody, { months: monthCount(project.dlpMonths) })}
        footer={
          <>
            <Button onClick={close}>{tr(common.cancel)}</Button>
            <Button type="submit" form={formId} variant="primary" disabled={!dateValid}>
              {tr(m.completeProject)}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submitCompletion} className="flex flex-col gap-4" noValidate>
          {failure ? <Alert tone="bad">{failure}</Alert> : null}
          <Field label={tr(m.completionDate)} error={dateValid ? undefined : tr(m.errCompletionDate)} required>
            <DateInput
              value={completionDate}
              onChange={(value) => {
                setCompletionDate(value);
                setFailure(null);
              }}
              min={project.startDate}
              max={today}
            />
          </Field>
        </form>
      </Modal>
    </>
  );
}
