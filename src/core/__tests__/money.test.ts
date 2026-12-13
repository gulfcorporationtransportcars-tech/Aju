import { describe, expect, it } from 'vitest';
import {
  allocate,
  computeTotals,
  formatAmount,
  formatOMR,
  lineTotal,
  omr,
  parseOMR,
  percentOf,
  splitEvenly,
  splitGross,
  vatOnNet,
} from '../money';

describe('money — integer baisa engine', () => {
  it('converts rials to baisa without float drift', () => {
    expect(omr(1.25)).toBe(1250);
    expect(omr(0.1) + omr(0.2)).toBe(300);
    expect(omr(19.999)).toBe(19999);
    expect(omr(4.35)).toBe(4350);
  });

  it('always formats exactly three decimals', () => {
    expect(formatAmount(0)).toBe('0.000');
    expect(formatAmount(5)).toBe('0.005');
    expect(formatAmount(1250)).toBe('1.250');
    expect(formatAmount(1234567)).toBe('1,234.567');
    expect(formatAmount(-2500)).toBe('-2.500');
    expect(formatAmount(1000000, { grouping: false })).toBe('1000.000');
  });

  it('labels the currency per language', () => {
    expect(formatOMR(12500, 'en')).toBe('OMR 12.500');
    expect(formatOMR(12500, 'ar')).toBe('12.500 ر.ع.\u200F');
  });

  it('parses user input including Arabic-Indic digits', () => {
    expect(parseOMR('12.5')).toBe(12500);
    expect(parseOMR('1,234.500')).toBe(1234500);
    expect(parseOMR('١٢٫٥')).toBe(12500);
    expect(parseOMR('۱۲٫۵')).toBe(12500);
    expect(parseOMR('\u200F12.500\u200F')).toBe(12500);
    expect(parseOMR('.5')).toBe(500);
    expect(parseOMR('-3')).toBe(-3000);
    expect(parseOMR('1.2345')).toBeNull();
    expect(parseOMR('abc')).toBeNull();
    expect(parseOMR('')).toBeNull();
  });

  it('computes line totals for fractional quantities', () => {
    expect(lineTotal(omr(2.35), 12.5)).toBe(29375);
    expect(lineTotal(omr(0.333), 3)).toBe(999);
  });

  it('computes Oman 5% VAT to the baisa', () => {
    expect(vatOnNet(omr(100), 5)).toBe(5000);
    expect(vatOnNet(omr(1.25), 5)).toBe(63); // 62.5 rounds half-up
    expect(percentOf(999, 5)).toBe(50);
  });

  it('splits VAT-inclusive prices so net + vat === gross', () => {
    for (const gross of [1050, 2100, 1999, 5, 123457]) {
      const { net, vat } = splitGross(gross, 5);
      expect(net + vat).toBe(gross);
    }
    expect(splitGross(1050, 5)).toEqual({ net: 1000, vat: 50 });
    expect(splitGross(1050, 0)).toEqual({ net: 1050, vat: 0 });
  });

  it('allocates without losing a baisa', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(allocate(1000, [1, 1, 2])).toEqual([250, 250, 500]);
    const parts = allocate(10001, [3, 3, 3]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10001);
    expect(allocate(500, [0, 0])).toEqual([250, 250]);
  });

  it('builds tax-exclusive document totals', () => {
    const totals = computeTotals([{ amount: omr(100) }, { amount: omr(50), vatable: false }], {
      vatEnabled: true,
      ratePct: 5,
      discount: omr(15),
    });
    expect(totals.subtotal).toBe(150000);
    expect(totals.discount).toBe(15000);
    expect(totals.taxable).toBe(90000);
    expect(totals.exempt).toBe(45000);
    expect(totals.vat).toBe(4500);
    expect(totals.total).toBe(139500);
  });

  it('builds tax-inclusive document totals (menu prices)', () => {
    const totals = computeTotals([{ amount: omr(2.1) }, { amount: omr(1.05) }], {
      vatEnabled: true,
      ratePct: 5,
      pricesIncludeVat: true,
    });
    expect(totals.total).toBe(3150);
    expect(totals.taxable).toBe(3000);
    expect(totals.vat).toBe(150);
    expect(totals.subtotal - totals.discount).toBe(totals.taxable + totals.exempt);
  });

  it('charges no VAT when VAT is disabled', () => {
    const totals = computeTotals([{ amount: omr(10) }], { vatEnabled: false, ratePct: 5 });
    expect(totals.vat).toBe(0);
    expect(totals.total).toBe(10000);
  });
});

describe('parseOMR and thousands separators', () => {
  it('accepts separators only between whole groups of three', async () => {
    const { parseOMR } = await import('../money');
    expect(parseOMR('1,250.500')).toBe(1_250_500);
    expect(parseOMR('12,345,678')).toBe(12_345_678_000);
    expect(parseOMR('١٬٢٥٠٫٥')).toBe(1_250_500);
    expect(parseOMR('-1,000')).toBe(-1_000_000);
    expect(parseOMR('1,2,3')).toBeNull();
    expect(parseOMR('12,50')).toBeNull();
    expect(parseOMR(',500')).toBeNull();
    expect(parseOMR('1 250.5')).toBe(1_250_500);
  });
});
