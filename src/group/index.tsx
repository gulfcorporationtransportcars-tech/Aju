/**
 * Group Executive Portal (super-admin only) — module entry.
 * Importing the three sector data barrels makes sure every sector's ledger
 * seed and ledger categories are loaded before consolidated figures render.
 */
import { BookOpen, ChartColumn, History, Landmark, Percent, Settings, UsersRound } from 'lucide-react';
import '@/sectors/construction/data';
import '@/sectors/logistics/data';
import '@/sectors/restaurant/data';
import { defineMessages } from '@/core/i18n';
import { WorkspaceShell, type WorkspaceNavItem, type WorkspaceRoute } from '@/core/layout';
import { routes as adminRoutes, useAuditBadge } from './pages/admin/routes';
import { routes as financeRoutes } from './pages/finance/routes';

const m = defineMessages({
  finance: { en: 'Finance', ar: 'المالية' },
  administration: { en: 'Administration', ar: 'الإدارة' },
  overview: { en: 'Executive overview', ar: 'النظرة التنفيذية' },
  pnl: { en: 'Profit & loss', ar: 'الأرباح والخسائر' },
  vat: { en: 'VAT summary', ar: 'ملخص ضريبة القيمة المضافة' },
  ledger: { en: 'Group ledger', ar: 'دفتر المجموعة' },
  users: { en: 'Users', ar: 'المستخدمون' },
  audit: { en: 'Audit log', ar: 'سجل التدقيق' },
  settings: { en: 'Settings', ar: 'الإعدادات' },
});

const nav: WorkspaceNavItem[] = [
  { to: '', label: m.overview, icon: Landmark, section: m.finance },
  { to: 'pnl', label: m.pnl, icon: ChartColumn, section: m.finance },
  { to: 'vat', label: m.vat, icon: Percent, section: m.finance },
  { to: 'ledger', label: m.ledger, icon: BookOpen, section: m.finance },
  { to: 'users', label: m.users, icon: UsersRound, section: m.administration },
  // Badge: failed sign-in attempts in the last 24 hours.
  { to: 'audit', label: m.audit, icon: History, section: m.administration, badge: useAuditBadge },
  { to: 'settings', label: m.settings, icon: Settings, section: m.administration },
];

/**
 * Every page sits in a positioned box. Visually hidden texts (table captions, chart descriptions) are
 * absolutely positioned; without a positioned ancestor inside the page area they belong to the document
 * instead, make it taller than the window, and a wheel turn over the top bar then slides the whole
 * workspace up. Inside this box they scroll with the page like everything else.
 */
const routes: WorkspaceRoute[] = [...financeRoutes, ...adminRoutes].map((route) => ({
  ...route,
  element: <div className="relative">{route.element}</div>,
}));

export default function GroupApp() {
  return <WorkspaceShell workspace="group" nav={nav} routes={routes} />;
}
