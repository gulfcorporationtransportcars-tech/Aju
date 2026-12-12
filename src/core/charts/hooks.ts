/** Hooks shared by the charts: responsive width and the hover / keyboard "active mark". */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

/** Width used where the container cannot be measured (no ResizeObserver, e.g. a non-browser renderer). */
const FALLBACK_WIDTH = 640;

/**
 * Track the content width of a container so a chart can fill it. Returns a
 * callback ref for the container, its width in whole CSS pixels (0 until
 * measured) and the element itself.
 */
export function useChartWidth<T extends HTMLElement = HTMLDivElement>(): [(element: T | null) => void, number, T | null] {
  const [element, setElement] = useState<T | null>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    if (!element) return;
    const apply = (value: number) => {
      const next = Math.max(0, Math.floor(value));
      setWidth((previous) => (previous === next ? previous : next));
    };
    const measured = element.getBoundingClientRect().width;
    if (typeof ResizeObserver === 'undefined') {
      apply(measured || FALLBACK_WIDTH);
      return;
    }
    apply(measured);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) apply(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return [setElement, width, element];
}

export interface ActiveMark {
  /** Index of the hovered / focused mark. */
  index: number;
  via: 'pointer' | 'keyboard';
  /** Viewport position of the chart's top-left corner when the mark became active. */
  originX: number;
  originY: number;
}

export interface ActiveMarkOptions {
  /** Number of marks that can be active. */
  count: number;
  /** Arrow-key traversal: return the next index for a key, or `undefined` to ignore it. */
  navigate: (key: string, index: number) => number | undefined;
  /** Enter / Space on the active mark. */
  onActivate?: (index: number) => void;
}

/**
 * One "active mark" per chart, driven by the pointer or by the keyboard, so
 * hover and focus show the same tooltip. The chart element itself takes focus
 * and the arrow keys walk its marks; Home / End jump, Escape dismisses.
 */
export function useActiveMark<E extends Element = SVGSVGElement>({ count, navigate, onActivate }: ActiveMarkOptions) {
  const ref = useRef<E | null>(null);
  const [state, setState] = useState<ActiveMark | null>(null);
  const active = state && state.index < count ? state : null;
  const isActive = active !== null;

  const clear = useCallback(() => setState(null), []);

  const activate = useCallback((index: number, via: ActiveMark['via']) => {
    const rect = ref.current?.getBoundingClientRect();
    const originX = rect?.left ?? 0;
    const originY = rect?.top ?? 0;
    setState((previous) =>
      previous && previous.index === index && previous.via === via && previous.originX === originX && previous.originY === originY
        ? previous
        : { index, via, originX, originY },
    );
  }, []);

  // A fixed-position tooltip goes stale when the page moves. A pointer tooltip is dismissed (the
  // pointer is no longer over that mark); a keyboard tooltip follows its chart, so tabbing to a
  // chart below the fold — which scrolls it into view — does not wipe what focus just showed.
  // A tap elsewhere dismisses a touch tooltip.
  useEffect(() => {
    if (!isActive) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) clear();
    };
    const follow = () =>
      setState((previous) => {
        if (!previous || previous.via !== 'keyboard') return null;
        const rect = ref.current?.getBoundingClientRect();
        if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) return null;
        return previous.originX === rect.left && previous.originY === rect.top ? previous : { ...previous, originX: rect.left, originY: rect.top };
      });
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('resize', follow);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', follow);
    };
  }, [isActive, clear]);

  const onKeyDown = (event: KeyboardEvent<E>) => {
    if (count === 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const current = active?.index ?? -1;
    let next: number | undefined;
    if (event.key === 'Escape') {
      if (active) {
        event.stopPropagation();
        clear();
      }
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (active && onActivate) {
        event.preventDefault();
        onActivate(active.index);
      }
      return;
    }
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    else if (event.key.startsWith('Arrow')) next = current < 0 ? 0 : navigate(event.key, current);
    if (next === undefined) return;
    event.preventDefault();
    activate(Math.min(count - 1, Math.max(0, next)), 'keyboard');
  };

  const onFocus = (event: FocusEvent<E>) => {
    if (count === 0 || active) return;
    let keyboard = true;
    try {
      keyboard = event.currentTarget.matches(':focus-visible');
    } catch {
      keyboard = true;
    }
    if (keyboard) activate(0, 'keyboard');
  };

  const onPointerLeave = (event: ReactPointerEvent<E>) => {
    if (event.pointerType !== 'touch') clear();
  };

  return {
    ref,
    active,
    activate,
    clear,
    /** Spread on the focusable chart element. */
    handlers: { onKeyDown, onFocus, onBlur: clear, onPointerLeave, onPointerCancel: clear },
  };
}

/** Arrow-key traversal along one axis. Left / Right follow the visual order, so they swap in RTL. */
export function linearNavigation(axis: 'x' | 'y', isRTL: boolean): (key: string, index: number) => number | undefined {
  return (key, index) => {
    if (axis === 'x') {
      if (key === 'ArrowRight') return index + (isRTL ? -1 : 1);
      if (key === 'ArrowLeft') return index + (isRTL ? 1 : -1);
      return undefined;
    }
    if (key === 'ArrowDown') return index + 1;
    if (key === 'ArrowUp') return index - 1;
    return undefined;
  };
}
