/**
 * Purchase orders register — `purchase-orders`. Every order with its status, supplier, dates, value and how much
 * of it has arrived; filter tabs with counts (`?status=`), the next step of each order as a row button, CSV
 * export, and the order form (`?new=1&supplier=…&items=…` opens it pre-filled from another screen).
 */
import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, ClipboardCheck, Hourglass, PackageCheck, Plus, Send, ShoppingCart, ThumbsUp, Truck } from 'lucide-react';
import { daysBetween, monthKey, todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { Button, DataTable, EmptyState, LinkButton, Money, PageHeader, Panel, ProgressBar, StatTile, Tabs, type Column, type TabItem } from '@/core/ui';
import {
  pendingPurchaseOrders,
  purchaseOrderReceipt,
  purchaseOrderStatusLabels,
  useConstruction,
  vocab,
  type PurchaseOrder,
} from '@/sectors/construction/data';
import { LateBadge, PoStatusBadge, SupplierName } from './components/bits';
import { usePoFlow } from './components/PoFlow';
import { PurchaseOrderFormModal } from './components/PurchaseOrderFormModal';
import { ReceiveGoodsModal } from './components/ReceiveGoodsModal';
import { useDayCount, usePermissions, useUrlState } from './hooks';
import { PO_FILTERS, csvAmount, indexById, isReceivable, matchesPoFilter, poDisplayStatus, readPoPrefill, type PoFilter } from './lib';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Purchase orders', ar: 'أوامر الشراء' },
  subtitle: {
    en: 'Orders to suppliers from draft to delivery. An order needs the manager’s approval before the warehouse can receive against it.',
    ar: 'أوامر الشراء للمورّدين من المسودة حتى التوريد. يلزم اعتماد المدير قبل أن يستلم المستودع بضاعة على الأمر.',
  },
  awaitingApproval: { en: 'Awaiting approval', ar: 'بانتظار الاعتماد' },
  awaitingApprovalHint: { en: '{value} incl. VAT', ar: '{value} شاملة الضريبة' },
  toReceive: { en: 'Awaiting delivery', ar: 'بانتظار التوريد' },
  toReceiveHint: { en: '{value} still to arrive', ar: '{value} لم تصل بعد' },
  lateDeliveries: { en: 'Late deliveries', ar: 'توريدات متأخرة' },
  lateHint: { en: 'Longest delay: {days}', ar: 'أطول تأخير: {days}' },
  onTime: { en: 'Every delivery is on schedule', ar: 'جميع التوريدات في موعدها' },
  orderedThisMonth: { en: 'Ordered this month', ar: 'المطلوب هذا الشهر' },
  ordersCount: { en: 'Orders: {n}', ar: 'عدد الأوامر: {n}' },
  nothingWaiting: { en: 'Nothing is waiting', ar: 'لا شيء قيد الانتظار' },
  filterLabel: { en: 'Filter orders by status', ar: 'تصفية الأوامر حسب الحالة' },
  tabToReceive: { en: 'To receive', ar: 'بانتظار الاستلام' },
  tabCancelled: { en: 'Cancelled or rejected', ar: 'ملغاة أو مرفوضة' },
  search: { en: 'Search by PO no., supplier or item', ar: 'ابحث برقم الأمر أو المورّد أو الصنف' },
  expected: { en: 'Expected', ar: 'التوريد المتوقع' },
  view: { en: 'Open', ar: 'فتح' },
  emptyTitle: { en: 'No purchase orders yet', ar: 'لا توجد أوامر شراء بعد' },
  emptyBody: { en: 'Raise the first order to a supplier to restock the warehouse.', ar: 'أنشئ أول أمر شراء لمورّد لتزويد المستودع.' },
  emptyFiltered: { en: 'No orders in this status', ar: 'لا توجد أوامر بهذه الحالة' },
  tableCaption: { en: 'Purchase orders', ar: 'أوامر الشراء' },
  csvReceivedPct: { en: 'Received %', ar: 'نسبة الاستلام %' },
});

const isFilter = (value: string | null): value is PoFilter => PO_FILTERS.includes(value as PoFilter);

export default function PurchaseOrdersPage() {
  const { tr, L, date, money, num } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const data = useConstruction();
  const { canPurchase, canApprove, canReceive } = usePermissions();
  const dayCount = useDayCount();
  const flow = usePoFlow();
  const [params, setUrl] = useUrlState();
  useDocumentTitle(tr(t.title));

  const statusParam = params.get('status');
  const filter: PoFilter = isFilter(statusParam) ? statusParam : 'all';
  const prefill = useMemo(() => (canPurchase ? readPoPrefill(params) : null), [params, canPurchase]);
  const [receiveId, setReceiveId] = useState<string | null>(null);
  const savedRef = useRef(false);

  const today = todayISO();
  const suppliers = useMemo(() => indexById(data.suppliers), [data.suppliers]);
  const orders = data.purchaseOrders;
  const rows = useMemo(() => orders.filter((order) => matchesPoFilter(order, filter)), [orders, filter]);
  const pending = useMemo(() => pendingPurchaseOrders(data, today), [data, today]);

  const awaitingApproval = pending.filter((row) => row.stage === 'awaiting_approval');
  const awaitingReceipt = pending.filter((row) => row.stage === 'awaiting_receipt');
  const late = awaitingReceipt.filter((row) => row.daysLate > 0);
  const longestDelay = late.reduce((max, row) => Math.max(max, row.daysLate), 0);
  const thisMonth = orders.filter((order) => order.status !== 'cancelled' && monthKey(order.date) === monthKey(today));

  const tabLabel: Record<PoFilter, string> = {
    all: tr(common.all),
    draft: tr(purchaseOrderStatusLabels.draft),
    pending_approval: tr(purchaseOrderStatusLabels.pending_approval),
    to_receive: tr(t.tabToReceive),
    received: tr(purchaseOrderStatusLabels.received),
    cancelled: tr(t.tabCancelled),
  };
  const tabs: TabItem<PoFilter>[] = PO_FILTERS.map((id) => ({
    id,
    label: tabLabel[id],
    badge: <span className="num">{orders.filter((order) => matchesPoFilter(order, id)).length}</span>,
    testId: `po-tab-${id}`,
  }));

  const nextStep = (order: PurchaseOrder) => {
    if (order.status === 'draft' && canPurchase) {
      return (
        <Button size="sm" variant="outline" icon={Send} flipIcon onClick={() => flow.ask('submit', order.id)}>
          {tr(common.submit)}
        </Button>
      );
    }
    if (order.status === 'pending_approval' && canApprove) {
      return (
        <Button size="sm" variant="primary" icon={ThumbsUp} onClick={() => flow.ask('approve', order.id)}>
          {tr(m.approve)}
        </Button>
      );
    }
    if (isReceivable(order) && canReceive) {
      return (
        <Button size="sm" variant="outline" icon={PackageCheck} onClick={() => setReceiveId(order.id)}>
          {tr(m.receive)}
        </Button>
      );
    }
    return (
      <LinkButton size="sm" variant="ghost" to={path(`purchase-orders/${order.id}`)}>
        {tr(t.view)}
      </LinkButton>
    );
  };

  const columns: Column<PurchaseOrder>[] = [
    {
      key: 'number',
      header: tr(m.poNumber),
      cell: (order) => <span className="num font-medium whitespace-nowrap text-ink">{order.number}</span>,
      sortValue: (order) => order.number,
    },
    {
      key: 'supplier',
      header: tr(common.supplier),
      cell: (order) => <SupplierName supplier={suppliers.get(order.supplierId)} link={false} className="block min-w-40" />,
      sortValue: (order) => L(suppliers.get(order.supplierId)),
    },
    {
      key: 'date',
      header: tr(m.orderDate),
      cell: (order) => <span className="tabular whitespace-nowrap">{date(order.date)}</span>,
      sortValue: (order) => order.date,
      hideBelow: 'md',
    },
    {
      key: 'expected',
      header: tr(t.expected),
      cell: (order) => (
        <div className="flex flex-col items-start gap-1">
          <span className="tabular whitespace-nowrap">{date(order.expectedDate)}</span>
          {isReceivable(order) ? <LateBadge days={daysBetween(order.expectedDate, today)} /> : null}
        </div>
      ),
      sortValue: (order) => order.expectedDate,
    },
    {
      key: 'status',
      header: tr(common.status),
      cell: (order) => <PoStatusBadge order={order} />,
      sortValue: (order) => poDisplayStatus(order),
    },
    {
      key: 'lines',
      header: tr(m.lines),
      align: 'end',
      cell: (order) => <span className="num">{order.lines.length}</span>,
      sortValue: (order) => order.lines.length,
      hideBelow: 'xl',
    },
    {
      key: 'value',
      header: tr(m.valueNetOmr),
      align: 'end',
      cell: (order) => <Money value={order.subtotal} plain />,
      sortValue: (order) => order.subtotal,
      footer: <Money value={rows.reduce((sum, order) => sum + order.subtotal, 0)} plain />,
    },
    {
      key: 'received',
      header: tr(m.receivedPct),
      cell: (order) => {
        if (order.status === 'draft' || order.status === 'pending_approval' || order.status === 'cancelled') return <span className="text-ink-3">—</span>;
        const receipt = purchaseOrderReceipt(order);
        return (
          <div className="flex min-w-28 items-center gap-2">
            <ProgressBar value={receipt.receivedPct} size="sm" tone={receipt.receivedPct >= 100 ? 'good' : 'accent'} className="flex-1" />
            <span className="num w-10 text-[13px] ltr:text-end rtl:text-start">{`${num(receipt.receivedPct)}%`}</span>
          </div>
        );
      },
      sortValue: (order) => purchaseOrderReceipt(order).receivedPct,
      hideBelow: 'lg',
    },
    { key: 'action', header: tr(m.nextAction), cell: nextStep },
  ];

  const closeForm = () => {
    // After a save the page has already moved on to the new order.
    if (!savedRef.current) setUrl({ new: null, supplier: null, items: null, sku: null, qty: null });
  };

  return (
    <>
      <PageHeader
        title={tr(t.title)}
        subtitle={tr(t.subtitle)}
        actions={
          <>
            {canReceive ? (
              <LinkButton to={path('grn')} icon={Truck}>
                {tr(vocab.grn)}
              </LinkButton>
            ) : null}
            {canPurchase ? (
              <Button variant="primary" icon={Plus} onClick={() => setUrl({ new: '1' })} data-testid="po-new">
                {tr(m.newPo)}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={tr(t.awaitingApproval)}
            value={awaitingApproval.length}
            hint={
              awaitingApproval.length > 0
                ? tr(t.awaitingApprovalHint, { value: money(awaitingApproval.reduce((sum, row) => sum + row.order.total, 0)) })
                : tr(t.nothingWaiting)
            }
            icon={Hourglass}
            tone={awaitingApproval.length > 0 ? 'warn' : undefined}
            onClick={() => setUrl({ status: 'pending_approval' })}
          />
          <StatTile
            label={tr(t.toReceive)}
            value={awaitingReceipt.length}
            hint={
              awaitingReceipt.length > 0
                ? tr(t.toReceiveHint, { value: money(awaitingReceipt.reduce((sum, row) => sum + row.outstandingValue, 0)) })
                : tr(t.nothingWaiting)
            }
            icon={Truck}
            onClick={() => setUrl({ status: 'to_receive' })}
          />
          <StatTile
            label={tr(t.lateDeliveries)}
            value={late.length}
            hint={late.length > 0 ? tr(t.lateHint, { days: dayCount(longestDelay) }) : tr(t.onTime)}
            icon={CalendarClock}
            tone={late.length > 0 ? 'bad' : 'good'}
          />
          <StatTile
            label={tr(t.orderedThisMonth)}
            value={<Money value={thisMonth.reduce((sum, order) => sum + order.subtotal, 0)} />}
            hint={tr(t.ordersCount, { n: thisMonth.length })}
            icon={ShoppingCart}
          />
        </div>

        <Panel padding="none">
          <div className="border-b border-line px-3 pt-2">
            <Tabs tabs={tabs} value={filter} onChange={(id) => setUrl({ status: id === 'all' ? null : id })} label={tr(t.filterLabel)} />
          </div>
          <DataTable
            bare
            caption={tr(t.tableCaption)}
            columns={columns}
            rows={rows}
            rowKey={(order) => order.id}
            onRowClick={(order) => navigate(path(`purchase-orders/${order.id}`))}
            initialSort={{ key: 'number', dir: 'desc' }}
            search={{
              placeholder: tr(t.search),
              text: (order) => {
                const supplier = suppliers.get(order.supplierId);
                return `${order.number} ${supplier?.name_ar ?? ''} ${supplier?.name_en ?? ''} ${order.lines.map((line) => `${line.skuCode} ${line.name_ar} ${line.name_en}`).join(' ')}`;
              },
            }}
            csv={{
              filename: 'purchase-orders.csv',
              headers: [
                tr(m.poNumber),
                tr(common.supplier),
                tr(m.orderDate),
                tr(vocab.expectedDate),
                tr(common.status),
                tr(m.lines),
                tr(m.netOmr),
                tr(m.vatOmr),
                tr(m.totalOmr),
                tr(t.csvReceivedPct),
              ],
              row: (order) => {
                const status = poDisplayStatus(order);
                return [
                  order.number,
                  L(suppliers.get(order.supplierId)),
                  order.date,
                  order.expectedDate,
                  tr(status === 'rejected' ? common.rejected : purchaseOrderStatusLabels[status]),
                  order.lines.length,
                  csvAmount(order.subtotal),
                  csvAmount(order.vat),
                  csvAmount(order.total),
                  num(purchaseOrderReceipt(order).receivedPct),
                ];
              },
            }}
            empty={
              orders.length === 0 ? (
                <EmptyState
                  icon={ClipboardCheck}
                  title={tr(t.emptyTitle)}
                  description={tr(t.emptyBody)}
                  action={
                    canPurchase ? (
                      <Button variant="primary" icon={Plus} onClick={() => setUrl({ new: '1' })}>
                        {tr(m.newPo)}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <EmptyState icon={ClipboardCheck} title={tr(t.emptyFiltered)} />
              )
            }
          />
        </Panel>
      </div>

      {canPurchase ? (
        <PurchaseOrderFormModal
          open={prefill !== null}
          onClose={closeForm}
          prefill={prefill}
          onSaved={(order) => {
            savedRef.current = true;
            navigate(path(`purchase-orders/${order.id}`));
          }}
        />
      ) : null}
      <ReceiveGoodsModal open={receiveId !== null} onClose={() => setReceiveId(null)} orderId={receiveId} />
      {flow.dialogs}
    </>
  );
}
