/**
 * Error codes returned by the restaurant store actions (`Result<T, Code>`).
 * `messages.ts` maps every code to a bilingual message (`RESTAURANT_ERRORS`,
 * `errorMessage(code)`), so screens never need their own wording.
 */
import type { ModifierError, TenderError } from './pricing';

/**
 * `forbidden`: the signed-in user's role may not perform the action (or nobody is signed in).
 * `data_unavailable`: the café's saved data could not be read on this load (`restaurantDataUnavailable()`), so
 * nothing may be recorded until the page is reloaded.
 */
export type AccessError = 'forbidden' | 'data_unavailable';

/**
 * Manager approval was needed and not given: no reason was typed, the signed-in user is not a manager and
 * gave no PIN (`approval_required`), the PIN is not a manager's (`invalid_pin`), or approval by PIN is locked
 * for a minute after five wrong PINs in a row (`pin_locked` — `approvalPinLockSecondsRemaining('restaurant')`
 * from `@/core/auth` gives the countdown).
 */
export type ApprovalError = 'reason_required' | 'approval_required' | 'invalid_pin' | 'pin_locked';

type OrderOpen = 'order_not_found' | 'order_not_open';

/** `openOrder` */
export type OpenOrderError =
  | AccessError
  | 'invalid_mode'
  | 'branch_not_found'
  | 'table_required'
  | 'table_not_found'
  | 'invalid_guests'
  | 'channel_required'
  | 'channel_not_found';

/** Validation of a line's item, size, modifiers and quantity. */
export type LineInputError = 'item_not_found' | 'item_unavailable' | 'size_not_found' | 'invalid_qty' | ModifierError;

/** `addLine` */
export type AddLineError = AccessError | OrderOpen | LineInputError;
/** `updateLine` */
export type UpdateLineError = AccessError | OrderOpen | LineInputError | 'line_not_found' | 'line_already_sent';
/** `removeLine` */
export type RemoveLineError = AccessError | OrderOpen | 'line_not_found' | 'line_already_sent';
/** `setOrderDetails` */
export type OrderDetailsError = AccessError | OrderOpen | 'invalid_guests' | 'channel_not_found';
/** `sendToKitchen` */
export type SendError = AccessError | OrderOpen | 'nothing_to_send';
/** `markBillPrinted` */
export type BillError = AccessError | OrderOpen | 'empty_order';
/** `voidLine` */
export type VoidLineError = AccessError | OrderOpen | 'line_not_found' | 'line_already_void' | ApprovalError;
/** `applyDiscount` */
export type DiscountError = AccessError | OrderOpen | 'empty_order' | 'invalid_discount' | 'discount_exceeds_subtotal' | ApprovalError;
/** `removeDiscount` */
export type RemoveDiscountError = AccessError | OrderOpen | 'no_discount';
/** `payOrder` */
export type PayError = AccessError | OrderOpen | 'empty_order' | 'no_open_shift' | 'invalid_tender' | TenderError;
/** `voidOrder` */
export type VoidOrderError =
  | AccessError
  | 'order_not_found'
  | 'order_already_void'
  | 'no_open_shift'
  | 'insufficient_drawer_cash'
  | ApprovalError;
/** `splitOrderByLines` */
export type SplitError = AccessError | OrderOpen | 'invalid_split' | 'line_not_found' | 'invalid_split_qty' | 'discount_blocks_split';
/** `splitOrderEvenly` */
export type EvenSplitError = OrderOpen | 'empty_order' | 'invalid_parts';
/** `mergeOrders` */
export type MergeError = AccessError | OrderOpen | 'same_order' | 'branch_mismatch' | 'discount_blocks_merge';
/** `moveOrderToTable` */
export type MoveTableError = AccessError | OrderOpen | 'not_dine_in' | 'table_not_found' | 'table_occupied';

/** `startLines`, `bumpTicket`, `recallTicket`, `serveTicket` */
export type KdsError = AccessError | 'ticket_not_found' | 'nothing_to_start' | 'nothing_to_bump' | 'nothing_to_recall' | 'nothing_to_serve';
/** `setLineStatus` */
export type LineStatusError = AccessError | 'order_not_found' | 'line_not_found' | 'invalid_transition';

/** `openShift` */
export type OpenShiftError = AccessError | 'branch_not_found' | 'shift_already_open' | 'invalid_amount';
/** `addCashMovement` */
export type CashMovementError =
  | AccessError
  | 'shift_not_found'
  | 'shift_not_open'
  | 'invalid_kind'
  | 'invalid_amount'
  | 'reason_required';
/** `closeShift` */
export type CloseShiftError =
  | AccessError
  | 'shift_not_found'
  | 'shift_not_open'
  | 'invalid_amount'
  | 'open_orders'
  | 'approval_required'
  | 'invalid_pin'
  | 'pin_locked';

/** `addMenuItem`, `updateMenuItem` */
export type MenuItemError =
  | AccessError
  | 'item_not_found'
  | 'category_not_found'
  | 'name_required'
  | 'invalid_price'
  | 'invalid_sizes'
  | 'modifier_group_not_found'
  | 'invalid_station'
  | 'invalid_prep_minutes';
/** `setItemAvailability` */
export type AvailabilityError = AccessError | 'item_not_found';
/** `addCategory`, `updateCategory` */
export type CategoryError = AccessError | 'category_not_found' | 'name_required' | 'invalid_station';
/** `addModifierGroup`, `updateModifierGroup` */
export type ModifierGroupError =
  | AccessError
  | 'modifier_group_not_found'
  | 'name_required'
  | 'invalid_min_max'
  | 'invalid_options'
  | 'invalid_price'
  | 'ingredient_not_found'
  | 'invalid_qty';
/** `setRecipe` */
export type RecipeError = AccessError | 'item_not_found' | 'size_not_found' | 'ingredient_not_found' | 'invalid_qty';

/** `addIngredient`, `updateIngredient` */
export type IngredientError =
  | AccessError
  | 'ingredient_not_found'
  | 'name_required'
  | 'duplicate_ingredient'
  | 'invalid_unit'
  | 'invalid_category'
  | 'invalid_qty'
  | 'invalid_amount';
/** `receiveRestock` */
export type RestockError =
  | AccessError
  | 'supplier_required'
  | 'invoice_no_required'
  | 'duplicate_invoice'
  | 'invalid_date'
  | 'lines_required'
  | 'ingredient_not_found'
  | 'invalid_qty'
  | 'invalid_amount'
  | 'invalid_method';
/** `payRestockInvoice` */
export type RestockPaymentError = AccessError | 'invoice_not_found' | 'invalid_amount' | 'exceeds_balance' | 'invalid_method' | 'invalid_date';
/** `logWastage` */
export type WastageError =
  | AccessError
  | 'invalid_target'
  | 'ingredient_not_found'
  | 'item_not_found'
  | 'size_not_found'
  | 'no_recipe'
  | 'invalid_qty'
  | 'invalid_reason'
  | 'insufficient_stock';
/** `adjustIngredientStock` */
export type StockAdjustError = AccessError | 'ingredient_not_found' | 'invalid_qty';
/** `discardExpiredBatches` */
export type DiscardError = AccessError;

/** `addComplianceDoc`, `updateComplianceDoc`, `renewComplianceDoc` */
export type ComplianceError =
  | AccessError
  | 'document_not_found'
  | 'branch_not_found'
  | 'invalid_type'
  | 'title_required'
  | 'number_required'
  | 'invalid_dates'
  | 'invalid_amount';

/** `addBranch`, `updateBranch`, `setActiveBranch` */
export type BranchError =
  | AccessError
  | 'branch_not_found'
  | 'duplicate_branch'
  | 'invalid_branch_id'
  | 'name_required'
  | 'license_required'
  | 'invalid_tables'
  | 'table_occupied'
  | 'branch_has_open_orders'
  | 'branch_in_use'
  | 'branch_inactive';
/** `updateDeliveryChannel` */
export type ChannelError = AccessError | 'channel_not_found' | 'invalid_commission';
/** `recordExpense` */
export type ExpenseError = AccessError | 'invalid_category' | 'invalid_amount' | 'memo_required' | 'invalid_date';

/** Every error code a restaurant action can return. */
export type RestaurantError =
  | OpenOrderError
  | AddLineError
  | UpdateLineError
  | RemoveLineError
  | OrderDetailsError
  | SendError
  | BillError
  | VoidLineError
  | DiscountError
  | RemoveDiscountError
  | PayError
  | VoidOrderError
  | SplitError
  | EvenSplitError
  | MergeError
  | MoveTableError
  | KdsError
  | LineStatusError
  | OpenShiftError
  | CashMovementError
  | CloseShiftError
  | MenuItemError
  | AvailabilityError
  | CategoryError
  | ModifierGroupError
  | RecipeError
  | IngredientError
  | RestockError
  | RestockPaymentError
  | WastageError
  | StockAdjustError
  | ComplianceError
  | BranchError
  | ChannelError
  | ExpenseError;
