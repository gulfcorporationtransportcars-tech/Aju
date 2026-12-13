/**
 * Purchase order — `purchase-orders/:id`. The order's lines with ordered / received / outstanding quantities,
 * its place in the flow (draft → approval → receipt), the approval trail, the goods received notes and supplier
 * bills raised against it, the actions the signed-in role may take, and the printable "Purchase Order — أمر شراء".
 */
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Ban,
  CircleCheck,
  CircleX,
  FilePen,
  FileSearch,
  Hourglass,
  PackageCheck,
  PackageOpen,
  Pencil,
  Printer,
  Scale,
  Send,
  ThumbsUp,
  type LucideIcon,
} from 'lucide-react';
import { daysBetween, todayISO } from '@/core/date';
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
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  StatusPipeline,
  type Column,
  type PipelineStep,
  type Tone,
} from '@/core/ui';
import {
  purchaseOrderReceipt,
  purchaseOrderStatusLabels,
  stockStatus,
  stockStatusLabels,
  unitLabels,
  useConstruction,
  vocab,
  type Grn,
  type PurchaseOrderLine,
} from '@/sectors/construction/data';
import { BillStatusBadge, ItemCell, LateBadge, PoStatusBadge, Qty, SupplierName } from './components/bits';
import { PurchaseOrderDocument } from './components/documents';
import { usePoFlow } from './components/PoFlow';
import { PurchaseOrderFormModal } from './components/PurchaseOrderFormModal';
import { ReceiveGoodsModal } from './components/ReceiveGoodsModal';
import { useDayCount, usePermissions, useUserName } from './hooks';
import { indexById, isReceivable, lineOutstanding, poDisplayStatus, qtyText } from './lib';
import { m } from './messages';

const t = defineMessages({
  pageTitle: { en: 'Purchase order {number}', ar: 'أمر الشراء {number}' },
  flowLabel: { en: 'Progress of the order', ar: 'مراحل أمر الشراء' },
  stepDraft: { en: 'Draft', ar: 'مسودة' },
  stepApproval: { en: 'Approval', ar: 'الاعتماد' },
  stepApproved: { en: 'Approved', ar: 'معتمد' },
  stepReceiving: { en: 'Receiving', ar: 'الاستلام' },
  stepReceived: { en: 'Received', ar: 'مستلَم' },
  stepWaiting: { en: 'With the manager', ar: 'لدى المدير' },
  linesTitle: { en: 'Order lines', ar: 'بنود الأمر' },
  ordered: { en: 'Ordered', ar: 'المطلوب' },
  received: { en: 'Received', ar: 'المستلَم' },
  outstanding: { en: 'Outstanding', ar: 'المتبقي' },
  stockNow: { en: 'Stock now', ar: 'المخزون الآن' },
  summary: { en: 'Order summary', ar: 'ملخص الأمر' },
  receivedValue: { en: 'Received so far', ar: 'قيمة المستلَم' },
  outstandingValue: { en: 'Still to arrive', ar: 'قيمة المتبقي' },
  receivedShare: { en: 'Share of the order received', ar: 'نسبة المستلَم من الأمر' },
  trail: { en: 'Approval trail', ar: 'سجل الاعتماد' },
  created: { en: 'Drafted by {name}', ar: 'أعدّه {name}' },
  submitted: { en: 'Submitted for approval', ar: 'أُرسل للاعتماد' },
  approved: { en: 'Approved by {name}', ar: 'اعتمده {name}' },
  rejected: { en: 'Rejected by {name}', ar: 'رفضه {name}' },
  cancelled: { en: 'Cancelled', ar: 'أُلغي' },
  goodsIn: { en: '{grn} received by {name}', ar: 'استلم {name} بضاعة الإشعار {grn}' },
  closedShort: { en: 'Closed with the balance dropped', ar: 'أُقفل مع إسقاط المتبقي' },
  awaitingManager: { en: 'Waiting for the division manager’s decision.', ar: 'بانتظار قرار مدير القطاع.' },
  awaitingManagerSelf: { en: 'This order is waiting for your decision.', ar: 'هذا الأمر بانتظار قرارك.' },
  draftNote: { en: 'Still a draft. Submit it for approval when it is ready.', ar: 'ما زال مسودة. أرسله للاعتماد عند اكتماله.' },
  rejectedTitle: { en: 'Rejected by the manager', ar: 'رفضه المدير' },
  cancelledTitle: { en: 'This order was cancelled', ar: 'أُلغي هذا الأمر' },
  closedShortTitle: { en: 'Closed with quantities not delivered', ar: 'أُقفل وبعض الكميات لم تورَّد' },
  lateTitle: { en: 'Delivery is {days} late', ar: 'التوريد متأخر {days}' },
  lateBody: { en: 'Expected on {date}. Chase the supplier or close the order with its balance dropped.', ar: 'كان متوقعاً في {date}. تابع المورّد أو أقفل الأمر مع إسقاط المتبقي.' },
  receipts: { en: 'Goods received and bills', ar: 'إشعارات الاستلام والفواتير' },
  receiptsEmpty: { en: 'Nothing has been received on this order yet.', ar: 'لم يُستلم شيء على هذا الأمر بعد.' },
  receiptsEmptyApproved: { en: 'Receive the delivery when it reaches the warehouse.', ar: 'استلم التوريد عند وصوله إلى المستودع.' },
  bill: { en: 'Supplier bill', ar: 'فاتورة المورّد' },
  notes: { en: 'Notes to the supplier', ar: 'ملاحظات للمورّد' },
  printTitle: { en: 'Purchase order {number}', ar: 'أمر الشراء {number}' },
  backToRegister: { en: 'Back to purchase orders', ar: 'العودة إلى أوامر الشراء' },
});

interface TrailEntry {
  icon: LucideIcon;
  tone: Tone;
  title: string;
  when: string;
  detail?: string;
}

const TRAIL_TONE: Record<Tone, string> = {
  neutral: 'bg-sunken text-ink-2',
  accent: 'bg-accent-soft text-accent-ink',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
};

export default function PurchaseOrderPage() {
  const { id } = useParams();
  const { tr, date, dateTime, num } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const { canPurchase, canApprove, canReceive, canPay } = usePermissions();
  const userName = useUserName();
  const dayCount = useDayCount();
  const flow = usePoFlow();

  const order = data.purchaseOrders.find((o) => o.id === id);
  useDocumentTitle(order ? tr(t.pageTitle, { number: order.number }) : tr(m.notFoundTitle));

  const [editing, setEditing] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [printing, setPrinting] = useState(false);

  const skus = useMemo(() => indexById(data.skus), [data.skus]);
  const grns = useMemo(
    () => (order ? data.grns.filter((grn) => grn.purchaseOrderId === order.id).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)) : []),
    [data.grns, order],
  );
  const bills = useMemo(() => indexById(data.supplierBills), [data.supplierBills]);

  if (!order) {
    return (
      <>
        <PageHeader title={tr(m.notFoundTitle)} back={{ to: path('purchase-orders'), label: tr(m.backToOrders) }} />
        <Panel>
          <EmptyState
            icon={FileSearch}
            title={tr(m.notFoundTitle)}
            description={tr(m.notFoundBody)}
            action={
              <LinkButton to={path('purchase-orders')} variant="primary">
                {tr(t.backToRegister)}
              </LinkButton>
            }
          />
        </Panel>
      </>
    );
  }

  const supplier = data.suppliers.find((s) => s.id === order.supplierId);
  const receipt = purchaseOrderReceipt(order);
  const status = poDisplayStatus(order);
  const today = todayISO();
  const daysLate = isReceivable(order) ? daysBetween(order.expectedDate, today) : 0;

  /* ------------------------------- pipeline ------------------------------ */

  const steps: PipelineStep[] = [
    { id: 'draft', label: tr(t.stepDraft), caption: date(order.date), icon: FilePen },
    {
      id: 'pending_approval',
      label: tr(t.stepApproval),
      icon: Hourglass,
      ...(order.submittedAt ? { caption: date(order.submittedAt) } : {}),
    },
    { id: 'approved', label: tr(t.stepApproved), icon: ThumbsUp, ...(order.approvedAt ? { caption: date(order.approvedAt) } : {}) },
    {
      id: 'partially_received',
      label: tr(t.stepReceiving),
      icon: PackageOpen,
      ...(grns.length > 0 ? { caption: `${num(receipt.receivedPct)}%` } : {}),
    },
    {
      id: 'received',
      label: tr(t.stepReceived),
      icon: PackageCheck,
      ...(order.status === 'received' && grns.length > 0 ? { caption: date(grns[grns.length - 1]!.date) } : {}),
    },
  ];
  // A cancelled order stops where it was: after approval, at the approval step (rejected or withdrawn), or as a draft.
  const stoppedAt = order.approvedAt ? 'approved' : order.submittedAt ? 'pending_approval' : 'draft';
  const current = order.status === 'cancelled' ? stoppedAt : order.status;
  const pipelineTone: Tone = order.status === 'cancelled' ? 'bad' : order.status === 'received' ? 'good' : 'accent';

  /* --------------------------------- trail -------------------------------- */

  const trail: TrailEntry[] = [
    { icon: FilePen, tone: 'neutral', title: tr(t.created, { name: userName(order.createdBy) }), when: dateTime(order.createdAt) },
  ];
  if (order.submittedAt) trail.push({ icon: Send, tone: 'info', title: tr(t.submitted), when: dateTime(order.submittedAt) });
  if (order.approvedAt) {
    trail.push({ icon: ThumbsUp, tone: 'good', title: tr(t.approved, { name: userName(order.approvedBy) }), when: dateTime(order.approvedAt) });
  }
  for (const grn of grns) {
    trail.push({
      icon: PackageCheck,
      tone: 'accent',
      title: tr(t.goodsIn, { grn: grn.number, name: userName(grn.receivedBy) }),
      when: dateTime(grn.receivedAt),
    });
  }
  if (status === 'rejected') {
    trail.push({
      icon: CircleX,
      tone: 'bad',
      title: tr(t.rejected, { name: userName(order.rejectedBy) }),
      when: dateTime(order.cancelledAt),
      ...(order.rejectionReason ? { detail: order.rejectionReason } : {}),
    });
  } else if (status === 'cancelled') {
    trail.push({
      icon: Ban,
      tone: 'neutral',
      title: tr(t.cancelled),
      when: dateTime(order.cancelledAt),
      ...(order.cancelledReason ? { detail: order.cancelledReason } : {}),
    });
  }
  if (order.shortCloseReason) {
    trail.push({ icon: CircleCheck, tone: 'warn', title: tr(t.closedShort), when: '', detail: order.shortCloseReason });
  }

  /* --------------------------------- lines -------------------------------- */

  const lineColumns: Column<PurchaseOrderLine>[] = [
    { key: 'no', header: '#', cell: (_line, index) => <span className="num text-ink-2">{index + 1}</span>, className: 'w-8' },
    {
      key: 'item',
      header: tr(m.item),
      cell: (line) => <ItemCell line={line} />,
    },
    { key: 'ordered', header: tr(t.ordered), align: 'end', cell: (line) => <Qty value={line.qty} unit={line.unit} /> },
    {
      key: 'received',
      header: tr(t.received),
      align: 'end',
      cell: (line) => <span className="num">{qtyText(line.receivedQty)}</span>,
    },
    {
      key: 'outstanding',
      header: tr(t.outstanding),
      align: 'end',
      cell: (line) => {
        const outstanding = order.status === 'cancelled' || order.status === 'received' ? 0 : lineOutstanding(line);
        return outstanding > 0 ? <span className="num font-medium text-ink">{qtyText(outstanding)}</span> : <span className="text-ink-3">—</span>;
      },
    },
    {
      key: 'stock',
      header: tr(t.stockNow),
      align: 'end',
      hideBelow: 'lg',
      cell: (line) => {
        const sku = skus.get(line.skuId);
        if (!sku) return <span className="text-ink-3">—</span>;
        const level = stockStatus(sku);
        return (
          <span className={level === 'ok' ? undefined : 'text-warn'} title={level === 'ok' ? undefined : tr(stockStatusLabels[level])}>
            <Qty value={sku.stockQty} unit={sku.baseUnit} />
          </span>
        );
      },
    },
    {
      key: 'cost',
      header: tr(m.unitCost),
      align: 'end',
      cell: (line) => (
        <span className="whitespace-nowrap">
          <Money value={line.unitCost} plain />
          <span className="ms-1 text-[13px] text-ink-2">{tr(m.perUnit, { unit: tr(unitLabels[line.unit]) })}</span>
        </span>
      ),
      hideBelow: 'md',
    },
    {
      key: 'amount',
      header: tr(m.amountOmr),
      align: 'end',
      cell: (line) => <Money value={line.amount} plain strong />,
      footer: <Money value={order.subtotal} plain />,
    },
  ];

  const grnColumns: Column<Grn>[] = [
    {
      key: 'number',
      header: tr(m.grnNumber),
      cell: (grn) => (
        <Link to={path(`grn?grn=${grn.id}`)} className="num font-medium whitespace-nowrap text-accent-ink hover:underline">
          {grn.number}
        </Link>
      ),
    },
    { key: 'date', header: tr(m.receiptDate), cell: (grn) => <span className="tabular whitespace-nowrap">{date(grn.date)}</span> },
    { key: 'invoice', header: tr(vocab.supplierInvoiceNo), cell: (grn) => <span className="num">{grn.supplierInvoiceNo}</span>, hideBelow: 'md' },
    { key: 'by', header: tr(m.receivedBy), cell: (grn) => userName(grn.receivedBy), hideBelow: 'lg' },
    {
      key: 'total',
      header: tr(m.totalOmr),
      align: 'end',
      cell: (grn) => <Money value={grn.total} plain />,
      footer: <Money value={grns.reduce((sum, grn) => sum + grn.total, 0)} plain />,
    },
    {
      key: 'bill',
      header: tr(t.bill),
      cell: (grn) => {
        const bill = bills.get(grn.billId);
        if (!bill) return <span className="text-ink-3">—</span>;
        return (
          <div className="flex flex-wrap items-center gap-2">
            {canPay ? (
              <Link to={path(`payables?bill=${bill.id}`)} className="num text-accent-ink hover:underline">
                {bill.number}
              </Link>
            ) : (
              <span className="num">{bill.number}</span>
            )}
            <BillStatusBadge bill={bill} size="sm" />
          </div>
        );
      },
    },
  ];

  /* -------------------------------- actions ------------------------------- */

  const actions = (
    <>
      <Button icon={Printer} onClick={() => setPrinting(true)} data-testid="po-print">
        {tr(common.print)}
      </Button>
      {order.status === 'draft' && canPurchase ? (
        <>
          <Button icon={Pencil} onClick={() => setEditing(true)} data-testid="po-edit">
            {tr(m.editPo)}
          </Button>
          <Button variant="primary" icon={Send} flipIcon onClick={() => flow.ask('submit', order.id)} data-testid="po-submit">
            {tr(m.submitForApproval)}
          </Button>
        </>
      ) : null}
      {order.status === 'pending_approval' && canApprove ? (
        <>
          <Button variant="danger" icon={CircleX} onClick={() => flow.ask('reject', order.id)} data-testid="po-reject">
            {tr(m.reject)}
          </Button>
          <Button variant="primary" icon={ThumbsUp} onClick={() => flow.ask('approve', order.id)} data-testid="po-approve">
            {tr(m.approve)}
          </Button>
        </>
      ) : null}
      {order.status === 'partially_received' && canPurchase ? (
        <Button icon={CircleCheck} onClick={() => flow.ask('close', order.id)} data-testid="po-close">
          {tr(m.closeShort)}
        </Button>
      ) : null}
      {isReceivable(order) && canReceive ? (
        <Button variant="primary" icon={PackageCheck} onClick={() => setReceiving(true)} data-testid="po-receive">
          {tr(m.receiveGoods)}
        </Button>
      ) : null}
      {(order.status === 'draft' || order.status === 'pending_approval' || order.status === 'approved') && canPurchase ? (
        <Button variant="ghost" icon={Ban} onClick={() => flow.ask('cancel', order.id)} data-testid="po-cancel">
          {tr(m.cancelOrder)}
        </Button>
      ) : null}
    </>
  );

  return (
    <>
      <PageHeader
        title={<span className="num">{order.number}</span>}
        back={{ to: path('purchase-orders'), label: tr(m.backToOrders) }}
        meta={
          <>
            <PoStatusBadge order={order} />
            <SupplierName supplier={supplier} link={canPurchase} className="font-medium" />
            <LateBadge days={daysLate} size="md" />
          </>
        }
        actions={actions}
      />

      <div className="flex flex-col gap-4">
        <Panel>
          <StatusPipeline steps={steps} current={current} label={tr(t.flowLabel)} tone={pipelineTone} />
        </Panel>

        {status === 'rejected' ? (
          <Alert tone="bad" title={tr(t.rejectedTitle)}>
            <bdi>{order.rejectionReason}</bdi>
          </Alert>
        ) : status === 'cancelled' ? (
          <Alert tone="info" icon={Ban} title={tr(t.cancelledTitle)}>
            <bdi>{order.cancelledReason}</bdi>
          </Alert>
        ) : order.status === 'pending_approval' ? (
          <Alert tone="warn" icon={Hourglass}>
            {tr(canApprove ? t.awaitingManagerSelf : t.awaitingManager)}
          </Alert>
        ) : order.status === 'draft' && canPurchase ? (
          <Alert tone="info">{tr(t.draftNote)}</Alert>
        ) : daysLate > 0 ? (
          <Alert tone="bad" title={tr(t.lateTitle, { days: dayCount(daysLate) })}>
            {tr(t.lateBody, { date: date(order.expectedDate) })}
          </Alert>
        ) : order.shortCloseReason ? (
          <Alert tone="warn" title={tr(t.closedShortTitle)}>
            <bdi>{order.shortCloseReason}</bdi>
          </Alert>
        ) : null}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-4">
            <Panel title={tr(t.linesTitle)} padding="none">
              <DataTable bare caption={tr(t.linesTitle)} columns={lineColumns} rows={order.lines} rowKey={(line) => line.id} pageSize={0} />
            </Panel>

            <Panel
              title={tr(t.receipts)}
              padding="none"
              actions={
                isReceivable(order) && canReceive ? (
                  <Button size="sm" icon={PackageCheck} onClick={() => setReceiving(true)}>
                    {tr(m.receiveGoods)}
                  </Button>
                ) : undefined
              }
            >
              {grns.length > 0 ? (
                <DataTable bare caption={tr(t.receipts)} columns={grnColumns} rows={grns} rowKey={(grn) => grn.id} pageSize={0} />
              ) : (
                <EmptyState
                  icon={PackageOpen}
                  title={tr(t.receiptsEmpty)}
                  description={isReceivable(order) && canReceive ? tr(t.receiptsEmptyApproved) : undefined}
                />
              )}
            </Panel>
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <Panel title={tr(t.summary)}>
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(common.supplier), value: <SupplierName supplier={supplier} link={canPurchase} /> },
                  { label: tr(m.orderDate), value: <span className="tabular">{date(order.date)}</span> },
                  { label: tr(vocab.expectedDate), value: <span className="tabular">{date(order.expectedDate)}</span> },
                  {
                    label: tr(vocab.paymentTerms),
                    value: supplier ? (supplier.paymentTermsDays > 0 ? tr(m.terms, { days: dayCount(supplier.paymentTermsDays) }) : tr(m.termsCash)) : '—',
                  },
                  { label: tr(common.status), value: tr(status === 'rejected' ? common.rejected : purchaseOrderStatusLabels[status]) },
                  { label: tr(common.subtotal), value: <Money value={order.subtotal} /> },
                  { label: tr(m.inputVatPlain), value: <Money value={order.vat} /> },
                  { label: tr(m.totalInclVat), value: <Money value={order.total} strong /> },
                  ...(order.status !== 'draft' && order.status !== 'pending_approval' && order.status !== 'cancelled'
                    ? [
                        { label: tr(t.receivedValue), value: <Money value={receipt.receivedValue} /> },
                        { label: tr(t.outstandingValue), value: <Money value={receipt.outstandingValue} /> },
                      ]
                    : []),
                ]}
              />
              {supplier && !supplier.vatRegistered ? <p className="mt-2 text-[13px] text-ink-2">{tr(m.noVatSupplier)}</p> : null}
              {order.status !== 'draft' && order.status !== 'pending_approval' && order.status !== 'cancelled' ? (
                <ProgressBar
                  className="mt-3"
                  value={receipt.receivedPct}
                  label={tr(t.receivedShare)}
                  showValue
                  tone={receipt.receivedPct >= 100 ? 'good' : 'accent'}
                />
              ) : null}
              {supplier && canPurchase ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <LinkButton size="sm" to={path(`price-comparison?sku=${order.lines[0]?.skuId ?? ''}`)} icon={Scale}>
                    {tr(m.comparePrices)}
                  </LinkButton>
                </div>
              ) : null}
            </Panel>

            <Panel title={tr(t.trail)}>
              <ol className="flex flex-col gap-4">
                {trail.map((entry, index) => (
                  <li key={index} className="flex gap-3">
                    <span className={`grid size-7 shrink-0 place-items-center rounded-full ${TRAIL_TONE[entry.tone]}`}>
                      <entry.icon className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{entry.title}</p>
                      {entry.when ? <p className="tabular text-[13px] text-ink-2">{entry.when}</p> : null}
                      {entry.detail ? (
                        <p className="mt-1 text-[13px] text-ink-2" dir="auto">
                          {entry.detail}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </Panel>

            {order.notes ? (
              <Panel title={tr(t.notes)}>
                <p className="text-sm whitespace-pre-line text-ink" dir="auto">
                  {order.notes}
                </p>
              </Panel>
            ) : null}
          </div>
        </div>
      </div>

      {canPurchase && order.status === 'draft' ? <PurchaseOrderFormModal open={editing} onClose={() => setEditing(false)} order={order} /> : null}
      <ReceiveGoodsModal open={receiving} onClose={() => setReceiving(false)} orderId={order.id} />
      <PrintPreview open={printing} onClose={() => setPrinting(false)} title={tr(t.printTitle, { number: order.number })} fileName={order.number}>
        <PurchaseOrderDocument order={order} supplier={supplier} />
      </PrintPreview>
      {flow.dialogs}
    </>
  );
}
