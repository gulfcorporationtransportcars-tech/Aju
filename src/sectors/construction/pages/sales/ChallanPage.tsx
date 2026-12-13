/**
 * Delivery challan (dispatch note) — `sales/challans/:id`. What left the warehouse, on which vehicle, with
 * which driver and who received it. Prints the bilingual "Delivery Challan — إشعار تسليم" with the
 * receiver's signature box and no prices.
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Printer, ReceiptText } from 'lucide-react';
import { findUser, useHasRole } from '@/core/auth';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { PrintPreview } from '@/core/print';
import { Alert, Badge, Button, DataTable, KeyValue, PageHeader, Panel, type Column } from '@/core/ui';
import { CAN, unitLabels, useConstruction, vocab, type ChallanLine } from '@/sectors/construction/data';
import { DocumentNotFound } from './components/DocumentNotFound';
import { ChallanDocument } from './components/documents';
import { InvoiceDialog } from './components/InvoiceDialog';
import { qtyText } from './lib';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Delivery challan {number}', ar: 'إشعار التسليم {number}' },
  delivered: { en: 'Goods delivered', ar: 'البضاعة المسلَّمة' },
  qtyDelivered: { en: 'Quantity delivered', ar: 'الكمية المسلَّمة' },
  inBaseUnit: { en: 'In stock units', ar: 'بوحدة المخزون' },
  dispatch: { en: 'Dispatch', ar: 'بيانات التسليم' },
  dispatchedAt: { en: 'Left the warehouse', ar: 'وقت الخروج من المستودع' },
  dispatchedBy: { en: 'Dispatched by', ar: 'صرفه' },
  references: { en: 'References', ar: 'المراجع' },
  awaitingInvoiceNote: { en: 'This delivery has not been invoiced yet.', ar: 'لم تصدر فاتورة لهذا التسليم بعد.' },
  stockNote: {
    en: 'Stock was deducted when this challan was created. The printed challan carries no prices.',
    ar: 'خُصمت الكميات من المخزون عند إنشاء هذا الإشعار. النسخة المطبوعة لا تتضمن أسعاراً.',
  },
  printTitle: { en: 'Delivery challan {number}', ar: 'إشعار التسليم {number}' },
});

export default function ChallanPage() {
  const { id } = useParams();
  const { tr, L, date, dateTime, lang } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const data = useConstruction();
  const canSell = useHasRole(CAN.sell);
  const challan = data.challans.find((c) => c.id === id);
  useDocumentTitle(challan ? tr(t.title, { number: challan.number }) : tr(vocab.deliveryChallan));

  const [printOpen, setPrintOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  if (!challan) return <DocumentNotFound title={tr(vocab.deliveryChallan)} backTo="sales?tab=challans" />;

  const order = data.salesOrders.find((o) => o.id === challan.salesOrderId);
  const customer = data.customers.find((c) => c.id === challan.customerId);
  const invoice = challan.invoiceId ? data.invoices.find((i) => i.id === challan.invoiceId) : undefined;
  const skus = new Map(data.skus.map((sku) => [sku.id, sku]));
  const dispatcher = findUser(challan.createdBy);
  const canInvoice = canSell && !invoice && order && order.status !== 'cancelled';

  const columns: Column<ChallanLine>[] = [
    { key: 'no', header: '#', cell: (_line, index) => <span className="num text-ink-2">{index + 1}</span>, className: 'w-8' },
    {
      key: 'item',
      header: tr(m.item),
      cell: (line) => (
        <div className="min-w-40">
          <p className="font-medium text-ink">{L(line)}</p>
          <Link to={path(`catalog/${line.skuId}`)} className="num text-[13px] text-accent-ink hover:underline">
            {line.skuCode}
          </Link>
        </div>
      ),
    },
    {
      key: 'qty',
      header: tr(t.qtyDelivered),
      align: 'end',
      cell: (line) => (
        <span className="whitespace-nowrap">
          <span className="num font-medium">{qtyText(line.qty)}</span> <span className="text-ink-2">{tr(unitLabels[line.unit])}</span>
        </span>
      ),
    },
    {
      key: 'base',
      header: tr(t.inBaseUnit),
      align: 'end',
      hideBelow: 'sm',
      cell: (line) => {
        const sku = skus.get(line.skuId);
        return (
          <span className="whitespace-nowrap text-ink-2">
            <span className="num">{qtyText(line.baseQty)}</span> {sku ? tr(unitLabels[sku.baseUnit]) : ''}
          </span>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(t.title, { number: challan.number })}
        back={{ to: path('sales?tab=challans'), label: tr(m.backToSales) }}
        meta={
          <>
            {invoice ? <Badge tone="good">{tr(m.invoiced)}</Badge> : <Badge tone="warn">{tr(m.awaitingInvoice)}</Badge>}
            {customer ? <span>{L(customer)}</span> : null}
            <span className="tabular">{date(challan.date)}</span>
          </>
        }
        actions={
          <>
            {canInvoice ? (
              <Button variant="outline" icon={ReceiptText} onClick={() => setInvoiceOpen(true)} data-testid="create-invoice">
                {tr(m.createInvoice)}
              </Button>
            ) : null}
            <Button variant="primary" icon={Printer} onClick={() => setPrintOpen(true)} data-testid="print-challan">
              {tr(common.print)}
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        {!invoice && order?.status !== 'cancelled' ? <Alert tone="info">{tr(t.awaitingInvoiceNote)}</Alert> : null}

        <div className="grid items-start gap-4 xl:grid-cols-3">
          <Panel title={tr(t.delivered)} subtitle={tr(t.stockNote)} padding="none" className="xl:col-span-2">
            <DataTable bare caption={tr(t.delivered)} columns={columns} rows={challan.lines} rowKey={(line) => line.orderLineId} pageSize={0} />
          </Panel>

          <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
            <Panel title={tr(t.dispatch)}>
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(vocab.vehiclePlate), value: <span className="num font-medium">{challan.vehiclePlate}</span> },
                  { label: tr(vocab.driver), value: <span dir="auto">{challan.driverName}</span> },
                  { label: tr(vocab.receiver), value: <span dir="auto">{challan.receiverName}</span> },
                  { label: tr(t.dispatchedAt), value: <span className="tabular">{dateTime(challan.dispatchedAt)}</span> },
                  { label: tr(t.dispatchedBy), value: dispatcher ? (lang === 'ar' ? dispatcher.name_ar : dispatcher.name_en) : challan.createdBy },
                  ...(challan.notes ? [{ label: tr(common.notes), value: <span dir="auto">{challan.notes}</span> }] : []),
                ]}
              />
            </Panel>
            <Panel title={tr(t.references)}>
              <KeyValue
                columns={1}
                dense
                items={[
                  {
                    label: tr(vocab.salesOrder),
                    value: order ? (
                      <Link to={path(`sales/orders/${order.id}`)} className="num font-medium text-accent-ink hover:underline">
                        {order.number}
                      </Link>
                    ) : (
                      '—'
                    ),
                  },
                  { label: tr(vocab.lpoNumber), value: order?.lpoNumber ? <span className="num">{order.lpoNumber}</span> : <span className="text-ink-3">{tr(m.notSet)}</span> },
                  {
                    label: tr(common.customer),
                    value:
                      customer && canSell && !customer.walkIn ? (
                        <Link to={path(`customers?customer=${customer.id}`)} className="font-medium text-accent-ink hover:underline">
                          {L(customer)}
                        </Link>
                      ) : (
                        L(customer)
                      ),
                  },
                  {
                    label: tr(vocab.taxInvoice),
                    value: invoice ? (
                      canSell ? (
                        <Link to={path(`sales/invoices/${invoice.id}`)} className="num font-medium text-accent-ink hover:underline">
                          {invoice.number}
                        </Link>
                      ) : (
                        <span className="num">{invoice.number}</span>
                      )
                    ) : (
                      <span className="text-ink-3">{tr(m.awaitingInvoice)}</span>
                    ),
                  },
                ]}
              />
            </Panel>
          </div>
        </div>
      </div>

      {order && canInvoice ? (
        <InvoiceDialog
          open={invoiceOpen}
          onClose={() => setInvoiceOpen(false)}
          order={order}
          initialChallanIds={[challan.id]}
          onCreated={(created) => navigate(path(`sales/invoices/${created.id}`))}
        />
      ) : null}

      <PrintPreview open={printOpen} onClose={() => setPrintOpen(false)} title={tr(t.printTitle, { number: challan.number })} fileName={challan.number}>
        <ChallanDocument challan={challan} order={order} customer={customer} />
      </PrintPreview>
    </>
  );
}
