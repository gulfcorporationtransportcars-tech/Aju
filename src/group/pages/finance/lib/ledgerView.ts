/**
 * Reading the group ledger for the explorer: filters, totals, and the wording
 * of document types, sources and analysis dimensions.
 */
import { getBranch } from '@/core/company';
import { listLedgerCategories, type LedgerEntry, type LedgerKind } from '@/core/ledger';
import { SECTOR_IDS } from '@/core/sectors';
import type { Baisa, ISODate, Lang, Msg, SectorId } from '@/core/types';
import { matchesSearch } from '@/core/ui';
import { categoryLabel, LEDGER_KINDS } from './pnl';

export type LedgerSource = LedgerEntry['source'];
export const LEDGER_SOURCES: readonly LedgerSource[] = ['baseline', 'seed', 'live'];

export interface LedgerFilters {
  sector: SectorId | '';
  kind: LedgerKind | '';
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
export const isLedgerKind = (value: string | null | undefined): value is LedgerKind => LEDGER_KINDS.some((kind) => kind === value);
export const isLedgerSource = (value: string | null | undefined): value is LedgerSource => LEDGER_SOURCES.some((source) => source === value);

/** Text the reference search looks in. */
export function ledgerSearchText(entry: LedgerEntry): string {
  return [entry.ref, entry.dimension, entry.memo_en, entry.memo_ar, entry.category].filter(Boolean).join(' ');
}

export function applyLedgerFilters(entries: readonly LedgerEntry[], filters: LedgerFilters): LedgerEntry[] {
  const query = filters.ref.trim();
  return entries.filter(
    (entry) =>
      (!filters.sector || entry.sector === filters.sector) &&
      (!filters.kind || entry.kind === filters.kind) &&
      (!filters.category || entry.category === filters.category) &&
      (!filters.source || entry.source === filters.source) &&
      (!filters.from || entry.date >= filters.from) &&
      (!filters.to || entry.date <= filters.to) &&
      (!query || matchesSearch(ledgerSearchText(entry), query)),
  );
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
  scope: { sector: SectorId | ''; kind: LedgerKind | '' },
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
  return Array.from(found, ([code, info]) => ({ code, kind: info.kind, label: categoryLabel(code, lang, info.sectors) }))
    .filter((option) => !scope.kind || option.kind === scope.kind)
    .sort((a, b) => order[a.kind] - order[b.kind] || collator.compare(a.label, b.label));
}

/* ------------------------------ document types ---------------------------- */

const REF_TYPE_LABELS: Record<string, Msg> = {
  monthly_summary: { en: 'Monthly summary', ar: 'ملخص شهري' },
  daily_sales_summary: { en: 'Daily sales summary', ar: 'ملخص المبيعات اليومي' },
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
  /** The value to show: a branch name in the current language, otherwise the code as posted. */
  text: string;
  /** True when `text` is a code, plate or number that reads left to right. */
  code: boolean;
}

/** What a posting's analysis dimension refers to. */
export function dimensionInfo(entry: Pick<LedgerEntry, 'dimension' | 'sector' | 'refType'>, lang: Lang): DimensionInfo | null {
  const value = entry.dimension;
  if (!value) return null;
  const branch = getBranch(value);
  if (branch) return { kind: 'branch', text: lang === 'ar' ? branch.name_ar : branch.name_en, code: false };
  if (/^PRJ[-/]/i.test(value) || entry.sector === 'construction') return { kind: 'project', text: value, code: true };
  if (entry.sector === 'logistics') {
    if (entry.refType === 'freight_invoice' || /^CL-/i.test(value)) return { kind: 'client', text: value, code: true };
    return { kind: 'truck', text: value, code: true };
  }
  return { kind: 'other', text: value, code: true };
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
