/**
 * The dining floor drawn from the tables' geometry: zones, round and rectangular tables with their chairs, and on
 * each table its state (free, occupied with a running timer, bill printed).
 *
 * The canvas is physical space, so it is laid out left-to-right in both languages — a floor plan must not mirror.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { BellRing, PencilLine, UsersRound } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { cn } from '@/core/ui';
import { TABLE_STATUS_LABELS, TABLE_ZONE_LABELS, type TableState } from '@/sectors/restaurant/data';
import { countLabel, GUEST_FORMS, SEAT_FORMS, seatMarks, zoneBoxes } from '../lib';
import { m } from '../messages';
import { Elapsed, MarkDot, TABLE_LOOK } from './bits';

/** Smallest plane on which every table of a usual floor plan is a 48px target; smaller screens scroll. */
const MIN_PLANE = { width: 540, height: 380 };
/** Room around the plane, in pixels: zone names above the first row of tables, chairs and count pills at the edges. */
const INSET = { top: 42, side: 18, bottom: 18 };
/** Greatest height of the plane as a share of its width. */
const PLANE_SHAPE = 0.8;
/** How far a zone's frame reaches beyond the tables it holds, in pixels (its name is written in the top band). */
const ZONE_PAD = { top: 36, side: 14, bottom: 14 };

function useElementSize<T extends HTMLElement>(): [RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const next = { width: element.clientWidth, height: element.clientHeight };
      setSize((current) => (current.width === next.width && current.height === next.height ? current : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

export interface FloorMapProps {
  tables: readonly TableState[];
  /** Table whose order is in the cart. */
  activeTableId: string | null;
  now: number;
  /** Accessible name of the map. */
  label: string;
  onPick: (state: TableState) => void;
}

export function FloorMap({ tables, activeTableId, now, label, onPick }: FloorMapProps) {
  const { tr, dir } = useI18n();
  const [canvasRef, canvas] = useElementSize<HTMLDivElement>();
  const zones = useMemo(() => zoneBoxes(tables.map((state) => state.table)), [tables]);
  // The plane the 0–100 grid is drawn on: as wide as the canvas allows, and never taller than PLANE_SHAPE of its
  // width (a tall, narrow panel would stretch the tables).
  const planeWidth = Math.max(MIN_PLANE.width, canvas.width - 2 * INSET.side);
  const planeHeight = Math.max(MIN_PLANE.height, Math.min(canvas.height - INSET.top - INSET.bottom, planeWidth * PLANE_SHAPE));
  const plane = { width: planeWidth, height: planeHeight };

  return (
    <div className="scrollbar-thin h-full min-h-0 overflow-auto overscroll-contain">
      <div
        ref={canvasRef}
        dir="ltr"
        role="group"
        aria-label={label}
        className="relative h-full w-full"
        style={{ minWidth: MIN_PLANE.width + 2 * INSET.side, minHeight: MIN_PLANE.height + INSET.top + INSET.bottom }}
      >
        {/* The inset around the plane leaves room for zone names and for chairs and markers at the edges. */}
        <div className="absolute" style={{ left: INSET.side, top: INSET.top, width: plane.width, height: plane.height, visibility: canvas.width > 0 ? 'visible' : 'hidden' }}>
          {zones.map((zone) => (
            <div
              key={zone.zone}
              className="absolute rounded-xl border border-dashed border-line-strong bg-surface/70"
              style={{
                left: `calc(${zone.x}% - ${ZONE_PAD.side}px)`,
                top: `calc(${zone.y}% - ${ZONE_PAD.top}px)`,
                width: `calc(${zone.w}% + ${2 * ZONE_PAD.side}px)`,
                height: `calc(${zone.h}% + ${ZONE_PAD.top + ZONE_PAD.bottom}px)`,
              }}
            >
              <span dir={dir} className="absolute start-2.5 top-0.5 max-w-[calc(100%-1.25rem)] truncate text-[15px] font-medium text-ink-2">
                {tr(TABLE_ZONE_LABELS[zone.zone])}
              </span>
            </div>
          ))}
          {tables.map((state) => (
            <TableTile
              key={state.table.id}
              state={state}
              now={now}
              active={state.table.id === activeTableId}
              width={(state.table.w / 100) * plane.width}
              height={(state.table.h / 100) * plane.height}
              onPick={() => onPick(state)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

interface TableTileProps {
  state: TableState;
  now: number;
  active: boolean;
  /** Size of the table on screen in pixels (0 until measured). */
  width: number;
  height: number;
  onPick: () => void;
}

function TableTile({ state, now, active, width, height, onPick }: TableTileProps) {
  const { tr, lang, dir, amount, money } = useI18n();
  const { table, status } = state;
  const look = TABLE_LOOK[status];
  const Icon = look.icon;
  const busy = status !== 'free';
  const round = table.shape === 'round';
  // What fits on the table at its size on screen (a round table loses its corners, so it holds less text):
  // the label and the timer always; the running total (or the seats of a free table) from three rows of room;
  // the state in words and the guests on their own rows on a large table. A small occupied table writes its
  // guest count beside the "occupied" icon instead.
  const roomy = height >= (round ? 132 : 104) && width >= (round ? 108 : 92);
  const medium = round ? height >= 96 && width >= 88 : height >= 62 && width >= 64;
  const guestsBesideIcon = status === 'occupied' && !roomy && width >= (round ? 88 : 72);
  // A table too small to hold its running total (a two-seat round table) carries it — with the guests when they
  // do not fit beside the icon either — on a tag just below it, so every occupied table shows timer, guests and total.
  const tag = busy && !medium;
  const statusLabel = tr(TABLE_STATUS_LABELS[status]);
  const seats = countLabel(table.seats, SEAT_FORMS, lang);
  const marks = seatMarks(table);
  // Chairs along one edge share its length: a long bench of seats draws narrower chairs.
  const perEdge = Math.ceil(marks.length / 2);
  const chairWidth = Math.round(Math.max(6, Math.min(16, (width || 80) / (perEdge + 1) - 5)));
  const ariaLabel = [
    busy
      ? tr(m.tableAriaBusy, { label: table.label, status: statusLabel, guests: countLabel(state.guests, GUEST_FORMS, lang), total: money(state.total) })
      : tr(m.tableAria, { label: table.label, status: statusLabel }),
    busy ? null : seats,
    state.unsentCount > 0 ? tr(m.unsentCount, { n: state.unsentCount }) : null,
    state.readyCount > 0 ? tr(m.readyCount, { n: state.readyCount }) : null,
  ]
    .filter(Boolean)
    .join(lang === 'ar' ? '، ' : ', ');

  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={ariaLabel}
      aria-current={active ? 'true' : undefined}
      data-testid={`pos-table-${table.label}`}
      data-status={status}
      className={cn(
        'absolute flex min-h-12 min-w-12 flex-col items-center justify-center border-2 px-1 text-center leading-tight transition-[background-color,border-color] active:brightness-95',
        round ? 'rounded-[50%]' : 'rounded-xl',
        look.tile,
        active && 'outline-2 outline-offset-2 outline-accent',
      )}
      style={{ left: `${table.x}%`, top: `${table.y}%`, width: `${table.w}%`, height: `${table.h}%` }}
    >
      {marks.map((seat, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={cn('pointer-events-none absolute rounded-full opacity-60', look.chair, seat.side === 'round' ? 'size-2' : 'h-1.5')}
          style={
            seat.side === 'round'
              ? {
                  left: `calc(50% + ${((seat.left - 50) / 50).toFixed(4)} * (50% + 8px) - 4px)`,
                  top: `calc(50% + ${((seat.top - 50) / 50).toFixed(4)} * (50% + 8px) - 4px)`,
                }
              : { width: chairWidth, left: `calc(${seat.left.toFixed(2)}% - ${chairWidth / 2}px)`, ...(seat.side === 'top' ? { top: -10 } : { bottom: -10 }) }
          }
        />
      ))}

      {/* Label, then the state's icon; the icon keeps the guest count apart from the table number. */}
      <span dir={dir} className="flex max-w-full items-center gap-1 text-base font-bold">
        <span className="num">{table.label}</span>
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        {guestsBesideIcon ? <span className="num -ms-0.5 text-[15px] font-semibold">{state.guests}</span> : null}
      </span>
      {busy ? (
        <>
          {roomy ? (
            <span dir={dir} className="max-w-full truncate text-[15px]">
              {statusLabel}
            </span>
          ) : null}
          {state.occupiedSince ? <Elapsed since={state.occupiedSince} now={now} className="text-[15px] font-semibold" /> : null}
          {medium ? <span className="num text-[15px]">{amount(state.total)}</span> : null}
          {roomy ? (
            <span dir={dir} className="flex items-center gap-1 text-[15px]">
              <UsersRound className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="num">{state.guests}</span>
            </span>
          ) : null}
        </>
      ) : (
        <>
          <span dir={dir} className="max-w-full truncate text-[15px] text-ink-2">
            {statusLabel}
          </span>
          {medium ? (
            <span dir={dir} className="max-w-full truncate text-[15px] text-ink-2">
              {seats}
            </span>
          ) : null}
        </>
      )}

      {tag ? (
        <span
          aria-hidden="true"
          data-testid={`pos-table-${table.label}-tag`}
          className="pointer-events-none absolute left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border border-line-strong bg-surface px-2 text-[15px] leading-6 font-semibold whitespace-nowrap text-ink shadow-sm"
          style={{ top: 'calc(100% + 12px)' }}
        >
          {guestsBesideIcon || roomy ? null : (
            <>
              <UsersRound className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="num">{state.guests}</span>
              <span className="text-ink-3">·</span>
            </>
          )}
          <span className="num">{amount(state.total)}</span>
        </span>
      ) : null}

      {/* Corner marks (their meaning is in the legend and in the table's accessible name). */}
      {state.unsentCount > 0 ? <MarkDot icon={PencilLine} tone="accent" label={tr(m.unsentCount, { n: state.unsentCount })} className="absolute -end-2 -top-2" /> : null}
      {state.readyCount > 0 ? <MarkDot icon={BellRing} tone="good" label={tr(m.readyCount, { n: state.readyCount })} className="absolute -start-2 -top-2" /> : null}
    </button>
  );
}
