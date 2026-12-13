/**
 * Sales order / customer LPO — `sales/orders/:id`. Pipeline (quotation → order → delivered → invoiced),
 * lines with ordered / delivered / invoiced / remaining and stock on hand, linked quotation, challans and
 * invoices; create a delivery challan, create an invoice, cancel or close the order; print "Sales Order — أمر بيع".
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Ban, Lock, Printer, ReceiptText, ShieldCheck, TriangleAlert, Truck } from 'lucide-react';
import { findUser, useHasRole } from '@/core/auth';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { PrintPreview } from '@/core/print';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  KeyValue,
  Modal,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  StatusPipeline,
  Textarea,
  useToast,
  type Column,
  type Tone,
} from '@/core/ui';
import {
  CAN,
  cancelSalesOrder,
  closeSalesOrder,
  customerCreditStatus,
  errorMessage,
  orderDocuments,
  orderFulfilment,
  salesOrderStatusLabels,
  unitLabels,
  useConstruction,
  vocab,
  type OrderLineFulfilment,
  type SalesOrderLine,
  type SalesOrderStatus,
  reasonText,
} from '@/sectors/construction/data';
import { InvoiceBadge, OrderBadge } from './components/badges';
import { ChallanDialog } from './components/ChallanDialog';
import { CustomerCard } from './components/CreditPanel';
import { DocumentNotFound } from './components/DocumentNotFound';
import { SalesOrderDocument } from './components/documents';
import { InvoiceDialog } from './components/InvoiceDialog';
import { TotalsBlock } from './components/LineEditor';
import { LinesTable } from './components/LinesTable';
import { qtyText } from './lib';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Sales order {number}', ar: 'أمر البيع {number}' },
  pipeline: { en: 'Order progress', ar: 'مراحل أمر البيع' },
  stepQuotation: { en: 'Quotation', ar: 'عرض السعر' },
  stepOrder: { en: 'Order', ar: 'أمر البيع' },
  stepDelivered: { en: 'Delivered', ar: 'التسليم' },
  stepInvoiced: { en: 'Invoiced', ar: 'الفوترة' },
  pctDone: { en: '{pct} done', ar: 'أُنجز {pct}' },
  cancelOrder: { en: 'Cancel order', ar: 'إلغاء أمر البيع' },
  cancelTitle: { en: 'Cancel sales order {number}', ar: 'إلغاء أمر البيع {number}' },
  cancelBody: {
    en: 'Nothing has been delivered, so the order can be cancelled. It stays on file with the reason.',
    ar: 'لم يُسلَّم شيء من هذا الأمر، لذا يمكن إلغاؤه. يبقى في السجل مع سبب الإلغاء.',
  },
  cancelReason: { en: 'Reason for cancelling', ar: 'سبب الإلغاء' },
  cancelled: { en: 'Sales order {number} cancelled', ar: 'تم إلغاء أمر البيع {number}' },
  cancelledNote: { en: 'This order was cancelled.', ar: 'أُلغي هذا الأمر.' },
  closeOrder: { en: 'Close order', ar: 'إقفال أمر البيع' },
  closeTitle: { en: 'Close sales order {number}?', ar: 'إقفال أمر البيع {number}؟' },
  closeBody: {
    en: 'The quantities not yet delivered are dropped and the order is closed. This cannot be undone.',
    ar: 'تُسقط الكميات التي لم تُسلَّم ويُقفل الأمر. لا يمكن التراجع عن ذلك.',
  },
  closed: { en: 'Sales order {number} closed', ar: 'تم إقفال أمر البيع {number}' },
  overrideTitle: { en: 'Approved over the credit limit', ar: 'معتمد بتجاوز الحد الائتماني' },
  overrideBody: {
    en: '{name} approved this order {amount} over the customer’s limit of {limit} on {date}.',
    ar: 'اعتمد {name} هذا الأمر بتجاوز قدره {amount} عن حد العميل البالغ {limit} بتاريخ {date}.',
  },
  shortStock: {
    en: 'The warehouse does not hold enough to deliver everything that remains. Deliver what is available, or wait for the next goods receipt.',
    ar: 'المخزون لا يكفي لتسليم كل الكميات المتبقية. سلّم المتوفر أو انتظر استلام البضاعة القادمة.',
  },
  shortLine: { en: 'Less in stock than the order still needs', ar: 'المخزون أقل من الكمية المتبقية في الأمر' },
  toInvoiceNote: { en: 'Delivered quantities worth {amount} are waiting for their invoice.', ar: 'توجد كميات مسلَّمة بقيمة {amount} بانتظار الفوترة.' },
  summary: { en: 'Order summary', ar: 'ملخص الأمر' },
  toDeliverValue: { en: 'Still to deliver', ar: 'قيمة غير المسلَّم' },
  toInvoiceValue: { en: 'Delivered, not invoiced', ar: 'مسلَّم غير مفوتر' },
  deliveredShare: { en: 'Delivered', ar: 'نسبة التسليم' },
  invoicedShare: { en: 'Invoiced', ar: 'نسبة الفوترة' },
  linked: { en: 'Linked documents', ar: 'المستندات المرتبطة' },
  noChallans: { en: 'No deliveries yet', ar: 'لم يُسلَّم شيء بعد' },
  noChallansBody: { en: 'Create a delivery challan when goods leave the warehouse.', ar: 'أنشئ إشعار تسليم عند خروج البضاعة من المستودع.' },
  noInvoices: { en: 'Not invoiced yet', ar: 'لم تصدر فاتورة بعد' },
  orderedBy: { en: 'Taken by', ar: 'سجّله' },
  details: { en: 'Details', ar: 'التفاصيل' },
  printTitle: { en: 'Sales order {number}', ar: 'أمر البيع {number}' },
});

/** Where the order stands in the chain, and in which tone. */
function pipelinePosition(status: SalesOrderStatus): { current: string; tone: Tone } {
  switch (status) {
    case 'open':
      return { current: 'order', tone: 'accent' };
    case 'partially_delivered':
      return { current: 'delivered', tone: 'accent' };
    case 'delivered':
      return { current: 'invoiced', tone: 'accent' };
    case 'closed':
      return { current: 'invoiced', tone: 'good' };
    case 'cancelled':
      return { current: 'order', tone: 'bad' };
  }
}

export default function SalesOrderPage() {
  const { id } = useParams();
  const { tr, L, date, dateTime, money, pct, lang } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const data = useConstruction();
  const canSell = useHasRole(CAN.sell);
  const canDispatch = useHasRole(CAN.dispatch);
  const order = data.salesOrders.find((o) => o.id === id);
  useDocumentTitle(order ? tr(t.title, { number: order.number }) : tr(vocab.salesOrder));

  const [challanOpen, setChallanOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [printOpen, setPrintOpen] = useState(false);

  const fulfilment = useMemo(() => (order ? orderFulfilment(order, data) : undefined), [order, data]);
  const documents = useMemo(() => (order ? orderDocuments(data, order) : undefined), [order, data]);
  const customer = order ? data.customers.find((c) => c.id === order.customerId) : undefined;
  const credit = useMemo(
    () => (customer?.type === 'credit' ? customerCreditStatus(data, customer.id) : undefined),
    [data, customer],
  );

  if (!order || !fulfilment || !documents) return <DocumentNotFound title={tr(vocab.salesOrder)} backTo="sales?tab=orders" />;

  const byLine = new Map<string, OrderLineFulfilment>(fulfilment.lines.map((row) => [row.line.id, row]));
  const active = order.status === 'open' || order.status === 'partially_delivered';
  const canDeliver = canDispatch && active;
  const canInvoice = canSell && order.status !== 'cancelled' && fulfilment.toInvoiceValue > 0;
  const canCancel = canSell && order.status === 'open';
  const canClose = canSell && order.status === 'partially_delivered';
  const position = pipelinePosition(order.status);
  const author = findUser(order.createdBy);
  const approver = order.creditOverride ? findUser(order.creditOverride.approvedBy) : undefined;
  const nameOf = (user: ReturnType<typeof findUser>, fallback: string) => (user ? (lang === 'ar' ? user.name_ar : user.name_en) : fallback);

  const cancel = () => {
    const result = cancelSalesOrder(order.id, reason);
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(t.cancelled, { number: order.number }));
    setCancelOpen(false);
  };

  const close = () => {
    const result = closeSalesOrder(order.id);
    setCloseOpen(false);
    if (result.ok) toast.success(tr(t.closed, { number: order.number }));
    else toast.error(tr(errorMessage(result.error)));
  };

  const unitOf = (line: SalesOrderLine) => tr(unitLabels[line.unit]);
  const qtyCell = (value: number, strong = false) => <span className={strong ? 'num font-medium' : 'num'}>{qtyText(value)}</span>;
  const progressColumns: Column<SalesOrderLine>[] = [
    { key: 'delivered', header: tr(vocab.delivered), align: 'end', cell: (line) => qtyCell(line.deliveredQty), hideBelow: 'sm' },
    { key: 'invoiced', header: tr(vocab.invoiced), align: 'end', cell: (line) => qtyCell(line.invoicedQty), hideBelow: 'md' },
    {
      key: 'remaining',
      header: tr(vocab.remaining),
      align: 'end',
      cell: (line) => {
        const remaining = byLine.get(line.id)?.toDeliver ?? 0;
        return remaining > 0 ? qtyCell(remaining, true) : <span className="text-ink-3">—</span>;
      },
    },
    ...(active
      ? [
          {
            key: 'stock',
            header: tr(m.stockOnHand),
            align: 'end',
            cell: (line: SalesOrderLine) => {
              const row = byLine.get(line.id);
              if (!row || row.onHand === undefined) return <span className="text-ink-3">—</span>;
              const short = row.toDeliver > 0 && row.onHand + 1e-6 < row.toDeliver;
              return (
                <span className={short ? 'inline-flex items-center gap-1 font-medium whitespace-nowrap text-bad' : 'whitespace-nowrap'} title={short ? tr(t.shortLine) : undefined}>
                  {short ? <TriangleAlert className="size-3.5 shrink-0" aria-label={tr(t.shortLine)} /> : null}
                  <span>
                    <span className="num">{qtyText(row.onHand)}</span> <span className={short ? undefined : 'text-ink-2'}>{unitOf(line)}</span>
                  </span>
                </span>
              );
            },
          } satisfies Column<SalesOrderLine>,
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={tr(t.title, { number: order.number })}
        back={{ to: path('sales?tab=orders'), label: tr(m.backToSales) }}
        meta={
          <>
            <OrderBadge status={order.status} />
            {customer ? <span>{L(customer)}</span> : null}
            {order.lpoNumber ? (
              <span>
                {tr(vocab.lpoNumber)} <span className="num font-medium text-ink">{order.lpoNumber}</span>
              </span>
            ) : null}
            <span className="tabular">{date(order.date)}</span>
          </>
        }
        actions={
          <>
            <Button icon={Printer} onClick={() => setPrintOpen(true)}>
              {tr(common.print)}
            </Button>
            {canCancel ? (
              <Button variant="danger" icon={Ban} onClick={() => { setReason(''); setCancelOpen(true); }} data-testid="cancel-order">
                {tr(t.cancelOrder)}
              </Button>
            ) : null}
            {canClose ? (
              <Button icon={Lock} onClick={() => setCloseOpen(true)} data-testid="close-order">
                {tr(t.closeOrder)}
              </Button>
            ) : null}
            {canInvoice ? (
              <Button variant={canDeliver ? 'outline' : 'primary'} icon={ReceiptText} onClick={() => setInvoiceOpen(true)} data-testid="create-invoice">
                {tr(m.createInvoice)}
              </Button>
            ) : null}
            {canDeliver ? (
              <Button variant="primary" icon={Truck} flipIcon onClick={() => setChallanOpen(true)} data-testid="create-challan">
                {tr(m.createChallan)}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <Panel>
          <StatusPipeline
            label={tr(t.pipeline)}
            current={position.current}
            tone={position.tone}
            steps={[
              { id: 'quotation', label: tr(t.stepQuotation), caption: documents.quotation ? documents.quotation.number : tr(m.directOrder) },
              { id: 'order', label: tr(t.stepOrder), caption: date(order.date) },
              { id: 'delivered', label: tr(t.stepDelivered), caption: tr(t.pctDone, { pct: ltr(pct(fulfilment.deliveredPct, 0)) }) },
              { id: 'invoiced', label: tr(t.stepInvoiced), caption: tr(t.pctDone, { pct: ltr(pct(fulfilment.invoicedPct, 0)) }) },
            ]}
          />
        </Panel>

        {order.status === 'cancelled' ? (
          <Alert tone="bad" title={tr(t.cancelledNote)}>
            {order.cancelledReason ? <span dir="auto">{reasonText(order, 'cancelledReason', lang)}</span> : null}
          </Alert>
        ) : null}
        {order.creditOverride ? (
          <Alert tone="warn" icon={ShieldCheck} title={tr(t.overrideTitle)}>
            {tr(t.overrideBody, {
              name: nameOf(approver, order.creditOverride.approvedBy),
              amount: money(order.creditOverride.exceededBy),
              limit: money(order.creditOverride.limit),
              date: date(order.creditOverride.at),
            })}
          </Alert>
        ) : null}
        {active && fulfilment.fullyDeliverable === false ? <Alert tone="warn">{tr(t.shortStock)}</Alert> : null}
        {order.status !== 'cancelled' && fulfilment.toInvoiceValue > 0 ? (
          <Alert tone="info">{tr(t.toInvoiceNote, { amount: money(fulfilment.toInvoiceValue) })}</Alert>
        ) : null}

        <Panel title={tr(m.lines)} padding="none">
          <LinesTable caption={tr(m.lines)} lines={order.lines} extraColumns={progressColumns} />
          <div className="border-t border-line p-4">
            <TotalsBlock totals={order.totals} className="sm:ms-auto sm:w-80" />
          </div>
        </Panel>

        <div className="grid items-start gap-4 xl:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
            <Panel title={tr(t.linked)} padding="none">
              <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
                <section className="p-4">
                  <h3 className="mb-2 text-sm font-semibold text-ink">{tr(vocab.deliveryChallans)}</h3>
                  {documents.challans.length === 0 ? (
                    <EmptyState className="py-6" icon={Truck} title={tr(t.noChallans)} description={canDeliver ? tr(t.noChallansBody) : undefined} />
                  ) : (
                    <ul className="flex flex-col divide-y divide-line">
                      {documents.challans.map((challan) => {
                        const invoice = challan.invoiceId ? documents.invoices.find((i) => i.id === challan.invoiceId) : undefined;
                        return (
                          <li key={challan.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
                            <span className="flex flex-wrap items-baseline gap-x-3">
                              <Link to={path(`sales/challans/${challan.id}`)} className="num font-medium text-accent-ink hover:underline">
                                {challan.number}
                              </Link>
                              <span className="tabular text-ink-2">{date(challan.date)}</span>
                              <span className="num text-ink-2">{challan.vehiclePlate}</span>
                            </span>
                            {invoice ? (
                              <Badge tone="good" size="sm">
                                {tr(m.invoiced)}
                              </Badge>
                            ) : (
                              <Badge tone="warn" size="sm">
                                {tr(m.awaitingInvoice)}
                              </Badge>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
                <section className="p-4">
                  <h3 className="mb-2 text-sm font-semibold text-ink">{tr(vocab.invoices)}</h3>
                  {documents.invoices.length === 0 ? (
                    <EmptyState className="py-6" icon={ReceiptText} title={tr(t.noInvoices)} />
                  ) : (
                    <ul className="flex flex-col divide-y divide-line">
                      {documents.invoices.map((invoice) => (
                        <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
                          <span className="flex flex-wrap items-baseline gap-x-3">
                            {canSell ? (
                              <Link to={path(`sales/invoices/${invoice.id}`)} className="num font-medium text-accent-ink hover:underline">
                                {invoice.number}
                              </Link>
                            ) : (
                              <span className="num font-medium">{invoice.number}</span>
                            )}
                            <span className="tabular text-ink-2">{date(invoice.date)}</span>
                            <Money value={invoice.totals.total} />
                          </span>
                          <InvoiceBadge invoice={invoice} size="sm" />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </Panel>

            <Panel title={tr(t.details)}>
              <KeyValue
                columns={3}
                dense
                items={[
                  { label: tr(m.orderDate), value: <span className="tabular">{date(order.date)}</span> },
                  { label: tr(vocab.lpoNumber), value: order.lpoNumber ? <span className="num">{order.lpoNumber}</span> : <span className="text-ink-3">{tr(m.notSet)}</span> },
                  ...(order.lpoDate ? [{ label: tr(vocab.lpoDate), value: <span className="tabular">{date(order.lpoDate)}</span> }] : []),
                  ...(documents.quotation
                    ? [
                        {
                          label: tr(vocab.quotation),
                          value: canSell ? (
                            <Link to={path(`sales/quotations/${documents.quotation.id}`)} className="num font-medium text-accent-ink hover:underline">
                              {documents.quotation.number}
                            </Link>
                          ) : (
                            <span className="num">{documents.quotation.number}</span>
                          ),
                        },
                      ]
                    : []),
                  ...(order.deliveryAddress ? [{ label: tr(m.deliveryAddress), value: <span dir="auto">{order.deliveryAddress}</span> }] : []),
                  { label: tr(t.orderedBy), value: nameOf(author, order.createdBy) },
                  { label: tr(common.createdAt), value: <span className="tabular">{dateTime(order.createdAt)}</span> },
                  ...(order.closedAt && order.status === 'closed'
                    ? [{ label: tr(salesOrderStatusLabels.closed), value: <span className="tabular">{dateTime(order.closedAt)}</span> }]
                    : []),
                  ...(order.notes ? [{ label: tr(common.notes), value: <span dir="auto">{order.notes}</span> }] : []),
                ]}
              />
            </Panel>
          </div>

          <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
            <Panel title={tr(t.summary)}>
              <div className="flex flex-col gap-4">
                <ProgressBar value={fulfilment.deliveredPct} label={tr(t.deliveredShare)} showValue />
                <ProgressBar value={fulfilment.invoicedPct} label={tr(t.invoicedShare)} showValue tone="good" />
                <KeyValue
                  columns={1}
                  dense
                  items={[
                    { label: tr(common.totalInclVat), value: <Money value={order.totals.total} strong /> },
                    { label: tr(t.toDeliverValue), value: <Money value={fulfilment.toDeliverValue} /> },
                    { label: tr(t.toInvoiceValue), value: <Money value={fulfilment.toInvoiceValue} /> },
                  ]}
                />
              </div>
            </Panel>
            <Panel title={tr(common.customer)}>
              {customer ? <CustomerCard customer={customer} {...(credit ? { credit } : {})} linked={canSell} /> : <p className="text-sm text-ink-2">—</p>}
            </Panel>
          </div>
        </div>
      </div>

      <ChallanDialog open={challanOpen} onClose={() => setChallanOpen(false)} order={order} onCreated={(challan) => navigate(path(`sales/challans/${challan.id}`))} />
      <InvoiceDialog open={invoiceOpen} onClose={() => setInvoiceOpen(false)} order={order} onCreated={(invoice) => navigate(path(`sales/invoices/${invoice.id}`))} />

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={tr(t.cancelTitle, { number: order.number })}
        description={tr(t.cancelBody)}
        footer={
          <>
            <Button onClick={() => setCancelOpen(false)}>{tr(common.back)}</Button>
            <Button variant="danger" icon={Ban} disabled={!reason.trim()} onClick={cancel} data-testid="cancel-confirm">
              {tr(t.cancelOrder)}
            </Button>
          </>
        }
      >
        <Field label={tr(t.cancelReason)} required hint={reason.trim() ? undefined : tr(errorMessage('reason_required'))}>
          <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={300} />
        </Field>
      </Modal>

      <ConfirmDialog
        open={closeOpen}
        tone="danger"
        title={tr(t.closeTitle, { number: order.number })}
        message={tr(t.closeBody)}
        confirmLabel={tr(t.closeOrder)}
        onConfirm={close}
        onCancel={() => setCloseOpen(false)}
      />

      <PrintPreview open={printOpen} onClose={() => setPrintOpen(false)} title={tr(t.printTitle, { number: order.number })} fileName={order.number}>
        <SalesOrderDocument order={order} customer={customer} {...(documents.quotation ? { quotationNumber: documents.quotation.number } : {})} />
      </PrintPreview>
    </>
  );
}
