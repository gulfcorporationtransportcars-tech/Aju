/**
 * Pieces shared by the checkout dialogs: the manager-PIN approval, reason chips, the amount keypad, the totals
 * block, the order heading and the "no open shift" notice.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Banknote, CreditCard, Delete, ShieldCheck, Smartphone, Vault, type LucideIcon } from 'lucide-react';
import { approvalPinLockSecondsRemaining, useHasRole } from '@/core/auth';
import { formatNumber } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useVat } from '@/core/settings';
import type { Msg } from '@/core/types';
import { Alert, Button, cn, Field, Input, LinkButton, Money, PinPad } from '@/core/ui';
import {
  errorMessage,
  ORDER_MODE_LABELS,
  RESTAURANT_ROLES,
  rc,
  type Order,
  type OrderDiscount,
  type OrderTotals,
  type PaymentMethod,
  type RestaurantError,
} from '@/sectors/restaurant/data';
import { MODE_ICON } from '../components/bits';
import { orderIdentity } from '../components/OrderCard';
import type { CountForms } from '../lib';
import type { KeypadKey } from './lib';
import { m } from './messages';

/* --------------------------------- words ---------------------------------- */

export const TENDER_ICON: Record<PaymentMethod, LucideIcon> = { cash: Banknote, card: CreditCard, delivery_app: Smartphone };

export const BILL_FORMS: CountForms = {
  en: { one: 'bill', other: 'bills' },
  ar: { one: 'فاتورة واحدة', two: 'فاتورتين', few: 'فواتير', many: 'فاتورة' },
};

export const GUEST_FORMS_GEN: CountForms = {
  en: { one: 'guest', other: 'guests' },
  ar: { one: 'ضيف واحد', two: 'ضيفين', few: 'ضيوف', many: 'ضيفاً' },
};

/** `#12`, kept whole and left to right inside an Arabic sentence. */
export const ticketText = (order: Pick<Order, 'ticketNo'>): string => ltr(`#${order.ticketNo}`);

/** A percentage as printed in a sentence: `10%`, `12.5%`, kept whole in Arabic. */
export const pctText = (value: number): string => ltr(`${formatNumber(value, { maxDecimals: 2 })}%`);

/** The signed-in user approves discounts and voids without a PIN (restaurant manager or the group owner). */
export function useIsManager(): boolean {
  return useHasRole(RESTAURANT_ROLES.approve);
}

/* ----------------------------- order heading ------------------------------ */

/** Who or where the order is for, its type and ticket — the first line of every checkout dialog. */
export function OrderHeading({ order, tableLabel, className }: { order: Order; tableLabel: string | undefined; className?: string }) {
  const i18n = useI18n();
  const { tr } = i18n;
  const identity = orderIdentity(order, tableLabel, i18n);
  const ModeIcon = MODE_ICON[order.mode];
  return (
    <div className={cn('flex min-w-0 items-center gap-3', className)}>
      <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">
        <ModeIcon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 leading-snug">
        <span className="flex items-baseline gap-2">
          <span className={cn('min-w-0 truncate text-lg font-semibold text-ink', identity.primaryLtr && 'num')}>{identity.primary}</span>
          <span className="num shrink-0 text-base font-semibold text-ink-2">#{order.ticketNo}</span>
        </span>
        <span className="flex min-w-0 items-baseline gap-2 text-[15px] text-ink-2">
          <span className="shrink-0">{tr(ORDER_MODE_LABELS[order.mode])}</span>
          {identity.secondary ? <span className={cn('min-w-0 truncate', identity.secondaryLtr && 'num')}>{identity.secondary}</span> : null}
        </span>
      </span>
    </div>
  );
}

/* --------------------------------- totals --------------------------------- */

/** Subtotal, discount, VAT at the configured rate and the total of a bill. */
export function BillTotals({ totals, discount, className }: { totals: OrderTotals; discount?: Pick<OrderDiscount, 'kind' | 'value'> | null; className?: string }) {
  const { tr } = useI18n();
  const vat = useVat();
  const inclusive = vat.menuPricesIncludeVat && totals.ratePct > 0;
  const rate = formatNumber(totals.ratePct, { maxDecimals: 2 });
  return (
    <dl className={cn('flex flex-col gap-1 text-[15px]', className)} data-testid="checkout-totals">
      <Row label={tr(inclusive ? m.subtotalNet : m.subtotal)}>
        <Money value={totals.subtotal} plain />
      </Row>
      {totals.discount > 0 ? (
        <Row label={discount?.kind === 'percent' ? tr(m.discountPct, { pct: pctText(discount.value) }) : tr(m.discountRow)}>
          <Money value={-totals.discount} plain />
        </Row>
      ) : null}
      {totals.ratePct > 0 ? (
        <Row label={tr(common.vatPct, { rate })}>
          <Money value={totals.vat} plain />
        </Row>
      ) : null}
      <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-line pt-2">
        <dt className="text-lg font-semibold text-ink">
          {tr(m.total)} <span className="text-[15px] font-normal text-ink-2">{tr(common.omr)}</span>
        </dt>
        <dd className="text-2xl font-bold text-ink">
          <Money value={totals.total} plain />
        </dd>
      </div>
    </dl>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

/* ------------------------------ amount keypad ----------------------------- */

const KEYS: readonly KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];

/** Numeric keypad with 56px keys for amounts in rials (three decimals). Laid out 1 2 3 on top in both languages. */
export function AmountKeypad({ onKey, disabled = false, className }: { onKey: (key: KeypadKey) => void; disabled?: boolean; className?: string }) {
  const { tr } = useI18n();
  return (
    <div role="group" aria-label={tr(m.keypad)} dir="ltr" className={cn('grid grid-cols-3 gap-2', className)}>
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          disabled={disabled}
          onClick={() => onKey(key)}
          aria-label={key === 'back' ? tr(m.keyBack) : key === '.' ? tr(m.keyPoint) : undefined}
          data-testid={`keypad-${key === '.' ? 'dot' : key}`}
          className={cn(
            'flex h-14 touch-manipulation items-center justify-center rounded-xl border border-line bg-surface text-2xl font-semibold text-ink select-none',
            'transition-colors duration-100 not-disabled:hover:bg-canvas not-disabled:active:bg-sunken disabled:cursor-not-allowed disabled:opacity-50',
            key !== 'back' && 'num',
          )}
        >
          {key === 'back' ? <Delete className="size-6 text-ink-2" aria-hidden="true" /> : key}
        </button>
      ))}
    </div>
  );
}

/* --------------------------------- reasons -------------------------------- */

export interface ReasonPickerProps {
  value: string;
  onChange: (value: string) => void;
  presets: readonly Msg[];
  /** Shown under the field (a refusal, a missing reason). */
  error?: string | null;
}

/** Reason for a discount or a void: chips for the usual ones and a free-text field. */
export function ReasonPicker({ value, onChange, presets, error }: ReasonPickerProps) {
  const { tr } = useI18n();
  return (
    <div className="flex flex-col gap-2.5">
      <Field label={tr(rc.reason)} required error={error ?? undefined}>
        <Input inputSize="touch" value={value} maxLength={160} placeholder={tr(m.reasonPlaceholder)} onChange={(event) => onChange(event.target.value)} name="reason" data-testid="reason-input" />
      </Field>
      <div role="group" aria-label={tr(m.quickReasons)} className="flex flex-wrap gap-2">
        {presets.map((preset) => {
          const text = tr(preset);
          const chosen = value.trim() === text;
          return (
            <Button
              key={preset.en}
              size="lg"
              variant={chosen ? 'outline' : 'secondary'}
              aria-pressed={chosen}
              onClick={() => onChange(chosen ? '' : text)}
              className={cn('h-12 px-4 text-[15px]', chosen && 'border-accent bg-accent-soft text-accent-ink')}
              data-testid="reason-chip"
            >
              {text}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------- manager approval ---------------------------- */

/** Seconds left on the department's approval-PIN lock, counting down every second while it runs. */
export function useApprovalLock(): { seconds: number; refresh: () => number } {
  const [seconds, setSeconds] = useState(() => approvalPinLockSecondsRemaining('restaurant'));
  const refresh = () => {
    const left = approvalPinLockSecondsRemaining('restaurant');
    setSeconds(left);
    return left;
  };
  const running = seconds > 0;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setSeconds(approvalPinLockSecondsRemaining('restaurant')), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  return { seconds, refresh };
}

export interface ManagerApprovalProps {
  /**
   * Run the action with the PIN that was keyed. Return `null` when it went through, or the store's refusal: a
   * wrong or locked PIN is explained on the pad, any other code is the caller's to show.
   */
  onSubmit: (pin: string) => RestaurantError | null;
  /** The form is complete; until then the keys are inert and `waiting` says what is missing. */
  ready: boolean;
  waiting: string;
  className?: string;
}

/**
 * Manager approval by PIN for a cashier or a waiter. A wrong PIN is refused on the pad; after five wrong PINs in
 * the department, approval by PIN is locked for a minute and the countdown replaces the message.
 */
export function ManagerApproval({ onSubmit, ready, waiting, className }: ManagerApprovalProps) {
  const { tr } = useI18n();
  const lock = useApprovalLock();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);

  const complete = (pin: string) => {
    setBusy(true);
    // The check is instant; one frame lets the pad show that the PIN is being checked.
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
        } else setError(tr(errorMessage('invalid_pin')));
        return;
      }
      setError(null);
      setResetKey((key) => key + 1);
    }, 0);
  };

  const locked = lock.seconds > 0;
  return (
    <section aria-label={tr(rc.managerApproval)} className={cn('flex flex-col items-center gap-3 rounded-xl border border-line bg-canvas/60 p-4', className)} data-testid="manager-approval">
      <div className="flex w-full items-start gap-2.5">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent-ink" aria-hidden="true" />
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-ink">{tr(rc.managerApproval)}</h3>
          <p className="text-[15px] text-ink-2">{ready ? tr(m.askManagerPin) : waiting}</p>
        </div>
      </div>
      {locked ? (
        <div className="w-full" data-testid="pin-locked">
          <Alert tone="warn">{tr(m.pinLocked, { seconds: lock.seconds })}</Alert>
        </div>
      ) : null}
      <PinPad label={tr(rc.managerPin)} onComplete={complete} error={locked ? null : error} busy={busy} disabled={!ready || locked} resetKey={resetKey} />
    </section>
  );
}

/** Said beside the confirm button when a manager is signed in: no PIN, their own approval is recorded. */
export function ManagerNote({ className }: { className?: string }) {
  const { tr } = useI18n();
  return (
    <Alert tone="info" icon={ShieldCheck} className={className}>
      {tr(m.approveAsManager)}
    </Alert>
  );
}

/* --------------------------------- shift ---------------------------------- */

/** Payment needs an open shift: say so, and link cashiers and managers to the shift screen. */
export function NoShiftAlert({ className }: { className?: string }) {
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const mayOpen = useHasRole(RESTAURANT_ROLES.shift);
  return (
    <Alert
      tone="warn"
      icon={Vault}
      title={tr(m.noShiftTitle)}
      className={className}
      action={
        mayOpen ? (
          <LinkButton to={path('shift')} size="lg" variant="primary" className="h-12" testId="checkout-open-shift">
            {tr(m.openShift)}
          </LinkButton>
        ) : undefined
      }
    >
      {tr(mayOpen ? m.noShiftBody : m.noShiftAsk)}
    </Alert>
  );
}
