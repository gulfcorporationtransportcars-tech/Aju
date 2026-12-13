/** Small display pieces shared by the fleet screens: plate, status badges, service position, route, section heading. */
import type { ReactNode } from 'react';
import { CircleDot, ClipboardCheck, Settings2, ShieldAlert, Wrench, type LucideIcon } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge, cn, ProgressBar } from '@/core/ui';
import {
  MAINTENANCE_STATUS_TONE,
  maintenanceStatus,
  maintenanceType,
  SERVICE_TONE,
  type MaintenanceStatus,
  type MaintenanceType,
  type ServiceDue,
  type Vehicle,
} from '@/sectors/logistics/data';
import { placeName } from '@/sectors/logistics/shared';
import { serviceProgressPct } from '../lib';
import { m } from '../messages';

export { DriverStatusBadge, NoDispatchBadge, Plate, RouteLabel, TripStatusBadge, VehicleStatusBadge } from '@/sectors/logistics/shared';

/**
 * Two stacked lines in a numeric (`align: 'end'`) table column. Numbers are
 * written left-to-right in both languages, so the stack sits flush right in
 * both: the inline end in English and the inline start in Arabic.
 */
export const STACK_END = 'flex flex-col whitespace-nowrap ltr:items-end rtl:items-start';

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
      <ProgressBar value={serviceProgressPct(service, vehicle.serviceIntervalKm)} tone={tone} size="sm" aria-label={text(service)} />
      <p className={cn('mt-1 text-[13px] whitespace-nowrap', service.status === 'overdue' ? 'font-medium text-bad' : service.status === 'due_soon' ? 'text-warn' : 'text-ink-2')}>
        {text(service)}
      </p>
    </div>
  );
}

/** Localised name of a corridor node (the id itself when the node is unknown). */
export function usePlaceName(): (id: string | null | undefined, short?: boolean) => string {
  const { lang } = useI18n();
  return (id, short = false) => placeName(id, lang, short);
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
