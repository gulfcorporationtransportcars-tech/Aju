/** Kitchen & barista display rules: start, bump, recall and serve tickets. */
import { err, ok, type Result } from '@/core/types';
import type { KdsError, LineStatusError } from '../errors';
import { stationPermission } from '../permissions';
import type { Tx } from '../tx';
import type { LineStatus, Order, OrderLine, Station } from '../types';

type KitchenStatus = Extract<LineStatus, 'sent' | 'preparing' | 'ready' | 'served'>;

/** Move a line to a kitchen status, stamping or clearing the timestamps that go with it. */
function moveLine(line: OrderLine, to: KitchenStatus, now: string): OrderLine {
  const next: OrderLine = { ...line, status: to };
  if (to === 'sent') {
    delete next.startedAt;
    delete next.readyAt;
    delete next.servedAt;
  } else if (to === 'preparing') {
    next.startedAt = line.startedAt ?? now;
    delete next.readyAt;
    delete next.servedAt;
  } else if (to === 'ready') {
    next.startedAt = line.startedAt ?? now;
    next.readyAt = line.status === 'served' && line.readyAt ? line.readyAt : now;
    delete next.servedAt;
  } else {
    next.startedAt = line.startedAt ?? now;
    next.readyAt = line.readyAt ?? now;
    next.servedAt = now;
  }
  return next;
}

/** Apply a transition to every line of a ticket that is in one of the `from` statuses. */
function moveTicket<E extends KdsError>(
  tx: Tx,
  orderId: string,
  batchId: string,
  station: Station,
  from: readonly LineStatus[],
  to: KitchenStatus,
  nothing: E,
  permission: 'station' | 'serve',
): Result<Order, KdsError> {
  if (!tx.can(permission === 'serve' ? 'serve' : stationPermission(station))) return err('forbidden');
  const order = tx.order(orderId);
  const inTicket = (line: OrderLine) => line.batchId === batchId && line.station === station;
  if (!order || !order.lines.some(inTicket)) return err('ticket_not_found');
  if (!order.lines.some((line) => inTicket(line) && from.includes(line.status))) return err(nothing);
  const now = tx.now;
  const next: Order = {
    ...order,
    lines: order.lines.map((line) => (inTicket(line) && from.includes(line.status) ? moveLine(line, to, now) : line)),
  };
  tx.put('orders', next);
  return ok(next);
}

/** Start working on a ticket: its `sent` lines become `preparing`. */
export function startLines(tx: Tx, orderId: string, batchId: string, station: Station): Result<Order, KdsError> {
  return moveTicket(tx, orderId, batchId, station, ['sent'], 'preparing', 'nothing_to_start', 'station');
}

/** One-tap bump: every line of the ticket that is not void or already out becomes `ready`. */
export function bumpTicket(tx: Tx, orderId: string, batchId: string, station: Station): Result<Order, KdsError> {
  return moveTicket(tx, orderId, batchId, station, ['sent', 'preparing'], 'ready', 'nothing_to_bump', 'station');
}

/** Undo a bump: the ticket's `ready` lines go back to `preparing` and the ticket returns to the board. */
export function recallTicket(tx: Tx, orderId: string, batchId: string, station: Station): Result<Order, KdsError> {
  return moveTicket(tx, orderId, batchId, station, ['ready'], 'preparing', 'nothing_to_recall', 'station');
}

/** The ticket was handed over: its `ready` lines become `served` and it leaves the board. */
export function serveTicket(tx: Tx, orderId: string, batchId: string, station: Station): Result<Order, KdsError> {
  return moveTicket(tx, orderId, batchId, station, ['ready'], 'served', 'nothing_to_serve', 'serve');
}

const TRANSITIONS: Record<KitchenStatus, readonly KitchenStatus[]> = {
  sent: ['preparing', 'ready'],
  preparing: ['ready', 'sent'],
  ready: ['served', 'preparing'],
  served: ['ready'],
};

/**
 * Move a single line along the kitchen flow: forward (`sent → preparing →
 * ready → served`, or straight to `ready`) or one step back to correct a
 * mistake. Draft and void lines cannot be moved.
 */
export function setLineStatus(tx: Tx, orderId: string, lineId: string, status: LineStatus): Result<Order, LineStatusError> {
  const order = tx.order(orderId);
  if (!order) return err('order_not_found');
  const line = order.lines.find((l) => l.id === lineId);
  if (!line) return err('line_not_found');
  const serving = status === 'served' || line.status === 'served';
  if (!tx.can(serving ? 'serve' : stationPermission(line.station))) return err('forbidden');
  const allowed = TRANSITIONS[line.status as KitchenStatus];
  if (!allowed || !(allowed as readonly LineStatus[]).includes(status)) return err('invalid_transition');
  const next: Order = { ...order, lines: order.lines.map((l) => (l.id === lineId ? moveLine(l, status as KitchenStatus, tx.now) : l)) };
  tx.put('orders', next);
  return ok(next);
}
