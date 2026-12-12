/**
 * Business rules — procurement, goods receipt and supplier payables (S42).
 * Each rule is a function of a `Tx`; `store.ts` exposes them as live actions.
 */
import { formatOMR, lineTotal, percentOf, roundBaisa } from '@/core/money';
import { err, ok, type Baisa, type ISODate, type Result } from '@/core/types';
import { dueDateFrom } from '../calc';
import { LEDGER } from '../ledger';
import { CAN } from '../permissions';
import type { Tx } from '../tx';
import type {
  Grn,
  GrnLine,
  GrnLineInput,
  PaymentInput,
  PurchaseLineInput,
  PurchaseOrder,
  PurchaseOrderInput,
  PurchaseOrderLine,
  PurchaseOrderStatus,
  Supplier,
  SupplierBill,
  SupplierInput,
  SupplierPrice,
} from '../types';
import { roundQty, unitFactor } from '../units';
import { applyPayment, buildPayment, clean, isDate, isMoney, isQty, moveStock, type PaymentError } from './shared';

const CATEGORIES = ['cement', 'steel', 'blocks', 'timber', 'aggregates', 'plumbing', 'electrical', 'paints', 'hardware'];

/* -------------------------------------------------------------------------- */
/*  Suppliers & price lists                                                   */
/* -------------------------------------------------------------------------- */

type SupplierError = 'forbidden' | 'not_found' | 'invalid_input';

function validSupplier(s: Pick<Supplier, 'name_ar' | 'name_en' | 'phone' | 'paymentTermsDays' | 'leadTimeDays' | 'categories'>): boolean {
  return (
    !!s.name_ar &&
    !!s.name_en &&
    !!s.phone &&
    Number.isInteger(s.paymentTermsDays) &&
    s.paymentTermsDays >= 0 &&
    s.paymentTermsDays <= 365 &&
    Number.isInteger(s.leadTimeDays) &&
    s.leadTimeDays >= 0 &&
    Array.isArray(s.categories) &&
    s.categories.every((c) => CATEGORIES.includes(c))
  );
}

export function addSupplier(tx: Tx, input: SupplierInput): Result<Supplier, Exclude<SupplierError, 'not_found'>> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const supplier: Supplier = {
    id: tx.id('sup'),
    name_ar: clean(input.name_ar),
    name_en: clean(input.name_en),
    address_ar: clean(input.address_ar),
    address_en: clean(input.address_en),
    phone: clean(input.phone),
    ...(clean(input.email) ? { email: clean(input.email) } : {}),
    ...(clean(input.contactName) ? { contactName: clean(input.contactName) } : {}),
    ...(clean(input.cr) ? { cr: clean(input.cr) } : {}),
    ...(clean(input.vatin) ? { vatin: clean(input.vatin) } : {}),
    vatRegistered: input.vatRegistered ?? true,
    paymentTermsDays: input.paymentTermsDays,
    categories: [...new Set(input.categories ?? [])],
    leadTimeDays: input.leadTimeDays,
    active: true,
    createdAt: tx.now,
  };
  if (!validSupplier(supplier)) return err('invalid_input');
  tx.add('suppliers', supplier);
  tx.log('create', 'supplier', supplier.name_en, {
    en: `Added supplier ${supplier.name_en} (${supplier.paymentTermsDays}-day terms)`,
    ar: `إضافة المورّد ${supplier.name_ar} (شروط السداد ${supplier.paymentTermsDays} يوماً)`,
  });
  return ok(supplier);
}

export type SupplierPatch = Partial<SupplierInput> & { active?: boolean };

export function updateSupplier(tx: Tx, supplierId: string, patch: SupplierPatch): Result<Supplier, SupplierError> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const current = tx.find('suppliers', supplierId);
  if (!current) return err('not_found');
  const text = <K extends 'name_ar' | 'name_en' | 'address_ar' | 'address_en' | 'phone'>(key: K) =>
    patch[key] !== undefined ? clean(patch[key]) : current[key];
  const next: Supplier = {
    ...current,
    name_ar: text('name_ar'),
    name_en: text('name_en'),
    address_ar: text('address_ar'),
    address_en: text('address_en'),
    phone: text('phone'),
    vatRegistered: patch.vatRegistered ?? current.vatRegistered,
    paymentTermsDays: patch.paymentTermsDays ?? current.paymentTermsDays,
    leadTimeDays: patch.leadTimeDays ?? current.leadTimeDays,
    categories: patch.categories ? [...new Set(patch.categories)] : current.categories,
    active: patch.active ?? current.active,
  };
  for (const key of ['email', 'contactName', 'cr', 'vatin'] as const) {
    if (patch[key] === undefined) continue;
    const value = clean(patch[key]);
    if (value) next[key] = value;
    else delete next[key];
  }
  if (!validSupplier(next)) return err('invalid_input');
  tx.put('suppliers', next);
  tx.log('update', 'supplier', next.name_en, {
    en: `Updated supplier ${next.name_en}`,
    ar: `تحديث بيانات المورّد ${next.name_ar}`,
  });
  return ok(next);
}

export const supplierPriceId = (supplierId: string, skuId: string): string => `${supplierId}:${skuId}`;

export function setSupplierPrice(
  tx: Tx,
  input: { supplierId: string; skuId: string; unitCost: Baisa; minOrderQty?: number; leadTimeDays?: number },
): Result<SupplierPrice, 'forbidden' | 'not_found' | 'invalid_amount' | 'invalid_input'> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const supplier = tx.find('suppliers', input.supplierId);
  const sku = tx.find('skus', input.skuId);
  if (!supplier || !sku) return err('not_found');
  if (!isMoney(input.unitCost) || input.unitCost <= 0) return err('invalid_amount');
  const minOrderQty = input.minOrderQty ?? 1;
  const leadTimeDays = input.leadTimeDays ?? supplier.leadTimeDays;
  if (!isQty(minOrderQty) || !Number.isInteger(leadTimeDays) || leadTimeDays < 0) return err('invalid_input');
  const price: SupplierPrice = {
    id: supplierPriceId(supplier.id, sku.id),
    supplierId: supplier.id,
    skuId: sku.id,
    unitCost: input.unitCost,
    minOrderQty,
    leadTimeDays,
    updatedAt: tx.today,
  };
  tx.put('supplierPrices', price);
  tx.log(
    'update',
    'supplier_price',
    `${sku.code} / ${supplier.name_en}`,
    {
      en: `Price of ${sku.code} from ${supplier.name_en} set to ${formatOMR(price.unitCost, 'en')} per ${sku.baseUnit}`,
      ar: `تحديد سعر الصنف ${sku.code} لدى ${supplier.name_ar} بمبلغ ${formatOMR(price.unitCost, 'ar')}`,
    },
    { sku: sku.code, unitCost: price.unitCost, leadTimeDays },
  );
  return ok(price);
}

export function removeSupplierPrice(
  tx: Tx,
  supplierId: string,
  skuId: string,
): Result<true, 'forbidden' | 'not_found'> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const id = supplierPriceId(supplierId, skuId);
  const price = tx.find('supplierPrices', id);
  if (!price) return err('not_found');
  const sku = tx.find('skus', skuId);
  const supplier = tx.find('suppliers', supplierId);
  tx.remove('supplierPrices', id);
  tx.log('delete', 'supplier_price', `${sku?.code ?? skuId} / ${supplier?.name_en ?? supplierId}`, {
    en: `Removed ${sku?.code ?? skuId} from the price list of ${supplier?.name_en ?? supplierId}`,
    ar: `حذف الصنف ${sku?.code ?? skuId} من قائمة أسعار ${supplier?.name_ar ?? supplierId}`,
  });
  return ok(true);
}

/* -------------------------------------------------------------------------- */
/*  Purchase orders                                                           */
/* -------------------------------------------------------------------------- */

type PoLineError = 'invalid_lines' | 'invalid_unit' | 'not_found';
type PoError = 'forbidden' | 'not_found' | 'supplier_inactive' | 'invalid_date' | 'invalid_status' | PoLineError;

function buildPoLines(tx: Tx, supplierId: string, inputs: readonly PurchaseLineInput[]): Result<PurchaseOrderLine[], PoLineError> {
  if (!Array.isArray(inputs) || inputs.length === 0) return err('invalid_lines');
  const lines: PurchaseOrderLine[] = [];
  for (const input of inputs) {
    const sku = tx.find('skus', input.skuId);
    if (!sku) return err('not_found');
    const factor = unitFactor(sku, input.unit);
    if (factor === undefined) return err('invalid_unit');
    const listed = tx.find('supplierPrices', supplierPriceId(supplierId, sku.id));
    const basePrice = listed?.unitCost ?? sku.lastPurchaseCost ?? sku.avgCost;
    const unitCost = input.unitCost ?? roundBaisa(basePrice * factor);
    if (!isQty(input.qty) || !isMoney(unitCost)) return err('invalid_lines');
    const qty = roundQty(input.qty);
    if (qty <= 0) return err('invalid_lines');
    lines.push({
      id: tx.id('pl'),
      skuId: sku.id,
      skuCode: sku.code,
      name_ar: sku.name_ar,
      name_en: sku.name_en,
      unit: input.unit,
      factor,
      qty,
      baseQty: roundQty(qty * factor),
      unitCost,
      amount: lineTotal(unitCost, qty),
      receivedQty: 0,
    });
  }
  return ok(lines);
}

function poMoney(tx: Tx, supplier: Supplier, lines: readonly PurchaseOrderLine[]): Pick<PurchaseOrder, 'subtotal' | 'vat' | 'total'> {
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const vat = supplier.vatRegistered ? percentOf(subtotal, tx.vat.ratePct) : 0;
  return { subtotal, vat, total: subtotal + vat };
}

export function createPurchaseOrder(tx: Tx, input: PurchaseOrderInput): Result<PurchaseOrder, Exclude<PoError, 'invalid_status'>> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const supplier = tx.find('suppliers', input?.supplierId);
  if (!supplier) return err('not_found');
  if (!supplier.active) return err('supplier_inactive');
  if (!isDate(input.expectedDate) || input.expectedDate < tx.today) return err('invalid_date');
  const lines = buildPoLines(tx, supplier.id, input.lines);
  if (!lines.ok) return lines;
  const order: PurchaseOrder = {
    id: tx.id('po'),
    number: tx.number('PO'),
    date: tx.today,
    supplierId: supplier.id,
    lines: lines.value,
    expectedDate: input.expectedDate,
    status: 'draft',
    ...poMoney(tx, supplier, lines.value),
    ...(clean(input.notes) ? { notes: clean(input.notes) } : {}),
    createdBy: tx.userId,
    createdAt: tx.now,
  };
  tx.add('purchaseOrders', order);
  tx.log(
    'create',
    'purchase_order',
    order.number,
    {
      en: `Drafted purchase order ${order.number} to ${supplier.name_en} (${formatOMR(order.subtotal, 'en')} net)`,
      ar: `إعداد أمر الشراء ${order.number} للمورّد ${supplier.name_ar} (${formatOMR(order.subtotal, 'ar')} قبل الضريبة)`,
    },
    { subtotal: order.subtotal, lines: order.lines.length },
  );
  return ok(order);
}

export function updatePurchaseOrder(tx: Tx, orderId: string, patch: Partial<PurchaseOrderInput>): Result<PurchaseOrder, PoError> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const current = tx.find('purchaseOrders', orderId);
  if (!current) return err('not_found');
  if (current.status !== 'draft') return err('invalid_status');
  const supplier = tx.find('suppliers', patch.supplierId ?? current.supplierId);
  if (!supplier) return err('not_found');
  if (!supplier.active) return err('supplier_inactive');
  const expectedDate = patch.expectedDate ?? current.expectedDate;
  if (!isDate(expectedDate) || expectedDate < current.date) return err('invalid_date');
  let lines = current.lines;
  if (patch.lines !== undefined) {
    const built = buildPoLines(tx, supplier.id, patch.lines);
    if (!built.ok) return built;
    lines = built.value;
  }
  const next: PurchaseOrder = { ...current, supplierId: supplier.id, expectedDate, lines, ...poMoney(tx, supplier, lines) };
  if (patch.notes !== undefined) {
    if (clean(patch.notes)) next.notes = clean(patch.notes);
    else delete next.notes;
  }
  tx.put('purchaseOrders', next);
  tx.log(
    'update',
    'purchase_order',
    next.number,
    {
      en: `Revised purchase order ${next.number} (${formatOMR(next.subtotal, 'en')} net)`,
      ar: `تعديل أمر الشراء ${next.number} (${formatOMR(next.subtotal, 'ar')} قبل الضريبة)`,
    },
    { subtotal: next.subtotal },
  );
  return ok(next);
}

type PoFlowError = 'forbidden' | 'not_found' | 'invalid_status';

export function submitPurchaseOrder(tx: Tx, orderId: string): Result<PurchaseOrder, PoFlowError> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const current = tx.find('purchaseOrders', orderId);
  if (!current) return err('not_found');
  if (current.status !== 'draft') return err('invalid_status');
  const next: PurchaseOrder = { ...current, status: 'pending_approval', submittedAt: tx.now };
  tx.put('purchaseOrders', next);
  tx.log('status', 'purchase_order', next.number, {
    en: `Submitted purchase order ${next.number} for approval (${formatOMR(next.subtotal, 'en')} net)`,
    ar: `إرسال أمر الشراء ${next.number} للاعتماد (${formatOMR(next.subtotal, 'ar')} قبل الضريبة)`,
  });
  return ok(next);
}

export function approvePurchaseOrder(tx: Tx, orderId: string): Result<PurchaseOrder, PoFlowError> {
  if (!tx.can(CAN.approvePurchase)) return err('forbidden');
  const current = tx.find('purchaseOrders', orderId);
  if (!current) return err('not_found');
  if (current.status !== 'pending_approval') return err('invalid_status');
  const next: PurchaseOrder = { ...current, status: 'approved', approvedBy: tx.userId, approvedAt: tx.now };
  tx.put('purchaseOrders', next);
  tx.log(
    'approve',
    'purchase_order',
    next.number,
    {
      en: `Approved purchase order ${next.number} (${formatOMR(next.subtotal, 'en')} net)`,
      ar: `اعتماد أمر الشراء ${next.number} (${formatOMR(next.subtotal, 'ar')} قبل الضريبة)`,
    },
    { subtotal: next.subtotal },
  );
  return ok(next);
}

export function rejectPurchaseOrder(
  tx: Tx,
  orderId: string,
  reason: string,
): Result<PurchaseOrder, PoFlowError | 'reason_required'> {
  if (!tx.can(CAN.approvePurchase)) return err('forbidden');
  const current = tx.find('purchaseOrders', orderId);
  if (!current) return err('not_found');
  if (current.status !== 'pending_approval') return err('invalid_status');
  if (!clean(reason)) return err('reason_required');
  const next: PurchaseOrder = {
    ...current,
    status: 'cancelled',
    rejectedBy: tx.userId,
    rejectionReason: clean(reason),
    cancelledAt: tx.now,
  };
  tx.put('purchaseOrders', next);
  tx.log('reject', 'purchase_order', next.number, {
    en: `Rejected purchase order ${next.number} — ${clean(reason)}`,
    ar: `رفض أمر الشراء ${next.number} — ${clean(reason)}`,
  });
  return ok(next);
}

export function cancelPurchaseOrder(
  tx: Tx,
  orderId: string,
  reason: string,
): Result<PurchaseOrder, PoFlowError | 'reason_required'> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const current = tx.find('purchaseOrders', orderId);
  if (!current) return err('not_found');
  const cancellable: PurchaseOrderStatus[] = ['draft', 'pending_approval', 'approved'];
  if (!cancellable.includes(current.status)) return err('invalid_status');
  if (!clean(reason)) return err('reason_required');
  const next: PurchaseOrder = { ...current, status: 'cancelled', cancelledAt: tx.now, cancelledReason: clean(reason) };
  tx.put('purchaseOrders', next);
  tx.log('status', 'purchase_order', next.number, {
    en: `Cancelled purchase order ${next.number} — ${clean(reason)}`,
    ar: `إلغاء أمر الشراء ${next.number} — ${clean(reason)}`,
  });
  return ok(next);
}

export function closePurchaseOrder(
  tx: Tx,
  orderId: string,
  reason: string,
): Result<PurchaseOrder, PoFlowError | 'reason_required'> {
  if (!tx.can(CAN.purchase)) return err('forbidden');
  const current = tx.find('purchaseOrders', orderId);
  if (!current) return err('not_found');
  if (current.status !== 'partially_received') return err('invalid_status');
  if (!clean(reason)) return err('reason_required');
  const next: PurchaseOrder = { ...current, status: 'received', shortCloseReason: clean(reason) };
  tx.put('purchaseOrders', next);
  tx.log('status', 'purchase_order', next.number, {
    en: `Closed purchase order ${next.number} with the undelivered balance dropped — ${clean(reason)}`,
    ar: `إقفال أمر الشراء ${next.number} مع إسقاط الكميات غير المستلمة — ${clean(reason)}`,
  });
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Goods receipt & payables                                                  */
/* -------------------------------------------------------------------------- */

export function receiveGoods(
  tx: Tx,
  orderId: string,
  lines: readonly GrnLineInput[],
  receipt: { supplierInvoiceNo: string; date?: ISODate; notes?: string },
): Result<
  Grn,
  | 'forbidden'
  | 'not_found'
  | 'invalid_status'
  | 'invalid_lines'
  | 'exceeds_outstanding'
  | 'supplier_invoice_required'
  | 'invalid_date'
  | 'future_date'
> {
  if (!tx.can(CAN.receiveGoods)) return err('forbidden');
  const order = tx.find('purchaseOrders', orderId);
  if (!order) return err('not_found');
  if (order.status !== 'approved' && order.status !== 'partially_received') return err('invalid_status');
  const supplier = tx.find('suppliers', order.supplierId);
  if (!supplier) return err('not_found');
  if (!Array.isArray(lines) || lines.length === 0) return err('invalid_lines');
  const supplierInvoiceNo = clean(receipt?.supplierInvoiceNo);
  if (!supplierInvoiceNo) return err('supplier_invoice_required');
  const date = receipt.date ?? tx.today;
  if (!isDate(date) || date < order.date) return err('invalid_date');
  if (date > tx.today) return err('future_date');

  const seen = new Set<string>();
  const picked: { line: PurchaseOrderLine; qty: number }[] = [];
  for (const input of lines) {
    const line = order.lines.find((l) => l.id === input.lineId);
    if (!line || seen.has(input.lineId) || !isQty(input.qty)) return err('invalid_lines');
    seen.add(input.lineId);
    const qty = roundQty(input.qty);
    if (qty <= 0) return err('invalid_lines');
    if (qty > roundQty(line.qty - line.receivedQty) + 1e-6) return err('exceeds_outstanding');
    picked.push({ line, qty });
  }

  const id = tx.id('grn');
  const number = tx.number('GRN');
  const billId = tx.id('bill');
  const grnLines: GrnLine[] = [];
  for (const { line, qty } of picked) {
    const amount = lineTotal(line.unitCost, qty);
    const baseQty = roundQty(qty * line.factor);
    const { before, after } = moveStock(tx, line.skuId, {
      qty: baseQty,
      type: 'grn',
      value: amount,
      ref: number,
      refType: 'grn',
      refId: id,
      date,
      supplierId: supplier.id,
    });
    grnLines.push({
      orderLineId: line.id,
      skuId: line.skuId,
      skuCode: line.skuCode,
      name_ar: line.name_ar,
      name_en: line.name_en,
      unit: line.unit,
      qty,
      baseQty,
      unitCost: line.unitCost,
      amount,
      stockBefore: before.stockQty,
      stockAfter: after.stockQty,
      avgCostBefore: before.avgCost,
      avgCostAfter: after.avgCost,
    });
  }
  const net = grnLines.reduce((s, l) => s + l.amount, 0);
  const vat = supplier.vatRegistered ? percentOf(net, tx.vat.ratePct) : 0;
  const grn: Grn = {
    id,
    number,
    purchaseOrderId: order.id,
    supplierId: supplier.id,
    date,
    receivedAt: tx.now,
    supplierInvoiceNo,
    lines: grnLines,
    net,
    vat,
    total: net + vat,
    billId,
    receivedBy: tx.userId,
    ...(clean(receipt.notes) ? { notes: clean(receipt.notes) } : {}),
  };
  tx.add('grns', grn);
  const bill: SupplierBill = {
    id: billId,
    number: tx.number('BILL'),
    supplierId: supplier.id,
    grnId: id,
    purchaseOrderId: order.id,
    supplierInvoiceNo,
    date,
    dueDate: dueDateFrom(date, supplier.paymentTermsDays),
    net,
    vat,
    total: net + vat,
    payments: [],
    paidAmount: 0,
    status: net + vat === 0 ? 'paid' : 'unpaid',
  };
  tx.add('supplierBills', bill);
  const orderLines = order.lines.map((l) => {
    const got = picked.find((p) => p.line.id === l.id);
    return got ? { ...l, receivedQty: roundQty(l.receivedQty + got.qty) } : l;
  });
  const complete = orderLines.every((l) => l.receivedQty + 1e-6 >= l.qty);
  tx.put('purchaseOrders', { ...order, lines: orderLines, status: complete ? 'received' : 'partially_received' });
  // Stock purchases are not P&L — only the recoverable input VAT is posted.
  tx.post({
    date,
    category: LEDGER.PURCHASE_VAT,
    amount: 0,
    vat,
    ref: number,
    refType: 'grn',
    memo_en: `Input VAT — ${supplier.name_en}, invoice ${supplierInvoiceNo}`,
    memo_ar: `ضريبة المدخلات — ${supplier.name_ar}، فاتورة ${supplierInvoiceNo}`,
  });
  tx.log(
    'stock',
    'grn',
    number,
    {
      en: `Received goods ${number} against ${order.number} from ${supplier.name_en} (${formatOMR(net, 'en')} net, invoice ${supplierInvoiceNo})`,
      ar: `استلام بضاعة ${number} على أمر الشراء ${order.number} من ${supplier.name_ar} (${formatOMR(net, 'ar')} قبل الضريبة، فاتورة ${supplierInvoiceNo})`,
    },
    { order: order.number, net, vat, bill: bill.number, lines: grnLines.length },
  );
  return ok(grn);
}

export function recordSupplierPayment(
  tx: Tx,
  billId: string,
  input: PaymentInput,
): Result<SupplierBill, 'forbidden' | 'not_found' | 'invalid_status' | PaymentError> {
  if (!tx.can(CAN.paySuppliers)) return err('forbidden');
  const bill = tx.find('supplierBills', billId);
  if (!bill) return err('not_found');
  if (bill.status === 'paid') return err('invalid_status');
  const payment = buildPayment(tx, input, bill.total - bill.paidAmount, { notBefore: bill.date });
  if (!payment.ok) return payment;
  const next: SupplierBill = applyPayment(bill, payment.value, bill.total);
  tx.put('supplierBills', next);
  const supplier = tx.find('suppliers', bill.supplierId);
  tx.log(
    'payment',
    'supplier_bill',
    bill.number,
    {
      en: `Paid ${formatOMR(payment.value.amount, 'en')} to ${supplier?.name_en ?? bill.supplierId} against ${bill.number}; balance ${formatOMR(next.total - next.paidAmount, 'en')}`,
      ar: `سداد ${formatOMR(payment.value.amount, 'ar')} للمورّد ${supplier?.name_ar ?? bill.supplierId} عن ${bill.number}؛ الرصيد ${formatOMR(next.total - next.paidAmount, 'ar')}`,
    },
    { amount: payment.value.amount, method: payment.value.method, balance: next.total - next.paidAmount },
  );
  return ok(next);
}
