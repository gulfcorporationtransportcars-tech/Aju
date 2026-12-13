/** Shared pieces of the shift and orders screens: staff names, status looks, the variance badge and the manager-PIN pad. */
import { type ReactNode } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  CircleCheck,
  CircleDashed,
  GitMerge,
  Scale,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  Vault,
  type LucideIcon,
} from 'lucide-react';
import { useI18n, type Msg } from '@/core/i18n';
import type { Baisa } from '@/core/types';
import { Badge, cn, Money, type Tone } from '@/core/ui';
import {
  ORDER_STATUS_LABELS,
  type CashMovementKind,
  } from '@/sectors/restaurant/data';
import { varianceState, type RowStatus, type VarianceState } from '../lib';
import { m } from '../messages';

/* --------------------------------- people --------------------------------- */

export { staffBi, staffName } from '@/sectors/restaurant/shared';

/* ---------------------------------- looks --------------------------------- */

/** An icon set inline before a label, so the label keeps its text baseline (rows of figures line up on it). */
export const INLINE_ICON = 'me-2 inline-block size-4 shrink-0 align-[-0.18em] text-ink-3';

export { MODE_ICON, TENDER_ICON } from '@/sectors/restaurant/shared';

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

