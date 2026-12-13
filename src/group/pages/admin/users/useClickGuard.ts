/**
 * A dialog that turns into its own confirmation puts a new button where the
 * submit button was. The second click of a double click (or a held Enter key)
 * would then press it at once — for a new account that dismisses sign-in
 * details shown only once. `arm()` when the confirmation appears; `ready()`
 * is false for a moment after, and the confirmation's buttons ignore clicks
 * until then.
 */
import { useCallback, useMemo, useRef } from 'react';

/** Longer than the double-click interval of every desktop system (500 ms by default). */
export const CONFIRMATION_SETTLE_MS = 600;

export function useClickGuard(ms: number = CONFIRMATION_SETTLE_MS): { arm: () => void; ready: () => boolean } {
  const armedAt = useRef<number | null>(null);
  const arm = useCallback(() => {
    armedAt.current = performance.now();
  }, []);
  const ready = useCallback(() => armedAt.current === null || performance.now() - armedAt.current >= ms, [ms]);
  return useMemo(() => ({ arm, ready }), [arm, ready]);
}
