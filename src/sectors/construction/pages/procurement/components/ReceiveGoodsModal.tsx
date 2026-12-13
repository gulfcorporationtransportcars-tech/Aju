/**
 * Receive goods against an approved purchase order: quantities per line (never more than outstanding), the
 * supplier's invoice number and the receipt date. While typing, `previewGoodsReceipt` shows what the receipt
 * will do — value with input VAT, stock and moving-average cost before and after — and once `receiveGoods`
 * has posted it, the confirmation states what was recorded: the GRN, the old and new average cost per SKU and
 * the supplier bill that was raised.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { CircleCheck, PackageCheck, PackageX, Printer } from 'lucide-react';
import { formatNumber, todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { PrintPreview } from '@/core/print';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import {
  Alert,
  Button,
  Combobox,
  DateInput,
  EmptyState,
  Field,
  Input,
  KeyValue,
  LinkButton,
  Modal,
  Money,
  NumberInput,
  Textarea,
  useToast,
} from '@/core/ui';
import { errorMessage, receiveGoods, unitLabels, useConstruction, vocab, type Grn, type GrnLineInput } from '@/sectors/construction/data';
import { previewGoodsReceipt } from '@/sectors/construction/data/receiving';
import { usePermissions } from '../hooks';
import { indexById, isReceivable, lineOutstanding } from '../lib';
import { m } from '../messages';
import { Change, CostChange, Qty } from './bits';
import { GrnDocument } from './documents';

const t = defineMessages({
  title: { en: 'Receive goods', ar: 'استلام بضاعة' },
  intro: {
    en: 'Count what arrived and enter it against the order. Stock goes up, the average cost is updated and the supplier bill is raised.',
    ar: 'عُدّ ما وصل وأدخله على أمر الشراء. يرتفع المخزون ويُحدَّث متوسط التكلفة وتُسجَّل فاتورة المورّد.',
  },
  order: { en: 'Purchase order', ar: 'أمر الشراء' },
  orderPlaceholder: { en: 'Choose an approved order', ar: 'اختر أمراً معتمداً' },
  noOrdersTitle: { en: 'No order is waiting for goods', ar: 'لا يوجد أمر بانتظار البضاعة' },
  noOrdersBody: {
    en: 'Goods can be received once a purchase order has been approved by the manager.',
    ar: 'يمكن استلام البضاعة بعد أن يعتمد المدير أمر الشراء.',
  },
  notReceivable: {
    en: 'This order cannot receive goods in its current status.',
    ar: 'لا يمكن استلام بضاعة على هذا الأمر في حالته الحالية.',
  },
  invoiceHint: { en: 'As printed on the supplier’s tax invoice or delivery note', ar: 'كما هو مطبوع على فاتورة المورّد أو إشعار التسليم' },
  dateBeforeOrder: { en: 'The receipt cannot be dated before the order ({date}).', ar: 'لا يمكن أن يسبق تاريخ الاستلام تاريخ الأمر ({date}).' },
  quantities: { en: 'Quantities received', ar: 'الكميات المستلمة' },
  receiveAll: { en: 'Fill all outstanding', ar: 'تعبئة كل المتبقي' },
  clearAll: { en: 'Clear quantities', ar: 'مسح الكميات' },
  ordered: { en: 'Ordered', ar: 'المطلوب' },
  receivedSoFar: { en: 'Received so far', ar: 'المستلَم سابقاً' },
  outstanding: { en: 'Outstanding', ar: 'المتبقي' },
  receiveNow: { en: 'Receive now', ar: 'يُستلم الآن' },
  receiveNowFor: { en: 'Quantity received now, {item}', ar: 'الكمية المستلمة الآن: {item}' },
  fullyReceived: { en: 'Fully received', ar: 'مستلَم بالكامل' },
  value: { en: 'Value', ar: 'القيمة' },
  stock: { en: 'Stock', ar: 'المخزون' },
  avgCost: { en: 'Average cost', ar: 'متوسط التكلفة' },
  costUp: { en: 'higher', ar: 'ارتفع' },
  costDown: { en: 'lower', ar: 'انخفض' },
  costSame: { en: 'unchanged', ar: 'لم يتغير' },
  receiptTotals: { en: 'This receipt', ar: 'هذا الاستلام' },
  matchInvoice: { en: 'The total should match the supplier’s invoice.', ar: 'ينبغي أن يطابق الإجمالي فاتورة المورّد.' },
  billDue: { en: 'Bill due', ar: 'استحقاق الفاتورة' },
  completes: { en: 'This receipt completes the order.', ar: 'بهذا الاستلام يكتمل أمر الشراء.' },
  staysOpen: { en: 'The order stays open for the remaining quantities.', ar: 'يبقى الأمر مفتوحاً للكميات المتبقية.' },
  needQty: { en: 'Enter the quantity received for at least one line.', ar: 'أدخل الكمية المستلمة لبند واحد على الأقل.' },
  needInvoice: { en: 'Enter the supplier’s invoice number.', ar: 'أدخل رقم فاتورة المورّد.' },
  confirm: { en: 'Receive into stock', ar: 'استلام وإدخال المخزون' },
  doneTitle: { en: 'Goods received', ar: 'تم استلام البضاعة' },
  doneLead: {
    en: '{grn} is recorded against {po}. Stock and average cost are updated, and bill {bill} of {total} is due on {due}.',
    ar: 'سُجّل {grn} على أمر الشراء {po}. تم تحديث المخزون ومتوسط التكلفة، وتُستحق الفاتورة {bill} بمبلغ {total} في {due}.',
  },
  received: { en: 'Received', ar: 'المستلَم' },
  stockChange: { en: 'Stock before and after', ar: 'المخزون قبل الاستلام وبعده' },
  avgChange: { en: 'Average cost before and after', ar: 'متوسط التكلفة قبل الاستلام وبعده' },
  openBill: { en: 'Open the bill', ar: 'فتح الفاتورة' },
  receiveAnother: { en: 'Receive another delivery', ar: 'استلام توريد آخر' },
});

export interface ReceiveGoodsModalProps {
  open: boolean;
  onClose: () => void;
  /** Receive against this order; without it the user picks one of the orders awaiting goods. */
  orderId?: string | null;
}

export function ReceiveGoodsModal({ open, onClose, orderId: presetOrderId }: ReceiveGoodsModalProps) {
  const { tr, L, date, money } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const vat = useVat();
  const data = useConstruction();
  const { canPay } = usePermissions();
  const formId = useId();
  const today = todayISO();

  const [orderId, setOrderId] = useState<string | null>(null);
  const [qtys, setQtys] = useState<Record<string, number | null>>({});
  const [invoiceNo, setInvoiceNo] = useState('');
  const [receiptDate, setReceiptDate] = useState<ISODate | ''>(today);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Grn | null>(null);
  const [printing, setPrinting] = useState(false);

  const suppliers = useMemo(() => indexById(data.suppliers), [data.suppliers]);
  const order = orderId ? data.purchaseOrders.find((o) => o.id === orderId) : undefined;
  const supplier = order ? suppliers.get(order.supplierId) : undefined;

  /** Every line of an order at its outstanding quantity — the usual case of a complete delivery. */
  const outstandingOf = (id: string | null): Record<string, number | null> => {
    const target = id ? useConstruction.getState().purchaseOrders.find((o) => o.id === id) : undefined;
    return Object.fromEntries((target?.lines ?? []).map((line) => [line.id, lineOutstanding(line) || null]));
  };

  const start = (id: string | null) => {
    setOrderId(id);
    setQtys(outstandingOf(id));
    setInvoiceNo('');
    setReceiptDate(todayISO());
    setNotes('');
    setError(null);
    setDone(null);
    setPrinting(false);
  };

  useEffect(() => {
    if (open) start(presetOrderId ?? null);
    // Reset only when the dialog opens (for a given order), never while typing.
  }, [open, presetOrderId]);

  const orderOptions = useMemo(
    () =>
      data.purchaseOrders
        .filter(isReceivable)
        .sort((a, b) => a.expectedDate.localeCompare(b.expectedDate))
        .map((o) => ({ value: o.id, label: o.number, hint: L(suppliers.get(o.supplierId)) })),
    [data.purchaseOrders, suppliers, L],
  );

  const inputs: GrnLineInput[] = useMemo(
    () => (order ? order.lines.flatMap((line) => ((qtys[line.id] ?? 0) > 0 ? [{ lineId: line.id, qty: qtys[line.id]! }] : [])) : []),
    [order, qtys],
  );
  const preview = useMemo(
    () => previewGoodsReceipt(data, orderId ?? '', inputs, vat, receiptDate || today),
    [data, orderId, inputs, vat, receiptDate, today],
  );
  const previewOf = useMemo(() => new Map(preview.lines.map((row) => [row.input.lineId, row])), [preview]);

  const dateError =
    receiptDate === ''
      ? tr(common.required)
      : receiptDate > today
        ? tr(errorMessage('future_date'))
        : order && receiptDate < order.date
          ? tr(t.dateBeforeOrder, { date: date(order.date) })
          : null;
  const invoiceMissing = invoiceNo.trim() === '';
  const blocker = !order
    ? null
    : !preview.receivable
      ? tr(t.notReceivable)
      : inputs.length === 0
        ? tr(t.needQty)
        : preview.lineError
          ? tr(errorMessage(preview.lineError))
          : invoiceMissing
            ? tr(t.needInvoice)
            : dateError;
  const valid = Boolean(order) && !blocker;

  const submit = () => {
    if (!valid || !order || receiptDate === '') return;
    const result = receiveGoods(order.id, inputs, { supplierInvoiceNo: invoiceNo, date: receiptDate, notes });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    setError(null);
    setDone(result.value);
    toast.success(tr(m.goodsReceived, { number: result.value.number }));
  };

  const doneBill = done ? data.supplierBills.find((bill) => bill.id === done.billId) : undefined;
  const doneOrder = done ? data.purchaseOrders.find((o) => o.id === done.purchaseOrderId) : undefined;
  const skus = useMemo(() => indexById(data.skus), [data.skus]);
  const costLabels = { up: tr(t.costUp), down: tr(t.costDown), same: tr(t.costSame) };

  const footer = done ? (
    <>
      {orderOptions.length > 0 ? <Button onClick={() => start(null)}>{tr(t.receiveAnother)}</Button> : null}
      {canPay && doneBill ? (
        <LinkButton to={path(`payables?bill=${doneBill.id}`)} variant="outline">
          {tr(t.openBill)}
        </LinkButton>
      ) : null}
      <Button icon={Printer} onClick={() => setPrinting(true)} data-testid="grn-print">
        {tr(m.printGrn)}
      </Button>
      <Button variant="primary" onClick={onClose} data-testid="grn-done">
        {tr(common.done)}
      </Button>
    </>
  ) : (
    <>
      <Button onClick={onClose}>{tr(common.cancel)}</Button>
      <Button type="submit" form={formId} variant="primary" icon={PackageCheck} disabled={!valid} data-testid="grn-submit">
        {tr(t.confirm)}
      </Button>
    </>
  );

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="xl"
        title={done ? tr(t.doneTitle) : tr(t.title)}
        description={done ? undefined : tr(t.intro)}
        footer={orderOptions.length === 0 && !order && !done ? <Button onClick={onClose}>{tr(common.close)}</Button> : footer}
      >
        {done ? (
          <div className="flex flex-col gap-4" data-testid="grn-confirmation">
            <Alert tone="good" icon={CircleCheck} title={<span className="num">{done.number}</span>}>
              {tr(t.doneLead, {
                grn: done.number,
                po: doneOrder?.number ?? '',
                bill: doneBill?.number ?? '',
                total: money(done.total),
                due: doneBill ? date(doneBill.dueDate) : '',
              })}
            </Alert>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b border-line bg-sunken text-[13px] text-ink-2">
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {tr(m.item)}
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium ltr:text-end rtl:text-start">
                      {tr(t.received)}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {tr(t.stockChange)}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {tr(t.avgChange)}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {done.lines.map((line) => {
                    const baseUnit = skus.get(line.skuId)?.baseUnit;
                    return (
                      <tr key={line.orderLineId}>
                        <td className="px-3 py-2">
                          <p className="font-medium text-ink">{L(line)}</p>
                          <p className="text-[13px] text-ink-2">
                            <span className="num">{line.skuCode}</span>
                          </p>
                        </td>
                        <td className="px-3 py-2 ltr:text-end rtl:text-start">
                          <Qty value={line.qty} unit={line.unit} />
                        </td>
                        <td className="px-3 py-2">
                          <Change before={<Qty value={line.stockBefore} />} after={<Qty value={line.stockAfter} unit={baseUnit} />} />
                        </td>
                        <td className="px-3 py-2">
                          <CostChange before={line.avgCostBefore} after={line.avgCostAfter} labels={costLabels} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="rounded-lg border border-line bg-sunken px-4 py-1 sm:max-w-sm sm:self-end">
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(common.subtotal), value: <Money value={done.net} /> },
                  { label: tr(m.inputVatPlain), value: <Money value={done.vat} /> },
                  { label: tr(m.totalInclVat), value: <Money value={done.total} strong /> },
                ]}
              />
            </div>
          </div>
        ) : orderOptions.length === 0 && !order ? (
          <EmptyState icon={PackageX} title={tr(t.noOrdersTitle)} description={tr(t.noOrdersBody)} />
        ) : (
          <form
            id={formId}
            className="flex flex-col gap-5"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            {error ? <Alert tone="bad">{error}</Alert> : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_11rem]">
              <Field label={tr(t.order)} required hint={supplier ? L(supplier) : undefined}>
                <Combobox options={orderOptions} value={orderId} onChange={(id) => start(id)} placeholder={tr(t.orderPlaceholder)} />
              </Field>
              <Field label={tr(vocab.supplierInvoiceNo)} required hint={tr(t.invoiceHint)}>
                <Input ltr value={invoiceNo} onChange={(event) => setInvoiceNo(event.target.value)} maxLength={40} name="supplierInvoiceNo" disabled={!order} />
              </Field>
              <Field label={tr(m.receiptDate)} required error={dateError ?? undefined}>
                <DateInput value={receiptDate} onChange={setReceiptDate} min={order?.date} max={today} name="receiptDate" disabled={!order} />
              </Field>
            </div>

            {order ? (
              <>
                <section aria-labelledby={`${formId}-lines`} className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 id={`${formId}-lines`} className="text-sm font-semibold text-ink">
                      {tr(t.quantities)}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => setQtys(outstandingOf(order.id))} data-testid="grn-fill-all">
                        {tr(t.receiveAll)}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setQtys({})} data-testid="grn-clear">
                        {tr(t.clearAll)}
                      </Button>
                    </div>
                  </div>

                  <ul className="flex flex-col gap-2">
                    {order.lines.map((line, index) => {
                      const outstanding = lineOutstanding(line);
                      const row = previewOf.get(line.id);
                      const baseUnit = skus.get(line.skuId)?.baseUnit;
                      const unit = tr(unitLabels[line.unit]);
                      if (outstanding <= 0) {
                        // Nothing left to receive on this line: one quiet row, so the open lines stand out.
                        return (
                          <li
                            key={line.id}
                            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-line bg-sunken px-3 py-2 text-[13px]"
                            data-testid={`grn-line-${index}`}
                          >
                            <span className="min-w-0 text-ink-2">
                              {L(line)} <span className="num ms-1">{line.skuCode}</span>
                            </span>
                            <span className="flex items-center gap-1.5 text-good">
                              <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
                              {tr(t.fullyReceived)} <Qty value={line.qty} unit={line.unit} className="text-ink-2" />
                            </span>
                          </li>
                        );
                      }
                      return (
                        <li key={line.id} className="rounded-lg border border-line bg-surface p-3" data-testid={`grn-line-${index}`}>
                          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem] sm:items-start">
                            <div className="min-w-0">
                              <p className="font-medium text-ink">{L(line)}</p>
                              <p className="text-[13px] text-ink-2">
                                <span className="num">{line.skuCode}</span>
                              </p>
                              <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
                                <div className="flex gap-1.5">
                                  <dt className="text-ink-2">{tr(t.ordered)}</dt>
                                  <dd>
                                    <Qty value={line.qty} unit={line.unit} />
                                  </dd>
                                </div>
                                <div className="flex gap-1.5">
                                  <dt className="text-ink-2">{tr(t.receivedSoFar)}</dt>
                                  <dd className="num">{formatNumber(line.receivedQty, { maxDecimals: 4 })}</dd>
                                </div>
                                <div className="flex gap-1.5">
                                  <dt className="text-ink-2">{tr(t.outstanding)}</dt>
                                  <dd className="num font-medium">{formatNumber(outstanding, { maxDecimals: 4 })}</dd>
                                </div>
                              </dl>
                            </div>
                            <div>
                              <span className="mb-1 block text-xs text-ink-2">{tr(t.receiveNow)}</span>
                              <NumberInput
                                value={qtys[line.id] ?? null}
                                onChange={(value) => setQtys((current) => ({ ...current, [line.id]: value }))}
                                min={0}
                                decimals={4}
                                suffix={unit}
                                aria-label={tr(t.receiveNowFor, { item: L(line) })}
                                invalid={Boolean(row?.error)}
                              />
                            </div>
                          </div>
                          {row?.error ? (
                            <p className="mt-2 text-[13px] font-medium text-bad" role="alert">
                              {tr(errorMessage(row.error))}
                            </p>
                          ) : null}
                          {row?.line ? (
                            <dl className="mt-3 grid gap-x-6 gap-y-2 rounded-md bg-sunken px-3 py-2 text-[13px] sm:grid-cols-[auto_1fr_1fr]">
                              <div>
                                <dt className="text-ink-2">{tr(t.value)}</dt>
                                <dd>
                                  <Money value={row.line.amount} />
                                </dd>
                              </div>
                              <div>
                                <dt className="text-ink-2">{tr(t.stock)}</dt>
                                <dd>
                                  <Change before={<Qty value={row.line.stockBefore} />} after={<Qty value={row.line.stockAfter} unit={baseUnit} />} />
                                </dd>
                              </div>
                              <div>
                                <dt className="text-ink-2">
                                  {tr(t.avgCost)}
                                  {baseUnit ? <span className="ms-1">({tr(m.perUnit, { unit: tr(unitLabels[baseUnit]) })})</span> : null}
                                </dt>
                                <dd>
                                  <CostChange before={row.line.avgCostBefore} after={row.line.avgCostAfter} labels={costLabels} />
                                </dd>
                              </div>
                            </dl>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </section>

                <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_20rem]">
                  <Field label={tr(common.notes)}>
                    <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} maxLength={300} dir="auto" name="notes" />
                  </Field>
                  <div className="rounded-lg border border-line bg-sunken px-4 py-2">
                    <p className="pt-1 text-[13px] font-medium text-ink">{tr(t.receiptTotals)}</p>
                    <KeyValue
                      columns={1}
                      dense
                      items={[
                        { label: tr(common.subtotal), value: <Money value={preview.net} /> },
                        {
                          label: supplier?.vatRegistered
                            ? tr(m.inputVat, { rate: formatNumber(vat.vatEnabled ? vat.ratePct : 0, { maxDecimals: 2 }) })
                            : tr(m.inputVatPlain),
                          value: <Money value={preview.vat} />,
                        },
                        { label: tr(m.totalInclVat), value: <Money value={preview.total} strong /> },
                        ...(preview.billDueDate && !dateError ? [{ label: tr(t.billDue), value: <span className="tabular">{date(preview.billDueDate)}</span> }] : []),
                      ]}
                    />
                    <p className="border-t border-line py-2 text-[13px] text-ink-2" data-testid="grn-form-note">
                      {blocker ?? (preview.completesOrder ? tr(t.completes) : tr(t.staysOpen))}
                      {!blocker ? ` ${tr(t.matchInvoice)}` : ''}
                    </p>
                  </div>
                </div>
              </>
            ) : null}
          </form>
        )}
      </Modal>

      {done ? (
        <PrintPreview open={printing} onClose={() => setPrinting(false)} title={`${tr(vocab.grn)} ${done.number}`} fileName={done.number}>
          <GrnDocument grn={done} supplier={suppliers.get(done.supplierId)} order={doneOrder} bill={doneBill} />
        </PrintPreview>
      ) : null}
    </>
  );
}
