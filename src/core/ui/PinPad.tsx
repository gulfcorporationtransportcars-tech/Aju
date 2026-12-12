/**
 * Numeric PIN entry for touch screens (POS sign-in, manager override).
 *
 * ```tsx
 * <PinPad
 *   label={tr(m.enterPin)}
 *   error={error}
 *   onComplete={(pin) => {
 *     const result = signInWithPin(pin);
 *     if (!result.ok) setError(tr(m.wrongPin));
 *   }}
 * />
 * ```
 *
 * After `length` digits the pad calls `onComplete` once and locks. It unlocks
 * (and empties) when the parent reports an `error` or changes `resetKey`.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CircleAlert, Delete } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { cn } from './cn';
import { Spinner } from './feedback';

const m = defineMessages({
  pin: { en: 'PIN', ar: 'الرمز السري' },
  progress: { en: '{n} of {total} digits entered', ar: 'تم إدخال {n} من {total} أرقام' },
  backspace: { en: 'Delete last digit', ar: 'حذف آخر رقم' },
  clearAll: { en: 'Clear all digits', ar: 'مسح كل الأرقام' },
  checking: { en: 'Checking PIN…', ar: 'جارٍ التحقق من الرمز…' },
});

export interface PinPadProps {
  /** Number of digits; default 4. */
  length?: number;
  /** Called once when `length` digits have been entered. */
  onComplete: (pin: string) => void;
  /** Rejection message. Setting it empties the pad and shows the message. */
  error?: string | null;
  disabled?: boolean;
  /** The PIN is being checked: keys are inert and a spinner is shown. */
  busy?: boolean;
  /** Visible prompt above the dots, also the accessible name of the pad. */
  label?: string;
  /** Empties the pad whenever it changes. */
  resetKey?: string | number;
  size?: 'md' | 'lg';
  /** Focus the pad on mount so a hardware keyboard works straight away. */
  autoFocus?: boolean;
  className?: string;
}

const DIGIT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const KEY_BASE =
  'flex items-center justify-center rounded-xl border border-line bg-surface font-medium text-ink select-none ' +
  'transition-colors duration-100 touch-manipulation disabled:cursor-not-allowed disabled:opacity-50';
const KEY_LIVE = 'not-disabled:hover:bg-canvas not-disabled:active:bg-sunken';
const KEY_INERT = 'cursor-default opacity-60';

function shake(element: HTMLElement | null): void {
  if (!element || typeof element.animate !== 'function') return;
  if (typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.animate(
    [0, -8, 8, -6, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })),
    { duration: 360, easing: 'ease-out' },
  );
}

export function PinPad({
  length = 4,
  onComplete,
  error = null,
  disabled = false,
  busy = false,
  label,
  resetKey,
  size = 'md',
  autoFocus = false,
  className,
}: PinPadProps) {
  const { tr } = useI18n();
  const [digits, setDigits] = useState('');
  /** `onComplete` has been called and the pad is waiting for the verdict. */
  const [pending, setPending] = useState(false);
  /** The user started a new attempt, so the previous rejection message is hidden. */
  const [errorSeen, setErrorSeen] = useState(false);
  const [rejections, setRejections] = useState(0);

  // Source of truth between renders, so fast key presses never read a stale value.
  const entry = useRef('');
  const padRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<HTMLDivElement>(null);
  const lastError = useRef<string | null>(error);
  const lastResetKey = useRef(resetKey);

  const locked = disabled || busy || pending;

  const setEntry = (value: string) => {
    entry.current = value;
    setDigits(value);
  };

  // A rejection: the parent set a (new) error, or still reports one after an attempt completed.
  // Resolved before paint, so an instant rejection never flashes the locked state.
  useLayoutEffect(() => {
    const changed = lastError.current !== error;
    lastError.current = error;
    if (!error) return;
    if (changed || (pending && !busy)) {
      entry.current = '';
      setDigits('');
      setPending(false);
      setErrorSeen(false);
      setRejections((count) => count + 1);
      shake(dotsRef.current);
    }
  }, [error, pending, busy]);

  useLayoutEffect(() => {
    if (lastResetKey.current === resetKey) return;
    lastResetKey.current = resetKey;
    entry.current = '';
    setDigits('');
    setPending(false);
  }, [resetKey]);

  useEffect(() => {
    if (autoFocus) padRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const pressDigit = (digit: string) => {
    if (locked || entry.current.length >= length) return;
    const next = entry.current + digit;
    setEntry(next);
    setErrorSeen(true);
    if (next.length === length) {
      setPending(true);
      onComplete(next);
    }
  };

  const backspace = () => {
    if (locked || entry.current.length === 0) return;
    setEntry(entry.current.slice(0, -1));
  };

  const clear = () => {
    if (locked || entry.current.length === 0) return;
    setEntry('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      pressDigit(event.key);
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      backspace();
    } else if ((event.key === 'Escape' || event.key === 'Delete') && entry.current.length > 0 && !locked) {
      // Escape empties the pad first; with nothing entered it is left for an enclosing dialog.
      event.preventDefault();
      event.stopPropagation();
      clear();
    }
  };

  const large = size === 'lg';
  // `busy` and `pending` keep the keys focusable (so the keyboard keeps working afterwards) but inert.
  const inert = busy || pending;
  const keyClass = cn(KEY_BASE, inert ? KEY_INERT : KEY_LIVE, large ? 'h-20 text-3xl' : 'h-16 text-2xl');
  const showError = Boolean(error) && !errorSeen;
  const padLabel = label ?? tr(m.pin);

  return (
    <div
      ref={padRef}
      role="group"
      aria-label={padLabel}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className={cn('mx-auto flex w-full flex-col items-center outline-none', large ? 'max-w-xs' : 'max-w-[17rem]', className)}
    >
      {label ? <p className={cn('text-center font-medium text-ink', large ? 'text-lg' : 'text-base')}>{label}</p> : null}

      <div ref={dotsRef} dir="ltr" aria-hidden="true" className={cn('flex items-center justify-center gap-3', label ? 'mt-4' : '', large ? 'h-6' : 'h-5')}>
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            data-filled={index < digits.length || undefined}
            className={cn(
              'rounded-full border-2 transition-colors duration-100',
              large ? 'size-4' : 'size-3.5',
              // Empty dots say how many digits are expected, so their outline must be easy to see in both themes.
              index < digits.length ? 'border-ink bg-ink' : showError ? 'border-bad' : 'border-ink-3',
            )}
          />
        ))}
      </div>
      <p className="sr-only" aria-live="polite">
        {busy ? tr(m.checking) : tr(m.progress, { n: digits.length, total: length })}
      </p>

      <div className="mt-2 flex min-h-7 items-center justify-center text-sm">
        {busy ? (
          <Spinner size="sm" label={tr(m.checking)} />
        ) : showError ? (
          <p key={rejections} role="alert" className="flex items-center gap-1.5 text-center font-medium text-bad">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}
      </div>

      {/* The key grid is always laid out left-to-right: 1 2 3 on the top row in both languages. */}
      <div dir="ltr" className={cn('mt-2 grid w-full grid-cols-3', large ? 'gap-3' : 'gap-2')}>
        {DIGIT_KEYS.map((digit) => (
          <button
            key={digit}
            type="button"
            data-testid={`pin-key-${digit}`}
            disabled={disabled}
            aria-disabled={inert || undefined}
            onClick={() => pressDigit(digit)}
            className={cn(keyClass, 'num')}
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          data-testid="pin-key-clear"
          aria-label={tr(m.clearAll)}
          disabled={disabled}
          aria-disabled={inert || undefined}
          onClick={clear}
          className={cn(keyClass, large ? 'text-base' : 'text-sm', 'text-ink-2')}
        >
          {tr(common.clear)}
        </button>
        <button
          type="button"
          data-testid="pin-key-0"
          disabled={disabled}
          aria-disabled={inert || undefined}
          onClick={() => pressDigit('0')}
          className={cn(keyClass, 'num')}
        >
          0
        </button>
        <button
          type="button"
          data-testid="pin-key-back"
          aria-label={tr(m.backspace)}
          disabled={disabled}
          aria-disabled={inert || undefined}
          onClick={backspace}
          className={cn(keyClass, 'text-ink-2')}
        >
          <Delete className={large ? 'size-7' : 'size-6'} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
