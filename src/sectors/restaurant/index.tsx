/**
 * Restaurants & Cafés (S28) — sector module entry.
 * Defines the sidebar navigation and composes the routes of every module.
 */
import {
  BookOpenText,
  ChartColumn,
  ChefHat,
  CookingPot,
  FileInput,
  LayoutDashboard,
  MapPinned,
  MonitorSmartphone,
  Package,
  ReceiptText,
  ShieldCheck,
  Trash2,
  Vault,
} from 'lucide-react';
import type { Role } from '@/core/auth';
import { defineMessages } from '@/core/i18n';
import { WorkspaceShell, type WorkspaceNavItem, type WorkspaceRoute } from '@/core/layout';
// Importing the data layer seeds the store, the ledger and the audit trail on a device's first run.
import { restaurantDataUnavailable } from '@/sectors/restaurant/data';
import { routes as inventoryRoutes, useInventoryBadge } from './pages/inventory/routes';
import { routes as kdsRoutes, useKdsBadge } from './pages/kds/routes';
import { routes as manageRoutes, useComplianceBadge } from './pages/manage/routes';
import { routes as posRoutes } from './pages/pos/routes';
import { routes as shiftRoutes } from './pages/shift/routes';
import { DataUnavailable } from './shared';

const m = defineMessages({
  service: { en: 'Service', ar: 'الخدمة' },
  kitchen: { en: 'Kitchen', ar: 'المطبخ' },
  management: { en: 'Management', ar: 'الإدارة' },
  pos: { en: 'Point of sale', ar: 'نقطة البيع' },
  kds: { en: 'Kitchen display', ar: 'شاشة المطبخ' },
  orders: { en: 'Orders', ar: 'الطلبات' },
  shift: { en: 'Shift & cash drawer', ar: 'الوردية ودرج النقد' },
  recipes: { en: 'Recipes & costing', ar: 'الوصفات والتكلفة' },
  inventory: { en: 'Inventory', ar: 'مخزون المطبخ' },
  wastage: { en: 'Wastage', ar: 'الهدر والتالف' },
  restock: { en: 'Restock invoices', ar: 'فواتير التوريد' },
  dashboard: { en: 'Dashboard', ar: 'لوحة التحكم' },
  analytics: { en: 'Analytics', ar: 'التحليلات' },
  menu: { en: 'Menu', ar: 'قائمة الطعام' },
  compliance: { en: 'Compliance', ar: 'التراخيص والامتثال' },
  branches: { en: 'Branches', ar: 'الفروع' },
});

const moduleRoutes: WorkspaceRoute[] = [...posRoutes, ...kdsRoutes, ...shiftRoutes, ...inventoryRoutes, ...manageRoutes];

/**
 * When the café's saved data could not be read on this load, every screen (the till included, shown with the
 * shell's normal top bar) says so and offers a reload: nothing is sold against an empty store.
 */
const routes: WorkspaceRoute[] = restaurantDataUnavailable()
  ? moduleRoutes.map((route) => ({ ...route, element: <DataUnavailable />, fullscreen: false }))
  : moduleRoutes;

/** The roles of the route a navigation item leads to, so the sidebar never offers a page the guard refuses. */
function rolesOf(path: string): readonly Role[] | undefined {
  const route = routes.find((candidate) => candidate.path === path);
  if (!route) throw new Error(`[restaurant] no route for the navigation item "${path}"`);
  return route.roles;
}

type NavEntry = Omit<WorkspaceNavItem, 'roles'>;

const entries: NavEntry[] = [
  { to: 'pos', label: m.pos, icon: MonitorSmartphone, section: m.service },
  { to: 'kds', label: m.kds, icon: ChefHat, section: m.service, badge: useKdsBadge },
  { to: 'orders', label: m.orders, icon: ReceiptText, section: m.service },
  { to: 'shift', label: m.shift, icon: Vault, section: m.service },
  { to: 'recipes', label: m.recipes, icon: CookingPot, section: m.kitchen },
  { to: 'inventory', label: m.inventory, icon: Package, section: m.kitchen, badge: useInventoryBadge },
  { to: 'wastage', label: m.wastage, icon: Trash2, section: m.kitchen },
  { to: 'restock', label: m.restock, icon: FileInput, section: m.kitchen },
  { to: '', label: m.dashboard, icon: LayoutDashboard, section: m.management },
  { to: 'analytics', label: m.analytics, icon: ChartColumn, section: m.management },
  { to: 'menu', label: m.menu, icon: BookOpenText, section: m.management },
  { to: 'compliance', label: m.compliance, icon: ShieldCheck, section: m.management, badge: useComplianceBadge },
  { to: 'branches', label: m.branches, icon: MapPinned, section: m.management },
];

const nav: WorkspaceNavItem[] = entries.map((entry) => ({ ...entry, roles: rolesOf(entry.to) }));

/** Cashiers and waiters open on the till, the chef and the barista on the kitchen display; the manager (and the owner) on the dashboard. */
const HOME_BY_ROLE: Partial<Record<Role, string>> = { cashier: 'pos', waiter: 'pos', chef: 'kds', barista: 'kds' };

export default function RestaurantApp() {
  return (
    <WorkspaceShell
      workspace="restaurant"
      nav={nav}
      routes={routes}
      homeByRole={HOME_BY_ROLE}
    />
  );
}
