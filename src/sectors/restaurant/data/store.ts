/**
 * Restaurant store: the persisted state hook plus every business action.
 *
 * Actions are plain functions (not methods on the store), mirroring the core
 * `auth` / `ledger` modules: call them from event handlers, check the
 * `Result`, and map an error code to a message with `errorMessage(code)`.
 *
 * ```ts
 * const result = payOrder(order.id, [{ method: 'cash', amount: omr(10) }]);
 * if (!result.ok) toast.error(tr(errorMessage(result.error)));
 * else printReceipt(result.value);
 * ```
 *
 * Every action checks the signed-in user's role (`RESTAURANT_ROLES`), so the
 * rules hold even if a screen forgets to hide a button. An action either
 * succeeds completely — state, group ledger and audit trail — or changes
 * nothing.
 */
import { audit } from '@/core/audit';
import { approvalPinLockSecondsRemaining, canAccessWorkspace, getCurrentUser, verifyManagerPin, type User } from '@/core/auth';
import { addDays, nowISO, todayISO } from '@/core/date';
import { compactLedger, postLedger, postLedgerMany, reverseLedgerByRef } from '@/core/ledger';
import { uid } from '@/core/lib/ids';
import { ensureDocSequence, nextDocNumber } from '@/core/numbering';
import { getVatConfig } from '@/core/settings';
import { err, type Baisa, type Result } from '@/core/types';
import type {
  AddLineError,
  AvailabilityError,
  BillError,
  BranchError,
  CashMovementError,
  CategoryError,
  ChannelError,
  CloseShiftError,
  ComplianceError,
  DiscardError,
  DiscountError,
  EvenSplitError,
  ExpenseError,
  IngredientError,
  KdsError,
  LineStatusError,
  MenuItemError,
  MergeError,
  ModifierGroupError,
  MoveTableError,
  OpenOrderError,
  OpenShiftError,
  OrderDetailsError,
  PayError,
  RecipeError,
  RemoveDiscountError,
  RemoveLineError,
  RestockError,
  RestockPaymentError,
  SendError,
  SplitError,
  StockAdjustError,
  UpdateLineError,
  VoidLineError,
  VoidOrderError,
  WastageError,
} from './errors';
import { REF_TYPES, SECTOR } from './ledger';
import * as admin from './rules/admin';
import * as inventory from './rules/inventory';
import * as kds from './rules/kds';
import * as menu from './rules/menu';
import * as pos from './rules/pos';
import * as shifts from './rules/shift';
import { refreshFromOtherWindows, restaurantDataUnavailable, useRestaurant } from './state';
import { Tx, type Actor, type Rule, type TxEnv } from './tx';
import type {
  AddLineInput,
  ApprovalInput,
  BranchConfig,
  BranchInput,
  BranchPatch,
  CashMovementInput,
  CategoryInput,
  CloseShiftInput,
  ComplianceDoc,
  ComplianceDocInput,
  ComplianceDocPatch,
  ComplianceRenewalInput,
  DeliveryChannel,
  DeliveryChannelConfig,
  DiscountInput,
  ExpenseInput,
  Ingredient,
  IngredientInput,
  IngredientPatch,
  LineStatus,
  MenuCategory,
  MenuItem,
  MenuItemInput,
  ModifierGroup,
  ModifierGroupInput,
  OpenOrderInput,
  Order,
  OrderDetailsInput,
  OrderLine,
  PaymentInput,
  Recipe,
  RecipeLine,
  RestockInput,
  RestockInvoice,
  RestockPaymentInput,
  Shift,
  SplitLineRef,
  Station,
  StockAdjustmentInput,
  StockItem,
  UpdateLineInput,
  VoidOrderInput,
  WastageEntry,
  WastageInput,
} from './types';

export { useRestaurant, useRestaurantQuery, getRestaurant, seedRestaurantData, persistedRestaurantState, restaurantDataUnavailable } from './state';
export { RESTAURANT_ROLES, can as canDo, stationPermission, type RestaurantPermission } from './permissions';
export {
  ORDER_RETENTION_DAYS,
  MAX_RETAINED_ORDERS,
  ARCHIVE_RETENTION_DAYS,
  SHIFT_RETENTION,
  RECORD_RETENTION_DAYS,
} from './rules/shift';

/* -------------------------------------------------------------------------- */
/*  Live transaction                                                          */
/* -------------------------------------------------------------------------- */

const toActor = (user: User): Actor => ({ id: user.employeeId, role: user.role, name_en: user.name_en, name_ar: user.name_ar });

/** The real world: the signed-in user, the wall clock, the VAT settings and the platform's number sequences. */
const liveEnv: TxEnv = {
  mode: 'live',
  now: nowISO,
  actor: () => {
    const user = getCurrentUser();
    return user && canAccessWorkspace(user, 'restaurant') ? toActor(user) : null;
  },
  vat: getVatConfig,
  id: uid,
  nextNumber: (prefix, floor, year) => {
    // The store is shared between windows but the sequence store is not: never reissue a number the data already holds.
    ensureDocSequence(prefix, floor, year);
    return nextDocNumber(prefix, { year });
  },
  verifyManagerPin: (pin) => {
    const manager = verifyManagerPin('restaurant', pin);
    if (manager) return toActor(manager);
    // Five wrong PINs in a row lock approval by PIN for a minute (even the right PIN is refused meanwhile).
    return approvalPinLockSecondsRemaining('restaurant') > 0 ? 'locked' : null;
  },
};

/** Run a rule against the live store and, when it succeeds, commit its state, ledger postings and audit entries. */
function run<T, E extends string>(rule: Rule<T, E>): Result<T, E> {
  // The saved data was not read on this load: record nothing rather than trade on an empty store.
  if (restaurantDataUnavailable()) return err('data_unavailable' as E);
  // Another window (the kitchen display, a second till) may have saved a change this one has not heard of yet.
  refreshFromOtherWindows();
  const tx = new Tx(useRestaurant.getState(), liveEnv);
  const result = rule(tx);
  if (!result.ok) return result;
  if (tx.changed) {
    try {
      useRestaurant.setState(tx.data, true);
    } catch (error) {
      // The state is already updated in memory; only writing it to storage failed (quota). Keep trading —
      // the ledger and the audit trail must still record what happened.
      console.error('[restaurant] the store could not be saved to this device', error);
    }
  }
  for (const effect of tx.effects) {
    if (effect.kind === 'post') postLedger(effect.input);
    else if (reverseLedgerByRef(effect.ref, effect.memo) === 0) postLedgerMany(effect.otherwise);
  }
  for (const event of tx.audits) audit(event);
  return result;
}

/* -------------------------------------------------------------------------- */
/*  POS — orders and lines                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Open an order in the active branch: dine-in (needs `tableId`; `guests`
 * defaults to 1), takeaway, drive-up (car plate / description) or delivery
 * (needs `channel`). A dine-in table holds one bill at a time — opening an
 * occupied table returns the order already seated there.
 * Roles: manager, cashier, waiter.
 */
export function openOrder(input: OpenOrderInput): Result<Order, OpenOrderError> {
  return run((tx) => pos.openOrder(tx, input));
}

/**
 * Add a menu item to an open order. Checks that the item is available, the
 * size exists and every modifier group's `min` / `max` is respected. The same
 * selection tapped again raises the quantity of the unsent line.
 */
export function addLine(orderId: string, input: AddLineInput): Result<OrderLine, AddLineError> {
  return run((tx) => pos.addLine(tx, orderId, input));
}

/** Change quantity, note, size or modifiers of a line that has not been sent to the kitchen yet. */
export function updateLine(orderId: string, lineId: string, patch: UpdateLineInput): Result<OrderLine, UpdateLineError> {
  return run((tx) => pos.updateLine(tx, orderId, lineId, patch));
}

/** Remove a line that has not been sent to the kitchen yet (use `voidLine` once it has). */
export function removeLine(orderId: string, lineId: string): Result<Order, RemoveLineError> {
  return run((tx) => pos.removeLine(tx, orderId, lineId));
}

/** Guests, customer, car and delivery details of an open order. An empty string clears a text field. */
export function setOrderDetails(orderId: string, patch: OrderDetailsInput): Result<Order, OrderDetailsError> {
  return run((tx) => pos.setOrderDetails(tx, orderId, patch));
}

/**
 * Fire the unsent lines of an order to the kitchen and barista displays as
 * one batch. The order stays open (hold / recall is simply an open order).
 */
export function sendToKitchen(orderId: string): Result<{ order: Order; batchId: string; lineIds: string[] }, SendError> {
  return run((tx) => pos.sendToKitchen(tx, orderId));
}

/** Record that the bill was printed for the guest; the table shows as "bill printed" until the order changes. */
export function markBillPrinted(orderId: string): Result<Order, BillError> {
  return run((tx) => pos.markBillPrinted(tx, orderId));
}

/**
 * Void a line. An unsent line is simply removed. A line already sent to the
 * kitchen needs a reason and manager approval (the signed-in user is a
 * manager, or `managerPin` is a manager's PIN); it stays on the order as
 * `void`, is excluded from the totals and shows as cancelled on the KDS.
 */
export function voidLine(orderId: string, lineId: string, input: ApprovalInput): Result<Order, VoidLineError> {
  return run((tx) => pos.voidLine(tx, orderId, lineId, input));
}

/**
 * Apply a bill discount — a percentage (0–100] or an amount in baisa not
 * above the bill. Always needs a reason and manager approval.
 */
export function applyDiscount(orderId: string, input: DiscountInput): Result<Order, DiscountError> {
  return run((tx) => pos.applyDiscount(tx, orderId, input));
}

/** Take the discount off an open order. */
export function removeDiscount(orderId: string): Result<Order, RemoveDiscountError> {
  return run((tx) => pos.removeDiscount(tx, orderId));
}

/**
 * Take payment and issue the receipt. Needs an open shift in the order's
 * branch; roles: cashier, manager. Any mix of tenders (split tender): card
 * and delivery-app amounts may not exceed what is due, cash may — the change
 * is computed to the baisa — and together they must settle the total exactly.
 * Deducts ingredient stock through the recipes (FEFO; the shelf stops at zero
 * and a shortfall is carried on the stock row — a sale is never refused for
 * stock) and posts revenue, VAT, cost of goods and delivery commission to the
 * group ledger. Returns the paid order for the receipt.
 */
export function payOrder(orderId: string, payments: readonly PaymentInput[]): Result<Order, PayError> {
  return run((tx) => pos.payOrder(tx, orderId, payments));
}

/**
 * Void an order. An open order nothing of which was fired to the kitchen is
 * simply discarded (no reason, no approval — `orderNeedsVoidApproval(order)`
 * tells which case applies). Otherwise a reason and manager approval are
 * needed: an open order is cancelled; a paid order is refunded out of the open
 * shift — its ledger postings are reversed and the cash part lowers the
 * drawer's expected cash; the stock is not returned (the food was made) unless
 * `restock` is set.
 */
export function voidOrder(orderId: string, input: VoidOrderInput): Result<Order, VoidOrderError> {
  return run((tx) => pos.voidOrder(tx, orderId, input));
}

/**
 * Split a bill by lines: each group of line ids (or `{ lineId, qty }` for part
 * of a line) becomes a new order on the same table. Returns the original
 * order and the new ones.
 */
export function splitOrderByLines(
  orderId: string,
  lineIdGroups: readonly (readonly SplitLineRef[])[],
): Result<{ order: Order; children: Order[] }, SplitError> {
  return run((tx) => pos.splitOrderByLines(tx, orderId, lineIdGroups));
}

/**
 * Equal shares of an open bill for `parts` guests; they add up to the total
 * exactly. Nothing is stored — pay with one tender per share:
 * `payOrder(id, shares.map((share, i) => ({ method: 'card', amount: share, part: i + 1 })))`.
 * A guest who pays cash hands over `amount` and settles `share`:
 * `{ method: 'cash', amount: 5000, share, part: 1 }` — the rest is that guest's change.
 */
export function splitOrderEvenly(orderId: string, parts: number): Result<Baisa[], EvenSplitError> {
  return run((tx) => pos.splitOrderEvenly(tx, orderId, parts));
}

/** Merge two open orders into one bill (two tables joining); the source table is freed. */
export function mergeOrders(targetOrderId: string, sourceOrderId: string): Result<Order, MergeError> {
  return run((tx) => pos.mergeOrders(tx, targetOrderId, sourceOrderId));
}

/** Move a dine-in party (the order and any split bills seated with it) to a free table. */
export function moveOrderToTable(orderId: string, tableId: string): Result<Order, MoveTableError> {
  return run((tx) => pos.moveOrderToTable(tx, orderId, tableId));
}

/* -------------------------------------------------------------------------- */
/*  Kitchen & barista display                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Start a ticket (`sent → preparing`). Roles: chef (kitchen), barista (barista), manager.
 *
 * A ticket is one fired batch at one station (`KdsTicket.batchId` + `station`); pass `ticket.orderId` as
 * `orderId`. After a bill split the ticket's lines sit on several bills and all of them move together.
 */
export function startLines(orderId: string, batchId: string, station: Station): Result<Order, KdsError> {
  return run((tx) => kds.startLines(tx, orderId, batchId, station));
}

/** One-tap bump: everything not void in the ticket becomes `ready`. */
export function bumpTicket(orderId: string, batchId: string, station: Station): Result<Order, KdsError> {
  return run((tx) => kds.bumpTicket(tx, orderId, batchId, station));
}

/** Undo a bump: the ticket's ready lines go back to `preparing` and it returns to the board. */
export function recallTicket(orderId: string, batchId: string, station: Station): Result<Order, KdsError> {
  return run((tx) => kds.recallTicket(tx, orderId, batchId, station));
}

/** Hand a ready ticket over (`ready → served`); it leaves the board. Any restaurant role. */
export function serveTicket(orderId: string, batchId: string, station: Station): Result<Order, KdsError> {
  return run((tx) => kds.serveTicket(tx, orderId, batchId, station));
}

/** Move a single line along the kitchen flow, forward or one step back. */
export function setLineStatus(orderId: string, lineId: string, status: LineStatus): Result<Order, LineStatusError> {
  return run((tx) => kds.setLineStatus(tx, orderId, lineId, status));
}

/* -------------------------------------------------------------------------- */
/*  Shift & cash drawer                                                       */
/* -------------------------------------------------------------------------- */

/** Open the cash drawer for a shift in the active branch (one open shift per branch). Roles: cashier, manager. */
export function openShift(input: { openingFloat: Baisa }): Result<Shift, OpenShiftError> {
  return run((tx) => shifts.openShift(tx, input));
}

/** Record a cash drop, pay-in or pay-out. Drops and pay-outs cannot exceed the cash in the drawer. */
export function addCashMovement(shiftId: string, input: CashMovementInput): Result<Shift, CashMovementError> {
  return run((tx) => shifts.addCashMovement(tx, shiftId, input));
}

/**
 * Close a shift with a blind count: only after `countedCash` is submitted are
 * the expected cash, the variance and the Z-report computed and stored on the
 * shift. Refused while orders are still open in the branch unless
 * `force: true` with manager approval.
 */
export function closeShift(shiftId: string, input: CloseShiftInput): Result<Shift, CloseShiftError> {
  const result = run((tx) => shifts.closeShift(tx, shiftId, input));
  if (result.ok) compactReceiptPostings();
  return result;
}

/**
 * Days before today whose receipts keep their own ledger postings (so the
 * ledger can be drilled down to the receipt and a refund reverses them by
 * number). Earlier days are folded into daily summaries.
 */
export const LEDGER_DETAIL_DAYS = 1;

/**
 * Housekeeping for the group ledger, which is shared by the whole platform:
 * a paid receipt posts three or four entries, so the receipt postings of
 * earlier days are folded into one summary per day, category and branch
 * (`compactLedger` — every total stays exactly as it was). A receipt whose
 * postings were folded can still be refunded: the refund then posts mirror
 * entries instead of reversing by number.
 */
function compactReceiptPostings(): void {
  try {
    compactLedger({ sector: SECTOR, refTypes: [REF_TYPES.receipt], before: addDays(todayISO(), -LEDGER_DETAIL_DAYS) });
  } catch (error) {
    // Housekeeping only: the postings stay as they are and are folded next time.
    console.error('[restaurant] the receipt postings could not be folded into daily summaries', error);
  }
}

/**
 * Housekeeping for the storage budget: fold closed orders that left the
 * retention window into the sales aggregates, trim old records, and fold the
 * receipt postings of earlier days in the group ledger into daily summaries.
 * Runs on load and whenever a shift is closed; safe to call at any time.
 * Returns the number of order documents archived.
 */
export function archiveOldOrders(): number {
  if (restaurantDataUnavailable()) return 0;
  const result = run((tx) => ({ ok: true as const, value: shifts.archiveOldOrders(tx) }));
  compactReceiptPostings();
  return result.ok ? result.value : 0;
}

/* -------------------------------------------------------------------------- */
/*  Menu                                                                      */
/* -------------------------------------------------------------------------- */

/** Add a menu item. Role: manager. */
export function addMenuItem(input: MenuItemInput): Result<MenuItem, MenuItemError> {
  return run((tx) => menu.addMenuItem(tx, input));
}

/**
 * Change a menu item (pass `sizes: []` to stop selling it in sizes, `active: false` to take it off the menu
 * while keeping it in the sales history). Open orders keep their lines and prices.
 */
export function updateMenuItem(id: string, patch: Partial<MenuItemInput>): Result<MenuItem, MenuItemError> {
  return run((tx) => menu.updateMenuItem(tx, id, patch));
}

/** Mark an item sold out (86) or available again. Roles: manager, cashier, chef, barista. */
export function setItemAvailability(id: string, available: boolean): Result<MenuItem, AvailabilityError> {
  return run((tx) => menu.setItemAvailability(tx, id, available));
}

/** Add a menu category. */
export function addCategory(input: CategoryInput): Result<MenuCategory, CategoryError> {
  return run((tx) => menu.addCategory(tx, input));
}

/** Rename, re-route, re-order or hide a menu category. */
export function updateCategory(id: string, patch: Partial<CategoryInput>): Result<MenuCategory, CategoryError> {
  return run((tx) => menu.updateCategory(tx, id, patch));
}

/** Add a modifier group; attach it to items with `updateMenuItem({ modifierGroupIds })`. */
export function addModifierGroup(input: ModifierGroupInput): Result<ModifierGroup, ModifierGroupError> {
  return run((tx) => menu.addModifierGroup(tx, input));
}

/** Change a modifier group's name, limits or options. */
export function updateModifierGroup(id: string, patch: Partial<ModifierGroupInput>): Result<ModifierGroup, ModifierGroupError> {
  return run((tx) => menu.updateModifierGroup(tx, id, patch));
}

/**
 * Set the recipe of a menu item for one size, or `null` for the general
 * recipe used by sizes without their own. An empty list removes the recipe
 * (the result is then `null`).
 */
export function setRecipe(itemId: string, sizeId: string | null, lines: readonly RecipeLine[]): Result<Recipe | null, RecipeError> {
  return run((tx) => menu.setRecipe(tx, itemId, sizeId, lines));
}

/* -------------------------------------------------------------------------- */
/*  Inventory                                                                 */
/* -------------------------------------------------------------------------- */

/** Add an ingredient to the shared catalogue. Role: manager. */
export function addIngredient(input: IngredientInput): Result<Ingredient, IngredientError> {
  return run((tx) => inventory.addIngredient(tx, input));
}

/** Change an ingredient's details, or its reorder point in the active branch. */
export function updateIngredient(id: string, patch: IngredientPatch): Result<Ingredient, IngredientError> {
  return run((tx) => inventory.updateIngredient(tx, id, patch));
}

/**
 * Receive a supplier delivery: adds stock lots, re-averages each ingredient's
 * cost rate (`costMilli`), records the invoice (settled when `paid` is set)
 * and posts its input VAT.
 */
export function receiveRestock(input: RestockInput): Result<RestockInvoice, RestockError> {
  return run((tx) => inventory.receiveRestock(tx, input));
}

/** Record a payment to the supplier of a restock invoice. */
export function payRestockInvoice(id: string, input: RestockPaymentInput): Result<RestockInvoice, RestockPaymentError> {
  return run((tx) => inventory.payRestockInvoice(tx, id, input));
}

/**
 * Log wastage of an ingredient (base units) or a prepared menu item
 * (portions, exploded through its recipe): deducts stock FEFO, computes the
 * cost and posts it to wastage. An ingredient cannot be written off beyond
 * the stock on record (`insufficient_stock`). Roles: chef, barista, manager.
 */
export function logWastage(input: WastageInput): Result<WastageEntry, WastageError> {
  return run((tx) => inventory.logWastage(tx, input));
}

/**
 * Correct an ingredient's stock to the counted quantity. The difference to
 * the books (the shelf minus any shortfall carried from sales) is posted as
 * stock count variance, and the shortfall is cleared.
 */
export function adjustIngredientStock(ingredientId: string, input: StockAdjustmentInput): Result<StockItem, StockAdjustError> {
  return run((tx) => inventory.adjustIngredientStock(tx, ingredientId, input));
}

/** Write off every expired lot of the active branch as wastage (reason `expired`). Returns the entries created. */
export function discardExpiredBatches(): Result<WastageEntry[], DiscardError> {
  return run((tx) => inventory.discardExpiredBatches(tx));
}

/* -------------------------------------------------------------------------- */
/*  Compliance, branches, channels, expenses                                  */
/* -------------------------------------------------------------------------- */

/** Register a licence, contract, certificate or staff health card. Role: manager. */
export function addComplianceDoc(input: ComplianceDocInput): Result<ComplianceDoc, ComplianceError> {
  return run((tx) => admin.addComplianceDoc(tx, input));
}

/**
 * Correct the title, holder or notes of a compliance document, or a mistyped number or date of its current
 * validity period (a new period is a renewal). Role: manager.
 */
export function updateComplianceDoc(id: string, patch: ComplianceDocPatch): Result<ComplianceDoc, ComplianceError> {
  return run((tx) => admin.updateComplianceDoc(tx, id, patch));
}

/** Renew a compliance document with new dates (and number); an optional fee is posted to licences & other. */
export function renewComplianceDoc(id: string, input: ComplianceRenewalInput): Result<ComplianceDoc, ComplianceError> {
  return run((tx) => admin.renewComplianceDoc(tx, id, input));
}

/** Add a branch: it shares the menu and starts with its own tables, stock, shifts and compliance documents. */
export function addBranch(input: BranchInput): Result<BranchConfig, BranchError> {
  return run((tx) => admin.addBranch(tx, input));
}

/**
 * Change a branch's details, receipt footer or floor plan (`tables`). A branch with open orders, or the one
 * this device works in, cannot be deactivated.
 */
export function updateBranch(id: string, patch: BranchPatch): Result<BranchConfig, BranchError> {
  return run((tx) => admin.updateBranch(tx, id, patch));
}

/** Switch this device to another branch. */
export function setActiveBranch(id: string): Result<BranchConfig, BranchError> {
  return run((tx) => admin.setActiveBranch(tx, id));
}

/** Change a delivery channel's commission rate or switch it on or off. */
export function updateDeliveryChannel(
  id: DeliveryChannel,
  patch: { commissionPct?: number; active?: boolean },
): Result<DeliveryChannelConfig, ChannelError> {
  return run((tx) => admin.updateDeliveryChannel(tx, id, patch));
}

/** Record an overhead expense (salaries, rent, utilities, licences & other) in the group ledger. Returns its `EXP-` number. */
export function recordExpense(input: ExpenseInput): Result<{ number: string }, ExpenseError> {
  return run((tx) => admin.recordExpense(tx, input));
}

// Fold any orders that aged out of the retention window while the app was closed.
archiveOldOrders();
