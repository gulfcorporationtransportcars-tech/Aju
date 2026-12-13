/**
 * A dialog that turns into its own confirmation puts a new button where the
 * submit button was, and may put the backdrop where the dialog was. The second
 * click of a double click would then press that button, or close the dialog, at
 * once — for a new account that dismisses sign-in details shown only once.
 *
 * `arm()` when the confirmation appears. `accepts(event)` then refuses:
 *  - a click that continues a double click (`detail` counts the clicks of one gesture, whatever the
 *    system's double-click interval);
 *  - for a moment after `arm()`, a close without a pointer click of its own (backdrop, Escape, a held
 *    Enter key).
 * An ordinary single click on the confirmation's buttons is answered at once.
 */
import { useCallback, useMemo, useRef } from 'react';

/** Longer than the default double-click interval of desktop systems (500 ms). */
export const CONFIRMATION_SETTLE_MS = 600;

export interface ClickGuard {
  arm: () => void;
  accepts: (event?: { detail: number }) => boolean;
}

export function useClickGuard(ms: number = CONFIRMATION_SETTLE_MS): ClickGuard {
  const armedAt = useRef<number | null>(null);
  const arm = useCallback(() => {
    armedAt.current = performance.now();
  }, []);
  const accepts = useCallback(
    (event?: { detail: number }) => {
      if (event && event.detail > 0) return event.detail === 1;
      return armedAt.current === null || performance.now() - armedAt.current >= ms;
    },
    [ms],
  );
  return useMemo(() => ({ arm, accepts }), [arm, accepts]);
}
