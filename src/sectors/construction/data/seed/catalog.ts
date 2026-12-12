/**
 * Seed master data — the building-materials catalog of the Sur warehouse.
 * Prices are typical Omani market prices in OMR, net of VAT.
 */
import type { SkuCategory, Unit } from '../types';

export interface SeedSku {
  code: string;
  name_en: string;
  name_ar: string;
  category: SkuCategory;
  baseUnit: Unit;
  /** Alternative units as `[unit, base units per unit]`. */
  units: readonly (readonly [Unit, number])[];
  /** OMR per base unit. */
  cost: number;
  wholesale: number;
  retail: number;
  minStock: number;
  reorderQty: number;
  /** Stock on hand the demo should end up with today (base units). */
  target: number;
  bin: string;
}

type Row = [
  code: string,
  name_en: string,
  name_ar: string,
  baseUnit: Unit,
  units: readonly (readonly [Unit, number])[],
  cost: number,
  wholesale: number,
  retail: number,
  minStock: number,
  reorderQty: number,
  target: number,
  bin: string,
];

const group = (category: SkuCategory, rows: readonly Row[]): SeedSku[] =>
  rows.map(([code, name_en, name_ar, baseUnit, units, cost, wholesale, retail, minStock, reorderQty, target, bin]) => ({
    code, name_en, name_ar, category, baseUnit, units, cost, wholesale, retail, minStock, reorderQty, target, bin,
  }));

/** 48 SKUs across the nine categories. Seven are planned to sit below their minimum stock today. */
export const SEED_SKUS: readonly SeedSku[] = [
  ...group('cement', [
    ['CEM-OPC-50', 'Ordinary Portland cement (OPC), 50 kg bag', 'أسمنت بورتلاندي عادي، كيس 50 كجم', 'bag', [['ton', 20], ['pallet', 40]], 1.27, 1.38, 1.45, 1600, 3200, 940, 'A-01'],
    ['CEM-SRC-50', 'Sulphate-resisting cement (SRC), 50 kg bag', 'أسمنت مقاوم للكبريتات، كيس 50 كجم', 'bag', [['ton', 20], ['pallet', 40]], 1.45, 1.57, 1.65, 600, 1200, 1380, 'A-02'],
    ['CEM-WHT-25', 'White cement, 25 kg bag', 'أسمنت أبيض، كيس 25 كجم', 'bag', [], 2.15, 2.45, 2.7, 60, 160, 148, 'A-03'],
    ['CEM-TA-25', 'Tile adhesive, 25 kg bag', 'لاصق بلاط، كيس 25 كجم', 'bag', [['pallet', 64]], 1.5, 1.75, 1.9, 150, 384, 412, 'A-04'],
  ]),
  ...group('steel', [
    ['STL-RB-08', 'Deformed steel rebar 8 mm × 12 m', 'حديد تسليح 8 ملم × 12 م', 'bar', [['ton', 211]], 1.04, 1.12, 1.18, 800, 2110, 1890, 'S-01'],
    ['STL-RB-10', 'Deformed steel rebar 10 mm × 12 m', 'حديد تسليح 10 ملم × 12 م', 'bar', [['ton', 135]], 1.61, 1.74, 1.82, 700, 1620, 1520, 'S-02'],
    ['STL-RB-12', 'Deformed steel rebar 12 mm × 12 m', 'حديد تسليح 12 ملم × 12 م', 'bar', [['ton', 93.75]], 2.3, 2.48, 2.6, 900, 1875, 430, 'S-03'],
    ['STL-RB-16', 'Deformed steel rebar 16 mm × 12 m', 'حديد تسليح 16 ملم × 12 م', 'bar', [['ton', 52.8]], 4.12, 4.45, 4.65, 400, 1056, 910, 'S-04'],
    ['STL-RB-20', 'Deformed steel rebar 20 mm × 12 m', 'حديد تسليح 20 ملم × 12 م', 'bar', [['ton', 33.8]], 6.43, 6.95, 7.25, 200, 507, 388, 'S-05'],
    ['STL-BRC-A142', 'BRC welded mesh A142, 2.4 × 4.8 m sheet', 'شبك حديد ملحوم A142، لوح 2.4 × 4.8 م', 'sheet', [], 8.1, 9, 9.5, 80, 200, 166, 'S-06'],
    ['STL-BW-25', 'Black binding wire, 25 kg roll', 'سلك رباط أسود، لفة 25 كجم', 'roll', [], 11.5, 12.8, 13.5, 30, 80, 67, 'S-07'],
  ]),
  ...group('blocks', [
    ['BLK-H8', 'Hollow concrete block 8" (400 × 200 × 200 mm)', 'طابوق أسمنتي مفرّغ 8 بوصة (400 × 200 × 200 ملم)', 'pcs', [['pallet', 80]], 0.17, 0.195, 0.21, 12000, 24000, 6880, 'B-01'],
    ['BLK-H6', 'Hollow concrete block 6" (400 × 200 × 150 mm)', 'طابوق أسمنتي مفرّغ 6 بوصة (400 × 200 × 150 ملم)', 'pcs', [['pallet', 100]], 0.145, 0.165, 0.18, 8000, 16000, 14300, 'B-02'],
    ['BLK-H4', 'Hollow concrete block 4" (400 × 200 × 100 mm)', 'طابوق أسمنتي مفرّغ 4 بوصة (400 × 200 × 100 ملم)', 'pcs', [['pallet', 150]], 0.12, 0.14, 0.15, 6000, 12000, 10650, 'B-03'],
    ['BLK-S8', 'Solid concrete block 8" (400 × 200 × 200 mm)', 'طابوق أسمنتي مصمت 8 بوصة (400 × 200 × 200 ملم)', 'pcs', [['pallet', 70]], 0.235, 0.27, 0.29, 2800, 5600, 4830, 'B-04'],
    ['BLK-INT-6', 'Interlock paving block 6 cm, grey (per m²)', 'بلاط إنترلوك 6 سم رمادي (بالمتر المربع)', 'm2', [['pallet', 10]], 2.3, 2.7, 2.9, 300, 800, 690, 'B-05'],
  ]),
  ...group('timber', [
    ['TMB-PLY-18', 'Film-faced shuttering plywood 18 mm (1.22 × 2.44 m)', 'خشب بليوود للشدّات 18 ملم (1.22 × 2.44 م)', 'sheet', [['bundle', 50]], 8.15, 9.2, 9.8, 150, 400, 342, 'T-01'],
    ['TMB-PLY-12', 'Commercial plywood 12 mm (1.22 × 2.44 m)', 'خشب بليوود تجاري 12 ملم (1.22 × 2.44 م)', 'sheet', [['bundle', 50]], 5.1, 5.8, 6.2, 100, 250, 214, 'T-02'],
    ['TMB-WW-2X4', 'White wood 2" × 4" × 3.9 m', 'خشب أبيض 2 × 4 بوصة × 3.9 م', 'length', [['bundle', 60]], 1.92, 2.2, 2.35, 600, 1200, 318, 'T-03'],
    ['TMB-WW-2X2', 'White wood 2" × 2" × 3.9 m', 'خشب أبيض 2 × 2 بوصة × 3.9 م', 'length', [['bundle', 100]], 1, 1.15, 1.25, 400, 1000, 760, 'T-04'],
  ]),
  ...group('aggregates', [
    ['AGG-SND-W', 'Washed sand (per m³)', 'رمل مغسول (بالمتر المكعب)', 'm3', [['trip', 20]], 3.2, 4, 4.5, 200, 400, 113.5, 'G-01'],
    ['AGG-SND-P', 'Fine plastering sand (per m³)', 'رمل ناعم للبياض (بالمتر المكعب)', 'm3', [['trip', 20]], 3.8, 4.7, 5.2, 120, 320, 276, 'G-02'],
    ['AGG-20', 'Crushed aggregate 20 mm (per m³)', 'كنكري مكسّر 20 ملم (بالمتر المكعب)', 'm3', [['trip', 20]], 3.6, 4.5, 5, 200, 400, 384, 'G-03'],
    ['AGG-10', 'Crushed aggregate 10 mm (per m³)', 'كنكري مكسّر 10 ملم (بالمتر المكعب)', 'm3', [['trip', 20]], 3.85, 4.8, 5.3, 120, 320, 242, 'G-04'],
    ['AGG-SUB', 'Sub-base / road base material (per m³)', 'مواد ردم لأساس الطرق (بالمتر المكعب)', 'm3', [['trip', 20]], 1.95, 2.5, 2.8, 200, 480, 435, 'G-05'],
  ]),
  ...group('plumbing', [
    ['PLB-PVC-4', 'uPVC drainage pipe 4" × 6 m', 'أنبوب صرف uPVC قياس 4 بوصة × 6 م', 'length', [], 3.95, 4.6, 4.9, 120, 300, 264, 'P-01'],
    ['PLB-PVC-2', 'uPVC pipe 2" × 6 m', 'أنبوب uPVC قياس 2 بوصة × 6 م', 'length', [], 1.52, 1.8, 1.95, 160, 400, 352, 'P-02'],
    ['PLB-PPR-25', 'PPR hot and cold water pipe 25 mm × 4 m', 'أنبوب PPR للماء الحار والبارد 25 ملم × 4 م', 'length', [['bundle', 25]], 0.88, 1.05, 1.15, 200, 500, 465, 'P-03'],
    ['PLB-ELB-4', 'uPVC elbow 90° 4"', 'كوع uPVC بزاوية 90 درجة قياس 4 بوصة', 'pcs', [['box', 40]], 0.48, 0.6, 0.65, 160, 400, 356, 'P-04'],
    ['PLB-TNK-500', 'Polyethylene water tank, 500 gallons', 'خزان مياه بولي إيثيلين سعة 500 جالون', 'pcs', [], 39.5, 45, 48, 6, 12, 14, 'P-05'],
    ['PLB-GV-1', 'Brass gate valve 1"', 'محبس بوابة نحاسي قياس 1 بوصة', 'pcs', [['box', 12]], 2.45, 2.95, 3.2, 60, 144, 131, 'P-06'],
  ]),
  ...group('electrical', [
    ['ELC-CBL-2.5', 'Single-core copper cable 2.5 mm², 100 yd roll', 'كيبل نحاس مفرد 2.5 ملم²، لفة 100 ياردة', 'roll', [], 8.35, 9.3, 9.8, 80, 200, 163, 'E-01'],
    ['ELC-CBL-4', 'Single-core copper cable 4 mm², 100 yd roll', 'كيبل نحاس مفرد 4 ملم²، لفة 100 ياردة', 'roll', [], 13.1, 14.6, 15.4, 50, 120, 97, 'E-02'],
    ['ELC-CND-20', 'PVC electrical conduit 20 mm × 3 m', 'ماسورة PVC للتمديدات الكهربائية 20 ملم × 3 م', 'length', [['bundle', 50]], 0.24, 0.29, 0.32, 1500, 3000, 620, 'E-03'],
    ['ELC-BOX-3X3', 'Galvanised switch box 3" × 3"', 'علبة مفاتيح مجلفنة 3 × 3 بوصة', 'pcs', [['box', 50]], 0.13, 0.165, 0.18, 600, 1500, 1340, 'E-04'],
    ['ELC-MCB-20', 'Miniature circuit breaker 20 A, single pole', 'قاطع كهربائي 20 أمبير قطب واحد', 'pcs', [['box', 12]], 1.25, 1.5, 1.65, 120, 288, 251, 'E-05'],
    ['ELC-DB-12', 'Distribution board, 12-way', 'لوحة توزيع كهربائية 12 خطاً', 'pcs', [], 14.9, 17.2, 18.5, 10, 24, 21, 'E-06'],
  ]),
  ...group('paints', [
    ['PNT-EMU-18', 'Interior emulsion paint, white, 18 L drum', 'دهان مستحلب داخلي أبيض، برميل 18 لتراً', 'drum', [], 11.9, 13.6, 14.5, 60, 160, 34, 'C-01'],
    ['PNT-WSH-18', 'Exterior weather-shield paint, 18 L drum', 'دهان خارجي مقاوم للعوامل الجوية، برميل 18 لتراً', 'drum', [], 21.8, 24.9, 26.5, 30, 80, 71, 'C-02'],
    ['PNT-PRM-18', 'Alkali-resistant primer, 18 L drum', 'أساس مقاوم للقلويات، برميل 18 لتراً', 'drum', [], 10.4, 12, 12.8, 30, 80, 66, 'C-03'],
    ['PNT-ENM-3.6', 'Gloss enamel paint, 3.6 L gallon', 'دهان زيتي لامع، جالون 3.6 لتر', 'gallon', [['carton', 4]], 4.75, 5.5, 5.9, 48, 120, 104, 'C-04'],
    ['PNT-PTY-25', 'Wall putty (stucco), 25 kg bag', 'معجون جدران، كيس 25 كجم', 'bag', [], 2.7, 3.15, 3.4, 80, 200, 178, 'C-05'],
  ]),
  ...group('hardware', [
    ['HDW-NL-3', 'Wire nails 3" (per kg)', 'مسامير حديد 3 بوصة (بالكيلوجرام)', 'kg', [['carton', 25]], 0.48, 0.6, 0.65, 200, 500, 415, 'H-01'],
    ['HDW-CD-9', 'Metal cutting disc 9"', 'قرص قطع حديد 9 بوصة', 'pcs', [['box', 25]], 0.54, 0.68, 0.75, 200, 500, 430, 'H-02'],
    ['HDW-WB-85', 'Wheelbarrow, 85 L', 'عربة يدوية سعة 85 لتراً', 'pcs', [], 10.8, 12.5, 13.5, 12, 30, 27, 'H-03'],
    ['HDW-SHV', 'Round-point shovel with wooden handle', 'مجرفة مع يد خشبية', 'pcs', [], 1.8, 2.2, 2.4, 40, 100, 88, 'H-04'],
    ['HDW-DPM-1000', 'Polythene sheet 1000 gauge, 4 × 25 m roll', 'رقائق بولي إيثيلين قياس 1000، لفة 4 × 25 م', 'roll', [], 13.4, 15.5, 16.5, 20, 48, 41, 'H-05'],
    ['HDW-WPM-4', 'Bitumen waterproofing membrane 4 mm, 10 m² roll', 'لفائف عزل بيتومينية 4 ملم، لفة 10 م²', 'roll', [], 10.3, 12, 12.9, 60, 160, 139, 'H-06'],
  ]),
];

/** Typical counter (walk-in) purchases: `[sku code, unit, min qty, max qty, weight]`. */
export const COUNTER_BASKET: readonly (readonly [string, Unit, number, number, number])[] = [
  ['CEM-OPC-50', 'bag', 10, 80, 10],
  ['CEM-SRC-50', 'bag', 10, 50, 4],
  ['CEM-WHT-25', 'bag', 1, 6, 2],
  ['CEM-TA-25', 'bag', 4, 30, 4],
  ['STL-RB-08', 'bar', 20, 120, 3],
  ['STL-RB-10', 'bar', 20, 100, 4],
  ['STL-RB-12', 'bar', 10, 60, 5],
  ['STL-RB-16', 'bar', 6, 30, 2],
  ['STL-BRC-A142', 'sheet', 2, 10, 2],
  ['STL-BW-25', 'roll', 1, 3, 3],
  ['BLK-H8', 'pcs', 200, 1200, 7],
  ['BLK-H6', 'pcs', 150, 900, 4],
  ['BLK-H4', 'pcs', 100, 600, 3],
  ['BLK-S8', 'pcs', 80, 400, 2],
  ['BLK-INT-6', 'm2', 10, 60, 2],
  ['TMB-PLY-18', 'sheet', 4, 24, 4],
  ['TMB-PLY-12', 'sheet', 2, 12, 2],
  ['TMB-WW-2X4', 'length', 10, 60, 4],
  ['TMB-WW-2X2', 'length', 10, 50, 3],
  ['AGG-SND-W', 'm3', 3, 20, 6],
  ['AGG-SND-P', 'm3', 3, 16, 3],
  ['AGG-20', 'm3', 3, 20, 5],
  ['AGG-10', 'm3', 3, 12, 2],
  ['AGG-SUB', 'm3', 5, 20, 2],
  ['PLB-PVC-4', 'length', 2, 16, 3],
  ['PLB-PVC-2', 'length', 3, 20, 3],
  ['PLB-PPR-25', 'length', 5, 30, 4],
  ['PLB-ELB-4', 'pcs', 4, 24, 3],
  ['PLB-TNK-500', 'pcs', 1, 1, 1],
  ['PLB-GV-1', 'pcs', 1, 6, 2],
  ['ELC-CBL-2.5', 'roll', 1, 8, 4],
  ['ELC-CBL-4', 'roll', 1, 4, 2],
  ['ELC-CND-20', 'length', 20, 150, 4],
  ['ELC-BOX-3X3', 'pcs', 10, 80, 3],
  ['ELC-MCB-20', 'pcs', 2, 12, 2],
  ['ELC-DB-12', 'pcs', 1, 1, 1],
  ['PNT-EMU-18', 'drum', 1, 5, 4],
  ['PNT-WSH-18', 'drum', 1, 3, 2],
  ['PNT-PRM-18', 'drum', 1, 3, 2],
  ['PNT-ENM-3.6', 'gallon', 1, 6, 2],
  ['PNT-PTY-25', 'bag', 2, 12, 3],
  ['HDW-NL-3', 'kg', 2, 15, 3],
  ['HDW-CD-9', 'pcs', 5, 25, 3],
  ['HDW-WB-85', 'pcs', 1, 2, 1],
  ['HDW-SHV', 'pcs', 1, 4, 2],
  ['HDW-DPM-1000', 'roll', 1, 2, 1],
  ['HDW-WPM-4', 'roll', 2, 12, 2],
];
