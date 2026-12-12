/** Small display pieces shared by the trip screens: status badge, route, delay badge, plate. */
import { ArrowRight, Ban, ClipboardList, Clock, MapPin, PackageCheck, Send, Truck, type LucideIcon } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge, cn } from '@/core/ui';
import {
  isTripDelayed,
  terms,
  TRIP_STATUS_TONE,
  tripDelayMinutes,
  tripStatus,
  wasDeliveredLate,
  type Trip,
  type TripStatus,
  type Vehicle,
} from '@/sectors/logistics/data';
import { placeName } from '../lib';
import { m } from '../messages';

/** One icon per pipeline status, so a status never relies on colour alone. */
export const TRIP_STATUS_ICON: Record<TripStatus, LucideIcon> = {
  booked: ClipboardList,
  dispatched: Send,
  in_transit: Truck,
  at_checkpoint: MapPin,
  delivered: PackageCheck,
  cancelled: Ban,
};

export function TripStatusBadge({ status, size }: { status: TripStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={TRIP_STATUS_TONE[status]} icon={TRIP_STATUS_ICON[status]} size={size}>
      {tr(tripStatus[status])}
    </Badge>
  );
}

/** "Delayed 1h 35m" for an open trip past its promised time; nothing otherwise. */
export function DelayBadge({ trip, now, size }: { trip: Trip; now: number; size?: 'sm' | 'md' }) {
  const { tr, duration } = useI18n();
  if (!isTripDelayed(trip, now)) return null;
  return (
    <Badge tone="bad" icon={Clock} size={size} title={tr(m.delayedBy, { time: duration(tripDelayMinutes(trip, now)) })}>
      {tr(m.delayedBy, { time: duration(tripDelayMinutes(trip, now)) })}
    </Badge>
  );
}

/** On time / late verdict of a delivered trip. */
export function PunctualityBadge({ trip, size }: { trip: Trip; size?: 'sm' | 'md' }) {
  const { tr, duration } = useI18n();
  if (trip.status !== 'delivered') return null;
  if (wasDeliveredLate(trip)) {
    return (
      <Badge tone="warn" icon={Clock} size={size}>
        {tr(m.deliveredLateBy, { time: duration(tripDelayMinutes(trip)) })}
      </Badge>
    );
  }
  return (
    <Badge tone="good" size={size}>
      {tr(terms.onTime)}
    </Badge>
  );
}

/** Origin, a direction arrow that mirrors in Arabic, destination. `wrap` lets long names run onto a second line instead of being cut. */
export function RouteLabel({
  originId,
  destinationId,
  short = false,
  wrap = false,
  className,
}: {
  originId: string;
  destinationId: string;
  short?: boolean;
  wrap?: boolean;
  className?: string;
}) {
  const { lang, tr } = useI18n();
  const origin = placeName(originId, lang, short);
  const destination = placeName(destinationId, lang, short);
  const arrow = <ArrowRight className={cn('rtl-flip size-3.5 shrink-0 text-ink-3', wrap && 'mx-1 inline-block align-[-0.15em]')} aria-hidden="true" />;
  if (wrap) {
    return (
      <span className={cn('min-w-0', className)}>
        {origin}
        {arrow}
        <span className="sr-only"> {tr(m.to)} </span>
        {destination}
      </span>
    );
  }
  return (
    <span
      className={cn('inline-flex max-w-full min-w-0 items-center gap-1.5 align-middle', className)}
      title={tr(m.routeFromTo, { from: placeName(originId, lang), to: placeName(destinationId, lang) })}
    >
      <span className="min-w-0 truncate">{origin}</span>
      {arrow}
      <span className="sr-only">{tr(m.to)}</span>
      <span className="min-w-0 truncate">{destination}</span>
    </span>
  );
}

/** A vehicle's plate in the interface language, kept left-to-right. */
export function Plate({ vehicle, className }: { vehicle: Pick<Vehicle, 'plate_ar' | 'plate_en'>; className?: string }) {
  const { L } = useI18n();
  return <span className={cn('num', className)}>{L(vehicle, 'plate')}</span>;
}
