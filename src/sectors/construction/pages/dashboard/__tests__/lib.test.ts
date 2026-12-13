/**
 * The dashboard & catalog helpers: the stock-adjustment preview must agree with `adjustStock` to the unit and
 * to the baisa, the SKU form check must refuse what `addSku` / `updateSku` refuse, and the unit calculator must
 * price a quantity exactly as a sales document would.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { omr } from '@/core/money';
import {
  addSku,
  adjustStock,
  counterSale,
  getConstruction,
  previewSale,
  stockValuation,
  updateSku,
} from '@/sectors/construction/data';
import { as, errorOf, fixture, ok, resetAll, sku as freshSku, type Fixture } from '@/sectors/construction/data/__tests__/helpers';
import {
  audienceOf,
  categoryParts,
  checkSkuForm,
  convertUnits,
  emptySkuForm,
  handoverLook,
  inlineMoney,
  lpoBacklog,
  mainAltUnit,
  movementLink,
  newUnitRow,
  pnlBreakdown,
  previewAdjustment,
  purchaseOrderQuery,
  recentSkuSales,
  skuFormOf,
  skuInputOf,
  skuPatchOf,
  skuSearchText,
  type AdjustmentDraft,
  type SkuFormState,
} from '../lib';
import { m } from '../messages';

const VAT = { vatEnabled: true, ratePct: 5 };
let f: Fixture;

beforeEach(() => {
  resetAll();
  f = fixture();
});

const draft = (change: Partial<AdjustmentDraft>): AdjustmentDraft => ({ reason: 'count_correction', qty: null, unit: 'bag', direction: 'remove', note: '', ...change });

describe('previewAdjustment', () => {
  it('turns a counted quantity into the signed difference the store posts', () => {
    const preview = previewAdjustment(f.cement, draft({ qty: 985 }));
    expect(preview).toMatchObject({ delta: -15, after: 985, value: -omr(19.05), ready: true });

    const movement = ok(adjustStock(f.cement.id, preview.delta!, 'count_correction'));
    expect(movement.qty).toBe(preview.delta);
    expect(movement.value).toBe(preview.value);
    expect(movement.balanceAfter).toBe(preview.after);
    expect(freshSku(f.cement.id).stockQty).toBe(985);
  });

  it('counts in an alternative unit and finds stock that was not on the books', () => {
    // 51 tons counted = 1,020 bags against 1,000 on hand.
    const preview = previewAdjustment(f.cement, draft({ qty: 51, unit: 'ton' }));
    expect(preview).toMatchObject({ delta: 20, after: 1020, value: omr(25.4), ready: true });
    expect(ok(adjustStock(f.cement.id, preview.delta!, 'count_correction')).value).toBe(preview.value);
  });

  it('says there is nothing to adjust when the count equals the stock on hand — as the store does', () => {
    const preview = previewAdjustment(f.cement, draft({ qty: 1000 }));
    expect(preview.ready).toBe(false);
    expect(preview.qtyIssue).toBe(m.errNoDifference);
    expect(errorOf(adjustStock(f.cement.id, 0, 'count_correction'))).toBe('invalid_input');
  });

  it('writes off damage as a removal and refuses more than is on hand with the store’s own code', () => {
    expect(previewAdjustment(f.sand, draft({ reason: 'damaged', qty: 2.5, unit: 'm3' }))).toMatchObject({ delta: -2.5, after: 97.5, value: -omr(8), ready: true });

    const tooMuch = previewAdjustment(f.sand, draft({ reason: 'lost', qty: 6, unit: 'trip' }));
    expect(tooMuch).toMatchObject({ delta: -120, after: -20, ready: false });
    expect(tooMuch.qtyIssue?.en).toContain('AGG-SND-W');
    expect(errorOf(adjustStock(f.sand.id, tooMuch.delta!, 'lost'))).toBe('insufficient_stock:AGG-SND-W');
  });

  it('adds what was found and asks for a note with "other", in either direction', () => {
    expect(previewAdjustment(f.rebar, draft({ reason: 'found', qty: 1, unit: 'ton' }))).toMatchObject({ delta: 93.75, after: 593.75, ready: true });

    const noNote = previewAdjustment(f.rebar, draft({ reason: 'other', qty: 4, unit: 'bar', direction: 'add' }));
    expect(noNote).toMatchObject({ delta: 4, ready: false });
    expect(noNote.noteIssue).toBe(m.errNoteRequired);
    expect(errorOf(adjustStock(f.rebar.id, 4, 'other'))).toBe('reason_required');

    const removal = previewAdjustment(f.rebar, draft({ reason: 'other', qty: 4, unit: 'bar', direction: 'remove', note: 'Sample bars sent to the lab' }));
    expect(removal).toMatchObject({ delta: -4, after: 496, value: -omr(9.2), ready: true });
  });

  it('is not ready without a quantity, with zero to write off, or in a unit the SKU does not have', () => {
    expect(previewAdjustment(f.cement, draft({ reason: 'damaged' }))).toMatchObject({ delta: null, ready: false });
    expect(previewAdjustment(f.cement, draft({ reason: 'damaged', qty: 0 })).qtyIssue).toBe(m.errQtyAboveZero);
    expect(previewAdjustment(f.cement, draft({ qty: 3, unit: 'trip' }))).toMatchObject({ delta: null, ready: false });
    // A count of zero is a real count: everything on the books is missing.
    expect(previewAdjustment(f.cement, draft({ qty: 0 }))).toMatchObject({ delta: -1000, after: 0, ready: true });
  });
});

describe('checkSkuForm', () => {
  const skus = () => getConstruction().skus;
  const filled = (change: Partial<SkuFormState> = {}): SkuFormState => ({
    ...emptySkuForm('hardware'),
    name: { ar: 'مسامير فولاذ 3 بوصة', en: 'Steel nails 3"' },
    code: 'hdw-nl-3',
    baseUnit: 'kg',
    retailPrice: omr(0.9),
    wholesalePrice: omr(0.8),
    minStock: 50,
    reorderQty: 200,
    ...change,
  });

  it('accepts a complete form, and the store accepts what it builds', () => {
    const form = filled({ units: [{ ...newUnitRow(), unit: 'carton', factor: 25, barcode: '6071200099991' }], openingQty: 120, cost: omr(0.62), bin: ' H-07 ' });
    expect(checkSkuForm(form, skus())).toMatchObject({ valid: true, fields: {}, rows: {} });

    const created = ok(addSku(skuInputOf(form)));
    expect(created).toMatchObject({ code: 'HDW-NL-3', baseUnit: 'kg', stockQty: 120, avgCost: omr(0.62), bin: 'H-07', vatable: true });
    expect(created.units).toEqual([{ unit: 'carton', factor: 25, barcode: '6071200099991' }]);
    expect(created.barcode).toMatch(/^\d{13}$/);
  });

  it('names what is missing', () => {
    const check = checkSkuForm({ ...emptySkuForm(), minStock: null }, skus());
    expect(check.valid).toBe(false);
    expect(check.fields).toMatchObject({ name: m.errBothLanguages, code: m.errCodeRequired, retailPrice: m.errPrice, wholesalePrice: m.errPrice, minStock: m.errQty });
    // A new SKU may leave the barcode empty (one is generated); an existing one may not.
    expect(check.fields.barcode).toBeUndefined();
    expect(checkSkuForm({ ...skuFormOf(f.cement), barcode: ' ' }, skus(), f.cement).fields.barcode).toBe(m.errBarcodeRequired);
  });

  it('catches a code or barcode that another SKU or pack already uses, as the store would', () => {
    const duplicateCode = filled({ code: 'cem-opc-50' });
    expect(checkSkuForm(duplicateCode, skus()).fields.code?.en).toMatch(/already in use/);
    expect(errorOf(addSku(skuInputOf(duplicateCode)))).toBe('duplicate_code');

    // The pallet barcode of the cement.
    const duplicateBarcode = filled({ barcode: '6071200050017' });
    expect(checkSkuForm(duplicateBarcode, skus()).fields.barcode?.en).toMatch(/already belongs/);
    expect(errorOf(addSku(skuInputOf(duplicateBarcode)))).toBe('duplicate_barcode');

    const packClash = filled({ barcode: '6290000000017', units: [{ ...newUnitRow(), unit: 'box', factor: 5, barcode: '6290000000017' }] });
    expect(checkSkuForm(packClash, skus()).valid).toBe(false);
    expect(errorOf(addSku(skuInputOf(packClash)))).toBe('duplicate_barcode');

    // Editing a SKU does not clash with itself.
    expect(checkSkuForm(skuFormOf(f.cement), skus(), f.cement).valid).toBe(true);
  });

  it('checks every row of the multi-unit table', () => {
    const first = { ...newUnitRow(), unit: 'carton' as const, factor: 25 };
    const repeated = { ...newUnitRow(), unit: 'carton' as const, factor: 30 };
    const blank = newUnitRow();
    const base = { ...newUnitRow(), unit: 'kg' as const, factor: 0 };
    const check = checkSkuForm(filled({ units: [first, repeated, blank, base] }), skus());
    expect(check.valid).toBe(false);
    expect(check.rows[first.key]).toBeUndefined();
    expect(check.rows[repeated.key]).toEqual({ unit: m.errUnitDuplicate });
    expect(check.rows[blank.key]).toEqual({ unit: m.errUnitRequired, factor: m.errFactor });
    expect(check.rows[base.key]).toEqual({ unit: m.errUnitDuplicate, factor: m.errFactor });
    expect(errorOf(addSku(skuInputOf(filled({ units: [first, repeated] }))))).toBe('invalid_unit');
  });

  it('wants a cost for an opening stock and warns about odd prices and barcodes without blocking', () => {
    expect(checkSkuForm(filled({ openingQty: 40 }), skus()).fields.cost).toBe(m.errCostForOpening);
    expect(checkSkuForm(filled({ cost: omr(0.6) }), skus()).valid).toBe(true);

    const odd = checkSkuForm(filled({ wholesalePrice: omr(1.2), barcode: '6071200099995' }), skus());
    expect(odd.valid).toBe(true);
    expect(odd.warnings).toEqual([m.eanCheck, m.wholesaleAboveRetail]);
  });

  it('builds the patch of an edit: prices, units and the active flag — never the base unit, cost or stock', () => {
    const form: SkuFormState = { ...skuFormOf(f.cement), retailPrice: omr(1.5), minStock: 500, active: false, units: skuFormOf(f.cement).units.slice(0, 1) };
    const patch = skuPatchOf(form);
    expect(patch).not.toHaveProperty('baseUnit');
    expect(patch).not.toHaveProperty('avgCost');
    const updated = ok(updateSku(f.cement.id, patch));
    expect(updated).toMatchObject({ retailPrice: omr(1.5), minStock: 500, active: false, stockQty: 1000, avgCost: omr(1.27) });
    expect(updated.units).toEqual([{ unit: 'ton', factor: 20 }]);
  });
});

describe('convertUnits', () => {
  it('expresses a quantity in every unit with the price of each unit and tier', () => {
    const conversion = convertUnits(f.rebar, 2, 'ton', VAT)!;
    expect(conversion.baseQty).toBe(187.5);
    expect(conversion.rows).toEqual([
      { unit: 'bar', factor: 1, qty: 187.5, retailPrice: omr(2.6), wholesalePrice: omr(2.48), barcode: f.rebar.barcode },
      { unit: 'ton', factor: 93.75, qty: 2, retailPrice: omr(243.75), wholesalePrice: omr(232.5) },
    ]);
    expect(conversion.value.retail).toMatchObject({ subtotal: omr(487.5), vat: omr(24.375), total: omr(511.875) });
    expect(conversion.value.wholesale).toMatchObject({ subtotal: omr(465), vat: omr(23.25), total: omr(488.25) });
    expect(conversion).toMatchObject({ inStock: true, shortBy: 0 });
  });

  it('prices exactly what a sales document would charge', () => {
    const conversion = convertUnits(f.cement, 3, 'pallet', VAT)!;
    const sale = previewSale(getConstruction(), { lines: [{ skuId: f.cement.id, unit: 'pallet', qty: 3 }] }, VAT);
    expect(conversion.value.retail).toEqual(sale.totals);
  });

  it('leaves VAT off a zero-rated SKU and when VAT is disabled, and says when the stock does not cover it', () => {
    expect(convertUnits(f.exempt, 4, 'pcs', VAT)!.value.retail).toMatchObject({ subtotal: omr(40), vat: 0, total: omr(40) });
    expect(convertUnits(f.cement, 10, 'bag', { vatEnabled: false, ratePct: 0 })!.value.retail).toMatchObject({ vat: 0, total: omr(14.5) });
    expect(convertUnits(f.sand, 6, 'trip', VAT)).toMatchObject({ baseQty: 120, inStock: false, shortBy: 20 });
  });

  it('has nothing to show for an empty, zero or foreign-unit quantity', () => {
    expect(convertUnits(f.cement, null, 'bag', VAT)).toBeNull();
    expect(convertUnits(f.cement, 0, 'bag', VAT)).toBeNull();
    expect(convertUnits(f.cement, 2, 'trip', VAT)).toBeNull();
  });
});

describe('lists and links', () => {
  it('finds a SKU by either name, its code, its barcode, a pack barcode and its bin', () => {
    const text = skuSearchText(f.cement);
    for (const needle of ['CEM-OPC-50', f.cement.barcode, '6071200050017', 'OPC cement', 'أسمنت', 'A-01']) expect(text).toContain(needle);
    expect(mainAltUnit(f.cement)).toMatchObject({ unit: 'ton', factor: 20 });
    expect(mainAltUnit(f.exempt)).toBeUndefined();
  });

  it('opens the source document of a stock movement only where it has a page, with the roles that page lets in', () => {
    expect(movementLink({ refType: 'grn', refId: 'grn_1' })).toMatchObject({ to: 'grn?grn=grn_1' });
    expect(movementLink({ refType: 'challan', refId: 'dc_1' })).toMatchObject({ to: 'sales/challans/dc_1' });
    expect(movementLink({ refType: 'counter_sale', refId: 'inv_1' })).toEqual({ to: 'sales/invoices/inv_1', roles: ['construction_manager', 'sales_officer'] });
    expect(movementLink({ refType: 'void', refId: 'inv_1' })?.to).toBe('sales/invoices/inv_1');
    expect(movementLink({ refType: 'requisition', refId: 'mr_1' })).toEqual({
      to: 'requisitions?mr=mr_1',
      roles: ['construction_manager', 'site_engineer', 'storekeeper', 'quantity_surveyor'],
    });
    expect(movementLink({ refType: 'adjustment', refId: 'x' })).toBeNull();
    expect(movementLink({ refType: 'opening' })).toBeNull();
  });

  it('builds the query the purchase-order form reads', () => {
    expect(purchaseOrderQuery('sku_1', 3200, 'sup_2')).toBe('new=1&supplier=sup_2&items=sku_1%3A3200');
    expect(new URLSearchParams(purchaseOrderQuery('sku_1', 0)).get('items')).toBe('sku_1');
  });

  it('lists the latest sales of a SKU, newest first, without void invoices', () => {
    as('sales');
    const first = ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }], payment: { method: 'cash' } }));
    const second = ok(counterSale({ customerId: f.cashCustomer.id, lines: [{ skuId: f.cement.id, unit: 'ton', qty: 1 }, { skuId: f.sand.id, unit: 'm3', qty: 2 }], payment: { method: 'card' } }));
    const rows = recentSkuSales(getConstruction(), f.cement.id);
    expect(rows.map((row) => [row.invoice.number, row.baseQty, row.amount])).toEqual([
      [second.number, 20, omr(29)],
      [first.number, 10, omr(14.5)],
    ]);
    expect(rows.find((row) => row.invoice.id === second.id)?.customer?.id).toBe(f.cashCustomer.id);
    expect(recentSkuSales(getConstruction(), f.rebar.id)).toEqual([]);
  });

  it('folds the smallest categories only when the share bar runs out of colours', () => {
    expect(categoryParts(stockValuation(getConstruction())).map((part) => [part.category, part.slot])).toEqual([
      ['cement', 0],
      ['steel', 1],
      ['hardware', 2],
      ['aggregates', 3],
    ]);
    const nine = (['cement', 'steel', 'blocks', 'timber', 'aggregates', 'plumbing', 'electrical', 'paints', 'hardware'] as const).map((category, index) => ({
      category,
      value: 9000 - index * 1000,
      skuCount: 1,
      sharePct: 0,
    }));
    const parts = categoryParts({ byCategory: nine });
    expect(parts.map((part) => part.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, null, null]);
    // Eight categories still fit, and a category with no stock value takes no colour.
    expect(categoryParts({ byCategory: nine.slice(0, 8) }).every((part) => part.slot !== null)).toBe(true);
    expect(categoryParts({ byCategory: [...nine.slice(0, 2), { category: 'paints', value: 0, skuCount: 2, sharePct: 0 }] })).toHaveLength(2);
  });

  it('splits customer LPOs by what they wait for', () => {
    const order = {} as never;
    expect(
      lpoBacklog([
        { order, stage: 'awaiting_delivery', toDeliverValue: 1000, toInvoiceValue: 0 },
        { order, stage: 'awaiting_delivery', toDeliverValue: 500, toInvoiceValue: 250 },
        { order, stage: 'awaiting_invoice', toDeliverValue: 0, toInvoiceValue: 700 },
      ]),
    ).toEqual({ toDeliver: 2, toDeliverValue: 1500, toInvoice: 1, toInvoiceValue: 950 });
  });

  it('words the handover and picks the dashboard audience of each role', () => {
    expect(handoverLook(95)).toMatchObject({ tone: 'neutral', text: m.handoverIn, days: 95 });
    expect(handoverLook(30)).toMatchObject({ tone: 'warn', days: 30 });
    expect(handoverLook(0)).toMatchObject({ tone: 'warn', text: m.handoverToday });
    expect(handoverLook(-12)).toMatchObject({ tone: 'bad', text: m.handoverOverdue, days: 12 });

    expect(audienceOf('construction_manager')).toBe('manager');
    expect(audienceOf('super_admin')).toBe('manager');
    expect((['sales_officer', 'storekeeper', 'procurement_officer'] as const).map(audienceOf)).toEqual(['trading', 'trading', 'trading']);
    expect((['site_engineer', 'quantity_surveyor'] as const).map(audienceOf)).toEqual(['contracting', 'contracting']);
  });

  it('keeps an amount and its currency together inside a sentence', () => {
    expect(inlineMoney('OMR 1,250.500')).toBe('OMR\u00A01,250.500');
    expect(inlineMoney('1,250.500 ر.ع.\u200F')).toBe('1,250.500\u00A0ر.ع.\u200F');
    expect(inlineMoney('OMR 1,250.500')).not.toContain(' ');
  });

  it('lists the P&L lines that carry an amount, revenue apart from direct costs', () => {
    const category = (code: string, kind: 'revenue' | 'direct_cost' | 'overhead', amount: number) => ({ code, kind, amount, en: code, ar: code });
    const breakdown = pnlBreakdown({
      categories: [
        category('MATERIAL_SALES', 'revenue', 5000),
        category('CONTRACT_REVENUE', 'revenue', 0),
        category('MATERIAL_COGS', 'direct_cost', 3000),
        category('STOCK_ADJUSTMENT', 'direct_cost', -250),
        category('SALARIES', 'overhead', 900),
      ],
    } as never);
    expect(breakdown.revenue.map((line) => line.code)).toEqual(['MATERIAL_SALES']);
    expect(breakdown.directCosts).toEqual([
      { code: 'MATERIAL_COGS', label: { en: 'MATERIAL_COGS', ar: 'MATERIAL_COGS' }, amount: 3000 },
      { code: 'STOCK_ADJUSTMENT', label: { en: 'STOCK_ADJUSTMENT', ar: 'STOCK_ADJUSTMENT' }, amount: -250 },
    ]);
    expect(breakdown.empty).toBe(false);
    expect(pnlBreakdown({ categories: [category('MATERIAL_SALES', 'revenue', 0)] } as never).empty).toBe(true);
  });
});
