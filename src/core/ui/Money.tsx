/** Omani Rial amounts: always 3 decimals, Latin digits, left-to-right. */
import { useI18n } from '../i18n';
import type { Baisa } from '../types';
import { cn } from './cn';

export interface MoneyProps {
  /** Integer baisa (1 OMR = 1000). */
  value: Baisa;
  /** Number only, no currency label — for table columns that name the currency in the header. */
  plain?: boolean;
  /** `auto` (default) prints negative amounts in the bad tone; `none` keeps the inherited colour. */
  tone?: 'auto' | 'none';
  /** Semibold — totals and balances. */
  strong?: boolean;
  className?: string;
}

/**
 * `<Money value={12500} />` → `OMR 12.500` / `12.500 ر.ع.`
 *
 * The amount comes from `useI18n().money` / `.amount`, so the text is identical to
 * what stores and documents print. The currency label is wrapped in `<bdi>` so the
 * Arabic abbreviation keeps its trailing dot on the correct side inside the LTR `num` span.
 */
export function Money({ value, plain = false, tone = 'auto', strong = false, className }: MoneyProps) {
  const { money, amount } = useI18n();
  const number = amount(value);
  const full = plain ? number : money(value);
  const at = full.indexOf(number);
  const classes = cn('num', strong && 'font-semibold', tone === 'auto' && value < 0 && 'text-bad', className);

  if (plain || at < 0) return <span className={classes}>{full}</span>;

  const before = full.slice(0, at);
  const after = full.slice(at + number.length);
  const unitBefore = before.trimEnd();
  const unitAfter = after.trimStart();
  return (
    <span className={classes}>
      {unitBefore ? <bdi data-money-unit="">{unitBefore}</bdi> : null}
      {before.slice(unitBefore.length)}
      {number}
      {after.slice(0, after.length - unitAfter.length)}
      {unitAfter ? <bdi data-money-unit="">{unitAfter}</bdi> : null}
    </span>
  );
}
