/** Renew one of a driver's expiring documents: the driving licence, the ID / resident card or the port pass. */
import { useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, Button, DateInput, ExpiryBadge, Field, Input, Modal, useToast } from '@/core/ui';
import { documentType, errorMessage, renewDriverDocument, type Driver, type DriverDocumentType, type LogisticsErrorCode } from '@/sectors/logistics/data';
import { oneYearFrom } from '../lib';
import { m } from '../messages';

const FORM_ID = 'driver-renew-form';

/** The number and expiry a driver currently holds for a document type. */
export function driverDocumentOf(driver: Driver, type: DriverDocumentType): { number: string; expiry: ISODate | null } {
  if (type === 'driving_license') return { number: driver.licenseNo, expiry: driver.licenseExpiry };
  if (type === 'id_card') return { number: driver.idCardNo, expiry: driver.idCardExpiry };
  return { number: '', expiry: driver.portPassExpiry };
}

export function DriverRenewDialog({ driver, type, open, onClose }: { driver: Driver; type: DriverDocumentType; open: boolean; onClose: () => void }) {
  const { tr, L, date } = useI18n();
  const toast = useToast();
  const today = todayISO();
  const current = driverDocumentOf(driver, type);
  const numbered = type !== 'port_pass';
  const [number, setNumber] = useState(current.number);
  // A renewal usually runs a year from where the old validity ends (or from today, when it lapsed).
  const [expiryDate, setExpiryDate] = useState<ISODate | ''>(() => oneYearFrom(current.expiry && current.expiry > today ? current.expiry : today));
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);
  const label = tr(documentType[type]);
  const missingNumber = type === 'driving_license' && number.trim() === '';
  const invalid = expiryDate === '' || missingNumber;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || expiryDate === '') return;
    const result = renewDriverDocument(driver.id, type, { expiryDate, ...(numbered ? { number: number.trim() } : {}) });
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    toast.success(tr(m.documentRenewed, { document: label, date: date(expiryDate) }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={current.expiry ? tr(m.renewDocumentTitle, { document: label }) : tr(m.issuePortPass)}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num font-medium text-ink">{driver.code}</span>
          <span>{L(driver)}</span>
        </span>
      }
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(current.expiry ? m.renew : common.save)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        {current.expiry ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
            <span>{tr(m.currentExpiry)}</span>
            <ExpiryBadge date={current.expiry} showDate />
          </div>
        ) : null}
        {numbered ? (
          <Field
            label={tr(type === 'driving_license' ? m.fLicenceNo : m.fIdCardNo)}
            required={type === 'driving_license'}
            hint={tr(m.docNumberKeepHint)}
            error={missingNumber ? tr(errorMessage('license_required')) : undefined}
          >
            <Input
              ltr
              value={number}
              onChange={(event) => {
                setNumber(event.target.value);
                setRefusal(null);
              }}
              maxLength={30}
            />
          </Field>
        ) : null}
        <Field
          label={tr(current.expiry ? m.newExpiry : m.docExpiry)}
          required
          error={expiryDate === '' ? tr(errorMessage('invalid_dates')) : undefined}
          hint={expiryDate && expiryDate < today ? tr(m.pastExpiryNote) : undefined}
        >
          <DateInput
            value={expiryDate}
            onChange={(value) => {
              setExpiryDate(value);
              setRefusal(null);
            }}
          />
        </Field>
      </form>
    </Modal>
  );
}
