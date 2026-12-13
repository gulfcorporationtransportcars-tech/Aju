/** Small display pieces shared by the finance screens: invoice status, route, client, period filter, amount rows. */
import type { ReactNode } from 'react';
import { ArrowRight, Ban, CircleCheck, CircleDashed, CircleDot, Clock, type LucideIcon } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import type { DateVariant } from '@/core/date';
import type { ISODate, ISODateTime } from '@/core/types';
import { Badge, cn, DateInput, Select } from '@/core/ui';
import { INVOICE_DISPLAY_TONE, invoiceDisplayStatus, type InvoiceDisplayStatus } from '@/sectors/logistics/data';
import { placeName, type PeriodChoice, type PeriodPreset } from '../lib';
import { m } from '../messages';

/** One icon per invoice state, so the state never relies on colour alone. */
export const INVOICE_STATUS_ICON: Record<InvoiceDisplayStatus, LucideIcon> = {
  unpaid: CircleDashed,
  partially_paid: CircleDot,
  paid: CircleCheck,
  overdue: Clock,
  void: Ban,
};

export function InvoiceStatusBadge({ status, size }: { status: InvoiceDisplayStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  return (
    <Badge tone={INVOICE_DISPLAY_TONE[status]} icon={INVOICE_STATUS_ICON[status]} size={size}>
      {tr(invoiceDisplayStatus[status])}
    </Badge>
  );
}

/**
 * A date in the interface language, kept on one line with tabular figures.
 * Not the `num` class: an Arabic numeric date carries its own direction marks and must follow the text direction.
 */
export function DateText({ value, variant = 'short', className }: { value: ISODate | ISODateTime | null | undefined; variant?: DateVariant; className?: string }) {
  const { date } = useI18n();
  return <span className={cn('tabular whitespace-nowrap', className)}>{date(value, variant)}</span>;
}

/** Origin, a direction arrow that mirrors in Arabic, destination. */
export function RouteLabel({ originId, destinationId, short = true, className }: { originId: string; destinationId: string; short?: boolean; className?: string }) {
  const { lang, tr } = useI18n();
  return (
    <span
      className={cn('inline-flex max-w-full min-w-0 items-center gap-1.5 align-middle', className)}
      title={tr(m.routeFromTo, { from: placeName(originId, lang), to: placeName(destinationId, lang) })}
    >
      <span className="min-w-0 truncate">{placeName(originId, lang, short)}</span>
      <ArrowRight className="rtl-flip size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      <span className="sr-only">{tr(m.to)}</span>
      {/* The destination keeps its name; a long origin gives way first. */}
      <span className="max-w-[60%] shrink-0 truncate">{placeName(destinationId, lang, short)}</span>
    </span>
  );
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

export interface AmountRow {
  label: ReactNode;
  value: ReactNode;
  /** The closing figure of the block (total, balance, margin). */
  strong?: boolean;
  /** Secondary line under the label (basis of an estimate, a rate). */
  note?: ReactNode;
}

/**
 * A totals block: labels at the inline start, amounts in a column flush right
 * in both languages so the decimals line up.
 */
export function AmountRows({ rows, className }: { rows: readonly AmountRow[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 divide-y divide-line', className)}>
      {rows.map((row, index) => (
        <div key={index} className="col-span-2 grid grid-cols-subgrid items-baseline py-2">
          <dt className={cn('min-w-0 text-[13px]', row.strong ? 'font-semibold text-ink' : 'text-ink-2')}>
            {row.label}
            {row.note ? <span className="mt-0.5 block text-xs font-normal text-ink-2">{row.note}</span> : null}
          </dt>
          <dd className={cn('text-sm ltr:text-end rtl:text-start', row.strong ? 'font-semibold text-ink' : 'text-ink')}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
