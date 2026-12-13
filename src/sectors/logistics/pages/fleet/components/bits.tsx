/** Small display pieces shared by the fleet screens: plate, status badges, service position, route, section heading. */
import type { ReactNode } from 'react';
import {
  ArrowRight,
  Ban,
  CalendarOff,
  CircleCheck,
  CircleDot,
  ClipboardCheck,
  ClipboardList,
  MapPin,
  PackageCheck,
  Send,
  Settings2,
  ShieldAlert,
  Truck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge, cn, ProgressBar } from '@/core/ui';
import {
  DRIVER_STATUS_TONE,
  driverStatus,
  getLocation,
  MAINTENANCE_STATUS_TONE,
  maintenanceStatus,
  maintenanceType,
  SERVICE_TONE,
  TRIP_STATUS_TONE,
  tripStatus,
  VEHICLE_STATUS_TONE,
  vehicleStatus,
  type DriverStatus,
  type MaintenanceStatus,
  type MaintenanceType,
  type ServiceDue,
  type TripStatus,
  type Vehicle,
  type VehicleStatus,
} from '@/sectors/logistics/data';
import { serviceProgressPct } from '../lib';
import { m } from '../messages';

/**
 * Two stacked lines in a numeric (`align: 'end'`) table column. Numbers are
 * written left-to-right in both languages, so the stack sits flush right in
 * both: the inline end in English and the inline start in Arabic.
 */
export const STACK_END = 'flex flex-col whitespace-nowrap ltr:items-end rtl:items-start';

/** A vehicle's plate in the interface language, kept left-to-right. */
export function Plate({ vehicle, className }: { vehicle: Pick<Vehicle, 'plate_ar' | 'plate_en'>; className?: string }) {
  const { L } = useI18n();
  return <span className={cn('num', className)}>{L(vehicle, 'plate')}</span>;
}

const VEHICLE_STATUS_ICON: Record<VehicleStatus, LucideIcon> = {
  available: CircleCheck,
  on_trip: Truck,
  in_workshop: Wrench,
  out_of_service: Ban,
};

export function VehicleStatusBadge({ status, size }: { status: VehicleStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={VEHICLE_STATUS_TONE[status]} icon={VEHICLE_STATUS_ICON[status]} size={size}>
      {tr(vehicleStatus[status])}
    </Badge>
  );
}

const DRIVER_STATUS_ICON: Record<DriverStatus, LucideIcon> = { available: CircleCheck, on_trip: Truck, on_leave: CalendarOff };

export function DriverStatusBadge({ status, size }: { status: DriverStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={DRIVER_STATUS_TONE[status]} icon={DRIVER_STATUS_ICON[status]} size={size}>
      {tr(driverStatus[status])}
    </Badge>
  );
}

const TRIP_STATUS_ICON: Record<TripStatus, LucideIcon> = {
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

const MAINTENANCE_TYPE_ICON: Record<MaintenanceType, LucideIcon> = {
  service: Settings2,
  tires: CircleDot,
  repair: Wrench,
  inspection: ClipboardCheck,
  accident: ShieldAlert,
};

/** The kind of workshop job: an icon and a label on a neutral chip (a type is not a state). */
export function MaintenanceTypeBadge({ type, size }: { type: MaintenanceType; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone="neutral" icon={MAINTENANCE_TYPE_ICON[type]} size={size}>
      {tr(maintenanceType[type])}
    </Badge>
  );
}

export function MaintenanceStatusBadge({ status, size }: { status: MaintenanceStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={MAINTENANCE_STATUS_TONE[status]} size={size}>
      {tr(maintenanceStatus[status])}
    </Badge>
  );
}

/** "Cannot be dispatched" marker for a vehicle or driver whose papers stop `dispatchTrip`. */
export function NoDispatchBadge({ subject, size, title }: { subject: 'vehicle' | 'driver'; size?: 'sm' | 'md'; title?: string }) {
  const { tr } = useI18n();
  return (
    <Badge tone="bad" icon={Ban} size={size} title={title}>
      {tr(subject === 'vehicle' ? m.cannotDispatchVehicle : m.cannotDispatchDriver)}
    </Badge>
  );
}

/** The words for a service position: "1,100 km to next service" or "Overdue by 1,800 km". */
export function useServiceText(): (service: ServiceDue | null) => string {
  const { tr, num } = useI18n();
  return (service) => {
    if (!service) return tr(m.noServiceInterval);
    return service.kmRemaining < 0
      ? tr(m.serviceOverdueBy, { km: num(Math.abs(service.kmRemaining)) })
      : tr(m.serviceRemaining, { km: num(service.kmRemaining) });
  };
}

/** Service position by odometer: how much of the interval is used, and the km left (or overdue) in words. */
export function ServiceProgress({ vehicle, service, className }: { vehicle: Pick<Vehicle, 'serviceIntervalKm'>; service: ServiceDue | null; className?: string }) {
  const { tr } = useI18n();
  const text = useServiceText();
  if (!service) return <span className={cn('text-[13px] text-ink-3', className)}>{tr(m.noServiceInterval)}</span>;
  const tone = SERVICE_TONE[service.status];
  return (
    <div className={cn('min-w-28', className)}>
      <ProgressBar value={serviceProgressPct(service, vehicle.serviceIntervalKm)} tone={tone} size="sm" />
      <p className={cn('mt-1 text-[13px] whitespace-nowrap', service.status === 'overdue' ? 'font-medium text-bad' : service.status === 'due_soon' ? 'text-warn' : 'text-ink-2')}>
        {text(service)}
      </p>
    </div>
  );
}

/** A corridor node's name without its bracketed qualifier: "Muscat (Rusayl logistics)" becomes "Muscat". */
const shortName = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/u, '').trim() || name;

/** Localised name of a corridor node (the id itself when the node is unknown). */
export function usePlaceName(): (id: string | null | undefined, short?: boolean) => string {
  const { L } = useI18n();
  return (id, short = false) => {
    const location = getLocation(id);
    if (!location) return id ?? '';
    return short ? shortName(L(location)) : L(location);
  };
}

/**
 * Origin, a direction arrow that mirrors in Arabic, destination. `short` drops
 * bracketed qualifiers; `wrap` lets long names run onto a second line instead
 * of being cut.
 */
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
  const { tr } = useI18n();
  const place = usePlaceName();
  const origin = place(originId, short);
  const destination = place(destinationId, short);
  if (wrap) {
    return (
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
      // `relative` keeps the screen-reader-only word inside a horizontally scrolling table instead of widening the page.
      className={cn('relative inline-flex max-w-full min-w-0 items-center gap-1.5 align-middle', className)}
      title={tr(m.routeFromTo, { from: place(originId), to: place(destinationId) })}
    >
      <span className="min-w-0 truncate">{origin}</span>
      <ArrowRight className="rtl-flip size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      <span className="sr-only">{tr(m.to)}</span>
      <span className="min-w-0 truncate">{destination}</span>
    </span>
  );
}

/** A titled group of fields inside a long form. */
export function FormSection({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
      {hint != null ? <p className="mt-1 text-[13px] text-ink-2">{hint}</p> : null}
      <div className="mt-3 flex flex-col gap-4">{children}</div>
    </section>
  );
}
