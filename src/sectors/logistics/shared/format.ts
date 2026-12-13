/**
 * Formatting shared by every logistics screen: corridor place names,
 * quantities (km, tonnes, litres), CSV amounts and the role lists behind the
 * money that a screen may show.
 */
import type { Role } from '@/core/auth';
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

/* --------------------------------- numbers -------------------------------- */

/** Decimals kept when a quantity (tonnes, m³, litres, km) is shown. */
export const QUANTITY_DECIMALS = 2;

/** `24` → "24", `7.5` → "7.5", `12.345` → "12.35" (km, tonnes, litres). */
export function formatQuantity(value: number, maxDecimals: number = QUANTITY_DECIMALS): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals }).format(value);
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
