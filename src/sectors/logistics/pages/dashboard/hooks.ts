/** Shared hooks of the dashboard module: permissions, the dashboard clock and compact time wording. */
import { useCallback, useMemo } from 'react';
import { useHasRole } from '@/core/auth';
import { addDays, arabicDays, todayISO, toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useNow } from '@/core/lib/hooks';
import type { ISODateTime } from '@/core/types';
import { LOGISTICS_ROLES } from '@/sectors/logistics/data';
import { COST_ROLES, FINANCE_ROLES } from './lib';
import { m } from './messages';

/** What the signed-in role sees and may do on the dashboard and the compliance register. */
export interface DashboardPermissions {
  /** Revenue, receivables and invoicing figures (manager, accountant, owner). */
  canSeeFinance: boolean;
  /** Fuel and maintenance money (manager, fleet supervisor, accountant, owner). */
  canSeeCosts: boolean;
  /** Book and dispatch trips (manager, dispatcher). */
  canOperate: boolean;
  /** Renew vehicle and driver documents (manager, fleet supervisor). */
  canManageFleet: boolean;
}

export function useDashboardPermissions(): DashboardPermissions {
  const canSeeFinance = useHasRole(FINANCE_ROLES);
  const canSeeCosts = useHasRole(COST_ROLES);
  const canOperate = useHasRole(LOGISTICS_ROLES.trips);
  const canManageFleet = useHasRole(LOGISTICS_ROLES.fleet);
  return useMemo(() => ({ canSeeFinance, canSeeCosts, canOperate, canManageFleet }), [canSeeFinance, canSeeCosts, canOperate, canManageFleet]);
}

/** The dashboard's clock: the figures, the board and the map refresh twice a minute. */
export function useDashboardNow(): number {
  return useNow(30_000);
}

/**
 * A compact date and time for dense rows: "today 14:30", "tomorrow 07:00",
 * "yesterday 23:10", otherwise the numeric date and the time (Oman time).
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

/** "12m ago", "3h 5m ago", "4 days ago" — how long since something happened. */
export function useAgo(): (minutes: number) => string {
  const { tr, lang, duration } = useI18n();
  return useCallback(
    (minutes) => {
      if (minutes < 1) return tr(m.justNow);
      if (minutes < 48 * 60) return tr(m.ago, { t: duration(minutes) });
      const days = Math.floor(minutes / (24 * 60));
      return tr(m.ago, { t: lang === 'ar' ? arabicDays(days) : `${days} days` });
    },
    [tr, lang, duration],
  );
}
