/** Shared pieces of the shift and orders screens: staff names, status looks, the variance badge and the manager-PIN pad. */
import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  Banknote,
  Bike,
  Car,
  CircleCheck,
  CircleDashed,
  CreditCard,
  GitMerge,
  Scale,
  ShoppingBag,
  Smartphone,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  Utensils,
  Vault,
  type LucideIcon,
} from 'lucide-react';
import { approvalPinLockSecondsRemaining, findUser } from '@/core/auth';
import { useI18n, type Msg } from '@/core/i18n';
import type { Baisa, Lang } from '@/core/types';
import { Alert, Badge, cn, Money, PinPad, type Tone } from '@/core/ui';
import {
  ORDER_STATUS_LABELS,
  type CashMovementKind,
  type OrderMode,
  type PaymentMethod,
  type RestaurantError,
} from '@/sectors/restaurant/data';
import type { BiName } from '../docs';
import { varianceState, type RowStatus, type VarianceState } from '../lib';
import { m } from '../messages';

/* --------------------------------- people --------------------------------- */

/** Name of an employee in both languages; the employee id when the person is no longer on the staff list. */
export function staffBi(employeeId: string | undefined): BiName {
  const user = findUser(employeeId);
  if (user) return { en: user.name_en, ar: user.name_ar };
  return { en: employeeId ?? '', ar: employeeId ?? '' };
}

/** Name of an employee in the interface language. */
export function staffName(employeeId: string | undefined, lang: Lang): string {
  const name = staffBi(employeeId);
  return (lang === 'ar' ? name.ar || name.en : name.en || name.ar) || '—';
}

/* ---------------------------------- looks --------------------------------- */

/** An icon set inline before a label, so the label keeps its text baseline (rows of figures line up on it). */
export const INLINE_ICON = 'me-2 inline-block size-4 shrink-0 align-[-0.18em] text-ink-3';

export const MODE_ICON: Record<OrderMode, LucideIcon> = { dine_in: Utensils, takeaway: ShoppingBag, drive_up: Car, delivery: Bike };

export const TENDER_ICON: Record<PaymentMethod, LucideIcon> = { cash: Banknote, card: CreditCard, delivery_app: Smartphone };

export const MOVEMENT_LOOK: Record<CashMovementKind, { icon: LucideIcon; tone: Tone }> = {
  drop: { icon: Vault, tone: 'info' },
  pay_out: { icon: ArrowUpFromLine, tone: 'warn' },
  pay_in: { icon: ArrowDownToLine, tone: 'good' },
};

export const ROW_STATUS_LOOK: Record<RowStatus, { tone: Tone; icon: LucideIcon; label: Msg }> = {
  open: { tone: 'info', icon: CircleDashed, label: ORDER_STATUS_LABELS.open },
  paid: { tone: 'good', icon: CircleCheck, label: ORDER_STATUS_LABELS.paid },
  refunded: { tone: 'warn', icon: Undo2, label: m.rowRefunded },
  refund: { tone: 'bad', icon: Undo2, label: m.rowRefund },
  cancelled: { tone: 'bad', icon: Ban, label: m.rowCancelled },
  discarded: { tone: 'neutral', icon: Trash2, label: m.rowDiscarded },
  merged: { tone: 'neutral', icon: GitMerge, label: m.rowMerged },
};

/** Status of a register row as icon + label. */
export function RowStatusBadge({ status, size }: { status: RowStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const look = ROW_STATUS_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(look.label)}
    </Badge>
  );
}

export const VARIANCE_LOOK: Record<VarianceState, { tone: Tone; icon: LucideIcon; label: Msg; body: Msg }> = {
  balanced: { tone: 'good', icon: Scale, label: m.balanced, body: m.balancedBody },
  over: { tone: 'warn', icon: TrendingUp, label: m.over, body: m.overBody },
  short: { tone: 'bad', icon: TrendingDown, label: m.short, body: m.shortBody },
};

/** Over / short / balanced as icon + label, with the amount when there is one. */
export function VarianceBadge({ variance, size, className }: { variance: Baisa; size?: 'sm' | 'md'; className?: string }) {
  const { tr } = useI18n();
  const state = varianceState(variance);
  const look = VARIANCE_LOOK[state];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size} className={className}>
      {tr(look.label)}
      {state === 'balanced' ? null : (
        <>
          {' '}
          <Money value={Math.abs(variance)} plain tone="none" />
        </>
      )}
    </Badge>
  );
}

/* ------------------------------- section title ---------------------------- */

/** Heading of a block inside a drawer or a dialog. */
export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h3 className={cn('text-sm font-semibold text-ink', className)}>{children}</h3>;
}

/* ------------------------------- manager PIN ------------------------------ */

/** Seconds left on the department's approval-PIN lock, refreshed every second while it runs. */
export function useApprovalLock(): { seconds: number; refresh: () => number } {
  const [seconds, setSeconds] = useState(() => approvalPinLockSecondsRemaining('restaurant'));
  const refresh = () => {
    const left = approvalPinLockSecondsRemaining('restaurant');
    setSeconds(left);
    return left;
  };
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setInterval(() => setSeconds(approvalPinLockSecondsRemaining('restaurant')), 1000);
    return () => window.clearInterval(timer);
  }, [seconds > 0]);
  return { seconds, refresh };
}

export interface ApprovalPinProps {
  /**
   * Run the action with the PIN that was keyed. Return `null` when it went through, or the store's error code:
   * a PIN refusal is explained on the pad; any other code is the caller's to show.
   */
  onSubmit: (pin: string) => RestaurantError | null;
  /** Keys are inert (for example until a reason is chosen). */
  disabled?: boolean;
  className?: string;
}

/**
 * Manager approval by PIN. A wrong PIN is refused on the pad; after five wrong PINs the department's approval
 * is locked for a minute and the pad shows the countdown instead.
 */
export function ApprovalPin({ onSubmit, disabled = false, className }: ApprovalPinProps) {
  const { tr } = useI18n();
  const lock = useApprovalLock();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);

  const complete = (pin: string) => {
    setBusy(true);
    // The check is instant; yielding a frame lets the pad show that the PIN is being checked.
    window.setTimeout(() => {
      const code = onSubmit(pin);
      setBusy(false);
      if (code === null) {
        setError(null);
        return;
      }
      if (code === 'invalid_pin' || code === 'pin_locked') {
        if (lock.refresh() > 0) {
          setError(null);
          setResetKey((key) => key + 1);
        } else setError(tr(m.wrongPin));
        return;
      }
      setError(null);
      setResetKey((key) => key + 1);
    }, 0);
  };

  const locked = lock.seconds > 0;
  return (
    <div className={cn('flex flex-col items-center gap-3', className)}>
      {locked ? (
        <Alert tone="warn" className="w-full">
          {tr(m.pinLocked, { seconds: lock.seconds })}
        </Alert>
      ) : null}
      <PinPad label={tr(m.managerPin)} onComplete={complete} error={locked ? null : error} busy={busy} disabled={disabled || locked} resetKey={resetKey} />
    </div>
  );
}
