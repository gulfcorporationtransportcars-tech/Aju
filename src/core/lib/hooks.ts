/** Shared React hooks used by the UI kit, the shell and sector screens. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { COMPANY } from '../company';
import { useSettings } from '../settings';

/**
 * `Date.now()` that re-renders the component on an interval (default every second).
 * Use it for clocks, elapsed timers and "minutes ago" labels. The timer is cleared on unmount.
 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), Math.max(50, intervalMs));
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Whether a CSS media query currently matches, e.g. `useMediaQuery('(min-width: 1024px)')`. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', notify);
      return () => list.removeEventListener('change', notify);
    },
    [query],
  );
  const getSnapshot = useCallback(
    () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false),
    [query],
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

/** The value, delayed until it has stopped changing for `delayMs` (default 250 ms). For search boxes. */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/** Open / closed state for modals, drawers and menus. The callbacks are stable. */
export function useDisclosure(initial = false): { open: boolean; show: () => void; hide: () => void; toggle: () => void } {
  const [open, setOpen] = useState(initial);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((current) => !current), []);
  return useMemo(() => ({ open, show, hide, toggle }), [open, show, hide, toggle]);
}

/** Keep the latest callback in a ref so listeners never need to be re-attached. */
function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}

/**
 * Call `handler` when Escape is pressed anywhere in the document and nothing closer to the
 * key press has used it: a control that handled Escape, or an open modal, drawer, menu or
 * listbox of the UI kit, takes it first.
 */
export function useEscapeKey(handler: () => void, enabled = true): void {
  const latest = useLatest(handler);
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) latest.current();
    };
    // On `window`, the last stop of the event: the kit's overlays listen on `document` and
    // mark the Escape they consume, whichever of the two was mounted first.
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, latest]);
}

/** After a touch, browsers also send a compatibility `mousedown` for the same tap, up to this long later. */
const TOUCH_MOUSE_GAP_MS = 800;

/**
 * Call `handler` when a mouse press or a touch lands outside the referenced element.
 * One tap is one call: the `mousedown` a browser sends after a touch is ignored.
 * A press inside one of the kit's overlays (a menu, a listbox, a dialog, a toast) that is
 * drawn above the element does not count as outside: it belongs to whatever opened it.
 */
export function useClickOutside(ref: RefObject<HTMLElement | null>, handler: () => void, enabled = true): void {
  const latest = useLatest(handler);
  useEffect(() => {
    if (!enabled) return;
    let touchedAt = Number.NEGATIVE_INFINITY;
    const onPress = (event: Event) => {
      if (event.type === 'touchstart') touchedAt = event.timeStamp;
      else if (event.timeStamp - touchedAt < TOUCH_MOUSE_GAP_MS) return;
      const element = ref.current;
      const target = event.target;
      if (!element || !(target instanceof Node) || element.contains(target)) return;
      const overlay = target instanceof Element ? target.closest('[data-overlay-root]') : null;
      if (overlay && !overlay.contains(element)) return;
      latest.current();
    };
    document.addEventListener('mousedown', onPress);
    document.addEventListener('touchstart', onPress, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onPress);
      document.removeEventListener('touchstart', onPress);
    };
  }, [enabled, latest, ref]);
}

/**
 * Set the browser tab title while the component is mounted: `"<title> | <company short name>"`
 * in the current language. The previous title is restored on unmount.
 */
export function useDocumentTitle(title: string): void {
  const lang = useSettings((s) => s.lang);
  useEffect(() => {
    const previous = document.title;
    const company = lang === 'ar' ? COMPANY.shortName_ar : COMPANY.shortName_en;
    const page = title.trim();
    document.title = page ? `${page} | ${company}` : company;
    return () => {
      document.title = previous;
    };
  }, [title, lang]);
}
