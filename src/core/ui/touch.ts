/**
 * Touch screens. While a component that calls `useTouchUi()` is mounted, `<html>` carries
 * `data-touch-ui`, and the kit lifts its small print and small controls to the touch floor
 * (text 15px, targets 48px): dialog titles and close buttons, confirm buttons, toasts, field
 * labels and hints, badges, empty states and alerts. Screens use the `touch-ui:` variant for
 * their own adjustments. The workspace shell turns it on for fullscreen routes (POS, kitchen
 * display); a touch screen that is not fullscreen calls it itself.
 */
import { useEffect } from 'react';

let holders = 0;

export function useTouchUi(active = true): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    holders += 1;
    document.documentElement.setAttribute('data-touch-ui', '');
    return () => {
      holders -= 1;
      if (holders === 0) document.documentElement.removeAttribute('data-touch-ui');
    };
  }, [active]);
}
