/**
 * Construction store — Building Materials Trading (S42) + Contracting (S63).
 *
 * `useConstruction` holds every record of the division (persisted to
 * `darwas:v1:construction`). Components read it and NEVER write to it: all
 * changes go through the actions exported below. Each action
 *
 *   1. re-checks the signed-in user's role (`permissions.ts` — the super-admin passes every check),
 *   2. validates and returns `err(code)` without touching anything when the rule refuses,
 *   3. otherwise updates the store, posts to the group ledger where money is earned or spent,
 *      consumes the document numbers it issued and writes exactly one audit entry.
 *
 * Map error codes to bilingual text with `errorMessage(code)` from `messages.ts`.
 *
 * Reading in components:
 * ```tsx
 * const data = useConstruction();                               // whole data set (stable until something changes)
 * const valuation = useMemo(() => stockValuation(data), [data]); // pure selectors from selectors.ts
 * const skus = useConstruction((s) => s.skus);                  // or one collection
 * ```
 * Never return a freshly built array or object from a `useConstruction(selector)` call.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { audit, seedAuditOnce, useAudit } from '@/core/audit';
import { getCurrentUser, verifyManagerPin, type User } from '@/core/auth';
import { nowISO, todayISO } from '@/core/date';
import { postLedger, postLedgerMany, reverseLedgerByRef, seedLedgerOnce, setLedgerActorResolver, useLedger } from '@/core/ledger';
import { uid } from '@/core/lib/ids';
import { persistConfig, syncAcrossTabs } from '@/core/lib/persist';
import { ensureDocSequence, peekDocNumber } from '@/core/numbering';
import { getVatConfig } from '@/core/settings';
import type { ISODate, Result } from '@/core/types';
import * as billing from './actions/billing';
import * as contracting from './actions/contracting';
import * as procurement from './actions/procurement';
import * as trading from './actions/trading';
import { buildLedgerBaseline, buildSeed, type SeedBundle } from './seed';
import { emptyConstructionData } from './state';
import { Tx, type Actor, type TxEnv } from './tx';
import type { ConstructionData, Sku, SkuUnit } from './types';
import { unitsOf } from './units';

export type { CustomerPatch } from './actions/trading';
export type { SupplierPatch } from './actions/procurement';
export type { EquipmentPatch, ProjectPatch, SiteLogPatch, SubcontractorPatch } from './actions/contracting';

/* -------------------------------------------------------------------------- */
/*  Store                                                                     */
/* -------------------------------------------------------------------------- */

export interface ConstructionState extends ConstructionData {
  /**
   * Oman-local day the demo data set was generated — its dates are relative
   * to that day. `null` only for the instant before the first seed.
   */
  seededOn: ISODate | null;
}

/** The division's data. Read-only for components — see the file header. */
export const useConstruction = create<ConstructionState>()(
  persist(
    (): ConstructionState => ({ ...emptyConstructionData(), seededOn: null }),
    persistConfig<ConstructionState>('construction', { version: 1 }),
  ),
);
syncAcrossTabs(useConstruction);

/** Current data outside React (print helpers, tests). */
export const getConstruction = (): ConstructionState => useConstruction.getState();

const actorOf = (user: User): Actor => ({ id: user.employeeId, role: user.role, name_en: user.name_en, name_ar: user.name_ar });

const liveEnv: TxEnv = {
  mode: 'live',
  today: todayISO,
  now: nowISO,
  actor: () => {
    const user = getCurrentUser();
    return user ? actorOf(user) : null;
  },
  vat: () => {
    const { vatEnabled, ratePct } = getVatConfig();
    return { vatEnabled, ratePct };
  },
  lastSeq: (prefix, year) => Number(peekDocNumber(prefix, { year }).split('-').pop()) - 1,
  id: uid,
  verifyManagerPin: (pin) => {
    const manager = verifyManagerPin('construction', pin);
    return manager ? actorOf(manager) : null;
  },
};

/** Run one business rule against the live store and, if it succeeds, commit everything it did. */
function commit<T, E extends string>(rule: (tx: Tx) => Result<T, E>): Result<T, E> {
  const tx = new Tx(useConstruction.getState(), liveEnv);
  const result = rule(tx);
  if (!result.ok) return result;
  for (const sequence of tx.sequences.values()) ensureDocSequence(sequence.prefix, sequence.last, sequence.year);
  useConstruction.setState(tx.data);
  for (const effect of tx.effects) {
    if (effect.kind === 'post') postLedger(effect.input);
    else if (reverseLedgerByRef(effect.ref, effect.memo) === 0) postLedgerMany(effect.otherwise);
  }
  for (const event of tx.audits) audit(event);
  return result;
}

const action =
  <A extends unknown[], T, E extends string>(rule: (tx: Tx, ...args: A) => Result<T, E>) =>
  (...args: A): Result<T, E> =>
    commit((tx) => rule(tx, ...args));

/* -------------------------------------------------------------------------- */
/*  Demo data                                                                 */
/* -------------------------------------------------------------------------- */

const LEDGER_BASELINE_KEY = 'construction-baseline';
const LEDGER_CURRENT_KEY = 'construction-current';
const AUDIT_SEED_KEY = 'construction-seed';

/**
 * Seed the demo environment exactly once: the data set, the ledger (monthly
 * baseline for past months + the current month's postings of the seeded
 * documents), a slice of audit history and the document sequences. A store
 * rehydrated from storage is left untouched.
 */
function seedDemoData(): void {
  seedLedgerOnce(LEDGER_BASELINE_KEY, buildLedgerBaseline());
  const needsData = useConstruction.getState().seededOn === null;
  const needsLedger = !useLedger.getState().seededKeys.includes(LEDGER_CURRENT_KEY);
  const needsAudit = !useAudit.getState().seededKeys.includes(AUDIT_SEED_KEY);
  if (!needsData && !needsLedger && !needsAudit) return;
  const seed = buildSeed();
  if (needsData) {
    useConstruction.setState({ ...seed.data, seededOn: todayISO() });
    for (const sequence of seed.sequences) ensureDocSequence(sequence.prefix, sequence.last, sequence.year);
  }
  seedLedgerOnce(LEDGER_CURRENT_KEY, seed.ledger);
  if (needsLedger) reverseSeededVoids(seed.reversals);
  seedAuditOnce(AUDIT_SEED_KEY, seed.audits);
  if (seed.errors.length && import.meta.env?.DEV) console.error('[construction] seed replay errors', seed.errors);
}

/**
 * The demo history voids a counter sale of today: its postings were just seeded, and are now reversed by
 * reference exactly as a live void reverses them — so the group ledger holds an original-plus-reversal pair
 * from the first launch. The reversal is the voiding manager's posting, not that of whoever happens to open
 * the department first, so the ledger's poster is pointed at the manager for the duration of the call.
 */
function reverseSeededVoids(reversals: SeedBundle['reversals']): void {
  for (const reversal of reversals) {
    setLedgerActorResolver(() => reversal.by);
    try {
      reverseLedgerByRef(reversal.ref, reversal.memo);
    } finally {
      // The resolver the auth module registers (`core/auth`): postings belong to the signed-in user.
      setLedgerActorResolver(() => getCurrentUser()?.employeeId);
    }
  }
}
seedDemoData();

/**
 * Replace the whole data set (tests, "start with an empty company file").
 * With no argument the store is emptied; only the walk-in customer remains.
 */
export function resetConstructionData(data: ConstructionData = emptyConstructionData()): void {
  useConstruction.setState({ ...data, seededOn: todayISO() });
}

/* -------------------------------------------------------------------------- */
/*  Lookups                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Resolve a scanned or typed code to a SKU and the unit that code belongs to:
 * a base-unit barcode, a pack barcode (pallet, carton …) or the SKU code
 * itself (case-insensitive). Inactive SKUs are included — check `sku.active`.
 */
export function findSkuByBarcode(
  code: string,
  data: Pick<ConstructionData, 'skus'> = useConstruction.getState(),
): { sku: Sku; unit: SkuUnit } | undefined {
  const needle = code.trim();
  if (!needle) return undefined;
  const upper = needle.toUpperCase();
  for (const sku of data.skus) {
    if (sku.barcode === needle || sku.code.toUpperCase() === upper) return { sku, unit: unitsOf(sku)[0]! };
    const pack = sku.units.find((u) => u.barcode === needle);
    if (pack) return { sku, unit: pack };
  }
  return undefined;
}

/* -------------------------------------------------------------------------- */
/*  S42 — catalog & stock                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Add a SKU to the catalog (manager, storekeeper). A blank barcode is generated; `openingQty` creates an
 * `opening` stock movement at `cost`.
 * Errors: `forbidden` · `invalid_input` · `invalid_amount` · `invalid_unit` (bad / duplicate alternative unit) ·
 * `duplicate_code` · `duplicate_barcode`.
 */
export const addSku = action(trading.addSku);

/**
 * Edit SKU master data — names, code, barcode, category, alternative units, prices, minimum stock, reorder
 * quantity, bin, VAT flag, active (manager, storekeeper). Stock and cost change only through stock movements.
 * Errors: `forbidden` · `not_found` · `invalid_input` · `invalid_amount` · `invalid_unit` · `duplicate_code` ·
 * `duplicate_barcode`.
 */
export const updateSku = action(trading.updateSku);

/**
 * Stock adjustment (manager, storekeeper): `qtyDelta` in base units, + or −, with a reason (`other` needs a
 * note). Writes an `adjustment` movement at average cost under an `ADJ-` number and posts the value difference
 * to `STOCK_ADJUSTMENT` (write-off = cost, stock found = negative cost). Stock cannot go below zero.
 * Errors: `forbidden` · `not_found` · `invalid_input` · `reason_required` · `insufficient_stock:<SKU>`.
 */
export const adjustStock = action(trading.adjustStock);

/* -------------------------------------------------------------------------- */
/*  S42 — customers                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Add a customer (manager, sales officer). Opening a CREDIT account — limit and terms — needs the manager.
 * Errors: `forbidden` · `invalid_input` · `invalid_amount` · `credit_terms_manager_only`.
 */
export const addCustomer = action(trading.addCustomer);

/**
 * Edit a customer (manager, sales officer). Changing the account type, credit limit or payment terms needs
 * the manager. The built-in walk-in customer cannot be edited.
 * Errors: `forbidden` · `not_found` · `walk_in_customer` · `invalid_input` · `invalid_amount` ·
 * `credit_terms_manager_only`.
 */
export const updateCustomer = action(trading.updateCustomer);

/* -------------------------------------------------------------------------- */
/*  S42 — quotations → sales orders → challans → tax invoices                 */
/* -------------------------------------------------------------------------- */

/**
 * Create a draft quotation `QT-` (manager, sales officer). Line prices default to the customer's tier price for
 * the chosen unit; totals use the VAT configured now.
 * Errors: `forbidden` · `not_found` (customer / SKU) · `customer_inactive` · `invalid_date` (validity in the past) ·
 * `invalid_lines` · `invalid_unit` · `sku_inactive`.
 */
export const createQuotation = action(trading.createQuotation);

/**
 * Revise a draft or sent quotation — customer, validity, lines, notes. A revised quotation goes back to `draft`.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `customer_inactive` · `invalid_date` · `invalid_lines` ·
 * `invalid_unit` · `sku_inactive`.
 */
export const updateQuotation = action(trading.updateQuotation);

/**
 * Mark a draft quotation as sent to the customer.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `quotation_expired`.
 */
export const sendQuotation = action(trading.sendQuotation);

/**
 * Record that the customer declined a draft or sent quotation.
 * Errors: `forbidden` · `not_found` · `invalid_status`.
 */
export const rejectQuotation = action(trading.rejectQuotation);

/**
 * LPO acceptance: turn a draft / sent quotation into a sales order at the quoted prices, capturing the
 * customer's LPO number and date (the LPO number is required for credit accounts). Credit-limit enforcement as
 * in `createSalesOrder`. The quotation becomes `accepted` and links to the order.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `quotation_expired` · `lpo_required` · `invalid_date` ·
 * `customer_inactive` · `credit_limit_exceeded`.
 */
export const acceptQuotation = action(trading.acceptQuotation);

/**
 * Create a sales order `SO-` directly (manager, sales officer).
 *
 * Credit-limit enforcement — for a credit customer the order is refused with `credit_limit_exceeded` when
 * `outstanding receivables + open un-invoiced orders + this order (incl. VAT) > creditLimit`
 * (figures: `customerCreditStatus(data, customerId, orderTotal)`), unless a manager approves it: pass
 * `{ managerOverride: true }` while signed in as the manager / owner, or `{ managerPin }` typed by a manager at
 * the sales officer's screen. An approved excess is stored on the order (`creditOverride`) and audited.
 * Errors: `forbidden` · `not_found` · `customer_inactive` · `invalid_date` · `invalid_lines` · `invalid_unit` ·
 * `sku_inactive` · `credit_limit_exceeded`.
 */
export const createSalesOrder = action(trading.createSalesOrder);

/**
 * Cancel an order nothing has been delivered against. A reason is required.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `has_deliveries` · `reason_required`.
 */
export const cancelSalesOrder = action(trading.cancelSalesOrder);

/**
 * Close a partially delivered order, dropping the undelivered balance. Everything delivered must be invoiced first.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `uninvoiced_deliveries`.
 */
export const closeSalesOrder = action(trading.closeSalesOrder);

/**
 * Dispatch goods against a sales order (manager, sales officer, storekeeper): creates the delivery challan
 * `DC-`, DEDUCTS STOCK (movement `sale` at the current average cost — that cost becomes the COGS of the
 * invoice) and updates the order's delivered quantities and status. Quantities are in the order line's unit.
 * Errors: `forbidden` · `not_found` · `invalid_status` (order not open) · `invalid_lines` · `exceeds_ordered` ·
 * `dispatch_details_required` (plate, driver, receiver) · `invalid_date` · `future_date` · `insufficient_stock:<SKU>`.
 */
export const createDeliveryChallan = action(trading.createDeliveryChallan);

/**
 * Issue the VAT tax invoice `SINV-` for delivered-but-uninvoiced quantities of an order — all open challans, or
 * the `challanIds` given. Totals use the VAT configured now. Posts `MATERIAL_SALES` (+ output VAT) and
 * `MATERIAL_COGS` (delivered quantity × cost at delivery). `credit` invoices fall due after the customer's
 * terms; `cash` invoices are paid on the spot (`paymentMethod`, default cash).
 * Errors: `forbidden` · `not_found` · `invalid_input` · `invalid_status` (cancelled order) · `nothing_to_invoice` ·
 * `credit_not_allowed` (cash customer).
 */
export const createInvoiceFromOrder = action(trading.createInvoiceFromOrder);

/**
 * One-step counter sale (manager, sales officer): checks stock, deducts it, issues a PAID cash tax invoice and
 * posts revenue, VAT and COGS. `customerId` omitted = walk-in customer (retail prices). With
 * `payment.tendered` the change is stored on the invoice.
 * Errors: `forbidden` · `not_found` · `customer_inactive` · `invalid_input` (payment method) · `invalid_lines` ·
 * `invalid_unit` · `sku_inactive` · `insufficient_tender` · `insufficient_stock:<SKU>`.
 */
export const counterSale = action(trading.counterSale);

/**
 * Record a customer payment against an unpaid / partially paid invoice. No overpayment, no future dates.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_amount` · `invalid_input` · `overpayment` ·
 * `invalid_date` · `future_date`.
 */
export const recordCustomerPayment = action(trading.recordCustomerPayment);

/**
 * Void a tax invoice (manager only; a reason is required). A credit invoice with payments cannot be voided.
 * Counter sale: the goods return to stock at the cost they left at. Order invoice: its challans become
 * invoiceable again. A paid cash invoice is refunded: `paidAmount` becomes 0 and `refundedAmount` records what
 * was handed back (`payments` keeps the receipts). The ledger postings of the invoice are reversed (an invoice of
 * an earlier month that only the opening baseline covers gets negative postings dated today instead).
 * Errors: `forbidden` · `not_found` · `invalid_status` (already void) · `reason_required` · `has_payments`.
 */
export const voidInvoice = action(trading.voidInvoice);

/* -------------------------------------------------------------------------- */
/*  S42 — procurement                                                         */
/* -------------------------------------------------------------------------- */

/** Add a supplier (manager, procurement officer). Errors: `forbidden` · `invalid_input`. */
export const addSupplier = action(procurement.addSupplier);

/** Edit a supplier, including `active`. Errors: `forbidden` · `not_found` · `invalid_input`. */
export const updateSupplier = action(procurement.updateSupplier);

/**
 * Add or update one row of a supplier's price list (unit cost per BASE unit, minimum order quantity, lead time).
 * Errors: `forbidden` · `not_found` · `invalid_amount` · `invalid_input`.
 */
export const setSupplierPrice = action(procurement.setSupplierPrice);

/** Remove a SKU from a supplier's price list. Errors: `forbidden` · `not_found`. */
export const removeSupplierPrice = action(procurement.removeSupplierPrice);

/**
 * Draft a purchase order `PO-` (manager, procurement officer). Line cost defaults to the supplier's list price
 * for that unit, else the SKU's last purchase / average cost (`previewPurchase` shows the same figures).
 * Errors: `forbidden` · `not_found` · `supplier_inactive` · `invalid_date` · `invalid_lines` · `invalid_unit` ·
 * `sku_inactive`.
 */
export const createPurchaseOrder = action(procurement.createPurchaseOrder);

/**
 * Revise a DRAFT purchase order.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `supplier_inactive` · `invalid_date` · `invalid_lines` ·
 * `invalid_unit` · `sku_inactive`.
 */
export const updatePurchaseOrder = action(procurement.updatePurchaseOrder);

/** Submit a draft purchase order for approval. Errors: `forbidden` · `not_found` · `invalid_status`. */
export const submitPurchaseOrder = action(procurement.submitPurchaseOrder);

/** Approve a purchase order awaiting approval (MANAGER ONLY). Errors: `forbidden` · `not_found` · `invalid_status`. */
export const approvePurchaseOrder = action(procurement.approvePurchaseOrder);

/**
 * Reject a purchase order awaiting approval (MANAGER ONLY). The order becomes `cancelled` and keeps
 * `rejectedBy` / `rejectionReason`.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `reason_required`.
 */
export const rejectPurchaseOrder = action(procurement.rejectPurchaseOrder);

/**
 * Cancel a purchase order nothing has been received against (draft, pending approval or approved).
 * Errors: `forbidden` · `not_found` · `invalid_status` · `reason_required`.
 */
export const cancelPurchaseOrder = action(procurement.cancelPurchaseOrder);

/**
 * Close a partially received purchase order, dropping the undelivered balance (status becomes `received`).
 * Errors: `forbidden` · `not_found` · `invalid_status` · `reason_required`.
 */
export const closePurchaseOrder = action(procurement.closePurchaseOrder);

/**
 * Goods receipt (manager, storekeeper, procurement officer) against an approved / partially received order.
 * ADDS STOCK and recomputes the moving average cost
 * (`newAvg = (oldQty × oldAvg + receivedQty × cost) / (oldQty + receivedQty)`, rounded to the baisa — the GRN
 * lines keep stock and average before / after), creates the GRN `GRN-` and the supplier bill `BILL-` (net +
 * input VAT, due by the supplier's terms) and posts the input VAT (`PURCHASE_VAT`). Quantities are in the order
 * line's unit.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_lines` · `exceeds_outstanding` ·
 * `supplier_invoice_required` · `invalid_date` · `future_date`.
 */
export const receiveGoods = action(procurement.receiveGoods);

/**
 * Pay a supplier bill (manager, procurement officer). No overpayment, no future dates.
 * Errors: `forbidden` · `not_found` · `invalid_status` (already paid) · `invalid_amount` · `invalid_input` ·
 * `overpayment` · `invalid_date` · `future_date`.
 */
export const recordSupplierPayment = action(procurement.recordSupplierPayment);

/* -------------------------------------------------------------------------- */
/*  S63 — projects, BOQ, job cost                                             */
/* -------------------------------------------------------------------------- */

/**
 * Register a project (manager, QS) with its contract terms. The code `PRJ-<year>-<nnn>` is issued here and
 * becomes the ledger dimension of the project.
 * Errors: `forbidden` · `invalid_input` · `invalid_amount` · `invalid_date` · `invalid_status` (initial status
 * other than planning / active).
 */
export const createProject = action(contracting.createProject);

/**
 * Edit a project. Contract value, advance and retention terms are frozen once a certificate has been
 * certified (`invalid_status`) — later changes go through variation orders.
 * Errors: `forbidden` · `not_found` · `invalid_input` · `invalid_amount` · `invalid_date` · `invalid_status`.
 */
export const updateProject = action(contracting.updateProject);

/**
 * Move a project through its life: planning → active ⇄ on hold → completed → closed. `completed` records the
 * practical completion date (default today) and starts the DLP; `closed` needs all retention released and no
 * open certificate.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_date` · `future_date` · `retention_outstanding`.
 */
export const setProjectStatus = action(contracting.setProjectStatus);

/**
 * Add a BOQ item with its contract rate and cost budget (manager, QS). `amount = quantity × rate`.
 * Errors: `forbidden` · `not_found` · `invalid_status` (closed project) · `invalid_input` · `invalid_amount` ·
 * `duplicate_code`.
 */
export const addBoqItem = action(contracting.addBoqItem);

/**
 * Edit a BOQ item — description, unit, quantity, rate, budget.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_input` · `invalid_amount` · `duplicate_code`.
 */
export const updateBoqItem = action(contracting.updateBoqItem);

/**
 * Set the cumulative progress % of a BOQ item (manager, QS). Site logs can also update progress. Progress
 * drives the next IPC.
 * Errors: `forbidden` · `not_found` · `invalid_input` · `invalid_status`.
 */
export const setBoqProgress = action(contracting.setBoqProgress);

/**
 * Book a direct project expense that does not pass through the warehouse — ready-mix concrete, tiles bought
 * to site, permits, testing (manager, QS). Issues a voucher `PEX-`, adds a job-cost row (`ref` = voucher,
 * `externalRef` = the supplier's invoice number) and posts the matching direct-cost category (+ input VAT)
 * with the project code as dimension.
 * Errors: `forbidden` · `not_found` · `project_not_active` · `invalid_input` · `invalid_amount` · `invalid_date` ·
 * `future_date`.
 */
export const recordProjectExpense = action(contracting.recordProjectExpense);

/* -------------------------------------------------------------------------- */
/*  S63 — site material requisitions                                          */
/* -------------------------------------------------------------------------- */

/**
 * Raise an internal site material requisition `MR-` (site engineer, manager) for an ACTIVE project, optionally
 * against a BOQ item. Quantities are stored in base units; repeated SKUs are merged.
 * Errors: `forbidden` · `not_found` · `project_not_active` · `invalid_date` (needed-by in the past) ·
 * `invalid_lines` · `invalid_unit` · `sku_inactive`.
 */
export const createRequisition = action(contracting.createRequisition);

/** Approve a submitted requisition (MANAGER ONLY). Errors: `forbidden` · `not_found` · `invalid_status`. */
export const approveRequisition = action(contracting.approveRequisition);

/**
 * Reject a submitted requisition with a reason (MANAGER ONLY).
 * Errors: `forbidden` · `not_found` · `invalid_status` · `reason_required`.
 */
export const rejectRequisition = action(contracting.rejectRequisition);

/**
 * Withdraw a requisition that has not been issued (submitted or approved). A site engineer can only withdraw
 * their own. Errors: `forbidden` · `not_found` · `invalid_status`.
 */
export const cancelRequisition = action(contracting.cancelRequisition);

/**
 * Close a partially issued requisition, dropping the unissued balance (status becomes `issued`).
 * Errors: `forbidden` · `not_found` · `invalid_status`.
 */
export const closeRequisition = action(contracting.closeRequisition);

/**
 * Issue an APPROVED requisition from the warehouse (storekeeper, manager). `lines` omitted = everything
 * outstanding; otherwise quantities in base units, at most the approved balance — partial issue is allowed.
 * For each line it DEDUCTS STOCK (movement `requisition` at average cost), adds a `material` job-cost row to
 * the project (and BOQ item) for `qty × average cost`, and posts `SITE_MATERIALS` with the project code as
 * dimension. Internal transfer at cost: no revenue, no VAT. Each issue records stock before / after per line.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `project_not_active` · `invalid_lines` ·
 * `exceeds_requested` · `nothing_to_issue` · `insufficient_stock:<SKU>`.
 */
export const issueRequisition = action(contracting.issueRequisition);

/**
 * Approve a submitted requisition and issue all of it from the warehouse in one step (MANAGER: needs both the
 * approve and the issue right). All or nothing — if any line is short of stock (`insufficient_stock:<SKU>`) or
 * the project is not on site, the requisition stays submitted. Same effects as `approveRequisition` followed by
 * `issueRequisition` with nothing omitted: stock deducted at average cost, `material` job cost, `SITE_MATERIALS`.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `project_not_active` · `nothing_to_issue` ·
 * `insufficient_stock:<SKU>`.
 */
export const approveAndIssueRequisition = action(contracting.approveAndIssueRequisition);

/* -------------------------------------------------------------------------- */
/*  S63 — site operations                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Save the daily site report of an active project (site engineer, manager) — one per project per day.
 * Manpower cost `Σ count × dailyRate × hours / 8` becomes `labor` job cost (per BOQ item when the row names
 * one) and a `SITE_LABOR` posting; the BOQ progress updates are applied as of the report's date — a back-dated
 * report never overrides a progress figure that refers to a later day (`BoqItem.progressAsOf`).
 * Errors: `forbidden` · `not_found` · `project_not_active` · `invalid_input` · `invalid_date` · `future_date` ·
 * `duplicate_site_log`.
 */
export const addSiteLog = action(contracting.addSiteLog);

/**
 * Amend a site report. A changed attendance posts the DIFFERENCE in labour cost today (job cost and ledger are
 * append-only); new progress updates are applied unless a later figure has superseded them.
 * Errors: `forbidden` · `not_found` · `invalid_status` (closed project) · `invalid_input`.
 */
export const updateSiteLog = action(contracting.updateSiteLog);

/** Add a machine to the equipment register (manager). Errors: `forbidden` · `invalid_input` · `invalid_amount` · `duplicate_code`. */
export const addEquipment = action(contracting.addEquipment);

/**
 * Edit a machine, including `active` (not while it is on a site).
 * Errors: `forbidden` · `not_found` · `invalid_input` · `invalid_amount` · `duplicate_code` · `equipment_unavailable`.
 */
export const updateEquipment = action(contracting.updateEquipment);

/**
 * Send an idle machine to maintenance or bring it back (manager).
 * Errors: `forbidden` · `not_found` · `invalid_status` · `equipment_unavailable` (it is on a site).
 */
export const setEquipmentStatus = action(contracting.setEquipmentStatus);

/**
 * Ask for a machine on an active project (site engineer, manager). Creates an allocation in status
 * `requested` for the manager to approve — nothing is reserved yet. The first day may be in the future, never
 * before the project's start date.
 * Errors: `forbidden` · `not_found` · `project_not_active` · `invalid_date` · `invalid_amount` · `equipment_unavailable`.
 */
export const requestEquipment = action(contracting.requestEquipment);

/**
 * Allocate an AVAILABLE machine to an active project straight away (manager). The machine becomes `allocated`
 * and accrues `days × daily rate` (see `allocationCostToDate`) until it is released. `from` defaults to today and
 * may be back-dated — not before the project started, and not into an earlier stay of the same machine.
 * Errors: `forbidden` · `not_found` · `project_not_active` · `invalid_date` · `future_date` · `invalid_amount` ·
 * `equipment_unavailable`.
 */
export const allocateEquipment = action(contracting.allocateEquipment);

/**
 * Approve an equipment request (manager) — the allocation becomes `active` from the day requested and the
 * machine is reserved.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `project_not_active` · `equipment_unavailable`.
 */
export const approveEquipmentRequest = action(contracting.approveEquipmentRequest);

/** Reject an equipment request with a reason (manager). Errors: `forbidden` · `not_found` · `invalid_status` · `reason_required`. */
export const rejectEquipmentRequest = action(contracting.rejectEquipmentRequest);

/**
 * Release a machine from site (site engineer, manager). Cost = days on site (first and last day included) ×
 * daily rate → `equipment` job cost + `EQUIPMENT` posting; the machine becomes available. A booking approved
 * for a later day can be released before it starts: nothing is charged.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_date` · `future_date`.
 */
export const releaseEquipment = action(contracting.releaseEquipment);

/** Add a subcontractor (manager, QS). Errors: `forbidden` · `invalid_input`. */
export const addSubcontractor = action(contracting.addSubcontractor);

/** Edit a subcontractor, including `active`. Errors: `forbidden` · `not_found` · `invalid_input`. */
export const updateSubcontractor = action(contracting.updateSubcontractor);

/**
 * Issue a subcontract work order `SWO-` (manager, QS) on a planning / active project.
 * Errors: `forbidden` · `not_found` · `project_not_active` · `invalid_input` · `invalid_amount` · `invalid_date` ·
 * `future_date`.
 */
export const createSubcontractOrder = action(contracting.createSubcontractOrder);

/**
 * Update the progress % of a subcontract (manager, QS, site engineer). Status follows: > 0 → `in_progress`,
 * 100 → `completed`.
 * Errors: `forbidden` · `not_found` · `invalid_status` (closed) · `invalid_input`.
 */
export const updateSubcontractProgress = action(contracting.updateSubcontractProgress);

/**
 * Certify a subcontract payment `SPC-` (manager, QS). Cumulative certified cannot exceed the order value;
 * retention held = gross × retention %; payable = gross − retention + VAT (VAT-registered subcontractors) —
 * `previewSubcontractCertificate` shows the figures beforehand.
 * Posts the GROSS as `subcontract` job cost and `SUBCONTRACT` (+ input VAT).
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_amount` · `invalid_input` (reference) ·
 * `exceeds_order_value` · `invalid_date` · `future_date`.
 */
export const certifySubcontractPayment = action(contracting.certifySubcontractPayment);

/**
 * Pay a subcontract certificate (manager, QS). No overpayment.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_amount` · `invalid_input` · `overpayment` ·
 * `invalid_date` · `future_date`.
 */
export const recordSubcontractPayment = action(contracting.recordSubcontractPayment);

/**
 * Close a COMPLETED subcontract once every certificate is paid; the retention held is released to the
 * subcontractor (`retentionReleased`).
 * Errors: `forbidden` · `not_found` · `invalid_status` · `unpaid_certificates` · `invalid_date` · `future_date`.
 */
export const closeSubcontractOrder = action(contracting.closeSubcontractOrder);

/* -------------------------------------------------------------------------- */
/*  Progress billing                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Propose a variation order `VO-` (manager, QS) on an active / on-hold project — positive for additions,
 * negative for omissions (an omission cannot take the revised contract value below zero).
 * Errors: `forbidden` · `not_found` · `project_not_active` · `invalid_input` · `invalid_amount` ·
 * `variation_exceeds_contract` · `invalid_date` · `future_date`.
 */
export const proposeVariation = action(billing.proposeVariation);

/**
 * Approve a proposed variation (MANAGER ONLY). It now counts in the revised contract value and is billed by
 * its completion %. Errors: `forbidden` · `not_found` · `invalid_status` · `variation_exceeds_contract`.
 */
export const approveVariation = action(billing.approveVariation);

/** Reject a proposed variation with a reason (MANAGER ONLY). Errors: `forbidden` · `not_found` · `invalid_status` · `reason_required`. */
export const rejectVariation = action(billing.rejectVariation);

/**
 * Set the completion % of an APPROVED variation (manager, QS) — the share billed by the next IPC.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_input`.
 */
export const setVariationProgress = action(billing.setVariationProgress);

/**
 * Record an advance payment received from the client (manager, QS). The total cannot exceed
 * `contractValue × advancePct`. The advance is recovered from later certificates.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `advance_exceeds_contract` · `invalid_amount` ·
 * `invalid_input` · `invalid_date` · `future_date`.
 */
export const recordAdvanceReceived = action(billing.recordAdvanceReceived);

/**
 * Draft the next interim payment certificate of a project (manager, QS) from its CURRENT BOQ progress and
 * approved-variation completion — see `computeIpc` for the arithmetic (gross cumulative, less previous
 * certificates, advance recovery, retention with cap, net certified, VAT, total receivable). One open
 * certificate per project; the period end cannot be earlier than the previous certificate's.
 * Errors: `forbidden` · `not_found` · `project_not_billable` (planning / closed) · `invalid_date` · `future_date` ·
 * `ipc_in_progress` · `nothing_to_certify` (no new work done).
 */
export const draftIpc = action(billing.draftIpc);

/**
 * Recompute a draft or submitted certificate from the progress and VAT rate as they are now (optionally with a
 * new period end).
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_date` · `future_date` · `nothing_to_certify`.
 */
export const recalculateIpc = action(billing.recalculateIpc);

/** Submit a draft certificate to the client's engineer. Errors: `forbidden` · `not_found` · `invalid_status`. */
export const submitIpc = action(billing.submitIpc);

/**
 * Take a SUBMITTED certificate back to draft — submitted by mistake, or returned by the client's engineer for
 * changes. It can then be recalculated, re-submitted or discarded. Errors: `forbidden` · `not_found` · `invalid_status`.
 */
export const withdrawIpc = action(billing.withdrawIpc);

/** Delete a certificate that is still a draft. Errors: `forbidden` · `not_found` · `invalid_status`. */
export const discardIpcDraft = action(billing.discardIpcDraft);

/**
 * Certify a SUBMITTED certificate (manager, QS): freezes its progress snapshot and amounts, sets the due date
 * from the project's payment terms and posts `CONTRACT_REVENUE` = this certificate's gross + output VAT with
 * the project code as dimension.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_date` · `future_date`.
 */
export const certifyIpc = action(billing.certifyIpc);

/**
 * Record a client payment against a certified certificate (manager, QS). No overpayment.
 * Errors: `forbidden` · `not_found` · `invalid_status` · `invalid_amount` · `invalid_input` · `overpayment` ·
 * `invalid_date` · `future_date`.
 */
export const recordIpcPayment = action(billing.recordIpcPayment);

/**
 * Release retention back from the client (manager, QS): `practical_completion` releases HALF of the retention
 * held once the project has reached practical completion; `dlp_end` releases the remainder once the defects
 * liability period has ended. Each kind once.
 * Errors: `forbidden` · `not_found` · `invalid_input` · `invalid_date` · `future_date` ·
 * `practical_completion_not_reached` · `dlp_not_ended` · `already_released` · `nothing_to_release`.
 */
export const releaseRetention = action(billing.releaseRetention);
