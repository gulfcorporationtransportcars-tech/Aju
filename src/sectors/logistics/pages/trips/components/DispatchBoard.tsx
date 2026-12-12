/**
 * The dispatch board: one column per pipeline stage (the last one shows only
 * today's deliveries), a card per trip and, on each card, the next legal step
 * as a button. Columns scroll sideways on small screens.
 */
import { Link } from 'react-router-dom';
import { CalendarClock, PackageCheck, Truck, UserRound } from 'lucide-react';
import { todayISO, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, Button, cn } from '@/core/ui';
import { terms, TRIP_PIPELINE, tripAction, tripNextActions, tripStatus, type TripStatus } from '@/sectors/logistics/data';
import { useDayTime } from '../hooks';
import { formatQuantity, type TripRow } from '../lib';
import { cardAction, columnEmpty, m } from '../messages';
import type { TripActionsApi } from './TripActions';
import { DelayBadge, Plate, PunctualityBadge, RouteLabel, TRIP_STATUS_ICON } from './TripBits';
import { TRIP_ACTION_ICON, TripMenu } from './TripMenu';

/** Cards of one column: what is due first comes first; today's deliveries newest first. */
function sortColumn(status: TripStatus, rows: TripRow[]): TripRow[] {
  const key = (row: TripRow) => (status === 'booked' ? row.trip.pickupAt : status === 'delivered' ? (row.trip.deliveredAt ?? '') : row.trip.promisedDeliveryAt);
  return [...rows].sort((a, b) => (status === 'delivered' ? key(b).localeCompare(key(a)) : key(a).localeCompare(key(b))));
}

/** Split the (already filtered) rows into the board's columns. */
export function boardColumns(rows: readonly TripRow[], only: TripStatus | ''): { status: TripStatus; rows: TripRow[] }[] {
  const today = todayISO();
  return TRIP_PIPELINE.filter((status) => !only || status === only).map((status) => ({
    status,
    rows: sortColumn(
      status,
      rows.filter(({ trip }) =>
        status === 'delivered' ? trip.status === 'delivered' && !!trip.deliveredAt && toOmanDate(trip.deliveredAt) === today : trip.status === status,
      ),
    ),
  }));
}

function TripCard({ row, now, canOperate, actions }: { row: TripRow; now: number; canOperate: boolean; actions: TripActionsApi }) {
  const { tr, L, time } = useI18n();
  const dayTime = useDayTime();
  const { path } = useWorkspace();
  const { trip, client, truck, trailer, driver } = row;
  const primary = canOperate ? tripNextActions(trip)[0] : undefined;
  const delivered = trip.status === 'delivered';
  return (
    <article
      data-testid={`trip-card-${trip.waybillNo}`}
      className="relative flex flex-col gap-2 rounded-lg border border-line bg-surface p-3 text-sm transition-colors hover:border-line-strong"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            to={path(`trips/${trip.id}`)}
            className="num font-semibold text-ink after:absolute after:inset-0 after:rounded-lg hover:text-accent-ink"
            aria-label={tr(m.openWaybill, { waybill: trip.waybillNo })}
          >
            {trip.waybillNo}
          </Link>
          <p className="truncate text-[13px] text-ink-2" title={client ? L(client) : undefined}>
            {client ? L(client) : '—'}
          </p>
        </div>
        <div className="relative z-[1] -me-1.5 -mt-1.5 shrink-0">
          <TripMenu trip={trip} actions={actions} canOperate={canOperate} exclude={primary ? [primary] : []} />
        </div>
      </div>

      <RouteLabel originId={trip.originId} destinationId={trip.destinationId} short wrap className="font-medium text-ink" />

      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <p className="line-clamp-2 min-w-0 text-ink-2">{L(trip.cargo, 'description')}</p>
        <span className="tabular shrink-0 font-medium whitespace-nowrap text-ink">{tr(m.weightTons, { n: formatQuantity(trip.cargo.weightTons) })}</span>
      </div>

      <ul className="flex flex-col gap-1 text-[13px] text-ink-2">
        <li className="flex items-center gap-1.5">
          <Truck className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          <span className="sr-only">{tr(terms.truck)}</span>
          {truck ? (
            <span className="min-w-0 truncate">
              <span className="num">{truck.code}</span> <Plate vehicle={truck} />
              {trailer ? (
                <>
                  {' + '}
                  <span className="num">{trailer.code}</span>
                </>
              ) : null}
            </span>
          ) : (
            <span className="text-warn">{tr(m.noTruckYet)}</span>
          )}
        </li>
        <li className="flex items-center gap-1.5">
          <UserRound className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          <span className="sr-only">{tr(terms.driver)}</span>
          {driver ? <span className="min-w-0 truncate">{L(driver)}</span> : <span className="text-warn">{tr(m.noDriverYet)}</span>}
        </li>
        {delivered ? (
          <li className="flex items-center gap-1.5">
            <PackageCheck className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
            <span className="min-w-0 truncate">
              {tr(m.receivedByAt, { name: trip.pod ? L(trip.pod, 'receiverName') : '—', time: time(trip.deliveredAt) })}
            </span>
          </li>
        ) : (
          <li className="flex items-center gap-1.5">
            <CalendarClock className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
            <span className="min-w-0 truncate">
              {tr(trip.status === 'booked' ? m.pickupAt : m.dueAt, { time: dayTime(trip.status === 'booked' ? trip.pickupAt : trip.promisedDeliveryAt) })}
            </span>
          </li>
        )}
      </ul>

      {delivered || trip.dispatchOverride || trip.contractId ? (
        <div className="flex flex-wrap gap-1.5">
          <PunctualityBadge trip={trip} size="sm" />
          {trip.dispatchOverride ? (
            <Badge tone="warn" size="sm" title={tr(terms.managerOverride)}>
              {tr(m.overrideShort)}
            </Badge>
          ) : null}
          {trip.contractId ? (
            <Badge tone="info" size="sm" title={tr(terms.underContract)}>
              {tr(m.contractShort)}
            </Badge>
          ) : null}
        </div>
      ) : null}
      <DelayBadge trip={trip} now={now} size="sm" />

      {primary ? (
        <Button
          size="sm"
          variant="primary"
          block
          icon={TRIP_ACTION_ICON[primary]}
          className="relative z-[1] mt-1"
          onClick={() => actions.run(primary, trip)}
          data-testid={`trip-card-action-${primary}`}
          title={tr(tripAction[primary])}
        >
          {tr(cardAction[primary])}
        </Button>
      ) : null}
    </article>
  );
}

export interface DispatchBoardProps {
  rows: readonly TripRow[];
  /** A status filter narrows the board to that one column. */
  only: TripStatus | '';
  now: number;
  canOperate: boolean;
  actions: TripActionsApi;
}

export function DispatchBoard({ rows, only, now, canOperate, actions }: DispatchBoardProps) {
  const { tr } = useI18n();
  const columns = boardColumns(rows, only);
  const single = columns.length === 1;
  return (
    <div
      role="region"
      aria-label={tr(m.board)}
      tabIndex={0}
      className={cn('scrollbar-thin -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:snap-none sm:px-0', single && 'snap-none')}
    >
      {columns.map(({ status, rows: cards }) => {
        const Icon = TRIP_STATUS_ICON[status];
        const headingId = `board-column-${status}`;
        return (
          <section
            key={status}
            aria-labelledby={headingId}
            data-testid={`board-column-${status}`}
            className={cn(
              'flex flex-col rounded-lg border border-line bg-sunken/50',
              single ? 'min-w-0 flex-1' : 'w-[80vw] shrink-0 snap-start sm:w-auto sm:min-w-[13.5rem] sm:flex-1 sm:shrink',
            )}
          >
            <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
              <h2 id={headingId} className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
                <Icon className="size-4 shrink-0 text-ink-2" aria-hidden="true" />
                <span className="min-w-0">{status === 'delivered' ? tr(m.deliveredToday) : tr(tripStatus[status])}</span>
              </h2>
              <span className="num shrink-0 rounded-md bg-surface px-1.5 py-0.5 text-xs font-semibold text-ink-2" aria-label={tr(m.tripCount, { n: cards.length })}>
                {cards.length}
              </span>
            </header>
            <div className={cn('gap-2 p-2', single ? 'grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]' : 'flex flex-col')}>
              {cards.length === 0 ? (
                <p className="px-2 py-6 text-center text-[13px] text-ink-3">{tr(columnEmpty[status])}</p>
              ) : (
                cards.map((row) => <TripCard key={row.trip.id} row={row} now={now} canOperate={canOperate} actions={actions} />)
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
