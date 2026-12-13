/**
 * Presentation helpers of the progress-billing module (pure): status tones and icons, register rows and their
 * totals, address-bar parsing and number formatting. Every money figure comes from the data layer — its
 * selectors (`ipcHistory`, `retentionLedger`, `projectSummary` …) and the amounts stored on each certificate;
 * nothing here re-derives a certificate.
 */
import type { LucideIcon } from 'lucide-react';
import { formatNumber, todayISO } from '@/core/date';
import { formatAmount } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import type { Tone } from '@/core/ui';
import { IPC_LOOK, PROJECT_LOOK, RELEASE_STAGE_LOOK, VARIATION_LOOK, iconsOf, tonesOf } from '../../shared/status';
import {
  ipcHistory,
  isCertified,
  type ConstructionData,
  type Ipc,
  type IpcComputation,
  type IpcHistoryRow,
  type IpcStatus,
  type Project,
  type ProjectStatus,
  type RetentionScheduleRow,
  type VariationOrder,
  type VariationStatus,
} from '@/sectors/construction/data';

/* -------------------------------- statuses -------------------------------- */

export const IPC_STATUS_TONE: Record<IpcStatus, Tone> = tonesOf(IPC_LOOK);

export const IPC_STATUS_ICON: Record<IpcStatus, LucideIcon> = iconsOf(IPC_LOOK);

/** Project status tones and icons — the same pairing the project registry uses. */
export const PROJECT_STATUS_TONE: Record<ProjectStatus, Tone> = tonesOf(PROJECT_LOOK);

export const PROJECT_STATUS_ICON: Record<ProjectStatus, LucideIcon> = iconsOf(PROJECT_LOOK);

export const VARIATION_STATUSES: readonly VariationStatus[] = ['proposed', 'approved', 'rejected'];

export const VARIATION_STATUS_TONE: Record<VariationStatus, Tone> = tonesOf(VARIATION_LOOK);

export const VARIATION_STATUS_ICON: Record<VariationStatus, LucideIcon> = iconsOf(VARIATION_LOOK);

export type ReleaseStage = RetentionScheduleRow['status'];

export const RELEASE_STAGE_TONE: Record<ReleaseStage, Tone> = tonesOf(RELEASE_STAGE_LOOK);

export const RELEASE_STAGE_ICON: Record<ReleaseStage, LucideIcon> = iconsOf(RELEASE_STAGE_LOOK);

/** A certificate that can still change: draft or submitted. */
export const isOpenIpc = (ipc: Pick<Ipc, 'status'>): boolean => ipc.status === 'draft' || ipc.status === 'submitted';

/** Projects that can be billed: started and not closed (the rule `draftIpc` applies). */
export const isBillable = (project: Pick<Project, 'status'>): boolean => project.status !== 'planning' && project.status !== 'closed';

/** Projects a variation can be proposed on (the rule `proposeVariation` applies). */
export const acceptsVariations = (project: Pick<Project, 'status'>): boolean => project.status === 'active' || project.status === 'on_hold';

/* --------------------------------- numbers -------------------------------- */

/**
 * Keep a figure in reading order inside an Arabic sentence (a leading sign or a trailing `%` would otherwise
 * jump to the other side of the digits): wraps it in a left-to-right isolate.
 */
export const ltr = (text: string): string => `⁦${text}⁩`;

/** A percentage with at most two decimals — `55.7%`, `10%` — safe inside text of either direction. */
export const formatPct = (value: number): string => ltr(`${formatNumber(value, { maxDecimals: 2 })}%`);

/** An amount for a CSV cell: rials with three decimals, no thousands separators. */
export const csvAmount = (value: Baisa): string => formatAmount(value, { grouping: false });

/** `+` for an addition, `−` for an omission, nothing for zero. */
export const signOf = (value: Baisa): '+' | '−' | '' => (value > 0 ? '+' : value < 0 ? '−' : '');

/* ------------------------------ IPC register ------------------------------ */

export interface IpcRegisterRow extends IpcHistoryRow {
  project: Project;
}

/**
 * Certificates of one project (or of every project), each with the running totals, balance and overdue flag the
 * data layer derives. Newest first: by certificate date, then by sequence within the project.
 */
export function ipcRegisterRows(
  data: Pick<ConstructionData, 'projects' | 'ipcs'>,
  projectId?: string | null,
  today: ISODate = todayISO(),
): IpcRegisterRow[] {
  const rows: IpcRegisterRow[] = [];
  for (const project of data.projects) {
    if (projectId && project.id !== projectId) continue;
    for (const row of ipcHistory(data, project.id, today)) rows.push({ ...row, project });
  }
  return rows.sort(
    (a, b) => b.ipc.date.localeCompare(a.ipc.date) || b.project.code.localeCompare(a.project.code) || b.ipc.seq - a.ipc.seq,
  );
}

export type IpcListFilter = 'all' | 'open' | 'unpaid' | 'paid';

export const IPC_LIST_FILTERS: readonly IpcListFilter[] = ['all', 'open', 'unpaid', 'paid'];

export const parseIpcListFilter = (value: string | null): IpcListFilter =>
  value === 'open' || value === 'unpaid' || value === 'paid' ? value : 'all';

/** `open` = draft or submitted; `unpaid` = certified with a balance; `paid` = settled in full. */
export function matchesIpcFilter(row: Pick<IpcRegisterRow, 'ipc' | 'balance'>, filter: IpcListFilter): boolean {
  switch (filter) {
    case 'open':
      return isOpenIpc(row.ipc);
    case 'unpaid':
      return isCertified(row.ipc) && row.balance > 0;
    case 'paid':
      return row.ipc.status === 'paid';
    default:
      return true;
  }
}

export interface IpcRegisterTotals {
  /** Certified certificates among the rows. */
  certifiedCount: number;
  /** Draft and submitted certificates among the rows. */
  openCount: number;
  thisGross: Baisa;
  advanceRecovery: Baisa;
  retention: Baisa;
  netCertified: Baisa;
  vat: Baisa;
  totalReceivable: Baisa;
  received: Baisa;
  balance: Baisa;
  /** Balance of the certificates past their due date. */
  overdue: Baisa;
  overdueCount: number;
}

/**
 * Column totals of the register. Only CERTIFIED certificates are added up — a draft is not yet money owed — so
 * `totalReceivable − received = balance` always holds on the totals row.
 */
export function ipcRegisterTotals(rows: readonly Pick<IpcRegisterRow, 'ipc' | 'balance' | 'overdue'>[]): IpcRegisterTotals {
  const totals: IpcRegisterTotals = {
    certifiedCount: 0,
    openCount: 0,
    thisGross: 0,
    advanceRecovery: 0,
    retention: 0,
    netCertified: 0,
    vat: 0,
    totalReceivable: 0,
    received: 0,
    balance: 0,
    overdue: 0,
    overdueCount: 0,
  };
  for (const { ipc, balance, overdue } of rows) {
    if (!isCertified(ipc)) {
      totals.openCount += 1;
      continue;
    }
    totals.certifiedCount += 1;
    totals.thisGross += ipc.thisGross;
    totals.advanceRecovery += ipc.advanceRecovery;
    totals.retention += ipc.retention;
    totals.netCertified += ipc.netCertified;
    totals.vat += ipc.vat;
    totals.totalReceivable += ipc.totalReceivable;
    totals.received += ipc.paidAmount;
    totals.balance += balance;
    if (overdue) {
      totals.overdue += balance;
      totals.overdueCount += 1;
    }
  }
  return totals;
}

/* ------------------------------ certificate ------------------------------- */

export type IpcFlowStep = 'draft' | 'submitted' | 'certified' | 'payment';

/** Where a certificate stands in Draft → Submitted → Certified → Payment. */
export const ipcFlowStep = (status: IpcStatus): IpcFlowStep =>
  status === 'paid' || status === 'partially_paid' ? 'payment' : status;

const COMPUTED_AMOUNTS = [
  'boqWorkDone',
  'variationWorkDone',
  'grossCumulative',
  'previousCertified',
  'thisGross',
  'advanceRecovery',
  'retention',
  'netCertified',
  'vatRatePct',
  'vat',
  'totalReceivable',
] as const satisfies readonly (keyof IpcComputation)[];

/**
 * True when recalculating an open certificate now would change it — BOQ progress, a variation or the VAT rate
 * moved since it was drafted. Compares the stored computation with the one the data layer would produce now.
 */
export function ipcIsStale(ipc: IpcComputation, fresh: IpcComputation | undefined): boolean {
  if (!fresh) return false;
  if (COMPUTED_AMOUNTS.some((key) => ipc[key] !== fresh[key])) return true;
  if (ipc.items.length !== fresh.items.length) return true;
  const stored = new Map(ipc.items.map((item) => [item.boqItemId, item.cumulativePct]));
  return fresh.items.some((item) => stored.get(item.boqItemId) !== item.cumulativePct);
}

/** True when an open certificate carries another VAT rate than the one in force (`useVat().ratePct`). */
export const ipcVatChanged = (ipc: Pick<IpcComputation, 'vatRatePct'>, ratePct: number): boolean => ipc.vatRatePct !== ratePct;

/** What, apart from the VAT rate, moved since an open certificate was computed. */
export type IpcStaleCause = 'progress' | 'variations' | 'position';

const WORK_AMOUNTS = COMPUTED_AMOUNTS.filter((key) => key !== 'vatRatePct' && key !== 'vat' && key !== 'totalReceivable');

/**
 * Why recalculating an open certificate now would change its work figures, VAT aside: BOQ progress moved, the
 * approved variations changed, or — with both unchanged — an earlier certificate, the advance or the retention
 * position did. Empty when only the VAT rate (or nothing) changed.
 */
export function ipcStaleCauses(ipc: IpcComputation, fresh: IpcComputation | undefined): IpcStaleCause[] {
  if (!fresh) return [];
  const causes: IpcStaleCause[] = [];
  const stored = new Map(ipc.items.map((item) => [item.boqItemId, item.cumulativePct]));
  if (
    ipc.boqWorkDone !== fresh.boqWorkDone ||
    ipc.items.length !== fresh.items.length ||
    fresh.items.some((item) => stored.get(item.boqItemId) !== item.cumulativePct)
  ) {
    causes.push('progress');
  }
  const variations = new Map(ipc.variations.map((variation) => [variation.variationId, variation]));
  if (
    ipc.variationWorkDone !== fresh.variationWorkDone ||
    ipc.variations.length !== fresh.variations.length ||
    fresh.variations.some((variation) => {
      const before = variations.get(variation.variationId);
      return !before || before.amount !== variation.amount || before.completionPct !== variation.completionPct;
    })
  ) {
    causes.push('variations');
  }
  if (causes.length === 0 && WORK_AMOUNTS.some((key) => ipc[key] !== fresh[key])) causes.push('position');
  return causes;
}

/** Advance still to be recovered once this certificate's recovery is taken. */
export const advanceOutstandingAfter = (ipc: Pick<IpcComputation, 'advanceOutstandingBefore' | 'advanceRecovery'>): Baisa =>
  Math.max(0, ipc.advanceOutstandingBefore - ipc.advanceRecovery);

/** Retention held once this certificate's retention is added. */
export const retentionHeldAfter = (ipc: Pick<IpcComputation, 'retentionHeldBefore' | 'retention'>): Baisa =>
  ipc.retentionHeldBefore + ipc.retention;

/** The cap is exhausted: nothing more can be withheld after this certificate. */
export const retentionCapReached = (ipc: Pick<IpcComputation, 'retentionHeldBefore' | 'retention' | 'retentionCap'>): boolean =>
  ipc.retentionCap !== undefined && retentionHeldAfter(ipc) >= ipc.retentionCap;

/* -------------------------------- variations ------------------------------ */

export type VariationFilter = VariationStatus | 'all';

export const parseVariationFilter = (value: string | null): VariationFilter =>
  value === 'proposed' || value === 'approved' || value === 'rejected' ? value : 'all';

export interface VariationTotals {
  /** Net of the approved variations among the rows. */
  approved: Baisa;
  /** Net of the proposed variations among the rows (awaiting a decision). */
  proposed: Baisa;
  proposedCount: number;
  approvedCount: number;
}

export function variationTotals(rows: readonly Pick<VariationOrder, 'status' | 'amount'>[]): VariationTotals {
  const totals: VariationTotals = { approved: 0, proposed: 0, proposedCount: 0, approvedCount: 0 };
  for (const vo of rows) {
    if (vo.status === 'approved') {
      totals.approved += vo.amount;
      totals.approvedCount += 1;
    } else if (vo.status === 'proposed') {
      totals.proposed += vo.amount;
      totals.proposedCount += 1;
    }
  }
  return totals;
}

/** Variations newest first: by proposal date, then by number. */
export function sortVariations<T extends Pick<VariationOrder, 'proposedDate' | 'number'>>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.proposedDate.localeCompare(a.proposedDate) || b.number.localeCompare(a.number));
}

/* ------------------------------ printed sheet ----------------------------- */

export interface IpcContractSnapshot {
  original: Baisa;
  /** Net of the variations that were approved when the certificate was computed. */
  variations: Baisa;
  revised: Baisa;
}

/**
 * The contract sum as it stood when a certificate was computed: the original value plus the approved variations
 * recorded in its snapshot (`ipc.variations`) — a variation approved later does not rewrite an issued certificate.
 */
export function ipcContractSnapshot(
  ipc: Pick<IpcComputation, 'variations'>,
  project: Pick<Project, 'contractValue'>,
): IpcContractSnapshot {
  let variations = 0;
  for (const variation of ipc.variations) variations += variation.amount;
  return { original: project.contractValue, variations, revised: project.contractValue + variations };
}

/** Arabic month count with the right plural: شهران for 2, أشهر for 3–10, شهراً for 11–99. */
export function arabicMonths(count: number): string {
  if (count === 1) return 'شهر واحد';
  if (count === 2) return 'شهران';
  const tail = count % 100;
  if (tail >= 3 && tail <= 10) return `${count} أشهر`;
  if (tail >= 11) return `${count} شهراً`;
  return `${count} شهر`;
}

/** "12 months" / "12 شهراً". */
export const monthsText = (count: number, lang: 'ar' | 'en'): string =>
  lang === 'ar' ? arabicMonths(count) : count === 1 ? '1 month' : `${count} months`;
