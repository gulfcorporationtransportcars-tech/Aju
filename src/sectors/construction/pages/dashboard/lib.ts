/**
 * Presentation helpers of the division dashboard, the SKU catalog and the SKU file (pure functions).
 * Pricing, stock and money rules stay in the data layer — the helpers here only arrange what its selectors
 * and unit functions return, and say (as bilingual messages) what a form still needs before it can be saved.
 */
import {
  ArrowLeftRight,
  CircleCheck,
  Flag,
  HardHat,
  PackageCheck,
  PackageX,
  ShoppingCart,
  TriangleAlert,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/core/auth';
import { arabicDays, formatNumber } from '@/core/date';
import type { Msg } from '@/core/i18n';
import { uid } from '@/core/lib/ids';
import { formatAmount, roundBaisa, type DocumentTotals } from '@/core/money';
import type { Baisa, ISODate, Lang } from '@/core/types';
import type { BilingualValue, Tone } from '@/core/ui';
import {
  CAN,
  coversStock,
  documentTotals,
  errorMessage,
  isValidEan13,
  lineAmount,
  roundQty,
  toBaseQty,
  unitFactor,
  unitPriceFor,
  unitsOf,
  type BudgetAlert,
  type ConstructionData,
  type Customer,
  type DailySales,
  type DivisionPnl,
  type PendingLpo,
  type PriceTier,
  type Project,
  type Requisition,
  type RequisitionLine,
  type SalesInvoice,
  type Sku,
  type SkuCategory,
  type SkuInput,
  type SkuPatch,
  type SkuUnit,
  type StockAdjustmentReason,
  type StockMovement,
  type StockMovementType,
  type StockStatus,
  type StockValuation,
  type Unit,
  type VatSetting,
} from '@/sectors/construction/data';
import { OPENS } from './hooks';
import { m } from './messages';

/* -------------------------------- quantities ------------------------------- */

/** Quantity text: grouped, up to 4 decimals (the resolution stock is kept at), no trailing zeros. */
export const qtyText = (qty: number): string => formatNumber(qty, { maxDecimals: 4 });

/** A quantity for a CSV cell: no thousands separators, so a spreadsheet reads it as a number. */
export const csvQty = (qty: number): string => String(roundQty(qty));

/** An amount for a CSV cell: three decimals, no thousands separators. */
export const csvAmount = (value: Baisa): string => formatAmount(value, { grouping: false });

/**
 * An amount placed inside a sentence (`money(v)` from `useI18n()`), with its currency held to the figure by a
 * no-break space, so a narrow tile never wraps "ر.ع." or "OMR" onto a line of its own.
 */
export const inlineMoney = (text: string): string => text.replace(/ /g, '\u00A0');

/** A number of days in words that agree with the count: `30 days` / `30 يوماً`, `7 days` / `7 أيام`. */
export const daysText = (days: number, lang: Lang): string => (lang === 'ar' ? arabicDays(days) : days === 1 ? '1 day' : `${days} days`);

/** `13 Dec` — the short day label of a chart axis; `monthName` is `useI18n().month`. */
export const dayLabel = (date: ISODate, monthName: (key: string, style?: 'short' | 'long' | 'narrow') => string): string =>
  `${Number(date.slice(8, 10))} ${monthName(date.slice(0, 7), 'narrow')}`;

/* ---------------------------------- looks ---------------------------------- */

export interface StatusLook {
  tone: Tone;
  icon: LucideIcon;
}

export const STOCK_LOOK: Record<StockStatus, StatusLook> = {
  ok: { tone: 'good', icon: CircleCheck },
  low: { tone: 'warn', icon: TriangleAlert },
  out: { tone: 'bad', icon: PackageX },
};

export const MOVEMENT_LOOK: Record<StockMovementType, StatusLook> = {
  opening: { tone: 'neutral', icon: Flag },
  grn: { tone: 'good', icon: PackageCheck },
  sale: { tone: 'info', icon: ShoppingCart },
  requisition: { tone: 'accent', icon: HardHat },
  adjustment: { tone: 'warn', icon: ArrowLeftRight },
  return: { tone: 'neutral', icon: Undo2 },
};

/** Movement types in the order the filter lists them. */
export const MOVEMENT_TYPES: readonly StockMovementType[] = ['grn', 'sale', 'requisition', 'adjustment', 'return', 'opening'];

export const isMovementType = (value: string | null): value is StockMovementType =>
  value !== null && (MOVEMENT_TYPES as readonly string[]).includes(value);

/* ---------------------------------- units ---------------------------------- */

/** The alternative unit shown beside the base unit in lists: the first one the SKU lists (ton for bags and bars, trip for m³). */
export function mainAltUnit(sku: Pick<Sku, 'baseUnit' | 'units'>): SkuUnit | undefined {
  return sku.units.find((unit) => unit.unit !== sku.baseUnit && unit.factor > 0);
}

export interface UnitEquivalent {
  unit: Unit;
  /** Base units per one of this unit. */
  factor: number;
  /** The entered quantity expressed in this unit. */
  qty: number;
  /** Price of one of this unit, net of VAT. */
  retailPrice: Baisa;
  wholesalePrice: Baisa;
  barcode?: string;
}

export interface UnitConversion {
  /** The entered quantity in base units. */
  baseQty: number;
  rows: UnitEquivalent[];
  /** What the entered quantity sells for at each price tier, with the VAT in force. */
  value: Record<PriceTier, DocumentTotals>;
  /** Whether the stock on hand covers the entered quantity. */
  inStock: boolean;
  /** Base units missing when it does not. */
  shortBy: number;
}

/**
 * The unit conversions calculator of the SKU file: a quantity in any unit of the SKU expressed in every unit,
 * the price of each unit per tier and what the quantity sells for. `null` when the quantity or unit is not usable.
 */
export function convertUnits(sku: Sku, qty: number | null, unit: Unit, vat: VatSetting): UnitConversion | null {
  if (qty === null || !Number.isFinite(qty) || qty <= 0) return null;
  const baseQty = toBaseQty(sku, qty, unit);
  if (!Number.isFinite(baseQty) || baseQty <= 0) return null;
  const rows = unitsOf(sku).map(
    (option): UnitEquivalent => ({
      unit: option.unit,
      factor: option.factor,
      qty: roundQty(baseQty / option.factor),
      retailPrice: unitPriceFor(sku, option.unit, 'retail'),
      wholesalePrice: unitPriceFor(sku, option.unit, 'wholesale'),
      ...(option.barcode ? { barcode: option.barcode } : {}),
    }),
  );
  const valueAt = (tier: PriceTier): DocumentTotals =>
    documentTotals([{ amount: lineAmount(unitPriceFor(sku, unit, tier), roundQty(qty)), vatable: sku.vatable }], vat);
  const inStock = coversStock(sku.stockQty, baseQty);
  return {
    baseQty,
    rows,
    value: { retail: valueAt('retail'), wholesale: valueAt('wholesale') },
    inStock,
    shortBy: inStock ? 0 : roundQty(baseQty - sku.stockQty),
  };
}

/* ------------------------------ catalog filters ---------------------------- */

/** Everything a SKU can be found by: both names, its code, its barcode, its pack barcodes and its bin. */
export function skuSearchText(sku: Sku): string {
  return [sku.code, sku.barcode, sku.name_ar, sku.name_en, sku.bin, ...sku.units.map((unit) => unit.barcode ?? '')].join(' ');
}

export const isSkuCategory = (value: string | null, categories: readonly SkuCategory[]): value is SkuCategory =>
  value !== null && (categories as readonly string[]).includes(value);

/* --------------------------- stock value by category ----------------------- */

/** The share bar has eight colours: the largest seven categories keep their own, the rest fold into one neutral part. */
export const CATEGORY_SLOTS = 7;

export interface CategoryPart {
  category: SkuCategory;
  value: Baisa;
  skuCount: number;
  sharePct: number;
  /** Position among the parts drawn in their own colour, or `null` when it is folded into "Other categories". */
  slot: number | null;
}

/** Categories with stock value, largest first, each told whether it gets its own colour in the share bar. */
export function categoryParts(valuation: Pick<StockValuation, 'byCategory'>): CategoryPart[] {
  const withValue = valuation.byCategory.filter((row) => row.value > 0);
  const fold = withValue.length > CATEGORY_SLOTS + 1;
  return withValue.map((row, index) => ({ ...row, slot: fold && index >= CATEGORY_SLOTS ? null : index }));
}

/* ------------------------------- sales chart ------------------------------- */

export interface SalesPeriodTotals {
  counter: Baisa;
  wholesale: Baisa;
  total: Baisa;
  invoices: number;
}

export function salesPeriodTotals(days: readonly DailySales[]): SalesPeriodTotals {
  const totals: SalesPeriodTotals = { counter: 0, wholesale: 0, total: 0, invoices: 0 };
  for (const day of days) {
    totals.counter += day.counter;
    totals.wholesale += day.wholesale;
    totals.total += day.total;
    totals.invoices += day.counterCount + day.wholesaleCount;
  }
  return totals;
}

/* ------------------------------ pending orders ----------------------------- */

export interface LpoBacklog {
  /** Orders with goods still to dispatch. */
  toDeliver: number;
  toDeliverValue: Baisa;
  /** Orders fully dispatched whose deliveries are not invoiced yet. */
  toInvoice: number;
  toInvoiceValue: Baisa;
}

/** Customer LPOs by what they wait for (values include VAT). */
export function lpoBacklog(rows: readonly PendingLpo[]): LpoBacklog {
  const backlog: LpoBacklog = { toDeliver: 0, toDeliverValue: 0, toInvoice: 0, toInvoiceValue: 0 };
  for (const row of rows) {
    if (row.stage === 'awaiting_delivery') backlog.toDeliver += 1;
    else backlog.toInvoice += 1;
    backlog.toDeliverValue += row.toDeliverValue;
    backlog.toInvoiceValue += row.toInvoiceValue;
  }
  return backlog;
}

/* ------------------------------- budget alerts ----------------------------- */

/** Key of an alert row: one per project and BOQ item (or the project as a whole). */
export const alertKey = (alert: BudgetAlert): string => `${alert.project.id}:${alert.item?.id ?? 'project'}`;

/** How far the cost runs ahead of progress, in percentage points. */
export const aheadPoints = (alert: Pick<BudgetAlert, 'usedPct' | 'progressPct'>): number => alert.usedPct - alert.progressPct;

/* --------------------------------- handover -------------------------------- */

export interface HandoverLook {
  tone: Tone;
  text: Msg;
  /** Days in the text (absolute). */
  days: number;
}

/** "Handover in 95 days" / "Handover today" / "Handover overdue by 12 days", with the tone that goes with it. */
export function handoverLook(daysToHandover: number): HandoverLook {
  if (daysToHandover < 0) return { tone: 'bad', text: m.handoverOverdue, days: -daysToHandover };
  if (daysToHandover === 0) return { tone: 'warn', text: m.handoverToday, days: 0 };
  return { tone: daysToHandover <= 30 ? 'warn' : 'neutral', text: m.handoverIn, days: daysToHandover };
}

/** Tone of a project's cost bar: red once the project is over budget, amber while an alert is open, quiet otherwise. */
export function costTone(summary: { actual: { total: Baisa }; budget: { total: Baisa }; alertCount: number }): Tone {
  if (summary.actual.total > summary.budget.total) return 'bad';
  return summary.alertCount > 0 ? 'warn' : 'neutral';
}

/* ----------------------------------- P&L ----------------------------------- */

export interface PnlLine {
  code: string;
  label: Msg;
  amount: Baisa;
}

export interface PnlBreakdown {
  revenue: PnlLine[];
  directCosts: PnlLine[];
  /** Nothing was posted in the period. */
  empty: boolean;
}

/** The division's ledger categories of the period as P&L lines (categories with a zero total are left out). */
export function pnlBreakdown(pnl: Pick<DivisionPnl, 'categories'>): PnlBreakdown {
  const line = (category: DivisionPnl['categories'][number]): PnlLine => ({
    code: category.code,
    label: { en: category.en, ar: category.ar },
    amount: category.amount,
  });
  const revenue = pnl.categories.filter((category) => category.kind === 'revenue' && category.amount !== 0).map(line);
  const directCosts = pnl.categories.filter((category) => category.kind === 'direct_cost' && category.amount !== 0).map(line);
  return { revenue, directCosts, empty: pnl.categories.every((category) => category.amount === 0) };
}

/* ----------------------------- movement documents -------------------------- */

export interface DocumentLink {
  /** Workspace-relative address of the source document. */
  to: string;
  /** Roles the target screen lets in. */
  roles: readonly Role[];
}

/** Where the document behind a stock movement opens, and who may open it; `null` when it has no page of its own. */
export function movementLink(movement: Pick<StockMovement, 'refType' | 'refId'>): DocumentLink | null {
  if (!movement.refId) return null;
  switch (movement.refType) {
    case 'grn':
      return { to: `grn?grn=${movement.refId}`, roles: OPENS.grn };
    case 'challan':
      return { to: `sales/challans/${movement.refId}`, roles: OPENS.challan };
    case 'counter_sale':
    case 'void':
      return { to: `sales/invoices/${movement.refId}`, roles: OPENS.invoice };
    case 'requisition':
      return { to: `requisitions?mr=${movement.refId}`, roles: OPENS.requisitions };
    default:
      return null;
  }
}

/** Query string of the purchase-order form pre-filled with one SKU (the procurement module's `?new=1&supplier=…&items=…`). */
export function purchaseOrderQuery(skuId: string, qty: number, supplierId?: string): string {
  const params = new URLSearchParams({ new: '1' });
  if (supplierId) params.set('supplier', supplierId);
  params.set('items', qty > 0 ? `${skuId}:${roundQty(qty)}` : skuId);
  return params.toString();
}

/* ------------------------------ recent activity ---------------------------- */

export interface SkuSaleRow {
  invoice: SalesInvoice;
  customer?: Customer;
  /** Quantity of the SKU on the invoice, in base units. */
  baseQty: number;
  /** Net amount of the SKU's lines. */
  amount: Baisa;
}

/** The latest tax invoices carrying a SKU (counter and wholesale), newest first. Void invoices are left out. */
export function recentSkuSales(data: Pick<ConstructionData, 'invoices' | 'customers'>, skuId: string, limit = 6): SkuSaleRow[] {
  const rows: SkuSaleRow[] = [];
  for (const invoice of data.invoices) {
    if (invoice.status === 'void') continue;
    let baseQty = 0;
    let amount = 0;
    for (const line of invoice.lines) {
      if (line.skuId !== skuId) continue;
      baseQty += line.baseQty;
      amount += line.amount;
    }
    if (baseQty <= 0) continue;
    const customer = data.customers.find((candidate) => candidate.id === invoice.customerId);
    rows.push({ invoice, ...(customer ? { customer } : {}), baseQty: roundQty(baseQty), amount });
  }
  // Documents issued in the same instant keep their numbering order.
  return rows.sort((a, b) => b.invoice.issuedAt.localeCompare(a.invoice.issuedAt) || b.invoice.number.localeCompare(a.invoice.number)).slice(0, limit);
}

export interface SkuRequisitionRow {
  requisition: Requisition;
  project?: Project;
  line: RequisitionLine;
}

/** The latest site requisitions asking for a SKU, newest first. */
export function recentSkuRequisitions(data: Pick<ConstructionData, 'requisitions' | 'projects'>, skuId: string, limit = 6): SkuRequisitionRow[] {
  const rows: SkuRequisitionRow[] = [];
  for (const requisition of data.requisitions) {
    const line = requisition.lines.find((candidate) => candidate.skuId === skuId);
    if (!line) continue;
    const project = data.projects.find((candidate) => candidate.id === requisition.projectId);
    rows.push({ requisition, ...(project ? { project } : {}), line });
  }
  return rows
    .sort((a, b) => b.requisition.requestedAt.localeCompare(a.requisition.requestedAt) || b.requisition.number.localeCompare(a.requisition.number))
    .slice(0, limit);
}

/* --------------------------------- SKU form -------------------------------- */

export interface UnitRow {
  key: string;
  unit: Unit | '';
  factor: number | null;
  barcode: string;
}

export interface SkuFormState {
  name: BilingualValue;
  code: string;
  barcode: string;
  category: SkuCategory;
  baseUnit: Unit;
  units: UnitRow[];
  retailPrice: Baisa | null;
  wholesalePrice: Baisa | null;
  minStock: number | null;
  reorderQty: number | null;
  bin: string;
  vatable: boolean;
  active: boolean;
  /** New SKUs only: stock already on the shelf and what it cost. */
  openingQty: number | null;
  cost: Baisa | null;
}

export const newUnitRow = (): UnitRow => ({ key: uid('unit'), unit: '', factor: null, barcode: '' });

export function emptySkuForm(category: SkuCategory = 'cement'): SkuFormState {
  return {
    name: { ar: '', en: '' },
    code: '',
    barcode: '',
    category,
    baseUnit: 'pcs',
    units: [],
    retailPrice: null,
    wholesalePrice: null,
    minStock: 0,
    reorderQty: 0,
    bin: '',
    vatable: true,
    active: true,
    openingQty: null,
    cost: null,
  };
}

export function skuFormOf(sku: Sku): SkuFormState {
  return {
    name: { ar: sku.name_ar, en: sku.name_en },
    code: sku.code,
    barcode: sku.barcode,
    category: sku.category,
    baseUnit: sku.baseUnit,
    units: sku.units.map((unit) => ({ key: uid('unit'), unit: unit.unit, factor: unit.factor, barcode: unit.barcode ?? '' })),
    retailPrice: sku.retailPrice,
    wholesalePrice: sku.wholesalePrice,
    minStock: sku.minStock,
    reorderQty: sku.reorderQty,
    bin: sku.bin,
    vatable: sku.vatable,
    active: sku.active,
    openingQty: null,
    cost: null,
  };
}

export type SkuField = 'name' | 'code' | 'barcode' | 'retailPrice' | 'wholesalePrice' | 'minStock' | 'reorderQty' | 'openingQty' | 'cost';
export type UnitRowField = 'unit' | 'factor' | 'barcode';

export interface SkuFormCheck {
  fields: Partial<Record<SkuField, Msg>>;
  rows: Record<string, Partial<Record<UnitRowField, Msg>>>;
  /** Advice that does not block saving. */
  warnings: Msg[];
  valid: boolean;
}

const clean = (text: string): string => text.trim();

/**
 * What the SKU form still needs — the same rules `addSku` / `updateSku` enforce (both names, a unique code and
 * barcode, valid alternative units), checked as the user types so the refusal never comes as a surprise.
 */
export function checkSkuForm(form: SkuFormState, skus: readonly Sku[], editing?: Sku): SkuFormCheck {
  const fields: SkuFormCheck['fields'] = {};
  const rows: SkuFormCheck['rows'] = {};
  const warnings: Msg[] = [];
  const others = skus.filter((sku) => sku.id !== editing?.id);

  if (!clean(form.name.ar) || !clean(form.name.en)) fields.name = m.errBothLanguages;

  const code = clean(form.code).toUpperCase();
  if (!code) fields.code = m.errCodeRequired;
  else if (others.some((sku) => sku.code.toUpperCase() === code)) fields.code = errorMessage('duplicate_code');

  const taken = new Set<string>();
  for (const sku of others) {
    taken.add(sku.barcode);
    for (const unit of sku.units) if (unit.barcode) taken.add(unit.barcode);
  }
  const barcode = clean(form.barcode);
  const packBarcodes = form.units.map((row) => clean(row.barcode)).filter(Boolean);
  if (!barcode) {
    // A blank barcode is generated for a new SKU; an existing SKU must keep one.
    if (editing) fields.barcode = m.errBarcodeRequired;
  } else if (taken.has(barcode) || packBarcodes.includes(barcode)) {
    fields.barcode = errorMessage('duplicate_barcode');
  } else if (/^\d{13}$/.test(barcode) && !isValidEan13(barcode)) {
    warnings.push(m.eanCheck);
  }

  if (form.retailPrice === null || form.retailPrice <= 0) fields.retailPrice = m.errPrice;
  if (form.wholesalePrice === null || form.wholesalePrice <= 0) fields.wholesalePrice = m.errPrice;
  if (form.minStock === null || form.minStock < 0) fields.minStock = m.errQty;
  if (form.reorderQty === null || form.reorderQty < 0) fields.reorderQty = m.errQty;

  if (!editing) {
    if (form.openingQty !== null && form.openingQty < 0) fields.openingQty = m.errQty;
    if ((form.openingQty ?? 0) > 0 && (form.cost === null || form.cost <= 0)) fields.cost = m.errCostForOpening;
  }

  const seen = new Set<Unit>([form.baseUnit]);
  for (const row of form.units) {
    const issues: Partial<Record<UnitRowField, Msg>> = {};
    if (row.unit === '') issues.unit = m.errUnitRequired;
    else if (seen.has(row.unit)) issues.unit = m.errUnitDuplicate;
    else seen.add(row.unit);
    if (row.factor === null || !(row.factor > 0)) issues.factor = m.errFactor;
    const pack = clean(row.barcode);
    if (pack && (taken.has(pack) || pack === barcode || packBarcodes.filter((other) => other === pack).length > 1)) {
      issues.barcode = errorMessage('duplicate_barcode');
    }
    if (Object.keys(issues).length > 0) rows[row.key] = issues;
  }

  if (form.retailPrice !== null && form.wholesalePrice !== null && form.wholesalePrice > form.retailPrice) warnings.push(m.wholesaleAboveRetail);

  return { fields, rows, warnings, valid: Object.keys(fields).length === 0 && Object.keys(rows).length === 0 };
}

const unitsOfForm = (form: SkuFormState): SkuUnit[] =>
  form.units.flatMap((row) => {
    if (row.unit === '' || row.factor === null) return [];
    const barcode = clean(row.barcode);
    return [{ unit: row.unit, factor: row.factor, ...(barcode ? { barcode } : {}) }];
  });

/** The `addSku` input of a checked form. */
export function skuInputOf(form: SkuFormState): SkuInput {
  const barcode = clean(form.barcode);
  const openingQty = form.openingQty ?? 0;
  return {
    name_ar: clean(form.name.ar),
    name_en: clean(form.name.en),
    code: clean(form.code).toUpperCase(),
    ...(barcode ? { barcode } : {}),
    category: form.category,
    baseUnit: form.baseUnit,
    units: unitsOfForm(form),
    retailPrice: form.retailPrice ?? 0,
    wholesalePrice: form.wholesalePrice ?? 0,
    ...(form.cost !== null ? { cost: form.cost } : {}),
    ...(openingQty > 0 ? { openingQty } : {}),
    minStock: form.minStock ?? 0,
    reorderQty: form.reorderQty ?? 0,
    bin: clean(form.bin),
    vatable: form.vatable,
  };
}

/** The `updateSku` patch of a checked form (the base unit, cost and stock are not editable). */
export function skuPatchOf(form: SkuFormState): SkuPatch {
  return {
    name_ar: clean(form.name.ar),
    name_en: clean(form.name.en),
    code: clean(form.code).toUpperCase(),
    barcode: clean(form.barcode),
    category: form.category,
    units: unitsOfForm(form),
    retailPrice: form.retailPrice ?? 0,
    wholesalePrice: form.wholesalePrice ?? 0,
    minStock: form.minStock ?? 0,
    reorderQty: form.reorderQty ?? 0,
    bin: clean(form.bin),
    vatable: form.vatable,
    active: form.active,
  };
}

/** A form unit row as a SKU unit table, so the data layer's unit helpers can price it while it is being typed. */
export function draftUnitTable(form: Pick<SkuFormState, 'baseUnit' | 'units' | 'retailPrice' | 'wholesalePrice'>): Pick<
  Sku,
  'baseUnit' | 'units' | 'retailPrice' | 'wholesalePrice'
> {
  return {
    baseUnit: form.baseUnit,
    units: form.units.flatMap((row) => (row.unit !== '' && row.factor !== null && row.factor > 0 ? [{ unit: row.unit, factor: row.factor }] : [])),
    retailPrice: form.retailPrice ?? 0,
    wholesalePrice: form.wholesalePrice ?? 0,
  };
}

/* ------------------------------ stock adjustment --------------------------- */

/** What the quantity field of the adjustment form means for each reason. */
export type AdjustmentKind = 'count' | 'write_off' | 'found' | 'either';

export const ADJUSTMENT_KIND: Record<StockAdjustmentReason, AdjustmentKind> = {
  count_correction: 'count',
  damaged: 'write_off',
  lost: 'write_off',
  expired: 'write_off',
  found: 'found',
  other: 'either',
};

/** Reasons in the order the form lists them. */
export const ADJUSTMENT_REASONS: readonly StockAdjustmentReason[] = ['count_correction', 'damaged', 'lost', 'expired', 'found', 'other'];

export interface AdjustmentDraft {
  reason: StockAdjustmentReason;
  /** Counted quantity for a count correction, otherwise the quantity to add or remove — in `unit`. */
  qty: number | null;
  unit: Unit;
  /** Only read for the reason `other`. */
  direction: 'add' | 'remove';
  note: string;
}

export interface AdjustmentPreview {
  /** Signed base units the adjustment would post, or `null` while the form is incomplete. */
  delta: number | null;
  /** Stock on hand after it. */
  after: number | null;
  /** Signed change of the stock value at average cost (what `adjustStock` records on the movement). */
  value: Baisa;
  /** Why it cannot be posted as entered (shown under the quantity). */
  qtyIssue?: Msg;
  /** The note is required and missing. */
  noteIssue?: Msg;
  ready: boolean;
}

/**
 * What `adjustStock` would do with the form as entered: the signed quantity in base units, the stock after it
 * and the value at average cost — and the refusals it would answer with (`insufficient_stock`, nothing to adjust,
 * a missing note for "other").
 */
export function previewAdjustment(sku: Sku, draft: AdjustmentDraft): AdjustmentPreview {
  const kind = ADJUSTMENT_KIND[draft.reason];
  const noteIssue = draft.reason === 'other' && !clean(draft.note) ? m.errNoteRequired : undefined;
  const incomplete: AdjustmentPreview = { delta: null, after: null, value: 0, ...(noteIssue ? { noteIssue } : {}), ready: false };
  if (draft.qty === null || !Number.isFinite(draft.qty) || unitFactor(sku, draft.unit) === undefined) return incomplete;

  const entered = toBaseQty(sku, draft.qty, draft.unit);
  let delta: number;
  let qtyIssue: Msg | undefined;
  if (kind === 'count') {
    if (draft.qty < 0) return { ...incomplete, qtyIssue: m.errQty };
    delta = roundQty(entered - sku.stockQty);
    if (delta === 0) qtyIssue = m.errNoDifference;
  } else {
    if (draft.qty <= 0) return { ...incomplete, qtyIssue: m.errQtyAboveZero };
    const removes = kind === 'write_off' || (kind === 'either' && draft.direction === 'remove');
    delta = removes ? -entered : entered;
  }
  const after = roundQty(sku.stockQty + delta);
  if (after < 0) qtyIssue = errorMessage(`insufficient_stock:${sku.code}`);
  return {
    delta,
    after,
    value: roundBaisa(delta * sku.avgCost),
    ...(qtyIssue ? { qtyIssue } : {}),
    ...(noteIssue ? { noteIssue } : {}),
    ready: !qtyIssue && !noteIssue,
  };
}

/* ---------------------------------- access --------------------------------- */

/** Which half of the division a role works in — decides what the dashboard leads with. */
export type Audience = 'manager' | 'trading' | 'contracting';

export function audienceOf(role: Role | null): Audience {
  if (role === 'site_engineer' || role === 'quantity_surveyor') return 'contracting';
  if (role === 'sales_officer' || role === 'storekeeper' || role === 'procurement_officer') return 'trading';
  return 'manager';
}

/** Roles that raise purchase orders — who the low-stock "Raise PO" shortcut is for. */
export const PO_RAISERS: readonly Role[] = CAN.purchase;
