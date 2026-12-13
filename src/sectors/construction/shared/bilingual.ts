/**
 * Form helpers for free text kept as `<field>` plus optional `<field>_ar` / `<field>_en` twins (contact names).
 */
import type { BilingualValue } from '@/core/ui';

const ARABIC = /[؀-ۿ]/;

/** The record's value as the two inputs of a `BilingualInput`: a one-language value goes to its own language. */
export function freeTextValue(record: object | undefined, field: string): BilingualValue {
  if (!record) return { ar: '', en: '' };
  const values = record as Record<string, unknown>;
  const read = (key: string) => (typeof values[key] === 'string' ? (values[key] as string) : '');
  const ar = read(`${field}_ar`);
  const en = read(`${field}_en`);
  if (ar || en) return { ar, en };
  const plain = read(field);
  return ARABIC.test(plain) ? { ar: plain, en: '' } : { ar: '', en: plain };
}

/** The input fields to send for a `BilingualInput` value: the plain text (Arabic first) and both twins. */
export function freeTextInput<F extends string>(field: F, value: BilingualValue): Record<F | `${F}_ar` | `${F}_en`, string> {
  const ar = value.ar.trim();
  const en = value.en.trim();
  return { [field]: ar || en, [`${field}_ar`]: ar, [`${field}_en`]: en } as Record<F | `${F}_ar` | `${F}_en`, string>;
}
