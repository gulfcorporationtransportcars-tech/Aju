/** Shared fixtures for the restaurant data-layer tests: a tiny, hand-costed café and the demo staff. */
import { GENESIS_HASH, useAudit, type AuditEntry } from '@/core/audit';
import { DEMO_ACCOUNTS, login, ROLES, useAuth, type Role } from '@/core/auth';
import { useLedger, type LedgerEntry } from '@/core/ledger';
import { useNumbering } from '@/core/numbering';
import { useSettings } from '@/core/settings';
import type { Baisa, ISODate, Result } from '@/core/types';
import {
  addLine,
  BRANCH1_ID,
  emptyRestaurantData,
  getRestaurant,
  openOrder,
  openShift,
  sendToKitchen,
  useRestaurant,
  type AddLineInput,
  type DiningTable,
  type Order,
  type RestaurantData,
  type Shift,
  type StockBatch,
} from '..';

export const MANAGER_PIN = '1234';

/** Unwrap a successful `Result` or fail the test with the error code. */
export function must<T>(result: Result<T, string>): T {
  if (!result.ok) throw new Error(`expected success, got error "${result.error}"`);
  return result.value;
}

/** The error code of a failed `Result` (fails the test when it succeeded). */
export function errorOf(result: Result<unknown, string>): string {
  if (result.ok) throw new Error('expected an error, got success');
  return result.error;
}

/** Sign in one of the seeded demo users by role. */
export function signIn(role: Role): void {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role);
  if (!account) throw new Error(`no demo account for ${role}`);
  useAuth.setState({ session: null });
  must(login(ROLES[role].workspace === 'group' ? 'restaurant' : ROLES[role].workspace, account.employeeId, account.password));
}

export function signOut(): void {
  useAuth.setState({ session: null });
}

export const T = (n: number) => `BR1-T${n}`;

const table = (n: number, x: number): DiningTable => ({ id: T(n), label: `T${n}`, seats: 4, zone: 'indoor', x, y: 10, w: 15, h: 15, shape: 'rect' });

/**
 * A tiny café with round numbers:
 *
 * | item    | price                    | station | recipe (cost)                               |
 * | ------- | ------------------------ | ------- | ------------------------------------------- |
 * | biryani | 2.200                    | kitchen | chicken 320 g → 0.432, needs a spice level  |
 * | cake    | 2.000                    | kitchen | flour 100 g + 2 eggs → 0.160                 |
 * | latte   | regular 1.500 / large 1.800 | barista | beans 18 g + milk 200 / 280 ml → 0.318 / 0.366 |
 * | karak   | 0.300                    | barista | milk 45 ml → 0.027                           |
 * | water   | 0.200 (not vatable)      | barista | no recipe                                    |
 *
 * Modifiers: spice (exactly one: mild / hot), extras (up to two: extra shot +0.300 with 9 g beans, cheese +0.200).
 */
export function tinyCafe(): RestaurantData {
  return {
    ...emptyRestaurantData(),
    branches: [
      {
        id: BRANCH1_ID,
        name_ar: 'فرع الموالح',
        name_en: 'Mawaleh branch',
        address_ar: 'الموالح الجنوبية',
        address_en: 'South Al Mawaleh',
        licenseNo: 'L3326069',
        activityCode: '561007',
        receiptFooter_ar: 'شكراً',
        receiptFooter_en: 'Thank you',
        tables: [table(1, 5), table(2, 25), table(3, 45), table(4, 65)],
        active: true,
        createdAt: new Date(0).toISOString(),
      },
    ],
    deliveryChannels: [
      { id: 'talabat', name_ar: 'طلبات', name_en: 'Talabat', settlement: 'app', commissionPct: 25, active: true },
      { id: 'akeed', name_ar: 'أكيد', name_en: 'Akeed', settlement: 'app', commissionPct: 20, active: false },
      { id: 'own_driver', name_ar: 'سائق المطعم', name_en: 'Own driver', settlement: 'direct', commissionPct: 0, active: true },
    ],
    categories: [
      { id: 'cat_food', name_ar: 'أطباق', name_en: 'Food', station: 'kitchen', revenueClass: 'food', sortOrder: 1, active: true },
      { id: 'cat_drinks', name_ar: 'مشروبات', name_en: 'Drinks', station: 'barista', revenueClass: 'beverage', sortOrder: 2, active: true },
    ],
    modifierGroups: [
      {
        id: 'mod_spice',
        name_ar: 'درجة الحرارة',
        name_en: 'Spice level',
        min: 1,
        max: 1,
        options: [
          { id: 'opt_mild', name_ar: 'خفيف', name_en: 'Mild', price: 0 },
          { id: 'opt_hot', name_ar: 'حار', name_en: 'Hot', price: 0 },
        ],
      },
      {
        id: 'mod_extras',
        name_ar: 'إضافات',
        name_en: 'Extras',
        min: 0,
        max: 2,
        options: [
          { id: 'opt_shot', name_ar: 'جرعة إضافية', name_en: 'Extra shot', price: 300, recipe: [{ ingredientId: 'ing_beans', qty: 9 }] },
          { id: 'opt_cheese', name_ar: 'جبن', name_en: 'Cheese', price: 200 },
          { id: 'opt_syrup', name_ar: 'شراب', name_en: 'Syrup', price: 100 },
        ],
      },
    ],
    items: [
      item('biryani', 'cat_food', 'برياني دجاج', 'Chicken biryani', 2200, 'kitchen', 14, ['mod_spice']),
      item('cake', 'cat_food', 'كيكة', 'Cake', 2000, 'kitchen', 5, []),
      {
        ...item('latte', 'cat_drinks', 'لاتيه', 'Latte', 1500, 'barista', 4, ['mod_extras']),
        sizes: [
          { id: 'regular', name_ar: 'عادي', name_en: 'Regular', price: 1500 },
          { id: 'large', name_ar: 'كبير', name_en: 'Large', price: 1800 },
        ],
        defaultSizeId: 'regular',
      },
      item('karak', 'cat_drinks', 'كرك', 'Karak', 300, 'barista', 3, []),
      { ...item('water', 'cat_drinks', 'ماء', 'Water', 200, 'barista', 1, []), vatable: false },
    ],
    recipes: [
      { itemId: 'biryani', sizeId: null, lines: [{ ingredientId: 'ing_chicken', qty: 320 }] },
      {
        itemId: 'cake',
        sizeId: null,
        lines: [
          { ingredientId: 'ing_flour', qty: 100 },
          { ingredientId: 'ing_eggs', qty: 2 },
        ],
      },
      {
        itemId: 'latte',
        sizeId: null,
        lines: [
          { ingredientId: 'ing_beans', qty: 18 },
          { ingredientId: 'ing_milk', qty: 200 },
        ],
      },
      {
        itemId: 'latte',
        sizeId: 'large',
        lines: [
          { ingredientId: 'ing_beans', qty: 18 },
          { ingredientId: 'ing_milk', qty: 280 },
        ],
      },
      { itemId: 'karak', sizeId: null, lines: [{ ingredientId: 'ing_milk', qty: 45 }] },
    ],
    ingredients: [
      ingredient('ing_flour', 'طحين', 'Flour', 'g', 'dry_goods', 10000),
      ingredient('ing_eggs', 'بيض', 'Eggs', 'pcs', 'dairy', 30, 21),
      ingredient('ing_milk', 'حليب', 'Milk', 'ml', 'dairy', 2000, 6),
      ingredient('ing_beans', 'حبوب قهوة', 'Coffee beans', 'g', 'coffee_tea', 1000),
      ingredient('ing_chicken', 'دجاج', 'Chicken', 'g', 'meat_poultry', 10000, 4),
    ],
    stock: [
      stock('ing_flour', 400, 20000, 5000),
      stock('ing_eggs', 60_000, 120, 60),
      stock('ing_milk', 600, 10000, 4000),
      stock('ing_beans', 11_000, 3000, 1000),
      stock('ing_chicken', 1350, 20000, 5000),
    ],
  };
}

function item(id: string, categoryId: string, name_ar: string, name_en: string, price: Baisa, station: 'kitchen' | 'barista', prepMinutes: number, modifierGroupIds: string[]) {
  return {
    id,
    categoryId,
    name_ar,
    name_en,
    description_ar: '',
    description_en: '',
    price,
    modifierGroupIds,
    station,
    prepMinutes,
    available: true,
    vatable: true,
    sortOrder: 1,
  };
}

function ingredient(id: string, name_ar: string, name_en: string, unit: 'g' | 'ml' | 'pcs', category: RestaurantData['ingredients'][number]['category'], packQty: number, shelfLifeDays?: number) {
  return {
    id,
    name_ar,
    name_en,
    unit,
    category,
    perishable: shelfLifeDays !== undefined,
    ...(shelfLifeDays !== undefined ? { shelfLifeDays } : {}),
    packQty,
    pack_ar: 'عبوة',
    pack_en: 'Pack',
    active: true,
  };
}

function stock(ingredientId: string, costMilli: number, stockQty: number, minQty: number) {
  return { branchId: BRANCH1_ID, ingredientId, stockQty, minQty, costMilli, batches: [{ id: `${ingredientId}_b1`, qty: stockQty, receivedAt: '2020-01-01' }] };
}

/** The tiny café, empty ledger / audit / sequences, 5% VAT with inclusive menu prices, manager signed in. */
export function resetAll(): void {
  useRestaurant.setState(tinyCafe(), true);
  useLedger.setState({ entries: [], seededKeys: [] });
  useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] });
  useNumbering.setState({ counters: {} });
  useSettings.setState({ vatEnabled: true, vatRatePct: 5, menuPricesIncludeVat: true });
  signIn('restaurant_manager');
}

export const data = (): RestaurantData => getRestaurant();
export const orderById = (id: string): Order => {
  const order = data().orders.find((o) => o.id === id);
  if (!order) throw new Error(`order ${id} not found`);
  return order;
};
export const shiftById = (id: string): Shift => data().shifts.find((s) => s.id === id)!;
export const stockOf = (ingredientId: string) => data().stock.find((s) => s.ingredientId === ingredientId && s.branchId === BRANCH1_ID)!;

/** Replace the lots of an ingredient (and its stock quantity with their sum). */
export function setLots(ingredientId: string, lots: { qty: number; receivedAt?: ISODate; expiryDate?: ISODate }[]): void {
  const batches: StockBatch[] = lots.map((lot, i) => ({
    id: `${ingredientId}_lot${i + 1}`,
    qty: lot.qty,
    receivedAt: lot.receivedAt ?? '2020-01-01',
    ...(lot.expiryDate ? { expiryDate: lot.expiryDate } : {}),
  }));
  useRestaurant.setState({
    stock: data().stock.map((s) => (s.ingredientId === ingredientId ? { ...s, stockQty: batches.reduce((sum, b) => sum + b.qty, 0), batches } : s)),
  });
}

export const ledger = (): LedgerEntry[] => useLedger.getState().entries;
export const ledgerByRef = (ref: string): LedgerEntry[] => ledger().filter((entry) => entry.ref === ref);
export const audits = (): AuditEntry[] => useAudit.getState().entries;
export const lastAudit = (): AuditEntry => audits()[audits().length - 1]!;

/** Sum of a category's net amounts in the ledger. */
export const ledgerTotal = (category: string): Baisa => ledger().filter((e) => e.category === category).reduce((sum, e) => sum + e.amount, 0);

/** Open a dine-in order on a table with the given lines (not sent). */
export function dineIn(tableNo: number, lines: AddLineInput[] = [], guests = 2): Order {
  const order = must(openOrder({ mode: 'dine_in', tableId: T(tableNo), guests }));
  for (const line of lines) must(addLine(order.id, line));
  return orderById(order.id);
}

/** Open a takeaway order with the given lines (not sent). */
export function takeaway(lines: AddLineInput[] = []): Order {
  const order = must(openOrder({ mode: 'takeaway' }));
  for (const line of lines) must(addLine(order.id, line));
  return orderById(order.id);
}

/** Open a shift with a 50.000 float as the signed-in user. */
export function shiftOpen(openingFloat: Baisa = 50_000): Shift {
  return must(openShift({ openingFloat }));
}

/** Fire an order to the kitchen and return its batch id. */
export function fire(orderId: string): string {
  return must(sendToKitchen(orderId)).batchId;
}

export const BIRYANI: AddLineInput = { itemId: 'biryani', modifierOptionIds: ['opt_mild'] };
export const LATTE: AddLineInput = { itemId: 'latte' };
export const KARAK: AddLineInput = { itemId: 'karak' };
export const CAKE: AddLineInput = { itemId: 'cake' };
export const WATER: AddLineInput = { itemId: 'water' };

const MONEY_KEYS = new Set([
  'price',
  'unitPrice',
  'amount',
  'tendered',
  'change',
  'subtotal',
  'discount',
  'taxable',
  'exempt',
  'vat',
  'total',
  'gross',
  'discountGross',
  'cogs',
  'commission',
  'cost',
  'packCost',
  'net',
  'openingFloat',
  'countedCash',
  'expectedCash',
  'variance',
  'grossSales',
  'discounts',
  'netSales',
  'cash',
  'card',
  'delivery_app',
  'cashDrops',
  'payIns',
  'payOuts',
  'averageTicket',
  'cashSales',
  'cashRefunds',
  'costMilli',
]);

/** Paths of every money field in a value that is not an integer. */
export function nonIntegerMoney(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((entry, index) => nonIntegerMoney(entry, `${path}[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => {
      const childPath = path ? `${path}.${key}` : key;
      if (MONEY_KEYS.has(key) && typeof child === 'number') return Number.isInteger(child) ? [] : [childPath];
      return nonIntegerMoney(child, childPath);
    });
  }
  return [];
}
