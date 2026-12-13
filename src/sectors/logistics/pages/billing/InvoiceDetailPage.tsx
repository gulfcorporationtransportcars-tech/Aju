/**
 * `billing/:id` — one freight tax invoice: its lines (each waybill links to
 * the trip), totals, payment history, and the actions on it: record a
 * payment, reverse one, void the invoice, print the tax invoice.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ban, FileQuestion, HandCoins, Printer, Undo2 } from 'lucide-react';
import { findUser } from '@/core/auth';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  DocText,
  EmptyState,
  IconButton,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  useToast,
  type Column,
} from '@/core/ui';
import {
  errorMessage,
  invoiceBalance,
  invoiceDaysPastDue,
  invoicePaid,
  invoiceSource,
  invoiceStatusOn,
  paymentMethod,
  reversePayment,
  terms,
  useLogistics,
  voidInvoice,
  type Invoice,
  type InvoiceLine,
  type Payment,
} from '@/sectors/logistics/data';
import { AmountRows, DateText, InvoiceStatusBadge, RouteLabel } from './components/bits';
import { InvoicePrintPreview, isTaxInvoice } from './components/InvoiceDocument';
import { ReceiptPrintPreview } from './components/ReceiptDocument';
import { PaymentDialog } from './components/PaymentDialog';
import { ReasonConfirmDialog } from './components/ReasonConfirmDialog';
import { useBillingPermissions, useDays, useTermsLabel, useToday, useTripsById } from './hooks';
import { waybillsText } from './lib';
import { m } from './messages';

const t = defineMessages({
  backToInvoices: { en: 'Freight invoices', ar: 'فواتير الشحن' },
  title: { en: 'Tax invoice {number}', ar: 'الفاتورة الضريبية {number}' },
  titlePlain: { en: 'Invoice {number}', ar: 'الفاتورة {number}' },
  heading: { en: 'Tax invoice', ar: 'الفاتورة الضريبية' },
  headingPlain: { en: 'Invoice', ar: 'الفاتورة' },
  noVatNote: {
    en: 'VAT was switched off when this invoice was issued, so it carries no VAT and prints as an invoice, not a tax invoice.',
    ar: 'كانت ضريبة القيمة المضافة معطّلة عند إصدار هذه الفاتورة، فلا تتضمن ضريبة وتُطبع بعنوان «فاتورة» لا «فاتورة ضريبية».',
  },
  notFoundTitle: { en: 'This invoice does not exist', ar: 'هذه الفاتورة غير موجودة' },
  notFoundBody: { en: 'It may belong to demo data that was reset. Open the register to find the invoice.', ar: 'ربما كانت ضمن بيانات تجريبية أُعيد ضبطها. افتح السجل للبحث عن الفاتورة.' },
  lines: { en: 'Invoice lines', ar: 'بنود الفاتورة' },
  linesWaybills: { en: 'One line per delivered waybill. Open a waybill to see the trip and its proof of delivery.', ar: 'سطر لكل بوليصة مسلّمة. افتح البوليصة لعرض الرحلة وإثبات التسليم.' },
  linesContract: { en: 'One month of the haulage contract at its monthly rate.', ar: 'شهر واحد من عقد النقل بقيمته الشهرية.' },
  lineNo: { en: 'No.', ar: 'م' },
  payments: { en: 'Payments', ar: 'الدفعات' },
  paymentsCount: { en: '{n} recorded', ar: 'المسجّل: {n}' },
  noPaymentsTitle: { en: 'No payments recorded yet', ar: 'لم تُسجَّل أي دفعة بعد' },
  noPaymentsBody: { en: 'Record what the client pays against this invoice, in full or in part.', ar: 'سجّل ما يسدده العميل عن هذه الفاتورة، كلياً أو جزئياً.' },
  noPaymentsVoid: { en: 'A void invoice takes no payments.', ar: 'الفاتورة الملغاة لا تقبل دفعات.' },
  recordedBy: { en: 'Recorded by', ar: 'سجّلها' },
  deliveredOn: { en: 'Delivered', ar: 'سُلّمت في' },
  reversed: { en: 'Reversed', ar: 'معكوسة' },
  reversedNote: { en: 'Reversed on {date}: {reason}', ar: 'عُكست في {date}: {reason}' },
  reversePayment: { en: 'Reverse payment', ar: 'عكس الدفعة' },
  reversePaymentOf: { en: 'Reverse payment {receipt}', ar: 'عكس الدفعة {receipt}' },
  reverseNote: {
    en: 'Use this for a payment keyed in by mistake or returned by the bank. It stays on record, marked reversed, and the balance goes back up.',
    ar: 'استخدمه لدفعة أُدخلت بالخطأ أو أعادها البنك. تبقى الدفعة في السجل بعلامة «معكوسة» ويعود الرصيد كما كان.',
  },
  reverseConfirmTitle: { en: 'Reverse {receipt}?', ar: 'عكس الدفعة {receipt}؟' },
  reverseConfirmBody: { en: 'The payment of {amount} will no longer count as paid. This cannot be undone.', ar: 'لن تُحتسب الدفعة البالغة {amount} ضمن المدفوع. لا يمكن التراجع عن ذلك.' },
  paymentReversed: { en: 'Payment {receipt} reversed', ar: 'تم عكس الدفعة {receipt}' },
  voidInvoice: { en: 'Void invoice', ar: 'إلغاء الفاتورة' },
  voidNoteWaybills: {
    en: 'Voiding takes the revenue and output VAT back out of the ledger and frees the waybills to be invoiced again. The invoice stays on record as void.',
    ar: 'الإلغاء يعكس الإيرادات وضريبة المخرجات من الدفاتر ويحرّر البوالص لفوترتها من جديد. تبقى الفاتورة في السجل بحالة «ملغاة».',
  },
  voidNoteContract: {
    en: 'Voiding takes the revenue and output VAT back out of the ledger and frees the contract month to be invoiced again. The invoice stays on record as void.',
    ar: 'الإلغاء يعكس الإيرادات وضريبة المخرجات من الدفاتر ويحرّر شهر العقد لفوترته من جديد. تبقى الفاتورة في السجل بحالة «ملغاة».',
  },
  voidReasonHint: { en: 'For example: wrong client, wrong freight charge, duplicate invoice.', ar: 'مثال: عميل خاطئ، أجور شحن خاطئة، فاتورة مكررة.' },
  voidConfirmTitle: { en: 'Void invoice {number}?', ar: 'إلغاء الفاتورة {number}؟' },
  voidConfirmBody: { en: 'The invoice of {amount} will be void. This cannot be undone.', ar: 'ستُلغى الفاتورة التي قيمتها {amount} نهائياً. لا يمكن التراجع عن ذلك.' },
  invoiceVoided: { en: 'Invoice {number} voided', ar: 'تم إلغاء الفاتورة {number}' },
  voidedBanner: { en: 'Voided on {date} by {user}', ar: 'أُلغيت في {date} بواسطة {user}' },
  voidedReleased: { en: 'Its revenue was reversed and what it billed can be invoiced again.', ar: 'عُكست إيراداتها ويمكن فوترة ما تضمّنته من جديد.' },
  position: { en: 'Payment position', ar: 'موقف السداد' },
  paidShare: { en: 'Paid share', ar: 'نسبة المسدَّد' },
  details: { en: 'Invoice details', ar: 'بيانات الفاتورة' },
  clientCr: { en: 'Client C.R. no.', ar: 'السجل التجاري للعميل' },
  clientVatin: { en: 'Client VATIN', ar: 'رقم التعريف الضريبي للعميل' },
  notRegistered: { en: 'Not registered for VAT', ar: 'غير مسجل في الضريبة' },
  issuedBy: { en: 'Issued by', ar: 'أصدرها' },
  issuedAt: { en: 'Issued on', ar: 'تاريخ الإصدار' },
  billedFor: { en: 'Billed for', ar: 'موضوع الفاتورة' },
  contractLine: { en: 'Contract {number}, {month}', ar: 'العقد {number}، {month}' },
  frozenNote: { en: 'Client details as they stood when the invoice was issued.', ar: 'بيانات العميل كما كانت عند إصدار الفاتورة.' },
  subtotal: { en: 'Subtotal', ar: 'المجموع الفرعي' },
});

function userName(employeeId: string | null | undefined, lang: 'ar' | 'en'): string {
  const user = findUser(employeeId);
  if (!user) return employeeId ?? '—';
  return lang === 'ar' ? user.name_ar : user.name_en;
}

export default function InvoiceDetailPage() {
  const { id } = useParams();
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const invoice = useLogistics((state) => state.invoices.find((item) => item.id === id));
  useDocumentTitle(invoice ? tr(isTaxInvoice(invoice) ? t.title : t.titlePlain, { number: invoice.number }) : tr(t.notFoundTitle));

  if (!invoice) {
    return (
      <>
        <PageHeader title={tr(t.notFoundTitle)} back={{ to: path('billing'), label: tr(t.backToInvoices) }} />
        <EmptyState
          icon={FileQuestion}
          title={tr(t.notFoundTitle)}
          description={tr(t.notFoundBody)}
          action={
            <LinkButton to={path('billing')} variant="primary" size="sm">
              {tr(t.backToInvoices)}
            </LinkButton>
          }
        />
      </>
    );
  }
  return <InvoiceDetail invoice={invoice} />;
}

function InvoiceDetail({ invoice }: { invoice: Invoice }) {
  const { tr, L, lang, date: formatDate, month: formatMonth, money, pct } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const { canBill } = useBillingPermissions();
  const days = useDays();
  const termsLabel = useTermsLabel();
  const today = useToday();
  const trips = useTripsById();
  const contract = useLogistics((state) => (invoice.contractId ? state.contracts.find((item) => item.id === invoice.contractId) : undefined));

  const [paying, setPaying] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [reversing, setReversing] = useState<Payment | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState<Payment | null>(null);
  const taxInvoice = isTaxInvoice(invoice);

  const status = invoiceStatusOn(invoice, today);
  const paid = invoicePaid(invoice);
  const balance = invoiceBalance(invoice);
  const daysPastDue = invoiceDaysPastDue(invoice, today);
  const isVoid = invoice.status === 'void';
  const isContract = invoice.source === 'contract';
  const livePayments = invoice.payments.filter((payment) => !payment.reversedAt).length;

  const lineColumns: Column<InvoiceLine>[] = [
    { key: 'no', header: tr(t.lineNo), hideBelow: 'sm', cell: (_line, index) => <span className="num text-ink-2">{index + 1}</span>, className: 'w-10' },
    ...(isContract
      ? ([
          {
            key: 'description',
            header: tr(common.description),
            cell: (line) => (
              <span className="block min-w-40">
                <DocText text={L(line, 'description')} />
              </span>
            ),
          },
          {
            key: 'contract',
            header: tr(terms.contract),
            hideBelow: 'sm',
            cell: (line) => (
              <Link to={path('contracts')} className="whitespace-nowrap text-accent-ink underline-offset-2 hover:underline">
                {tr(t.contractLine, { number: contract?.number ?? '', month: line.contractMonth ? formatMonth(line.contractMonth, 'long') : '' })}
              </Link>
            ),
          },
        ] satisfies Column<InvoiceLine>[])
      : ([
          {
            key: 'waybill',
            header: tr(terms.waybillNo),
            cell: (line) => {
              const trip = line.tripId ? trips.get(line.tripId) : undefined;
              return (
                <span className="flex flex-col">
                  {trip ? (
                    <Link
                      to={path(`trips/${trip.id}`)}
                      aria-label={tr(m.openTrip, { number: line.waybillNo ?? '' })}
                      className="num font-medium text-accent-ink underline-offset-2 hover:underline"
                    >
                      {line.waybillNo}
                    </Link>
                  ) : (
                    <span className="num font-medium">{line.waybillNo ?? '—'}</span>
                  )}
                  {/* On a phone the description column is hidden, so the route sits here. */}
                  {trip ? <RouteLabel originId={trip.originId} destinationId={trip.destinationId} className="text-xs text-ink-2 sm:hidden" /> : null}
                  {trip?.deliveredAt ? (
                    <span className="text-xs whitespace-nowrap text-ink-2">
                      {tr(t.deliveredOn)} <DateText value={trip.deliveredAt} />
                    </span>
                  ) : null}
                </span>
              );
            },
            sortValue: (line) => line.waybillNo ?? '',
          },
          {
            key: 'description',
            header: tr(common.description),
            hideBelow: 'sm',
            cell: (line) => {
              const trip = line.tripId ? trips.get(line.tripId) : undefined;
              return (
                <span className="flex min-w-48 flex-col gap-0.5">
                  {trip ? <RouteLabel originId={trip.originId} destinationId={trip.destinationId} className="font-medium" /> : null}
                  <span className="text-[13px] text-ink-2">
                    <DocText text={L(line, 'description')} />
                  </span>
                </span>
              );
            },
          },
        ] satisfies Column<InvoiceLine>[])),
    { key: 'amount', header: tr(common.amountOmr), align: 'end', cell: (line) => <Money value={line.amount} plain />, sortValue: (line) => line.amount },
  ];

  const paymentColumns: Column<Payment>[] = [
    {
      key: 'receipt',
      header: tr(terms.receiptNo),
      cell: (payment) => (
        <span className="flex flex-col">
          <span className={payment.reversedAt ? 'num text-ink-3 line-through' : 'num font-medium'}>{payment.receiptNo}</span>
          <span className="text-xs text-ink-2">
            {tr(t.recordedBy)} {userName(payment.recordedBy, lang)}
          </span>
        </span>
      ),
    },
    { key: 'date', header: tr(common.date), cell: (payment) => <DateText value={payment.date} /> },
    {
      key: 'method',
      header: tr(common.paymentMethod),
      cell: (payment) => (
        <span className="flex min-w-36 flex-col">
          <span>{tr(paymentMethod[payment.method])}</span>
          {payment.reference ? (
            <span className="text-xs text-ink-2" dir="auto">
              {payment.reference}
            </span>
          ) : null}
          {payment.reversedAt ? (
            <span className="text-xs text-ink-2">
              {tr(t.reversedNote, { date: formatDate(payment.reversedAt, 'short'), reason: L(payment, 'reversalReason') })}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'amount',
      header: tr(common.amountOmr),
      align: 'end',
      cell: (payment) => <Money value={payment.amount} plain className={payment.reversedAt ? 'text-ink-3 line-through' : undefined} />,
      footer: <Money value={paid} plain />,
    },
    {
      key: 'state',
      header: tr(common.actions),
      align: 'end',
      cell: (payment) => (
        <span className="inline-flex items-center justify-end gap-1">
          <IconButton icon={Printer} size="sm" label={tr(m.printReceipt, { receipt: payment.receiptNo })} onClick={() => setPrintingReceipt(payment)} data-testid={`print-receipt-${payment.receiptNo}`} />
          {payment.reversedAt ? (
            <Badge tone="neutral" icon={Undo2} size="sm">
              {tr(t.reversed)}
            </Badge>
          ) : canBill && !isVoid ? (
            <IconButton icon={Undo2} size="sm" label={tr(t.reversePaymentOf, { receipt: payment.receiptNo })} onClick={() => setReversing(payment)} />
          ) : null}
        </span>
      ),
    },
  ];

  const billedFor = isContract
    ? tr(t.contractLine, { number: contract?.number ?? '', month: invoice.contractMonth ? formatMonth(invoice.contractMonth, 'long') : '' })
    : waybillsText(invoice.lines.length, lang);

  return (
    <>
      <PageHeader
        back={{ to: path('billing'), label: tr(t.backToInvoices) }}
        title={
          <span className="inline-flex flex-wrap items-baseline gap-x-2">
            {tr(taxInvoice ? t.heading : t.headingPlain)} <span className="num">{invoice.number}</span>
          </span>
        }
        subtitle={L(invoice.client)}
        meta={
          <>
            <InvoiceStatusBadge status={status} />
            <Badge tone="neutral" icon={false}>
              {tr(invoiceSource[invoice.source])}
            </Badge>
            {daysPastDue > 0 ? <span className="text-bad">{tr(m.overdueBy, { days: days(daysPastDue) })}</span> : null}
          </>
        }
        actions={
          <>
            {canBill && !isVoid ? (
              <Button variant="danger" icon={Ban} onClick={() => setVoiding(true)} data-testid="void-invoice">
                {tr(t.voidInvoice)}
              </Button>
            ) : null}
            <Button icon={Printer} onClick={() => setPrinting(true)} data-testid="print-invoice">
              {tr(taxInvoice ? m.printTaxInvoice : m.printInvoice)}
            </Button>
            {canBill && !isVoid && balance > 0 ? (
              <Button variant="primary" icon={HandCoins} onClick={() => setPaying(true)} data-testid="record-payment">
                {tr(m.recordPayment)}
              </Button>
            ) : null}
          </>
        }
      />

      {!taxInvoice ? (
        <Alert tone="info" className="mb-4">
          {tr(t.noVatNote)}
        </Alert>
      ) : null}
      {isVoid ? (
        <Alert tone="warn" className="mb-4" title={tr(t.voidedBanner, { date: formatDate(invoice.voidedAt, 'medium'), user: userName(invoice.voidedBy, lang) })}>
          <span dir="auto">{L(invoice, 'voidReason')}</span>. {tr(t.voidedReleased)}
        </Alert>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <Panel title={tr(t.lines)} subtitle={tr(isContract ? t.linesContract : t.linesWaybills)} padding="none">
            <DataTable bare caption={tr(t.lines)} columns={lineColumns} rows={invoice.lines} rowKey={(line) => line.id} pageSize={0} />
            <div className="border-t border-line px-4 py-2">
              <AmountRows
                className="sm:ms-auto sm:w-80"
                rows={[
                  { label: tr(t.subtotal), value: <Money value={invoice.totals.subtotal} /> },
                  ...(invoice.totals.ratePct > 0 ? [{ label: tr(common.vatPct, { rate: invoice.totals.ratePct }), value: <Money value={invoice.totals.vat} /> }] : []),
                  { label: tr(invoice.totals.ratePct > 0 ? common.totalInclVat : common.total), value: <Money value={invoice.totals.total} />, strong: true },
                ]}
              />
            </div>
          </Panel>

          <Panel
            title={tr(t.payments)}
            subtitle={invoice.payments.length > 0 ? tr(t.paymentsCount, { n: livePayments }) : undefined}
            padding="none"
            actions={
              canBill && !isVoid && balance > 0 ? (
                <Button size="sm" icon={HandCoins} onClick={() => setPaying(true)}>
                  {tr(m.recordPayment)}
                </Button>
              ) : undefined
            }
          >
            {invoice.payments.length === 0 ? (
              <EmptyState className="py-8" icon={HandCoins} title={tr(t.noPaymentsTitle)} description={tr(isVoid ? t.noPaymentsVoid : t.noPaymentsBody)} />
            ) : (
              <DataTable bare caption={tr(t.payments)} columns={paymentColumns} rows={invoice.payments} rowKey={(payment) => payment.id} pageSize={0} />
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel title={tr(t.position)}>
            <AmountRows
              rows={[
                { label: tr(invoice.totals.ratePct > 0 ? common.totalInclVat : common.total), value: <Money value={invoice.totals.total} /> },
                { label: tr(m.paidAmount), value: <Money value={paid} /> },
                {
                  label: tr(terms.balance),
                  value: <Money value={balance} />,
                  strong: true,
                  note: isVoid
                    ? undefined
                    : balance === 0
                      ? undefined
                      : daysPastDue > 0
                        ? tr(m.overdueBy, { days: days(daysPastDue) })
                        : tr(m.dueOn, { date: formatDate(invoice.dueDate, 'medium') }),
                },
              ]}
            />
            {!isVoid ? (
              <ProgressBar
                className="mt-3"
                value={paid}
                max={Math.max(1, invoice.totals.total)}
                tone={balance === 0 ? 'good' : daysPastDue > 0 ? 'bad' : 'accent'}
                label={`${tr(t.paidShare)} ${ltr(pct(invoice.totals.total > 0 ? (paid / invoice.totals.total) * 100 : 0, 0))}`}
              />
            ) : null}
          </Panel>

          <Panel title={tr(t.details)} subtitle={tr(t.frozenNote)}>
            <KeyValue
              columns={2}
              dense
              items={[
                {
                  label: tr(terms.client),
                  value: canBill ? (
                    <Link to={path(`receivables?client=${invoice.clientId}`)} className="text-accent-ink underline-offset-2 hover:underline">
                      {L(invoice.client)}
                    </Link>
                  ) : (
                    L(invoice.client)
                  ),
                },
                { label: tr(common.address), value: L(invoice.client, 'address') || '—' },
                { label: tr(t.clientCr), value: <span className="num">{invoice.client.cr || '—'}</span> },
                { label: tr(t.clientVatin), value: invoice.client.vatin ? <span className="num">{invoice.client.vatin}</span> : tr(t.notRegistered) },
                { label: tr(m.invoiceDate), value: <DateText value={invoice.date} variant="medium" /> },
                { label: tr(terms.dueDate), value: <DateText value={invoice.dueDate} variant="medium" /> },
                { label: tr(terms.paymentTerms), value: termsLabel(invoice.paymentTermsDays) },
                { label: tr(t.billedFor), value: billedFor },
                { label: tr(t.issuedBy), value: userName(invoice.createdBy, lang) },
                { label: tr(t.issuedAt), value: <DateText value={invoice.createdAt} variant="medium" /> },
              ]}
            />
          </Panel>
        </div>
      </div>

      {paying ? <PaymentDialog invoice={invoice} open onClose={() => setPaying(false)} /> : null}
      <InvoicePrintPreview invoice={invoice} open={printing} onClose={() => setPrinting(false)} today={today} />
      {printingReceipt ? <ReceiptPrintPreview invoice={invoice} payment={printingReceipt} open onClose={() => setPrintingReceipt(null)} /> : null}
      {voiding ? (
        <ReasonConfirmDialog
          open
          formId="void-invoice-form"
          onClose={() => setVoiding(false)}
          title={tr(t.voidInvoice)}
          description={
            <span className="flex flex-wrap items-center gap-x-2">
              <span className="num font-medium text-ink">{invoice.number}</span>
              <span>{L(invoice.client)}</span>
            </span>
          }
          note={tr(isContract ? t.voidNoteContract : t.voidNoteWaybills)}
          blocked={livePayments > 0 ? tr(errorMessage('invoice_has_payments')) : undefined}
          reasonHint={tr(t.voidReasonHint)}
          actionLabel={tr(t.voidInvoice)}
          confirmTitle={tr(t.voidConfirmTitle, { number: invoice.number })}
          confirmMessage={tr(t.voidConfirmBody, { amount: money(invoice.totals.total) })}
          onConfirm={(reason) => {
            const result = voidInvoice(invoice.id, reason);
            if (!result.ok) return tr(errorMessage(result.error));
            toast.success(tr(t.invoiceVoided, { number: invoice.number }));
            setVoiding(false);
            return null;
          }}
        />
      ) : null}
      {reversing ? (
        <ReasonConfirmDialog
          open
          formId="reverse-payment-form"
          onClose={() => setReversing(null)}
          title={tr(t.reversePayment)}
          description={
            <span className="flex flex-wrap items-center gap-x-2">
              <span className="num font-medium text-ink">{reversing.receiptNo}</span>
              <Money value={reversing.amount} />
            </span>
          }
          note={tr(t.reverseNote)}
          actionLabel={tr(t.reversePayment)}
          confirmTitle={tr(t.reverseConfirmTitle, { receipt: reversing.receiptNo })}
          confirmMessage={tr(t.reverseConfirmBody, { amount: money(reversing.amount) })}
          onConfirm={(reason) => {
            const result = reversePayment(invoice.id, reversing.id, reason);
            if (!result.ok) return tr(errorMessage(result.error));
            toast.success(tr(t.paymentReversed, { receipt: reversing.receiptNo }));
            setReversing(null);
            return null;
          }}
        />
      ) : null}
    </>
  );
}
