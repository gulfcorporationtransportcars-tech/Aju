/**
 * Issue the VAT tax invoice for the delivered, not yet invoiced challans of a sales order. The lines and
 * totals shown are `previewOrderInvoice` — exactly what the store will issue at the VAT in force.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { ReceiptText } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import { Alert, Button, Checkbox, Field, Input, Modal, SegmentedControl, Select, useToast } from '@/core/ui';
import {
  createInvoiceFromOrder,
  dueDateFrom,
  errorMessage,
  paymentMethodLabels,
  previewOrderInvoice,
  unitLabels,
  useConstruction,
  type PaymentMethod,
  type SalesInvoice,
  type SalesOrder,
} from '@/sectors/construction/data';
import { qtyText } from '../lib';
import { m } from '../messages';
import { TotalsBlock } from './LineEditor';

const METHODS: readonly PaymentMethod[] = ['cash', 'card', 'bank_transfer', 'cheque'];

export interface InvoiceDialogProps {
  open: boolean;
  onClose: () => void;
  order: SalesOrder;
  /** Pre-select these challans (from a challan's own page); default is every delivery awaiting invoice. */
  initialChallanIds?: readonly string[];
  onCreated?: (invoice: SalesInvoice) => void;
}

export function InvoiceDialog({ open, onClose, order, initialChallanIds, onCreated }: InvoiceDialogProps) {
  const { tr, L, date, amount } = useI18n();
  const toast = useToast();
  const formId = useId();
  const vat = useVat();
  const data = useConstruction();
  const everything = useMemo(() => previewOrderInvoice(data, order.id, vat), [data, order.id, vat]);
  const openChallans = everything?.challans ?? [];
  const creditAllowed = everything?.creditAllowed ?? false;
  const customer = everything?.customer;

  const [selected, setSelected] = useState<readonly string[]>([]);
  const [paymentType, setPaymentType] = useState<'cash' | 'credit'>('cash');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const ids = openChallans.map((challan) => challan.id);
    const wanted = initialChallanIds?.filter((id) => ids.includes(id)) ?? [];
    setSelected(wanted.length > 0 ? wanted : ids);
    setPaymentType(creditAllowed ? 'credit' : 'cash');
    setMethod('cash');
    setReference('');
    setError(null);
    // Prefill once per opening.
  }, [open, order.id]);

  const preview = useMemo(() => previewOrderInvoice(data, order.id, vat, selected), [data, order.id, vat, selected]);
  const valid = Boolean(preview) && !preview!.nothingToInvoice;

  const toggle = (id: string, on: boolean) => setSelected((current) => (on ? [...current, id] : current.filter((value) => value !== id)));

  const submit = () => {
    if (!valid) return;
    const result = createInvoiceFromOrder(order.id, {
      paymentType,
      challanIds: selected,
      ...(paymentType === 'cash' ? { paymentMethod: method, ...(reference.trim() ? { reference: reference.trim() } : {}) } : {}),
    });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.invoiceCreated, { number: result.value.number }));
    onClose();
    onCreated?.(result.value);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.invoiceFor, { number: order.number })}
      description={customer ? L(customer) : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" icon={ReceiptText} disabled={!valid} data-testid="invoice-submit">
            {tr(m.createInvoice)}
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
        <p className="text-sm text-ink-2">{tr(m.invoiceIntro)}</p>
        {error ? <Alert tone="bad">{error}</Alert> : null}

        {openChallans.length === 0 ? (
          <Alert tone="warn">{tr(errorMessage('nothing_to_invoice'))}</Alert>
        ) : (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium text-ink">{tr(m.challansToInvoice)}</legend>
            {openChallans.map((challan) => (
              <Checkbox
                key={challan.id}
                checked={selected.includes(challan.id)}
                onChange={(on) => toggle(challan.id, on)}
                label={
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="num font-medium">{challan.number}</span>
                    <span className="tabular text-ink-2">{date(challan.date)}</span>
                    <span className="text-ink-2">{tr(m.lineCount, { n: challan.lines.length })}</span>
                  </span>
                }
              />
            ))}
            {selected.length === 0 ? <p className="text-[13px] text-ink-2">{tr(m.chooseChallan)}</p> : null}
          </fieldset>
        )}

        {preview && preview.lines.length > 0 ? (
          <>
            <div className="scrollbar-thin overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[30rem] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-xs font-semibold text-ink-2">
                    <th scope="col" className="border-b border-line bg-canvas px-3 py-2 text-start">
                      {tr(m.item)}
                    </th>
                    <th scope="col" className="border-b border-line bg-canvas px-3 py-2 ltr:text-end rtl:text-start">
                      {tr(common.quantity)}
                    </th>
                    <th scope="col" className="border-b border-line bg-canvas px-3 py-2 ltr:text-end rtl:text-start">
                      {tr(m.priceOmr)}
                    </th>
                    <th scope="col" className="border-b border-line bg-canvas px-3 py-2 ltr:text-end rtl:text-start">
                      {tr(common.amountOmr)}
                    </th>
                  </tr>
                </thead>
                <tbody className="[&>tr:last-child>td]:border-b-0">
                  {preview.lines.map((line) => (
                    <tr key={line.orderLineId ?? line.skuId}>
                      <td className="border-b border-line px-3 py-2">
                        <p className="text-ink">{L(line)}</p>
                        <p className="text-[13px] text-ink-2">
                          <span className="num">{line.skuCode}</span>
                        </p>
                      </td>
                      <td className="border-b border-line px-3 py-2 ltr:text-end rtl:text-start">
                        <span className="num">{qtyText(line.qty)}</span> <span className="text-ink-2">{tr(unitLabels[line.unit])}</span>
                      </td>
                      <td className="border-b border-line px-3 py-2 ltr:text-end rtl:text-start">
                        <span className="num">{amount(line.unitPrice)}</span>
                      </td>
                      <td className="border-b border-line px-3 py-2 font-medium ltr:text-end rtl:text-start">
                        <span className="num">{amount(line.amount)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TotalsBlock totals={preview.totals} className="sm:ms-auto sm:w-80" />
          </>
        ) : null}

        {creditAllowed ? (
          <Field label={tr(m.paymentType)} hint={paymentType === 'credit' && customer ? tr(m.dueOn, { date: date(dueDateFrom(todayISO(), customer.paymentTermsDays)) }) : tr(m.paidOnIssue)}>
            <SegmentedControl
              label={tr(m.paymentType)}
              value={paymentType}
              onChange={setPaymentType}
              options={[
                { value: 'credit', label: tr(m.creditInvoice), testId: 'invoice-type-credit' },
                { value: 'cash', label: tr(m.cashInvoice), testId: 'invoice-type-cash' },
              ]}
            />
          </Field>
        ) : (
          <Alert tone="info">{tr(errorMessage('credit_not_allowed'))}</Alert>
        )}
        {paymentType === 'cash' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(common.paymentMethod)}>
              <Select
                value={method}
                onChange={(value) => setMethod(value as PaymentMethod)}
                options={METHODS.map((value) => ({ value, label: tr(paymentMethodLabels[value]) }))}
              />
            </Field>
            <Field label={tr(m.paymentReference)}>
              <Input ltr value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} />
            </Field>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
