/**
 * Route manifest of the point-of-sale module: the touch-first ordering screen (`pos`, fullscreen) for the
 * manager, cashiers and waiters. Checkout, discounts, voids, bill split and table merge open from it as dialogs
 * (`./checkout`).
 */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';
import { RESTAURANT_ROLES } from '@/sectors/restaurant/data';

const PosPage = lazy(() => import('./PosPage'));

export const routes: WorkspaceRoute[] = [{ path: 'pos', element: <PosPage />, roles: [...RESTAURANT_ROLES.orders], fullscreen: true }];
