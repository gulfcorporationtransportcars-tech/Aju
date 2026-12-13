/**
 * Reading the group ledger for the explorer: filters, totals, and the wording
 * of document types, sources and analysis dimensions.
 */
import { getBranch } from '@/core/company';
import { listLedgerCategories, type LedgerEntry, type LedgerKind } from '@/core/ledger';
import { SECTOR_IDS } from '@/core/sectors';
import type { Baisa, ISODate, Lang, Msg, SectorId } from '@/core/types';
import { normalizeSearchText } from '@/core/ui';
import { isISODate } from './period';
import { distinctCategoryLabels, LEDGER_KINDS } from './pnl';

export type LedgerSource = LedgerEntry['source'];
export const LEDGER_SOURCES: readonly LedgerSource[] = ['baseline', 'seed', 'live', 'compaction'];

/**
 * A ledger kind, `cost` for both cost kinds together (direct costs and
 * overheads), or `gross` for revenue and direct costs — the postings that make
 * up gross profit, so their net is the gross profit of the statement.
 */
export type KindFilter = LedgerKind | 'cost' | 'gross';

export interface LedgerFilters {
  sector: SectorId | '';
  kind: KindFilter | '';
  /** Category code. */
  category: string;
  source: LedgerSource | '';
  /** Empty string = no bound. */
  from: ISODate | '';
  to: ISODate | '';
  /** Reference search: document number, dimension or memo. */
  ref: string;
}

export const isSectorId = (value: string | null | undefined): value is SectorId => SECTOR_IDS.some((id) => id === value);
export const isKindFilter = (value: string | null | undefined): value is KindFilter =>
  value === 'cost' || value === 'gross' || LEDGER_KINDS.some((kind) => kind === value);

const matchesKind = (kind: LedgerKind, filter: KindFilter | '') => {
  if (!filter) return true;
  if (filter === 'cost') return kind !== 'revenue';
  if (filter === 'gross') return kind !== 'overhead';
  return kind === filter;
};
export const isLedgerSource = (value: string | null | undefined): value is LedgerSource => LEDGER_SOURCES.some((source) => source === value);

export const LEDGER_FILTER_KEYS = ['sector', 'kind', 'category', 'source', 'from', 'to', 'ref'] as const;

/**
 * Filters named by a link. Without dates the explorer opens on the current
 * month — unless a document reference is looked up, which may be of any date.
 * An empty `from=` / `to=` means "no bound".
 */
export function parseLedgerFilters(params: URLSearchParams, monthRange: { from: ISODate; to: ISODate }): LedgerFilters {
  const sector = params.get('sector');
  const kind = params.get('kind');
  const source = params.get('source');
  const ref = params.get('ref') ?? '';
  const from = params.get('from');
  const to = params.get('to');
  const hasDates = params.has('from') || params.has('to');
  const defaults = ref ? { from: '', to: '' } : monthRange;
  return {
    sector: isSectorId(sector) ? sector : '',
    kind: isKindFilter(kind) ? kind : '',
    category: params.get('category') ?? '',
    source: isLedgerSource(source) ? source : '',
    from: hasDates ? (isISODate(from) ? from : '') : defaults.from,
    to: hasDates ? (isISODate(to) ? to : '') : defaults.to,
    ref,
  };
}

/** Write filters into a query string. Dates are always written, so an emptied bound stays empty. */
export function writeLedgerFilters(params: URLSearchParams, filters: LedgerFilters): void {
  for (const key of LEDGER_FILTER_KEYS) params.delete(key);
  if (filters.sector) params.set('sector', filters.sector);
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.category) params.set('category', filters.category);
  if (filters.source) params.set('source', filters.source);
  params.set('from', filters.from);
  params.set('to', filters.to);
  if (filters.ref) params.set('ref', filters.ref);
}

/** Text the reference search looks in. */
export function ledgerSearchText(entry: LedgerEntry): string {
  return [entry.ref, entry.dimension, entry.memo_en, entry.memo_ar, entry.category].filter(Boolean).join(' ');
}

/**
 * Filter the ledger. `searchText` returns an entry's text already folded with
 * `normalizeSearchText` — pass a cached version when filtering on every keystroke.
 */
export function applyLedgerFilters(
  entries: readonly LedgerEntry[],
  filters: LedgerFilters,
  searchText: (entry: LedgerEntry) => string = (entry) => normalizeSearchText(ledgerSearchText(entry)),
): LedgerEntry[] {
  const terms = normalizeSearchText(filters.ref).split(' ').filter(Boolean);
  return entries.filter((entry) => {
    if (filters.sector && entry.sector !== filters.sector) return false;
    if (!matchesKind(entry.kind, filters.kind)) return false;
    if (filters.category && entry.category !== filters.category) return false;
    if (filters.source && entry.source !== filters.source) return false;
    if (filters.from && entry.date < filters.from) return false;
    if (filters.to && entry.date > filters.to) return false;
    if (terms.length === 0) return true;
    const text = searchText(entry);
    return terms.every((term) => text.includes(term));
  });
}

export interface LedgerTotals {
  count: number;
  revenue: Baisa;
  /** Direct costs + overheads. */
  costs: Baisa;
  /** Revenue − costs. */
  net: Baisa;
  outputVat: Baisa;
  inputVat: Baisa;
}

export function ledgerTotals(entries: readonly LedgerEntry[]): LedgerTotals {
  const totals: LedgerTotals = { count: entries.length, revenue: 0, costs: 0, net: 0, outputVat: 0, inputVat: 0 };
  for (const entry of entries) {
    if (entry.kind === 'revenue') {
      totals.revenue += entry.amount;
      totals.outputVat += entry.vat;
    } else {
      totals.costs += entry.amount;
      totals.inputVat += entry.vat;
    }
  }
  totals.net = totals.revenue - totals.costs;
  return totals;
}

export interface CategoryOption {
  code: string;
  kind: LedgerKind;
  label: string;
}

/**
 * Categories the filter offers: the registered chart of the chosen sector (or
 * of every sector, merged by code), plus any code found in the ledger that is
 * not registered, limited to one kind when a kind is chosen.
 */
export function categoryOptions(
  entries: readonly LedgerEntry[],
  lang: Lang,
  scope: { sector: SectorId | ''; kind: KindFilter | '' },
): CategoryOption[] {
  const found = new Map<string, { kind: LedgerKind; sectors: SectorId[] }>();
  const note = (code: string, kind: LedgerKind, sector: SectorId) => {
    if (scope.sector && sector !== scope.sector) return;
    const existing = found.get(code);
    if (existing) {
      if (!existing.sectors.includes(sector)) existing.sectors.push(sector);
    } else {
      found.set(code, { kind, sectors: [sector] });
    }
  };
  for (const category of listLedgerCategories()) note(category.code, category.kind, category.sector);
  for (const entry of entries) note(entry.category, entry.kind, entry.sector);
  const order: Record<LedgerKind, number> = { revenue: 0, direct_cost: 1, overhead: 2 };
  const collator = new Intl.Collator(lang, { sensitivity: 'base' });
  const offered = Array.from(found, ([code, info]) => ({ key: code, code, kind: info.kind, sectors: info.sectors })).filter((option) => matchesKind(option.kind, scope.kind));
  const labels = distinctCategoryLabels(offered, lang);
  return offered
    .map((option) => ({ code: option.code, kind: option.kind, label: labels.get(option.code) ?? option.code }))
    .sort((a, b) => order[a.kind] - order[b.kind] || collator.compare(a.label, b.label));
}

/* ------------------------------ document types ---------------------------- */

const REF_TYPE_LABELS: Record<string, Msg> = {
  monthly_summary: { en: 'Monthly summary', ar: 'ملخص شهري' },
  daily_sales_summary: { en: 'Daily sales summary', ar: 'ملخص المبيعات اليومي' },
  // written by the ledger itself when it folds a day's receipts into one posting
  daily_summary: { en: 'Daily summary', ar: 'ملخص يومي' },
  // logistics
  freight_invoice: { en: 'Freight tax invoice', ar: 'فاتورة شحن ضريبية' },
  fuel_log: { en: 'Fuel fill-up', ar: 'تعبئة وقود' },
  maintenance_job: { en: 'Maintenance job card', ar: 'أمر صيانة' },
  waybill: { en: 'Waybill', ar: 'بوليصة شحن' },
  overhead_accrual: { en: 'Overhead accrual', ar: 'استحقاق مصروفات عمومية' },
  // building materials and construction
  sales_invoice: { en: 'Sales tax invoice', ar: 'فاتورة مبيعات ضريبية' },
  counter_sale: { en: 'Counter sale', ar: 'بيع مباشر' },
  cogs: { en: 'Cost of goods sold', ar: 'تكلفة البضاعة المباعة' },
  grn: { en: 'Goods received note', ar: 'إشعار استلام بضاعة' },
  requisition: { en: 'Site requisition', ar: 'طلب مواد للموقع' },
  site_log: { en: 'Daily site log', ar: 'سجل الموقع اليومي' },
  ipc: { en: 'Interim payment certificate', ar: 'شهادة دفع مرحلية' },
  subcontract_certificate: { en: 'Subcontract certificate', ar: 'شهادة مقاول باطن' },
  equipment_allocation: { en: 'Equipment allocation', ar: 'تخصيص معدات' },
  project_expense: { en: 'Project expense voucher', ar: 'سند مصروف مشروع' },
  stock_adjustment: { en: 'Stock adjustment', ar: 'تسوية مخزون' },
  accrual: { en: 'Overhead accrual', ar: 'استحقاق مصروفات عمومية' },
  challan: { en: 'Delivery challan', ar: 'إذن تسليم' },
  // restaurants and cafés
  pos_receipt: { en: 'POS receipt', ar: 'إيصال نقطة البيع' },
  pos_refund: { en: 'POS refund', ar: 'استرداد نقطة البيع' },
  wastage: { en: 'Wastage record', ar: 'سجل هدر' },
  restock_invoice: { en: 'Restock invoice', ar: 'فاتورة توريد مخزون' },
  stock_count: { en: 'Stock count', ar: 'جرد مخزون' },
  expense: { en: 'Expense voucher', ar: 'سند مصروف' },
  compliance_renewal: { en: 'Licence renewal', ar: 'تجديد ترخيص' },
};

/** "freight_invoice" → "Freight invoice" for a type nobody has named yet. */
const humanise = (code: string) => code.replace(/_/g, ' ').replace(/^\w/, (first) => first.toUpperCase());

/** Wording of a posting's source document type in the current language. */
export function refTypeLabel(refType: string | undefined, lang: Lang): string {
  if (!refType) return '';
  return REF_TYPE_LABELS[refType]?.[lang] ?? humanise(refType);
}

/* -------------------------------- dimensions ------------------------------ */

export type DimensionKind = 'project' | 'truck' | 'branch' | 'client' | 'other';

export interface DimensionInfo {
  kind: DimensionKind;
  /** The code as posted: project code, plate, client code or branch id. */
  code: string;
  /** A readable name when the code alone says little (a branch); otherwise the code again. */
  name: string;
}

/** What a posting's analysis dimension refers to. */
export function dimensionInfo(entry: Pick<LedgerEntry, 'dimension' | 'sector' | 'refType'>, lang: Lang): DimensionInfo | null {
  const value = entry.dimension;
  if (!value) return null;
  const branch = getBranch(value);
  if (branch) return { kind: 'branch', code: value, name: lang === 'ar' ? branch.name_ar : branch.name_en };
  if (/^PRJ[-/]/i.test(value) || entry.sector === 'construction') return { kind: 'project', code: value, name: value };
  if (entry.sector === 'logistics') {
    if (entry.refType === 'freight_invoice' || /^CL-/i.test(value)) return { kind: 'client', code: value, name: value };
    return { kind: 'truck', code: value, name: value };
  }
  return { kind: 'other', code: value, name: value };
}

/* --------------------------------- posted by ------------------------------ */

/**
 * Who a posting is attributed to: an Employee ID, or nobody — seeds and
 * automatic postings carry no user (some record the word "system").
 */
export function posterId(entry: Pick<LedgerEntry, 'postedBy'>): string | null {
  const id = entry.postedBy?.trim();
  return id && id.toLowerCase() !== 'system' ? id : null;
}

/* --------------------------------- reversals ------------------------------ */

export interface ReversalIndex {
  /** Entry id → the entry itself. */
  byId: Map<string, LedgerEntry>;
  /** Original entry id → the entry that reversed it. */
  reversedBy: Map<string, LedgerEntry>;
}

export function buildReversalIndex(entries: readonly LedgerEntry[]): ReversalIndex {
  const byId = new Map<string, LedgerEntry>();
  const reversedBy = new Map<string, LedgerEntry>();
  for (const entry of entries) {
    byId.set(entry.id, entry);
    if (entry.reversalOf) reversedBy.set(entry.reversalOf, entry);
  }
  return { byId, reversedBy };
}
