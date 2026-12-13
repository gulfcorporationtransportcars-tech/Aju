/**
 * Route manifest of the management module: the branch dashboard (the manager's home), café analytics, the menu
 * editor, municipal compliance and the branches screen with the floor-plan editor.
 *
 * Every screen is the branch manager's (and the group owner's); the store actions enforce the same roles
 * (`RESTAURANT_ROLES.menu`, `.compliance`, `.admin`, `.reports`).
 */
import { lazy, useMemo } from 'react';
import type { Role } from '@/core/auth';
import type { WorkspaceRoute } from '@/core/layout';
import { complianceDocs, useRestaurant } from '@/sectors/restaurant/data';

const AnalyticsPage = lazy(() => import('./AnalyticsPage'));
const DashboardPage = lazy(() => import('./DashboardPage'));
const MenuPage = lazy(() => import('./MenuPage'));

const MANAGER: readonly Role[] = ['restaurant_manager'];

export const routes: WorkspaceRoute[] = [
  { path: '', element: <DashboardPage />, roles: MANAGER },
  { path: 'analytics', element: <AnalyticsPage />, roles: MANAGER },
  { path: 'menu', element: <MenuPage />, roles: MANAGER },
];

/** Sidebar badge of the compliance item: documents that have expired or expire within a week. */
export function useComplianceBadge(): number {
  const data = useRestaurant();
  return useMemo(() => complianceDocs(data).filter((alert) => alert.status === 'expired' || alert.status === 'critical').length, [data]);
}
