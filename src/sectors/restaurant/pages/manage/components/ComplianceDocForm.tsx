/**
 * Add a licence, contract, certificate or staff health card to the branch register, or correct one already
 * there: its title, holder and notes, and a mistyped number or date of the current validity period. A new
 * validity period is a renewal (its own dialog), so the history stays whole.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { ROLES, useAuth, type User } from '@/core/auth';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, BilingualInput, Button, Combobox, DateInput, Field, Input, KeyValue, Modal, Select, Textarea, useToast } from '@/core/ui';
import {
  COMPLIANCE_DOC_TYPES,
  COMPLIANCE_TYPE_LABELS,
  addComplianceDoc,
  errorMessage,
  updateComplianceDoc,
  type ComplianceDoc,
  type ComplianceDocType,
  type ComplianceError,
} from '@/sectors/restaurant/data';
import { docProblems, emptyDocDraft, termMonths, type DocDraft } from '../lib';
import { COUNTS, comp } from '../messages';
import { countText } from './shared';

const FORM_ID = 'compliance-doc-form';

export type DocFormMode = { kind: 'add'; branchId: string; type?: ComplianceDocType; holderId?: string } | { kind: 'edit'; doc: ComplianceDoc };

export interface ComplianceDocFormProps {
  /** Give the modal a `key` per document and mode so each opening starts from its own values. */
  mode: DocFormMode;
  open: boolean;
  onClose: () => void;
  /** Employee ids that already hold a health card in the branch (marked in the staff picker). */
  cardHolders: ReadonlySet<string>;
  /** Called with the saved document. */
  onSaved?: (doc: ComplianceDoc) => void;
}

/** The restaurant staff who can hold a health card: active users of the department, managers first. */
export function useRestaurantStaff(): User[] {
  const users = useAuth((state) => state.users);
  return useMemo(
    () =>
      users
        .filter((user) => user.workspace === 'restaurant' && user.active)
        .sort((a, b) => Number(ROLES[b.role].manager) - Number(ROLES[a.role].manager) || a.employeeId.localeCompare(b.employeeId)),
    [users],
  );
}

function draftOf(mode: DocFormMode, staff: readonly User[], today: ISODate): DocDraft {
  if (mode.kind === 'edit') {
    const { doc } = mode;
    return {
      type: doc.type,
      title: { ar: doc.title_ar, en: doc.title_en },
      number: doc.number,
      holderId: doc.holderId ?? null,
      holderName: { ar: doc.holderName_ar ?? '', en: doc.holderName_en ?? '' },
      issueDate: doc.issueDate,
      expiryDate: doc.expiryDate,
      notes: doc.notes ?? '',
    };
  }
  const type = mode.type ?? 'municipal_license';
  const draft = emptyDocDraft(type, today);
  const holder = mode.holderId ? staff.find((user) => user.employeeId === mode.holderId) : undefined;
  if (type === 'health_card' && holder) return withHolder(draft, holder);
  return { ...draft, title: { ...COMPLIANCE_TYPE_LABELS[type] } };
}

function withHolder(draft: DocDraft, holder: User): DocDraft {
  return {
    ...draft,
    holderId: holder.employeeId,
    holderName: { ar: holder.name_ar, en: holder.name_en },
    title: { ar: `بطاقة صحية: ${holder.name_ar}`, en: `Health card: ${holder.name_en}` },
  };
}

export function ComplianceDocForm({ mode, open, onClose, cardHolders, onSaved }: ComplianceDocFormProps) {
  const { tr, L, lang } = useI18n();
  const toast = useToast();
  const staff = useRestaurantStaff();
  const today = todayISO();
  const editing = mode.kind === 'edit';
  const [draft, setDraft] = useState<DocDraft>(() => draftOf(mode, staff, today));
  const [titleTouched, setTitleTouched] = useState(editing);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<ComplianceError | null>(null);

  const healthCard = draft.type === 'health_card';
  const problems = docProblems(draft);
  const holderMissing = healthCard && !draft.holderId;
  const invalid = Object.keys(problems).length > 0 || holderMissing;
  const shown = (field: string) => touched.has(field);
  const touch = (field: string) => setTouched((current) => (current.has(field) ? current : new Set(current).add(field)));

  const change = (patch: Partial<DocDraft>, field?: string) => {
    setDraft((current) => ({ ...current, ...patch }));
    if (field) touch(field);
    setRefusal(null);
  };

  const chooseType = (type: ComplianceDocType) => {
    setRefusal(null);
    setDraft((current) => {
      const next: DocDraft = { ...current, type };
      if (type !== 'health_card') {
        next.holderId = null;
        next.holderName = { ar: '', en: '' };
      }
      // An untouched title follows the type (and, for a health card, its holder).
      if (!titleTouched) {
        const holder = type === 'health_card' && next.holderId ? staff.find((user) => user.employeeId === next.holderId) : undefined;
        if (holder) return withHolder(next, holder);
        next.title = type === 'health_card' ? { ar: '', en: '' } : { ...COMPLIANCE_TYPE_LABELS[type] };
      }
      return next;
    });
  };

  const chooseHolder = (employeeId: string | null) => {
    touch('holder');
    setRefusal(null);
    const holder = staff.find((user) => user.employeeId === employeeId);
    setDraft((current) => {
      if (!holder) return { ...current, holderId: null, holderName: { ar: '', en: '' } };
      const next = withHolder(current, holder);
      return titleTouched ? { ...next, title: current.title } : next;
    });
  };

  const staffOptions = useMemo(
    () =>
      staff.map((user) => {
        const role = tr(ROLES[user.role].label);
        const hasCard = cardHolders.has(user.employeeId) && user.employeeId !== (mode.kind === 'edit' ? mode.doc.holderId : undefined);
        return {
          value: user.employeeId,
          label: lang === 'ar' ? user.name_ar || user.name_en : user.name_en || user.name_ar,
          hint: hasCard ? `${role}, ${tr(comp.holderHasCard)}` : `${role}, ${user.employeeId}`,
        };
      }),
    [staff, cardHolders, mode, lang, tr],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid) {
      setTouched(new Set(['title', 'number', 'dates', 'holder']));
      return;
    }
    const holder = healthCard && draft.holderId ? { holderId: draft.holderId, holderName_ar: draft.holderName.ar, holderName_en: draft.holderName.en } : null;
    const title = { title_ar: draft.title.ar.trim(), title_en: draft.title.en.trim() };
    const notes = draft.notes.trim();
    const result =
      mode.kind === 'edit'
        ? updateComplianceDoc(mode.doc.id, {
            ...title,
            notes,
            ...(mode.doc.type === 'health_card' ? (holder ?? { holderId: '', holderName_ar: '', holderName_en: '' }) : {}),
            // Only a value that was actually corrected is sent, so a plain edit of the notes is audited as such.
            ...(draft.number.trim() !== mode.doc.number ? { number: draft.number.trim() } : {}),
            ...(draft.issueDate !== mode.doc.issueDate ? { issueDate: draft.issueDate as ISODate } : {}),
            ...(draft.expiryDate !== mode.doc.expiryDate ? { expiryDate: draft.expiryDate as ISODate } : {}),
          })
        : addComplianceDoc({
            type: draft.type,
            ...title,
            number: draft.number.trim(),
            issueDate: draft.issueDate as ISODate,
            expiryDate: draft.expiryDate as ISODate,
            branchId: mode.branchId,
            ...(holder ?? {}),
            ...(notes ? { notes } : {}),
          });
    if (!result.ok) return setRefusal(result.error);
    toast.success(tr(editing ? comp.saved : comp.added, { title: L(result.value, 'title') }));
    onSaved?.(result.value);
    onClose();
  };

  const datesError =
    shown('dates') && problems.dates
      ? tr(problems.dates === 'issue_required' ? comp.issueRequired : problems.dates === 'expiry_required' ? comp.expiryRequired : comp.datesOrder)
      : undefined;
  const term = !problems.dates && draft.issueDate && draft.expiryDate ? termMonths(draft.issueDate, draft.expiryDate) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={mode.kind === 'edit' ? tr(comp.editTitle, { title: L(mode.doc, 'title') }) : tr(comp.addTitle)}
      description={editing ? tr(comp.editHint) : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid} data-testid="compliance-doc-save">
            {tr(editing ? comp.editSave : comp.addSave)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

        {mode.kind === 'edit' ? (
          <KeyValue columns={3} dense items={[{ label: tr(comp.docType), value: tr(COMPLIANCE_TYPE_LABELS[mode.doc.type]) }]} />
        ) : (
          <Field label={tr(comp.docType)} required className="max-w-sm">
            <Select
              name="type"
              value={draft.type}
              onChange={(value) => chooseType(value as ComplianceDocType)}
              options={COMPLIANCE_DOC_TYPES.map((type) => ({ value: type, label: tr(COMPLIANCE_TYPE_LABELS[type]) }))}
            />
          </Field>
        )}

        {healthCard ? (
          <Field label={tr(comp.holder)} required error={shown('holder') && holderMissing ? tr(comp.holderRequired) : undefined} className="max-w-md">
            <Combobox
              options={staffOptions}
              value={draft.holderId}
              onChange={chooseHolder}
              placeholder={tr(comp.holderPlaceholder)}
              emptyText={tr(comp.holderNone)}
              invalid={shown('holder') && holderMissing}
            />
          </Field>
        ) : null}

        <BilingualInput
          label={tr(comp.docTitle)}
          hint={tr(comp.docTitleHint)}
          value={draft.title}
          onChange={(title) => {
            setTitleTouched(true);
            change({ title }, 'title');
          }}
          required="either"
          error={shown('title') && problems.title ? tr(comp.titleRequired) : undefined}
        />

        {editing ? <p className="-mb-1 text-[13px] text-ink-2">{tr(comp.correctHint)}</p> : null}
        <Field label={tr(comp.number)} required error={shown('number') && problems.number ? tr(comp.numberRequired) : undefined} className="max-w-sm">
          <Input ltr name="number" value={draft.number} maxLength={40} onChange={(event) => change({ number: event.target.value }, 'number')} />
        </Field>
        <div>
          <div className="grid max-w-md gap-4 sm:grid-cols-2">
            <Field label={tr(comp.issueDate)} required>
              <DateInput name="issueDate" value={draft.issueDate} onChange={(issueDate) => change({ issueDate }, 'dates')} invalid={!!datesError} />
            </Field>
            <Field label={tr(comp.expiryDate)} required>
              <DateInput name="expiryDate" value={draft.expiryDate} onChange={(expiryDate) => change({ expiryDate }, 'dates')} invalid={!!datesError} />
            </Field>
          </div>
          {datesError ? (
            <p className="mt-2 text-[13px] font-medium text-bad" role="alert">
              {datesError}
            </p>
          ) : term !== null ? (
            <p className="mt-2 text-[13px] text-ink-2">{tr(comp.termHint, { term: countText(term, COUNTS.months, lang) })}</p>
          ) : null}
        </div>

        <Field label={tr(comp.notes)} hint={tr(comp.notesHint)}>
          <Textarea name="notes" rows={3} maxLength={300} value={draft.notes} onChange={(event) => change({ notes: event.target.value })} />
        </Field>
      </form>
    </Modal>
  );
}
