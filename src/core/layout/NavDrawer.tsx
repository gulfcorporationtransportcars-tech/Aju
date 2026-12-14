/**
 * The navigation rail as a slide-in drawer (screens under 1024px, and
 * fullscreen routes such as the POS). It keeps the rail's own indigo surface,
 * which is why it is not the kit `Drawer`. Modal behaviour: focus moves in and
 * is kept in, Escape and the backdrop close it, focus returns to the menu
 * button. The shell marks the page behind it `inert` while it is open.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useEscapeKey } from '../lib/hooks';
import { cn } from '../ui';

const EXIT_MS = 180;

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function prefersReducedMotion(): boolean {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Keeps the drawer mounted for a moment after it closes so it can slide out. */
function usePresence(open: boolean): { present: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    if (prefersReducedMotion()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);
  return { present: open || mounted, closing: !open && mounted };
}

export interface NavDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the drawer. */
  label: string;
  children: ReactNode;
}

export function NavDrawer({ open, onClose, label, children }: NavDrawerProps) {
  const { present, closing } = usePresence(open);
  const panelRef = useRef<HTMLDivElement>(null);

  useEscapeKey(onClose, open);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    (panel?.querySelector<HTMLElement>('[aria-current="page"]') ?? panel)?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      const focusWasInside = !active || active === document.body || (panel?.contains(active) ?? false);
      if (focusWasInside && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!present) return null;

  const keepFocusInside = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const panel = event.currentTarget;
    const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="no-print fixed inset-0 z-40 flex">
      <div
        aria-hidden="true"
        onClick={onClose}
        className={cn('absolute inset-0 bg-(--overlay) backdrop-blur-[6px] transition-opacity duration-[220ms] ease-lux starting:opacity-0', closing && 'opacity-0')}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        inert={closing || undefined}
        onKeyDown={keepFocusInside}
        className={cn(
          'relative h-full w-72 max-w-[85vw] shadow-overlay outline-none transition-transform duration-[220ms] ease-lux',
          'ltr:starting:-translate-x-full rtl:starting:translate-x-full',
          closing && 'ltr:-translate-x-full rtl:translate-x-full',
        )}
      >
        {children}
      </div>
    </div>
  );
}
