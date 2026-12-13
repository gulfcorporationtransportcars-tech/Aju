/**
 * Bilingual (Arabic RTL / English LTR) engine.
 *
 * UI strings are declared next to the code that uses them:
 *
 * ```ts
 * const m = defineMessages({
 *   title: { en: 'Trips', ar: 'الرحلات' },
 *   count: { en: '{n} active trips', ar: '{n} رحلة نشطة' },
 * });
 *
 * function Page() {
 *   const { tr, L, money, date } = useI18n();
 *   return <h1>{tr(m.title)}</h1>;            // UI string
 *   // L(vehicle)            → vehicle.name_ar | vehicle.name_en
 *   // L(item, 'description') → item.description_ar | item.description_en
 *   // money(12500)          → "OMR 12.500" | "12.500 ر.ع."
 * }
 * ```
 */
import { useMemo } from 'react';
import {
  formatDate,
  formatDateTime,
  formatDaysLeft,
  formatDuration,
  formatMonth,
  formatNumber,
  formatTime,
  type DateVariant,
} from '../date';
import { formatAmount, formatOMR } from '../money';
import { useSettings } from '../settings';
import type { Baisa, Dir, ISODate, ISODateTime, Lang, Msg } from '../types';

export type { Msg } from '../types';
export type Vars = Record<string, string | number>;

/** Declare a typed dictionary of bilingual UI strings. */
export function defineMessages<const T extends Record<string, Msg>>(messages: T): T {
  return messages;
}

/** Build an ad-hoc bilingual message. */
export const msg = (en: string, ar: string): Msg => ({ en, ar });

/** Resolve a message in a language, replacing `{name}` placeholders. */
export function translate(message: Msg, lang: Lang, vars?: Vars): string {
  const template = message[lang] || message.en || message.ar || '';
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

/** Pick the `<field>_ar` / `<field>_en` value of a record, falling back to the other language. */
export function pickLang(obj: unknown, field: string, lang: Lang): string {
  if (!obj || typeof obj !== 'object') return '';
  const record = obj as Record<string, unknown>;
  const primary = record[`${field}_${lang}`];
  if (typeof primary === 'string' && primary.trim()) return primary;
  const fallback = record[`${field}_${lang === 'ar' ? 'en' : 'ar'}`];
  return typeof fallback === 'string' ? fallback : '';
}

export const dirOf = (lang: Lang): Dir => (lang === 'ar' ? 'rtl' : 'ltr');

/**
 * Keep a percentage, a code or a number whole and left to right inside an Arabic sentence or label
 * (`"57.6%"` after an Arabic word otherwise shows its sign on the wrong side). For text only: on screen,
 * where the value is its own element, use the `num` class instead.
 */
export const ltr = (text: string | number): string => `\u2066${text}\u2069`;

export interface I18n {
  lang: Lang;
  dir: Dir;
  isRTL: boolean;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  /** Translate a UI message, with optional `{placeholder}` variables. */
  tr: (message: Msg, vars?: Vars) => string;
  /** Localised value of a bilingual data field. `L(x)` reads `name_*`; `L(x, 'title')` reads `title_*`. */
  L: {
    (obj: { name_ar: string; name_en: string } | null | undefined): string;
    <K extends string>(obj: { [P in `${K}_ar` | `${K}_en`]: string } | null | undefined, field: K): string;
  };
  /** `"OMR 1,234.500"` / `"1,234.500 ر.ع."` */
  money: (baisa: Baisa) => string;
  /** `"1,234.500"` (no currency label) — for table columns. */
  amount: (baisa: Baisa) => string;
  date: (value: ISODate | ISODateTime | null | undefined, variant?: DateVariant) => string;
  dateTime: (value: ISODateTime | null | undefined) => string;
  time: (value: ISODateTime | null | undefined) => string;
  month: (key: string, style?: 'short' | 'long' | 'narrow') => string;
  num: (value: number, decimals?: number) => string;
  pct: (value: number, decimals?: number) => string;
  duration: (minutes: number) => string;
  daysLeft: (date: ISODate) => string;
}

/** Build the i18n helpers for a language (non-reactive — use in tests or outside React). */
export function createI18n(lang: Lang, actions?: { setLang: (lang: Lang) => void; toggleLang: () => void }): I18n {
  return {
    lang,
    dir: dirOf(lang),
    isRTL: lang === 'ar',
    setLang: actions?.setLang ?? (() => {}),
    toggleLang: actions?.toggleLang ?? (() => {}),
    tr: (message, vars) => translate(message, lang, vars),
    L: ((obj: unknown, field = 'name') => pickLang(obj, field, lang)) as I18n['L'],
    money: (baisa) => formatOMR(baisa, lang),
    amount: (baisa) => formatAmount(baisa),
    date: (value, variant) => formatDate(value, lang, variant),
    dateTime: (value) => formatDateTime(value, lang),
    time: (value) => formatTime(value, lang),
    month: (key, style) => formatMonth(key, lang, style),
    num: (value, decimals = 0) => formatNumber(value, { decimals }),
    pct: (value, decimals = 1) => `${formatNumber(value, { decimals })}%`,
    duration: (minutes) => formatDuration(minutes, lang),
    daysLeft: (date) => formatDaysLeft(date, lang),
  };
}

/** Reactive i18n helpers bound to the current language. */
export function useI18n(): I18n {
  const lang = useSettings((s) => s.lang);
  const setLang = useSettings((s) => s.setLang);
  const toggleLang = useSettings((s) => s.toggleLang);
  return useMemo(() => createI18n(lang, { setLang, toggleLang }), [lang, setLang, toggleLang]);
}

/** Shorthand for dictionary lookups: `const t = useT(m); t('title')`. */
export function useT<T extends Record<string, Msg>>(dictionary: T): (key: keyof T, vars?: Vars) => string {
  const lang = useSettings((s) => s.lang);
  return useMemo(() => (key: keyof T, vars?: Vars) => translate(dictionary[key]!, lang, vars), [dictionary, lang]);
}

/** Current language outside React (store actions, print helpers). */
export function currentLang(): Lang {
  return useSettings.getState().lang;
}
