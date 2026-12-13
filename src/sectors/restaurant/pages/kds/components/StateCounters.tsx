/** Summary counters of the board: how many tickets are new, preparing, delayed and ready. */
import { useI18n } from '@/core/i18n';
import { cn } from '@/core/ui';
import { KDS_STATE_LABELS, KDS_STATES, type KdsStationCounts } from '@/sectors/restaurant/data';
import { m } from '../messages';
import { STATE_VISUALS } from '../visuals';

export function StateCounters({ counts, className }: { counts: KdsStationCounts; className?: string }) {
  const { tr } = useI18n();
  return (
    <dl aria-label={tr(m.counters)} className={cn('grid grid-cols-2 gap-2 sm:flex sm:flex-wrap', className)}>
      {KDS_STATES.map((state) => {
        const visual = STATE_VISUALS[state];
        const Icon = visual.icon;
        const count = counts[state];
        return (
          <div
            key={state}
            data-testid={`kds-count-${state}`}
            data-count={count}
            // A state with no tickets steps back, so the ones that need attention stand out.
            className={cn('flex h-12 min-w-0 items-center gap-2 rounded-lg px-3', count > 0 ? visual.band : 'bg-sunken text-ink-2')}
          >
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            <dt className="min-w-0 truncate text-base font-medium">{tr(KDS_STATE_LABELS[state])}</dt>
            <dd className="num ms-auto text-xl font-bold sm:ms-1">{count}</dd>
          </div>
        );
      })}
    </dl>
  );
}
