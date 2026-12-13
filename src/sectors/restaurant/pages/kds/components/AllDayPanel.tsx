/** "All day": how many portions of each dish the tickets on the board still ask for. */
import { useId } from 'react';
import { ListChecks, Soup } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { cn } from '@/core/ui';
import type { AllDayRow } from '../board';
import { m } from '../messages';
import { STATION_ICONS } from '../visuals';

export interface AllDayPanelProps {
  rows: readonly AllDayRow[];
  /** Mark each dish with its station (the pass view mixes both). */
  showStation: boolean;
  id?: string;
  className?: string;
}

export function AllDayPanel({ rows, showStation, id, className }: AllDayPanelProps) {
  const { tr, L } = useI18n();
  const titleId = useId();
  const total = rows.reduce((sum, row) => sum + row.qty, 0);
  return (
    <section id={id} aria-labelledby={titleId} data-testid="kds-all-day" className={cn('flex min-h-0 flex-col bg-surface', className)}>
      <header className="shrink-0 border-b border-line px-3 py-2.5">
        <h2 id={titleId} className="flex items-center gap-2 text-lg font-semibold text-ink">
          <ListChecks className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
          <span>{tr(m.allDay)}</span>
        </h2>
        <p className="mt-0.5 text-[15px] leading-snug text-ink-2">{tr(m.allDayHint)}</p>
      </header>

      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-8 text-center">
          <span className="grid size-12 place-items-center rounded-lg bg-sunken text-ink-3">
            <Soup className="size-6" aria-hidden="true" />
          </span>
          <p className="text-base font-medium text-ink-2">{tr(m.allDayEmpty)}</p>
        </div>
      ) : (
        <ul className="scrollbar-thin min-h-0 flex-1 divide-y divide-line overflow-y-auto overscroll-contain max-lg:overflow-visible">
          {rows.map((row) => {
            const StationIcon = STATION_ICONS[row.station];
            return (
              <li key={row.key} data-testid="kds-all-day-row" data-item={row.itemId} data-qty={row.qty} className="flex items-start gap-3 px-3 py-2.5">
                <span className="num w-10 shrink-0 text-center text-2xl leading-7 font-bold text-ink">{row.qty}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] leading-7 font-semibold text-ink">
                    {L(row)}
                    {row.size ? <span className="font-medium text-ink-2"> {L(row.size)}</span> : null}
                  </span>
                  {row.startedQty > 0 ? (
                    <span className="flex items-baseline gap-1.5 text-[15px] text-ink-2">
                      <span>{tr(m.allDayStarted)}</span>
                      <span className="num font-semibold">{row.startedQty}</span>
                    </span>
                  ) : null}
                </span>
                {showStation ? <StationIcon className="mt-1 size-5 shrink-0 text-ink-3" aria-hidden="true" /> : null}
              </li>
            );
          })}
        </ul>
      )}

      <footer className="flex shrink-0 items-baseline justify-between gap-3 border-t border-line px-3 py-2.5 text-base text-ink-2">
        <span>{tr(m.allDayTotal)}</span>
        <span className="num text-xl font-bold text-ink" data-testid="kds-all-day-total">
          {total}
        </span>
      </footer>
    </section>
  );
}
