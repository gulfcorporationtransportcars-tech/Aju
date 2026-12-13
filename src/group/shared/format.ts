/** Number wording shared by the finance and administration screens. */
import { formatNumber } from '@/core/date';

/** `5` → "5", `7.5` → "7.5": a VAT rate as it is written on documents. */
export const formatRate = (rate: number): string => formatNumber(rate, { maxDecimals: 2 });

/** `5` → "5%", `7.5` → "7.5%": the same on every screen and printout of the portal. */
export const formatRatePct = (rate: number): string => `${formatRate(rate)}%`;
