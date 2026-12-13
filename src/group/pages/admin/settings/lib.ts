/**
 * Pure helpers of the settings screen: the VAT draft and its worked example,
 * the wording of a tax-settings change for the audit trail, the fiscal-year
 * position and the storage usage summary.
 */
import { formatRate } from '@/group/shared/format';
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

export { formatRate };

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

/** A VAT rate far above any rate in force in the region: most likely a typing slip ("7,5" read as 75). */
export const UNUSUAL_VAT_RATE = 25;

/** Is this rate high enough to ask the owner to check it before saving? */
export const isUnusualVatRate = (rate: number | null): boolean => rate !== null && Number.isFinite(rate) && rate > UNUSUAL_VAT_RATE;

/** One changed setting, in the order the form shows them. */
export type VatChangeLine =
  | { kind: 'enabled' | 'disabled' }
  | { kind: 'rate'; from: number; to: number }
  | { kind: 'menuInclusive' | 'menuExclusive' };

/** What saving `next` over `previous` changes, one line per setting — for the confirmation and the audit trail. */
export function vatChangeLines(previous: VatSettings, next: VatSettings): VatChangeLine[] {
  const lines: VatChangeLine[] = [];
  if (previous.vatEnabled !== next.vatEnabled) lines.push({ kind: next.vatEnabled ? 'enabled' : 'disabled' });
  if (previous.vatRatePct !== next.vatRatePct) lines.push({ kind: 'rate', from: previous.vatRatePct, to: next.vatRatePct });
  if (previous.menuPricesIncludeVat !== next.menuPricesIncludeVat) lines.push({ kind: next.menuPricesIncludeVat ? 'menuInclusive' : 'menuExclusive' });
  return lines;
}

/** The audit trail's wording of one changed setting. */
function auditClause(line: VatChangeLine): Msg {
  switch (line.kind) {
    case 'enabled':
      return { en: 'VAT switched on', ar: 'تفعيل ضريبة القيمة المضافة' };
    case 'disabled':
      return { en: 'VAT switched off', ar: 'إيقاف ضريبة القيمة المضافة' };
    case 'rate':
      return {
        en: `VAT rate changed from ${formatRate(line.from)}% to ${formatRate(line.to)}%`,
        ar: `تغيير نسبة الضريبة من ${formatRate(line.from)}% إلى ${formatRate(line.to)}%`,
      };
    case 'menuInclusive':
      return { en: 'restaurant menu prices now include VAT', ar: 'أسعار قائمة المطعم أصبحت شاملة للضريبة' };
    case 'menuExclusive':
      return { en: 'restaurant menu prices now exclude VAT', ar: 'أسعار قائمة المطعم أصبحت غير شاملة للضريبة' };
  }
}

/**
 * What changed, in words, for the audit trail — one clause per changed setting.
 * Returns `null` when nothing changed.
 */
export function describeVatChange(previous: VatSettings, next: VatSettings): { summary: Msg; meta: AuditMeta } | null {
  const clauses = vatChangeLines(previous, next).map(auditClause);
  if (clauses.length === 0) return null;
  const english = clauses.map((clause) => clause.en).join('; ');
  return {
    summary: {
      en: `Tax settings changed: ${english.charAt(0).toUpperCase()}${english.slice(1)}`,
      ar: `تغيير إعدادات الضريبة: ${clauses.map((clause) => clause.ar).join('؛ ')}`,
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
  /** Saved size in characters, as the device store reports it. */
  chars: number;
}

const byKey = (a: StoreUsage, b: StoreUsage) => b.chars - a.chars || a.name.localeCompare(b.name);
const usageOf = (key: string, chars: number): StoreUsage => ({ key, name: key.slice(STORAGE_PREFIX.length), chars });

/**
 * Markers the device store keeps for itself to keep windows in step (revision stamps, hand-over copies, tick
 * markers, a reset in progress). They are not data stores: `deviceStorageSizes()` leaves them out, and so does
 * this screen should one ever reach it.
 */
const SYNC_MARKER = /^(?:rev|live|tick):|^reset-pending$/;

/**
 * The data stores on the device, largest first, from `deviceStorageSizes()` (characters saved per key,
 * wherever the key lives). Keys outside the platform's `darwas:v1:` namespace and sync markers are left out.
 */
export function usageFromSizes(sizes: Readonly<Record<string, number>>): StoreUsage[] {
  const usage: StoreUsage[] = [];
  for (const [key, chars] of Object.entries(sizes)) {
    if (!key.startsWith(STORAGE_PREFIX)) continue;
    const store = usageOf(key, Number.isFinite(chars) && chars > 0 ? chars : 0);
    if (SYNC_MARKER.test(store.name)) continue;
    usage.push(store);
  }
  return usage.sort(byKey);
}

/** A cold key (`darwas:v1:archive:audit-3`) and its saved text, as a row of the table. */
export function coldUsage(key: string, value: string | null): StoreUsage {
  return usageOf(key, value?.length ?? 0);
}

/**
 * One list from several sources (the warm stores, then the archive segments).
 * A key present in more than one keeps the figure of the earliest source that has it.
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
  'restaurant-pos-ui': { en: 'Till preferences', ar: 'تفضيلات نقطة البيع' },
  'restaurant-kds-prefs': { en: 'Kitchen display preferences', ar: 'تفضيلات شاشة المطبخ' },
  'ui-rail': { en: 'Sidebar preference', ar: 'تفضيل الشريط الجانبي' },
  'last-session': { en: 'Sign-in session', ar: 'جلسة الدخول' },
  'auth-throttle': { en: 'Sign-in attempt locks', ar: 'أقفال محاولات الدخول' },
  'signed-out': { en: 'Sign-out notice', ar: 'إشعار تسجيل الخروج' },
};

const ARCHIVE_NAME = /^archive:audit-(\d+)$/;

const STORE_PREFIX_LABELS: readonly { prefix: string; label: Msg }[] = [
  { prefix: 'logistics', label: { en: 'Logistics', ar: 'اللوجستيات' } },
  { prefix: 'construction', label: { en: 'Materials and construction', ar: 'مواد البناء والمقاولات' } },
  { prefix: 'restaurant', label: { en: 'Restaurants and cafés', ar: 'المطاعم والمقاهي' } },
];

/** Readable name of a data store, in both languages; a store this screen does not know is "Other data (name)". */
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
  const plain = name.replace(/[-_:]+/g, ' ').trim();
  return { en: `Other data (${plain})`, ar: `بيانات أخرى (${plain})` };
}

/** Where the device keeps the big stores, as `deviceBackendKind()` reports it. */
export type StorageBackend = 'indexeddb' | 'localStorage' | 'memory';

export function storageBackendOf(kind: string): StorageBackend {
  return kind === 'indexeddb' || kind === 'localStorage' ? kind : 'memory';
}
