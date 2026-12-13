import { describe, expect, it } from 'vitest';
import { buildRestaurantSeed, kdsCounts, kdsTickets, type KdsTicket, type Order, type OrderLine, type Station } from '@/sectors/restaurant/data';
import {
  allDayTotals,
  averagePrep,
  boardTickets,
  createChimeMemory,
  defaultStationView,
  detectChimes,
  orderIdOfLine,
  parseStationView,
  splitLanes,
  viewCounts,
} from '../board';

const NOW = Date.parse('2026-12-12T09:30:00.000Z'); // 13:30 in Oman
const BRANCH = 'BR1';

let lineSeq = 0;
function line(patch: Partial<OrderLine> = {}): OrderLine {
  lineSeq += 1;
  return {
    id: `line-${lineSeq}`,
    itemId: 'biryani',
    categoryId: 'mains',
    name_ar: 'برياني دجاج',
    name_en: 'Chicken biryani',
    modifiers: [],
    qty: 1,
    unitPrice: 2200,
    vatable: true,
    station: 'kitchen',
    prepMinutes: 12,
    status: 'sent',
    batchId: 'b1',
    sentAt: '2026-12-12T09:00:00.000Z',
    ...patch,
  };
}

function ticket(patch: Partial<KdsTicket> & Pick<KdsTicket, 'key'>): KdsTicket {
  return {
    orderId: 'o1',
    orderIds: ['o1'],
    orderNumber: 'ORD-2026-00001',
    ticketNo: 1,
    batchId: patch.key.split(':')[0]!,
    station: (patch.key.split(':')[1] as Station) ?? 'kitchen',
    branchId: BRANCH,
    mode: 'takeaway',
    waiterId: 'RC-3002',
    lines: [line()],
    state: 'new',
    started: false,
    cancelled: false,
    sentAt: '2026-12-12T09:00:00.000Z',
    targetMinutes: 12,
    elapsedSeconds: 0,
    overdueSeconds: 0,
    waitingSeconds: 0,
    ...patch,
  };
}

function order(id: string, lines: OrderLine[], patch: Partial<Order> = {}): Order {
  return {
    id,
    number: `ORD-2026-${id}`,
    ticketNo: 1,
    branchId: BRANCH,
    mode: 'takeaway',
    lines,
    status: 'open',
    payments: [],
    openedAt: '2026-12-12T08:55:00.000Z',
    waiterId: 'RC-3002',
    ...patch,
  };
}

describe('station views', () => {
  it('reads the station from a link and ignores anything else', () => {
    expect(parseStationView('kitchen')).toBe('kitchen');
    expect(parseStationView('barista')).toBe('barista');
    expect(parseStationView('all')).toBe('all');
    expect(parseStationView('grill')).toBeNull();
    expect(parseStationView('')).toBeNull();
    expect(parseStationView(null)).toBeNull();
  });

  it('starts cooks and baristas on their own station and everyone else at the pass', () => {
    expect(defaultStationView('chef')).toBe('kitchen');
    expect(defaultStationView('barista')).toBe('barista');
    expect(defaultStationView('restaurant_manager')).toBe('all');
    expect(defaultStationView('cashier')).toBe('all');
    expect(defaultStationView('super_admin')).toBe('all');
    expect(defaultStationView(undefined)).toBe('all');
  });
});

describe('boardTickets on the seeded demo', () => {
  const { data } = buildRestaurantSeed(NOW);

  it('shows one station exactly as the selector returns it', () => {
    expect(boardTickets(data, 'kitchen', NOW)).toEqual(kdsTickets(data, 'kitchen', NOW));
    expect(boardTickets(data, 'barista', NOW)).toEqual(kdsTickets(data, 'barista', NOW));
  });

  it('merges both stations at the pass: oldest first, ready tickets last, nothing lost', () => {
    const all = boardTickets(data, 'all', NOW);
    const kitchen = kdsTickets(data, 'kitchen', NOW);
    const barista = kdsTickets(data, 'barista', NOW);
    expect(all).toHaveLength(kitchen.length + barista.length);
    expect(new Set(all.map((t) => t.key)).size).toBe(all.length);

    const firstReady = all.findIndex((t) => t.state === 'ready');
    const active = firstReady < 0 ? all : all.slice(0, firstReady);
    const ready = firstReady < 0 ? [] : all.slice(firstReady);
    expect(active.every((t) => t.state !== 'ready')).toBe(true);
    expect(ready.every((t) => t.state === 'ready')).toBe(true);
    expect(active.map((t) => t.sentAt)).toEqual([...active.map((t) => t.sentAt)].sort());
    expect(ready.map((t) => t.readyAt)).toEqual([...ready.map((t) => t.readyAt)].sort());
  });

  it('adds the station counters up for the pass view', () => {
    const counts = kdsCounts(data, NOW);
    expect(viewCounts(counts, 'kitchen')).toEqual(counts.kitchen);
    const all = viewCounts(counts, 'all');
    expect(all.active).toBe(counts.kitchen.active + counts.barista.active);
    expect(all.ready).toBe(counts.kitchen.ready + counts.barista.ready);
    expect(all.new + all.preparing + all.delayed).toBe(all.active);
    // The counters agree with the board (cancellation notices are not counted).
    const board = boardTickets(data, 'all', NOW).filter((t) => !t.cancelled);
    expect(board.filter((t) => t.state !== 'ready')).toHaveLength(all.active);
    expect(board.filter((t) => t.state === 'ready')).toHaveLength(all.ready);
  });

  it('totals the portions still to prepare, and nothing that is ready, served or cancelled', () => {
    const tickets = boardTickets(data, 'all', NOW);
    const rows = allDayTotals(tickets);
    const expected = tickets.flatMap((t) => t.lines).filter((l) => l.status === 'sent' || l.status === 'preparing');
    expect(rows.reduce((sum, row) => sum + row.qty, 0)).toBe(expected.reduce((sum, l) => sum + l.qty, 0));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((row) => row.qty)).toEqual([...rows.map((row) => row.qty)].sort((a, b) => b - a));
  });

  it('averages the tickets the seeded day has completed at each station', () => {
    const kitchen = averagePrep(data, 'kitchen', '2026-12-12');
    const barista = averagePrep(data, 'barista', '2026-12-12');
    const all = averagePrep(data, 'all', '2026-12-12');
    expect(kitchen.tickets).toBeGreaterThan(5);
    expect(barista.tickets).toBeGreaterThan(5);
    expect(all.tickets).toBe(kitchen.tickets + barista.tickets);
    // Drinks are quicker than the hot kitchen, and both are within their targets on average.
    expect(barista.seconds!).toBeLessThan(kitchen.seconds!);
    expect(kitchen.seconds!).toBeGreaterThan(60);
    expect(kitchen.seconds!).toBeLessThan(30 * 60);
    // Nothing was fired on a day far in the future.
    expect(averagePrep(data, 'all', '2031-01-01')).toEqual({ seconds: null, tickets: 0 });
  });
});

describe('splitLanes', () => {
  it('puts bumped tickets in the ready lane and hides acknowledged cancellation notices', () => {
    const tickets = [
      ticket({ key: 'a:kitchen', state: 'delayed' }),
      ticket({ key: 'b:kitchen', state: 'new', cancelled: true }),
      ticket({ key: 'c:kitchen', state: 'preparing', cancelled: true }),
      ticket({ key: 'd:kitchen', state: 'ready' }),
    ];
    const lanes = splitLanes(tickets, new Set(['c:kitchen', 'a:kitchen']));
    // An acknowledged key only hides a cancellation notice, never a live ticket.
    expect(lanes.active.map((t) => t.key)).toEqual(['a:kitchen', 'b:kitchen']);
    expect(lanes.ready.map((t) => t.key)).toEqual(['d:kitchen']);
    expect(splitLanes(tickets).active).toHaveLength(3);
  });
});

describe('allDayTotals', () => {
  it('groups by dish and size across tickets and counts what was started', () => {
    const large = { id: 'lg', name_ar: 'كبير', name_en: 'Large' };
    const tickets = [
      ticket({
        key: 'a:kitchen',
        lines: [line({ qty: 2 }), line({ qty: 1, size: large, status: 'preparing' }), line({ itemId: 'fries', name_en: 'Fries', name_ar: 'بطاطس', status: 'void' })],
      }),
      ticket({
        key: 'b:kitchen',
        lines: [line({ qty: 3, status: 'preparing' }), line({ qty: 4, status: 'ready' }), line({ qty: 5, status: 'served' }), line({ qty: 2, size: large })],
      }),
      ticket({ key: 'c:barista', lines: [line({ itemId: 'karak', name_en: 'Karak tea', name_ar: 'شاي كرك', station: 'barista', qty: 6 })] }),
    ];
    expect(allDayTotals(tickets).map((row) => [row.key, row.qty, row.startedQty, row.station])).toEqual([
      ['karak:', 6, 0, 'barista'],
      ['biryani:', 5, 3, 'kitchen'],
      ['biryani:lg', 3, 1, 'kitchen'],
    ]);
    expect(allDayTotals([])).toEqual([]);
  });
});

describe('averagePrep', () => {
  const at = (minutes: number) => new Date(Date.parse('2026-12-12T06:00:00.000Z') + minutes * 60_000).toISOString();

  it('measures each ticket from firing to its last line being ready', () => {
    const data = {
      activeBranchId: BRANCH,
      orders: [
        // 10 minutes: fired at 0, last line ready at 10.
        order('1', [
          line({ batchId: 'b1', sentAt: at(0), readyAt: at(6), status: 'served' }),
          line({ batchId: 'b1', sentAt: at(0), readyAt: at(10), status: 'ready' }),
          // A cancelled line and a drink at the other station do not count.
          line({ batchId: 'b1', sentAt: at(0), status: 'void' }),
          line({ batchId: 'b1', sentAt: at(0), readyAt: at(2), status: 'served', station: 'barista' }),
        ]),
        // 20 minutes, on a refunded bill: the kitchen still made it.
        order('2', [line({ batchId: 'b2', sentAt: at(30), readyAt: at(50), status: 'served' })], { status: 'void' }),
        // Still being made: left out.
        order('3', [line({ batchId: 'b3', sentAt: at(60), readyAt: at(65), status: 'ready' }), line({ batchId: 'b3', sentAt: at(60), status: 'preparing' })]),
        // Another branch, and yesterday: left out.
        order('4', [line({ batchId: 'b4', sentAt: at(0), readyAt: at(40), status: 'served' })], { branchId: 'BR2' }),
        order('5', [line({ batchId: 'b5', sentAt: at(-24 * 60), readyAt: at(-24 * 60 + 40), status: 'served' })]),
      ],
    };
    expect(averagePrep(data, 'kitchen', '2026-12-12')).toEqual({ seconds: 15 * 60, tickets: 2 });
    expect(averagePrep(data, 'barista', '2026-12-12')).toEqual({ seconds: 2 * 60, tickets: 1 });
    expect(averagePrep(data, 'all', '2026-12-12')).toEqual({ seconds: Math.round(((10 + 20 + 2) * 60) / 3), tickets: 3 });
    expect(averagePrep(data, 'kitchen', '2026-12-11')).toEqual({ seconds: 40 * 60, tickets: 1 });
    expect(averagePrep(data, 'kitchen', '2026-12-12', 'BR2')).toEqual({ seconds: 40 * 60, tickets: 1 });
  });

  it('belongs to the Oman day the ticket was fired on', () => {
    // 21:30 UTC on the 11th is 01:30 on the 12th in Oman.
    const data = { activeBranchId: BRANCH, orders: [order('1', [line({ sentAt: '2026-12-11T21:30:00.000Z', readyAt: '2026-12-11T21:38:00.000Z', status: 'served' })])] };
    expect(averagePrep(data, 'kitchen', '2026-12-12')).toEqual({ seconds: 8 * 60, tickets: 1 });
    expect(averagePrep(data, 'kitchen', '2026-12-11')).toEqual({ seconds: null, tickets: 0 });
  });
});

describe('orderIdOfLine', () => {
  it('finds the bill that holds a line after a split, and falls back to the ticket bill', () => {
    const moved = line();
    const kept = line();
    const data = { orders: [order('o1', [kept]), order('o2', [moved], { parentOrderId: 'o1' })] };
    const split = { orderId: 'o1', orderIds: ['o1', 'o2'] };
    expect(orderIdOfLine(data, split, kept.id)).toBe('o1');
    expect(orderIdOfLine(data, split, moved.id)).toBe('o2');
    expect(orderIdOfLine(data, split, 'gone')).toBe('o1');
  });
});

describe('detectChimes', () => {
  const SCOPE = 'BR1:kitchen';

  it('stays silent for the tickets found when the screen opens', () => {
    const memory = createChimeMemory();
    const board = [ticket({ key: 'a:kitchen' }), ticket({ key: 'b:kitchen', state: 'delayed' })];
    expect(detectChimes(memory, board, SCOPE)).toEqual({ arrived: [], delayed: [] });
    // … and on every later look at the same board.
    expect(detectChimes(memory, board, SCOPE)).toEqual({ arrived: [], delayed: [] });
  });

  it('chimes once for a key that was not on the board before', () => {
    const memory = createChimeMemory();
    detectChimes(memory, [ticket({ key: 'a:kitchen' })], SCOPE);
    const board = [ticket({ key: 'a:kitchen' }), ticket({ key: 'b:kitchen' })];
    expect(detectChimes(memory, board, SCOPE)).toEqual({ arrived: ['b:kitchen'], delayed: [] });
    expect(detectChimes(memory, board, SCOPE)).toEqual({ arrived: [], delayed: [] });
  });

  it('does not chime again when the same ticket moves to another bill, is recalled or comes back after a reload', () => {
    const memory = createChimeMemory();
    detectChimes(memory, [], SCOPE);
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', orderId: 'o1' })], SCOPE).arrived).toEqual(['a:kitchen']);
    // Split: the ticket now sits on two bills, shown under another one.
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', orderId: 'o2', orderIds: ['o2', 'o1'] })], SCOPE).arrived).toEqual([]);
    // Bumped, gone for a moment while the data reloads, then recalled.
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'ready' })], SCOPE).arrived).toEqual([]);
    expect(detectChimes(memory, [], SCOPE).arrived).toEqual([]);
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'preparing', started: true })], SCOPE).arrived).toEqual([]);
  });

  it('raises the delay alert once when a ticket runs past its target', () => {
    const memory = createChimeMemory();
    detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'preparing' })], SCOPE);
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'delayed' })], SCOPE)).toEqual({ arrived: [], delayed: ['a:kitchen'] });
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'delayed' })], SCOPE)).toEqual({ arrived: [], delayed: [] });
    // Bumped and recalled while still late: it was announced already.
    detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'ready' })], SCOPE);
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'delayed' })], SCOPE)).toEqual({ arrived: [], delayed: [] });
  });

  it('gives a ticket that is late on arrival the arrival chime only', () => {
    const memory = createChimeMemory();
    detectChimes(memory, [], SCOPE);
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'delayed' })], SCOPE)).toEqual({ arrived: ['a:kitchen'], delayed: [] });
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen', state: 'delayed' })], SCOPE)).toEqual({ arrived: [], delayed: [] });
  });

  it('never chimes for a ticket first seen ready or as a cancellation notice', () => {
    const memory = createChimeMemory();
    detectChimes(memory, [], SCOPE);
    const board = [ticket({ key: 'a:kitchen', state: 'ready' }), ticket({ key: 'b:kitchen', cancelled: true })];
    expect(detectChimes(memory, board, SCOPE)).toEqual({ arrived: [], delayed: [] });
  });

  it('takes the tickets of another station or branch as known when the cook switches to it', () => {
    const memory = createChimeMemory();
    detectChimes(memory, [ticket({ key: 'a:kitchen' })], SCOPE);
    const barista = [ticket({ key: 'b:barista' }), ticket({ key: 'c:barista', state: 'delayed' })];
    expect(detectChimes(memory, barista, 'BR1:barista')).toEqual({ arrived: [], delayed: [] });
    // A ticket that arrives after the switch does chime …
    expect(detectChimes(memory, [...barista, ticket({ key: 'd:barista' })], 'BR1:barista').arrived).toEqual(['d:barista']);
    // … and going back to the first station does not replay what happened there meanwhile.
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen' }), ticket({ key: 'e:kitchen' })], SCOPE)).toEqual({ arrived: [], delayed: [] });
    expect(detectChimes(memory, [ticket({ key: 'a:kitchen' }), ticket({ key: 'e:kitchen' }), ticket({ key: 'f:kitchen' })], SCOPE).arrived).toEqual(['f:kitchen']);
  });
});
