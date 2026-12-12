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
import '@/sectors/logistics/data';
import { routes as billingRoutes } from './pages/billing/routes';
import { routes as dashboardRoutes } from './pages/dashboard/routes';
import { routes as fleetRoutes } from './pages/fleet/routes';
import { routes as tripsRoutes } from './pages/trips/routes';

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

const FINANCE: Role[] = ['logistics_manager', 'logistics_accountant'];
const COSTS: Role[] = ['logistics_manager', 'fleet_supervisor', 'logistics_accountant'];

const nav: WorkspaceNavItem[] = [
  { to: '', label: m.dashboard, icon: LayoutDashboard, section: m.operations },
  { to: 'trips', label: m.trips, icon: Route, section: m.operations },
  { to: 'waybills', label: m.waybills, icon: ScrollText, section: m.operations },
  { to: 'fleet', label: m.vehicles, icon: Truck, section: m.fleetSection },
  { to: 'drivers', label: m.drivers, icon: Users, section: m.fleetSection },
  { to: 'compliance', label: m.compliance, icon: ShieldAlert, section: m.fleetSection },
  { to: 'fuel', label: m.fuel, icon: Fuel, section: m.fleetSection, roles: COSTS },
  { to: 'workshop', label: m.workshop, icon: Wrench, section: m.fleetSection, roles: COSTS },
  { to: 'billing', label: m.invoices, icon: Receipt, section: m.finance, roles: FINANCE },
  { to: 'contracts', label: m.contracts, icon: FileSignature, section: m.finance, roles: FINANCE },
  { to: 'profitability', label: m.profitability, icon: Calculator, section: m.finance, roles: FINANCE },
  { to: 'receivables', label: m.receivables, icon: Wallet, section: m.finance, roles: FINANCE },
  { to: 'clients', label: m.clients, icon: Building2, section: m.finance, roles: [...FINANCE, 'dispatcher'] },
];

const routes: WorkspaceRoute[] = [...dashboardRoutes, ...tripsRoutes, ...fleetRoutes, ...billingRoutes];

export default function LogisticsApp() {
  return (
    <WorkspaceShell
      workspace="logistics"
      nav={nav}
      routes={routes}
      homeByRole={{ dispatcher: 'trips', fleet_supervisor: 'fleet', logistics_accountant: 'billing' }}
    />
  );
}
