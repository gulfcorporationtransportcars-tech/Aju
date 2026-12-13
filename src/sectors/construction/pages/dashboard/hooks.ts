/** Shared hooks of the dashboard & catalog module: what the signed-in role may do, see and open. */
import { useCallback, useMemo } from 'react';
import { hasRole, isManager, useAuth, useCurrentUser, type Role } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { CAN } from '@/sectors/construction/data';

const MGR: Role = 'construction_manager';
const PROC: Role = 'procurement_officer';
const STORE: Role = 'storekeeper';
const SITE: Role = 'site_engineer';
const QS: Role = 'quantity_surveyor';

/**
 * Average cost, stock value at cost and supplier prices are shown to the people who buy, receive and
 * answer for the stock: the manager, the storekeeper and the procurement officer (the owner passes every check).
 */
export const COST_VIEWERS: readonly Role[] = [MGR, STORE, PROC];

/**
 * Who can open each neighbouring screen — the route roles of the sector route map, written with the data
 * layer's `CAN` lists wherever a route follows one. A link or a figure that leads to a screen is only offered
 * to a role that screen will let in.
 */
export const OPENS = {
  counter: CAN.sell,
  sales: CAN.dispatch,
  invoice: CAN.sell,
  challan: CAN.dispatch,
  receivables: CAN.sell,
  purchaseOrders: CAN.receiveGoods,
  grn: CAN.receiveGoods,
  priceComparison: CAN.purchase,
  payables: CAN.paySuppliers,
  projects: [MGR, SITE, QS],
  requisitions: [MGR, SITE, STORE, QS],
  ipcs: CAN.billing,
} as const satisfies Record<string, readonly Role[]>;

export type Screen = keyof typeof OPENS;

export interface ModulePermissions {
  role: Role | null;
  /** Add and edit SKUs (manager, storekeeper). */
  canManageCatalog: boolean;
  /** Post stock adjustments (manager, storekeeper). */
  canAdjustStock: boolean;
  /** See average cost, stock value and supplier prices (manager, storekeeper, procurement officer). */
  canSeeCost: boolean;
  /** See receivables, payables and the division's margin (manager, owner). */
  canSeeFinance: boolean;
  /** Raise purchase orders (manager, procurement officer). */
  canPurchase: boolean;
  /** Approve purchase orders and requisitions (manager). */
  canApprove: boolean;
  /** Issue requisitioned materials from the warehouse (manager, storekeeper). */
  canIssue: boolean;
  /** Raise site requisitions (manager, site engineer). */
  canRequisition: boolean;
  /** Receive goods against purchase orders (manager, storekeeper, procurement officer). */
  canReceive: boolean;
  /** May the role open that neighbouring screen? */
  opens: (screen: Screen) => boolean;
}

export function usePermissions(): ModulePermissions {
  const user = useCurrentUser();
  return useMemo(
    () => ({
      role: user?.role ?? null,
      canManageCatalog: hasRole(user, CAN.manageCatalog),
      canAdjustStock: hasRole(user, CAN.adjustStock),
      canSeeCost: hasRole(user, COST_VIEWERS),
      canSeeFinance: isManager(user),
      canPurchase: hasRole(user, CAN.purchase),
      canApprove: hasRole(user, CAN.approvePurchase),
      canIssue: hasRole(user, CAN.issueRequisition),
      canRequisition: hasRole(user, CAN.requisition),
      canReceive: hasRole(user, CAN.receiveGoods),
      opens: (screen: Screen) => hasRole(user, OPENS[screen]),
    }),
    [user],
  );
}

/** Resolve the employee id stored on a document or a stock movement to that person's name in the current language. */
export function useUserName(): (employeeId: string | null | undefined) => string {
  const { L } = useI18n();
  const users = useAuth((state) => state.users);
  return useCallback(
    (employeeId) => {
      if (!employeeId) return '—';
      const user = users.find((candidate) => candidate.employeeId === employeeId || candidate.id === employeeId);
      return user ? L(user) : employeeId;
    },
    [users, L],
  );
}
