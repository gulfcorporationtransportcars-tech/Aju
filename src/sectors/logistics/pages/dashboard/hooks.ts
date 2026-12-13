/** Shared hooks of the dashboard module: permissions, the dashboard clock and compact time wording. */
import { useCallback, useMemo } from 'react';
import { useHasRole } from '@/core/auth';
import { arabicDays } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useNow } from '@/core/lib/hooks';
import { LOGISTICS_ROLES } from '@/sectors/logistics/data';
import { COST_ROLES, FINANCE_ROLES } from '@/sectors/logistics/shared';
import { m } from './messages';

export { useDayTime } from '@/sectors/logistics/shared';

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
