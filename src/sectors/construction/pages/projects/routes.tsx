/**
 * Route manifest of the projects module: the project & BOQ registry, the project file (overview, BOQ,
 * budget vs actual, job cost ledger) and the site material requisitions.
 *
 * Deep links other modules can use:
 *  - `projects?status=active`                     registry filtered by status
 *  - `projects/<id>?tab=overview|boq|budget|costs` a tab of the project file
 *  - `requisitions?project=<projectId>`           requisitions of one project
 *  - `requisitions?mr=<requisitionId | number>`   opens that requisition
 *  - `requisitions?tab=approval|issue|all`        a list of the register
 *  - `requisitions?project=<projectId>&new=1`     opens the new-requisition form for that project
 */
import { lazy } from 'react';
import { useCurrentUser, type Role } from '@/core/auth';
import type { WorkspaceRoute } from '@/core/layout';
import { requisitionsAwaiting, useConstruction } from '@/sectors/construction/data';

const ProjectsPage = lazy(() => import('./ProjectsPage'));
const ProjectDetailPage = lazy(() => import('./ProjectDetailPage'));
const RequisitionsPage = lazy(() => import('./RequisitionsPage'));

const MGR: Role = 'construction_manager';
const STORE: Role = 'storekeeper';
const SITE: Role = 'site_engineer';
const QS: Role = 'quantity_surveyor';

export const routes: WorkspaceRoute[] = [
  { path: 'projects', element: <ProjectsPage />, roles: [MGR, SITE, QS] },
  { path: 'projects/:id', element: <ProjectDetailPage />, roles: [MGR, SITE, QS] },
  // The quantity surveyor reads the register; raising, approving and issuing follow the data layer's `CAN` lists.
  { path: 'requisitions', element: <RequisitionsPage />, roles: [MGR, SITE, STORE, QS] },
];

/**
 * Sidebar badge of "Site requisitions": how many requisitions wait for the signed-in user to act — awaiting
 * approval for the manager (and the owner), awaiting issue for the storekeeper, none for the other roles.
 */
export function useRequisitionsBadge(): number {
  const user = useCurrentUser();
  const requisitions = useConstruction((state) => state.requisitions);
  return user ? requisitionsAwaiting({ requisitions }, user.role).length : 0;
}
