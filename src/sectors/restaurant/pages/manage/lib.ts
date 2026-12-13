/**
 * Pure derivations of the management screens: analytics periods and series, the "typical day" the dashboard
 * compares today with, the renewal calendar, floor-plan geometry, and the drafts of the menu and branch forms.
 * Nothing here reads a store — every function takes what it needs, so it is tested on plain data.
 */
import { addDays, addMonths, daysBetween, monthKey } from '@/core/date';
import { formatAxisOMR, type AxisAwareFormat } from '@/core/charts';
import { formatAmount, ratioPct, splitGross, vatOnNet } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import {
  ARCHIVE_RETENTION_DAYS,
  TABLE_ZONES,
  lastDays,
  monthToDate,
  todayPeriod,
  type BranchConfig,
  type BranchInput,
  type CategorySales,
  type ComplianceAlert,
  type ComplianceDoc,
  type ComplianceDocType,
  type DayRevenue,
  type DiningTable,
  type ItemSales,
  type MenuCategory,
  type MenuEngineeringRow,
  type MenuItem,
  type MenuItemInput,
  type ModifierGroup,
  type ModifierGroupInput,
  type PeakHours,
  type Period,
  type RecipeLine,
  type RevenueClass,
  type ShiftTotals,
  type Station,
  type TableShape,
  type TableZone,
  type VatMode,
} from '@/sectors/restaurant/data';

/* -------------------------------------------------------------------------- */
/*  Periods                                                                   */
/* -------------------------------------------------------------------------- */

export type PeriodPreset = 'today' | '7d' | '30d' | 'month' | 'custom';
export const PERIOD_PRESETS: readonly PeriodPreset[] = ['today', '7d', '30d', 'month', 'custom'];
export const DEFAULT_PRESET: PeriodPreset = '7d';
/** The sales aggregates go back this far, so a custom period cannot start earlier. */
export const MAX_PERIOD_DAYS = ARCHIVE_RETENTION_DAYS;

export function isISODate(value: string | null | undefined): value is ISODate {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function parsePreset(value: string | null | undefined): PeriodPreset {
  return PERIOD_PRESETS.includes(value as PeriodPreset) ? (value as PeriodPreset) : DEFAULT_PRESET;
}

/** Number of calendar days in a period (both ends included). */
export const periodDays = (period: Period): number => daysBetween(period.from, period.to) + 1;

/**
 * The dates a preset stands for today. A custom period is kept inside what the records can answer: it ends no
 * later than today, starts no later than it ends and reaches back `MAX_PERIOD_DAYS` at most; without usable
 * dates it is the last 14 days.
 */
export function resolvePeriod(preset: PeriodPreset, from: string | null | undefined, to: string | null | undefined, today: ISODate): Period {
  if (preset === 'today') return todayPeriod(today);
  if (preset === '7d') return lastDays(7, today);
  if (preset === '30d') return lastDays(30, today);
  if (preset === 'month') return monthToDate(today);
  const end = isISODate(to) && to <= today ? to : today;
  const floor = addDays(end, -(MAX_PERIOD_DAYS - 1));
  const start = isISODate(from) && from <= end ? (from < floor ? floor : from) : addDays(end, -13);
  return { from: start, to: end };
}

/** A trend needs a few points: a period shorter than `minDays` is widened backwards from its last day. */
export function trendPeriod(period: Period, minDays = 7): Period {
  return periodDays(period) >= minDays ? period : lastDays(minDays, period.to);
}

/* -------------------------------------------------------------------------- */
/*  Today against a typical day                                               */
/* -------------------------------------------------------------------------- */

const HOUR_MS = 3_600_000;
/** Oman is UTC+4 all year: whole hours, so the minutes of an instant are the same in both. */
const OMAN_OFFSET_MS = 4 * HOUR_MS;

/** Net revenue of an average day of this weekday, per Oman hour (24 values), from the peak-hour matrix. */
export function typicalHourly(peak: Pick<PeakHours, 'revenue' | 'weeks'>, weekday: number): Baisa[] {
  const row = peak.revenue[weekday] ?? [];
  const weeks = Math.max(1, peak.weeks);
  return Array.from({ length: 24 }, (_, hour) => Math.round((row[hour] ?? 0) / weeks));
}

/** What a typical day has taken by this time of day: the hours gone by, plus the share of the running hour. */
export function typicalSoFar(hourly: readonly number[], now: number): Baisa {
  const local = now + OMAN_OFFSET_MS;
  const hour = Math.floor((((local % (24 * HOUR_MS)) + 24 * HOUR_MS) % (24 * HOUR_MS)) / HOUR_MS);
  const fraction = (((local % HOUR_MS) + HOUR_MS) % HOUR_MS) / HOUR_MS;
  let sum = 0;
  for (let h = 0; h < hour; h++) sum += hourly[h] ?? 0;
  return Math.round(sum + (hourly[hour] ?? 0) * fraction);
}

/** Change of `actual` against `typical` in percent; `null` when there is nothing to compare with. */
export function changePct(actual: number, typical: number): number | null {
  return typical > 0 ? ((actual - typical) / typical) * 100 : null;
}

/**
 * The trading hours to draw: from the first to the last hour in which any of the series has a value, with the
 * running hour always in view. Falls back to the whole day when nothing was sold at all.
 */
export function hourWindow(series: readonly (readonly number[])[], currentHour?: number): { from: number; to: number } {
  let from = 24;
  let to = -1;
  for (const values of series) {
    values.forEach((value, hour) => {
      if (value !== 0 && Number.isFinite(value)) {
        if (hour < from) from = hour;
        if (hour > to) to = hour;
      }
    });
  }
  if (currentHour !== undefined && to >= 0) {
    if (currentHour < from) from = currentHour;
    if (currentHour > to) to = currentHour;
  }
  return to < 0 ? { from: 0, to: 23 } : { from, to };
}

/** `7` → `07:00`. */
export const hourLabel = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

/* -------------------------------------------------------------------------- */
/*  Analytics series                                                          */
/* -------------------------------------------------------------------------- */

export interface DailyRow extends DayRevenue {
  /** Cost of goods ÷ net sales × 100; `null` on a day without net sales (nothing sold, or only a refund). */
  foodCostPct: number | null;
  /** Net sales per receipt; `null` on a day without receipts or net sales. */
  averageTicket: Baisa | null;
}

/** The daily table of the analytics screen: every day of the period with its food cost and average ticket. */
export function dailyRows(days: readonly DayRevenue[]): DailyRow[] {
  return days.map((day) => ({
    ...day,
    foodCostPct: day.net > 0 ? Math.max(0, ratioPct(day.cogs, day.net)) : null,
    averageTicket: day.orders > 0 && day.net > 0 ? Math.round(day.net / day.orders) : null,
  }));
}

/** The `n` dishes that brought in the most net revenue (quantity breaks ties). */
export function topByRevenue(items: readonly ItemSales[], n = 10): ItemSales[] {
  return [...items]
    .filter((row) => row.net > 0)
    .sort((a, b) => b.net - a.net || b.qty - a.qty || a.itemId.localeCompare(b.itemId))
    .slice(0, Math.max(0, n));
}

export interface CategoryFoodCost {
  categoryId: string;
  name_ar: string;
  name_en: string;
  revenueClass: RevenueClass;
  /** Net sales of the category in the period. */
  net: Baisa;
  /** Recipe cost of the portions sold (default-size recipes at today's ingredient costs). */
  cost: Baisa;
  /** cost ÷ net × 100; `null` when the category sold nothing. */
  pct: number | null;
}

/**
 * Food cost per menu category: the recipe cost of what was sold against its net sales. The sales aggregates
 * keep cost of goods per day, not per dish, so this is the theoretical figure from the recipes.
 */
export function categoryFoodCost(rows: readonly MenuEngineeringRow[], categories: readonly Pick<CategorySales, 'categoryId' | 'name_ar' | 'name_en' | 'revenueClass'>[]): CategoryFoodCost[] {
  const sums = new Map<string, { net: Baisa; cost: Baisa }>();
  for (const row of rows) {
    if (row.qty <= 0) continue;
    const sum = sums.get(row.categoryId) ?? { net: 0, cost: 0 };
    sum.net += row.net;
    sum.cost += row.unitCost * row.qty;
    sums.set(row.categoryId, sum);
  }
  return categories.map((category) => {
    const sum = sums.get(category.categoryId) ?? { net: 0, cost: 0 };
    return {
      categoryId: category.categoryId,
      name_ar: category.name_ar,
      name_en: category.name_en,
      revenueClass: category.revenueClass,
      net: sum.net,
      cost: sum.cost,
      pct: sum.net > 0 ? Math.max(0, ratioPct(sum.cost, sum.net)) : null,
    };
  });
}

export interface Adjustments {
  /** Shifts the figures come from. */
  shifts: number;
  discounts: Baisa;
  discountCount: number;
  voidedOrders: { count: number; amount: Baisa };
  voidedLines: { count: number; amount: Baisa };
  refunds: { count: number; total: Baisa };
}

/** Discounts, cancellations and refunds of several shifts added up. */
export function sumAdjustments(totals: readonly ShiftTotals[]): Adjustments {
  const sum: Adjustments = {
    shifts: totals.length,
    discounts: 0,
    discountCount: 0,
    voidedOrders: { count: 0, amount: 0 },
    voidedLines: { count: 0, amount: 0 },
    refunds: { count: 0, total: 0 },
  };
  for (const shift of totals) {
    sum.discounts += shift.discounts;
    sum.discountCount += shift.discountCount;
    sum.voidedOrders.count += shift.voidedOrders.count;
    sum.voidedOrders.amount += shift.voidedOrders.amount;
    sum.voidedLines.count += shift.voidedLines.count;
    sum.voidedLines.amount += shift.voidedLines.amount;
    sum.refunds.count += shift.refunds.count;
    sum.refunds.total += shift.refunds.total;
  }
  return sum;
}

/** Food cost against the target: at or under it is good, a little over is a warning, well over is bad. */
export function foodCostTone(pct: number, target: number): 'good' | 'warn' | 'bad' {
  return pct <= target ? 'good' : pct <= target + 5 ? 'warn' : 'bad';
}

/* -------------------------------------------------------------------------- */
/*  Menu prices                                                               */
/* -------------------------------------------------------------------------- */

export interface PriceViews {
  /** The price as it is listed on the menu. */
  listed: Baisa;
  /** The same price seen the other way round — `null` when VAT does not apply to it. */
  other: Baisa | null;
  /** What `other` is: the price before VAT, or the price the guest pays. */
  otherKind: 'excl' | 'incl' | null;
}

/** A listed price with the other side of the VAT setting alongside (excluding VAT when the menu includes it, and the reverse). */
export function priceViews(price: Baisa, vatable: boolean, vat: VatMode): PriceViews {
  if (!vat.vatEnabled || !vatable || vat.ratePct <= 0) return { listed: price, other: null, otherKind: null };
  return vat.menuPricesIncludeVat
    ? { listed: price, other: splitGross(price, vat.ratePct).net, otherKind: 'excl' }
    : { listed: price, other: price + vatOnNet(price, vat.ratePct), otherKind: 'incl' };
}

/* -------------------------------------------------------------------------- */
/*  Menu item form                                                            */
/* -------------------------------------------------------------------------- */

export interface Bilingual {
  ar: string;
  en: string;
}

const hasName = (name: Bilingual): boolean => name.ar.trim() !== '' || name.en.trim() !== '';

export interface SizeDraft {
  /** Stable key of the row in the form. */
  key: string;
  /** Id of the size being edited (absent for a new size). */
  id?: string;
  /** Size of the copied item this row came from — its recipe is copied with it. */
  sourceId?: string;
  name: Bilingual;
  price: Baisa | null;
}

export interface ItemDraft {
  categoryId: string;
  name: Bilingual;
  description: Bilingual;
  /** Price of an item sold in one size. */
  price: Baisa | null;
  sizes: SizeDraft[];
  /** `key` of the size preselected on the POS. */
  defaultSizeKey: string | null;
  modifierGroupIds: string[];
  station: Station;
  prepMinutes: number | null;
  vatable: boolean;
  available: boolean;
}

let draftKeys = 0;
/** A key for a new row of a form list. */
export const draftKey = (): string => `row-${++draftKeys}`;

export function emptySize(): SizeDraft {
  return { key: draftKey(), name: { ar: '', en: '' }, price: null };
}

/** The form's working copy of a new item in a category. */
export function newItemDraft(category: Pick<MenuCategory, 'id' | 'station'> | undefined): ItemDraft {
  return {
    categoryId: category?.id ?? '',
    name: { ar: '', en: '' },
    description: { ar: '', en: '' },
    price: null,
    sizes: [],
    defaultSizeKey: null,
    modifierGroupIds: [],
    station: category?.station ?? 'kitchen',
    prepMinutes: category?.station === 'barista' ? 5 : 12,
    vatable: true,
    available: true,
  };
}

/** The form's working copy of an existing item. */
export function itemDraftOf(item: MenuItem): ItemDraft {
  const sizes: SizeDraft[] = (item.sizes ?? []).map((size) => ({ key: draftKey(), id: size.id, name: { ar: size.name_ar, en: size.name_en }, price: size.price }));
  const defaultIndex = item.sizes?.findIndex((size) => size.id === item.defaultSizeId) ?? -1;
  return {
    categoryId: item.categoryId,
    name: { ar: item.name_ar, en: item.name_en },
    description: { ar: item.description_ar, en: item.description_en },
    price: item.price,
    sizes,
    defaultSizeKey: sizes.length > 0 ? (sizes[defaultIndex >= 0 ? defaultIndex : 0]?.key ?? null) : null,
    modifierGroupIds: [...item.modifierGroupIds],
    station: item.station,
    prepMinutes: item.prepMinutes,
    vatable: item.vatable,
    available: item.available,
  };
}

/** A copy of an item to save as a new one: same details under a "(copy)" name, new sizes that remember their source. */
export function duplicateDraft(item: MenuItem): ItemDraft {
  const draft = itemDraftOf(item);
  return {
    ...draft,
    name: { ar: `${item.name_ar} (نسخة)`, en: `${item.name_en} (copy)` },
    sizes: draft.sizes.map(({ id, ...size }) => ({ ...size, ...(id ? { sourceId: id } : {}) })),
    available: true,
  };
}

export type ItemField = 'categoryId' | 'name' | 'price' | 'sizes' | 'prepMinutes';
export type ItemProblem = 'category_not_found' | 'name_required' | 'invalid_price' | 'invalid_sizes' | 'invalid_prep_minutes';

/** What stops an item draft from being saved, by field — the same rules the store applies. */
export function itemProblems(draft: ItemDraft): Partial<Record<ItemField, ItemProblem>> {
  const problems: Partial<Record<ItemField, ItemProblem>> = {};
  if (!draft.categoryId) problems.categoryId = 'category_not_found';
  if (!hasName(draft.name)) problems.name = 'name_required';
  if (draft.sizes.length === 0) {
    if (draft.price === null || draft.price < 0) problems.price = 'invalid_price';
  } else {
    const names = new Set<string>();
    for (const size of draft.sizes) {
      const name = (size.name.en.trim() || size.name.ar.trim()).toLowerCase();
      if (!name || names.has(name) || size.price === null || size.price < 0) problems.sizes = 'invalid_sizes';
      names.add(name);
    }
  }
  if (draft.prepMinutes === null || draft.prepMinutes < 0 || draft.prepMinutes > 240) problems.prepMinutes = 'invalid_prep_minutes';
  return problems;
}

/** The size the POS preselects: the chosen one, or the first. */
export function defaultSizeOf(draft: ItemDraft): SizeDraft | undefined {
  return draft.sizes.find((size) => size.key === draft.defaultSizeKey) ?? draft.sizes[0];
}

/**
 * The store input of an item draft. An item sold in sizes carries its default size's price as its base price
 * (what a list shows when it has room for one figure). Sizes are always sent — an empty list removes them.
 * New sizes get their id here (`newId`), so any of them can be named as the default; the saved item returns
 * its sizes in the order of the draft.
 */
export function itemInputOf(draft: ItemDraft, newId: () => string): MenuItemInput {
  const preferred = defaultSizeOf(draft);
  const sizes = draft.sizes.map((size) => ({ id: size.id ?? newId(), name_ar: size.name.ar.trim(), name_en: size.name.en.trim(), price: size.price ?? 0 }));
  const preferredId = preferred ? sizes[draft.sizes.indexOf(preferred)]?.id : undefined;
  const input: MenuItemInput = {
    categoryId: draft.categoryId,
    name_ar: draft.name.ar.trim(),
    name_en: draft.name.en.trim(),
    description_ar: draft.description.ar.trim(),
    description_en: draft.description.en.trim(),
    price: (preferred ? preferred.price : draft.price) ?? 0,
    sizes,
    modifierGroupIds: draft.modifierGroupIds,
    station: draft.station,
    prepMinutes: draft.prepMinutes ?? 0,
    vatable: draft.vatable,
    available: draft.available,
  };
  if (preferredId) input.defaultSizeId = preferredId;
  return input;
}

/* -------------------------------------------------------------------------- */
/*  Modifier group form                                                       */
/* -------------------------------------------------------------------------- */

export interface OptionDraft {
  key: string;
  id?: string;
  name: Bilingual;
  price: Baisa | null;
  /** Ingredients the option adds or replaces — edited under Recipes, carried through unchanged here. */
  recipe?: RecipeLine[];
}

export interface GroupDraft {
  name: Bilingual;
  min: number | null;
  max: number | null;
  options: OptionDraft[];
}

export function emptyOption(): OptionDraft {
  return { key: draftKey(), name: { ar: '', en: '' }, price: 0 };
}

export function groupDraftOf(group?: ModifierGroup): GroupDraft {
  if (!group) return { name: { ar: '', en: '' }, min: 0, max: 1, options: [emptyOption(), emptyOption()] };
  return {
    name: { ar: group.name_ar, en: group.name_en },
    min: group.min,
    max: group.max,
    options: group.options.map((option) => ({
      key: draftKey(),
      id: option.id,
      name: { ar: option.name_ar, en: option.name_en },
      price: option.price,
      ...(option.recipe ? { recipe: option.recipe } : {}),
    })),
  };
}

export type GroupField = 'name' | 'limits' | 'options';
export type GroupProblem = 'name_required' | 'invalid_min_max' | 'invalid_options' | 'invalid_price';

export function groupProblems(draft: GroupDraft): Partial<Record<GroupField, GroupProblem>> {
  const problems: Partial<Record<GroupField, GroupProblem>> = {};
  if (!hasName(draft.name)) problems.name = 'name_required';
  if (draft.options.length === 0 || draft.options.some((option) => !hasName(option.name))) problems.options = 'invalid_options';
  else if (draft.options.some((option) => option.price === null || option.price < 0)) problems.options = 'invalid_price';
  const { min, max } = draft;
  if (min === null || max === null || !Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 1 || min > max || min > draft.options.length) {
    problems.limits = 'invalid_min_max';
  }
  return problems;
}

export function groupInputOf(draft: GroupDraft): ModifierGroupInput {
  return {
    name_ar: draft.name.ar.trim(),
    name_en: draft.name.en.trim(),
    min: draft.min ?? 0,
    max: draft.max ?? 1,
    options: draft.options.map((option) => ({
      ...(option.id ? { id: option.id } : {}),
      name_ar: option.name.ar.trim(),
      name_en: option.name.en.trim(),
      price: option.price ?? 0,
      ...(option.recipe ? { recipe: option.recipe } : {}),
    })),
  };
}

/** How a group constrains the guest's choice, for a one-line summary. */
export function groupRule(group: Pick<ModifierGroup, 'min' | 'max'>): { required: boolean; exact: boolean; min: number; max: number } {
  return { required: group.min > 0, exact: group.min === group.max, min: group.min, max: group.max };
}

/** Move the entry at `index` one place up (`-1`) or down (`+1`); the list is returned unchanged at the ends. */
export function moved<T>(list: readonly T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/* -------------------------------------------------------------------------- */
/*  Compliance                                                                */
/* -------------------------------------------------------------------------- */

export type ComplianceBucket = 'expired' | 'critical' | 'warning' | 'ok';
export const COMPLIANCE_BUCKETS: readonly ComplianceBucket[] = ['expired', 'critical', 'warning', 'ok'];

/** How many documents are in each state. */
export function bucketCounts(alerts: readonly ComplianceAlert[]): Record<ComplianceBucket, number> {
  const counts: Record<ComplianceBucket, number> = { expired: 0, critical: 0, warning: 0, ok: 0 };
  for (const alert of alerts) counts[alert.status] += 1;
  return counts;
}

export interface TimelineMonth {
  /** `YYYY-MM`. */
  key: string;
  docs: ComplianceAlert[];
}

export interface RenewalTimeline {
  /** Already expired — to renew now. */
  overdue: ComplianceAlert[];
  /** This month and the following ones, each with the documents that expire in it (expired ones left out). */
  months: TimelineMonth[];
  /** Documents that expire after the last month shown. */
  later: number;
}

/** The renewal calendar: what falls due in each of the next `months` months, starting with the current one. */
export function renewalTimeline(alerts: readonly ComplianceAlert[], today: ISODate, months = 12): RenewalTimeline {
  const first = `${today.slice(0, 7)}-01`;
  const buckets: TimelineMonth[] = Array.from({ length: months }, (_, index) => ({ key: monthKey(addMonths(first, index)), docs: [] }));
  const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  const overdue: ComplianceAlert[] = [];
  let later = 0;
  for (const alert of [...alerts].sort((a, b) => a.daysLeft - b.daysLeft || a.doc.id.localeCompare(b.doc.id))) {
    if (alert.daysLeft < 0) {
      overdue.push(alert);
      continue;
    }
    const bucket = byKey.get(monthKey(alert.doc.expiryDate));
    if (bucket) bucket.docs.push(alert);
    else later += 1;
  }
  return { overdue, months: buckets, later };
}

/** Whole months of a validity period (at least one) — a renewal proposes the same term again. */
export function termMonths(issueDate: ISODate, expiryDate: ISODate): number {
  const days = daysBetween(issueDate, expiryDate);
  return days > 0 ? Math.max(1, Math.round(days / 30.44)) : 12;
}

export interface RenewalDraft {
  number: string;
  issueDate: ISODate | '';
  expiryDate: ISODate | '';
  fee: Baisa | null;
}

/** A renewal starts today and runs for the term the document had before; the number is kept until it is retyped. */
export function defaultRenewal(doc: Pick<ComplianceDoc, 'number' | 'issueDate' | 'expiryDate'>, today: ISODate): RenewalDraft {
  return { number: doc.number, issueDate: today, expiryDate: addMonths(today, termMonths(doc.issueDate, doc.expiryDate)), fee: null };
}

export type DatesProblem = 'issue_required' | 'expiry_required' | 'invalid_dates';

/** The dates of a validity period: both given and the expiry after the issue. */
export function datesProblem(issueDate: string, expiryDate: string): DatesProblem | null {
  if (!isISODate(issueDate)) return 'issue_required';
  if (!isISODate(expiryDate)) return 'expiry_required';
  return expiryDate <= issueDate ? 'invalid_dates' : null;
}

export interface DocDraft {
  type: ComplianceDocType;
  title: Bilingual;
  number: string;
  /** Employee id of the staff member a health card belongs to. */
  holderId: string | null;
  holderName: Bilingual;
  issueDate: ISODate | '';
  expiryDate: ISODate | '';
  notes: string;
}

export function emptyDocDraft(type: ComplianceDocType, today: ISODate): DocDraft {
  return { type, title: { ar: '', en: '' }, number: '', holderId: null, holderName: { ar: '', en: '' }, issueDate: today, expiryDate: addMonths(today, 12), notes: '' };
}

export type DocField = 'title' | 'number' | 'dates';

export function docProblems(draft: DocDraft): Partial<Record<DocField, 'title_required' | 'number_required' | DatesProblem>> {
  const problems: Partial<Record<DocField, 'title_required' | 'number_required' | DatesProblem>> = {};
  if (!hasName(draft.title)) problems.title = 'title_required';
  if (!draft.number.trim()) problems.number = 'number_required';
  const dates = datesProblem(draft.issueDate, draft.expiryDate);
  if (dates) problems.dates = dates;
  return problems;
}

/* -------------------------------------------------------------------------- */
/*  Branch form                                                               */
/* -------------------------------------------------------------------------- */

export interface BranchDraft {
  id: string;
  name: Bilingual;
  address: Bilingual;
  phone: string;
  licenseNo: string;
  activityCode: string;
  receiptFooter: Bilingual;
}

export function branchDraftOf(branch?: BranchConfig): BranchDraft {
  if (!branch) return { id: '', name: { ar: '', en: '' }, address: { ar: '', en: '' }, phone: '', licenseNo: '', activityCode: '', receiptFooter: { ar: '', en: '' } };
  return {
    id: branch.id,
    name: { ar: branch.name_ar, en: branch.name_en },
    address: { ar: branch.address_ar, en: branch.address_en },
    phone: branch.phone ?? '',
    licenseNo: branch.licenseNo,
    activityCode: branch.activityCode,
    receiptFooter: { ar: branch.receiptFooter_ar, en: branch.receiptFooter_en },
  };
}

/** A branch code as the store keeps it: capitals, digits and hyphens. */
export const normaliseBranchId = (value: string): string => value.trim().toUpperCase();
export const validBranchId = (value: string): boolean => /^[A-Z0-9][A-Z0-9-]{1,23}$/.test(normaliseBranchId(value));

export type BranchField = 'id' | 'name' | 'licenseNo';
export type BranchProblem = 'invalid_branch_id' | 'duplicate_branch' | 'name_required' | 'license_required';

export function branchProblems(draft: BranchDraft, existingIds: readonly string[], adding: boolean): Partial<Record<BranchField, BranchProblem>> {
  const problems: Partial<Record<BranchField, BranchProblem>> = {};
  if (adding) {
    if (!validBranchId(draft.id)) problems.id = 'invalid_branch_id';
    else if (existingIds.includes(normaliseBranchId(draft.id))) problems.id = 'duplicate_branch';
  }
  if (!hasName(draft.name)) problems.name = 'name_required';
  if (!draft.licenseNo.trim()) problems.licenseNo = 'license_required';
  return problems;
}

export function branchInputOf(draft: BranchDraft): BranchInput {
  return { id: normaliseBranchId(draft.id), ...branchPatchOf(draft) };
}

/** The details of a branch draft as a change to an existing branch (its code never changes). */
export function branchPatchOf(draft: BranchDraft): Omit<BranchInput, 'id' | 'tables'> {
  return {
    name_ar: draft.name.ar.trim(),
    name_en: draft.name.en.trim(),
    address_ar: draft.address.ar.trim(),
    address_en: draft.address.en.trim(),
    phone: draft.phone.trim(),
    licenseNo: draft.licenseNo.trim(),
    activityCode: draft.activityCode.trim(),
    receiptFooter_ar: draft.receiptFooter.ar.trim(),
    receiptFooter_en: draft.receiptFooter.en.trim(),
  };
}

/* -------------------------------------------------------------------------- */
/*  Floor plan                                                                */
/* -------------------------------------------------------------------------- */

/** The floor is a 100 × 100 grid (percent of the canvas). */
export const GRID = 100;
/** A dragged table lands on multiples of this. */
export const SNAP = 2;
/** Arrow keys move a table by this much; with Shift, by `NUDGE_FAR`. */
export const NUDGE = 1;
export const NUDGE_FAR = 5;
export const MIN_TABLE_SIDE = 6;
export const MAX_TABLE_SIDE = 40;

type Box = Pick<DiningTable, 'x' | 'y' | 'w' | 'h'>;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const tidy = (value: number): number => Math.round(value * 100) / 100;

/** Round a coordinate to the snap grid. */
export const snapTo = (value: number, step: number = SNAP): number => Math.round(value / step) * step;

/** Put a table at a position, kept whole inside the floor. */
export function placeTable<T extends Box>(table: T, x: number, y: number): T {
  return { ...table, x: tidy(clamp(x, 0, GRID - table.w)), y: tidy(clamp(y, 0, GRID - table.h)) };
}

/** Where a dragged table lands: on the snap grid, inside the floor. */
export function dropTable<T extends Box>(table: T, x: number, y: number): T {
  return placeTable(table, snapTo(x), snapTo(y));
}

/** Move a table by a step (arrow keys). */
export function nudgeTable<T extends Box>(table: T, dx: number, dy: number): T {
  return placeTable(table, table.x + dx, table.y + dy);
}

/** Do two tables share floor space? Touching edges do not count. */
export function tablesOverlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Ids of the tables that sit on top of another one. */
export function overlappingTableIds(tables: readonly DiningTable[]): Set<string> {
  const ids = new Set<string>();
  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      if (tablesOverlap(tables[i]!, tables[j]!)) {
        ids.add(tables[i]!.id);
        ids.add(tables[j]!.id);
      }
    }
  }
  return ids;
}

/** The first free place for a new table, scanning the floor row by row; the top-left corner when the floor is full. */
export function freeSpot(tables: readonly Box[], w: number, h: number): { x: number; y: number } {
  const margin = 2;
  for (let y = 4; y + h <= GRID - margin; y += SNAP) {
    for (let x = 4; x + w <= GRID - margin; x += SNAP) {
      const padded = { x: x - margin, y: y - margin, w: w + 2 * margin, h: h + 2 * margin };
      if (!tables.some((table) => tablesOverlap(padded, table))) return { x, y };
    }
  }
  return { x: 4, y: 4 };
}

/** A sensible footprint for a table of that many seats. */
export function defaultTableSize(seats: number, shape: TableShape): { w: number; h: number } {
  if (shape === 'round') return seats <= 2 ? { w: 10, h: 14 } : seats <= 4 ? { w: 12, h: 16 } : { w: 14, h: 18 };
  if (seats <= 2) return { w: 10, h: 12 };
  if (seats <= 4) return { w: 13, h: 14 };
  if (seats <= 6) return { w: 13, h: 18 };
  return { w: 13, h: 22 };
}

const ZONE_PREFIX: Record<TableZone, string> = { indoor: 'T', family: 'F', terrace: 'O' };

/** The next unused label of a zone: `T9` after `T8`, `F5` after `F4`. */
export function nextTableLabel(tables: readonly Pick<DiningTable, 'label'>[], zone: TableZone): string {
  const prefix = ZONE_PREFIX[zone];
  const taken = new Set(tables.map((table) => table.label.trim().toLowerCase()));
  for (let n = 1; n < 1000; n++) {
    const label = `${prefix}${n}`;
    if (!taken.has(label.toLowerCase())) return label;
  }
  return prefix;
}

/** An id for a new table that no branch uses yet: `<branch>-<label>`, numbered when that is taken. */
export function newTableId(branchId: string, label: string, takenIds: ReadonlySet<string>): string {
  const base = `${branchId}-${label.trim().replace(/[^A-Za-z0-9]+/g, '') || 'TBL'}`;
  if (!takenIds.has(base)) return base;
  for (let n = 2; n < 10_000; n++) {
    const id = `${base}-${n}`;
    if (!takenIds.has(id)) return id;
  }
  return `${base}-${takenIds.size + 1}`;
}

export interface TableDraft {
  label: string;
  seats: number | null;
  zone: TableZone;
  shape: TableShape;
  w: number | null;
  h: number | null;
}

export type TableField = 'label' | 'seats' | 'size';
export type TableProblem = 'label_required' | 'label_taken' | 'seats_range' | 'size_range';

/** What stops a table from being added to the plan (the store's `invalid_tables`, told apart by field). */
export function tableProblems(draft: TableDraft, otherLabels: readonly string[]): Partial<Record<TableField, TableProblem>> {
  const problems: Partial<Record<TableField, TableProblem>> = {};
  const label = draft.label.trim();
  if (!label) problems.label = 'label_required';
  else if (otherLabels.some((other) => other.trim().toLowerCase() === label.toLowerCase())) problems.label = 'label_taken';
  if (draft.seats === null || !Number.isInteger(draft.seats) || draft.seats < 1 || draft.seats > 40) problems.seats = 'seats_range';
  const side = (value: number | null) => value !== null && value >= MIN_TABLE_SIDE && value <= MAX_TABLE_SIDE;
  if (!side(draft.w) || !side(draft.h)) problems.size = 'size_range';
  return problems;
}

/** Have two floor plans the same tables in the same places? */
export function sameFloorPlan(a: readonly DiningTable[], b: readonly DiningTable[]): boolean {
  if (a.length !== b.length) return false;
  const byId = new Map(b.map((table) => [table.id, table]));
  return a.every((table) => {
    const other = byId.get(table.id);
    return (
      !!other &&
      other.label === table.label &&
      other.seats === table.seats &&
      other.zone === table.zone &&
      other.shape === table.shape &&
      other.x === table.x &&
      other.y === table.y &&
      other.w === table.w &&
      other.h === table.h
    );
  });
}

export interface ZoneFrame {
  zone: TableZone;
  x: number;
  y: number;
  w: number;
  h: number;
  tables: number;
  seats: number;
}

/** The floor area each zone covers (the box around its tables), in zone order; zones without tables are left out. */
export function zoneFrames(tables: readonly DiningTable[]): ZoneFrame[] {
  const frames: ZoneFrame[] = [];
  for (const zone of TABLE_ZONES) {
    const inZone = tables.filter((table) => table.zone === zone);
    if (inZone.length === 0) continue;
    const x = Math.min(...inZone.map((table) => table.x));
    const y = Math.min(...inZone.map((table) => table.y));
    const right = Math.max(...inZone.map((table) => table.x + table.w));
    const bottom = Math.max(...inZone.map((table) => table.y + table.h));
    frames.push({ zone, x, y, w: right - x, h: bottom - y, tables: inZone.length, seats: inZone.reduce((sum, table) => sum + table.seats, 0) });
  }
  return frames;
}

/* ------------------------------ chart formats ------------------------------ */

/**
 * Bar-end labels are amounts, so they carry all three decimals (163.330, never 163.33); the axis ticks keep
 * the compact axis style. The chart calls the plain function for value labels and `forAxis` for its ticks.
 */
export const barValueOMR: AxisAwareFormat = Object.assign((baisa: number) => formatAmount(baisa), { forAxis: formatAxisOMR.forAxis });
