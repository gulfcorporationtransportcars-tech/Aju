/**
 * Route manifest of the kitchen module: recipe costing (`recipes`), kitchen inventory (`inventory`), the
 * wastage log (`wastage`) and supplier restock invoices (`restock`).
 *
 * Who opens what follows the sector route map; what each role may change is enforced by the store actions
 * (`RESTAURANT_ROLES.menu`, `.inventory`, `.wastage`) and mirrored on the screens.
 */
import { lazy, useMemo } from 'react';
import type { Role } from '@/core/auth';
import type { WorkspaceRoute } from '@/core/layout';
import { RESTAURANT_ROLES, expiredBatches, expiringBatches, lowStockIngredients, useRestaurant } from '@/sectors/restaurant/data';
import { EXPIRY_ALERT_DAYS } from './lib';

const InventoryPage = lazy(() => import('./InventoryPage'));
const RecipesPage = lazy(() => import('./RecipesPage'));
const RestockPage = lazy(() => import('./RestockPage'));
const WastagePage = lazy(() => import('./WastagePage'));

const KITCHEN_LEADS: readonly Role[] = ['restaurant_manager', 'chef'];

export const routes: WorkspaceRoute[] = [
  { path: 'recipes', element: <RecipesPage />, roles: KITCHEN_LEADS },
  { path: 'inventory', element: <InventoryPage />, roles: [...RESTAURANT_ROLES.wastage] },
  { path: 'wastage', element: <WastagePage />, roles: [...RESTAURANT_ROLES.wastage] },
  { path: 'restock', element: <RestockPage />, roles: KITCHEN_LEADS },
];

/**
 * Sidebar badge of the inventory item: ingredients at or below their reorder point, plus lots that have
 * expired or expire within three days.
 */
export function useInventoryBadge(): number {
  const data = useRestaurant();
  return useMemo(
    () => lowStockIngredients(data).length + expiringBatches(data, EXPIRY_ALERT_DAYS).length + expiredBatches(data).length,
    [data],
  );
}
