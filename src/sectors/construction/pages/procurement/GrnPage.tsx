/**
 * Goods received notes — `grn`. What the warehouse is expecting (approved orders with their outstanding value),
 * the "Receive goods" form (`?po=<orderId>` opens it for an order) and the register of every GRN with the
 * supplier bill it raised; a GRN opens in a drawer (`?grn=<id>`) showing stock and average cost before and
 * after each line, and prints as "Goods Received Note — إشعار استلام بضاعة".
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, PackageCheck, PackageOpen, Printer, Truck } from 'lucide-react';
import { monthKey, todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { PrintPreview } from '@/core/print';
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  IconButton,
  KeyValue,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  StatTile,
  type Column,
} from '@/core/ui';
import { pendingPurchaseOrders, useConstruction, vocab, type Grn, type GrnLine } from '@/sectors/construction/data';
import { BillStatusBadge, Change, CostChange, ItemCell, LateBadge, PoStatusBadge, Qty, SupplierName } from './components/bits';
import { GrnDocument } from './components/documents';
import { ReceiveGoodsModal } from './components/ReceiveGoodsModal';
import { useDayCount, usePermissions, useUrlState, useUserName } from './hooks';
import { csvAmount, indexById } from './lib';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Goods received notes', ar: 'إشعارات استلام البضاعة' },
  subtitle: {
    en: 'Receive deliveries against approved purchase orders. Each receipt adds stock, updates the average cost and raises the supplier bill.',
    ar: 'استلم التوريدات على أوامر الشراء المعتمدة. كل استلام يزيد المخزون ويحدّث متوسط التكلفة ويسجّل فاتورة المورّد.',
  },
  expectedOrders: { en: 'Orders awaiting goods', ar: 'أوامر بانتظار البضاعة' },
  expectedValue: { en: '{value} still to arrive', ar: '{value} لم تصل بعد' },
  nothingExpected: { en: 'No delivery is expected', ar: 'لا توريد متوقع' },
  late: { en: 'Late deliveries', ar: 'توريدات متأخرة' },
  lateHint: { en: 'Longest delay: {days}', ar: 'أطول تأخير: {days}' },
  onTime: { en: 'Every delivery is on schedule', ar: 'جميع التوريدات في موعدها' },
  receivedMonth: { en: 'Received this month', ar: 'المستلَم هذا الشهر' },
  receiptsCount: { en: 'Receipts: {n}', ar: 'عدد الإشعارات: {n}' },
  lastReceipt: { en: 'Last receipt', ar: 'آخر استلام' },
  noReceipt: { en: 'None yet', ar: 'لا يوجد بعد' },
  expectedPanel: { en: 'Expected deliveries', ar: 'التوريدات المتوقعة' },
  expectedPanelHint: { en: 'Approved orders, soonest first', ar: 'الأوامر المعتمدة، الأقرب موعداً أولاً' },
  expectedOn: { en: 'Expected {date}', ar: 'متوقع في {date}' },
  toArrive: { en: 'to arrive', ar: 'لم يصل بعد' },
  receivedShare: { en: 'Received {pct}%', ar: 'استُلم {pct}%' },
  expectedEmptyTitle: { en: 'Nothing is on its way', ar: 'لا بضاعة في الطريق' },
  expectedEmptyBody: {
    en: 'Approved purchase orders appear here until their goods have been received.',
    ar: 'تظهر هنا أوامر الشراء المعتمدة إلى أن تُستلم بضاعتها.',
  },
  register: { en: 'Register of goods received', ar: 'سجل استلام البضاعة' },
  search: { en: 'Search by GRN, PO, supplier or invoice no.', ar: 'ابحث برقم الإشعار أو الأمر أو المورّد أو الفاتورة' },
  bill: { en: 'Bill', ar: 'الفاتورة' },
  registerEmptyTitle: { en: 'No goods received yet', ar: 'لم تُستلم بضاعة بعد' },
  registerEmptyBody: { en: 'The first receipt against an approved order will appear here.', ar: 'يظهر هنا أول استلام على أمر شراء معتمد.' },
  drawerIntro: { en: 'Received on {date} against {po}', ar: 'استُلمت في {date} على أمر الشراء {po}' },
  qtyReceived: { en: 'Received', ar: 'المستلَم' },
  stockChange: { en: 'Stock before and after', ar: 'المخزون قبل وبعد' },
  avgChange: { en: 'Average cost before and after', ar: 'متوسط التكلفة قبل وبعد' },
  costUp: { en: 'higher', ar: 'ارتفع' },
  costDown: { en: 'lower', ar: 'انخفض' },
  costSame: { en: 'unchanged', ar: 'لم يتغير' },
  linesReceived: { en: 'Lines received', ar: 'البنود المستلمة' },
  avgNote: {
    en: 'Stock and average cost are per base unit of each item, as they stood right before and after this receipt.',
    ar: 'المخزون ومتوسط التكلفة بالوحدة الأساسية لكل صنف، كما كانا قبل هذا الاستلام وبعده مباشرة.',
  },
  printTitle: { en: 'Goods received note {number}', ar: 'إشعار استلام البضاعة {number}' },
  printRow: { en: 'Print {number}', ar: 'طباعة {number}' },
});

export default function GrnPage() {
  const { tr, L, date, dateTime, money, num } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const { canReceive, canPay, canPurchase } = usePermissions();
  const userName = useUserName();
  const dayCount = useDayCount();
  const [params, setUrl] = useUrlState();
  useDocumentTitle(tr(t.title));

  const today = todayISO();
  const suppliers = useMemo(() => indexById(data.suppliers), [data.suppliers]);
  const orders = useMemo(() => indexById(data.purchaseOrders), [data.purchaseOrders]);
  const bills = useMemo(() => indexById(data.supplierBills), [data.supplierBills]);
  const skus = useMemo(() => indexById(data.skus), [data.skus]);

  const expected = useMemo(
    () =>
      pendingPurchaseOrders(data, today)
        .filter((row) => row.stage === 'awaiting_receipt')
        .sort((a, b) => a.order.expectedDate.localeCompare(b.order.expectedDate)),
    [data, today],
  );
  const late = expected.filter((row) => row.daysLate > 0);
  const monthGrns = data.grns.filter((grn) => monthKey(grn.date) === monthKey(today));
  const lastGrn = data.grns.reduce<Grn | undefined>((latest, grn) => (!latest || grn.receivedAt > latest.receivedAt ? grn : latest), undefined);

  // `?po=` opens the receipt form for an order; `?receive=1` opens it with no order chosen.
  const receivePo = params.get('po');
  const receiveOpen = canReceive && (receivePo !== null || params.get('receive') === '1');
  const openGrn = data.grns.find((grn) => grn.id === params.get('grn'));
  const [printGrn, setPrintGrn] = useState<Grn | null>(null);
  const costLabels = { up: tr(t.costUp), down: tr(t.costDown), same: tr(t.costSame) };

  const columns: Column<Grn>[] = [
    {
      key: 'number',
      header: tr(m.grnNumber),
      cell: (grn) => <span className="num font-medium whitespace-nowrap text-ink">{grn.number}</span>,
      sortValue: (grn) => grn.number,
    },
    {
      key: 'date',
      header: tr(m.receiptDate),
      cell: (grn) => <span className="tabular whitespace-nowrap">{date(grn.date)}</span>,
      sortValue: (grn) => grn.receivedAt,
    },
    {
      key: 'po',
      header: tr(m.poNumber),
      cell: (grn) => (
        <Link to={path(`purchase-orders/${grn.purchaseOrderId}`)} className="num whitespace-nowrap text-accent-ink hover:underline">
          {orders.get(grn.purchaseOrderId)?.number ?? '—'}
        </Link>
      ),
      sortValue: (grn) => orders.get(grn.purchaseOrderId)?.number,
    },
    {
      key: 'supplier',
      header: tr(common.supplier),
      cell: (grn) => <SupplierName supplier={suppliers.get(grn.supplierId)} link={false} className="block min-w-40" />,
      sortValue: (grn) => L(suppliers.get(grn.supplierId)),
    },
    {
      key: 'invoice',
      header: tr(vocab.supplierInvoiceNo),
      cell: (grn) => <span className="num whitespace-nowrap">{grn.supplierInvoiceNo}</span>,
      sortValue: (grn) => grn.supplierInvoiceNo,
      hideBelow: 'lg',
    },
    {
      key: 'lines',
      header: tr(m.lines),
      align: 'end',
      cell: (grn) => <span className="num">{grn.lines.length}</span>,
      sortValue: (grn) => grn.lines.length,
      hideBelow: 'xl',
    },
    {
      key: 'net',
      header: tr(m.netOmr),
      align: 'end',
      cell: (grn) => <Money value={grn.net} plain />,
      sortValue: (grn) => grn.net,
      footer: <Money value={data.grns.reduce((sum, grn) => sum + grn.net, 0)} plain />,
      hideBelow: 'md',
    },
    {
      key: 'vat',
      header: tr(m.vatOmr),
      align: 'end',
      cell: (grn) => <Money value={grn.vat} plain />,
      sortValue: (grn) => grn.vat,
      footer: <Money value={data.grns.reduce((sum, grn) => sum + grn.vat, 0)} plain />,
      hideBelow: 'xl',
    },
    {
      key: 'total',
      header: tr(m.totalOmr),
      align: 'end',
      cell: (grn) => <Money value={grn.total} plain strong />,
      sortValue: (grn) => grn.total,
      footer: <Money value={data.grns.reduce((sum, grn) => sum + grn.total, 0)} plain />,
    },
    {
      key: 'by',
      header: tr(m.receivedBy),
      cell: (grn) => <span className="whitespace-nowrap">{userName(grn.receivedBy)}</span>,
      sortValue: (grn) => userName(grn.receivedBy),
      hideBelow: 'xl',
    },
    {
      key: 'bill',
      header: tr(t.bill),
      cell: (grn) => {
        const bill = bills.get(grn.billId);
        return bill ? <BillStatusBadge bill={bill} size="sm" /> : <span className="text-ink-3">—</span>;
      },
      hideBelow: 'md',
    },
    {
      key: 'print',
      header: tr(common.print),
      cell: (grn) => <IconButton icon={Printer} label={tr(t.printRow, { number: grn.number })} onClick={() => setPrintGrn(grn)} />,
    },
  ];

  const lineColumns: Column<GrnLine>[] = [
    { key: 'item', header: tr(m.item), cell: (line) => <ItemCell line={line} /> },
    { key: 'qty', header: tr(t.qtyReceived), align: 'end', cell: (line) => <Qty value={line.qty} unit={line.unit} /> },
    {
      key: 'amount',
      header: tr(m.amountOmr),
      align: 'end',
      cell: (line) => <Money value={line.amount} plain />,
      footer: openGrn ? <Money value={openGrn.net} plain /> : undefined,
    },
    {
      key: 'stock',
      header: tr(t.stockChange),
      cell: (line) => <Change before={<Qty value={line.stockBefore} />} after={<Qty value={line.stockAfter} unit={skus.get(line.skuId)?.baseUnit} />} />,
    },
    {
      key: 'avg',
      header: tr(t.avgChange),
      cell: (line) => <CostChange before={line.avgCostBefore} after={line.avgCostAfter} labels={costLabels} />,
    },
  ];

  const openBill = openGrn ? bills.get(openGrn.billId) : undefined;
  const openOrder = openGrn ? orders.get(openGrn.purchaseOrderId) : undefined;
  const printOrder = printGrn ? orders.get(printGrn.purchaseOrderId) : undefined;

  return (
    <>
      <PageHeader
        title={tr(t.title)}
        subtitle={tr(t.subtitle)}
        actions={
          canReceive ? (
            <Button variant="primary" icon={PackageCheck} onClick={() => setUrl({ receive: '1', po: null })} data-testid="grn-new">
              {tr(m.receiveGoods)}
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label={tr(t.expectedOrders)}
            value={expected.length}
            hint={
              expected.length > 0 ? tr(t.expectedValue, { value: money(expected.reduce((sum, row) => sum + row.outstandingValue, 0)) }) : tr(t.nothingExpected)
            }
            icon={Truck}
          />
          <StatTile
            label={tr(t.late)}
            value={late.length}
            hint={late.length > 0 ? tr(t.lateHint, { days: dayCount(late.reduce((max, row) => Math.max(max, row.daysLate), 0)) }) : tr(t.onTime)}
            icon={CalendarClock}
            tone={late.length > 0 ? 'bad' : 'good'}
          />
          <StatTile
            label={tr(t.receivedMonth)}
            value={<Money value={monthGrns.reduce((sum, grn) => sum + grn.net, 0)} />}
            hint={tr(t.receiptsCount, { n: monthGrns.length })}
            icon={PackageCheck}
          />
          <StatTile
            label={tr(t.lastReceipt)}
            value={lastGrn ? <span className="num">{lastGrn.number}</span> : tr(t.noReceipt)}
            hint={lastGrn ? dateTime(lastGrn.receivedAt) : undefined}
            icon={PackageOpen}
            {...(lastGrn ? { onClick: () => setUrl({ grn: lastGrn.id }) } : {})}
          />
        </div>

        <Panel title={tr(t.expectedPanel)} subtitle={tr(t.expectedPanelHint)} padding="none">
          {expected.length === 0 ? (
            <EmptyState icon={Truck} title={tr(t.expectedEmptyTitle)} description={tr(t.expectedEmptyBody)} />
          ) : (
            <ul className="divide-y divide-line">
              {expected.map((row) => (
                <li key={row.order.id} className="grid gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid="grn-expected-row">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Link to={path(`purchase-orders/${row.order.id}`)} className="num font-medium text-accent-ink hover:underline">
                        {row.order.number}
                      </Link>
                      <span className="text-sm text-ink">{L(row.supplier)}</span>
                      <PoStatusBadge order={row.order} size="sm" />
                      <LateBadge days={row.daysLate} />
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
                      <span className="tabular">{tr(t.expectedOn, { date: date(row.order.expectedDate) })}</span>
                      <span>
                        <Money value={row.outstandingValue} /> {tr(t.toArrive)}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="w-36">
                      <ProgressBar value={row.receivedPct} size="sm" label={tr(t.receivedShare, { pct: num(row.receivedPct) })} />
                    </div>
                    {canReceive ? (
                      <Button size="sm" variant="outline" icon={PackageCheck} onClick={() => setUrl({ po: row.order.id, receive: null })}>
                        {tr(m.receive)}
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={tr(t.register)} padding="none">
          <DataTable
            bare
            caption={tr(t.register)}
            columns={columns}
            rows={data.grns}
            rowKey={(grn) => grn.id}
            onRowClick={(grn) => setUrl({ grn: grn.id })}
            initialSort={{ key: 'date', dir: 'desc' }}
            search={{
              placeholder: tr(t.search),
              text: (grn) => {
                const supplier = suppliers.get(grn.supplierId);
                return `${grn.number} ${orders.get(grn.purchaseOrderId)?.number ?? ''} ${supplier?.name_ar ?? ''} ${supplier?.name_en ?? ''} ${grn.supplierInvoiceNo} ${grn.lines.map((line) => line.skuCode).join(' ')}`;
              },
            }}
            csv={{
              filename: 'goods-received-notes.csv',
              headers: [
                tr(m.grnNumber),
                tr(m.receiptDate),
                tr(m.poNumber),
                tr(common.supplier),
                tr(vocab.supplierInvoiceNo),
                tr(m.lines),
                tr(m.netOmr),
                tr(m.vatOmr),
                tr(m.totalOmr),
                tr(m.receivedBy),
                tr(m.billNumber),
              ],
              row: (grn) => [
                grn.number,
                grn.date,
                orders.get(grn.purchaseOrderId)?.number ?? '',
                L(suppliers.get(grn.supplierId)),
                grn.supplierInvoiceNo,
                grn.lines.length,
                csvAmount(grn.net),
                csvAmount(grn.vat),
                csvAmount(grn.total),
                userName(grn.receivedBy),
                bills.get(grn.billId)?.number ?? '',
              ],
            }}
            empty={<EmptyState icon={PackageOpen} title={tr(t.registerEmptyTitle)} description={tr(t.registerEmptyBody)} />}
          />
        </Panel>
      </div>

      <Drawer
        open={Boolean(openGrn)}
        onClose={() => setUrl({ grn: null })}
        width="xl"
        title={openGrn ? <span className="num">{openGrn.number}</span> : ''}
        description={openGrn ? tr(t.drawerIntro, { date: date(openGrn.date), po: openOrder?.number ?? '' }) : undefined}
        footer={
          openGrn ? (
            <Button icon={Printer} onClick={() => setPrintGrn(openGrn)} data-testid="grn-drawer-print">
              {tr(m.printGrn)}
            </Button>
          ) : undefined
        }
      >
        {openGrn ? (
          <div className="flex flex-col gap-5">
            <KeyValue
              columns={2}
              dense
              items={[
                { label: tr(common.supplier), value: <SupplierName supplier={suppliers.get(openGrn.supplierId)} link={canPurchase} /> },
                {
                  label: tr(vocab.purchaseOrder),
                  value: (
                    <Link to={path(`purchase-orders/${openGrn.purchaseOrderId}`)} className="num text-accent-ink hover:underline">
                      {openOrder?.number ?? '—'}
                    </Link>
                  ),
                },
                { label: tr(vocab.supplierInvoiceNo), value: <span className="num">{openGrn.supplierInvoiceNo}</span> },
                { label: tr(m.receivedBy), value: `${userName(openGrn.receivedBy)}` },
                { label: tr(m.receiptDate), value: <span className="tabular">{dateTime(openGrn.receivedAt)}</span> },
                {
                  label: tr(vocab.supplierBill),
                  value: openBill ? (
                    <span className="flex flex-wrap items-center gap-2">
                      {canPay ? (
                        <Link to={path(`payables?bill=${openBill.id}`)} className="num text-accent-ink hover:underline">
                          {openBill.number}
                        </Link>
                      ) : (
                        <span className="num">{openBill.number}</span>
                      )}
                      <BillStatusBadge bill={openBill} size="sm" />
                    </span>
                  ) : (
                    '—'
                  ),
                },
              ]}
            />
            <div className="overflow-hidden rounded-lg border border-line">
              <DataTable bare dense caption={tr(t.linesReceived)} columns={lineColumns} rows={openGrn.lines} rowKey={(line) => line.orderLineId} pageSize={0} />
            </div>
            <div className="rounded-lg border border-line bg-sunken px-4 py-1 sm:max-w-sm sm:self-end">
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(common.subtotal), value: <Money value={openGrn.net} /> },
                  { label: tr(m.inputVatPlain), value: <Money value={openGrn.vat} /> },
                  { label: tr(m.totalInclVat), value: <Money value={openGrn.total} strong /> },
                ]}
              />
            </div>
            {openGrn.notes ? (
              <div>
                <p className="text-[13px] text-ink-2">{tr(common.notes)}</p>
                <p className="mt-1 text-sm whitespace-pre-line text-ink" dir="auto">
                  {openGrn.notes}
                </p>
              </div>
            ) : null}
            <p className="text-[13px] text-ink-2">{tr(t.avgNote)}</p>
          </div>
        ) : null}
      </Drawer>

      <ReceiveGoodsModal open={receiveOpen} onClose={() => setUrl({ po: null, receive: null })} orderId={receivePo} />

      {printGrn ? (
        <PrintPreview open onClose={() => setPrintGrn(null)} title={tr(t.printTitle, { number: printGrn.number })} fileName={printGrn.number}>
          <GrnDocument grn={printGrn} supplier={suppliers.get(printGrn.supplierId)} order={printOrder} bill={bills.get(printGrn.billId)} />
        </PrintPreview>
      ) : null}
    </>
  );
}
