/**
 * How every status of the construction workspace looks — one tone and one icon per status, used by every module so
 * the same status reads the same on the dashboard, in the registers, in drawers and on detail pages. Labels come
 * from the data layer's `…StatusLabels`; this file only adds the badge tone and the icon (status is never colour
 * alone).
 *
 * Conventions: waiting for someone's decision = `warn` + hourglass; approved and moving = `info`; under way =
 * `accent`; done = `good`; refused = `bad`; withdrawn or archived = `neutral`. Money settlement reads the same for
 * customer invoices, supplier bills, subcontract certificates and payment certificates: unpaid `warn` (dashed
 * circle), partially paid `info` (dotted circle), paid `good`, overdue `bad`.
 */
import {
  ArrowLeftRight,
  BadgeCheck,
  Ban,
  BellRing,
  CalendarClock,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePause,
  CircleX,
  FilePen,
  Flag,
  HardHat,
  Hourglass,
  Lock,
  PackageCheck,
  PackageMinus,
  PackageOpen,
  PackageX,
  PencilLine,
  PencilRuler,
  Send,
  ShoppingCart,
  ThumbsUp,
  TimerOff,
  TriangleAlert,
  Truck,
  Undo2,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { Tone } from '@/core/ui';
import type {
  AllocationStatus,
  BudgetAlertKind,
  EquipmentStatus,
  InvoiceStatus,
  IpcStatus,
  ProjectStatus,
  PurchaseOrderStatus,
  QuotationStatus,
  RequisitionStatus,
  RetentionScheduleRow,
  SalesOrderStatus,
  SettlementStatus,
  StockMovementType,
  StockStatus,
  SubcontractStatus,
  VariationStatus,
} from '@/sectors/construction/data';

export interface StatusLook {
  tone: Tone;
  icon: LucideIcon;
}

/** Tone only, for places that take a tone map. */
export const tonesOf = <K extends string>(looks: Record<K, StatusLook>): Record<K, Tone> =>
  Object.fromEntries(Object.entries<StatusLook>(looks).map(([key, look]) => [key, look.tone])) as Record<K, Tone>;

/** Icon only, for places that take an icon map. */
export const iconsOf = <K extends string>(looks: Record<K, StatusLook>): Record<K, LucideIcon> =>
  Object.fromEntries(Object.entries<StatusLook>(looks).map(([key, look]) => [key, look.icon])) as Record<K, LucideIcon>;

/* ------------------------------ money settlement ----------------------------- */

/** Unpaid / partially paid / paid — and overdue, where a screen tells an open balance past its due date apart. */
export const SETTLEMENT_LOOK: Record<SettlementStatus | 'overdue', StatusLook> = {
  unpaid: { tone: 'warn', icon: CircleDashed },
  partially_paid: { tone: 'info', icon: CircleDot },
  paid: { tone: 'good', icon: CircleCheck },
  overdue: { tone: 'bad', icon: TriangleAlert },
};

/* ---------------------------------- trading ---------------------------------- */

export const QUOTATION_LOOK: Record<QuotationStatus, StatusLook> = {
  draft: { tone: 'neutral', icon: FilePen },
  sent: { tone: 'info', icon: Send },
  accepted: { tone: 'good', icon: CircleCheck },
  rejected: { tone: 'bad', icon: CircleX },
  expired: { tone: 'warn', icon: TimerOff },
};

export const ORDER_LOOK: Record<SalesOrderStatus, StatusLook> = {
  open: { tone: 'info', icon: Hourglass },
  partially_delivered: { tone: 'warn', icon: Truck },
  delivered: { tone: 'accent', icon: PackageCheck },
  closed: { tone: 'good', icon: CircleCheck },
  cancelled: { tone: 'neutral', icon: Ban },
};

export const INVOICE_LOOK: Record<InvoiceStatus | 'overdue', StatusLook> = {
  ...SETTLEMENT_LOOK,
  void: { tone: 'neutral', icon: Ban },
};

/** A purchase order as the screens show it: a manager's rejection told apart from a plain cancellation. */
export const PO_LOOK: Record<PurchaseOrderStatus | 'rejected', StatusLook> = {
  draft: { tone: 'neutral', icon: FilePen },
  pending_approval: { tone: 'warn', icon: Hourglass },
  approved: { tone: 'info', icon: ThumbsUp },
  partially_received: { tone: 'accent', icon: PackageOpen },
  received: { tone: 'good', icon: PackageCheck },
  cancelled: { tone: 'neutral', icon: Ban },
  rejected: { tone: 'bad', icon: CircleX },
};

export const STOCK_LOOK: Record<StockStatus, StatusLook> = {
  ok: { tone: 'good', icon: CircleCheck },
  low: { tone: 'warn', icon: TriangleAlert },
  out: { tone: 'bad', icon: PackageX },
};

export const MOVEMENT_LOOK: Record<StockMovementType, StatusLook> = {
  opening: { tone: 'neutral', icon: Flag },
  grn: { tone: 'good', icon: PackageCheck },
  sale: { tone: 'info', icon: ShoppingCart },
  requisition: { tone: 'accent', icon: HardHat },
  adjustment: { tone: 'warn', icon: ArrowLeftRight },
  return: { tone: 'neutral', icon: Undo2 },
};

/* -------------------------------- contracting -------------------------------- */

export const PROJECT_LOOK: Record<ProjectStatus, StatusLook> = {
  planning: { tone: 'info', icon: PencilRuler },
  active: { tone: 'good', icon: HardHat },
  on_hold: { tone: 'warn', icon: CirclePause },
  completed: { tone: 'accent', icon: Flag },
  closed: { tone: 'neutral', icon: Lock },
};

export const REQUISITION_LOOK: Record<RequisitionStatus, StatusLook> = {
  submitted: { tone: 'warn', icon: Hourglass },
  approved: { tone: 'info', icon: PackageOpen },
  partially_issued: { tone: 'accent', icon: PackageMinus },
  issued: { tone: 'good', icon: PackageCheck },
  rejected: { tone: 'bad', icon: CircleX },
  cancelled: { tone: 'neutral', icon: Ban },
};

export const BUDGET_ALERT_LOOK: Record<BudgetAlertKind, StatusLook> = {
  over_budget: { tone: 'bad', icon: TriangleAlert },
  ahead_of_progress: { tone: 'warn', icon: BellRing },
};

export const EQUIPMENT_LOOK: Record<EquipmentStatus, StatusLook> = {
  available: { tone: 'good', icon: CircleCheck },
  allocated: { tone: 'accent', icon: HardHat },
  maintenance: { tone: 'warn', icon: Wrench },
};

export const ALLOCATION_LOOK: Record<AllocationStatus, StatusLook> = {
  requested: { tone: 'warn', icon: Hourglass },
  active: { tone: 'accent', icon: HardHat },
  released: { tone: 'neutral', icon: Truck },
  rejected: { tone: 'bad', icon: CircleX },
};

export const SUBCONTRACT_LOOK: Record<SubcontractStatus, StatusLook> = {
  issued: { tone: 'info', icon: CircleDashed },
  in_progress: { tone: 'accent', icon: HardHat },
  completed: { tone: 'good', icon: Flag },
  closed: { tone: 'neutral', icon: Lock },
};

/* ------------------------------ progress billing ----------------------------- */

export const VARIATION_LOOK: Record<VariationStatus, StatusLook> = {
  proposed: { tone: 'warn', icon: Hourglass },
  approved: { tone: 'good', icon: CircleCheck },
  rejected: { tone: 'bad', icon: CircleX },
};

/** A payment certificate: drafted, submitted to the client, certified (receivable), then settled like any bill. */
export const IPC_LOOK: Record<IpcStatus, StatusLook> = {
  draft: { tone: 'neutral', icon: PencilLine },
  submitted: { tone: 'info', icon: Send },
  certified: { tone: 'accent', icon: BadgeCheck },
  partially_paid: SETTLEMENT_LOOK.partially_paid,
  paid: SETTLEMENT_LOOK.paid,
};

/** A scheduled retention release: released, due now, dated, or waiting for practical completion. */
export const RELEASE_STAGE_LOOK: Record<RetentionScheduleRow['status'], StatusLook> = {
  released: { tone: 'good', icon: CircleCheck },
  due: { tone: 'warn', icon: BellRing },
  scheduled: { tone: 'info', icon: CalendarClock },
  pending: { tone: 'neutral', icon: Hourglass },
};
