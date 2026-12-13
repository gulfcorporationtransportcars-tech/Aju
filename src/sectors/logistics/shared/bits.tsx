/**
 * Display pieces every logistics module shows the same way: status badges
 * (one icon and one tone per status, on every screen), a vehicle plate, a
 * route with its direction arrow, and the "delayed" and "cannot be
 * dispatched" markers.
 */
import {
  ArrowRight,
  Ban,
  CalendarOff,
  CircleCheck,
  CircleDashed,
  CircleDot,
  ClipboardList,
  Clock,
  MapPin,
  PackageCheck,
  Send,
  Truck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge, cn } from '@/core/ui';
import {
  DRIVER_STATUS_TONE,
  driverStatus,
  INVOICE_DISPLAY_TONE,
  invoiceDisplayStatus,
  TRIP_STATUS_TONE,
  tripStatus,
  VEHICLE_STATUS_TONE,
  vehicleStatus,
  type DriverStatus,
  type InvoiceDisplayStatus,
  type TripStatus,
  type Vehicle,
  type VehicleStatus,
} from '@/sectors/logistics/data';
import { placeName } from './format';
import { sharedMessages as m } from './messages';

type BadgeSize = 'sm' | 'md';

/* ---------------------------------- trips ---------------------------------- */

/** One icon per pipeline status — the same on the board, the map, the registers and the tracking page. */
export const TRIP_STATUS_ICON: Record<TripStatus, LucideIcon> = {
  booked: ClipboardList,
  dispatched: Send,
  in_transit: Truck,
  at_checkpoint: MapPin,
  delivered: PackageCheck,
  cancelled: Ban,
};

export function TripStatusBadge({ status, size }: { status: TripStatus; size?: BadgeSize }) {
  const { tr } = useI18n();
  return (
    <Badge tone={TRIP_STATUS_TONE[status]} icon={TRIP_STATUS_ICON[status]} size={size}>
      {tr(tripStatus[status])}
    </Badge>
  );
}

/** "Delayed 1h 35m": an open trip past its promised delivery time. */
export function DelayedBadge({ minutes, size }: { minutes: number; size?: BadgeSize }) {
  const { tr, duration } = useI18n();
  return (
    <Badge tone="bad" icon={Clock} size={size}>
      {tr(m.delayedBy, { time: duration(minutes) })}
    </Badge>
  );
}

/* ---------------------------- vehicles and drivers -------------------------- */

export const VEHICLE_STATUS_ICON: Record<VehicleStatus, LucideIcon> = {
  available: CircleCheck,
  on_trip: Truck,
  in_workshop: Wrench,
  out_of_service: Ban,
};

export function VehicleStatusBadge({ status, size }: { status: VehicleStatus; size?: BadgeSize }) {
  const { tr } = useI18n();
  return (
    <Badge tone={VEHICLE_STATUS_TONE[status]} icon={VEHICLE_STATUS_ICON[status]} size={size}>
      {tr(vehicleStatus[status])}
    </Badge>
  );
}

export const DRIVER_STATUS_ICON: Record<DriverStatus, LucideIcon> = { available: CircleCheck, on_trip: Truck, on_leave: CalendarOff };

export function DriverStatusBadge({ status, size }: { status: DriverStatus; size?: BadgeSize }) {
  const { tr } = useI18n();
  return (
    <Badge tone={DRIVER_STATUS_TONE[status]} icon={DRIVER_STATUS_ICON[status]} size={size}>
      {tr(driverStatus[status])}
    </Badge>
  );
}

/** "Cannot be dispatched": a vehicle or a driver whose papers stop `dispatchTrip` (expired Mulkiya, insurance or licence). */
export function NoDispatchBadge({ subject, size, title }: { subject: 'vehicle' | 'driver'; size?: BadgeSize; title?: string }) {
  const { tr } = useI18n();
  return (
    <Badge tone="bad" icon={Ban} size={size} title={title}>
      {tr(subject === 'vehicle' ? m.cannotDispatchVehicle : m.cannotDispatchDriver)}
    </Badge>
  );
}

/** A vehicle's plate in the interface language, kept left-to-right. */
export function Plate({ vehicle, className }: { vehicle: Pick<Vehicle, 'plate_ar' | 'plate_en'>; className?: string }) {
  const { L } = useI18n();
  return <span className={cn('num', className)}>{L(vehicle, 'plate')}</span>;
}

/* --------------------------------- invoices -------------------------------- */

/** One icon per invoice state, so the state never relies on colour alone. */
export const INVOICE_STATUS_ICON: Record<InvoiceDisplayStatus, LucideIcon> = {
  unpaid: CircleDashed,
  partially_paid: CircleDot,
  paid: CircleCheck,
  overdue: Clock,
  void: Ban,
};

export function InvoiceStatusBadge({ status, size }: { status: InvoiceDisplayStatus; size?: BadgeSize }) {
  const { tr } = useI18n();
  return (
    <Badge tone={INVOICE_DISPLAY_TONE[status]} icon={INVOICE_STATUS_ICON[status]} size={size}>
      {tr(invoiceDisplayStatus[status])}
    </Badge>
  );
}

/* ---------------------------------- routes --------------------------------- */

export interface RouteLabelProps {
  originId: string;
  destinationId: string;
  /** Drop bracketed qualifiers: "Muscat (Rusayl logistics)" reads "Muscat". */
  short?: boolean;
  /** Let long names run onto a second line instead of being cut. */
  wrap?: boolean;
  className?: string;
}

/**
 * Origin, a direction arrow that mirrors in Arabic, destination. The arrow is
 * an icon, never a typed character; a screen reader hears "to".
 */
export function RouteLabel({ originId, destinationId, short = false, wrap = false, className }: RouteLabelProps) {
  const { lang, tr } = useI18n();
  const origin = placeName(originId, lang, short);
  const destination = placeName(destinationId, lang, short);
  if (wrap) {
    return (
      // `relative` keeps the screen-reader-only word inside a scrolling panel instead of widening the page.
      <span className={cn('relative min-w-0', className)}>
        {origin}
        <ArrowRight className="rtl-flip mx-1 inline-block size-3.5 shrink-0 align-[-0.15em] text-ink-3" aria-hidden="true" />
        <span className="sr-only"> {tr(m.to)} </span>
        {destination}
      </span>
    );
  }
  return (
    <span
      className={cn('relative inline-flex max-w-full min-w-0 items-center gap-1.5 align-middle', className)}
      title={tr(m.routeFromTo, { from: placeName(originId, lang), to: placeName(destinationId, lang) })}
    >
      <span className="min-w-0 truncate">{origin}</span>
      <ArrowRight className="rtl-flip size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      <span className="sr-only">{tr(m.to)}</span>
      <span className="min-w-0 truncate">{destination}</span>
    </span>
  );
}
