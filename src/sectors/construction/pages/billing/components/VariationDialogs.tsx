/**
 * Dialogs of the variation orders: propose (form), approve (confirmation with the effect on the contract),
 * reject (reason) and set completion % (what the next certificate bills). The before / after figures come from
 * the data layer's own functions run on the data set as it would be (`revisedContractValue`, `computeIpc`).
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { CircleMinus, CirclePlus, CircleX, Send } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import {
  Alert,
  BilingualInput,
  Button,
  Combobox,
  ConfirmDialog,
  DateInput,
  EmptyState,
  Field,
  KeyValue,
  Modal,
  Money,
  MoneyInput,
  NumberInput,
  SegmentedControl,
  Textarea,
  useToast,
} from '@/core/ui';
import {
  approveVariation,
  computeIpc,
  errorMessage,
  projectStatusLabels,
  proposeVariation,
  rejectVariation,
  revisedContractValue,
  setVariationProgress,
  useConstruction,
  vocab,
  type ConstructionData,
  type Project,
  type VariationOrder,
} from '@/sectors/construction/data';
import { acceptsVariations, formatPct, isBillable } from '../lib';
import { m } from '../messages';
import { SignedAmount } from './bits';

/** The revised contract value of a project if `variation` were approved on top of what is approved now. */
export function revisedIfApproved(
  data: Pick<ConstructionData, 'variations'>,
  project: Pick<Project, 'id' | 'contractValue'>,
  variation: Pick<VariationOrder, 'id' | 'projectId' | 'amount'>,
): Baisa {
  const others = data.variations.filter((candidate) => candidate.id !== variation.id);
  return revisedContractValue({ variations: [...others, { ...variation, status: 'approved' } as VariationOrder] }, project);
}

/** The revised contract value of a project without `variation` (whatever its status). */
export function revisedWithout(
  data: Pick<ConstructionData, 'variations'>,
  project: Pick<Project, 'id' | 'contractValue'>,
  variationId: string,
): Baisa {
  return revisedContractValue({ variations: data.variations.filter((candidate) => candidate.id !== variationId) }, project);
}

/* --------------------------------- propose -------------------------------- */

type Kind = 'addition' | 'omission';

export function VariationFormModal({
  open,
  onClose,
  initialProjectId,
}: {
  open: boolean;
  onClose: () => void;
  /** Project chosen when the dialog opens (the register's project filter). */
  initialProjectId?: string | null;
}) {
  const { tr, L, date } = useI18n();
  const toast = useToast();
  const formId = useId();
  const today = todayISO();
  const projects = useConstruction((state) => state.projects);
  const variations = useConstruction((state) => state.variations);
  const eligible = useMemo(() => [...projects].filter(acceptsVariations).sort((a, b) => a.code.localeCompare(b.code)), [projects]);

  const [projectId, setProjectId] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('addition');
  const [amount, setAmount] = useState<Baisa | null>(null);
  const [description, setDescription] = useState({ ar: '', en: '' });
  const [proposedOn, setProposedOn] = useState<ISODate | ''>(today);
  const [touched, setTouched] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const initial = initialProjectId && eligible.some((project) => project.id === initialProjectId) ? initialProjectId : null;
    setProjectId(initial ?? (eligible.length === 1 ? eligible[0]!.id : null));
    setKind('addition');
    setAmount(null);
    setDescription({ ar: '', en: '' });
    setProposedOn(todayISO());
    setTouched(false);
    setFailure(null);
    // Start afresh each time the dialog opens — not when the data changes underneath it.
  }, [open, initialProjectId]);

  const project = projectId ? eligible.find((candidate) => candidate.id === projectId) : undefined;
  const signed = amount === null ? 0 : kind === 'omission' ? -amount : amount;
  const revisedNow = project ? revisedContractValue({ variations }, project) : 0;
  const revisedAfter = project
    ? revisedIfApproved({ variations }, project, { id: '', projectId: project.id, amount: signed })
    : 0;

  const amountError =
    amount === null || amount <= 0
      ? tr(m.amountRequired)
      : project && revisedAfter < 0
        ? tr(errorMessage('variation_exceeds_contract'))
        : null;
  const descriptionError = description.ar.trim() === '' || description.en.trim() === '' ? tr(m.descriptionRequired) : null;
  const dateError = !project
    ? null
    : proposedOn === ''
      ? tr(common.required)
      : proposedOn > today
        ? tr(errorMessage('future_date'))
        : proposedOn < project.startDate
          ? tr(m.proposalBeforeStart, { date: date(project.startDate) })
          : null;
  const valid = Boolean(project) && !amountError && !descriptionError && !dateError;

  const submit = () => {
    setTouched(true);
    if (!project || !valid || proposedOn === '') return;
    const result = proposeVariation({
      projectId: project.id,
      amount: signed,
      description_ar: description.ar.trim(),
      description_en: description.en.trim(),
      date: proposedOn,
    });
    if (!result.ok) {
      setFailure(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.proposed, { number: result.value.number }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.variationFormTitle)}
      description={tr(m.variationFormIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" icon={Send} flipIcon disabled={!valid} data-testid="variation-submit">
            {tr(m.proposeVariation)}
          </Button>
        </>
      }
    >
      {eligible.length === 0 ? (
        <EmptyState title={tr(m.noVariationProject)} description={tr(m.noVariationProjectBody)} />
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
          <Field label={tr(vocab.project)} required>
            <Combobox
              value={projectId}
              onChange={(next) => {
                setProjectId(next);
                setFailure(null);
              }}
              placeholder={tr(m.chooseProject)}
              emptyText={tr(m.noProjectMatch)}
              options={eligible.map((candidate) => ({
                value: candidate.id,
                label: L(candidate),
                hint: `${candidate.code} ${tr(projectStatusLabels[candidate.status])}`,
              }))}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(m.variationKind)} required>
              <SegmentedControl
                label={tr(m.variationKind)}
                block
                value={kind}
                onChange={setKind}
                options={[
                  { value: 'addition', label: tr(m.addition), icon: CirclePlus, testId: 'variation-kind-addition' },
                  { value: 'omission', label: tr(m.omission), icon: CircleMinus, testId: 'variation-kind-omission' },
                ]}
              />
            </Field>
            <Field label={tr(m.variationValue)} required error={(touched || amount !== null) && amountError ? amountError : undefined}>
              <MoneyInput value={amount} onChange={setAmount} name="amount" />
            </Field>
          </div>

          <BilingualInput
            label={tr(m.variationDescription)}
            value={description}
            onChange={setDescription}
            required
            multiline
            error={touched && descriptionError ? descriptionError : undefined}
          />

          <Field label={tr(m.proposalDate)} required error={dateError ?? undefined} className="sm:max-w-60">
            <DateInput name="proposedOn" value={proposedOn} onChange={setProposedOn} max={today} {...(project ? { min: project.startDate } : {})} />
          </Field>

          {project ? (
            <div className="rounded-lg border border-line bg-canvas px-4 py-1">
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(m.originalContract), value: <Money value={project.contractValue} plain /> },
                  { label: tr(m.revisedNow), value: <Money value={revisedNow} plain /> },
                  { label: tr(kind === 'omission' ? m.kindOmission : m.kindAddition), value: <SignedAmount value={signed} /> },
                  { label: tr(m.revisedIfApproved), value: <Money value={revisedAfter} strong /> },
                ]}
              />
            </div>
          ) : null}
        </form>
      )}
    </Modal>
  );
}

/* --------------------------------- approve -------------------------------- */

export function ApproveVariationDialog({
  variation,
  project,
  onClose,
}: {
  variation: VariationOrder | null;
  project: Project | undefined;
  onClose: () => void;
}) {
  const { tr, L, money } = useI18n();
  const toast = useToast();
  const variations = useConstruction((state) => state.variations);
  if (!variation || !project) return null;
  const from = revisedContractValue({ variations }, project);
  const to = revisedIfApproved({ variations }, project, variation);

  const confirm = () => {
    const result = approveVariation(variation.id);
    if (!result.ok) toast.error(tr(errorMessage(result.error)));
    else toast.success(tr(m.approved, { number: variation.number }));
    onClose();
  };

  return (
    <ConfirmDialog
      open
      title={tr(m.approveTitle, { number: variation.number })}
      message={tr(m.approveBody, { project: L(project), from: money(from), to: money(to) })}
      confirmLabel={tr(common.approve)}
      onConfirm={confirm}
      onCancel={onClose}
    />
  );
}

/* --------------------------------- reject --------------------------------- */

export function RejectVariationDialog({ variation, onClose }: { variation: VariationOrder | null; onClose: () => void }) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const variationId = variation?.id;

  useEffect(() => {
    setReason('');
    setFailure(null);
  }, [variationId]);

  if (!variation) return null;

  const submit = () => {
    const result = rejectVariation(variation.id, reason);
    if (!result.ok) {
      setFailure(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.rejected, { number: variation.number }));
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={tr(m.rejectTitle, { number: variation.number })}
      description={tr(m.rejectIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="danger" icon={CircleX} disabled={!reason.trim()} data-testid="variation-reject-confirm">
            {tr(common.reject)}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (reason.trim()) submit();
        }}
      >
        {failure ? <Alert tone="bad">{failure}</Alert> : null}
        <p className="text-sm text-ink-2">
          <span className="text-ink">{L(variation, 'description')}</span>{' '}
          <SignedAmount value={variation.amount} currency className="ms-1 text-ink" />
        </p>
        <Field label={tr(m.rejectReason)} required hint={reason.trim() ? undefined : tr(errorMessage('reason_required'))}>
          <Textarea name="reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={300} />
        </Field>
      </form>
    </Modal>
  );
}

/* -------------------------------- completion ------------------------------ */

const PRESETS = [0, 25, 50, 75, 100] as const;

export function CompletionDialog({ variation, project, onClose }: { variation: VariationOrder | null; project: Project | undefined; onClose: () => void }) {
  const { tr } = useI18n();
  const toast = useToast();
  const formId = useId();
  const vat = useVat();
  const data = useConstruction();
  const [pct, setPct] = useState<number | null>(variation?.completionPct ?? 0);
  const [failure, setFailure] = useState<string | null>(null);
  const variationId = variation?.id;
  const startPct = variation?.completionPct ?? 0;

  useEffect(() => {
    setPct(startPct);
    setFailure(null);
    // Start from the stored figure each time the dialog opens for a variation.
  }, [variationId]);

  // What the next certificate would be with the completion typed in: the data layer's own computation, run on
  // the data set as it would be after saving.
  const after = useMemo(() => {
    if (!variation || !project || pct === null) return undefined;
    const patched = data.variations.map((candidate) => (candidate.id === variation.id ? { ...candidate, completionPct: pct } : candidate));
    return computeIpc({ boqItems: data.boqItems, ipcs: data.ipcs, variations: patched }, project, vat.ratePct);
  }, [data.boqItems, data.ipcs, data.variations, variation, project, pct, vat.ratePct]);
  const before = useMemo(
    () => (variation && project ? computeIpc(data, project, vat.ratePct) : undefined),
    [data, variation, project, vat.ratePct],
  );

  if (!variation || !project) return null;

  const invalid = pct === null || pct < 0 || pct > 100;
  const unchanged = pct === variation.completionPct;
  const valueAfter = after?.variations.find((entry) => entry.variationId === variation.id)?.value;
  const valueBefore = before?.variations.find((entry) => entry.variationId === variation.id)?.value;

  const submit = () => {
    if (invalid || unchanged || pct === null) return;
    const result = setVariationProgress(variation.id, pct);
    if (!result.ok) {
      setFailure(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.completionSaved, { number: variation.number, pct: formatPct(pct) }));
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={tr(m.completionTitle, { number: variation.number })}
      description={tr(m.completionIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={invalid || unchanged} data-testid="variation-completion-save">
            {tr(m.saveCompletion)}
          </Button>
        </>
      }
    >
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
        <Field label={tr(m.colCompletion)} required hint={tr(m.completionNow, { pct: formatPct(variation.completionPct) })} error={invalid ? tr(m.completionRequired) : undefined}>
          <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(pct ?? 0)}
              onChange={(event) => setPct(Number(event.target.value))}
              aria-label={tr(m.completionSlider)}
              className="h-6 w-full min-w-0 cursor-pointer accent-accent"
            />
            <NumberInput value={pct} onChange={setPct} min={0} max={100} decimals={1} suffix="%" invalid={invalid} name="completion" autoFocus />
          </div>
        </Field>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <Button key={preset} size="sm" variant={pct === preset ? 'outline' : 'secondary'} onClick={() => setPct(preset)}>
              <span className="num">{formatPct(preset)}</span>
            </Button>
          ))}
        </div>
        <div className="rounded-lg border border-line bg-canvas px-4 py-1">
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(common.amountOmr), value: <SignedAmount value={variation.amount} /> },
              {
                label: tr(m.colValueDone),
                value: (
                  <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
                    {valueBefore !== undefined && valueBefore !== valueAfter ? <SignedAmount value={valueBefore} className="text-ink-3 line-through" /> : null}
                    {valueAfter !== undefined ? <SignedAmount value={valueAfter} strong /> : '—'}
                  </span>
                ),
              },
              ...(isBillable(project) && after && before
                ? [
                    {
                      label: tr(m.nextCertificateGross),
                      value: (
                        <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
                          {before.thisGross !== after.thisGross ? <Money value={before.thisGross} plain tone="none" className="text-ink-3 line-through" /> : null}
                          <Money value={after.thisGross} plain strong />
                        </span>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </div>
      </form>
    </Modal>
  );
}
