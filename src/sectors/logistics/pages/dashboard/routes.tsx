/**
 * Route manifest of the dashboard module: the command dashboard and the
 * compliance register. (The public tracking page lives outside the shell, in
 * `src/sectors/logistics/public/TrackingPage.tsx`.)
 */
import { lazy, useMemo } from 'react';
import { todayISO } from '@/core/date';
import type { WorkspaceRoute } from '@/core/layout';
import { complianceCounts, emptyLogisticsData, useLogistics } from '@/sectors/logistics/data';

const DashboardPage = lazy(() => import('./DashboardPage'));
const CompliancePage = lazy(() => import('./CompliancePage'));

export const routes: WorkspaceRoute[] = [
  // The dashboard lives at `dashboard`: the workspace root sends every role to its landing page
  // (`homeByRole` in the sector entry — the dashboard itself for the manager and the owner).
  // The root entry is what a role without a landing page of its own would see.
  { path: '', element: <DashboardPage /> },
  { path: 'dashboard', element: <DashboardPage /> },
  { path: 'compliance', element: <CompliancePage /> },
];

/** Sidebar badge of "Compliance alerts": documents that are expired or expire within 7 days. */
export function useComplianceBadge(): number {
  const vehicles = useLogistics((state) => state.vehicles);
  const drivers = useLogistics((state) => state.drivers);
  const today = todayISO();
  return useMemo(() => {
    const counts = complianceCounts({ ...emptyLogisticsData(), vehicles, drivers }, today);
    return counts.expired + counts.critical;
  }, [vehicles, drivers, today]);
}
