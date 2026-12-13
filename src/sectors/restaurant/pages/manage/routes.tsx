/**
 * Route manifest of the management module: the branch dashboard (the manager's home), café analytics, the menu
 * editor, municipal compliance and the branches screen with the floor-plan editor.
 *
 * Every screen is the branch manager's (and the group owner's); the store actions enforce the same roles
 * (`RESTAURANT_ROLES.menu`, `.compliance`, `.admin`).
 */
import { lazy } from 'react';
import type { Role } from '@/core/auth';
import { todayISO } from '@/core/date';
import type { WorkspaceRoute } from '@/core/layout';
import { complianceDocs, useRestaurantQuery } from '@/sectors/restaurant/data';

const AnalyticsPage = lazy(() => import('./AnalyticsPage'));
const BranchesPage = lazy(() => import('./BranchesPage'));
const CompliancePage = lazy(() => import('./CompliancePage'));
const DashboardPage = lazy(() => import('./DashboardPage'));
const MenuPage = lazy(() => import('./MenuPage'));

const MANAGER: readonly Role[] = ['restaurant_manager'];

export const routes: WorkspaceRoute[] = [
  { path: '', element: <DashboardPage />, roles: MANAGER },
  { path: 'analytics', element: <AnalyticsPage />, roles: MANAGER },
  { path: 'menu', element: <MenuPage />, roles: MANAGER },
  { path: 'compliance', element: <CompliancePage />, roles: MANAGER },
  { path: 'branches', element: <BranchesPage />, roles: MANAGER },
];

/** Sidebar badge of the compliance item: documents of the device's branch that have expired or expire within a week. */
export function useComplianceBadge(): number {
  const today = todayISO();
  return useRestaurantQuery((data) => complianceDocs(data, data.activeBranchId, today).filter((alert) => alert.status === 'expired' || alert.status === 'critical').length, [today]);
}
