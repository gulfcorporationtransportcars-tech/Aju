/** Kitchen inventory rules: ingredients, supplier restock invoices, wastage, stock counts, expired lots. */
import { addDays } from '@/core/date';
import { percentOf } from '@/core/money';
import { err, ok, type Baisa, type Result } from '@/core/types';
import type {
  DiscardError,
  IngredientError,
  RestockError,
  RestockPaymentError,
  StockAdjustError,
  WastageError,
} from '../errors';
import { LEDGER, REF_TYPES } from '../ledger';
import { costMilliFromPack, ingredientCost, movingAverageCostMilli, resolveSize, roundQty } from '../pricing';
import { bookQty, countStock, expiredLots, portionUsage, receiveStock, type Usage } from '../stock';
import type { Tx } from '../tx';
import {
  INGREDIENT_CATEGORIES,
  INGREDIENT_UNITS,
  RESTOCK_PAYMENT_METHODS,
  WASTAGE_REASONS,
  type Ingredient,
  type IngredientInput,
  type IngredientPatch,
  type RestockInput,
  type RestockInvoice,
  type RestockLine,
  type RestockPaymentInput,
  type RestockPaymentMethod,
  type StockAdjustmentInput,
  type StockBatch,
  type StockItem,
  type WastageComponent,
  type WastageEntry,
  type WastageInput,
  type WastageReason,
} from '../types';
import { bilingual, clean, isISODate, isMoney, isNonNegative, isPositive, isPositiveMoney, moneyText, pair, summary } from './shared';
import { writeOffUsage } from './stockops';

const UNIT_TEXT = { g: { en: 'g', ar: 'غ' }, ml: { en: 'ml', ar: 'مل' }, pcs: { en: 'pcs', ar: 'حبة' } } as const;

const nameOf = (ingredient: Ingredient) => ({ en: ingredient.name_en, ar: ingredient.name_ar });
const qtyText = (qty: number, ingredient: Ingredient) => ({
  en: `${qty} ${UNIT_TEXT[ingredient.unit].en}`,
  ar: `${qty} ${UNIT_TEXT[ingredient.unit].ar}`,
});

/* ------------------------------- ingredients ------------------------------ */

/** Add an ingredient to the shared catalogue, with a zero stock row in the active branch. */
export function addIngredient(tx: Tx, input: IngredientInput): Result<Ingredient, IngredientError> {
  if (!tx.can('inventory')) return err('forbidden');
  const name = pair(input.name_ar, input.name_en);
  if (!name.en) return err('name_required');
  if (!INGREDIENT_UNITS.includes(input.unit)) return err('invalid_unit');
  if (!INGREDIENT_CATEGORIES.includes(input.category)) return err('invalid_category');
  if (!isPositive(input.packQty)) return err('invalid_qty');
  if (input.minQty !== undefined && !isNonNegative(input.minQty)) return err('invalid_qty');
  if (input.shelfLifeDays !== undefined && !isPositive(input.shelfLifeDays)) return err('invalid_qty');
  if (input.packCost !== undefined && !isMoney(input.packCost)) return err('invalid_amount');
  const taken = (value: string) => value.trim().toLowerCase();
  if (tx.data.ingredients.some((i) => taken(i.name_en) === taken(name.en) || taken(i.name_ar) === taken(name.ar))) {
    return err('duplicate_ingredient');
  }
  const pack = pair(input.pack_ar, input.pack_en, 40);
  const ingredient: Ingredient = {
    id: tx.id('ing'),
    name_ar: name.ar,
    name_en: name.en,
    unit: input.unit,
    category: input.category,
    perishable: input.perishable ?? false,
    packQty: input.packQty,
    pack_ar: pack.ar,
    pack_en: pack.en,
    active: true,
  };
  if (input.shelfLifeDays !== undefined) ingredient.shelfLifeDays = Math.round(input.shelfLifeDays);
  tx.put('ingredients', ingredient);
  tx.putStock({
    branchId: tx.data.activeBranchId,
    ingredientId: ingredient.id,
    stockQty: 0,
    minQty: input.minQty ?? 0,
    costMilli: costMilliFromPack(input.packCost ?? 0, input.packQty),
    batches: [],
  });
  tx.audit('create', 'ingredient', ingredient.id, summary('Added ingredient {name}', 'إضافة المادة الخام {name}', { name: nameOf(ingredient) }));
  return ok(ingredient);
}

/** Change an ingredient's catalogue details, or its reorder point in the active branch. */
export function updateIngredient(tx: Tx, id: string, patch: IngredientPatch): Result<Ingredient, IngredientError> {
  if (!tx.can('inventory')) return err('forbidden');
  const current = tx.data.ingredients.find((i) => i.id === id);
  if (!current) return err('ingredient_not_found');
  const name = pair(patch.name_ar ?? current.name_ar, patch.name_en ?? current.name_en);
  if (!name.en) return err('name_required');
  if (patch.category !== undefined && !INGREDIENT_CATEGORIES.includes(patch.category)) return err('invalid_category');
  if (patch.packQty !== undefined && !isPositive(patch.packQty)) return err('invalid_qty');
  if (patch.minQty !== undefined && !isNonNegative(patch.minQty)) return err('invalid_qty');
  if (patch.shelfLifeDays !== undefined && !isPositive(patch.shelfLifeDays)) return err('invalid_qty');
  const taken = (value: string) => value.trim().toLowerCase();
  if (tx.data.ingredients.some((i) => i.id !== id && (taken(i.name_en) === taken(name.en) || taken(i.name_ar) === taken(name.ar)))) {
    return err('duplicate_ingredient');
  }
  const pack = pair(patch.pack_ar ?? current.pack_ar, patch.pack_en ?? current.pack_en, 40);
  const next: Ingredient = {
    ...current,
    name_ar: name.ar,
    name_en: name.en,
    category: patch.category ?? current.category,
    perishable: patch.perishable ?? current.perishable,
    packQty: patch.packQty ?? current.packQty,
    pack_ar: pack.ar,
    pack_en: pack.en,
    active: patch.active ?? current.active,
  };
  if (patch.shelfLifeDays !== undefined) next.shelfLifeDays = Math.round(patch.shelfLifeDays);
  tx.put('ingredients', next);
  if (patch.minQty !== undefined) tx.putStock({ ...tx.stock(tx.data.activeBranchId, id), minQty: patch.minQty });
  tx.audit('update', 'ingredient', next.id, summary('Updated ingredient {name}', 'تحديث المادة الخام {name}', { name: nameOf(next) }));
  return ok(next);
}

/* --------------------------------- restock -------------------------------- */

/**
 * Receive a supplier delivery into the active branch: every line adds a lot
 * to stock and re-averages the ingredient's cost rate; the invoice is
 * recorded (optionally as settled) and its input VAT is posted to the ledger.
 * The purchase itself reaches the P&L later, as cost of goods or wastage.
 */
export function receiveRestock(tx: Tx, input: RestockInput): Result<RestockInvoice, RestockError> {
  if (!tx.can('receiving')) return err('forbidden');
  // The kitchen records what arrived; paying the supplier at the door is the manager's.
  if (input.paid && !tx.can('inventory')) return err('forbidden');
  const supplier = bilingual(input.supplier);
  if (!supplier.en) return err('supplier_required');
  const supplierInvoiceNo = clean(input.supplierInvoiceNo, 40);
  if (!supplierInvoiceNo) return err('invoice_no_required');
  if (!isISODate(input.date) || input.date > tx.today) return err('invalid_date');
  if (!Array.isArray(input.lines) || input.lines.length === 0) return err('lines_required');
  const branchId = tx.data.activeBranchId;
  if (
    tx.data.restocks.some(
      (r) =>
        r.branchId === branchId &&
        r.supplierInvoiceNo.toLowerCase() === supplierInvoiceNo.toLowerCase() &&
        r.supplierName_en.toLowerCase() === supplier.en.toLowerCase(),
    )
  ) {
    return err('duplicate_invoice');
  }
  let method: RestockPaymentMethod | null = null;
  if (input.paid === true) method = 'cash';
  else if (typeof input.paid === 'string') {
    if (!RESTOCK_PAYMENT_METHODS.includes(input.paid)) return err('invalid_method');
    method = input.paid;
  }
  for (const line of input.lines) {
    if (!tx.data.ingredients.some((i) => i.id === line.ingredientId)) return err('ingredient_not_found');
    if (!isPositive(line.qty)) return err('invalid_qty');
    if (!isMoney(line.packCost)) return err('invalid_amount');
    if (line.expiryDate !== undefined && (!isISODate(line.expiryDate) || line.expiryDate < input.date)) return err('invalid_date');
  }

  const number = tx.nextNumber('RST');
  const lines: RestockLine[] = [];
  let net: Baisa = 0;
  for (const line of input.lines) {
    const ingredient = tx.data.ingredients.find((i) => i.id === line.ingredientId)!;
    const row = tx.stock(branchId, ingredient.id);
    const qty = roundQty(line.qty);
    const expiryDate =
      line.expiryDate ?? (ingredient.perishable && ingredient.shelfLifeDays ? addDays(input.date, ingredient.shelfLifeDays) : undefined);
    const batch: StockBatch = { id: tx.id('bat'), qty, receivedAt: input.date, invoiceNo: number };
    if (expiryDate) batch.expiryDate = expiryDate;
    tx.putStock({
      ...receiveStock(row, batch),
      costMilli: movingAverageCostMilli(row.stockQty, row.costMilli, qty, line.packCost),
    });
    const stored: RestockLine = { ingredientId: ingredient.id, qty, packCost: line.packCost, costMilli: costMilliFromPack(line.packCost, qty) };
    if (expiryDate) stored.expiryDate = expiryDate;
    lines.push(stored);
    net += line.packCost;
  }
  const vat = (input.vatable ?? true) && tx.vat.vatEnabled ? percentOf(net, tx.vat.ratePct) : 0;
  const total = net + vat;
  const invoice: RestockInvoice = {
    id: tx.id('rst'),
    number,
    branchId,
    supplierName_ar: supplier.ar,
    supplierName_en: supplier.en,
    supplierInvoiceNo,
    date: input.date,
    lines,
    net,
    vat,
    total,
    paymentStatus: method && total > 0 ? 'paid' : total > 0 ? 'unpaid' : 'paid',
    payments: method && total > 0 ? [{ id: tx.id('rpy'), date: input.date, amount: total, method, by: tx.userId }] : [],
    receivedBy: tx.userId,
    createdAt: tx.now,
  };
  tx.put('restocks', invoice);
  tx.post({
    date: input.date,
    category: LEDGER.STOCK_PURCHASES,
    amount: 0,
    vat,
    ref: number,
    refType: REF_TYPES.restock,
    dimension: branchId,
    memo_en: `Input VAT on ${supplier.en} invoice ${supplierInvoiceNo}`,
    memo_ar: `ضريبة المدخلات على فاتورة ${supplier.ar} رقم ${supplierInvoiceNo}`,
  });
  tx.audit(
    'stock',
    'restock_invoice',
    number,
    summary('Received {lines} items from {supplier} (invoice {invoice}): {total}', 'استلام {lines} أصناف من {supplier} (فاتورة {invoice}): {total}', {
      lines: lines.length,
      supplier: { en: supplier.en, ar: supplier.ar },
      invoice: supplierInvoiceNo,
      total: moneyText(total),
    }),
    { net, vat, total, paid: !!method },
  );
  return ok(invoice);
}

/** Record a payment to the supplier of a restock invoice. */
export function payRestockInvoice(tx: Tx, id: string, input: RestockPaymentInput): Result<RestockInvoice, RestockPaymentError> {
  if (!tx.can('inventory')) return err('forbidden');
  const invoice = tx.data.restocks.find((r) => r.id === id);
  if (!invoice) return err('invoice_not_found');
  if (!isPositiveMoney(input.amount)) return err('invalid_amount');
  if (!RESTOCK_PAYMENT_METHODS.includes(input.method)) return err('invalid_method');
  const date = input.date ?? tx.today;
  if (!isISODate(date) || date > tx.today) return err('invalid_date');
  const paid = invoice.payments.reduce((sum, p) => sum + p.amount, 0);
  if (input.amount > invoice.total - paid) return err('exceeds_balance');
  const reference = clean(input.reference, 60);
  const next: RestockInvoice = {
    ...invoice,
    payments: [
      ...invoice.payments,
      { id: tx.id('rpy'), date, amount: input.amount, method: input.method, by: tx.userId, ...(reference ? { reference } : {}) },
    ],
    paymentStatus: paid + input.amount >= invoice.total ? 'paid' : 'partial',
  };
  tx.put('restocks', next);
  tx.audit(
    'payment',
    'restock_invoice',
    invoice.number,
    summary('Paid {amount} to {supplier} for {invoice}', 'سداد {amount} إلى {supplier} عن {invoice}', {
      amount: moneyText(input.amount),
      supplier: { en: invoice.supplierName_en, ar: invoice.supplierName_ar },
      invoice: invoice.number,
    }),
    { amount: input.amount, method: input.method, balance: invoice.total - paid - input.amount },
  );
  return ok(next);
}

/* --------------------------------- wastage -------------------------------- */

const REASON_TEXT: Record<WastageReason, { en: string; ar: string }> = {
  expired: { en: 'expired', ar: 'منتهي الصلاحية' },
  spoiled: { en: 'spoiled', ar: 'تالف' },
  overcooked: { en: 'overcooked', ar: 'احترق أثناء الطهي' },
  dropped: { en: 'dropped', ar: 'سقط' },
  returned: { en: 'returned by guest', ar: 'مرتجع من الزبون' },
  staff_meal: { en: 'staff meal', ar: 'وجبة موظفين' },
  other: { en: 'other', ar: 'سبب آخر' },
};

/** Store a wastage entry whose stock has already been written off, post its cost and audit it. */
function recordWastage(
  tx: Tx,
  entry: Omit<WastageEntry, 'id' | 'number' | 'branchId' | 'at' | 'by'>,
  what: { en: string; ar: string },
): WastageEntry {
  const stored: WastageEntry = {
    id: tx.id('wst'),
    number: tx.nextNumber('WST'),
    branchId: tx.data.activeBranchId,
    at: tx.now,
    by: tx.userId,
    ...entry,
  };
  tx.put('wastage', stored);
  tx.post({
    category: LEDGER.WASTAGE,
    amount: stored.cost,
    ref: stored.number,
    refType: REF_TYPES.wastage,
    dimension: stored.branchId,
    memo_en: `${what.en} (${REASON_TEXT[stored.reason].en})`,
    memo_ar: `${what.ar} (${REASON_TEXT[stored.reason].ar})`,
  });
  tx.audit(
    'stock',
    'wastage',
    stored.number,
    summary('Wastage: {what} ({reason}), cost {cost}', 'هدر: {what} ({reason})، التكلفة {cost}', {
      what,
      reason: REASON_TEXT[stored.reason],
      cost: moneyText(stored.cost),
    }),
    { cost: stored.cost, reason: stored.reason },
  );
  return stored;
}

/**
 * Log wastage of an ingredient (in base units) or of a prepared menu item (in
 * portions — exploded through its recipe). Stock is deducted
 * first-expiry-first-out, the cost is computed at the current cost rates and
 * posted to wastage.
 *
 * An ingredient cannot be written off beyond what the records hold
 * (`insufficient_stock` — run a stock count first). A prepared dish is never
 * refused: it was cooked, so like a sale it carries any shortfall on the
 * stock rows until the next delivery or count.
 */
export function logWastage(tx: Tx, input: WastageInput): Result<WastageEntry, WastageError> {
  if (!tx.can('wastage')) return err('forbidden');
  if (!!input.ingredientId === !!input.menuItemId) return err('invalid_target');
  if (!WASTAGE_REASONS.includes(input.reason)) return err('invalid_reason');
  if (!isPositive(input.qty)) return err('invalid_qty');
  const qty = roundQty(input.qty);
  const note = clean(input.note);
  const branchId = tx.data.activeBranchId;

  if (input.ingredientId) {
    const ingredient = tx.data.ingredients.find((i) => i.id === input.ingredientId);
    if (!ingredient) return err('ingredient_not_found');
    // A keyed quantity cannot be more than the records hold (a slipped digit would empty the shelf): count first.
    if (qty > tx.stock(branchId, ingredient.id).stockQty) return err('insufficient_stock');
    const { cost, components } = writeOffUsage(tx, branchId, new Map([[ingredient.id, qty]]));
    return ok(
      recordWastage(
        tx,
        { ingredientId: ingredient.id, qty, reason: input.reason, cost, components, ...(note ? { note } : {}) },
        { en: `${qtyText(qty, ingredient).en} ${ingredient.name_en}`, ar: `${qtyText(qty, ingredient).ar} ${ingredient.name_ar}` },
      ),
    );
  }

  const item = tx.data.items.find((i) => i.id === input.menuItemId);
  if (!item) return err('item_not_found');
  const size = resolveSize(item, input.sizeId);
  if (input.sizeId && !size) return err('size_not_found');
  const usage: Usage = portionUsage(tx.data, item.id, size?.id, [], qty);
  if (usage.size === 0) return err('no_recipe');
  const { cost, components } = writeOffUsage(tx, branchId, usage);
  return ok(
    recordWastage(
      tx,
      { menuItemId: item.id, ...(size ? { sizeId: size.id } : {}), qty, reason: input.reason, cost, components, ...(note ? { note } : {}) },
      { en: `${qty} × ${item.name_en}`, ar: `${qty} × ${item.name_ar}` },
    ),
  );
}

/**
 * Write off every lot of the active branch whose expiry date has passed: one
 * wastage entry (reason `expired`) per ingredient. Returns the entries — an
 * empty list when nothing had expired.
 */
export function discardExpiredBatches(tx: Tx): Result<WastageEntry[], DiscardError> {
  if (!tx.can('wastage')) return err('forbidden');
  const branchId = tx.data.activeBranchId;
  const today = tx.today;
  const entries: WastageEntry[] = [];
  for (const row of tx.data.stock.filter((s) => s.branchId === branchId)) {
    const expired = expiredLots(row, today);
    if (expired.length === 0) continue;
    const ingredient = tx.data.ingredients.find((i) => i.id === row.ingredientId);
    if (!ingredient) continue;
    const qty = roundQty(expired.reduce((sum, lot) => sum + lot.qty, 0));
    const gone = new Set(expired.map((lot) => lot.id));
    const kept = row.batches.filter((lot) => !gone.has(lot.id));
    tx.putStock({ ...row, stockQty: roundQty(kept.reduce((sum, lot) => sum + lot.qty, 0)), batches: kept });
    const cost = ingredientCost(qty, row.costMilli);
    const components: WastageComponent[] = [{ ingredientId: ingredient.id, qty, cost }];
    entries.push(
      recordWastage(
        tx,
        { ingredientId: ingredient.id, qty, reason: 'expired', cost, components },
        { en: `${qtyText(qty, ingredient).en} ${ingredient.name_en}`, ar: `${qtyText(qty, ingredient).ar} ${ingredient.name_ar}` },
      ),
    );
  }
  return ok(entries);
}

/* ------------------------------- stock count ------------------------------ */

/**
 * Correct an ingredient's stock in the active branch to the quantity
 * physically counted. A shortfall is written off the oldest lots, a surplus
 * becomes a new undated lot; the difference between the count and the books
 * (the shelf minus anything already used beyond the records) is valued at the
 * current cost rate and posted as stock count variance.
 */
export function adjustIngredientStock(tx: Tx, ingredientId: string, input: StockAdjustmentInput): Result<StockItem, StockAdjustError> {
  if (!tx.can('inventory')) return err('forbidden');
  const ingredient = tx.data.ingredients.find((i) => i.id === ingredientId);
  if (!ingredient) return err('ingredient_not_found');
  if (!isNonNegative(input.countedQty)) return err('invalid_qty');
  const counted = roundQty(input.countedQty);
  const row = tx.stock(tx.data.activeBranchId, ingredientId);
  const before = bookQty(row);
  const diff = roundQty(counted - before);
  if (diff === 0) return ok(row);

  const next = countStock(row, counted, tx.today, tx.id('bat'));
  tx.putStock(next);

  const value = ingredientCost(Math.abs(diff), row.costMilli);
  const note = clean(input.note);
  tx.post({
    category: LEDGER.STOCK_VARIANCE,
    amount: diff < 0 ? value : -value,
    refType: REF_TYPES.stockCount,
    dimension: next.branchId,
    memo_en: `Stock count of ${ingredient.name_en}: ${before} corrected to ${counted} ${UNIT_TEXT[ingredient.unit].en}`,
    memo_ar: `جرد ${ingredient.name_ar}: تصحيح ${before} إلى ${counted} ${UNIT_TEXT[ingredient.unit].ar}`,
  });
  tx.audit(
    'stock',
    'ingredient',
    ingredient.id,
    summary('Stock count of {name}: {before} corrected to {after} ({value})', 'جرد {name}: تصحيح {before} إلى {after} ({value})', {
      name: nameOf(ingredient),
      before: qtyText(before, ingredient),
      after: qtyText(counted, ingredient),
      // A loss or a gain in words, never a minus sign glued to an Arabic sentence.
      value:
        diff < 0
          ? { en: `loss of ${moneyText(value).en}`, ar: `نقص بقيمة ${moneyText(value).ar}` }
          : { en: `gain of ${moneyText(value).en}`, ar: `زيادة بقيمة ${moneyText(value).ar}` },
    }),
    // `branch` lets a screen that lists the counts of an ingredient keep to its own branch (the catalogue is shared).
    { before, after: counted, value: diff < 0 ? -value : value, branch: next.branchId, ...(note ? { note } : {}) },
  );
  return ok(next);
}
