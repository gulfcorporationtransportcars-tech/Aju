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
  // The workspace home. The shell sends a role with its own landing page (dispatcher, fleet supervisor,
  // accountant) from here to that page, so the same screen is also served at `dashboard` for every role.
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
