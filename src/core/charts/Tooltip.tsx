/**
 * The one tooltip every chart shares. It is portalled to <body> and placed
 * in viewport coordinates, so a card's overflow can never clip it. Values
 * lead (strong ink), labels follow; series are keyed with a short stroke.
 */
import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/core/i18n';
import { cn } from './cn';

export interface TooltipRow {
  id: string;
  label: string;
  value: string;
  /** CSS colour of the series key. Omit for rows that are not a series. */
  color?: string;
}

export interface TooltipContent {
  title?: string;
  rows: readonly TooltipRow[];
  /** A closing row under a hairline (e.g. the stack total). */
  footer?: { label: string; value: string };
}

export interface TooltipAnchor {
  /** Viewport coordinates of the mark the tooltip describes. */
  x: number;
  y: number;
  /** `top`: centred above the mark. `side`: beside it, on the reading-direction side first. */
  placement: 'top' | 'side';
}

const EDGE = 8;
const GAP = 12;

export function ChartTooltip({
  anchor,
  content,
  hostRef,
}: {
  anchor: TooltipAnchor;
  content: TooltipContent;
  /** The chart element — the tooltip copies its department accent scope. */
  hostRef: RefObject<Element | null>;
}) {
  const { isRTL } = useI18n();
  const ref = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Portalled out of the workspace shell, so re-apply the department accent scope by hand.
    const sector = hostRef.current?.closest('[data-sector]')?.getAttribute('data-sector');
    if (sector) element.setAttribute('data-sector', sector);
    else element.removeAttribute('data-sector');
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewportHeight = window.innerHeight;
    let left: number;
    let top: number;
    if (anchor.placement === 'top') {
      left = anchor.x - width / 2;
      top = anchor.y - height - GAP;
      if (top < EDGE) top = anchor.y + GAP;
    } else {
      const before = anchor.x - GAP - width;
      const after = anchor.x + GAP;
      const fitsBefore = before >= EDGE;
      const fitsAfter = after + width <= viewportWidth - EDGE;
      if (isRTL) left = fitsBefore || !fitsAfter ? before : after;
      else left = fitsAfter || !fitsBefore ? after : before;
      top = anchor.y - height / 2;
    }
    left = Math.min(Math.max(EDGE, left), Math.max(EDGE, viewportWidth - width - EDGE));
    top = Math.min(Math.max(EDGE, top), Math.max(EDGE, viewportHeight - height - EDGE));
    element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    element.style.visibility = 'visible';
  });

  if (typeof document === 'undefined') return null;
  const keyed = content.rows.some((row) => row.color);

  return createPortal(
    <div
      ref={ref}
      aria-hidden="true"
      data-chart-tooltip=""
      className="pointer-events-none fixed z-[1000] max-w-[min(18rem,calc(100vw-1rem))] rounded-lg border border-line bg-raised px-3 py-2 text-xs leading-5 text-ink shadow-overlay"
      style={{ top: 0, left: 0, visibility: 'hidden' }}
    >
      {content.title ? <div className="mb-1 truncate font-medium text-ink-2">{content.title}</div> : null}
      <div className={cn('grid items-center gap-x-2 gap-y-0.5', keyed ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]')}>
        {content.rows.map((row) => (
          <div key={row.id} className="contents">
            {keyed ? <span className="h-[3px] w-3 rounded-full" style={{ background: row.color ?? 'transparent' }} /> : null}
            <span className="truncate text-ink-2">{row.label}</span>
            <span dir="auto" className="tabular justify-self-end whitespace-nowrap ps-3 font-semibold text-ink">
              {row.value}
            </span>
          </div>
        ))}
      </div>
      {content.footer ? (
        <div className="mt-1.5 flex items-baseline justify-between gap-4 border-t border-line pt-1.5">
          <span className="text-ink-2">{content.footer.label}</span>
          <span dir="auto" className="tabular whitespace-nowrap font-semibold text-ink">
            {content.footer.value}
          </span>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
