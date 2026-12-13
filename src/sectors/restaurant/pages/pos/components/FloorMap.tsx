/**
 * The dining floor drawn from the tables' geometry: zones, round and rectangular tables with their chairs, and on
 * each table its state (free, occupied with a running timer, bill printed).
 *
 * The canvas is physical space, so it is laid out left-to-right in both languages — a floor plan must not mirror.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, PencilLine, UsersRound } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { cn } from '@/core/ui';
import { TABLE_STATUS_LABELS, TABLE_ZONE_LABELS, type TableState } from '@/sectors/restaurant/data';
import { countLabel, GUEST_FORMS, SEAT_FORMS, seatMarks, zoneBoxes } from '../lib';
import { m } from '../messages';
import { CountPill, Elapsed, TABLE_LOOK } from './bits';

/** Smallest canvas on which every table of a usual floor plan is a 48px target; smaller screens scroll. */
const MIN_CANVAS = { width: 560, height: 400 };

function useElementSize<T extends HTMLElement>(): [React.RefObject<T | null>, { width: number; height: number }] {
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
  const { tr } = useI18n();
  const [canvasRef, canvas] = useElementSize<HTMLDivElement>();
  const zones = useMemo(() => zoneBoxes(tables.map((state) => state.table)), [tables]);

  return (
    <div className="scrollbar-thin h-full min-h-0 overflow-auto overscroll-contain">
      <div
        ref={canvasRef}
        dir="ltr"
        role="group"
        aria-label={label}
        className="relative h-full w-full"
        style={{ minWidth: MIN_CANVAS.width, minHeight: MIN_CANVAS.height }}
      >
        {zones.map((zone) => (
          <div
            key={zone.zone}
            className="absolute rounded-xl border border-dashed border-line-strong bg-surface/70"
            style={{ left: `${zone.x}%`, top: `${zone.y}%`, width: `${zone.w}%`, height: `${zone.h}%` }}
          >
            <span className="absolute start-2.5 top-1 max-w-[calc(100%-1.25rem)] truncate text-[15px] font-medium text-ink-2">{tr(TABLE_ZONE_LABELS[zone.zone])}</span>
          </div>
        ))}
        {tables.map((state) => (
          <TableTile
            key={state.table.id}
            state={state}
            now={now}
            active={state.table.id === activeTableId}
            width={(state.table.w / 100) * canvas.width}
            height={(state.table.h / 100) * canvas.height}
            onPick={() => onPick(state)}
          />
        ))}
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
  // A round table loses its corners: count on less room for text.
  const roomy = height >= (round ? 132 : 112) && width >= (round ? 108 : 92);
  const medium = height >= (round ? 96 : 76);
  const statusLabel = tr(TABLE_STATUS_LABELS[status]);
  const seats = countLabel(table.seats, SEAT_FORMS, lang);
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
      {seatMarks(table).map((seat, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={cn('pointer-events-none absolute opacity-60', look.chair, seat.side === 'round' ? 'size-2 rounded-full' : 'h-1.5 w-4 rounded-full')}
          style={
            seat.side === 'round'
              ? {
                  left: `calc(50% + ${((seat.left - 50) / 50).toFixed(4)} * (50% + 8px) - 4px)`,
                  top: `calc(50% + ${((seat.top - 50) / 50).toFixed(4)} * (50% + 8px) - 4px)`,
                }
              : { left: `calc(${seat.left.toFixed(2)}% - 8px)`, ...(seat.side === 'top' ? { top: -10 } : { bottom: -10 }) }
          }
        />
      ))}

      <span dir={dir} className="flex max-w-full items-center gap-1 text-base font-bold">
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span className="num">{table.label}</span>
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

      {state.unsentCount > 0 ? (
        <CountPill icon={PencilLine} count={state.unsentCount} tone="accent" label={tr(m.unsentCount, { n: state.unsentCount })} className="absolute -end-1.5 -top-2.5" />
      ) : null}
      {state.readyCount > 0 ? (
        <CountPill icon={BellRing} count={state.readyCount} tone="good" label={tr(m.readyCount, { n: state.readyCount })} className="absolute -start-1.5 -top-2.5" />
      ) : null}
    </button>
  );
}
