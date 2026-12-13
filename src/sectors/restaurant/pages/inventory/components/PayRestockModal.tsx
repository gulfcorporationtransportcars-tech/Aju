/** Record a payment to the supplier of a restock invoice: amount (up to the balance), method, reference and date. */
import { useId, useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, DateInput, Field, Input, KeyValue, Modal, Money, MoneyInput, Select, useToast } from '@/core/ui';
import {
  RESTOCK_PAYMENT_METHODS,
  RESTOCK_PAYMENT_METHOD_LABELS,
  errorMessage,
  payRestockInvoice,
  restockBalance,
  type RestockInvoice,
  type RestockPaymentError,
  type RestockPaymentMethod,
} from '@/sectors/restaurant/data';
import { m } from '../messages';

export function PayRestockModal({ invoice, onClose }: { invoice: RestockInvoice; onClose: () => void }) {
  const { tr, lang, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const today = todayISO();
  const balance = restockBalance(invoice);
  const [amount, setAmount] = useState<Baisa | null>(balance);
  const [method, setMethod] = useState<RestockPaymentMethod>('bank_transfer');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [error, setError] = useState<RestockPaymentError | null>(null);

  const amountError =
    amount === null || amount <= 0
      ? tr(m.payAmountRequired)
      : amount > balance
        ? tr(m.payExceeds, { balance: money(balance) })
        : error === 'invalid_amount' || error === 'exceeds_balance'
          ? tr(errorMessage(error))
          : undefined;
  const invalid = amount === null || amount <= 0 || amount > balance || date === '';
  const supplier = lang === 'ar' ? invoice.supplierName_ar : invoice.supplierName_en;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || amount === null || date === '') return;
    const result = payRestockInvoice(invoice.id, { amount, method, reference, date });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast.success(tr(m.payDone), {
      description: tr(m.payDoneBody, { amount: money(amount), supplier, balance: money(restockBalance(result.value)) }),
    });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={tr(m.payTitle, { number: invoice.number })}
      description={supplier}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button variant="primary" type="submit" form={formId} disabled={invalid} data-testid="pay-submit">
            {tr(m.paySubmit)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error && error !== 'invalid_amount' && error !== 'exceeds_balance' && error !== 'invalid_date' ? <Alert tone="bad">{tr(errorMessage(error))}</Alert> : null}
        <KeyValue
          columns={1}
          dense
          className="rounded-lg border border-line bg-canvas px-4 py-1"
          items={[
            { label: tr(m.formTotal), value: <Money value={invoice.total} /> },
            { label: tr(m.paidTotal), value: <Money value={invoice.total - balance} /> },
            { label: tr(m.balanceDue), value: <Money value={balance} strong /> },
          ]}
        />
        <Field label={tr(m.payAmount)} required error={amountError}>
          <MoneyInput
            value={amount}
            onChange={(value) => {
              setAmount(value);
              setError(null);
            }}
            inputSize="lg"
            autoFocus
          />
        </Field>
        {amount !== balance ? (
          <Button size="sm" className="-mt-2 self-start" onClick={() => setAmount(balance)}>
            {tr(m.payFull)}
          </Button>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.payMethod)} required>
            <Select
              value={method}
              onChange={(value) => setMethod(value as RestockPaymentMethod)}
              options={RESTOCK_PAYMENT_METHODS.map((value) => ({ value, label: tr(RESTOCK_PAYMENT_METHOD_LABELS[value]) }))}
              name="pay-method"
            />
          </Field>
          <Field label={tr(m.payDate)} required error={date === '' ? tr(m.payDateRequired) : error === 'invalid_date' ? tr(errorMessage(error)) : undefined}>
            <DateInput
              value={date}
              onChange={(value) => {
                setDate(value);
                setError(null);
              }}
              min={invoice.date}
              max={today}
              name="pay-date"
            />
          </Field>
        </div>
        <Field label={tr(m.payReference)} hint={tr(m.payReferenceHint)}>
          <Input ltr value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} name="pay-reference" />
        </Field>
      </form>
    </Modal>
  );
}
