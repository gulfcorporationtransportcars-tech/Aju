/**
 * Omani Rial money engine.
 *
 * Every monetary value in the platform is an INTEGER number of baisa
 * (1 OMR = 1000 baisa). Floating-point rials never enter a store, a ledger or
 * a calculation — convert at the edges with `omr()` / `parseOMR()` and render
 * with `formatOMR()` / `formatAmount()` (always exactly 3 decimals).
 */
import type { Baisa, Lang } from './types';

export const BAISA_PER_OMR = 1000;

/** Convert a rial amount (e.g. a literal in seed data) to integer baisa. `omr(1.25) === 1250`. */
export function omr(rials: number): Baisa {
  return Math.round(rials * BAISA_PER_OMR);
}

/** Convert baisa to a rial number. For display maths only — never store the result. */
export function toRials(baisa: Baisa): number {
  return baisa / BAISA_PER_OMR;
}

/** Round to the nearest whole baisa, half away from zero. */
export function roundBaisa(value: number): Baisa {
  const r = Math.sign(value) * Math.round(Math.abs(value) + 1e-9);
  return r === 0 ? 0 : r;
}

/** `1234500` → `"1,234.500"` (always 3 decimals, Latin digits). */
export function formatAmount(baisa: Baisa, opts: { grouping?: boolean } = {}): string {
  const { grouping = true } = opts;
  const value = roundBaisa(baisa);
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const whole = Math.floor(abs / BAISA_PER_OMR);
  const frac = String(abs % BAISA_PER_OMR).padStart(3, '0');
  const wholeStr = grouping ? String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : String(whole);
  return `${sign}${wholeStr}.${frac}`;
}

/**
 * `"OMR 1,234.500"` in English, `"1,234.500 ر.ع."` in Arabic.
 *
 * The Arabic label ends with a right-to-left mark (U+200F) so its final dot
 * stays attached to the label when the string is laid out left to right
 * (inside a `num` span, a chart tooltip or a printed cell).
 */
export function formatOMR(baisa: Baisa, lang: Lang, opts: { grouping?: boolean } = {}): string {
  const amount = formatAmount(baisa, opts);
  return lang === 'ar' ? `${amount} ر.ع.\u200F` : `OMR ${amount}`;
}

/** Compact form for chart axes and tiles: `"12.4K"`, `"1.25M"`. Not for ledgers. */
export function formatCompactOMR(baisa: Baisa): string {
  const rials = toRials(baisa);
  const abs = Math.abs(rials);
  if (abs >= 1_000_000) return `${(rials / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(rials / 1000).toFixed(1)}K`;
  if (abs >= 1000) return `${(rials / 1000).toFixed(2)}K`;
  return rials.toFixed(abs >= 100 ? 0 : 3);
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
/** Invisible direction marks that travel with copied amounts. */
const BIDI_MARKS = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/g;

/**
 * Parse user input (`"12.5"`, `"1,234.500"`, `"١٢٫٥"`, `"۱۲٫۵"`) to baisa.
 * Returns `null` for anything that is not a valid amount with at most 3 decimals.
 */
export function parseOMR(input: string): Baisa | null {
  let s = input.replace(BIDI_MARKS, '').trim();
  if (!s) return null;
  s = s
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/\s/g, '');
  // Thousands separators (`,` or `٬`) only between whole groups of three: "1,250.500" yes, "1,2,3" no.
  const [wholePart = ''] = s.split('.');
  if (/[,٬]/.test(wholePart) && !/^-?\d{1,3}([,٬]\d{3})+$/.test(wholePart)) return null;
  s = s.replace(/[٬,]/g, '');
  if (!/^-?\d*(\.\d{0,3})?$/.test(s) || s === '-' || s === '.' || s === '-.') return null;
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);
  const [whole = '0', frac = ''] = s.split('.');
  const value = Number(whole || '0') * BAISA_PER_OMR + Number(frac.padEnd(3, '0') || '0');
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

/** Line amount: unit price × quantity (quantity may be fractional — tons, m³, kg). */
export function lineTotal(unitPrice: Baisa, quantity: number): Baisa {
  return roundBaisa(unitPrice * quantity);
}

/** `percentOf(10000, 5) === 500`. */
export function percentOf(amount: Baisa, percent: number): Baisa {
  return roundBaisa((amount * percent) / 100);
}

/** VAT on a net (tax-exclusive) amount. */
export function vatOnNet(net: Baisa, ratePct: number): Baisa {
  return percentOf(net, ratePct);
}

/** Split a gross (tax-inclusive) amount into net + VAT. `net + vat === gross` always. */
export function splitGross(gross: Baisa, ratePct: number): { net: Baisa; vat: Baisa } {
  if (ratePct <= 0) return { net: gross, vat: 0 };
  const net = roundBaisa((gross * 100) / (100 + ratePct));
  return { net, vat: gross - net };
}

export function sumBaisa(values: readonly Baisa[]): Baisa {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/** Sum a money field over a list. */
export function sumBy<T>(items: readonly T[], pick: (item: T) => Baisa): Baisa {
  let total = 0;
  for (const item of items) total += pick(item);
  return total;
}

/**
 * Split `total` into parts proportional to `weights` without losing a single
 * baisa (largest-remainder method). Used for bill splitting and cost allocation.
 */
export function allocate(total: Baisa, weights: readonly number[]): Baisa[] {
  const n = weights.length;
  if (n === 0) return [];
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum <= 0) {
    const even = allocate(total, weights.map(() => 1));
    return even;
  }
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const raw = weights.map((w) => (abs * w) / weightSum);
  const floors = raw.map((r) => Math.floor(r + 1e-9));
  let remainder = abs - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - floors[i]! }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remainder > 0 && k < order.length; k++, remainder--) {
    floors[order[k]!.i]! += 1;
  }
  return floors.map((f) => (f === 0 ? 0 : f * sign));
}

/** Split evenly between `parts` payers, distributing leftover baisa to the first payers. */
export function splitEvenly(total: Baisa, parts: number): Baisa[] {
  return allocate(total, Array.from({ length: Math.max(1, Math.floor(parts)) }, () => 1));
}

/** Percentage ratio `part / whole × 100`, safe for zero denominators. */
export function ratioPct(part: number, whole: number): number {
  if (!whole) return 0;
  return (part / whole) * 100;
}

export interface TaxableLine {
  /** Net (tax-exclusive) line amount in baisa — or gross when `pricesIncludeVat`. */
  amount: Baisa;
  /** Lines default to vatable; pass `false` for exempt / zero-rated lines. */
  vatable?: boolean;
}

export interface DocumentTotals {
  /** Sum of line amounts before discount (net of VAT). */
  subtotal: Baisa;
  discount: Baisa;
  /** Amount VAT is charged on. */
  taxable: Baisa;
  /** Non-vatable part after discount. */
  exempt: Baisa;
  vat: Baisa;
  /** Grand total payable (taxable + exempt + vat). */
  total: Baisa;
  ratePct: number;
}

/**
 * Totals for a quotation / invoice / receipt. A document-level discount is
 * spread proportionally across vatable and exempt lines.
 */
export function computeTotals(
  lines: readonly TaxableLine[],
  opts: { vatEnabled: boolean; ratePct: number; discount?: Baisa; pricesIncludeVat?: boolean },
): DocumentTotals {
  const ratePct = opts.vatEnabled ? opts.ratePct : 0;
  let vatableSum = 0;
  let exemptSum = 0;
  for (const line of lines) {
    if (line.vatable === false) exemptSum += line.amount;
    else vatableSum += line.amount;
  }
  const gross = vatableSum + exemptSum;
  const discount = Math.min(Math.max(0, opts.discount ?? 0), Math.max(0, gross));
  const [vatableDiscount = 0, exemptDiscount = 0] = allocate(discount, [vatableSum, exemptSum]);
  const vatableAfter = vatableSum - vatableDiscount;
  const exempt = exemptSum - exemptDiscount;

  if (opts.pricesIncludeVat) {
    const { net, vat } = splitGross(vatableAfter, ratePct);
    const netBeforeDiscount = splitGross(vatableSum, ratePct).net;
    return {
      subtotal: netBeforeDiscount + exemptSum,
      discount: netBeforeDiscount + exemptSum - (net + exempt),
      taxable: net,
      exempt,
      vat,
      total: net + exempt + vat,
      ratePct,
    };
  }

  const vat = vatOnNet(vatableAfter, ratePct);
  return {
    subtotal: gross,
    discount,
    taxable: vatableAfter,
    exempt,
    vat,
    total: vatableAfter + exempt + vat,
    ratePct,
  };
}
