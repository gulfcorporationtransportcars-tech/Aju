/**
 * Route manifest of the dashboard module: the division dashboard, the SKU catalog & warehouse stock and the
 * SKU file.
 *
 * Deep links other modules can use:
 *  - `dashboard`                                   the division dashboard for every role (see below)
 *  - `catalog?category=<category>`                 the catalog filtered to one category
 *  - `catalog?low=1`                               only SKUs below their minimum stock
 *  - `catalog?inactive=1`                          include inactive SKUs
 *  - `catalog/<skuId | SKU code>`                  a SKU file (`?type=<movement type>` filters its stock ledger)
 */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';
import { useConstruction } from '@/sectors/construction/data';

const DashboardPage = lazy(() => import('./DashboardPage'));
const CatalogPage = lazy(() => import('./CatalogPage'));
const SkuDetailPage = lazy(() => import('./SkuDetailPage'));

export const routes: WorkspaceRoute[] = [
  // The workspace home, open to all six roles. The shell sends a role that has its own landing page (sales,
  // procurement, stores, site, quantity surveying) from the home address to that page, so the same dashboard is
  // also served at `dashboard`, where those roles can reach it.
  { path: '', element: <DashboardPage /> },
  { path: 'dashboard', element: <DashboardPage /> },
  { path: 'catalog', element: <CatalogPage /> },
  { path: 'catalog/:id', element: <SkuDetailPage /> },
];

/** Sidebar badge of "Catalog & stock": active SKUs below their minimum stock. */
export function useCatalogBadge(): number {
  return useConstruction((state) => state.skus.reduce((count, sku) => count + (sku.active && sku.stockQty < sku.minStock ? 1 : 0), 0));
}
