/**
 * Domain types — Building Materials Trading (S42) & Construction Contracting (S63).
 *
 * Conventions (see docs/ARCHITECTURE.md):
 *  - Money is an integer number of baisa (`Baisa`).
 *  - Calendar dates are Oman-local `YYYY-MM-DD` (`ISODate`); instants are ISO UTC (`ISODateTime`).
 *  - Bilingual data fields are `<field>_ar` / `<field>_en` pairs.
 *  - "User ids" stored on documents are EMPLOYEE IDS (`CN-2001`); resolve them with `findUser` from `@/core/auth`.
 *  - Stock quantities are in the SKU's BASE unit unless a field says otherwise, and may be fractional (m³, bars sold by the ton).
 */
import type { DocumentTotals } from '@/core/money';
import type { Baisa, BilingualField, ISODate, ISODateTime, Named } from '@/core/types';

/* -------------------------------------------------------------------------- */
/*  Shared                                                                    */
/* -------------------------------------------------------------------------- */

/** Units of measure used by the catalog, requisitions and the BOQ. Labels live in `messages.ts` (`unitLabels`). */
export type Unit =
  | 'bag'
  | 'ton'
  | 'pallet'
  | 'bar'
  | 'pcs'
  | 'm3'
  | 'trip'
  | 'sheet'
  | 'roll'
  | 'length'
  | 'kg'
  | 'carton'
  | 'box'
  | 'bundle'
  | 'drum'
  | 'gallon'
  | 'litre'
  | 'm2'
  | 'm'
  | 'set'
  | 'nr'
  | 'ls'
  | 'day';

export type PaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'cheque';

/** A receipt from a customer / client or a payment to a supplier / subcontractor. */
export interface Payment {
  id: string;
  date: ISODate;
  at: ISODateTime;
  amount: Baisa;
  method: PaymentMethod;
  reference?: string;
  /** Employee id of the user who recorded it. */
  recordedBy: string;
}

export interface PaymentInput {
  amount: Baisa;
  method: PaymentMethod;
  /** Defaults to today. Cannot be in the future. */
  date?: ISODate;
  reference?: string;
}

/** Settlement state shared by invoices, supplier bills and subcontract certificates. */
export type SettlementStatus = 'unpaid' | 'partially_paid' | 'paid';

/* -------------------------------------------------------------------------- */
/*  S42 — catalog & stock                                                     */
/* -------------------------------------------------------------------------- */

export type SkuCategory =
  | 'cement'
  | 'steel'
  | 'blocks'
  | 'timber'
  | 'aggregates'
  | 'plumbing'
  | 'electrical'
  | 'paints'
  | 'hardware';

/** An ALTERNATIVE selling / buying unit of a SKU. `factor` = base units per one of this unit (ton of 12 mm rebar = 93.75 bars). */
export interface SkuUnit {
  unit: Unit;
  factor: number;
  /** Barcode printed on this pack size (pallet label, carton …). */
  barcode?: string;
}

export interface Sku extends Named {
  id: string;
  /** Stock-keeping code, unique, e.g. `CEM-OPC-50`. */
  code: string;
  /** EAN-13 style barcode of the base unit, unique. */
  barcode: string;
  category: SkuCategory;
  baseUnit: Unit;
  /** Alternative units only — the base unit (factor 1) is implicit. Use `unitsOf(sku)` for the full list. */
  units: SkuUnit[];
  /** Moving-average cost, baisa per base unit. Recomputed on every goods receipt. */
  avgCost: Baisa;
  /** Counter price, baisa per base unit, net of VAT. */
  retailPrice: Baisa;
  /** Contractor / reseller price, baisa per base unit, net of VAT. */
  wholesalePrice: Baisa;
  /** On hand, base units. Changed only by stock movements. */
  stockQty: number;
  minStock: number;
  reorderQty: number;
  /** Warehouse bin / yard location, e.g. `A-03` or `Yard 2`. */
  bin: string;
  vatable: boolean;
  active: boolean;
  /** Unit cost (per base unit) of the latest goods receipt. */
  lastPurchaseCost?: Baisa;
  lastPurchaseDate?: ISODate;
  lastSupplierId?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface SkuInput extends Named {
  code: string;
  /** Leave empty to have an in-house EAN-13 generated. */
  barcode?: string;
  category: SkuCategory;
  baseUnit: Unit;
  /** Alternative units (the base unit is implicit). */
  units?: SkuUnit[];
  retailPrice: Baisa;
  wholesalePrice: Baisa;
  /** Expected purchase cost per base unit — the starting moving-average cost. */
  cost?: Baisa;
  /** Stock on hand when the SKU is created (creates an `opening` movement at `cost`). */
  openingQty?: number;
  minStock: number;
  reorderQty: number;
  bin?: string;
  /** Default true. */
  vatable?: boolean;
}

/** Editable SKU master data. The base unit, cost and stock are not editable (use stock movements). */
export type SkuPatch = Partial<
  Pick<
    Sku,
    | 'name_ar'
    | 'name_en'
    | 'code'
    | 'barcode'
    | 'category'
    | 'units'
    | 'retailPrice'
    | 'wholesalePrice'
    | 'minStock'
    | 'reorderQty'
    | 'bin'
    | 'vatable'
    | 'active'
  >
>;

export type StockMovementType = 'opening' | 'grn' | 'sale' | 'requisition' | 'adjustment' | 'return';

/** What kind of document a stock movement refers to (`StockMovement.ref` holds its number). */
export type StockRefType = 'opening' | 'grn' | 'challan' | 'counter_sale' | 'requisition' | 'adjustment' | 'void';

export type StockAdjustmentReason = 'count_correction' | 'damaged' | 'lost' | 'found' | 'expired' | 'other';

/** Append-only stock ledger row. `balanceAfter` of the latest row of a SKU always equals `Sku.stockQty`. */
export interface StockMovement {
  id: string;
  skuId: string;
  date: ISODate;
  at: ISODateTime;
  type: StockMovementType;
  /** Signed, base units: positive = in, negative = out. */
  qty: number;
  /** Baisa per base unit applied to this movement. */
  unitCost: Baisa;
  /** Signed value of the movement (`qty × unitCost`, rounded to the baisa). */
  value: Baisa;
  /** Source document number (`DC-2026-00012`, `GRN-…`, `MR-…`, `SINV-…`, `ADJ-…`). */
  ref: string;
  refType: StockRefType;
  /** Id of the source document, for deep links. */
  refId?: string;
  /** Project the stock was issued to (requisitions). */
  projectId?: string;
  reason?: StockAdjustmentReason;
  note?: string;
  balanceAfter: number;
  /** Employee id. */
  userId: string;
}

/* -------------------------------------------------------------------------- */
/*  S42 — customers & the sales chain                                         */
/* -------------------------------------------------------------------------- */

export type CustomerType = 'cash' | 'credit';
export type PriceTier = 'retail' | 'wholesale';

export interface Customer extends Named, BilingualField<'address'> {
  id: string;
  type: CustomerType;
  priceTier: PriceTier;
  /** Commercial registration number. */
  cr?: string;
  /** VAT identification number, printed on tax invoices. */
  vatin?: string;
  phone: string;
  contactName?: string;
  /** The contact's name in each language, when it was given in both (read with `reasonText(record, 'contactName', lang)`). */
  contactName_ar?: string;
  contactName_en?: string;
  /** Credit accounts only; 0 for cash customers. Includes VAT. */
  creditLimit: Baisa;
  paymentTermsDays: number;
  active: boolean;
  /** The built-in walk-in counter customer. Cannot be edited or deactivated. */
  walkIn?: boolean;
  createdAt: ISODateTime;
}

export interface CustomerInput extends Named, BilingualField<'address'> {
  type: CustomerType;
  priceTier: PriceTier;
  cr?: string;
  vatin?: string;
  phone: string;
  contactName?: string;
  /** The contact's name in each language, when it was given in both (read with `reasonText(record, 'contactName', lang)`). */
  contactName_ar?: string;
  contactName_en?: string;
  creditLimit?: Baisa;
  paymentTermsDays?: number;
}

/** What the UI sends for one document line. */
export interface SalesLineInput {
  skuId: string;
  /** Any unit of the SKU (base or alternative). */
  unit: Unit;
  /** Quantity in `unit`. */
  qty: number;
  /** Baisa per `unit`, net of VAT. Defaults to the customer's tier price for that unit. */
  unitPrice?: Baisa;
  /** 0–100. Default 0. */
  discountPct?: number;
}

/** A priced line, frozen on the document (survives later SKU renames and price changes). */
export interface SalesLine extends Named {
  id: string;
  skuId: string;
  skuCode: string;
  unit: Unit;
  /** Base units per `unit` at the time of the document. */
  factor: number;
  /** Quantity in `unit`. */
  qty: number;
  /** Quantity in base units (`qty × factor`). */
  baseQty: number;
  /** Baisa per `unit`, net of VAT. */
  unitPrice: Baisa;
  discountPct: number;
  /** Net line amount after the line discount, before VAT. */
  amount: Baisa;
  vatable: boolean;
}

/** Stored quotation status. `expired` is never stored — derive it with `quotationStatus(q, today)`. */
export type QuotationStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';

export interface Quotation {
  id: string;
  /** `QT-2026-00012` */
  number: string;
  date: ISODate;
  /** Last day the quoted prices hold. */
  validUntil: ISODate;
  customerId: string;
  lines: SalesLine[];
  totals: DocumentTotals;
  /** Stored status: `draft` | `sent` | `accepted` | `rejected`. */
  status: Exclude<QuotationStatus, 'expired'>;
  notes?: string;
  createdBy: string;
  createdAt: ISODateTime;
  sentAt?: ISODateTime;
  decidedAt?: ISODateTime;
  rejectionReason?: string;
  /** The reason in each language, when it was given in both (read with `reasonText`). */
  rejectionReason_ar?: string;
  rejectionReason_en?: string;
  /** Sales order created when the customer's LPO was accepted. */
  salesOrderId?: string;
  /** Present when a manager approved a discount or price above what a sales officer may give. */
  discountApproval?: DiscountApproval;
}

/**
 * A reason given in both languages (the demo history; a screen that collects both). Every action that takes a
 * reason accepts a plain string (stored as typed) or this pair: the plain field then holds the Arabic text and
 * the `<field>_ar` / `<field>_en` twins hold each language — read them with `reasonText(record, field, lang)`.
 */
export interface BilingualReason {
  ar: string;
  en: string;
}
export type ReasonInput = string | BilingualReason;

/** Why a sales document needs a manager's approval before it is issued (see `DISCOUNT_APPROVAL_PCT`). */
export interface DiscountCheck {
  /** Largest discount of any line against the customer's tier price for its unit (%), price cuts included. */
  maxDiscountPct: number;
  /** A line is sold below the average cost of the goods. */
  belowCost: boolean;
  /** The document is worth nothing (every line discounted to zero). */
  zeroTotal: boolean;
  /** Any of the above beyond what a sales officer may give on their own. */
  needsApproval: boolean;
}

/** A manager's approval of a discount or price cut on a quotation, sales order or counter sale. */
export interface DiscountApproval {
  /** Employee id of the approving manager. */
  approvedBy: string;
  at: ISODateTime;
  maxDiscountPct: number;
  belowCost: boolean;
  zeroTotal: boolean;
}

export interface QuotationInput {
  customerId: string;
  validUntil: ISODate;
  lines: SalesLineInput[];
  notes?: string;
}

export type SalesOrderStatus = 'open' | 'partially_delivered' | 'delivered' | 'closed' | 'cancelled';

export interface SalesOrderLine extends SalesLine {
  /** Delivered so far, in the line's `unit`. */
  deliveredQty: number;
  /** Invoiced so far, in the line's `unit`. */
  invoicedQty: number;
}

export interface CreditOverride {
  /** Employee id of the approving manager. */
  approvedBy: string;
  at: ISODateTime;
  /** Credit limit at the time. */
  limit: Baisa;
  /** Receivables + open orders before this order. */
  exposureBefore: Baisa;
  /** Amount by which the order took the account over its limit. */
  exceededBy: Baisa;
}

export interface SalesOrder {
  id: string;
  /** `SO-2026-00012` */
  number: string;
  date: ISODate;
  customerId: string;
  quotationId?: string;
  /** Customer's Local Purchase Order number — recording it is the "LPO acceptance". */
  lpoNumber?: string;
  lpoDate?: ISODate;
  lines: SalesOrderLine[];
  totals: DocumentTotals;
  status: SalesOrderStatus;
  deliveryAddress?: string;
  notes?: string;
  createdBy: string;
  createdAt: ISODateTime;
  /** Present when a manager approved the order over the customer's credit limit. */
  creditOverride?: CreditOverride;
  /** Present when a manager approved a discount or price above what a sales officer may give. */
  discountApproval?: DiscountApproval;
  cancelledReason?: string;
  cancelledReason_ar?: string;
  cancelledReason_en?: string;
  closedAt?: ISODateTime;
}

export interface SalesOrderInput {
  customerId: string;
  lines: SalesLineInput[];
  lpoNumber?: string;
  lpoDate?: ISODate;
  deliveryAddress?: string;
  notes?: string;
}

/**
 * How a credit-limit breach, or a discount beyond `DISCOUNT_APPROVAL_PCT`, may be approved. A signed-in manager
 * needs no PIN for a discount (they are the approver); a credit-limit excess always takes `managerOverride`.
 */
export interface CreditApproval {
  /** The signed-in user is a manager and approves the excess. */
  managerOverride?: boolean;
  /** Or: a manager types their PIN at the sales officer's screen (`verifyManagerPin`). */
  managerPin?: string;
}

export interface ChallanLine extends Named {
  /** `SalesOrderLine.id` this delivery fulfils. */
  orderLineId: string;
  skuId: string;
  skuCode: string;
  unit: Unit;
  /** Delivered quantity in `unit`. */
  qty: number;
  baseQty: number;
  /** Moving-average cost per base unit at dispatch — becomes the cost of goods sold. */
  unitCost: Baisa;
  /** `baseQty × unitCost`. */
  cost: Baisa;
}

export interface ChallanLineInput {
  /** `SalesOrderLine.id` */
  lineId: string;
  /** Quantity to deliver now, in the order line's unit. */
  qty: number;
}

export interface DispatchInput {
  vehiclePlate: string;
  driverName: string;
  receiverName: string;
  /** Defaults to today. */
  date?: ISODate;
  notes?: string;
}

/** Delivery challan (dispatch note). Creating one deducts stock. */
export interface DeliveryChallan {
  id: string;
  /** `DC-2026-00012` */
  number: string;
  salesOrderId: string;
  customerId: string;
  date: ISODate;
  dispatchedAt: ISODateTime;
  lines: ChallanLine[];
  vehiclePlate: string;
  driverName: string;
  receiverName: string;
  notes?: string;
  /** Set once the delivery has been invoiced. */
  invoiceId?: string;
  createdBy: string;
}

export interface InvoiceLine extends SalesLine {
  /** Cost of goods sold for this line. */
  cost: Baisa;
  /** `SalesOrderLine.id` for order invoices. */
  orderLineId?: string;
}

export type InvoiceStatus = SettlementStatus | 'void';
export type InvoiceKind = 'order' | 'counter';

/** VAT tax invoice (`SINV-`). `kind: 'counter'` = one-step cash sale at the counter. */
export interface SalesInvoice {
  id: string;
  /** `SINV-2026-00012` */
  number: string;
  kind: InvoiceKind;
  date: ISODate;
  issuedAt: ISODateTime;
  customerId: string;
  /** Free-text buyer name typed at the counter for a walk-in sale. */
  buyerName?: string;
  salesOrderId?: string;
  challanIds: string[];
  lines: InvoiceLine[];
  totals: DocumentTotals;
  /** Cost of goods sold posted with this invoice. */
  cogs: Baisa;
  paymentType: 'cash' | 'credit';
  dueDate: ISODate;
  payments: Payment[];
  paidAmount: Baisa;
  status: InvoiceStatus;
  /** Cash handed over at the counter and the change returned. */
  tendered?: Baisa;
  change?: Baisa;
  createdBy: string;
  voidedAt?: ISODateTime;
  voidedBy?: string;
  voidReason?: string;
  voidReason_ar?: string;
  voidReason_en?: string;
  /**
   * Money handed back to the customer when a PAID invoice (counter sale, cash order invoice) was voided.
   * A void invoice has `paidAmount` 0; `payments` keeps the receipts that were refunded.
   */
  refundedAmount?: Baisa;
  /** Present when a manager approved a discount or price above what a sales officer may give (counter sales). */
  discountApproval?: DiscountApproval;
}

export interface CounterSaleInput {
  /** Omit for a walk-in customer. */
  customerId?: string;
  buyerName?: string;
  lines: SalesLineInput[];
  payment: {
    method: Extract<PaymentMethod, 'cash' | 'card' | 'bank_transfer'>;
    reference?: string;
    /** Cash handed over; must cover the total. The change is stored on the invoice. */
    tendered?: Baisa;
  };
  /** A manager's approval of a discount beyond `DISCOUNT_APPROVAL_PCT` (PIN typed at the counter). */
  approval?: CreditApproval;
}

/* -------------------------------------------------------------------------- */
/*  S42 — procurement                                                         */
/* -------------------------------------------------------------------------- */

export interface Supplier extends Named, BilingualField<'address'> {
  id: string;
  phone: string;
  email?: string;
  contactName?: string;
  /** The contact's name in each language, when it was given in both (read with `reasonText(record, 'contactName', lang)`). */
  contactName_ar?: string;
  contactName_en?: string;
  cr?: string;
  vatin?: string;
  /** Charges VAT on its invoices (input VAT is then recoverable). */
  vatRegistered: boolean;
  paymentTermsDays: number;
  categories: SkuCategory[];
  /** Typical delivery lead time in days. */
  leadTimeDays: number;
  active: boolean;
  createdAt: ISODateTime;
}

export type SupplierInput = Omit<Supplier, 'id' | 'active' | 'createdAt'>;

/** One row of a supplier's price list. `id` is `<supplierId>:<skuId>`. */
export interface SupplierPrice {
  id: string;
  supplierId: string;
  skuId: string;
  /** Baisa per BASE unit, net of VAT. */
  unitCost: Baisa;
  /** Minimum order quantity, base units. */
  minOrderQty: number;
  leadTimeDays: number;
  updatedAt: ISODate;
}

export type PurchaseOrderStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface PurchaseLineInput {
  skuId: string;
  unit: Unit;
  /** Quantity in `unit`. */
  qty: number;
  /** Baisa per `unit`, net of VAT. Defaults to the supplier's list price (or the SKU's last / average cost). */
  unitCost?: Baisa;
}

export interface PurchaseOrderLine extends Named {
  id: string;
  skuId: string;
  skuCode: string;
  unit: Unit;
  factor: number;
  qty: number;
  baseQty: number;
  /** Baisa per `unit`, net of VAT. */
  unitCost: Baisa;
  amount: Baisa;
  /** Received so far, in `unit`. */
  receivedQty: number;
}

export interface PurchaseOrder {
  id: string;
  /** `PO-2026-00012` */
  number: string;
  date: ISODate;
  supplierId: string;
  lines: PurchaseOrderLine[];
  expectedDate: ISODate;
  status: PurchaseOrderStatus;
  /** Net order value. */
  subtotal: Baisa;
  /** Input VAT expected at the rate configured when the order was last saved. */
  vat: Baisa;
  /**
   * VAT rate (%) `vat` was worked out at: the configured rate for a VAT-registered supplier, 0 otherwise or
   * while VAT is disabled. Absent on orders saved before the rate was stored.
   */
  vatRatePct?: number;
  total: Baisa;
  notes?: string;
  createdBy: string;
  createdAt: ISODateTime;
  submittedAt?: ISODateTime;
  approvedBy?: string;
  approvedAt?: ISODateTime;
  /** Set when a manager rejected the order (status becomes `cancelled`). */
  rejectedBy?: string;
  rejectionReason?: string;
  rejectionReason_ar?: string;
  rejectionReason_en?: string;
  cancelledAt?: ISODateTime;
  cancelledReason?: string;
  /** Why a partially received order was closed with its balance dropped (status `received`). */
  shortCloseReason?: string;
}

export interface PurchaseOrderInput {
  supplierId: string;
  expectedDate: ISODate;
  lines: PurchaseLineInput[];
  notes?: string;
}

export interface GrnLineInput {
  /** `PurchaseOrderLine.id` */
  lineId: string;
  /** Quantity received now, in the order line's unit. */
  qty: number;
}

export interface GrnLine extends Named {
  orderLineId: string;
  skuId: string;
  skuCode: string;
  unit: Unit;
  qty: number;
  baseQty: number;
  /** Baisa per `unit`. */
  unitCost: Baisa;
  amount: Baisa;
  /** Stock and moving-average cost before / after this receipt (base units, baisa per base unit). */
  stockBefore: number;
  stockAfter: number;
  avgCostBefore: Baisa;
  avgCostAfter: Baisa;
}

/** Goods received note. Creating one adds stock, recomputes average cost and raises the supplier bill. */
export interface Grn {
  id: string;
  /** `GRN-2026-00012` */
  number: string;
  purchaseOrderId: string;
  supplierId: string;
  date: ISODate;
  receivedAt: ISODateTime;
  supplierInvoiceNo: string;
  lines: GrnLine[];
  net: Baisa;
  vat: Baisa;
  /** VAT rate (%) `vat` was worked out at (0 for a supplier that is not VAT-registered). */
  vatRatePct?: number;
  total: Baisa;
  billId: string;
  receivedBy: string;
  notes?: string;
}

/** Supplier payable raised by a GRN. */
export interface SupplierBill {
  id: string;
  /** `BILL-2026-00012` */
  number: string;
  supplierId: string;
  grnId: string;
  purchaseOrderId: string;
  supplierInvoiceNo: string;
  date: ISODate;
  dueDate: ISODate;
  net: Baisa;
  vat: Baisa;
  /** VAT rate (%) `vat` was worked out at (0 for a supplier that is not VAT-registered). */
  vatRatePct?: number;
  total: Baisa;
  payments: Payment[];
  paidAmount: Baisa;
  status: SettlementStatus;
}

/* -------------------------------------------------------------------------- */
/*  S63 — projects, BOQ, job cost                                             */
/* -------------------------------------------------------------------------- */

export type ProjectType = 'villa' | 'commercial' | 'infrastructure' | 'fit_out';
export type ProjectStatus = 'planning' | 'active' | 'on_hold' | 'completed' | 'closed';

export interface Project
  extends Named,
    BilingualField<'clientName'>,
    BilingualField<'location'>,
    BilingualField<'wilayat'> {
  id: string;
  /** `PRJ-2026-004` — also the `dimension` of every ledger posting of the project. */
  code: string;
  type: ProjectType;
  /** As typed, or the Arabic text when it was given in both languages. */
  clientContact: string;
  /** The contact in each language, when it was given in both (read with `reasonText(project, 'clientContact', lang)`). */
  clientContact_ar?: string;
  clientContact_en?: string;
  clientPhone: string;
  /** Original contract value, net of VAT. Approved variations are added by `revisedContractValue`. */
  contractValue: Baisa;
  startDate: ISODate;
  handoverDate: ISODate;
  status: ProjectStatus;
  /** Advance payment as % of the contract value. */
  advancePct: number;
  /** Advance actually received from the client so far (Σ `advanceReceipts`). */
  advanceReceived: Baisa;
  advanceReceipts: Payment[];
  /** Share (%) of each certificate's gross that is recovered until the advance is repaid. */
  advanceRecoveryPct: number;
  /** Retention withheld from each certificate (%), typically 5–10. */
  retentionPct: number;
  /** Optional ceiling on total retention, as % of the ORIGINAL contract value. */
  retentionCapPct?: number;
  /** Defects liability period in months, counted from practical completion. */
  dlpMonths: number;
  /** Days the client has to pay a certificate. */
  paymentTermsDays: number;
  practicalCompletionDate?: ISODate;
  /** Employee ids. */
  siteEngineerId: string;
  qsId: string;
  createdBy: string;
  createdAt: ISODateTime;
}

export interface ProjectInput
  extends Named,
    BilingualField<'clientName'>,
    BilingualField<'location'>,
    BilingualField<'wilayat'> {
  type: ProjectType;
  /** As typed, or the Arabic text when it was given in both languages. */
  clientContact: string;
  /** The contact in each language, when it was given in both (read with `reasonText(project, 'clientContact', lang)`). */
  clientContact_ar?: string;
  clientContact_en?: string;
  clientPhone: string;
  contractValue: Baisa;
  startDate: ISODate;
  handoverDate: ISODate;
  advancePct: number;
  advanceRecoveryPct: number;
  retentionPct: number;
  retentionCapPct?: number;
  dlpMonths: number;
  paymentTermsDays?: number;
  siteEngineerId: string;
  qsId: string;
  /** Default `planning`. */
  status?: Extract<ProjectStatus, 'planning' | 'active'>;
}

export type CostType = 'material' | 'labor' | 'equipment' | 'subcontract' | 'other';
export type BudgetType = Exclude<CostType, 'other'>;

/** Cost budget of a BOQ item, by type. */
export type CostBudget = Record<BudgetType, Baisa>;

export interface BoqItem extends BilingualField<'section'>, BilingualField<'description'> {
  id: string;
  projectId: string;
  /** Item reference within the bill, e.g. `A.1`. Unique per project. */
  code: string;
  unit: Unit;
  quantity: number;
  /** Contract selling rate per unit, net of VAT. */
  rate: Baisa;
  /** `quantity × rate`. */
  amount: Baisa;
  budget: CostBudget;
  /** Cumulative physical progress, 0–100. Drives IPCs. */
  progressPct: number;
  progressUpdatedAt?: ISODateTime;
  /**
   * Calendar day the progress figure refers to: the date of the site report that set it, or the day the QS
   * entered it. A site report dated before this day never overrides the figure.
   */
  progressAsOf?: ISODate;
  /** Display order within the project. */
  sort: number;
}

export interface BoqItemInput extends BilingualField<'section'>, BilingualField<'description'> {
  code: string;
  unit: Unit;
  quantity: number;
  rate: Baisa;
  budget: CostBudget;
}

/** Where an actual job-cost row came from. */
export type CostSource = 'requisition' | 'site_log' | 'equipment' | 'subcontract' | 'expense' | 'opening';

/** Actual job-cost ledger row (append-only). */
export interface ProjectCost extends BilingualField<'description'> {
  id: string;
  projectId: string;
  boqItemId?: string;
  date: ISODate;
  type: CostType;
  /** Net of VAT. Negative only on corrections. */
  amount: Baisa;
  /** Source document number: `MR-…` requisition, `DSR-…` site report, `EQA-…` allocation, `SPC-…` certificate, `PEX-…` expense voucher. */
  ref: string;
  /** Supplier invoice / voucher number of a direct expense. */
  externalRef?: string;
  source: CostSource;
  /** Id of the source document, for deep links. */
  refId?: string;
  createdBy: string;
}

export interface ProjectExpenseInput extends BilingualField<'description'> {
  boqItemId?: string;
  type: CostType;
  /** Net of VAT. */
  amount: Baisa;
  /** Recoverable input VAT on the supplier's tax invoice, if any. */
  vat?: Baisa;
  /** Supplier invoice / voucher number. */
  reference: string;
  date?: ISODate;
}

/* -------------------------------------------------------------------------- */
/*  S63 — site requisitions                                                   */
/* -------------------------------------------------------------------------- */

export type RequisitionStatus = 'submitted' | 'approved' | 'rejected' | 'issued' | 'partially_issued' | 'cancelled';

export interface RequisitionLine extends Named {
  id: string;
  skuId: string;
  skuCode: string;
  /** The SKU's base unit. */
  unit: Unit;
  /** Requested quantity, base units. */
  qty: number;
  /** Issued so far, base units. */
  issuedQty: number;
}

export interface RequisitionLineInput {
  skuId: string;
  /** Quantity in `unit` (default: base unit). Stored in base units. */
  qty: number;
  unit?: Unit;
}

export interface RequisitionIssueLine {
  lineId: string;
  skuId: string;
  /** Base units issued. */
  qty: number;
  /** Moving-average cost per base unit at issue. */
  unitCost: Baisa;
  cost: Baisa;
  stockBefore: number;
  stockAfter: number;
}

/** One issue from the warehouse against a requisition. */
export interface RequisitionIssue {
  id: string;
  date: ISODate;
  at: ISODateTime;
  issuedBy: string;
  lines: RequisitionIssueLine[];
  /** Cost posted to the project for this issue. */
  total: Baisa;
}

/** Internal site material requisition (`MR-`): warehouse → project at cost, no VAT. */
export interface Requisition {
  id: string;
  /** `MR-2026-00012` */
  number: string;
  projectId: string;
  boqItemId?: string;
  requestedBy: string;
  requestedAt: ISODateTime;
  date: ISODate;
  neededBy: ISODate;
  lines: RequisitionLine[];
  status: RequisitionStatus;
  note?: string;
  /** The note in each language, when it was given in both (read with `bilingualText(requisition, 'note', lang)`). */
  note_ar?: string;
  note_en?: string;
  /** Manager who approved or rejected it. */
  decidedBy?: string;
  decidedAt?: ISODateTime;
  rejectionReason?: string;
  rejectionReason_ar?: string;
  rejectionReason_en?: string;
  issues: RequisitionIssue[];
  /** Total cost issued to the project so far. */
  issuedCost: Baisa;
}

export interface RequisitionInput {
  projectId: string;
  boqItemId?: string;
  neededBy: ISODate;
  lines: RequisitionLineInput[];
  note?: string;
  /** The note in each language (seeded requisitions); a typed note goes in `note`. */
  note_ar?: string;
  note_en?: string;
}

/* -------------------------------------------------------------------------- */
/*  S63 — site operations                                                     */
/* -------------------------------------------------------------------------- */

export type Trade =
  | 'foreman'
  | 'mason'
  | 'carpenter'
  | 'steel_fixer'
  | 'labourer'
  | 'electrician'
  | 'plumber'
  | 'painter'
  | 'operator';

export type Weather = 'clear' | 'hot' | 'humid' | 'windy' | 'dusty' | 'rain';

export interface ManpowerRow {
  trade: Trade;
  /** Headcount present. */
  count: number;
  /** Hours worked per person (8 = one full day). */
  hours: number;
  /** Baisa per person per 8-hour day. */
  dailyRate: Baisa;
  /** BOQ item the crew worked on — the labour cost is booked there. */
  boqItemId?: string;
}

export interface BoqProgressUpdate {
  boqItemId: string;
  /** New cumulative progress, 0–100. */
  progressPct: number;
}

/** Daily site report: progress, manpower attendance and BOQ progress. One per project per day. */
export interface SiteLog extends BilingualField<'progress'>, BilingualField<'issues'> {
  id: string;
  /** `DSR-<project>-<yyyymmdd>` */
  number: string;
  projectId: string;
  date: ISODate;
  weather: Weather;
  manpower: ManpowerRow[];
  progressUpdates: BoqProgressUpdate[];
  /** Σ count × dailyRate × hours / 8. */
  laborCost: Baisa;
  loggedBy: string;
  loggedAt: ISODateTime;
  updatedAt?: ISODateTime;
}

export interface SiteLogInput extends BilingualField<'progress'> {
  projectId: string;
  /** Defaults to today. Cannot be in the future. */
  date?: ISODate;
  weather: Weather;
  issues_ar?: string;
  issues_en?: string;
  manpower: ManpowerRow[];
  progressUpdates?: BoqProgressUpdate[];
}

export type EquipmentType =
  | 'excavator'
  | 'loader'
  | 'mixer'
  | 'lighting'
  | 'compactor'
  | 'scaffolding'
  | 'vehicle'
  | 'crane'
  | 'pump'
  | 'other';
export type EquipmentOwnership = 'owned' | 'rented';
export type EquipmentStatus = 'available' | 'allocated' | 'maintenance';

export interface Equipment extends Named {
  id: string;
  /** Asset tag, unique, e.g. `EQ-03`. */
  code: string;
  type: EquipmentType;
  ownership: EquipmentOwnership;
  /** Internal charge-out (owned) or hire (rented) rate per day. */
  dailyRate: Baisa;
  status: EquipmentStatus;
  /** Plate or serial number. */
  plate?: string;
  /** Hire company, for rented machines. */
  rentedFrom?: string;
  active: boolean;
}

export type EquipmentInput = Omit<Equipment, 'id' | 'status' | 'active'>;

export type AllocationStatus = 'requested' | 'active' | 'released' | 'rejected';

export interface EquipmentAllocation {
  id: string;
  /** `EQA-2026-00012` — the reference of the cost posting. */
  number: string;
  equipmentId: string;
  projectId: string;
  boqItemId?: string;
  /** First day on site (a request may ask for a future day; never before the project's start date). */
  from: ISODate;
  /** Last day on site — set on release. Earlier than `from` only when a booking was released before it started (cost 0). */
  to?: ISODate;
  /** Expected last day, as requested. */
  plannedTo?: ISODate;
  dailyRate: Baisa;
  status: AllocationStatus;
  /** Final cost, posted to the project on release (`days × dailyRate`). 0 while active — see `allocationCostToDate`. */
  cost: Baisa;
  requestedBy: string;
  requestedAt: ISODateTime;
  approvedBy?: string;
  releasedBy?: string;
  note?: string;
  /** The note in each language, when it was given in both (read with `bilingualText(allocation, 'note', lang)`). */
  note_ar?: string;
  note_en?: string;
  rejectionReason?: string;
}

export interface AllocationInput {
  equipmentId: string;
  projectId: string;
  boqItemId?: string;
  /**
   * First day on site. Defaults to today. Not before the project's start date; `allocateEquipment` (the machine
   * goes out now) also refuses a future day — only a request may be for a later day.
   */
  from?: ISODate;
  plannedTo?: ISODate;
  /** Defaults to the equipment's daily rate. */
  dailyRate?: Baisa;
  note?: string;
  /** The note in each language (seeded requests); a typed note goes in `note`. */
  note_ar?: string;
  note_en?: string;
}

/* -------------------------------------------------------------------------- */
/*  S63 — subcontractors                                                      */
/* -------------------------------------------------------------------------- */

export interface Subcontractor extends Named, BilingualField<'trade'> {
  id: string;
  phone: string;
  contactName?: string;
  /** The contact's name in each language, when it was given in both (read with `reasonText(record, 'contactName', lang)`). */
  contactName_ar?: string;
  contactName_en?: string;
  cr?: string;
  /** Charges VAT on its certificates (recoverable input VAT). */
  vatRegistered: boolean;
  active: boolean;
}

export type SubcontractorInput = Omit<Subcontractor, 'id' | 'active'>;

export type SubcontractStatus = 'issued' | 'in_progress' | 'completed' | 'closed';

/** Subcontract work order (`SWO-`). */
export interface SubcontractOrder extends BilingualField<'scope'> {
  id: string;
  /** `SWO-2026-00012` */
  number: string;
  projectId: string;
  subcontractorId: string;
  boqItemId?: string;
  date: ISODate;
  /** Order value, net of VAT. */
  value: Baisa;
  /** Retention withheld from each certificate (%). */
  retentionPct: number;
  status: SubcontractStatus;
  progressPct: number;
  /** Retention paid back to the subcontractor when the order was closed. */
  retentionReleased: Baisa;
  retentionReleasedOn?: ISODate;
  createdBy: string;
}

export interface SubcontractOrderInput extends BilingualField<'scope'> {
  projectId: string;
  subcontractorId: string;
  boqItemId?: string;
  value: Baisa;
  retentionPct: number;
  date?: ISODate;
}

/** Subcontract payment certificate (`SPC-`): gross certified, retention held, net payable and its payments. */
export interface SubcontractPayment {
  id: string;
  /** `SPC-2026-00012` */
  number: string;
  orderId: string;
  projectId: string;
  date: ISODate;
  /** Subcontractor's invoice / application reference. */
  reference: string;
  /** Value of work certified this time, net of VAT. */
  gross: Baisa;
  /** Retention withheld (`gross × retention %`). */
  retention: Baisa;
  /** `gross − retention`. */
  net: Baisa;
  /** Input VAT on `gross` when the subcontractor is VAT-registered. */
  vat: Baisa;
  /** `net + vat` — what is paid to the subcontractor now. */
  payable: Baisa;
  /** VAT rate (%) `vat` was worked out at (0 for a subcontractor that is not VAT-registered). */
  vatRatePct?: number;
  payments: Payment[];
  paidAmount: Baisa;
  status: SettlementStatus;
  certifiedBy: string;
  /**
   * `retention_release`: the retention held on the order, paid back to the subcontractor when the order was
   * closed — `gross`, `retention` and `vat` are 0 and `net` = `payable` = the retention released. It is paid
   * like a certificate (`recordSubcontractPayment`) and posts no cost (the cost was posted at gross when certified).
   * Absent on an ordinary payment certificate.
   */
  kind?: 'retention_release';
}

/* -------------------------------------------------------------------------- */
/*  Progress billing                                                          */
/* -------------------------------------------------------------------------- */

export type VariationStatus = 'proposed' | 'approved' | 'rejected';

/** Variation order (`VO-`). Approved variations change the revised contract value and are billed by completion %. */
export interface VariationOrder extends BilingualField<'description'> {
  id: string;
  /** `VO-2026-00012` */
  number: string;
  projectId: string;
  /** Signed: additions positive, omissions negative. Net of VAT. */
  amount: Baisa;
  status: VariationStatus;
  proposedDate: ISODate;
  proposedBy: string;
  decidedDate?: ISODate;
  decidedBy?: string;
  rejectionReason?: string;
  rejectionReason_ar?: string;
  rejectionReason_en?: string;
  /** Share of the variation executed (0–100), used by IPCs. */
  completionPct: number;
}

export interface VariationInput extends BilingualField<'description'> {
  projectId: string;
  amount: Baisa;
  date?: ISODate;
}

export type IpcStatus = 'draft' | 'submitted' | 'certified' | 'paid' | 'partially_paid';

/** BOQ progress snapshot row of a certificate. */
export interface IpcItem {
  boqItemId: string;
  code: string;
  /** Contract amount of the item. */
  amount: Baisa;
  previousPct: number;
  previousValue: Baisa;
  cumulativePct: number;
  cumulativeValue: Baisa;
  /** `cumulativeValue − previousValue`. */
  thisValue: Baisa;
}

export interface IpcVariation {
  variationId: string;
  number: string;
  amount: Baisa;
  completionPct: number;
  /** `amount × completionPct %` (cumulative). */
  value: Baisa;
}

/** The arithmetic of a certificate — produced by `computeIpc`, stored on the `Ipc`. */
export interface IpcComputation {
  items: IpcItem[];
  variations: IpcVariation[];
  /** Σ BOQ amount × progress %. */
  boqWorkDone: Baisa;
  /** Σ approved variation amount × completion %. */
  variationWorkDone: Baisa;
  /** `boqWorkDone + variationWorkDone`. */
  grossCumulative: Baisa;
  /** Σ gross of the previous certified certificates. */
  previousCertified: Baisa;
  /** `grossCumulative − previousCertified`. */
  thisGross: Baisa;
  /** Advance position BEFORE this certificate. */
  advanceReceived: Baisa;
  advanceRecoveredBefore: Baisa;
  advanceOutstandingBefore: Baisa;
  /** `min(thisGross × advanceRecoveryPct %, advance outstanding)`. */
  advanceRecovery: Baisa;
  /** Retention position BEFORE this certificate. */
  retentionHeldBefore: Baisa;
  /** Retention ceiling in baisa, when the project has a cap. */
  retentionCap?: Baisa;
  /** True when the cap reduced this certificate's retention. */
  retentionCapped: boolean;
  /** `thisGross × retentionPct %`, limited by the cap. */
  retention: Baisa;
  /** `thisGross − advanceRecovery − retention` (before VAT). */
  netCertified: Baisa;
  vatRatePct: number;
  /** VAT on the value of work (`thisGross × rate`). */
  vat: Baisa;
  /** `netCertified + vat`. */
  totalReceivable: Baisa;
}

/** Interim payment certificate, `IPC-<project>-<nn>`. */
export interface Ipc extends IpcComputation {
  id: string;
  number: string;
  projectId: string;
  /** 1-based sequence within the project. */
  seq: number;
  periodEnd: ISODate;
  date: ISODate;
  status: IpcStatus;
  payments: Payment[];
  paidAmount: Baisa;
  createdBy: string;
  submittedAt?: ISODateTime;
  certifiedDate?: ISODate;
  certifiedBy?: string;
  /** `certifiedDate + project.paymentTermsDays`. */
  dueDate?: ISODate;
}

export type RetentionReleaseKind = 'practical_completion' | 'dlp_end';

/** Retention paid back by the client. */
export interface RetentionRelease {
  id: string;
  projectId: string;
  kind: RetentionReleaseKind;
  date: ISODate;
  amount: Baisa;
  reference?: string;
  releasedBy: string;
}

/* -------------------------------------------------------------------------- */
/*  Store shape                                                               */
/* -------------------------------------------------------------------------- */

/** Everything the construction store persists. All arrays are append / replace-by-id; records are immutable. */
export interface ConstructionData {
  skus: Sku[];
  stockMovements: StockMovement[];
  customers: Customer[];
  quotations: Quotation[];
  salesOrders: SalesOrder[];
  challans: DeliveryChallan[];
  invoices: SalesInvoice[];
  suppliers: Supplier[];
  supplierPrices: SupplierPrice[];
  purchaseOrders: PurchaseOrder[];
  grns: Grn[];
  supplierBills: SupplierBill[];
  projects: Project[];
  boqItems: BoqItem[];
  projectCosts: ProjectCost[];
  requisitions: Requisition[];
  siteLogs: SiteLog[];
  equipment: Equipment[];
  equipmentAllocations: EquipmentAllocation[];
  subcontractors: Subcontractor[];
  subcontractOrders: SubcontractOrder[];
  subcontractPayments: SubcontractPayment[];
  variations: VariationOrder[];
  ipcs: Ipc[];
  retentionReleases: RetentionRelease[];
}

export type CollectionKey = keyof ConstructionData;

/* -------------------------------------------------------------------------- */
/*  Error codes                                                               */
/* -------------------------------------------------------------------------- */

/** `insufficient_stock:<SKU code>` — the stock on hand of that SKU does not cover the quantity. */
export type InsufficientStockError = `insufficient_stock:${string}`;

/** Every error code a construction store action can return. Map to text with `errorMessage(code)` from `messages.ts`. */
export type ConstructionError =
  | 'forbidden'
  | 'not_found'
  | 'invalid_input'
  | 'invalid_lines'
  | 'invalid_unit'
  | 'invalid_amount'
  | 'invalid_date'
  | 'invalid_status'
  | 'future_date'
  | 'reason_required'
  | 'duplicate_code'
  | 'duplicate_barcode'
  | 'sku_inactive'
  | 'customer_inactive'
  | 'supplier_inactive'
  | 'walk_in_customer'
  | 'credit_terms_manager_only'
  | 'credit_limit_exceeded'
  | 'credit_not_allowed'
  | 'quotation_expired'
  | 'lpo_required'
  | 'exceeds_ordered'
  | 'dispatch_details_required'
  | 'nothing_to_invoice'
  | 'insufficient_tender'
  | 'overpayment'
  | 'has_payments'
  | 'has_deliveries'
  | 'uninvoiced_deliveries'
  | 'exceeds_outstanding'
  | 'supplier_invoice_required'
  | 'project_not_active'
  | 'project_not_billable'
  | 'exceeds_requested'
  | 'nothing_to_issue'
  | 'duplicate_site_log'
  | 'equipment_unavailable'
  | 'exceeds_order_value'
  | 'unpaid_certificates'
  | 'nothing_to_certify'
  | 'ipc_in_progress'
  | 'advance_exceeds_contract'
  | 'practical_completion_not_reached'
  | 'dlp_not_ended'
  | 'already_released'
  | 'nothing_to_release'
  | 'retention_outstanding'
  | 'variation_exceeds_contract'
  | 'vat_rate_changed'
  | 'discount_approval_required'
  | InsufficientStockError;

/** Why a sales / requisition line was refused. */
export type LineError = 'invalid_lines' | 'invalid_unit' | 'not_found' | 'sku_inactive';

/** A priced document line before it is given an id (what the previews return and the rules store). */
export type PricedSalesLine = Omit<SalesLine, 'id'>;

/** A tax-invoice line before it is given an id. */
export type PricedInvoiceLine = Omit<InvoiceLine, 'id'>;

/** A priced purchase-order line before it is given an id. */
export type PricedPurchaseLine = Omit<PurchaseOrderLine, 'id' | 'receivedQty'>;

/** The VAT configuration a document is priced with (`useVat()` in components, `getVatConfig()` elsewhere). */
export interface VatSetting {
  vatEnabled: boolean;
  /** 0 when VAT is disabled. */
  ratePct: number;
}
