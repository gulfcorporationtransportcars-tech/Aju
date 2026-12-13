/** A change against the comparison period: direction icon, signed figure, and a tone that says whether it is good news. */
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { cn } from '@/core/ui';
import { formatSigned } from '@/group/shared/format';
import { fm } from '../messages';

const m = defineMessages({
  favourable: { en: 'favourable change', ar: 'تغيّر إيجابي' },
  unfavourable: { en: 'unfavourable change', ar: 'تغيّر سلبي' },
  noChange: { en: 'no change', ar: 'بلا تغيير' },
});

export interface DeltaProps {
  /** The change; `null` renders a dash (nothing to compare with). */
  value: number | null;
  /** `pct` prints a percentage, `pts` percentage points (for margins). */
  unit?: 'pct' | 'pts';
  /** Which direction is good news. Default `up`; `down` for costs. */
  goodWhen?: 'up' | 'down';
  className?: string;
}

export function Delta({ value, unit = 'pct', goodWhen = 'up', className }: DeltaProps) {
  const { tr } = useI18n();
  if (value === null || !Number.isFinite(value)) return <span className={cn('text-ink-3', className)}>—</span>;
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * 10)) / 10;
  const direction = rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
  const good = direction === 'flat' ? null : direction === goodWhen;
  const Icon = direction === 'up' ? ArrowUp : direction === 'down' ? ArrowDown : Minus;
  // The same minus sign as the amounts beside it.
  const figure = formatSigned(value, 1);
  return (
    <span className={cn('inline-flex items-center gap-0.5 font-medium whitespace-nowrap', good === null ? 'text-ink-2' : good ? 'text-good' : 'text-bad', className)}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="num">{unit === 'pct' ? `${figure}%` : figure}</span>
      {unit === 'pts' ? <span className="ms-0.5">{tr(fm.points)}</span> : null}
      <span className="sr-only">{tr(good === null ? m.noChange : good ? m.favourable : m.unfavourable)}</span>
    </span>
  );
}
