/**
 * Add a document to a vehicle (one per type) or renew one in place with its
 * new validity and, when it changed, its new number.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, Button, DateInput, ExpiryBadge, Field, Input, Modal, Select, useToast } from '@/core/ui';
import {
  addVehicleDocument,
  documentType,
  errorMessage,
  renewDocument,
  VEHICLE_DOCUMENT_TYPES,
  type LogisticsErrorCode,
  type Vehicle,
  type VehicleDocument,
  type VehicleDocumentType,
} from '@/sectors/logistics/data';
import { documentProblems, oneYearFrom } from '../lib';
import { m } from '../messages';
import { Plate } from './bits';

const FORM_ID = 'vehicle-document-form';

export interface DocumentDialogProps {
  vehicle: Vehicle;
  open: boolean;
  onClose: () => void;
  /** The document to renew; omit to add a new one. */
  document?: VehicleDocument;
  /** Preselect a type when adding (it must not be on record yet). */
  initialType?: VehicleDocumentType;
}

export function DocumentDialog({ vehicle, open, onClose, document, initialType }: DocumentDialogProps) {
  const { tr, L, date } = useI18n();
  const toast = useToast();
  const renewing = document !== undefined;
  const today = todayISO();
  const available = useMemo(
    () => VEHICLE_DOCUMENT_TYPES.filter((type) => !vehicle.documents.some((existing) => existing.type === type)),
    [vehicle.documents],
  );
  const [type, setType] = useState<VehicleDocumentType | ''>(() => document?.type ?? (initialType && available.includes(initialType) ? initialType : (available[0] ?? '')));
  const [number, setNumber] = useState(document?.number ?? '');
  // A renewal usually starts where the old validity ends (or today, when it lapsed).
  const [issueDate, setIssueDate] = useState<ISODate | ''>(() => (renewing ? (document.expiryDate < today ? today : document.expiryDate) : today));
  const [expiryDate, setExpiryDate] = useState<ISODate | ''>(() => oneYearFrom(renewing ? (document.expiryDate < today ? today : document.expiryDate) : today));
  const [touched, setTouched] = useState(false);
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);

  const problems = documentProblems({ number, issueDate, expiryDate });
  const missingType = type === '';
  const invalid = missingType || Boolean(problems.number) || Boolean(problems.dates);
  const label = type ? tr(documentType[type]) : '';

  const changeIssue = (value: ISODate | '') => {
    setIssueDate(value);
    setTouched(true);
    setRefusal(null);
    // Keep the usual one-year validity while the expiry has not been set by hand.
    if (value && (!expiryDate || (issueDate && expiryDate === oneYearFrom(issueDate)))) setExpiryDate(oneYearFrom(value));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (invalid) return;
    const result = renewing
      ? renewDocument(vehicle.id, document.id, { number: number.trim(), issueDate, expiryDate })
      : addVehicleDocument(vehicle.id, { type, number: number.trim(), issueDate, expiryDate });
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    toast.success(
      renewing
        ? tr(m.documentRenewed, { document: label, date: date(expiryDate) })
        : tr(m.documentAdded, { document: label, plate: L(vehicle, 'plate') }),
    );
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={renewing ? tr(m.renewDocumentTitle, { document: label }) : tr(m.addDocumentTitle)}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Plate vehicle={vehicle} className="font-medium text-ink" />
          <span>{L(vehicle)}</span>
        </span>
      }
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(renewing ? m.renew : m.addDocument)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        {renewing ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
            <span>{tr(m.currentExpiry)}</span>
            <ExpiryBadge date={document.expiryDate} showDate />
          </div>
        ) : available.length === 0 ? (
          <Alert tone="info">{tr(errorMessage('duplicate_document'))}</Alert>
        ) : (
          <Field label={tr(m.docType)} required>
            <Select
              value={type}
              onChange={(value) => {
                setType(value as VehicleDocumentType);
                setRefusal(null);
              }}
              options={available.map((value) => ({ value, label: tr(documentType[value]) }))}
            />
          </Field>
        )}
        <Field
          label={tr(m.docNumber)}
          required
          hint={renewing ? tr(m.docNumberKeepHint) : undefined}
          error={touched && problems.number ? tr(errorMessage(problems.number)) : undefined}
        >
          <Input
            ltr
            value={number}
            onChange={(event) => {
              setNumber(event.target.value);
              setTouched(true);
              setRefusal(null);
            }}
            maxLength={40}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.docIssue)} required>
            <DateInput value={issueDate} onChange={changeIssue} invalid={touched && Boolean(problems.dates)} />
          </Field>
          <Field
            label={tr(renewing ? m.newExpiry : m.docExpiry)}
            required
            error={touched && problems.dates ? tr(errorMessage(problems.dates)) : undefined}
            hint={expiryDate && expiryDate < today ? tr(m.pastExpiryNote) : undefined}
          >
            <DateInput
              value={expiryDate}
              onChange={(value) => {
                setExpiryDate(value);
                setTouched(true);
                setRefusal(null);
              }}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
