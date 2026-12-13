/**
 * The floor as a list: tables grouped by zone, each a large card with its state. The alternative to the floor map
 * for phones and screen readers, and — in its `dense` form — the narrow tables panel beside the menu.
 */
import { useMemo } from 'react';
import { BellRing, PencilLine, ReceiptText, UsersRound } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { cn, Money } from '@/core/ui';
import { TABLE_STATUS_LABELS, TABLE_ZONE_LABELS, TABLE_ZONES, type TableState } from '@/sectors/restaurant/data';
import { countLabel, GUEST_FORMS, SEAT_FORMS } from '../lib';
import { m } from '../messages';
import { CountPill, Elapsed, TABLE_LOOK } from './bits';

export interface TableListProps {
  tables: readonly TableState[];
  activeTableId: string | null;
  now: number;
  /** Two narrow columns of compact cards (the panel docked beside the menu). */
  dense?: boolean;
  onPick: (state: TableState) => void;
}

export function TableList({ tables, activeTableId, now, dense = false, onPick }: TableListProps) {
  const { tr } = useI18n();
  const zones = useMemo(
    () => TABLE_ZONES.map((zone) => ({ zone, tables: tables.filter((state) => state.table.zone === zone) })).filter((group) => group.tables.length > 0),
    [tables],
  );
  return (
    <div className="flex flex-col gap-4">
      {zones.map((group) => (
        <section key={group.zone} aria-label={tr(TABLE_ZONE_LABELS[group.zone])}>
          <h3 className="mb-1.5 text-[15px] font-semibold text-ink-2">{tr(TABLE_ZONE_LABELS[group.zone])}</h3>
          <ul className={cn('grid', dense ? 'grid-cols-2 gap-1.5' : 'grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2')}>
            {group.tables.map((state) => (
              <li key={state.table.id} className="min-w-0">
                <TableCard state={state} now={now} dense={dense} active={state.table.id === activeTableId} onPick={() => onPick(state)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function TableCard({ state, now, dense, active, onPick }: { state: TableState; now: number; dense: boolean; active: boolean; onPick: () => void }) {
  const { tr, lang } = useI18n();
  const { table, status } = state;
  const look = TABLE_LOOK[status];
  const Icon = look.icon;
  const busy = status !== 'free';
  const statusLabel = tr(TABLE_STATUS_LABELS[status]);

  return (
    <button
      type="button"
      onClick={onPick}
      aria-current={active ? 'true' : undefined}
      data-testid={`pos-table-${table.label}`}
      data-status={status}
      className={cn(
        'relative flex w-full min-w-0 flex-col justify-center gap-0.5 rounded-xl border-2 text-start leading-tight transition-[background-color,border-color] active:brightness-95',
        dense ? 'min-h-16 px-2.5 py-1.5' : 'min-h-24 px-3 py-2.5',
        look.tile,
        active && 'outline-2 outline-offset-2 outline-accent',
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-base font-bold">
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">{tr(m.tableLabel, { label: '' })}</span>
          <span className="num">{table.label}</span>
        </span>
        {busy && state.occupiedSince && !dense ? <Elapsed since={state.occupiedSince} now={now} className="text-[15px] font-semibold" /> : null}
        {!busy && !dense ? <span className="truncate text-[15px] text-ink-2">{countLabel(table.seats, SEAT_FORMS, lang)}</span> : null}
      </span>

      {dense ? (
        busy && state.occupiedSince ? (
          <span className="flex items-center gap-1.5 text-[15px] font-semibold">
            {status === 'bill_printed' ? <ReceiptText className="size-3.5 shrink-0" aria-hidden="true" /> : null}
            <span className="sr-only">{statusLabel}</span>
            <Elapsed since={state.occupiedSince} now={now} />
          </span>
        ) : (
          <span className="truncate text-[15px] text-ink-2">{statusLabel}</span>
        )
      ) : (
        <>
          <span className={cn('truncate text-[15px]', !busy && 'text-ink-2')}>{statusLabel}</span>
          {busy ? (
            <span className="flex items-center justify-between gap-2 text-[15px]">
              <span className="flex min-w-0 items-center gap-1">
                <UsersRound className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{countLabel(state.guests, GUEST_FORMS, lang)}</span>
              </span>
              <Money value={state.total} plain tone="none" className="font-semibold" />
            </span>
          ) : null}
        </>
      )}

      {state.unsentCount > 0 || state.readyCount > 0 ? (
        <span className={cn('flex items-center gap-1', dense ? 'absolute end-1.5 top-1.5' : 'mt-0.5')}>
          {state.readyCount > 0 ? <CountPill icon={BellRing} count={state.readyCount} tone="good" label={tr(m.readyCount, { n: state.readyCount })} /> : null}
          {state.unsentCount > 0 ? <CountPill icon={PencilLine} count={state.unsentCount} tone="accent" label={tr(m.unsentCount, { n: state.unsentCount })} /> : null}
        </span>
      ) : null}
    </button>
  );
}
