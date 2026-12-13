/**
 * Issue the tax invoice for one month of a haulage contract. Only months
 * inside the contract period that have started and are not yet invoiced are
 * offered; the store checks the same rules again.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { FileCheck2 } from 'lucide-react';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import { Alert, Button, DateInput, EmptyState, Field, Modal, Money, Select, useToast } from '@/core/ui';
import {
  contractInvoiceLine,
  contractMonths,
  createContractInvoice,
  dueDateFor,
  errorMessage,
  invoiceTotals,
  terms,
  useLogistics,
  type Invoice,
} from '@/sectors/logistics/data';
import { useTermsLabel } from '../hooks';
import { m } from '../messages';
import { AmountRows, DateText } from './bits';

const t = defineMessages({
  description: {
    en: 'One line at the monthly rate. Contract revenue and output VAT are posted when the invoice is created.',
    ar: 'سطر واحد بالقيمة الشهرية. تُقيَّد إيرادات العقد وضريبة المخرجات عند إنشاء الفاتورة.',
  },
  nothingTitle: { en: 'Every contract month is invoiced', ar: 'جميع أشهر العقود مفوترة' },
  nothingBody: {
    en: 'A month can be invoiced once it has started and while it is inside the contract period.',
    ar: 'يمكن فوترة الشهر بعد بدايته وما دام ضمن مدة العقد.',
  },
  contractHint: { en: 'Contracts with a month ready to invoice.', ar: 'العقود التي لديها شهر جاهز للفوترة.' },
  monthHint: { en: 'Months that have started and are not yet invoiced.', ar: 'الأشهر التي بدأت ولم تُفوتر بعد.' },
  dateHint: { en: 'Today or earlier.', ar: 'اليوم أو قبله.' },
  dateInvalid: { en: 'The invoice date cannot be in the future.', ar: 'لا يمكن أن يكون تاريخ الفاتورة في المستقبل.' },
  monthlyRate: { en: 'Monthly rate, {month}', ar: 'القيمة الشهرية، {month}' },
  vatOff: { en: 'VAT is switched off in the settings', ar: 'ضريبة القيمة المضافة معطّلة في الإعدادات' },
  dueDate: { en: 'Due date', ar: 'تاريخ الاستحقاق' },
  dueNote: { en: 'Client terms: {terms}', ar: 'شروط العميل: {terms}' },
  optionLabel: { en: '{number}, {client}', ar: '{number}، {client}' },
});

const FORM_ID = 'contract-invoice-form';

export interface ContractInvoiceDialogProps {
  open: boolean;
  onClose: () => void;
  initialContractId?: string | null;
  initialMonth?: string | null;
  onCreated: (invoice: Invoice) => void;
}

export function ContractInvoiceDialog({ open, onClose, initialContractId, initialMonth, onCreated }: ContractInvoiceDialogProps) {
  const { tr, L, month: formatMonth } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const termsLabel = useTermsLabel();
  const today = todayISO();
  const data = useLogistics();

  /** Contracts with at least one billable month, each with those months (oldest first). */
  const billable = useMemo(
    () =>
      data.contracts
        .map((contract) => ({
          contract,
          client: data.clients.find((client) => client.id === contract.clientId),
          months: contractMonths(data, contract, today)
            .filter((item) => item.state === 'billable')
            .map((item) => item.month),
        }))
        .filter((item) => item.months.length > 0),
    [data, today],
  );

  const [contractId, setContractId] = useState<string>(() => {
    const requested = billable.find((item) => item.contract.id === initialContractId);
    return (requested ?? billable[0])?.contract.id ?? '';
  });
  const current = billable.find((item) => item.contract.id === contractId);
  const [month, setMonth] = useState<string>(() => (initialMonth && current?.months.includes(initialMonth) ? initialMonth : (current?.months[0] ?? '')));
  const [date, setDate] = useState<ISODate | ''>(today);
  const [error, setError] = useState<string | null>(null);

  const chooseContract = (next: string) => {
    setContractId(next);
    setMonth(billable.find((item) => item.contract.id === next)?.months[0] ?? '');
    setError(null);
  };

  const dateError = !date || date > today ? tr(t.dateInvalid) : undefined;
  const invalid = !current || !month || Boolean(dateError);
  const totals = current && month ? invoiceTotals([contractInvoiceLine(current.contract, month, 'preview')], vat) : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || !current || !date) return;
    const result = createContractInvoice(current.contract.id, month, { date });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.invoiceCreated, { number: result.value.number }));
    onCreated(result.value);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.invoiceContractMonth)}
      description={tr(t.description)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(m.createInvoice)}
          </Button>
        </>
      }
    >
      {billable.length === 0 ? (
        <EmptyState icon={FileCheck2} title={tr(t.nothingTitle)} description={tr(t.nothingBody)} />
      ) : (
        <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {error ? <Alert tone="bad">{error}</Alert> : null}
          <Field label={tr(terms.contract)} required hint={tr(t.contractHint)}>
            <Select
              value={contractId}
              onChange={chooseContract}
              name="contract"
              options={billable.map((item) => ({
                value: item.contract.id,
                label: tr(t.optionLabel, { number: item.contract.number, client: item.client ? L(item.client) : '' }),
              }))}
            />
          </Field>
          {current ? <p className="-mt-2 text-[13px] text-ink-2">{L(current.contract, 'title')}</p> : null}
          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
            <Field label={tr(m.month)} required hint={tr(t.monthHint)}>
              <Select
                value={month}
                onChange={(next) => {
                  setMonth(next);
                  setError(null);
                }}
                name="month"
                options={(current?.months ?? []).map((key) => ({ value: key, label: formatMonth(key, 'long') }))}
              />
            </Field>
            <Field label={tr(m.invoiceDate)} required hint={tr(t.dateHint)} error={dateError}>
              <DateInput value={date} onChange={setDate} max={today} name="date" />
            </Field>
          </div>
          {current && totals ? (
            <div className="rounded-lg border border-line bg-canvas px-4 py-1">
              <AmountRows
                rows={[
                  { label: tr(t.monthlyRate, { month: formatMonth(month, 'long') }), value: <Money value={totals.subtotal} /> },
                  totals.ratePct > 0
                    ? { label: tr(common.vatPct, { rate: totals.ratePct }), value: <Money value={totals.vat} /> }
                    : { label: tr(common.vat), value: <Money value={0} />, note: tr(t.vatOff) },
                  { label: tr(totals.ratePct > 0 ? common.totalInclVat : common.total), value: <Money value={totals.total} />, strong: true },
                  {
                    label: tr(t.dueDate),
                    value: date && current.client ? <DateText value={dueDateFor(date, current.client.paymentTermsDays)} variant="medium" /> : '—',
                    note: current.client ? tr(t.dueNote, { terms: termsLabel(current.client.paymentTermsDays) }) : undefined,
                  },
                ]}
              />
            </div>
          ) : null}
        </form>
      )}
    </Modal>
  );
}
