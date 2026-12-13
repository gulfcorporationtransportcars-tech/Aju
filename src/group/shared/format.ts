/** Number wording shared by the finance and administration screens. */
import { formatNumber } from '@/core/date';
import type { Lang } from '@/core/types';

/** `5` → "5", `7.5` → "7.5": a VAT rate as it is written on documents. */
export const formatRate = (rate: number): string => formatNumber(rate, { maxDecimals: 2 });

/** `5` → "5%", `7.5` → "7.5%": the same on every screen and printout of the portal. */
export const formatRatePct = (rate: number): string => `${formatRate(rate)}%`;

/** Join short phrases with the comma of the language: "FY 2026, Group total" / "السنة المالية 2026، إجمالي المجموعة". */
export function commaJoin(lang: Lang, ...parts: string[]): string {
  return parts.filter(Boolean).join(lang === 'ar' ? '، ' : ', ');
}
