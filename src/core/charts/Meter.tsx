/**
 * Meter — one ratio against a scale, with an optional target tick: fleet
 * utilisation, food-cost %, budget used. The fill carries the tone and the
 * track is the soft step of the same colour, so state reads across the whole
 * bar. A value — or a target — past `max` stretches the scale and marks where
 * the limit was, so neither is ever clipped or silently dropped.
 */
import { CircleCheck, OctagonAlert, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { formatNumber } from '@/core/date';
import { useI18n, type Msg } from '@/core/i18n';
import { cn } from './cn';
import { chartMessages } from './messages';
import { isolate } from './text';

export type MeterTone = 'accent' | 'good' | 'warn' | 'bad';

export interface MeterProps {
  value: number;
  /** The full scale. Default 100. */
  max?: number;
  /** Draws a tick at this value and names it under the bar. */
  target?: number;
  label: string;
  /** Text for the value. Default: the percentage of `max`. */
  valueLabel?: string;
  /** Text for the target. Default: its percentage of `max`. */
  targetLabel?: string;
  /** `accent` (default) is neutral; `good` / `warn` / `bad` state a status and add its icon. */
  tone?: MeterTone;
  /** `md` (default) names the target under the bar; `sm` is a compact row for lists and tables. */
  size?: 'sm' | 'md';
  className?: string;
}

const TONES: Record<MeterTone, { fill: string; track: string; ink: string; icon?: LucideIcon; word?: Msg }> = {
  accent: { fill: 'bg-accent', track: 'bg-accent-soft', ink: 'text-accent-ink' },
  good: { fill: 'bg-good', track: 'bg-good-soft', ink: 'text-good', icon: CircleCheck, word: chartMessages.toneGood },
  warn: { fill: 'bg-warn-fill', track: 'bg-warn-soft', ink: 'text-warn', icon: TriangleAlert, word: chartMessages.toneWarn },
  bad: { fill: 'bg-bad', track: 'bg-bad-soft', ink: 'text-bad', icon: OctagonAlert, word: chartMessages.toneBad },
};

const percent = (part: number, whole: number) => `${formatNumber((part / whole) * 100, { decimals: 0, maxDecimals: 1 })}%`;

export function Meter({ value, max = 100, target, label, valueLabel, targetLabel, tone = 'accent', size = 'md', className }: MeterProps) {
  const { tr, isRTL } = useI18n();
  const full = max > 0 && Number.isFinite(max) ? max : 100;
  const current = Number.isFinite(value) ? Math.max(0, value) : 0;
  const hasTarget = target !== undefined && Number.isFinite(target) && target >= 0;
  // Past the limit the scale stretches to the value (or the target), and a tick shows where 100% was.
  const scaleEnd = Math.max(full, current, hasTarget ? target : 0);
  const over = scaleEnd > full;
  const { fill, track, ink, icon: Icon, word } = TONES[tone];
  const valueText = valueLabel ?? percent(current, full);
  const targetText = hasTarget ? tr(chartMessages.targetValue, { value: isolate(targetLabel ?? percent(target, full)) }) : '';
  const limitText = over ? tr(chartMessages.limitValue, { value: isolate(percent(full, full)) }) : '';
  const separator = isRTL ? '، ' : ', ';
  const spoken = [valueText, word ? tr(word) : '', targetText, limitText].filter(Boolean).join(separator);
  const tick = (at: number) => ({ insetInlineStart: `calc(${(at / scaleEnd) * 100}% - 1px)` });
  const caption = [targetText, limitText].filter(Boolean);

  return (
    <div className={cn('w-full min-w-0', className)} data-chart-meter={tone}>
      <div className={cn('flex items-baseline justify-between gap-3', size === 'sm' ? 'text-xs' : 'text-sm')}>
        <span className="min-w-0 text-ink-2">{label}</span>
        <span className="flex shrink-0 items-center gap-1">
          {Icon && word ? (
            <span title={tr(word)} className={cn('inline-flex', ink)}>
              <Icon aria-hidden="true" size={size === 'sm' ? 13 : 15} strokeWidth={2.25} />
            </span>
          ) : null}
          <span dir="auto" className="tabular whitespace-nowrap font-semibold text-ink">
            {valueText}
          </span>
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={scaleEnd}
        aria-valuenow={current}
        aria-valuetext={spoken}
        className={cn('relative', size === 'sm' ? 'mt-1' : 'mt-1.5')}
      >
        <div className={cn('chart-fill overflow-hidden rounded-full', track, size === 'sm' ? 'h-1.5' : 'h-2')}>
          <div className={cn('chart-fill h-full rounded-full', fill)} style={{ width: `${(current / scaleEnd) * 100}%` }} />
        </div>
        {hasTarget ? (
          <span aria-hidden="true" data-chart-target="" className="chart-fill absolute -inset-y-1 w-0.5 rounded-full bg-ink ring-1 ring-surface" style={tick(target)} />
        ) : null}
        {over ? <span aria-hidden="true" className="chart-fill absolute -inset-y-0.5 w-0.5 rounded-full bg-ink-2 ring-1 ring-surface" style={tick(full)} /> : null}
      </div>
      {size === 'md' && caption.length ? (
        <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-ink-3">
          {caption.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </p>
      ) : null}
    </div>
  );
}
