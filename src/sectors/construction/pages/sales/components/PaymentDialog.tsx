/** Record a customer payment against a credit invoice: amount (never more than the balance), method, date, reference. */
import { useEffect, useId, useState } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, DateInput, Field, Input, KeyValue, Modal, Money, MoneyInput, Select, useToast } from '@/core/ui';
import {
  errorMessage,
  invoiceBalance,
  paymentMethodLabels,
  recordCustomerPayment,
  type Customer,
  type PaymentMethod,
  type SalesInvoice,
} from '@/sectors/construction/data';
import { m } from '../messages';

const METHODS: readonly PaymentMethod[] = ['cash', 'card', 'bank_transfer', 'cheque'];

export interface PaymentDialogProps {
  open: boolean;
  onClose: () => void;
  invoice: SalesInvoice;
  customer: Customer | undefined;
}

export function PaymentDialog({ open, onClose, invoice, customer }: PaymentDialogProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const balance = invoiceBalance(invoice);
  const today = todayISO();
  const [amount, setAmount] = useState<Baisa | null>(balance);
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmount(invoiceBalance(invoice));
    setMethod('bank_transfer');
    setDate(todayISO());
    setReference('');
    setError(null);
    // Reset only when the dialog opens for an invoice, not while typing.
  }, [open, invoice.id]);

  const amountError =
    amount === null || amount <= 0
      ? tr(m.amountRequired)
      : amount > balance
        ? tr(errorMessage('overpayment'))
        : null;
  const dateError =
    date === ''
      ? tr(common.required)
      : date > today
        ? tr(errorMessage('future_date'))
        : date < invoice.date
          ? tr(m.dateBeforeInvoice)
          : null;
  const valid = !amountError && !dateError;

  const submit = () => {
    if (!valid || amount === null || date === '') return;
    const result = recordCustomerPayment(invoice.id, { amount, method, date, ...(reference.trim() ? { reference: reference.trim() } : {}) });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.paymentRecorded, { number: invoice.number }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(m.paymentFor, { number: invoice.number })}
      description={customer ? L(customer) : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="payment-submit">
            {tr(m.recordPayment)}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(common.total), value: <Money value={invoice.totals.total} /> },
            { label: tr(common.paid), value: <Money value={invoice.paidAmount} /> },
            { label: tr(common.balanceDue), value: <Money value={balance} strong /> },
          ]}
        />
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <Field label={tr(m.amountReceived)} required error={amount !== null && amountError ? amountError : undefined}>
          <div className="flex items-center gap-2">
            <MoneyInput value={amount} onChange={setAmount} autoFocus name="amount" />
            <Button size="md" className="shrink-0" onClick={() => setAmount(balance)}>
              {tr(m.payInFull)}
            </Button>
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(common.paymentMethod)} required>
            <Select
              value={method}
              onChange={(value) => setMethod(value as PaymentMethod)}
              options={METHODS.map((value) => ({ value, label: tr(paymentMethodLabels[value]) }))}
            />
          </Field>
          <Field label={tr(m.paymentDate)} required error={dateError ?? undefined}>
            <DateInput value={date} onChange={setDate} min={invoice.date} max={today} />
          </Field>
        </div>
        <Field label={tr(m.paymentReference)} hint={tr(m.paymentReferenceHint)}>
          <Input ltr value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} />
        </Field>
        {amount !== null && !amountError ? (
          <p className="flex items-baseline justify-between gap-3 rounded-md bg-sunken px-3 py-2 text-sm text-ink-2">
            <span>{tr(m.balanceAfter)}</span>
            <Money value={balance - amount} strong />
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
