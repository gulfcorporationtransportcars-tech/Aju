/**
 * VAT tax invoice — `sales/invoices/:id`. Lines, totals, payment type, payments and balance; record a
 * payment (credit invoices, never more than the balance); void (manager only); print the bilingual
 * "Tax Invoice — فاتورة ضريبية" (and the 80 mm receipt of a counter sale).
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ban, HandCoins, Printer } from 'lucide-react';
import { findUser, useHasRole } from '@/core/auth';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { PrintPreview } from '@/core/print';
import {
  Alert,
  Button,
  DataTable,
  EmptyState,
  ExpiryBadge,
  Field,
  KeyValue,
  Modal,
  Money,
  PageHeader,
  Panel,
  SegmentedControl,
  Textarea,
  useToast,
  type Column,
} from '@/core/ui';
import {
  CAN,
  errorMessage,
  invoiceBalance,
  paymentMethodLabels,
  reasonText,
  useConstruction,
  vocab,
  voidInvoice,
  type Payment,
} from '@/sectors/construction/data';
import { InvoiceBadge, InvoiceKindBadge } from './components/badges';
import { DocumentNotFound } from './components/DocumentNotFound';
import { CounterReceipt, InvoiceDocument } from './components/documents';
import { TotalsBlock } from './components/LineEditor';
import { LinesTable } from './components/LinesTable';
import { PaymentDialog } from './components/PaymentDialog';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Tax invoice {number}', ar: 'الفاتورة الضريبية {number}' },
  voidAction: { en: 'Void invoice', ar: 'إلغاء الفاتورة' },
  voidTitle: { en: 'Void tax invoice {number}', ar: 'إلغاء الفاتورة الضريبية {number}' },
  voidCounter: {
    en: 'The goods go back into stock at the cost they left at, and the sale is reversed in the ledger.',
    ar: 'تعود البضاعة إلى المخزون بالتكلفة التي خرجت بها، ويُعكس قيد البيع في الدفاتر.',
  },
  voidOrder: {
    en: 'The goods stay delivered: the delivery challans of this invoice become invoiceable again, and the sale is reversed in the ledger.',
    ar: 'تبقى البضاعة مسلَّمة: تعود إشعارات التسليم لهذه الفاتورة قابلة للفوترة من جديد، ويُعكس قيد البيع في الدفاتر.',
  },
  voidRefund: { en: '{amount} must be handed back to the customer.', ar: 'يجب ردّ مبلغ {amount} إلى العميل.' },
  voidReason: { en: 'Reason for voiding', ar: 'سبب الإلغاء' },
  voided: { en: 'Tax invoice {number} voided', ar: 'تم إلغاء الفاتورة الضريبية {number}' },
  voidedTitle: { en: 'This invoice was voided', ar: 'هذه الفاتورة ملغاة' },
  voidedBy: { en: 'Voided on {date} by {name}.', ar: 'أُلغيت بتاريخ {date} بواسطة {name}.' },
  settlement: { en: 'Settlement', ar: 'السداد' },
  tendered: { en: 'Cash received', ar: 'المبلغ المستلم نقداً' },
  change: { en: 'Change given', ar: 'الباقي المردود' },
  payments: { en: 'Payments', ar: 'الدفعات' },
  noPayments: { en: 'No payment received yet', ar: 'لم تُستلم أي دفعة بعد' },
  noPaymentsBody: { en: 'Record each receipt as it comes in; the balance follows.', ar: 'سجّل كل دفعة عند استلامها ليتحدّث الرصيد.' },
  refundedNote: { en: 'These receipts were refunded when the invoice was voided.', ar: 'رُدّت هذه المبالغ عند إلغاء الفاتورة.' },
  recordedBy: { en: 'Recorded by', ar: 'سجّلها' },
  references: { en: 'References', ar: 'المراجع' },
  issuedBy: { en: 'Issued by', ar: 'أصدرها' },
  issuedAt: { en: 'Issued', ar: 'وقت الإصدار' },
  buyer: { en: 'Buyer', ar: 'المشتري' },
  costOfGoods: { en: 'Cost of goods sold', ar: 'تكلفة البضاعة المباعة' },
  printA4: { en: 'Print invoice', ar: 'طباعة الفاتورة' },
});

export default function InvoicePage() {
  const { id } = useParams();
  const { tr, L, date, dateTime, money, lang } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const data = useConstruction();
  const canSell = useHasRole(CAN.sell);
  const canVoid = useHasRole(CAN.manageSales);
  const invoice = data.invoices.find((i) => i.id === id);
  useDocumentTitle(invoice ? tr(t.title, { number: invoice.number }) : tr(vocab.taxInvoice));

  const [payOpen, setPayOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);
  const [print, setPrint] = useState<'a4' | 'receipt80' | null>(null);

  if (!invoice) return <DocumentNotFound title={tr(vocab.taxInvoice)} backTo="sales?tab=invoices" />;

  const customer = data.customers.find((c) => c.id === invoice.customerId);
  const order = invoice.salesOrderId ? data.salesOrders.find((o) => o.id === invoice.salesOrderId) : undefined;
  const challans = data.challans.filter((challan) => invoice.challanIds.includes(challan.id));
  const balance = invoiceBalance(invoice);
  const isVoid = invoice.status === 'void';
  // The store refuses to void a credit invoice the customer has already paid against (`has_payments`), so the button is not offered.
  const receivedOnCredit = invoice.paymentType === 'credit' && invoice.payments.length > 0;
  const counter = invoice.kind === 'counter';
  const nameOf = (employeeId: string | undefined) => {
    const user = findUser(employeeId);
    return user ? (lang === 'ar' ? user.name_ar : user.name_en) : (employeeId ?? '—');
  };
  const buyer = customer?.walkIn && invoice.buyerName ? invoice.buyerName : L(customer);

  const confirmVoid = () => {
    const result = voidInvoice(invoice.id, reason);
    if (!result.ok) {
      setVoidError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(t.voided, { number: invoice.number }));
    setVoidOpen(false);
  };

  const paymentColumns: Column<Payment>[] = [
    { key: 'date', header: tr(common.date), cell: (payment) => <span className="tabular whitespace-nowrap">{date(payment.date)}</span> },
    { key: 'method', header: tr(common.paymentMethod), cell: (payment) => tr(paymentMethodLabels[payment.method]) },
    {
      key: 'reference',
      header: tr(common.reference),
      cell: (payment) => (payment.reference ? <span className="num">{payment.reference}</span> : <span className="text-ink-3">—</span>),
      hideBelow: 'sm',
    },
    { key: 'by', header: tr(t.recordedBy), cell: (payment) => nameOf(payment.recordedBy), hideBelow: 'md' },
    {
      key: 'amount',
      header: tr(common.amountOmr),
      align: 'end',
      cell: (payment) => <Money value={payment.amount} plain strong />,
      footer: <Money value={invoice.payments.reduce((sum, payment) => sum + payment.amount, 0)} plain />,
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(t.title, { number: invoice.number })}
        back={{ to: path('sales?tab=invoices'), label: tr(m.backToSales) }}
        meta={
          <>
            <InvoiceBadge invoice={invoice} />
            <InvoiceKindBadge kind={invoice.kind} />
            <span dir="auto">{buyer}</span>
            <span className="tabular">{date(invoice.date)}</span>
          </>
        }
        actions={
          <>
            {canVoid && !isVoid && !receivedOnCredit ? (
              <Button variant="danger" icon={Ban} onClick={() => { setReason(''); setVoidError(null); setVoidOpen(true); }} data-testid="void-invoice">
                {tr(t.voidAction)}
              </Button>
            ) : null}
            <Button variant={canSell && balance > 0 ? 'secondary' : 'primary'} icon={Printer} onClick={() => setPrint('a4')} data-testid="print-invoice">
              {tr(t.printA4)}
            </Button>
            {canSell && balance > 0 ? (
              <Button variant="primary" icon={HandCoins} onClick={() => setPayOpen(true)} data-testid="record-payment">
                {tr(m.recordPayment)}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        {isVoid ? (
          <Alert tone="bad" title={tr(t.voidedTitle)}>
            <p>{tr(t.voidedBy, { date: date(invoice.voidedAt), name: nameOf(invoice.voidedBy) })}</p>
            {invoice.voidReason ? (
              <p>
                <bdi>{reasonText(invoice, 'voidReason', lang)}</bdi>
              </p>
            ) : null}
            {invoice.refundedAmount ? (
              <p className="mt-1 font-medium text-ink">
                {tr(vocab.refunded)} <Money value={invoice.refundedAmount} strong />
              </p>
            ) : null}
          </Alert>
        ) : null}

        <div className="grid items-start gap-4 xl:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
            <Panel title={tr(m.lines)} padding="none">
              <LinesTable caption={tr(m.lines)} lines={invoice.lines} />
              <div className="border-t border-line p-4">
                <TotalsBlock totals={invoice.totals} className="sm:ms-auto sm:w-80" />
              </div>
            </Panel>

            <Panel
              title={tr(t.payments)}
              subtitle={isVoid && invoice.payments.length > 0 ? tr(t.refundedNote) : undefined}
              padding="none"
            >
              <DataTable
                bare
                caption={tr(t.payments)}
                columns={paymentColumns}
                rows={invoice.payments}
                rowKey={(payment) => payment.id}
                pageSize={0}
                empty={
                  <EmptyState
                    icon={HandCoins}
                    title={tr(t.noPayments)}
                    description={canSell && balance > 0 ? tr(t.noPaymentsBody) : undefined}
                    action={
                      canSell && balance > 0 ? (
                        <Button variant="primary" icon={HandCoins} onClick={() => setPayOpen(true)}>
                          {tr(m.recordPayment)}
                        </Button>
                      ) : undefined
                    }
                  />
                }
              />
            </Panel>
          </div>

          <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
            <Panel title={tr(t.settlement)}>
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(m.paymentType), value: tr(invoice.paymentType === 'credit' ? m.creditInvoice : m.cashInvoice) },
                  ...(invoice.paymentType === 'credit'
                    ? [
                        {
                          label: tr(common.dueDate),
                          value: (
                            <span className="inline-flex flex-wrap items-center justify-end gap-2">
                              <span className="tabular">{date(invoice.dueDate)}</span>
                              {balance > 0 && !isVoid ? <ExpiryBadge kind="due" date={invoice.dueDate} size="sm" /> : null}
                            </span>
                          ),
                        },
                      ]
                    : []),
                  { label: tr(common.totalInclVat), value: <Money value={invoice.totals.total} strong /> },
                  ...(invoice.tendered !== undefined ? [{ label: tr(t.tendered), value: <Money value={invoice.tendered} /> }] : []),
                  ...(invoice.change !== undefined ? [{ label: tr(t.change), value: <Money value={invoice.change} /> }] : []),
                  { label: tr(common.paid), value: <Money value={invoice.paidAmount} /> },
                  ...(isVoid
                    ? [{ label: tr(vocab.refunded), value: <Money value={invoice.refundedAmount ?? 0} strong /> }]
                    : [{ label: tr(common.balanceDue), value: <Money value={balance} strong className={balance > 0 ? 'text-base' : undefined} /> }]),
                ]}
              />
            </Panel>

            <Panel title={tr(t.references)}>
              <KeyValue
                columns={1}
                dense
                items={[
                  {
                    label: tr(common.customer),
                    value:
                      customer && !customer.walkIn ? (
                        <Link to={path(`customers?customer=${customer.id}`)} className="font-medium text-accent-ink hover:underline">
                          {L(customer)}
                        </Link>
                      ) : (
                        L(customer)
                      ),
                  },
                  ...(invoice.buyerName ? [{ label: tr(t.buyer), value: <span dir="auto">{invoice.buyerName}</span> }] : []),
                  ...(order
                    ? [
                        {
                          label: tr(vocab.salesOrder),
                          value: (
                            <Link to={path(`sales/orders/${order.id}`)} className="num font-medium text-accent-ink hover:underline">
                              {order.number}
                            </Link>
                          ),
                        },
                        { label: tr(vocab.lpoNumber), value: order.lpoNumber ? <span className="num">{order.lpoNumber}</span> : <span className="text-ink-3">{tr(m.notSet)}</span> },
                      ]
                    : []),
                  ...(challans.length > 0
                    ? [
                        {
                          label: tr(vocab.deliveryChallans),
                          value: (
                            <span className="flex flex-col items-end gap-0.5">
                              {challans.map((challan) => (
                                <Link key={challan.id} to={path(`sales/challans/${challan.id}`)} className="num font-medium text-accent-ink hover:underline">
                                  {challan.number}
                                </Link>
                              ))}
                            </span>
                          ),
                        },
                      ]
                    : []),
                  { label: tr(t.issuedBy), value: nameOf(invoice.createdBy) },
                  { label: tr(t.issuedAt), value: <span className="tabular">{dateTime(invoice.issuedAt)}</span> },
                  ...(canVoid ? [{ label: tr(t.costOfGoods), value: <Money value={invoice.cogs} /> }] : []),
                ]}
              />
            </Panel>
          </div>
        </div>
      </div>

      <PaymentDialog open={payOpen} onClose={() => setPayOpen(false)} invoice={invoice} customer={customer} />

      <Modal
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        title={tr(t.voidTitle, { number: invoice.number })}
        description={tr(counter ? t.voidCounter : t.voidOrder)}
        footer={
          <>
            <Button onClick={() => setVoidOpen(false)}>{tr(common.cancel)}</Button>
            <Button variant="danger" icon={Ban} disabled={!reason.trim()} onClick={confirmVoid} data-testid="void-confirm">
              {tr(t.voidAction)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {voidError ? <Alert tone="bad">{voidError}</Alert> : null}
          {invoice.paymentType === 'cash' && invoice.paidAmount > 0 ? (
            <Alert tone="warn">{tr(t.voidRefund, { amount: money(invoice.paidAmount) })}</Alert>
          ) : null}
          <Field label={tr(t.voidReason)} required hint={reason.trim() ? undefined : tr(errorMessage('reason_required'))}>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={300} />
          </Field>
        </div>
      </Modal>

      {/* One print action; a counter sale chooses A4 or the 80 mm receipt in the preview's toolbar. */}
      <PrintPreview
        open={print !== null}
        onClose={() => setPrint(null)}
        paper={print === 'receipt80' ? 'receipt80' : 'a4'}
        title={tr(print === 'receipt80' ? m.receiptNo : t.title, { number: invoice.number })}
        fileName={print === 'receipt80' ? `${invoice.number}-receipt` : invoice.number}
        {...(counter
          ? {
              toolbar: (
                <SegmentedControl
                  label={tr(m.paperChoice)}
                  value={print === 'receipt80' ? 'receipt80' : 'a4'}
                  onChange={(paper) => setPrint(paper)}
                  options={[
                    { value: 'a4', label: tr(m.paperA4), testId: 'paper-a4' },
                    { value: 'receipt80', label: tr(m.paper80), testId: 'paper-80' },
                  ]}
                />
              ),
            }
          : {})}
      >
        {print === 'receipt80' ? (
          <CounterReceipt invoice={invoice} customer={customer} />
        ) : (
          <InvoiceDocument invoice={invoice} customer={customer} {...(order ? { order } : {})} challanNumbers={challans.map((challan) => challan.number)} />
        )}
      </PrintPreview>
    </>
  );
}
