/** Small validation and normalisation helpers shared by the restaurant rules. */
import { formatOMR } from '@/core/money';
import type { Baisa, ISODate, Msg } from '@/core/types';
import type { BilingualText } from '../types';

/** Trimmed free text, cut to a sane length. */
export const clean = (value: string | null | undefined, max = 200): string => (value ?? '').trim().slice(0, max);

/** A non-negative integer number of baisa. */
export const isMoney = (value: unknown): value is Baisa => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** A positive integer number of baisa. */
export const isPositiveMoney = (value: unknown): value is Baisa => isMoney(value) && value > 0;

/** A finite number above zero. */
export const isPositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** A finite number of zero or more. */
export const isNonNegative = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** A real `YYYY-MM-DD` calendar date. */
export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/** Normalise an `_ar` / `_en` field pair; a blank side mirrors the other. */
export function pair(ar: string | null | undefined, en: string | null | undefined, max = 120): { ar: string; en: string } {
  const a = clean(ar, max);
  const e = clean(en, max);
  return { ar: a || e, en: e || a };
}

/** Normalise free text typed once or given in both languages. */
export function bilingual(text: BilingualText | null | undefined, max = 120): { ar: string; en: string } {
  if (text === null || text === undefined) return { ar: '', en: '' };
  if (typeof text === 'string') return pair(text, text, max);
  return pair(text.ar, text.en, max);
}

/** Bilingual money text for audit summaries. */
export const moneyText = (amount: Baisa): Msg => ({ en: formatOMR(amount, 'en'), ar: formatOMR(amount, 'ar') });

/** Build a bilingual audit summary from two templates with shared `{placeholders}`. */
export function summary(en: string, ar: string, vars: Record<string, string | number | Msg> = {}): Msg {
  const fill = (template: string, lang: 'en' | 'ar') =>
    template.replace(/\{(\w+)\}/g, (match, key: string) => {
      const value = vars[key];
      if (value === undefined) return match;
      return typeof value === 'object' ? value[lang] : String(value);
    });
  return { en: fill(en, 'en'), ar: fill(ar, 'ar') };
}
