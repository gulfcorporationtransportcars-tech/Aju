/**
 * Manager approval by PIN, one way for the whole café: discounts, voids and refunds at the till and in the orders
 * register, and forcing a shift close. A signed-in manager approves without it (the store checks the role).
 */
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { approvalPinLockSecondsRemaining, checkManagerPin } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, cn, PinPad } from '@/core/ui';
import { errorMessage, rc, type RestaurantError } from '@/sectors/restaurant/data';
import { approval } from './messages';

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
    // On the device the check is instant (one frame lets the pad show that the PIN is being checked); on the office
    // server the server checks the PIN first, and the action then finds the approval.
    void checkManagerPin('restaurant', pin).then((check) => {
      if (check === 'network') {
        setBusy(false);
        setError(tr(common.serverNoAnswer));
        setResetKey((key) => key + 1);
        return;
      }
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
    });
  };

  const locked = lock.seconds > 0;
  return (
    <section aria-label={tr(rc.managerApproval)} className={cn('flex flex-col items-center gap-3 rounded-xl border border-line bg-canvas/60 p-4', className)} data-testid="manager-approval">
      <div className="flex w-full items-start gap-2.5">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent-ink" aria-hidden="true" />
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-ink">{tr(rc.managerApproval)}</h3>
          <p className="text-[15px] text-ink-2">{ready ? tr(approval.askManagerPin) : waiting}</p>
        </div>
      </div>
      {locked ? (
        <div className="w-full" data-testid="pin-locked">
          <Alert tone="warn">{tr(approval.pinLocked, { seconds: lock.seconds })}</Alert>
        </div>
      ) : null}
      <PinPad label={tr(rc.managerPin)} onComplete={complete} error={locked ? null : error} busy={busy} disabled={!ready || locked} resetKey={resetKey} />
    </section>
  );
}
