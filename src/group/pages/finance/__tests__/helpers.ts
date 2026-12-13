import { defineLedgerCategories, type LedgerEntry } from '@/core/ledger';

/** A small chart of accounts shaped like the real one: shared codes, VAT-only stock purchases. */
export function registerTestCategories(): void {
  defineLedgerCategories('logistics', {
    FREIGHT: { kind: 'revenue', en: 'Freight revenue', ar: 'إيرادات الشحن' },
    FUEL: { kind: 'direct_cost', en: 'Fuel', ar: 'الوقود' },
    SALARIES: { kind: 'overhead', en: 'Salaries and wages', ar: 'الرواتب والأجور' },
  });
  defineLedgerCategories('construction', {
    MATERIAL_SALES: { kind: 'revenue', en: 'Building materials sales', ar: 'مبيعات مواد البناء' },
    MATERIAL_COGS: { kind: 'direct_cost', en: 'Cost of materials sold', ar: 'تكلفة المواد المباعة' },
    PURCHASE_VAT: { kind: 'direct_cost', en: 'Input VAT on stock purchases', ar: 'ضريبة المدخلات على مشتريات المخزون' },
    SALARIES: { kind: 'overhead', en: 'Salaries & wages', ar: 'الرواتب والأجور' },
  });
  defineLedgerCategories('restaurant', {
    FOOD_SALES: { kind: 'revenue', en: 'Food sales', ar: 'مبيعات الأطعمة' },
    FOOD_COST: { kind: 'direct_cost', en: 'Food cost (COGS)', ar: 'تكلفة المواد المباعة' },
    RENT: { kind: 'overhead', en: 'Rent', ar: 'الإيجار' },
  });
}

let seq = 0;

/** A ledger entry with sensible defaults; `seq` and `id` are unique per call. */
export function entry(partial: Partial<LedgerEntry> & Pick<LedgerEntry, 'sector' | 'category' | 'kind'>): LedgerEntry {
  seq += 1;
  return {
    id: `led_test_${seq}`,
    seq,
    date: '2026-03-10',
    amount: 0,
    vat: 0,
    source: 'live',
    postedAt: '2026-03-10T08:00:00.000Z',
    ...partial,
  };
}

/** One quarter of trading across the three sectors, with a reversal pair and a VAT-only stock purchase. */
export function sampleLedger(): LedgerEntry[] {
  const invoice = entry({ sector: 'logistics', category: 'FREIGHT', kind: 'revenue', amount: 1_000_000, vat: 50_000, date: '2026-01-15', ref: 'FINV-2026-00001', refType: 'freight_invoice', dimension: 'CL-001' });
  const voided = entry({ sector: 'logistics', category: 'FREIGHT', kind: 'revenue', amount: 200_000, vat: 10_000, date: '2026-02-03', ref: 'FINV-2026-00002', refType: 'freight_invoice' });
  return [
    invoice,
    entry({ sector: 'logistics', category: 'FUEL', kind: 'direct_cost', amount: 300_000, vat: 15_000, date: '2026-01-20', ref: 'FL-2026-00001', refType: 'fuel_log', dimension: '4521 BR', memo_en: 'Diesel 200 L', memo_ar: 'ديزل 200 لتر' }),
    entry({ sector: 'logistics', category: 'SALARIES', kind: 'overhead', amount: 250_000, date: '2026-01-31', refType: 'monthly_summary', source: 'baseline' }),
    voided,
    entry({ sector: 'logistics', category: 'FREIGHT', kind: 'revenue', amount: -200_000, vat: -10_000, date: '2026-02-05', ref: 'FINV-2026-00002', refType: 'freight_invoice', reversalOf: voided.id }),
    entry({ sector: 'construction', category: 'MATERIAL_SALES', kind: 'revenue', amount: 2_400_000, vat: 120_000, date: '2026-02-10', ref: 'SINV-2026-00007', refType: 'sales_invoice' }),
    entry({ sector: 'construction', category: 'MATERIAL_COGS', kind: 'direct_cost', amount: 1_500_000, date: '2026-02-10', ref: 'SINV-2026-00007', refType: 'cogs' }),
    entry({ sector: 'construction', category: 'PURCHASE_VAT', kind: 'direct_cost', amount: 0, vat: 40_000, date: '2026-02-12', ref: 'GRN-2026-00003', refType: 'grn' }),
    entry({ sector: 'construction', category: 'SALARIES', kind: 'overhead', amount: 400_000, date: '2026-02-28', source: 'seed', dimension: 'PRJ-2026-004' }),
    entry({ sector: 'restaurant', category: 'FOOD_SALES', kind: 'revenue', amount: 600_000, vat: 30_000, date: '2026-03-05', ref: 'RC-2026-00044', refType: 'pos_receipt', dimension: 'BR1-MAWALEH' }),
    entry({ sector: 'restaurant', category: 'FOOD_SALES', kind: 'revenue', amount: 90_000, vat: 0, date: '2026-03-06', ref: 'RC-2026-00045', refType: 'pos_receipt', dimension: 'BR1-MAWALEH' }),
    entry({ sector: 'restaurant', category: 'FOOD_COST', kind: 'direct_cost', amount: 210_000, date: '2026-03-05', ref: 'RC-2026-00044', refType: 'pos_receipt' }),
    entry({ sector: 'restaurant', category: 'RENT', kind: 'overhead', amount: 150_000, date: '2026-03-31' }),
    // previous fiscal year, for comparisons
    entry({ sector: 'logistics', category: 'FREIGHT', kind: 'revenue', amount: 800_000, vat: 40_000, date: '2025-01-31', source: 'baseline' }),
    entry({ sector: 'logistics', category: 'FUEL', kind: 'direct_cost', amount: 260_000, vat: 13_000, date: '2025-01-31', source: 'baseline' }),
  ];
}
