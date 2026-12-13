/**
 * `billing` — the freight tax invoice register: the month's figures from the
 * group ledger, every invoice with its payment position, and the two ways to
 * issue one (from delivered waybills, or for a month of a client contract).
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Banknote, CalendarClock, FilePlus2, FileText, PackageCheck, Percent, ReceiptText } from 'lucide-react';
import { formatNumber, monthKey } from '@/core/date';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useLedgerEntries } from '@/core/ledger';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryUpdate } from '@/core/lib/query';
import { useVat } from '@/core/settings';
import {
  Button,
  DataTable,
  EmptyState,
  matchesSearch,
  Money,
  PageHeader,
  SearchInput,
  Select,
  StatTile,
  cn,
  type Column,
} from '@/core/ui';
import {
  dashboardKpis,
  inPeriod,
  invoiceDisplayStatus,
  invoiceSource,
  terms,
  useLogistics,
  useLogisticsQuery,
  type Invoice,
  type InvoiceDisplayStatus,
  type InvoiceSource,
} from '@/sectors/logistics/data';
import { RecordsNotice, useRecordsStart } from '@/sectors/logistics/shared';
import { ClientCell, DateText, InvoiceStatusBadge, PeriodFilter } from './components/bits';
import { ContractInvoiceDialog } from './components/ContractInvoiceDialog';
import { InvoiceFromWaybillsDialog } from './components/InvoiceFromWaybillsDialog';
import { useBillingPermissions, useDays, useInvoiceRows, useToday } from './hooks';
import { ALL_DATES, csvAmount, resolvePeriod, waybillsText, type InvoiceRow, type PeriodChoice } from './lib';
import { m } from './messages';

const t = defineMessages({
  subtitle: {
    en: 'Tax invoices issued from delivered waybills and monthly client contracts, with what has been paid and what is still owed.',
    ar: 'الفواتير الضريبية الصادرة عن البوالص المسلّمة وعقود العملاء الشهرية، مع المدفوع منها والمتبقي.',
  },
  invoicedThisMonth: { en: 'Invoiced this month, net', ar: 'المفوتر هذا الشهر (الصافي)' },
  invoicedSplit: { en: 'Waybills {freight}, contracts {contract}', ar: 'بوالص {freight}، عقود {contract}' },
  vatThisMonth: { en: 'VAT this month', ar: 'ضريبة هذا الشهر' },
  vatHint: { en: 'Output VAT at {rate}', ar: 'ضريبة القيمة المضافة على المخرجات بنسبة {rate}' },
  vatHintMixed: { en: 'Output VAT at the rates invoiced ({rates})', ar: 'ضريبة المخرجات بالنسب المفوترة ({rates})' },
  vatHintNew: { en: 'New invoices at {rate}', ar: 'الفواتير الجديدة بنسبة {rate}' },
  vatOff: { en: 'VAT is switched off', ar: 'الضريبة معطّلة' },
  outstanding: { en: 'Outstanding receivables', ar: 'الذمم القائمة' },
  openInvoices: { en: '{n} open invoices', ar: 'فواتير مفتوحة: {n}' },
  overdueAmount: { en: 'Overdue amount', ar: 'المبالغ المتأخرة' },
  overdueInvoices: { en: '{n} overdue invoices', ar: 'فواتير متأخرة: {n}' },
  noneOverdue: { en: 'Nothing is past due', ar: 'لا توجد مبالغ متأخرة' },
  uninvoiced: { en: 'Delivered, not yet invoiced', ar: 'مسلّمة ولم تُفوتر' },
  uninvoicedValue: { en: 'Worth {amount} net', ar: 'بقيمة {amount} صافي' },
  allInvoiced: { en: 'Every delivery is invoiced', ar: 'كل التسليمات مفوترة' },
  searchPlaceholder: { en: 'Search invoice, client or waybill', ar: 'ابحث برقم الفاتورة أو العميل أو البوليصة' },
  statusFilter: { en: 'Status', ar: 'الحالة' },
  clientFilter: { en: 'Client', ar: 'العميل' },
  sourceFilter: { en: 'Billed for', ar: 'موضوع الفاتورة' },
  allSources: { en: 'Waybills and contracts', ar: 'البوالص والعقود' },
  registerCaption: { en: 'Freight invoice register', ar: 'سجل فواتير الشحن' },
  emptyTitle: { en: 'No invoices match these filters', ar: 'لا توجد فواتير تطابق عوامل التصفية' },
  emptyBody: { en: 'Change the status, client or period, or clear the filters.', ar: 'غيّر الحالة أو العميل أو الفترة، أو امسح عوامل التصفية.' },
  clearFilters: { en: 'Clear filters', ar: 'مسح عوامل التصفية' },
  firstTitle: { en: 'No invoices yet', ar: 'لا توجد فواتير بعد' },
  firstBody: { en: 'Issue the first invoice from delivered waybills.', ar: 'أصدر أول فاتورة من البوالص المسلّمة.' },
  totalsNote: { en: 'Totals leave out void invoices.', ar: 'المجاميع لا تشمل الفواتير الملغاة.' },
  contractMonth: { en: 'Contract, {month}', ar: 'عقد، {month}' },
  vatShort: { en: 'VAT', ar: 'الضريبة' },
  dueShort: { en: 'Due', ar: 'الاستحقاق' },
  lateBy: { en: '{days} late', ar: 'منذ {days}' },
  csvSource: { en: 'Billed for', ar: 'موضوع الفاتورة' },
  csvClientCode: { en: 'Client code', ar: 'رمز العميل' },
});

const STATUS_FILTERS: readonly InvoiceDisplayStatus[] = ['unpaid', 'partially_paid', 'overdue', 'paid', 'void'];
const isStatus = (value: string | null): value is InvoiceDisplayStatus => STATUS_FILTERS.includes(value as InvoiceDisplayStatus);

/** Which "create invoice" dialog is open, with what it starts from. */
type Creating = { kind: 'waybills'; clientId: string | null } | { kind: 'contract'; contractId: string | null; month: string | null };

/** `?new=1&client=<id>` opens "Invoice waybills"; `?new=contract&contract=<id>&month=<YYYY-MM>` opens "Invoice contract month". */
function creatingFrom(params: URLSearchParams): Creating | null {
  const kind = params.get('new');
  if (!kind) return null;
  return kind === 'contract' ? { kind: 'contract', contractId: params.get('contract'), month: params.get('month') } : { kind: 'waybills', clientId: params.get('client') };
}

export default function InvoicesPage() {
  const { tr, L, lang, month: formatMonth, money } = useI18n();
  useDocumentTitle(tr(m.invoicesTitle));
  const navigate = useNavigate();
  const { path } = useWorkspace();
  const [params] = useSearchParams();
  const updateQuery = useQueryUpdate();
  const { canBill } = useBillingPermissions();
  const recordsStart = useRecordsStart('invoices');
  const days = useDays();
  const vat = useVat();
  const today = useToday();
  const ledger = useLedgerEntries();
  const kpis = useLogisticsQuery((data) => dashboardKpis(data, ledger), [ledger]);
  const clients = useLogistics((state) => state.clients);
  const rows = useInvoiceRows();

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<InvoiceDisplayStatus | ''>(() => (isStatus(params.get('status')) ? (params.get('status') as InvoiceDisplayStatus) : ''));
  const [clientId, setClientId] = useState(() => (params.get('new') ? '' : (params.get('client') ?? '')));
  const [source, setSource] = useState<InvoiceSource | ''>('');
  const [period, setPeriod] = useState<PeriodChoice>(ALL_DATES);

  // A link may ask for a create dialog (`?new=…`). The request is taken out of the address once it is
  // honoured, so Back from the new invoice returns to the register and not into the dialog again.
  const [creating, setCreating] = useState<Creating | null>(() => creatingFrom(params));
  useEffect(() => {
    const requested = creatingFrom(params);
    if (!requested) return;
    setCreating(requested);
    updateQuery((next) => ['new', 'client', 'contract', 'month'].forEach((key) => next.delete(key)));
  }, [params, updateQuery]);
  const closeDialog = () => setCreating(null);
  const created = (invoice: Invoice) => navigate(path(`billing/${invoice.id}`));

  const range = resolvePeriod(period, today);
  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        if (status && row.displayStatus !== status) return false;
        if (clientId && row.invoice.clientId !== clientId) return false;
        if (source && row.invoice.source !== source) return false;
        if (!inPeriod(row.invoice.date, range)) return false;
        return !query || matchesSearch(row.searchText, query);
      }),
    [rows, status, clientId, source, range.from, range.to, query],
  );
  const live = filtered.filter((row) => row.invoice.status !== 'void');
  const sum = (pick: (row: InvoiceRow) => number) => live.reduce((total, row) => total + pick(row), 0);
  const hasVoid = filtered.length !== live.length;
  const filtersActive = Boolean(status || clientId || source || period.preset !== 'all' || query);
  const clearFilters = () => {
    setQuery('');
    setStatus('');
    setClientId('');
    setSource('');
    setPeriod(ALL_DATES);
  };

  // The rate behind "VAT this month" is the one each invoice of the month was issued at, not today's setting.
  const rateText = (ratePct: number) => ltr(`${formatNumber(ratePct, { maxDecimals: 2 })}%`);
  const monthRates = useMemo(() => {
    const month = monthKey(today);
    const rates = new Set<number>();
    for (const row of rows) if (row.invoice.status !== 'void' && monthKey(row.invoice.date) === month && row.invoice.totals.ratePct > 0) rates.add(row.invoice.totals.ratePct);
    return [...rates].sort((a, b) => a - b);
  }, [rows, today]);
  const vatHint =
    monthRates.length === 1
      ? tr(t.vatHint, { rate: rateText(monthRates[0]!) })
      : monthRates.length > 1
        ? tr(t.vatHintMixed, { rates: monthRates.map(rateText).join(lang === 'ar' ? '، ' : ', ') })
        : vat.vatEnabled
          ? tr(t.vatHintNew, { rate: rateText(vat.ratePct) })
          : tr(t.vatOff);

  const overdueCount = rows.filter((row) => row.displayStatus === 'overdue').length;
  const openCount = rows.filter((row) => row.balance > 0).length;
  const clientOptions = useMemo(() => {
    const withInvoices = new Set(rows.map((row) => row.invoice.clientId));
    return clients
      .filter((client) => withInvoices.has(client.id))
      .map((client) => ({ value: client.id, label: L(client) }))
      .sort((a, b) => a.label.localeCompare(b.label, lang));
  }, [rows, clients, L, lang]);

  const sourceText = (invoice: Invoice) =>
    invoice.source === 'contract'
      ? tr(t.contractMonth, { month: invoice.contractMonth ? formatMonth(invoice.contractMonth, 'long') : '' })
      : waybillsText(invoice.lines.length, lang);
  const voided = (row: InvoiceRow) => row.invoice.status === 'void';
  const figure = (row: InvoiceRow, value: number) => <Money value={value} plain className={voided(row) ? 'text-ink-3 line-through' : undefined} />;

  const columns: Column<InvoiceRow>[] = [
    {
      key: 'number',
      header: tr(terms.invoiceNo),
      cell: (row) => (
        <span className="flex flex-col">
          <span className="num font-medium text-accent-ink">{row.invoice.number}</span>
          <span className="text-xs whitespace-nowrap text-ink-2">{sourceText(row.invoice)}</span>
        </span>
      ),
      sortValue: (row) => row.invoice.number,
    },
    { key: 'date', header: tr(common.date), hideBelowWidth: 768, cell: (row) => <DateText value={row.invoice.date} />, sortValue: (row) => row.invoice.date },
    {
      key: 'client',
      header: tr(terms.client),
      cell: (row) => <ClientCell name={L(row.invoice.client)} code={row.invoice.client.code} className="max-w-40 2xl:max-w-64" />,
      sortValue: (row) => L(row.invoice.client),
    },
    { key: 'net', header: tr(m.net), align: 'end', hideBelowWidth: 1152, cell: (row) => figure(row, row.net), sortValue: (row) => row.net, footer: <Money value={sum((row) => row.net)} plain /> },
    { key: 'vat', header: tr(t.vatShort), align: 'end', hideBelowWidth: 1152, cell: (row) => figure(row, row.vat), sortValue: (row) => row.vat, footer: <Money value={sum((row) => row.vat)} plain /> },
    { key: 'total', header: tr(common.total), align: 'end', cell: (row) => figure(row, row.total), sortValue: (row) => row.total, footer: <Money value={sum((row) => row.total)} plain /> },
    { key: 'paid', header: tr(m.paidAmount), align: 'end', hideBelowWidth: 896, cell: (row) => figure(row, row.paid), sortValue: (row) => row.paid, footer: <Money value={sum((row) => row.paid)} plain /> },
    {
      key: 'balance',
      header: tr(common.balance),
      align: 'end',
      cell: (row) => <Money value={row.balance} plain strong={row.balance > 0} className={cn(row.balance === 0 && 'text-ink-3')} />,
      sortValue: (row) => row.balance,
      footer: <Money value={sum((row) => row.balance)} plain />,
    },
    {
      key: 'due',
      header: tr(t.dueShort),
      cell: (row) => (
        <span className="flex flex-col">
          <DateText value={row.invoice.dueDate} />
          {row.daysPastDue > 0 ? <span className="text-xs whitespace-nowrap text-bad">{tr(t.lateBy, { days: days(row.daysPastDue) })}</span> : null}
        </span>
      ),
      sortValue: (row) => row.invoice.dueDate,
    },
    { key: 'status', header: tr(common.status), cell: (row) => <InvoiceStatusBadge status={row.displayStatus} size="sm" />, sortValue: (row) => STATUS_FILTERS.indexOf(row.displayStatus) },
  ];

  return (
    <>
      <PageHeader
        title={tr(m.invoicesTitle)}
        subtitle={tr(t.subtitle)}
        actions={
          canBill ? (
            <>
              <Button icon={FileText} onClick={() => setCreating({ kind: 'contract', contractId: null, month: null })} data-testid="new-contract-invoice">
                {tr(m.invoiceContractMonth)}
              </Button>
              <Button variant="primary" icon={FilePlus2} onClick={() => setCreating({ kind: 'waybills', clientId: null })} data-testid="new-waybill-invoice">
                {tr(m.invoiceWaybills)}
              </Button>
            </>
          ) : undefined
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        <StatTile
          label={tr(t.invoicedThisMonth)}
          value={<Money value={kpis.revenueMtd} />}
          icon={ReceiptText}
          hint={tr(t.invoicedSplit, { freight: money(kpis.freightRevenueMtd), contract: money(kpis.contractRevenueMtd) })}
        />
        <StatTile
          label={tr(t.vatThisMonth)}
          value={<Money value={kpis.outputVatMtd} />}
          icon={Percent}
          hint={vatHint}
        />
        <StatTile
          label={tr(t.outstanding)}
          value={<Money value={kpis.receivables} />}
          icon={Banknote}
          hint={tr(t.openInvoices, { n: openCount })}
          to={path('receivables')}
        />
        <StatTile
          label={tr(t.overdueAmount)}
          value={<Money value={kpis.overdueReceivables} />}
          icon={CalendarClock}
          tone={kpis.overdueReceivables > 0 ? 'bad' : 'good'}
          hint={overdueCount > 0 ? tr(t.overdueInvoices, { n: overdueCount }) : tr(t.noneOverdue)}
          onClick={overdueCount > 0 ? () => setStatus('overdue') : undefined}
        />
        <StatTile
          className="col-span-2 lg:col-span-1"
          label={tr(t.uninvoiced)}
          value={waybillsText(kpis.uninvoicedTrips, lang)}
          icon={PackageCheck}
          tone={kpis.uninvoicedTrips > 0 ? 'warn' : 'good'}
          hint={kpis.uninvoicedTrips > 0 ? tr(t.uninvoicedValue, { amount: money(kpis.uninvoicedAmount) }) : tr(t.allInvoiced)}
          onClick={canBill && kpis.uninvoicedTrips > 0 ? () => setCreating({ kind: 'waybills', clientId: null }) : undefined}
        />
      </div>

      <RecordsNotice kind="invoices" period={range} recordsStart={recordsStart} className="mb-4" />

      <DataTable
        caption={tr(t.registerCaption)}
        columns={columns}
        rows={filtered}
        rowKey={(row) => row.invoice.id}
        onRowClick={(row) => navigate(path(`billing/${row.invoice.id}`))}
        initialSort={{ key: 'date', dir: 'desc' }}
        dense
        toolbar={
          <>
            <SearchInput value={query} onChange={setQuery} placeholder={tr(t.searchPlaceholder)} aria-label={tr(t.searchPlaceholder)} className="w-full sm:w-64" />
            <Select
              aria-label={tr(t.statusFilter)}
              value={status}
              onChange={(value) => setStatus(value as InvoiceDisplayStatus | '')}
              options={[{ value: '', label: tr(m.allStatuses) }, ...STATUS_FILTERS.map((value) => ({ value, label: tr(invoiceDisplayStatus[value]) }))]}
              className="w-[calc(50%-0.25rem)] sm:w-40"
            />
            <Select
              aria-label={tr(t.clientFilter)}
              value={clientId}
              onChange={setClientId}
              options={[{ value: '', label: tr(m.allClients) }, ...clientOptions]}
              className="w-[calc(50%-0.25rem)] sm:w-52"
            />
            <Select
              aria-label={tr(t.sourceFilter)}
              value={source}
              onChange={(value) => setSource(value as InvoiceSource | '')}
              options={[
                { value: '', label: tr(t.allSources) },
                { value: 'waybills', label: tr(invoiceSource.waybills) },
                { value: 'contract', label: tr(invoiceSource.contract) },
              ]}
              className="w-full sm:w-48"
            />
            <PeriodFilter value={period} onChange={setPeriod} today={today} className="w-full sm:w-auto" />
          </>
        }
        csv={{
          filename: `freight-invoices-${today}.csv`,
          headers: [
            tr(terms.invoiceNo),
            tr(common.date),
            tr(t.csvClientCode),
            tr(terms.client),
            tr(t.csvSource),
            tr(m.net),
            tr(common.vat),
            tr(common.total),
            tr(m.paidAmount),
            tr(common.balance),
            tr(terms.dueDate),
            tr(common.status),
          ],
          row: (row) => [
            row.invoice.number,
            row.invoice.date,
            row.invoice.client.code,
            L(row.invoice.client),
            sourceText(row.invoice),
            csvAmount(row.net),
            csvAmount(row.vat),
            csvAmount(row.total),
            csvAmount(row.paid),
            csvAmount(row.balance),
            row.invoice.dueDate,
            tr(invoiceDisplayStatus[row.displayStatus]),
          ],
        }}
        empty={
          rows.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title={tr(t.firstTitle)}
              description={tr(t.firstBody)}
              action={
                canBill ? (
                  <Button variant="primary" size="sm" onClick={() => setCreating({ kind: 'waybills', clientId: null })}>
                    {tr(m.invoiceWaybills)}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              title={tr(t.emptyTitle)}
              description={tr(t.emptyBody)}
              action={
                filtersActive ? (
                  <Button size="sm" onClick={clearFilters}>
                    {tr(t.clearFilters)}
                  </Button>
                ) : undefined
              }
            />
          )
        }
      />
      {hasVoid ? <p className="mt-2 text-[13px] text-ink-2">{tr(t.totalsNote)}</p> : null}

      {creating?.kind === 'waybills' && canBill ? <InvoiceFromWaybillsDialog open onClose={closeDialog} initialClientId={creating.clientId} onCreated={created} /> : null}
      {creating?.kind === 'contract' && canBill ? (
        <ContractInvoiceDialog open onClose={closeDialog} initialContractId={creating.contractId} initialMonth={creating.month} onCreated={created} />
      ) : null}
    </>
  );
}
