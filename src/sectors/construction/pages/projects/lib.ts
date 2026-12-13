/**
 * Presentation helpers of the projects module (pure): status tones and icons, quantity formatting, BOQ grouping
 * by section, and where a job-cost row's source document lives. Figures come from the data layer's selectors —
 * nothing here re-derives money.
 */
import {
  Ban,
  CircleCheck,
  CirclePause,
  Flag,
  HardHat,
  Hourglass,
  Lock,
  PackageCheck,
  PackageMinus,
  PackageOpen,
  PencilRuler,
  CircleX,
  type LucideIcon,
} from 'lucide-react';
import { formatNumber } from '@/core/date';
import type { Baisa } from '@/core/types';
import type { Tone } from '@/core/ui';
import type {
  ConstructionData,
  BoqBudgetRow,
  BudgetAlertKind,
  CostType,
  ProjectCost,
  ProjectStatus,
  Requisition,
  RequisitionStatus,
} from '@/sectors/construction/data';

/* ------------------------------- statuses -------------------------------- */

export const PROJECT_STATUSES: readonly ProjectStatus[] = ['active', 'planning', 'on_hold', 'completed', 'closed'];

export const PROJECT_STATUS_TONE: Record<ProjectStatus, Tone> = {
  planning: 'info',
  active: 'good',
  on_hold: 'warn',
  completed: 'accent',
  closed: 'neutral',
};

export const PROJECT_STATUS_ICON: Record<ProjectStatus, LucideIcon> = {
  planning: PencilRuler,
  active: HardHat,
  on_hold: CirclePause,
  completed: Flag,
  closed: Lock,
};

export const REQUISITION_STATUSES: readonly RequisitionStatus[] = [
  'submitted',
  'approved',
  'partially_issued',
  'issued',
  'rejected',
  'cancelled',
];

export const REQUISITION_STATUS_TONE: Record<RequisitionStatus, Tone> = {
  submitted: 'warn',
  approved: 'info',
  partially_issued: 'accent',
  issued: 'good',
  rejected: 'bad',
  cancelled: 'neutral',
};

export const REQUISITION_STATUS_ICON: Record<RequisitionStatus, LucideIcon> = {
  submitted: Hourglass,
  approved: PackageOpen,
  partially_issued: PackageMinus,
  issued: PackageCheck,
  rejected: CircleX,
  cancelled: Ban,
};

export const ALERT_TONE: Record<BudgetAlertKind, Tone> = { over_budget: 'bad', ahead_of_progress: 'warn' };
export const WITHIN_BUDGET_ICON = CircleCheck;

/** A requisition the manager or the storekeeper still has to act on. */
export const isOpenRequisition = (requisition: Pick<Requisition, 'status'>): boolean =>
  requisition.status === 'submitted' || requisition.status === 'approved' || requisition.status === 'partially_issued';

export const awaitsIssue = (requisition: Pick<Requisition, 'status'>): boolean =>
  requisition.status === 'approved' || requisition.status === 'partially_issued';

/* -------------------------------- numbers -------------------------------- */

/** A stock or BOQ quantity: grouped, at most 3 decimals, no trailing zeros. */
export const formatQty = (value: number): string => formatNumber(value, { maxDecimals: 3 });

/**
 * Keep a figure in reading order inside an Arabic sentence (a leading sign or a trailing `%` would otherwise
 * jump to the other side of the digits): wraps it in a left-to-right isolate.
 */
export const ltr = (text: string): string => `\u2066${text}\u2069`;

/** A percentage with at most one decimal — `55.7%`, `100%` — safe to place inside text of either direction. */
export const formatPct = (value: number): string => ltr(`${formatNumber(value, { maxDecimals: 1 })}%`);

/** A signed amount for "variations +2,430.000" style hints (the figure itself is formatted by the caller). */
export const signOf = (value: Baisa): '+' | '−' | '' => (value > 0 ? '+' : value < 0 ? '−' : '');

/** The comma that joins two short facts on one line, in each language. */
export const LIST_SEP = { en: ', ', ar: '، ' } as const;

/** Arabic month count with the right plural: شهران for 2, أشهر for 3–10, شهراً for 11–99. */
export function arabicMonths(count: number): string {
  if (count === 1) return 'شهر واحد';
  if (count === 2) return 'شهران';
  const tail = count % 100;
  if (tail >= 3 && tail <= 10) return `${count} أشهر`;
  if (tail >= 11) return `${count} شهراً`;
  return `${count} شهر`;
}

/* ----------------------------- cost-type order ---------------------------- */

export const COST_TYPES: readonly CostType[] = ['material', 'labor', 'equipment', 'subcontract', 'other'];
export const BUDGET_TYPES = ['material', 'labor', 'equipment', 'subcontract'] as const;

/* ------------------------------ BOQ grouping ------------------------------ */

export interface BoqSectionGroup {
  /** Stable key: the English section name. */
  key: string;
  section_en: string;
  section_ar: string;
  rows: BoqBudgetRow[];
  amount: Baisa;
  workDone: Baisa;
  budget: { material: Baisa; labor: Baisa; equipment: Baisa; subcontract: Baisa; total: Baisa };
  plannedMargin: Baisa;
}

/** BOQ rows (already in bill order) grouped by section, each with its subtotals. Sections keep first-seen order. */
export function groupBoqBySection(rows: readonly BoqBudgetRow[]): BoqSectionGroup[] {
  const groups = new Map<string, BoqSectionGroup>();
  for (const row of rows) {
    const key = row.item.section_en;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        section_en: row.item.section_en,
        section_ar: row.item.section_ar,
        rows: [],
        amount: 0,
        workDone: 0,
        budget: { material: 0, labor: 0, equipment: 0, subcontract: 0, total: 0 },
        plannedMargin: 0,
      };
      groups.set(key, group);
    }
    group.rows.push(row);
    group.amount += row.item.amount;
    group.workDone += row.workDone;
    for (const type of BUDGET_TYPES) group.budget[type] += row.budget[type];
    group.budget.total += row.budgetTotal;
    group.plannedMargin += row.plannedMargin;
  }
  return [...groups.values()];
}

/* --------------------------- source-document links ------------------------ */

/** The records a job-cost row's source document is found through (an equipment stay → its machine, a subcontract certificate → its work order). */
export type CostSourceLookup = Pick<ConstructionData, 'equipmentAllocations' | 'subcontractPayments'>;

/**
 * Workspace-relative path of the screen that opens a job-cost row's source document, or `null` when the row
 * has no document of its own to open (a direct expense voucher, a brought-forward balance): the requisition, the
 * daily site report, the machine whose stay was charged, the subcontract work order a certificate belongs to.
 * Without `lookup` (or when the record is gone) an equipment or subcontract row opens the project's list.
 */
export function costSourcePath(cost: Pick<ProjectCost, 'source' | 'projectId' | 'refId'>, lookup?: CostSourceLookup): string | null {
  const project = `project=${encodeURIComponent(cost.projectId)}`;
  const ref = cost.refId;
  switch (cost.source) {
    case 'requisition':
      return ref ? `requisitions?${project}&mr=${encodeURIComponent(ref)}` : `requisitions?${project}`;
    case 'site_log':
      return ref ? `site-logs?${project}&log=${encodeURIComponent(ref)}` : `site-logs?${project}`;
    case 'equipment': {
      const stay = ref ? lookup?.equipmentAllocations.find((allocation) => allocation.id === ref) : undefined;
      return stay ? `equipment?${project}&tab=history&machine=${encodeURIComponent(stay.equipmentId)}` : `equipment?${project}&tab=history`;
    }
    case 'subcontract': {
      const certificate = ref ? lookup?.subcontractPayments.find((payment) => payment.id === ref) : undefined;
      return certificate ? `subcontracts?${project}&order=${encodeURIComponent(certificate.orderId)}` : `subcontracts?${project}`;
    }
    default:
      return null;
  }
}

/* ------------------------------- url params ------------------------------- */

export type ProjectTab = 'overview' | 'boq' | 'budget' | 'costs';

const TAB_ALIASES: Record<string, ProjectTab> = {
  overview: 'overview',
  boq: 'boq',
  budget: 'budget',
  'budget-vs-actual': 'budget',
  bva: 'budget',
  costs: 'costs',
  cost: 'costs',
  ledger: 'costs',
  'job-cost': 'costs',
};

/** The tab named by `?tab=` (a few aliases are accepted so links from other screens land where they mean to). */
export const parseProjectTab = (value: string | null): ProjectTab => (value ? (TAB_ALIASES[value.toLowerCase()] ?? 'overview') : 'overview');

export type RequisitionTab = 'approval' | 'issue' | 'all';

export const parseRequisitionTab = (value: string | null): RequisitionTab | null =>
  value === 'approval' || value === 'issue' || value === 'all' ? value : null;
