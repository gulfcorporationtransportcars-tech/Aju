import { describe, expect, it } from 'vitest';
import type { Order, OrderLine, VatMode, ZReport } from '@/sectors/restaurant/data';
import {
  DENOMINATIONS,
  countedPieces,
  countedTotal,
  documentStatus,
  filterRows,
  kitchenTimings,
  movementSigned,
  movementTotals,
  orderRows,
  parseStatusFilter,
  presetPeriod,
  rowCounts,
  salesOfRows,
  tenderMethods,
  varianceState,
  zReportSections,
} from '../lib';

const VAT: VatMode = { vatEnabled: true, ratePct: 5, menuPricesIncludeVat: true };
const BRANCH = 'BR1-MAWALEH';

function line(patch: Partial<OrderLine> = {}): OrderLine {
  return {
    id: 'l1',
    itemId: 'itm_latte',
    categoryId: 'cat_coffee',
    name_ar: 'لاتيه',
    name_en: 'Latte',
    modifiers: [],
    qty: 1,
    unitPrice: 2100,
    vatable: true,
    station: 'barista',
    prepMinutes: 5,
    status: 'served',
    ...patch,
  };
}

function order(patch: Partial<Order> = {}): Order {
  return {
    id: 'o1',
    number: 'ORD-2026-00001',
    ticketNo: 1,
    branchId: BRANCH,
    mode: 'takeaway',
    lines: [line()],
    status: 'open',
    payments: [],
    openedAt: '2026-12-13T05:00:00.000Z',
    waiterId: 'RC-3002',
    ...patch,
  };
}

const paidTotals = { subtotal: 2000, discount: 0, taxable: 2000, exempt: 0, vat: 100, total: 2100, ratePct: 5, gross: 2100, discountGross: 0, itemCount: 1 };

function paid(patch: Partial<Order> = {}): Order {
  return order({
    status: 'paid',
    receiptNo: 'RC-2026-00009',
    paidAt: '2026-12-13T05:10:00.000Z',
    totals: paidTotals,
    payments: [{ id: 'p1', method: 'cash', amount: 2100, tendered: 5000, change: 2900 }],
    cashierId: 'RC-3002',
    shiftId: 's1',
    ...patch,
  });
}

function refunded(at: string, patch: Partial<Order> = {}): Order {
  return paid({
    status: 'void',
    voidedAt: at,
    void: { reason: 'wrong order', approvedBy: 'RC-3001', by: 'RC-3002', at, amount: 2100 },
    refund: { shiftId: 's1', at, total: 2100, cash: 2100, card: 0, delivery_app: 0, restocked: false },
    ...patch,
  });
}

describe('drawer count', () => {
  it('lists the Omani notes and coins largest first', () => {
    expect(DENOMINATIONS.map((d) => d.value)).toEqual([50_000, 20_000, 10_000, 5_000, 1_000, 500, 100, 50, 25, 10, 5]);
    expect(DENOMINATIONS.filter((d) => d.kind === 'coin').map((d) => d.value)).toEqual([50, 25, 10, 5]);
  });

  it('totals a count to the baisa', () => {
    const counts = { n20: 4, n5: 3, n1: 2, n500b: 3, n100b: 1, c50b: 2, c25b: 1, c5b: 3 };
    expect(countedTotal(counts)).toBe(80_000 + 15_000 + 2_000 + 1_500 + 100 + 100 + 25 + 15);
    expect(countedPieces(counts)).toBe(19);
  });

  it('ignores blanks, negatives, fractions and unknown denominations', () => {
    expect(countedTotal({})).toBe(0);
    expect(countedTotal({ n10: -2, n1: Number.NaN, n5: 2.9, bogus: 7 })).toBe(10_000);
    expect(countedPieces({ n10: -2, n5: 2.9 })).toBe(2);
  });
});

describe('variance', () => {
  it('names the three outcomes', () => {
    expect(varianceState(0)).toBe('balanced');
    expect(varianceState(350)).toBe('over');
    expect(varianceState(-350)).toBe('short');
  });
});

describe('orders register', () => {
  it('names what became of an order', () => {
    expect(documentStatus(order())).toBe('open');
    expect(documentStatus(paid())).toBe('paid');
    expect(documentStatus(refunded('2026-12-13T06:00:00.000Z'))).toBe('refunded');
    expect(documentStatus(order({ status: 'void', void: { reason: 'left', approvedBy: 'RC-3001', by: 'RC-3002', at: '2026-12-13T05:20:00.000Z', amount: 2100 } }))).toBe('cancelled');
    expect(documentStatus(order({ status: 'void', mergedInto: 'o2' }))).toBe('merged');
    expect(documentStatus(order({ status: 'void' }))).toBe('discarded');
  });

  it('gives a refunded receipt two rows that net to nothing on the same day', () => {
    const rows = orderRows([refunded('2026-12-13T06:00:00.000Z')], VAT, BRANCH);
    expect(rows.map((r) => [r.kind, r.status, r.total])).toEqual([
      ['refund', 'refund', -2100],
      ['order', 'refunded', 2100],
    ]);
    expect(salesOfRows(rows)).toEqual({ receipts: 0, net: 0, vat: 0, total: 0 });
  });

  it('shows a refund of an earlier day as negative sales on the refund day', () => {
    // Paid on the 12th (Oman time), refunded on the 13th.
    const rows = orderRows([refunded('2026-12-13T06:00:00.000Z', { paidAt: '2026-12-12T10:00:00.000Z' })], VAT, BRANCH);
    const today = filterRows(rows, { period: { from: '2026-12-13', to: '2026-12-13' }, mode: 'all', status: 'all', tender: 'all', query: '' });
    expect(today).toHaveLength(1);
    expect(today[0]!.kind).toBe('refund');
    expect(salesOfRows(today)).toEqual({ receipts: -1, net: -2000, vat: -100, total: -2100 });
    const yesterday = filterRows(rows, { period: { from: '2026-12-12', to: '2026-12-12' }, mode: 'all', status: 'all', tender: 'all', query: '' });
    expect(salesOfRows(yesterday)).toEqual({ receipts: 1, net: 2000, vat: 100, total: 2100 });
  });

  it('dates a row by the Oman day, not the UTC day', () => {
    // 21:30 UTC on the 12th is 01:30 on the 13th in Oman.
    const [row] = orderRows([paid({ paidAt: '2026-12-12T21:30:00.000Z' })], VAT, BRANCH);
    expect(row!.date).toBe('2026-12-13');
  });

  it('shows the running bill of an open order and the bill of a cancelled one, and counts neither as sales', () => {
    const cancelled = order({ id: 'o2', number: 'ORD-2026-00002', status: 'void', voidedAt: '2026-12-13T05:30:00.000Z', void: { reason: 'left', approvedBy: 'RC-3001', by: 'RC-3002', at: '2026-12-13T05:30:00.000Z', amount: 4700 } });
    const discarded = order({ id: 'o3', number: 'ORD-2026-00003', status: 'void', voidedAt: '2026-12-13T05:31:00.000Z', lines: [] });
    const rows = orderRows([order(), cancelled, discarded], VAT, BRANCH);
    const byId = new Map(rows.map((r) => [r.order.id, r]));
    expect(byId.get('o1')!.total).toBe(2100);
    expect(byId.get('o2')!.total).toBe(4700);
    expect(byId.get('o3')!.total).toBeNull();
    expect(salesOfRows(rows).total).toBe(0);
    expect(rowCounts(rows)).toMatchObject({ open: 1, cancelled: 1, discarded: 1, paid: 0 });
  });

  it('leaves out other branches and sorts newest first', () => {
    const rows = orderRows(
      [paid({ id: 'a', paidAt: '2026-12-13T05:10:00.000Z' }), paid({ id: 'b', number: 'ORD-2026-00002', paidAt: '2026-12-13T07:10:00.000Z' }), paid({ id: 'c', branchId: 'BR2' })],
      VAT,
      BRANCH,
    );
    expect(rows.map((r) => r.order.id)).toEqual(['b', 'a']);
  });

  it('filters by mode, status, tender and what was typed', () => {
    const rows = orderRows(
      [
        paid({ id: 'cash', number: 'ORD-2026-00011', receiptNo: 'RC-2026-00021' }),
        paid({ id: 'card', number: 'ORD-2026-00012', receiptNo: 'RC-2026-00022', mode: 'drive_up', carPlate: '54321 BH', payments: [{ id: 'p', method: 'card', amount: 2100 }] }),
        order({ id: 'open', number: 'ORD-2026-00013', mode: 'dine_in', tableId: 'BR1-T3' }),
        refunded('2026-12-13T06:00:00.000Z', { id: 'ref', number: 'ORD-2026-00014', receiptNo: 'RC-2026-00023' }),
      ],
      VAT,
      BRANCH,
    );
    const base = { period: { from: '2026-12-13', to: '2026-12-13' }, mode: 'all', status: 'all', tender: 'all', query: '' } as const;
    const ids = (patch: object, extra?: (row: (typeof rows)[number]) => string) => filterRows(rows, { ...base, ...patch }, extra).map((r) => r.key).sort();
    expect(ids({ mode: 'drive_up' })).toEqual(['card']);
    expect(ids({ status: 'open' })).toEqual(['open']);
    expect(ids({ status: 'paid' })).toEqual(['card', 'cash']);
    expect(ids({ status: 'refunded' })).toEqual(['ref', 'ref:refund']);
    expect(ids({ tender: 'card' })).toEqual(['card']);
    expect(ids({ query: '54321' })).toEqual(['card']);
    expect(ids({ query: 'rc-2026-00021' })).toEqual(['cash']);
    expect(ids({ query: '#1' }).length).toBe(5);
    expect(ids({ query: 'T3' }, (row) => (row.order.tableId === 'BR1-T3' ? 'T3' : ''))).toEqual(['open']);
    expect(ids({ period: { from: '2026-12-12', to: '2026-12-12' } })).toEqual([]);
  });

  it('lists the tenders of an order once each, in a fixed order', () => {
    expect(
      tenderMethods({
        payments: [
          { id: '1', method: 'card', amount: 1 },
          { id: '2', method: 'cash', amount: 1 },
          { id: '3', method: 'card', amount: 1 },
        ],
      }),
    ).toEqual(['cash', 'card']);
  });

  it('reads the status filter from a link', () => {
    expect(parseStatusFilter('open')).toBe('open');
    expect(parseStatusFilter('nonsense')).toBe('all');
    expect(parseStatusFilter(null)).toBe('all');
  });

  it('keeps the period presets inside the days whose documents are kept', () => {
    expect(presetPeriod('today', '2026-12-13')).toEqual({ from: '2026-12-13', to: '2026-12-13' });
    expect(presetPeriod('yesterday', '2026-12-13')).toEqual({ from: '2026-12-12', to: '2026-12-12' });
    expect(presetPeriod('recent', '2026-12-13')).toEqual({ from: '2026-12-10', to: '2026-12-13' });
    expect(presetPeriod('day', '2026-12-13', '2026-12-11')).toEqual({ from: '2026-12-11', to: '2026-12-11' });
    expect(presetPeriod('day', '2026-12-13', '2026-11-01')).toEqual({ from: '2026-12-10', to: '2026-12-10' });
    expect(presetPeriod('day', '2026-12-13', '2027-01-01')).toEqual({ from: '2026-12-13', to: '2026-12-13' });
    expect(presetPeriod('day', '2026-12-13', '')).toEqual({ from: '2026-12-13', to: '2026-12-13' });
  });
});

describe('kitchen timings', () => {
  it('groups fired lines into one ticket per batch and station', () => {
    const tickets = kitchenTimings({
      lines: [
        line({ id: 'a', station: 'kitchen', prepMinutes: 12, batchId: 'b1', sentAt: '2026-12-13T05:00:00.000Z', startedAt: '2026-12-13T05:02:00.000Z', readyAt: '2026-12-13T05:10:00.000Z', servedAt: '2026-12-13T05:12:00.000Z' }),
        line({ id: 'b', station: 'kitchen', prepMinutes: 8, batchId: 'b1', sentAt: '2026-12-13T05:00:00.000Z', startedAt: '2026-12-13T05:03:00.000Z', readyAt: '2026-12-13T05:14:00.000Z', servedAt: '2026-12-13T05:15:00.000Z' }),
        line({ id: 'c', station: 'barista', batchId: 'b1', sentAt: '2026-12-13T05:00:00.000Z', status: 'preparing', startedAt: '2026-12-13T05:01:00.000Z' }),
        line({ id: 'd', status: 'draft' }),
      ],
    });
    expect(tickets.map((t) => [t.station, t.stage])).toEqual([
      ['barista', 'preparing'],
      ['kitchen', 'served'],
    ]);
    const kitchen = tickets[1]!;
    expect(kitchen.targetMinutes).toBe(12);
    expect(kitchen.prepSeconds).toBe(14 * 60);
    expect(kitchen.late).toBe(true);
    expect(kitchen.startedAt).toBe('2026-12-13T05:02:00.000Z');
    expect(kitchen.servedAt).toBe('2026-12-13T05:15:00.000Z');
    expect(tickets[0]!.prepSeconds).toBeUndefined();
  });

  it('is ready only when every line that was made is ready, and leaves voided lines out', () => {
    const [ticket] = kitchenTimings({
      lines: [
        line({ id: 'a', batchId: 'b1', sentAt: '2026-12-13T05:00:00.000Z', status: 'ready', readyAt: '2026-12-13T05:04:00.000Z' }),
        line({ id: 'b', batchId: 'b1', sentAt: '2026-12-13T05:00:00.000Z', status: 'void' }),
      ],
    });
    expect(ticket!.stage).toBe('ready');
    expect(ticket!.voidedLines).toBe(1);
    expect(ticket!.late).toBe(false);
    const [cancelled] = kitchenTimings({ lines: [line({ batchId: 'b2', sentAt: '2026-12-13T05:00:00.000Z', status: 'void' })] });
    expect(cancelled!.stage).toBe('void');
  });
});

describe('Z-report lines', () => {
  const z: ZReport = {
    shiftId: 's1',
    orders: 44,
    guests: 75,
    grossSales: 200_194,
    discounts: 753,
    discountCount: 1,
    netSales: 199_441,
    vat: 9_969,
    total: 209_410,
    tenders: { cash: 67_833, card: 107_227, delivery_app: 34_350 },
    byMode: {
      dine_in: { orders: 13, net: 99_000, total: 104_560 },
      takeaway: { orders: 17, net: 48_000, total: 51_200 },
      drive_up: { orders: 5, net: 20_000, total: 21_500 },
      delivery: { orders: 9, net: 32_441, total: 32_150 },
    },
    refunds: { count: 1, total: 6_800, cash: 6_800, card: 0, delivery_app: 0 },
    voidedOrders: { count: 1, amount: 4_700 },
    voidedLines: { count: 2, amount: 2_200 },
    cashDrops: 30_000,
    payIns: 5_000,
    payOuts: 2_500,
    averageTicket: 4_533,
    cogs: 52_000,
    shiftNumber: 'SHF-2026-00347',
    branchId: BRANCH,
    cashierId: 'RC-3002',
    openedAt: '2026-12-12T20:10:00.000Z',
    closedAt: '2026-12-13T01:49:00.000Z',
    closedBy: 'RC-3002',
    openingFloat: 50_000,
    cashSales: 67_833,
    cashRefunds: 6_800,
    expectedCash: 83_533,
    countedCash: 98_700,
    variance: 15_167,
    openOrdersAtClose: 7,
  };

  it('reconciles the drawer line by line', () => {
    const drawer = zReportSections(z).find((s) => s.id === 'drawer')!;
    const values = drawer.lines.map((l) => l.value);
    expect(values).toEqual([50_000, 67_833, -6_800, -30_000, -2_500, 5_000, 83_533, 98_700, 15_167]);
    // float + cash sales − refunds − drops − pay-outs + pay-ins = expected; counted − expected = variance
    expect(values.slice(0, 6).reduce((a, b) => a + b, 0)).toBe(values[6]);
    expect(values[7]! - values[6]!).toBe(values[8]);
  });

  it('adds the tenders up to what was collected and shows deductions as negatives', () => {
    const sections = zReportSections(z);
    const tenders = sections.find((s) => s.id === 'tenders')!;
    // Collected, less what was refunded: the net collected closes the tenders.
    expect(tenders.lines.map((l) => l.value).slice(-3)).toEqual([z.total, -6_800, z.total - 6_800]);
    const sales = sections.find((s) => s.id === 'sales')!;
    // A report stored before refunds were taken out of the sales prints as it was.
    expect(sales.lines.map((l) => l.value).slice(0, 5)).toEqual([200_194, -753, 199_441, 9_969, 209_410]);
    const voids = sections.find((s) => s.id === 'voids')!;
    expect(voids.lines.map((l) => [l.count, l.value])).toEqual([
      [2, 2_200],
      [1, 4_700],
      [1, -6_800],
      [undefined, -6_800],
    ]);
    expect(sections.find((s) => s.id === 'modes')!.lines.map((l) => l.count)).toEqual([13, 17, 5, 9]);
  });

  it('takes refunds out of the sales and the VAT, so the Z-report ties to the day and the ledger', () => {
    // 45 receipts issued, one of 6.800 (6.476 + 0.324 VAT) refunded in the shift.
    const after: ZReport = {
      ...z,
      receiptsIssued: 45,
      orders: 44,
      netSales: 199_441 - 6_476,
      vat: 9_969 - 324,
      total: 209_410 - 6_800,
      refunds: { ...z.refunds, net: 6_476, vat: 324 },
    };
    const sales = zReportSections(after).find((s) => s.id === 'sales')!;
    expect(sales.lines.map((l) => [l.label.en, l.value])).toEqual([
      ['Gross sales excl. VAT', 200_194],
      ['Discounts', -753],
      ['Net sales before refunds', 199_441],
      ['Refunds excl. VAT', -6_476],
      ['Net sales excl. VAT, after refunds', 192_965],
      ['VAT on receipts issued', 9_969],
      ['VAT refunded', -324],
      ['Output VAT after refunds', 9_645],
      ['Total incl. VAT, after refunds', 202_610],
      ['Receipts issued', 45],
      ['Guests', z.guests],
      ['Average ticket', z.averageTicket],
    ]);
    const tenders = zReportSections(after).find((s) => s.id === 'tenders')!;
    expect(tenders.lines.at(-1)!.value).toBe(after.total);
  });

  it('signs and totals drawer movements', () => {
    const movements = [
      { id: '1', kind: 'drop' as const, amount: 20_000, reason: 'safe', at: '2026-12-13T00:00:00.000Z', by: 'RC-3002' },
      { id: '2', kind: 'pay_out' as const, amount: 2_500, reason: 'ice', at: '2026-12-13T00:10:00.000Z', by: 'RC-3002' },
      { id: '3', kind: 'pay_in' as const, amount: 5_000, reason: 'change', at: '2026-12-13T00:20:00.000Z', by: 'RC-3002' },
      { id: '4', kind: 'drop' as const, amount: 10_000, reason: 'safe', at: '2026-12-13T00:30:00.000Z', by: 'RC-3002' },
    ];
    expect(movements.map(movementSigned)).toEqual([-20_000, -2_500, 5_000, -10_000]);
    expect(movementTotals(movements)).toEqual({ drop: 30_000, pay_out: 2_500, pay_in: 5_000 });
  });
});
