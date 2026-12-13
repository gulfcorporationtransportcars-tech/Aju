/**
 * Presentation helpers of the sales screens: status tones and icons, quantity text and the editable
 * line drafts behind the quotation / sales-order / counter forms. Pricing and totals are never computed
 * here — the forms hand the drafts to `previewSale` and render what it returns.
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
  Send,
  TimerOff,
  TriangleAlert,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { arabicDays, formatNumber } from '@/core/date';
import { formatAmount } from '@/core/money';
import { uid } from '@/core/lib/ids';
import type { Baisa, Lang } from '@/core/types';
import type { Tone } from '@/core/ui';
import {
  unitFactor,
  unitPriceFor,
  type Customer,
  type InvoiceStatus,
  type Payment,
  type PriceTier,
  type QuotationStatus,
  type SalePreview,
  type SalePreviewLine,
  type SalesInvoice,
  type SalesLine,
  type SalesLineInput,
  type SalesOrderStatus,
  type Sku,
  type Unit,
} from '@/sectors/construction/data';

/* --------------------------------- statuses -------------------------------- */

export interface StatusLook {
  tone: Tone;
  icon: LucideIcon;
}

export const QUOTATION_LOOK: Record<QuotationStatus, StatusLook> = {
  draft: { tone: 'neutral', icon: FilePen },
  sent: { tone: 'info', icon: Send },
  accepted: { tone: 'good', icon: CircleCheck },
  rejected: { tone: 'bad', icon: CircleX },
  expired: { tone: 'warn', icon: TimerOff },
};

export const ORDER_LOOK: Record<SalesOrderStatus, StatusLook> = {
  open: { tone: 'info', icon: Hourglass },
  partially_delivered: { tone: 'warn', icon: Truck },
  delivered: { tone: 'accent', icon: PackageCheck },
  closed: { tone: 'good', icon: CircleCheck },
  cancelled: { tone: 'neutral', icon: Ban },
};

export const INVOICE_LOOK: Record<InvoiceStatus | 'overdue', StatusLook> = {
  unpaid: { tone: 'warn', icon: CircleDashed },
  partially_paid: { tone: 'info', icon: CircleDot },
  paid: { tone: 'good', icon: CircleCheck },
  void: { tone: 'neutral', icon: Ban },
  overdue: { tone: 'bad', icon: TriangleAlert },
};

/** Tone of a credit-usage bar: warn from 80 %, bad from 100 %. */
export function creditTone(usagePct: number): Extract<Tone, 'good' | 'warn' | 'bad'> {
  if (usagePct >= 100) return 'bad';
  return usagePct >= 80 ? 'warn' : 'good';
}

/* -------------------------------- quantities ------------------------------- */

/** Quantity text: grouped, up to 4 decimals (the resolution quantities are kept at), no trailing zeros. */
export const qtyText = (qty: number): string => formatNumber(qty, { maxDecimals: 4 });

/** An amount for a CSV cell: three decimals, no thousands separators, so a spreadsheet reads it as a number. */
export const csvAmount = (value: Baisa): string => formatAmount(value, { grouping: false });

/** A number of days in words that agree with the count: `30 days` / `30 يوماً`, `7 days` / `7 أيام`. */
export const daysText = (days: number, lang: Lang): string => (lang === 'ar' ? arabicDays(days) : days === 1 ? '1 day' : `${days} days`);

/** Round down to 4 decimals — what "fill what stock allows" may put in a quantity field. */
export const floorQty = (qty: number): number => Math.floor(qty * 10000 + 1e-6) / 10000;

/**
 * Round amounts a customer is likely to hand over for a total: the next whole rial, then the next 5, 10, 20
 * and 50 rials (at most four, without repeats).
 */
export function cashSuggestions(total: Baisa): Baisa[] {
  if (total <= 0) return [];
  const suggestions: Baisa[] = [];
  for (const note of [1000, 5000, 10000, 20000, 50000]) {
    const up = Math.ceil(total / note) * note;
    if (up > total && !suggestions.includes(up)) suggestions.push(up);
  }
  return suggestions.slice(0, 4);
}

/* ------------------------------- line drafts ------------------------------- */

/** One editable line of a quotation, sales order or counter cart. */
export interface LineDraft {
  key: string;
  skuId: string | null;
  unit: Unit | null;
  qty: number | null;
  /** Baisa per `unit`. Follows the customer's tier price until someone types another one. */
  unitPrice: Baisa | null;
  /** The price was typed by the user, so a change of customer or unit must not overwrite it silently. */
  priceEdited: boolean;
  discountPct: number | null;
}

export const emptyLine = (): LineDraft => ({
  key: uid('line'),
  skuId: null,
  unit: null,
  qty: null,
  unitPrice: null,
  priceEdited: false,
  discountPct: null,
});

/** The tier price of a unit, or `null` when the SKU is not handled in that unit. */
export function listPrice(sku: Sku, unit: Unit, tier: PriceTier): Baisa | null {
  const price = unitPriceFor(sku, unit, tier);
  return Number.isNaN(price) ? null : price;
}

/** A fresh line for a SKU at its tier price. */
export function lineForSku(sku: Sku, tier: PriceTier, unit: Unit = sku.baseUnit, qty = 1): LineDraft {
  const safeUnit = unitFactor(sku, unit) === undefined ? sku.baseUnit : unit;
  return { ...emptyLine(), skuId: sku.id, unit: safeUnit, qty, unitPrice: listPrice(sku, safeUnit, tier) };
}

/** A draft that reproduces a stored document line (editing or duplicating a quotation keeps the quoted prices). */
export function lineFromDocument(line: SalesLine, sku: Sku | undefined, tier: PriceTier): LineDraft {
  const list = sku ? listPrice(sku, line.unit, tier) : null;
  return {
    key: uid('line'),
    skuId: line.skuId,
    unit: line.unit,
    qty: line.qty,
    unitPrice: line.unitPrice,
    priceEdited: list === null || list !== line.unitPrice,
    discountPct: line.discountPct || null,
  };
}

/** Prices nobody typed follow the price tier (the customer changed). */
export function repriceLines(lines: readonly LineDraft[], skus: ReadonlyMap<string, Sku>, tier: PriceTier): LineDraft[] {
  return lines.map((line) => {
    if (line.priceEdited || !line.skuId || !line.unit) return line;
    const sku = skus.get(line.skuId);
    return sku ? { ...line, unitPrice: listPrice(sku, line.unit, tier) } : line;
  });
}

/** The lines that carry a SKU — the ones a document would be created with. */
export const filledLines = (lines: readonly LineDraft[]): LineDraft[] => lines.filter((line) => line.skuId !== null);

/** What the sales actions and `previewSale` take for a set of drafts (blank rows are left out). */
export function toLineInputs(lines: readonly LineDraft[]): SalesLineInput[] {
  return filledLines(lines).map((line) => ({
    skuId: line.skuId!,
    unit: line.unit!,
    qty: line.qty ?? 0,
    // An untouched price is left to the action, which applies the same tier price.
    ...(line.priceEdited && line.unitPrice !== null ? { unitPrice: line.unitPrice } : {}),
    ...(line.discountPct ? { discountPct: line.discountPct } : {}),
  }));
}

/** A typed price was cleared: the action would silently fall back to the list price, so the form stops instead. */
export const hasMissingPrice = (lines: readonly LineDraft[]): boolean =>
  filledLines(lines).some((line) => line.unitPrice === null);

/** The preview row of each filled draft, by draft key. */
export function previewByKey(lines: readonly LineDraft[], preview: SalePreview): Map<string, SalePreviewLine> {
  const map = new Map<string, SalePreviewLine>();
  filledLines(lines).forEach((line, index) => {
    const row = preview.lines[index];
    if (row) map.set(line.key, row);
  });
  return map;
}

/* --------------------------------- lookups --------------------------------- */

/** Index a list by id (stable lookups for table cells). */
export function indexById<T extends { id: string }>(list: readonly T[]): Map<string, T> {
  return new Map(list.map((item) => [item.id, item]));
}

/** Search text of a customer: both names, phone, C.R. */
export const customerSearchText = (customer: Customer | undefined): string =>
  customer ? `${customer.name_ar} ${customer.name_en} ${customer.phone} ${customer.cr ?? ''}` : '';

/** A receipt with the invoice it settles — the rows of a customer's payments list. */
export interface PaymentRow {
  payment: Payment;
  invoice: SalesInvoice;
}

/** Every receipt on a set of invoices, newest first. */
export function paymentRows(invoices: readonly SalesInvoice[]): PaymentRow[] {
  const rows: PaymentRow[] = [];
  for (const invoice of invoices) for (const payment of invoice.payments) rows.push({ payment, invoice });
  return rows.sort((a, b) => b.payment.at.localeCompare(a.payment.at));
}
