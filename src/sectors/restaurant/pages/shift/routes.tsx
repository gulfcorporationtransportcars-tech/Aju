/**
 * Route manifest of the shift module: the shift & cash drawer screen (`shift`) and the orders & receipts
 * history (`orders`), both for the manager and the cashiers.
 */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';
import { RESTAURANT_ROLES } from '@/sectors/restaurant/data';

const OrdersPage = lazy(() => import('./OrdersPage'));
const ShiftPage = lazy(() => import('./ShiftPage'));

export const routes: WorkspaceRoute[] = [
  { path: 'orders', element: <OrdersPage />, roles: [...RESTAURANT_ROLES.payments] },
  { path: 'shift', element: <ShiftPage />, roles: [...RESTAURANT_ROLES.shift] },
];
