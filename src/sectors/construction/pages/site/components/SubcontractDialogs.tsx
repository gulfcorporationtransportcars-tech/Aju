/**
 * The dialogs of a subcontract work order:
 *  - `ProgressDialog` — update the physical progress (100 % marks the order completed);
 *  - `CertifyDialog` — certify a payment: gross amount within what is left of the order → retention held,
 *    VAT and the amount payable, exactly as the data layer will store them; the gross posts to the job cost;
 *  - `CertificatePaymentDialog` — pay a certificate (never more than its balance).
 */
import { useId, useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { percentOf, ratioPct } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, DateInput, Field, Input, KeyValue, Modal, Money, MoneyInput, NumberInput, ProgressBar, Select, Slider, useToast } from '@/core/ui';
import {
  certifySubcontractPayment,
  errorMessage,
  paymentMethodLabels,
  previewSubcontractCertificate,
  recordSubcontractPayment,
  updateSubcontractProgress,
  useConstruction,
  type PaymentMethod,
  type SubcontractPayment,
  type SubcontractSummary,
} from '@/sectors/construction/data';
import { formatPct } from '../lib';
import { m } from '../messages';

/* -------------------------------- progress -------------------------------- */

export function ProgressDialog({ summary, onClose }: { summary: SubcontractSummary; onClose: () => void }) {
  const { tr } = useI18n();
  const toast = useToast();
  const formId = useId();
  const { order } = summary;
  const [pct, setPct] = useState<number | null>(order.progressPct);
  const [failure, setFailure] = useState<string | null>(null);

  const changed = pct !== null && pct !== order.progressPct;
  // Paying for more than has been built is the QS's call, but it should never go unnoticed.
  const behindCertified = pct !== null && pct < summary.certifiedPct;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pct === null || !changed) return;
    const result = updateSubcontractProgress(order.id, pct);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.progressUpdated, { number: order.number, pct: formatPct(pct) }), {
      description: result.value.status === 'completed' ? tr(m.progressCompletedHint) : undefined,
    });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={tr(m.updateProgressTitle, { number: order.number })}
      description={tr(m.updateProgressIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!changed} data-testid="sub-progress-submit">
            {tr(m.saveProgress)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <Field label={tr(m.workProgress)} required hint={tr(m.currentProgress, { pct: formatPct(order.progressPct) })}>
          <NumberInput
            name="progress"
            value={pct}
            onChange={(value) => {
              setPct(value);
              setFailure(null);
            }}
            min={0}
            max={100}
            decimals={1}
            suffix="%"
            autoFocus
          />
        </Field>
        <Slider
          value={Math.round(pct ?? 0)}
          onChange={(next) => {
            setPct(next);
            setFailure(null);
          }}
          aria-label={tr(m.workProgress)}
          valueText={(next) => formatPct(next)}
        />
        <ProgressBar value={summary.certifiedPct} tone="neutral" size="sm" label={tr(m.certifiedOfValue, { pct: formatPct(summary.certifiedPct) })} />
        {behindCertified ? <Alert tone="warn">{tr(m.behindCertified, { pct: formatPct(summary.certifiedPct) })}</Alert> : null}
        {pct === 100 && order.progressPct < 100 ? <Alert tone="info">{tr(m.progressCompletedHint)}</Alert> : null}
      </form>
    </Modal>
  );
}

/* --------------------------------- certify -------------------------------- */

export function CertifyDialog({
  summary,
  onClose,
  onCertified,
}: {
  summary: SubcontractSummary;
  onClose: () => void;
  onCertified?: (certificate: SubcontractPayment) => void;
}) {
  const { tr, L, date: formatDay, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const vat = useVat();
  const data = useConstruction();
  const today = todayISO();
  const { order, subcontractor, project } = summary;

  const [gross, setGross] = useState<Baisa | null>(null);
  const [reference, setReference] = useState('');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [failure, setFailure] = useState<string | null>(null);

  // The data layer's own arithmetic: retention, VAT and the amount payable for the gross typed.
  const preview = previewSubcontractCertificate(data, order.id, gross ?? 0, vat.ratePct);
  const remaining = preview?.remaining ?? summary.uncertified;
  // Value of the work done so far that no certificate covers yet.
  const earned = Math.min(remaining, Math.max(0, percentOf(order.value, order.progressPct) - summary.certified));

  const grossError =
    gross === null
      ? undefined
      : gross <= 0
        ? tr(errorMessage('invalid_amount'))
        : preview?.exceedsOrderValue
          ? tr(m.errExceedsRemaining, { amount: money(remaining) })
          : undefined;
  const dateError = !date
    ? tr(common.required)
    : date > today
      ? tr(errorMessage('future_date'))
      : date < order.date
        ? tr(m.errBeforeOrderDate, { date: formatDay(order.date) })
        : undefined;
  const valid = gross !== null && gross > 0 && !grossError && reference.trim() !== '' && !dateError && remaining > 0;
  // Certifying beyond the physical progress is the QS's call (an advance on materials, say), but it is flagged
  // plainly, with the part of this certificate that no reported progress covers.
  const certifiedAfterPct = gross !== null && gross > 0 ? ratioPct(summary.certified + gross, order.value) : 0;
  const workValue = percentOf(order.value, order.progressPct);
  const aheadAmount = gross !== null && gross > 0 ? Math.min(gross, Math.max(0, summary.certified + gross - workValue)) : 0;
  const aheadOfProgress = !grossError && aheadAmount > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || gross === null || !date) return;
    const result = certifySubcontractPayment(order.id, { grossAmount: gross, reference, date });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.certified, { number: result.value.number }), {
      description: tr(m.certifiedPosted, { amount: money(result.value.gross), code: project?.code ?? '' }),
    });
    onClose();
    onCertified?.(result.value);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={tr(m.certifyTitle, { number: order.number })}
      description={subcontractor ? L(subcontractor) : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="certify-submit">
            {tr(m.certifyPayment)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(m.orderValue), value: <Money value={order.value} /> },
            { label: tr(m.certifiedBefore), value: <Money value={summary.certified} /> },
            { label: tr(m.remainingToCertify), value: <Money value={remaining} strong /> },
            { label: tr(m.workProgress), value: <span className="num">{formatPct(order.progressPct)}</span> },
          ]}
        />

        {remaining > 0 ? (
          <>
            <Field label={tr(m.grossThisCertificate)} required error={grossError} hint={tr(m.grossHint)}>
              <div className="flex flex-wrap items-center gap-2">
                <MoneyInput
                  name="gross"
                  className="min-w-0 flex-1 basis-40"
                  value={gross}
                  onChange={(value) => {
                    setGross(value);
                    setFailure(null);
                  }}
                  autoFocus
                />
                {earned > 0 && earned !== remaining ? (
                  <Button className="shrink-0" onClick={() => setGross(earned)}>
                    {tr(m.fillWorkDone)}
                  </Button>
                ) : null}
                <Button className="shrink-0" onClick={() => setGross(remaining)}>
                  {tr(m.fillRemaining)}
                </Button>
              </div>
            </Field>
            {aheadOfProgress ? (
              <Alert tone="warn" title={tr(m.certifyAheadTitle)}>
                <span data-testid="certify-ahead-warning">
                  {tr(m.certifyAheadWarning, { pct: formatPct(certifiedAfterPct), progress: formatPct(order.progressPct) })}{' '}
                  {tr(m.certifyAheadAmount, { amount: money(aheadAmount) })}
                </span>
              </Alert>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tr(m.subcontractorReference)} required hint={tr(m.subcontractorReferenceHint)}>
                <Input
                  ltr
                  name="reference"
                  value={reference}
                  onChange={(event) => {
                    setReference(event.target.value);
                    setFailure(null);
                  }}
                  maxLength={40}
                />
              </Field>
              <Field label={tr(m.certificateDate)} required error={dateError}>
                <DateInput
                  name="date"
                  value={date}
                  onChange={(value) => {
                    setDate(value);
                    setFailure(null);
                  }}
                  min={order.date}
                  max={today}
                />
              </Field>
            </div>

            {preview && gross !== null && gross > 0 && !grossError ? (
              <div className="rounded-lg border border-line bg-canvas px-4 py-3">
                <KeyValue
                  columns={1}
                  dense
                  items={[
                    { label: tr(m.grossCertified), value: <Money value={preview.gross} /> },
                    { label: tr(m.lessRetention, { pct: formatPct(order.retentionPct) }), value: <Money value={preview.retention} /> },
                    { label: tr(m.netAfterRetention), value: <Money value={preview.net} /> },
                    ...(preview.vat > 0 ? [{ label: tr(m.inputVat, { pct: formatPct(vat.ratePct) }), value: <Money value={preview.vat} /> }] : []),
                    { label: tr(m.payableNow), value: <Money value={preview.payable} strong className="text-base" /> },
                    { label: tr(m.remainingAfter), value: <Money value={preview.remaining - preview.gross} /> },
                  ]}
                />
                <p className="mt-2 border-t border-line pt-2 text-[13px] text-ink-2">
                  {tr(m.certifyPostNote, { amount: money(preview.gross), code: project?.code ?? '—' })}
                </p>
              </div>
            ) : null}
          </>
        ) : (
          <Alert tone="good">{tr(m.fullyCertified)}</Alert>
        )}
      </form>
    </Modal>
  );
}

/* --------------------------------- payment -------------------------------- */

const METHODS: readonly PaymentMethod[] = ['bank_transfer', 'cheque', 'cash', 'card'];

export function CertificatePaymentDialog({ certificate, summary, onClose }: { certificate: SubcontractPayment; summary: SubcontractSummary; onClose: () => void }) {
  const { tr, L, date: formatDay, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const today = todayISO();
  const balance = certificate.payable - certificate.paidAmount;

  const [amount, setAmount] = useState<Baisa | null>(balance > 0 ? balance : null);
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [reference, setReference] = useState('');
  const [failure, setFailure] = useState<string | null>(null);

  const amountError = amount === null ? undefined : amount <= 0 ? tr(errorMessage('invalid_amount')) : amount > balance ? tr(errorMessage('overpayment')) : undefined;
  const dateError = !date
    ? tr(common.required)
    : date > today
      ? tr(errorMessage('future_date'))
      : date < certificate.date
        ? tr(m.errBeforeCertificate, { date: formatDay(certificate.date) })
        : undefined;
  const valid = amount !== null && amount > 0 && !amountError && !dateError && balance > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || amount === null || !date) return;
    const result = recordSubcontractPayment(certificate.id, { amount, method, date, ...(reference.trim() ? { reference: reference.trim() } : {}) });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.paymentRecorded, { number: certificate.number }));
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={tr(m.payCertificateTitle, { number: certificate.number })}
      description={summary.subcontractor ? L(summary.subcontractor) : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="sub-payment-submit">
            {tr(m.recordPayment)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(m.payableAmount), value: <Money value={certificate.payable} /> },
            { label: tr(common.paid), value: <Money value={certificate.paidAmount} /> },
            { label: tr(common.balanceDue), value: <Money value={balance} strong /> },
          ]}
        />
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}
        <Field label={tr(m.amountPaid)} required error={amountError}>
          <div className="flex items-center gap-2">
            <MoneyInput
              name="amount"
              value={amount}
              onChange={(value) => {
                setAmount(value);
                setFailure(null);
              }}
              autoFocus
            />
            <Button className="shrink-0" onClick={() => setAmount(balance)}>
              {tr(m.fullBalance)}
            </Button>
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(common.paymentMethod)} required>
            <Select name="method" value={method} onChange={(value) => setMethod(value as PaymentMethod)} options={METHODS.map((value) => ({ value, label: tr(paymentMethodLabels[value]) }))} />
          </Field>
          <Field label={tr(m.paymentDate)} required error={dateError}>
            <DateInput
              name="date"
              value={date}
              onChange={(value) => {
                setDate(value);
                setFailure(null);
              }}
              min={certificate.date}
              max={today}
            />
          </Field>
        </div>
        <Field label={tr(common.reference)} hint={tr(m.paymentReferenceHint)}>
          <Input ltr name="reference" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} />
        </Field>
        {amount !== null && !amountError ? (
          <p className="flex items-baseline justify-between gap-3 rounded-md bg-sunken px-3 py-2 text-sm text-ink-2">
            <span>{tr(m.balanceAfterPayment)}</span>
            <Money value={balance - amount} strong />
          </p>
        ) : null}
        {certificate.retention > 0 ? <p className="text-[13px] text-ink-2">{tr(m.retentionStaysNote, { amount: money(certificate.retention) })}</p> : null}
      </form>
    </Modal>
  );
}
