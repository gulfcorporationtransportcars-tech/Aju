/**
 * Waybill register: every waybill issued, with its proof-of-delivery and
 * invoicing state — the hand-over list between dispatch and billing.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FileCheck2, FileClock, Link2, Printer, Receipt, ScrollText, SearchX } from 'lucide-react';
import { toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  IconButton,
  LinkButton,
  matchesSearch,
  Money,
  PageHeader,
  SearchInput,
  SegmentedControl,
  StatTile,
  type Column,
} from '@/core/ui';
import {
  isInvoiceable,
  isOpenTrip,
  terms,
  tripStatus,
  useLogistics,
  type Invoice,
} from '@/sectors/logistics/data';
import { useTripActions } from './components/TripActions';
import { RouteLabel, TripStatusBadge } from './components/TripBits';
import { useCopyTrackingLink } from './components/TripMenu';
import { useTripPermissions, useTripRows } from './hooks';
import { placeName, type TripRow } from './lib';
import { m } from './messages';

type RegisterFilter = 'all' | 'pod_pending' | 'not_invoiced';
const FILTERS: readonly RegisterFilter[] = ['all', 'pod_pending', 'not_invoiced'];

/** Goods not yet signed for: the waybill is booked or on the road. */
const podPending = (row: TripRow) => isOpenTrip(row.trip);
/** Delivered and billable by waybill, but not on an invoice yet. */
const notInvoiced = (row: TripRow) => isInvoiceable(row.trip);

export default function WaybillsPage() {
  const { tr, L, lang, date, dateTime, amount, money } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { canSeeFinance } = useTripPermissions();
  const actions = useTripActions();
  const copyLink = useCopyTrackingLink();
  const rows = useTripRows();
  const [query, setQuery] = useState('');
  const invoices = useLogistics((state) => state.invoices);
  const invoiceById = useMemo(() => new Map<string, Invoice>(invoices.map((invoice) => [invoice.id, invoice])), [invoices]);

  const requested = params.get('show');
  const filter: RegisterFilter = FILTERS.includes(requested as RegisterFilter) ? (requested as RegisterFilter) : 'all';
  const setFilter = (next: RegisterFilter) => setParams(next === 'all' ? {} : { show: next }, { replace: true });

  const pendingRows = useMemo(() => rows.filter(podPending), [rows]);
  const billableRows = useMemo(() => rows.filter(notInvoiced), [rows]);
  const billableValue = billableRows.reduce((sum, { trip }) => sum + trip.freightCharge, 0);
  const inFilter = filter === 'pod_pending' ? pendingRows : filter === 'not_invoiced' ? billableRows : rows;

  const podText = (row: TripRow): string =>
    row.trip.pod ? tr(m.signedBy, { name: L(row.trip.pod, 'receiverName') }) : row.trip.status === 'cancelled' ? '' : tr(m.podPending);
  const invoiceText = (row: TripRow): string => {
    const { trip } = row;
    if (trip.invoiceId) return invoiceById.get(trip.invoiceId)?.number ?? '';
    if (trip.contractId) return tr(terms.underContract);
    return trip.status === 'cancelled' ? '' : tr(m.notInvoiced);
  };

  // The search is applied here rather than inside the table, so the freight total always matches the rows on show.
  const visible = query.trim() ? inFilter.filter((row) => matchesSearch(`${row.searchText} ${podText(row)} ${invoiceText(row)}`, query)) : inFilter;
  const freightTotal = visible.reduce((sum, { trip }) => sum + (trip.status === 'cancelled' || trip.contractId ? 0 : trip.freightCharge), 0);

  const columns = useMemo<Column<TripRow>[]>(
    () => [
      {
        key: 'waybill',
        header: tr(terms.waybillNo),
        cell: ({ trip }) => (
          <span className="flex flex-col whitespace-nowrap">
            <span className="num font-medium text-accent-ink">{trip.waybillNo}</span>
            <span className="tabular text-[13px] text-ink-2">{date(trip.createdAt)}</span>
          </span>
        ),
        sortValue: ({ trip }) => trip.waybillNo,
      },
      {
        key: 'client',
        header: tr(m.clientAndRoute),
        cell: ({ trip, client }) => (
          <span className="flex max-w-60 min-w-0 flex-col">
            <span className="truncate" title={client ? L(client) : undefined}>
              {client ? L(client) : '—'}
            </span>
            <RouteLabel originId={trip.originId} destinationId={trip.destinationId} short className="text-[13px] text-ink-2" />
          </span>
        ),
        sortValue: ({ client }) => (client ? L(client) : ''),
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: ({ trip }) => <TripStatusBadge status={trip.status} />,
        sortValue: ({ trip }) => tr(tripStatus[trip.status]),
      },
      {
        key: 'pod',
        header: tr(terms.proofOfDelivery),
        cell: (row) =>
          row.trip.pod ? (
            <span className="inline-flex max-w-56 flex-col">
              <Badge tone="good" icon={FileCheck2} size="sm" className="w-fit">
                {tr(m.podSigned)}
              </Badge>
              <span className="mt-0.5 truncate text-[13px] text-ink-2" title={L(row.trip.pod, 'receiverName')}>
                {L(row.trip.pod, 'receiverName')}
              </span>
            </span>
          ) : row.trip.status === 'cancelled' ? (
            <span className="text-ink-3">—</span>
          ) : (
            <Badge tone="warn" icon={FileClock} size="sm">
              {tr(m.podPending)}
            </Badge>
          ),
        sortValue: (row) => (row.trip.pod ? `1 ${L(row.trip.pod, 'receiverName')}` : row.trip.status === 'cancelled' ? '' : '0'),
      },
      {
        key: 'invoice',
        header: tr(m.invoiceState),
        cell: ({ trip }) => {
          const invoice = trip.invoiceId ? invoiceById.get(trip.invoiceId) : undefined;
          if (invoice) {
            return canSeeFinance ? (
              <Link to={path(`billing/${invoice.id}`)} className="num font-medium text-accent-ink underline-offset-2 hover:underline">
                {invoice.number}
              </Link>
            ) : (
              <span className="num">{invoice.number}</span>
            );
          }
          if (trip.contractId) return <span className="text-ink-2">{tr(terms.underContract)}</span>;
          if (trip.status === 'cancelled') return <span className="text-ink-3">—</span>;
          return (
            <Badge tone={isInvoiceable(trip) ? 'info' : 'neutral'} icon={Receipt} size="sm">
              {tr(m.notInvoiced)}
            </Badge>
          );
        },
        sortValue: ({ trip }) => (trip.invoiceId ? (invoiceById.get(trip.invoiceId)?.number ?? '') : trip.contractId ? 'zz' : ''),
        hideBelow: 'sm',
      },
      ...(canSeeFinance
        ? [
            {
              key: 'freight',
              header: tr(m.freightHeader),
              align: 'end',
              // A contract trip is billed by its contract and a cancelled waybill bills nothing: neither counts in the total below.
              cell: ({ trip }) => (trip.contractId || trip.status === 'cancelled' ? <span className="text-ink-3">—</span> : <Money value={trip.freightCharge} plain />),
              sortValue: ({ trip }) => trip.freightCharge,
              footer: <Money value={freightTotal} plain />,
            } satisfies Column<TripRow>,
          ]
        : []),
      {
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: ({ trip }) => (
          <span className="inline-flex items-center gap-0.5">
            <IconButton icon={Printer} size="sm" label={tr(m.printWaybillOf, { waybill: trip.waybillNo })} onClick={() => actions.run('print', trip)} />
            <IconButton icon={Link2} size="sm" label={tr(m.copyTrackingLinkOf, { waybill: trip.waybillNo })} onClick={() => copyLink(trip)} />
          </span>
        ),
      },
    ],
    [tr, L, date, invoiceById, canSeeFinance, path, freightTotal, actions, copyLink],
  );

  return (
    <>
      <PageHeader title={tr(m.waybillsTitle)} subtitle={tr(m.waybillsSubtitle)} />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatTile label={tr(m.waybillsIssued)} value={rows.length} icon={ScrollText} onClick={() => setFilter('all')} />
        <StatTile
          label={tr(m.filterPodPending)}
          value={pendingRows.length}
          hint={tr(m.podPendingHint)}
          icon={FileClock}
          tone={pendingRows.length > 0 ? 'warn' : undefined}
          onClick={() => setFilter('pod_pending')}
        />
        <StatTile
          label={tr(m.filterNotInvoiced)}
          value={billableRows.length}
          hint={canSeeFinance ? tr(m.notInvoicedValue, { amount: money(billableValue) }) : tr(m.notInvoicedHint)}
          icon={Receipt}
          tone={billableRows.length > 0 ? 'info' : undefined}
          onClick={() => setFilter('not_invoiced')}
        />
      </div>

      <DataTable
        caption={tr(m.waybillsTitle)}
        columns={columns}
        rows={visible}
        rowKey={(row) => row.trip.id}
        onRowClick={(row) => navigate(path(`trips/${row.trip.id}`))}
        initialSort={{ key: 'waybill', dir: 'desc' }}
        pageSize={20}
        toolbar={
          <>
            <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchWaybills)} aria-label={tr(m.searchWaybills)} className="w-full sm:w-72" />
            <SegmentedControl<RegisterFilter>
            label={tr(m.registerFilter)}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: tr(common.all), testId: 'register-all' },
              { value: 'pod_pending', label: tr(m.filterPodPending), testId: 'register-pod-pending' },
              { value: 'not_invoiced', label: tr(m.filterNotInvoiced), testId: 'register-not-invoiced' },
              ]}
            />
          </>
        }
        empty={
          query.trim() ? (
            <EmptyState icon={SearchX} title={tr(common.noResults)} description={tr(m.noWaybillMatch)} action={<Button onClick={() => setQuery('')}>{tr(m.clearSearch)}</Button>} />
          ) : filter === 'not_invoiced' ? (
            <EmptyState icon={Receipt} title={tr(m.allInvoicedTitle)} description={tr(m.allInvoicedBody)} action={<Button onClick={() => setFilter('all')}>{tr(m.showAllWaybills)}</Button>} />
          ) : filter === 'pod_pending' ? (
            <EmptyState icon={FileCheck2} title={tr(m.allSignedTitle)} description={tr(m.allSignedBody)} action={<Button onClick={() => setFilter('all')}>{tr(m.showAllWaybills)}</Button>} />
          ) : (
            <EmptyState icon={ScrollText} title={tr(m.noWaybillsTitle)} description={tr(m.noTripsBody)} />
          )
        }
        csv={{
          filename: 'waybills.csv',
          headers: [
            tr(terms.waybillNo),
            tr(m.waybillDate),
            tr(terms.client),
            tr(terms.origin),
            tr(terms.destination),
            tr(common.status),
            tr(terms.proofOfDelivery),
            tr(m.deliveredAt),
            tr(m.invoiceState),
            ...(canSeeFinance ? [tr(m.freightHeader)] : []),
            tr(terms.trackingCode),
          ],
          row: (row) => [
            row.trip.waybillNo,
            toOmanDate(row.trip.createdAt),
            row.client ? L(row.client) : '',
            placeName(row.trip.originId, lang),
            placeName(row.trip.destinationId, lang),
            tr(tripStatus[row.trip.status]),
            podText(row),
            row.trip.deliveredAt ? dateTime(row.trip.deliveredAt) : '',
            invoiceText(row),
            ...(canSeeFinance ? [row.trip.status === 'cancelled' ? '' : amount(row.trip.freightCharge)] : []),
            row.trip.trackingCode,
          ],
        }}
      />

      {filter === 'not_invoiced' && canSeeFinance && billableRows.length > 0 ? (
        <div className="mt-3 flex justify-end">
          <LinkButton to={`${path('billing')}?new=1`} icon={Receipt}>
            {tr(m.createInvoice)}
          </LinkButton>
        </div>
      ) : null}

      {actions.dialogs}
    </>
  );
}
