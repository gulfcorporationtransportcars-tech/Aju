/**
 * Live trips board: every trip on the road, grouped by pipeline status, with
 * its route, truck, driver, promised delivery and how long ago its status
 * last changed. A row opens the trip.
 */
import { Link } from 'react-router-dom';
import { CalendarClock, History, Truck, UserRound } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { cn, EmptyState, LinkButton } from '@/core/ui';
import { terms, tripStatus } from '@/sectors/logistics/data';
import { useAgo, useDayTime } from '../hooks';
import { groupLiveTrips, minutesAgo, type LiveTrip } from '../lib';
import { m } from '../messages';
import { DelayedBadge, Plate, RouteLabel, TRIP_STATUS_ICON } from './bits';

export interface LiveTripsBoardProps {
  trips: readonly LiveTrip[];
  now: number;
  /** The signed-in role may book shipments (the empty state then offers it). */
  canOperate: boolean;
  className?: string;
}

export function LiveTripsBoard({ trips, now, canOperate, className }: LiveTripsBoardProps) {
  const { tr } = useI18n();
  const { path } = useWorkspace();

  if (trips.length === 0) {
    return (
      <EmptyState
        icon={Truck}
        title={tr(m.boardEmpty)}
        description={tr(m.boardEmptyHint)}
        action={
          canOperate ? (
            <LinkButton to={path('trips/new')} variant="primary">
              {tr(m.newShipment)}
            </LinkButton>
          ) : (
            <LinkButton to={path('trips')}>{tr(m.dispatchBoard)}</LinkButton>
          )
        }
        className={className}
      />
    );
  }

  return (
    <div className={cn('scrollbar-thin overflow-y-auto', className)}>
      {groupLiveTrips(trips).map((group) => {
        const Icon = TRIP_STATUS_ICON[group.status];
        return (
          <section key={group.status} aria-label={tr(tripStatus[group.status])} data-testid={`live-group-${group.status}`}>
            <h3 className="sticky top-0 z-[1] flex items-center gap-2 border-b border-line bg-sunken px-4 py-1.5 text-[13px] font-semibold text-ink">
              <Icon className="size-4 shrink-0 text-ink-2" aria-hidden="true" />
              <span className="min-w-0 flex-1">{tr(tripStatus[group.status])}</span>
              <span className="num rounded-md bg-surface px-1.5 text-xs font-medium text-ink-2" title={tr(m.tripCount, { n: group.trips.length })}>
                {group.trips.length}
              </span>
            </h3>
            {group.trips.length === 0 ? (
              <p className="border-b border-line px-4 py-2.5 text-[13px] text-ink-3">{tr(m.boardNone)}</p>
            ) : (
              <ul className="divide-y divide-line border-b border-line">
                {group.trips.map((row) => (
                  <LiveTripRow key={row.trip.id} row={row} now={now} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function LiveTripRow({ row, now }: { row: LiveTrip; now: number }) {
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  const dayTime = useDayTime();
  const ago = useAgo();
  const { trip, truck, trailer, driver } = row;

  return (
    <li className="@container relative px-4 py-2.5 transition-colors hover:bg-raised has-[:focus-visible]:bg-raised" data-testid={`live-trip-${trip.waybillNo}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Link
          to={path(`trips/${trip.id}`)}
          className="num rounded-sm font-semibold text-accent-ink outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
        >
          {trip.waybillNo}
        </Link>
        {row.delayed ? <DelayedBadge minutes={row.delayMinutes} size="sm" /> : null}
      </div>
      <RouteLabel originId={trip.originId} destinationId={trip.destinationId} wrap className="mt-0.5 block text-sm text-ink" />
      <dl className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] text-ink-2 @sm:grid-cols-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <dt className="shrink-0">
            <Truck className="size-3.5" role="img" aria-label={tr(terms.truck)} />
          </dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            {truck ? (
              <>
                <Plate vehicle={truck} className="text-ink" />
                {trailer ? (
                  <>
                    <span aria-hidden="true">+</span>
                    <span className="num" title={L(trailer, 'plate')}>
                      {trailer.code}
                    </span>
                  </>
                ) : null}
              </>
            ) : (
              tr(m.noTruck)
            )}
          </dd>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <dt className="shrink-0">
            <UserRound className="size-3.5" role="img" aria-label={tr(terms.driver)} />
          </dt>
          <dd className="min-w-0 truncate">{L(driver) || tr(m.noDriver)}</dd>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <dt className="shrink-0">
            <CalendarClock className="size-3.5" role="img" aria-label={tr(terms.promisedDelivery)} />
          </dt>
          <dd className={cn('min-w-0 truncate', row.delayed && 'font-medium text-bad')}>{tr(m.boardDue, { time: dayTime(trip.promisedDeliveryAt) })}</dd>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <dt className="shrink-0">
            <History className="size-3.5" aria-hidden="true" />
          </dt>
          <dd className="min-w-0 truncate">{tr(m.boardUpdated, { ago: ago(minutesAgo(row.statusAt, now)) })}</dd>
        </div>
      </dl>
    </li>
  );
}
