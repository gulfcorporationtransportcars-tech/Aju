/** Shared primitive types used by the core and by every sector module. */

export type Lang = 'ar' | 'en';
export type Dir = 'rtl' | 'ltr';
export type Theme = 'light' | 'dark';

/** A UI string in both languages. Use `defineMessages` to declare these. */
export interface Msg {
  en: string;
  ar: string;
}

/**
 * Bilingual data-field convention: every user-facing data field is stored as a
 * `<field>_ar` / `<field>_en` pair (e.g. `name_ar`, `name_en`).
 * `BilingualField<'name'>` is `{ name_ar: string; name_en: string }`.
 */
export type BilingualField<K extends string> = { [P in `${K}_ar` | `${K}_en`]: string };
export type Named = BilingualField<'name'>;

/** The three operating sectors. */
export type SectorId = 'logistics' | 'construction' | 'restaurant';
/** A workspace is a sector or the group executive portal. */
export type WorkspaceId = SectorId | 'group';

/** ISO calendar date, `YYYY-MM-DD`, in Oman local time. */
export type ISODate = string;
/** ISO-8601 instant, e.g. `2026-12-12T08:30:00.000Z`. */
export type ISODateTime = string;

/** Money is ALWAYS an integer number of baisa (1 OMR = 1000 baisa). */
export type Baisa = number;

export type Result<T, E extends string = string> = { ok: true; value: T } | { ok: false; error: E };

export const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
export const err = <E extends string>(error: E): { ok: false; error: E } => ({ ok: false, error });
