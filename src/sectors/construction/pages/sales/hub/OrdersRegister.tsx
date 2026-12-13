/** Sales orders register of the sales hub: LPO, delivery progress, value and the next step (deliver / invoice). */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardList, ReceiptText, Truck } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Button, DataTable, EmptyState, Money, ProgressBar, Select, type Column } from '@/core/ui';
import {
  orderFulfilment,
  salesOrderStatusLabels,
  vocab,
  type Customer,
  type OrderFulfilment,
  type SalesOrder,
  type SalesOrderStatus,
} from '@/sectors/construction/data';
import { OrderBadge } from '../components/badges';
import { csvAmount, customerSearchText } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  search: { en: 'Search by number, LPO or customer', ar: 'ابحث بالرقم أو أمر الشراء أو العميل' },
  deliveredPct: { en: 'Delivered', ar: 'نسبة التسليم' },
  toDeliver: { en: 'To deliver (OMR)', ar: 'لم يُسلَّم (ر.ع.)' },
  emptyTitle: { en: 'No sales orders yet', ar: 'لا توجد أوامر بيع بعد' },
  emptyBody: {
    en: 'Accept a quotation with the customer’s LPO, or enter an LPO directly with “New sales order”.',
    ar: 'اقبل عرض سعر بأمر شراء العميل، أو أدخل أمر الشراء مباشرة من «أمر بيع جديد».',
  },
  noneInStatus: { en: 'No sales orders in this status', ar: 'لا توجد أوامر بيع بهذه الحالة' },
});

const STATUSES: readonly SalesOrderStatus[] = ['open', 'partially_delivered', 'delivered', 'closed', 'cancelled'];

interface Row {
  order: SalesOrder;
  fulfilment: OrderFulfilment;
}

export interface OrdersRegisterProps {
  orders: readonly SalesOrder[];
  customers: ReadonlyMap<string, Customer>;
  canSell: boolean;
  canDispatch: boolean;
  onDeliver: (order: SalesOrder) => void;
  onInvoice: (order: SalesOrder) => void;
}

export function OrdersRegister({ orders, customers, canSell, canDispatch, onDeliver, onInvoice }: OrdersRegisterProps) {
  const { tr, L, date, pct } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [status, setStatus] = useState<SalesOrderStatus | ''>('');

  const rows = useMemo<Row[]>(
    () =>
      orders
        .filter((order) => !status || order.status === status)
        .map((order) => ({ order, fulfilment: orderFulfilment(order) })),
    [orders, status],
  );
  const totalValue = rows.reduce((sum, row) => sum + (row.order.status === 'cancelled' ? 0 : row.order.totals.total), 0);
  const totalToDeliver = rows.reduce((sum, row) => sum + row.fulfilment.toDeliverValue, 0);

  const columns: Column<Row>[] = [
    {
      key: 'number',
      header: tr(common.number),
      cell: ({ order }) => (
        <Link to={path(`sales/orders/${order.id}`)} className="num font-medium text-accent-ink hover:underline">
          {order.number}
        </Link>
      ),
      sortValue: ({ order }) => order.number,
    },
    { key: 'date', header: tr(common.date), cell: ({ order }) => <span className="tabular whitespace-nowrap">{date(order.date)}</span>, sortValue: ({ order }) => order.date },
    {
      key: 'customer',
      header: tr(common.customer),
      cell: ({ order }) => <span className="block max-w-56 truncate">{L(customers.get(order.customerId))}</span>,
      sortValue: ({ order }) => L(customers.get(order.customerId)),
    },
    {
      key: 'lpo',
      header: tr(vocab.lpoNumber),
      cell: ({ order }) => (order.lpoNumber ? <span className="num">{order.lpoNumber}</span> : <span className="text-ink-3">—</span>),
      sortValue: ({ order }) => order.lpoNumber ?? '',
      hideBelow: 'md',
    },
    { key: 'status', header: tr(common.status), cell: ({ order }) => <OrderBadge status={order.status} size="sm" />, sortValue: ({ order }) => order.status },
    {
      key: 'delivered',
      header: tr(t.deliveredPct),
      cell: ({ order, fulfilment }) =>
        order.status === 'cancelled' ? (
          <span className="text-ink-3">—</span>
        ) : (
          <div className="flex w-28 items-center gap-2">
            <ProgressBar value={fulfilment.deliveredPct} size="sm" className="flex-1" label={tr(t.deliveredPct)} />
            <span className="num w-9 text-[13px] text-ink-2">{pct(fulfilment.deliveredPct, 0)}</span>
          </div>
        ),
      sortValue: ({ fulfilment }) => fulfilment.deliveredPct,
      hideBelow: 'lg',
    },
    {
      key: 'total',
      header: tr(m.valueOmr),
      align: 'end',
      cell: ({ order }) => <Money value={order.totals.total} plain className={order.status === 'cancelled' ? 'text-ink-3 line-through' : undefined} />,
      sortValue: ({ order }) => order.totals.total,
      footer: <Money value={totalValue} plain />,
    },
    {
      key: 'toDeliver',
      header: tr(t.toDeliver),
      align: 'end',
      cell: ({ fulfilment }) => (fulfilment.toDeliverValue > 0 ? <Money value={fulfilment.toDeliverValue} plain /> : <span className="text-ink-3">—</span>),
      sortValue: ({ fulfilment }) => fulfilment.toDeliverValue,
      footer: <Money value={totalToDeliver} plain />,
      hideBelow: 'xl',
    },
    {
      key: 'action',
      header: tr(m.nextAction),
      cell: ({ order, fulfilment }) => {
        const deliverable = canDispatch && (order.status === 'open' || order.status === 'partially_delivered');
        const invoiceable = canSell && order.status !== 'cancelled' && fulfilment.toInvoiceValue > 0;
        if (!deliverable && !invoiceable) return <span className="text-ink-3">—</span>;
        return (
          <div className="flex flex-wrap gap-1.5">
            {invoiceable ? (
              <Button size="sm" variant="outline" icon={ReceiptText} onClick={() => onInvoice(order)}>
                {tr(m.invoice)}
              </Button>
            ) : null}
            {deliverable ? (
              <Button size="sm" icon={Truck} flipIcon onClick={() => onDeliver(order)}>
                {tr(m.deliver)}
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <DataTable
      bare
      caption={tr(vocab.salesOrders)}
      columns={columns}
      rows={rows}
      rowKey={({ order }) => order.id}
      onRowClick={({ order }) => navigate(path(`sales/orders/${order.id}`))}
      initialSort={{ key: 'number', dir: 'desc' }}
      search={{
        placeholder: tr(t.search),
        text: ({ order }) => `${order.number} ${order.lpoNumber ?? ''} ${customerSearchText(customers.get(order.customerId))}`,
      }}
      toolbar={
        <Select
          className="w-full sm:w-52"
          aria-label={tr(m.filterStatus)}
          value={status}
          onChange={(value) => setStatus(value as SalesOrderStatus | '')}
          options={[{ value: '', label: tr(m.allStatuses) }, ...STATUSES.map((value) => ({ value, label: tr(salesOrderStatusLabels[value]) }))]}
        />
      }
      csv={{
        filename: 'sales-orders.csv',
        headers: [
          tr(common.number),
          tr(common.date),
          tr(common.customer),
          tr(vocab.lpoNumber),
          tr(common.status),
          tr(t.deliveredPct),
          tr(m.valueOmr),
          tr(t.toDeliver),
        ],
        row: ({ order, fulfilment }) => [
          order.number,
          order.date,
          L(customers.get(order.customerId)),
          order.lpoNumber ?? '',
          tr(salesOrderStatusLabels[order.status]),
          pct(fulfilment.deliveredPct, 0),
          csvAmount(order.totals.total),
          csvAmount(fulfilment.toDeliverValue),
        ],
      }}
      empty={
        orders.length === 0 ? (
          <EmptyState icon={ClipboardList} title={tr(t.emptyTitle)} description={tr(t.emptyBody)} />
        ) : (
          <EmptyState title={tr(t.noneInStatus)} />
        )
      }
    />
  );
}
