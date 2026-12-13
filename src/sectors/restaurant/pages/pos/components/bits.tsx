/** Small shared pieces of the point of sale: timers, count pills, status looks and the touch-size confirmation. */
import type { ReactNode } from 'react';
import {
  Armchair,
  Ban,
  BellRing,
  Bike,
  Car,
  CheckCheck,
  Flame,
  PencilLine,
  ReceiptText,
  Send,
  ShoppingBag,
  TriangleAlert,
  UsersRound,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import { formatElapsed, secondsSince } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODateTime } from '@/core/types';
import { Button, cn, Modal, type Tone } from '@/core/ui';
import type { LineStatus, OrderMode, TableStatus } from '@/sectors/restaurant/data';

/* ------------------------------ touch-size text ---------------------------- */

/**
 * The kit's labels, hints, badges and empty states are set for desktop density (13–14px). The till has a 15px
 * floor, so these classes lift their small print where the point of sale uses them.
 */
export const TOUCH_FORM = '[&_label]:text-[15px] [&_p]:text-[15px]';
export const TOUCH_BADGE = 'h-7 px-2.5 text-[15px]';
export const TOUCH_EMPTY = '[&_p+p]:text-[15px]';
export const TOUCH_ALERT = 'text-[15px]';

/* --------------------------------- looks ---------------------------------- */

export const MODE_ICON: Record<OrderMode, LucideIcon> = {
  dine_in: Utensils,
  takeaway: ShoppingBag,
  drive_up: Car,
  delivery: Bike,
};

/** Icon and colours of a table by state — always shown with the state's label (or its timer) beside it. */
export const TABLE_LOOK: Record<TableStatus, { icon: LucideIcon; tile: string; chair: string }> = {
  free: { icon: Armchair, tile: 'border-line-strong bg-surface text-ink', chair: 'bg-line-strong' },
  occupied: { icon: UsersRound, tile: 'border-accent bg-accent-soft text-accent-ink', chair: 'bg-accent' },
  bill_printed: { icon: ReceiptText, tile: 'border-warn-fill bg-warn-soft text-warn', chair: 'bg-warn-fill' },
};

/** Badge tone and icon of a line by kitchen status. */
export const LINE_LOOK: Record<LineStatus, { tone: Tone; icon: LucideIcon }> = {
  draft: { tone: 'accent', icon: PencilLine },
  sent: { tone: 'info', icon: Send },
  preparing: { tone: 'warn', icon: Flame },
  ready: { tone: 'good', icon: BellRing },
  served: { tone: 'neutral', icon: CheckCheck },
  void: { tone: 'bad', icon: Ban },
};

/* --------------------------------- timers --------------------------------- */

/** `mm:ss` (or `h:mm:ss`) since an instant. The parent passes its ticking `now`. */
export function Elapsed({ since, now, className }: { since: ISODateTime; now: number; className?: string }) {
  return <span className={cn('num', className)}>{formatElapsed(secondsSince(since, now))}</span>;
}

/* ------------------------------- count pills ------------------------------ */

const PILL_LOOK = {
  accent: 'border-accent/40 bg-surface text-accent-ink',
  good: 'border-good/40 bg-good-soft text-good',
  warn: 'border-warn/40 bg-warn-soft text-warn',
} as const;

/** A small icon + number marker (lines not sent, lines ready at the pass). `label` is what a screen reader hears. */
export function CountPill({ icon: Icon, count, tone, label, className }: { icon: LucideIcon; count: number; tone: keyof typeof PILL_LOOK; label: string; className?: string }) {
  return (
    <span title={label} className={cn('inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-1.5 text-[15px] leading-none font-semibold', PILL_LOOK[tone], className)}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="num" aria-hidden="true">
        {count}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** The same marker without its number: a dot that fits on the corner of a table on the floor map. */
export function MarkDot({ icon: Icon, tone, label, className }: { icon: LucideIcon; tone: keyof typeof PILL_LOOK; label?: string; className?: string }) {
  return (
    <span title={label} aria-hidden="true" className={cn('grid size-5 shrink-0 place-items-center rounded-full border', PILL_LOOK[tone], className)}>
      <Icon className="size-3" />
    </span>
  );
}

/* ------------------------------ touch confirm ----------------------------- */

export interface TouchConfirmProps {
  open: boolean;
  title: ReactNode;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmation of a destructive step with 56px buttons — the kit's `ConfirmDialog` has desktop-size buttons,
 * too small for a till. Same behaviour: Escape and the backdrop cancel, the safe choice comes first.
 */
export function TouchConfirm({ open, title, message, confirmLabel, cancelLabel, onConfirm, onCancel }: TouchConfirmProps) {
  const { tr } = useI18n();
  return (
    <Modal
      open={open}
      onClose={onCancel}
      size="sm"
      className="max-w-md"
      title={
        <span className="flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-bad-soft text-bad">
            <TriangleAlert className="size-[18px]" aria-hidden="true" />
          </span>
          {title}
        </span>
      }
      footer={
        <div className="grid w-full grid-cols-2 gap-2">
          <Button size="touch" data-autofocus="" onClick={onCancel} className="px-3">
            {cancelLabel ?? tr(common.cancel)}
          </Button>
          <Button size="touch" variant="danger" onClick={onConfirm} className="px-3">
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <p className="text-base text-ink-2">{message}</p>
    </Modal>
  );
}
