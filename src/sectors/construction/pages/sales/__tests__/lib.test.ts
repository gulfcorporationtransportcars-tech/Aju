import { describe, expect, it } from 'vitest';
import { buildSeed, previewSale, type Sku } from '@/sectors/construction/data';
import {
  cashSuggestions,
  creditTone,
  csvAmount,
  daysText,
  emptyLine,
  filledLines,
  floorQty,
  hasMissingPrice,
  lineForSku,
  lineFromDocument,
  listPrice,
  paymentRows,
  previewByKey,
  qtyText,
  repriceLines,
  toLineInputs,
} from '../lib';

const data = buildSeed().data;
const sku = (code: string): Sku => data.skus.find((s) => s.code === code)!;
const vat = { vatEnabled: true, ratePct: 5 };

describe('cash suggestions', () => {
  it('offers the next whole rial and the next 5, 10 and 20 rials', () => {
    expect(cashSuggestions(233_389)).toEqual([234_000, 235_000, 240_000, 250_000]);
  });

  it('never repeats an amount and never offers the total itself', () => {
    expect(cashSuggestions(10_000)).toEqual([20_000, 50_000]);
    expect(cashSuggestions(4_500)).toEqual([5_000, 10_000, 20_000, 50_000]);
  });

  it('has nothing to offer for an empty cart', () => {
    expect(cashSuggestions(0)).toEqual([]);
  });
});

describe('text helpers', () => {
  it('counts days in words that agree with the number', () => {
    expect(daysText(1, 'en')).toBe('1 day');
    expect(daysText(30, 'en')).toBe('30 days');
    expect(daysText(7, 'ar')).toBe('7 أيام');
    expect(daysText(30, 'ar')).toBe('30 يوماً');
  });

  it('prints quantities without trailing zeros and amounts for CSV without separators', () => {
    expect(qtyText(682.25)).toBe('682.25');
    expect(qtyText(7670)).toBe('7,670');
    expect(csvAmount(1_234_500)).toBe('1234.500');
  });

  it('rounds a quantity down to four decimals', () => {
    expect(floorQty(7.27733333)).toBe(7.2773);
    expect(floorQty(47)).toBe(47);
  });

  it('turns the credit bar amber from 80% and red from 100%', () => {
    expect(creditTone(79.9)).toBe('good');
    expect(creditTone(80)).toBe('warn');
    expect(creditTone(100)).toBe('bad');
  });
});

describe('line drafts', () => {
  const cement = sku('CEM-OPC-50');
  const rebar = sku('STL-RB-12');

  it('starts a line at the tier price of the chosen unit', () => {
    expect(lineForSku(cement, 'retail')).toMatchObject({ skuId: cement.id, unit: 'bag', qty: 1, unitPrice: cement.retailPrice, priceEdited: false });
    expect(lineForSku(cement, 'wholesale', 'pallet').unitPrice).toBe(cement.wholesalePrice * 40);
  });

  it('falls back to the base unit for a unit the SKU is not handled in', () => {
    expect(lineForSku(cement, 'retail', 'm3')).toMatchObject({ unit: 'bag', unitPrice: cement.retailPrice });
    expect(listPrice(cement, 'm3', 'retail')).toBeNull();
  });

  it('leaves blank rows out and sends a price only when it was typed', () => {
    const edited = { ...lineForSku(rebar, 'retail', 'ton', 2), unitPrice: 240_000, priceEdited: true, discountPct: 5 };
    const inputs = toLineInputs([emptyLine(), lineForSku(cement, 'retail'), edited]);
    expect(inputs).toEqual([
      { skuId: cement.id, unit: 'bag', qty: 1 },
      { skuId: rebar.id, unit: 'ton', qty: 2, unitPrice: 240_000, discountPct: 5 },
    ]);
  });

  it('re-prices untouched lines when the price tier changes and keeps typed prices', () => {
    const skus = new Map(data.skus.map((s) => [s.id, s]));
    const typed = { ...lineForSku(rebar, 'retail'), unitPrice: 2_500, priceEdited: true };
    const [followed, kept, blank] = repriceLines([lineForSku(cement, 'retail'), typed, emptyLine()], skus, 'wholesale');
    expect(followed!.unitPrice).toBe(cement.wholesalePrice);
    expect(kept!.unitPrice).toBe(2_500);
    expect(blank!.skuId).toBeNull();
  });

  it('flags a filled line whose price was cleared', () => {
    expect(hasMissingPrice([emptyLine(), lineForSku(cement, 'retail')])).toBe(false);
    expect(hasMissingPrice([{ ...lineForSku(cement, 'retail'), unitPrice: null, priceEdited: true }])).toBe(true);
  });

  it('reproduces a stored document line, marking a price that differs from the list as typed', () => {
    const order = data.salesOrders[0]!;
    const line = order.lines[0]!;
    const stored = skuOf(line.skuId);
    const tier = data.customers.find((c) => c.id === order.customerId)!.priceTier;
    const draft = lineFromDocument(line, stored, tier);
    expect(draft).toMatchObject({ skuId: line.skuId, unit: line.unit, qty: line.qty, unitPrice: line.unitPrice });
    expect(draft.priceEdited).toBe(listPrice(stored, line.unit, tier) !== line.unitPrice);
    expect(lineFromDocument({ ...line, unitPrice: line.unitPrice + 1 }, stored, tier).priceEdited).toBe(true);
  });

  it('matches every filled draft with its preview row', () => {
    const lines = [emptyLine(), lineForSku(cement, 'retail', 'bag', 2), emptyLine(), lineForSku(rebar, 'retail', 'ton', 1)];
    const preview = previewSale(data, { lines: toLineInputs(lines) }, vat);
    const rows = previewByKey(lines, preview);
    expect(rows.size).toBe(2);
    expect(filledLines(lines).map((line) => rows.get(line.key)?.line?.skuCode)).toEqual(['CEM-OPC-50', 'STL-RB-12']);
    expect(rows.get(lines[1]!.key)?.line?.amount).toBe(2 * cement.retailPrice);
  });
});

describe('payment rows', () => {
  it('lists every receipt with its invoice, newest first', () => {
    const invoices = data.invoices.filter((invoice) => invoice.payments.length > 0).slice(0, 12);
    const rows = paymentRows(invoices);
    expect(rows).toHaveLength(invoices.reduce((count, invoice) => count + invoice.payments.length, 0));
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.payment.at >= rows[i]!.payment.at).toBe(true);
    expect(rows.every((row) => row.invoice.payments.includes(row.payment))).toBe(true);
  });
});

function skuOf(id: string): Sku {
  return data.skus.find((s) => s.id === id)!;
}

describe('VAT rate on screen', () => {
  it('writes a non-integer rate as the settings screen and the documents do: 7.5, never 7.50', async () => {
    const { vatRateText } = await import('../components/LineEditor');
    expect(vatRateText(5)).toBe('5');
    expect(vatRateText(7.5)).toBe('7.5');
    expect(vatRateText(7.25)).toBe('7.25');
  });
});
