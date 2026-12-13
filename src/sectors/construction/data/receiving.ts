/**
 * Preview of a goods receipt — what `receiveGoods` would record for a set of quantities, before it is posted:
 * the GRN lines with stock and moving-average cost before / after, the value of the receipt with input VAT, the
 * due date of the supplier bill it raises and whether it completes the order. Pure; the "Receive goods" form
 * renders this instead of doing arithmetic of its own.
 */
import { todayISO } from '@/core/date';
import { lineTotal } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import { dueDateFrom, movingAverageCost, purchaseTotals } from './calc';
import type { ConstructionData, GrnLine, GrnLineInput, PurchaseOrder, PurchaseOrderLine, Sku, Supplier, VatSetting } from './types';
import { roundQty } from './units';
import { isQty } from './validate';

/** Why `receiveGoods` would refuse a line. */
export type GoodsReceiptLineError = 'invalid_lines' | 'exceeds_outstanding';

export interface GoodsReceiptPreviewLine {
  input: GrnLineInput;
  /** The purchase-order line the quantity is received against. */
  orderLine?: PurchaseOrderLine;
  sku?: Sku;
  /** Still to arrive on the order line before this receipt, in the line's unit. */
  outstanding: number;
  /** What the GRN line would record: quantity, value, stock and moving-average cost before / after. */
  line?: Pick<GrnLine, 'qty' | 'baseQty' | 'unitCost' | 'amount' | 'stockBefore' | 'stockAfter' | 'avgCostBefore' | 'avgCostAfter'>;
  error?: GoodsReceiptLineError;
}

export interface GoodsReceiptPreview {
  order?: PurchaseOrder;
  supplier?: Supplier;
  /** The order can be received against (approved or partially received). */
  receivable: boolean;
  lines: GoodsReceiptPreviewLine[];
  /** Net value, input VAT (VAT-registered suppliers only) and total of the valid lines — the supplier bill. */
  net: Baisa;
  vat: Baisa;
  total: Baisa;
  /** Due date of the supplier bill: the receipt date plus the supplier's payment terms. */
  billDueDate?: ISODate;
  /** Every line of the order would be fully received, so the order becomes `received`. */
  completesOrder: boolean;
  /** First reason `receiveGoods` would refuse these lines (`invalid_lines` also when there are none). */
  lineError?: GoodsReceiptLineError;
}

/**
 * What receiving `lines` (quantities in each order line's unit) against a purchase order would do. Lines are
 * applied in order, exactly as the action does, so two lines of the same SKU see each other's stock.
 */
export function previewGoodsReceipt(
  data: Pick<ConstructionData, 'purchaseOrders' | 'suppliers' | 'skus'>,
  orderId: string,
  lines: readonly GrnLineInput[],
  vat: VatSetting,
  date: ISODate = todayISO(),
): GoodsReceiptPreview {
  const order = data.purchaseOrders.find((o) => o.id === orderId);
  const supplier = order ? data.suppliers.find((s) => s.id === order.supplierId) : undefined;
  const receivable = order?.status === 'approved' || order?.status === 'partially_received';
  let lineError: GoodsReceiptLineError | undefined = lines.length === 0 ? 'invalid_lines' : undefined;

  // Stock and average cost as the receipt progresses, per SKU.
  const running = new Map<string, { stockQty: number; avgCost: Baisa }>();
  const seen = new Set<string>();
  const received = new Map<string, number>();
  const rows = lines.map((input): GoodsReceiptPreviewLine => {
    const orderLine = order?.lines.find((l) => l.id === input?.lineId);
    const sku = orderLine ? data.skus.find((s) => s.id === orderLine.skuId) : undefined;
    const outstanding = orderLine ? roundQty(orderLine.qty - orderLine.receivedQty) : 0;
    const base = { input, ...(orderLine ? { orderLine } : {}), ...(sku ? { sku } : {}), outstanding };
    const refuse = (error: GoodsReceiptLineError): GoodsReceiptPreviewLine => {
      lineError ??= error;
      return { ...base, error };
    };
    if (!orderLine || !sku || seen.has(input.lineId) || !isQty(input.qty)) return refuse('invalid_lines');
    seen.add(input.lineId);
    const qty = roundQty(input.qty);
    if (qty <= 0) return refuse('invalid_lines');
    if (qty > outstanding + 1e-6) return refuse('exceeds_outstanding');
    const amount = lineTotal(orderLine.unitCost, qty);
    const baseQty = roundQty(qty * orderLine.factor);
    const before = running.get(sku.id) ?? { stockQty: sku.stockQty, avgCost: sku.avgCost };
    const after = {
      stockQty: roundQty(before.stockQty + baseQty),
      avgCost: movingAverageCost(before.stockQty, before.avgCost, baseQty, amount),
    };
    running.set(sku.id, after);
    received.set(orderLine.id, qty);
    return {
      ...base,
      line: {
        qty,
        baseQty,
        unitCost: orderLine.unitCost,
        amount,
        stockBefore: before.stockQty,
        stockAfter: after.stockQty,
        avgCostBefore: before.avgCost,
        avgCostAfter: after.avgCost,
      },
    };
  });

  const money = purchaseTotals(rows.flatMap((row) => (row.line ? [row.line] : [])), supplier?.vatRegistered ?? false, vat);
  const completesOrder =
    !!order && !lineError && order.lines.every((l) => roundQty(l.receivedQty + (received.get(l.id) ?? 0)) + 1e-6 >= l.qty);
  return {
    ...(order ? { order } : {}),
    ...(supplier ? { supplier } : {}),
    receivable,
    lines: rows,
    net: money.subtotal,
    vat: money.vat,
    total: money.total,
    ...(supplier ? { billDueDate: dueDateFrom(date, supplier.paymentTermsDays) } : {}),
    completesOrder,
    ...(lineError ? { lineError } : {}),
  };
}
