/**
 * Who may do what in the Building Materials & Construction division.
 *
 * The store actions enforce these lists (the super-admin passes every check);
 * screens use the same lists with `useHasRole(CAN.sell)` to hide or disable
 * the matching controls.
 */
import type { Role } from '@/core/auth/roles';

const MGR = 'construction_manager' satisfies Role;
const SALES = 'sales_officer' satisfies Role;
const PROC = 'procurement_officer' satisfies Role;
const STORE = 'storekeeper' satisfies Role;
const SITE = 'site_engineer' satisfies Role;
const QS = 'quantity_surveyor' satisfies Role;

export const CAN = {
  /** Add / edit SKUs (names, units, barcodes, prices, minimum stock). */
  manageCatalog: [MGR, STORE],
  /** Stock adjustments (count corrections, damage, loss). */
  adjustStock: [MGR, STORE],
  /** Add / edit customers. Credit limits and terms additionally require the manager. */
  manageCustomers: [MGR, SALES],
  /** Quotations, sales orders, tax invoices, counter sales and customer payments. */
  sell: [MGR, SALES],
  /** Delivery challans (dispatch from the warehouse). */
  dispatch: [MGR, SALES, STORE],
  /** Void a tax invoice; approve an order over the credit limit. */
  manageSales: [MGR],
  /** Suppliers, price lists, purchase orders (create / submit / cancel). */
  purchase: [MGR, PROC],
  /** Approve or reject purchase orders. */
  approvePurchase: [MGR],
  /** Receive goods against a purchase order (GRN). */
  receiveGoods: [MGR, STORE, PROC],
  /** Pay supplier bills. */
  paySuppliers: [MGR, PROC],
  /** Create / edit projects, record project expenses. */
  manageProjects: [MGR, QS],
  /** BOQ items and progress. */
  manageBoq: [MGR, QS],
  /** Raise or cancel site material requisitions. */
  requisition: [MGR, SITE],
  /** Approve or reject requisitions. */
  approveRequisition: [MGR],
  /** Issue requisitioned materials from the warehouse. */
  issueRequisition: [MGR, STORE],
  /** Daily site logs. */
  siteLog: [MGR, SITE],
  /** Request equipment for a site; release it when done. */
  requestEquipment: [MGR, SITE],
  /** Equipment register, direct allocation, approving requests. */
  manageEquipment: [MGR],
  /** Subcontractors, work orders, payment certificates and their payments. */
  manageSubcontracts: [MGR, QS],
  /** Update subcontract progress. */
  subcontractProgress: [MGR, QS, SITE],
  /** Propose variations, set their completion %. */
  proposeVariation: [MGR, QS],
  /** Approve or reject variations. */
  approveVariation: [MGR],
  /** IPCs (draft, submit, certify, payments), client advance, retention release. */
  billing: [MGR, QS],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof CAN;
