/**
 * Demo data of the Restaurants & Cafés sector, generated relative to "now".
 *
 * `baseRestaurantData()` is the pre-configured Branch 1 (South Al Mawaleh,
 * licence L3326069, activity 561007) with the menu, modifiers, recipes and
 * ingredient catalogue and no transactions — what a live deployment starts
 * from. `buildRestaurantSeed(now)` adds a working day on top of it by
 * replaying the store's own rules (`rules/`) with a historical clock and the
 * demo staff: supplier deliveries and wastage of the past weeks, yesterday's
 * closed shift, today's open shift with its receipts, and the tables, tickets
 * and orders that are live right now. Orders, stock, shift and ledger
 * postings are therefore consistent by construction.
 */
import type { AuditEvent } from '@/core/audit';
import { DEMO_ACCOUNTS } from '@/core/auth/seed';
import { BRANCHES, MUSCAT_BRANCH_ID } from '@/core/company';
import { addDays, addMonths, atOmanTime, endOfMonth, fiscalYearOf, monthKey, omanHour, toOmanDate } from '@/core/date';
import { buildMonthlyBaseline, type LedgerInput } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import { formatOMR, omr, percentOf } from '@/core/money';
import { formatDocNumber } from '@/core/numbering';
import type { Baisa, ISODate, Result } from '@/core/types';
import {
  basketLineIds,
  buildSeedHistory,
  drawBasket,
  drawChannel,
  drawMode,
  drawPartySize,
  expectedOrders,
  SEED_COMMISSION_PCT,
  SEED_HISTORY_DAYS,
  SEED_VAT_PCT,
  type BasketLine,
  type SeedDayLedger,
} from './history';
import { ingredientId, SEED_INGREDIENTS } from './ingredients.seed';
import { LEDGER, REF_TYPES, SECTOR } from './ledger';
import { itemId, optionId, SEED_CATEGORIES, SEED_MODIFIER_GROUPS, seedMenuItems, seedRecipes } from './menu.seed';
import { computeOrderTotals, costMilliFromPack, quickCashOptions } from './pricing';
import { addComplianceDoc } from './rules/admin';
import { logWastage, receiveRestock } from './rules/inventory';
import { bumpTicket, serveTicket, startLines } from './rules/kds';
import { addLine, applyDiscount, markBillPrinted, openOrder, payOrder, sendToKitchen, splitOrderEvenly, voidLine, voidOrder } from './rules/pos';
import { addCashMovement, openShift } from './rules/shift';
import { expectedCash } from './shiftcalc';
import { Tx, type Actor, type TxEnv } from './tx';
import {
  ORDER_MODES,
  type BranchConfig,
  type ComplianceDocType,
  type DaySales,
  type DeliveryChannel,
  type DeliveryChannelConfig,
  type DiningTable,
  type ModeTotals,
  type Order,
  type OrderMode,
  type PaymentInput,
  type RestaurantData,
  type Shift,
  type Station,
  type StockBatch,
  type StockItem,
  type VatMode,
  type WastageReason,
  type ZReport,
} from './types';

/** VAT mode the demo documents are generated with: the standard rate, menu prices inclusive. */
export const SEED_VAT: VatMode = { vatEnabled: true, ratePct: SEED_VAT_PCT, menuPricesIncludeVat: true };

/** Branch 1 — South Al Mawaleh, Al Seeb. */
export const BRANCH1_ID = MUSCAT_BRANCH_ID;

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Time of day (ms after Oman midnight) from which the seeded open shift is the 06:30 day shift. */
const DAY_SHIFT_SEEDED_FROM = 514 * MINUTE;
const OMAN_OFFSET = 4 * 3_600_000;

/* -------------------------------------------------------------------------- */
/*  Base configuration                                                        */
/* -------------------------------------------------------------------------- */

const tableId = (label: string) => `BR1-${label}`;

function branch1Tables(): DiningTable[] {
  const table = (label: string, seats: number, zone: DiningTable['zone'], x: number, y: number, w: number, h: number, shape: DiningTable['shape'] = 'rect'): DiningTable => ({
    id: tableId(label),
    label,
    seats,
    zone,
    x,
    y,
    w,
    h,
    shape,
  });
  return [
    // Indoor hall: two rows of four.
    table('T1', 2, 'indoor', 4, 6, 10, 14, 'round'),
    table('T2', 4, 'indoor', 19, 6, 13, 14),
    table('T3', 4, 'indoor', 36, 6, 13, 14),
    table('T4', 4, 'indoor', 53, 6, 13, 14),
    table('T5', 2, 'indoor', 4, 30, 10, 14, 'round'),
    table('T6', 4, 'indoor', 19, 30, 13, 14),
    table('T7', 4, 'indoor', 36, 30, 13, 14),
    table('T8', 6, 'indoor', 53, 30, 13, 18),
    // Family section: screened booths along the far wall.
    table('F1', 6, 'family', 72, 4, 12, 20),
    table('F2', 6, 'family', 86, 4, 12, 20),
    table('F3', 8, 'family', 72, 30, 12, 22),
    table('F4', 8, 'family', 86, 30, 12, 22),
    // Terrace along the street front.
    table('O1', 2, 'terrace', 6, 74, 11, 16, 'round'),
    table('O2', 4, 'terrace', 26, 74, 13, 16),
    table('O3', 4, 'terrace', 47, 74, 13, 16),
    table('O4', 2, 'terrace', 68, 74, 11, 16, 'round'),
  ];
}

function branch1(): BranchConfig {
  const company = BRANCHES.find((b) => b.id === BRANCH1_ID)!;
  return {
    id: company.id,
    name_ar: company.name_ar,
    name_en: company.name_en,
    address_ar: company.address_ar,
    address_en: company.address_en,
    phone: '+968 7120 9583',
    licenseNo: company.license ?? 'L3326069',
    activityCode: company.activityCode ?? '561007',
    receiptFooter_ar: 'شكراً لزيارتكم، نسعد بخدمتكم دائماً',
    receiptFooter_en: 'Thank you for your visit. See you again soon.',
    tables: branch1Tables(),
    active: true,
    // Configuration, not an event: the Unix epoch marks it as built in.
    createdAt: new Date(0).toISOString(),
  };
}

const DELIVERY_CHANNEL_SEED: readonly DeliveryChannelConfig[] = [
  { id: 'talabat', name_ar: 'طلبات', name_en: 'Talabat', settlement: 'app', commissionPct: SEED_COMMISSION_PCT.talabat, active: true },
  { id: 'akeed', name_ar: 'أكيد', name_en: 'Akeed', settlement: 'app', commissionPct: SEED_COMMISSION_PCT.akeed, active: true },
  { id: 'own_driver', name_ar: 'سائق المطعم', name_en: 'Own driver', settlement: 'direct', commissionPct: SEED_COMMISSION_PCT.own_driver, active: true },
];

/** A store with no records at all — `useRestaurant.setState(emptyRestaurantData(), true)` resets the store in tests. */
export function emptyRestaurantData(): RestaurantData {
  return {
    seededOn: null,
    branches: [],
    activeBranchId: BRANCH1_ID,
    deliveryChannels: [],
    categories: [],
    modifierGroups: [],
    items: [],
    recipes: [],
    ingredients: [],
    stock: [],
    orders: [],
    shifts: [],
    wastage: [],
    restocks: [],
    compliance: [],
    ticketCounters: {},
    archive: [],
    seedHistory: [],
  };
}

/**
 * Branch 1 pre-configured and ready to trade: floor plan, delivery channels,
 * the six menu categories, the menu with its modifiers and recipes, and the
 * ingredient catalogue with cost rates and reorder points but nothing on the
 * shelves. No orders, shifts or documents.
 */
export function baseRestaurantData(): RestaurantData {
  return {
    ...emptyRestaurantData(),
    branches: [branch1()],
    deliveryChannels: DELIVERY_CHANNEL_SEED.map((c) => ({ ...c })),
    categories: SEED_CATEGORIES.map((c) => ({ ...c })),
    modifierGroups: SEED_MODIFIER_GROUPS.map((g) => ({ ...g, options: g.options.map((o) => ({ ...o })) })),
    items: seedMenuItems(),
    recipes: seedRecipes(),
    ingredients: SEED_INGREDIENTS.map((seed) => ({
      id: ingredientId(seed.key),
      name_ar: seed.name_ar,
      name_en: seed.name_en,
      unit: seed.unit,
      category: seed.category,
      perishable: seed.shelfLifeDays !== undefined && seed.shelfLifeDays <= 30,
      ...(seed.shelfLifeDays !== undefined ? { shelfLifeDays: seed.shelfLifeDays } : {}),
      packQty: seed.packQty,
      pack_ar: seed.pack_ar,
      pack_en: seed.pack_en,
      active: true,
    })),
    stock: SEED_INGREDIENTS.map((seed) => ({
      branchId: BRANCH1_ID,
      ingredientId: ingredientId(seed.key),
      stockQty: 0,
      minQty: seed.minQty,
      costMilli: costMilliFromPack(seed.packCost, seed.packQty),
      batches: [],
    })),
  };
}

/**
 * What a live deployment starts from: Branch 1 with its floor plan and the delivery channels, and an empty menu —
 * no categories, items, add-ons, recipes or ingredients. The café builds its own menu (Menu) and ingredient
 * catalogue with recipes (Inventory) before its first sale.
 */
export function liveRestaurantData(): RestaurantData {
  return {
    ...emptyRestaurantData(),
    branches: [branch1()],
    deliveryChannels: DELIVERY_CHANNEL_SEED.map((c) => ({ ...c })),
  };
}

/* -------------------------------------------------------------------------- */
/*  Staff                                                                     */
/* -------------------------------------------------------------------------- */

function staff(employeeId: string): Actor {
  const account = DEMO_ACCOUNTS.find((a) => a.employeeId === employeeId);
  if (!account) throw new Error(`restaurant seed: no demo account ${employeeId}`);
  return { id: account.employeeId, role: account.role, name_en: account.name_en, name_ar: account.name_ar };
}

const MANAGER_PIN = DEMO_ACCOUNTS.find((a) => a.employeeId === 'RC-3001')?.pin ?? '';

/**
 * Reasons the demo staff typed at the till — in Arabic, as they would. A typed
 * reason is stored as it was keyed; the English wording is only used to keep
 * the English summaries of the seeded audit entries readable.
 */
const TYPED = {
  regularGuest: { ar: 'خصم زبون دائم باعتماد المدير', en: 'regular guest, approved by the manager' },
  changedMind: { ar: 'الزبون غيّر رأيه بعد الطلب', en: 'the guest changed their mind after ordering' },
  leftBeforePickup: { ar: 'الزبون غادر قبل استلام الطلب', en: 'the guest left before collecting the order' },
  wrongOrder: { ar: 'طلب خاطئ، استُرد المبلغ للزبون', en: 'wrong order, the guest was refunded' },
  cancelledFries: { ar: 'الزبون ألغى البطاطس', en: 'the guest cancelled the fries' },
  safeDrop: { ar: 'إيداع في خزنة المدير', en: "drop to the manager's safe" },
} as const;

/* -------------------------------------------------------------------------- */
/*  Opening stock                                                             */
/* -------------------------------------------------------------------------- */

/** Lots with a hand-picked age: `[share of the stock, received days ago, expires in days]`. */
const SCENARIO_LOTS: Record<string, readonly (readonly [number, number, number])[]> = {
  // Expiring within three days.
  kingfish: [
    [0.4, 2, 1],
    [0.6, 0, 3],
  ],
  mint: [
    [0.45, 3, 2],
    [0.55, 1, 4],
  ],
  labneh: [
    [0.4, 10, 2],
    [0.6, 3, 9],
  ],
  chicken: [
    [0.4, 2, 2],
    [0.6, 0, 4],
  ],
  khubz: [[1, 0, 3]],
  samoon: [[1, 0, 3]],
  // One lot already past its date, waiting to be discarded.
  laban: [
    [0.25, 11, -1],
    [0.75, 3, 7],
  ],
  chicken_breast: [[1, 0, 4]],
  mutton: [[1, 0, 4]],
  beef: [[1, 0, 4]],
  burger_bun: [[1, 0, 4]],
  salad: [[1, 0, 5]],
  toast: [[1, 0, 5]],
};

function openingStock(today: ISODate): StockItem[] {
  return SEED_INGREDIENTS.map((seed) => {
    const id = ingredientId(seed.key);
    const lots: StockBatch[] = [];
    const lot = (n: number, qty: number, receivedDaysAgo: number, expiresInDays?: number) => {
      const batch: StockBatch = { id: `bat_${seed.key}_${n}`, qty, receivedAt: addDays(today, -receivedDaysAgo) };
      if (expiresInDays !== undefined) batch.expiryDate = addDays(today, expiresInDays);
      lots.push(batch);
    };
    const scenario = SCENARIO_LOTS[seed.key];
    if (scenario) {
      let left = seed.stockQty;
      scenario.forEach(([share, received, expires], i) => {
        const qty = i === scenario.length - 1 ? left : Math.round(seed.stockQty * share);
        left -= qty;
        lot(i + 1, qty, received, expires);
      });
    } else if (seed.shelfLifeDays === undefined) {
      lot(1, seed.stockQty, 9);
    } else {
      // Two lots: an older one a third of the way through its life and a fresh one.
      const older = Math.max(1, Math.floor(seed.shelfLifeDays / 3));
      const olderQty = Math.round(seed.stockQty * 0.4);
      lot(1, olderQty, older, seed.shelfLifeDays - older);
      lot(2, seed.stockQty - olderQty, 1, seed.shelfLifeDays - 1);
    }
    return {
      branchId: BRANCH1_ID,
      ingredientId: id,
      stockQty: seed.stockQty,
      minQty: seed.minQty,
      costMilli: costMilliFromPack(seed.packCost, seed.packQty),
      batches: lots,
    };
  });
}

/* -------------------------------------------------------------------------- */
/*  Scripted history: deliveries, wastage, compliance                         */
/* -------------------------------------------------------------------------- */

interface SeedRestock {
  daysAgo: number;
  supplier: { ar: string; en: string };
  invoiceNo: string;
  /** `[ingredient key, packs]` */
  lines: readonly (readonly [string, number])[];
  paid: false | 'cash' | 'bank_transfer' | 'cheque';
}

const SEED_RESTOCKS: readonly SeedRestock[] = [
  {
    daysAgo: 19,
    supplier: { ar: 'مؤسسة الخوير للمواد الغذائية', en: 'Al Khuwair Foodstuff Est.' },
    invoiceNo: 'KF-20418',
    lines: [
      ['rice', 4],
      ['flour', 3],
      ['sugar', 2],
      ['oil', 4],
      ['tomato_sauce', 6],
      ['pasta', 20],
      ['fava', 30],
      ['saffron', 2],
      ['mango_pulp', 6],
    ],
    paid: 'bank_transfer',
  },
  {
    daysAgo: 15,
    supplier: { ar: 'مزارع الباطنة للألبان', en: 'Al Batinah Dairy Farms' },
    invoiceNo: 'BD-77120',
    lines: [
      ['milk', 24],
      ['cream', 8],
      ['labneh', 4],
      ['laban', 12],
      ['eggs', 12],
      ['cream_cheese', 6],
      ['oat_milk', 6],
      ['halloumi', 3],
    ],
    paid: 'cash',
  },
  {
    daysAgo: 12,
    supplier: { ar: 'محمصة نزوى للقهوة المختصة', en: 'Nizwa Specialty Coffee Roasters' },
    invoiceNo: 'NR-1093',
    lines: [
      ['espresso_beans', 10],
      ['qahwa', 6],
      ['turkish_coffee', 4],
      ['filter_beans', 4],
    ],
    paid: 'bank_transfer',
  },
  {
    daysAgo: 9,
    supplier: { ar: 'الرسيل لمواد التعبئة والتغليف', en: 'Rusayl Packaging Supplies' },
    invoiceNo: 'RP-5561',
    lines: [
      ['cup_cold', 20],
      ['wrap_paper', 4],
    ],
    paid: 'cheque',
  },
  {
    daysAgo: 6,
    supplier: { ar: 'الموالح للخضار والفواكه', en: 'Al Mawaleh Fruits & Vegetables' },
    invoiceNo: 'MV-30877',
    lines: [
      ['onion', 3],
      ['tomato', 5],
      ['lemon', 8],
      ['orange', 3],
      ['salad', 10],
      ['mint', 12],
      ['avocado', 5],
    ],
    paid: 'cash',
  },
  {
    daysAgo: 4,
    supplier: { ar: 'أسماك مطرح الطازجة', en: 'Muttrah Fresh Fish' },
    invoiceNo: 'MF-2204',
    lines: [
      ['kingfish', 9],
      ['prawns', 6],
    ],
    paid: 'cash',
  },
  {
    daysAgo: 2,
    supplier: { ar: 'ملحمة السيب الحديثة', en: 'Seeb Modern Butchery' },
    invoiceNo: 'SB-11846',
    lines: [
      ['chicken', 4],
      ['chicken_breast', 12],
      ['mutton', 24],
      ['beef', 26],
    ],
    paid: false,
  },
  {
    daysAgo: 1,
    supplier: { ar: 'مزارع الباطنة للألبان', en: 'Al Batinah Dairy Farms' },
    invoiceNo: 'BD-77391',
    lines: [
      ['milk', 20],
      ['mozzarella', 4],
      ['cheddar', 5],
      ['eggs', 10],
    ],
    paid: false,
  },
];

interface SeedWaste {
  /** Ingredient key, or `item:<seed item key>` for a prepared dish. */
  target: string;
  qty: number;
  reason: WastageReason;
  note?: string;
  by: 'chef' | 'barista' | 'manager';
}

/** Typical wastage events, cycled over the last fourteen days. */
const SEED_WASTE: readonly SeedWaste[] = [
  { target: 'milk', qty: 6000, reason: 'expired', by: 'barista' },
  { target: 'item:chicken_biryani', qty: 8, reason: 'overcooked', note: 'قاع القدر احترق', by: 'chef' },
  { target: 'tomato', qty: 4000, reason: 'spoiled', by: 'chef' },
  { target: 'item:latte', qty: 3, reason: 'returned', note: 'Wrong milk, remade', by: 'barista' },
  { target: 'kingfish', qty: 2200, reason: 'spoiled', note: 'لم تُحفظ في الثلج', by: 'chef' },
  { target: 'salad', qty: 3000, reason: 'spoiled', by: 'chef' },
  { target: 'item:chicken_shawarma', qty: 10, reason: 'staff_meal', by: 'manager' },
  { target: 'eggs', qty: 30, reason: 'dropped', note: 'طبق سقط عند الاستلام', by: 'chef' },
  { target: 'item:karak', qty: 14, reason: 'staff_meal', by: 'barista' },
  { target: 'mint', qty: 400, reason: 'expired', by: 'barista' },
  { target: 'item:kunafa', qty: 5, reason: 'overcooked', by: 'chef' },
  { target: 'chicken', qty: 6000, reason: 'expired', note: 'تجاوز تاريخ الصلاحية', by: 'chef' },
  { target: 'item:beef_burger', qty: 2, reason: 'returned', note: 'Customer asked for well done', by: 'chef' },
  { target: 'khubz', qty: 36, reason: 'expired', by: 'chef' },
  { target: 'cream', qty: 3000, reason: 'expired', by: 'barista' },
  { target: 'item:mutton_shuwa', qty: 2, reason: 'dropped', by: 'chef' },
  { target: 'item:chicken_mandi', qty: 6, reason: 'staff_meal', by: 'manager' },
  { target: 'avocado', qty: 1800, reason: 'spoiled', by: 'barista' },
  { target: 'rice', qty: 5000, reason: 'overcooked', note: 'قدر أرز كامل', by: 'chef' },
  { target: 'item:iced_spanish_latte', qty: 2, reason: 'dropped', by: 'barista' },
  { target: 'laban', qty: 6000, reason: 'expired', by: 'barista' },
  { target: 'mutton', qty: 2600, reason: 'spoiled', note: 'عطل في الثلاجة ليلاً', by: 'chef' },
  { target: 'burger_bun', qty: 18, reason: 'expired', by: 'chef' },
  { target: 'item:luqaimat', qty: 4, reason: 'overcooked', by: 'chef' },
  { target: 'espresso_beans', qty: 120, reason: 'other', note: 'معايرة مطحنة الإسبريسو بعد تغيير المحصول', by: 'barista' },
];

interface SeedCompliance {
  type: ComplianceDocType;
  title_ar: string;
  title_en: string;
  number: string;
  expiresInDays: number;
  termMonths: number;
  holderId?: string;
  notes?: string;
}

function complianceSeed(): SeedCompliance[] {
  const healthCard = (employeeId: string, number: string, expiresInDays: number): SeedCompliance => {
    const person = staff(employeeId);
    return {
      type: 'health_card',
      title_ar: `بطاقة صحية: ${person.name_ar}`,
      title_en: `Health card: ${person.name_en}`,
      number,
      expiresInDays,
      termMonths: 12,
      holderId: employeeId,
    };
  };
  return [
    {
      type: 'municipal_license',
      title_ar: 'ترخيص بلدية مسقط',
      title_en: 'Muscat Municipality licence',
      number: 'L3326069',
      expiresInDays: 40,
      termMonths: 12,
      notes: 'النشاط 561007، الموالح الجنوبية، ولاية السيب',
    },
    {
      type: 'tenancy_contract',
      title_ar: 'عقد إيجار المحل في الموالح الجنوبية',
      title_en: 'Shop tenancy contract, South Al Mawaleh',
      number: 'TC-46442634',
      expiresInDays: 75,
      termMonths: 12,
      notes: 'موثّق لدى بلدية مسقط',
    },
    {
      type: 'civil_defense',
      title_ar: 'شهادة هيئة الدفاع المدني والإسعاف',
      title_en: 'Civil Defence & Ambulance Authority certificate',
      number: 'CDAA-2291-46',
      expiresInDays: 162,
      termMonths: 12,
    },
    {
      type: 'pest_control',
      title_ar: 'عقد مكافحة الحشرات والقوارض',
      title_en: 'Pest-control service contract',
      number: 'PC-0912',
      expiresInDays: 112,
      termMonths: 6,
    },
    {
      type: 'food_safety_certificate',
      title_ar: 'شهادة سلامة الغذاء',
      title_en: 'Food safety certificate',
      number: 'FSC-58231',
      expiresInDays: 204,
      termMonths: 12,
    },
    {
      type: 'signboard_license',
      title_ar: 'ترخيص اللوحة الإعلانية',
      title_en: 'Signboard licence',
      number: 'SB-771204',
      expiresInDays: 291,
      termMonths: 12,
    },
    healthCard('RC-3001', 'HC-118204', 212),
    healthCard('RC-3002', 'HC-118377', 128),
    healthCard('RC-3003', 'HC-109852', -6),
    healthCard('RC-3004', 'HC-121046', 5),
    healthCard('RC-3005', 'HC-120733', 24),
  ];
}

/* -------------------------------------------------------------------------- */
/*  Small data pools                                                          */
/* -------------------------------------------------------------------------- */

const GUEST_NAMES: readonly string[] = [
  'أحمد',
  'سالم',
  'خالد',
  'مريم',
  'فاطمة',
  'يوسف',
  'هلال',
  'عائشة',
  'سعيد',
  'نور',
  'Rahul',
  'ماجد',
  'Sara',
  'حمد',
  'زينب',
  'ناصر',
];
const CARS: readonly (readonly [string, string])[] = [
  ['لاندكروزر أبيض', 'White Land Cruiser'],
  ['نيسان باترول أسود', 'Black Nissan Patrol'],
  ['تويوتا كامري فضي', 'Silver Toyota Camry'],
  ['لكزس رمادي', 'Grey Lexus'],
  ['هيونداي إلنترا أبيض', 'White Hyundai Elantra'],
  ['كيا سبورتاج أحمر', 'Red Kia Sportage'],
];
const PLATE_LETTERS: readonly string[] = ['A', 'B', 'D', 'H', 'K', 'M', 'R', 'S', 'W', 'Y'];
const ADDRESSES: readonly string[] = [
  'الموالح الجنوبية، سكة 12، بيت 41',
  'الموالح الشمالية، قرب جامع السلطان سعيد',
  'الخوض السادسة، بناية 7، شقة 12',
  'الحيل الجنوبية، سكة 5، فيلا 9',
  'المعبيلة الجنوبية، المرحلة الرابعة',
];

/* -------------------------------------------------------------------------- */
/*  Seed transaction                                                          */
/* -------------------------------------------------------------------------- */

interface Clock {
  at: number;
  actor: Actor | null;
}

/** Sequence the day's documents start after, so numbers look like a business that has traded all year. */
function openingSequences(today: ISODate): Map<string, number> {
  const year = fiscalYearOf(today);
  const dayOfYear = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${year}-01-01T00:00:00Z`)) / DAY);
  const counters = new Map<string, number>();
  const start = (prefix: string, y: number, seq: number) => counters.set(`${prefix}-${y}`, Math.max(0, Math.round(seq)));
  start('ORD', year, dayOfYear * 171 + (dayOfYear > 0 ? 37 : 0));
  start('RC', year, dayOfYear * 168 + (dayOfYear > 0 ? 12 : 0));
  start('SHF', year, dayOfYear);
  start('RST', year, Math.max(0, dayOfYear - 20) * 0.4);
  start('WST', year, Math.max(0, dayOfYear - 14) * 1.7);
  // Documents that fall in the previous fiscal year: the scripted history, and — in the first hour of
  // 1 January — the orders that were opened before midnight.
  start('ORD', year - 1, 365 * 171 + 30);
  start('RST', year - 1, 138);
  start('WST', year - 1, 596);
  return counters;
}

function seedEnv(clock: Clock, counters: Map<string, number>, manager: Actor): TxEnv {
  let ids = 0;
  return {
    mode: 'seed',
    now: () => new Date(clock.at).toISOString(),
    actor: () => clock.actor,
    vat: () => SEED_VAT,
    id: (prefix) => `${prefix}_s${(++ids).toString(36)}`,
    nextNumber: (prefix, floor, year) => {
      const key = `${prefix}-${year}`;
      const next = Math.max(counters.get(key) ?? 0, floor) + 1;
      counters.set(key, next);
      return formatDocNumber(prefix, year, next);
    },
    verifyManagerPin: (pin) => (pin !== '' && pin === MANAGER_PIN ? manager : null),
  };
}

/** Unwrap a rule result; a refusal here is a bug in the seed script. */
function must<T>(result: Result<T, string>, what: string): T {
  if (!result.ok) throw new Error(`restaurant seed: ${what} failed with "${result.error}"`);
  return result.value;
}

interface Step {
  at: number;
  actor: Actor;
  run: () => void;
}

export interface RestaurantSeed {
  /** The seeded store state. */
  data: RestaurantData;
  /** Current-month ledger postings (`seedLedgerOnce('restaurant-current', …)`). */
  ledgerCurrent: LedgerInput[];
  /** Historical audit entries (`seedAuditOnce('restaurant-seed', …)`). */
  auditEvents: AuditEvent[];
  /** Last sequence used per document prefix and fiscal year (`ensureDocSequence`). */
  sequences: { prefix: string; year: number; seq: number }[];
}

/** Scripted bills of the open shift (discount, refund, split tender, app order, cancellation, even split, void …). */
const SCRIPTED_BILLS = 9;

/**
 * Build the demo environment as of `now`.
 *
 * Today runs on the same demand curve as the seeded history: the open shift
 * holds as many receipts as a usual day has by this hour (and at least the
 * nine scripted bills once the day is long enough to fit them), so today's
 * revenue tracks a normal day from the first hour.
 */
export function buildRestaurantSeed(now: number = Date.now()): RestaurantSeed {
  const today = toOmanDate(now);
  const year = fiscalYearOf(today);
  const t = seededTools(3_326_069);
  const manager = staff('RC-3001');
  const cashier = staff('RC-3002');
  const waiter = staff('RC-3003');
  const chef = staff('RC-3004');
  const barista = staff('RC-3005');
  const stationCook = (station: Station) => (station === 'kitchen' ? chef : barista);

  const history = buildSeedHistory(today, BRANCH1_ID);
  const designedStock = openingStock(today);
  const base: RestaurantData = { ...baseRestaurantData(), seededOn: today, seedHistory: history.days, stock: designedStock };

  const clock: Clock = { at: now, actor: manager };
  const counters = openingSequences(today);
  const tx = new Tx(base, seedEnv(clock, counters, manager));
  const act = (at: number, actor: Actor) => {
    clock.at = at;
    clock.actor = actor;
  };
  /** Run a step without keeping the routine "receipt paid" audit entries it writes. */
  const quietly = (run: () => void) => {
    const before = tx.audits.length;
    run();
    for (let i = tx.audits.length - 1; i >= before; i--) if (tx.audits[i]!.action === 'payment') tx.audits.splice(i, 1);
  };

  /* ---------------------- deliveries and wastage ---------------------- */

  const midnight = now - ((now + OMAN_OFFSET) % DAY);
  for (const [index, restock] of SEED_RESTOCKS.entries()) {
    act(Date.parse(atOmanTime(addDays(today, -restock.daysAgo), 8 + (index % 3), 20 + index * 4)), manager);
    must(
      receiveRestock(tx, {
        supplier: restock.supplier,
        supplierInvoiceNo: restock.invoiceNo,
        date: addDays(today, -restock.daysAgo),
        lines: restock.lines.map(([key, packs]) => {
          const seed = SEED_INGREDIENTS.find((i) => i.key === key)!;
          return { ingredientId: ingredientId(key), qty: seed.packQty * packs, packCost: seed.packCost * packs };
        }),
        ...(restock.paid ? { paid: restock.paid } : {}),
      }),
      `restock ${restock.invoiceNo}`,
    );
  }
  const wasteBy = { chef, barista, manager };
  let wasteIndex = 0;
  for (let daysAgo = 14; daysAgo >= 1; daysAgo--) {
    const entries = daysAgo % 3 === 0 ? 4 : 3;
    for (let n = 0; n < entries; n++) {
      const waste = SEED_WASTE[wasteIndex++ % SEED_WASTE.length]!;
      act(Date.parse(atOmanTime(addDays(today, -daysAgo), 9 + n * 4 + (daysAgo % 3), 7 + ((daysAgo * 13 + n * 17) % 50))), wasteBy[waste.by]);
      const isItem = waste.target.startsWith('item:');
      must(
        logWastage(tx, {
          ...(isItem ? { menuItemId: itemId(waste.target.slice(5)) } : { ingredientId: ingredientId(waste.target) }),
          qty: waste.qty,
          reason: waste.reason,
          ...(waste.note ? { note: waste.note } : {}),
        }),
        `wastage ${waste.target}`,
      );
    }
  }
  // The shelves as they stand this morning (the scripted history above only produced documents). A lot received
  // on the day a seeded invoice delivered that ingredient is that invoice's lot: it names it as its source.
  const deliveredBy = new Map<string, string>();
  for (const invoice of tx.data.restocks) for (const line of invoice.lines) deliveredBy.set(`${invoice.date}|${line.ingredientId}`, invoice.number);
  tx.set(
    'stock',
    designedStock.map((row) => ({
      ...row,
      batches: row.batches.map((lot) => {
        const invoiceNo = lot.invoiceNo ?? deliveredBy.get(`${lot.receivedAt}|${row.ingredientId}`);
        return invoiceNo ? { ...lot, invoiceNo } : lot;
      }),
    })),
  );

  /* ----------------------------- compliance ---------------------------- */

  for (const doc of complianceSeed()) {
    const expiryDate = addDays(today, doc.expiresInDays);
    const issueDate = addMonths(expiryDate, -doc.termMonths);
    act(Date.parse(atOmanTime(issueDate, 10, 30)), manager);
    const holder = doc.holderId ? staff(doc.holderId) : null;
    const before = tx.audits.length;
    must(
      addComplianceDoc(tx, {
        type: doc.type,
        title_ar: doc.title_ar,
        title_en: doc.title_en,
        number: doc.number,
        issueDate,
        expiryDate,
        ...(holder ? { holderId: holder.id, holderName_ar: holder.name_ar, holderName_en: holder.name_en } : {}),
        ...(doc.notes ? { notes: doc.notes } : {}),
      }),
      `compliance ${doc.number}`,
    );
    // Registered up to a year ago: outside the window the seeded audit trail covers.
    tx.audits.length = before;
  }

  /* -------------------------- yesterday's shift ------------------------ */

  const yesterday = addDays(today, -1);
  const yesterdayShift = closedShiftOf(yesterday, history.days[history.days.length - 1]!, history.ledger[history.ledger.length - 1]!, {
    id: 'shf_yesterday',
    number: formatDocNumber('SHF', fiscalYearOf(yesterday), fiscalYearOf(yesterday) === year ? (counters.get(`SHF-${year}`) ?? 0) : 365),
    cashierId: cashier.id,
  });
  tx.put('shifts', yesterdayShift);

  /* ------------------------------- today -------------------------------- */

  // The open shift: the day shift opened at 06:30 once it has had time for its first receipts (from 08:34);
  // before that, the night shift that opened ten minutes after midnight.
  const elapsed = now - midnight;
  const shiftOpenAt = Math.min(
    elapsed >= DAY_SHIFT_SEEDED_FROM ? midnight + 390 * MINUTE : midnight + Math.min(10 * MINUTE, Math.max(0, elapsed - 3 * MINUTE)),
    now - 30_000,
  );
  const steps: Step[] = [];
  const step = (at: number, actor: Actor, run: () => void) => steps.push({ at, actor, run });

  let shiftId = '';
  step(shiftOpenAt, cashier, () => {
    shiftId = must(openShift(tx, { openingFloat: omr(50) }), 'open shift').id;
  });

  // Tables: who sits where and until when, so generated parties never share a table.
  const busyUntil = new Map<string, { from: number; to: number }[]>();
  const tables = base.branches[0]!.tables;
  const reserve = (id: string, from: number, to: number) => {
    const list = busyUntil.get(id) ?? [];
    list.push({ from, to });
    busyUntil.set(id, list);
  };
  const isFree = (id: string, from: number, to: number) => !(busyUntil.get(id) ?? []).some((slot) => from < slot.to && to > slot.from);
  const findTable = (party: number, from: number, to: number): DiningTable | undefined => {
    const fitting = tables.filter((table) => table.seats >= party && isFree(table.id, from, to)).sort((a, b) => a.seats - b.seats);
    const snug = fitting.filter((table) => table.seats <= party + 2);
    const pool = snug.length > 0 ? snug : fitting;
    return pool.length > 0 ? pool[Math.floor(t.rnd() * pool.length)] : undefined;
  };
  // The parties seated right now (scripted below) hold their tables for the last hour and a half.
  for (const label of ['T3', 'F2', 'T6', 'O2', 'T1']) reserve(tableId(label), now - 95 * MINUTE, now + DAY);

  const tenderFor = (order: Order, total: Baisa, forced?: 'cash' | 'card' | 'split'): PaymentInput[] => {
    if (total <= 0) return [];
    if (order.mode === 'delivery' && order.channel !== 'own_driver') {
      return [{ method: 'delivery_app', amount: total, ...(order.externalRef ? { reference: order.externalRef } : {}) }];
    }
    const roll = t.rnd();
    const kind = forced ?? (order.mode === 'delivery' ? 'cash' : roll < 0.45 ? 'cash' : roll < 0.95 || total < 2000 ? 'card' : 'split');
    const cardRef = () => `APP${t.int(100000, 999999)}`;
    if (kind === 'card') return [{ method: 'card', amount: total, reference: cardRef() }];
    if (kind === 'split') {
      const cash = Math.max(500, Math.floor(total / 2 / 500) * 500);
      return cash >= total ? [{ method: 'cash', amount: total }] : [{ method: 'cash', amount: cash }, { method: 'card', amount: total - cash, reference: cardRef() }];
    }
    const options = quickCashOptions(total, 4);
    return [{ method: 'cash', amount: options[Math.min(options.length - 1, Math.floor(t.rnd() * t.rnd() * options.length * 1.6))]! }];
  };

  interface Party {
    mode: OrderMode;
    party: number;
    basket: BasketLine[];
    /** Time the order is settled (dine-in, delivery) or handed over (takeaway, drive-up). */
    doneAt: number;
    tender?: 'cash' | 'card' | 'split';
    /** Delivery channel of a scripted delivery order (drawn at random otherwise). */
    channel?: DeliveryChannel;
    special?: 'discount' | 'even_split' | 'void_line' | 'refund' | 'cancel';
  }

  /** Kitchen progress of a fired batch: started, bumped and handed over, all in the past. */
  const cookBatch = (orderId: () => string, batchId: () => string, stations: readonly Station[], firedAt: number, target: (s: Station) => number, server: Actor) => {
    let last = firedAt;
    for (const station of stations) {
      const cook = stationCook(station);
      const startAt = firedAt + t.int(40, 110) * 1000;
      const readyAt = firedAt + Math.round(target(station) * t.float(0.55, 0.98) * MINUTE);
      const servedAt = Math.max(readyAt, startAt) + t.int(50, 140) * 1000;
      step(startAt, cook, () => void must(startLines(tx, orderId(), batchId(), station), 'start ticket'));
      step(Math.max(readyAt, startAt + 20_000), cook, () => void must(bumpTicket(tx, orderId(), batchId(), station), 'bump ticket'));
      step(servedAt + 20_000, server, () => void must(serveTicket(tx, orderId(), batchId(), station), 'serve ticket'));
      last = Math.max(last, servedAt + 20_000);
    }
    return last;
  };

  const targetOf = (basket: readonly BasketLine[]) => (station: Station) => {
    let minutes = 0;
    for (const line of basket) {
      const item = base.items.find((i) => i.id === itemId(line.key))!;
      if (item.station === station && item.prepMinutes > minutes) minutes = item.prepMinutes;
    }
    return minutes || (station === 'kitchen' ? 12 : 5);
  };
  const stationsOf = (basket: readonly BasketLine[]): Station[] => {
    const found = new Set<Station>();
    for (const line of basket) found.add(base.items.find((i) => i.id === itemId(line.key))!.station);
    return (['kitchen', 'barista'] as const).filter((s) => found.has(s));
  };

  const plan = (p: Party) => {
    const stations = stationsOf(p.basket);
    const target = targetOf(p.basket);
    const longest = Math.max(...stations.map(target));
    let orderId = '';
    let batchId = '';
    const addLines = () => {
      for (const line of p.basket) must(addLine(tx, orderId, basketLineIds(line)), `add ${line.key}`);
    };
    const settle = (at: number, actor: Actor) =>
      step(at, actor, () =>
        quietly(() => {
          const order = tx.order(orderId)!;
          const total = computeOrderTotals(order.lines, order.discount, SEED_VAT).total;
          if (p.special === 'even_split') {
            const shares = must(splitOrderEvenly(tx, orderId, 3), 'even split');
            must(
              payOrder(tx, orderId, [
                { method: 'card', amount: shares[0]!, reference: `APP${t.int(100000, 999999)}`, part: 1 },
                { method: 'card', amount: shares[1]!, reference: `APP${t.int(100000, 999999)}`, part: 2 },
                { method: 'cash', amount: Math.ceil(shares[2]! / 1000) * 1000, part: 3, share: shares[2]! },
              ]),
              'pay even split',
            );
          } else must(payOrder(tx, orderId, tenderFor(order, total, p.tender)), 'pay order');
        }),
      );

    if (p.mode === 'dine_in') {
      const stay = t.int(34, 64) * MINUTE;
      const openAt = p.doneAt - stay;
      const table = findTable(p.party, openAt - 2 * MINUTE, p.doneAt + 4 * MINUTE);
      if (!table) {
        plan({ ...p, mode: 'takeaway' });
        return;
      }
      reserve(table.id, openAt - 2 * MINUTE, p.doneAt + 4 * MINUTE);
      const opener = t.chance(0.75) ? waiter : cashier;
      step(openAt, opener, () => {
        orderId = must(openOrder(tx, { mode: 'dine_in', tableId: table.id, guests: p.party }), 'open dine-in').id;
      });
      const firedAt = openAt + t.int(2, 4) * MINUTE;
      step(firedAt, opener, () => {
        addLines();
        batchId = must(sendToKitchen(tx, orderId), 'send').batchId;
      });
      cookBatch(() => orderId, () => batchId, stations, firedAt, target, waiter);
      if (p.special === 'discount') {
        step(p.doneAt - 3 * MINUTE, cashier, () =>
          void must(applyDiscount(tx, orderId, { kind: 'percent', value: 10, reason: TYPED.regularGuest.ar, managerPin: MANAGER_PIN }), 'discount'),
        );
      }
      if (p.special === 'void_line') {
        step(firedAt + 90_000, waiter, () => {
          // Void a line whose station keeps another one, so the rest of its ticket still gets cooked.
          const order = tx.order(orderId)!;
          const line = [...order.lines].reverse().find((l) => order.lines.filter((other) => other.station === l.station).length > 1);
          if (line) must(voidLine(tx, orderId, line.id, { reason: TYPED.changedMind.ar, managerPin: MANAGER_PIN }), 'void line');
        });
      }
      step(p.doneAt - 4 * MINUTE, opener, () => void must(markBillPrinted(tx, orderId), 'print bill'));
      settle(p.doneAt, cashier);
      return;
    }

    if (p.mode === 'delivery') {
      const channel = p.channel ?? drawChannel(t);
      const openAt = p.doneAt - (longest + t.int(4, 9)) * MINUTE;
      step(openAt, cashier, () => {
        orderId = must(
          openOrder(tx, {
            mode: 'delivery',
            channel,
            ...(channel === 'own_driver'
              ? { customer: { name: t.pick(GUEST_NAMES), phone: `+968 9${t.int(1000000, 9999999)}` }, deliveryAddress: t.pick(ADDRESSES) }
              : { externalRef: `${channel === 'talabat' ? 'TLB' : 'AKD'}-${t.int(1000000, 9999999)}` }),
          }),
          'open delivery',
        ).id;
        addLines();
        batchId = must(sendToKitchen(tx, orderId), 'send').batchId;
      });
      const handedAt = cookBatch(() => orderId, () => batchId, stations, openAt, target, cashier);
      settle(Math.max(p.doneAt, handedAt + 30_000), cashier);
      return;
    }

    // Takeaway and drive-up: pay at the counter first (the drawer must be open), then wait for the food.
    const openAt = Math.max(shiftOpenAt + 20_000, p.doneAt - (longest + t.int(4, 8)) * MINUTE);
    const car = t.pick(CARS);
    step(openAt, cashier, () => {
      orderId = must(
        openOrder(
          tx,
          p.mode === 'drive_up'
            ? { mode: 'drive_up', carPlate: `${t.int(1000, 99999)} ${t.pick(PLATE_LETTERS)}${t.pick(PLATE_LETTERS)}`, carDescription: car[0] }
            : { mode: 'takeaway', ...(t.chance(0.45) ? { customer: { name: t.pick(GUEST_NAMES) } } : {}) },
        ),
        'open counter order',
      ).id;
      addLines();
    });
    if (p.special === 'cancel') {
      step(openAt + 2 * MINUTE, cashier, () => {
        batchId = must(sendToKitchen(tx, orderId), 'send').batchId;
      });
      step(openAt + 6 * MINUTE, cashier, () =>
        void must(voidOrder(tx, orderId, { reason: TYPED.leftBeforePickup.ar, managerPin: MANAGER_PIN }), 'cancel order'),
      );
      return;
    }
    const paidAt = openAt + t.int(50, 100) * 1000;
    settle(paidAt, cashier);
    step(paidAt + 1000, cashier, () => {
      batchId = tx.order(orderId)!.lines.find((l) => l.batchId)!.batchId!;
    });
    const handedAt = cookBatch(() => orderId, () => batchId, stations, paidAt + 2000, target, cashier);
    if (p.special === 'refund') {
      step(handedAt + 4 * MINUTE, cashier, () =>
        void must(voidOrder(tx, orderId, { reason: TYPED.wrongOrder.ar, managerPin: MANAGER_PIN }), 'refund'),
      );
    }
  };

  // Receipts of the shift so far, on the same demand curve as the seeded history.
  const windowFrom = shiftOpenAt + 6 * MINUTE;
  const windowTo = now - 10 * MINUTE;
  const windowMinutes = Math.floor((windowTo - windowFrom) / MINUTE);
  if (windowMinutes >= 4) {
    const weights: number[] = [];
    let expected = 0;
    for (let m = 0; m < windowMinutes; m++) {
      const perMinute = expectedOrders(today, omanHour(windowFrom + m * MINUTE)) / 60;
      weights.push(perMinute);
      expected += perMinute;
    }
    // As many receipts as a usual day has by this hour (so "vs a usual day by this hour" starts near 0%), and at
    // least the scripted demo bills below once the shift is long enough to hold them. A usual day also sold in
    // the small hours, before this shift opened: that volume is part of today's count too.
    let before = 0;
    for (let at = midnight; at < windowFrom; at += MINUTE) before += expectedOrders(today, omanHour(at)) / 60;
    const count = Math.min(230, Math.max(Math.min(SCRIPTED_BILLS, Math.floor(windowMinutes / 2.4)), Math.round(expected + before)));
    const times: number[] = [];
    for (let n = 0; n < count; n++) {
      let roll = t.rnd() * expected;
      let minute = 0;
      while (minute < windowMinutes - 1 && roll > weights[minute]!) roll -= weights[minute++]!;
      times.push(windowFrom + minute * MINUTE + t.int(0, 59) * 1000);
    }
    times.sort((a, b) => a - b);
    // The scripted bills, most telling first, spread evenly over the receipts there is room for.
    const scripted: Partial<Party>[] = [
      { mode: 'dine_in', special: 'discount', party: 2, tender: 'card' },
      { mode: 'takeaway', special: 'refund', party: 2, tender: 'cash' },
      { mode: 'dine_in', party: 2, tender: 'split' },
      // A delivery-app order settled by the app, so every order mode and tender is on the day's receipts.
      { mode: 'delivery', channel: 'talabat', party: 2 },
      { mode: 'drive_up', special: 'cancel', party: 1 },
      { mode: 'dine_in', special: 'even_split', party: 3 },
      { mode: 'dine_in', special: 'void_line', party: 2 },
      // The scripted takeaway was refunded and the drive-up cancelled: one plain receipt of each.
      { mode: 'takeaway', party: 1, tender: 'card' },
      { mode: 'drive_up', party: 2, tender: 'cash' },
    ].slice(0, count) as Partial<Party>[];
    const specials = new Map<number, Partial<Party>>(scripted.map((party, k) => [Math.floor(((k + 0.5) * count) / scripted.length), party]));
    // The scripted bills are planned first so they are sure to get a table.
    const planningOrder = [...times.keys()].sort((a, b) => Number(specials.has(b)) - Number(specials.has(a)) || a - b);
    for (const index of planningOrder) {
      const doneAt = times[index]!;
      const hour = omanHour(doneAt);
      const forced = specials.get(index);
      const mode = forced?.mode ?? drawMode(t, hour);
      const party = forced?.party ?? drawPartySize(t, mode);
      let basket = drawBasket(t, hour, mode, party);
      // The bills split three ways or with a line voided need a few lines; the other scripted bills are ordinary
      // baskets, so a morning of few receipts is not inflated by them.
      const needsLines = forced?.special === 'even_split' || forced?.special === 'void_line';
      for (let tries = 0; needsLines && tries < 12 && (basket.length < 2 || basket.reduce((n, l) => n + l.qty, 0) < 3); tries++) {
        basket = drawBasket(t, hour, mode, Math.max(3, party));
      }
      plan({
        mode,
        party,
        basket,
        doneAt,
        ...(forced?.tender ? { tender: forced.tender } : {}),
        ...(forced?.channel ? { channel: forced.channel } : {}),
        ...(forced?.special ? { special: forced.special } : {}),
      });
    }

    // One cash drop to the safe, a little past the middle of the shift so far.
    if (windowMinutes >= 20) {
      step(windowFrom + Math.round(windowMinutes * 0.58) * MINUTE + 17_000, cashier, () => {
        const inDrawer = expectedCash(tx.data, tx.shift(shiftId)!);
        const amount = Math.min(omr(200), Math.max(omr(20), Math.floor((inDrawer - omr(60)) / 5000) * 5000));
        must(addCashMovement(tx, shiftId, { kind: 'drop', amount: Math.min(amount, inDrawer), reason: TYPED.safeDrop.ar }), 'cash drop');
      });
    }
  }

  /* ----------------------------- live right now ------------------------ */

  const ago = (minutes: number) => now - Math.round(minutes * MINUTE);
  const line = (key: string, qty = 1, extra: { sizeId?: string; options?: string[]; note?: string } = {}) => ({
    itemId: itemId(key),
    qty,
    ...(extra.sizeId ? { sizeId: extra.sizeId } : {}),
    modifierOptionIds: (extra.options ?? []).map(optionId),
    ...(extra.note ? { note: extra.note } : {}),
  });
  type LiveLine = ReturnType<typeof line>;
  const live = (openMinutesAgo: number, actor: Actor, input: Parameters<typeof openOrder>[1], lines: readonly LiveLine[], fireMinutesAgo: number) => {
    const ref = { orderId: '', batchId: '' };
    step(ago(openMinutesAgo), actor, () => {
      ref.orderId = must(openOrder(tx, input), 'open live order').id;
    });
    step(ago(fireMinutesAgo), actor, () => {
      for (const l of lines) must(addLine(tx, ref.orderId, l), `add ${l.itemId}`);
      ref.batchId = must(sendToKitchen(tx, ref.orderId), 'send live order').batchId;
    });
    return ref;
  };
  const start = (ref: { orderId: string; batchId: string }, station: Station, minutesAgo: number) =>
    step(ago(minutesAgo), stationCook(station), () => void must(startLines(tx, ref.orderId, ref.batchId, station), 'start live ticket'));
  const bump = (ref: { orderId: string; batchId: string }, station: Station, minutesAgo: number) =>
    step(ago(minutesAgo), stationCook(station), () => void must(bumpTicket(tx, ref.orderId, ref.batchId, station), 'bump live ticket'));
  const serve = (ref: { orderId: string; batchId: string }, station: Station, minutesAgo: number) =>
    step(ago(minutesAgo), waiter, () => void must(serveTicket(tx, ref.orderId, ref.batchId, station), 'serve live ticket'));

  // T3 — a family of four finishing lunch: everything served, bill printed six minutes ago.
  const t3 = live(
    68,
    waiter,
    { mode: 'dine_in', tableId: tableId('T3'), guests: 4 },
    [
      line('chicken_biryani', 2, { options: ['medium'] }),
      line('mishkak_platter', 1, { options: ['mild'] }),
      line('chicken_alfredo'),
      line('lemon_mint', 2),
      line('orange_juice', 1, { sizeId: 'large' }),
      line('water', 2),
    ],
    65,
  );
  start(t3, 'kitchen', 63);
  start(t3, 'barista', 64);
  bump(t3, 'barista', 61);
  serve(t3, 'barista', 60);
  bump(t3, 'kitchen', 50);
  serve(t3, 'kitchen', 48);
  step(ago(6), waiter, () => void must(markBillPrinted(tx, t3.orderId), 'print T3 bill'));

  // F2 — a party of five in the family section: mains served, desserts and coffee just fired.
  const f2 = live(
    42,
    waiter,
    { mode: 'dine_in', tableId: tableId('F2'), guests: 5 },
    [
      line('mutton_shuwa', 1, { sizeId: 'sharing' }),
      line('chicken_mandi', 2),
      line('fish_saloona', 1, { options: ['hot'] }),
      line('laban_mint', 3),
      line('water', 2),
    ],
    40,
  );
  start(f2, 'kitchen', 38);
  start(f2, 'barista', 39);
  bump(f2, 'barista', 37);
  serve(f2, 'barista', 36);
  bump(f2, 'kitchen', 25);
  serve(f2, 'kitchen', 23);
  const f2Second = { orderId: '', batchId: '' };
  step(ago(4), waiter, () => {
    f2Second.orderId = f2.orderId;
    must(addLine(tx, f2.orderId, line('kunafa', 2)), 'add kunafa');
    must(addLine(tx, f2.orderId, line('luqaimat', 1, { options: ['extra_honey'] })), 'add luqaimat');
    must(addLine(tx, f2.orderId, line('omani_qahwa', 2)), 'add qahwa');
    must(addLine(tx, f2.orderId, line('karak', 3, { sizeId: 'large' })), 'add karak');
    f2Second.batchId = must(sendToKitchen(tx, f2.orderId), 'send F2 desserts').batchId;
  });
  start(f2Second, 'kitchen', 2.5);

  // T6 — two guests waiting too long for the grill: the kitchen ticket is delayed, drinks are on the table.
  const t6 = live(
    21,
    waiter,
    { mode: 'dine_in', tableId: tableId('T6'), guests: 2 },
    [
      line('mishkak_platter', 1, { options: ['hot'], note: 'ناضج تماماً' }),
      line('chicken_biryani', 1, { sizeId: 'large', options: ['medium', 'add_egg'] }),
      line('french_fries'),
      line('iced_spanish_latte'),
      line('lemon_mint', 1, { options: ['less_sugar'] }),
    ],
    19,
  );
  start(t6, 'barista', 18);
  bump(t6, 'barista', 15);
  serve(t6, 'barista', 13.5);
  start(t6, 'kitchen', 17);
  step(ago(12), waiter, () => {
    const fries = tx.order(t6.orderId)!.lines.find((l) => l.itemId === itemId('french_fries'))!;
    must(voidLine(tx, t6.orderId, fries.id, { reason: TYPED.cancelledFries.ar, managerPin: MANAGER_PIN }), 'void fries');
  });

  // O2 — a couple on the terrace: sandwiches on the grill, drinks ready at the bar.
  const o2 = live(
    9,
    waiter,
    { mode: 'dine_in', tableId: tableId('O2'), guests: 2 },
    [
      line('chicken_shawarma', 2, { sizeId: 'large', options: ['garlic_sauce'] }),
      line('mishkak_skewers', 1, { options: ['medium'] }),
      line('karak', 2),
      line('strawberry_mojito'),
    ],
    8,
  );
  start(o2, 'kitchen', 5.5);
  start(o2, 'barista', 6.5);
  bump(o2, 'barista', 2);

  // T1 — just seated: the first round was fired three minutes ago, a dessert is still unsent.
  const t1 = live(
    5,
    waiter,
    { mode: 'dine_in', tableId: tableId('T1'), guests: 2 },
    [line('club_sandwich'), line('halloumi_wrap', 1, { options: ['no_onion'] }), line('cappuccino', 1, { options: ['oat_milk'] }), line('americano')],
    3,
  );
  start(t1, 'barista', 1.6);
  step(ago(1), waiter, () => void must(addLine(tx, t1.orderId, line('cheesecake')), 'add unsent cheesecake'));

  // Drive-up — iced coffees for a car at the kerb, running late at the bar.
  const car = live(
    8,
    cashier,
    { mode: 'drive_up', carPlate: '54321 BH', carDescription: 'لاندكروزر أبيض' },
    [line('iced_spanish_latte', 2, { sizeId: 'large', options: ['extra_shot'] }), line('karak', 1, { sizeId: 'large', options: ['less_sugar'] })],
    7.5,
  );
  start(car, 'barista', 6);

  // Delivery — a Talabat order: food bagged and waiting for the rider, the juice still being made.
  const delivery = live(
    13,
    cashier,
    { mode: 'delivery', channel: 'talabat', externalRef: 'TLB-4810273' },
    [
      line('chicken_biryani', 2, { options: ['mild'] }),
      line('chicken_shawarma', 3),
      line('mango_juice', 2),
    ],
    12.5,
  );
  start(delivery, 'kitchen', 11);
  bump(delivery, 'kitchen', 1.2);
  start(delivery, 'barista', 2.2);

  /* ------------------------------ replay ------------------------------- */

  // Nothing is stamped in the future: on a very short day the tail of the script simply has not happened yet.
  const due = steps.filter((s) => s.at <= now - 15_000).sort((a, b) => a.at - b.at);
  for (const s of due) {
    act(s.at, s.actor);
    s.run();
  }

  // The English audit summaries quote the typed reasons in English.
  for (const event of tx.audits) {
    for (const reason of Object.values(TYPED)) {
      if (event.summary.en.includes(reason.ar)) event.summary = { ar: event.summary.ar, en: event.summary.en.replace(reason.ar, reason.en) };
    }
  }

  /* --------------------------- ledger & audit -------------------------- */

  const month = monthKey(today);
  const posted: LedgerInput[] = [];
  for (const effect of tx.effects) {
    if (effect.kind === 'post') posted.push(effect.input);
    else {
      // A refunded receipt nets to nothing: drop what it posted.
      for (let i = posted.length - 1; i >= 0; i--) if (posted[i]!.ref === effect.ref) posted.splice(i, 1);
    }
  }
  const ledgerCurrent: LedgerInput[] = [
    ...dailySummaries(history.ledger.filter((d) => monthKey(d.date) === month)),
    ...summariseReceipts(posted.filter((input) => monthKey(input.date ?? today) === month)),
    ...overheadAccruals(today),
  ];

  const sequences = Array.from(counters, ([key, seq]) => {
    const [prefix = '', y = ''] = key.split('-');
    return { prefix, year: Number(y), seq };
  });

  return {
    data: tx.data,
    ledgerCurrent,
    auditEvents: [...historicalAudit(today, { manager, cashier, chef }, yesterdayShift, counters, year), ...tx.audits],
    sequences,
  };
}

/* -------------------------------------------------------------------------- */
/*  Yesterday's closed shift                                                  */
/* -------------------------------------------------------------------------- */

/** A closed shift whose Z-report agrees with the sales aggregates of its day. */
function closedShiftOf(
  date: ISODate,
  sales: DaySales,
  ledger: SeedDayLedger,
  ident: { id: string; number: string; cashierId: string },
): Shift {
  const byMode = Object.fromEntries(ORDER_MODES.map((mode) => [mode, { orders: 0, net: 0, total: 0 }])) as Record<OrderMode, ModeTotals>;
  for (const [, mode, orders, net, vat] of sales.cells) {
    const totals = byMode[ORDER_MODES[mode]!];
    totals.orders += orders;
    totals.net += net;
    totals.total += net + vat;
  }
  const netSales = ledger.food.net + ledger.beverage.net + ledger.delivery.net;
  const vat = ledger.food.vat + ledger.beverage.vat + ledger.delivery.vat;
  const total = netSales + vat;
  const discounts = Math.round((netSales * 0.004) / 100) * 100;
  const app = Math.round((byMode.delivery.total * 0.88) / 5) * 5;
  const card = Math.round(((total - app) * 0.54) / 5) * 5;
  const cash = total - app - card;
  const openedAt = atOmanTime(date, 6, 30);
  const closedAt = atOmanTime(date, 23, 52);
  const movements: Shift['movements'] = [
    { id: 'mov_y1', kind: 'drop', amount: omr(150), reason: 'إيداع في خزنة المدير', at: atOmanTime(date, 13, 10), by: ident.cashierId },
    { id: 'mov_y2', kind: 'pay_out', amount: omr(6.5), reason: 'شراء ثلج من المحل المجاور', at: atOmanTime(date, 16, 5), by: ident.cashierId },
    { id: 'mov_y3', kind: 'drop', amount: omr(200), reason: 'إيداع في خزنة المدير', at: atOmanTime(date, 19, 40), by: ident.cashierId },
  ];
  const openingFloat = omr(50);
  const cashDrops = omr(350);
  const payOuts = omr(6.5);
  const expected = openingFloat + cash - cashDrops - payOuts;
  const counted = expected - 350;
  const zReport: ZReport = {
    shiftId: ident.id,
    orders: ledger.orders,
    receiptsIssued: ledger.orders,
    guests: Math.round(byMode.dine_in.orders * 2.9 + byMode.takeaway.orders * 1.5 + byMode.drive_up.orders * 1.6 + byMode.delivery.orders),
    grossSales: netSales + discounts,
    discounts,
    discountCount: 4,
    netSales,
    vat,
    total,
    tenders: { cash, card, delivery_app: app },
    byMode,
    refunds: { count: 0, total: 0, net: 0, vat: 0, cash: 0, card: 0, delivery_app: 0 },
    voidedOrders: { count: 1, amount: omr(1.5) },
    voidedLines: { count: 2, amount: omr(2.7) },
    cashDrops,
    payIns: 0,
    payOuts,
    averageTicket: ledger.orders ? Math.round(netSales / ledger.orders) : 0,
    cogs: ledger.cogs,
    shiftNumber: ident.number,
    branchId: sales.branchId,
    cashierId: ident.cashierId,
    openedAt,
    closedAt,
    closedBy: ident.cashierId,
    openingFloat,
    cashSales: cash,
    cashRefunds: 0,
    expectedCash: expected,
    countedCash: counted,
    variance: counted - expected,
    openOrdersAtClose: 0,
  };
  return {
    id: ident.id,
    number: ident.number,
    branchId: sales.branchId,
    cashierId: ident.cashierId,
    status: 'closed',
    openedAt,
    openingFloat,
    movements,
    closedAt,
    closedBy: ident.cashierId,
    countedCash: counted,
    expectedCash: expected,
    variance: counted - expected,
    zReport,
  };
}

/* -------------------------------------------------------------------------- */
/*  Ledger                                                                    */
/* -------------------------------------------------------------------------- */

/** One set of summary postings per seeded day: revenue by category, cost of goods, delivery commission. */
function dailySummaries(days: readonly SeedDayLedger[]): LedgerInput[] {
  const inputs: LedgerInput[] = [];
  for (const day of days) {
    const entry = (category: string, amount: Baisa, vat: Baisa): LedgerInput => ({
      date: day.date,
      sector: SECTOR,
      category,
      amount,
      vat,
      refType: REF_TYPES.dailySummary,
      dimension: BRANCH1_ID,
      memo_en: 'Daily sales summary',
      memo_ar: 'ملخص مبيعات اليوم',
    });
    inputs.push(
      entry(LEDGER.FOOD_SALES, day.food.net, day.food.vat),
      entry(LEDGER.BEVERAGE_SALES, day.beverage.net, day.beverage.vat),
      entry(LEDGER.DELIVERY_SALES, day.delivery.net, day.delivery.vat),
      entry(LEDGER.FOOD_COST, day.cogs, 0),
      entry(LEDGER.DELIVERY_COMMISSION, day.commission, percentOf(day.commission, SEED_VAT_PCT)),
    );
  }
  return inputs;
}

/**
 * Today's seeded receipts as one summary posting per category (the ledger is
 * shared by the whole platform — a posting per demo receipt would crowd it).
 * Everything else — wastage, input VAT of deliveries — keeps its own posting.
 * A seeded receipt that is refunded later is reversed by mirror postings.
 */
function summariseReceipts(inputs: readonly LedgerInput[]): LedgerInput[] {
  const summaries = new Map<string, LedgerInput>();
  const others: LedgerInput[] = [];
  for (const input of inputs) {
    if (input.refType !== REF_TYPES.receipt) {
      others.push(input);
      continue;
    }
    const key = `${input.date}|${input.category}`;
    const summary = summaries.get(key);
    if (summary) {
      summary.amount += input.amount;
      summary.vat = (summary.vat ?? 0) + (input.vat ?? 0);
    } else {
      summaries.set(key, {
        ...(input.date ? { date: input.date } : {}),
        sector: SECTOR,
        category: input.category,
        amount: input.amount,
        vat: input.vat ?? 0,
        refType: REF_TYPES.dailySummary,
        dimension: BRANCH1_ID,
        memo_en: 'Daily sales summary',
        memo_ar: 'ملخص مبيعات اليوم',
      });
    }
  }
  return [...summaries.values(), ...others];
}

/** Typical monthly figures of the branch (net of VAT), used for the baseline and the overhead accruals. */
export const MONTHLY = {
  FOOD_SALES: omr(16_500),
  BEVERAGE_SALES: omr(9_800),
  DELIVERY_SALES: omr(3_200),
  FOOD_COST: omr(9_300),
  WASTAGE: omr(450),
  DELIVERY_COMMISSION: omr(800),
  SALARIES: omr(8_400),
  RENT: omr(1_800),
  UTILITIES: omr(950),
  LICENSES_OTHER: omr(350),
} as const;

/** Overheads accrued for the current month up to today, so the month-to-date P&L is not flattered. */
function overheadAccruals(today: ISODate): LedgerInput[] {
  const day = Number(today.slice(8, 10));
  const daysInMonth = Number(endOfMonth(today).slice(8, 10));
  const accrue = (category: keyof typeof MONTHLY, vatable: boolean, en: string, ar: string): LedgerInput => {
    const amount = Math.round((MONTHLY[category] * day) / daysInMonth);
    return {
      date: today,
      sector: SECTOR,
      category: LEDGER[category],
      amount,
      vat: vatable ? percentOf(amount, SEED_VAT_PCT) : 0,
      refType: REF_TYPES.accrual,
      dimension: BRANCH1_ID,
      memo_en: `${en} accrued to date`,
      memo_ar: `${ar} المستحقة حتى تاريخه`,
    };
  };
  return [
    accrue('SALARIES', false, 'Salaries & wages', 'الرواتب والأجور'),
    accrue('RENT', false, 'Shop rent', 'أجرة المحل'),
    accrue('UTILITIES', true, 'Electricity, water & internet', 'فواتير الكهرباء والمياه والإنترنت'),
    accrue('LICENSES_OTHER', false, 'Licences & other costs', 'رسوم التراخيص والمصروفات الأخرى'),
  ];
}

/** Month-end summary postings for the months before the current one (`seedLedgerOnce('restaurant-baseline', …)`). */
export function restaurantBaselineLedger(): LedgerInput[] {
  // Cooler months are busier in Muscat; Ramadan and high summer are quieter in the daytime.
  const season = [1.08, 1.06, 0.94, 0.98, 0.96, 0.9, 0.88, 0.9, 0.97, 1.03, 1.08, 1.12];
  return buildMonthlyBaseline({
    sector: SECTOR,
    seed: 28,
    yearlyGrowth: 0.09,
    vatRatePct: SEED_VAT_PCT,
    lines: [
      { category: LEDGER.FOOD_SALES, monthly: MONTHLY.FOOD_SALES, seasonality: season, vatable: true, jitter: 0.04 },
      { category: LEDGER.BEVERAGE_SALES, monthly: MONTHLY.BEVERAGE_SALES, seasonality: season, vatable: true, jitter: 0.04 },
      { category: LEDGER.DELIVERY_SALES, monthly: MONTHLY.DELIVERY_SALES, seasonality: season, vatable: true, jitter: 0.06 },
      { category: LEDGER.FOOD_COST, monthly: MONTHLY.FOOD_COST, seasonality: season, jitter: 0.03 },
      { category: LEDGER.WASTAGE, monthly: MONTHLY.WASTAGE, jitter: 0.12 },
      { category: LEDGER.DELIVERY_COMMISSION, monthly: MONTHLY.DELIVERY_COMMISSION, seasonality: season, vatable: true, jitter: 0.06 },
      { category: LEDGER.SALARIES, monthly: MONTHLY.SALARIES, jitter: 0.015 },
      { category: LEDGER.RENT, monthly: MONTHLY.RENT, jitter: 0 },
      { category: LEDGER.UTILITIES, monthly: MONTHLY.UTILITIES, seasonality: [0.8, 0.8, 0.9, 1, 1.15, 1.25, 1.3, 1.3, 1.2, 1.05, 0.9, 0.8], vatable: true, jitter: 0.05 },
      { category: LEDGER.LICENSES_OTHER, monthly: MONTHLY.LICENSES_OTHER, jitter: 0.2 },
    ],
  });
}

/* -------------------------------------------------------------------------- */
/*  Historical audit entries                                                  */
/* -------------------------------------------------------------------------- */

/** A dozen plausible entries of the past week: discount approvals, voids, a refund, shift closes, menu changes. */
function historicalAudit(
  today: ISODate,
  who: { manager: Actor; cashier: Actor; chef: Actor },
  yesterdayShift: Shift,
  counters: Map<string, number>,
  year: number,
): AuditEvent[] {
  const actorOf = (actor: Actor) => ({ id: actor.id, name_en: actor.name_en, name_ar: actor.name_ar, role: actor.role });
  const orderBase = Math.max(400, (counters.get(`ORD-${year}`) ?? 0) - 1400);
  const order = (back: number) => formatDocNumber('ORD', year, Math.max(1, orderBase - back));
  const receipt = (back: number) => formatDocNumber('RC', year, Math.max(1, orderBase - back - 30));
  const event = (
    daysAgo: number,
    hour: number,
    minute: number,
    actor: Actor,
    action: AuditEvent['action'],
    entity: string,
    entityId: string,
    en: string,
    ar: string,
    meta?: AuditEvent['meta'],
  ): AuditEvent => ({
    at: atOmanTime(addDays(today, -daysAgo), hour, minute),
    action,
    entity,
    entityId,
    workspace: SECTOR,
    actor: actorOf(actor),
    summary: { en, ar },
    ...(meta ? { meta } : {}),
  });
  const z = yesterdayShift.zReport!;
  const money = (amount: Baisa) => ({ en: formatOMR(amount, 'en'), ar: formatOMR(amount, 'ar') });
  return [
    event(6, 21, 14, who.cashier, 'discount', 'pos_order', order(820), `Discount of ${money(1850).en} on order ${order(820)}: family gathering, approved by the manager`, `خصم بقيمة ${money(1850).ar} على الطلب ${order(820)}: تجمّع عائلي باعتماد المدير`, { kind: 'percent', value: 10, amount: 1850, approvedBy: who.manager.id }),
    event(5, 13, 40, who.cashier, 'void', 'pos_order', order(640), `Voided 1 × Grilled kingfish with rice on order ${order(640)} (${money(3800).en}): returned, overcooked`, `إلغاء 1 × كنعد مشوي مع الأرز من الطلب ${order(640)} (${money(3800).ar}): مرتجع لأنه احترق`, { amount: 3800, approvedBy: who.manager.id }),
    event(4, 9, 12, who.manager, 'update', 'menu_item', itemId('spanish_latte'), 'Updated menu item Spanish latte', 'تحديث الصنف سبانش لاتيه', { price: 1800, previousPrice: 1700 }),
    event(4, 15, 5, who.chef, 'status', 'menu_item', itemId('grilled_prawns'), 'Grilled prawns with rice marked sold out', 'تعليم الصنف روبيان مشوي مع الأرز كغير متوفر', { available: false }),
    event(4, 18, 20, who.chef, 'status', 'menu_item', itemId('grilled_prawns'), 'Grilled prawns with rice is available again', 'الصنف روبيان مشوي مع الأرز متوفر مجدداً', { available: true }),
    event(3, 20, 31, who.cashier, 'void', 'pos_receipt', receipt(410), `Refunded receipt ${receipt(410)} (${money(3150).en}): wrong order delivered`, `استرداد الإيصال ${receipt(410)} (${money(3150).ar}): تسليم طلب خاطئ`, { amount: 3150, cash: 3150, approvedBy: who.manager.id, restocked: false }),
    event(2, 12, 47, who.cashier, 'discount', 'pos_order', order(300), `Discount of ${money(1000).en} on order ${order(300)}: long wait for the grill`, `خصم بقيمة ${money(1000).ar} على الطلب ${order(300)}: تأخّر المشاوي`, { kind: 'amount', value: 1000, amount: 1000, approvedBy: who.manager.id }),
    event(2, 23, 49, who.cashier, 'shift', 'pos_shift', formatDocNumber('SHF', year, Math.max(1, (counters.get(`SHF-${year}`) ?? 2) - 2)), 'Closed shift: counted cash matched the expected amount', 'إغلاق الوردية: النقد المعدود مطابق للمتوقع', { variance: 0 }),
    event(1, 6, 31, who.cashier, 'shift', 'pos_shift', yesterdayShift.number, `Opened shift ${yesterdayShift.number} with a float of ${money(z.openingFloat).en}`, `فتح الوردية ${yesterdayShift.number} برصيد افتتاحي ${money(z.openingFloat).ar}`, { openingFloat: z.openingFloat }),
    event(1, 13, 10, who.cashier, 'shift', 'pos_shift', yesterdayShift.number, `Cash drop of ${money(150_000).en} in shift ${yesterdayShift.number}`, `إيداع نقدي في الخزنة بمبلغ ${money(150_000).ar} في الوردية ${yesterdayShift.number}`, { kind: 'drop', amount: 150_000 }),
    event(1, 19, 40, who.cashier, 'shift', 'pos_shift', yesterdayShift.number, `Cash drop of ${money(200_000).en} in shift ${yesterdayShift.number}`, `إيداع نقدي في الخزنة بمبلغ ${money(200_000).ar} في الوردية ${yesterdayShift.number}`, { kind: 'drop', amount: 200_000 }),
    event(1, 21, 5, who.cashier, 'discount', 'pos_order', order(60), `Discount of ${money(2400).en} on order ${order(60)}: birthday table, approved by the manager`, `خصم بقيمة ${money(2400).ar} على الطلب ${order(60)}: طاولة عيد ميلاد باعتماد المدير`, { kind: 'percent', value: 15, amount: 2400, approvedBy: who.manager.id }),
    event(1, 23, 52, who.cashier, 'shift', 'pos_shift', yesterdayShift.number, `Closed shift ${yesterdayShift.number}: counted ${money(z.countedCash).en}, expected ${money(z.expectedCash).en}, variance ${money(z.variance).en}`, `إغلاق الوردية ${yesterdayShift.number}: المعدود ${money(z.countedCash).ar}، المتوقع ${money(z.expectedCash).ar}، الفرق ${money(z.variance).ar}`, { counted: z.countedCash, expected: z.expectedCash, variance: z.variance, receipts: z.orders }),
  ];
}

/** Days of sales history the seed provides before its date. */
export const SEEDED_HISTORY_DAYS = SEED_HISTORY_DAYS;
