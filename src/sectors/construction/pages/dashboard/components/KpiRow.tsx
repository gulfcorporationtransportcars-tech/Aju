/**
 * The dashboard's figures. A tile is shown to a role that can open the screen behind its number, and the whole
 * tile opens that screen; receivables and payables are for the manager and the owner only.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, ClipboardList, HardHat, ReceiptText, ShoppingCart, Store, TriangleAlert, Wallet, Warehouse } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, cn, Money, ProgressBar, StatTile } from '@/core/ui';
import { invoiceKindLabels, type DivisionDashboard, type SalesSoFar } from '@/sectors/construction/data';
import type { ModulePermissions } from '../hooks';
import { inlineMoney, type Audience, type LpoBacklog } from '../lib';
import { m } from '../messages';
import { TEXT_LINK } from './bits';

/** Columns on a wide screen for the number of tiles a role gets (two columns on a phone, the odd tile spanning both). */
const GRID: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 @2xl:grid-cols-3',
  4: 'grid-cols-2 @3xl:grid-cols-4',
  5: 'grid-cols-2 @4xl:grid-cols-5',
  6: 'grid-cols-2 @3xl:grid-cols-3',
  7: 'grid-cols-2 @3xl:grid-cols-4',
  8: 'grid-cols-2 @3xl:grid-cols-4',
};
/** The last tile of an odd count spans the phone's two columns until the wide layout takes over. */
const ODD_LAST: Record<number, string> = {
  3: 'col-span-2 @2xl:col-span-1',
  5: 'col-span-2 @4xl:col-span-1',
  7: 'col-span-2 @3xl:col-span-1',
};

export interface KpiRowProps {
  dashboard: DivisionDashboard;
  lpos: LpoBacklog;
  /** Active SKUs in the catalog. */
  catalogSize: number;
  /** SKUs below minimum with nothing on order yet. */
  lowNotOnOrder: number;
  permissions: ModulePermissions;
  audience: Audience;
  /** Today's sales compared with the same hours of the previous 14 days (`salesSoFarToday`). */
  salesSoFar: SalesSoFar;
}

/**
 * Every role sees the five figures the division is run on — active projects, stock value, today's sales, pending
 * LPOs and purchase orders — in the order of its half of the business; a tile links only to a screen the role can
 * open. Receivables and payables are the manager's and the owner's.
 */
export function KpiRow({ dashboard, lpos, catalogSize, lowNotOnOrder, permissions, audience, salesSoFar }: KpiRowProps) {
  const { tr, pct, money, num } = useI18n();
  const { path } = useWorkspace();
  const { opens, canSeeCost, canSeeFinance, canApprove, canIssue, canPurchase } = permissions;
  const { stock, purchaseOrders, requisitions } = dashboard;
  const sales = salesSoFar;
  const projectCount = dashboard.activeProjects.length;
  const storekeeper = canIssue && !canApprove;

  const tiles: ReactNode[] = [];
  const projectsTile = (
      <StatTile
        key="projects"
        label={tr(m.kpiProjects)}
        value={projectCount}
        icon={HardHat}
        {...(opens('projects') ? { to: path('projects?status=active') } : {})}
        hint={projectCount > 0 ? tr(m.kpiProjectsHint, { pct: ltr(pct(dashboard.averageProgressPct, 1)) }) : tr(m.kpiProjectsNone)}
        footer={projectCount > 0 ? <ProgressBar value={dashboard.averageProgressPct} size="sm" label={tr(m.kpiProjectsWeighted)} /> : undefined}
      />
  );
  // The contracting half leads with its projects.
  if (audience !== 'trading') tiles.push(projectsTile);

  tiles.push(
    <StatTile
      key="stock"
      label={tr(m.kpiStockValue)}
      value={<Money value={stock.total} />}
      icon={Warehouse}
      to={path('catalog')}
      hint={canSeeCost ? tr(m.kpiStockHint, { n: num(stock.skuCount) }) : tr(m.kpiStockOf, { n: num(catalogSize) })}
      footer={
        stock.lowStockCount > 0 ? (
          <Link to={path('catalog?low=1')} className="inline-flex rounded-md" data-testid="kpi-low-stock">
            <Badge tone="warn">{tr(m.kpiLowStock, { n: num(stock.lowStockCount) })}</Badge>
          </Link>
        ) : (
          <Badge tone="good">{tr(m.kpiNoLowStock)}</Badge>
        )
      }
    />,
  );

  // The procurement officer replenishes: how many short SKUs still have nothing on order is their figure.
  if (audience === 'trading' && canPurchase && !opens('sales')) {
    tiles.push(
      <StatTile
        key="low"
        label={tr(m.tileBelowMin)}
        value={stock.lowStockCount}
        icon={TriangleAlert}
        tone={stock.lowStockCount > 0 ? 'warn' : 'good'}
        to={path('catalog?low=1')}
        hint={stock.lowStockCount > 0 ? tr(m.kpiLowNotOnOrder, { n: num(lowNotOnOrder) }) : tr(m.kpiNoLowStock)}
      />,
    );
  }

  {
    tiles.push(
      <StatTile
        key="sales"
        label={tr(m.kpiSalesSoFar)}
        value={<Money value={sales.total} />}
        icon={Store}
        {...(opens('sales') ? { to: path(opens('invoice') ? 'sales?tab=invoices' : 'sales') } : {})}
        // Like for like: the same hours of the previous 14 days, so a morning is not measured against whole days.
        delta={sales.averageSoFar14 > 0 ? { pct: sales.deltaSoFarPct, label: tr(m.kpiSalesDeltaSoFar) } : undefined}
        hint={tr(m.kpiSalesAsOf, { time: ltr(sales.asOf) })}
        footer={
          <dl className="flex flex-col gap-1">
            {(
              [
                ['counter', sales.counter, sales.counterCount],
                ['order', sales.wholesale, sales.wholesaleCount],
              ] as const
            ).map(([kind, amount, count]) => (
              <div key={kind} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <dt>
                  {tr(invoiceKindLabels[kind])} <span className="num text-ink-3">({num(count)})</span>
                </dt>
                <dd className="text-ink">
                  <Money value={amount} plain />
                </dd>
              </div>
            ))}
          </dl>
        }
      />,
    );

    tiles.push(
      <StatTile
        key="lpos"
        label={tr(m.kpiLpos)}
        value={lpos.toDeliver}
        icon={ReceiptText}
        {...(opens('sales') ? { to: path('sales?tab=orders') } : {})}
        hint={lpos.toDeliver > 0 ? tr(m.kpiLposValue, { amount: inlineMoney(money(lpos.toDeliverValue)) }) : tr(m.kpiLposNone)}
        footer={
          lpos.toInvoice > 0 ? (
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>{tr(m.kpiLposToInvoice, { n: num(lpos.toInvoice) })}</span>
              <span className="text-ink">
                <Money value={lpos.toInvoiceValue} plain />
              </span>
            </span>
          ) : (
            tr(m.kpiLposAllInvoiced)
          )
        }
      />,
    );
  }

  {
    const pending = purchaseOrders.awaitingApproval + purchaseOrders.awaitingReceipt;
    const linked = opens('purchaseOrders');
    tiles.push(
      <StatTile
        key="pos"
        label={tr(m.kpiPurchaseOrders)}
        value={pending}
        icon={ShoppingCart}
        tone={canApprove && purchaseOrders.awaitingApproval > 0 ? 'warn' : undefined}
        {...(linked ? { to: path('purchase-orders') } : {})}
        hint={
          pending > 0 ? (
            <>
              {tr(m.kpiPoOutstanding)} <Money value={purchaseOrders.outstandingValue} className="text-ink" />
            </>
          ) : (
            tr(m.kpiPoNone)
          )
        }
        footer={
          linked ? (
            <span className="flex flex-col items-start gap-1">
              <Link to={path('purchase-orders?status=pending_approval')} className={cn(TEXT_LINK, 'font-normal')} data-testid="kpi-po-approval">
                {tr(m.kpiPoApproval, { n: num(purchaseOrders.awaitingApproval) })}
              </Link>
              <Link to={path('purchase-orders?status=to_receive')} className={cn(TEXT_LINK, 'font-normal')} data-testid="kpi-po-receipt">
                {tr(m.kpiPoReceipt, { n: num(purchaseOrders.awaitingReceipt) })}
              </Link>
            </span>
          ) : (
            <span className="flex flex-col items-start gap-1">
              <span>{tr(m.kpiPoApproval, { n: num(purchaseOrders.awaitingApproval) })}</span>
              <span>{tr(m.kpiPoReceipt, { n: num(purchaseOrders.awaitingReceipt) })}</span>
            </span>
          )
        }
      />,
    );
  }

  if (opens('requisitions')) {
    const mine = storekeeper ? requisitions.awaitingIssue : requisitions.awaitingApproval;
    const actsOnIt = storekeeper || canApprove;
    tiles.push(
      <StatTile
        key="requisitions"
        label={tr(storekeeper ? m.kpiReqIssue : m.kpiReqApproval)}
        value={mine}
        icon={ClipboardList}
        tone={actsOnIt && mine > 0 ? 'warn' : undefined}
        to={path(storekeeper ? 'requisitions?tab=issue' : 'requisitions?tab=approval')}
        hint={mine === 0 ? tr(m.kpiReqNone) : tr(storekeeper ? m.kpiReqHintStore : canApprove ? m.kpiReqHintManager : m.kpiReqHintSite)}
        footer={
          <Link to={path(storekeeper ? 'requisitions?tab=approval' : 'requisitions?tab=issue')} className={cn(TEXT_LINK, 'font-normal')}>
            {storekeeper
              ? tr(m.kpiReqApprovalCount, { n: num(requisitions.awaitingApproval) })
              : tr(m.kpiReqIssueCount, { n: num(requisitions.awaitingIssue) })}
          </Link>
        }
      />,
    );
  }

  // The trading half sees the projects after its own figures.
  if (audience === 'trading') tiles.push(projectsTile);

  if (canSeeFinance) {
    tiles.push(
      <StatTile
        key="receivables"
        label={tr(m.kpiReceivables)}
        value={<Money value={dashboard.receivables.total} />}
        icon={Wallet}
        to={path('receivables')}
        hint={
          dashboard.receivables.overdue > 0 ? (
            <span className="text-bad">{tr(m.kpiOverdue, { amount: inlineMoney(money(dashboard.receivables.overdue)) })}</span>
          ) : (
            tr(m.kpiNothingOverdue)
          )
        }
        footer={
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <Link to={path('ipcs?status=unpaid')} className={cn(TEXT_LINK, 'font-normal')} data-testid="kpi-certificates">
              {tr(m.kpiCertificatesUnpaid)}
            </Link>
            <span className="text-ink">
              <Money value={dashboard.certificatesOutstanding} plain />
            </span>
          </span>
        }
      />,
      <StatTile
        key="payables"
        label={tr(m.kpiPayables)}
        value={<Money value={dashboard.payables.total} />}
        icon={Banknote}
        to={path('payables')}
        hint={
          dashboard.payables.overdue > 0 ? (
            <span className="text-bad">{tr(m.kpiOverdue, { amount: inlineMoney(money(dashboard.payables.overdue)) })}</span>
          ) : (
            tr(m.kpiNothingOverdue)
          )
        }
        footer={tr(m.kpiPayablesNote)}
      />,
    );
  }

  const count = tiles.length;
  return (
    <section aria-label={tr(m.kpiRow)} className="@container" data-testid="kpi-row">
      <div className={cn('grid gap-3', GRID[count] ?? GRID[8])}>
        {tiles.map((tile, index) => (
          <div key={index} className={cn('flex min-w-0 flex-col *:flex-1', index === count - 1 ? ODD_LAST[count] : undefined)}>
            {tile}
          </div>
        ))}
      </div>
    </section>
  );
}
