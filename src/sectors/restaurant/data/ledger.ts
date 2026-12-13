/**
 * Group-ledger categories of the Restaurants & Cafés sector (S28).
 *
 * What posts where:
 *  - a paid receipt       → `FOOD_SALES` / `BEVERAGE_SALES` (dine-in, takeaway, drive-up) or `DELIVERY_SALES`
 *                           (delivery orders) with the output VAT, `FOOD_COST` for the recipe cost of what was sold and
 *                           `DELIVERY_COMMISSION` for the channel's commission — all with `ref` = receipt number;
 *  - a refund             → `reverseLedgerByRef(receiptNo)`; food that was made and not returned to stock is then
 *                           written off to `WASTAGE` (`ref` = order number);
 *  - wastage / spoilage   → `WASTAGE` (`ref` = wastage number);
 *  - a restock invoice    → `STOCK_PURCHASES` with a zero amount and the recoverable input VAT — purchases reach
 *                           the P&L as `FOOD_COST` / `WASTAGE` when the stock is consumed;
 *  - a stock count        → `STOCK_VARIANCE` (a loss is a cost, a gain a negative cost);
 *  - overheads            → `SALARIES`, `RENT`, `UTILITIES`, `LICENSES_OTHER` (`recordExpense`, licence renewal fees).
 */
import { defineLedgerCategories } from '@/core/ledger';
import type { SectorId } from '@/core/types';

export const SECTOR: SectorId = 'restaurant';

export const LEDGER = defineLedgerCategories('restaurant', {
  FOOD_SALES: { kind: 'revenue', en: 'Food sales', ar: 'مبيعات الأطعمة' },
  BEVERAGE_SALES: { kind: 'revenue', en: 'Beverage sales', ar: 'مبيعات المشروبات' },
  DELIVERY_SALES: { kind: 'revenue', en: 'Delivery sales', ar: 'مبيعات التوصيل' },

  FOOD_COST: { kind: 'direct_cost', en: 'Food cost (COGS)', ar: 'تكلفة الأطعمة والمشروبات المباعة' },
  WASTAGE: { kind: 'direct_cost', en: 'Wastage & spoilage', ar: 'الهدر والتالف' },
  DELIVERY_COMMISSION: { kind: 'direct_cost', en: 'Delivery app commission', ar: 'عمولات تطبيقات التوصيل' },
  STOCK_VARIANCE: { kind: 'direct_cost', en: 'Stock count variance', ar: 'فروقات جرد المخزون' },
  STOCK_PURCHASES: { kind: 'direct_cost', en: 'Stock purchases (input VAT)', ar: 'مشتريات المخزون (ضريبة المدخلات)' },

  SALARIES: { kind: 'overhead', en: 'Salaries & wages', ar: 'الرواتب والأجور' },
  RENT: { kind: 'overhead', en: 'Rent', ar: 'الإيجار' },
  UTILITIES: { kind: 'overhead', en: 'Utilities', ar: 'الكهرباء والمياه والخدمات' },
  LICENSES_OTHER: { kind: 'overhead', en: 'Licences & other', ar: 'التراخيص ومصروفات أخرى' },
});

export type RestaurantLedgerCategory = keyof typeof LEDGER;

/** `refType` values used by the restaurant's postings. */
export const REF_TYPES = {
  receipt: 'pos_receipt',
  refund: 'pos_refund',
  wastage: 'wastage',
  restock: 'restock_invoice',
  stockCount: 'stock_count',
  expense: 'expense',
  compliance: 'compliance_renewal',
  dailySummary: 'daily_sales_summary',
  accrual: 'overhead_accrual',
} as const;

/** Document-number prefixes issued by this sector (`nextDocNumber` sequences). */
export const DOC_PREFIXES = ['ORD', 'RC', 'SHF', 'RST', 'WST', 'EXP'] as const;
export type DocPrefix = (typeof DOC_PREFIXES)[number];
