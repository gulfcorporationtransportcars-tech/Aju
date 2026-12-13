/** Route manifest of the kitchen & barista display module. */
import { lazy } from 'react';
import { useCurrentUser, type Role } from '@/core/auth';
import type { WorkspaceRoute } from '@/core/layout';
import { useNow } from '@/core/lib/hooks';
import { kdsCounts, useRestaurantQuery } from '@/sectors/restaurant/data';
import { defaultStationView, viewCounts } from './board';

const KdsPage = lazy(() => import('./KdsPage'));

/** Who may open the display: the manager, the two stations, and the cashier to follow orders and hand them over. */
const KDS_ROLES: readonly Role[] = ['restaurant_manager', 'chef', 'barista', 'cashier'];

export const routes: WorkspaceRoute[] = [{ path: 'kds', element: <KdsPage />, roles: KDS_ROLES, fullscreen: true }];

/**
 * Sidebar badge of "Kitchen display": tickets still to be made (new,
 * preparing and delayed) — at the signed-in cook's or barista's own station,
 * at both for everyone else.
 */
export function useKdsBadge(): number {
  const user = useCurrentUser();
  // Open tickets change with the data, not with the clock: a slow tick is enough to keep the selector's `now` honest.
  const now = useNow(30_000);
  const counts = useRestaurantQuery((data) => kdsCounts(data, now), [now]);
  return viewCounts(counts, defaultStationView(user?.role)).active;
}
