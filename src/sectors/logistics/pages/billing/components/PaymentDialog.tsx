/**
 * Record a payment received against a freight invoice: amount (never more
 * than the balance), method, date and reference. The store issues the
 * receipt number and moves the invoice to "partially paid" or "paid".
 */
import { useState, type FormEvent } from 'react';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, DateInput, Field, Input, Modal, Money, MoneyInput, Select, useToast } from '@/core/ui';
import {
  errorMessage,
  invoiceBalance,
  invoicePaid,
  PAYMENT_METHODS,
  paymentMethod,
  recordPayment,
  terms,
  type Invoice,
  type PaymentMethod,
} from '@/sectors/logistics/data';
import { m } from '../messages';
import { AmountRows } from './bits';

const t = defineMessages({
  description: { en: 'Invoice {number}, {client}', ar: 'الفاتورة {number}، {client}' },
  amount: { en: 'Amount received', ar: 'المبلغ المستلم' },
  amountRequired: { en: 'Enter the amount received (above zero).', ar: 'أدخل المبلغ المستلم (أكبر من صفر).' },
  amountUnreadable: {
    en: 'Write the amount in figures with at most three decimals, for example 250.500.',
    ar: 'اكتب المبلغ بالأرقام بثلاث خانات عشرية على الأكثر، مثل 250.500.',
  },
  payInFull: { en: 'Full balance', ar: 'كامل الرصيد' },
  paymentDate: { en: 'Payment date', ar: 'تاريخ الدفع' },
  dateRange: { en: 'Between the invoice date and today.', ar: 'بين تاريخ الفاتورة واليوم.' },
  dateInvalid: { en: 'The payment date must be between the invoice date and today.', ar: 'يجب أن يقع تاريخ الدفع بين تاريخ الفاتورة واليوم.' },
  reference: { en: 'Reference', ar: 'المرجع' },
  referenceHintBank: { en: 'Bank transfer reference, if you have it.', ar: 'رقم مرجع التحويل البنكي إن وُجد.' },
  referenceHintCheque: { en: 'Cheque number and bank.', ar: 'رقم الشيك والبنك.' },
  referenceHintOther: { en: 'Optional note for the receipt.', ar: 'ملاحظة اختيارية للإيصال.' },
  invoiceTotal: { en: 'Invoice total', ar: 'إجمالي الفاتورة' },
  alreadyPaid: { en: 'Already paid', ar: 'المدفوع سابقاً' },
  thisPayment: { en: 'This payment', ar: 'هذه الدفعة' },
  remaining: { en: 'Balance after this payment', ar: 'الرصيد بعد هذه الدفعة' },
  settles: { en: 'This payment settles the invoice.', ar: 'هذه الدفعة تسدّد الفاتورة بالكامل.' },
});

const FORM_ID = 'invoice-payment-form';

export function PaymentDialog({ invoice, open, onClose }: { invoice: Invoice; open: boolean; onClose: () => void }) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const today = todayISO();
  const balance = invoiceBalance(invoice);
  const paid = invoicePaid(invoice);
  const [amount, setAmount] = useState<Baisa | null>(balance);
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Text that is not an amount (four decimals, letters) reads as empty: tell the two apart.
  const [unreadable, setUnreadable] = useState(false);

  const amountError = unreadable
    ? tr(t.amountUnreadable)
    : amount === null || amount <= 0
      ? tr(t.amountRequired)
      : amount > balance
        ? tr(errorMessage('overpayment'))
        : undefined;
  const dateError = !date || date > today || date < invoice.date ? tr(t.dateInvalid) : undefined;
  const invalid = Boolean(amountError || dateError);
  const remaining = Math.max(0, balance - (amount ?? 0));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || amount === null || !date) return;
    const result = recordPayment(invoice.id, { amount, method, date, reference });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    const receipt = result.value.payments[result.value.payments.length - 1]?.receiptNo ?? '';
    toast.success(tr(m.paymentRecorded, { receipt }), { description: tr(t.description, { number: invoice.number, client: L(invoice.client) }) });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.recordPayment)}
      description={tr(t.description, { number: invoice.number, client: L(invoice.client) })}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(m.recordPayment)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
          <Field label={tr(t.amount)} required error={amountError}>
            <MoneyInput value={amount} onChange={setAmount} onUnreadableChange={setUnreadable} name="amount" />
          </Field>
          <Field label={tr(common.paymentMethod)} required>
            <Select
              value={method}
              onChange={(value) => setMethod(value as PaymentMethod)}
              options={PAYMENT_METHODS.map((value) => ({ value, label: tr(paymentMethod[value]) }))}
              name="method"
            />
          </Field>
          <Field label={tr(t.paymentDate)} required hint={tr(t.dateRange)} error={dateError}>
            <DateInput value={date} onChange={setDate} min={invoice.date} max={today} name="date" />
          </Field>
          <Field
            label={tr(t.reference)}
            hint={tr(method === 'bank_transfer' ? t.referenceHintBank : method === 'cheque' ? t.referenceHintCheque : t.referenceHintOther)}
          >
            <Input value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} dir="auto" name="reference" />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setAmount(balance)} disabled={amount === balance && !unreadable}>
            {tr(t.payInFull)}
          </Button>
          <span className="text-[13px] text-ink-2">
            {tr(terms.balance)} <Money value={balance} />
          </span>
        </div>
        <div className="rounded-lg border border-line bg-canvas px-4 py-1">
          <AmountRows
            rows={[
              { label: tr(t.invoiceTotal), value: <Money value={invoice.totals.total} /> },
              { label: tr(t.alreadyPaid), value: <Money value={paid} /> },
              { label: tr(t.thisPayment), value: <Money value={amount ?? 0} /> },
              { label: tr(t.remaining), value: <Money value={remaining} />, strong: true, note: !amountError && remaining === 0 ? tr(t.settles) : undefined },
            ]}
          />
        </div>
      </form>
    </Modal>
  );
}
