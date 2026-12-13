/**
 * Route manifest of the procurement module (S42): purchase orders (register and order page; `?new=1&supplier=…&
 * items=<skuId>:<qty>,…` opens the order form pre-filled), goods received notes (`?po=<orderId>` opens the receipt
 * form, `?grn=<id>` a note), suppliers & price lists (`?supplier=<id>` opens a supplier file), supplier price
 * comparison (`?sku=<id>`, `?mode=basket`) and supplier payables (`?bill=<id>`, `?supplier=<id>`, `?view=aging`).
 */
import { lazy } from 'react';
import { useHasRole } from '@/core/auth';
import type { WorkspaceRoute } from '@/core/layout';
import { CAN, useConstruction } from '@/sectors/construction/data';

const PurchaseOrdersPage = lazy(() => import('./PurchaseOrdersPage'));
const PurchaseOrderPage = lazy(() => import('./PurchaseOrderPage'));
const GrnPage = lazy(() => import('./GrnPage'));
const SuppliersPage = lazy(() => import('./SuppliersPage'));
const PriceComparisonPage = lazy(() => import('./PriceComparisonPage'));
const PayablesPage = lazy(() => import('./PayablesPage'));

/** Manager, procurement officer and storekeeper: the storekeeper reads purchase orders and receives against them. */
const RECEIVERS = [...CAN.receiveGoods];
/** Manager and procurement officer: everyone who buys. */
const BUYERS = [...CAN.purchase];
/** Manager and procurement officer: everyone who pays suppliers. */
const PAYERS = [...CAN.paySuppliers];

export const routes: WorkspaceRoute[] = [
  { path: 'purchase-orders', element: <PurchaseOrdersPage />, roles: RECEIVERS },
  { path: 'purchase-orders/:id', element: <PurchaseOrderPage />, roles: RECEIVERS },
  { path: 'grn', element: <GrnPage />, roles: RECEIVERS },
  { path: 'suppliers', element: <SuppliersPage />, roles: BUYERS },
  { path: 'price-comparison', element: <PriceComparisonPage />, roles: BUYERS },
  { path: 'payables', element: <PayablesPage />, roles: PAYERS },
];

/** Sidebar badge of "Purchase orders": orders awaiting approval, shown to whoever can approve them (the manager, the owner). */
export function usePurchaseOrdersBadge(): number {
  const canApprove = useHasRole(CAN.approvePurchase);
  const awaiting = useConstruction((state) => state.purchaseOrders.reduce((count, order) => count + (order.status === 'pending_approval' ? 1 : 0), 0));
  return canApprove ? awaiting : 0;
}
