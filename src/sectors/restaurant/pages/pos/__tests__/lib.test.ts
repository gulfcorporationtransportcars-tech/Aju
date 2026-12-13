import { describe, expect, it } from 'vitest';
import { baseRestaurantData, BRANCH1_ID, type ModifierGroup, type Order, type OrderLine } from '@/sectors/restaurant/data';
import {
  chosenInGroup,
  countLabel,
  draftUnitsByItem,
  GUEST_FORMS,
  groupRule,
  groupsOf,
  isAbandonedOrder,
  ITEM_FORMS,
  itemHasOptions,
  joinList,
  lineCounts,
  matchesItem,
  missingGroups,
  modifierSummary,
  noteHasPhrase,
  optionLocked,
  phoneDigits,
  SEAT_FORMS,
  seatMarks,
  stationUnits,
  toggleNotePhrase,
  toggleOption,
  validSelection,
  zoneBoxes,
} from '../lib';

const data = baseRestaurantData();
const item = (id: string) => data.items.find((i) => i.id === id)!;
const group = (id: string): ModifierGroup => data.modifierGroups.find((g) => g.id === id)!;

const line = (patch: Partial<OrderLine>): OrderLine => ({
  id: 'ln',
  itemId: 'itm_latte',
  categoryId: 'cat_coffee',
  name_ar: 'لاتيه',
  name_en: 'Latte',
  modifiers: [],
  qty: 1,
  unitPrice: 1500,
  vatable: true,
  station: 'barista',
  prepMinutes: 5,
  status: 'draft',
  ...patch,
});

describe('count wording', () => {
  it('uses the singular and plural in English', () => {
    expect(countLabel(1, ITEM_FORMS, 'en')).toBe('1 item');
    expect(countLabel(4, ITEM_FORMS, 'en')).toBe('4 items');
  });

  it('uses the Arabic singular, dual, plural of paucity and accusative singular', () => {
    expect(countLabel(1, ITEM_FORMS, 'ar')).toBe('صنف واحد');
    expect(countLabel(2, GUEST_FORMS, 'ar')).toBe('ضيفان');
    expect(countLabel(3, ITEM_FORMS, 'ar')).toBe('3 أصناف');
    // None is a phrase of its own, never "0 صنفاً".
    expect(countLabel(0, ITEM_FORMS, 'ar')).toBe('لا أصناف');
    expect(countLabel(0, ITEM_FORMS, 'en')).toBe('No items');
    expect(countLabel(0, GUEST_FORMS, 'ar')).toBe('0 ضيوف');
    expect(countLabel(10, SEAT_FORMS, 'ar')).toBe('10 مقاعد');
    expect(countLabel(11, ITEM_FORMS, 'ar')).toBe('11 صنفاً');
    expect(countLabel(25, GUEST_FORMS, 'ar')).toBe('25 ضيفاً');
  });

  it('joins phrases as a sentence list', () => {
    expect(joinList(['3 items to Hot kitchen'], 'en')).toBe('3 items to Hot kitchen');
    expect(joinList(['a', 'b'], 'en')).toBe('a and b');
    expect(joinList(['a', 'b', 'c'], 'en')).toBe('a, b and c');
    expect(joinList(['أ', 'ب'], 'ar')).toBe('أ وب');
  });
});

describe('item sheet rules', () => {
  const spice = group('mod_spice'); // exactly one
  const addons = group('mod_addons'); // up to three
  const milk = group('mod_milk'); // optional, one

  it('opens the sheet only for items with sizes or options', () => {
    expect(itemHasOptions(item('itm_latte'), data.modifierGroups)).toBe(true);
    expect(itemHasOptions(item('itm_chicken_biryani'), data.modifierGroups)).toBe(true);
    expect(itemHasOptions(item('itm_balaleet'), data.modifierGroups)).toBe(false);
  });

  it('lists the groups in the order the item attaches them and ignores unknown ids', () => {
    expect(groupsOf({ modifierGroupIds: ['mod_addons', 'gone', 'mod_spice'] }, data.modifierGroups).map((g) => g.id)).toEqual(['mod_addons', 'mod_spice']);
  });

  it('replaces the choice of a single-choice group and lets it be released', () => {
    let selected = toggleOption(spice, [], 'opt_hot');
    expect(selected).toEqual(['opt_hot']);
    selected = toggleOption(spice, selected, 'opt_mild');
    expect(selected).toEqual(['opt_mild']);
    expect(toggleOption(milk, ['opt_oat_milk'], 'opt_oat_milk')).toEqual([]);
  });

  it('keeps the choices of other groups when a single choice is replaced', () => {
    expect(toggleOption(spice, ['opt_extra_cheese', 'opt_hot'], 'opt_medium')).toEqual(['opt_extra_cheese', 'opt_medium']);
  });

  it('stops at the maximum of a multi-choice group', () => {
    const full = ['opt_extra_cheese', 'opt_add_egg', 'opt_extra_chicken'];
    expect(chosenInGroup(addons, full)).toBe(3);
    expect(toggleOption(addons, full, 'opt_side_fries')).toEqual(full);
    expect(optionLocked(addons, full, 'opt_side_fries')).toBe(true);
    expect(optionLocked(addons, full, 'opt_add_egg')).toBe(false);
    expect(toggleOption(addons, full, 'opt_add_egg')).toEqual(['opt_extra_cheese', 'opt_extra_chicken']);
  });

  it('ignores an option that does not belong to the group', () => {
    expect(toggleOption(spice, ['opt_hot'], 'opt_oat_milk')).toEqual(['opt_hot']);
  });

  it('reports the required groups that still miss a choice', () => {
    const groups = [spice, addons];
    expect(missingGroups(groups, []).map((g) => g.id)).toEqual(['mod_spice']);
    expect(missingGroups(groups, ['opt_medium'])).toEqual([]);
  });

  it('words the rule of a group', () => {
    expect(groupRule(spice)).toEqual({ kind: 'exactly', n: 1 });
    expect(groupRule(addons)).toEqual({ kind: 'upTo', n: 3 });
    expect(groupRule({ min: 1, max: 3, options: addons.options })).toEqual({ kind: 'range', min: 1, max: 3 });
    // A maximum above the number of options is capped at what can be chosen.
    expect(groupRule({ min: 0, max: 9, options: milk.options })).toEqual({ kind: 'upTo', n: milk.options.length });
  });

  it('drops options that are no longer on the menu when a line is edited', () => {
    expect(validSelection([spice, addons], ['opt_hot', 'opt_retired', 'opt_add_egg'])).toEqual(['opt_hot', 'opt_add_egg']);
  });
});

describe('kitchen note chips', () => {
  it('adds a phrase, then takes it out again', () => {
    const added = toggleNotePhrase('', 'No onion', 'en');
    expect(added).toBe('No onion');
    const two = toggleNotePhrase(added, 'Extra spicy', 'en');
    expect(two).toBe('No onion, Extra spicy');
    expect(noteHasPhrase(two, 'extra spicy')).toBe(true);
    expect(toggleNotePhrase(two, 'No onion', 'en')).toBe('Extra spicy');
  });

  it('keeps what was typed by hand and uses the Arabic comma', () => {
    expect(toggleNotePhrase('للطفل', 'بدون بصل', 'ar')).toBe('للطفل، بدون بصل');
    expect(noteHasPhrase('للطفل، بدون بصل', 'بدون بصل')).toBe(true);
    expect(noteHasPhrase('بدون بصل أخضر', 'بدون بصل')).toBe(false);
  });

  it('never grows past the length the data layer keeps', () => {
    expect(toggleNotePhrase('x'.repeat(198), 'Well done', 'en')).toHaveLength(200);
  });
});

describe('menu search', () => {
  it('finds an item by either language, ignoring case, accents and Arabic marks', () => {
    const karak = item('itm_karak');
    expect(matchesItem(karak, 'KARAK')).toBe(true);
    expect(matchesItem(karak, 'كرك')).toBe(true);
    expect(matchesItem(karak, 'biryani')).toBe(false);
    expect(matchesItem(item('itm_omani_breakfast'), 'عماني')).toBe(true);
  });

  it('searches the description too', () => {
    expect(matchesItem(item('itm_omani_breakfast'), 'labneh')).toBe(true);
  });
});

describe('orders and lines', () => {
  const order: Pick<Order, 'lines' | 'mode'> = {
    mode: 'dine_in',
    lines: [
      line({ id: 'a', itemId: 'itm_latte', qty: 2, status: 'draft' }),
      line({ id: 'b', itemId: 'itm_latte', qty: 1, status: 'draft' }),
      line({ id: 'c', itemId: 'itm_kunafa', qty: 3, status: 'sent', station: 'kitchen' }),
      line({ id: 'd', itemId: 'itm_karak', qty: 1, status: 'preparing' }),
      line({ id: 'e', itemId: 'itm_karak', qty: 2, status: 'ready' }),
      line({ id: 'f', itemId: 'itm_fries', qty: 1, status: 'served', station: 'kitchen' }),
      line({ id: 'g', itemId: 'itm_fries', qty: 5, status: 'void', station: 'kitchen' }),
    ],
  };

  it('counts units by kitchen state and leaves voided lines out', () => {
    expect(lineCounts(order)).toEqual({ draft: 3, cooking: 4, ready: 2, served: 1, units: 10 });
  });

  it('counts the units fired to each station', () => {
    expect(stationUnits(order.lines, ['c', 'd', 'e'])).toEqual({ kitchen: 3, barista: 3 });
    expect(stationUnits(order.lines, [])).toEqual({ kitchen: 0, barista: 0 });
  });

  it('adds up the unsent units of each menu item', () => {
    const units = draftUnitsByItem(order);
    expect(units.get('itm_latte')).toBe(3);
    expect(units.has('itm_kunafa')).toBe(false);
    expect(draftUnitsByItem(null).size).toBe(0);
  });

  it('treats only an empty order without a table as abandoned', () => {
    expect(isAbandonedOrder({ mode: 'takeaway', lines: [] })).toBe(true);
    expect(isAbandonedOrder({ mode: 'dine_in', lines: [] })).toBe(false);
    expect(isAbandonedOrder({ mode: 'takeaway', lines: [line({ status: 'void' })] })).toBe(false);
  });

  it('writes the modifiers of a line with the price of paid add-ons', () => {
    const withMods = line({
      modifiers: [
        { groupId: 'mod_spice', optionId: 'opt_hot', name_ar: 'حار', name_en: 'Hot', price: 0 },
        { groupId: 'mod_addons', optionId: 'opt_extra_cheese', name_ar: 'جبن إضافي', name_en: 'Extra cheese', price: 200 },
      ],
    });
    const amount = (baisa: number) => (baisa / 1000).toFixed(3);
    expect(modifierSummary(withMods, 'en', amount)).toBe('Hot, Extra cheese ⁦+0.200⁩');
    expect(modifierSummary(withMods, 'ar', amount)).toBe('حار، جبن إضافي ⁦+0.200⁩');
    expect(modifierSummary(line({}), 'en', amount)).toBe('');
  });

  it('counts the digits of a phone number', () => {
    expect(phoneDigits('+968 9123 4567')).toBe(11);
    expect(phoneDigits('91-23')).toBe(4);
  });
});

describe('floor map geometry', () => {
  const tables = data.branches.find((b) => b.id === BRANCH1_ID)!.tables;

  it('frames each zone around its tables', () => {
    const boxes = zoneBoxes(tables);
    expect(boxes.map((b) => b.zone).sort()).toEqual(['family', 'indoor', 'terrace']);
    const indoor = boxes.find((b) => b.zone === 'indoor')!;
    expect(indoor.tables).toBe(8);
    for (const table of tables.filter((t) => t.zone === 'indoor')) {
      expect(table.x).toBeGreaterThanOrEqual(indoor.x);
      expect(table.y).toBeGreaterThanOrEqual(indoor.y);
      expect(table.x + table.w).toBeLessThanOrEqual(indoor.x + indoor.w);
      expect(table.y + table.h).toBeLessThanOrEqual(indoor.y + indoor.h);
    }
  });

  it('returns nothing for an empty floor', () => {
    expect(zoneBoxes([])).toEqual([]);
  });

  it('seats a rectangular table along its two long edges', () => {
    const marks = seatMarks({ seats: 5, shape: 'rect' });
    expect(marks.filter((mark) => mark.side === 'top')).toHaveLength(3);
    expect(marks.filter((mark) => mark.side === 'bottom')).toHaveLength(2);
    expect(marks.filter((mark) => mark.side === 'top').map((mark) => mark.left)).toEqual([25, 50, 75]);
  });

  it('seats a round table around its edge, starting at the top', () => {
    const marks = seatMarks({ seats: 4, shape: 'round' });
    expect(marks).toHaveLength(4);
    expect(marks[0]!.left).toBeCloseTo(50);
    expect(marks[0]!.top).toBeCloseTo(0);
    expect(marks[1]!.left).toBeCloseTo(100);
    expect(marks[2]!.top).toBeCloseTo(100);
  });

  it('draws a banquet table with a bounded number of chairs', () => {
    expect(seatMarks({ seats: 40, shape: 'rect' })).toHaveLength(12);
    expect(seatMarks({ seats: 0, shape: 'rect' })).toEqual([]);
  });
});
