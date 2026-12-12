/**
 * Pure pricing and costing arithmetic of the restaurant: line prices, order
 * totals, tenders and change, bill splitting, ingredient cost rates.
 *
 * Nothing here reads or writes a store, except `currentVatMode()` and the
 * optional VAT argument that defaults to it.
 */
import { allocate, computeTotals, lineTotal, percentOf, roundBaisa, splitEvenly } from '@/core/money';
import { getVatConfig } from '@/core/settings';
import { err, ok, type Baisa, type Result } from '@/core/types';
import type {
  MenuItem,
  MilliBaisa,
  ModifierGroup,
  ModifierOption,
  Order,
  OrderDiscount,
  OrderLine,
  OrderPayment,
  OrderTotals,
  PaymentInput,
  PortionSize,
  RecipeLine,
  Station,
  VatMode,
} from './types';

/** Food cost above this share of the net selling price is flagged on the costing screens. */
export const FOOD_COST_TARGET_PCT = 35;

/** Target preparation minutes of a ticket whose lines carry none. */
export const DEFAULT_PREP_MINUTES: Record<Station, number> = { kitchen: 12, barista: 5 };

/** Largest quantity accepted on one order line. */
export const MAX_LINE_QTY = 99;

/** The VAT mode in force right now (non-reactive — components use `useVat()` from `@/core/settings`). */
export function currentVatMode(): VatMode {
  return getVatConfig();
}

/* -------------------------------------------------------------------------- */
/*  Ingredient cost rates                                                     */
/* -------------------------------------------------------------------------- */

/** Round a stock quantity to 3 decimals (grams of saffron, half pieces) so sums never drift. */
export function roundQty(qty: number): number {
  const rounded = Math.round(qty * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Cost rate of an ingredient from a purchase pack: thousandths of a baisa per base unit.
 * A 10 kg bag of flour at OMR 4.000 → `costMilliFromPack(4000, 10000) === 400`;
 * a tray of 30 eggs at OMR 1.800 → `costMilliFromPack(1800, 30) === 60000`.
 */
export function costMilliFromPack(packCostBaisa: Baisa, packQty: number): MilliBaisa {
  if (!(packQty > 0) || !(packCostBaisa > 0)) return 0;
  return Math.round((packCostBaisa * 1000) / packQty);
}

/** Cost in baisa of a quantity of an ingredient at a cost rate. `ingredientCost(250, 400) === 100`. */
export function ingredientCost(qty: number, costMilli: MilliBaisa): Baisa {
  return roundBaisa((qty * costMilli) / 1000);
}

/** Cost of a recipe: `roundBaisa(Σ qty × costMilli / 1000)` — summed first, rounded once. */
export function recipeCostOf(lines: readonly RecipeLine[], costMilliOf: (ingredientId: string) => MilliBaisa): Baisa {
  let milli = 0;
  for (const line of lines) milli += line.qty * costMilliOf(line.ingredientId);
  return roundBaisa(milli / 1000);
}

/** New moving-average cost rate after receiving `qty` units for `cost` baisa. */
export function movingAverageCostMilli(onHand: number, currentCostMilli: MilliBaisa, qty: number, cost: Baisa): MilliBaisa {
  const held = Math.max(0, onHand);
  if (!(qty > 0)) return currentCostMilli;
  return Math.round((held * currentCostMilli + cost * 1000) / (held + qty));
}

/* -------------------------------------------------------------------------- */
/*  Menu prices                                                               */
/* -------------------------------------------------------------------------- */

/** The size a line is sold in: the requested one, else the item's default, else its first — `undefined` for items without sizes. */
export function resolveSize(item: MenuItem, sizeId?: string | null): PortionSize | undefined {
  if (!item.sizes?.length) return undefined;
  if (sizeId) return item.sizes.find((s) => s.id === sizeId);
  return item.sizes.find((s) => s.id === item.defaultSizeId) ?? item.sizes[0];
}

/** Lowest price the item is sold at (its base price, or its cheapest size). */
export function fromPrice(item: MenuItem): Baisa {
  return item.sizes?.length ? Math.min(...item.sizes.map((s) => s.price)) : item.price;
}

/** Price of one unit: the size price (or the base price) plus the chosen paid add-ons. */
export function unitPriceOf(item: MenuItem, size: PortionSize | undefined, options: readonly { price: Baisa }[]): Baisa {
  let price = size ? size.price : item.price;
  for (const option of options) price += option.price;
  return price;
}

export type ModifierError = 'modifier_not_found' | 'modifier_min' | 'modifier_max';

/**
 * Check a selection of modifier options against the groups attached to an
 * item (each option belongs to one of them, each group's `min` / `max` is
 * respected) and return the options in menu order.
 */
export function validateModifiers(
  item: MenuItem,
  groups: readonly ModifierGroup[],
  optionIds: readonly string[],
): Result<{ group: ModifierGroup; option: ModifierOption }[], ModifierError> {
  const attached = item.modifierGroupIds
    .map((id) => groups.find((g) => g.id === id))
    .filter((g): g is ModifierGroup => !!g);
  const wanted = new Set(optionIds);
  const chosen: { group: ModifierGroup; option: ModifierOption }[] = [];
  for (const group of attached) {
    let count = 0;
    for (const option of group.options) {
      if (!wanted.has(option.id)) continue;
      wanted.delete(option.id);
      chosen.push({ group, option });
      count += 1;
    }
    if (count < group.min) return err('modifier_min');
    if (count > group.max) return err('modifier_max');
  }
  if (wanted.size > 0) return err('modifier_not_found');
  return ok(chosen);
}

/* -------------------------------------------------------------------------- */
/*  Order totals                                                              */
/* -------------------------------------------------------------------------- */

/** A line that reached the kitchen and was not voided: it was (or is being) made. */
export const isFiredLine = (line: Pick<OrderLine, 'status'>): boolean => line.status !== 'draft' && line.status !== 'void';

/**
 * Does voiding this order need a reason and manager approval? A paid order
 * (a refund) and an open order with anything fired to the kitchen do; an open
 * order that holds nothing but unsent or already voided lines is simply
 * discarded — `voidOrder(order.id, { reason: '' })`.
 */
export function orderNeedsVoidApproval(order: Pick<Order, 'status' | 'lines'>): boolean {
  return order.status === 'paid' || order.lines.some(isFiredLine);
}

/** A line counts towards the bill unless it was voided. */
export const isActiveLine = (line: Pick<OrderLine, 'status'>): boolean => line.status !== 'void';

/** The lines that count towards the bill. */
export function activeLines(order: Pick<Order, 'lines'>): OrderLine[] {
  return order.lines.filter(isActiveLine);
}

/** Amount of a line at menu prices: unit price (modifiers included) × quantity. */
export function lineAmount(line: Pick<OrderLine, 'unitPrice' | 'qty'>): Baisa {
  return lineTotal(line.unitPrice, line.qty);
}

/** Sum of lines at menu prices, before discount. */
export function grossOfLines(lines: readonly Pick<OrderLine, 'unitPrice' | 'qty'>[]): Baisa {
  let gross = 0;
  for (const line of lines) gross += lineAmount(line);
  return gross;
}

/** The discount in baisa at menu prices: a percentage of the bill or a fixed amount (never more than the bill). */
export function discountAmount(discount: Pick<OrderDiscount, 'kind' | 'value'> | null | undefined, gross: Baisa): Baisa {
  if (!discount) return 0;
  const amount = discount.kind === 'percent' ? percentOf(gross, discount.value) : roundBaisa(discount.value);
  return Math.min(Math.max(0, amount), Math.max(0, gross));
}

/**
 * Totals of a set of bill lines: `computeTotals` over the active lines with
 * the discount and the VAT mode (menu prices inclusive or exclusive of VAT).
 */
export function computeOrderTotals(
  lines: readonly OrderLine[],
  discount: Pick<OrderDiscount, 'kind' | 'value'> | null | undefined,
  vat: VatMode = currentVatMode(),
): OrderTotals {
  const active = lines.filter(isActiveLine);
  const gross = grossOfLines(active);
  const discountGross = discountAmount(discount, gross);
  const totals = computeTotals(
    active.map((line) => ({ amount: lineAmount(line), vatable: line.vatable })),
    { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, discount: discountGross, pricesIncludeVat: vat.menuPricesIncludeVat },
  );
  let itemCount = 0;
  for (const line of active) itemCount += line.qty;
  return { ...totals, gross, discountGross, itemCount };
}

/**
 * Totals of an order. A paid (or refunded) order returns the totals frozen on
 * its receipt; an open order is computed from its active lines, its discount
 * and the VAT mode.
 */
export function orderTotals(order: Pick<Order, 'lines' | 'discount' | 'totals'>, vat: VatMode = currentVatMode()): OrderTotals {
  return order.totals ?? computeOrderTotals(order.lines, order.discount, vat);
}

/**
 * Net revenue (after discount, excluding VAT) earned by each of the given
 * active lines. The parts add up to `totals.taxable + totals.exempt` exactly.
 */
export function netByLine(lines: readonly OrderLine[], totals: Pick<OrderTotals, 'taxable' | 'exempt'>): Baisa[] {
  const vatableWeights = lines.map((line) => (line.vatable ? lineAmount(line) : 0));
  const exemptWeights = lines.map((line) => (line.vatable ? 0 : lineAmount(line)));
  const vatableSum = vatableWeights.reduce((a, b) => a + b, 0);
  const exemptSum = exemptWeights.reduce((a, b) => a + b, 0);
  const taxable = vatableSum > 0 ? allocate(totals.taxable, vatableWeights) : lines.map(() => 0);
  const exempt = exemptSum > 0 ? allocate(totals.exempt, exemptWeights) : lines.map(() => 0);
  return lines.map((_, i) => (taxable[i] ?? 0) + (exempt[i] ?? 0));
}

/* -------------------------------------------------------------------------- */
/*  Tenders & change                                                          */
/* -------------------------------------------------------------------------- */

export type TenderError = 'invalid_payment' | 'tender_exceeds_balance' | 'underpaid';

export interface TenderSummary {
  /** Payments as they will be stored: non-cash at face value, cash net of change. */
  payments: Omit<OrderPayment, 'id'>[];
  /** Amount applied to the bill so far. */
  paid: Baisa;
  /** Still to pay (0 when settled). */
  balance: Baisa;
  /** Change to hand back, to the baisa. */
  change: Baisa;
}

const isPositiveBaisa = (value: unknown): value is Baisa => typeof value === 'number' && Number.isInteger(value) && value > 0;

/**
 * Apply tenders to a bill total. Card and delivery-app tenders are charged at
 * face value and may not exceed what is still due; cash may exceed it and the
 * difference is the change. Non-cash tenders are applied first, whatever the
 * order they were keyed in. A cash tender with a `share` (a guest's part of an
 * even split) settles at most that share and the rest of the cash is that
 * guest's change. Use it to preview balance and change while the cashier keys
 * tenders — `payOrder` applies the same rules and additionally requires
 * `balance === 0`.
 */
export function applyTenders(total: Baisa, tenders: readonly PaymentInput[]): Result<TenderSummary, Exclude<TenderError, 'underpaid'>> {
  let balance = Math.max(0, total);
  const applied = new Map<number, Omit<OrderPayment, 'id'>>();
  for (const [index, tender] of tenders.entries()) {
    if (!tender || !isPositiveBaisa(tender.amount) || !['cash', 'card', 'delivery_app'].includes(tender.method)) return err('invalid_payment');
    if (tender.share !== undefined && !isPositiveBaisa(tender.share)) return err('invalid_payment');
    if (tender.method === 'cash') continue;
    if (tender.amount > balance) return err('tender_exceeds_balance');
    balance -= tender.amount;
    applied.set(index, withExtras({ method: tender.method, amount: tender.amount }, tender));
  }
  let change = 0;
  for (const [index, tender] of tenders.entries()) {
    if (tender.method !== 'cash') continue;
    // Cash on a bill that is already settled would only be handed straight back.
    if (balance <= 0) return err('tender_exceeds_balance');
    const used = Math.min(tender.amount, balance, tender.share ?? balance);
    balance -= used;
    change += tender.amount - used;
    applied.set(index, withExtras({ method: 'cash', amount: used, tendered: tender.amount, change: tender.amount - used }, tender));
  }
  const payments = tenders.map((_, index) => applied.get(index)!);
  return ok({ payments, paid: Math.max(0, total) - balance, balance, change });
}

function withExtras(payment: Omit<OrderPayment, 'id'>, tender: PaymentInput): Omit<OrderPayment, 'id'> {
  const reference = tender.reference?.trim();
  if (reference) payment.reference = reference;
  if (tender.part !== undefined && Number.isInteger(tender.part) && tender.part > 0) payment.part = tender.part;
  return payment;
}

/** Change due on a cash tender, to the baisa (0 when the tender does not cover the amount). */
export function changeDue(amountDue: Baisa, tendered: Baisa): Baisa {
  return Math.max(0, tendered - amountDue);
}

const CASH_STEPS: readonly Baisa[] = [500, 1000, 5000, 10_000, 20_000, 50_000];

/**
 * Quick-cash buttons for an amount due: the exact amount, then the next
 * half rial, rial and the notes a guest is likely to hand over (5, 10, 20, 50).
 * `quickCashOptions(3650)` → `[3650, 4000, 5000, 10000, 20000, 50000]`.
 */
export function quickCashOptions(amountDue: Baisa, max = 6): Baisa[] {
  if (amountDue <= 0) return [];
  const options = new Set<Baisa>([amountDue]);
  for (const step of CASH_STEPS) options.add(Math.ceil(amountDue / step) * step);
  return Array.from(options)
    .sort((a, b) => a - b)
    .slice(0, max);
}

/** Equal shares of a bill for `parts` guests — the shares add up to the total, the first guests carry the odd baisa. */
export function evenShares(total: Baisa, parts: number): Baisa[] {
  return splitEvenly(total, parts);
}

/* -------------------------------------------------------------------------- */
/*  Kitchen display                                                           */
/* -------------------------------------------------------------------------- */

/** Target minutes of a ticket: the longest preparation time among its lines, or the station default. */
export function ticketTargetMinutes(lines: readonly Pick<OrderLine, 'prepMinutes' | 'status'>[], station: Station): number {
  let target = 0;
  for (const line of lines) if (line.status !== 'void' && line.prepMinutes > target) target = line.prepMinutes;
  return target > 0 ? target : DEFAULT_PREP_MINUTES[station];
}
