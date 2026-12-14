/**
 * Modal overlays: `Modal` (centred dialog / bottom sheet on phones), `Drawer`
 * (side panel from the inline end) and `ConfirmDialog`.
 *
 * All three render in a portal on `document.body`, carry the active
 * `data-sector` so accent tokens keep working, trap focus, close on Escape,
 * restore focus to the element that opened them and lock page scrolling.
 * Overlays nest: only the topmost one reacts to Escape and Tab.
 *
 * ```tsx
 * <Modal open={open} onClose={close} title={tr(m.newTrip)} footer={<Button variant="primary">{tr(common.save)}</Button>}>
 *   <Field label={tr(m.plate)}><Input /></Field>
 * </Modal>
 * ```
 */
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { TriangleAlert, X } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Button, IconButton } from './Button';
import { cn } from './cn';

/* -------------------------------------------------------------------------- */
/* Portal + sector accent                                                      */
/* -------------------------------------------------------------------------- */

/**
 * The workspace shell provides its sector here so overlays (which render
 * outside the shell's DOM subtree) still receive the department accent.
 * Without a provider the nearest `[data-sector]` in the document is used.
 */
export const OverlaySectorContext = createContext<string | null>(null);

/** Sector whose accent an overlay should carry: context first, DOM lookup as fallback. */
export function useOverlaySector(): string | undefined {
  const fromContext = useContext(OverlaySectorContext);
  if (fromContext) return fromContext;
  if (typeof document === 'undefined') return undefined;
  return document.querySelector('[data-sector]:not([data-overlay-root])')?.getAttribute('data-sector') ?? undefined;
}

/**
 * Portal root on `document.body` for anything that floats above the page.
 * `floating` marks light popups (menus, listboxes, toasts) that may hold focus
 * while a modal is open without being pulled back by its focus trap.
 */
export function OverlayPortal({ children, floating = false }: { children: ReactNode; floating?: boolean }) {
  const sector = useOverlaySector();
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div data-overlay-root="" data-overlay-floating={floating ? '' : undefined} data-sector={sector} className="no-print">
      <OverlaySectorContext.Provider value={sector ?? null}>{children}</OverlaySectorContext.Provider>
    </div>,
    document.body,
  );
}

/* -------------------------------------------------------------------------- */
/* Overlay stack: Escape, focus trap and scroll lock for the topmost overlay    */
/* -------------------------------------------------------------------------- */

interface OverlayEntry {
  panel: () => HTMLElement | null;
  onEscape: () => void;
  /** A drawer sits at the inline end; toasts then move to the inline start, clear of its header. */
  kind: 'modal' | 'drawer';
}

/** `data-overlay-open` on <html> names the kind of the topmost overlay (the toast region reads it). */
function markOverlayKind(): void {
  const top = overlayStack[overlayStack.length - 1];
  if (top) document.documentElement.setAttribute('data-overlay-open', top.kind);
  else document.documentElement.removeAttribute('data-overlay-open');
}

const overlayStack: OverlayEntry[] = [];
let releaseScrollLock: (() => void) | null = null;

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

function isVisible(element: HTMLElement): boolean {
  if (element.closest('[hidden], [inert]')) return false;
  // Not available in every engine (or in jsdom) — assume visible when it cannot be checked.
  return typeof element.checkVisibility === 'function' ? element.checkVisibility() : true;
}

function focusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isVisible);
}

function topOverlay(): OverlayEntry | undefined {
  return overlayStack[overlayStack.length - 1];
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  const top = topOverlay();
  if (!top) return;

  if (event.key === 'Escape') {
    if (event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    top.onEscape();
    return;
  }

  if (event.key !== 'Tab') return;
  const panel = top.panel();
  if (!panel) return;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (active && !panel.contains(active) && active.closest('[data-overlay-floating]')) return;

  const focusable = focusableWithin(panel);
  if (focusable.length === 0) {
    event.preventDefault();
    panel.focus({ preventScroll: true });
    return;
  }
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (!active || !panel.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && (active === first || active === panel)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/** Focus that lands behind the topmost overlay (e.g. after tabbing back from the browser chrome) is pulled back in. */
function handleDocumentFocusIn(event: FocusEvent): void {
  const panel = topOverlay()?.panel();
  const target = event.target;
  if (!panel || !(target instanceof HTMLElement)) return;
  if (panel.contains(target) || target.closest('[data-overlay-floating]')) return;
  (focusableWithin(panel)[0] ?? panel).focus({ preventScroll: true });
}

function lockPageScroll(): () => void {
  const root = document.documentElement;
  const previous = { overflow: root.style.overflow, gutter: root.style.scrollbarGutter };
  // Keep the scrollbar gutter so the page behind does not shift sideways.
  const hasScrollbar = window.innerWidth > root.clientWidth;
  root.style.overflow = 'hidden';
  if (hasScrollbar) root.style.scrollbarGutter = 'stable';
  return () => {
    root.style.overflow = previous.overflow;
    root.style.scrollbarGutter = previous.gutter;
  };
}

function registerOverlay(entry: OverlayEntry): () => void {
  overlayStack.push(entry);
  if (overlayStack.length === 1) {
    document.addEventListener('keydown', handleDocumentKeyDown);
    document.addEventListener('focusin', handleDocumentFocusIn);
    releaseScrollLock = lockPageScroll();
  }
  // Toasts move to the top while a dialog or drawer is open, so they never cover its action row.
  markOverlayKind();
  return () => {
    const index = overlayStack.indexOf(entry);
    if (index >= 0) overlayStack.splice(index, 1);
    if (overlayStack.length === 0) {
      document.removeEventListener('keydown', handleDocumentKeyDown);
      document.removeEventListener('focusin', handleDocumentFocusIn);
      releaseScrollLock?.();
      releaseScrollLock = null;
    }
    markOverlayKind();
  };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const EXIT_MS = 200;

/** Keeps an overlay mounted for a moment after `open` turns false so it can fade out. */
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

/** Registers the overlay, moves focus in on open and restores it on close. */
function useOverlayFocus(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  onEscape: () => void,
  initialFocusRef?: RefObject<HTMLElement | null>,
  kind: OverlayEntry['kind'] = 'modal',
): void {
  const onEscapeRef = useRef(onEscape);
  const initialFocus = useRef(initialFocusRef);
  const restoreRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);

  // Remember what had focus before anything inside the overlay (e.g. an autoFocus input) takes it.
  if (open && !wasOpen.current && typeof document !== 'undefined') {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  wasOpen.current = open;

  useEffect(() => {
    onEscapeRef.current = onEscape;
    initialFocus.current = initialFocusRef;
  });

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const unregister = registerOverlay({ panel: () => panelRef.current, onEscape: () => onEscapeRef.current(), kind });

    if (panel && !panel.contains(document.activeElement)) {
      const body = panel.querySelector<HTMLElement>('[data-overlay-body]');
      const target =
        initialFocus.current?.current ??
        panel.querySelector<HTMLElement>('[data-autofocus]') ??
        (body ? focusableWithin(body)[0] : undefined) ??
        panel;
      target.focus({ preventScroll: true });
    }

    return () => {
      unregister();
      // Not cleared here: StrictMode re-runs this effect on mount, and the second run must
      // still know where focus came from. The next open overwrites it.
      const restore = restoreRef.current;
      const active = document.activeElement;
      const focusWasInside = !active || active === document.body || (panel?.contains(active) ?? false);
      if (focusWasInside && restore?.isConnected) restore.focus({ preventScroll: true });
    };
  }, [open, panelRef, kind]);
}

/* -------------------------------------------------------------------------- */
/* Shared dialog chrome                                                        */
/* -------------------------------------------------------------------------- */

interface DialogShellProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  dismissible: boolean;
  closeDisabled?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  kind?: OverlayEntry['kind'];
  /** Classes of the full-screen backdrop, which also positions the panel. */
  backdropClassName: string;
  panelClassName: string;
  /** Extra panel classes while it animates out. */
  closingClassName: string;
}

function DialogShell({
  open,
  onClose,
  title,
  description,
  icon,
  footer,
  children,
  dismissible,
  closeDisabled = false,
  initialFocusRef,
  kind = 'modal',
  backdropClassName,
  panelClassName,
  closingClassName,
}: DialogShellProps) {
  const { tr } = useI18n();
  const { present, closing } = usePresence(open);
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();
  const descriptionId = useId();

  useOverlayFocus(
    open,
    panelRef,
    () => {
      if (dismissible) onClose();
    },
    initialFocusRef,
    kind,
  );

  if (!present) return null;

  const hasBody = children !== undefined && children !== null && children !== false;
  const hasDescription = description !== undefined && description !== null && description !== false;

  // A click only dismisses when it both starts and ends on the backdrop (not a text selection dragged out of the panel).
  const onBackdropPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    pressedBackdrop.current = event.target === event.currentTarget;
  };
  const onBackdropClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const startedOnBackdrop = pressedBackdrop.current;
    pressedBackdrop.current = false;
    if (dismissible && startedOnBackdrop && event.target === event.currentTarget) onClose();
  };

  return (
    <OverlayPortal>
      <div
        // A tinted backdrop without backdrop-filter: blurring the whole viewport behind a dialog is
        // recomputed every frame and slowed the dialog's own updates noticeably on modest machines.
        data-overlay-backdrop=""
        aria-hidden={closing || undefined}
        className={cn(
          'fixed inset-0 z-50 flex bg-(--overlay) transition-opacity duration-[220ms] ease-lux starting:opacity-0',
          closing && 'pointer-events-none opacity-0',
          backdropClassName,
        )}
        onPointerDown={onBackdropPointerDown}
        onClick={onBackdropClick}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={hasDescription ? descriptionId : undefined}
          tabIndex={-1}
          inert={closing || undefined}
          className={cn(
            'flex min-h-0 w-full flex-col border border-line bg-raised text-ink shadow-overlay outline-none transition duration-[220ms] ease-lux',
            panelClassName,
            closing && closingClassName,
          )}
        >
          <header className={cn('flex items-start gap-3 px-6 pt-5', hasBody ? 'border-b border-line pb-4' : 'pb-2')}>
            {icon}
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 id={titleId} className="text-[17px] font-semibold text-ink touch-ui:text-lg">
                {title}
              </h2>
              {hasDescription ? (
                <p id={descriptionId} className="mt-1 text-sm text-ink-3 touch-ui:text-[15px]">
                  {description}
                </p>
              ) : null}
            </div>
            <IconButton
              icon={X}
              label={tr(common.close)}
              size="sm"
              onClick={onClose}
              disabled={closeDisabled}
              className="-me-1.5 shrink-0 touch-ui:size-12"
            />
          </header>
          {hasBody ? (
            <div data-overlay-body="" className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
              {children}
            </div>
          ) : null}
          {footer ? (
            <footer
              className={cn(
                'flex flex-wrap items-center justify-end gap-2 px-6 py-4',
                hasBody ? 'border-t border-line bg-surface/60' : 'pt-3 pb-5',
              )}
            >
              {footer}
            </footer>
          ) : null}
        </div>
      </div>
    </OverlayPortal>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal                                                                       */
/* -------------------------------------------------------------------------- */

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

/** md / lg / xl become bottom sheets below the `sm` breakpoint. */
const SHEET_BACKDROP = 'items-end justify-center sm:items-center sm:p-4';
const SHEET_PANEL =
  'max-h-[92dvh] rounded-t-xl pb-[env(safe-area-inset-bottom)] starting:translate-y-6 sm:max-h-[calc(100dvh-2rem)] sm:rounded-xl sm:pb-0 sm:starting:translate-y-3 sm:starting:scale-[0.985]';

const MODAL_BACKDROP: Record<ModalSize, string> = {
  sm: 'items-center justify-center p-4',
  md: SHEET_BACKDROP,
  lg: SHEET_BACKDROP,
  xl: SHEET_BACKDROP,
  full: 'items-stretch justify-center sm:p-4',
};

const MODAL_PANEL: Record<ModalSize, string> = {
  sm: 'max-h-[calc(100dvh-2rem)] max-w-sm rounded-xl starting:translate-y-3 starting:scale-[0.985]',
  md: cn(SHEET_PANEL, 'sm:max-w-lg'),
  lg: cn(SHEET_PANEL, 'sm:max-w-2xl'),
  xl: cn(SHEET_PANEL, 'sm:max-w-4xl'),
  full: 'starting:translate-y-2 sm:rounded-xl',
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  size?: ModalSize;
  /** Action row pinned under the scrolling body. */
  footer?: ReactNode;
  children: ReactNode;
  /** Escape and a click on the backdrop close the modal (default true). The close button always works. */
  dismissible?: boolean;
  /** Element to focus on open; defaults to the first control in the body. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  footer,
  children,
  dismissible = true,
  initialFocusRef,
  className,
}: ModalProps) {
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={footer}
      dismissible={dismissible}
      initialFocusRef={initialFocusRef}
      backdropClassName={MODAL_BACKDROP[size]}
      panelClassName={cn(MODAL_PANEL[size], className)}
      closingClassName="translate-y-2"
    >
      {children}
    </DialogShell>
  );
}

/* -------------------------------------------------------------------------- */
/* Drawer                                                                      */
/* -------------------------------------------------------------------------- */

const DRAWER_WIDTH = { md: 'sm:max-w-md', lg: 'sm:max-w-xl', xl: 'sm:max-w-3xl' } as const;

/** The drawer slides in from its edge; the edge is logical, so the translation mirrors with the direction. */
const DRAWER_SIDE = {
  end: {
    backdrop: 'justify-end',
    panel: 'sm:rounded-s-xl ltr:starting:translate-x-full rtl:starting:-translate-x-full',
    closing: 'ltr:translate-x-full rtl:-translate-x-full',
  },
  start: {
    backdrop: 'justify-start',
    panel: 'sm:rounded-e-xl ltr:starting:-translate-x-full rtl:starting:translate-x-full',
    closing: 'ltr:-translate-x-full rtl:translate-x-full',
  },
} as const;

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  width?: 'md' | 'lg' | 'xl';
  /** Logical edge: `end` is the right edge in English and the left edge in Arabic. */
  side?: 'end' | 'start';
  /** Element to focus on open; defaults to the first control in the body. */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  footer,
  children,
  width = 'md',
  side = 'end',
  initialFocusRef,
}: DrawerProps) {
  const edge = DRAWER_SIDE[side];
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={footer}
      dismissible
      kind="drawer"
      initialFocusRef={initialFocusRef}
      backdropClassName={edge.backdrop}
      panelClassName={cn('h-full pb-[env(safe-area-inset-bottom)]', DRAWER_WIDTH[width], edge.panel)}
      closingClassName={edge.closing}
    >
      {children}
    </DialogShell>
  );
}

/* -------------------------------------------------------------------------- */
/* ConfirmDialog                                                               */
/* -------------------------------------------------------------------------- */

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` styles the confirm button for destructive actions and focuses Cancel first. */
  tone?: 'default' | 'danger';
  /** The action is running: shows a spinner on the confirm button and blocks closing. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** On touch screens the confirm and cancel buttons meet the 48px floor. */
const TOUCH_DIALOG_BUTTON = 'touch-ui:h-12 touch-ui:px-5 touch-ui:text-base';

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = 'default',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { tr } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const danger = tone === 'danger';

  return (
    <DialogShell
      open={open}
      onClose={onCancel}
      title={title}
      description={message}
      icon={
        danger ? (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bad-soft text-bad">
            <TriangleAlert className="size-4.5" aria-hidden="true" />
          </span>
        ) : undefined
      }
      dismissible={!busy}
      closeDisabled={busy}
      initialFocusRef={danger ? cancelRef : confirmRef}
      backdropClassName={MODAL_BACKDROP.sm}
      panelClassName={cn(MODAL_PANEL.sm, 'max-w-md')}
      closingClassName="translate-y-2"
      footer={
        <>
          <Button ref={cancelRef} onClick={onCancel} disabled={busy} className={TOUCH_DIALOG_BUTTON}>
            {cancelLabel ?? tr(common.cancel)}
          </Button>
          <Button ref={confirmRef} variant={danger ? 'danger' : 'primary'} loading={busy} onClick={onConfirm} className={TOUCH_DIALOG_BUTTON}>
            {confirmLabel ?? tr(common.confirm)}
          </Button>
        </>
      }
    />
  );
}
