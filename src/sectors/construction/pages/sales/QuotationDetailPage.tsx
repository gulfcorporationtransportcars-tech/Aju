/**
 * Quotation — `sales/quotations/:id`. Status actions: send, accept (creates the sales order with the
 * customer's LPO number and date), reject, duplicate, revise; an expired quotation cannot be accepted.
 * Prints the bilingual "Quotation — عرض سعر".
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, FileCheck2, Pencil, Printer, Send, TriangleAlert, XCircle } from 'lucide-react';
import { findUser, useHasRole } from '@/core/auth';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { PrintPreview } from '@/core/print';
import {
  Alert,
  Button,
  ExpiryBadge,
  Field,
  KeyValue,
  LinkButton,
  Modal,
  PageHeader,
  Panel,
  Textarea,
  useToast,
  type Column,
} from '@/core/ui';
import {
  CAN,
  customerCreditStatus,
  errorMessage,
  fromBaseQty,
  quotationStatus,
  rejectQuotation,
  sendQuotation,
  unitLabels,
  useConstruction,
  vocab,
  type SalesLine,
  reasonText,
} from '@/sectors/construction/data';
import { AcceptQuotationDialog } from './components/AcceptQuotationDialog';
import { QuotationBadge } from './components/badges';
import { CustomerCard } from './components/CreditPanel';
import { DocumentNotFound } from './components/DocumentNotFound';
import { QuotationDocument } from './components/documents';
import { TotalsBlock } from './components/LineEditor';
import { LinesTable } from './components/LinesTable';
import { floorQty, indexById, qtyText } from './lib';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Quotation {number}', ar: 'عرض السعر {number}' },
  revise: { en: 'Revise', ar: 'تعديل' },
  extend: { en: 'Extend validity', ar: 'تمديد الصلاحية' },
  rejectAction: { en: 'Mark as rejected', ar: 'تسجيل رفض العميل' },
  rejectTitle: { en: 'Customer declined quotation {number}', ar: 'رفض العميل عرض السعر {number}' },
  rejectBody: { en: 'The quotation is closed and can no longer be accepted. You can duplicate it later.', ar: 'يُقفل عرض السعر ولا يمكن قبوله بعد ذلك. يمكنك نسخه لاحقاً.' },
  rejectReason: { en: 'Reason given by the customer', ar: 'سبب الرفض الذي ذكره العميل' },
  rejectReasonHint: { en: 'Optional. It helps the next quotation.', ar: 'اختياري، ويفيد في العرض القادم.' },
  rejected: { en: 'Quotation {number} marked as rejected', ar: 'تم تسجيل رفض عرض السعر {number}' },
  draftNote: { en: 'This quotation is still a draft. Send it to the customer when it is ready.', ar: 'عرض السعر ما زال مسودة. أرسله إلى العميل عندما يكتمل.' },
  acceptedNote: { en: 'Accepted. The sales order was created at the quoted prices.', ar: 'تم القبول وأُنشئ أمر البيع بالأسعار المعروضة.' },
  rejectedNote: { en: 'The customer declined this quotation.', ar: 'رفض العميل هذا العرض.' },
  details: { en: 'Details', ar: 'التفاصيل' },
  quotationDate: { en: 'Quotation date', ar: 'تاريخ العرض' },
  sentAt: { en: 'Sent', ar: 'أُرسل في' },
  decidedAt: { en: 'Decided', ar: 'تاريخ القرار' },
  reason: { en: 'Reason', ar: 'السبب' },
  notes: { en: 'Notes and terms', ar: 'الملاحظات والشروط' },
  shortLine: { en: 'Less in stock than quoted', ar: 'المخزون أقل من الكمية المعروضة' },
  printTitle: { en: 'Quotation {number}', ar: 'عرض السعر {number}' },
});

export default function QuotationDetailPage() {
  const { id } = useParams();
  const { tr, L, date, dateTime, lang } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const data = useConstruction();
  const canSell = useHasRole(CAN.sell);
  const quotation = data.quotations.find((q) => q.id === id);
  useDocumentTitle(quotation ? tr(t.title, { number: quotation.number }) : tr(vocab.quotation));

  const [acceptOpen, setAcceptOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [printOpen, setPrintOpen] = useState(false);

  const skus = useMemo(() => indexById(data.skus), [data.skus]);
  const customer = quotation ? data.customers.find((c) => c.id === quotation.customerId) : undefined;
  const credit = useMemo(
    () => (quotation && customer?.type === 'credit' ? customerCreditStatus(data, customer.id, quotation.totals.total) : undefined),
    [data, quotation, customer],
  );

  if (!quotation) return <DocumentNotFound title={tr(vocab.quotation)} backTo="sales?tab=quotations" />;

  const status = quotationStatus(quotation, todayISO());
  const live = status === 'draft' || status === 'sent';
  const order = quotation.salesOrderId ? data.salesOrders.find((o) => o.id === quotation.salesOrderId) : undefined;
  const author = findUser(quotation.createdBy);

  const send = () => {
    const result = sendQuotation(quotation.id);
    if (result.ok) toast.success(tr(m.quotationSent, { number: quotation.number }));
    else toast.error(tr(errorMessage(result.error)));
  };

  const reject = () => {
    const result = rejectQuotation(quotation.id, reason);
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(t.rejected, { number: quotation.number }));
    setRejectOpen(false);
  };

  const stockColumn: Column<SalesLine> = {
    key: 'stock',
    header: tr(m.stockOnHand),
    align: 'end',
    hideBelow: 'md',
    cell: (line) => {
      const sku = skus.get(line.skuId);
      if (!sku) return <span className="text-ink-3">—</span>;
      const onHand = floorQty(fromBaseQty(sku, sku.stockQty, line.unit));
      const short = Number.isFinite(onHand) && onHand < line.qty;
      return (
        <span className={short ? 'inline-flex items-center gap-1 font-medium whitespace-nowrap text-warn' : 'whitespace-nowrap'} title={short ? tr(t.shortLine) : undefined}>
          {short ? <TriangleAlert className="size-3.5 shrink-0" aria-label={tr(t.shortLine)} /> : null}
          <span>
            <span className="num">{Number.isFinite(onHand) ? qtyText(onHand) : qtyText(sku.stockQty)}</span>{' '}
            <span className={short ? undefined : 'text-ink-2'}>{tr(unitLabels[Number.isFinite(onHand) ? line.unit : sku.baseUnit])}</span>
          </span>
        </span>
      );
    },
  };

  return (
    <>
      <PageHeader
        title={tr(t.title, { number: quotation.number })}
        back={{ to: path('sales?tab=quotations'), label: tr(m.backToSales) }}
        meta={
          <>
            <QuotationBadge quotation={quotation} />
            {customer ? <span>{L(customer)}</span> : null}
            <span className="tabular">{date(quotation.date)}</span>
          </>
        }
        actions={
          <>
            <Button icon={Printer} onClick={() => setPrintOpen(true)}>
              {tr(common.print)}
            </Button>
            {canSell ? (
              <LinkButton to={path(`sales/quotations/new?from=${quotation.id}`)} icon={Copy}>
                {tr(m.duplicate)}
              </LinkButton>
            ) : null}
            {canSell && (live || status === 'expired') ? (
              <LinkButton to={path(`sales/quotations/new?edit=${quotation.id}`)} icon={Pencil}>
                {tr(status === 'expired' ? t.extend : t.revise)}
              </LinkButton>
            ) : null}
            {canSell && (live || status === 'expired') ? (
              <Button variant="danger" icon={XCircle} onClick={() => { setReason(''); setRejectOpen(true); }}>
                {tr(t.rejectAction)}
              </Button>
            ) : null}
            {canSell && live ? (
              <Button variant={status === 'sent' ? 'primary' : 'outline'} icon={FileCheck2} onClick={() => setAcceptOpen(true)} data-testid="accept-quotation">
                {tr(m.acceptWithLpo)}
              </Button>
            ) : null}
            {canSell && status === 'draft' ? (
              <Button variant="primary" icon={Send} onClick={send} data-testid="send-quotation">
                {tr(m.sendQuotation)}
              </Button>
            ) : null}
            {order ? (
              <LinkButton to={path(`sales/orders/${order.id}`)} variant="primary">
                {tr(m.openOrder)}
              </LinkButton>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        {status === 'expired' ? <Alert tone="warn">{tr(errorMessage('quotation_expired'))}</Alert> : null}
        {status === 'draft' ? <Alert tone="info">{tr(t.draftNote)}</Alert> : null}
        {status === 'accepted' && order ? (
          <Alert
            tone="good"
            action={
              <Link to={path(`sales/orders/${order.id}`)} className="num font-medium text-accent-ink hover:underline">
                {order.number}
              </Link>
            }
          >
            {tr(t.acceptedNote)}
          </Alert>
        ) : null}
        {status === 'rejected' ? (
          <Alert tone="bad">
            {tr(t.rejectedNote)}
            {quotation.rejectionReason ? <span dir="auto"> {reasonText(quotation, 'rejectionReason', lang)}</span> : null}
          </Alert>
        ) : null}

        <div className="grid items-start gap-4 xl:grid-cols-3">
          <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
            <Panel title={tr(m.lines)} padding="none">
              <LinesTable caption={tr(m.lines)} lines={quotation.lines} extraColumns={live ? [stockColumn] : []} />
              <div className="border-t border-line p-4">
                <TotalsBlock totals={quotation.totals} className="sm:ms-auto sm:w-80" />
              </div>
            </Panel>
            {quotation.notes ? (
              <Panel title={tr(t.notes)}>
                <div className="flex flex-col gap-2 text-sm text-ink-2">
                  {quotation.notes.split('\n').map((line, index) => (
                    <p key={index} dir="auto">
                      {line}
                    </p>
                  ))}
                </div>
              </Panel>
            ) : null}
          </div>

          <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
            <Panel title={tr(common.customer)}>
              {customer ? (
                <CustomerCard customer={customer} {...(credit ? { credit } : {})} withDocument={live} exceedNote={tr(m.exceedOnAccept)} />
              ) : (
                <p className="text-sm text-ink-2">—</p>
              )}
            </Panel>
            <Panel title={tr(t.details)}>
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(t.quotationDate), value: <span className="tabular">{date(quotation.date)}</span> },
                  {
                    label: tr(vocab.validUntil),
                    value: live || status === 'expired' ? <ExpiryBadge date={quotation.validUntil} showDate warnDays={7} criticalDays={2} size="sm" /> : <span className="tabular">{date(quotation.validUntil)}</span>,
                  },
                  { label: tr(m.preparedBy), value: author ? (lang === 'ar' ? author.name_ar : author.name_en) : <span className="num">{quotation.createdBy}</span> },
                  ...(quotation.sentAt ? [{ label: tr(t.sentAt), value: <span className="tabular">{dateTime(quotation.sentAt)}</span> }] : []),
                  ...(quotation.decidedAt ? [{ label: tr(t.decidedAt), value: <span className="tabular">{dateTime(quotation.decidedAt)}</span> }] : []),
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
                      ]
                    : []),
                  ...(quotation.rejectionReason ? [{ label: tr(t.reason), value: <span dir="auto">{reasonText(quotation, 'rejectionReason', lang)}</span> }] : []),
                ]}
              />
            </Panel>
          </div>
        </div>
      </div>

      <AcceptQuotationDialog
        open={acceptOpen}
        onClose={() => setAcceptOpen(false)}
        quotation={quotation}
        onAccepted={(created) => navigate(path(`sales/orders/${created.id}`))}
      />

      <Modal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title={tr(t.rejectTitle, { number: quotation.number })}
        description={tr(t.rejectBody)}
        footer={
          <>
            <Button onClick={() => setRejectOpen(false)}>{tr(common.cancel)}</Button>
            <Button variant="danger" icon={XCircle} onClick={reject} data-testid="reject-confirm">
              {tr(t.rejectAction)}
            </Button>
          </>
        }
      >
        <Field label={tr(t.rejectReason)} hint={tr(t.rejectReasonHint)}>
          <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} maxLength={300} />
        </Field>
      </Modal>

      <PrintPreview open={printOpen} onClose={() => setPrintOpen(false)} title={tr(t.printTitle, { number: quotation.number })} fileName={quotation.number}>
        <QuotationDocument quotation={quotation} customer={customer} />
      </PrintPreview>
    </>
  );
}
