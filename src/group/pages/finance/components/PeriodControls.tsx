/** The one filter row above every finance report: fiscal year, period switch, and the month or the custom dates. */
import type { ReactNode } from 'react';
import { fiscalMonths } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useMediaQuery } from '@/core/lib/hooks';
import { DateInput, Field, SegmentedControl, Select, cn } from '@/core/ui';
import { fiscalYearLabel, type PeriodMode } from '../lib/period';
import type { PeriodState } from '../lib/usePeriod';
import { fm, MODE_LABEL } from '../messages';

export interface PeriodControlsProps {
  period: PeriodState;
  /** Offer the custom date range (the statement does; the overview and VAT do not). */
  allowCustom?: boolean;
  /** Extra controls on the same row (sector scope, comparison switch). */
  children?: ReactNode;
  className?: string;
}

export function PeriodControls({ period, allowCustom = false, children, className }: PeriodControlsProps) {
  const { tr, lang, month } = useI18n();
  const narrow = useMediaQuery('(max-width: 639px)');
  const { selection, range, years, update } = period;
  const modes: PeriodMode[] = allowCustom ? ['fy', 'ytd', 'month', 'custom'] : ['fy', 'ytd', 'month'];
  const custom = selection.mode === 'custom';
  // A custom range starts from the dates currently on screen. A bound moved past the other one takes it along,
  // so the range is never backwards.
  const changeMode = (mode: PeriodMode) => update(mode === 'custom' ? { mode, from: range.from, to: range.to } : { mode });

  return (
    <div className={cn('no-print flex flex-wrap items-end gap-x-4 gap-y-3 rounded-lg border border-line bg-surface p-3', className)}>
      <Field label={tr(fm.fiscalYear)} className="w-full sm:w-72">
        <Select
          value={String(selection.fy)}
          onChange={(value) => update({ fy: Number(value) })}
          options={years.map((year) => ({ value: String(year), label: fiscalYearLabel(year, lang) }))}
          disabled={custom}
        />
      </Field>
      <Field label={tr(fm.periodSwitch)} className="w-full sm:w-auto">
        {narrow && modes.length > 3 ? (
          // Four choices do not fit a phone's width as segments; the native picker does.
          <Select value={selection.mode} onChange={(value) => changeMode(value as PeriodMode)} options={modes.map((mode) => ({ value: mode, label: tr(MODE_LABEL[mode]) }))} />
        ) : (
          <SegmentedControl<PeriodMode>
            label={tr(fm.periodSwitch)}
            value={selection.mode}
            block={narrow}
            onChange={changeMode}
            options={modes.map((mode) => ({ value: mode, label: tr(MODE_LABEL[mode]), testId: `period-${mode}` }))}
          />
        )}
      </Field>
      {selection.mode === 'month' ? (
        <Field label={tr(fm.monthSelect)} className="w-full sm:w-48">
          <Select
            value={selection.month}
            onChange={(value) => update({ month: value })}
            options={fiscalMonths(selection.fy).map((key) => ({ value: key, label: month(key, 'long') }))}
          />
        </Field>
      ) : null}
      {custom ? (
        <>
          <Field label={tr(fm.fromDate)} className="w-[calc(50%-0.5rem)] sm:w-40">
            <DateInput value={selection.from} max={selection.to} onChange={(value) => value && update(value > selection.to ? { from: value, to: value } : { from: value })} />
          </Field>
          <Field label={tr(fm.toDate)} className="w-[calc(50%-0.5rem)] sm:w-40">
            <DateInput value={selection.to} min={selection.from} onChange={(value) => value && update(value < selection.from ? { from: value, to: value } : { to: value })} />
          </Field>
        </>
      ) : null}
      {children}
    </div>
  );
}
