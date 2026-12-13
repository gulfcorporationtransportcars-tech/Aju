/** Building blocks shared by the business rules (internal). */
import { roundBaisa, type DocumentTotals } from '@/core/money';
import { err, ok, type Baisa, type ISODate, type ISODateTime, type Result } from '@/core/types';
import { coversStock, discountCheck, documentTotals, movingAverageCost, priceSalesLine, settlementStatus } from '../calc';
import type { Tx, VatConfig } from '../tx';
import type {
  CreditApproval,
  DiscountApproval,
  ReasonInput,
  InsufficientStockError,
  LineError,
  Payment,
  PaymentInput,
  PaymentMethod,
  PriceTier,
  SalesLine,
  SalesLineInput,
  SettlementStatus,
  Sku,
  StockAdjustmentReason,
  StockMovement,
  StockMovementType,
  StockRefType,
} from '../types';
import { roundQty } from '../units';
import { clean, isDate, isMoney } from '../validate';

export { clean, isDate, isMoney, isPct, isQty } from '../validate';
export type { LineError } from '../types';

const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'card', 'bank_transfer', 'cheque'];

/* --------------------------------- stock ---------------------------------- */

/** Add required base quantities per SKU. */
export function addNeed(needs: Map<string, number>, skuId: string, baseQty: number): void {
  needs.set(skuId, roundQty((needs.get(skuId) ?? 0) + baseQty));
}

/** First SKU whose stock on hand does not cover what the document needs, as an error code. */
export function stockShortfall(tx: Tx, needs: Map<string, number>): InsufficientStockError | null {
  for (const [skuId, required] of needs) {
    const sku = tx.find('skus', skuId);
    if (!sku || !coversStock(sku.stockQty, required)) return `insufficient_stock:${sku?.code ?? skuId}`;
  }
  return null;
}

export interface StockMove {
  /** Signed base units. */
  qty: number;
  type: StockMovementType;
  /** Baisa per base unit; defaults to the SKU's current average cost. */
  unitCost?: Baisa;
  /** Exact value of an inbound movement (GRN line value / returned cost). Defaults to `qty × unitCost`. */
  value?: Baisa;
  ref: string;
  refType: StockRefType;
  refId?: string;
  projectId?: string;
  reason?: StockAdjustmentReason;
  note?: string;
  date?: ISODate;
  at?: ISODateTime;
  supplierId?: string;
}

/**
 * The single writer of stock: appends the movement, updates `stockQty` and —
 * for receipts and returns, which arrive at their own cost — the moving
 * average: `newAvg = (oldQty × oldAvg + inQty × inCost) / (oldQty + inQty)`.
 */
export function moveStock(tx: Tx, skuId: string, move: StockMove): { before: Sku; after: Sku; movement: StockMovement } {
  const before = tx.find('skus', skuId)!;
  const unitCost = move.unitCost ?? before.avgCost;
  const value = move.value ?? roundBaisa(move.qty * unitCost);
  const stockQty = roundQty(before.stockQty + move.qty);

  let avgCost = before.avgCost;
  if (move.type === 'opening') {
    avgCost = unitCost;
  } else if ((move.type === 'grn' || move.type === 'return') && move.qty > 0) {
    // The same moving-average arithmetic the goods-receipt preview shows (`calc.movingAverageCost`).
    avgCost = movingAverageCost(before.stockQty, before.avgCost, move.qty, value);
  }

  const date = move.date ?? tx.today;
  const after: Sku = {
    ...before,
    stockQty,
    avgCost,
    updatedAt: tx.now,
    ...(move.type === 'grn'
      ? {
          lastPurchaseCost: roundBaisa(value / move.qty),
          lastPurchaseDate: date,
          ...(move.supplierId ? { lastSupplierId: move.supplierId } : {}),
        }
      : {}),
  };
  const movement: StockMovement = {
    id: tx.id('mov'),
    skuId,
    date,
    at: move.at ?? tx.now,
    type: move.type,
    qty: roundQty(move.qty),
    unitCost: move.type === 'grn' ? roundBaisa(value / move.qty) : unitCost,
    value,
    ref: move.ref,
    refType: move.refType,
    ...(move.refId ? { refId: move.refId } : {}),
    ...(move.projectId ? { projectId: move.projectId } : {}),
    ...(move.reason ? { reason: move.reason } : {}),
    ...(move.note ? { note: move.note } : {}),
    balanceAfter: stockQty,
    userId: tx.userId,
  };
  tx.put('skus', after);
  tx.add('stockMovements', movement);
  return { before, after, movement };
}

/* ------------------------------ document lines ---------------------------- */

/** Validate and price the lines of a quotation / order / counter sale (`priceSalesLine` is the single pricing rule). */
export function buildSalesLines(tx: Tx, inputs: readonly SalesLineInput[], tier: PriceTier): Result<SalesLine[], LineError> {
  if (!Array.isArray(inputs) || inputs.length === 0) return err('invalid_lines');
  const lines: SalesLine[] = [];
  for (const input of inputs) {
    const priced = priceSalesLine(input ? tx.find('skus', input.skuId) : undefined, input, tier);
    if (!priced.ok) return priced;
    lines.push({ id: tx.id('ln'), ...priced.value });
  }
  return ok(lines);
}

/** Document totals at the VAT configuration in force. */
export function totalsOf(lines: readonly Pick<SalesLine, 'amount' | 'vatable'>[], vat: VatConfig): DocumentTotals {
  return documentTotals(lines, vat);
}

/**
 * The manager's approval a discount needs (`discountCheck`): `undefined` when the lines are within what a sales
 * officer may give. A signed-in manager (or the owner) is the approver; anyone else needs a manager's PIN.
 */
export function approveDiscount(
  tx: Tx,
  lines: readonly SalesLine[],
  tier: PriceTier,
  approval: CreditApproval | undefined,
): Result<DiscountApproval | undefined, 'discount_approval_required'> {
  const skus = new Map(tx.data.skus.map((s) => [s.id, s] as const));
  const check = discountCheck(lines, skus, tier);
  if (!check.needsApproval) return ok(undefined);
  const approver = tx.isManager ? tx.actor : approval?.managerPin ? tx.env.verifyManagerPin(approval.managerPin) : null;
  if (!approver) return err('discount_approval_required');
  return ok({ approvedBy: approver.id, at: tx.now, maxDiscountPct: check.maxDiscountPct, belowCost: check.belowCost, zeroTotal: check.zeroTotal });
}

/** Audit wording for an approved discount (empty when none). */
export function discountText(approval: DiscountApproval | undefined): { en: string; ar: string } {
  if (!approval) return { en: '', ar: '' };
  const what = approval.zeroTotal
    ? { en: 'free of charge', ar: 'بلا مقابل' }
    : approval.belowCost
      ? { en: 'below cost', ar: 'بأقل من التكلفة' }
      : { en: `discount ${approval.maxDiscountPct}%`, ar: `خصم ${approval.maxDiscountPct}%` };
  return {
    en: ` — ${what.en} approved by ${approval.approvedBy}`,
    ar: ` — ${what.ar} باعتماد ${approval.approvedBy}`,
  };
}

/* --------------------------------- reasons -------------------------------- */

/** The reason as text in one language (`ar` | `en`), whether it was given as plain text or in both languages. */
export function reasonIn(reason: ReasonInput | undefined, lang: 'ar' | 'en'): string {
  if (reason === undefined || reason === null) return '';
  return typeof reason === 'string' ? clean(reason) : clean(reason[lang]) || clean(reason[lang === 'ar' ? 'en' : 'ar']);
}

/**
 * The record fields of a reason: `{ [field]: text }` for a plain reason, plus `<field>_ar` / `<field>_en` when
 * it was given in both languages (the plain field then holds the Arabic text).
 */
export function reasonFields<F extends string>(field: F, reason: ReasonInput | undefined): Record<string, string> {
  const ar = reasonIn(reason, 'ar');
  if (!ar) return {};
  if (typeof reason === 'string') return { [field]: ar };
  return { [field]: ar, [`${field}_ar`]: ar, [`${field}_en`]: reasonIn(reason, 'en') };
}

/**
 * The record fields of a free-text value (a contact name) that may be typed in one language or in both:
 * `{ [field]: text }`, plus `<field>_ar` / `<field>_en` for each language given (the plain field then holds the
 * Arabic text, else the English). `{}` when nothing was given.
 */
export function freeTextFields<F extends string>(field: F, plain: string | undefined, ar?: string, en?: string): Record<string, string> {
  const inAr = clean(ar);
  const inEn = clean(en);
  if (inAr || inEn) {
    return { [field]: inAr || inEn, ...(inAr ? { [`${field}_ar`]: inAr } : {}), ...(inEn ? { [`${field}_en`]: inEn } : {}) };
  }
  const text = clean(plain);
  return text ? { [field]: text } : {};
}

/**
 * Apply a patch to a free-text value and its language twins (`freeTextFields`) in place. Untouched when the
 * patch gives none of `<field>`, `<field>_ar`, `<field>_en`.
 */
export function patchFreeText(target: object, field: string, patch: object): void {
  const from = patch as Record<string, string | undefined>;
  const keys = [field, `${field}_ar`, `${field}_en`];
  if (keys.every((key) => from[key] === undefined)) return;
  const into = target as Record<string, unknown>;
  for (const key of keys) delete into[key];
  Object.assign(into, freeTextFields(field, from[field], from[`${field}_ar`], from[`${field}_en`]));
}

/* -------------------------------- payments -------------------------------- */

export type PaymentError = 'invalid_amount' | 'overpayment' | 'invalid_date' | 'future_date' | 'invalid_input';

/** Validate a payment against the open balance and build the record. */
export function buildPayment(
  tx: Tx,
  input: PaymentInput,
  balance: Baisa,
  opts: { notBefore?: ISODate } = {},
): Result<Payment, PaymentError> {
  if (!input || !isMoney(input.amount) || input.amount <= 0) return err('invalid_amount');
  if (!PAYMENT_METHODS.includes(input.method)) return err('invalid_input');
  if (input.amount > balance) return err('overpayment');
  const date = input.date ?? tx.today;
  if (!isDate(date)) return err('invalid_date');
  if (date > tx.today) return err('future_date');
  if (opts.notBefore && date < opts.notBefore) return err('invalid_date');
  const reference = clean(input.reference);
  return ok({
    id: tx.id('pay'),
    date,
    at: tx.now,
    amount: input.amount,
    method: input.method,
    ...(reference ? { reference } : {}),
    recordedBy: tx.userId,
  });
}

/** Append a payment to a payable / receivable and derive its settlement status. */
export function applyPayment<T extends { payments: Payment[]; paidAmount: Baisa }>(
  doc: T,
  payment: Payment,
  total: Baisa,
): T & { status: SettlementStatus } {
  const paidAmount = doc.paidAmount + payment.amount;
  return { ...doc, payments: [...doc.payments, payment], paidAmount, status: settlementStatus(total, paidAmount) };
}
