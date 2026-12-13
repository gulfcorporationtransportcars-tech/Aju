/**
 * Business rules — building materials trading & warehouse (S42).
 * Each rule is a function of a `Tx`; `store.ts` exposes them as live actions.
 */
import { formatAmount, formatOMR, roundBaisa } from '@/core/money';
import { err, ok, type ISODate, type Result } from '@/core/types';
import { creditExposure, dueDateFrom, invoiceLinesFor, quotationStatus } from '../calc';
import { LEDGER } from '../ledger';
import { CAN } from '../permissions';
import { WALK_IN_CUSTOMER_ID } from '../state';
import type { Tx } from '../tx';
import type {
  ChallanLine,
  ChallanLineInput,
  CounterSaleInput,
  CreditApproval,
  CreditOverride,
  Customer,
  CustomerInput,
  DeliveryChallan,
  DiscountApproval,
  DispatchInput,
  InsufficientStockError,
  InvoiceLine,
  Payment,
  PaymentInput,
  PaymentMethod,
  Quotation,
  QuotationInput,
  ReasonInput,
  SalesInvoice,
  SalesLine,
  SalesOrder,
  SalesOrderInput,
  SalesOrderLine,
  SalesOrderStatus,
  Sku,
  SkuInput,
  SkuPatch,
  SkuUnit,
  StockAdjustmentReason,
  StockMovement,
  Unit,
} from '../types';
import { generateBarcode, isWholeUnit, roundQty } from '../units';
import {
  addNeed,
  applyPayment,
  approveDiscount,
  buildPayment,
  buildSalesLines,
  clean,
  discountText,
  isDate,
  isMoney,
  isQty,
  moveStock,
  freeTextFields,
  patchFreeText,
  reasonFields,
  reasonIn,
  stockShortfall,
  totalsOf,
  type LineError,
  type PaymentError,
} from './shared';


const UNITS: readonly Unit[] = [
  'bag', 'ton', 'pallet', 'bar', 'pcs', 'm3', 'trip', 'sheet', 'roll', 'length', 'kg', 'carton',
  'box', 'bundle', 'drum', 'gallon', 'litre', 'm2', 'm', 'set', 'nr', 'ls', 'day',
];
const CATEGORIES = ['cement', 'steel', 'blocks', 'timber', 'aggregates', 'plumbing', 'electrical', 'paints', 'hardware'];
const ADJUSTMENT_REASONS: readonly StockAdjustmentReason[] = [
  'count_correction', 'damaged', 'lost', 'found', 'expired', 'other',
];

/* -------------------------------------------------------------------------- */
/*  Catalog                                                                   */
/* -------------------------------------------------------------------------- */

type SkuError = 'forbidden' | 'not_found' | 'invalid_input' | 'invalid_amount' | 'invalid_unit' | 'duplicate_code' | 'duplicate_barcode';

function normaliseUnits(baseUnit: Unit, units: readonly SkuUnit[] | undefined): SkuUnit[] | null {
  const seen = new Set<Unit>([baseUnit]);
  const out: SkuUnit[] = [];
  for (const u of units ?? []) {
    if (!UNITS.includes(u.unit) || seen.has(u.unit) || !isQty(u.factor)) return null;
    seen.add(u.unit);
    const barcode = clean(u.barcode);
    out.push({ unit: u.unit, factor: u.factor, ...(barcode ? { barcode } : {}) });
  }
  return out;
}

function barcodeClash(tx: Tx, codes: readonly string[], exceptSkuId?: string): boolean {
  const wanted = codes.filter(Boolean);
  if (new Set(wanted).size !== wanted.length) return true;
  for (const sku of tx.data.skus) {
    if (sku.id === exceptSkuId) continue;
    if (wanted.includes(sku.barcode) || sku.units.some((u) => u.barcode && wanted.includes(u.barcode))) return true;
  }
  return false;
}

export function addSku(tx: Tx, input: SkuInput): Result<Sku, Exclude<SkuError, 'not_found'>> {
  if (!tx.can(CAN.manageCatalog)) return err('forbidden');
  const code = clean(input.code).toUpperCase();
  const name_ar = clean(input.name_ar);
  const name_en = clean(input.name_en);
  if (!code || !name_ar || !name_en || !CATEGORIES.includes(input.category) || !UNITS.includes(input.baseUnit)) {
    return err('invalid_input');
  }
  const cost = input.cost ?? 0;
  if (!isMoney(input.retailPrice) || !isMoney(input.wholesalePrice) || !isMoney(cost)) return err('invalid_amount');
  const openingQty = input.openingQty ?? 0;
  const validQty = (n: number) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (!validQty(input.minStock) || !validQty(input.reorderQty) || !validQty(openingQty)) return err('invalid_input');
  const units = normaliseUnits(input.baseUnit, input.units);
  if (!units) return err('invalid_unit');
  if (tx.data.skus.some((s) => s.code.toUpperCase() === code)) return err('duplicate_code');
  const barcode = clean(input.barcode) || generateBarcode(tx.data.skus);
  if (barcodeClash(tx, [barcode, ...units.map((u) => u.barcode ?? '')])) return err('duplicate_barcode');

  const sku: Sku = {
    id: tx.id('sku'),
    code,
    barcode,
    name_ar,
    name_en,
    category: input.category,
    baseUnit: input.baseUnit,
    units,
    avgCost: cost,
    retailPrice: input.retailPrice,
    wholesalePrice: input.wholesalePrice,
    stockQty: 0,
    minStock: input.minStock,
    reorderQty: input.reorderQty,
    bin: clean(input.bin),
    vatable: input.vatable ?? true,
    active: true,
    createdAt: tx.now,
    updatedAt: tx.now,
  };
  tx.add('skus', sku);
  let created = sku;
  if (openingQty > 0) {
    created = moveStock(tx, sku.id, { qty: roundQty(openingQty), type: 'opening', unitCost: cost, ref: code, refType: 'opening' }).after;
  }
  tx.log('create', 'sku', code, { en: `Added SKU ${code} — ${name_en}`, ar: `إضافة الصنف ${code} — ${name_ar}` }, {
    retailPrice: sku.retailPrice,
    wholesalePrice: sku.wholesalePrice,
    openingQty,
  });
  return ok(created);
}

export function updateSku(tx: Tx, skuId: string, patch: SkuPatch): Result<Sku, SkuError> {
  if (!tx.can(CAN.manageCatalog)) return err('forbidden');
  const current = tx.find('skus', skuId);
  if (!current) return err('not_found');
  const next: Sku = { ...current };
  if (patch.name_ar !== undefined) next.name_ar = clean(patch.name_ar);
  if (patch.name_en !== undefined) next.name_en = clean(patch.name_en);
  if (patch.code !== undefined) next.code = clean(patch.code).toUpperCase();
  if (patch.barcode !== undefined) next.barcode = clean(patch.barcode);
  if (patch.category !== undefined) next.category = patch.category;
  if (patch.bin !== undefined) next.bin = clean(patch.bin);
  if (patch.vatable !== undefined) next.vatable = !!patch.vatable;
  if (patch.active !== undefined) next.active = !!patch.active;
  if (patch.retailPrice !== undefined) next.retailPrice = patch.retailPrice;
  if (patch.wholesalePrice !== undefined) next.wholesalePrice = patch.wholesalePrice;
  if (patch.minStock !== undefined) next.minStock = patch.minStock;
  if (patch.reorderQty !== undefined) next.reorderQty = patch.reorderQty;

  if (!next.code || !next.name_ar || !next.name_en || !next.barcode || !CATEGORIES.includes(next.category)) {
    return err('invalid_input');
  }
  if (!isMoney(next.retailPrice) || !isMoney(next.wholesalePrice)) return err('invalid_amount');
  const validQty = (n: number) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (!validQty(next.minStock) || !validQty(next.reorderQty)) return err('invalid_input');
  if (patch.units !== undefined) {
    const units = normaliseUnits(current.baseUnit, patch.units);
    if (!units) return err('invalid_unit');
    next.units = units;
  }
  if (tx.data.skus.some((s) => s.id !== skuId && s.code.toUpperCase() === next.code)) return err('duplicate_code');
  if (barcodeClash(tx, [next.barcode, ...next.units.map((u) => u.barcode ?? '')], skuId)) return err('duplicate_barcode');

  next.updatedAt = tx.now;
  tx.put('skus', next);
  const priceChanged = next.retailPrice !== current.retailPrice || next.wholesalePrice !== current.wholesalePrice;
  tx.log(
    'update',
    'sku',
    next.code,
    priceChanged
      ? {
          en: `Repriced SKU ${next.code}: retail from ${formatAmount(current.retailPrice)} to ${formatAmount(next.retailPrice)}, wholesale from ${formatAmount(current.wholesalePrice)} to ${formatAmount(next.wholesalePrice)}`,
          ar: `تعديل أسعار الصنف ${next.code}: التجزئة من ${formatAmount(current.retailPrice)} إلى ${formatAmount(next.retailPrice)}، والجملة من ${formatAmount(current.wholesalePrice)} إلى ${formatAmount(next.wholesalePrice)}`,
        }
      : { en: `Updated SKU ${next.code} — ${next.name_en}`, ar: `تحديث بيانات الصنف ${next.code} — ${next.name_ar}` },
    { retailPrice: next.retailPrice, wholesalePrice: next.wholesalePrice, minStock: next.minStock, active: next.active },
  );
  return ok(next);
}

export function adjustStock(
  tx: Tx,
  skuId: string,
  qtyDelta: number,
  reason: StockAdjustmentReason,
  note?: string,
): Result<StockMovement, 'forbidden' | 'not_found' | 'invalid_input' | 'reason_required' | InsufficientStockError> {
  if (!tx.can(CAN.adjustStock)) return err('forbidden');
  const sku = tx.find('skus', skuId);
  if (!sku) return err('not_found');
  if (!ADJUSTMENT_REASONS.includes(reason)) return err('reason_required');
  if (typeof qtyDelta !== 'number' || !Number.isFinite(qtyDelta) || roundQty(qtyDelta) === 0) return err('invalid_input');
  if (reason === 'other' && !clean(note)) return err('reason_required');
  const delta = roundQty(qtyDelta);
  if (sku.stockQty + delta < -1e-6) return err(`insufficient_stock:${sku.code}`);

  const number = tx.number('ADJ');
  const { movement, after } = moveStock(tx, skuId, {
    qty: delta,
    type: 'adjustment',
    ref: number,
    refType: 'adjustment',
    reason,
    ...(clean(note) ? { note: clean(note) } : {}),
  });
  // A write-off is a cost; stock found is a negative cost.
  tx.post({
    category: LEDGER.STOCK_ADJUSTMENT,
    amount: -movement.value,
    ref: number,
    refType: 'stock_adjustment',
    memo_en: `Stock adjustment ${sku.code} (${reason.replace(/_/g, ' ')})`,
    memo_ar: `تسوية مخزون ${sku.code}`,
  });
  tx.log(
    'stock',
    'stock_adjustment',
    number,
    {
      en: `Adjusted stock of ${sku.code} by ${delta > 0 ? '+' : ''}${delta} ${sku.baseUnit} (${reason.replace(/_/g, ' ')}); on hand ${after.stockQty}`,
      ar: `تسوية مخزون الصنف ${sku.code} بمقدار ${delta > 0 ? '+' : ''}${delta}؛ الرصيد ${after.stockQty}`,
    },
    { sku: sku.code, qty: delta, value: movement.value, reason },
  );
  return ok(movement);
}

/* -------------------------------------------------------------------------- */
/*  Customers                                                                 */
/* -------------------------------------------------------------------------- */

type CustomerError = 'forbidden' | 'not_found' | 'invalid_input' | 'invalid_amount' | 'credit_terms_manager_only' | 'walk_in_customer';

export function addCustomer(
  tx: Tx,
  input: CustomerInput,
): Result<Customer, Exclude<CustomerError, 'not_found' | 'walk_in_customer'>> {
  if (!tx.can(CAN.manageCustomers)) return err('forbidden');
  const name_ar = clean(input.name_ar);
  const name_en = clean(input.name_en);
  if (!name_ar || !name_en || !clean(input.phone)) return err('invalid_input');
  if (input.type !== 'cash' && input.type !== 'credit') return err('invalid_input');
  if (input.priceTier !== 'retail' && input.priceTier !== 'wholesale') return err('invalid_input');
  const credit = input.type === 'credit';
  const creditLimit = credit ? (input.creditLimit ?? 0) : 0;
  const paymentTermsDays = credit ? (input.paymentTermsDays ?? 30) : 0;
  if (!isMoney(creditLimit)) return err('invalid_amount');
  if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365) return err('invalid_input');
  if (credit && !tx.isManager) return err('credit_terms_manager_only');

  const customer: Customer = {
    id: tx.id('cust'),
    name_ar,
    name_en,
    address_ar: clean(input.address_ar),
    address_en: clean(input.address_en),
    type: input.type,
    priceTier: input.priceTier,
    ...(clean(input.cr) ? { cr: clean(input.cr) } : {}),
    ...(clean(input.vatin) ? { vatin: clean(input.vatin) } : {}),
    phone: clean(input.phone),
    ...freeTextFields('contactName', input.contactName, input.contactName_ar, input.contactName_en),
    creditLimit,
    paymentTermsDays,
    active: true,
    createdAt: tx.now,
  };
  tx.add('customers', customer);
  tx.log(
    'create',
    'customer',
    name_en,
    credit
      ? {
          en: `Added credit customer ${name_en} (limit ${formatOMR(creditLimit, 'en')}, ${paymentTermsDays} days)`,
          ar: `إضافة عميل آجل ${name_ar} (الحد الائتماني ${formatOMR(creditLimit, 'ar')}، ${paymentTermsDays} يوماً)`,
        }
      : { en: `Added cash customer ${name_en}`, ar: `إضافة عميل نقدي ${name_ar}` },
    { type: input.type, creditLimit },
  );
  return ok(customer);
}

export type CustomerPatch = Partial<CustomerInput> & { active?: boolean };

export function updateCustomer(tx: Tx, customerId: string, patch: CustomerPatch): Result<Customer, CustomerError> {
  if (!tx.can(CAN.manageCustomers)) return err('forbidden');
  const current = tx.find('customers', customerId);
  if (!current) return err('not_found');
  if (current.walkIn) return err('walk_in_customer');

  const type = patch.type ?? current.type;
  if (type !== 'cash' && type !== 'credit') return err('invalid_input');
  const creditLimit = type === 'credit' ? (patch.creditLimit ?? current.creditLimit) : 0;
  const paymentTermsDays = type === 'credit' ? (patch.paymentTermsDays ?? (current.paymentTermsDays || 30)) : 0;
  if (!isMoney(creditLimit)) return err('invalid_amount');
  if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365) return err('invalid_input');
  const termsChanged =
    type !== current.type || creditLimit !== current.creditLimit || paymentTermsDays !== current.paymentTermsDays;
  if (termsChanged && !tx.isManager) return err('credit_terms_manager_only');

  const text = <K extends 'name_ar' | 'name_en' | 'address_ar' | 'address_en' | 'phone'>(key: K) =>
    patch[key] !== undefined ? clean(patch[key]) : current[key];
  const next: Customer = {
    ...current,
    name_ar: text('name_ar'),
    name_en: text('name_en'),
    address_ar: text('address_ar'),
    address_en: text('address_en'),
    phone: text('phone'),
    type,
    priceTier: patch.priceTier ?? current.priceTier,
    creditLimit,
    paymentTermsDays,
    active: patch.active ?? current.active,
  };
  if (!next.name_ar || !next.name_en || !next.phone) return err('invalid_input');
  if (next.priceTier !== 'retail' && next.priceTier !== 'wholesale') return err('invalid_input');
  patchFreeText(next, 'contactName', patch);
  for (const key of ['cr', 'vatin'] as const) {
    if (patch[key] === undefined) continue;
    const value = clean(patch[key]);
    if (value) next[key] = value;
    else delete next[key];
  }
  tx.put('customers', next);
  tx.log(
    'update',
    'customer',
    next.name_en,
    termsChanged
      ? {
          en: `Changed credit terms of ${next.name_en}: limit from ${formatOMR(current.creditLimit, 'en')} to ${formatOMR(creditLimit, 'en')}, ${paymentTermsDays} days`,
          ar: `تعديل الشروط الائتمانية للعميل ${next.name_ar}: الحد من ${formatOMR(current.creditLimit, 'ar')} إلى ${formatOMR(creditLimit, 'ar')}، ${paymentTermsDays} يوماً`,
        }
      : { en: `Updated customer ${next.name_en}`, ar: `تحديث بيانات العميل ${next.name_ar}` },
    { type, creditLimit, active: next.active },
  );
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Quotations                                                                */
/* -------------------------------------------------------------------------- */

type QuotationError =
  | 'forbidden'
  | 'not_found'
  | 'customer_inactive'
  | 'invalid_date'
  | 'invalid_status'
  | 'discount_approval_required'
  | LineError;

function activeCustomer(tx: Tx, customerId: string): Result<Customer, 'not_found' | 'customer_inactive'> {
  const customer = tx.find('customers', customerId);
  if (!customer) return err('not_found');
  if (!customer.active) return err('customer_inactive');
  return ok(customer);
}

export function createQuotation(
  tx: Tx,
  input: QuotationInput,
  approval?: CreditApproval,
): Result<Quotation, Exclude<QuotationError, 'invalid_status'>> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const customer = activeCustomer(tx, input.customerId);
  if (!customer.ok) return customer;
  if (!isDate(input.validUntil) || input.validUntil < tx.today) return err('invalid_date');
  const lines = buildSalesLines(tx, input.lines, customer.value.priceTier);
  if (!lines.ok) return lines;
  const discount = approveDiscount(tx, lines.value, customer.value.priceTier, approval);
  if (!discount.ok) return discount;

  const quotation: Quotation = {
    id: tx.id('qt'),
    number: tx.number('QT'),
    date: tx.today,
    validUntil: input.validUntil,
    customerId: customer.value.id,
    lines: lines.value,
    totals: totalsOf(lines.value, tx.vat),
    status: 'draft',
    ...(clean(input.notes) ? { notes: clean(input.notes) } : {}),
    createdBy: tx.userId,
    createdAt: tx.now,
    ...(discount.value ? { discountApproval: discount.value } : {}),
  };
  tx.add('quotations', quotation);
  const extra = discountText(discount.value);
  tx.log(
    discount.value ? 'discount' : 'create',
    'quotation',
    quotation.number,
    {
      en: `Created quotation ${quotation.number} for ${customer.value.name_en} (${formatOMR(quotation.totals.total, 'en')})${extra.en}`,
      ar: `إنشاء عرض السعر ${quotation.number} للعميل ${customer.value.name_ar} (${formatOMR(quotation.totals.total, 'ar')})${extra.ar}`,
    },
    {
      total: quotation.totals.total,
      lines: quotation.lines.length,
      ...(discount.value ? { discountApprovedBy: discount.value.approvedBy, maxDiscountPct: discount.value.maxDiscountPct } : {}),
    },
  );
  return ok(quotation);
}

export function updateQuotation(
  tx: Tx,
  quotationId: string,
  patch: Partial<QuotationInput>,
  approval?: CreditApproval,
): Result<Quotation, QuotationError> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const current = tx.find('quotations', quotationId);
  if (!current) return err('not_found');
  if (current.status !== 'draft' && current.status !== 'sent') return err('invalid_status');
  const customer = activeCustomer(tx, patch.customerId ?? current.customerId);
  if (!customer.ok) return customer;
  const validUntil = patch.validUntil ?? current.validUntil;
  if (!isDate(validUntil) || validUntil < tx.today) return err('invalid_date');
  let lines = current.lines;
  if (patch.lines !== undefined) {
    const built = buildSalesLines(tx, patch.lines, customer.value.priceTier);
    if (!built.ok) return built;
    lines = built.value;
  }
  // Re-priced lines (or a customer on another price tier) are checked again; untouched lines keep their approval.
  const repriced = patch.lines !== undefined || customer.value.id !== current.customerId;
  const discount = repriced ? approveDiscount(tx, lines, customer.value.priceTier, approval) : ok(current.discountApproval);
  if (!discount.ok) return discount;
  const next: Quotation = {
    ...current,
    customerId: customer.value.id,
    validUntil,
    lines,
    totals: totalsOf(lines, tx.vat),
    // An edited quotation must be sent to the customer again.
    status: 'draft',
  };
  delete next.sentAt;
  if (discount.value) next.discountApproval = discount.value;
  else delete next.discountApproval;
  if (patch.notes !== undefined) {
    if (clean(patch.notes)) next.notes = clean(patch.notes);
    else delete next.notes;
  }
  tx.put('quotations', next);
  tx.log(
    'update',
    'quotation',
    next.number,
    {
      en: `Revised quotation ${next.number} (${formatOMR(next.totals.total, 'en')}, valid until ${next.validUntil})`,
      ar: `تعديل عرض السعر ${next.number} (${formatOMR(next.totals.total, 'ar')}، ساري حتى ${next.validUntil})`,
    },
    { total: next.totals.total },
  );
  return ok(next);
}

export function sendQuotation(
  tx: Tx,
  quotationId: string,
): Result<Quotation, 'forbidden' | 'not_found' | 'invalid_status' | 'quotation_expired'> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const current = tx.find('quotations', quotationId);
  if (!current) return err('not_found');
  if (current.status !== 'draft') return err('invalid_status');
  if (quotationStatus(current, tx.today) === 'expired') return err('quotation_expired');
  const next: Quotation = { ...current, status: 'sent', sentAt: tx.now };
  tx.put('quotations', next);
  tx.log('status', 'quotation', next.number, {
    en: `Sent quotation ${next.number} to the customer`,
    ar: `إرسال عرض السعر ${next.number} إلى العميل`,
  });
  return ok(next);
}

export function rejectQuotation(
  tx: Tx,
  quotationId: string,
  reason?: ReasonInput,
): Result<Quotation, 'forbidden' | 'not_found' | 'invalid_status'> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const current = tx.find('quotations', quotationId);
  if (!current) return err('not_found');
  if (current.status !== 'draft' && current.status !== 'sent') return err('invalid_status');
  const next: Quotation = {
    ...current,
    status: 'rejected',
    decidedAt: tx.now,
    ...reasonFields('rejectionReason', reason),
  };
  const why = { en: reasonIn(reason, 'en'), ar: reasonIn(reason, 'ar') };
  tx.put('quotations', next);
  tx.log('reject', 'quotation', next.number, {
    en: `Quotation ${next.number} declined by the customer${why.en ? ` — ${why.en}` : ''}`,
    ar: `رفض العميل عرض السعر ${next.number}${why.ar ? ` — ${why.ar}` : ''}`,
  });
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Sales orders                                                              */
/* -------------------------------------------------------------------------- */

type OrderError =
  | 'forbidden'
  | 'not_found'
  | 'customer_inactive'
  | 'invalid_date'
  | 'credit_limit_exceeded'
  | 'discount_approval_required'
  | LineError;

export function orderStatusOf(lines: readonly SalesOrderLine[]): Exclude<SalesOrderStatus, 'cancelled'> {
  const allDelivered = lines.every((l) => l.deliveredQty + 1e-6 >= l.qty);
  const allInvoiced = lines.every((l) => l.invoicedQty + 1e-6 >= l.qty);
  if (allDelivered && allInvoiced) return 'closed';
  if (allDelivered) return 'delivered';
  return lines.some((l) => l.deliveredQty > 0) ? 'partially_delivered' : 'open';
}

interface OrderDraft {
  customer: Customer;
  lines: SalesLine[];
  lpoNumber?: string;
  lpoDate?: ISODate;
  quotationId?: string;
  deliveryAddress?: string;
  notes?: string;
  discountApproval?: DiscountApproval;
}

/** Credit-limit enforcement + order creation, shared by direct orders and accepted quotations. */
function placeOrder(
  tx: Tx,
  draft: OrderDraft,
  approval: CreditApproval | undefined,
): Result<{ order: SalesOrder; override?: CreditOverride }, 'credit_limit_exceeded'> {
  const totals = totalsOf(draft.lines, tx.vat);
  let override: CreditOverride | undefined;
  if (draft.customer.type === 'credit') {
    const exposure = creditExposure(tx.data, draft.customer.id);
    const after = exposure.used + totals.total;
    if (after > draft.customer.creditLimit) {
      const approver =
        approval?.managerOverride && tx.isManager
          ? tx.actor
          : approval?.managerPin
            ? tx.env.verifyManagerPin(approval.managerPin)
            : null;
      if (!approver) return err('credit_limit_exceeded');
      override = {
        approvedBy: approver.id,
        at: tx.now,
        limit: draft.customer.creditLimit,
        exposureBefore: exposure.used,
        exceededBy: after - draft.customer.creditLimit,
      };
    }
  }
  const order: SalesOrder = {
    id: tx.id('so'),
    number: tx.number('SO'),
    date: tx.today,
    customerId: draft.customer.id,
    ...(draft.quotationId ? { quotationId: draft.quotationId } : {}),
    ...(draft.lpoNumber ? { lpoNumber: draft.lpoNumber } : {}),
    ...(draft.lpoDate ? { lpoDate: draft.lpoDate } : {}),
    lines: draft.lines.map((l) => ({ ...l, deliveredQty: 0, invoicedQty: 0 })),
    totals,
    status: 'open',
    ...(draft.deliveryAddress ? { deliveryAddress: draft.deliveryAddress } : {}),
    ...(draft.notes ? { notes: draft.notes } : {}),
    createdBy: tx.userId,
    createdAt: tx.now,
    ...(override ? { creditOverride: override } : {}),
    ...(draft.discountApproval ? { discountApproval: draft.discountApproval } : {}),
  };
  tx.add('salesOrders', order);
  return ok({ order, ...(override ? { override } : {}) });
}

function overrideText(override: CreditOverride | undefined): { en: string; ar: string } {
  if (!override) return { en: '', ar: '' };
  return {
    en: ` — credit limit override approved by ${override.approvedBy} (over the limit by ${formatOMR(override.exceededBy, 'en')})`,
    ar: ` — تجاوز الحد الائتماني باعتماد ${override.approvedBy} (زيادة عن الحد بمبلغ ${formatOMR(override.exceededBy, 'ar')})`,
  };
}

export function createSalesOrder(tx: Tx, input: SalesOrderInput, approval?: CreditApproval): Result<SalesOrder, OrderError> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const customer = activeCustomer(tx, input.customerId);
  if (!customer.ok) return customer;
  const lpoDate = input.lpoDate;
  if (lpoDate !== undefined && (!isDate(lpoDate) || lpoDate > tx.today)) return err('invalid_date');
  const lines = buildSalesLines(tx, input.lines, customer.value.priceTier);
  if (!lines.ok) return lines;
  const discount = approveDiscount(tx, lines.value, customer.value.priceTier, approval);
  if (!discount.ok) return discount;
  const lpoNumber = clean(input.lpoNumber);
  const placed = placeOrder(
    tx,
    {
      customer: customer.value,
      lines: lines.value,
      ...(lpoNumber ? { lpoNumber, lpoDate: lpoDate ?? tx.today } : {}),
      ...(clean(input.deliveryAddress) ? { deliveryAddress: clean(input.deliveryAddress) } : {}),
      ...(clean(input.notes) ? { notes: clean(input.notes) } : {}),
      ...(discount.value ? { discountApproval: discount.value } : {}),
    },
    approval,
  );
  if (!placed.ok) return placed;
  const { order, override } = placed.value;
  const extra = overrideText(override);
  const discounted = discountText(discount.value);
  tx.log(
    override ? 'approve' : discount.value ? 'discount' : 'create',
    'sales_order',
    order.number,
    {
      en: `Created sales order ${order.number} for ${customer.value.name_en} (${formatOMR(order.totals.total, 'en')}${lpoNumber ? `, LPO ${lpoNumber}` : ''})${extra.en}${discounted.en}`,
      ar: `إنشاء أمر البيع ${order.number} للعميل ${customer.value.name_ar} (${formatOMR(order.totals.total, 'ar')}${lpoNumber ? `، أمر الشراء ${lpoNumber}` : ''})${extra.ar}${discounted.ar}`,
    },
    {
      total: order.totals.total,
      creditOverride: !!override,
      ...(override ? { exceededBy: override.exceededBy, approvedBy: override.approvedBy, creditLimit: override.limit } : {}),
      ...(discount.value ? { discountApprovedBy: discount.value.approvedBy, maxDiscountPct: discount.value.maxDiscountPct } : {}),
    },
  );
  return ok(order);
}

export function acceptQuotation(
  tx: Tx,
  quotationId: string,
  lpo: { lpoNumber?: string; lpoDate?: ISODate },
  approval?: CreditApproval,
): Result<
  SalesOrder,
  | 'forbidden'
  | 'not_found'
  | 'invalid_status'
  | 'quotation_expired'
  | 'lpo_required'
  | 'invalid_date'
  | 'customer_inactive'
  | 'credit_limit_exceeded'
  | 'discount_approval_required'
> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const quotation = tx.find('quotations', quotationId);
  if (!quotation) return err('not_found');
  if (quotation.status !== 'draft' && quotation.status !== 'sent') return err('invalid_status');
  if (quotationStatus(quotation, tx.today) === 'expired') return err('quotation_expired');
  const customer = activeCustomer(tx, quotation.customerId);
  if (!customer.ok) return customer;
  // A credit account must back the order with its LPO; a cash customer may accept verbally.
  const lpoNumber = clean(lpo?.lpoNumber);
  if (!lpoNumber && customer.value.type === 'credit') return err('lpo_required');
  const lpoDate = lpo?.lpoDate ?? tx.today;
  if (!isDate(lpoDate) || lpoDate > tx.today) return err('invalid_date');
  // Quoted prices were approved when the quotation was priced; one priced before approvals existed is checked now.
  const discount = quotation.discountApproval ? ok(quotation.discountApproval) : approveDiscount(tx, quotation.lines, customer.value.priceTier, approval);
  if (!discount.ok) return discount;

  const placed = placeOrder(
    tx,
    {
      customer: customer.value,
      // Quoted prices are honoured as they stand.
      lines: quotation.lines.map((l) => ({ ...l, id: tx.id('ln') })),
      ...(lpoNumber ? { lpoNumber, lpoDate } : {}),
      quotationId: quotation.id,
      ...(quotation.notes ? { notes: quotation.notes } : {}),
      ...(discount.value ? { discountApproval: discount.value } : {}),
    },
    approval,
  );
  if (!placed.ok) return placed;
  const { order, override } = placed.value;
  tx.put('quotations', { ...quotation, status: 'accepted', decidedAt: tx.now, salesOrderId: order.id });
  const extra = overrideText(override);
  tx.log(
    override ? 'approve' : 'create',
    'sales_order',
    order.number,
    {
      en: `Accepted quotation ${quotation.number}${lpoNumber ? ` against LPO ${lpoNumber}` : ''} — sales order ${order.number} (${formatOMR(order.totals.total, 'en')})${extra.en}`,
      ar: `قبول عرض السعر ${quotation.number}${lpoNumber ? ` بموجب أمر الشراء ${lpoNumber}` : ''} — أمر البيع ${order.number} (${formatOMR(order.totals.total, 'ar')})${extra.ar}`,
    },
    {
      total: order.totals.total,
      quotation: quotation.number,
      creditOverride: !!override,
      ...(override ? { exceededBy: override.exceededBy, approvedBy: override.approvedBy, creditLimit: override.limit } : {}),
    },
  );
  return ok(order);
}

export function cancelSalesOrder(
  tx: Tx,
  orderId: string,
  reason: ReasonInput,
): Result<SalesOrder, 'forbidden' | 'not_found' | 'invalid_status' | 'has_deliveries' | 'reason_required'> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const order = tx.find('salesOrders', orderId);
  if (!order) return err('not_found');
  if (order.status === 'cancelled' || order.status === 'closed') return err('invalid_status');
  if (order.status !== 'open' || order.lines.some((l) => l.deliveredQty > 0)) return err('has_deliveries');
  if (!reasonIn(reason, 'ar')) return err('reason_required');
  const next: SalesOrder = { ...order, status: 'cancelled', ...reasonFields('cancelledReason', reason), closedAt: tx.now };
  tx.put('salesOrders', next);
  tx.log('status', 'sales_order', next.number, {
    en: `Cancelled sales order ${next.number} — ${reasonIn(reason, 'en')}`,
    ar: `إلغاء أمر البيع ${next.number} — ${reasonIn(reason, 'ar')}`,
  });
  return ok(next);
}

export function closeSalesOrder(
  tx: Tx,
  orderId: string,
): Result<SalesOrder, 'forbidden' | 'not_found' | 'invalid_status' | 'uninvoiced_deliveries'> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const order = tx.find('salesOrders', orderId);
  if (!order) return err('not_found');
  if (order.status !== 'partially_delivered' && order.status !== 'delivered') return err('invalid_status');
  if (order.lines.some((l) => l.deliveredQty - l.invoicedQty > 1e-6)) return err('uninvoiced_deliveries');
  const next: SalesOrder = { ...order, status: 'closed', closedAt: tx.now };
  tx.put('salesOrders', next);
  tx.log('status', 'sales_order', next.number, {
    en: `Closed sales order ${next.number} with the undelivered balance dropped`,
    ar: `إقفال أمر البيع ${next.number} مع إسقاط الكميات غير المسلّمة`,
  });
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Delivery challans                                                         */
/* -------------------------------------------------------------------------- */

export function createDeliveryChallan(
  tx: Tx,
  orderId: string,
  lines: readonly ChallanLineInput[],
  dispatch: DispatchInput,
): Result<
  DeliveryChallan,
  | 'forbidden'
  | 'not_found'
  | 'invalid_status'
  | 'invalid_lines'
  | 'exceeds_ordered'
  | 'dispatch_details_required'
  | 'invalid_date'
  | 'future_date'
  | InsufficientStockError
> {
  if (!tx.can(CAN.dispatch)) return err('forbidden');
  const order = tx.find('salesOrders', orderId);
  if (!order) return err('not_found');
  if (order.status !== 'open' && order.status !== 'partially_delivered') return err('invalid_status');
  if (!Array.isArray(lines) || lines.length === 0) return err('invalid_lines');
  const vehiclePlate = clean(dispatch?.vehiclePlate);
  const driverName = clean(dispatch?.driverName);
  const receiverName = clean(dispatch?.receiverName);
  if (!vehiclePlate || !driverName || !receiverName) return err('dispatch_details_required');
  const date = dispatch.date ?? tx.today;
  if (!isDate(date) || date < order.date) return err('invalid_date');
  if (date > tx.today) return err('future_date');

  const seen = new Set<string>();
  const needs = new Map<string, number>();
  const picked: { line: SalesOrderLine; qty: number; baseQty: number }[] = [];
  for (const input of lines) {
    const line = order.lines.find((l) => l.id === input.lineId);
    if (!line || seen.has(input.lineId) || !isQty(input.qty)) return err('invalid_lines');
    seen.add(input.lineId);
    const qty = roundQty(input.qty);
    if (qty <= 0) return err('invalid_lines');
    if (qty > roundQty(line.qty - line.deliveredQty) + 1e-6) return err('exceeds_ordered');
    // Counted units leave the yard whole (no half pallet on a challan).
    if (isWholeUnit(line.unit) && !Number.isInteger(qty)) return err('invalid_lines');
    const baseQty = roundQty(qty * line.factor);
    addNeed(needs, line.skuId, baseQty);
    picked.push({ line, qty, baseQty });
  }
  const shortfall = stockShortfall(tx, needs);
  if (shortfall) return err(shortfall);

  const id = tx.id('dc');
  const number = tx.number('DC');
  const challanLines: ChallanLine[] = [];
  for (const { line, qty, baseQty } of picked) {
    const { movement } = moveStock(tx, line.skuId, {
      qty: -baseQty,
      type: 'sale',
      ref: number,
      refType: 'challan',
      refId: id,
      date,
    });
    challanLines.push({
      orderLineId: line.id,
      skuId: line.skuId,
      skuCode: line.skuCode,
      name_ar: line.name_ar,
      name_en: line.name_en,
      unit: line.unit,
      qty,
      baseQty,
      unitCost: movement.unitCost,
      cost: -movement.value,
    });
  }
  const challan: DeliveryChallan = {
    id,
    number,
    salesOrderId: order.id,
    customerId: order.customerId,
    date,
    dispatchedAt: tx.now,
    lines: challanLines,
    vehiclePlate,
    driverName,
    receiverName,
    ...(clean(dispatch.notes) ? { notes: clean(dispatch.notes) } : {}),
    createdBy: tx.userId,
  };
  tx.add('challans', challan);
  const orderLines = order.lines.map((l) => {
    const delivered = picked.find((p) => p.line.id === l.id);
    return delivered ? { ...l, deliveredQty: roundQty(l.deliveredQty + delivered.qty) } : l;
  });
  tx.put('salesOrders', { ...order, lines: orderLines, status: orderStatusOf(orderLines) });
  tx.log(
    'stock',
    'delivery_challan',
    number,
    {
      en: `Dispatched ${number} against ${order.number} — vehicle ${vehiclePlate}, driver ${driverName}`,
      ar: `صرف إشعار التسليم ${number} على أمر البيع ${order.number} — المركبة ${vehiclePlate}، السائق ${driverName}`,
    },
    { order: order.number, lines: challanLines.length, cost: challanLines.reduce((s, l) => s + l.cost, 0) },
  );
  return ok(challan);
}

/* -------------------------------------------------------------------------- */
/*  Tax invoices                                                              */
/* -------------------------------------------------------------------------- */

function postSale(tx: Tx, invoice: SalesInvoice, refType: 'sales_invoice' | 'counter_sale'): void {
  tx.post({
    date: invoice.date,
    category: LEDGER.MATERIAL_SALES,
    amount: invoice.totals.taxable + invoice.totals.exempt,
    vat: invoice.totals.vat,
    ref: invoice.number,
    refType,
    memo_en: refType === 'counter_sale' ? 'Counter sale' : 'Wholesale tax invoice',
    memo_ar: refType === 'counter_sale' ? 'بيع نقدي من المعرض' : 'فاتورة ضريبية — مبيعات الجملة',
  });
  tx.post({
    date: invoice.date,
    category: LEDGER.MATERIAL_COGS,
    amount: invoice.cogs,
    ref: invoice.number,
    refType: 'cogs',
    memo_en: 'Cost of materials sold',
    memo_ar: 'تكلفة المواد المباعة',
  });
}

export function createInvoiceFromOrder(
  tx: Tx,
  orderId: string,
  opts: { paymentType: 'cash' | 'credit'; challanIds?: readonly string[]; paymentMethod?: PaymentMethod; reference?: string },
): Result<SalesInvoice, 'forbidden' | 'not_found' | 'invalid_input' | 'invalid_status' | 'nothing_to_invoice' | 'credit_not_allowed'> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const order = tx.find('salesOrders', orderId);
  if (!order) return err('not_found');
  if (order.status === 'cancelled') return err('invalid_status');
  if (opts?.paymentType !== 'cash' && opts?.paymentType !== 'credit') return err('invalid_input');
  const customer = tx.find('customers', order.customerId);
  if (!customer) return err('not_found');
  if (opts.paymentType === 'credit' && customer.type !== 'credit') return err('credit_not_allowed');

  const open = tx.data.challans.filter((c) => c.salesOrderId === order.id && !c.invoiceId);
  let challans = open;
  if (opts.challanIds !== undefined) {
    if (opts.challanIds.some((id) => !open.some((c) => c.id === id))) return err('not_found');
    challans = open.filter((c) => opts.challanIds!.includes(c.id));
  }
  if (challans.length === 0) return err('nothing_to_invoice');

  const lines: InvoiceLine[] = invoiceLinesFor(order, challans).map((line) => ({ id: tx.id('ln'), ...line }));
  const totals = totalsOf(lines, tx.vat);
  const id = tx.id('inv');
  const number = tx.number('SINV');
  const cash = opts.paymentType === 'cash';
  const payment: Payment | undefined = cash
    ? {
        id: tx.id('pay'),
        date: tx.today,
        at: tx.now,
        amount: totals.total,
        method: opts.paymentMethod ?? 'cash',
        ...(clean(opts.reference) ? { reference: clean(opts.reference) } : {}),
        recordedBy: tx.userId,
      }
    : undefined;
  const invoice: SalesInvoice = {
    id,
    number,
    kind: 'order',
    date: tx.today,
    issuedAt: tx.now,
    customerId: order.customerId,
    salesOrderId: order.id,
    challanIds: challans.map((c) => c.id),
    lines,
    totals,
    cogs: lines.reduce((s, l) => s + l.cost, 0),
    paymentType: opts.paymentType,
    dueDate: cash ? tx.today : dueDateFrom(tx.today, customer.paymentTermsDays),
    payments: payment ? [payment] : [],
    paidAmount: payment ? payment.amount : 0,
    status: payment || totals.total === 0 ? 'paid' : 'unpaid',
    createdBy: tx.userId,
  };
  tx.add('invoices', invoice);
  for (const challan of challans) tx.put('challans', { ...challan, invoiceId: id });
  const orderLines = order.lines.map((l) => {
    const billed = lines.find((line) => line.orderLineId === l.id);
    return billed ? { ...l, invoicedQty: roundQty(l.invoicedQty + billed.qty) } : l;
  });
  const status = order.status === 'closed' ? 'closed' : orderStatusOf(orderLines);
  tx.put('salesOrders', { ...order, lines: orderLines, status, ...(status === 'closed' ? { closedAt: tx.now } : {}) });
  postSale(tx, invoice, 'sales_invoice');
  tx.log(
    'post',
    'sales_invoice',
    number,
    {
      en: `Issued ${cash ? 'cash' : 'credit'} tax invoice ${number} to ${customer.name_en} for ${order.number} (${formatOMR(totals.total, 'en')})`,
      ar: `إصدار الفاتورة الضريبية ${cash ? 'النقدية' : 'الآجلة'} ${number} للعميل ${customer.name_ar} عن أمر البيع ${order.number} (${formatOMR(totals.total, 'ar')})`,
    },
    { net: totals.taxable + totals.exempt, vat: totals.vat, total: totals.total, cogs: invoice.cogs, paymentType: opts.paymentType },
  );
  return ok(invoice);
}

export function counterSale(
  tx: Tx,
  input: CounterSaleInput,
): Result<
  SalesInvoice,
  | 'forbidden'
  | 'not_found'
  | 'customer_inactive'
  | 'invalid_input'
  | 'insufficient_tender'
  | 'discount_approval_required'
  | LineError
  | InsufficientStockError
> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const customer = activeCustomer(tx, input?.customerId ?? WALK_IN_CUSTOMER_ID);
  if (!customer.ok) return customer;
  const method = input.payment?.method;
  if (method !== 'cash' && method !== 'card' && method !== 'bank_transfer') return err('invalid_input');
  const built = buildSalesLines(tx, input.lines, customer.value.priceTier);
  if (!built.ok) return built;
  const discount = approveDiscount(tx, built.value, customer.value.priceTier, input.approval);
  if (!discount.ok) return discount;
  const needs = new Map<string, number>();
  for (const line of built.value) addNeed(needs, line.skuId, line.baseQty);
  const shortfall = stockShortfall(tx, needs);
  if (shortfall) return err(shortfall);
  const totals = totalsOf(built.value, tx.vat);
  const tendered = input.payment.tendered;
  if (tendered !== undefined && (!isMoney(tendered) || tendered < totals.total)) return err('insufficient_tender');

  const id = tx.id('inv');
  const number = tx.number('SINV');
  const lines: InvoiceLine[] = built.value.map((line) => {
    const { movement } = moveStock(tx, line.skuId, {
      qty: -line.baseQty,
      type: 'sale',
      ref: number,
      refType: 'counter_sale',
      refId: id,
    });
    return { ...line, cost: -movement.value };
  });
  const invoice: SalesInvoice = {
    id,
    number,
    kind: 'counter',
    date: tx.today,
    issuedAt: tx.now,
    customerId: customer.value.id,
    ...(clean(input.buyerName) ? { buyerName: clean(input.buyerName) } : {}),
    challanIds: [],
    lines,
    totals,
    cogs: lines.reduce((s, l) => s + l.cost, 0),
    paymentType: 'cash',
    dueDate: tx.today,
    payments: [
      {
        id: tx.id('pay'),
        date: tx.today,
        at: tx.now,
        amount: totals.total,
        method,
        ...(clean(input.payment.reference) ? { reference: clean(input.payment.reference) } : {}),
        recordedBy: tx.userId,
      },
    ],
    paidAmount: totals.total,
    status: 'paid',
    ...(method === 'cash' && tendered !== undefined ? { tendered, change: tendered - totals.total } : {}),
    createdBy: tx.userId,
    ...(discount.value ? { discountApproval: discount.value } : {}),
  };
  tx.add('invoices', invoice);
  postSale(tx, invoice, 'counter_sale');
  const discounted = discountText(discount.value);
  tx.log(
    discount.value ? 'discount' : 'post',
    'counter_sale',
    number,
    {
      en: `Counter sale ${number} — ${lines.length} line(s), ${formatOMR(totals.total, 'en')} (${method.replace('_', ' ')})${discounted.en}`,
      ar: `بيع نقدي من المعرض ${number} — ${lines.length} بند، ${formatOMR(totals.total, 'ar')}${discounted.ar}`,
    },
    {
      net: totals.taxable + totals.exempt,
      vat: totals.vat,
      total: totals.total,
      cogs: invoice.cogs,
      method,
      ...(discount.value ? { discountApprovedBy: discount.value.approvedBy, maxDiscountPct: discount.value.maxDiscountPct } : {}),
    },
  );
  return ok(invoice);
}

export function recordCustomerPayment(
  tx: Tx,
  invoiceId: string,
  input: PaymentInput,
): Result<SalesInvoice, 'forbidden' | 'not_found' | 'invalid_status' | PaymentError> {
  if (!tx.can(CAN.sell)) return err('forbidden');
  const invoice = tx.find('invoices', invoiceId);
  if (!invoice) return err('not_found');
  if (invoice.status !== 'unpaid' && invoice.status !== 'partially_paid') return err('invalid_status');
  const payment = buildPayment(tx, input, invoice.totals.total - invoice.paidAmount, { notBefore: invoice.date });
  if (!payment.ok) return payment;
  const next: SalesInvoice = applyPayment(invoice, payment.value, invoice.totals.total);
  tx.put('invoices', next);
  tx.log(
    'payment',
    'sales_invoice',
    invoice.number,
    {
      en: `Received ${formatOMR(payment.value.amount, 'en')} against ${invoice.number}; balance ${formatOMR(next.totals.total - next.paidAmount, 'en')}`,
      ar: `استلام ${formatOMR(payment.value.amount, 'ar')} عن الفاتورة ${invoice.number}؛ الرصيد ${formatOMR(next.totals.total - next.paidAmount, 'ar')}`,
    },
    { amount: payment.value.amount, method: payment.value.method, balance: next.totals.total - next.paidAmount },
  );
  return ok(next);
}

export function voidInvoice(
  tx: Tx,
  invoiceId: string,
  reason: ReasonInput,
): Result<SalesInvoice, 'forbidden' | 'not_found' | 'invalid_status' | 'reason_required' | 'has_payments'> {
  if (!tx.can(CAN.manageSales)) return err('forbidden');
  const invoice = tx.find('invoices', invoiceId);
  if (!invoice) return err('not_found');
  if (invoice.status === 'void') return err('invalid_status');
  if (!reasonIn(reason, 'ar')) return err('reason_required');
  // A credit invoice the customer has already paid against must be settled by refund, not voided.
  if (invoice.paymentType === 'credit' && invoice.payments.length > 0) return err('has_payments');

  if (invoice.kind === 'counter') {
    // Goods come back into stock at the cost they left at.
    for (const line of invoice.lines) {
      moveStock(tx, line.skuId, {
        qty: line.baseQty,
        type: 'return',
        unitCost: roundBaisa(line.cost / line.baseQty),
        value: line.cost,
        ref: invoice.number,
        refType: 'void',
        refId: invoice.id,
      });
    }
  } else {
    // The goods stay delivered: the challans simply become invoiceable again.
    for (const challanId of invoice.challanIds) {
      const challan = tx.find('challans', challanId);
      if (challan) {
        const { invoiceId: _dropped, ...rest } = challan;
        tx.put('challans', rest);
      }
    }
    const order = tx.find('salesOrders', invoice.salesOrderId);
    if (order) {
      const lines = order.lines.map((l) => {
        const billed = invoice.lines.find((il) => il.orderLineId === l.id);
        return billed ? { ...l, invoicedQty: Math.max(0, roundQty(l.invoicedQty - billed.qty)) } : l;
      });
      const { closedAt: _closed, ...open } = order;
      tx.put('salesOrders', { ...open, lines, status: orderStatusOf(lines) });
    }
  }
  const next: SalesInvoice = {
    ...invoice,
    status: 'void',
    paidAmount: 0,
    voidedAt: tx.now,
    voidedBy: tx.userId,
    ...reasonFields('voidReason', reason),
    // A paid cash invoice is refunded: the receipts stay on file, the amount handed back is recorded.
    ...(invoice.paidAmount > 0 ? { refundedAmount: invoice.paidAmount } : {}),
  };
  tx.put('invoices', next);
  tx.reverse(invoice.number, { en: `Void of ${invoice.number}`, ar: `إلغاء الفاتورة ${invoice.number}` }, [
    {
      category: LEDGER.MATERIAL_SALES,
      amount: -(invoice.totals.taxable + invoice.totals.exempt),
      vat: -invoice.totals.vat,
      ref: invoice.number,
      refType: invoice.kind === 'counter' ? 'counter_sale' : 'sales_invoice',
    },
    { category: LEDGER.MATERIAL_COGS, amount: -invoice.cogs, ref: invoice.number, refType: 'cogs' },
  ]);
  tx.log(
    'void',
    invoice.kind === 'counter' ? 'counter_sale' : 'sales_invoice',
    invoice.number,
    {
      en: `Voided tax invoice ${invoice.number} (${formatOMR(invoice.totals.total, 'en')}) — ${reasonIn(reason, 'en')}`,
      ar: `إلغاء الفاتورة الضريبية ${invoice.number} (${formatOMR(invoice.totals.total, 'ar')}) — ${reasonIn(reason, 'ar')}`,
    },
    { total: invoice.totals.total, kind: invoice.kind, stockReturned: invoice.kind === 'counter', refunded: invoice.paidAmount },
  );
  return ok(next);
}
