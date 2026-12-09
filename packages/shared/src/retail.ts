import { d, Decimal, Num, round2, sum } from "./money";
import { UAE_VAT_STANDARD_RATE } from "./vat";

/**
 * Retail (online shop) rules. UAE shops show prices to consumers with VAT included, so every
 * amount the shopper sees here is VAT inclusive. The order and the simplified tax invoice
 * store the net amounts and the VAT taken out of them.
 */

/** Delivery inside the UAE, VAT included. Free from AED 300 (after any discount). */
export const RETAIL_SHIPPING = { flatAed: "20", freeFromAed: "300" } as const;

/** The seven emirates, for delivery addresses. */
export const UAE_EMIRATES = ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"] as const;
export type Emirate = (typeof UAE_EMIRATES)[number];

/** Most of one item a shopper may put in the basket (stops bulk buying at retail prices). */
export const RETAIL_MAX_QTY_PER_ITEM = 10;

export interface RetailLineInput {
  variantId: string;
  quantity: number;
  unitPriceInclAed: Num; // the shelf price, VAT included
}

export interface RetailLineResult {
  variantId: string;
  quantity: number;
  unitPriceInclAed: Decimal;
  unitNetAed: Decimal; // shelf price without VAT (for the invoice line)
  grossInclAed: Decimal; // quantity × shelf price
  discountPct: Decimal; // order discount shown on the line
  lineNetAed: Decimal; // what the line is worth after discount, without VAT
}

export interface RetailTotals {
  itemsInclAed: Decimal; // goods at shelf prices
  discountInclAed: Decimal; // coupon
  shippingInclAed: Decimal;
  totalAed: Decimal; // what the shopper pays
  // Net of VAT (stored on the order; subtotal − discount + shipping = net)
  subtotalNetAed: Decimal;
  discountNetAed: Decimal;
  shippingNetAed: Decimal;
  netAed: Decimal;
  vatAed: Decimal; // total − net
  lines: RetailLineResult[];
}

/** Amount without VAT from a VAT-inclusive amount, to the fils. */
export const netOfVat = (inclusive: Num, rate: Num = UAE_VAT_STANDARD_RATE): Decimal => round2(d(inclusive).times(100).dividedBy(d(100).plus(rate)));

/** Split an amount over weights in proportion; the last share takes the rounding so the parts add up exactly. */
export function allocate(amount: Num, weights: Num[]): Decimal[] {
  const total = sum(weights);
  if (weights.length === 0) return [];
  if (total.isZero()) return weights.map((_, i) => (i === weights.length - 1 ? d(amount) : d(0)));
  let left = d(amount);
  return weights.map((w, i) => {
    if (i === weights.length - 1) return left;
    const part = round2(d(amount).times(w).dividedBy(total));
    left = left.minus(part);
    return part;
  });
}

/**
 * Totals for a web order. `discountInclAed` comes from the coupon check (never more than the
 * goods); `freeShipping` from a free-delivery coupon.
 */
export function calcRetailOrder(lines: RetailLineInput[], opts: { discountInclAed?: Num; freeShipping?: boolean } = {}): RetailTotals {
  const grosses = lines.map((l) => round2(d(l.unitPriceInclAed).times(l.quantity)));
  const itemsIncl = sum(grosses);
  const discountIncl = Decimal.min(round2(opts.discountInclAed ?? 0), itemsIncl);
  const afterDiscount = itemsIncl.minus(discountIncl);
  const shippingIncl =
    lines.length === 0 || opts.freeShipping || afterDiscount.greaterThanOrEqualTo(RETAIL_SHIPPING.freeFromAed) ? d(0) : d(RETAIL_SHIPPING.flatAed);
  const total = afterDiscount.plus(shippingIncl);

  const subtotalNet = netOfVat(itemsIncl);
  const discountNet = netOfVat(discountIncl);
  const shippingNet = netOfVat(shippingIncl);
  const net = subtotalNet.minus(discountNet).plus(shippingNet);

  // Net value of each line: shelf value without VAT, less its share of the discount
  const lineGrossNet = allocate(subtotalNet, grosses);
  const lineDiscount = allocate(discountNet, grosses);
  const discountPct = itemsIncl.isZero() ? d(0) : round2(discountIncl.times(100).dividedBy(itemsIncl));

  return {
    itemsInclAed: itemsIncl,
    discountInclAed: discountIncl,
    shippingInclAed: shippingIncl,
    totalAed: total,
    subtotalNetAed: subtotalNet,
    discountNetAed: discountNet,
    shippingNetAed: shippingNet,
    netAed: net,
    vatAed: total.minus(net),
    lines: lines.map((l, i) => ({
      variantId: l.variantId,
      quantity: l.quantity,
      unitPriceInclAed: d(l.unitPriceInclAed),
      unitNetAed: netOfVat(l.unitPriceInclAed),
      grossInclAed: grosses[i],
      discountPct,
      lineNetAed: lineGrossNet[i].minus(lineDiscount[i]),
    })),
  };
}

/**
 * VAT per invoice line that adds up exactly to the document's VAT: each line gets 5% of its
 * net, and the fils left over from rounding go on the largest line.
 */
export function vatPerLine(nets: Num[], documentVat: Num, rate: Num = UAE_VAT_STANDARD_RATE): Decimal[] {
  const vats = nets.map((n) => round2(d(n).times(rate).dividedBy(100)));
  const diff = d(documentVat).minus(sum(vats));
  if (!diff.isZero() && vats.length) {
    let largest = 0;
    nets.forEach((n, i) => {
      if (d(n).greaterThan(nets[largest])) largest = i;
    });
    vats[largest] = vats[largest].plus(diff);
  }
  return vats;
}
