/** Small display pieces shared by the finance screens: invoice status, route, client, period filter, amount rows. */
import type { ReactNode } from 'react';
import { useI18n } from '@/core/i18n';
import type { DateVariant } from '@/core/date';
import type { ISODate, ISODateTime } from '@/core/types';
import { cn, DateInput, Select } from '@/core/ui';
import { RouteLabel as SharedRouteLabel, type RouteLabelProps } from '@/sectors/logistics/shared';
import type { PeriodChoice, PeriodPreset } from '../lib';
import { m } from '../messages';

export { AmountRows, INVOICE_STATUS_ICON, InvoiceStatusBadge, type AmountRow } from '@/sectors/logistics/shared';

/**
 * A date in the interface language, kept on one line with tabular figures.
 * Not the `num` class: an Arabic numeric date carries its own direction marks and must follow the text direction.
 */
export function DateText({ value, variant = 'short', className }: { value: ISODate | ISODateTime | null | undefined; variant?: DateVariant; className?: string }) {
  const { date } = useI18n();
  return <span className={cn('tabular whitespace-nowrap', className)}>{date(value, variant)}</span>;
}

/** A route in a finance table: corridor names without their bracketed qualifiers unless asked otherwise. */
export function RouteLabel({ short = true, ...props }: RouteLabelProps) {
  return <SharedRouteLabel short={short} {...props} />;
}

/** A client's name with the account code underneath: the usual first column of a finance table. */
export function ClientCell({ name, code, className }: { name: string; code?: string; className?: string }) {
  return (
    <span className={cn('flex min-w-0 flex-col', className)}>
      <span className="truncate font-medium text-ink" title={name}>
        {name}
      </span>
      {code ? <span className="num text-xs text-ink-2">{code}</span> : null}
    </span>
  );
}

const PRESETS: readonly PeriodPreset[] = ['all', 'month', 'last30', 'last90', 'fy', 'custom'];
const PRESET_LABEL = {
  all: m.periodAll,
  month: m.periodMonth,
  last30: m.periodLast30,
  last90: m.periodLast90,
  fy: m.periodFy,
  custom: m.periodCustom,
} as const;

/**
 * Period filter: a preset list and, for "Custom dates", two date fields.
 * Lives in the filter row above the tables and charts it scopes.
 */
export function PeriodFilter({
  value,
  onChange,
  presets = PRESETS,
  today,
  className,
}: {
  value: PeriodChoice;
  onChange: (value: PeriodChoice) => void;
  presets?: readonly PeriodPreset[];
  today: ISODate;
  className?: string;
}) {
  const { tr } = useI18n();
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <Select
        aria-label={tr(m.period)}
        value={value.preset}
        onChange={(preset) => onChange({ ...value, preset: preset as PeriodPreset })}
        options={presets.map((preset) => ({ value: preset, label: tr(PRESET_LABEL[preset]) }))}
        className="w-full sm:w-44"
      />
      {value.preset === 'custom' ? (
        <>
          <DateInput aria-label={tr(m.periodFrom)} value={value.from} max={value.to || today} onChange={(from) => onChange({ ...value, from })} className="w-[calc(50%-0.25rem)] sm:w-40" />
          <DateInput aria-label={tr(m.periodTo)} value={value.to} min={value.from || undefined} onChange={(to) => onChange({ ...value, to })} className="w-[calc(50%-0.25rem)] sm:w-40" />
        </>
      ) : null}
    </div>
  );
}
