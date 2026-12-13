/**
 * Orders & receipts history: today's and recent orders with their ticket, order and receipt numbers, a search
 * by number, filters by period, order type, status and tender, the totals of the period, the order detail
 * drawer (reprint, refund) and a CSV export for the manager.
 *
 * A refunded receipt has two rows: the receipt on the moment it was paid and its refund, with negative
 * figures, on the moment the money went back — so a refund of an earlier day's receipt shows as negative
 * sales on the refund day, as the sales figures and the ledger have it.
 *
 * Deep links: `?order=<order or receipt number>` opens that order; `?status=open|paid|refunded|void` presets the status filter.
 */
import { useMemo, useState } from 'react';
import { FilterX, Percent, ReceiptText, SearchX } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { todayISO, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { formatAmount } from '@/core/money';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import { Alert, Badge, Button, cn, DataTable, DateInput, EmptyState, Money, PageHeader, Panel, SearchInput, Select, StatTile, type Column } from '@/core/ui';
import {
  DELIVERY_CHANNEL_LABELS,
  ORDER_MODES,
  ORDER_MODE_LABELS,
  ORDER_RETENTION_DAYS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  RESTAURANT_ROLES,
  averageTicket,
  findBranch,
  findOrder,
  findOrderByNumberOrReceipt,
  rc,
  revenueOf,
  useRestaurant,
  type Order,
} from '@/sectors/restaurant/data';
import { MODE_ICON, ROW_STATUS_LOOK, RowStatusBadge, TENDER_ICON, staffBi, staffName } from './components/common';
import { OrderDrawer } from './components/OrderDrawer';
import { PrintHost, type PrintJob } from './components/PrintHost';
import { refundNoteJob } from './components/printJobs';
import {
  PERIOD_PRESETS,
  STATUS_FILTERS,
  earliestKeptDay,
  filterRows,
  orderRows,
  parseStatusFilter,
  presetPeriod,
  rowCounts,
  salesOfRows,
  tenderMethods,
  type ModeFilter,
  type OrderRow,
  type PeriodPreset,
  type StatusFilter,
  type TenderFilter,
} from './lib';
import { m } from './messages';
// The till's void / refund dialog is the café's one: a refund reads and works the same at the till and here.
import { VoidOrderModal } from '../pos/checkout/VoidOrderModal';

export default function OrdersPage() {
  const { tr, lang, date, time, num, money } = useI18n();
  useDocumentTitle(tr(m.ordersTitle));
  const { path } = useWorkspace();
  const vat = useVat();
  const data = useRestaurant();
  const canExport = useHasRole(RESTAURANT_ROLES.reports);
  const [params, patchQuery] = useQueryParams();
  const today = todayISO();

  const linked = params.get('order');
  // Arriving through a link to one order: look for it by number across everything still kept.
  const [query, setQuery] = useState(linked ?? '');
  const [preset, setPreset] = useState<PeriodPreset>(linked ? 'recent' : 'today');
  const [day, setDay] = useState<ISODate | ''>('');
  const [mode, setMode] = useState<ModeFilter>('all');
  const [status, setStatus] = useState<StatusFilter>(() => parseStatusFilter(params.get('status')));
  const [tender, setTender] = useState<TenderFilter>('all');
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);

  const branch = useMemo(() => findBranch(data), [data]);
  const tableLabels = useMemo(() => new Map((branch?.tables ?? []).map((table) => [table.id, table.label])), [branch]);
  const period = useMemo(() => presetPeriod(preset, today, day), [preset, today, day]);
  const singleDay = period.from === period.to;

  const rows = useMemo(
    () => orderRows(data.orders, { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, menuPricesIncludeVat: vat.menuPricesIncludeVat }, data.activeBranchId),
    [data.orders, data.activeBranchId, vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat],
  );

  /** Who and where, in both languages, so a search finds the row whatever the interface language is. */
  const guestText = (order: Order): string => {
    if (order.mode === 'dine_in') return tableLabels.get(order.tableId ?? '') ?? '';
    if (order.mode === 'delivery') return order.channel ? `${DELIVERY_CHANNEL_LABELS[order.channel].en} ${DELIVERY_CHANNEL_LABELS[order.channel].ar}` : '';
    return '';
  };
  const extraText = (row: OrderRow): string => {
    const cashier = staffBi(row.order.cashierId ?? row.order.waiterId);
    return `${guestText(row.order)} ${cashier.en} ${cashier.ar} ${ORDER_MODE_LABELS[row.order.mode].en} ${ORDER_MODE_LABELS[row.order.mode].ar}`;
  };

  const periodRows = useMemo(() => rows.filter((row) => row.date >= period.from && row.date <= period.to), [rows, period]);
  const visible = useMemo(
    () => filterRows(rows, { period, mode, status, tender, query }, extraText),
    // `extraText` reads the table labels and the staff list, which change with the data.
    [rows, period, mode, status, tender, query, tableLabels],
  );

  const revenue = useMemo(() => revenueOf(data, period), [data, period]);
  const average = useMemo(() => averageTicket(data, period), [data, period]);
  const counts = useMemo(() => rowCounts(periodRows), [periodRows]);
  const listed = useMemo(() => salesOfRows(periodRows), [periodRows]);
  const visibleSales = useMemo(() => salesOfRows(visible), [visible]);
  // Receipts that left the retention window count in the figures but are no longer listed.
  const archivedInPeriod = listed.receipts !== revenue.orders || listed.net !== revenue.net;
  const earlierRefunds = periodRows.some((row) => row.kind === 'refund' && !!row.order.paidAt && toOmanDate(row.order.paidAt) < period.from);

  const selected = linked ? (findOrderByNumberOrReceipt(data, linked) ?? null) : null;
  const voiding = voidingId ? (findOrder(data, voidingId) ?? null) : null;
  const filtersActive = query.trim() !== '' || preset !== 'today' || mode !== 'all' || status !== 'all' || tender !== 'all';

  /** Set or (with `null`) remove parameters of the address, starting from the address bar itself. */
  const patchParams = (patch: Record<string, string | null>) =>
    patchQuery(Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? ''])));

  const clearFilters = () => {
    setQuery('');
    setPreset('today');
    setDay('');
    setMode('all');
    setStatus('all');
    setTender('all');
    if (params.has('status')) patchParams({ status: null });
  };

  const stripTitle =
    preset === 'today'
      ? tr(m.stripToday)
      : preset === 'yesterday'
        ? tr(m.stripYesterday)
        : preset === 'recent'
          ? tr(m.stripRecent, { n: ORDER_RETENTION_DAYS + 1 })
          : tr(m.stripDay, { date: date(period.from, 'long') });

  const guestCell = (order: Order) => {
    if (order.mode === 'dine_in') {
      const label = tableLabels.get(order.tableId ?? '');
      return (
        <>
          {label ? (
            <>
              {tr(rc.table)} <span className="num">{label}</span>
            </>
          ) : null}
          {order.guests ? <span className="text-ink-3">{` (${tr(m.guestsCount, { n: order.guests })})`}</span> : null}
        </>
      );
    }
    if (order.mode === 'delivery') {
      return (
        <>
          {order.channel ? tr(DELIVERY_CHANNEL_LABELS[order.channel]) : null} {order.externalRef ? <span className="num">{order.externalRef}</span> : null}
        </>
      );
    }
    if (order.mode === 'drive_up') {
      return (
        <>
          {order.carPlate ? <span className="num">{order.carPlate}</span> : null} {order.customerName ? <span dir="auto">{order.customerName}</span> : null}
          {!order.carPlate && !order.customerName ? tr(m.walkIn) : null}
        </>
      );
    }
    return order.customerName ? <span dir="auto">{order.customerName}</span> : tr(m.walkIn);
  };

  const guestCsv = (order: Order): string => {
    if (order.mode === 'dine_in') return tableLabels.get(order.tableId ?? '') ?? '';
    if (order.mode === 'delivery') return [order.channel ? tr(DELIVERY_CHANNEL_LABELS[order.channel]) : '', order.externalRef ?? ''].filter(Boolean).join(' ');
    return [order.carPlate ?? '', order.customerName ?? ''].filter(Boolean).join(' ');
  };

  const columns: Column<OrderRow>[] = [
    {
      key: 'ticket',
      header: tr(m.colTicket),
      cell: (row) => <span className="num font-medium">{`#${row.order.ticketNo}`}</span>,
      sortValue: (row) => row.order.ticketNo,
      hideBelow: 'sm',
    },
    {
      key: 'order',
      header: tr(m.colOrder),
      cell: (row) => (
        <div className="flex flex-col">
          <span className="num font-medium">{row.order.number}</span>
          {row.order.receiptNo ? <span className="num text-[13px] text-ink-2">{row.order.receiptNo}</span> : <span className="text-[13px] text-ink-3">{tr(m.noReceiptYet)}</span>}
          {/* On a phone the ticket and time columns are folded into this cell so the status and the total stay on screen. */}
          <span className="flex gap-2 text-[13px] text-ink-2 sm:hidden">
            <span className="num">{`#${row.order.ticketNo}`}</span>
            <span className="num">{singleDay ? time(row.at) : `${date(row.at, 'short')} ${time(row.at)}`}</span>
          </span>
        </div>
      ),
      sortValue: (row) => row.order.number,
    },
    {
      key: 'time',
      header: tr(m.colTime),
      cell: (row) => (
        <div className="flex flex-col">
          <span className="num">{time(row.at)}</span>
          {singleDay ? null : <span className="num text-[13px] text-ink-2">{date(row.at, 'short')}</span>}
        </div>
      ),
      sortValue: (row) => row.at,
      hideBelow: 'sm',
    },
    {
      key: 'mode',
      header: tr(m.colMode),
      cell: (row) => {
        const Icon = MODE_ICON[row.order.mode];
        return (
          <div className="flex min-w-36 flex-col">
            <span className="inline-flex items-center gap-1.5">
              <Icon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
              {tr(ORDER_MODE_LABELS[row.order.mode])}
            </span>
            <span className="text-[13px] text-ink-2">{guestCell(row.order)}</span>
          </div>
        );
      },
      sortValue: (row) => row.order.mode,
      hideBelow: 'md',
    },
    {
      key: 'cashier',
      header: tr(m.colCashier),
      cell: (row) => staffName(row.order.cashierId ?? row.order.waiterId, lang),
      sortValue: (row) => staffName(row.order.cashierId ?? row.order.waiterId, lang),
      hideBelow: 'xl',
      className: 'min-w-36',
    },
    {
      key: 'tenders',
      header: tr(m.colTenders),
      cell: (row) => {
        const methods = tenderMethods(row.order);
        if (methods.length === 0) return <span className="text-ink-3">{row.status === 'open' ? tr(m.notPaidYet) : '—'}</span>;
        return (
          <span className="flex flex-wrap gap-x-3 gap-y-0.5">
            {methods.map((method) => {
              const Icon = TENDER_ICON[method];
              return (
                <span key={method} className="inline-flex items-center gap-1 whitespace-nowrap">
                  <Icon className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  {tr(PAYMENT_METHOD_LABELS[method])}
                </span>
              );
            })}
          </span>
        );
      },
      sortValue: (row) => tenderMethods(row.order).join('+'),
      hideBelow: 'xl',
    },
    {
      key: 'status',
      header: tr(m.colStatus),
      cell: (row) => (
        <span className="flex flex-col items-start gap-1">
          <RowStatusBadge status={row.status} />
          {row.order.discount ? (
            <Badge tone="accent" icon={Percent}>
              {tr(m.discountFlag)}
            </Badge>
          ) : null}
        </span>
      ),
      sortValue: (row) => tr(ROW_STATUS_LOOK[row.status].label),
    },
    {
      key: 'total',
      header: tr(m.colTotal),
      align: 'end',
      cell: (row) =>
        row.total === null ? (
          <span className="text-ink-3">—</span>
        ) : (
          <Money value={row.total} plain className={cn(row.status === 'cancelled' && 'text-ink-3 line-through', (row.status === 'paid' || row.status === 'refunded') && 'font-medium')} />
        ),
      sortValue: (row) => row.total,
      // Filtered by tender, the total is a tender total: with the day's total it would give a cashier the drawer's
      // expected cash before the blind count. A manager sees it.
      footer: canExport || tender === 'all' ? <Money value={visibleSales.total} plain /> : <span className="text-ink-3">—</span>,
    },
  ];

  const statusLabel = (value: StatusFilter): string =>
    value === 'all'
      ? tr(m.allStatuses)
      : value === 'open'
        ? tr(ORDER_STATUS_LABELS.open)
        : value === 'paid'
          ? tr(ORDER_STATUS_LABELS.paid)
          : value === 'refunded'
            ? tr(m.statusRefunded)
            : tr(m.statusVoid);

  const periodLabel = (value: PeriodPreset): string =>
    value === 'today' ? tr(m.periodToday) : value === 'yesterday' ? tr(m.periodYesterday) : value === 'recent' ? tr(m.periodRecent, { n: ORDER_RETENTION_DAYS + 1 }) : tr(m.periodDay);

  const noRowsAtAll = periodRows.length === 0;

  return (
    <>
      <PageHeader title={tr(m.ordersTitle)} subtitle={tr(m.ordersSubtitle)} />

      {linked && !selected ? (
        <Alert tone="warn" title={tr(m.orderNotKept, { number: linked })} className="mb-4">
          {tr(m.orderNotKeptBody, { days: ORDER_RETENTION_DAYS })}
        </Alert>
      ) : null}

      <h2 id="orders-strip-title" className="mb-2 text-sm font-medium text-ink-2">
        {stripTitle}
      </h2>
      <section aria-labelledby="orders-strip-title" className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="orders-strip">
        <StatTile
          label={tr(m.stripReceipts)}
          value={num(revenue.orders)}
          icon={ReceiptText}
          hint={tr(m.stripReceiptsHint, { open: counts.open, refunds: counts.refund, voids: counts.cancelled + counts.discarded })}
        />
        <StatTile label={tr(m.stripNet)} value={<Money value={revenue.net} />} hint={tr(m.stripNetHint)} />
        <StatTile label={tr(m.stripVat)} value={<Money value={revenue.vat} />} hint={tr(m.stripVatHint, { total: money(revenue.total) })} />
        <StatTile label={tr(m.stripAverage)} value={<Money value={average} />} hint={tr(m.stripAverageHint)} />
      </section>

      {earlierRefunds ? (
        <Alert tone="info" title={tr(m.refundDayNotice)} className="mb-4">
          {tr(m.refundDayNoticeBody)}
        </Alert>
      ) : null}
      {archivedInPeriod ? (
        <Alert tone="info" title={tr(m.archivedNotice)} className="mb-4">
          {tr(m.archivedNoticeBody, { days: ORDER_RETENTION_DAYS })}
        </Alert>
      ) : null}

      {/* `relative`: the table's visually hidden caption stays inside the page's scroll area. */}
      <Panel padding="none" className="relative">
        <DataTable
          bare
          caption={tr(m.ordersCaption)}
          columns={columns}
          rows={visible}
          rowKey={(row) => row.key}
          onRowClick={(row) => patchParams({ order: row.order.number })}
          initialSort={{ key: 'time', dir: 'desc' }}
          pageSize={20}
          rowClassName={(row) => (row.kind === 'refund' ? 'bg-bad-soft/40' : undefined)}
          toolbar={
            <div className="grid w-full grid-cols-2 gap-2 lg:flex lg:w-auto lg:flex-1 lg:flex-wrap lg:items-center">
              <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchOrders)} className="col-span-2 lg:w-72" id="orders-search" />
              <Select
                aria-label={tr(m.period)}
                className="lg:w-36"
                value={preset}
                onChange={(value) => setPreset(value as PeriodPreset)}
                options={PERIOD_PRESETS.map((value) => ({ value, label: periodLabel(value) }))}
                name="orders-period"
              />
              {preset === 'day' ? (
                <DateInput aria-label={tr(m.dayFilter)} className="lg:w-40" value={day || today} min={earliestKeptDay(today)} max={today} onChange={setDay} name="orders-day" />
              ) : null}
              <Select
                aria-label={tr(m.modeFilter)}
                className="lg:w-40"
                value={mode}
                onChange={(value) => setMode(value as ModeFilter)}
                options={[{ value: 'all', label: tr(m.allModes) }, ...ORDER_MODES.map((value) => ({ value, label: tr(ORDER_MODE_LABELS[value]) }))]}
                name="orders-mode"
              />
              <Select
                aria-label={tr(m.statusFilter)}
                className="lg:w-36"
                value={status}
                onChange={(value) => {
                  setStatus(value as StatusFilter);
                  // Keep a shared link honest: the address carries the status that is shown.
                  if (params.has('status')) patchParams({ status: value === 'all' ? null : value });
                }}
                options={STATUS_FILTERS.map((value) => ({ value, label: statusLabel(value) }))}
                name="orders-status"
              />
              <Select
                aria-label={tr(m.tenderFilter)}
                className="lg:w-36"
                value={tender}
                onChange={(value) => setTender(value as TenderFilter)}
                options={[{ value: 'all', label: tr(m.allTenders) }, ...PAYMENT_METHODS.map((value) => ({ value, label: tr(PAYMENT_METHOD_LABELS[value]) }))]}
                name="orders-tender"
              />
              {filtersActive ? (
                <Button variant="ghost" icon={FilterX} onClick={clearFilters} className="justify-self-start" data-testid="orders-clear">
                  {tr(m.clearFilters)}
                </Button>
              ) : null}
            </div>
          }
          empty={
            noRowsAtAll ? (
              <EmptyState icon={ReceiptText} title={tr(m.noOrdersTitle)} description={tr(m.noOrdersBody)} />
            ) : (
              <EmptyState
                icon={SearchX}
                title={tr(m.noMatchTitle)}
                description={tr(m.noMatchBody)}
                action={
                  <Button size="sm" onClick={clearFilters}>
                    {tr(m.clearFilters)}
                  </Button>
                }
              />
            )
          }
          csv={
            canExport
              ? {
                  filename: `orders-${period.from}${singleDay ? '' : `-${period.to}`}.csv`,
                  headers: [
                    tr(m.csvTicket),
                    tr(m.csvOrderNo),
                    tr(m.csvReceiptNo),
                    tr(m.csvDate),
                    tr(m.csvTime),
                    tr(m.csvMode),
                    tr(m.csvGuest),
                    tr(m.colCashier),
                    tr(m.colStatus),
                    tr(m.colTenders),
                    tr(m.csvDiscount),
                    tr(m.csvNet),
                    tr(m.csvVat),
                    tr(m.colTotal),
                  ],
                  row: (row) => {
                    const sign = row.kind === 'refund' ? -1 : 1;
                    const totals = row.order.totals;
                    return [
                      row.order.ticketNo,
                      row.order.number,
                      row.order.receiptNo ?? '',
                      row.date,
                      time(row.at),
                      tr(ORDER_MODE_LABELS[row.order.mode]),
                      guestCsv(row.order),
                      staffName(row.order.cashierId ?? row.order.waiterId, lang),
                      tr(ROW_STATUS_LOOK[row.status].label),
                      tenderMethods(row.order)
                        .map((method) => tr(PAYMENT_METHOD_LABELS[method]))
                        .join(' + '),
                      totals ? formatAmount(sign * totals.discount, { grouping: false }) : '',
                      // Net and VAT are those of a sale or a refund; an open, cancelled or discarded order has none yet
                      // (its total column is the running bill), so they are left empty rather than written as 0.000.
                      row.sales.receipts === 0 ? '' : formatAmount(row.sales.net, { grouping: false }),
                      row.sales.receipts === 0 ? '' : formatAmount(row.sales.vat, { grouping: false }),
                      row.total === null ? '' : formatAmount(row.total, { grouping: false }),
                    ];
                  },
                }
              : undefined
          }
        />
      </Panel>

      <OrderDrawer
        order={selected}
        posPath={path('pos')}
        onClose={() => patchParams({ order: null })}
        onPrint={setPrintJob}
        onVoid={(order) => setVoidingId(order.id)}
      />
      {voiding ? (
        <VoidOrderModal
          key={voiding.id}
          orderId={voiding.id}
          open
          onClose={() => setVoidingId(null)}
          // The refund note is signed by the guest: offer it as soon as the refund is recorded.
          onVoided={(order) => {
            if (order.refund) setPrintJob(refundNoteJob(order, { tr, branch }));
          }}
        />
      ) : null}
      <PrintHost job={printJob} onClose={() => setPrintJob(null)} />
    </>
  );
}
