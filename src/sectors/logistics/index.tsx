/**
 * Logistics Services (S13) — sector module entry.
 * Defines the sidebar navigation and composes the routes of every module.
 */
import {
  Building2,
  Calculator,
  FileSignature,
  Fuel,
  LayoutDashboard,
  Receipt,
  Route,
  ScrollText,
  ShieldAlert,
  Truck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { Role } from '@/core/auth';
import { defineMessages } from '@/core/i18n';
import { WorkspaceShell, type WorkspaceNavItem, type WorkspaceRoute } from '@/core/layout';
// Importing the data layer seeds the store, the ledger and the audit trail on a device's first run.
import { LOGISTICS_ROLES } from '@/sectors/logistics/data';
import { routes as billingRoutes } from './pages/billing/routes';
import { routes as dashboardRoutes, useComplianceBadge } from './pages/dashboard/routes';
import { routes as fleetRoutes } from './pages/fleet/routes';
import { routes as tripsRoutes } from './pages/trips/routes';
import { COST_ROLES, FINANCE_ROLES } from './shared/format';

const m = defineMessages({
  operations: { en: 'Operations', ar: 'العمليات' },
  fleetSection: { en: 'Fleet', ar: 'الأسطول' },
  finance: { en: 'Finance', ar: 'المالية' },
  dashboard: { en: 'Dashboard', ar: 'لوحة التحكم' },
  trips: { en: 'Trips & dispatch', ar: 'الرحلات والتوزيع' },
  waybills: { en: 'Waybills', ar: 'بوالص الشحن' },
  vehicles: { en: 'Vehicles & trailers', ar: 'المركبات والمقطورات' },
  drivers: { en: 'Drivers', ar: 'السائقون' },
  compliance: { en: 'Compliance alerts', ar: 'تنبيهات الوثائق' },
  fuel: { en: 'Fuel logs', ar: 'سجل الوقود' },
  workshop: { en: 'Workshop', ar: 'الورشة والصيانة' },
  invoices: { en: 'Freight invoices', ar: 'فواتير الشحن' },
  contracts: { en: 'Contracts', ar: 'العقود الشهرية' },
  profitability: { en: 'Trip profitability', ar: 'ربحية الرحلات' },
  receivables: { en: 'Receivables', ar: 'الذمم المدينة' },
  clients: { en: 'Clients', ar: 'العملاء' },
});

const FINANCE = FINANCE_ROLES;
const COSTS = COST_ROLES;
const CLIENTS = LOGISTICS_ROLES.clients;

/**
 * The dashboard is listed at `dashboard`, not at the workspace root: the root
 * sends each role to its own landing page (`homeByRole`), so a link to it
 * would never show the dashboard to a dispatcher, a fleet supervisor or an
 * accountant.
 */
const nav: WorkspaceNavItem[] = [
  { to: 'dashboard', label: m.dashboard, icon: LayoutDashboard, section: m.operations },
  { to: 'trips', label: m.trips, icon: Route, section: m.operations },
  { to: 'waybills', label: m.waybills, icon: ScrollText, section: m.operations },
  { to: 'fleet', label: m.vehicles, icon: Truck, section: m.fleetSection },
  { to: 'drivers', label: m.drivers, icon: Users, section: m.fleetSection },
  { to: 'compliance', label: m.compliance, icon: ShieldAlert, section: m.fleetSection, badge: useComplianceBadge },
  { to: 'fuel', label: m.fuel, icon: Fuel, section: m.fleetSection, roles: COSTS },
  { to: 'workshop', label: m.workshop, icon: Wrench, section: m.fleetSection, roles: COSTS },
  { to: 'billing', label: m.invoices, icon: Receipt, section: m.finance, roles: FINANCE },
  { to: 'contracts', label: m.contracts, icon: FileSignature, section: m.finance, roles: FINANCE },
  { to: 'profitability', label: m.profitability, icon: Calculator, section: m.finance, roles: FINANCE },
  { to: 'receivables', label: m.receivables, icon: Wallet, section: m.finance, roles: FINANCE },
  { to: 'clients', label: m.clients, icon: Building2, section: m.finance, roles: CLIENTS },
];

/** Where the workspace root opens for each role: the manager and the owner on the dashboard, the others on their own desk. */
const HOME_BY_ROLE: Partial<Record<Role, string>> = {
  logistics_manager: 'dashboard',
  super_admin: 'dashboard',
  dispatcher: 'trips',
  fleet_supervisor: 'fleet',
  logistics_accountant: 'billing',
};

const routes: WorkspaceRoute[] = [...dashboardRoutes, ...tripsRoutes, ...fleetRoutes, ...billingRoutes];

export default function LogisticsApp() {
  return (
    <WorkspaceShell workspace="logistics" nav={nav} routes={routes} homeByRole={HOME_BY_ROLE} />
  );
}
