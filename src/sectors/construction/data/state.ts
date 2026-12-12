/** The empty construction data set — what a brand-new company file contains before any document exists. */
import type { ConstructionData, Customer } from './types';

/** Id of the built-in walk-in counter customer. */
export const WALK_IN_CUSTOMER_ID = 'cust_walkin';

/** The built-in cash customer used for counter sales to people who are not on file. */
export const WALK_IN_CUSTOMER: Customer = {
  id: WALK_IN_CUSTOMER_ID,
  name_ar: 'عميل نقدي',
  name_en: 'Walk-in customer',
  address_ar: 'صور',
  address_en: 'Sur',
  type: 'cash',
  priceTier: 'retail',
  phone: '',
  creditLimit: 0,
  paymentTermsDays: 0,
  active: true,
  walkIn: true,
  // Built in, not created by anyone: the Unix epoch marks it as such.
  createdAt: new Date(0).toISOString(),
};

/** A data set with no documents: only the walk-in customer exists. Used by tests and as the base of the seed. */
export function emptyConstructionData(): ConstructionData {
  return {
    skus: [],
    stockMovements: [],
    customers: [WALK_IN_CUSTOMER],
    quotations: [],
    salesOrders: [],
    challans: [],
    invoices: [],
    suppliers: [],
    supplierPrices: [],
    purchaseOrders: [],
    grns: [],
    supplierBills: [],
    projects: [],
    boqItems: [],
    projectCosts: [],
    requisitions: [],
    siteLogs: [],
    equipment: [],
    equipmentAllocations: [],
    subcontractors: [],
    subcontractOrders: [],
    subcontractPayments: [],
    variations: [],
    ipcs: [],
    retentionReleases: [],
  };
}
