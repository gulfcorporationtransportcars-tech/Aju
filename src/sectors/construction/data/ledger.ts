/**
 * Group-ledger categories of the Building Materials & Construction division.
 *
 * Posting rules (all amounts net of VAT, integer baisa):
 *  - MATERIAL_SALES     revenue + output VAT when a tax invoice (order or counter) is issued — ref = invoice number.
 *  - MATERIAL_COGS      delivered quantity × moving-average cost at delivery, posted with the invoice — ref = invoice number.
 *  - CONTRACT_REVENUE   `thisGross` + output VAT when an IPC is certified — ref = IPC number, dimension = project code.
 *  - SITE_MATERIALS     warehouse issue to a project at average cost, no VAT — ref = requisition number, dimension = project code.
 *                       Also direct-to-site material purchases recorded with `recordProjectExpense` (ref = `PEX-` voucher).
 *  - SITE_LABOR         daily site-log manpower cost — ref = site-log number, dimension = project code.
 *  - EQUIPMENT          days × daily rate when an allocation is released — dimension = project code.
 *  - SUBCONTRACT        gross certified (+ input VAT) on a subcontract certificate — ref = certificate number.
 *  - SITE_EXPENSES      other direct project expenses (permits, testing, site utilities).
 *  - STOCK_ADJUSTMENT   value of stock written off (positive) or found (negative) — ref = adjustment number.
 *  - PURCHASE_VAT       zero-amount, VAT-only posting of the input VAT on a goods receipt. Inventory purchases are
 *                       not P&L: their cost reaches the P&L as MATERIAL_COGS / SITE_MATERIALS when consumed.
 *  - SALARIES, RENT_UTILITIES, ADMIN   division overheads (monthly accruals).
 */
import { defineLedgerCategories } from '@/core/ledger';

export const SECTOR = 'construction' as const;

export const LEDGER = defineLedgerCategories(SECTOR, {
  MATERIAL_SALES: { kind: 'revenue', en: 'Building materials sales', ar: 'مبيعات مواد البناء' },
  CONTRACT_REVENUE: { kind: 'revenue', en: 'Contract revenue (certified work)', ar: 'إيرادات عقود المقاولات (الأعمال المعتمدة)' },

  MATERIAL_COGS: { kind: 'direct_cost', en: 'Cost of materials sold', ar: 'تكلفة المواد المباعة' },
  SITE_MATERIALS: { kind: 'direct_cost', en: 'Site materials', ar: 'مواد المواقع' },
  SITE_LABOR: { kind: 'direct_cost', en: 'Site labour', ar: 'عمالة المواقع' },
  EQUIPMENT: { kind: 'direct_cost', en: 'Equipment & machinery', ar: 'المعدات والآليات' },
  SUBCONTRACT: { kind: 'direct_cost', en: 'Subcontractors', ar: 'مقاولو الباطن' },
  SITE_EXPENSES: { kind: 'direct_cost', en: 'Other site expenses', ar: 'مصروفات مواقع أخرى' },
  STOCK_ADJUSTMENT: { kind: 'direct_cost', en: 'Stock adjustments & write-offs', ar: 'تسويات وشطب المخزون' },
  PURCHASE_VAT: { kind: 'direct_cost', en: 'Input VAT on stock purchases', ar: 'ضريبة المدخلات على مشتريات المخزون' },

  SALARIES: { kind: 'overhead', en: 'Salaries & wages', ar: 'الرواتب والأجور' },
  RENT_UTILITIES: { kind: 'overhead', en: 'Rent & utilities', ar: 'الإيجار والمرافق' },
  ADMIN: { kind: 'overhead', en: 'Administration', ar: 'المصروفات الإدارية' },
});

export type LedgerCode = keyof typeof LEDGER;
