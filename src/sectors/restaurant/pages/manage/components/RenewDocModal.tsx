/**
 * Renew a compliance document: a new validity period (and number, when it changes) replaces the current one,
 * which moves to the document's history. The renewal starts today and runs for the term the document had; an
 * optional fee is booked as a licences and other expense of the branch.
 */
import { useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, Button, DateInput, ExpiryBadge, Field, Input, KeyValue, Modal, MoneyInput, useToast } from '@/core/ui';
import { errorMessage, renewComplianceDoc, type ComplianceDoc, type ComplianceError } from '@/sectors/restaurant/data';
import { datesProblem, defaultRenewal, termMonths, type RenewalDraft } from '../lib';
import { COUNTS, comp, m } from '../messages';
import { countText } from './shared';

const FORM_ID = 'compliance-renew-form';

export interface RenewDocModalProps {
  /** Give the modal a `key` per document so each opening starts from its own values. */
  doc: ComplianceDoc;
  open: boolean;
  onClose: () => void;
}

export function RenewDocModal({ doc, open, onClose }: RenewDocModalProps) {
  const { tr, L, lang, date, money } = useI18n();
  const toast = useToast();
  const today = todayISO();
  const [draft, setDraft] = useState<RenewalDraft>(() => defaultRenewal(doc, today));
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [feeUnreadable, setFeeUnreadable] = useState(false);
  const [refusal, setRefusal] = useState<ComplianceError | null>(null);

  const dates = datesProblem(draft.issueDate, draft.expiryDate);
  const numberMissing = draft.number.trim() === '';
  const invalid = dates !== null || numberMissing || feeUnreadable;
  const title = L(doc, 'title');

  const change = (patch: Partial<RenewalDraft>, field: string) => {
    setDraft((current) => ({ ...current, ...patch }));
    setTouched((current) => (current.has(field) ? current : new Set(current).add(field)));
    setRefusal(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid) {
      setTouched(new Set(['dates', 'number']));
      return;
    }
    const fee = draft.fee ?? 0;
    const result = renewComplianceDoc(doc.id, {
      number: draft.number.trim(),
      issueDate: draft.issueDate as ISODate,
      expiryDate: draft.expiryDate as ISODate,
      ...(fee > 0 ? { fee } : {}),
    });
    if (!result.ok) return setRefusal(result.error);
    toast.success(tr(comp.renewed, { title: L(result.value, 'title'), date: date(result.value.expiryDate) }), fee > 0 ? { description: tr(comp.feeRecorded, { amount: money(fee) }) } : undefined);
    onClose();
  };

  const datesError =
    touched.has('dates') && dates ? tr(dates === 'issue_required' ? comp.issueRequired : dates === 'expiry_required' ? comp.expiryRequired : comp.datesOrder) : undefined;
  const term = dates === null ? termMonths(draft.issueDate as ISODate, draft.expiryDate as ISODate) : null;
  const stillExpired = dates === null && (draft.expiryDate as ISODate) < today;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={tr(comp.renewTitle, { title })}
      description={tr(comp.renewDescription)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid} data-testid="compliance-renew-save">
            {tr(comp.renewSave)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

        <div className="rounded-md border border-line bg-sunken/60 px-3 py-2.5">
          <p className="mb-1.5 text-[13px] font-medium text-ink-2">{tr(comp.currentPeriod)}</p>
          <KeyValue
            columns={3}
            dense
            items={[
              { label: tr(comp.number), value: <span className="num">{doc.number}</span> },
              { label: tr(comp.issueDate), value: <span className="num">{date(doc.issueDate, 'short')}</span> },
              { label: tr(comp.expiryDate), value: <ExpiryBadge date={doc.expiryDate} size="sm" /> },
            ]}
          />
        </div>

        <Field label={tr(comp.number)} required hint={tr(comp.numberRenewHint)} error={touched.has('number') && numberMissing ? tr(comp.numberRequired) : undefined} className="max-w-sm">
          <Input ltr name="number" value={draft.number} maxLength={40} onChange={(event) => change({ number: event.target.value }, 'number')} />
        </Field>

        <div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(comp.issueDate)} required>
              <DateInput name="issueDate" value={draft.issueDate} onChange={(issueDate) => change({ issueDate }, 'dates')} invalid={!!datesError} />
            </Field>
            <Field label={tr(comp.expiryDate)} required>
              <DateInput
                name="expiryDate"
                value={draft.expiryDate}
                min={draft.issueDate || undefined}
                onChange={(expiryDate) => change({ expiryDate }, 'dates')}
                invalid={!!datesError}
              />
            </Field>
          </div>
          {datesError ? (
            <p className="mt-2 text-[13px] font-medium text-bad" role="alert">
              {datesError}
            </p>
          ) : term !== null ? (
            <p className="mt-2 text-[13px] text-ink-2" data-testid="compliance-renew-term">
              {tr(comp.termHint, { term: countText(term, COUNTS.months, lang) })}
            </p>
          ) : null}
        </div>
        {stillExpired ? <Alert tone="warn">{tr(comp.stillExpired)}</Alert> : null}

        <Field label={tr(comp.fee)} hint={tr(comp.feeHint)} error={feeUnreadable ? tr(m.unreadableAmount) : undefined} className="max-w-xs">
          <MoneyInput name="fee" value={draft.fee} onChange={(fee) => change({ fee }, 'fee')} onUnreadableChange={setFeeUnreadable} placeholder="0.000" />
        </Field>
      </form>
    </Modal>
  );
}
