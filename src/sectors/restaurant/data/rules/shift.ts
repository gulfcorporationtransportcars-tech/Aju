/** Shift & cash-drawer rules, and the housekeeping that keeps the persisted store small. */
import { addDays, toOmanDate } from '@/core/date';
import { err, ok, type Msg, type Result } from '@/core/types';
import type { CashMovementError, CloseShiftError, OpenShiftError } from '../errors';
import { foldOrdersIntoArchive } from '../sales';
import { buildZReport } from '../shiftcalc';
import type { Tx } from '../tx';
import { CASH_MOVEMENT_KINDS, type CashMovementInput, type CloseShiftInput, type Order, type Shift } from '../types';
import { clean, isMoney, isPositiveMoney, moneyText, summary } from './shared';

/** Full order documents are kept for today and this many days before it. */
export const ORDER_RETENTION_DAYS = 3;
/** Closed orders kept as documents at most; older days are folded into aggregates first. */
export const MAX_RETAINED_ORDERS = 240;
/** Days of archived sales aggregates kept (the group ledger keeps the financial history for good). */
export const ARCHIVE_RETENTION_DAYS = 120;
/** Closed shifts (with their Z-reports) kept. */
export const SHIFT_RETENTION = 120;
/** Days wastage entries and settled restock invoices are kept. */
export const RECORD_RETENTION_DAYS = 180;

/** Open the cash drawer for a shift in the active branch. One shift is open per branch at a time. */
export function openShift(tx: Tx, input: { openingFloat: number }): Result<Shift, OpenShiftError> {
  if (!tx.can('shift')) return err('forbidden');
  const branch = tx.branch();
  if (!branch) return err('branch_not_found');
  if (tx.openShift(branch.id)) return err('shift_already_open');
  if (!isMoney(input.openingFloat)) return err('invalid_amount');
  const shift: Shift = {
    id: tx.id('shf'),
    number: tx.nextNumber('SHF'),
    branchId: branch.id,
    cashierId: tx.userId,
    status: 'open',
    openedAt: tx.now,
    openingFloat: input.openingFloat,
    movements: [],
  };
  tx.put('shifts', shift);
  tx.audit(
    'shift',
    'pos_shift',
    shift.number,
    summary('Opened shift {shift} with a float of {amount}', 'فتح الوردية {shift} برصيد افتتاحي {amount}', {
      shift: shift.number,
      amount: moneyText(shift.openingFloat),
    }),
    { openingFloat: shift.openingFloat },
  );
  return ok(shift);
}

const MOVEMENT_TEXT = {
  drop: { en: 'Cash drop', ar: 'إيداع نقدي في الخزنة' },
  pay_in: { en: 'Pay-in', ar: 'إضافة نقدية للدرج' },
  pay_out: { en: 'Pay-out', ar: 'صرف نقدي من الدرج' },
} as const;

/**
 * Record a cash drop to the safe, a pay-in or a pay-out. Any amount is recorded: comparing it with the cash the
 * drawer should hold would reveal that figure before the blind count; a drop beyond the drawer shows as a
 * shortfall when the drawer is counted.
 */
export function addCashMovement(tx: Tx, shiftId: string, input: CashMovementInput): Result<Shift, CashMovementError> {
  if (!tx.can('shift')) return err('forbidden');
  const shift = tx.shift(shiftId);
  if (!shift) return err('shift_not_found');
  if (shift.status !== 'open') return err('shift_not_open');
  if (!CASH_MOVEMENT_KINDS.includes(input.kind)) return err('invalid_kind');
  if (!isPositiveMoney(input.amount)) return err('invalid_amount');
  const reason = clean(input.reason);
  if (!reason) return err('reason_required');
  // The count is blind: a drop or pay-out is never weighed against the expected cash (a refusal would tell the
  // cashier how much the drawer should hold). Whatever was taken out shows in the variance at the count.

  const next: Shift = {
    ...shift,
    movements: [...shift.movements, { id: tx.id('mov'), kind: input.kind, amount: input.amount, reason, at: tx.now, by: tx.userId }],
  };
  tx.put('shifts', next);
  tx.audit(
    'shift',
    'pos_shift',
    shift.number,
    summary('{kind} of {amount} in shift {shift}: {reason}', '{kind} بمبلغ {amount} في الوردية {shift}: {reason}', {
      kind: MOVEMENT_TEXT[input.kind],
      amount: moneyText(input.amount),
      shift: shift.number,
      reason,
    }),
    { kind: input.kind, amount: input.amount },
  );
  return ok(next);
}

/**
 * Close a shift with a blind count. The cashier keys what is in the drawer;
 * only then is the expected cash (float + cash sales − cash refunds − drops −
 * pay-outs + pay-ins) computed and stored with the variance and the Z-report.
 * Refused while orders are still open in the branch, unless a manager forces it.
 */
export function closeShift(tx: Tx, shiftId: string, input: CloseShiftInput): Result<Shift, CloseShiftError> {
  if (!tx.can('shift')) return err('forbidden');
  const shift = tx.shift(shiftId);
  if (!shift) return err('shift_not_found');
  if (shift.status !== 'open') return err('shift_not_open');
  if (!isMoney(input.countedCash)) return err('invalid_amount');
  const openOrders = tx.data.orders.filter((o) => o.status === 'open' && o.branchId === shift.branchId).length;
  let forceApprovedBy: string | undefined;
  if (openOrders > 0) {
    if (!input.force) return err('open_orders');
    const approval = tx.approve(input.managerPin);
    if (!approval.ok) return approval;
    forceApprovedBy = approval.value.id;
  }

  const closedAt = tx.now;
  const zReport = buildZReport(tx.data, shift, {
    countedCash: input.countedCash,
    closedAt,
    closedBy: tx.userId,
    openOrdersAtClose: openOrders,
    ...(forceApprovedBy ? { forceApprovedBy } : {}),
  });
  const note = clean(input.note);
  const closed: Shift = {
    ...shift,
    status: 'closed',
    closedAt,
    closedBy: tx.userId,
    countedCash: input.countedCash,
    expectedCash: zReport.expectedCash,
    variance: zReport.variance,
    zReport,
    ...(note ? { note } : {}),
  };
  tx.put('shifts', closed);
  tx.audit(
    'shift',
    'pos_shift',
    shift.number,
    summary(
      'Closed shift {shift}: counted {counted}, expected {expected}, variance {variance}',
      'إغلاق الوردية {shift}: المعدود {counted}، المتوقع {expected}، الفرق {variance}',
      {
        shift: shift.number,
        counted: moneyText(zReport.countedCash),
        expected: moneyText(zReport.expectedCash),
        variance: varianceText(zReport.variance),
      },
    ),
    { counted: zReport.countedCash, expected: zReport.expectedCash, variance: zReport.variance, receipts: zReport.receiptsIssued ?? zReport.orders },
  );
  archiveOldOrders(tx);
  return ok(closed);
}

/** A drawer variance in words, never a minus sign glued to an Arabic sentence: "short OMR 0.350", "balanced". */
function varianceText(variance: number): Msg {
  if (variance === 0) return { en: 'balanced', ar: 'مطابق' };
  const amount = moneyText(Math.abs(variance));
  return variance < 0 ? { en: `short ${amount.en}`, ar: `عجز ${amount.ar}` } : { en: `over ${amount.en}`, ar: `زيادة ${amount.ar}` };
}

/** Instant an order was closed (paid, refunded or cancelled). */
const closedAtOf = (order: Order): string => order.voidedAt ?? order.paidAt ?? order.openedAt;

/**
 * Housekeeping for the ~1 MB storage budget. Closed orders older than the
 * retention window (and, past the cap, the oldest closed orders of earlier
 * days) are folded into the sales aggregates and dropped as documents; old
 * aggregates, shifts, wastage entries and settled restock invoices are
 * trimmed. Orders that an open shift still needs for its Z-report are never
 * touched. Returns how many order documents were archived.
 */
export function archiveOldOrders(tx: Tx): number {
  const today = tx.today;
  const cutoff = addDays(today, -ORDER_RETENTION_DAYS);
  const openShiftStart = new Map<string, string>();
  for (const shift of tx.data.shifts) if (shift.status === 'open') openShiftStart.set(shift.branchId, shift.openedAt);

  const removable = (order: Order): boolean => {
    if (order.status === 'open') return false;
    const start = openShiftStart.get(order.branchId);
    return !start || closedAtOf(order) < start;
  };
  const dateOf = (order: Order) => toOmanDate(closedAtOf(order));

  const leaving = new Set<string>();
  const closed = tx.data.orders.filter((o) => o.status !== 'open');
  for (const order of closed) if (removable(order) && dateOf(order) < cutoff) leaving.add(order.id);
  let overflow = closed.length - leaving.size - MAX_RETAINED_ORDERS;
  if (overflow > 0) {
    const candidates = closed
      .filter((o) => !leaving.has(o.id) && removable(o) && dateOf(o) < today)
      .sort((a, b) => closedAtOf(a).localeCompare(closedAtOf(b)));
    for (const order of candidates) {
      if (overflow <= 0) break;
      leaving.add(order.id);
      overflow -= 1;
    }
  }

  if (leaving.size > 0) {
    const gone = tx.data.orders.filter((o) => leaving.has(o.id));
    tx.set('archive', foldOrdersIntoArchive(tx.data.archive, gone));
    tx.set(
      'orders',
      tx.data.orders.filter((o) => !leaving.has(o.id)),
    );
  }

  const archiveFloor = addDays(today, -ARCHIVE_RETENTION_DAYS);
  if (tx.data.archive.some((d) => d.date < archiveFloor)) {
    tx.set(
      'archive',
      tx.data.archive.filter((d) => d.date >= archiveFloor),
    );
  }
  const closedShifts = tx.data.shifts.filter((s) => s.status === 'closed');
  if (closedShifts.length > SHIFT_RETENTION) {
    const drop = new Set(
      [...closedShifts]
        .sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''))
        .slice(0, closedShifts.length - SHIFT_RETENTION)
        .map((s) => s.id),
    );
    tx.set(
      'shifts',
      tx.data.shifts.filter((s) => !drop.has(s.id)),
    );
  }
  const recordFloor = addDays(today, -RECORD_RETENTION_DAYS);
  if (tx.data.wastage.some((w) => toOmanDate(w.at) < recordFloor)) {
    tx.set(
      'wastage',
      tx.data.wastage.filter((w) => toOmanDate(w.at) >= recordFloor),
    );
  }
  if (tx.data.restocks.some((r) => r.paymentStatus === 'paid' && r.date < recordFloor)) {
    tx.set(
      'restocks',
      tx.data.restocks.filter((r) => r.paymentStatus !== 'paid' || r.date >= recordFloor),
    );
  }
  return leaving.size;
}
