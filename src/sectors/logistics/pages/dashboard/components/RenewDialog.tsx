/**
 * Renew one document of the compliance register. A vehicle document takes a
 * number, an issue date and an expiry date (`renewDocument`); a driver
 * document is kept with its expiry date only, and its number where it has
 * one (`renewDriverDocument`).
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
  renewDocument,
  renewDriverDocument,
  vehicleDocumentsValid,
  type DriverDocumentType,
  type LogisticsErrorCode,
} from '@/sectors/logistics/data';
import { defaultRenewal, oneYearFrom, renewalFields, renewalProblems, type ComplianceRow, type RenewalDraft } from '../lib';
import { m } from '../messages';

const FORM_ID = 'compliance-renew-form';

export interface RenewDialogProps {
  /** The document being renewed. Give the dialog `key={item.key}` so each document starts from its own defaults. */
  item: ComplianceRow;
  open: boolean;
  onClose: () => void;
}

export function RenewDialog({ item, open, onClose }: RenewDialogProps) {
  const { tr, L, date } = useI18n();
  const toast = useToast();
  const today = todayISO();
  const fields = renewalFields(item);
  const [draft, setDraft] = useState<RenewalDraft>(() => defaultRenewal(item, today));
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);

  const problems = renewalProblems(item, draft);
  const invalid = Object.keys(problems).length > 0;
  const label = tr(documentType[item.docType]);
  const vehicle = item.ownerKind === 'vehicle';
  const holderName = vehicle ? L(item, 'plate') : L(item, 'ownerName');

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
    let dispatchable: boolean;
    if (vehicle) {
      if (!item.docId || draft.issueDate === '') return;
      const result = renewDocument(item.ownerId, item.docId, { number, issueDate: draft.issueDate, expiryDate: draft.expiryDate });
      if (!result.ok) return setRefusal(result.error);
      dispatchable = vehicleDocumentsValid(result.value, today);
    } else {
      const result = renewDriverDocument(item.ownerId, item.docType as DriverDocumentType, {
        expiryDate: draft.expiryDate,
        ...(fields.number && number ? { number } : {}),
      });
      if (!result.ok) return setRefusal(result.error);
      dispatchable = driverLicenceValid(result.value, today);
    }
    toast.success(tr(m.renewed, { document: label, date: date(draft.expiryDate) }), {
      description: item.holderBlocked && dispatchable ? tr(m.renewedDispatchable, { holder: `${holderName} (${item.ownerCode})` }) : undefined,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(m.renewTitle, { document: label })}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num font-medium text-ink">{vehicle ? L(item, 'plate') : item.ownerCode}</span>
          <span>{L(item, 'ownerName')}</span>
          {vehicle ? <span className="num">{item.ownerCode}</span> : null}
        </span>
      }
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid} data-testid="renew-submit">
            {tr(m.renew)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
          <span>{tr(m.renewCurrent)}</span>
          <ExpiryBadge date={item.expiryDate} showDate />
        </div>
        {fields.number ? (
          <Field
            label={tr(m.renewNumber)}
            required={fields.numberRequired}
            hint={tr(m.renewNumberHint)}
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
            label={tr(m.renewExpiry)}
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
