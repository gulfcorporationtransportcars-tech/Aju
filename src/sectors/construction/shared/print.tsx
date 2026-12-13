/**
 * Print helpers shared by the construction documents.
 */
import type { ReactNode } from 'react';
import { Bi } from '@/core/print';
import { bilingualText } from '@/sectors/construction/data';

const ARABIC = /[؀-ۿ]/;

/**
 * A free-text value kept as `<field>` plus optional `<field>_ar` / `<field>_en` twins (a contact name), as one
 * party-block line. Given in both languages: each language on its own side. Typed in one language: printed once,
 * on that language's side — never inside the other language's column. `prefix` adds "Attn." / "عناية:".
 */
export function freeTextLine(record: object, field: string, prefix?: { en: string; ar: string }): ReactNode {
  const values = record as Record<string, unknown>;
  const twinAr = typeof values[`${field}_ar`] === 'string' ? (values[`${field}_ar`] as string).trim() : '';
  const twinEn = typeof values[`${field}_en`] === 'string' ? (values[`${field}_en`] as string).trim() : '';
  const label = (lang: 'ar' | 'en', text: string) => (prefix ? `${prefix[lang]} ${text}` : text);
  if (twinAr && twinEn) return <Bi en={label('en', twinEn)} ar={label('ar', twinAr)} />;
  const text = bilingualText(record, field, 'ar');
  if (!text) return null;
  const arabic = ARABIC.test(text);
  return (
    <span dir={arabic ? 'rtl' : 'ltr'} lang={arabic ? 'ar' : 'en'} className="block text-start">
      {label(arabic ? 'ar' : 'en', text)}
    </span>
  );
}

export const ATTENTION = { en: 'Attn.', ar: 'عناية:' } as const;

/**
 * The text of a free-text value for one language column of a printed document: the twin of that language, else
 * the text as typed when it is written in that language's script, else '' — a one-language value prints once,
 * in its own column.
 */
export function columnText(record: object, field: string, lang: 'ar' | 'en'): string {
  const values = record as Record<string, unknown>;
  const twin = values[`${field}_${lang}`];
  if (typeof twin === 'string' && twin.trim()) return twin;
  const otherTwin = values[`${field}_${lang === 'ar' ? 'en' : 'ar'}`];
  if (typeof otherTwin === 'string' && otherTwin.trim()) return '';
  const plain = typeof values[field] === 'string' ? (values[field] as string) : '';
  return ARABIC.test(plain) === (lang === 'ar') ? plain : '';
}
