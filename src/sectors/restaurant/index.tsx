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
import '@/sectors/restaurant/data';
import { routes as inventoryRoutes } from './pages/inventory/routes';
import { routes as kdsRoutes } from './pages/kds/routes';
import { routes as manageRoutes } from './pages/manage/routes';
import { routes as posRoutes } from './pages/pos/routes';
import { routes as shiftRoutes } from './pages/shift/routes';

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

const MGR: Role = 'restaurant_manager';
const CASH: Role = 'cashier';
const WAIT: Role = 'waiter';
const CHEF: Role = 'chef';
const BAR: Role = 'barista';

const nav: WorkspaceNavItem[] = [
  { to: 'pos', label: m.pos, icon: MonitorSmartphone, section: m.service, roles: [MGR, CASH, WAIT] },
  { to: 'kds', label: m.kds, icon: ChefHat, section: m.service, roles: [MGR, CHEF, BAR, CASH] },
  { to: 'orders', label: m.orders, icon: ReceiptText, section: m.service, roles: [MGR, CASH] },
  { to: 'shift', label: m.shift, icon: Vault, section: m.service, roles: [MGR, CASH] },
  { to: 'recipes', label: m.recipes, icon: CookingPot, section: m.kitchen, roles: [MGR, CHEF] },
  { to: 'inventory', label: m.inventory, icon: Package, section: m.kitchen, roles: [MGR, CHEF, BAR] },
  { to: 'wastage', label: m.wastage, icon: Trash2, section: m.kitchen, roles: [MGR, CHEF, BAR] },
  { to: 'restock', label: m.restock, icon: FileInput, section: m.kitchen, roles: [MGR, CHEF] },
  { to: '', label: m.dashboard, icon: LayoutDashboard, section: m.management, roles: [MGR] },
  { to: 'analytics', label: m.analytics, icon: ChartColumn, section: m.management, roles: [MGR] },
  { to: 'menu', label: m.menu, icon: BookOpenText, section: m.management, roles: [MGR] },
  { to: 'compliance', label: m.compliance, icon: ShieldCheck, section: m.management, roles: [MGR] },
  { to: 'branches', label: m.branches, icon: MapPinned, section: m.management, roles: [MGR] },
];

const routes: WorkspaceRoute[] = [...posRoutes, ...kdsRoutes, ...shiftRoutes, ...inventoryRoutes, ...manageRoutes];

export default function RestaurantApp() {
  return (
    <WorkspaceShell
      workspace="restaurant"
      nav={nav}
      routes={routes}
      homeByRole={{ cashier: 'pos', waiter: 'pos', chef: 'kds', barista: 'kds' }}
    />
  );
}
