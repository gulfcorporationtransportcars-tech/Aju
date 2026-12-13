/** Record a payment to a supplier against one bill: amount (never more than the balance), method, date, reference. */
import { useEffect, useId, useState } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, DateInput, Field, Input, KeyValue, Modal, Money, MoneyInput, Select, useToast } from '@/core/ui';
import {
  errorMessage,
  paymentMethodLabels,
  recordSupplierPayment,
  vocab,
  type PaymentMethod,
  type Supplier,
  type SupplierBill,
} from '@/sectors/construction/data';
import { billBalance } from '../lib';
import { m } from '../messages';

const METHODS: readonly PaymentMethod[] = ['bank_transfer', 'cheque', 'cash', 'card'];

export interface SupplierPaymentDialogProps {
  open: boolean;
  onClose: () => void;
  bill: SupplierBill;
  supplier: Supplier | undefined;
}

export function SupplierPaymentDialog({ open, onClose, bill, supplier }: SupplierPaymentDialogProps) {
  const { tr, L, date: formatDate } = useI18n();
  const toast = useToast();
  const formId = useId();
  const balance = billBalance(bill);
  const today = todayISO();
  const [amount, setAmount] = useState<Baisa | null>(balance);
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmount(billBalance(bill));
    setMethod('bank_transfer');
    setDate(todayISO());
    setReference('');
    setError(null);
    // Reset only when the dialog opens for a bill, not while typing.
  }, [open, bill.id]);

  const amountError = amount === null || amount <= 0 ? tr(m.amountRequired) : amount > balance ? tr(errorMessage('overpayment')) : null;
  const dateError =
    date === '' ? tr(common.required) : date > today ? tr(errorMessage('future_date')) : date < bill.date ? tr(m.dateBeforeBill) : null;
  const valid = !amountError && !dateError;

  const submit = () => {
    if (!valid || amount === null || date === '') return;
    const result = recordSupplierPayment(bill.id, { amount, method, date, ...(reference.trim() ? { reference: reference.trim() } : {}) });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.paymentRecorded, { number: bill.number }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(m.paymentFor, { number: bill.number })}
      description={supplier ? L(supplier) : undefined}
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
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(vocab.supplierInvoiceNo), value: <span className="num">{bill.supplierInvoiceNo}</span> },
            { label: tr(common.dueDate), value: <span className="tabular">{formatDate(bill.dueDate)}</span> },
            { label: tr(common.total), value: <Money value={bill.total} /> },
            { label: tr(common.paid), value: <Money value={bill.paidAmount} /> },
            { label: tr(common.balanceDue), value: <Money value={balance} strong /> },
          ]}
        />
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <Field label={tr(m.amountPaid)} required error={amount !== null && amountError ? amountError : undefined}>
          <div className="flex items-center gap-2">
            <MoneyInput value={amount} onChange={setAmount} autoFocus name="amount" invalid={amount !== null && Boolean(amountError)} />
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
              name="method"
            />
          </Field>
          <Field label={tr(m.paymentDate)} required error={dateError ?? undefined}>
            <DateInput value={date} onChange={setDate} min={bill.date} max={today} name="date" />
          </Field>
        </div>
        <Field label={tr(m.paymentReference)} hint={tr(m.paymentReferenceHint)}>
          <Input ltr value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} name="reference" />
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
