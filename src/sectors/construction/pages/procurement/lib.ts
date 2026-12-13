/**
 * Presentation helpers of the procurement screens: status looks, quantity text, the editable line drafts
 * behind the purchase-order form and the address-bar format other screens use to open that form pre-filled.
 * Costing and totals are never computed here — the forms hand their drafts to `previewPurchase` /
 * `previewGoodsReceipt` and render what comes back.
 */
import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  FilePen,
  Hourglass,
  PackageCheck,
  PackageOpen,
  ThumbsUp,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { arabicDays, formatNumber } from '@/core/date';
import { uid } from '@/core/lib/ids';
import { formatAmount } from '@/core/money';
import type { Baisa, ISODate, Lang } from '@/core/types';
import type { Tone } from '@/core/ui';
import {
  roundQty,
  unitFactor,
  type PurchaseLineInput,
  type PurchaseOrder,
  type PurchaseOrderLine,
  type PurchaseOrderStatus,
  type PurchasePreview,
  type PurchasePreviewLine,
  type SettlementStatus,
  type Sku,
  type SupplierBill,
  type Unit,
} from '@/sectors/construction/data';

/* --------------------------------- statuses -------------------------------- */

export interface StatusLook {
  tone: Tone;
  icon: LucideIcon;
}

/** What the register shows: the stored status, with a manager's rejection told apart from a plain cancellation. */
export type PoDisplayStatus = PurchaseOrderStatus | 'rejected';

export const poDisplayStatus = (order: Pick<PurchaseOrder, 'status' | 'rejectedBy'>): PoDisplayStatus =>
  order.status === 'cancelled' && order.rejectedBy ? 'rejected' : order.status;

export const PO_LOOK: Record<PoDisplayStatus, StatusLook> = {
  draft: { tone: 'neutral', icon: FilePen },
  pending_approval: { tone: 'warn', icon: Hourglass },
  approved: { tone: 'info', icon: ThumbsUp },
  partially_received: { tone: 'accent', icon: PackageOpen },
  received: { tone: 'good', icon: PackageCheck },
  cancelled: { tone: 'neutral', icon: Ban },
  rejected: { tone: 'bad', icon: CircleX },
};

/** Settlement of a supplier bill as shown on screen: an open bill past its due date reads as overdue. */
export type BillDisplayStatus = SettlementStatus | 'overdue';

export const billBalance = (bill: Pick<SupplierBill, 'total' | 'paidAmount'>): Baisa => bill.total - bill.paidAmount;

export function billDisplayStatus(bill: Pick<SupplierBill, 'status' | 'total' | 'paidAmount' | 'dueDate'>, today: ISODate): BillDisplayStatus {
  return billBalance(bill) > 0 && bill.dueDate < today ? 'overdue' : bill.status;
}

export const BILL_LOOK: Record<BillDisplayStatus, StatusLook> = {
  unpaid: { tone: 'warn', icon: CircleDashed },
  partially_paid: { tone: 'info', icon: CircleDot },
  paid: { tone: 'good', icon: CircleCheck },
  overdue: { tone: 'bad', icon: TriangleAlert },
};

/** The register's filter tabs. `to_receive` gathers approved and part-received orders — what the warehouse expects. */
export type PoFilter = 'all' | 'draft' | 'pending_approval' | 'to_receive' | 'received' | 'cancelled';

export const PO_FILTERS: readonly PoFilter[] = ['all', 'draft', 'pending_approval', 'to_receive', 'received', 'cancelled'];

export function matchesPoFilter(order: Pick<PurchaseOrder, 'status'>, filter: PoFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'to_receive') return order.status === 'approved' || order.status === 'partially_received';
  return order.status === filter;
}

/** Goods can be received against the order. */
export const isReceivable = (order: Pick<PurchaseOrder, 'status'>): boolean =>
  order.status === 'approved' || order.status === 'partially_received';

/** Still to arrive on an order line, in the line's unit. */
export const lineOutstanding = (line: Pick<PurchaseOrderLine, 'qty' | 'receivedQty'>): number =>
  Math.max(0, roundQty(line.qty - line.receivedQty));

/* -------------------------------- quantities ------------------------------- */

/** Quantity text: grouped, up to 4 decimals (the resolution quantities are kept at), no trailing zeros. */
export const qtyText = (qty: number): string => formatNumber(qty, { maxDecimals: 4 });

/** An amount for a CSV cell: three decimals, no thousands separators, so a spreadsheet reads it as a number. */
export const csvAmount = (value: Baisa): string => formatAmount(value, { grouping: false });

/** A number of days in words that agree with the count: `30 days` / `30 يوماً`, `7 days` / `7 أيام`. */
export const daysText = (days: number, lang: Lang): string => (lang === 'ar' ? arabicDays(days) : days === 1 ? '1 day' : `${days} days`);

/** Index a list by id (stable lookups for table cells). */
export function indexById<T extends { id: string }>(list: readonly T[]): Map<string, T> {
  return new Map(list.map((item) => [item.id, item]));
}

/* ------------------------------- line drafts ------------------------------- */

/** One editable line of the purchase-order form. */
export interface PoLineDraft {
  key: string;
  skuId: string | null;
  unit: Unit | null;
  qty: number | null;
  /** Baisa per `unit`. Only meaningful once `costEdited` — until then the supplier's list price applies. */
  unitCost: Baisa | null;
  /** The cost was typed by the buyer, so changing the supplier or the unit must not overwrite it silently. */
  costEdited: boolean;
}

export const emptyPoLine = (): PoLineDraft => ({ key: uid('pol'), skuId: null, unit: null, qty: null, unitCost: null, costEdited: false });

/** A fresh line for a SKU at the supplier's price (the unit falls back to the base unit when the SKU lacks it). */
export function poLineForSku(sku: Sku, qty: number | null = null, unit: Unit = sku.baseUnit): PoLineDraft {
  const safeUnit = unitFactor(sku, unit) === undefined ? sku.baseUnit : unit;
  return { ...emptyPoLine(), skuId: sku.id, unit: safeUnit, qty };
}

/** A draft that reproduces a stored order line; its cost is kept as agreed with the supplier. */
export function poLineFromOrder(line: PurchaseOrderLine): PoLineDraft {
  return { key: uid('pol'), skuId: line.skuId, unit: line.unit, qty: line.qty, unitCost: line.unitCost, costEdited: true };
}

/** The lines that carry a SKU — the ones the order would be saved with. */
export const filledPoLines = (lines: readonly PoLineDraft[]): PoLineDraft[] => lines.filter((line) => line.skuId !== null);

/** What `createPurchaseOrder` / `previewPurchase` take for a set of drafts (blank rows are left out). */
export function toPurchaseInputs(lines: readonly PoLineDraft[]): PurchaseLineInput[] {
  return filledPoLines(lines).map((line) => ({
    skuId: line.skuId!,
    unit: line.unit!,
    qty: line.qty ?? 0,
    // An untouched cost is left to the action, which applies the supplier's list price for the unit.
    ...(line.costEdited && line.unitCost !== null ? { unitCost: line.unitCost } : {}),
  }));
}

/** A typed cost was cleared: the action would silently fall back to the list price, so the form stops instead. */
export const hasMissingCost = (lines: readonly PoLineDraft[]): boolean =>
  filledPoLines(lines).some((line) => line.costEdited && line.unitCost === null);

/** The preview row of each filled draft, by draft key. */
export function purchasePreviewByKey(lines: readonly PoLineDraft[], preview: PurchasePreview): Map<string, PurchasePreviewLine> {
  const map = new Map<string, PurchasePreviewLine>();
  filledPoLines(lines).forEach((line, index) => {
    const row = preview.lines[index];
    if (row) map.set(line.key, row);
  });
  return map;
}

/* ------------------------- opening the form pre-filled --------------------- */

/** What another screen asks the purchase-order form to start with. */
export interface PoPrefill {
  supplierId?: string;
  /** Quantities in each SKU's base unit. */
  items: { skuId: string; qty?: number }[];
}

/**
 * Query string that opens the purchase-order form pre-filled: `new=1&supplier=<id>&items=<skuId>:<qty>,…`.
 * Used by the price comparison, the supplier file and the low-stock shortcuts (`purchase-orders?<query>`).
 */
export function poPrefillQuery(prefill: PoPrefill): string {
  const params = new URLSearchParams({ new: '1' });
  if (prefill.supplierId) params.set('supplier', prefill.supplierId);
  if (prefill.items.length > 0) {
    params.set('items', prefill.items.map((item) => (item.qty && item.qty > 0 ? `${item.skuId}:${item.qty}` : item.skuId)).join(','));
  }
  return params.toString();
}

/** Read a pre-fill request from the address bar; also accepts the short form `sku=<id>&qty=<n>`. */
export function readPoPrefill(params: URLSearchParams): PoPrefill | null {
  if (params.get('new') !== '1') return null;
  const items: PoPrefill['items'] = [];
  for (const part of (params.get('items') ?? '').split(',')) {
    const [skuId, qty] = part.split(':');
    if (!skuId) continue;
    const parsed = Number(qty);
    items.push({ skuId, ...(Number.isFinite(parsed) && parsed > 0 ? { qty: parsed } : {}) });
  }
  const sku = params.get('sku');
  if (sku) {
    const parsed = Number(params.get('qty'));
    items.push({ skuId: sku, ...(Number.isFinite(parsed) && parsed > 0 ? { qty: parsed } : {}) });
  }
  const supplierId = params.get('supplier') ?? undefined;
  return { ...(supplierId ? { supplierId } : {}), items };
}

/** An order quantity that respects the supplier's minimum order quantity. */
export const atLeast = (qty: number, minimum: number): number => (qty < minimum ? minimum : qty);
