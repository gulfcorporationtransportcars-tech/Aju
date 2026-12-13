/**
 * Division dashboard of Building Materials & Construction: the figures of both halves of the division —
 * the trading warehouse (stock, sales, customer LPOs, purchase orders) and the contracting sites (projects,
 * budget against actual, requisitions) — arranged for the role that is looking. Every role sees the five things
 * the division is run on (projects and % complete, stock value, daily sales, pending LPOs, budget alerts); sales,
 * stores and procurement get the trading half first, site engineers and quantity surveyors their projects first,
 * and only the manager and the owner see receivables, payables and the month's margin. Links lead only to the
 * screens a role can open.
 */
import { useMemo } from 'react';
import { ClipboardPlus, FileStack, Milestone, PackageCheck, ScanBarcode, ShoppingCart, Store } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n, type Msg } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useLedgerEntries } from '@/core/ledger';
import { useDocumentTitle, useNow } from '@/core/lib/hooks';
import { LinkButton, PageHeader } from '@/core/ui';
import {
  budgetAlerts,
  dailySales,
  divisionDashboard,
  divisionPnl,
  lowStockSkus,
  pendingCustomerLpos,
  salesSoFarToday,
  useConstruction,
  vocab,
} from '@/sectors/construction/data';
import { BudgetAlerts } from './components/BudgetAlerts';
import { KpiRow } from './components/KpiRow';
import { LowStockAlerts } from './components/LowStockAlerts';
import { PnlSnapshot } from './components/PnlSnapshot';
import { ProjectsStrip } from './components/ProjectsStrip';
import { SalesChart } from './components/SalesChart';
import { StockByCategory } from './components/StockByCategory';
import { usePermissions, type ModulePermissions } from './hooks';
import { audienceOf, lpoBacklog, type Audience } from './lib';
import { m } from './messages';

const SUBTITLE: Record<Audience, Msg> = {
  manager: m.subtitleManager,
  trading: m.subtitleTrading,
  contracting: m.subtitleContracting,
};

/** The one thing each role most often starts from the dashboard. */
function primaryAction(permissions: ModulePermissions): { to: string; label: Msg; icon: LucideIcon } | null {
  if (permissions.opens('counter')) return { to: 'counter', label: vocab.counterSale, icon: Store };
  if (permissions.role === 'site_engineer') return { to: 'requisitions?new=1', label: m.newRequisition, icon: ClipboardPlus };
  if (permissions.role === 'quantity_surveyor') return { to: 'ipcs', label: vocab.ipcs, icon: Milestone };
  if (permissions.canPurchase) return { to: 'purchase-orders?new=1', label: m.newPurchaseOrder, icon: ShoppingCart };
  if (permissions.canReceive) return { to: 'grn?receive=1', label: m.receiveGoods, icon: PackageCheck };
  return null;
}

export default function DashboardPage() {
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const permissions = usePermissions();
  const { opens, canSeeFinance } = permissions;
  const audience = audienceOf(permissions.role);
  const data = useConstruction();
  const entries = useLedgerEntries();
  const today = todayISO();
  useDocumentTitle(tr(m.dashboardTitle));

  const dashboard = useMemo(() => divisionDashboard(data, today), [data, today]);
  const lpos = useMemo(() => lpoBacklog(pendingCustomerLpos(data)), [data]);
  const lowStock = useMemo(() => lowStockSkus(data), [data]);
  const alerts = useMemo(() => budgetAlerts(data), [data]);
  const sales = useMemo(() => dailySales(data, 14, today), [data, today]);
  // Re-read once a minute, so "so far today" keeps comparing like with like as the day goes on.
  const minute = Math.floor(useNow(60_000) / 60_000);
  const salesSoFar = useMemo(() => salesSoFarToday(data, new Date(minute * 60_000).toISOString()), [data, minute]);
  const pnl = useMemo(() => (canSeeFinance ? divisionPnl(entries, {}, today) : null), [entries, today, canSeeFinance]);
  const catalogSize = useMemo(() => data.skus.filter((sku) => sku.active).length, [data.skus]);
  const lowNotOnOrder = useMemo(() => lowStock.filter((row) => row.onOrderQty <= 0 && row.awaitingApprovalQty <= 0).length, [lowStock]);

  const action = primaryAction(permissions);
  const linkProjects = opens('projects');

  const projects = <ProjectsStrip projects={dashboard.activeProjects} alerts={alerts} linked={linkProjects} />;
  const budget = <BudgetAlerts alerts={alerts} linked={linkProjects} className={pnl ? 'xl:col-span-7' : 'xl:col-span-12'} />;
  const trading = (
    <div className="grid gap-4 xl:grid-cols-12">
      <SalesChart days={sales} className="xl:col-span-7" />
      <StockByCategory valuation={dashboard.stock} className="xl:col-span-5" />
    </div>
  );
  const lowStockPanel = <LowStockAlerts rows={lowStock} permissions={permissions} />;

  return (
    <>
      <PageHeader
        title={tr(m.dashboardTitle)}
        subtitle={tr(SUBTITLE[audience])}
        actions={
          <>
            {opens('sales') && !opens('counter') ? (
              <LinkButton to={path('sales')} icon={FileStack}>
                {tr(vocab.deliveryChallans)}
              </LinkButton>
            ) : null}
            <LinkButton to={path('catalog')} icon={ScanBarcode}>
              {tr(vocab.catalog)}
            </LinkButton>
            {action ? (
              <LinkButton to={path(action.to)} variant="primary" icon={action.icon} testId="dashboard-primary-action">
                {tr(action.label)}
              </LinkButton>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4" data-testid="division-dashboard" data-audience={audience}>
        <KpiRow
          dashboard={dashboard}
          lpos={lpos}
          catalogSize={catalogSize}
          lowNotOnOrder={lowNotOnOrder}
          permissions={permissions}
          audience={audience}
          salesSoFar={salesSoFar}
        />

        {audience === 'trading' ? (
          <>
            {trading}
            {lowStockPanel}
            {projects}
            {budget}
          </>
        ) : audience === 'contracting' ? (
          <>
            {projects}
            {budget}
            {trading}
            {lowStockPanel}
          </>
        ) : (
          <>
            {projects}
            {trading}
            <div className="grid items-start gap-4 xl:grid-cols-12">
              {budget}
              {pnl ? <PnlSnapshot pnl={pnl} className="xl:col-span-5" /> : null}
            </div>
            {lowStockPanel}
          </>
        )}
      </div>
    </>
  );
}
