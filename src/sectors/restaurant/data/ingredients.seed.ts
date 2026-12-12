/**
 * Demo ingredient catalogue of the café-restaurant: purchase packs with
 * realistic Muscat wholesale prices, reorder points and opening stock.
 *
 * `packCost` is the net price of one purchase pack; the cost rate of an
 * ingredient is `costMilliFromPack(packCost, packQty)` (thousandths of a
 * baisa per gram / millilitre / piece).
 */
import { omr } from '@/core/money';
import type { Baisa } from '@/core/types';
import type { IngredientCategory, IngredientUnit } from './types';

export interface SeedIngredient {
  key: string;
  name_ar: string;
  name_en: string;
  unit: IngredientUnit;
  category: IngredientCategory;
  /** Days a delivery keeps; omitted for goods that do not expire in practice. */
  shelfLifeDays?: number;
  packQty: number;
  pack_ar: string;
  pack_en: string;
  packCost: Baisa;
  minQty: number;
  /** Opening stock in base units (before the seeded day's sales). */
  stockQty: number;
}

type Row = [
  key: string,
  name_ar: string,
  name_en: string,
  unit: IngredientUnit,
  shelfLifeDays: number,
  packQty: number,
  pack_ar: string,
  pack_en: string,
  packCostOmr: number,
  minQty: number,
  stockQty: number,
];

const rows = (category: IngredientCategory, list: Row[]): SeedIngredient[] =>
  list.map(([key, name_ar, name_en, unit, shelfLifeDays, packQty, pack_ar, pack_en, packCostOmr, minQty, stockQty]) => ({
    key,
    name_ar,
    name_en,
    unit,
    category,
    ...(shelfLifeDays > 0 ? { shelfLifeDays } : {}),
    packQty,
    pack_ar,
    pack_en,
    packCost: omr(packCostOmr),
    minQty,
    stockQty,
  }));

export const SEED_INGREDIENTS: readonly SeedIngredient[] = [
  ...rows('dairy', [
    ['milk', 'حليب طازج', 'Fresh milk', 'ml', 6, 2000, 'عبوة 2 لتر', '2 L bottle', 1.2, 20000, 52000],
    ['oat_milk', 'حليب الشوفان', 'Oat milk', 'ml', 180, 1000, 'علبة 1 لتر', '1 L carton', 1.65, 6000, 3400],
    ['condensed_milk', 'حليب مكثف محلى', 'Sweetened condensed milk', 'g', 0, 395, 'علبة 395 غ', '395 g can', 0.52, 4000, 9480],
    ['evaporated_milk', 'حليب مبخر', 'Evaporated milk', 'ml', 0, 410, 'علبة 410 مل', '410 ml can', 0.29, 8000, 20500],
    ['cream', 'كريمة طبخ', 'Cooking cream', 'ml', 20, 1000, 'علبة 1 لتر', '1 L carton', 1.75, 4000, 11000],
    ['ghee', 'سمن', 'Ghee', 'g', 0, 1000, 'علبة 1 كجم', '1 kg tin', 3.4, 3000, 8000],
    ['cheddar', 'جبن شيدر شرائح', 'Cheddar slices', 'g', 30, 1000, 'عبوة 1 كجم', '1 kg pack', 2.9, 3000, 7000],
    ['cream_cheese', 'جبن كريمي', 'Cream cheese', 'g', 30, 1000, 'علبة 1 كجم', '1 kg tub', 3.6, 3000, 8200],
    ['mozzarella', 'جبن موزاريلا', 'Mozzarella', 'g', 21, 2000, 'كيس 2 كجم', '2 kg bag', 6.2, 4000, 10000],
    ['halloumi', 'جبن حلوم', 'Halloumi', 'g', 30, 1000, 'عبوة 1 كجم', '1 kg pack', 4.3, 3000, 2600],
    ['labneh', 'لبنة', 'Labneh', 'g', 12, 1000, 'علبة 1 كجم', '1 kg tub', 2.1, 2000, 3000],
    ['laban', 'لبن', 'Laban', 'ml', 10, 1000, 'عبوة 1 لتر', '1 L bottle', 0.48, 6000, 12000],
    ['eggs', 'بيض', 'Eggs', 'pcs', 21, 30, 'طبق 30 حبة', 'Tray of 30', 1.8, 180, 540],
    ['ice_cream', 'آيس كريم فانيلا', 'Vanilla ice cream', 'ml', 120, 5000, 'عبوة 5 لتر', '5 L tub', 6.5, 5000, 15000],
  ]),
  ...rows('meat_poultry', [
    ['chicken', 'دجاج طازج', 'Fresh chicken', 'g', 4, 10000, 'كرتون 10 كجم', '10 kg carton', 13.5, 15000, 30000],
    ['chicken_breast', 'صدور دجاج', 'Chicken breast fillet', 'g', 4, 2000, 'عبوة 2 كجم', '2 kg pack', 4.3, 8000, 24000],
    ['mutton', 'لحم ضأن', 'Mutton', 'g', 4, 1000, 'كيلوجرام', 'Kilogram', 3.7, 10000, 26000],
    ['beef', 'لحم بقري', 'Beef', 'g', 4, 1000, 'كيلوجرام', 'Kilogram', 3.1, 10000, 27000],
  ]),
  ...rows('seafood', [
    ['kingfish', 'سمك كنعد', 'Kingfish (kanad)', 'g', 3, 1000, 'كيلوجرام', 'Kilogram', 3.3, 5000, 7000],
    ['prawns', 'روبيان', 'Prawns', 'g', 90, 1000, 'كيس 1 كجم', '1 kg bag', 3.9, 3000, 7000],
  ]),
  ...rows('produce', [
    ['onion', 'بصل', 'Onions', 'g', 30, 10000, 'كيس 10 كجم', '10 kg sack', 2.3, 10000, 28000],
    ['tomato', 'طماطم', 'Tomatoes', 'g', 7, 5000, 'صندوق 5 كجم', '5 kg crate', 1.7, 8000, 21000],
    ['fries', 'بطاطس مقلية مجمدة', 'Frozen fries', 'g', 180, 2500, 'كيس 2.5 كجم', '2.5 kg bag', 2.6, 10000, 32500],
    ['lemon', 'ليمون', 'Lemons', 'g', 14, 1000, 'كيلوجرام', 'Kilogram', 0.65, 3000, 9000],
    ['mint', 'نعناع طازج', 'Fresh mint', 'g', 5, 100, 'ربطة 100 غ', '100 g bunch', 0.15, 500, 900],
    ['salad', 'خس وخضار السلطة', 'Lettuce & salad vegetables', 'g', 5, 1000, 'كيلوجرام', 'Kilogram', 0.75, 4000, 11000],
    ['orange', 'برتقال', 'Oranges', 'g', 14, 15000, 'كرتون 15 كجم', '15 kg carton', 6.8, 15000, 45000],
    ['mango_pulp', 'لب المانجو', 'Mango pulp', 'g', 365, 850, 'علبة 850 غ', '850 g can', 0.95, 5000, 3400],
    ['avocado', 'أفوكادو', 'Avocado', 'g', 6, 1000, 'كيلوجرام', 'Kilogram', 1.9, 2000, 5000],
    ['strawberry', 'فراولة مجمدة', 'Frozen strawberries', 'g', 240, 1000, 'كيس 1 كجم', '1 kg bag', 1.6, 2000, 6000],
    ['dates', 'تمر خلاص', 'Khalas dates', 'g', 180, 1000, 'علبة 1 كجم', '1 kg box', 1.5, 3000, 9000],
  ]),
  ...rows('dry_goods', [
    ['rice', 'أرز بسمتي', 'Basmati rice', 'g', 0, 20000, 'كيس 20 كجم', '20 kg bag', 14, 20000, 80000],
    ['flour', 'طحين', 'Flour', 'g', 0, 10000, 'كيس 10 كجم', '10 kg bag', 4, 10000, 40000],
    ['sugar', 'سكر', 'Sugar', 'g', 0, 10000, 'كيس 10 كجم', '10 kg bag', 3.6, 8000, 24000],
    ['oil', 'زيت طبخ', 'Cooking oil', 'ml', 0, 5000, 'عبوة 5 لتر', '5 L can', 3.6, 10000, 30000],
    ['spices', 'بهارات مشكلة', 'Mixed spices', 'g', 0, 1000, 'كيس 1 كجم', '1 kg bag', 3.2, 2000, 7000],
    ['saffron', 'زعفران', 'Saffron', 'g', 0, 5, 'علبة 5 غ', '5 g tin', 9, 20, 11],
    ['cardamom', 'هيل', 'Cardamom', 'g', 0, 250, 'كيس 250 غ', '250 g bag', 2.4, 300, 1000],
    ['fava', 'فول مدمس', 'Fava beans', 'g', 0, 400, 'علبة 400 غ', '400 g can', 0.26, 4000, 12000],
    ['chickpeas', 'حمص', 'Chickpeas', 'g', 0, 5000, 'كيس 5 كجم', '5 kg bag', 3.9, 4000, 12000],
    ['pasta', 'معكرونة', 'Pasta', 'g', 0, 500, 'كيس 500 غ', '500 g bag', 0.42, 4000, 10000],
    ['vermicelli', 'شعيرية', 'Vermicelli', 'g', 0, 400, 'كيس 400 غ', '400 g bag', 0.33, 2000, 5200],
    ['tahini', 'طحينة وصلصة الثوم', 'Tahini & garlic sauce', 'g', 60, 1000, 'علبة 1 كجم', '1 kg tub', 1.9, 3000, 9000],
    ['tomato_sauce', 'صلصة طماطم', 'Tomato sauce', 'g', 0, 2200, 'علبة 2.2 كجم', '2.2 kg tin', 1.85, 4000, 13200],
    ['honey', 'عسل', 'Honey', 'g', 0, 1000, 'عبوة 1 كجم', '1 kg jar', 3.2, 1500, 5000],
    ['chocolate', 'صوص الشوكولاتة', 'Chocolate sauce', 'g', 0, 1000, 'عبوة 1 كجم', '1 kg bottle', 3.4, 2000, 6000],
    ['syrup', 'شراب منكّه (كراميل وفانيلا)', 'Flavour syrup (caramel & vanilla)', 'ml', 0, 750, 'زجاجة 750 مل', '750 ml bottle', 2.4, 2000, 5250],
    ['halwa', 'حلوى عُمانية', 'Omani halwa', 'g', 90, 1000, 'علبة 1 كجم', '1 kg tub', 3.6, 2000, 6000],
    ['kunafa_dough', 'عجينة كنافة', 'Kunafa dough', 'g', 60, 500, 'كيس 500 غ', '500 g bag', 0.85, 2000, 5000],
    ['nuts', 'مكسرات (فستق ولوز)', 'Nuts (pistachio & almond)', 'g', 0, 1000, 'كيس 1 كجم', '1 kg bag', 7.2, 1000, 3000],
    ['water', 'مياه معبأة 500 مل', 'Bottled water 500 ml', 'pcs', 0, 24, 'كرتون 24 عبوة', 'Carton of 24', 1.1, 96, 288],
    ['soft_drink', 'مشروب غازي (علبة)', 'Soft drink can', 'pcs', 0, 24, 'كرتون 24 علبة', 'Carton of 24', 2.28, 72, 240],
  ]),
  ...rows('coffee_tea', [
    ['espresso_beans', 'حبوب إسبريسو مختصة', 'Specialty espresso beans', 'g', 0, 1000, 'كيس 1 كجم', '1 kg bag', 11, 5000, 14000],
    ['filter_beans', 'حبوب قهوة مقطرة أحادية المصدر', 'Single-origin filter beans', 'g', 0, 250, 'كيس 250 غ', '250 g bag', 3.6, 1000, 700],
    ['qahwa', 'قهوة عُمانية مطحونة', 'Omani qahwa blend', 'g', 0, 500, 'كيس 500 غ', '500 g bag', 2.6, 1500, 4000],
    ['turkish_coffee', 'قهوة تركية', 'Turkish coffee', 'g', 0, 250, 'كيس 250 غ', '250 g bag', 1.55, 500, 1500],
    ['tea', 'شاي أسود', 'Black tea', 'g', 0, 1000, 'كيس 1 كجم', '1 kg bag', 2.9, 2000, 6000],
  ]),
  ...rows('bakery', [
    ['khubz', 'خبز عربي', 'Arabic bread', 'pcs', 3, 6, 'ربطة 6 أرغفة', 'Pack of 6', 0.15, 60, 240],
    ['paratha', 'براتا مجمدة', 'Frozen paratha', 'pcs', 120, 20, 'كيس 20 حبة', 'Bag of 20', 1, 80, 240],
    ['burger_bun', 'خبز برجر', 'Burger buns', 'pcs', 4, 6, 'كيس 6 حبات', 'Bag of 6', 0.42, 36, 108],
    ['samoon', 'خبز صمون', 'Samoon rolls', 'pcs', 3, 10, 'كيس 10 حبات', 'Bag of 10', 0.4, 50, 150],
    ['tortilla', 'خبز تورتيلا', 'Tortilla wraps', 'pcs', 30, 12, 'كيس 12 حبة', 'Bag of 12', 0.78, 48, 144],
    ['toast', 'خبز توست', 'Toast bread', 'pcs', 5, 20, 'كيس 20 شريحة', 'Loaf of 20 slices', 0.4, 60, 200],
  ]),
  ...rows('packaging', [
    ['cup_cold', 'كوب بلاستيكي مع غطاء', 'Cold cup with lid', 'pcs', 0, 50, 'ربطة 50 كوباً', 'Sleeve of 50', 1.9, 300, 900],
    ['wrap_paper', 'ورق تغليف السندويشات', 'Sandwich wrap paper', 'pcs', 0, 500, 'رزمة 500 ورقة', 'Ream of 500', 3.75, 500, 2000],
  ]),
];

/** Stable id of a seeded ingredient. */
export const ingredientId = (key: string): string => `ing_${key}`;
