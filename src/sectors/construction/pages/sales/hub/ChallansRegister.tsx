/**
 * Delivery challans tab of the sales hub: the orders still awaiting delivery (what the storekeeper works from,
 * with stock readiness) and the register of dispatch notes.
 */
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PackageCheck, PackageOpen, PackageX, ReceiptText, Truck } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Badge, Button, DataTable, EmptyState, Money, type Column } from '@/core/ui';
import {
  orderFulfilment,
  pendingCustomerLpos,
  vocab,
  type ConstructionData,
  type Customer,
  type DeliveryChallan,
  type OrderFulfilment,
  type PendingLpo,
  type SalesInvoice,
  type SalesOrder,
} from '@/sectors/construction/data';
import { customerSearchText } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  awaitingTitle: { en: 'Orders awaiting delivery', ar: 'أوامر بانتظار التسليم' },
  awaitingSubtitle: {
    en: 'Oldest first. Stock is checked against what each order still needs.',
    ar: 'الأقدم أولاً. يُقارن المخزون بما يحتاجه كل أمر من كميات متبقية.',
  },
  nothingAwaiting: { en: 'Every order has been delivered', ar: 'تم تسليم جميع الأوامر' },
  nothingAwaitingBody: { en: 'New orders appear here as soon as they are taken.', ar: 'تظهر الأوامر الجديدة هنا فور تسجيلها.' },
  ready: { en: 'Stock ready', ar: 'المخزون جاهز' },
  partial: { en: 'Part in stock', ar: 'متوفر جزئياً' },
  outOfStock: { en: 'Not in stock', ar: 'غير متوفر' },
  stock: { en: 'Stock', ar: 'المخزون' },
  toDeliver: { en: 'To deliver (OMR)', ar: 'لم يُسلَّم (ر.ع.)' },
  registerTitle: { en: 'Delivery challans', ar: 'إشعارات التسليم' },
  search: { en: 'Search by number, order, plate or customer', ar: 'ابحث بالرقم أو أمر البيع أو رقم المركبة أو العميل' },
  order: { en: 'Sales order', ar: 'أمر البيع' },
  emptyTitle: { en: 'No delivery challans yet', ar: 'لا توجد إشعارات تسليم بعد' },
  emptyBody: { en: 'Deliver an order above to create the first one.', ar: 'سلّم أحد الأوامر أعلاه لإنشاء أول إشعار.' },
});

interface AwaitingRow {
  pending: PendingLpo;
  fulfilment: OrderFulfilment;
}

function readiness(fulfilment: OrderFulfilment): 'ready' | 'partial' | 'out' {
  if (fulfilment.fullyDeliverable) return 'ready';
  return fulfilment.lines.some((line) => (line.deliverable ?? 0) > 0) ? 'partial' : 'out';
}

export interface ChallansRegisterProps {
  data: ConstructionData;
  customers: ReadonlyMap<string, Customer>;
  orders: ReadonlyMap<string, SalesOrder>;
  invoices: ReadonlyMap<string, SalesInvoice>;
  canSell: boolean;
  canDispatch: boolean;
  onDeliver: (order: SalesOrder) => void;
  onInvoice: (order: SalesOrder, challanId: string) => void;
}

export function ChallansRegister({ data, customers, orders, invoices, canSell, canDispatch, onDeliver, onInvoice }: ChallansRegisterProps) {
  const { tr, L, date } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();

  const awaiting = useMemo<AwaitingRow[]>(
    () =>
      pendingCustomerLpos(data)
        .filter((pending) => pending.stage === 'awaiting_delivery')
        .map((pending) => ({ pending, fulfilment: orderFulfilment(pending.order, data) })),
    [data],
  );

  const awaitingColumns: Column<AwaitingRow>[] = [
    {
      key: 'number',
      header: tr(t.order),
      cell: ({ pending }) => (
        <Link to={path(`sales/orders/${pending.order.id}`)} className="num font-medium text-accent-ink hover:underline">
          {pending.order.number}
        </Link>
      ),
      sortValue: ({ pending }) => pending.order.number,
    },
    { key: 'date', header: tr(m.orderDate), cell: ({ pending }) => <span className="tabular whitespace-nowrap">{date(pending.order.date)}</span>, sortValue: ({ pending }) => pending.order.date, hideBelow: 'md' },
    {
      key: 'customer',
      header: tr(common.customer),
      cell: ({ pending }) => <span className="block max-w-56 truncate">{L(pending.customer)}</span>,
      sortValue: ({ pending }) => L(pending.customer),
    },
    {
      key: 'lpo',
      header: tr(vocab.lpoNumber),
      cell: ({ pending }) => (pending.order.lpoNumber ? <span className="num">{pending.order.lpoNumber}</span> : <span className="text-ink-3">—</span>),
      hideBelow: 'lg',
    },
    {
      key: 'stock',
      header: tr(t.stock),
      cell: ({ fulfilment }) => {
        const state = readiness(fulfilment);
        if (state === 'ready') {
          return (
            <Badge tone="good" icon={PackageCheck} size="sm">
              {tr(t.ready)}
            </Badge>
          );
        }
        return state === 'partial' ? (
          <Badge tone="warn" icon={PackageOpen} size="sm">
            {tr(t.partial)}
          </Badge>
        ) : (
          <Badge tone="bad" icon={PackageX} size="sm">
            {tr(t.outOfStock)}
          </Badge>
        );
      },
      sortValue: ({ fulfilment }) => readiness(fulfilment),
    },
    {
      key: 'value',
      header: tr(t.toDeliver),
      align: 'end',
      cell: ({ pending }) => <Money value={pending.toDeliverValue} plain />,
      sortValue: ({ pending }) => pending.toDeliverValue,
      footer: <Money value={awaiting.reduce((sum, row) => sum + row.pending.toDeliverValue, 0)} plain />,
      hideBelow: 'sm',
    },
    ...(canDispatch
      ? [
          {
            key: 'action',
            header: tr(m.nextAction),
            cell: ({ pending, fulfilment }: AwaitingRow) => (
              <Button
                size="sm"
                variant={readiness(fulfilment) === 'out' ? 'secondary' : 'primary'}
                icon={Truck}
                flipIcon
                onClick={() => onDeliver(pending.order)}
              >
                {tr(m.deliver)}
              </Button>
            ),
          } satisfies Column<AwaitingRow>,
        ]
      : []),
  ];

  const challans = data.challans;
  const columns: Column<DeliveryChallan>[] = [
    {
      key: 'number',
      header: tr(common.number),
      cell: (row) => (
        <Link to={path(`sales/challans/${row.id}`)} className="num font-medium text-accent-ink hover:underline">
          {row.number}
        </Link>
      ),
      sortValue: (row) => row.number,
    },
    { key: 'date', header: tr(common.date), cell: (row) => <span className="tabular whitespace-nowrap">{date(row.date)}</span>, sortValue: (row) => row.date },
    {
      key: 'order',
      header: tr(t.order),
      cell: (row) => {
        const order = orders.get(row.salesOrderId);
        return order ? (
          <Link to={path(`sales/orders/${order.id}`)} className="num text-accent-ink hover:underline">
            {order.number}
          </Link>
        ) : (
          <span className="text-ink-3">—</span>
        );
      },
      sortValue: (row) => orders.get(row.salesOrderId)?.number ?? '',
      hideBelow: 'sm',
    },
    {
      key: 'customer',
      header: tr(common.customer),
      cell: (row) => <span className="block max-w-56 truncate">{L(customers.get(row.customerId))}</span>,
      sortValue: (row) => L(customers.get(row.customerId)),
    },
    { key: 'lines', header: tr(m.lines), align: 'end', cell: (row) => <span className="num">{row.lines.length}</span>, sortValue: (row) => row.lines.length, hideBelow: 'xl' },
    { key: 'plate', header: tr(vocab.vehiclePlate), cell: (row) => <span className="num">{row.vehiclePlate}</span>, sortValue: (row) => row.vehiclePlate, hideBelow: 'lg' },
    { key: 'driver', header: tr(vocab.driver), cell: (row) => row.driverName, sortValue: (row) => row.driverName, hideBelow: 'xl' },
    { key: 'receiver', header: tr(vocab.receiver), cell: (row) => row.receiverName, sortValue: (row) => row.receiverName, hideBelow: 'lg' },
    {
      key: 'invoice',
      header: tr(vocab.taxInvoice),
      cell: (row) => {
        const invoice = row.invoiceId ? invoices.get(row.invoiceId) : undefined;
        if (invoice) {
          return canSell ? (
            <Link to={path(`sales/invoices/${invoice.id}`)} className="num text-accent-ink hover:underline">
              {invoice.number}
            </Link>
          ) : (
            <span className="num">{invoice.number}</span>
          );
        }
        const order = orders.get(row.salesOrderId);
        if (canSell && order && order.status !== 'cancelled') {
          return (
            <Button size="sm" variant="outline" icon={ReceiptText} onClick={() => onInvoice(order, row.id)}>
              {tr(m.invoice)}
            </Button>
          );
        }
        return (
          <Badge tone="warn" size="sm">
            {tr(m.awaitingInvoice)}
          </Badge>
        );
      },
      sortValue: (row) => (row.invoiceId ? (invoices.get(row.invoiceId)?.number ?? '') : ''),
    },
  ];

  return (
    <div className="flex flex-col">
      <div className="border-b border-line px-4 py-3">
        <h2 className="text-[15px] font-semibold text-ink">{tr(t.awaitingTitle)}</h2>
        <p className="mt-0.5 text-[13px] text-ink-2">{tr(t.awaitingSubtitle)}</p>
      </div>
      <DataTable
        bare
        dense
        className="rounded-none"
        caption={tr(t.awaitingTitle)}
        columns={awaitingColumns}
        rows={awaiting}
        rowKey={({ pending }) => pending.order.id}
        onRowClick={({ pending }) => navigate(path(`sales/orders/${pending.order.id}`))}
        pageSize={8}
        empty={<EmptyState icon={PackageCheck} title={tr(t.nothingAwaiting)} description={tr(t.nothingAwaitingBody)} />}
      />
      <div className="border-y border-line px-4 py-3">
        <h2 className="text-[15px] font-semibold text-ink">{tr(t.registerTitle)}</h2>
      </div>
      <DataTable
        bare
        caption={tr(t.registerTitle)}
        columns={columns}
        rows={challans}
        rowKey={(row) => row.id}
        onRowClick={(row) => navigate(path(`sales/challans/${row.id}`))}
        initialSort={{ key: 'number', dir: 'desc' }}
        search={{
          placeholder: tr(t.search),
          text: (row) =>
            `${row.number} ${orders.get(row.salesOrderId)?.number ?? ''} ${row.vehiclePlate} ${row.driverName} ${row.receiverName} ${customerSearchText(customers.get(row.customerId))}`,
        }}
        csv={{
          filename: 'delivery-challans.csv',
          headers: [
            tr(common.number),
            tr(common.date),
            tr(t.order),
            tr(common.customer),
            tr(vocab.vehiclePlate),
            tr(vocab.driver),
            tr(vocab.receiver),
            tr(vocab.taxInvoice),
          ],
          row: (row) => [
            row.number,
            row.date,
            orders.get(row.salesOrderId)?.number ?? '',
            L(customers.get(row.customerId)),
            row.vehiclePlate,
            row.driverName,
            row.receiverName,
            row.invoiceId ? (invoices.get(row.invoiceId)?.number ?? '') : '',
          ],
        }}
        empty={<EmptyState icon={Truck} title={tr(t.emptyTitle)} description={tr(t.emptyBody)} />}
      />
    </div>
  );
}
