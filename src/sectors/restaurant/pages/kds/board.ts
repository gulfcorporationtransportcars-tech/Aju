/**
 * Presentation logic of the kitchen display, kept pure so it can be tested
 * without a browser: which tickets a station view shows and in what order,
 * the "all day" totals, today's average preparation time, and which tickets
 * deserve a chime.
 */
import type { Role } from '@/core/auth';
import { toOmanDate, todayISO } from '@/core/date';
import type { ISODate } from '@/core/types';
import {
  kdsTickets,
  STATIONS,
  type KdsStationCounts,
  type KdsTicket,
  type Order,
  type OrderLine,
  type RestaurantData,
  type Station,
} from '@/sectors/restaurant/data';

/** What the display shows: one station, or every station at once (the expo / pass view). */
export type StationView = Station | 'all';
export const STATION_VIEWS: readonly StationView[] = ['kitchen', 'barista', 'all'];

/** The `?station=` value of a link, when it names a view. */
export function parseStationView(value: string | null | undefined): StationView | null {
  return STATION_VIEWS.includes(value as StationView) ? (value as StationView) : null;
}

/** The view a role starts on: cooks see the hot kitchen, baristas their own station, everyone else the pass. */
export function defaultStationView(role: Role | null | undefined): StationView {
  if (role === 'chef') return 'kitchen';
  if (role === 'barista') return 'barista';
  return 'all';
}

export const stationsOf = (view: StationView): readonly Station[] => (view === 'all' ? STATIONS : [view]);

/** Oldest first, ready tickets last (longest-waiting first) — the order of `kdsTickets`, across stations. */
function compareTickets(a: KdsTicket, b: KdsTicket): number {
  const readyDiff = Number(a.state === 'ready') - Number(b.state === 'ready');
  if (readyDiff !== 0) return readyDiff;
  return a.state === 'ready'
    ? (a.readyAt ?? '').localeCompare(b.readyAt ?? '') || a.key.localeCompare(b.key)
    : a.sentAt.localeCompare(b.sentAt) || a.key.localeCompare(b.key);
}

/** Live tickets of a view. A single station is already sorted by the selector; the pass view merges both. */
export function boardTickets(data: RestaurantData, view: StationView, now: number, branchId: string = data.activeBranchId): KdsTicket[] {
  if (view !== 'all') return kdsTickets(data, view, now, branchId);
  return STATIONS.flatMap((station) => kdsTickets(data, station, now, branchId)).sort(compareTickets);
}

export interface BoardLanes {
  /** New, preparing and delayed tickets (and cancellation notices), oldest first. */
  active: KdsTicket[];
  /** Bumped tickets waiting to be handed over, longest-waiting first. */
  ready: KdsTicket[];
}

export function splitLanes(tickets: readonly KdsTicket[], hidden: ReadonlySet<string> = new Set()): BoardLanes {
  const lanes: BoardLanes = { active: [], ready: [] };
  for (const ticket of tickets) {
    if (ticket.state === 'ready') lanes.ready.push(ticket);
    else if (!(ticket.cancelled && hidden.has(ticket.key))) lanes.active.push(ticket);
  }
  return lanes;
}

/** Counters of a view: one station's, or both added up. */
export function viewCounts(counts: Record<Station, KdsStationCounts>, view: StationView): KdsStationCounts {
  const total: KdsStationCounts = { new: 0, preparing: 0, delayed: 0, ready: 0, active: 0 };
  for (const station of stationsOf(view)) {
    const tally = counts[station];
    total.new += tally.new;
    total.preparing += tally.preparing;
    total.delayed += tally.delayed;
    total.ready += tally.ready;
    total.active += tally.active;
  }
  return total;
}

/** Lines the station still has to make. */
const TO_PREPARE: readonly OrderLine['status'][] = ['sent', 'preparing'];

export interface AllDayRow {
  /** `<itemId>:<sizeId>` */
  key: string;
  itemId: string;
  name_ar: string;
  name_en: string;
  size?: OrderLine['size'];
  station: Station;
  /** Portions still to prepare across every ticket on the board. */
  qty: number;
  /** How many of them somebody has already started. */
  startedQty: number;
}

/**
 * "All day": how many portions of each dish (per size) the tickets on the
 * board still ask for — largest quantity first.
 */
export function allDayTotals(tickets: readonly KdsTicket[]): AllDayRow[] {
  const rows = new Map<string, AllDayRow>();
  for (const ticket of tickets) {
    for (const line of ticket.lines) {
      if (!TO_PREPARE.includes(line.status)) continue;
      const key = `${line.itemId}:${line.size?.id ?? ''}`;
      let row = rows.get(key);
      if (!row) {
        row = { key, itemId: line.itemId, name_ar: line.name_ar, name_en: line.name_en, station: line.station, qty: 0, startedQty: 0 };
        if (line.size) row.size = line.size;
        rows.set(key, row);
      }
      row.qty += line.qty;
      if (line.status === 'preparing') row.startedQty += line.qty;
    }
  }
  return Array.from(rows.values()).sort((a, b) => b.qty - a.qty || a.name_en.localeCompare(b.name_en) || a.key.localeCompare(b.key));
}

export interface PrepAverage {
  /** Mean seconds from firing to the bump, or `null` when nothing was completed today. */
  seconds: number | null;
  /** Tickets completed today that the mean is taken over. */
  tickets: number;
}

/**
 * Average preparation time of the tickets fired today (Oman date) at the
 * view's stations: from the moment a ticket was sent until its last line was
 * ready. Tickets still being worked on and cancelled lines are left out.
 */
export function averagePrep(
  data: Pick<RestaurantData, 'orders' | 'activeBranchId'>,
  view: StationView,
  today: ISODate = todayISO(),
  branchId: string = data.activeBranchId,
): PrepAverage {
  const stations = stationsOf(view);
  const tickets = new Map<string, { first: number; last: number; open: boolean }>();
  for (const order of data.orders as readonly Order[]) {
    if (order.branchId !== branchId) continue;
    for (const line of order.lines) {
      if (!line.batchId || !line.sentAt || line.status === 'void' || !stations.includes(line.station)) continue;
      if (toOmanDate(line.sentAt) !== today) continue;
      const key = `${line.batchId}:${line.station}`;
      const sent = Date.parse(line.sentAt);
      const ready = line.readyAt ? Date.parse(line.readyAt) : null;
      const ticket = tickets.get(key);
      if (!ticket) tickets.set(key, { first: sent, last: ready ?? sent, open: ready === null });
      else {
        if (sent < ticket.first) ticket.first = sent;
        if (ready === null) ticket.open = true;
        else if (ready > ticket.last) ticket.last = ready;
      }
    }
  }
  let total = 0;
  let count = 0;
  for (const ticket of tickets.values()) {
    if (ticket.open) continue;
    total += Math.max(0, ticket.last - ticket.first);
    count += 1;
  }
  return { seconds: count > 0 ? Math.round(total / count / 1000) : null, tickets: count };
}

/** The bill that holds a line of a ticket (a ticket can span several bills after a split). */
export function orderIdOfLine(data: Pick<RestaurantData, 'orders'>, ticket: Pick<KdsTicket, 'orderId' | 'orderIds'>, lineId: string): string {
  for (const id of ticket.orderIds) {
    const order = data.orders.find((o) => o.id === id);
    if (order?.lines.some((line) => line.id === lineId)) return id;
  }
  return ticket.orderId;
}

/* -------------------------------------------------------------------------- */
/*  Chimes                                                                    */
/* -------------------------------------------------------------------------- */

/** What the display has already announced. Lives for as long as the screen is open. */
export interface ChimeMemory {
  /** The board (branch and station view) the memory was last compared with; another board is absorbed silently. */
  scope: string | null;
  /** Ticket keys that have been on the board. */
  seen: Set<string>;
  /** Ticket keys whose delay has been announced. */
  delayed: Set<string>;
}

export const createChimeMemory = (): ChimeMemory => ({ scope: null, seen: new Set(), delayed: new Set() });

export interface ChimeEvents {
  /** Keys of tickets that arrived since the last look. */
  arrived: string[];
  /** Keys of tickets that ran past their target since the last look. */
  delayed: string[];
}

/**
 * Compare the board with what was announced before and remember it.
 *
 * A ticket chimes once, when its key (`<batchId>:<station>`) is first seen
 * while it still needs work; it never chimes again after a bill split, a
 * merge, a table move, a recall or a reload of the data. A ticket that runs
 * past its target raises the delay alert once. The tickets found when the
 * screen opens, or when the cook switches to another station or branch
 * (`scope` names the board being shown), are taken as known: nothing sounds
 * for them.
 */
export function detectChimes(memory: ChimeMemory, tickets: readonly KdsTicket[], scope: string): ChimeEvents {
  const events: ChimeEvents = { arrived: [], delayed: [] };
  const silent = memory.scope !== scope;
  memory.scope = scope;
  for (const ticket of tickets) {
    const fresh = !memory.seen.has(ticket.key);
    memory.seen.add(ticket.key);
    const late = ticket.state === 'delayed' && !memory.delayed.has(ticket.key);
    if (late) memory.delayed.add(ticket.key);
    if (silent || ticket.cancelled || ticket.state === 'ready') continue;
    // A ticket that is already late when it first shows up gets the arrival chime only.
    if (fresh) events.arrived.push(ticket.key);
    else if (late) events.delayed.push(ticket.key);
  }
  return events;
}
