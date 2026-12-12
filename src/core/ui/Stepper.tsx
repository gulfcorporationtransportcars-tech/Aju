/**
 * `StatusPipeline` — where a document stands in an ordered flow.
 *
 * ```tsx
 * <StatusPipeline
 *   label={tr(m.tripStatus)}
 *   current={trip.status}
 *   steps={[
 *     { id: 'booked', label: tr(m.booked), caption: dateTime(trip.bookedAt) },
 *     { id: 'dispatched', label: tr(m.dispatched) },
 *     { id: 'delivered', label: tr(m.delivered) },
 *   ]}
 * />
 * ```
 *
 * Steps before `current` are completed (check icon), `current` is emphasised
 * (`aria-current="step"`), later steps are upcoming. If `current` matches no
 * step every step is shown as upcoming.
 */
import { Check, type LucideIcon } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import type { Tone } from './Badge';
import { cn } from './cn';

const m = defineMessages({
  completed: { en: 'Completed', ar: 'مكتملة' },
  current: { en: 'Current step', ar: 'الخطوة الحالية' },
  upcoming: { en: 'Upcoming', ar: 'قادمة' },
});

export interface PipelineStep {
  id: string;
  label: string;
  /** Secondary line — usually when the step happened. */
  caption?: string;
  icon?: LucideIcon;
}

export interface StatusPipelineProps {
  steps: readonly PipelineStep[];
  /** Id of the current step. */
  current: string;
  /** Accessible name of the list. */
  label: string;
  size?: 'sm' | 'md';
  orientation?: 'horizontal' | 'vertical';
  /** Colour of the current step; default `accent`. Use `good` for a finished flow, `bad` for a blocked one. */
  tone?: Tone;
  className?: string;
}

/** Solid marker of the current step. */
const TONE_SOLID: Record<Tone, string> = {
  neutral: 'bg-ink text-surface',
  accent: 'bg-accent text-accent-fg',
  good: 'bg-good text-surface',
  warn: 'bg-warn text-surface',
  bad: 'bg-bad text-surface',
  info: 'bg-info text-surface',
};

const TONE_LABEL: Record<Tone, string> = {
  neutral: 'text-ink',
  accent: 'text-accent-ink',
  good: 'text-good',
  warn: 'text-warn',
  bad: 'text-bad',
  info: 'text-info',
};

type StepState = 'completed' | 'current' | 'upcoming';

const SIZES = {
  sm: {
    marker: 'size-6 text-xs',
    icon: 'size-3.5',
    label: 'text-xs',
    caption: 'text-xs',
    // Horizontal connector: runs between the markers of two neighbouring steps.
    connectorH: 'top-3 -start-[calc(50%-1.125rem)] end-[calc(50%+1.125rem)]',
    connectorV: 'top-7 bottom-1 start-3',
    gapV: 'pb-4',
  },
  md: {
    marker: 'size-8 text-sm',
    icon: 'size-4',
    label: 'text-sm',
    caption: 'text-xs',
    connectorH: 'top-4 -start-[calc(50%-1.375rem)] end-[calc(50%+1.375rem)]',
    connectorV: 'top-9 bottom-1 start-4',
    gapV: 'pb-5',
  },
} as const;

export function StatusPipeline({
  steps,
  current,
  label,
  size = 'md',
  orientation = 'horizontal',
  tone = 'accent',
  className,
}: StatusPipelineProps) {
  const { tr } = useI18n();
  const currentIndex = steps.findIndex((step) => step.id === current);
  const sizes = SIZES[size];
  const horizontal = orientation === 'horizontal';

  const stateOf = (index: number): StepState =>
    currentIndex < 0 || index > currentIndex ? 'upcoming' : index === currentIndex ? 'current' : 'completed';

  const marker = (step: PipelineStep, index: number, state: StepState) => {
    const Icon = state === 'completed' ? Check : step.icon;
    return (
      <span
        aria-hidden="true"
        className={cn(
          'relative z-[1] flex shrink-0 items-center justify-center rounded-full font-semibold',
          sizes.marker,
          state === 'completed' && 'bg-accent-soft text-accent-ink',
          state === 'current' && TONE_SOLID[tone],
          state === 'upcoming' && 'border border-line-strong bg-surface text-ink-3',
        )}
      >
        {Icon ? <Icon className={sizes.icon} strokeWidth={state === 'completed' ? 2.5 : 2} /> : <span className="num">{index + 1}</span>}
      </span>
    );
  };

  const text = (step: PipelineStep, state: StepState) => (
    <span className={cn('flex min-w-0 flex-col', horizontal ? 'mt-2 items-center px-1 text-center' : 'pt-0.5')}>
      <span
        className={cn(
          sizes.label,
          'leading-snug text-balance',
          state === 'current' ? cn('font-semibold', TONE_LABEL[tone]) : state === 'completed' ? 'font-medium text-ink' : 'text-ink-3',
        )}
      >
        {step.label}
      </span>
      {step.caption ? <span className={cn(sizes.caption, 'mt-0.5 text-ink-3')}>{step.caption}</span> : null}
      <span className="sr-only">{tr(m[state])}</span>
    </span>
  );

  if (horizontal) {
    return (
      <ol
        aria-label={label}
        className={cn('scrollbar-thin flex w-full overflow-x-auto pt-px pb-1', className)}
      >
        {steps.map((step, index) => {
          const state = stateOf(index);
          return (
            <li
              key={step.id}
              aria-current={state === 'current' ? 'step' : undefined}
              className={cn('relative flex flex-1 flex-col items-center', size === 'sm' ? 'min-w-16' : 'min-w-20')}
            >
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  className={cn('absolute h-0.5 rounded-full', sizes.connectorH, state === 'upcoming' ? 'bg-line-strong' : 'bg-accent')}
                />
              ) : null}
              {marker(step, index, state)}
              {text(step, state)}
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <ol aria-label={label} className={cn('flex flex-col', className)}>
      {steps.map((step, index) => {
        const state = stateOf(index);
        const last = index === steps.length - 1;
        return (
          <li
            key={step.id}
            aria-current={state === 'current' ? 'step' : undefined}
            className={cn('relative flex items-start gap-3', !last && sizes.gapV)}
          >
            {!last ? (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute w-0.5 -translate-x-1/2 rounded-full rtl:translate-x-1/2',
                  sizes.connectorV,
                  stateOf(index + 1) === 'upcoming' ? 'bg-line-strong' : 'bg-accent',
                )}
              />
            ) : null}
            {marker(step, index, state)}
            {text(step, state)}
          </li>
        );
      })}
    </ol>
  );
}
