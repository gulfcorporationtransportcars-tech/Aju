/** Building blocks shared by the business rules (internal). */
import { computeTotals, roundBaisa, type DocumentTotals } from '@/core/money';
import { err, ok, type Baisa, type ISODate, type ISODateTime, type Result } from '@/core/types';
import { lineAmount, settlementStatus } from '../calc';
import type { Tx, VatConfig } from '../tx';
import type {
  InsufficientStockError,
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
import { roundQty, unitFactor, unitPriceFor } from '../units';

/* ------------------------------- validation ------------------------------- */

/** A non-negative integer number of baisa. */
export const isMoney = (value: unknown): value is Baisa =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** A positive finite quantity. */
export const isQty = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

export const isPct = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;

export const isDate = (value: unknown): value is ISODate =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export const clean = (value: string | undefined | null): string => (value ?? '').trim();

const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'card', 'bank_transfer', 'cheque'];

/* --------------------------------- stock ---------------------------------- */

const STOCK_EPSILON = 1e-6;

/** Add required base quantities per SKU. */
export function addNeed(needs: Map<string, number>, skuId: string, baseQty: number): void {
  needs.set(skuId, roundQty((needs.get(skuId) ?? 0) + baseQty));
}

/** First SKU whose stock on hand does not cover what the document needs, as an error code. */
export function stockShortfall(tx: Tx, needs: Map<string, number>): InsufficientStockError | null {
  for (const [skuId, required] of needs) {
    const sku = tx.find('skus', skuId);
    if (!sku || sku.stockQty + STOCK_EPSILON < required) return `insufficient_stock:${sku?.code ?? skuId}`;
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
    avgCost =
      before.stockQty > STOCK_EPSILON && stockQty > 0
        ? roundBaisa((before.stockQty * before.avgCost + value) / stockQty)
        : roundBaisa(value / move.qty);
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

export type LineError = 'invalid_lines' | 'invalid_unit' | 'not_found' | 'sku_inactive';

/** Validate and price the lines of a quotation / order / counter sale. */
export function buildSalesLines(tx: Tx, inputs: readonly SalesLineInput[], tier: PriceTier): Result<SalesLine[], LineError> {
  if (!Array.isArray(inputs) || inputs.length === 0) return err('invalid_lines');
  const lines: SalesLine[] = [];
  for (const input of inputs) {
    const sku = tx.find('skus', input.skuId);
    if (!sku) return err('not_found');
    if (!sku.active) return err('sku_inactive');
    const factor = unitFactor(sku, input.unit);
    if (factor === undefined) return err('invalid_unit');
    const discountPct = input.discountPct ?? 0;
    const unitPrice = input.unitPrice ?? unitPriceFor(sku, input.unit, tier);
    if (!isQty(input.qty) || !isPct(discountPct) || !isMoney(unitPrice)) return err('invalid_lines');
    const qty = roundQty(input.qty);
    if (qty <= 0) return err('invalid_lines');
    lines.push({
      id: tx.id('ln'),
      skuId: sku.id,
      skuCode: sku.code,
      name_ar: sku.name_ar,
      name_en: sku.name_en,
      unit: input.unit,
      factor,
      qty,
      baseQty: roundQty(qty * factor),
      unitPrice,
      discountPct,
      amount: lineAmount(unitPrice, qty, discountPct),
      vatable: sku.vatable,
    });
  }
  return ok(lines);
}

/** Document totals at the VAT configuration in force. */
export function totalsOf(lines: readonly Pick<SalesLine, 'amount' | 'vatable'>[], vat: VatConfig): DocumentTotals {
  return computeTotals(
    lines.map((l) => ({ amount: l.amount, vatable: l.vatable })),
    { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct },
  );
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
