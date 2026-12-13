/**
 * Restaurants & Cafés (S28) — domain model.
 *
 * Conventions (see docs/ARCHITECTURE.md):
 *  - money is an integer number of baisa (`Baisa`);
 *  - ingredient unit costs are far below one baisa per gram, so they are an
 *    integer rate in `MilliBaisa` (thousandths of a baisa) per base unit;
 *  - calendar dates are Oman-local `YYYY-MM-DD` (`ISODate`), instants are ISO UTC;
 *  - user-facing data fields come in `<field>_ar` / `<field>_en` pairs;
 *  - people are referenced by employee id (`RC-3002`) — resolve names with `findUser` from `@/core/auth`.
 */
import type { DocumentTotals } from '@/core/money';
import type { Baisa, ISODate, ISODateTime, Named } from '@/core/types';

/* -------------------------------------------------------------------------- */
/*  Shared                                                                    */
/* -------------------------------------------------------------------------- */

/** Thousandths of a baisa. `400` = 0.400 baisa per gram = 0.400 OMR per kilogram. */
export type MilliBaisa = number;

/** Free text typed once (used for both languages) or given in both languages. */
export type BilingualText = string | { ar: string; en: string };

/** VAT mode applied to menu prices — the shape returned by `getVatConfig()` / `useVat()` in `@/core/settings`. */
export interface VatMode {
  vatEnabled: boolean;
  /** 0 when VAT is disabled. */
  ratePct: number;
  /** Menu prices already include VAT (shelf prices) — otherwise VAT is added on top. */
  menuPricesIncludeVat: boolean;
}

/** An inclusive range of Oman calendar dates. */
export interface Period {
  from: ISODate;
  to: ISODate;
}

/* -------------------------------------------------------------------------- */
/*  Branches, tables, delivery channels                                       */
/* -------------------------------------------------------------------------- */

export type TableZone = 'indoor' | 'family' | 'terrace';
export const TABLE_ZONES: readonly TableZone[] = ['indoor', 'family', 'terrace'];

export type TableShape = 'rect' | 'round';

/** A table on the floor map. Geometry is on a 0–100 grid (percent of the floor canvas). */
export interface DiningTable {
  id: string;
  /** Short label printed on the map and the bill: `T4`, `F2`, `O1`. */
  label: string;
  seats: number;
  zone: TableZone;
  x: number;
  y: number;
  w: number;
  h: number;
  shape: TableShape;
}

/** One restaurant branch: identity, licence, receipt footer and floor plan. */
export interface BranchConfig extends Named {
  /** Matches `BRANCHES` in `@/core/company` for Branch 1 (`BR1-MAWALEH`). */
  id: string;
  address_ar: string;
  address_en: string;
  phone?: string;
  /** Municipal licence number, e.g. `L3326069`. */
  licenseNo: string;
  /** Registered commercial activity code, e.g. `561007`. */
  activityCode: string;
  receiptFooter_ar: string;
  receiptFooter_en: string;
  /** Floor plan of the branch. */
  tables: DiningTable[];
  active: boolean;
  createdAt: ISODateTime;
}

export type DeliveryChannel = 'talabat' | 'akeed' | 'own_driver';
export const DELIVERY_CHANNELS: readonly DeliveryChannel[] = ['talabat', 'akeed', 'own_driver'];

/** A delivery sales channel. Aggregator apps collect the money and charge a commission. */
export interface DeliveryChannelConfig extends Named {
  id: DeliveryChannel;
  /** `app`: the aggregator collects from the customer and settles later. `direct`: our driver collects cash / card. */
  settlement: 'app' | 'direct';
  /** Commission charged by the channel on net sales, in percent (0 for our own driver). */
  commissionPct: number;
  active: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Menu                                                                      */
/* -------------------------------------------------------------------------- */

/** Preparation station a line is routed to on the kitchen display. */
export type Station = 'kitchen' | 'barista';
export const STATIONS: readonly Station[] = ['kitchen', 'barista'];

/** Which revenue account a category's sales post to. */
export type RevenueClass = 'food' | 'beverage';

export interface MenuCategory extends Named {
  id: string;
  /** Station new items of this category are routed to by default. */
  station: Station;
  revenueClass: RevenueClass;
  sortOrder: number;
  active: boolean;
}

/** A portion size: Small / Regular / Large, Single / Double, Half / Full. */
export interface PortionSize extends Named {
  id: string;
  /** Price of the item in this size (replaces the base price). */
  price: Baisa;
}

export interface MenuItem extends Named {
  id: string;
  categoryId: string;
  description_ar: string;
  description_en: string;
  /** Base price. When `sizes` is set the size price is charged instead. VAT-inclusive or exclusive per the VAT settings. */
  price: Baisa;
  sizes?: PortionSize[];
  /** Size preselected on the POS (defaults to the first size). */
  defaultSizeId?: string;
  modifierGroupIds: string[];
  station: Station;
  /** Target preparation time in minutes (drives the KDS `delayed` state). */
  prepMinutes: number;
  /** `false` = 86'd: shown but not sellable. */
  available: boolean;
  /**
   * `false` = taken off the menu for good: hidden from the POS and not sellable, but kept (with its recipe) so
   * past sales keep their names. Absent means on the menu.
   */
  active?: boolean;
  vatable: boolean;
  sortOrder: number;
}

/** One line of a recipe: a quantity of an ingredient in its base unit (g / ml / pcs). */
export interface RecipeLine {
  ingredientId: string;
  /** May be negative on a modifier option that replaces an ingredient (oat milk instead of milk). */
  qty: number;
}

export interface ModifierOption extends Named {
  id: string;
  /** Paid add-on price; 0 for free choices (spice level, no onion). */
  price: Baisa;
  /** Extra (or, with negative quantities, removed) ingredients when the option is chosen. */
  recipe?: RecipeLine[];
}

export interface ModifierGroup extends Named {
  id: string;
  /** Minimum number of options that must be chosen (0 = optional). */
  min: number;
  /** Maximum number of options that may be chosen. */
  max: number;
  options: ModifierOption[];
}

/** Bill of materials of one menu item. `sizeId: null` is the recipe of every size that has no recipe of its own. */
export interface Recipe {
  itemId: string;
  sizeId: string | null;
  lines: RecipeLine[];
}

/* -------------------------------------------------------------------------- */
/*  Orders                                                                    */
/* -------------------------------------------------------------------------- */

export type OrderMode = 'dine_in' | 'takeaway' | 'drive_up' | 'delivery';
export const ORDER_MODES: readonly OrderMode[] = ['dine_in', 'takeaway', 'drive_up', 'delivery'];

export type OrderStatus = 'open' | 'paid' | 'void';

/** Kitchen life cycle of a line: `draft → sent → preparing → ready → served`, or `void`. */
export type LineStatus = 'draft' | 'sent' | 'preparing' | 'ready' | 'served' | 'void';
export const LINE_STATUSES: readonly LineStatus[] = ['draft', 'sent', 'preparing', 'ready', 'served', 'void'];

/** A chosen modifier option, frozen on the line with its price at the time of ordering. */
export interface LineModifier {
  groupId: string;
  optionId: string;
  name_ar: string;
  name_en: string;
  price: Baisa;
}

export interface LineVoid {
  reason: string;
  /** Employee id of the manager who approved the void. */
  approvedBy: string;
  /** Employee id of the user who keyed the void. */
  by: string;
  at: ISODateTime;
  /** Status of the line before it was voided (a line voided while `ready` was wasted food). */
  from: LineStatus;
}

export interface OrderLine {
  id: string;
  itemId: string;
  /** Category at the time of ordering (decides the revenue account). */
  categoryId: string;
  name_ar: string;
  name_en: string;
  /** Portion size snapshot, when the item is sold in sizes. */
  size?: { id: string; name_ar: string; name_en: string };
  modifiers: LineModifier[];
  qty: number;
  /** Price of one unit including its modifiers (VAT-inclusive or exclusive per the VAT settings). */
  unitPrice: Baisa;
  vatable: boolean;
  /** Kitchen preparation note, printed on the KDS ticket. */
  note?: string;
  station: Station;
  /** Target preparation minutes at the time of ordering. */
  prepMinutes: number;
  status: LineStatus;
  /** Id of the batch the line was fired to the kitchen in (one `sendToKitchen` = one batch). */
  batchId?: string;
  sentAt?: ISODateTime;
  startedAt?: ISODateTime;
  readyAt?: ISODateTime;
  servedAt?: ISODateTime;
  void?: LineVoid;
}

export type DiscountKind = 'percent' | 'amount';

export interface OrderDiscount {
  kind: DiscountKind;
  /** Percent (0–100] or an amount in baisa off the bill at menu prices. */
  value: number;
  reason: string;
  /** Employee id of the approving manager. */
  approvedBy: string;
  at: ISODateTime;
}

export type PaymentMethod = 'cash' | 'card' | 'delivery_app';
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'card', 'delivery_app'];

export interface OrderPayment {
  id: string;
  method: PaymentMethod;
  /** Amount applied to the bill (for cash: tendered − change). */
  amount: Baisa;
  /** Cash handed over by the customer. */
  tendered?: Baisa;
  /** Change returned to the customer. */
  change?: Baisa;
  /** Card terminal approval code, delivery-app order id … */
  reference?: string;
  /** Guest number when the bill was split evenly and each guest paid a part (1-based). */
  part?: number;
}

/** A tender keyed at checkout. */
export interface PaymentInput {
  method: PaymentMethod;
  /** Cash: the amount handed over (may exceed the balance — change is computed). Card / delivery app: the amount charged. */
  amount: Baisa;
  reference?: string;
  /** Guest number when the bill is split evenly (1-based). */
  part?: number;
  /**
   * Cash only: the part of the bill this tender is meant to settle (a guest's share of an even split). Cash handed
   * over above it is that guest's change, so the next guest can still pay theirs. Without it, cash settles as much
   * of the balance as it can.
   */
  share?: Baisa;
}

/** Totals of an order: the standard document totals plus the figures at menu prices. */
export interface OrderTotals extends DocumentTotals {
  /** Sum of the active lines at menu prices, before discount. */
  gross: Baisa;
  /** Discount at menu prices (what the guest sees taken off the bill). */
  discountGross: Baisa;
  /** Number of units on the bill (sum of quantities of active lines). */
  itemCount: number;
}

export interface OrderVoid {
  reason: string;
  approvedBy: string;
  by: string;
  at: ISODateTime;
  /** Bill total (including VAT) at the moment the order was cancelled or refunded. */
  amount: Baisa;
}

/** Refund of a paid order. Paid out of the shift that was open when the order was voided. */
export interface OrderRefund {
  shiftId: string;
  at: ISODateTime;
  /** Total refunded (the receipt total). */
  total: Baisa;
  cash: Baisa;
  card: Baisa;
  delivery_app: Baisa;
  /** Ingredients were returned to stock (unopened items) instead of being written off. */
  restocked: boolean;
}

export interface Order {
  id: string;
  /** `ORD-<year>-<seq>`. */
  number: string;
  /** Short number called out to the guest; restarts at 1 every day in each branch. */
  ticketNo: number;
  branchId: string;
  mode: OrderMode;
  /** Dine-in table. */
  tableId?: string;
  guests?: number;
  customerName?: string;
  customerPhone?: string;
  /** Drive-up / curbside: plate and a description of the car. */
  carPlate?: string;
  carDescription?: string;
  /** Delivery channel and the channel's own order reference. */
  channel?: DeliveryChannel;
  externalRef?: string;
  deliveryAddress?: string;
  note?: string;
  lines: OrderLine[];
  discount?: OrderDiscount;
  status: OrderStatus;
  payments: OrderPayment[];
  /** `RC-<year>-<seq>`, issued at payment. */
  receiptNo?: string;
  openedAt: ISODateTime;
  /** First time lines were fired to the kitchen. */
  sentAt?: ISODateTime;
  billPrintedAt?: ISODateTime;
  paidAt?: ISODateTime;
  voidedAt?: ISODateTime;
  /** Employee id of who opened the order. */
  waiterId: string;
  /** Employee id of who took the payment. */
  cashierId?: string;
  /** Shift the payment was taken in. */
  shiftId?: string;
  /** Order this one was split from. */
  parentOrderId?: string;
  /** Order this one was merged into (the order is then `void` without being a cancellation). */
  mergedInto?: string;
  /** Totals frozen at payment. */
  totals?: OrderTotals;
  /** Cost of goods sold, computed from the recipes at payment. */
  cogs?: Baisa;
  /** Delivery-channel commission accrued at payment. */
  commission?: Baisa;
  /**
   * Set when the order was cancelled or refunded with manager approval. A `void` order without it was either
   * merged into another bill (`mergedInto`) or discarded before anything was sent to the kitchen.
   */
  void?: OrderVoid;
  refund?: OrderRefund;
}

/* -------------------------------------------------------------------------- */
/*  Kitchen display                                                           */
/* -------------------------------------------------------------------------- */

/** Urgency of a ticket on the kitchen display. */
export type KdsState = 'new' | 'preparing' | 'delayed' | 'ready';
export const KDS_STATES: readonly KdsState[] = ['new', 'preparing', 'delayed', 'ready'];

/** The lines fired together to one station (one `sendToKitchen` batch) — derived by `kdsTickets`, never stored. */
export interface KdsTicket {
  /** `<batchId>:<station>` — stable for the life of the ticket, also across bill splits, merges and table moves. */
  key: string;
  /** The bill the ticket is shown under (the original bill when the order was split). Pass it to the ticket actions. */
  orderId: string;
  /** Every bill that holds lines of the ticket (`orderId` first) — more than one after a bill split. */
  orderIds: string[];
  orderNumber: string;
  ticketNo: number;
  batchId: string;
  station: Station;
  branchId: string;
  mode: OrderMode;
  tableId?: string;
  tableLabel?: string;
  guests?: number;
  customerName?: string;
  carPlate?: string;
  channel?: DeliveryChannel;
  externalRef?: string;
  waiterId: string;
  /**
   * Every line of the ticket. Voided lines — and lines of a bill cancelled while the station had them — carry
   * status `void`: show them struck through.
   */
  lines: OrderLine[];
  state: KdsState;
  /** Somebody has started on the ticket (true for `preparing`, and for a `delayed` ticket that was started). */
  started: boolean;
  /** A cancellation left nothing on the ticket to make — it is shown for a short while so the cook stops. */
  cancelled: boolean;
  sentAt: ISODateTime;
  startedAt?: ISODateTime;
  readyAt?: ISODateTime;
  /** Target preparation time: the longest `prepMinutes` among its lines. */
  targetMinutes: number;
  /** Seconds from firing until now — or until it was bumped, for a ready ticket. */
  elapsedSeconds: number;
  /** Seconds past the target (0 when on time). */
  overdueSeconds: number;
  /** Seconds a ready ticket has been waiting for pick-up. */
  waitingSeconds: number;
}

export interface KdsStationCounts {
  new: number;
  preparing: number;
  delayed: number;
  ready: number;
  /** Tickets still being worked on (`new + preparing + delayed`). */
  active: number;
}

/* -------------------------------------------------------------------------- */
/*  Shift & cash drawer                                                       */
/* -------------------------------------------------------------------------- */

export type CashMovementKind = 'drop' | 'pay_in' | 'pay_out';
export const CASH_MOVEMENT_KINDS: readonly CashMovementKind[] = ['drop', 'pay_in', 'pay_out'];

export interface CashMovement {
  id: string;
  kind: CashMovementKind;
  amount: Baisa;
  reason: string;
  at: ISODateTime;
  /** Employee id. */
  by: string;
}

export type TenderTotals = Record<PaymentMethod, Baisa>;

export interface ModeTotals {
  orders: number;
  /** Net sales (after discount, excluding VAT). */
  net: Baisa;
  /** Receipt totals including VAT. */
  total: Baisa;
}

/**
 * Sales of a shift. Safe to show while the shift is open: it holds no cash
 * expectation (the count is blind).
 */
/**
 * Sales of a shift, counted the way the daily figures and the group ledger count them: a receipt refunded
 * during the shift is taken back out of the receipts, the net sales, the VAT, the totals by order type and the
 * cost of goods (whatever shift issued it). `receiptsIssued`, `grossSales`, `discounts` and the tenders are as
 * issued and collected; the refunds are listed apart.
 */
export interface ShiftTotals {
  shiftId: string;
  /** Receipts issued in the shift, less the receipts refunded during it (the dashboard's receipt count). */
  orders: number;
  /** Receipts issued in the shift (including any refunded later). Absent on Z-reports stored before it existed. */
  receiptsIssued?: number;
  guests: number;
  /** Sales before discounts, excluding VAT, of the receipts issued. */
  grossSales: Baisa;
  discounts: Baisa;
  /** Number of receipts carrying a discount. */
  discountCount: number;
  /** Gross sales − discounts − refunds (net of VAT), excluding VAT: the net sales the ledger shows. */
  netSales: Baisa;
  /** Output VAT of the receipts issued less the VAT of the receipts refunded. */
  vat: Baisa;
  /** `netSales + vat`: receipt totals including VAT, after refunds. */
  total: Baisa;
  /** Collected per tender (cash net of change). */
  tenders: TenderTotals;
  byMode: Record<OrderMode, ModeTotals>;
  /**
   * Refunds paid out during the shift, per tender, with their net sales and VAT (`net` and `vat` are absent on
   * Z-reports stored before they existed).
   */
  refunds: TenderTotals & { count: number; total: Baisa; net?: Baisa; vat?: Baisa };
  /** Open orders cancelled during the shift (never paid). */
  voidedOrders: { count: number; amount: Baisa };
  /** Lines voided after they were fired to the kitchen. */
  voidedLines: { count: number; amount: Baisa };
  cashDrops: Baisa;
  payIns: Baisa;
  payOuts: Baisa;
  averageTicket: Baisa;
  /** Cost of goods of the receipts issued in the shift. */
  cogs: Baisa;
}

/** End-of-shift report, frozen when the drawer is counted. */
export interface ZReport extends ShiftTotals {
  shiftNumber: string;
  branchId: string;
  cashierId: string;
  openedAt: ISODateTime;
  closedAt: ISODateTime;
  closedBy: string;
  openingFloat: Baisa;
  /** Cash collected for sales (tendered − change). */
  cashSales: Baisa;
  cashRefunds: Baisa;
  /** float + cash sales − cash refunds − drops − pay-outs + pay-ins. */
  expectedCash: Baisa;
  countedCash: Baisa;
  /** counted − expected: negative = short, positive = over. */
  variance: Baisa;
  /** Orders that were still open when the shift was force-closed. */
  openOrdersAtClose: number;
  /** Employee id of the manager who approved closing while orders were still open. */
  forceApprovedBy?: string;
}

export interface Shift {
  id: string;
  /** `SHF-<year>-<seq>`. */
  number: string;
  branchId: string;
  /** Employee id of the cashier who opened the drawer. */
  cashierId: string;
  status: 'open' | 'closed';
  openedAt: ISODateTime;
  openingFloat: Baisa;
  movements: CashMovement[];
  closedAt?: ISODateTime;
  closedBy?: string;
  /** Blind count keyed by the cashier. */
  countedCash?: Baisa;
  /** Only present once the shift is closed. */
  expectedCash?: Baisa;
  variance?: Baisa;
  zReport?: ZReport;
  note?: string;
}

/* -------------------------------------------------------------------------- */
/*  Inventory                                                                 */
/* -------------------------------------------------------------------------- */

export type IngredientUnit = 'g' | 'ml' | 'pcs';
export const INGREDIENT_UNITS: readonly IngredientUnit[] = ['g', 'ml', 'pcs'];

export type IngredientCategory =
  | 'dairy'
  | 'meat_poultry'
  | 'seafood'
  | 'produce'
  | 'dry_goods'
  | 'coffee_tea'
  | 'bakery'
  | 'packaging';
export const INGREDIENT_CATEGORIES: readonly IngredientCategory[] = [
  'dairy',
  'meat_poultry',
  'seafood',
  'produce',
  'dry_goods',
  'coffee_tea',
  'bakery',
  'packaging',
];

/** A raw material. The catalogue is shared by all branches; quantities live in `StockItem`. */
export interface Ingredient extends Named {
  id: string;
  /** Base unit every quantity and cost rate is expressed in. */
  unit: IngredientUnit;
  category: IngredientCategory;
  perishable: boolean;
  /** Days a delivery normally keeps (default expiry of a perishable delivery without a printed date). */
  shelfLifeDays?: number;
  /** Base units in one purchase pack (10 kg bag = 10000). */
  packQty: number;
  /** Purchase pack label, e.g. `10 kg bag`. */
  pack_ar: string;
  pack_en: string;
  active: boolean;
}

/** A delivery lot of an ingredient. Consumed first-expiry-first-out. */
export interface StockBatch {
  id: string;
  qty: number;
  receivedAt: ISODate;
  /** Absent for goods that do not expire. */
  expiryDate?: ISODate;
  /** Restock invoice the lot came from. */
  invoiceNo?: string;
}

/** Stock of one ingredient in one branch. */
export interface StockItem {
  branchId: string;
  ingredientId: string;
  /** On the shelf, in base units: never negative, always the sum of `batches`. */
  stockQty: number;
  /**
   * Quantity sold or used beyond what the records held (the POS never blocks a sale for stock). Absent when the
   * records cover everything; absorbed by the next delivery, cleared by a stock count — a count is due while it is set.
   */
  shortQty?: number;
  /** Reorder point. */
  minQty: number;
  /** Moving-average cost per base unit. */
  costMilli: MilliBaisa;
  batches: StockBatch[];
}

export type WastageReason = 'expired' | 'spoiled' | 'overcooked' | 'dropped' | 'returned' | 'staff_meal' | 'other';
export const WASTAGE_REASONS: readonly WastageReason[] = [
  'expired',
  'spoiled',
  'overcooked',
  'dropped',
  'returned',
  'staff_meal',
  'other',
];

export interface WastageComponent {
  ingredientId: string;
  qty: number;
  cost: Baisa;
}

export interface WastageEntry {
  id: string;
  /** `WST-<year>-<seq>`. */
  number: string;
  branchId: string;
  at: ISODateTime;
  /** Exactly one of `ingredientId` / `menuItemId` is set. */
  ingredientId?: string;
  menuItemId?: string;
  sizeId?: string;
  /** Base units of the ingredient, or portions of the menu item. */
  qty: number;
  reason: WastageReason;
  note?: string;
  /** Total cost written off. */
  cost: Baisa;
  /** Ingredients actually deducted (a menu item is exploded through its recipe). */
  components: WastageComponent[];
  /** Employee id. */
  by: string;
}

export type RestockPaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'cheque';
export const RESTOCK_PAYMENT_METHODS: readonly RestockPaymentMethod[] = ['cash', 'bank_transfer', 'card', 'cheque'];

export type RestockPaymentStatus = 'unpaid' | 'partial' | 'paid';

export interface RestockLine {
  ingredientId: string;
  /** Quantity received, in base units. */
  qty: number;
  /** Net cost of the quantity received on this line (the pack or packs delivered). */
  packCost: Baisa;
  /** Unit cost of this delivery (`costMilliFromPack(packCost, qty)`). */
  costMilli: MilliBaisa;
  expiryDate?: ISODate;
}

export interface RestockPayment {
  id: string;
  date: ISODate;
  amount: Baisa;
  method: RestockPaymentMethod;
  reference?: string;
  by: string;
}

/** A supplier purchase that put stock on the shelves. */
export interface RestockInvoice {
  id: string;
  /** `RST-<year>-<seq>`. */
  number: string;
  branchId: string;
  supplierName_ar: string;
  supplierName_en: string;
  supplierInvoiceNo: string;
  date: ISODate;
  lines: RestockLine[];
  net: Baisa;
  vat: Baisa;
  total: Baisa;
  paymentStatus: RestockPaymentStatus;
  payments: RestockPayment[];
  receivedBy: string;
  createdAt: ISODateTime;
}

/* -------------------------------------------------------------------------- */
/*  Compliance                                                                */
/* -------------------------------------------------------------------------- */

export type ComplianceDocType =
  | 'municipal_license'
  | 'tenancy_contract'
  | 'health_card'
  | 'civil_defense'
  | 'food_safety_certificate'
  | 'pest_control'
  | 'signboard_license';
export const COMPLIANCE_DOC_TYPES: readonly ComplianceDocType[] = [
  'municipal_license',
  'tenancy_contract',
  'health_card',
  'civil_defense',
  'food_safety_certificate',
  'pest_control',
  'signboard_license',
];

export interface ComplianceRenewal {
  number: string;
  issueDate: ISODate;
  expiryDate: ISODate;
  /** When the renewal was recorded, and by whom. */
  renewedAt: ISODateTime;
  by: string;
}

export interface ComplianceDoc {
  id: string;
  branchId: string;
  type: ComplianceDocType;
  title_ar: string;
  title_en: string;
  number: string;
  /** Staff member a health card belongs to (employee id). */
  holderId?: string;
  holderName_ar?: string;
  holderName_en?: string;
  issueDate: ISODate;
  expiryDate: ISODate;
  notes?: string;
  /** Previous validity periods, oldest first. */
  history: ComplianceRenewal[];
}

/* -------------------------------------------------------------------------- */
/*  Sales history aggregates                                                  */
/* -------------------------------------------------------------------------- */

/**
 * One cell of the day × hour × mode sales cube:
 * `[hour 0–23 (Oman time), index into ORDER_MODES, orders, net revenue, VAT, cost of goods]`.
 */
export type HourModeCell = [hour: number, mode: number, orders: number, net: Baisa, vat: Baisa, cogs: Baisa];

/** One cell of the day × menu item cube: `[menu item id, quantity sold, net revenue]`. */
export type ItemCell = [itemId: string, qty: number, net: Baisa];

/** Compact sales aggregate of one branch for one day (kept instead of the order documents). */
export interface DaySales {
  date: ISODate;
  branchId: string;
  cells: HourModeCell[];
  items: ItemCell[];
}

/* -------------------------------------------------------------------------- */
/*  Store state                                                               */
/* -------------------------------------------------------------------------- */

/** Everything the restaurant store holds. Persisted except `seedHistory`. */
export interface RestaurantData {
  /**
   * Oman date the demo data was generated on, or `null` when the store holds no demo history.
   * The seeded sales history is regenerated from it on load instead of being persisted.
   */
  seededOn: ISODate | null;
  branches: BranchConfig[];
  /** Branch this device works in. */
  activeBranchId: string;
  deliveryChannels: DeliveryChannelConfig[];
  categories: MenuCategory[];
  modifierGroups: ModifierGroup[];
  items: MenuItem[];
  recipes: Recipe[];
  ingredients: Ingredient[];
  stock: StockItem[];
  /** Order documents of the retention window (today and the last few days) plus every open order. */
  orders: Order[];
  shifts: Shift[];
  wastage: WastageEntry[];
  restocks: RestockInvoice[];
  compliance: ComplianceDoc[];
  /** Last daily ticket number issued per branch. */
  ticketCounters: Record<string, { date: ISODate; last: number }>;
  /** Sales aggregates folded from order documents that left the retention window. */
  archive: DaySales[];
  /** Sales aggregates of the seeded demo history — derived from `seededOn`, never persisted. */
  seedHistory: DaySales[];
}

/** The persisted part of the store. */
export type PersistedRestaurantData = Omit<RestaurantData, 'seedHistory'>;

/* -------------------------------------------------------------------------- */
/*  Action inputs                                                             */
/* -------------------------------------------------------------------------- */

export interface OpenOrderInput {
  mode: OrderMode;
  tableId?: string;
  guests?: number;
  customer?: { name?: string; phone?: string };
  carPlate?: string;
  carDescription?: string;
  channel?: DeliveryChannel;
  externalRef?: string;
  deliveryAddress?: string;
  note?: string;
}

export interface OrderDetailsInput {
  guests?: number;
  customerName?: string;
  customerPhone?: string;
  carPlate?: string;
  carDescription?: string;
  channel?: DeliveryChannel;
  externalRef?: string;
  deliveryAddress?: string;
  note?: string;
}

export interface AddLineInput {
  itemId: string;
  /** Defaults to the item's default size when the item is sold in sizes. */
  sizeId?: string;
  modifierOptionIds?: readonly string[];
  /** Defaults to 1. */
  qty?: number;
  note?: string;
}

export interface UpdateLineInput {
  qty?: number;
  note?: string;
  sizeId?: string;
  modifierOptionIds?: readonly string[];
}

export interface ApprovalInput {
  reason: string;
  /** PIN of a manager, when the signed-in user is not one. */
  managerPin?: string;
}

export interface DiscountInput extends ApprovalInput {
  kind: DiscountKind;
  value: number;
}

export interface VoidOrderInput extends ApprovalInput {
  /** Refund of a paid order only: return the ingredients to stock (unopened items). Default `false` — the food was made. */
  restock?: boolean;
}

/** One line (or part of its quantity) to move to a new bill. */
export type SplitLineRef = string | { lineId: string; qty: number };

export interface CashMovementInput {
  kind: CashMovementKind;
  amount: Baisa;
  reason: string;
}

export interface CloseShiftInput {
  countedCash: Baisa;
  /** Close although orders are still open (needs a manager). */
  force?: boolean;
  managerPin?: string;
  note?: string;
}

export interface MenuItemInput {
  categoryId: string;
  name_ar: string;
  name_en: string;
  description_ar?: string;
  description_en?: string;
  price: Baisa;
  sizes?: { id?: string; name_ar: string; name_en: string; price: Baisa }[];
  defaultSizeId?: string;
  modifierGroupIds?: string[];
  /** Defaults to the category's station. */
  station?: Station;
  prepMinutes?: number;
  available?: boolean;
  /** `false` takes the item off the menu (it is kept for the sales history); `true` puts it back. */
  active?: boolean;
  vatable?: boolean;
  sortOrder?: number;
}

export interface CategoryInput {
  name_ar: string;
  name_en: string;
  station: Station;
  revenueClass?: RevenueClass;
  sortOrder?: number;
  active?: boolean;
}

export interface ModifierGroupInput {
  name_ar: string;
  name_en: string;
  min: number;
  max: number;
  options: { id?: string; name_ar: string; name_en: string; price: Baisa; recipe?: RecipeLine[] }[];
}

export interface IngredientInput {
  name_ar: string;
  name_en: string;
  unit: IngredientUnit;
  category: IngredientCategory;
  perishable?: boolean;
  shelfLifeDays?: number;
  /** Base units in one purchase pack. */
  packQty: number;
  pack_ar?: string;
  pack_en?: string;
  /** Reorder point in the active branch. */
  minQty?: number;
  /** Opening cost of one purchase pack (sets the cost rate until the first delivery). */
  packCost?: Baisa;
}

export interface IngredientPatch {
  name_ar?: string;
  name_en?: string;
  category?: IngredientCategory;
  perishable?: boolean;
  shelfLifeDays?: number;
  packQty?: number;
  pack_ar?: string;
  pack_en?: string;
  active?: boolean;
  /** Reorder point in the active branch. */
  minQty?: number;
}

export interface RestockLineInput {
  ingredientId: string;
  /** Quantity received, in base units. */
  qty: number;
  /** Net cost of the quantity received on this line. */
  packCost: Baisa;
  /** Defaults to delivery date + shelf life for perishable ingredients. */
  expiryDate?: ISODate;
}

export interface RestockInput {
  supplier: BilingualText;
  supplierInvoiceNo: string;
  /** Delivery date (not in the future). */
  date: ISODate;
  lines: RestockLineInput[];
  /** `true` (cash) or a payment method: the invoice was settled on delivery. */
  paid?: boolean | RestockPaymentMethod;
  /** The supplier charged VAT (default `true`). */
  vatable?: boolean;
}

export interface RestockPaymentInput {
  amount: Baisa;
  method: RestockPaymentMethod;
  reference?: string;
  date?: ISODate;
}

export interface WastageInput {
  ingredientId?: string;
  menuItemId?: string;
  /** Portion size of the wasted menu item. */
  sizeId?: string;
  /** Base units of the ingredient, or portions of the menu item. */
  qty: number;
  reason: WastageReason;
  note?: string;
}

export interface StockAdjustmentInput {
  /** Quantity physically counted, in base units. */
  countedQty: number;
  note?: string;
}

export interface ComplianceDocInput {
  type: ComplianceDocType;
  title_ar: string;
  title_en: string;
  number: string;
  holderId?: string;
  holderName_ar?: string;
  holderName_en?: string;
  issueDate: ISODate;
  expiryDate: ISODate;
  notes?: string;
  /** Defaults to the active branch. */
  branchId?: string;
}

/**
 * Correction of a registered compliance document: its title, holder and notes, and — for a typing mistake only —
 * the number and the dates of the current validity period (a new period is a renewal, which keeps the history).
 */
export type ComplianceDocPatch = Partial<
  Pick<ComplianceDocInput, 'title_ar' | 'title_en' | 'holderId' | 'holderName_ar' | 'holderName_en' | 'notes' | 'number' | 'issueDate' | 'expiryDate'>
>;

export interface ComplianceRenewalInput {
  /** New document number, when it changes on renewal. */
  number?: string;
  issueDate: ISODate;
  expiryDate: ISODate;
  /** Renewal fee paid (net of VAT) — posted to licences & other. */
  fee?: Baisa;
}

export interface BranchInput {
  /** Short code used as the branch id, e.g. `BR2-QURUM`. */
  id: string;
  name_ar: string;
  name_en: string;
  address_ar: string;
  address_en: string;
  phone?: string;
  licenseNo: string;
  activityCode: string;
  receiptFooter_ar?: string;
  receiptFooter_en?: string;
  /** Floor plan; a starter layout is created when omitted. */
  tables?: DiningTable[];
}

export type BranchPatch = Partial<Omit<BranchInput, 'id'>> & { active?: boolean };

export type OverheadCategory = 'SALARIES' | 'RENT' | 'UTILITIES' | 'LICENSES_OTHER';

export interface ExpenseInput {
  category: OverheadCategory;
  /** Net of VAT. */
  amount: Baisa;
  /** VAT charged on the expense (recoverable input VAT). */
  vat?: Baisa;
  memo: BilingualText;
  date?: ISODate;
}
