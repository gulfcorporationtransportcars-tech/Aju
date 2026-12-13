import { beforeEach, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@/core/audit';
import { todayISO } from '@/core/date';
import { profitAndLoss, useLedger } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import {
  addCashMovement,
  addLine,
  adjustIngredientStock,
  applyDiscount,
  bumpTicket,
  closeShift,
  kdsTickets,
  LEDGER,
  logWastage,
  mergeOrders,
  moveOrderToTable,
  openOrder,
  orderTotals,
  payOrder,
  persistedRestaurantState,
  receiveRestock,
  removeDiscount,
  revenueToday,
  sendToKitchen,
  serveTicket,
  shiftRunningTotals,
  splitOrderByLines,
  startLines,
  tableStates,
  voidLine,
  voidOrder,
  zReport,
  type AddLineInput,
  type Order,
  type PaymentInput,
} from '..';
import { data, ledgerTotal, nonIntegerMoney, resetAll, shiftOpen, T } from './helpers';

beforeEach(resetAll);

const MENU: AddLineInput[] = [
  { itemId: 'biryani', modifierOptionIds: ['opt_mild'] },
  { itemId: 'biryani', modifierOptionIds: ['opt_hot'] },
  { itemId: 'cake' },
  { itemId: 'latte' },
  { itemId: 'latte', sizeId: 'large', modifierOptionIds: ['opt_shot'] },
  { itemId: 'latte', modifierOptionIds: ['opt_cheese', 'opt_syrup'] },
  { itemId: 'karak' },
  { itemId: 'water' },
];

/** What must be true of the store after any sequence of actions. */
function expectInvariants(): void {
  const d = data();
  // Stock: the lots of a row add up to what is on the shelf.
  for (const row of d.stock) {
    const lots = row.batches.reduce((sum, b) => sum + b.qty, 0);
    expect(Math.abs(lots - Math.max(0, row.stockQty)), row.ingredientId).toBeLessThan(0.001);
    expect(row.batches.every((b) => b.qty > 0)).toBe(true);
  }
  // Orders: unique ids and numbers, no line on two bills.
  expect(new Set(d.orders.map((o) => o.number)).size).toBe(d.orders.length);
  const lineIds = d.orders.flatMap((o) => o.lines.map((l) => l.id));
  expect(new Set(lineIds).size).toBe(lineIds.length);
  const receipts = d.orders.filter((o) => o.receiptNo).map((o) => o.receiptNo);
  expect(new Set(receipts).size).toBe(receipts.length);
  for (const order of d.orders) {
    if (!order.totals) continue;
    expect(order.payments.reduce((sum, p) => sum + p.amount, 0)).toBe(order.totals.total);
    expect(order.totals.taxable + order.totals.exempt + order.totals.vat).toBe(order.totals.total);
    expect(order.totals.subtotal - order.totals.discount).toBe(order.totals.taxable + order.totals.exempt);
  }
  // Floor map: every open dine-in bill is on exactly one table, and the table totals add up.
  const states = tableStates(d);
  const openDineIn = d.orders.filter((o) => o.status === 'open' && o.mode === 'dine_in');
  expect(states.flatMap((s) => s.orders.map((o) => o.id)).sort()).toEqual(openDineIn.map((o) => o.id).sort());
  expect(states.reduce((sum, s) => sum + s.total, 0)).toBe(openDineIn.reduce((sum, o) => sum + orderTotals(o).total, 0));
  // Sales, ledger and shift agree.
  const sales = d.orders.filter((o) => o.status === 'paid');
  const net = sales.reduce((sum, o) => sum + o.totals!.taxable + o.totals!.exempt, 0);
  const vat = sales.reduce((sum, o) => sum + o.totals!.vat, 0);
  const cogs = sales.reduce((sum, o) => sum + (o.cogs ?? 0), 0);
  expect(revenueToday(d)).toMatchObject({ orders: sales.length, net, vat, cogs });
  const pnl = profitAndLoss(useLedger.getState().entries, { sector: 'restaurant' });
  expect(pnl.revenue).toBe(net);
  expect(pnl.outputVat).toBe(vat);
  expect(ledgerTotal(LEDGER.FOOD_COST)).toBe(cogs);
  const shift = d.shifts[0]!;
  const totals = shiftRunningTotals(d, shift.id)!;
  expect(totals.tenders.cash + totals.tenders.card + totals.tenders.delivery_app).toBe(totals.total + totals.refunds.total);
  // The shift's sales are the day's sales and the ledger's: refunds taken back out.
  expect([totals.netSales, totals.vat, totals.total, totals.orders]).toEqual([net, vat, net + vat, sales.length]);
  expect(nonIntegerMoney(persistedRestaurantState(d))).toEqual([]);
}

describe('a random day at the till', () => {
  it('keeps stock, bills, shift, ledger and sales consistent whatever the staff do', () => {
    const t = seededTools(561_007);
    const shift = shiftOpen(100_000);
    const openOnes = (): Order[] => data().orders.filter((o) => o.status === 'open');
    const pick = <X,>(list: readonly X[]): X | undefined => (list.length ? list[Math.floor(t.rnd() * list.length)] : undefined);
    const tenders = (order: Order): PaymentInput[] => {
      const total = orderTotals(order).total;
      if (total === 0) return [];
      if (order.mode === 'delivery' && order.channel === 'talabat') return [{ method: 'delivery_app', amount: total }];
      const roll = t.rnd();
      if (roll < 0.4) return [{ method: 'cash', amount: Math.ceil(total / 1000) * 1000 }];
      if (roll < 0.8) return [{ method: 'card', amount: total }];
      const card = Math.max(1, Math.floor(total / 3));
      return [
        { method: 'card', amount: card },
        { method: 'cash', amount: total - card + t.int(0, 3) * 500 },
      ];
    };
    const tally: Record<string, number> = {};
    const did = (name: string, ok: boolean) => {
      if (ok) tally[name] = (tally[name] ?? 0) + 1;
    };

    for (let step = 0; step < 700; step++) {
      const roll = t.rnd();
      const order = pick(openOnes());
      if (roll < 0.16) {
        const mode = t.pick(['dine_in', 'dine_in', 'takeaway', 'drive_up', 'delivery'] as const);
        did(
          'open',
          openOrder(
            mode === 'dine_in' ? { mode, tableId: T(t.int(1, 4)), guests: t.int(1, 6) } : mode === 'delivery' ? { mode, channel: t.pick(['talabat', 'own_driver'] as const) } : { mode },
          ).ok,
        );
      } else if (roll < 0.42 && order) {
        did('line', addLine(order.id, { ...t.pick(MENU), qty: t.int(1, 3) }).ok);
      } else if (roll < 0.52 && order) {
        did('send', sendToKitchen(order.id).ok);
      } else if (roll < 0.58) {
        const station = t.pick(['kitchen', 'barista'] as const);
        const ticket = pick(kdsTickets(data(), station).filter((k) => !k.cancelled));
        if (ticket) {
          const action = ticket.state === 'ready' ? serveTicket : t.chance(0.5) ? bumpTicket : startLines;
          did('kds', action(ticket.orderId, ticket.batchId, station).ok);
        }
      } else if (roll < 0.62 && order && order.lines.length) {
        did('voidLine', voidLine(order.id, t.pick(order.lines).id, { reason: 'Changed mind' }).ok);
      } else if (roll < 0.66 && order) {
        const result = order.discount
          ? removeDiscount(order.id)
          : applyDiscount(order.id, t.chance(0.6) ? { kind: 'percent', value: t.int(5, 50), reason: 'Promo' } : { kind: 'amount', value: 200, reason: 'Voucher' });
        did('discount', result.ok);
      } else if (roll < 0.7 && order) {
        const lines = order.lines.filter((l) => l.status !== 'void');
        const line = pick(lines);
        if (line) did('split', splitOrderByLines(order.id, [[line.qty > 1 && t.chance(0.5) ? { lineId: line.id, qty: 1 } : line.id]]).ok);
      } else if (roll < 0.73 && order) {
        const other = pick(openOnes().filter((o) => o.id !== order.id));
        if (other) did('merge', mergeOrders(order.id, other.id).ok);
      } else if (roll < 0.76 && order) {
        did('move', moveOrderToTable(order.id, T(t.int(1, 4))).ok);
      } else if (roll < 0.9 && order) {
        did('pay', payOrder(order.id, tenders(order)).ok);
      } else if (roll < 0.93) {
        const closed = pick(data().orders.filter((o) => o.status === 'paid'));
        const target = t.chance(0.5) ? closed : order;
        if (target) did('void', voidOrder(target.id, { reason: 'Complaint', restock: t.chance(0.3) }).ok);
      } else if (roll < 0.95) {
        did('cash', addCashMovement(shift.id, { kind: t.pick(['drop', 'pay_in', 'pay_out'] as const), amount: t.int(1, 30) * 500, reason: 'Till' }).ok);
      } else if (roll < 0.97) {
        did('wastage', logWastage(t.chance(0.5) ? { ingredientId: 'ing_milk', qty: t.int(50, 900), reason: 'spoiled' } : { menuItemId: 'cake', qty: 1, reason: 'dropped' }).ok);
      } else if (roll < 0.985) {
        did(
          'restock',
          receiveRestock({ supplier: 'Supplier', supplierInvoiceNo: `S-${step}`, date: todayISO(), lines: [{ ingredientId: t.pick(['ing_milk', 'ing_chicken', 'ing_beans']), qty: t.int(1, 5) * 1000, packCost: t.int(5, 60) * 100 }] }).ok,
        );
      } else {
        did('count', adjustIngredientStock(t.pick(['ing_flour', 'ing_eggs', 'ing_milk']), { countedQty: t.int(0, 400) * 10 }).ok);
      }
      if (step % 10 === 0) expectInvariants();
    }
    expectInvariants();

    // Every kind of action actually happened.
    for (const name of ['open', 'line', 'send', 'kds', 'voidLine', 'discount', 'split', 'merge', 'move', 'pay', 'void', 'cash', 'wastage', 'restock', 'count']) {
      expect(tally[name] ?? 0, name).toBeGreaterThan(0);
    }
    expect(tally.pay).toBeGreaterThan(30);

    // Blind close: the expected cash is exactly what an independent count of the day gives.
    const d = data();
    const cashIn = d.orders.filter((o) => o.shiftId === shift.id).reduce((sum, o) => sum + o.payments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0), 0);
    const cashRefunds = d.orders.reduce((sum, o) => sum + (o.refund?.cash ?? 0), 0);
    const moves = d.shifts[0]!.movements;
    const moved = (kind: string) => moves.filter((m) => m.kind === kind).reduce((sum, m) => sum + m.amount, 0);
    const expected = 100_000 + cashIn - cashRefunds - moved('drop') - moved('pay_out') + moved('pay_in');
    expect(expected).toBeGreaterThanOrEqual(0);
    const closed = closeShift(shift.id, { countedCash: expected + 250, force: true });
    expect(closed.ok && closed.value.expectedCash).toBe(expected);
    const z = zReport(data(), shift.id)!;
    expect(z.variance).toBe(250);
    expect(z.grossSales - z.discounts - z.refunds.net!).toBe(z.netSales);
    expect(z.netSales + z.vat).toBe(z.total);
    expect(Object.values(z.byMode).reduce((sum, m) => sum + m.total, 0)).toBe(z.total);
    expect(verifyAuditChain().valid).toBe(true);
  });
});
