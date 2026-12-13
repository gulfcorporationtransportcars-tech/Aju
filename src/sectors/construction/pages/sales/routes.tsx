/**
 * Route manifest of the sales module (S42 trading): counter sale, the sales documents hub, the quotation
 * builder (`sales/quotations/new`, also `?edit=<id>` to revise and `?from=<id>` to copy), quotation, sales
 * order, delivery challan and tax invoice pages, customers & credit accounts, receivables aging.
 */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';
import { CAN } from '@/sectors/construction/data';

const CounterPage = lazy(() => import('./CounterPage'));
const SalesHubPage = lazy(() => import('./SalesHubPage'));
const QuotationFormPage = lazy(() => import('./QuotationFormPage'));
const QuotationDetailPage = lazy(() => import('./QuotationDetailPage'));
const SalesOrderPage = lazy(() => import('./SalesOrderPage'));
const ChallanPage = lazy(() => import('./ChallanPage'));
const InvoicePage = lazy(() => import('./InvoicePage'));
const CustomersPage = lazy(() => import('./CustomersPage'));
const ReceivablesPage = lazy(() => import('./ReceivablesPage'));

/** Manager and sales officer — everyone who sells. */
const SELLERS = [...CAN.sell];
/** Sellers plus the storekeeper, who dispatches orders and issues delivery challans. */
const DISPATCHERS = [...CAN.dispatch];

export const routes: WorkspaceRoute[] = [
  { path: 'counter', element: <CounterPage />, roles: SELLERS },
  { path: 'sales', element: <SalesHubPage />, roles: DISPATCHERS },
  { path: 'sales/quotations/new', element: <QuotationFormPage />, roles: SELLERS },
  { path: 'sales/quotations/:id', element: <QuotationDetailPage />, roles: SELLERS },
  { path: 'sales/orders/:id', element: <SalesOrderPage />, roles: DISPATCHERS },
  { path: 'sales/challans/:id', element: <ChallanPage />, roles: DISPATCHERS },
  { path: 'sales/invoices/:id', element: <InvoicePage />, roles: SELLERS },
  { path: 'customers', element: <CustomersPage />, roles: SELLERS },
  { path: 'receivables', element: <ReceivablesPage />, roles: SELLERS },
];
