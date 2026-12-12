import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addLine,
  bumpTicket,
  KDS_CANCEL_NOTICE_SECONDS,
  kdsCounts,
  kdsTickets,
  payOrder,
  recallTicket,
  serveTicket,
  setLineStatus,
  startLines,
  voidLine,
  voidOrder,
} from '..';
import { BIRYANI, CAKE, data, dineIn, errorOf, fire, KARAK, LATTE, MANAGER_PIN, must, orderById, resetAll, shiftOpen, signIn, T, takeaway } from './helpers';

const START = Date.parse('2026-12-12T08:00:00.000Z');
const MIN = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  resetAll();
});
afterEach(() => vi.useRealTimers());

const at = (minutes: number) => vi.setSystemTime(START + minutes * MIN);
const kitchen = (now = Date.now()) => kdsTickets(data(), 'kitchen', now);
const barista = (now = Date.now()) => kdsTickets(data(), 'barista', now);

describe('kdsTickets', () => {
  it('splits an order into one ticket per station and batch', () => {
    const order = dineIn(1, [BIRYANI, CAKE, LATTE, { ...KARAK, qty: 2, note: 'no sugar' }], 3);
    expect(kitchen()).toEqual([]); // nothing fired yet
    const batch = fire(order.id);

    const [k] = kitchen();
    const [b] = barista();
    expect(kitchen()).toHaveLength(1);
    expect(barista()).toHaveLength(1);
    expect(k).toMatchObject({
      key: `${batch}:kitchen`,
      orderId: order.id,
      orderIds: [order.id],
      orderNumber: order.number,
      ticketNo: 1,
      batchId: batch,
      station: 'kitchen',
      mode: 'dine_in',
      tableId: T(1),
      tableLabel: 'T1',
      guests: 3,
      state: 'new',
      started: false,
      cancelled: false,
      targetMinutes: 14, // the biryani is the slowest line
      elapsedSeconds: 0,
      overdueSeconds: 0,
    });
    expect(k!.lines.map((l) => l.itemId)).toEqual(['biryani', 'cake']);
    expect(b).toMatchObject({ station: 'barista', targetMinutes: 4 });
    expect(b!.lines.map((l) => [l.itemId, l.qty, l.note])).toEqual([
      ['latte', 1, undefined],
      ['karak', 2, 'no sugar'],
    ]);

    // A second round is a separate ticket.
    at(2);
    must(addLine(order.id, CAKE));
    fire(order.id);
    expect(kitchen().map((t) => t.lines.length)).toEqual([2, 1]);
  });

  it('moves a ticket through new, preparing, delayed and ready by status and elapsed time', () => {
    const order = takeaway([BIRYANI]);
    const batch = fire(order.id);
    expect(kitchen()[0]!.state).toBe('new');

    at(13.9);
    expect(kitchen()[0]).toMatchObject({ state: 'new', elapsedSeconds: 834, overdueSeconds: 0 });
    // Past its 14 minute target without being started: delayed.
    at(14.1);
    expect(kitchen()[0]).toMatchObject({ state: 'delayed', started: false, overdueSeconds: 6 });

    at(1);
    signIn('chef');
    must(startLines(order.id, batch, 'kitchen'));
    expect(kitchen()[0]).toMatchObject({ state: 'preparing', started: true });
    expect(kitchen(START + 20 * MIN)[0]).toMatchObject({ state: 'delayed', started: true, elapsedSeconds: 1200, overdueSeconds: 360 });

    at(16);
    must(bumpTicket(order.id, batch, 'kitchen'));
    // Ready: the prep timer stops at the bump; the waiting timer starts.
    expect(kitchen(START + 19 * MIN)[0]).toMatchObject({ state: 'ready', elapsedSeconds: 960, overdueSeconds: 120, waitingSeconds: 180 });
    expect(orderById(order.id).lines[0]).toMatchObject({ status: 'ready' });

    at(17);
    signIn('waiter');
    must(serveTicket(order.id, batch, 'kitchen'));
    expect(kitchen()).toEqual([]);
    expect(orderById(order.id).lines[0]).toMatchObject({ status: 'served' });
    expect(orderById(order.id).lines[0]!.servedAt).toBeDefined();
  });

  it('uses the station default target when the lines carry none', () => {
    const order = takeaway([WATERLESS]);
    fire(order.id);
    expect(barista(START + 2.9 * MIN)[0]!.state).toBe('new');
    expect(barista(START + 3.1 * MIN)[0]!.state).toBe('delayed'); // karak: 3 minutes
  });

  it('sorts the oldest ticket first and ready tickets last', () => {
    const a = takeaway([BIRYANI]);
    const batchA = fire(a.id);
    at(1);
    const b = takeaway([CAKE]);
    fire(b.id);
    at(2);
    const c = takeaway([BIRYANI]);
    fire(c.id);
    expect(kitchen().map((t) => t.orderId)).toEqual([a.id, b.id, c.id]);
    must(bumpTicket(a.id, batchA, 'kitchen'));
    expect(kitchen().map((t) => [t.orderId, t.state])).toEqual([
      [b.id, 'new'],
      [c.id, 'new'],
      [a.id, 'ready'],
    ]);
    expect(kdsCounts(data())).toEqual({
      kitchen: { new: 2, preparing: 0, delayed: 0, ready: 1, active: 2 },
      barista: { new: 0, preparing: 0, delayed: 0, ready: 0, active: 0 },
    });
  });

  it('recalls a bumped ticket back onto the board', () => {
    const order = takeaway([LATTE, KARAK]);
    const batch = fire(order.id);
    must(bumpTicket(order.id, batch, 'barista'));
    expect(barista()[0]!.state).toBe('ready');
    expect(errorOf(bumpTicket(order.id, batch, 'barista'))).toBe('nothing_to_bump');
    must(recallTicket(order.id, batch, 'barista'));
    expect(barista()[0]).toMatchObject({ state: 'preparing', started: true });
    expect(orderById(order.id).lines.every((l) => l.status === 'preparing' && !l.readyAt)).toBe(true);
    expect(errorOf(recallTicket(order.id, batch, 'barista'))).toBe('nothing_to_recall');
    expect(errorOf(serveTicket(order.id, batch, 'barista'))).toBe('nothing_to_serve');
    expect(errorOf(startLines(order.id, batch, 'barista'))).toBe('nothing_to_start');
    expect(errorOf(startLines(order.id, 'nope', 'barista'))).toBe('ticket_not_found');
    expect(errorOf(startLines(order.id, batch, 'kitchen'))).toBe('ticket_not_found');
  });

  it('keeps tickets of paid takeaway orders on the board until they are handed over', () => {
    shiftOpen();
    const order = takeaway([LATTE]);
    must(payOrder(order.id, [{ method: 'card', amount: 1500 }])); // paying fires the unsent line
    expect(barista()).toHaveLength(1);
    expect(barista()[0]).toMatchObject({ state: 'new', mode: 'takeaway' });
  });

  it('shows a voided line struck through on its ticket and announces a fully cancelled ticket', () => {
    const order = takeaway([BIRYANI, CAKE]);
    const batch = fire(order.id);
    const [biryani, cake] = orderById(order.id).lines;
    must(voidLine(order.id, cake!.id, { reason: 'Out of cake' }));
    let [ticket] = kitchen();
    expect(ticket).toMatchObject({ state: 'new', cancelled: false });
    expect(ticket!.lines.map((l) => l.status)).toEqual(['sent', 'void']);
    // The voided line no longer counts for the bump.
    must(bumpTicket(order.id, batch, 'kitchen'));
    expect(orderById(order.id).lines.map((l) => l.status)).toEqual(['ready', 'void']);
    must(recallTicket(order.id, batch, 'kitchen'));

    at(1);
    must(voidLine(order.id, biryani!.id, { reason: 'Guest left' }));
    [ticket] = kitchen();
    expect(ticket).toMatchObject({ cancelled: true });
    expect(kdsCounts(data()).kitchen.active).toBe(0); // a notice, not work
    expect(kitchen(Date.now() + (KDS_CANCEL_NOTICE_SECONDS + 1) * 1000)).toEqual([]);
  });

  it('announces the tickets of a cancelled order for a short while', () => {
    const order = dineIn(2, [BIRYANI, LATTE]);
    fire(order.id);
    at(3);
    must(voidOrder(order.id, { reason: 'Guests left' }));
    expect(kitchen()[0]).toMatchObject({ cancelled: true });
    expect(barista()[0]).toMatchObject({ cancelled: true });
    expect(kitchen(Date.now() + (KDS_CANCEL_NOTICE_SECONDS + 1) * 1000)).toEqual([]);
  });
});

/** A karak — the fastest drink on the tiny menu (3 minutes). */
const WATERLESS = KARAK;

describe('station roles', () => {
  it('lets the chef work the kitchen and the barista the bar, each only their own', () => {
    const order = takeaway([BIRYANI, LATTE]);
    const batch = fire(order.id);

    signIn('chef');
    expect(errorOf(startLines(order.id, batch, 'barista'))).toBe('forbidden');
    expect(startLines(order.id, batch, 'kitchen').ok).toBe(true);
    signIn('barista');
    expect(errorOf(bumpTicket(order.id, batch, 'kitchen'))).toBe('forbidden');
    expect(bumpTicket(order.id, batch, 'barista').ok).toBe(true);
    signIn('cashier');
    expect(errorOf(bumpTicket(order.id, batch, 'kitchen'))).toBe('forbidden');
    expect(errorOf(recallTicket(order.id, batch, 'barista'))).toBe('forbidden');
    // Anyone on the floor may hand a ready ticket over.
    expect(serveTicket(order.id, batch, 'barista').ok).toBe(true);
    signIn('restaurant_manager');
    expect(bumpTicket(order.id, batch, 'kitchen').ok).toBe(true);
  });
});

describe('setLineStatus', () => {
  it('moves one line forward or one step back, never from draft or void', () => {
    const order = takeaway([BIRYANI, CAKE, KARAK]);
    const [biryani, cake] = order.lines;
    expect(errorOf(setLineStatus(order.id, biryani!.id, 'preparing'))).toBe('invalid_transition'); // still a draft
    fire(order.id);
    expect(must(setLineStatus(order.id, biryani!.id, 'preparing')).lines[0]).toMatchObject({ status: 'preparing' });
    expect(must(setLineStatus(order.id, biryani!.id, 'ready')).lines[0]!.readyAt).toBeDefined();
    expect(errorOf(setLineStatus(order.id, biryani!.id, 'sent'))).toBe('invalid_transition');
    expect(must(setLineStatus(order.id, biryani!.id, 'preparing')).lines[0]!.readyAt).toBeUndefined();
    must(setLineStatus(order.id, biryani!.id, 'ready'));
    expect(must(setLineStatus(order.id, biryani!.id, 'served')).lines[0]).toMatchObject({ status: 'served' });
    expect(must(setLineStatus(order.id, biryani!.id, 'ready')).lines[0]!.servedAt).toBeUndefined();
    // Half a ticket ready keeps the ticket in preparation.
    expect(kitchen()[0]).toMatchObject({ state: 'preparing' });
    must(setLineStatus(order.id, cake!.id, 'ready'));
    expect(kitchen()[0]).toMatchObject({ state: 'ready' });

    must(voidLine(order.id, cake!.id, { reason: 'Dropped', managerPin: MANAGER_PIN }));
    expect(errorOf(setLineStatus(order.id, cake!.id, 'ready'))).toBe('invalid_transition');
    expect(errorOf(setLineStatus(order.id, 'nope', 'ready'))).toBe('line_not_found');
    expect(errorOf(setLineStatus('missing', cake!.id, 'ready'))).toBe('order_not_found');
  });
});
