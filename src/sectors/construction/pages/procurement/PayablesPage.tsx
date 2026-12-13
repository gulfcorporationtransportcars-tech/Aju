/**
 * Supplier payables — `payables`. The bills register (supplier, GRN / PO references, supplier invoice no., net,
 * VAT, total, paid, balance, due date, status) with totals, CSV export and "Record payment"; and the aging view
 * per supplier (current, 1–30, 31–60, 61–90, 90+). `?bill=<id>` opens a bill with its payments, `?supplier=<id>`
 * filters the register, `?view=aging` shows the aging view, `?show=all` includes settled bills.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CircleCheck, HandCoins, ReceiptText, TriangleAlert, Wallet } from 'lucide-react';
import { BarChart, ChartCard, chartTable, formatAxisOMR } from '@/core/charts';
import { addDays, daysBetween, monthKey, todayISO } from '@/core/date';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { ratioPct } from '@/core/money';
import {
  Badge,
  Button,
  Combobox,
  DataTable,
  Drawer,
  EmptyState,
  KeyValue,
  Money,
  PageHeader,
  Panel,
  SegmentedControl,
  StatTile,
  Tabs,
  type Column,
  type TabItem,
} from '@/core/ui';
import {
  paymentMethodLabels,
  payablesAging,
  settlementStatusLabels,
  useConstruction,
  vocab,
  type PayablesAging,
  type SupplierBill,
} from '@/sectors/construction/data';
import { BillStatusBadge, LateBadge, SupplierName } from './components/bits';
import { SupplierPaymentDialog } from './components/SupplierPaymentDialog';
import { useDayCount, usePermissions, useUrlState, useUserName } from './hooks';
import { BILL_LOOK, billBalance, billDisplayStatus, csvAmount, indexById } from './lib';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Supplier payables', ar: 'ذمم المورّدين الدائنة' },
  subtitle: {
    en: 'What the division owes its suppliers. Every goods receipt raises a bill, due by the supplier’s payment terms.',
    ar: 'ما يستحق على القطاع لمورّديه. كل استلام بضاعة يسجّل فاتورة تُستحق بحسب شروط سداد المورّد.',
  },
  total: { en: 'Total payable', ar: 'إجمالي الذمم الدائنة' },
  suppliersWithBalance: { en: 'Suppliers owed: {n}', ar: 'مورّدون لهم مستحقات: {n}' },
  overdue: { en: 'Overdue', ar: 'المتأخر' },
  overdueShare: { en: '{pct} of payables', ar: '{pct} من الذمم' },
  nothingOverdue: { en: 'Nothing is overdue', ar: 'لا متأخرات' },
  dueSoon: { en: 'Due within 7 days', ar: 'يستحق خلال 7 أيام' },
  dueSoonHint: { en: 'Bills: {n}', ar: 'عدد الفواتير: {n}' },
  paidMonth: { en: 'Paid this month', ar: 'المدفوع هذا الشهر' },
  paymentsCount: { en: 'Payments: {n}', ar: 'عدد الدفعات: {n}' },
  views: { en: 'Payables views', ar: 'طرق عرض الذمم' },
  viewBills: { en: 'Bills register', ar: 'سجل الفواتير' },
  viewAging: { en: 'Aging by supplier', ar: 'أعمار الذمم حسب المورّد' },
  showLabel: { en: 'Which bills to show', ar: 'الفواتير المعروضة' },
  showOpen: { en: 'Open', ar: 'المفتوحة' },
  showAll: { en: 'All', ar: 'الكل' },
  supplierFilter: { en: 'All suppliers', ar: 'جميع المورّدين' },
  supplierFilterLabel: { en: 'Filter by supplier', ar: 'تصفية حسب المورّد' },
  search: { en: 'Search by bill, invoice, GRN or PO no.', ar: 'ابحث برقم الفاتورة أو الإشعار أو الأمر' },
  refs: { en: 'GRN and PO', ar: 'الإشعار وأمر الشراء' },
  billDate: { en: 'Bill date', ar: 'تاريخ الفاتورة' },
  netAndVat: { en: 'Net and VAT', ar: 'الصافي والضريبة' },
  totalAndPaid: { en: 'Total and paid', ar: 'الإجمالي والمدفوع' },
  billsEmptyTitle: { en: 'No bills yet', ar: 'لا توجد فواتير بعد' },
  billsEmptyBody: { en: 'A supplier bill is raised each time goods are received.', ar: 'تُسجَّل فاتورة مورّد عند كل استلام بضاعة.' },
  openEmptyTitle: { en: 'Every bill is settled', ar: 'جميع الفواتير مسددة' },
  openEmptyBody: { en: 'Switch to All to see paid bills.', ar: 'اختر «الكل» لعرض الفواتير المسددة.' },
  bCurrent: { en: 'Current', ar: 'غير متأخر' },
  b1_30: { en: '1–30 days', ar: '1–30 يوماً' },
  b31_60: { en: '31–60 days', ar: '31–60 يوماً' },
  b61_90: { en: '61–90 days', ar: '61–90 يوماً' },
  b90: { en: 'Over 90 days', ar: 'أكثر من 90 يوماً' },
  chartTitle: { en: 'Payables by age', ar: 'الذمم الدائنة حسب العمر' },
  chartSubtitle: { en: 'Days past the due date, OMR', ar: 'عدد الأيام بعد تاريخ الاستحقاق، بالريال العُماني' },
  chartAria: { en: 'Bar chart of payables in each aging bucket', ar: 'مخطط أعمدة للذمم الدائنة في كل شريحة عمرية' },
  bucket: { en: 'Age', ar: 'العمر' },
  amountSeries: { en: 'Payables', ar: 'الذمم الدائنة' },
  agingTable: { en: 'Aging by supplier', ar: 'أعمار الذمم حسب المورّد' },
  agingSearch: { en: 'Search suppliers', ar: 'ابحث عن مورّد' },
  oldestDue: { en: 'Oldest due', ar: 'أقدم استحقاق' },
  viewBillsOf: { en: 'Bills', ar: 'الفواتير' },
  agingEmptyTitle: { en: 'Nothing is owed', ar: 'لا توجد مستحقات' },
  agingEmptyBody: { en: 'Every supplier bill has been paid in full.', ar: 'جميع فواتير المورّدين مسددة بالكامل.' },
  drawerIntro: { en: 'Bill of {supplier}', ar: 'فاتورة المورّد {supplier}' },
  payments: { en: 'Payments', ar: 'الدفعات' },
  noPayments: { en: 'No payment has been recorded against this bill.', ar: 'لم تُسجَّل أي دفعة على هذه الفاتورة.' },
  recordedBy: { en: 'Recorded by {name}', ar: 'سجّلها {name}' },
  dueIn: { en: 'Due in {days}', ar: 'تستحق خلال {days}' },
  settled: { en: 'Settled in full', ar: 'مسددة بالكامل' },
});

type AgingRow = PayablesAging['rows'][number];
type BucketKey = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90plus';
const BUCKETS: readonly { key: BucketKey; label: keyof typeof t; late: boolean }[] = [
  { key: 'current', label: 'bCurrent', late: false },
  { key: 'd1_30', label: 'b1_30', late: true },
  { key: 'd31_60', label: 'b31_60', late: true },
  { key: 'd61_90', label: 'b61_90', late: true },
  { key: 'd90plus', label: 'b90', late: true },
];

type View = 'bills' | 'aging';
type Show = 'open' | 'all';

export default function PayablesPage() {
  const { tr, L, date, money, pct, lang } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const { canPay, canPurchase } = usePermissions();
  const userName = useUserName();
  const dayCount = useDayCount();
  const [params, setUrl] = useUrlState();
  useDocumentTitle(tr(t.title));

  const view: View = params.get('view') === 'aging' ? 'aging' : 'bills';
  const show: Show = params.get('show') === 'all' ? 'all' : 'open';
  const supplierFilter = params.get('supplier');
  const [payId, setPayId] = useState<string | null>(null);

  const today = todayISO();
  const suppliers = useMemo(() => indexById(data.suppliers), [data.suppliers]);
  const grns = useMemo(() => indexById(data.grns), [data.grns]);
  const orders = useMemo(() => indexById(data.purchaseOrders), [data.purchaseOrders]);
  const aging = useMemo(() => payablesAging(data, today), [data, today]);
  const totals = aging.totals;

  const bills = useMemo(
    () =>
      data.supplierBills.filter(
        (bill) => (show === 'all' || billBalance(bill) > 0) && (!supplierFilter || bill.supplierId === supplierFilter),
      ),
    [data.supplierBills, show, supplierFilter],
  );
  const openBill = data.supplierBills.find((bill) => bill.id === params.get('bill'));
  const payBill = payId ? data.supplierBills.find((bill) => bill.id === payId) : undefined;

  const soon = addDays(today, 7);
  const dueSoon = data.supplierBills.filter((bill) => billBalance(bill) > 0 && bill.dueDate >= today && bill.dueDate <= soon);
  const monthPayments = data.supplierBills.flatMap((bill) => bill.payments).filter((payment) => monthKey(payment.date) === monthKey(today));

  const supplierOptions = useMemo(
    () =>
      data.suppliers
        .filter((supplier) => data.supplierBills.some((bill) => bill.supplierId === supplier.id))
        .map((supplier) => ({ value: supplier.id, label: L(supplier) }))
        .sort((a, b) => a.label.localeCompare(b.label, lang)),
    [data.suppliers, data.supplierBills, L, lang],
  );

  /** A footer total over the bills the search box leaves. */
  const sum = (visible: readonly SupplierBill[], pick: (bill: SupplierBill) => number) => visible.reduce((total, bill) => total + pick(bill), 0);

  const billColumns: Column<SupplierBill>[] = [
    {
      key: 'number',
      header: tr(m.billNumber),
      cell: (bill) => (
        <div>
          <p className="font-medium whitespace-nowrap text-ink">
            <span className="num">{bill.number}</span>
          </p>
          <p className="text-[13px] whitespace-nowrap text-ink-2" title={tr(vocab.supplierInvoiceNo)}>
            <span className="num">{bill.supplierInvoiceNo}</span>
          </p>
        </div>
      ),
      sortValue: (bill) => bill.number,
    },
    {
      key: 'supplier',
      header: tr(common.supplier),
      cell: (bill) => <SupplierName supplier={suppliers.get(bill.supplierId)} link={false} className="block min-w-32" />,
      sortValue: (bill) => L(suppliers.get(bill.supplierId)),
    },
    {
      key: 'refs',
      hideBelowWidth: 1024,
      header: tr(t.refs),
      cell: (bill) => (
        <div className="flex flex-col items-start text-[13px]">
          <Link to={path(`grn?grn=${bill.grnId}`)} className="num whitespace-nowrap text-accent-ink hover:underline">
            {grns.get(bill.grnId)?.number ?? '—'}
          </Link>
          <Link to={path(`purchase-orders/${bill.purchaseOrderId}`)} className="num whitespace-nowrap text-accent-ink hover:underline">
            {orders.get(bill.purchaseOrderId)?.number ?? '—'}
          </Link>
        </div>
      ),
      hideBelow: 'lg',
    },
    {
      key: 'net',
      header: tr(t.netAndVat),
      align: 'end',
      cell: (bill) => (
        <div>
          <Money value={bill.net} plain />
          <p className="text-[13px] text-ink-2">
            <Money value={bill.vat} plain />
          </p>
        </div>
      ),
      sortValue: (bill) => bill.net,
      footer: (visible) => (
        <div>
          <Money value={sum(visible, (bill) => bill.net)} plain />
          <p className="text-[13px] font-normal text-ink-2">
            <Money value={sum(visible, (bill) => bill.vat)} plain />
          </p>
        </div>
      ),
      hideBelow: 'lg',
    },
    {
      key: 'total',
      header: tr(t.totalAndPaid),
      align: 'end',
      cell: (bill) => (
        <div>
          <Money value={bill.total} plain />
          <p className="text-[13px] text-ink-2">{bill.paidAmount > 0 ? <Money value={bill.paidAmount} plain /> : '—'}</p>
        </div>
      ),
      sortValue: (bill) => bill.total,
      footer: (visible) => (
        <div>
          <Money value={sum(visible, (bill) => bill.total)} plain />
          <p className="text-[13px] font-normal text-ink-2">
            <Money value={sum(visible, (bill) => bill.paidAmount)} plain />
          </p>
        </div>
      ),
      hideBelow: 'md',
    },
    {
      key: 'balance',
      header: tr(m.balanceOmr),
      align: 'end',
      cell: (bill) => (billBalance(bill) > 0 ? <Money value={billBalance(bill)} plain strong /> : <span className="text-ink-3">—</span>),
      sortValue: (bill) => billBalance(bill),
      footer: (visible) => <Money value={sum(visible, billBalance)} plain />,
    },
    {
      key: 'due',
      header: tr(common.dueDate),
      cell: (bill) => {
        const lateDays = billBalance(bill) > 0 ? daysBetween(bill.dueDate, today) : 0;
        return (
          <div>
            <p className="tabular whitespace-nowrap">{date(bill.dueDate)}</p>
            {lateDays > 0 ? <p className="text-xs font-medium whitespace-nowrap text-bad">{tr(m.late, { days: dayCount(lateDays) })}</p> : null}
          </div>
        );
      },
      sortValue: (bill) => bill.dueDate,
    },
    {
      key: 'status',
      header: tr(common.status),
      cell: (bill) => <BillStatusBadge bill={bill} size="sm" />,
      sortValue: (bill) => billDisplayStatus(bill, today),
      hideBelow: 'sm',
    },
    ...(canPay
      ? [
          {
            key: 'action',
            header: tr(m.nextAction),
            cell: (bill: SupplierBill) =>
              billBalance(bill) > 0 ? (
                <Button size="sm" variant="outline" icon={HandCoins} onClick={() => setPayId(bill.id)}>
                  {tr(m.pay)}
                </Button>
              ) : null,
          } satisfies Column<SupplierBill>,
        ]
      : []),
  ];

  const bucketColumn = (bucket: (typeof BUCKETS)[number]): Column<AgingRow> => ({
    key: bucket.key,
    header: tr(t[bucket.label]),
    align: 'end',
    cell: (row) =>
      row[bucket.key] > 0 ? (
        <Money value={row[bucket.key]} plain className={bucket.late ? 'font-medium text-bad' : undefined} />
      ) : (
        <span className="text-ink-3">—</span>
      ),
    sortValue: (row) => row[bucket.key],
    footer: (visible) => <Money value={visible.reduce((total, row) => total + row[bucket.key], 0)} plain />,
    ...(bucket.key === 'current' || bucket.key === 'd90plus' ? {} : { hideBelow: 'md' as const }),
  });

  const agingColumns: Column<AgingRow>[] = [
    {
      key: 'supplier',
      header: tr(common.supplier),
      cell: (row) => (
        <div className="min-w-44">
          <SupplierName supplier={row.supplier} link={canPurchase} className="font-medium" />
          <div className="mt-0.5">
            {row.overdue > 0 ? (
              <Badge tone="bad" size="sm">
                {tr(common.overdue)}
              </Badge>
            ) : (
              <Badge tone="good" size="sm">
                {tr(t.bCurrent)}
              </Badge>
            )}
          </div>
        </div>
      ),
      sortValue: (row) => L(row.supplier),
    },
    ...BUCKETS.map(bucketColumn),
    {
      key: 'total',
      header: tr(m.totalOmr),
      align: 'end',
      cell: (row) => <Money value={row.total} plain strong />,
      sortValue: (row) => row.total,
      footer: (visible) => <Money value={visible.reduce((total, row) => total + row.total, 0)} plain />,
    },
    {
      key: 'oldest',
      header: tr(t.oldestDue),
      cell: (row) => <span className={row.oldestDueDate < today ? 'tabular whitespace-nowrap text-bad' : 'tabular whitespace-nowrap'}>{date(row.oldestDueDate)}</span>,
      sortValue: (row) => row.oldestDueDate,
      hideBelow: 'lg',
    },
    {
      key: 'action',
      header: tr(m.nextAction),
      cell: (row) => (
        <Button size="sm" variant="outline" icon={ReceiptText} onClick={() => setUrl({ view: null, supplier: row.supplier.id, show: null })}>
          {tr(t.viewBillsOf)}
        </Button>
      ),
    },
  ];

  const series = [{ id: 'amount', label: tr(t.amountSeries) }];
  const chartData = BUCKETS.map((bucket) => ({ label: tr(t[bucket.label]), values: { amount: totals[bucket.key] } }));

  const tabs: TabItem<View>[] = [
    { id: 'bills', label: tr(t.viewBills), icon: ReceiptText, testId: 'payables-view-bills' },
    { id: 'aging', label: tr(t.viewAging), icon: CalendarClock, testId: 'payables-view-aging' },
  ];

  const openBalance = openBill ? billBalance(openBill) : 0;
  const openLate = openBill ? daysBetween(openBill.dueDate, today) : 0;

  return (
    <>
      <PageHeader title={tr(t.title)} subtitle={tr(t.subtitle)} />

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={tr(t.total)} value={<Money value={totals.total} />} hint={tr(t.suppliersWithBalance, { n: aging.rows.length })} icon={Wallet} />
          <StatTile
            label={tr(t.overdue)}
            value={<Money value={totals.overdue} tone="none" />}
            hint={totals.overdue > 0 && totals.total > 0 ? tr(t.overdueShare, { pct: ltr(pct(ratioPct(totals.overdue, totals.total), 0)) }) : tr(t.nothingOverdue)}
            icon={TriangleAlert}
            tone={totals.overdue > 0 ? 'bad' : 'good'}
          />
          <StatTile
            label={tr(t.dueSoon)}
            value={<Money value={dueSoon.reduce((total, bill) => total + billBalance(bill), 0)} />}
            hint={tr(t.dueSoonHint, { n: dueSoon.length })}
            icon={CalendarClock}
            tone={dueSoon.length > 0 ? 'warn' : undefined}
          />
          <StatTile
            label={tr(t.paidMonth)}
            value={<Money value={monthPayments.reduce((total, payment) => total + payment.amount, 0)} />}
            hint={tr(t.paymentsCount, { n: monthPayments.length })}
            icon={CircleCheck}
          />
        </div>

        <Tabs tabs={tabs} value={view} onChange={(id) => setUrl({ view: id === 'aging' ? 'aging' : null })} label={tr(t.views)} variant="pills" />

        {view === 'bills' ? (
          <Panel padding="none">
            <DataTable
              bare
              caption={tr(t.viewBills)}
              columns={billColumns}
              rows={bills}
              rowKey={(bill) => bill.id}
              onRowClick={(bill) => setUrl({ bill: bill.id })}
              initialSort={{ key: 'due', dir: 'asc' }}
              search={{
                placeholder: tr(t.search),
                text: (bill) => {
                  const supplier = suppliers.get(bill.supplierId);
                  return `${bill.number} ${bill.supplierInvoiceNo} ${grns.get(bill.grnId)?.number ?? ''} ${orders.get(bill.purchaseOrderId)?.number ?? ''} ${supplier?.name_ar ?? ''} ${supplier?.name_en ?? ''}`;
                },
              }}
              toolbar={
                <>
                  <Combobox
                    className="w-56"
                    options={supplierOptions}
                    value={supplierFilter}
                    onChange={(value) => setUrl({ supplier: value })}
                    placeholder={tr(t.supplierFilter)}
                    aria-label={tr(t.supplierFilterLabel)}
                    clearable
                  />
                  <SegmentedControl
                    label={tr(t.showLabel)}
                    value={show}
                    onChange={(value) => setUrl({ show: value === 'all' ? 'all' : null })}
                    options={[
                      { value: 'open', label: tr(t.showOpen), testId: 'payables-show-open' },
                      { value: 'all', label: tr(t.showAll), testId: 'payables-show-all' },
                    ]}
                  />
                </>
              }
              csv={{
                filename: 'supplier-bills.csv',
                headers: [
                  tr(m.billNumber),
                  tr(common.supplier),
                  tr(m.grnNumber),
                  tr(m.poNumber),
                  tr(vocab.supplierInvoiceNo),
                  tr(t.billDate),
                  tr(common.dueDate),
                  tr(m.netOmr),
                  tr(m.vatOmr),
                  tr(m.totalOmr),
                  tr(m.paidOmr),
                  tr(m.balanceOmr),
                  tr(common.status),
                ],
                row: (bill) => {
                  const status = billDisplayStatus(bill, today);
                  return [
                    bill.number,
                    L(suppliers.get(bill.supplierId)),
                    grns.get(bill.grnId)?.number ?? '',
                    orders.get(bill.purchaseOrderId)?.number ?? '',
                    bill.supplierInvoiceNo,
                    bill.date,
                    bill.dueDate,
                    csvAmount(bill.net),
                    csvAmount(bill.vat),
                    csvAmount(bill.total),
                    csvAmount(bill.paidAmount),
                    csvAmount(billBalance(bill)),
                    tr(status === 'overdue' ? common.overdue : settlementStatusLabels[status]),
                  ];
                },
              }}
              empty={
                data.supplierBills.length === 0 ? (
                  <EmptyState icon={ReceiptText} title={tr(t.billsEmptyTitle)} description={tr(t.billsEmptyBody)} />
                ) : (
                  <EmptyState icon={CircleCheck} title={tr(t.openEmptyTitle)} description={show === 'open' ? tr(t.openEmptyBody) : undefined} />
                )
              }
            />
          </Panel>
        ) : (
          <>
            <ChartCard
              title={tr(t.chartTitle)}
              subtitle={tr(t.chartSubtitle)}
              table={chartTable(chartData, series, { categoryHeader: tr(t.bucket), format: money })}
            >
              <BarChart
                data={chartData}
                series={series}
                orientation="horizontal"
                showValues
                legend={false}
                valueFormat={formatAxisOMR}
                tooltipFormat={money}
                ariaLabel={tr(t.chartAria)}
              />
            </ChartCard>

            <Panel title={tr(t.agingTable)} padding="none">
              <DataTable
                bare
                caption={tr(t.agingTable)}
                columns={agingColumns}
                rows={aging.rows}
                rowKey={(row) => row.supplier.id}
                onRowClick={(row) => setUrl({ view: null, supplier: row.supplier.id, show: null })}
                initialSort={{ key: 'total', dir: 'desc' }}
                search={{ placeholder: tr(t.agingSearch), text: (row) => `${row.supplier.name_ar} ${row.supplier.name_en} ${row.supplier.phone}` }}
                csv={{
                  filename: 'payables-aging.csv',
                  headers: [tr(common.supplier), ...BUCKETS.map((bucket) => tr(t[bucket.label])), tr(m.totalOmr), tr(t.overdue), tr(t.oldestDue)],
                  row: (row) => [
                    L(row.supplier),
                    ...BUCKETS.map((bucket) => csvAmount(row[bucket.key])),
                    csvAmount(row.total),
                    csvAmount(row.overdue),
                    row.oldestDueDate,
                  ],
                }}
                empty={<EmptyState icon={CircleCheck} title={tr(t.agingEmptyTitle)} description={tr(t.agingEmptyBody)} />}
              />
            </Panel>
          </>
        )}
      </div>

      <Drawer
        open={Boolean(openBill)}
        onClose={() => setUrl({ bill: null })}
        width="lg"
        title={openBill ? <span className="num">{openBill.number}</span> : ''}
        description={openBill ? tr(t.drawerIntro, { supplier: L(suppliers.get(openBill.supplierId)) }) : undefined}
        footer={
          openBill && canPay && openBalance > 0 ? (
            <Button variant="primary" icon={HandCoins} onClick={() => setPayId(openBill.id)} data-testid="bill-pay">
              {tr(m.recordPayment)}
            </Button>
          ) : undefined
        }
      >
        {openBill ? (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-2">
              {openLate > 0 && openBalance > 0 ? (
                <Badge tone={BILL_LOOK[openBill.status].tone} icon={BILL_LOOK[openBill.status].icon}>
                  {tr(settlementStatusLabels[openBill.status])}
                </Badge>
              ) : (
                <BillStatusBadge bill={openBill} />
              )}
              {openBalance > 0 ? (
                openLate > 0 ? (
                  <LateBadge days={openLate} size="md" />
                ) : (
                  <span className="text-[13px] text-ink-2">{openLate === 0 ? tr(m.dueToday) : tr(t.dueIn, { days: dayCount(-openLate) })}</span>
                )
              ) : (
                <span className="text-[13px] text-ink-2">{tr(t.settled)}</span>
              )}
            </div>
            <KeyValue
              columns={2}
              dense
              items={[
                { label: tr(common.supplier), value: <SupplierName supplier={suppliers.get(openBill.supplierId)} link={canPurchase} /> },
                { label: tr(vocab.supplierInvoiceNo), value: <span className="num">{openBill.supplierInvoiceNo}</span> },
                {
                  label: tr(vocab.grn),
                  value: (
                    <Link to={path(`grn?grn=${openBill.grnId}`)} className="num text-accent-ink hover:underline">
                      {grns.get(openBill.grnId)?.number ?? '—'}
                    </Link>
                  ),
                },
                {
                  label: tr(vocab.purchaseOrder),
                  value: (
                    <Link to={path(`purchase-orders/${openBill.purchaseOrderId}`)} className="num text-accent-ink hover:underline">
                      {orders.get(openBill.purchaseOrderId)?.number ?? '—'}
                    </Link>
                  ),
                },
                { label: tr(t.billDate), value: <span className="tabular">{date(openBill.date)}</span> },
                { label: tr(common.dueDate), value: <span className="tabular">{date(openBill.dueDate)}</span> },
              ]}
            />
            <div className="rounded-lg border border-line bg-sunken px-4 py-1">
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(common.subtotal), value: <Money value={openBill.net} /> },
                  { label: tr(m.inputVatPlain), value: <Money value={openBill.vat} /> },
                  { label: tr(m.totalInclVat), value: <Money value={openBill.total} /> },
                  { label: tr(common.paid), value: <Money value={openBill.paidAmount} /> },
                  { label: tr(common.balanceDue), value: <Money value={openBalance} strong /> },
                ]}
              />
            </div>
            <section>
              <h3 className="text-sm font-semibold text-ink">{tr(t.payments)}</h3>
              {openBill.payments.length === 0 ? (
                <p className="mt-2 text-sm text-ink-2">{tr(t.noPayments)}</p>
              ) : (
                <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                  {openBill.payments.map((payment) => (
                    <li key={payment.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-ink">
                          <span className="tabular">{date(payment.date)}</span>
                          <span className="text-ink-2">{tr(paymentMethodLabels[payment.method])}</span>
                          {payment.reference ? <span className="num text-ink-2">{payment.reference}</span> : null}
                        </p>
                        <p className="text-[13px] text-ink-2">{tr(t.recordedBy, { name: userName(payment.recordedBy) })}</p>
                      </div>
                      <Money value={payment.amount} strong />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </Drawer>

      {payBill ? <SupplierPaymentDialog open onClose={() => setPayId(null)} bill={payBill} supplier={suppliers.get(payBill.supplierId)} /> : null}
    </>
  );
}
