/**
 * `receivables` — client accounts receivable by age (not yet due, 1–30,
 * 31–60, 61–90 and more than 90 days past due) and, for a chosen client, the
 * statement of account: invoices and payments in date order with a running
 * balance, printable on A4, with a quick "Record payment" on each open invoice.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, CalendarClock, CircleCheck, FilePlus2, HandCoins, Hourglass, Printer, ReceiptText, ScrollText, TriangleAlert, Wallet, X } from 'lucide-react';
import { BarChart, ChartCard, chartTable, formatAxisOMR, type ChartColor, type ChartDatum, type ChartSeries } from '@/core/charts';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { scrollToInPage } from '@/core/lib/scroll';
import { PrintPreview } from '@/core/print';
import {
  Alert,
  Badge,
  Button,
  Combobox,
  DataTable,
  DocText,
  EmptyState,
  Field,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  StatTile,
  cn,
  type Column,
} from '@/core/ui';
import {
  AGING_BUCKETS,
  agingBucketLabel,
  clientBalance,
  clientStatement,
  receivablesAging,
  terms,
  useLogistics,
  useLogisticsQuery,
  type AgingBucket,
  type AgingRow,
  type StatementEntry,
} from '@/sectors/logistics/data';
import { ClientCell, DateText, InvoiceStatusBadge, PeriodFilter } from './components/bits';
import { PaymentDialog } from './components/PaymentDialog';
import { StatementSheet } from './components/StatementDocument';
import { useBillingPermissions, useDays, useInvoiceRows, useTermsLabel, useToday } from './hooks';
import { ALL_DATES, csvAmount, isOpenPeriod, resolvePeriod, waybillsText, type InvoiceRow, type PeriodChoice, type PeriodPreset } from './lib';
import { m } from './messages';

const t = defineMessages({
  subtitle: {
    en: 'What clients owe and how late it is. Choose a client for the statement of account.',
    ar: 'ما على العملاء ومدى تأخره. اختر عميلاً لعرض كشف حسابه.',
  },
  total: { en: 'Total receivables', ar: 'إجمالي الذمم المدينة' },
  openInvoices: { en: '{n} open invoices', ar: 'فواتير مفتوحة: {n}' },
  notDue: { en: 'Not yet due', ar: 'غير مستحقة بعد' },
  shareOfTotal: { en: '{pct} of the total', ar: '{pct} من الإجمالي' },
  overdue: { en: 'Overdue', ar: 'متأخرة السداد' },
  overdueClients: { en: '{n} clients are late', ar: 'عملاء متأخرون: {n}' },
  nothingOverdue: { en: 'Nothing is past due', ar: 'لا توجد مبالغ متأخرة' },
  over90: { en: 'More than 90 days overdue', ar: 'متأخرة أكثر من 90 يوماً' },
  over90Hint: { en: 'Chase or provide for these', ar: 'تستوجب المتابعة أو تكوين مخصص' },
  none: { en: 'None', ar: 'لا يوجد' },
  chartTitle: { en: 'Receivables by client and age', ar: 'الذمم المدينة حسب العميل والعمر' },
  chartSubtitle: { en: 'Balance of each client split by how late it is. Select a bar to open the statement.', ar: 'رصيد كل عميل موزعاً حسب مدة التأخر. اختر شريطاً لفتح كشف الحساب.' },
  chartAria: { en: 'Stacked bars of each client’s receivables by aging bucket', ar: 'أشرطة متراكمة لذمم كل عميل حسب فئات العمر' },
  agingCaption: { en: 'Receivables aging by client', ar: 'أعمار الذمم المدينة حسب العميل' },
  agingTitle: { en: 'Aging by client', ar: 'أعمار الذمم حسب العميل' },
  agingAsOf: { en: 'As of {date}. Select a client to open the statement.', ar: 'كما في {date}. اختر عميلاً لفتح كشف حسابه.' },
  searchPlaceholder: { en: 'Search client', ar: 'ابحث عن عميل' },
  invoicesColumn: { en: 'Open invoices', ar: 'فواتير مفتوحة' },
  invoicesShort: { en: 'Invoices', ar: 'الفواتير' },
  oldestDue: { en: 'Oldest due date', ar: 'أقدم استحقاق' },
  oldestShort: { en: 'Oldest due', ar: 'أقدم استحقاق' },
  overLimit: { en: 'Over limit', ar: 'تجاوز الحد' },
  emptyAgingTitle: { en: 'No client owes anything', ar: 'لا توجد أرصدة على العملاء' },
  emptyAgingBody: { en: 'Open invoices appear here until they are paid in full.', ar: 'تظهر الفواتير المفتوحة هنا إلى أن تُسدَّد بالكامل.' },
  statementTitle: { en: 'Statement of account', ar: 'كشف حساب' },
  statementPick: { en: 'Choose a client to see invoices and payments with a running balance.', ar: 'اختر عميلاً لعرض فواتيره ودفعاته مع الرصيد الجاري.' },
  statementEmptyTitle: { en: 'No client selected', ar: 'لم يُختر عميل' },
  statementEmptyBody: { en: 'Select a row in the aging table, or pick any client here, including one that owes nothing.', ar: 'اختر صفاً من جدول الأعمار أو اختر أي عميل من هنا، حتى من لا رصيد عليه.' },
  clientField: { en: 'Client', ar: 'العميل' },
  printStatement: { en: 'Print statement', ar: 'طباعة كشف الحساب' },
  closeStatement: { en: 'Close statement', ar: 'إغلاق كشف الحساب' },
  balance: { en: 'Balance due', ar: 'الرصيد المستحق' },
  ofWhichOverdue: { en: 'Overdue', ar: 'منه متأخر' },
  unbilled: { en: 'Delivered, not yet invoiced', ar: 'مسلّمة ولم تُفوتر' },
  invoiceNow: { en: 'Invoice now', ar: 'فوترة الآن' },
  creditLimit: { en: 'Credit limit', ar: 'الحد الائتماني' },
  creditAvailable: { en: '{amount} still available', ar: 'المتاح {amount}' },
  overLimitAlert: {
    en: 'Open invoices plus unbilled deliveries come to {exposure}, which is {excess} above the credit limit.',
    ar: 'تجاوز هذا العميل حده الائتماني بمبلغ {excess}: الفواتير المفتوحة مع التسليمات غير المفوترة تبلغ {exposure} في المجموع.',
  },
  openInvoicesTitle: { en: 'Open invoices', ar: 'الفواتير المفتوحة' },
  noOpenInvoices: { en: 'This client has no open invoices.', ar: 'لا توجد فواتير مفتوحة على هذا العميل.' },
  recordPaymentFor: { en: 'Record payment for {number}', ar: 'تسجيل دفعة للفاتورة {number}' },
  transactions: { en: 'Transactions', ar: 'الحركات' },
  opening: { en: 'Balance brought forward', ar: 'رصيد مرحّل' },
  invoicedInPeriod: { en: 'Invoiced', ar: 'المفوتر' },
  receivedInPeriod: { en: 'Received', ar: 'المحصَّل' },
  closing: { en: 'Closing balance', ar: 'الرصيد الختامي' },
  typeInvoice: { en: 'Invoice', ar: 'فاتورة' },
  typePayment: { en: 'Payment', ar: 'دفعة' },
  debit: { en: 'Invoiced', ar: 'مدين' },
  credit: { en: 'Received', ar: 'دائن' },
  running: { en: 'Balance', ar: 'الرصيد' },
  noTransactionsTitle: { en: 'No transactions in this period', ar: 'لا توجد حركات في هذه الفترة' },
  noTransactionsBody: { en: 'Choose a wider period to see earlier invoices and payments.', ar: 'اختر فترة أوسع لعرض الفواتير والدفعات السابقة.' },
  csvCode: { en: 'Client code', ar: 'رمز العميل' },
  csvType: { en: 'Type', ar: 'النوع' },
});

const STATEMENT_PRESETS: readonly PeriodPreset[] = ['all', 'fy', 'last90', 'last30', 'custom'];
/**
 * Aging reads as severity, not as five unrelated categories: grey for what is not yet due, then yellow, orange
 * and red as the debt ages, and violet (the step past red on a UV-index style scale) for more than 90 days.
 * Pinned on purpose, so "31–60 days" can never take a reassuring green.
 */
const AGING_COLOR: Record<AgingBucket, ChartColor> = { current: 'neutral', d1_30: 4, d31_60: 2, d61_90: 8, d90_plus: 7 };
/** Short column headings of the aging table; the full wording is in the chart legend and the CSV file. */
const BUCKET_SHORT = defineMessages({
  current: { en: 'Not yet due', ar: 'غير مستحقة' },
  d1_30: { en: '1–30 days', ar: '1–30 يوماً' },
  d31_60: { en: '31–60 days', ar: '31–60 يوماً' },
  d61_90: { en: '61–90 days', ar: '61–90 يوماً' },
  d90_plus: { en: 'Over 90 days', ar: 'أكثر من 90 يوماً' },
});

export default function ReceivablesPage() {
  const { tr, L, lang, date: formatDate, money, pct } = useI18n();
  useDocumentTitle(tr(m.receivablesTitle));
  const { path } = useWorkspace();
  const [params, patchQuery] = useQueryParams();
  const { canBill } = useBillingPermissions();
  const days = useDays();
  const termsLabel = useTermsLabel();
  const today = useToday();
  const clients = useLogistics((state) => state.clients);
  const aging = useLogisticsQuery((data) => receivablesAging(data, today), [today]);
  const invoiceRows = useInvoiceRows();

  const requested = params.get('client');
  const client = clients.find((item) => item.id === requested);
  const clientId = client?.id ?? null;
  const [period, setPeriod] = useState<PeriodChoice>(ALL_DATES);
  const [paying, setPaying] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);

  const selectClient = (id: string | null) => patchQuery({ client: id ?? '' });

  // Bring the statement into view when a client is chosen (from the table, the chart or a link), inside the page
  // area only, so the top bar stays where it is.
  const statementRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (clientId) scrollToInPage(statementRef.current);
  }, [clientId]);

  const range = resolvePeriod(period, today);
  const statement = useLogisticsQuery(
    (data) => (clientId ? clientStatement(data, clientId, isOpenPeriod(range) ? undefined : range) : null),
    [clientId, range.from, range.to],
  );
  const position = useLogisticsQuery((data) => (clientId ? clientBalance(data, clientId, today) : null), [clientId, today]);
  const overLimitIds = useLogisticsQuery((data) => new Set(aging.rows.filter((row) => clientBalance(data, row.clientId, today).overLimit).map((row) => row.clientId)), [aging, today]);
  const clientAging = aging.rows.find((row) => row.clientId === clientId);
  const openInvoices = useMemo(
    () => invoiceRows.filter((row) => row.invoice.clientId === clientId && row.balance > 0).sort((a, b) => a.invoice.dueDate.localeCompare(b.invoice.dueDate)),
    [invoiceRows, clientId],
  );
  const payingInvoice = invoiceRows.find((row) => row.invoice.id === paying)?.invoice;

  const overdueClients = aging.rows.filter((row) => row.overdue > 0).length;
  const share = (part: number) => ltr(pct(aging.totals.total > 0 ? (part / aging.totals.total) * 100 : 0, 0));

  /* --------------------------------- chart -------------------------------- */

  const series: ChartSeries[] = AGING_BUCKETS.map((bucket) => ({ id: bucket, label: tr(agingBucketLabel[bucket]), color: AGING_COLOR[bucket] }));
  const chartData: ChartDatum[] = aging.rows.map((row) => ({
    key: row.clientId,
    label: L(row),
    values: Object.fromEntries(AGING_BUCKETS.map((bucket) => [bucket, row[bucket]])),
  }));

  /* ------------------------------ aging table ----------------------------- */

  const bucketColumn = (bucket: AgingBucket): Column<AgingRow> => ({
    key: bucket,
    header: tr(BUCKET_SHORT[bucket]),
    align: 'end',
    cell: (row) =>
      row[bucket] > 0 ? (
        <Money value={row[bucket]} plain className={bucket === 'current' ? undefined : bucket === 'd90_plus' ? 'font-semibold text-bad' : 'text-bad'} />
      ) : (
        <span className="text-ink-3">—</span>
      ),
    sortValue: (row) => row[bucket],
    footer: (rows) => <Money value={rows.reduce((total, row) => total + row[bucket], 0)} plain />,
  });

  const agingColumns: Column<AgingRow>[] = [
    {
      key: 'client',
      header: tr(terms.client),
      cell: (row) => (
        <span className="flex items-center gap-2">
          <ClientCell name={L(row)} code={row.code} className="max-w-48 2xl:max-w-72" />
          {overLimitIds.has(row.clientId) ? (
            <Badge tone="bad" icon={TriangleAlert} size="sm">
              {tr(t.overLimit)}
            </Badge>
          ) : null}
        </span>
      ),
      sortValue: (row) => L(row),
    },
    ...AGING_BUCKETS.map(bucketColumn),
    {
      key: 'total',
      header: tr(common.total),
      align: 'end',
      cell: (row) => <Money value={row.total} plain strong />,
      sortValue: (row) => row.total,
      footer: (rows) => <Money value={rows.reduce((total, row) => total + row.total, 0)} plain />,
    },
    {
      key: 'invoices',
      header: tr(t.invoicesShort),
      align: 'end',
      hideBelow: 'lg',
      cell: (row) => <span className="num">{row.openInvoices}</span>,
      sortValue: (row) => row.openInvoices,
      footer: (rows) => <span className="num">{rows.reduce((total, row) => total + row.openInvoices, 0)}</span>,
    },
    {
      key: 'oldest',
      header: tr(t.oldestShort),
      hideBelow: 'lg',
      cell: (row) => <DateText value={row.oldestDueDate} className={row.overdue > 0 ? 'text-bad' : undefined} />,
      sortValue: (row) => row.oldestDueDate ?? '',
    },
  ];

  /* ------------------------------- statement ------------------------------ */

  const openColumns: Column<InvoiceRow>[] = [
    {
      key: 'number',
      header: tr(terms.invoiceNo),
      cell: (row) => (
        <Link to={path(`billing/${row.invoice.id}`)} aria-label={tr(m.openInvoice, { number: row.invoice.number })} className="num font-medium text-accent-ink underline-offset-2 hover:underline">
          {row.invoice.number}
        </Link>
      ),
      sortValue: (row) => row.invoice.number,
    },
    { key: 'date', header: tr(common.date), hideBelow: 'md', cell: (row) => <DateText value={row.invoice.date} />, sortValue: (row) => row.invoice.date },
    {
      key: 'due',
      header: tr(terms.dueDate),
      cell: (row) => (
        <span className="flex flex-col">
          <DateText value={row.invoice.dueDate} />
          {row.daysPastDue > 0 ? <span className="text-xs whitespace-nowrap text-bad">{tr(m.overdueBy, { days: days(row.daysPastDue) })}</span> : null}
        </span>
      ),
      sortValue: (row) => row.invoice.dueDate,
    },
    { key: 'total', header: tr(common.total), align: 'end', hideBelow: 'md', cell: (row) => <Money value={row.total} plain />, sortValue: (row) => row.total },
    { key: 'paid', header: tr(m.paidAmount), align: 'end', hideBelow: 'md', cell: (row) => <Money value={row.paid} plain />, sortValue: (row) => row.paid },
    {
      key: 'balance',
      header: tr(common.balance),
      align: 'end',
      cell: (row) => <Money value={row.balance} plain strong />,
      sortValue: (row) => row.balance,
      footer: <Money value={openInvoices.reduce((total, row) => total + row.balance, 0)} plain />,
    },
    { key: 'status', header: tr(common.status), cell: (row) => <InvoiceStatusBadge status={row.displayStatus} size="sm" /> },
    ...(canBill
      ? ([
          {
            key: 'pay',
            header: tr(common.actions),
            align: 'end',
            cell: (row) => (
              <Button size="sm" icon={HandCoins} aria-label={tr(t.recordPaymentFor, { number: row.invoice.number })} onClick={() => setPaying(row.invoice.id)}>
                {tr(m.recordPayment)}
              </Button>
            ),
          },
        ] satisfies Column<InvoiceRow>[])
      : []),
  ];

  const entryColumns: Column<StatementEntry>[] = [
    { key: 'date', header: tr(common.date), cell: (entry) => <DateText value={entry.date} />, sortValue: (entry) => entry.date },
    {
      key: 'type',
      header: tr(common.type),
      cell: (entry) =>
        entry.type === 'invoice' ? (
          <Badge tone="neutral" icon={ReceiptText} size="sm">
            {tr(t.typeInvoice)}
          </Badge>
        ) : (
          <Badge tone="good" icon={HandCoins} size="sm">
            {tr(t.typePayment)}
          </Badge>
        ),
    },
    {
      key: 'ref',
      header: tr(common.reference),
      cell: (entry) => (
        <Link to={path(`billing/${entry.invoiceId}`)} aria-label={tr(m.openInvoice, { number: entry.invoiceNumber })} className="num font-medium text-accent-ink underline-offset-2 hover:underline">
          {entry.ref}
        </Link>
      ),
    },
    {
      key: 'description',
      header: tr(common.description),
      hideBelow: 'md',
      // Written by the data layer ("Payment received for FINV-2026-00567"): the document number stays whole in Arabic.
      cell: (entry) => (
        <span className="text-ink-2">
          <DocText text={L(entry, 'description')} />
        </span>
      ),
    },
    {
      key: 'debit',
      header: tr(t.debit),
      align: 'end',
      cell: (entry) => (entry.debit ? <Money value={entry.debit} plain /> : <span className="text-ink-3">—</span>),
      footer: <Money value={statement?.totalDebit ?? 0} plain />,
    },
    {
      key: 'credit',
      header: tr(t.credit),
      align: 'end',
      cell: (entry) => (entry.credit ? <Money value={entry.credit} plain /> : <span className="text-ink-3">—</span>),
      footer: <Money value={statement?.totalCredit ?? 0} plain />,
    },
    { key: 'balance', header: tr(t.running), align: 'end', cell: (entry) => <Money value={entry.balance} plain strong />, footer: <Money value={statement?.closing ?? 0} plain /> },
  ];

  return (
    <>
      <PageHeader title={tr(m.receivablesTitle)} subtitle={tr(t.subtitle)} />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label={tr(t.total)} value={<Money value={aging.totals.total} />} icon={Wallet} hint={tr(t.openInvoices, { n: aging.totals.openInvoices })} />
        <StatTile label={tr(t.notDue)} value={<Money value={aging.totals.current} />} icon={Hourglass} hint={tr(t.shareOfTotal, { pct: share(aging.totals.current) })} />
        <StatTile
          label={tr(t.overdue)}
          value={<Money value={aging.totals.overdue} />}
          icon={CalendarClock}
          tone={aging.totals.overdue > 0 ? 'bad' : 'good'}
          hint={aging.totals.overdue > 0 ? tr(t.overdueClients, { n: overdueClients }) : tr(t.nothingOverdue)}
        />
        <StatTile
          label={tr(t.over90)}
          value={<Money value={aging.totals.d90_plus} />}
          tone={aging.totals.d90_plus > 0 ? 'bad' : 'good'}
          hint={aging.totals.d90_plus > 0 ? tr(t.over90Hint) : tr(t.none)}
        />
      </div>

      {aging.rows.length > 0 ? (
        <ChartCard
          className="mb-4"
          title={tr(t.chartTitle)}
          subtitle={tr(t.chartSubtitle)}
          legend={series}
          table={chartTable(chartData, series, { categoryHeader: tr(terms.client), format: money, total: tr(common.total) })}
        >
          <BarChart
            data={chartData}
            series={series}
            mode="stacked"
            orientation="horizontal"
            valueFormat={formatAxisOMR}
            tooltipFormat={money}
            ariaLabel={tr(t.chartAria)}
            onSelect={(datum) => (datum.key ? selectClient(datum.key) : undefined)}
          />
        </ChartCard>
      ) : null}

      <Panel title={tr(t.agingTitle)} subtitle={tr(t.agingAsOf, { date: formatDate(aging.asOf, 'long') })} padding="none">
        <DataTable
          bare
          caption={tr(t.agingCaption)}
          columns={agingColumns}
          rows={aging.rows}
          rowKey={(row) => row.clientId}
          onRowClick={(row) => selectClient(row.clientId)}
          rowClassName={(row) => (row.clientId === clientId ? 'bg-accent-soft/50' : undefined)}
          pageSize={0}
          search={{ placeholder: tr(t.searchPlaceholder), text: (row) => `${row.code} ${row.name_ar} ${row.name_en}` }}
          csv={{
            filename: `receivables-aging-${aging.asOf}.csv`,
            headers: [tr(t.csvCode), tr(terms.client), ...AGING_BUCKETS.map((bucket) => tr(agingBucketLabel[bucket])), tr(common.total), tr(t.invoicesColumn), tr(t.oldestDue)],
            row: (row) => [row.code, L(row), ...AGING_BUCKETS.map((bucket) => csvAmount(row[bucket])), csvAmount(row.total), row.openInvoices, row.oldestDueDate ?? ''],
          }}
          empty={<EmptyState icon={CircleCheck} title={tr(t.emptyAgingTitle)} description={tr(t.emptyAgingBody)} />}
        />
      </Panel>

      <div ref={statementRef} className="mt-4 scroll-mt-4" data-testid="client-statement">
        <Panel
          title={tr(t.statementTitle)}
          subtitle={client ? `${L(client)} (${client.code})` : tr(t.statementPick)}
          actions={
            client ? (
              <>
                <Button size="sm" icon={Printer} onClick={() => setPrinting(true)} data-testid="print-statement">
                  {tr(t.printStatement)}
                </Button>
                <Button size="sm" variant="ghost" icon={X} onClick={() => selectClient(null)}>
                  {tr(t.closeStatement)}
                </Button>
              </>
            ) : undefined
          }
        >
          <div className="flex flex-wrap items-end gap-3">
            <Field label={tr(t.clientField)} className="w-full sm:w-80">
              <Combobox
                value={clientId}
                onChange={selectClient}
                placeholder={tr(m.chooseClient)}
                clearable
                options={clients.map((item) => ({ value: item.id, label: L(item), hint: item.code }))}
              />
            </Field>
            {client ? <PeriodFilter value={period} onChange={setPeriod} presets={STATEMENT_PRESETS} today={today} /> : null}
          </div>

          {!client || !statement || !position ? (
            <EmptyState className="py-10" icon={ScrollText} title={tr(t.statementEmptyTitle)} description={tr(t.statementEmptyBody)} />
          ) : (
            <div className="mt-5 flex flex-col gap-6">
              {position.overLimit ? (
                <Alert tone="bad">{tr(t.overLimitAlert, { exposure: money(position.exposure), excess: money(position.exposure - position.creditLimit) })}</Alert>
              ) : null}
              <KeyValue
                columns={4}
                items={[
                  { label: tr(t.balance), value: <Money value={position.balance} strong /> },
                  { label: tr(t.ofWhichOverdue), value: <Money value={position.overdue} className={position.overdue > 0 ? 'text-bad' : undefined} /> },
                  {
                    label: tr(t.unbilled),
                    value: (
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Money value={position.unbilled} />
                        {position.unbilledTrips > 0 ? <span className="font-normal text-ink-2">{waybillsText(position.unbilledTrips, lang)}</span> : null}
                        {canBill && position.unbilledTrips > 0 ? (
                          <LinkButton to={path(`billing?new=1&client=${client.id}`)} size="sm" icon={FilePlus2}>
                            {tr(t.invoiceNow)}
                          </LinkButton>
                        ) : null}
                      </span>
                    ),
                  },
                  {
                    label: `${tr(t.creditLimit)} (${termsLabel(client.paymentTermsDays)})`,
                    value:
                      position.creditLimit > 0 ? (
                        <span className="flex flex-col">
                          <Money value={position.creditLimit} />
                          {position.creditAvailable !== null && position.creditAvailable >= 0 ? (
                            <span className="text-xs font-normal text-ink-2">{tr(t.creditAvailable, { amount: money(position.creditAvailable) })}</span>
                          ) : null}
                        </span>
                      ) : (
                        tr(m.noLimit)
                      ),
                  },
                ]}
              />

              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-ink">{tr(t.openInvoicesTitle)}</h3>
                {openInvoices.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-line-strong px-4 py-4 text-sm text-ink-2">{tr(t.noOpenInvoices)}</p>
                ) : (
                  <DataTable caption={tr(t.openInvoicesTitle)} columns={openColumns} rows={openInvoices} rowKey={(row) => row.invoice.id} pageSize={0} dense />
                )}
              </section>

              <section className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-ink">{tr(t.transactions)}</h3>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg border border-line bg-canvas px-4 py-3 text-sm lg:grid-cols-4">
                  {[
                    { label: tr(t.opening), value: statement.opening },
                    { label: tr(t.invoicedInPeriod), value: statement.totalDebit },
                    { label: tr(t.receivedInPeriod), value: statement.totalCredit },
                    { label: tr(t.closing), value: statement.closing, strong: true },
                  ].map((item) => (
                    <div key={item.label} className="min-w-0">
                      <dt className="text-[13px] text-ink-2">{item.label}</dt>
                      <dd className={cn('text-ink', item.strong && 'font-semibold')}>
                        <Money value={item.value} />
                      </dd>
                    </div>
                  ))}
                </dl>
                <DataTable
                  caption={tr(t.transactions)}
                  columns={entryColumns}
                  rows={statement.entries}
                  rowKey={(entry) => `${entry.type}-${entry.ref}`}
                  pageSize={25}
                  dense
                  csv={{
                    filename: `statement-${client.code}-${today}.csv`,
                    headers: [tr(common.date), tr(t.csvType), tr(common.reference), tr(terms.invoiceNo), tr(common.description), tr(t.debit), tr(t.credit), tr(t.running)],
                    row: (entry) => [
                      entry.date,
                      tr(entry.type === 'invoice' ? t.typeInvoice : t.typePayment),
                      entry.ref,
                      entry.invoiceNumber,
                      L(entry, 'description'),
                      csvAmount(entry.debit),
                      csvAmount(entry.credit),
                      csvAmount(entry.balance),
                    ],
                  }}
                  empty={<EmptyState icon={Banknote} title={tr(t.noTransactionsTitle)} description={tr(t.noTransactionsBody)} />}
                />
              </section>
            </div>
          )}
        </Panel>
      </div>

      {payingInvoice ? <PaymentDialog invoice={payingInvoice} open onClose={() => setPaying(null)} /> : null}
      {client && statement ? (
        <PrintPreview open={printing} onClose={() => setPrinting(false)} title={`${tr(t.statementTitle)} ${client.code}`} fileName={`statement-${client.code}-${today}`}>
          <StatementSheet
            client={client}
            statement={statement}
            period={range}
            today={today}
            aging={clientAging ?? { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0, total: 0 }}
          />
        </PrintPreview>
      ) : null}
    </>
  );
}
