/**
 * A column of labelled amounts (costs, totals, margin). Unlike a plain key /
 * value list, a label may carry a note and is free to wrap, while the amounts
 * keep one column at the inline end, flush right in both languages so their
 * decimals line up.
 */
import type { ReactNode } from 'react';
import { cn } from '@/core/ui';

export interface AmountRow {
  label: ReactNode;
  /** Small print under the label (the basis of an estimate, where a figure comes from). */
  note?: ReactNode;
  value: ReactNode;
  /** A closing figure: total cost, margin, total including VAT, balance. */
  strong?: boolean;
}

export function AmountRows({ rows, className }: { rows: readonly AmountRow[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 divide-y divide-line', className)}>
      {rows.map((row, index) => (
        <div key={index} className="col-span-2 grid grid-cols-subgrid items-baseline py-2">
          <dt className={cn('min-w-0 text-[13px]', row.strong ? 'font-semibold text-ink' : 'text-ink-2')}>
            {row.label}
            {row.note != null && row.note !== false && row.note !== '' ? <span className="mt-0.5 block text-xs font-normal text-ink-2">{row.note}</span> : null}
          </dt>
          <dd className={cn('text-sm text-ink ltr:text-end rtl:text-start', row.strong && 'font-semibold')}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
