/**
 * Counted nouns with the right agreement in both languages: "1,273 postings" /
 * "1,273 قيداً", "7 postings" / "7 قيود". Shared by every screen of the portal
 * that writes a count in a sentence.
 */
import { formatNumber } from '@/core/date';
import type { Lang, Msg } from '@/core/types';

export interface CountForms {
  /** English: `[singular, plural]`, e.g. `['posting', 'postings']`. */
  en: readonly [string, string];
  /**
   * Arabic: exactly one and exactly two (each a phrase of its own), the plural
   * after 3–10 and the accusative singular after 11–99. The bare singular after
   * a round hundred (100, 1,200 …) is the first word of `one`.
   */
  ar: { one: string; two: string; few: string; many: string };
  /** Text for zero in each language. */
  none: Msg;
}

/** Ledger postings, as counted after "out of" (the dual in the genitive). */
export const POSTING_COUNT: CountForms = {
  en: ['posting', 'postings'],
  ar: { one: 'قيد واحد', two: 'قيدين', few: 'قيود', many: 'قيداً' },
  none: { en: 'no postings', ar: 'لا قيود' },
};

/**
 * "3 postings" / "3 قيود", with the Arabic agreement that follows the last two
 * digits of the number: a phrase of its own for one and two, the plural for
 * 3–10, the accusative singular for 11–99, the bare singular after 0–2 past a
 * hundred (100, 101, 1,202 …).
 */
export function countText(count: number, forms: CountForms, lang: Lang): string {
  if (count === 0) return forms.none[lang];
  const number = formatNumber(count);
  if (lang === 'en') return `${number} ${count === 1 ? forms.en[0] : forms.en[1]}`;
  if (count === 1) return forms.ar.one;
  if (count === 2) return forms.ar.two;
  const tail = count % 100;
  if (tail < 3) return `${number} ${forms.ar.one.split(' ')[0]}`;
  return `${number} ${tail <= 10 ? forms.ar.few : forms.ar.many}`;
}
