import { beforeEach, describe, expect, it } from 'vitest';
import { omr } from '@/core/money';
import {
  findSkuByBarcode,
  fromBaseQty,
  generateBarcode,
  getConstruction,
  isValidEan13,
  makeEan13,
  roundQty,
  toBaseQty,
  unitCostFor,
  unitFactor,
  unitPriceFor,
  unitsOf,
  updateSku,
  addSku,
} from '../index';
import { errorOf, fixture, ok, resetAll, type Fixture } from './helpers';

describe('multi-unit conversion', () => {
  let f: Fixture;
  beforeEach(() => {
    resetAll();
    f = fixture();
  });

  it('converts tons of rebar to bars and back (1 ton = 93.75 bars)', () => {
    expect(toBaseQty(f.rebar, 2, 'ton')).toBe(187.5);
    expect(toBaseQty(f.rebar, 1.25, 'ton')).toBe(117.1875);
    expect(fromBaseQty(f.rebar, 187.5, 'ton')).toBe(2);
    expect(fromBaseQty(f.rebar, 375, 'ton')).toBe(4);
    expect(toBaseQty(f.rebar, 40, 'bar')).toBe(40);
  });

  it('converts pallets and tons of cement to bags and back', () => {
    expect(toBaseQty(f.cement, 3, 'pallet')).toBe(120);
    expect(fromBaseQty(f.cement, 100, 'pallet')).toBe(2.5);
    expect(toBaseQty(f.cement, 7.5, 'ton')).toBe(150);
    expect(fromBaseQty(f.cement, 150, 'ton')).toBe(7.5);
  });

  it('keeps fractional cubic metres exact to four decimals', () => {
    expect(toBaseQty(f.sand, 2.25, 'm3')).toBe(2.25);
    expect(toBaseQty(f.sand, 0.5, 'trip')).toBe(10);
    expect(fromBaseQty(f.sand, 38.5, 'trip')).toBe(1.925);
    expect(roundQty(0.1 + 0.2)).toBe(0.3);
    expect(roundQty(100 - 2.25 - 2.25 - 0.1)).toBe(95.4);
  });

  it('prices and costs any unit from the base unit, rounded to the baisa', () => {
    expect(unitPriceFor(f.rebar, 'bar', 'retail')).toBe(omr(2.6));
    expect(unitPriceFor(f.rebar, 'ton', 'retail')).toBe(omr(243.75));
    expect(unitPriceFor(f.rebar, 'ton', 'wholesale')).toBe(omr(232.5));
    expect(unitPriceFor(f.cement, 'pallet', 'wholesale')).toBe(omr(55.2));
    expect(unitCostFor(f.cement, 'ton')).toBe(omr(25.4));
    expect(Number.isInteger(unitPriceFor({ ...f.rebar, retailPrice: 2601 }, 'ton', 'retail'))).toBe(true);
  });

  it('lists the base unit first and reports unknown units as NaN / undefined', () => {
    expect(unitsOf(f.cement).map((u) => [u.unit, u.factor])).toEqual([['bag', 1], ['ton', 20], ['pallet', 40]]);
    expect(unitFactor(f.cement, 'trip')).toBeUndefined();
    expect(toBaseQty(f.cement, 1, 'trip')).toBeNaN();
    expect(unitPriceFor(f.cement, 'bar', 'retail')).toBeNaN();
  });

  it('refuses a duplicate or zero-factor alternative unit', () => {
    expect(errorOf(updateSku(f.cement.id, { units: [{ unit: 'ton', factor: 20 }, { unit: 'ton', factor: 21 }] }))).toBe('invalid_unit');
    expect(errorOf(updateSku(f.cement.id, { units: [{ unit: 'bag', factor: 2 }] }))).toBe('invalid_unit');
    expect(errorOf(updateSku(f.cement.id, { units: [{ unit: 'ton', factor: 0 }] }))).toBe('invalid_unit');
    expect(ok(updateSku(f.cement.id, { units: [{ unit: 'ton', factor: 20 }] })).units).toHaveLength(1);
  });
});

describe('barcodes', () => {
  beforeEach(resetAll);

  it('builds and validates EAN-13 check digits', () => {
    expect(makeEan13('400638133393')).toBe('4006381333931');
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
    expect(isValidEan13('12345')).toBe(false);
  });

  it('generates a unique in-house barcode when the SKU form leaves it blank', () => {
    const f = fixture();
    const codes = getConstruction().skus.map((s) => s.barcode);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.every(isValidEan13)).toBe(true);
    const next = generateBarcode(getConstruction().skus);
    expect(isValidEan13(next)).toBe(true);
    expect(codes).not.toContain(next);
    expect(next).not.toBe('6071200050017'); // the cement pallet barcode
    expect(errorOf(addSku({ ...baseSku('X-1'), barcode: f.cement.barcode }))).toBe('duplicate_barcode');
    expect(errorOf(addSku({ ...baseSku('X-2'), barcode: '6071200050017' }))).toBe('duplicate_barcode');
    expect(errorOf(addSku({ ...baseSku('cem-opc-50') }))).toBe('duplicate_code');
  });

  it('resolves a scan to the SKU and the unit the barcode belongs to', () => {
    const f = fixture();
    expect(findSkuByBarcode(f.cement.barcode)).toMatchObject({ sku: { id: f.cement.id }, unit: { unit: 'bag', factor: 1 } });
    expect(findSkuByBarcode('6071200050017')).toMatchObject({ sku: { id: f.cement.id }, unit: { unit: 'pallet', factor: 40 } });
    expect(findSkuByBarcode(' stl-rb-12 ')?.sku.id).toBe(f.rebar.id);
    expect(findSkuByBarcode('0000000000000')).toBeUndefined();
    expect(findSkuByBarcode('')).toBeUndefined();
  });
});

function baseSku(code: string) {
  return {
    code, name_en: 'Test', name_ar: 'تجربة', category: 'hardware' as const, baseUnit: 'pcs' as const,
    retailPrice: omr(1), wholesalePrice: omr(0.9), minStock: 0, reorderQty: 0,
  };
}
