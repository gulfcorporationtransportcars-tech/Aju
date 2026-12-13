/**
 * Multi-unit conversion and barcode helpers (pure).
 *
 * A SKU is stocked, costed and priced in its BASE unit; alternative units
 * carry a `factor` = base units per one alternative unit:
 *
 *   rebar 12 mm   base `bar` (12 m)   ton    = 93.75 bars
 *   OPC cement    base `bag` (50 kg)  ton    = 20 bags, pallet = 40 bags
 *   washed sand   base `m3`           trip   = 20 m³ (tipper load)
 */
import { roundBaisa } from '@/core/money';
import type { Baisa } from '@/core/types';
import type { PriceTier, Sku, SkuUnit, Unit } from './types';

type UnitTable = Pick<Sku, 'baseUnit' | 'units'>;

/** Quantities are kept to 4 decimals (0.0001 of a base unit) to stop floating-point drift. */
export const QTY_DECIMALS = 4;
const QTY_SCALE = 10 ** QTY_DECIMALS;

/** Round a stock quantity to 4 decimals. */
export function roundQty(value: number): number {
  const rounded = Math.round((value + Number.EPSILON * Math.sign(value)) * QTY_SCALE) / QTY_SCALE;
  return rounded === 0 ? 0 : rounded;
}

/** All units a SKU can be bought or sold in — the base unit (factor 1) first, then the alternatives. */
export function unitsOf(sku: UnitTable & Partial<Pick<Sku, 'barcode'>>): SkuUnit[] {
  const base: SkuUnit = { unit: sku.baseUnit, factor: 1, ...(sku.barcode ? { barcode: sku.barcode } : {}) };
  return [base, ...sku.units.filter((u) => u.unit !== sku.baseUnit)];
}

/** Base units per one `unit` of the SKU, or `undefined` when the SKU is not handled in that unit. */
export function unitFactor(sku: UnitTable, unit: Unit): number | undefined {
  if (unit === sku.baseUnit) return 1;
  const alt = sku.units.find((u) => u.unit === unit);
  return alt && alt.factor > 0 ? alt.factor : undefined;
}

/**
 * Convert a quantity in any unit of the SKU to base units.
 * `toBaseQty(rebar12, 2, 'ton') === 187.5` (bars). Returns `NaN` for a unit the SKU does not have.
 */
export function toBaseQty(sku: UnitTable, qty: number, unit: Unit): number {
  const factor = unitFactor(sku, unit);
  return factor === undefined ? Number.NaN : roundQty(qty * factor);
}

/**
 * Convert base units to another unit of the SKU.
 * `fromBaseQty(cement, 100, 'pallet') === 2.5`. Returns `NaN` for a unit the SKU does not have.
 */
export function fromBaseQty(sku: UnitTable, baseQty: number, unit: Unit): number {
  const factor = unitFactor(sku, unit);
  return factor === undefined ? Number.NaN : roundQty(baseQty / factor);
}

/**
 * Selling price of one `unit` for a price tier, net of VAT, rounded to the baisa.
 * `unitPriceFor(rebar12, 'ton', 'retail')` → 93.75 × the bar price. Returns `NaN` for an unknown unit.
 */
export function unitPriceFor(
  sku: UnitTable & Pick<Sku, 'retailPrice' | 'wholesalePrice'>,
  unit: Unit,
  tier: PriceTier,
): Baisa {
  const factor = unitFactor(sku, unit);
  if (factor === undefined) return Number.NaN;
  return roundBaisa((tier === 'wholesale' ? sku.wholesalePrice : sku.retailPrice) * factor);
}

/**
 * Units that are counted, not measured: a sales line in one of them is a whole number (3 bags, never 3.5).
 * Measured units (`ton`, `m3`, `m2`, `m`, `kg`, `litre`, `gallon`, `trip`, `day`, `ls`) take decimals.
 */
export const WHOLE_UNITS: ReadonlySet<Unit> = new Set<Unit>([
  'bag', 'pallet', 'bar', 'pcs', 'sheet', 'roll', 'length', 'carton', 'box', 'bundle', 'drum', 'set', 'nr',
]);

/** Whether quantities in `unit` are whole numbers (see `WHOLE_UNITS`). */
export const isWholeUnit = (unit: Unit): boolean => WHOLE_UNITS.has(unit);

/** Decimals a quantity input in `unit` accepts: 0 for counted units, 3 for measured ones. */
export const qtyDecimalsFor = (unit: Unit): number => (isWholeUnit(unit) ? 0 : 3);

/** Moving-average cost of one `unit`, rounded to the baisa. Returns `NaN` for an unknown unit. */
export function unitCostFor(sku: UnitTable & Pick<Sku, 'avgCost'>, unit: Unit): Baisa {
  const factor = unitFactor(sku, unit);
  return factor === undefined ? Number.NaN : roundBaisa(sku.avgCost * factor);
}

/* -------------------------------- barcodes -------------------------------- */

/** GS1 prefix used for in-house barcodes (607 = Oman) followed by the company's item range. */
export const BARCODE_PREFIX = '60712';

/** EAN-13 check digit for the first 12 digits. */
export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

/** Build a valid EAN-13 from 12 digits. */
export function makeEan13(first12: string): string {
  return `${first12}${ean13CheckDigit(first12)}`;
}

/** Whether a string is a 13-digit code with a correct EAN-13 check digit. */
export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

/**
 * Next free in-house EAN-13 barcode, given the barcodes already in use
 * (base-unit and pack barcodes). For the "generate barcode" button of the SKU form.
 */
export function generateBarcode(skus: readonly Pick<Sku, 'barcode' | 'units'>[]): string {
  const used = new Set<string>();
  let highest = 0;
  for (const sku of skus) {
    for (const code of [sku.barcode, ...sku.units.map((u) => u.barcode ?? '')]) {
      if (!code) continue;
      used.add(code);
      if (code.startsWith(BARCODE_PREFIX) && /^\d{13}$/.test(code)) {
        highest = Math.max(highest, Number(code.slice(BARCODE_PREFIX.length, 12)));
      }
    }
  }
  const width = 12 - BARCODE_PREFIX.length;
  for (let next = highest + 1; ; next++) {
    const candidate = makeEan13(`${BARCODE_PREFIX}${String(next).padStart(width, '0')}`);
    if (!used.has(candidate)) return candidate;
  }
}
