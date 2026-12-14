/**
 * Toast notifications.
 *
 * ```tsx
 * // once, near the root of the app
 * <ToastProvider><App /></ToastProvider>
 *
 * const toast = useToast();
 * toast.success(tr(m.waybillCreated), { description: waybill.number });
 * toast.error(tr(m.insufficientStock));
 * ```
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Button, IconButton } from './Button';
import { cn } from './cn';
import { DocText } from './DocText';
import { OverlayPortal } from './Modal';

const m = defineMessages({
  notifications: { en: 'Notifications', ar: 'الإشعارات' },
});

export type ToastKind = 'success' | 'error' | 'info' | 'warn';

export interface ToastOptions {
  /** Second line under the message. */
  description?: string;
  /** Time on screen; default 4000 (errors 7000). `0` keeps the toast until it is dismissed. */
  durationMs?: number;
  /** Stable id: showing a toast with an id that is already on screen replaces it. */
  id?: string;
  /** One button in the toast, e.g. "Undo". Pressing it runs `onClick` and closes the toast. */
  action?: { label: string; onClick: () => void };
}

export interface ToastApi {
  /** Each method returns the toast id, which `dismiss` accepts. */
  success(message: string, opts?: ToastOptions): string;
  error(message: string, opts?: ToastOptions): string;
  info(message: string, opts?: ToastOptions): string;
  warn(message: string, opts?: ToastOptions): string;
  /** Dismiss one toast, or all of them when called without an id. */
  dismiss(id?: string): void;
}

interface ToastRecord {
  id: string;
  kind: ToastKind;
  message: string;
  description?: string;
  durationMs: number;
  action?: ToastOptions['action'];
}

const DEFAULT_DURATION_MS = 4000;
const ERROR_DURATION_MS = 7000;
const MAX_VISIBLE = 4;
/** How often a toast whose time is up looks again while the pointer rests on the stack. */
const HOVER_RECHECK_MS = 500;

/** Whether the pointer is over any toast of the stack `card` belongs to. */
function stackHovered(card: HTMLElement | null): boolean {
  try {
    return card?.parentElement?.matches(':hover') ?? false;
  } catch {
    return false;
  }
}

const KIND_ICON: Record<ToastKind, LucideIcon> = {
  success: CircleCheck,
  error: CircleAlert,
  info: Info,
  warn: TriangleAlert,
};

const KIND_COLOR: Record<ToastKind, string> = {
  success: 'text-good',
  error: 'text-bad',
  info: 'text-info',
  warn: 'text-warn',
};

const ToastContext = createContext<ToastApi | null>(null);

let toastSequence = 0;
let warnedMissingProvider = false;

const NOOP_API: ToastApi = {
  success: () => '',
  error: () => '',
  info: () => '',
  warn: () => '',
  dismiss: () => {},
};

function ToastCard({ toast, onDismiss }: { toast: ToastRecord; onDismiss: (id: string) => void }) {
  const { tr } = useI18n();
  const [paused, setPaused] = useState(false);
  const remaining = useRef(toast.durationMs);
  const cardRef = useRef<HTMLDivElement>(null);
  const Icon = KIND_ICON[toast.kind];
  const isError = toast.kind === 'error';

  useEffect(() => {
    if (paused || toast.durationMs <= 0) return;
    const startedAt = Date.now();
    const expire = () => {
      // Nothing leaves while the pointer rests on the stack: a toast that vanished would shift
      // the others, and the one being read would slide out from under the pointer.
      if (stackHovered(cardRef.current)) timer = window.setTimeout(expire, HOVER_RECHECK_MS);
      else onDismiss(toast.id);
    };
    let timer = window.setTimeout(expire, remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(800, remaining.current - (Date.now() - startedAt));
    };
  }, [paused, toast.id, toast.durationMs, onDismiss]);

  return (
    <div
      ref={cardRef}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      data-toast={toast.kind}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-line bg-raised/95 py-3.5 ps-4 pe-2 text-ink shadow-overlay backdrop-blur-md transition duration-[220ms] ease-lux starting:opacity-0 ltr:starting:translate-x-6 rtl:starting:-translate-x-6"
    >
      <Icon className={cn('mt-0.5 size-5 shrink-0', KIND_COLOR[toast.kind])} aria-hidden="true" />
      <div className="min-w-0 flex-1 py-px">
        {/* DocText keeps document numbers and dates whole ("WB-2026-02075" never splits at a hyphen). */}
        <p className="text-sm font-medium break-words touch-ui:text-[15px]">
          <DocText text={toast.message} />
        </p>
        {toast.description ? <p className="mt-0.5 text-sm break-words text-ink-2 touch-ui:text-[15px]">
            <DocText text={toast.description} />
          </p> : null}
      </div>
      {toast.action ? (
        <Button
          size="sm"
          variant="outline"
          className="-my-0.5 shrink-0 touch-ui:h-12 touch-ui:px-4 touch-ui:text-base"
          onClick={() => {
            toast.action!.onClick();
            onDismiss(toast.id);
          }}
        >
          {toast.action.label}
        </Button>
      ) : null}
      <IconButton icon={X} label={tr(common.close)} size="sm" onClick={() => onDismiss(toast.id)} className="-my-0.5 shrink-0 touch-ui:-my-2 touch-ui:size-12" />
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { tr } = useI18n();
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  const api = useMemo<ToastApi>(() => {
    const show = (kind: ToastKind, message: string, opts?: ToastOptions): string => {
      const id = opts?.id ?? `toast-${++toastSequence}`;
      const record: ToastRecord = {
        id,
        kind,
        message,
        description: opts?.description,
        action: opts?.action,
        durationMs: opts?.durationMs ?? (kind === 'error' ? ERROR_DURATION_MS : DEFAULT_DURATION_MS),
      };
      setToasts((current) => [...current.filter((toast) => toast.id !== id), record].slice(-MAX_VISIBLE));
      return id;
    };
    return {
      success: (message, opts) => show('success', message, opts),
      error: (message, opts) => show('error', message, opts),
      info: (message, opts) => show('info', message, opts),
      warn: (message, opts) => show('warn', message, opts),
      dismiss: (id) => setToasts((current) => (id === undefined ? [] : current.filter((toast) => toast.id !== id))),
    };
  }, []);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <OverlayPortal floating>
        <div
          role="region"
          aria-label={tr(m.notifications)}
          className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:items-end sm:p-6 [[data-overlay-open]_&]:top-0 [[data-overlay-open]_&]:bottom-auto [[data-overlay-open]_&]:pt-[max(1rem,env(safe-area-inset-top))] [[data-overlay-open]_&]:sm:items-center [html[data-overlay-open=drawer]_&]:sm:items-start touch-ui:top-0 touch-ui:bottom-auto touch-ui:pt-[max(1rem,env(safe-area-inset-top))] touch-ui:sm:items-center"
        >
          {toasts.map((toast) => (
            <ToastCard key={toast.id} toast={toast} onDismiss={api.dismiss} />
          ))}
        </div>
      </OverlayPortal>
    </ToastContext.Provider>
  );
}

/**
 * Toast API. Outside a `<ToastProvider>` it returns a no-op API (and warns
 * once) so components that toast still render in isolation and in tests.
 */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (api) return api;
  if (!warnedMissingProvider) {
    warnedMissingProvider = true;
    console.warn('useToast() was called outside <ToastProvider>; toasts will not be shown.');
  }
  return NOOP_API;
}
