/**
 * Route manifest of the progress-billing module: interim payment certificates (IPCs), variation orders and the
 * retention ledger.
 *
 * Deep links other modules can use:
 *  - `ipcs?project=<projectId>`                 certificates of one project (with its billing position)
 *  - `ipcs?status=open|unpaid|paid`             a list of the register
 *  - `ipcs?project=<projectId>&new=1`           opens the new-certificate dialog for that project
 *  - `ipcs/<id | number>`                       one certificate
 *  - `variations?project=<projectId>`           variation orders of one project
 *  - `variations?status=proposed|approved|rejected`
 *  - `variations?vo=<variationId | number>`     opens that variation
 *  - `retention?project=<projectId>`            the retention ledger of one project
 */
import { lazy } from 'react';
import { isManager, useCurrentUser, type Role } from '@/core/auth';
import type { WorkspaceRoute } from '@/core/layout';
import { useConstruction } from '@/sectors/construction/data';

const IpcsPage = lazy(() => import('./IpcsPage'));
const IpcDetailPage = lazy(() => import('./IpcDetailPage'));
const VariationsPage = lazy(() => import('./VariationsPage'));
const RetentionPage = lazy(() => import('./RetentionPage'));

const MGR: Role = 'construction_manager';
const QS: Role = 'quantity_surveyor';

export const routes: WorkspaceRoute[] = [
  { path: 'ipcs', element: <IpcsPage />, roles: [MGR, QS] },
  { path: 'ipcs/:id', element: <IpcDetailPage />, roles: [MGR, QS] },
  // The quantity surveyor proposes variations and sets their completion; approving them follows `CAN.approveVariation`.
  { path: 'variations', element: <VariationsPage />, roles: [MGR, QS] },
  { path: 'retention', element: <RetentionPage />, roles: [MGR, QS] },
];

/**
 * Sidebar badge of "Variations": variation orders waiting for a decision — shown to the people who decide
 * (the division manager and the owner); none for the other roles.
 */
export function useVariationsBadge(): number {
  const user = useCurrentUser();
  const variations = useConstruction((state) => state.variations);
  if (!isManager(user)) return 0;
  let count = 0;
  for (const variation of variations) if (variation.status === 'proposed') count += 1;
  return count;
}
