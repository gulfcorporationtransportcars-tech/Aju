/**
 * Building Materials & Construction (S42 & S63) — sector module entry.
 * Defines the sidebar navigation and composes the routes of every module.
 */
import {
  ArrowLeftRight,
  Boxes,
  CalendarDays,
  ClipboardList,
  Contact,
  FileStack,
  HardHat,
  Handshake,
  LayoutDashboard,
  Milestone,
  PackageCheck,
  ScanBarcode,
  Scale,
  ShoppingCart,
  Store,
  Tractor,
  Vault,
  Wallet,
  Banknote,
} from 'lucide-react';
import type { Role } from '@/core/auth';
import { defineMessages } from '@/core/i18n';
import { WorkspaceShell, type WorkspaceNavItem, type WorkspaceRoute } from '@/core/layout';
import '@/sectors/construction/data';
import { routes as billingRoutes } from './pages/billing/routes';
import { routes as dashboardRoutes } from './pages/dashboard/routes';
import { routes as procurementRoutes } from './pages/procurement/routes';
import { routes as projectsRoutes } from './pages/projects/routes';
import { routes as salesRoutes } from './pages/sales/routes';
import { routes as siteRoutes } from './pages/site/routes';

const m = defineMessages({
  overview: { en: 'Overview', ar: 'نظرة عامة' },
  trading: { en: 'Trading — S42', ar: 'تجارة مواد البناء — S42' },
  procurement: { en: 'Procurement', ar: 'المشتريات' },
  contracting: { en: 'Contracting — S63', ar: 'المقاولات — S63' },
  progressBilling: { en: 'Progress billing', ar: 'المستخلصات' },
  dashboard: { en: 'Dashboard', ar: 'لوحة التحكم' },
  counter: { en: 'Counter sale', ar: 'بيع المعرض' },
  sales: { en: 'Sales documents', ar: 'مستندات المبيعات' },
  customers: { en: 'Customers', ar: 'العملاء' },
  receivables: { en: 'Receivables', ar: 'الذمم المدينة' },
  catalog: { en: 'Catalog & stock', ar: 'الأصناف والمخزون' },
  purchaseOrders: { en: 'Purchase orders', ar: 'أوامر الشراء' },
  grn: { en: 'Goods received', ar: 'استلام البضاعة' },
  suppliers: { en: 'Suppliers', ar: 'المورّدون' },
  priceComparison: { en: 'Price comparison', ar: 'مقارنة الأسعار' },
  payables: { en: 'Payables', ar: 'الذمم الدائنة' },
  projects: { en: 'Projects & BOQ', ar: 'المشاريع وجداول الكميات' },
  requisitions: { en: 'Site requisitions', ar: 'طلبات مواد المواقع' },
  siteLogs: { en: 'Site logs', ar: 'يوميات الموقع' },
  equipment: { en: 'Equipment', ar: 'المعدات والآليات' },
  subcontracts: { en: 'Subcontracts', ar: 'مقاولو الباطن' },
  ipcs: { en: 'Payment certificates', ar: 'شهادات الدفع المرحلية' },
  variations: { en: 'Variations', ar: 'الأوامر التغييرية' },
  retention: { en: 'Retention ledger', ar: 'دفتر المحتجزات' },
});

const MGR: Role = 'construction_manager';
const SALES: Role = 'sales_officer';
const PROC: Role = 'procurement_officer';
const STORE: Role = 'storekeeper';
const SITE: Role = 'site_engineer';
const QS: Role = 'quantity_surveyor';

const nav: WorkspaceNavItem[] = [
  { to: '', label: m.dashboard, icon: LayoutDashboard, section: m.overview },
  { to: 'counter', label: m.counter, icon: Store, section: m.trading, roles: [MGR, SALES] },
  { to: 'sales', label: m.sales, icon: FileStack, section: m.trading, roles: [MGR, SALES, STORE] },
  { to: 'customers', label: m.customers, icon: Contact, section: m.trading, roles: [MGR, SALES] },
  { to: 'receivables', label: m.receivables, icon: Wallet, section: m.trading, roles: [MGR, SALES] },
  { to: 'catalog', label: m.catalog, icon: ScanBarcode, section: m.trading },
  { to: 'purchase-orders', label: m.purchaseOrders, icon: ShoppingCart, section: m.procurement, roles: [MGR, PROC, STORE] },
  { to: 'grn', label: m.grn, icon: PackageCheck, section: m.procurement, roles: [MGR, PROC, STORE] },
  { to: 'suppliers', label: m.suppliers, icon: Handshake, section: m.procurement, roles: [MGR, PROC] },
  { to: 'price-comparison', label: m.priceComparison, icon: Scale, section: m.procurement, roles: [MGR, PROC] },
  { to: 'payables', label: m.payables, icon: Banknote, section: m.procurement, roles: [MGR, PROC] },
  { to: 'projects', label: m.projects, icon: HardHat, section: m.contracting, roles: [MGR, SITE, QS] },
  { to: 'requisitions', label: m.requisitions, icon: ClipboardList, section: m.contracting, roles: [MGR, SITE, STORE, QS] },
  { to: 'site-logs', label: m.siteLogs, icon: CalendarDays, section: m.contracting, roles: [MGR, SITE, QS] },
  { to: 'equipment', label: m.equipment, icon: Tractor, section: m.contracting, roles: [MGR, SITE, QS] },
  { to: 'subcontracts', label: m.subcontracts, icon: Boxes, section: m.contracting, roles: [MGR, QS, SITE] },
  { to: 'ipcs', label: m.ipcs, icon: Milestone, section: m.progressBilling, roles: [MGR, QS] },
  { to: 'variations', label: m.variations, icon: ArrowLeftRight, section: m.progressBilling, roles: [MGR, QS] },
  { to: 'retention', label: m.retention, icon: Vault, section: m.progressBilling, roles: [MGR, QS] },
];

const routes: WorkspaceRoute[] = [
  ...dashboardRoutes,
  ...salesRoutes,
  ...procurementRoutes,
  ...projectsRoutes,
  ...siteRoutes,
  ...billingRoutes,
];

export default function ConstructionApp() {
  return (
    <WorkspaceShell
      workspace="construction"
      nav={nav}
      routes={routes}
      homeByRole={{
        sales_officer: 'sales',
        procurement_officer: 'purchase-orders',
        storekeeper: 'catalog',
        site_engineer: 'requisitions',
        quantity_surveyor: 'projects',
      }}
    />
  );
}
