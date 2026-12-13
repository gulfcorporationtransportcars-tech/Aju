import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Maximize, Minus, Plus, Printer, X } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { PaperFit } from './PaperFit';
import {
  isTopPreview,
  nativePrintCount,
  openPrintSession,
  printCurrentSession,
  refreshPrintPage,
  type PaperSize,
  type PrintOptions,
} from './session';

const m = defineMessages({
  preview: { en: 'Document preview', ar: 'معاينة المستند' },
  zoomIn: { en: 'Zoom in', ar: 'تكبير' },
  zoomOut: { en: 'Zoom out', ar: 'تصغير' },
  fit: { en: 'Fit to width', ar: 'ملاءمة العرض' },
  zoomLevel: { en: 'Zoom {pct}%', ar: 'التكبير {pct}%' },
});

const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface PrintPreviewProps {
  open: boolean;
  onClose: () => void;
  /** Shown in the toolbar and announced as the dialog name. */
  title: string;
  /** `'a4'` (default) for documents, `'receipt80'` for 80mm thermal paper. */
  paper?: PaperSize;
  /** The document: a `DocumentSheet`, `ThermalReceipt` or `ThermalReport`. */
  children: ReactNode;
  /** Suggested PDF file name — set as `document.title` while the print dialog is open. */
  fileName?: string;
  /** Called when the browser's print dialog closes (browsers do not say whether it was printed or cancelled). */
  onPrinted?: () => void;
  /** Controls shown in the toolbar before the print button, e.g. a `SegmentedControl` choosing A4 or 80 mm. */
  toolbar?: ReactNode;
}

/**
 * Full-screen print preview. Shows the document at true paper proportions and
 * prints only the document: the app, the toolbar and the backdrop never reach
 * the paper, whether printing starts from the button or from Ctrl+P.
 */
export function PrintPreview({ open, onClose, title, paper = 'a4', children, fileName, onPrinted, toolbar }: PrintPreviewProps) {
  const { tr } = useI18n();
  const hostRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<HTMLSpanElement>(null);
  const printButtonRef = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [scale, setScale] = useState(1);
  const [sector, setSector] = useState<string | undefined>(undefined);

  // Latest props for the long-lived session and listeners.
  const latest = useRef({ paper, fileName, onPrinted, onClose });
  latest.current = { paper, fileName, onPrinted, onClose };

  // Register the document as the thing to print, and keep its @page rule in step with its size.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!open || !host) return;
    const content = () => host.querySelector<HTMLElement>('.print-fit__inner');
    const close = openPrintSession({
      host,
      paper: () => latest.current.paper,
      content,
      fileName: () => latest.current.fileName,
      onPrinted: () => latest.current.onPrinted?.(),
      modal: true,
    });
    const target = content();
    const observer = typeof ResizeObserver !== 'undefined' && target ? new ResizeObserver(refreshPrintPage) : null;
    if (observer && target) observer.observe(target);
    return () => {
      observer?.disconnect();
      close();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open) refreshPrintPage();
  }, [open, paper]);

  // The overlay lives on <body>, outside the workspace shell: carry the department accent over.
  useLayoutEffect(() => {
    if (!open) return;
    setSector(markerRef.current?.closest<HTMLElement>('[data-sector]')?.dataset.sector);
  }, [open]);

  // Move focus in, and give it back on close — without scrolling the page that was just put back in place.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    printButtonRef.current?.focus({ preventScroll: true });
    return () => previous?.focus({ preventScroll: true });
  }, [open]);

  // Esc closes; Tab stays inside. Capture phase and no further propagation, so a dialog underneath (whose
  // own focus trap would otherwise cancel the key) never sees either of them.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const host = hostRef.current;
      if (!host || !isTopPreview(host)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        latest.current.onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      event.stopPropagation();
      const focusable = Array.from(host.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (!host.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  // Start every preview at "fit".
  useEffect(() => {
    if (open) setZoom('fit');
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const stepZoom = (direction: 1 | -1) => {
    const next =
      direction === 1
        ? ZOOM_STEPS.find((step) => step > scale + 0.01)
        : [...ZOOM_STEPS].reverse().find((step) => step < scale - 0.01);
    if (next !== undefined) setZoom(next);
  };
  const percent = Math.round(scale * 100);
  const canZoomIn = scale < ZOOM_STEPS[ZOOM_STEPS.length - 1]! - 0.01;
  const canZoomOut = scale > ZOOM_STEPS[0] + 0.01;
  // A zoom control that has reached its limit is marked `aria-disabled`, not `disabled`: a button that disables
  // itself while it has focus would drop the focus out of the dialog.
  // Controls grow to 48px on touch screens (POS terminals, tablets).
  const zoomButton =
    'grid size-10 place-items-center rounded-md text-ink-2 hover:bg-sunken hover:text-ink pointer-coarse:size-12 aria-disabled:cursor-not-allowed aria-disabled:text-ink-3 aria-disabled:opacity-50 aria-disabled:hover:bg-transparent';

  return (
    <>
      <span ref={markerRef} hidden />
      {createPortal(
        <div
          ref={hostRef}
          className="print-host fixed inset-0 z-[1000] flex flex-col bg-sunken text-ink"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-paper={paper}
          data-sector={sector}
        >
          <header className="print-host__bar flex shrink-0 items-center gap-2 border-b border-line bg-surface px-3 py-2 sm:gap-3 sm:px-4">
            <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{title}</h2>
            {toolbar != null && toolbar !== false ? <div className="flex shrink-0 items-center gap-2">{toolbar}</div> : null}
            <button
              ref={printButtonRef}
              type="button"
              onClick={() => printCurrentSession()}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md bg-accent px-3.5 text-sm font-semibold text-accent-fg hover:bg-accent-strong pointer-coarse:h-12 pointer-coarse:px-4"
            >
              <Printer className="size-4" aria-hidden="true" />
              {tr(common.printPdf)}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={tr(common.close)}
              title={tr(common.close)}
              className="grid size-10 shrink-0 place-items-center rounded-md border border-line text-ink-2 hover:bg-sunken hover:text-ink pointer-coarse:size-12"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </header>

          <div
            className="print-host__stage scrollbar-thin min-h-0 flex-1 overflow-auto px-3 pb-24 pt-4 sm:px-8 sm:pt-8"
            role="region"
            aria-label={tr(m.preview)}
            tabIndex={0}
          >
            <PaperFit zoom={zoom} onScale={setScale}>
              {children}
            </PaperFit>
          </div>

          <div
            className="print-host__zoom absolute inset-x-0 bottom-4 mx-auto flex w-fit items-center gap-0.5 rounded-xl border border-line bg-raised p-1 shadow-overlay"
            role="group"
            aria-label={tr(m.zoomLevel, { pct: percent })}
          >
            <button
              type="button"
              className={zoomButton}
              onClick={() => stepZoom(-1)}
              aria-disabled={!canZoomOut || undefined}
              aria-label={tr(m.zoomOut)}
              title={tr(m.zoomOut)}
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <output className="num min-w-12 text-center text-sm font-medium text-ink" aria-live="polite">
              {percent}%
            </output>
            <button
              type="button"
              className={zoomButton}
              onClick={() => stepZoom(1)}
              aria-disabled={!canZoomIn || undefined}
              aria-label={tr(m.zoomIn)}
              title={tr(m.zoomIn)}
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={zoomButton}
              onClick={() => setZoom('fit')}
              aria-disabled={zoom === 'fit' || undefined}
              aria-label={tr(m.fit)}
              title={tr(m.fit)}
            >
              <Maximize className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * Print the document of the currently mounted `PrintPreview` (for a custom
 * "Print" button, or to print as soon as a preview opens).
 */
export function usePrint(): { print: (opts?: PrintOptions) => void } {
  return useMemo(
    () => ({
      print: (opts?: PrintOptions) => {
        if (!printCurrentSession(opts) && import.meta.env.DEV) {
          console.warn('usePrint().print() was called with no open <PrintPreview> — nothing was printed.');
        }
      },
    }),
    [],
  );
}

export interface PrintNowOptions extends PrintOptions {
  /** Called when the browser's print dialog closes. */
  onPrinted?: () => void;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Print a document straight away, without showing a preview — e.g. the
 * receipt right after a POS payment. The content is mounted off-screen in its
 * own React root (so it must not rely on context from the calling tree),
 * printed, then removed. Resolves when the print dialog has closed.
 */
export async function printNow(content: ReactNode, opts: PrintNowOptions = {}): Promise<void> {
  if (typeof document === 'undefined') return;
  const { onPrinted, ...printOpts } = opts;
  const host = document.createElement('div');
  host.className = 'print-host print-host--detached';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  const root = createRoot(host);

  await new Promise<void>((resolve) => {
    root.render(<Detached onReady={resolve}>{content}</Detached>);
  });
  // Web fonts must be in before the browser snapshots the page: lay the document out (which starts the
  // font loads it needs), wait for them, and repeat once in case the new metrics pulled in another face.
  for (let pass = 0; pass < 2; pass++) {
    void host.offsetHeight;
    await document.fonts?.ready.catch(() => undefined);
  }
  if (typeof requestAnimationFrame === 'function') await nextFrame();

  const state = { printed: false, finish: () => {} };
  const done = new Promise<void>((resolve) => {
    state.finish = resolve;
  });
  const close = openPrintSession({
    host,
    paper: () => printOpts.paper ?? 'a4',
    content: () => host.querySelector<HTMLElement>('.print-fit__inner'),
    fileName: () => printOpts.fileName,
    onPrinted: () => {
      state.printed = true;
      state.finish();
    },
  });

  const before = nativePrintCount();
  const started = printCurrentSession(printOpts);
  if (started && !state.printed) {
    // Some browsers return from window.print() while the dialog is still open: wait for `afterprint`.
    // If the browser never even began to print (no `beforeprint`), give up instead of leaving the host behind.
    await Promise.race([done, wait(1500).then(() => (nativePrintCount() === before ? undefined : done))]);
  }

  close();
  root.unmount();
  host.remove();
  if (state.printed) onPrinted?.();
}

function Detached({ children, onReady }: { children: ReactNode; onReady: () => void }) {
  useEffect(() => {
    onReady();
  }, [onReady]);
  return <div className="print-fit__inner">{children}</div>;
}
