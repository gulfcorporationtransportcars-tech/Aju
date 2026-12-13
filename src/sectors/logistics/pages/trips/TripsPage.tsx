/**
 * Trips & dispatch: the dispatcher's working screen. One toolbar (search,
 * filters, Board | List) drives both views; the filters live in the address
 * bar, so `trips?status=booked` from the dashboard opens already filtered.
 */
import { useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Clock, Columns3, List, Plus, Route, SlidersHorizontal } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDisclosure, useNow } from '@/core/lib/hooks';
import type { ISODate } from '@/core/types';
import {
  Button,
  cn,
  Combobox,
  DataTable,
  DateInput,
  EmptyState,
  Field,
  LinkButton,
  PageHeader,
  SearchInput,
  SegmentedControl,
  Select,
  type Column,
} from '@/core/ui';
import {
  cargoType,
  isTripDelayed,
  LOCATIONS,
  terms,
  TRIP_STATUSES,
  tripStatus,
  useLogistics,
  type TripStatus,
} from '@/sectors/logistics/data';
import { DispatchBoard } from './components/DispatchBoard';
import { useTripActions } from './components/TripActions';
import { DelayBadge, Plate, RouteLabel, TripStatusBadge } from './components/TripBits';
import { TripMenu } from './components/TripMenu';
import { useDayTime, useTripPermissions, useTripRows } from './hooks';
import { activeFilterCount, filterTripRows, formatQuantity, placeName, type TripFilters, type TripRow } from './lib';
import { m } from './messages';

type View = 'board' | 'list';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isStatus = (value: string | null): value is TripStatus => value !== null && (TRIP_STATUSES as readonly string[]).includes(value);

function readFilters(params: URLSearchParams): TripFilters {
  const status = params.get('status');
  const date = (key: string): ISODate | '' => (ISO_DATE.test(params.get(key) ?? '') ? (params.get(key) as ISODate) : '');
  return {
    q: params.get('q') ?? '',
    status: isStatus(status) ? status : '',
    clientId: params.get('client') ?? '',
    originId: params.get('origin') ?? '',
    destinationId: params.get('destination') ?? '',
    from: date('from'),
    to: date('to'),
    delayedOnly: params.get('delayed') === '1',
  };
}

export default function TripsPage() {
  const { tr, L, lang, dateTime } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { canOperate } = useTripPermissions();
  const actions = useTripActions();
  const filterPanel = useDisclosure(false);
  const now = useNow(60_000);
  const rows = useTripRows();
  const dayTime = useDayTime();
  const clients = useLogistics((state) => state.clients);

  const filters = useMemo(() => readFilters(params), [params]);
  // History (delivered, cancelled) lives in the list; everything else opens on the board.
  const view: View = params.get('view') === 'list' || params.get('view') === 'board' ? (params.get('view') as View) : filters.status === 'delivered' || filters.status === 'cancelled' ? 'list' : 'board';

  // Built from the live address rather than from this render's params, so two changes made
  // before the next render (a toggle and a select in quick succession) both survive.
  const setParam = useCallback(
    (patch: Record<string, string>) => {
      const next = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      setParams(next, { replace: true });
    },
    [setParams],
  );
  const clearFilters = () => setParams(view === 'list' ? { view: 'list' } : {}, { replace: true });

  const filtered = useMemo(() => filterTripRows(rows, filters, now, { ignoreStatus: view === 'board' }), [rows, filters, now, view]);
  const delayedCount = useMemo(() => rows.filter((row) => isTripDelayed(row.trip, now)).length, [rows, now]);
  const filterCount = activeFilterCount(filters);
  const filtering = filterCount > 0 || filters.q !== '';

  const clientOptions = useMemo(
    () => [...clients].sort((a, b) => a.code.localeCompare(b.code)).map((client) => ({ value: client.id, label: L(client), hint: client.code })),
    [clients, L],
  );
  const placeOptions = useMemo(() => LOCATIONS.map((location) => ({ value: location.id, label: L(location) })), [L]);

  const columns = useMemo<Column<TripRow>[]>(
    () => [
      {
        key: 'waybill',
        header: tr(terms.waybillNo),
        cell: ({ trip, client }) => (
          <span className="flex max-w-48 min-w-0 flex-col">
            <span className="num font-medium text-accent-ink">{trip.waybillNo}</span>
            <span className="truncate text-[13px] text-ink-2" title={client ? L(client) : undefined}>
              {client ? L(client) : '—'}
            </span>
            {/* On a phone the status column is off-screen, so the status rides along with the waybill number. */}
            <span className="mt-1 sm:hidden">
              <TripStatusBadge status={trip.status} size="sm" />
            </span>
          </span>
        ),
        sortValue: ({ trip }) => trip.waybillNo,
      },
      {
        key: 'route',
        header: tr(m.route),
        cell: ({ trip }) => (
          <span className="flex max-w-52 min-w-0 flex-col">
            <RouteLabel originId={trip.originId} destinationId={trip.destinationId} short className="font-medium" />
            <span className="truncate text-[13px] text-ink-2" title={L(trip.cargo, 'description')}>
              {L(trip.cargo, 'description')}
            </span>
          </span>
        ),
        sortValue: ({ trip }) => `${placeName(trip.originId, lang)} ${placeName(trip.destinationId, lang)}`,
      },
      {
        key: 'weight',
        header: tr(m.weightHeader),
        align: 'end',
        cell: ({ trip }) => formatQuantity(trip.cargo.weightTons),
        sortValue: ({ trip }) => trip.cargo.weightTons,
        // The rows shown (filters and search box): what was or will be carried, with cancelled loads named apart.
        footer: (shown) => {
          let carried = 0;
          let cancelled = 0;
          let live = 0;
          for (const { trip } of shown) {
            if (trip.status === 'cancelled') cancelled += trip.cargo.weightTons;
            else {
              carried += trip.cargo.weightTons;
              live += 1;
            }
          }
          const onlyCancelled = live === 0 && cancelled > 0;
          // Block lines inside the cell, so they take the column's alignment (numbers flush right in both languages).
          return (
            <span className="block" data-testid="trips-weight-total">
              <span className="num">{formatQuantity(onlyCancelled ? cancelled : carried)}</span>
              <span className="block text-[12px] font-normal text-ink-2">
                {tr(onlyCancelled ? m.weightTotalCancelled : cancelled > 0 ? m.weightTotalWithoutCancelled : m.weightTotal)}
              </span>
              {!onlyCancelled && cancelled > 0 ? (
                <span className="block text-[12px] font-normal whitespace-nowrap text-ink-2">{tr(m.weightCancelled, { t: ltr(formatQuantity(cancelled)) })}</span>
              ) : null}
            </span>
          );
        },
        hideBelow: 'lg',
      },
      {
        key: 'truck',
        header: tr(m.truckAndDriver),
        cell: ({ truck, driver }) =>
          truck || driver ? (
            <span className="flex max-w-40 min-w-0 flex-col">
              {truck ? (
                <span className="whitespace-nowrap">
                  <span className="num">{truck.code}</span> <Plate vehicle={truck} className="text-ink-2" />
                </span>
              ) : (
                <span className="text-ink-3">{tr(m.noTruckYet)}</span>
              )}
              <span className="truncate text-[13px] text-ink-2">{driver ? L(driver) : tr(m.noDriverYet)}</span>
            </span>
          ) : (
            <span className="text-ink-3">{tr(m.notAssigned)}</span>
          ),
        sortValue: ({ truck }) => truck?.code ?? '',
        hideBelow: 'md',
      },
      {
        key: 'pickup',
        header: tr(m.schedule),
        cell: ({ trip }) => (
          <span className="flex flex-col whitespace-nowrap">
            <span className="tabular">{dayTime(trip.pickupAt)}</span>
            <span className="tabular text-[13px] text-ink-2">{dayTime(trip.deliveredAt ?? trip.promisedDeliveryAt)}</span>
          </span>
        ),
        sortValue: ({ trip }) => trip.pickupAt,
        hideBelow: 'sm',
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: ({ trip }) => (
          <span className="inline-flex flex-col items-start gap-1">
            <TripStatusBadge status={trip.status} />
            <DelayBadge trip={trip} now={now} size="sm" />
          </span>
        ),
        sortValue: ({ trip }) => TRIP_STATUSES.indexOf(trip.status),
        hideBelow: 'sm',
      },
      {
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: ({ trip }) => <TripMenu trip={trip} actions={actions} canOperate={canOperate} />,
      },
    ],
    [tr, L, lang, dayTime, now, actions, canOperate],
  );

  const newShipment = canOperate ? (
    <LinkButton to={path('trips/new')} variant="primary" icon={Plus}>
      {tr(m.newShipment)}
    </LinkButton>
  ) : null;

  return (
    <>
      <PageHeader title={tr(m.tripsTitle)} subtitle={tr(m.tripsSubtitle)} actions={newShipment} />

      <div className="mb-4 rounded-lg border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <SearchInput
            value={filters.q}
            onChange={(q) => setParam({ q })}
            placeholder={tr(m.searchTrips)}
            aria-label={tr(m.searchTrips)}
            className="w-full sm:w-80"
          />
          <Button
            icon={Clock}
            variant={filters.delayedOnly ? 'primary' : 'secondary'}
            aria-pressed={filters.delayedOnly}
            onClick={() => setParam({ delayed: filters.delayedOnly ? '' : '1' })}
            data-testid="filter-delayed"
          >
            {tr(m.delayedFilter)} <span className="num">{delayedCount}</span>
          </Button>
          <Button
            icon={SlidersHorizontal}
            className="md:hidden"
            aria-expanded={filterPanel.open}
            aria-controls="trip-filters"
            onClick={filterPanel.toggle}
          >
            {tr(common.filter)}
            {filterCount > 0 ? <span className="num ms-1">{filterCount}</span> : null}
          </Button>
          <SegmentedControl<View>
            className="ms-auto"
            label={tr(m.viewSwitch)}
            value={view}
            onChange={(next) => setParam({ view: next })}
            options={[
              { value: 'board', label: tr(m.board), icon: Columns3, testId: 'view-board' },
              { value: 'list', label: tr(m.list), icon: List, testId: 'view-list' },
            ]}
          />
        </div>

        <div
          id="trip-filters"
          className={cn('grid gap-x-3 gap-y-3 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6', !filterPanel.open && 'hidden md:grid')}
        >
          <Field label={tr(common.status)}>
            <Select
              value={filters.status}
              onChange={(status) => setParam({ status })}
              options={[{ value: '', label: tr(m.allStatuses) }, ...TRIP_STATUSES.map((status) => ({ value: status, label: tr(tripStatus[status]) }))]}
            />
          </Field>
          <Field label={tr(terms.client)}>
            <Combobox options={clientOptions} value={filters.clientId || null} onChange={(id) => setParam({ client: id ?? '' })} placeholder={tr(m.allClients)} clearable />
          </Field>
          <Field label={tr(terms.origin)}>
            <Select value={filters.originId} onChange={(origin) => setParam({ origin })} options={[{ value: '', label: tr(m.anyPlace) }, ...placeOptions]} />
          </Field>
          <Field label={tr(terms.destination)}>
            <Select
              value={filters.destinationId}
              onChange={(destination) => setParam({ destination })}
              options={[{ value: '', label: tr(m.anyPlace) }, ...placeOptions]}
            />
          </Field>
          <Field label={tr(m.pickupFrom)}>
            <DateInput value={filters.from} max={filters.to || undefined} onChange={(from) => setParam({ from })} />
          </Field>
          <Field label={tr(m.pickupTo)}>
            <DateInput value={filters.to} min={filters.from || undefined} onChange={(to) => setParam({ to })} />
          </Field>
        </div>

        {filtering ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-[13px] text-ink-2">
            <p aria-live="polite">{tr(m.showingOf, { shown: filtered.length, total: rows.length })}</p>
            <Button size="sm" variant="ghost" onClick={clearFilters}>
              {tr(m.clearFilters)}
            </Button>
          </div>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState icon={Route} title={tr(m.noTripsTitle)} description={tr(m.noTripsBody)} action={newShipment} />
        </div>
      ) : view === 'board' ? (
        filters.status === 'cancelled' ? (
          <div className="rounded-lg border border-line bg-surface">
            <EmptyState
              icon={List}
              title={tr(m.cancelledInListTitle)}
              description={tr(m.cancelledInListBody)}
              action={<Button onClick={() => setParam({ view: 'list' })}>{tr(m.openList)}</Button>}
            />
          </div>
        ) : (
          <DispatchBoard rows={filtered} only={filters.status} now={now} canOperate={canOperate} actions={actions} />
        )
      ) : (
        <DataTable
          caption={tr(m.tripsTitle)}
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.trip.id}
          onRowClick={(row) => navigate(path(`trips/${row.trip.id}`))}
          initialSort={{ key: 'pickup', dir: 'desc' }}
          pageSize={20}
          toolbar={<p className="text-[13px] text-ink-2">{tr(m.tripCount, { n: filtered.length })}</p>}
          empty={
            <EmptyState
              icon={Route}
              title={tr(m.noMatchTitle)}
              description={tr(m.noMatchBody)}
              action={<Button onClick={clearFilters}>{tr(m.clearFilters)}</Button>}
            />
          }
          csv={{
            filename: 'trips.csv',
            headers: [
              tr(terms.waybillNo),
              tr(terms.trackingCode),
              tr(common.status),
              tr(terms.client),
              tr(terms.origin),
              tr(terms.destination),
              tr(m.distanceKmHeader),
              tr(terms.cargo),
              tr(m.cargoTypeLabel),
              tr(m.weightHeader),
              tr(terms.truck),
              tr(terms.plate),
              tr(terms.trailer),
              tr(terms.driver),
              tr(terms.pickup),
              tr(terms.promisedDelivery),
              tr(m.dispatchedAt),
              tr(m.deliveredAt),
              tr(terms.receivedBy),
            ],
            row: ({ trip, client, truck, trailer, driver }) => [
              trip.waybillNo,
              trip.trackingCode,
              tr(tripStatus[trip.status]),
              client ? L(client) : '',
              placeName(trip.originId, lang),
              placeName(trip.destinationId, lang),
              trip.distanceKm,
              L(trip.cargo, 'description'),
              tr(cargoType[trip.cargo.type]),
              trip.cargo.weightTons,
              truck?.code ?? '',
              truck ? L(truck, 'plate') : '',
              trailer?.code ?? '',
              driver ? L(driver) : '',
              dateTime(trip.pickupAt),
              dateTime(trip.promisedDeliveryAt),
              trip.dispatchedAt ? dateTime(trip.dispatchedAt) : '',
              trip.deliveredAt ? dateTime(trip.deliveredAt) : '',
              trip.pod ? L(trip.pod, 'receiverName') : '',
            ],
          }}
        />
      )}

      {actions.dialogs}
    </>
  );
}
