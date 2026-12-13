/**
 * Customer receivables aging — `receivables`. Buckets per customer (current, 1–30, 31–60, 61–90, 90+),
 * overdue highlighting, totals, CSV export and quick payment against any open invoice.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, HandCoins, TriangleAlert, Wallet } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { BarChart, ChartCard, chartTable, formatAxisOMR } from '@/core/charts';
import { daysBetween, todayISO } from '@/core/date';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  EmptyState,
  Money,
  PageHeader,
  Panel,
  StatTile,
  Switch,
  type Column,
} from '@/core/ui';
import {
  CAN,
  invoiceBalance,
  receivablesAging,
  useConstruction,
  vocab,
  type ReceivablesAging,
  type SalesInvoice,
} from '@/sectors/construction/data';
import { InvoiceBadge } from './components/badges';
import { PaymentDialog } from './components/PaymentDialog';
import { csvAmount, daysText } from './lib';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Customer receivables', ar: 'ذمم العملاء المدينة' },
  subtitle: {
    en: 'Unpaid invoices by how long they are past their due date. An invoice due today is still current.',
    ar: 'الفواتير غير المسددة بحسب مدة تجاوزها تاريخ الاستحقاق. الفاتورة المستحقة اليوم تُعد غير متأخرة.',
  },
  total: { en: 'Total receivables', ar: 'إجمالي الذمم المدينة' },
  customersWithBalance: { en: 'Customers with a balance: {n}', ar: 'عملاء عليهم أرصدة: {n}' },
  overdue: { en: 'Overdue', ar: 'المتأخر' },
  overdueShare: { en: '{pct} of receivables', ar: '{pct} من الذمم' },
  current: { en: 'Not yet due', ar: 'غير مستحق بعد' },
  over60: { en: 'More than 60 days late', ar: 'متأخر أكثر من 60 يوماً' },
  over60Hint: { en: 'Follow up before taking new orders', ar: 'تابع التحصيل قبل قبول أوامر جديدة' },
  bCurrent: { en: 'Current', ar: 'غير متأخر' },
  b1_30: { en: '1–30 days', ar: '1–30 يوماً' },
  b31_60: { en: '31–60 days', ar: '31–60 يوماً' },
  b61_90: { en: '61–90 days', ar: '61–90 يوماً' },
  b90: { en: 'Over 90 days', ar: 'أكثر من 90 يوماً' },
  chartTitle: { en: 'Receivables by age', ar: 'الذمم المدينة حسب العمر' },
  chartSubtitle: { en: 'Days past the due date, OMR', ar: 'عدد الأيام بعد تاريخ الاستحقاق، بالريال العُماني' },
  chartAria: { en: 'Bar chart of receivables in each aging bucket', ar: 'مخطط أعمدة للذمم المدينة في كل شريحة عمرية' },
  bucket: { en: 'Age', ar: 'العمر' },
  amountSeries: { en: 'Receivables', ar: 'الذمم المدينة' },
  tableTitle: { en: 'Aging by customer', ar: 'أعمار الذمم حسب العميل' },
  overdueOnly: { en: 'Overdue only', ar: 'المتأخرون فقط' },
  search: { en: 'Search customers', ar: 'ابحث عن عميل' },
  totalOmr: { en: 'Total (OMR)', ar: 'الإجمالي (ر.ع.)' },
  oldestDue: { en: 'Oldest due', ar: 'أقدم استحقاق' },
  collect: { en: 'Collect', ar: 'تحصيل' },
  emptyTitle: { en: 'Nothing is owed', ar: 'لا توجد مبالغ مستحقة' },
  emptyBody: { en: 'Every invoice has been paid in full.', ar: 'جميع الفواتير مسددة بالكامل.' },
  noOverdue: { en: 'No customer is overdue', ar: 'لا يوجد عملاء متأخرون' },
  drawerTitle: { en: 'Open invoices of {name}', ar: 'الفواتير المفتوحة للعميل {name}' },
  drawerIntro: { en: 'Oldest due date first. Record each receipt against its invoice.', ar: 'الأقدم استحقاقاً أولاً. سجّل كل دفعة على فاتورتها.' },
  dueIn: { en: 'Due {date}', ar: 'تستحق {date}' },
  lateBy: { en: '{days} late', ar: 'متأخرة {days}' },
  account: { en: 'Open account', ar: 'فتح الحساب' },
});

type AgingRow = ReceivablesAging['rows'][number];
type BucketKey = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90plus';
const BUCKETS: readonly { key: BucketKey; label: keyof typeof t; late: boolean }[] = [
  { key: 'current', label: 'bCurrent', late: false },
  { key: 'd1_30', label: 'b1_30', late: true },
  { key: 'd31_60', label: 'b31_60', late: true },
  { key: 'd61_90', label: 'b61_90', late: true },
  { key: 'd90plus', label: 'b90', late: true },
];

export default function ReceivablesPage() {
  const { tr, L, date, money, pct, lang } = useI18n();
  const { path } = useWorkspace();
  const data = useConstruction();
  const canSell = useHasRole(CAN.sell);
  useDocumentTitle(tr(t.title));

  const [overdueOnly, setOverdueOnly] = useState(false);
  const [openCustomerId, setOpenCustomerId] = useState<string | null>(null);
  const [payId, setPayId] = useState<string | null>(null);

  const today = todayISO();
  const aging = useMemo(() => receivablesAging(data, today), [data, today]);
  const rows = useMemo(() => (overdueOnly ? aging.rows.filter((row) => row.overdue > 0) : aging.rows), [aging, overdueOnly]);
  const totals = aging.totals;
  const over60 = totals.d61_90 + totals.d90plus;

  const series = [{ id: 'amount', label: tr(t.amountSeries) }];
  const chartData = BUCKETS.map((bucket) => ({ label: tr(t[bucket.label]), values: { amount: totals[bucket.key] } }));

  const openRow = openCustomerId ? aging.rows.find((row) => row.customer.id === openCustomerId) : undefined;
  const openInvoices = useMemo(
    () => (openRow ? [...openRow.invoices].sort((a, b) => a.dueDate.localeCompare(b.dueDate)) : []),
    [openRow],
  );
  const payInvoice = payId ? data.invoices.find((invoice) => invoice.id === payId) : undefined;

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
    footer: (visible) => <Money value={visible.reduce((sum, row) => sum + row[bucket.key], 0)} plain />,
    ...(bucket.key === 'current' || bucket.key === 'd90plus' ? {} : { hideBelow: 'md' as const }),
  });

  const columns: Column<AgingRow>[] = [
    {
      key: 'customer',
      header: tr(common.customer),
      cell: (row) => (
        <div className="min-w-44">
          <Link to={path(`customers?customer=${row.customer.id}`)} className="font-medium text-accent-ink hover:underline">
            {L(row.customer)}
          </Link>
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
      sortValue: (row) => L(row.customer),
    },
    ...BUCKETS.map(bucketColumn),
    {
      key: 'total',
      header: tr(t.totalOmr),
      align: 'end',
      cell: (row) => <Money value={row.total} plain strong />,
      sortValue: (row) => row.total,
      footer: (visible) => <Money value={visible.reduce((sum, row) => sum + row.total, 0)} plain />,
    },
    {
      key: 'oldest',
      hideBelowWidth: 1024,
      header: tr(t.oldestDue),
      cell: (row) => <span className={row.oldestDueDate < today ? 'tabular whitespace-nowrap text-bad' : 'tabular whitespace-nowrap'}>{date(row.oldestDueDate)}</span>,
      sortValue: (row) => row.oldestDueDate,
      hideBelow: 'lg',
    },
    {
      key: 'action',
      header: tr(m.nextAction),
      cell: (row) => (
        <Button size="sm" variant="outline" icon={HandCoins} onClick={() => setOpenCustomerId(row.customer.id)}>
          {tr(canSell ? t.collect : common.view)}
        </Button>
      ),
    },
  ];

  const lateText = (invoice: SalesInvoice): string => {
    const late = daysBetween(invoice.dueDate, today);
    if (late <= 0) return tr(t.dueIn, { date: date(invoice.dueDate) });
    return tr(t.lateBy, { days: daysText(late, lang) });
  };

  return (
    <>
      <PageHeader title={tr(t.title)} subtitle={tr(t.subtitle)} />

      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={tr(t.total)} value={<Money value={totals.total} />} hint={tr(t.customersWithBalance, { n: aging.rows.length })} icon={Wallet} />
          <StatTile
            label={tr(t.overdue)}
            value={<Money value={totals.overdue} tone="none" />}
            hint={totals.total > 0 ? tr(t.overdueShare, { pct: ltr(pct((totals.overdue * 100) / totals.total, 0)) }) : undefined}
            tone={totals.overdue > 0 ? 'bad' : 'good'}
          />
          <StatTile label={tr(t.current)} value={<Money value={totals.current} />} icon={CircleCheck} tone="good" />
          <StatTile
            label={tr(t.over60)}
            value={<Money value={over60} tone="none" />}
            hint={over60 > 0 ? tr(t.over60Hint) : undefined}
            icon={TriangleAlert}
            tone={over60 > 0 ? 'warn' : undefined}
          />
        </div>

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

        <Panel title={tr(t.tableTitle)} padding="none">
          <DataTable
            bare
            caption={tr(t.tableTitle)}
            columns={columns}
            rows={rows}
            rowKey={(row) => row.customer.id}
            onRowClick={(row) => setOpenCustomerId(row.customer.id)}
            initialSort={{ key: 'total', dir: 'desc' }}
            search={{ placeholder: tr(t.search), text: (row) => `${row.customer.name_ar} ${row.customer.name_en} ${row.customer.phone}` }}
            toolbar={<Switch checked={overdueOnly} onChange={setOverdueOnly} label={tr(t.overdueOnly)} />}
            csv={{
              filename: 'receivables-aging.csv',
              headers: [tr(common.customer), ...BUCKETS.map((bucket) => tr(t[bucket.label])), tr(t.totalOmr), tr(t.overdue), tr(t.oldestDue)],
              row: (row) => [
                L(row.customer),
                ...BUCKETS.map((bucket) => csvAmount(row[bucket.key])),
                csvAmount(row.total),
                csvAmount(row.overdue),
                row.oldestDueDate,
              ],
            }}
            empty={
              aging.rows.length === 0 ? (
                <EmptyState icon={CircleCheck} title={tr(t.emptyTitle)} description={tr(t.emptyBody)} />
              ) : (
                <EmptyState icon={CircleCheck} title={tr(t.noOverdue)} />
              )
            }
          />
        </Panel>
      </div>

      <Drawer
        open={Boolean(openRow)}
        onClose={() => setOpenCustomerId(null)}
        width="lg"
        title={openRow ? tr(t.drawerTitle, { name: L(openRow.customer) }) : ''}
        description={tr(t.drawerIntro)}
        footer={
          openRow ? (
            <Link to={path(`customers?customer=${openRow.customer.id}`)} className="text-sm font-medium text-accent-ink hover:underline">
              {tr(t.account)}
            </Link>
          ) : undefined
        }
      >
        {openRow ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-line p-3">
                <p className="text-[13px] text-ink-2">{tr(vocab.receivables)}</p>
                <p className="mt-0.5 text-lg font-semibold">
                  <Money value={openRow.total} />
                </p>
              </div>
              <div className="rounded-lg border border-line p-3">
                <p className="text-[13px] text-ink-2">{tr(t.overdue)}</p>
                <p className="mt-0.5 text-lg font-semibold">
                  <Money value={openRow.overdue} tone="none" className={openRow.overdue > 0 ? 'text-bad' : undefined} />
                </p>
              </div>
            </div>
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
              {openInvoices.map((invoice) => (
                <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link to={path(`sales/invoices/${invoice.id}`)} className="num font-medium text-accent-ink hover:underline">
                        {invoice.number}
                      </Link>
                      <InvoiceBadge invoice={invoice} size="sm" />
                    </p>
                    <p className={invoice.dueDate < today ? 'mt-0.5 text-[13px] font-medium text-bad' : 'mt-0.5 text-[13px] text-ink-2'}>{lateText(invoice)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Money value={invoiceBalance(invoice)} strong />
                    {canSell ? (
                      <Button size="sm" variant="primary" icon={HandCoins} onClick={() => setPayId(invoice.id)}>
                        {tr(m.recordPayment)}
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Drawer>

      {payInvoice ? (
        <PaymentDialog open onClose={() => setPayId(null)} invoice={payInvoice} customer={data.customers.find((c) => c.id === payInvoice.customerId)} />
      ) : null}
    </>
  );
}
