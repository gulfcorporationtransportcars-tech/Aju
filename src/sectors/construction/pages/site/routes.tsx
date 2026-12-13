/**
 * Route manifest of the site-operations module: daily site reports, equipment allocation and subcontract
 * work orders.
 *
 * Deep links other modules can use:
 *  - `site-logs?project=<projectId | code>`          diary of one project (`&view=list`, `&period=14|30|60`, `&month=YYYY-MM`)
 *  - `site-logs?log=<logId | DSR number>`            opens that report
 *  - `site-logs?project=<projectId>&new=1`           opens the new-report form (`new=YYYY-MM-DD` for a given day)
 *  - `equipment?project=<projectId | code>`          board and history of one project (`&tab=board|register|history`)
 *  - `equipment?machine=<equipmentId | asset tag>`   opens that machine's file
 *  - `subcontracts?project=<projectId | code>`       work orders of one project (`&status=…`, `&tab=orders|directory`)
 *  - `subcontracts?order=<orderId | SWO number>`     opens that work order
 *  - `subcontracts?project=<projectId>&new=1`        opens the new-work-order form
 */
import { lazy } from 'react';
import { hasRole, useCurrentUser, type Role } from '@/core/auth';
import type { WorkspaceRoute } from '@/core/layout';
import { CAN, useConstruction } from '@/sectors/construction/data';

const SiteLogsPage = lazy(() => import('./SiteLogsPage'));
const EquipmentPage = lazy(() => import('./EquipmentPage'));
const SubcontractsPage = lazy(() => import('./SubcontractsPage'));

const MGR: Role = 'construction_manager';
const SITE: Role = 'site_engineer';
const QS: Role = 'quantity_surveyor';

export const routes: WorkspaceRoute[] = [
  // The quantity surveyor reads the diary; writing a report follows the data layer's `CAN.siteLog`.
  { path: 'site-logs', element: <SiteLogsPage />, roles: [MGR, SITE, QS] },
  // Everyone here reads the board; allocating, requesting and releasing follow `CAN.manageEquipment` / `CAN.requestEquipment`.
  { path: 'equipment', element: <EquipmentPage />, roles: [MGR, SITE, QS] },
  // The site engineer reads work orders and keeps their progress up to date; the rest follows `CAN.manageSubcontracts`.
  { path: 'subcontracts', element: <SubcontractsPage />, roles: [MGR, QS, SITE] },
];

/**
 * Sidebar badge of "Equipment": equipment requests waiting for the manager's (or the owner's) decision; none for
 * the other roles.
 */
export function useEquipmentBadge(): number {
  const user = useCurrentUser();
  const allocations = useConstruction((state) => state.equipmentAllocations);
  if (!hasRole(user, CAN.manageEquipment)) return 0;
  return allocations.reduce((count, allocation) => count + (allocation.status === 'requested' ? 1 : 0), 0);
}
