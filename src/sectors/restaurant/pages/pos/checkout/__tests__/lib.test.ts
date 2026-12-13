import { describe, expect, it } from 'vitest';
import { computeOrderTotals, evenShares, type Order, type OrderLine, type TableState, type VatMode } from '@/sectors/restaurant/data';
import {
  amountText,
  anyDiscount,
  billUnits,
  checkDiscount,
  checkSplit,
  discountedTotals,
  freeTables,
  keptQty,
  mergeCandidates,
  movedQty,
  moveToBill,
  planLines,
  planTotals,
  pressKey,
  previewTenders,
  readAmount,
  returnFromBill,
  shareChange,
  sharesStale,
  shareTenders,
  splitGroups,
  splittableLines,
  tenderMethods,
  type KeypadKey,
  type SplitPlan,
} from '../lib';

const VAT: VatMode = { vatEnabled: true, ratePct: 5, menuPricesIncludeVat: true };

const line = (id: string, qty: number, unitPrice: number, patch: Partial<OrderLine> = {}): OrderLine => ({
  id,
  itemId: `itm_${id}`,
  categoryId: 'cat_main',
  name_ar: `صنف ${id}`,
  name_en: `Item ${id}`,
  modifiers: [],
  qty,
  unitPrice,
  vatable: true,
  station: 'kitchen',
  prepMinutes: 10,
  status: 'sent',
  ...patch,
});

const order = (lines: OrderLine[], patch: Partial<Order> = {}): Order => ({
  id: 'ord_1',
  number: 'ORD-2026-00001',
  ticketNo: 7,
  branchId: 'BR1-MAWALEH',
  mode: 'dine_in',
  tableId: 'BR1-T3',
  guests: 3,
  lines,
  status: 'open',
  payments: [],
  openedAt: '2026-12-13T08:00:00.000Z',
  waiterId: 'RC-3003',
  ...patch,
});

const type = (text: string, keys: KeypadKey[]) => keys.reduce((acc, key) => pressKey(acc, key), text);

describe('amount keypad', () => {
  it('types rials with up to three decimals', () => {
    expect(type('', ['3', '.', '6', '5', '0'])).toBe('3.650');
    expect(type('', ['2', '0'])).toBe('20');
    expect(type('3.650', ['1'])).toBe('3.650');
  });

  it('starts a decimal with a leading zero and takes only one point', () => {
    expect(type('', ['.', '5'])).toBe('0.5');
    expect(type('1.5', ['.'])).toBe('1.5');
  });

  it('replaces a lone zero, caps whole rials, deletes and clears', () => {
    expect(type('0', ['7'])).toBe('7');
    expect(type('12345', ['6'])).toBe('12345');
    expect(type('12.5', ['back'])).toBe('12.');
    expect(type('12.5', ['clear'])).toBe('');
  });

  it('writes and reads amounts in baisa', () => {
    expect(amountText(7400)).toBe('7.400');
    expect(amountText(1234500)).toBe('1234.500');
    expect(readAmount('')).toEqual({ kind: 'empty' });
    expect(readAmount('12.5')).toEqual({ kind: 'amount', value: 12500 });
    expect(readAmount('١٢٫٥')).toEqual({ kind: 'amount', value: 12500 });
    expect(readAmount('1.2345')).toEqual({ kind: 'invalid' });
    expect(readAmount('0')).toEqual({ kind: 'invalid' });
    expect(readAmount('abc')).toEqual({ kind: 'invalid' });
  });
});

describe('tenders', () => {
  it('offers delivery-app settlement only on app-settled orders', () => {
    expect(tenderMethods(false)).toEqual(['cash', 'card']);
    expect(tenderMethods(true)).toEqual(['delivery_app', 'card', 'cash']);
  });

  it('computes the change of a cash tender to the baisa', () => {
    const preview = previewTenders(3650, [], { method: 'cash', amount: 5000 });
    expect(preview.error).toBeNull();
    expect(preview.next).toMatchObject({ paid: 3650, balance: 0, change: 1350 });
  });

  it('keeps a split tender running: cash first, the rest on a card', () => {
    const preview = previewTenders(12400, [{ method: 'cash', amount: 5000 }], { method: 'card', amount: 7400, reference: '4821' });
    expect(preview.base).toMatchObject({ paid: 5000, balance: 7400, change: 0 });
    expect(preview.next).toMatchObject({ paid: 12400, balance: 0, change: 0 });
  });

  it('refuses a card tender above the balance', () => {
    const preview = previewTenders(12400, [{ method: 'cash', amount: 5000 }], { method: 'card', amount: 8000 });
    expect(preview.next).toBeNull();
    expect(preview.error).toBe('tender_exceeds_balance');
    expect(preview.base.balance).toBe(7400);
  });

  it('shows what is left when the cash does not cover the bill', () => {
    const preview = previewTenders(12400, [], { method: 'cash', amount: 10000 });
    expect(preview.next).toMatchObject({ paid: 10000, balance: 2400, change: 0 });
  });
});

describe('split by items', () => {
  const lines = [line('a', 2, 1200), line('b', 1, 3500), line('v', 1, 900, { status: 'void' })];
  const bill = order(lines);

  it('moves units one at a time and never more than the line holds', () => {
    const movable = splittableLines(bill);
    expect(movable.map((l) => l.id)).toEqual(['a', 'b']);
    let plan: SplitPlan = [{}, {}];
    plan = moveToBill(plan, movable[0]!, 0);
    plan = moveToBill(plan, movable[0]!, 1);
    plan = moveToBill(plan, movable[0]!, 1);
    expect(plan).toEqual([{ a: 1 }, { a: 1 }]);
    expect(movedQty(plan, 'a')).toBe(2);
    expect(keptQty(plan, movable[0]!)).toBe(0);
    expect(billUnits(plan[1])).toBe(1);
  });

  it('puts units back and drops emptied lines from a new bill', () => {
    let plan: SplitPlan = [{ a: 2 }];
    plan = returnFromBill(plan, 'a', 0);
    expect(plan).toEqual([{ a: 1 }]);
    plan = returnFromBill(plan, 'a', 0, 5);
    expect(plan).toEqual([{}]);
  });

  it('requires something moved and something left', () => {
    const movable = splittableLines(bill);
    expect(checkSplit(movable, [{}])).toBe('nothing_moved');
    expect(checkSplit(movable, [{ a: 2, b: 1 }])).toBe('nothing_left');
    expect(checkSplit(movable, [{ a: 1 }])).toBe('ok');
  });

  it('builds the groups splitOrderByLines takes, skipping empty bills', () => {
    const movable = splittableLines(bill);
    expect(splitGroups(movable, [{ a: 1 }, {}, { b: 1 }])).toEqual([[{ lineId: 'a', qty: 1 }], [{ lineId: 'b', qty: 1 }]]);
  });

  it('prices each bill like the store would', () => {
    const movable = splittableLines(bill);
    const plan: SplitPlan = [{ a: 1 }];
    expect(planLines(movable, plan, 'original').map((l) => [l.id, l.qty])).toEqual([
      ['a', 1],
      ['b', 1],
    ]);
    const kept = planTotals(movable, plan, 'original', undefined, VAT);
    const moved = planTotals(movable, plan, 0, undefined, VAT);
    expect(kept.total).toBe(4700);
    expect(moved.total).toBe(1200);
    const discounted = planTotals(movable, plan, 0, { kind: 'percent', value: 10 }, VAT);
    expect(discounted.total).toBe(computeOrderTotals([{ ...movable[0]!, qty: 1 }], { kind: 'percent', value: 10 }, VAT).total);
  });
});

describe('split evenly', () => {
  it('turns collected shares into tenders with parts, cash carrying its share', () => {
    const shares = evenShares(12400, 3);
    expect(shares).toEqual([4134, 4133, 4133]);
    const collected = [
      { method: 'cash' as const, share: 4134, amount: 5000 },
      { method: 'card' as const, share: 4133, amount: 4133, reference: ' 4821 ' },
      { method: 'cash' as const, share: 4133, amount: 4133 },
    ];
    expect(shareTenders(collected)).toEqual([
      { method: 'cash', amount: 5000, part: 1, share: 4134 },
      { method: 'card', amount: 4133, part: 2, reference: '4821' },
      { method: 'cash', amount: 4133, part: 3, share: 4133 },
    ]);
    expect(shareChange(collected[0]!)).toBe(866);
    expect(shareChange(collected[1]!)).toBe(0);
    expect(sharesStale(shares, collected)).toBe(false);
  });

  it('waits for every guest and notices a bill that changed meanwhile', () => {
    expect(shareTenders([{ method: 'card', share: 100, amount: 100 }, null])).toBeNull();
    expect(sharesStale([4200, 4200], [{ method: 'card', share: 4134, amount: 4134 }, null])).toBe(true);
    expect(sharesStale([4200, 4200], [null, null, null])).toBe(true);
  });
});

describe('discount', () => {
  it('checks the value the way applyDiscount does', () => {
    expect(checkDiscount('percent', null, 5000)).toBe('empty');
    expect(checkDiscount('percent', 0, 5000)).toBe('invalid_discount');
    expect(checkDiscount('percent', 100, 5000)).toBe('ok');
    expect(checkDiscount('percent', 101, 5000)).toBe('invalid_discount');
    expect(checkDiscount('amount', 5000, 5000)).toBe('ok');
    expect(checkDiscount('amount', 5001, 5000)).toBe('discount_exceeds_subtotal');
    expect(checkDiscount('amount', 12.5, 5000)).toBe('invalid_discount');
  });

  it('shows the bill with the discount applied', () => {
    const bill = order([line('a', 2, 5000)]);
    expect(discountedTotals(bill, 'percent', 10, VAT).total).toBe(9000);
    expect(discountedTotals(bill, 'amount', 1500, VAT).total).toBe(8500);
  });
});

describe('merge and move', () => {
  const state = (id: string, status: TableState['status'], orders: Order[] = []): TableState => ({
    table: { id, label: id, seats: 4, zone: 'indoor', x: 0, y: 0, w: 10, h: 10, shape: 'rect' },
    status,
    orders,
    guests: 0,
    total: 0,
    itemCount: 0,
    unsentCount: 0,
    readyCount: 0,
  });
  const tables = [state('T1', 'occupied', [order([], { id: 'o1' })]), state('T2', 'free'), state('T3', 'bill_printed', [order([], { id: 'o3', discount: { kind: 'percent', value: 5, reason: 'x', approvedBy: 'RC-3001', at: '' } })])];

  it('lists the other occupied tables and the free ones', () => {
    expect(mergeCandidates(tables, 'T1').map((t) => t.table.id)).toEqual(['T3']);
    expect(freeTables(tables).map((t) => t.table.id)).toEqual(['T2']);
  });

  it('flags bills that carry a discount', () => {
    expect(anyDiscount(tables[0]!.orders)).toBe(false);
    expect(anyDiscount(tables[2]!.orders)).toBe(true);
  });
});
