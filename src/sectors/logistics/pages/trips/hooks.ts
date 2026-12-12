/** Shared hooks of the trips module: joined trip rows and the signed-in user's permissions. */
import { useCallback, useMemo } from 'react';
import { useHasRole } from '@/core/auth';
import { addDays, todayISO, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import type { ISODateTime } from '@/core/types';
import { LOGISTICS_ROLES, useLogistics } from '@/sectors/logistics/data';
import { buildTripRows, type TripRow } from './lib';
import { m } from './messages';

/** Every trip joined to its client, truck, trailer, driver and places (recomputed only when those change). */
export function useTripRows(): TripRow[] {
  const trips = useLogistics((state) => state.trips);
  const clients = useLogistics((state) => state.clients);
  const vehicles = useLogistics((state) => state.vehicles);
  const drivers = useLogistics((state) => state.drivers);
  return useMemo(() => buildTripRows({ trips, clients, vehicles, drivers }), [trips, clients, vehicles, drivers]);
}

/** What the signed-in role may do on the trip screens — the same role lists the store actions enforce. */
export interface TripPermissions {
  /** Book, assign, dispatch, advance, deliver and cancel trips. */
  canOperate: boolean;
  /** Change a trip's freight charge and costs. */
  canEditCosts: boolean;
  /** See revenue, costs and margins. */
  canSeeFinance: boolean;
  /** Override a gate-pass check without a PIN. */
  canApprove: boolean;
}

export function useTripPermissions(): TripPermissions {
  const canOperate = useHasRole(LOGISTICS_ROLES.trips);
  const canEditCosts = useHasRole(LOGISTICS_ROLES.tripCosts);
  const canSeeFinance = useHasRole(LOGISTICS_ROLES.billing);
  const canApprove = useHasRole(LOGISTICS_ROLES.approve);
  return useMemo(() => ({ canOperate, canEditCosts, canSeeFinance, canApprove }), [canOperate, canEditCosts, canSeeFinance, canApprove]);
}

/**
 * A compact date + time for cards and dense tables: "Today 14:30", "Tomorrow 07:00",
 * "Yesterday 23:10", otherwise the numeric date and the time (Oman time).
 */
export function useDayTime(): (instant: ISODateTime | null | undefined) => string {
  const { tr, date, time } = useI18n();
  return useCallback(
    (instant) => {
      if (!instant) return '—';
      const day = toOmanDate(instant);
      const today = todayISO();
      const label =
        day === today ? tr(m.dayToday) : day === addDays(today, 1) ? tr(m.dayTomorrow) : day === addDays(today, -1) ? tr(m.dayYesterday) : date(instant, 'short');
      return `${label} ${time(instant)}`;
    },
    [tr, date, time],
  );
}
