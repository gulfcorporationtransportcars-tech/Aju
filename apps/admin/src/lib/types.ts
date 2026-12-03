/** Shapes returned by the LUXORA API (only the fields the admin screens use). */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Me {
  id: string;
  type: "STAFF" | "B2B_CUSTOMER" | "AD_CLIENT" | "RETAIL_CUSTOMER";
  email: string;
  fullName: string;
  title: string | null;
  locale: string | null;
  isSignatory: boolean;
  roleKey: string;
  permissions: string[];
}

export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface Approval {
  id: string;
  type: string;
  status: ApprovalStatus;
  entityType: string;
  entityId: string;
  title: string;
  details: Record<string, unknown> | null;
  amountAed: string | null;
  requestedById: string;
  assignedToId: string;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  requestedBy?: { id: string; fullName: string } | null;
  assignedTo?: { id: string; fullName: string } | null;
  decidedBy?: { id: string; fullName: string } | null;
}

export interface Delegation {
  id: string;
  fromUserId: string;
  toUserId: string;
  types: string[];
  startsAt: string;
  endsAt: string;
  reason: string | null;
  revokedAt: string | null;
  fromUser: { id: string; fullName: string };
  toUser: { id: string; fullName: string };
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface Breakdown {
  key: string;
  label: string;
  amountAed: string;
}

export interface ManagerDashboard {
  asOf: string;
  period: string;
  sales: { todayAed: string; invoicesToday: number; monthAed: string; lastMonthAed: string; changePct: string | null };
  profit: { grossProfitOnGoodsAed: string; netProfitAed: string; incomeAed: string; expensesAed: string };
  cash: { totalAed: string; accounts: { code: string; name: string; balanceAed: string }[] };
  receivables: { totalAed: string; overdueAed: string; overdueCount: number };
  payables: { totalAed: string };
  stock: { valueAed: string; lowStockCount: number; lowStock: { variantId: string; sku: string; onHand: number; reorderLevel: number }[]; expiringBatches: { batchId: string; batchNo: string; sku: string; daysLeft: number; onHand: number }[] };
  advertising: { liveCampaigns: number; liveInHouse: number; liveForClients: number; monthSpendAed: string; monthRevenueAed: string; roas: string | null; nearBudget: { id: string; code: string; name: string; usedPct: string }[] };
  approvals: { pendingCount: number; items: { id: string; type: string; title: string; amountAed: string | null; requestedBy: string | null; createdAt: string }[] };
  documents: { id: string; type: string; title: string; number: string | null; expiresOn: string; daysLeft: number; state: "EXPIRED" | "EXPIRING" | "DUE_SOON"; fileMissing: boolean; isCompanyDoc: boolean }[];
  charts: { byBrand: Breakdown[]; byCustomerType: Breakdown[]; byCountry: Breakdown[]; topCustomers: Breakdown[] };
  alerts: { level: "danger" | "warning" | "info"; kind: string; text: string; link: string; params: Record<string, string | number> }[];
  licensedActivities: { activity: string; activityAr: string; modules: string[] }[];
}
