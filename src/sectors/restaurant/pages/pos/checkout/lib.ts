/**
 * Pure helpers of the checkout dialogs: the cash keypad, tender previews, bill splitting by items and evenly,
 * discount previews and the merge / move candidates. No store access — the dialogs call the store actions.
 */
import { formatAmount, parseOMR } from '@/core/money';
import type { Baisa } from '@/core/types';
import {
  applyTenders,
  computeOrderTotals,
  type DiscountKind,
  type Order,
  type OrderDiscount,
  type OrderLine,
  type OrderTotals,
  type PaymentInput,
  type PaymentMethod,
  type SplitLineRef,
  type TableState,
  type TenderSummary,
  type VatMode,
} from '@/sectors/restaurant/data';

/* -------------------------------------------------------------------------- */
/*  Amount keypad                                                             */
/* -------------------------------------------------------------------------- */

export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back' | 'clear';

/** Whole rials a keyed amount may hold (99,999.999 is far above any bill). */
export const AMOUNT_MAX_WHOLE_DIGITS = 5;

/**
 * The amount text after a keypad key: digits, one decimal point, at most three decimals (baisa), no leading
 * zeros. `pressKey('3', '.')` → `"3."`, `pressKey('3.65', '0')` → `"3.650"`, `pressKey('3.650', '1')` → `"3.650"`.
 */
export function pressKey(text: string, key: KeypadKey): string {
  if (key === 'clear') return '';
  if (key === 'back') return text.slice(0, -1);
  const dot = text.indexOf('.');
  if (key === '.') {
    if (dot !== -1) return text;
    return text === '' ? '0.' : `${text}.`;
  }
  if (dot !== -1) return text.length - dot - 1 >= 3 ? text : text + key;
  if (text === '0') return key;
  if (text.length >= AMOUNT_MAX_WHOLE_DIGITS) return text;
  return text + key;
}

/** `7400` → `"7.400"`: how an amount is written into the amount field (no thousands separator). */
export function amountText(baisa: Baisa): string {
  return formatAmount(baisa, { grouping: false });
}

export type AmountReading = { kind: 'empty' } | { kind: 'invalid' } | { kind: 'amount'; value: Baisa };

/** Read the amount field: empty, not an amount (or not above zero), or an amount in baisa. */
export function readAmount(text: string): AmountReading {
  if (text.trim() === '') return { kind: 'empty' };
  const value = parseOMR(text);
  if (value === null || value <= 0) return { kind: 'invalid' };
  return { kind: 'amount', value };
}

/* -------------------------------------------------------------------------- */
/*  Tenders                                                                   */
/* -------------------------------------------------------------------------- */

/** The tenders a bill can be paid with: cash and card always, delivery-app settlement on app-channel delivery orders. */
export function tenderMethods(appSettled: boolean): PaymentMethod[] {
  return appSettled ? ['delivery_app', 'card', 'cash'] : ['cash', 'card'];
}

export interface TenderPreview {
  /** Tenders already added to the bill (split tender) — what was applied, before the one being keyed. */
  base: TenderSummary;
  /** With the tender being keyed, when it can be applied. */
  next: TenderSummary | null;
  /** Why the tender being keyed cannot be applied. */
  error: 'tender_exceeds_balance' | 'invalid_payment' | null;
}

/**
 * Preview of a checkout: what the added tenders settle, and what the tender being keyed would add. Uses the store's
 * own `applyTenders`, so the paid / remaining / change figures are exactly what `payOrder` will record. A card or
 * app tender above what remains is refused here, whatever cash was taken before it.
 */
export function previewTenders(total: Baisa, added: readonly PaymentInput[], pending: PaymentInput | null): TenderPreview {
  const baseResult = applyTenders(total, added);
  const base: TenderSummary = baseResult.ok ? baseResult.value : { payments: [], paid: 0, balance: Math.max(0, total), change: 0 };
  if (!pending) return { base, next: null, error: baseResult.ok ? null : baseResult.error };
  // A card or the app is charged at most what is still shown as remaining. (The store would accept more and hand
  // the difference back from the cash already taken; at the till that is never what was meant.)
  if (pending.method !== 'cash' && pending.amount > base.balance) return { base, next: null, error: 'tender_exceeds_balance' };
  const nextResult = applyTenders(total, [...added, pending]);
  if (!nextResult.ok) return { base, next: null, error: nextResult.error };
  return { base, next: nextResult.value, error: null };
}

/* -------------------------------------------------------------------------- */
/*  Split by items                                                            */
/* -------------------------------------------------------------------------- */

/** Quantities moved to each new bill: `plan[bill][lineId] = qty`. Bill 0 of the plan is the second bill on the table. */
export type SplitPlan = Record<string, number>[];

/** The lines a bill split can move: everything on the bill but voided lines. */
export function splittableLines(order: Pick<Order, 'lines'>): OrderLine[] {
  return order.lines.filter((line) => line.status !== 'void');
}

/** Units of a line moved to new bills so far. */
export function movedQty(plan: SplitPlan, lineId: string): number {
  let moved = 0;
  for (const bill of plan) moved += bill[lineId] ?? 0;
  return moved;
}

/** Units of a line still on the original bill. */
export function keptQty(plan: SplitPlan, line: Pick<OrderLine, 'id' | 'qty'>): number {
  return line.qty - movedQty(plan, line.id);
}

/** Move `qty` units (default one, clamped to what is left) of a line from the original bill to new bill `bill`. */
export function moveToBill(plan: SplitPlan, line: Pick<OrderLine, 'id' | 'qty'>, bill: number, qty = 1): SplitPlan {
  const target = plan[bill];
  if (!target) return plan;
  const units = Math.min(Math.max(0, Math.floor(qty)), keptQty(plan, line));
  if (units <= 0) return plan;
  return plan.map((entry, index) => (index === bill ? { ...entry, [line.id]: (entry[line.id] ?? 0) + units } : entry));
}

/** Put `qty` units (default one, clamped) of a line back from new bill `bill` onto the original bill. */
export function returnFromBill(plan: SplitPlan, lineId: string, bill: number, qty = 1): SplitPlan {
  const target = plan[bill];
  const held = target?.[lineId] ?? 0;
  if (!target || held <= 0) return plan;
  const left = held - Math.min(held, Math.max(0, Math.floor(qty)));
  return plan.map((entry, index) => {
    if (index !== bill) return entry;
    const next = { ...entry };
    if (left > 0) next[lineId] = left;
    else delete next[lineId];
    return next;
  });
}

/** Units on a new bill. */
export function billUnits(bill: Record<string, number> | undefined): number {
  let units = 0;
  for (const qty of Object.values(bill ?? {})) units += qty;
  return units;
}

/** The lines of one bill of the plan (`'original'` = what stays on the bill being split), with their quantities on it. */
export function planLines(lines: readonly OrderLine[], plan: SplitPlan, bill: number | 'original'): OrderLine[] {
  const result: OrderLine[] = [];
  for (const line of lines) {
    const qty = bill === 'original' ? keptQty(plan, line) : (plan[bill]?.[line.id] ?? 0);
    if (qty > 0) result.push(qty === line.qty ? line : { ...line, qty });
  }
  return result;
}

/** Totals of one bill of the plan: the same arithmetic as the store, the bill's percentage discount carried over. */
export function planTotals(
  lines: readonly OrderLine[],
  plan: SplitPlan,
  bill: number | 'original',
  discount: Pick<OrderDiscount, 'kind' | 'value'> | undefined,
  vat: VatMode,
): OrderTotals {
  return computeOrderTotals(planLines(lines, plan, bill), discount, vat);
}

export type SplitCheck = 'ok' | 'nothing_moved' | 'nothing_left';

/** Can the plan be carried out: something moved to a new bill, and something left on the original? */
export function checkSplit(lines: readonly OrderLine[], plan: SplitPlan): SplitCheck {
  if (!plan.some((bill) => billUnits(bill) > 0)) return 'nothing_moved';
  if (!lines.some((line) => keptQty(plan, line) > 0)) return 'nothing_left';
  return 'ok';
}

/** The groups `splitOrderByLines` takes: one per new bill that holds something, in the plan's order. */
export function splitGroups(lines: readonly OrderLine[], plan: SplitPlan): SplitLineRef[][] {
  const groups: SplitLineRef[][] = [];
  for (const bill of plan) {
    const group: SplitLineRef[] = [];
    for (const line of lines) {
      const qty = bill[line.id] ?? 0;
      if (qty > 0) group.push({ lineId: line.id, qty });
    }
    if (group.length > 0) groups.push(group);
  }
  return groups;
}

/* -------------------------------------------------------------------------- */
/*  Split evenly                                                              */
/* -------------------------------------------------------------------------- */

/** How one guest of an even split paid their share. */
export interface ShareTender {
  method: 'cash' | 'card';
  /** The guest's share when they paid (the bill may change while the others pay). */
  share: Baisa;
  /** Cash: what the guest handed over (at least the share). Card: the share. */
  amount: Baisa;
  reference?: string;
}

/** Change handed back to one guest. */
export function shareChange(tender: Pick<ShareTender, 'method' | 'share' | 'amount'>): Baisa {
  return tender.method === 'cash' ? Math.max(0, tender.amount - tender.share) : 0;
}

/** A guest paid a share that no longer matches the bill (it changed on another screen while the others paid). */
export function sharesStale(shares: readonly Baisa[], collected: readonly (ShareTender | null)[]): boolean {
  return collected.length !== shares.length || collected.some((tender, index) => tender !== null && tender.share !== shares[index]);
}

/**
 * The tenders of an even split as `payOrder` takes them: one per guest with its `part`, cash tenders carrying
 * their `share` so each guest gets their own change. `null` while a guest has not paid.
 */
export function shareTenders(collected: readonly (ShareTender | null)[]): PaymentInput[] | null {
  const tenders: PaymentInput[] = [];
  for (const [index, tender] of collected.entries()) {
    if (!tender) return null;
    const reference = tender.reference?.trim();
    tenders.push({
      method: tender.method,
      amount: tender.method === 'card' ? tender.share : tender.amount,
      part: index + 1,
      ...(tender.method === 'cash' ? { share: tender.share } : {}),
      ...(reference ? { reference } : {}),
    });
  }
  return tenders;
}

/* -------------------------------------------------------------------------- */
/*  Discount                                                                  */
/* -------------------------------------------------------------------------- */

export type DiscountCheck = 'ok' | 'empty' | 'invalid_discount' | 'discount_exceeds_subtotal';

/** The same checks `applyDiscount` makes on the value: a percentage in (0, 100], an amount of whole baisa up to the bill. */
export function checkDiscount(kind: DiscountKind, value: number | null, gross: Baisa): DiscountCheck {
  if (value === null) return 'empty';
  if (kind === 'percent') return value > 0 && value <= 100 ? 'ok' : 'invalid_discount';
  if (!Number.isInteger(value) || value <= 0) return 'invalid_discount';
  return value > gross ? 'discount_exceeds_subtotal' : 'ok';
}

/** The bill with a discount applied (what the guest would pay). */
export function discountedTotals(order: Pick<Order, 'lines'>, kind: DiscountKind, value: number, vat: VatMode): OrderTotals {
  return computeOrderTotals(order.lines, { kind, value }, vat);
}

/* -------------------------------------------------------------------------- */
/*  Merge and move                                                            */
/* -------------------------------------------------------------------------- */

/** Other occupied tables whose bills can be merged into this order (`tableId` = the order's own table). */
export function mergeCandidates(tables: readonly TableState[], tableId: string | undefined): TableState[] {
  return tables.filter((state) => state.status !== 'free' && state.table.id !== tableId && state.orders.length > 0);
}

/** Free tables an order can move to, in floor-plan order. */
export function freeTables(tables: readonly TableState[]): TableState[] {
  return tables.filter((state) => state.status === 'free');
}

/** Does any bill of the list carry a discount (merging is refused until it is removed)? */
export function anyDiscount(orders: readonly Pick<Order, 'discount'>[]): boolean {
  return orders.some((order) => !!order.discount);
}
