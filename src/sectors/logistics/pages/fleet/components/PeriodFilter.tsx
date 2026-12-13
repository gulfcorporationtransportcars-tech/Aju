/** The report period control: a preset list, plus a from / to date pair when "Custom dates" is chosen. */
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { DateInput, Field, Select } from '@/core/ui';
import type { PeriodFilterState } from '../hooks';
import type { PeriodKey } from '../lib';
import { m } from '../messages';

export function PeriodFilter({ filter }: { filter: PeriodFilterState }) {
  const { tr } = useI18n();
  const today = todayISO();
  return (
    <>
      <Field label={tr(m.periodLabel)} className="w-full sm:w-48">
        <Select value={filter.key} onChange={(value) => filter.setKey(value as PeriodKey)} options={filter.options} />
      </Field>
      {filter.key === 'custom' ? (
        <>
          <Field label={tr(m.periodFrom)} className="w-[calc(50%-0.375rem)] sm:w-40">
            <DateInput value={filter.from} onChange={filter.setFrom} max={filter.to || today} />
          </Field>
          <Field label={tr(m.periodTo)} className="w-[calc(50%-0.375rem)] sm:w-40">
            <DateInput value={filter.to} onChange={filter.setTo} min={filter.from || undefined} max={today} />
          </Field>
        </>
      ) : null}
    </>
  );
}
