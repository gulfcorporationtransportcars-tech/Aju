import { useI18n } from '@/core/i18n';
import { cn } from './cn';
import { chartColorVar } from './colors';
import { chartMessages } from './messages';
import type { ChartSeries, LegendMark } from './types';

export interface ChartLegendProps {
  series: readonly ChartSeries[];
  /** Swatch shape mirrors the mark: `box` for bars and areas (default), `line` for lines. */
  mark?: LegendMark;
  className?: string;
}

/**
 * Series legend. The swatch carries the colour; the name is always set in a
 * text ink so it stays readable whatever the hue. Colours follow the same
 * fixed slot order as the chart.
 */
export function ChartLegend({ series, mark = 'box', className }: ChartLegendProps) {
  const { tr } = useI18n();
  if (series.length === 0) return null;
  return (
    <ul aria-label={tr(chartMessages.legend)} className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2', className)}>
      {series.map((s, index) => (
        <li key={s.id} className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn('shrink-0', mark === 'line' ? 'h-0.5 w-3.5 rounded-full' : 'size-2.5 rounded-[3px]')}
            style={{ background: chartColorVar(s.color, index) }}
          />
          <span className="truncate">{s.label}</span>
        </li>
      ))}
    </ul>
  );
}
