/**
 * Seeded sales history: a deterministic demand model of the café-restaurant
 * (breakfast and evening peaks, busier Thursday to Saturday, quiet small
 * hours) that produces
 *
 *  - the compact day aggregates of the eight weeks before the seed date
 *    (`buildSeedHistory`) — regenerated from the seed date on every load
 *    instead of being persisted;
 *  - random but realistic baskets (`drawBasket`), also used to seed today's
 *    order documents so documents and history follow the same pattern.
 *
 * Everything is a pure function of the seed date and the demo menu, so the
 * demo is identical on every machine.
 */
import { COMPANY } from '@/core/company';
import { addDays, omanWeekday } from '@/core/date';
import { seededTools } from '@/core/lib/ids';
import { allocate, omr, percentOf, roundBaisa, splitGross } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import { SEED_INGREDIENTS } from './ingredients.seed';
import {
  itemId,
  modifierGroupId,
  SEED_ITEMS,
  SEED_MODIFIER_GROUPS,
  UNSCALED_INGREDIENT_KEYS,
  type Daypart,
  type SeedCategoryKey,
  type SeedItem,
} from './menu.seed';
import { costMilliFromPack } from './pricing';
import { emptyDay, modeIndex, toDaySales, type DayAgg } from './sales';
import type { DaySales, DeliveryChannel, OrderMode } from './types';

export type SeedTools = ReturnType<typeof seededTools>;

/** Days of seeded sales history before the seed date. */
export const SEED_HISTORY_DAYS = 56;
/** VAT the demo data is generated with: the Oman standard rate, menu prices inclusive. */
export const SEED_VAT_PCT = COMPANY.defaultVatPct;
/** Typical number of orders on an average day. */
export const BASE_ORDERS_PER_DAY = 163;
/** Commission the seeded delivery channels charge on net sales (%). */
export const SEED_COMMISSION_PCT: Record<DeliveryChannel, number> = { talabat: 27, akeed: 24, own_driver: 0 };

const HISTORY_SEED = 28_561_007;

/** Relative demand per Oman hour 0–23: quiet small hours, breakfast peak 7–9, lunch 12–14, evening peak 19–22. */
export const HOUR_WEIGHTS: readonly number[] = [
  2.4, 1.4, 0.8, 0.5, 0.5, 1.0, 3.2, 6.6, 8.6, 7.4, 5.0, 4.0, 5.6, 6.6, 5.0, 3.6, 4.0, 5.0, 6.2, 7.6, 9.0, 9.4, 7.4, 4.6,
];
const HOUR_WEIGHT_SUM = HOUR_WEIGHTS.reduce((a, b) => a + b, 0);

/** Demand multiplier per weekday, Sunday first — the weekend in Oman is Friday and Saturday. */
export const WEEKDAY_FACTOR: readonly number[] = [0.9, 0.87, 0.9, 0.96, 1.14, 1.26, 1.17];

/** Part of the day an Oman hour belongs to. */
export function daypartOf(hour: number): Daypart {
  if (hour < 5) return 'night';
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 19) return 'afternoon';
  return 'evening';
}

/** Expected orders in one hour of a date. */
export function expectedOrders(date: ISODate, hour: number): number {
  return (BASE_ORDERS_PER_DAY * WEEKDAY_FACTOR[omanWeekday(date)]! * HOUR_WEIGHTS[hour]!) / HOUR_WEIGHT_SUM;
}

/* -------------------------------------------------------------------------- */
/*  Baskets                                                                   */
/* -------------------------------------------------------------------------- */

export interface BasketLine {
  /** Seed item key (see `itemId`). */
  key: string;
  sizeId?: string;
  /** Seed modifier option ids. */
  optionIds: string[];
  qty: number;
}

const MODE_MIX: Record<Daypart, readonly number[]> = {
  // dine-in, takeaway, drive-up, delivery
  breakfast: [0.34, 0.36, 0.23, 0.07],
  lunch: [0.48, 0.27, 0.1, 0.15],
  afternoon: [0.41, 0.33, 0.17, 0.09],
  evening: [0.52, 0.24, 0.1, 0.14],
  night: [0.31, 0.36, 0.21, 0.12],
};
const MODES: readonly OrderMode[] = ['dine_in', 'takeaway', 'drive_up', 'delivery'];

const PARTY: Record<OrderMode, readonly number[]> = {
  dine_in: [0.12, 0.32, 0.2, 0.22, 0.09, 0.05],
  takeaway: [0.56, 0.31, 0.13],
  drive_up: [0.5, 0.36, 0.14],
  delivery: [0.22, 0.4, 0.24, 0.14],
};

const FOOD_BY_DAYPART: Record<Daypart, number> = { breakfast: 0.8, lunch: 0.92, afternoon: 0.48, evening: 0.88, night: 0.72 };
const FOOD_BY_MODE: Record<OrderMode, number> = { dine_in: 1, takeaway: 0.85, drive_up: 0.45, delivery: 1.15 };
const DRINK_BY_MODE: Record<OrderMode, number> = { dine_in: 0.76, takeaway: 0.64, drive_up: 0.92, delivery: 0.3 };
const DESSERT_BY_DAYPART: Record<Daypart, number> = { breakfast: 0.04, lunch: 0.12, afternoon: 0.3, evening: 0.28, night: 0.18 };
const DESSERT_BY_MODE: Record<OrderMode, number> = { dine_in: 1, takeaway: 0.5, drive_up: 0.3, delivery: 0.6 };
const HOT_SHARE: Record<Daypart, number> = { breakfast: 0.8, lunch: 0.36, afternoon: 0.5, evening: 0.56, night: 0.62 };

/** Food category mix per day-part: `[category, share]`. */
const FOOD_MIX: Record<Daypart, readonly (readonly [SeedCategoryKey, number])[]> = {
  breakfast: [
    ['breakfast', 0.84],
    ['sandwiches', 0.16],
  ],
  lunch: [
    ['mains', 0.64],
    ['sandwiches', 0.36],
  ],
  afternoon: [
    ['sandwiches', 0.68],
    ['breakfast', 0.32],
  ],
  evening: [
    ['mains', 0.47],
    ['sandwiches', 0.53],
  ],
  night: [
    ['sandwiches', 0.8],
    ['breakfast', 0.2],
  ],
};

function weighted<T>(t: SeedTools, items: readonly T[], weightOf: (item: T) => number): T {
  let total = 0;
  for (const item of items) total += weightOf(item);
  let roll = t.rnd() * total;
  for (const item of items) {
    roll -= weightOf(item);
    if (roll <= 0) return item;
  }
  return items[items.length - 1]!;
}

const indexByWeights = (t: SeedTools, weights: readonly number[]): number =>
  weighted(
    t,
    weights.map((w, i) => [i, w] as const),
    (entry) => entry[1],
  )[0];

const ITEMS_BY_CATEGORY = new Map<SeedCategoryKey, SeedItem[]>();
for (const item of SEED_ITEMS) {
  const list = ITEMS_BY_CATEGORY.get(item.category);
  if (list) list.push(item);
  else ITEMS_BY_CATEGORY.set(item.category, [item]);
}

function pickItem(t: SeedTools, category: SeedCategoryKey, daypart: Daypart): SeedItem {
  const all = ITEMS_BY_CATEGORY.get(category)!;
  const fitting = all.filter((item) => item.dayparts.includes(daypart));
  return weighted(t, fitting.length > 0 ? fitting : all, (item) => item.popularity);
}

const GROUP_BY_ID = new Map(SEED_MODIFIER_GROUPS.map((g) => [g.id, g]));

/** Choose a size and modifier options for a seed item the way guests typically do. */
function configure(t: SeedTools, item: SeedItem): BasketLine {
  const line: BasketLine = { key: item.key, optionIds: [], qty: 1 };
  if (item.sizes) {
    const usual = item.defaultSize ?? item.sizes[0]!.id;
    line.sizeId = t.chance(0.72) ? usual : t.pick(item.sizes).id;
  }
  for (const key of item.modifiers) {
    const group = GROUP_BY_ID.get(modifierGroupId(key))!;
    if (group.min > 0) {
      // Required choice: milder options are picked more often.
      line.optionIds.push(weighted(t, group.options, (o) => group.options.length - group.options.indexOf(o)).id);
    } else if (t.chance(0.13)) {
      line.optionIds.push(t.pick(group.options).id);
    }
  }
  return line;
}

/** Order mode of an order placed in an Oman hour. */
export function drawMode(t: SeedTools, hour: number): OrderMode {
  return MODES[indexByWeights(t, MODE_MIX[daypartOf(hour)])]!;
}

/** Delivery channel of a delivery order. */
export function drawChannel(t: SeedTools): DeliveryChannel {
  const roll = t.rnd();
  return roll < 0.62 ? 'talabat' : roll < 0.9 ? 'akeed' : 'own_driver';
}

/** Number of guests in a party for an order mode. */
export function drawPartySize(t: SeedTools, mode: OrderMode): number {
  return indexByWeights(t, PARTY[mode]) + 1;
}

/** A realistic basket for a party ordering in an Oman hour: food, drinks and desserts per guest, identical picks merged. */
export function drawBasket(t: SeedTools, hour: number, mode: OrderMode, party: number): BasketLine[] {
  const daypart = daypartOf(hour);
  const lines: BasketLine[] = [];
  const add = (line: BasketLine) => {
    const twin = lines.find(
      (l) => l.key === line.key && l.sizeId === line.sizeId && l.optionIds.length === line.optionIds.length && l.optionIds.every((o, i) => o === line.optionIds[i]),
    );
    if (twin) twin.qty += 1;
    else lines.push(line);
  };
  for (let guest = 0; guest < party; guest++) {
    if (t.chance(Math.min(0.98, FOOD_BY_DAYPART[daypart] * FOOD_BY_MODE[mode]))) {
      const category = weighted(t, FOOD_MIX[daypart], (entry) => entry[1])[0];
      add(configure(t, pickItem(t, category, daypart)));
    }
    if (t.chance(DRINK_BY_MODE[mode])) {
      add(configure(t, pickItem(t, t.chance(HOT_SHARE[daypart]) ? 'coffee' : 'cold', daypart)));
    }
    if (t.chance(DESSERT_BY_DAYPART[daypart] * DESSERT_BY_MODE[mode])) {
      add(configure(t, pickItem(t, 'desserts', daypart)));
    }
  }
  if (lines.length === 0) add(configure(t, pickItem(t, mode === 'delivery' ? 'sandwiches' : 'coffee', daypart)));
  return lines;
}

/* -------------------------------------------------------------------------- */
/*  Price book of the seed menu                                               */
/* -------------------------------------------------------------------------- */

const COST_MILLI = new Map(SEED_INGREDIENTS.map((i) => [i.key, costMilliFromPack(i.packCost, i.packQty)]));
const UNSCALED = new Set(UNSCALED_INGREDIENT_KEYS);

const milliCostOf = (recipe: Record<string, number>, factor: number): number => {
  let milli = 0;
  for (const [key, qty] of Object.entries(recipe)) milli += (UNSCALED.has(key) ? qty : qty * factor) * (COST_MILLI.get(key) ?? 0);
  return milli;
};

interface Priced {
  price: Baisa;
  /** Recipe cost in thousandths of a baisa. */
  costMilli: number;
}

const ITEM_BY_KEY = new Map(SEED_ITEMS.map((item) => [item.key, item]));
const PRICE_BOOK = new Map<string, Priced>();
for (const item of SEED_ITEMS) {
  if (item.sizes) {
    for (const s of item.sizes) PRICE_BOOK.set(`${item.key}:${s.id}`, { price: omr(s.priceOmr), costMilli: milliCostOf(item.recipe, s.factor) });
  } else PRICE_BOOK.set(item.key, { price: omr(item.priceOmr), costMilli: milliCostOf(item.recipe, 1) });
}
const OPTION_BOOK = new Map<string, Priced>();
for (const group of SEED_MODIFIER_GROUPS) {
  for (const option of group.options) {
    let milli = 0;
    for (const line of option.recipe ?? []) {
      const key = line.ingredientId.replace(/^ing_/, '');
      milli += line.qty * (COST_MILLI.get(key) ?? 0);
    }
    OPTION_BOOK.set(option.id, { price: option.price, costMilli: milli });
  }
}

/** Price and recipe cost of one unit of a basket line at the seed menu's prices and cost rates. */
function priceLine(line: BasketLine): Priced {
  const base = PRICE_BOOK.get(line.sizeId ? `${line.key}:${line.sizeId}` : line.key)!;
  let price = base.price;
  let costMilli = base.costMilli;
  for (const id of line.optionIds) {
    const option = OPTION_BOOK.get(id)!;
    price += option.price;
    costMilli += option.costMilli;
  }
  return { price, costMilli: Math.max(0, costMilli) };
}

/* -------------------------------------------------------------------------- */
/*  History                                                                   */
/* -------------------------------------------------------------------------- */

export interface ClassAmounts {
  net: Baisa;
  vat: Baisa;
}

/** Ledger-level totals of one seeded day (what the day's receipts would have posted). */
export interface SeedDayLedger {
  date: ISODate;
  food: ClassAmounts;
  beverage: ClassAmounts;
  delivery: ClassAmounts;
  cogs: Baisa;
  commission: Baisa;
  orders: number;
}

export interface SeedHistory {
  days: DaySales[];
  ledger: SeedDayLedger[];
}

const BEVERAGE: ReadonlySet<SeedCategoryKey> = new Set<SeedCategoryKey>(['coffee', 'cold']);

function simulateDay(date: ISODate, branchId: string, offset: number): { day: DayAgg; ledger: SeedDayLedger } {
  const t = seededTools(HISTORY_SEED + offset * 7919);
  const day = emptyDay(date, branchId);
  const ledger: SeedDayLedger = {
    date,
    food: { net: 0, vat: 0 },
    beverage: { net: 0, vat: 0 },
    delivery: { net: 0, vat: 0 },
    cogs: 0,
    commission: 0,
    orders: 0,
  };
  const dayMood = t.float(0.93, 1.07);
  for (let hour = 0; hour < 24; hour++) {
    const expected = expectedOrders(date, hour) * dayMood;
    const count = Math.max(0, Math.round(expected * t.float(0.82, 1.18)));
    for (let n = 0; n < count; n++) {
      const mode = drawMode(t, hour);
      const basket = drawBasket(t, hour, mode, drawPartySize(t, mode));
      const amounts: Baisa[] = [];
      let costMilli = 0;
      let foodGross = 0;
      let beverageGross = 0;
      for (const line of basket) {
        const priced = priceLine(line);
        const amount = priced.price * line.qty;
        amounts.push(amount);
        costMilli += priced.costMilli * line.qty;
        if (BEVERAGE.has(ITEM_BY_KEY.get(line.key)!.category)) beverageGross += amount;
        else foodGross += amount;
      }
      const gross = foodGross + beverageGross;
      const { net, vat } = splitGross(gross, SEED_VAT_PCT);
      const cogs = roundBaisa(costMilli / 1000);

      const key = hour * 4 + modeIndex(mode);
      const cell = day.cells.get(key);
      if (cell) {
        cell[0] += 1;
        cell[1] += net;
        cell[2] += vat;
        cell[3] += cogs;
      } else day.cells.set(key, [1, net, vat, cogs]);
      const nets = allocate(net, amounts);
      basket.forEach((line, i) => {
        const id = itemId(line.key);
        const item = day.items.get(id);
        if (item) {
          item[0] += line.qty;
          item[1] += nets[i]!;
        } else day.items.set(id, [line.qty, nets[i]!]);
      });

      ledger.orders += 1;
      ledger.cogs += cogs;
      if (mode === 'delivery') {
        ledger.delivery.net += net;
        ledger.delivery.vat += vat;
        ledger.commission += percentOf(net, SEED_COMMISSION_PCT[drawChannel(t)]);
      } else {
        const [foodNet = 0, beverageNet = 0] = allocate(net, [foodGross, beverageGross]);
        const [foodVat = 0, beverageVat = 0] = allocate(vat, [foodGross, beverageGross]);
        ledger.food.net += foodNet;
        ledger.food.vat += foodVat;
        ledger.beverage.net += beverageNet;
        ledger.beverage.vat += beverageVat;
      }
    }
  }
  return { day, ledger };
}

const historyCache = new Map<string, SeedHistory>();

/**
 * Sales aggregates of the `SEED_HISTORY_DAYS` days before `seededOn` for one
 * branch, with each day's ledger-level totals. Memoised per seed date.
 */
export function buildSeedHistory(seededOn: ISODate, branchId: string): SeedHistory {
  const cacheKey = `${branchId}|${seededOn}`;
  const cached = historyCache.get(cacheKey);
  if (cached) return cached;
  const days: DaySales[] = [];
  const ledger: SeedDayLedger[] = [];
  for (let offset = -SEED_HISTORY_DAYS; offset <= -1; offset++) {
    const result = simulateDay(addDays(seededOn, offset), branchId, offset);
    days.push(toDaySales(result.day));
    ledger.push(result.ledger);
  }
  const history: SeedHistory = { days, ledger };
  if (historyCache.size > 4) historyCache.clear();
  historyCache.set(cacheKey, history);
  return history;
}

/** Ids of the seed menu used by a basket line, for the store actions. */
export function basketLineIds(line: BasketLine): { itemId: string; sizeId?: string; modifierOptionIds: string[]; qty: number } {
  return { itemId: itemId(line.key), ...(line.sizeId ? { sizeId: line.sizeId } : {}), modifierOptionIds: line.optionIds, qty: line.qty };
}
