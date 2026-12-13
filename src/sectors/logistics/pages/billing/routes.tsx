/**
 * Route manifest of the billing module: freight tax invoices, invoice detail,
 * monthly client contracts, trip profitability, receivables and clients.
 */
import { lazy } from 'react';
import type { WorkspaceRoute } from '@/core/layout';
import { LOGISTICS_ROLES } from '@/sectors/logistics/data';

const InvoicesPage = lazy(() => import('./InvoicesPage'));
const InvoiceDetailPage = lazy(() => import('./InvoiceDetailPage'));
const ContractsPage = lazy(() => import('./ContractsPage'));
const ProfitabilityPage = lazy(() => import('./ProfitabilityPage'));
const ReceivablesPage = lazy(() => import('./ReceivablesPage'));
const ClientsPage = lazy(() => import('./ClientsPage'));

export const routes: WorkspaceRoute[] = [
  // Finance screens are for the roles the store lets issue invoices and take payments: the logistics manager and the accountant.
  { path: 'billing', element: <InvoicesPage />, roles: LOGISTICS_ROLES.billing },
  { path: 'billing/:id', element: <InvoiceDetailPage />, roles: LOGISTICS_ROLES.billing },
  { path: 'contracts', element: <ContractsPage />, roles: LOGISTICS_ROLES.billing },
  { path: 'profitability', element: <ProfitabilityPage />, roles: LOGISTICS_ROLES.billing },
  { path: 'receivables', element: <ReceivablesPage />, roles: LOGISTICS_ROLES.billing },
  // The dispatcher books shipments for these clients and reads the master without credit terms or balances.
  { path: 'clients', element: <ClientsPage />, roles: LOGISTICS_ROLES.clients },
];
