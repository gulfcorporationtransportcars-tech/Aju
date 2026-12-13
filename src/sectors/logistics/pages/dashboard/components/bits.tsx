/** Small display pieces shared by the dashboard, the compliance register and the public tracking page. */
import { ArrowRight, Ban, ClipboardList, Clock, MapPin, PackageCheck, Send, Truck, type LucideIcon } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Badge, cn } from '@/core/ui';
import { TRIP_STATUS_TONE, tripStatus, type Location, type TripStatus, type Vehicle } from '@/sectors/logistics/data';
import { m } from '../messages';

/** One icon per pipeline status, the same on the board, the map and the tracking page. */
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

/** "Delayed 1h 35m": a trip past its promised delivery time. */
export function DelayedBadge({ minutes, size }: { minutes: number; size?: 'sm' | 'md' }) {
  const { tr, duration } = useI18n();
  return (
    <Badge tone="bad" icon={Clock} size={size}>
      {tr(m.delayedBy, { delay: duration(minutes) })}
    </Badge>
  );
}

/** A vehicle's plate in the interface language, kept left-to-right. */
export function Plate({ vehicle, className }: { vehicle: Pick<Vehicle, 'plate_ar' | 'plate_en'>; className?: string }) {
  const { L } = useI18n();
  return <span className={cn('num', className)}>{L(vehicle, 'plate')}</span>;
}

/** "Sur → Muscat": the arrow is an icon that mirrors in Arabic, never a typed character. */
export function RouteLabel({
  origin,
  destination,
  className,
}: {
  origin: Pick<Location, 'name_ar' | 'name_en'> | null | undefined;
  destination: Pick<Location, 'name_ar' | 'name_en'> | null | undefined;
  className?: string;
}) {
  const { tr, L } = useI18n();
  return (
    <span className={cn('inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5', className)}>
      <span className="min-w-0">{L(origin) || '—'}</span>
      <ArrowRight className="rtl-flip size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      <span className="sr-only">{tr(common.to)}</span>
      <span className="min-w-0">{L(destination) || '—'}</span>
    </span>
  );
}
