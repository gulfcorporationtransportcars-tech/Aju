/** Finance module of the Group Executive Portal: executive overview, P&L statement, VAT summary and ledger explorer. */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';

const OverviewPage = lazy(() => import('./OverviewPage'));

/** All routes are super-admin only; the shell already keeps everyone else out of `/group`. */
export const routes: WorkspaceRoute[] = [
  { path: '', element: <OverviewPage />, roles: ['super_admin'] },
];
