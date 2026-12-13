/** Number wording shared by the finance and administration screens. */
import { formatNumber } from '@/core/date';
import { ltr } from '@/core/i18n';
import { formatAmount } from '@/core/money';
import type { Lang } from '@/core/types';

/** `5` → "5", `7.5` → "7.5": a VAT rate as it is written on documents. */
export const formatRate = (rate: number): string => formatNumber(rate, { maxDecimals: 2 });

/** `5` → "5%", `7.5` → "7.5%": the same on every screen and printout of the portal. */
export const formatRatePct = (rate: number): string => `${formatRate(rate)}%`;

/**
 * The rate for a sentence or a joined label: "5%" kept whole and left to right
 * inside Arabic text (a bare "5%" there reads "%5"). Put the sign in the
 * variable, never in the message text.
 */
export const ratePctInText = (rate: number): string => ltr(formatRatePct(rate));

/** The minus sign the money formatter writes, so a signed change and an amount in one row match. */
export const MINUS_SIGN = formatAmount(-1).charAt(0);

/**
 * A change with its sign: "+15.9", "-3.5", "0.0". Written with the money
 * formatter's minus ({@link MINUS_SIGN}); a change that rounds to zero has no sign.
 */
export function formatSigned(value: number, decimals = 1): string {
  const factor = 10 ** decimals;
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * factor)) / factor;
  if (rounded === 0 || !Number.isFinite(rounded)) return formatNumber(0, { decimals });
  return `${rounded > 0 ? '+' : MINUS_SIGN}${formatNumber(Math.abs(rounded), { decimals })}`;
}

/** Join short phrases with the comma of the language: "FY 2026, Group total" / "السنة المالية 2026، إجمالي المجموعة". */
export function commaJoin(lang: Lang, ...parts: string[]): string {
  return parts.filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
}
