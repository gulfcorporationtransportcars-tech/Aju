/** Counted nouns with the right agreement in both languages: "3 users" / "3 مستخدمين", "12 entries" / "12 قيداً". */
import { formatNumber } from '@/core/date';
import type { Lang, Msg } from '@/core/types';

export interface CountForms {
  /** English: `[singular, plural]`, e.g. `['user', 'users']`. */
  en: readonly [string, string];
  /** Arabic: exactly one, exactly two, 3–10 (after the number), 11 and above (after the number). */
  ar: { one: string; two: string; few: string; many: string };
  /** Text for zero in each language. */
  none: Msg;
}

export const USER_COUNT: CountForms = {
  en: ['user', 'users'],
  ar: { one: 'مستخدم واحد', two: 'مستخدمان', few: 'مستخدمين', many: 'مستخدماً' },
  none: { en: 'No users', ar: 'لا مستخدمين' },
};

export const ROLE_COUNT: CountForms = {
  en: ['role', 'roles'],
  ar: { one: 'دور واحد', two: 'دوران', few: 'أدوار', many: 'دوراً' },
  none: { en: 'No roles', ar: 'لا أدوار' },
};

export const ENTRY_COUNT: CountForms = {
  en: ['entry', 'entries'],
  ar: { one: 'قيد واحد', two: 'قيدان', few: 'قيود', many: 'قيداً' },
  none: { en: 'No entries', ar: 'لا قيود' },
};

export const SEGMENT_COUNT: CountForms = {
  en: ['archive segment', 'archive segments'],
  ar: { one: 'مقطع أرشيف واحد', two: 'مقطعَي أرشيف', few: 'مقاطع أرشيف', many: 'مقطع أرشيف' },
  none: { en: 'no archive segments', ar: 'لا مقاطع أرشيف' },
};

/**
 * "3 users" / "3 مستخدمين", with the Arabic number agreement: a word of its
 * own for one and two, the plural for 3–10, the accusative singular from 11,
 * and the bare singular after round hundreds (100, 201 …).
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
