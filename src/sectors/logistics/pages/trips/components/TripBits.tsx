/** Small display pieces of the trip screens: the sector's shared badges, plus the delay and punctuality verdict of one trip. */
import { Clock } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge } from '@/core/ui';
import { isTripDelayed, terms, tripDelayMinutes, wasDeliveredLate, type Trip } from '@/sectors/logistics/data';
import { DelayedBadge } from '@/sectors/logistics/shared';
import { m } from '../messages';

export { Plate, RouteLabel, TRIP_STATUS_ICON, TripStatusBadge } from '@/sectors/logistics/shared';

/** "Delayed 1h 35m" for an open trip past its promised time; nothing otherwise. */
export function DelayBadge({ trip, now, size }: { trip: Trip; now: number; size?: 'sm' | 'md' }) {
  if (!isTripDelayed(trip, now)) return null;
  return <DelayedBadge minutes={tripDelayMinutes(trip, now)} size={size} />;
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
