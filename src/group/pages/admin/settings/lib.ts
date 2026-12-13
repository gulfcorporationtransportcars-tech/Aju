/**
 * Pure helpers of the settings screen: the VAT draft and its worked example,
 * the wording of a tax-settings change for the audit trail, the fiscal-year
 * position and the storage usage summary.
 */
import type { AuditMeta } from '@/core/audit';
import { daysBetween, fiscalYearOf, fiscalYearRange, formatNumber } from '@/core/date';
import { computeTotals, omr, type DocumentTotals } from '@/core/money';
import { STORAGE_PREFIX } from '@/core/lib/persist';
import type { Baisa, ISODate, Msg } from '@/core/types';

/* ----------------------------------- VAT ----------------------------------- */

export interface VatSettings {
  vatEnabled: boolean;
  vatRatePct: number;
  menuPricesIncludeVat: boolean;
}

/** The form's working copy: the rate may be empty while it is being typed. */
export interface VatDraft {
  vatEnabled: boolean;
  vatRatePct: number | null;
  menuPricesIncludeVat: boolean;
}

export type VatRateError = 'required' | 'range';

/** The rate must be a number from 0 to 100 (it is kept even while VAT is switched off). */
export function validateVatRate(rate: number | null): VatRateError | null {
  if (rate === null || !Number.isFinite(rate)) return 'required';
  if (rate < 0 || rate > 100) return 'range';
  return null;
}

export function vatDraftChanged(saved: VatSettings, draft: VatDraft): boolean {
  return (
    saved.vatEnabled !== draft.vatEnabled ||
    saved.vatRatePct !== draft.vatRatePct ||
    saved.menuPricesIncludeVat !== draft.menuPricesIncludeVat
  );
}

/** `5` → "5", `7.5` → "7.5": a rate as it is written on documents. */
export const formatRate = (rate: number): string => formatNumber(rate, { maxDecimals: 2 });

/** The net amount and the menu price the worked example is built on. */
export const EXAMPLE_NET: Baisa = omr(100);
export const EXAMPLE_MENU_PRICE: Baisa = omr(2.5);

export interface VatExample {
  /** A tax invoice line of 100.000 net: VAT is added on top. */
  invoice: DocumentTotals;
  /** A menu item listed at 2.500: split if prices include VAT, added on top if not. */
  menu: DocumentTotals;
  /** The rate actually applied (0 when VAT is off or the rate is not valid). */
  ratePct: number;
}

/** The same arithmetic documents use (`computeTotals`), on the draft settings. */
export function vatExample(draft: VatDraft): VatExample {
  const valid = validateVatRate(draft.vatRatePct) === null;
  const ratePct = draft.vatEnabled && valid ? (draft.vatRatePct as number) : 0;
  const options = { vatEnabled: draft.vatEnabled && valid, ratePct };
  return {
    invoice: computeTotals([{ amount: EXAMPLE_NET }], options),
    menu: computeTotals([{ amount: EXAMPLE_MENU_PRICE }], { ...options, pricesIncludeVat: draft.menuPricesIncludeVat }),
    ratePct,
  };
}

/**
 * What changed, in words, for the audit trail — one clause per changed setting.
 * Returns `null` when nothing changed.
 */
export function describeVatChange(previous: VatSettings, next: VatSettings): { summary: Msg; meta: AuditMeta } | null {
  const en: string[] = [];
  const ar: string[] = [];
  if (previous.vatEnabled !== next.vatEnabled) {
    en.push(next.vatEnabled ? 'VAT switched on' : 'VAT switched off');
    ar.push(next.vatEnabled ? 'تفعيل ضريبة القيمة المضافة' : 'إيقاف ضريبة القيمة المضافة');
  }
  if (previous.vatRatePct !== next.vatRatePct) {
    en.push(`VAT rate changed from ${formatRate(previous.vatRatePct)}% to ${formatRate(next.vatRatePct)}%`);
    ar.push(`تغيير نسبة الضريبة من ${formatRate(previous.vatRatePct)}% إلى ${formatRate(next.vatRatePct)}%`);
  }
  if (previous.menuPricesIncludeVat !== next.menuPricesIncludeVat) {
    en.push(next.menuPricesIncludeVat ? 'restaurant menu prices now include VAT' : 'restaurant menu prices now exclude VAT');
    ar.push(next.menuPricesIncludeVat ? 'أسعار قائمة المطعم أصبحت شاملة للضريبة' : 'أسعار قائمة المطعم أصبحت غير شاملة للضريبة');
  }
  if (en.length === 0) return null;
  const english = en.join('; ');
  return {
    summary: {
      en: `Tax settings changed: ${english.charAt(0).toUpperCase()}${english.slice(1)}`,
      ar: `تغيير إعدادات الضريبة: ${ar.join('؛ ')}`,
    },
    meta: {
      vatEnabled: next.vatEnabled,
      vatRatePct: next.vatRatePct,
      menuPricesIncludeVat: next.menuPricesIncludeVat,
      previousVatEnabled: previous.vatEnabled,
      previousVatRatePct: previous.vatRatePct,
      previousMenuPricesIncludeVat: previous.menuPricesIncludeVat,
    },
  };
}

/* -------------------------------- fiscal year ------------------------------ */

export interface FiscalPosition {
  year: number;
  start: ISODate;
  end: ISODate;
  /** Days in the fiscal year (365 or 366). */
  totalDays: number;
  /** Days gone, today included. */
  elapsedDays: number;
  /** Days left after today, up to and including the close date. */
  remainingDays: number;
}

export function fiscalPosition(today: ISODate): FiscalPosition {
  const year = fiscalYearOf(today);
  const { start, end } = fiscalYearRange(year);
  const totalDays = daysBetween(start, end) + 1;
  const remainingDays = daysBetween(today, end);
  return { year, start, end, totalDays, elapsedDays: totalDays - remainingDays, remainingDays };
}

/* ---------------------------------- storage -------------------------------- */

export interface StoreUsage {
  /** Full storage key, e.g. `darwas:v1:ledger`. */
  key: string;
  /** Store name without the prefix, e.g. `ledger`. */
  name: string;
  /** Stored size in characters (key + value) — what browsers count against the quota. */
  chars: number;
}

/** A storage that can be enumerated: `localStorage`, or a stand-in in tests. */
export type ReadableStorage = Pick<Storage, 'length' | 'key' | 'getItem'>;

const byKey = (a: StoreUsage, b: StoreUsage) => b.chars - a.chars || a.name.localeCompare(b.name);
const usageOf = (key: string, chars: number): StoreUsage => ({ key, name: key.slice(STORAGE_PREFIX.length), chars });

/** Size of every `darwas:v1:*` key a storage holds, largest first. */
export function storageUsage(storage: ReadableStorage): StoreUsage[] {
  const usage: StoreUsage[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key || !key.startsWith(STORAGE_PREFIX)) continue;
    const value = storage.getItem(key) ?? '';
    usage.push(usageOf(key, key.length + value.length));
  }
  return usage.sort(byKey);
}

/** The part of a persisted Zustand store this screen needs: its state and how it is saved. */
export interface PersistedStore {
  getState: () => unknown;
  persist: { getOptions: () => { name?: string; version?: number; partialize?: (state: never) => unknown } };
}

/**
 * What each data store occupies when saved, measured from the store itself:
 * the saved text is `{ state, version }` as JSON under the store's key. This
 * holds wherever the device keeps the data (browser storage or its database).
 */
export function measureStores(stores: readonly PersistedStore[]): StoreUsage[] {
  const usage: StoreUsage[] = [];
  for (const store of stores) {
    const { name, version, partialize } = store.persist.getOptions();
    if (!name) continue;
    const state = store.getState();
    const saved = partialize ? (partialize as (state: unknown) => unknown)(state) : state;
    let text = '';
    try {
      text = JSON.stringify({ state: saved, version }) ?? '';
    } catch {
      text = '';
    }
    usage.push(usageOf(name, name.length + text.length));
  }
  return usage.sort(byKey);
}

/**
 * One list from several sources. A key present in more than one keeps the
 * figure of the earliest source that has it (pass what is actually on the
 * device first, measurements second).
 */
export function mergeUsage(...sources: readonly (readonly StoreUsage[])[]): StoreUsage[] {
  const merged = new Map<string, StoreUsage>();
  for (const source of sources) {
    for (const store of source) {
      if (!merged.has(store.key)) merged.set(store.key, store);
    }
  }
  return [...merged.values()].sort(byKey);
}

/** `1536` → "1.5 KB", `2621440` → "2.50 MB". Sizes are counted in stored characters. */
export function formatSize(chars: number): string {
  if (chars < 1024) return `${formatNumber(chars)} B`;
  if (chars < 1024 * 1024) return `${formatNumber(chars / 1024, { decimals: 1 })} KB`;
  return `${formatNumber(chars / (1024 * 1024), { decimals: 2 })} MB`;
}

const STORE_LABELS: Record<string, Msg> = {
  auth: { en: 'Users and sessions', ar: 'المستخدمون والجلسات' },
  audit: { en: 'Audit trail', ar: 'سجل التدقيق' },
  ledger: { en: 'Group ledger', ar: 'دفتر المجموعة' },
  settings: { en: 'Language, theme and tax settings', ar: 'اللغة والمظهر وإعدادات الضريبة' },
  numbering: { en: 'Document numbering', ar: 'ترقيم المستندات' },
  logistics: { en: 'Logistics data', ar: 'بيانات اللوجستيات' },
  construction: { en: 'Materials and construction data', ar: 'بيانات مواد البناء والمقاولات' },
  restaurant: { en: 'Restaurants and cafés data', ar: 'بيانات المطاعم والمقاهي' },
  'ui-rail': { en: 'Sidebar preference', ar: 'تفضيل الشريط الجانبي' },
  'last-session': { en: 'Sign-in session', ar: 'جلسة الدخول' },
};

const ARCHIVE_NAME = /^archive:audit-(\d+)$/;

const STORE_PREFIX_LABELS: readonly { prefix: string; label: Msg }[] = [
  { prefix: 'logistics', label: { en: 'Logistics', ar: 'اللوجستيات' } },
  { prefix: 'construction', label: { en: 'Materials and construction', ar: 'مواد البناء والمقاولات' } },
  { prefix: 'restaurant', label: { en: 'Restaurants and cafés', ar: 'المطاعم والمقاهي' } },
];

/** Readable name of a data store; unknown stores keep their technical name. */
export function storeLabel(name: string): Msg {
  const known = STORE_LABELS[name];
  if (known) return known;
  const archive = ARCHIVE_NAME.exec(name);
  if (archive) return { en: `Audit archive, segment ${archive[1]}`, ar: `أرشيف التدقيق، المقطع ${archive[1]}` };
  const family = STORE_PREFIX_LABELS.find(({ prefix }) => name.startsWith(`${prefix}-`));
  if (family) {
    const rest = name.slice(family.prefix.length + 1).replace(/[-_]+/g, ' ');
    return { en: `${family.label.en} (${rest})`, ar: `${family.label.ar} (${rest})` };
  }
  const plain = name.replace(/[-_]+/g, ' ');
  return { en: plain, ar: plain };
}
