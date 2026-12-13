/**
 * Pure helpers of the point-of-sale ordering screen: option selection rules of the item sheet, kitchen-note
 * chips, menu search, floor-map geometry, line counts and count wording. No store access.
 */
import { matchesSearch } from '@/core/ui';
import type { Lang } from '@/core/types';
import type { DiningTable, MenuItem, ModifierGroup, Order, OrderLine, Station, TableZone } from '@/sectors/restaurant/data';

/* -------------------------------------------------------------------------- */
/*  Count wording                                                             */
/* -------------------------------------------------------------------------- */

export interface CountForms {
  en: { one: string; other: string };
  /** `one` and `two` are complete phrases (صنف واحد / صنفان); `few` (3–10) and `many` (11+) follow the number. */
  ar: { one: string; two: string; few: string; many: string };
  /** Complete phrase for none ("No items" / "لا أصناف"); without it, none is written "0" with the plural. */
  zero?: { en: string; ar: string };
}

export const ITEM_FORMS: CountForms = {
  en: { one: 'item', other: 'items' },
  ar: { one: 'صنف واحد', two: 'صنفان', few: 'أصناف', many: 'صنفاً' },
  zero: { en: 'No items', ar: 'لا أصناف' },
};

export const GUEST_FORMS: CountForms = {
  en: { one: 'guest', other: 'guests' },
  ar: { one: 'ضيف واحد', two: 'ضيفان', few: 'ضيوف', many: 'ضيفاً' },
};

export const SEAT_FORMS: CountForms = {
  en: { one: 'seat', other: 'seats' },
  ar: { one: 'مقعد واحد', two: 'مقعدان', few: 'مقاعد', many: 'مقعداً' },
};

/** `"3 items"` / `"3 أصناف"` with the right plural in either language. */
export function countLabel(count: number, forms: CountForms, lang: Lang): string {
  if (count === 0 && forms.zero) return forms.zero[lang];
  if (lang === 'en') return `${count} ${count === 1 ? forms.en.one : forms.en.other}`;
  if (count === 1) return forms.ar.one;
  if (count === 2) return forms.ar.two;
  const tail = count % 100;
  // None takes the plural ("0 أصناف"), never the accusative singular of 11 and more.
  return count === 0 || (tail >= 3 && tail <= 10) ? `${count} ${forms.ar.few}` : `${count} ${forms.ar.many}`;
}

/** Join phrases as a sentence list: `a and b` / `a وb`, commas before that. */
export function joinList(parts: readonly string[], lang: Lang): string {
  if (parts.length <= 1) return parts[0] ?? '';
  const head = parts.slice(0, -1).join(lang === 'ar' ? '، ' : ', ');
  const last = parts[parts.length - 1]!;
  return lang === 'ar' ? `${head} و${last}` : `${head} and ${last}`;
}

/* -------------------------------------------------------------------------- */
/*  Item sheet: sizes and modifier rules                                      */
/* -------------------------------------------------------------------------- */

/** The modifier groups attached to an item, in the order the item lists them. */
export function groupsOf(item: Pick<MenuItem, 'modifierGroupIds'>, groups: readonly ModifierGroup[]): ModifierGroup[] {
  return item.modifierGroupIds.map((id) => groups.find((g) => g.id === id)).filter((g): g is ModifierGroup => !!g);
}

/** Does tapping the item open the item sheet (it has sizes or options to choose)? */
export function itemHasOptions(item: Pick<MenuItem, 'sizes' | 'modifierGroupIds'>, groups: readonly ModifierGroup[]): boolean {
  return (item.sizes?.length ?? 0) > 0 || groupsOf(item, groups).some((g) => g.options.length > 0);
}

/** How many of a group's options are in the selection. */
export function chosenInGroup(group: ModifierGroup, selected: readonly string[]): number {
  let count = 0;
  for (const option of group.options) if (selected.includes(option.id)) count += 1;
  return count;
}

/**
 * Tap an option of a group. A chosen option is released; in a single-choice group (`max` 1) the tapped option
 * replaces the other one; in a multi-choice group the tap is ignored once `max` options are chosen.
 */
export function toggleOption(group: ModifierGroup, selected: readonly string[], optionId: string): string[] {
  if (!group.options.some((o) => o.id === optionId)) return [...selected];
  if (selected.includes(optionId)) return selected.filter((id) => id !== optionId);
  if (group.max <= 1) {
    const others = new Set(group.options.map((o) => o.id));
    return [...selected.filter((id) => !others.has(id)), optionId];
  }
  if (chosenInGroup(group, selected) >= group.max) return [...selected];
  return [...selected, optionId];
}

/** An option that cannot be tapped right now: the group is full and this option is not one of the chosen. */
export function optionLocked(group: ModifierGroup, selected: readonly string[], optionId: string): boolean {
  return group.max > 1 && !selected.includes(optionId) && chosenInGroup(group, selected) >= group.max;
}

/** Required groups that still miss a choice. */
export function missingGroups(groups: readonly ModifierGroup[], selected: readonly string[]): ModifierGroup[] {
  return groups.filter((g) => chosenInGroup(g, selected) < g.min);
}

export type GroupRule = { kind: 'exactly'; n: number } | { kind: 'upTo'; n: number } | { kind: 'range'; min: number; max: number } | { kind: 'atLeast'; n: number };

/** The selection rule of a group in words: exactly n, up to n, between min and max. */
export function groupRule(group: Pick<ModifierGroup, 'min' | 'max' | 'options'>): GroupRule {
  const max = Math.min(group.max, group.options.length);
  if (group.min <= 0) return { kind: 'upTo', n: max };
  if (group.min >= max) return { kind: 'exactly', n: group.min };
  return { kind: 'range', min: group.min, max };
}

/** Keep only the options that still exist on the item's groups (a line edited after the menu changed). */
export function validSelection(groups: readonly ModifierGroup[], selected: readonly string[]): string[] {
  const known = new Set(groups.flatMap((g) => g.options.map((o) => o.id)));
  return selected.filter((id) => known.has(id));
}

/* -------------------------------------------------------------------------- */
/*  Kitchen note chips                                                        */
/* -------------------------------------------------------------------------- */

/** Longest kitchen note the data layer keeps. */
export const NOTE_MAX = 200;

const NOTE_SEPARATORS = /\s*[,،;؛\n]\s*/;

const notePhrases = (note: string): string[] =>
  note
    .split(NOTE_SEPARATORS)
    .map((part) => part.trim())
    .filter(Boolean);

const samePhrase = (a: string, b: string): boolean => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Is the quick-note phrase already part of the note? */
export function noteHasPhrase(note: string, phrase: string): boolean {
  return notePhrases(note).some((part) => samePhrase(part, phrase));
}

/** Add the phrase to the note (comma separated in the note's language), or take it out when it is already there. */
export function toggleNotePhrase(note: string, phrase: string, lang: Lang): string {
  const separator = lang === 'ar' ? '، ' : ', ';
  const parts = notePhrases(note);
  const next = parts.some((part) => samePhrase(part, phrase)) ? parts.filter((part) => !samePhrase(part, phrase)) : [...parts, phrase];
  return next.join(separator).slice(0, NOTE_MAX);
}

/* -------------------------------------------------------------------------- */
/*  Menu search                                                               */
/* -------------------------------------------------------------------------- */

/** Does the item match what was typed? Both languages and the description are searched. */
export function matchesItem(item: Pick<MenuItem, 'name_ar' | 'name_en' | 'description_ar' | 'description_en'>, query: string): boolean {
  return matchesSearch(`${item.name_ar} ${item.name_en} ${item.description_ar} ${item.description_en}`, query);
}

/* -------------------------------------------------------------------------- */
/*  Orders and lines                                                          */
/* -------------------------------------------------------------------------- */

export interface LineCounts {
  /** Units keyed but not sent yet. */
  draft: number;
  /** Units at a station (sent or being prepared). */
  cooking: number;
  /** Units ready at the pass. */
  ready: number;
  /** Units already served. */
  served: number;
  /** Units on the bill (everything but voided lines). */
  units: number;
}

/** Units of an order by kitchen state. */
export function lineCounts(order: Pick<Order, 'lines'>): LineCounts {
  const counts: LineCounts = { draft: 0, cooking: 0, ready: 0, served: 0, units: 0 };
  for (const line of order.lines) {
    if (line.status === 'void') continue;
    counts.units += line.qty;
    if (line.status === 'draft') counts.draft += line.qty;
    else if (line.status === 'ready') counts.ready += line.qty;
    else if (line.status === 'served') counts.served += line.qty;
    else counts.cooking += line.qty;
  }
  return counts;
}

/** Units fired to each station by one `sendToKitchen` call. */
export function stationUnits(lines: readonly OrderLine[], lineIds: readonly string[]): Record<Station, number> {
  const units: Record<Station, number> = { kitchen: 0, barista: 0 };
  const fired = new Set(lineIds);
  for (const line of lines) if (fired.has(line.id)) units[line.station] += line.qty;
  return units;
}

/** Unsent units of each menu item on an order — the count badge on the menu tiles. */
export function draftUnitsByItem(order: Pick<Order, 'lines'> | null | undefined): Map<string, number> {
  const units = new Map<string, number>();
  if (!order) return units;
  for (const line of order.lines) {
    if (line.status === 'draft') units.set(line.itemId, (units.get(line.itemId) ?? 0) + line.qty);
  }
  return units;
}

/** An order without a table that holds nothing at all: holding it would only leave an empty ticket in the queue. */
export function isAbandonedOrder(order: Pick<Order, 'mode' | 'lines'>): boolean {
  return order.mode !== 'dine_in' && order.lines.length === 0;
}

/** Modifiers of a line as one phrase, paid add-ons with their price: `Hot, Extra cheese +0.200`. */
export function modifierSummary(line: Pick<OrderLine, 'modifiers'>, lang: Lang, amount: (baisa: number) => string): string {
  return line.modifiers
    .map((mod) => {
      const name = lang === 'ar' ? mod.name_ar || mod.name_en : mod.name_en || mod.name_ar;
      // The isolate keeps "+0.200" together and left-to-right inside an Arabic phrase.
      return mod.price > 0 ? `${name} ⁦+${amount(mod.price)}⁩` : name;
    })
    .join(lang === 'ar' ? '، ' : ', ');
}

/** Digits of a phone number as typed (spaces, dashes and a leading + ignored). */
export function phoneDigits(phone: string): number {
  return phone.replace(/\D/g, '').length;
}

/* -------------------------------------------------------------------------- */
/*  Floor map geometry                                                        */
/* -------------------------------------------------------------------------- */

export interface ZoneBox {
  zone: TableZone;
  /** Percent of the floor plane. */
  x: number;
  y: number;
  w: number;
  h: number;
  tables: number;
}

/** The area each zone covers on the floor plane: the bounding box of its tables, in percent of the plane. */
export function zoneBoxes(tables: readonly DiningTable[]): ZoneBox[] {
  const boxes = new Map<TableZone, { x1: number; y1: number; x2: number; y2: number; tables: number }>();
  for (const table of tables) {
    const box = boxes.get(table.zone);
    const x2 = table.x + table.w;
    const y2 = table.y + table.h;
    if (!box) boxes.set(table.zone, { x1: table.x, y1: table.y, x2, y2, tables: 1 });
    else {
      box.x1 = Math.min(box.x1, table.x);
      box.y1 = Math.min(box.y1, table.y);
      box.x2 = Math.max(box.x2, x2);
      box.y2 = Math.max(box.y2, y2);
      box.tables += 1;
    }
  }
  return Array.from(boxes, ([zone, box]) => ({ zone, x: box.x1, y: box.y1, w: box.x2 - box.x1, h: box.y2 - box.y1, tables: box.tables }));
}

export interface SeatMark {
  /** Position of the chair's centre in percent of the table's own box (may lie outside 0–100). */
  left: number;
  top: number;
  /** The chair faces the table from above / below (a flat pill) or from the side (round tables use dots). */
  side: 'top' | 'bottom' | 'round';
}

/** Where to draw the chairs of a table: along the two long edges of a rectangle, around a round table. */
export function seatMarks(table: Pick<DiningTable, 'seats' | 'shape'>, limit = 12): SeatMark[] {
  const seats = Math.max(0, Math.min(limit, Math.floor(table.seats)));
  if (seats === 0) return [];
  if (table.shape === 'round') {
    return Array.from({ length: seats }, (_, i) => {
      const angle = (2 * Math.PI * i) / seats - Math.PI / 2;
      return { left: 50 + 50 * Math.cos(angle), top: 50 + 50 * Math.sin(angle), side: 'round' as const };
    });
  }
  const top = Math.ceil(seats / 2);
  const bottom = seats - top;
  const along = (count: number, side: 'top' | 'bottom'): SeatMark[] =>
    Array.from({ length: count }, (_, i) => ({ left: ((i + 1) * 100) / (count + 1), top: side === 'top' ? 0 : 100, side }));
  return [...along(top, 'top'), ...along(bottom, 'bottom')];
}
