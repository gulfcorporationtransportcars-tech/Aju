/**
 * Formatting shared by every logistics screen: corridor place names,
 * quantities (km, tonnes, litres), CSV amounts and the role lists behind the
 * money that a screen may show.
 */
import type { Role } from '@/core/auth';
import { ltr } from '@/core/i18n';
import { formatAmount } from '@/core/money';
import type { Baisa, Lang } from '@/core/types';
import { getLocation, LOGISTICS_ROLES } from '@/sectors/logistics/data';

/* --------------------------------- places --------------------------------- */

/** A corridor node's name without its bracketed qualifier: "Muscat (Rusayl logistics)" → "Muscat". */
export function shortPlaceName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/u, '').trim() || name;
}

/** Localised name of a corridor node (the id itself when the node is unknown). */
export function placeName(id: string | null | undefined, lang: Lang, short = false): string {
  const location = getLocation(id);
  if (!location) return id ?? '';
  const name = lang === 'ar' ? location.name_ar : location.name_en;
  return short ? shortPlaceName(name) : name;
}

/* ---------------------------------- codes ---------------------------------- */

/**
 * A document number or code (`WB-2026-02076`) for plain-text messages such as toasts: kept left to right
 * inside Arabic, and glued at its hyphens (a word joiner after each) so a wrapping line never splits it
 * into "WB-2026-" and "02076". Screens with markup use a `num` span or `DocText` instead.
 */
export function wholeCode(code: string): string {
  return ltr(code.replace(/-/g, '-\u2060'));
}

/* --------------------------------- numbers -------------------------------- */

/** Decimals kept when a quantity (tonnes, m³, litres, km) is shown. */
export const QUANTITY_DECIMALS = 2;

/** `24` → "24", `7.5` → "7.5", `12.345` → "12.35" (km, tonnes, litres). */
export function formatQuantity(value: number, maxDecimals: number = QUANTITY_DECIMALS): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals }).format(value);
}

/**
 * A rate in baisa per unit (per litre, per km) as rials with four decimals and the currency label:
 * `250.5` → "OMR 0.2505" / "0.2505 ر.ع.". Not an amount of money: a rate rounded to three decimals no longer
 * multiplies back to the figure it explains (78.6 L × 0.250 ≠ 19.691).
 */
export function formatRate(baisaPerUnit: number, lang: Lang): string {
  const rials = new Intl.NumberFormat('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(baisaPerUnit / 1000);
  return lang === 'ar' ? `${rials} ر.ع.\u200F` : `OMR ${rials}`;
}

/** An amount for a CSV cell: rials with exactly three decimals and no thousands separator, so a spreadsheet reads it as a number. */
export function csvMoney(value: Baisa): string {
  return formatAmount(value, { grouping: false });
}

/* ---------------------------------- roles ---------------------------------- */

/** Revenue, receivables, margins and invoicing figures: the roles that may open the billing screens. */
export const FINANCE_ROLES: readonly Role[] = LOGISTICS_ROLES.billing;

/** Fuel and maintenance money: the roles that may open the fuel and workshop registers (the fleet roles and the freight accountant). */
export const COST_ROLES: readonly Role[] = [...LOGISTICS_ROLES.fleet, 'logistics_accountant'];
