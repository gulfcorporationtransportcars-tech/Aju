/**
 * The one tooltip every chart shares. It is portalled to <body> and placed
 * in viewport coordinates, so a card's overflow can never clip it. Values
 * lead (strong ink), labels follow; series are keyed with a short stroke.
 * Nothing in it is ever truncated: a label the axis had to shorten is given
 * in full here, wrapping onto more lines when it is long.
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
  /**
   * Viewport extent of the mark (a bar, a row, a cell, the hovered points).
   * The tooltip never sits on top of the mark it describes: a `side` tooltip
   * starts past `left` / `right` (a horizontal bar reaches from its name to
   * its value label, so only its outward side is free), and when the
   * preferred place has no room it goes above `top` or below `bottom`.
   */
  avoid?: { top: number; bottom: number; left?: number; right?: number };
}

const EDGE = 8;
const GAP = 12;

export interface TooltipBox {
  width: number;
  height: number;
}

/**
 * Top-left corner of the tooltip in the viewport.
 *
 * - `top`: centred above the anchor; with no room above, below the mark.
 * - `side`: beside the mark, after it in reading direction first (left of
 *   it in RTL), then before it; when neither side has room — a phone — above
 *   the mark, then below it.
 *
 * The result is always clamped inside the viewport.
 */
export function placeTooltip(anchor: TooltipAnchor, box: TooltipBox, viewport: TooltipBox, isRTL: boolean): { left: number; top: number } {
  const avoidTop = Math.min(anchor.avoid?.top ?? anchor.y, anchor.y);
  const avoidBottom = Math.max(anchor.avoid?.bottom ?? anchor.y, anchor.y);
  const above = avoidTop - GAP - box.height;
  const below = avoidBottom + GAP;
  const fitsBelow = below + box.height <= viewport.height - EDGE;
  const vertical = above >= EDGE || !fitsBelow ? above : below;
  let left: number;
  let top: number;
  if (anchor.placement === 'top') {
    left = anchor.x - box.width / 2;
    top = vertical;
  } else {
    const before = Math.min(anchor.avoid?.left ?? anchor.x, anchor.x) - GAP - box.width;
    const after = Math.max(anchor.avoid?.right ?? anchor.x, anchor.x) + GAP;
    const fitsBefore = before >= EDGE;
    const fitsAfter = after + box.width <= viewport.width - EDGE;
    if (fitsBefore || fitsAfter) {
      if (isRTL) left = fitsBefore ? before : after;
      else left = fitsAfter ? after : before;
      top = anchor.y - box.height / 2;
    } else {
      left = anchor.x - box.width / 2;
      top = vertical;
    }
  }
  return {
    left: Math.round(Math.min(Math.max(EDGE, left), Math.max(EDGE, viewport.width - box.width - EDGE))),
    top: Math.round(Math.min(Math.max(EDGE, top), Math.max(EDGE, viewport.height - box.height - EDGE))),
  };
}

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
    const { left, top } = placeTooltip(
      anchor,
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight },
      isRTL,
    );
    element.style.transform = `translate(${left}px, ${top}px)`;
    element.style.visibility = 'visible';
  });

  if (typeof document === 'undefined') return null;
  const keyed = content.rows.some((row) => row.color);
  // `dir="auto"` lets a name in the other script read in its own direction; `match-parent` keeps it on the
  // tooltip's reading side all the same.
  const text = '[overflow-wrap:anywhere] [text-align:match-parent]';

  return createPortal(
    <div
      ref={ref}
      aria-hidden="true"
      data-chart-tooltip=""
      className="pointer-events-none fixed z-[1000] max-w-[min(20rem,calc(100vw-1rem))] rounded-lg border border-line bg-raised px-3 py-2 text-xs leading-5 text-ink shadow-overlay"
      style={{ top: 0, left: 0, visibility: 'hidden' }}
    >
      {content.title ? (
        <div dir="auto" className={cn('mb-1 font-medium text-ink-2', text)}>
          {content.title}
        </div>
      ) : null}
      <div className={cn('grid items-baseline gap-x-2 gap-y-0.5', keyed ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(0,1fr)_auto]')}>
        {content.rows.map((row) => (
          <div key={row.id} className="contents">
            {/* the key sits on the first line of its label, also when the label wraps */}
            {keyed ? <span className="chart-fill mt-[8.5px] h-[3px] w-3 self-start rounded-full" style={{ background: row.color ?? 'transparent' }} /> : null}
            <span dir="auto" className={cn('text-ink-2', text)}>
              {row.label}
            </span>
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
