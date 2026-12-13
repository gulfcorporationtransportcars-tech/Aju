/**
 * Renew one vehicle or driver document — the one form behind every "Renew"
 * button of the department. A vehicle document takes a number, an issue date
 * and an expiry date (`renewDocument`); a driver document is kept with its
 * expiry date only, and its number where it has one (`renewDriverDocument`).
 * A driver's port pass that was never recorded is entered through the same form.
 */
import { useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, Button, DateInput, ExpiryBadge, Field, Input, Modal, useToast } from '@/core/ui';
import {
  documentType,
  driverLicenceValid,
  errorMessage,
  getLogistics,
  renewDocument,
  renewDriverDocument,
  vehicleDocumentsValid,
  type DriverDocumentType,
  type LogisticsErrorCode,
} from '@/sectors/logistics/data';
import { sharedMessages as m } from './messages';
import { defaultRenewal, documentInSentence, oneYearFrom, renewalFields, renewalProblems, type RenewalDraft, type RenewalTarget } from './renewal';

const FORM_ID = 'renew-document-form';

export interface RenewDocumentDialogProps {
  /** The document being renewed. Give the dialog a `key` per document so each one starts from its own defaults. */
  target: RenewalTarget;
  open: boolean;
  onClose: () => void;
}

/** Could this vehicle or driver be dispatched as far as its papers go? */
function holderDispatchable(target: Pick<RenewalTarget, 'ownerKind' | 'ownerId'>, today: ISODate): boolean {
  const data = getLogistics();
  if (target.ownerKind === 'vehicle') {
    const vehicle = data.vehicles.find((entry) => entry.id === target.ownerId);
    return vehicle ? vehicleDocumentsValid(vehicle, today) : true;
  }
  const driver = data.drivers.find((entry) => entry.id === target.ownerId);
  return driver ? driverLicenceValid(driver, today) : true;
}

export function RenewDocumentDialog({ target, open, onClose }: RenewDocumentDialogProps) {
  const { tr, L, date, lang } = useI18n();
  const toast = useToast();
  const today = todayISO();
  const fields = renewalFields(target);
  const [draft, setDraft] = useState<RenewalDraft>(() => defaultRenewal(target, today));
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);

  const problems = renewalProblems(target, draft);
  const invalid = Object.keys(problems).length > 0;
  const label = tr(documentType[target.docType]);
  const vehicle = target.ownerKind === 'vehicle';
  /** A document with no expiry on record is entered for the first time rather than renewed. */
  const firstRecord = target.expiryDate === null;
  const holderName = vehicle ? L(target, 'plate') : L(target, 'ownerName');

  const change = (patch: Partial<RenewalDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setRefusal(null);
  };
  const changeIssue = (issueDate: ISODate | '') => {
    // Keep the usual one-year validity while the expiry has not been set by hand.
    const followsIssue = draft.expiryDate === '' || (draft.issueDate !== '' && draft.expiryDate === oneYearFrom(draft.issueDate));
    change({ issueDate, ...(issueDate && followsIssue ? { expiryDate: oneYearFrom(issueDate) } : {}) });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || draft.expiryDate === '') return;
    const number = draft.number.trim();
    const wasDispatchable = holderDispatchable(target, today);
    if (vehicle) {
      if (!target.docId || draft.issueDate === '') return;
      const result = renewDocument(target.ownerId, target.docId, { number, issueDate: draft.issueDate, expiryDate: draft.expiryDate });
      if (!result.ok) return setRefusal(result.error);
    } else {
      const result = renewDriverDocument(target.ownerId, target.docType as DriverDocumentType, {
        expiryDate: draft.expiryDate,
        ...(fields.number ? { number } : {}),
      });
      if (!result.ok) return setRefusal(result.error);
    }
    const unblocked = !wasDispatchable && holderDispatchable(target, today);
    toast.success(tr(firstRecord ? m.issued : m.renewed, { document: label, date: date(draft.expiryDate) }), {
      description: unblocked ? tr(m.renewedDispatchable, { holder: `${holderName} (${target.ownerCode})` }) : undefined,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(firstRecord ? m.issueTitle : m.renewTitle, { document: documentInSentence(label, lang) })}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num font-medium text-ink">{vehicle ? L(target, 'plate') : target.ownerCode}</span>
          <span>{L(target, 'ownerName')}</span>
          {vehicle ? <span className="num">{target.ownerCode}</span> : null}
        </span>
      }
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid} data-testid="renew-submit">
            {tr(firstRecord ? common.save : m.renew)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        {target.expiryDate !== null ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
            <span>{tr(m.renewCurrent)}</span>
            <ExpiryBadge date={target.expiryDate} showDate />
          </div>
        ) : null}
        {fields.number ? (
          <Field
            label={tr(m.renewNumber)}
            required={fields.numberRequired}
            hint={firstRecord ? undefined : tr(m.renewNumberHint)}
            error={problems.number ? tr(errorMessage(problems.number)) : undefined}
          >
            <Input ltr value={draft.number} onChange={(event) => change({ number: event.target.value })} maxLength={40} data-testid="renew-number" />
          </Field>
        ) : null}
        <div className={fields.issueDate ? 'grid gap-4 sm:grid-cols-2' : undefined}>
          {fields.issueDate ? (
            <Field label={tr(m.renewIssue)} required error={problems.issueDate ? tr(m.renewIssueRequired) : undefined}>
              <DateInput value={draft.issueDate} onChange={changeIssue} invalid={Boolean(problems.dates)} name="issueDate" />
            </Field>
          ) : null}
          <Field
            label={tr(firstRecord ? m.firstExpiry : m.renewExpiry)}
            required
            error={problems.expiryDate ? tr(m.renewExpiryRequired) : problems.dates ? tr(errorMessage(problems.dates)) : undefined}
            hint={draft.expiryDate !== '' && draft.expiryDate < today ? tr(m.renewPastNote) : fields.issueDate ? undefined : tr(m.renewNoIssueDate)}
          >
            <DateInput value={draft.expiryDate} onChange={(expiryDate) => change({ expiryDate })} name="expiryDate" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
