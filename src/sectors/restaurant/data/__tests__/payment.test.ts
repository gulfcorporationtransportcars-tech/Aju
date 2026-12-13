import { beforeEach, describe, expect, it } from 'vitest';
import { daysFromToday, todayISO } from '@/core/date';
import { profitAndLoss } from '@/core/ledger';
import { useSettings } from '@/core/settings';
import { useLedger } from '@/core/ledger';
import {
  addCashMovement,
  addLine,
  applyDiscount,
  closeShift,
  LEDGER,
  openOrder,
  orderTenders,
  payOrder,
  receiptLines,
  sendToKitchen,
  shiftRunningTotals,
  tableStates,
  voidLine,
  voidOrder,
} from '..';
import {
  audits,
  BIRYANI,
  CAKE,
  data,
  dineIn,
  errorOf,
  KARAK,
  lastAudit,
  LATTE,
  ledger,
  ledgerByRef,
  ledgerTotal,
  MANAGER_PIN,
  must,
  orderById,
  resetAll,
  setLots,
  shiftOpen,
  signIn,
  stockOf,
  T,
  takeaway,
  WATER,
} from './helpers';

beforeEach(resetAll);

describe('payOrder — who and when', () => {
  it('needs an open shift', () => {
    const order = takeaway([KARAK]);
    expect(errorOf(payOrder(order.id, [{ method: 'cash', amount: 300 }]))).toBe('no_open_shift');
    expect(orderById(order.id).status).toBe('open');
    expect(ledger()).toHaveLength(0);
  });

  it('is refused for a waiter, a chef and a barista', () => {
    shiftOpen();
    const order = takeaway([KARAK]);
    for (const role of ['waiter', 'chef', 'barista'] as const) {
      signIn(role);
      expect(errorOf(payOrder(order.id, [{ method: 'cash', amount: 300 }]))).toBe('forbidden');
    }
    signIn('cashier');
    expect(payOrder(order.id, [{ method: 'cash', amount: 300 }]).ok).toBe(true);
  });

  it('refuses an empty order, a paid order and an unknown order', () => {
    shiftOpen();
    expect(errorOf(payOrder(takeaway().id, []))).toBe('empty_order');
    const order = takeaway([KARAK]);
    must(payOrder(order.id, [{ method: 'card', amount: 300 }]));
    expect(errorOf(payOrder(order.id, [{ method: 'card', amount: 300 }]))).toBe('order_not_open');
    expect(errorOf(payOrder('missing', []))).toBe('order_not_found');
  });
});

describe('payOrder — tenders', () => {
  it('issues a receipt number and computes change on cash to the baisa', () => {
    signIn('cashier');
    const shift = shiftOpen();
    const order = takeaway([BIRYANI, LATTE, KARAK]); // 4.000
    const paid = must(payOrder(order.id, [{ method: 'cash', amount: 5000 }]));
    expect(paid.status).toBe('paid');
    expect(paid.receiptNo).toMatch(/^RC-\d{4}-00001$/);
    expect(paid.payments).toEqual([{ id: expect.any(String), method: 'cash', amount: 4000, tendered: 5000, change: 1000 }]);
    expect(paid).toMatchObject({ cashierId: 'RC-3002', shiftId: shift.id });
    expect(paid.paidAt).toBeDefined();
    expect(paid.totals).toMatchObject({ total: 4000, taxable: 3810, vat: 190, gross: 4000 });
    // Unsent lines were fired to the kitchen with the payment.
    expect(paid.lines.every((l) => l.status === 'sent' && !!l.batchId && !!l.sentAt)).toBe(true);
    expect(new Set(paid.lines.map((l) => l.batchId)).size).toBe(1);
    expect(lastAudit()).toMatchObject({ action: 'payment', entity: 'pos_receipt', entityId: paid.receiptNo, actorId: 'RC-3002' });
    expect(lastAudit().meta).toMatchObject({ total: 4000, change: 1000, mode: 'takeaway' });

    const next = takeaway([KARAK]);
    expect(must(payOrder(next.id, [{ method: 'cash', amount: 300 }])).receiptNo).toMatch(/-00002$/);
  });

  it('lays the bill out for the 80mm receipt', () => {
    shiftOpen();
    const order = takeaway([{ itemId: 'latte', sizeId: 'large', modifierOptionIds: ['opt_shot'], qty: 2, note: 'extra hot' }, BIRYANI, KARAK]);
    must(sendToKitchen(order.id));
    must(voidLine(order.id, orderById(order.id).lines[2]!.id, { reason: 'Changed mind' }));
    const paid = must(
      payOrder(order.id, [
        { method: 'card', amount: 2000 },
        { method: 'cash', amount: 5000 },
      ]),
    );
    expect(receiptLines(paid)).toEqual([
      {
        name_ar: 'لاتيه (كبير)',
        name_en: 'Latte (Large)',
        qty: 2,
        unitPrice: 2100,
        total: 4200,
        modifiers: [{ name_ar: 'جرعة إضافية', name_en: 'Extra shot', price: 300 }],
        note: 'extra hot',
      },
      { name_ar: 'برياني دجاج', name_en: 'Chicken biryani', qty: 1, unitPrice: 2200, total: 2200, modifiers: [{ name_ar: 'خفيف', name_en: 'Mild' }] },
    ]);
    expect(receiptLines(paid).reduce((sum, l) => sum + l.total, 0)).toBe(paid.totals!.gross);
    expect(orderTenders(paid)).toEqual({ cash: 4400, card: 2000, delivery_app: 0, tendered: 7000, change: 600 });
  });

  it('accepts a split tender that settles the total exactly', () => {
    shiftOpen();
    const order = takeaway([BIRYANI, BIRYANI, LATTE]); // 5.900
    const paid = must(
      payOrder(order.id, [
        { method: 'card', amount: 3000, reference: 'APP445566' },
        { method: 'cash', amount: 5000 },
      ]),
    );
    expect(paid.payments.map((p) => [p.method, p.amount, p.change ?? 0])).toEqual([
      ['card', 3000, 0],
      ['cash', 2900, 2100],
    ]);
    expect(paid.payments.reduce((sum, p) => sum + p.amount, 0)).toBe(paid.totals!.total);
    expect(shiftRunningTotals(data(), paid.shiftId!)!.tenders).toEqual({ cash: 2900, card: 3000, delivery_app: 0 });
  });

  it('refuses an underpayment, a card charge above the balance and a bad amount', () => {
    shiftOpen();
    const order = takeaway([BIRYANI]); // 2.200
    expect(errorOf(payOrder(order.id, [{ method: 'cash', amount: 2000 }]))).toBe('underpaid');
    expect(errorOf(payOrder(order.id, []))).toBe('underpaid');
    expect(errorOf(payOrder(order.id, [{ method: 'card', amount: 2500 }]))).toBe('tender_exceeds_balance');
    expect(
      errorOf(
        payOrder(order.id, [
          { method: 'card', amount: 2000 },
          { method: 'card', amount: 300 },
        ]),
      ),
    ).toBe('tender_exceeds_balance');
    expect(errorOf(payOrder(order.id, [{ method: 'cash', amount: -5 }]))).toBe('invalid_payment');
    expect(errorOf(payOrder(order.id, [{ method: 'cash', amount: Number.NaN }]))).toBe('invalid_payment');
    expect(errorOf(payOrder(order.id, [{ method: 'cheque' as never, amount: 2200 }]))).toBe('invalid_payment');
    expect(errorOf(payOrder(order.id, null as never))).toBe('invalid_payment');
    expect(errorOf(payOrder(order.id, [{ method: 'delivery_app', amount: 2200 }]))).toBe('invalid_tender');
    // Nothing happened: no receipt, no stock movement, no ledger posting.
    expect(orderById(order.id)).toMatchObject({ status: 'open', payments: [] });
    expect(orderById(order.id).receiptNo).toBeUndefined();
    expect(stockOf('ing_chicken').stockQty).toBe(20000);
    expect(ledger()).toHaveLength(0);
  });

  it('frees the table when a dine-in order is paid', () => {
    shiftOpen();
    const order = dineIn(1, [KARAK]);
    must(payOrder(order.id, [{ method: 'cash', amount: 300 }]));
    expect(tableStates(data())[0]!.status).toBe('free');
    // The next party gets a new order on the same table.
    expect(must(openOrder({ mode: 'dine_in', tableId: T(1) })).id).not.toBe(order.id);
  });

  it('settles a fully discounted bill with no tender', () => {
    shiftOpen();
    const order = takeaway([KARAK]);
    must(applyDiscount(order.id, { kind: 'percent', value: 100, reason: 'On the house' }));
    const paid = must(payOrder(order.id, []));
    expect(paid.totals!.total).toBe(0);
    expect(paid.payments).toEqual([]);
    expect(ledgerTotal(LEDGER.FOOD_COST)).toBe(27); // the karak was still made
  });
});

describe('payOrder — VAT modes', () => {
  it('adds VAT on top when menu prices exclude it', () => {
    useSettings.setState({ menuPricesIncludeVat: false });
    shiftOpen();
    const order = takeaway([BIRYANI, LATTE]); // 3.700 net
    expect(errorOf(payOrder(order.id, [{ method: 'card', amount: 3700 }]))).toBe('underpaid');
    const paid = must(payOrder(order.id, [{ method: 'card', amount: 3885 }]));
    expect(paid.totals).toMatchObject({ subtotal: 3700, vat: 185, total: 3885 });
    const entries = ledgerByRef(paid.receiptNo!);
    expect(entries.find((e) => e.category === LEDGER.FOOD_SALES)).toMatchObject({ amount: 2200, vat: 110 });
    expect(entries.find((e) => e.category === LEDGER.BEVERAGE_SALES)).toMatchObject({ amount: 1500, vat: 75 });
  });

  it('charges no VAT when VAT is disabled', () => {
    useSettings.setState({ vatEnabled: false });
    shiftOpen();
    const paid = must(payOrder(takeaway([BIRYANI]).id, [{ method: 'card', amount: 2200 }]));
    expect(paid.totals).toMatchObject({ vat: 0, total: 2200, ratePct: 0 });
    expect(ledgerByRef(paid.receiptNo!).every((e) => e.vat === 0)).toBe(true);
    expect(ledgerTotal(LEDGER.FOOD_SALES)).toBe(2200);
  });

  it('keeps the totals frozen on the receipt when the VAT settings change later', () => {
    shiftOpen();
    const paid = must(payOrder(takeaway([BIRYANI]).id, [{ method: 'card', amount: 2200 }]));
    useSettings.setState({ vatRatePct: 10, menuPricesIncludeVat: false });
    expect(orderById(paid.id).totals).toMatchObject({ total: 2200, vat: 105, ratePct: 5 });
  });
});

describe('payOrder — stock and cost of goods', () => {
  it('deducts every sold line through its recipe and its modifier recipes', () => {
    shiftOpen();
    const order = takeaway([
      { itemId: 'biryani', modifierOptionIds: ['opt_hot'], qty: 2 },
      { itemId: 'latte', sizeId: 'large', modifierOptionIds: ['opt_shot'] },
      { itemId: 'latte', qty: 2 },
      CAKE,
      WATER,
    ]);
    const paid = must(payOrder(order.id, [{ method: 'card', amount: 11_700 }]));
    expect(stockOf('ing_chicken').stockQty).toBe(20000 - 640);
    expect(stockOf('ing_beans').stockQty).toBe(3000 - (18 + 9) - 36);
    expect(stockOf('ing_milk').stockQty).toBe(10000 - 280 - 400);
    expect(stockOf('ing_flour').stockQty).toBe(20000 - 100);
    expect(stockOf('ing_eggs').stockQty).toBe(120 - 2);
    // chicken 864 + beans (63 g) 693 + milk (680 ml) 408 + flour 40 + eggs 120
    expect(paid.cogs).toBe(864 + 693 + 408 + 40 + 120);
  });

  it('does not deduct voided lines', () => {
    shiftOpen();
    const order = takeaway([BIRYANI, CAKE]);
    must(sendToKitchen(order.id));
    must(voidLine(order.id, orderById(order.id).lines[1]!.id, { reason: 'Out of cake' }));
    const paid = must(payOrder(order.id, [{ method: 'card', amount: 2200 }]));
    expect(stockOf('ing_chicken').stockQty).toBe(19680);
    expect(stockOf('ing_flour').stockQty).toBe(20000);
    expect(stockOf('ing_eggs').stockQty).toBe(120);
    expect(paid.cogs).toBe(432);
  });

  it('draws from the lot that expires first, leaving expired lots for the bin', () => {
    setLots('ing_milk', [
      { qty: 300, expiryDate: daysFromToday(5) },
      { qty: 150, expiryDate: daysFromToday(1) },
      { qty: 500, expiryDate: daysFromToday(-2) }, // already expired
      { qty: 1000 }, // undated
    ]);
    shiftOpen();
    must(payOrder(takeaway([{ itemId: 'latte', qty: 2 }]).id, [{ method: 'card', amount: 3000 }])); // 400 ml
    const lots = Object.fromEntries(stockOf('ing_milk').batches.map((b) => [b.id, b.qty]));
    expect(lots).toEqual({ ing_milk_lot1: 50, ing_milk_lot3: 500, ing_milk_lot4: 1000 });
    expect(stockOf('ing_milk').stockQty).toBe(1550);

    // Fresh dated lots run out → undated stock, and only then the expired lot.
    must(payOrder(takeaway([{ itemId: 'latte', qty: 6 }]).id, [{ method: 'card', amount: 9000 }])); // 1200 ml
    expect(Object.fromEntries(stockOf('ing_milk').batches.map((b) => [b.id, b.qty]))).toEqual({ ing_milk_lot3: 350 });
  });

  it('never blocks a sale for stock: the shelf stops at zero and the shortfall is carried until a delivery or a count', () => {
    setLots('ing_chicken', [{ qty: 100 }]);
    shiftOpen();
    const paid = must(payOrder(takeaway([BIRYANI]).id, [{ method: 'card', amount: 2200 }]));
    expect(stockOf('ing_chicken')).toMatchObject({ stockQty: 0, shortQty: 220, batches: [] });
    // The dish was made, so it is costed in full whatever the records held.
    expect(paid.cogs).toBe(432);
  });
});

describe('payOrder — group ledger', () => {
  it('posts revenue and output VAT by category and the cost of goods under the receipt number', () => {
    shiftOpen();
    const paid = must(payOrder(takeaway([BIRYANI, LATTE, KARAK]).id, [{ method: 'cash', amount: 4000 }]));
    const entries = ledgerByRef(paid.receiptNo!);
    expect(entries.map((e) => [e.category, e.kind, e.amount, e.vat])).toEqual([
      // 3.810 net and 0.190 VAT shared 2.200 : 1.800 — the odd baisa goes to the larger share.
      [LEDGER.FOOD_SALES, 'revenue', 2096, 105],
      [LEDGER.BEVERAGE_SALES, 'revenue', 1714, 85],
      [LEDGER.FOOD_COST, 'direct_cost', 432 + 318 + 27, 0],
    ]);
    expect(entries.every((e) => e.sector === 'restaurant' && e.refType === 'pos_receipt' && e.dimension === 'BR1-MAWALEH' && e.date === todayISO())).toBe(true);
    const revenue = entries.filter((e) => e.kind === 'revenue');
    expect(revenue.reduce((sum, e) => sum + e.amount, 0)).toBe(paid.totals!.taxable);
    expect(revenue.reduce((sum, e) => sum + e.vat, 0)).toBe(paid.totals!.vat);
    const pnl = profitAndLoss(useLedger.getState().entries, { sector: 'restaurant' });
    expect(pnl).toMatchObject({ revenue: 3810, directCost: 777, outputVat: 190 });
  });

  it('spreads a discount over the revenue categories', () => {
    shiftOpen();
    const order = takeaway([BIRYANI, LATTE]);
    must(applyDiscount(order.id, { kind: 'percent', value: 10, reason: 'Regular' }));
    const paid = must(payOrder(order.id, [{ method: 'card', amount: 3330 }]));
    expect(paid.totals).toMatchObject({ discountGross: 370, total: 3330, taxable: 3171, vat: 159 });
    const entries = ledgerByRef(paid.receiptNo!).filter((e) => e.kind === 'revenue');
    expect(entries.reduce((sum, e) => sum + e.amount, 0)).toBe(3171);
    expect(entries.reduce((sum, e) => sum + e.vat, 0)).toBe(159);
  });

  it('posts delivery orders to delivery sales with the channel commission', () => {
    shiftOpen();
    const order = must(openOrder({ mode: 'delivery', channel: 'talabat', externalRef: 'TLB-77' }));
    must(addLine(order.id, BIRYANI));
    must(addLine(order.id, LATTE));
    expect(errorOf(payOrder(order.id, [{ method: 'delivery_app', amount: 4000 }]))).toBe('tender_exceeds_balance');
    const paid = must(payOrder(order.id, [{ method: 'delivery_app', amount: 3700, reference: 'TLB-77' }]));
    expect(paid.commission).toBe(881); // 25% of 3.524 net
    expect(ledgerByRef(paid.receiptNo!).map((e) => [e.category, e.amount, e.vat])).toEqual([
      [LEDGER.DELIVERY_SALES, 3524, 176],
      [LEDGER.FOOD_COST, 750, 0],
      [LEDGER.DELIVERY_COMMISSION, 881, 44],
    ]);
    expect(shiftRunningTotals(data(), paid.shiftId!)!.tenders.delivery_app).toBe(3700);

    // Our own driver collects cash: no commission, no app settlement.
    const own = must(openOrder({ mode: 'delivery', channel: 'own_driver', customer: { name: 'Hilal', phone: '+968 9000 0000' } }));
    must(addLine(own.id, KARAK));
    expect(errorOf(payOrder(own.id, [{ method: 'delivery_app', amount: 300 }]))).toBe('invalid_tender');
    expect(must(payOrder(own.id, [{ method: 'cash', amount: 300 }])).commission).toBeUndefined();
  });
});

describe('voidOrder — refunds', () => {
  it('needs a payment role, manager approval and an open shift', () => {
    signIn('cashier');
    const shift = shiftOpen();
    const paid = must(payOrder(takeaway([BIRYANI]).id, [{ method: 'cash', amount: 2200 }]));
    expect(errorOf(voidOrder(paid.id, { reason: 'Wrong order' }))).toBe('approval_required');
    signIn('waiter');
    expect(errorOf(voidOrder(paid.id, { reason: 'Wrong order', managerPin: MANAGER_PIN }))).toBe('forbidden');
    signIn('cashier');
    must(closeShift(shift.id, { countedCash: 52_200 }));
    expect(errorOf(voidOrder(paid.id, { reason: 'Wrong order', managerPin: MANAGER_PIN }))).toBe('no_open_shift');
  });

  it('reverses the ledger, writes the made food off to wastage and keeps the stock deducted', () => {
    signIn('cashier');
    shiftOpen();
    const paid = must(payOrder(takeaway([BIRYANI, LATTE]).id, [{ method: 'cash', amount: 5000 }]));
    const before = audits().length;
    const refunded = must(voidOrder(paid.id, { reason: 'Wrong order delivered', managerPin: MANAGER_PIN }));

    expect(refunded).toMatchObject({
      status: 'void',
      void: { reason: 'Wrong order delivered', approvedBy: 'RC-3001', by: 'RC-3002', amount: 3700 },
      refund: { total: 3700, cash: 3700, card: 0, delivery_app: 0, restocked: false },
    });
    // Every posting of the receipt is mirrored …
    const entries = ledgerByRef(paid.receiptNo!);
    expect(entries).toHaveLength(6);
    expect(entries.reduce((sum, e) => sum + e.amount, 0)).toBe(0);
    expect(entries.reduce((sum, e) => sum + e.vat, 0)).toBe(0);
    expect(entries.filter((e) => e.reversalOf).length).toBe(3);
    // … and the food that was made becomes wastage.
    expect(ledgerByRef(paid.number).map((e) => [e.category, e.amount, e.refType])).toEqual([[LEDGER.WASTAGE, 750, 'pos_refund']]);
    const pnl = profitAndLoss(useLedger.getState().entries, { sector: 'restaurant' });
    expect(pnl).toMatchObject({ revenue: 0, outputVat: 0, directCost: 750 });
    expect(stockOf('ing_chicken').stockQty).toBe(19680);

    expect(audits().length).toBe(before + 1);
    expect(lastAudit()).toMatchObject({ action: 'void', entity: 'pos_receipt', entityId: paid.receiptNo });
    expect(lastAudit().meta).toMatchObject({ amount: 3700, cash: 3700, approvedBy: 'RC-3001', restocked: false });
    expect(errorOf(voidOrder(paid.id, { reason: 'again', managerPin: MANAGER_PIN }))).toBe('order_already_void');
  });

  it('returns unopened items to stock when asked, with no wastage', () => {
    shiftOpen();
    const paid = must(payOrder(takeaway([{ itemId: 'karak', qty: 4 }]).id, [{ method: 'card', amount: 1200 }]));
    expect(stockOf('ing_milk').stockQty).toBe(9820);
    const refunded = must(voidOrder(paid.id, { reason: 'Duplicate charge', restock: true }));
    expect(refunded.refund).toMatchObject({ card: 1200, cash: 0, restocked: true });
    expect(stockOf('ing_milk').stockQty).toBe(10000);
    expect(stockOf('ing_milk').batches.reduce((sum, b) => sum + b.qty, 0)).toBe(10000);
    expect(ledgerTotal(LEDGER.WASTAGE)).toBe(0);
    expect(ledgerTotal(LEDGER.FOOD_COST)).toBe(0);
  });

  it('posts mirror entries when the ledger holds nothing under the receipt number', () => {
    shiftOpen();
    const paid = must(payOrder(takeaway([BIRYANI, KARAK]).id, [{ method: 'card', amount: 2500 }]));
    // A receipt that only a summary posting covers, like the seeded demo receipts.
    useLedger.setState({ entries: [] });
    must(voidOrder(paid.id, { reason: 'Complaint' }));
    expect(ledgerByRef(paid.receiptNo!).map((e) => [e.category, e.amount, e.vat])).toEqual([
      [LEDGER.FOOD_SALES, -2095, -105],
      [LEDGER.BEVERAGE_SALES, -286, -14],
      [LEDGER.FOOD_COST, -459, 0],
    ]);
  });

  it('pays the cash part of a refund out of the open drawer, never more than it holds', () => {
    signIn('cashier');
    const shift = shiftOpen(1000);
    const paid = must(payOrder(takeaway([BIRYANI, BIRYANI]).id, [{ method: 'cash', amount: 4400 }]));
    must(addCashMovement(shift.id, { kind: 'drop', amount: 5000, reason: 'Safe' }));
    expect(errorOf(voidOrder(paid.id, { reason: 'Refund', managerPin: MANAGER_PIN }))).toBe('insufficient_drawer_cash');
    must(addCashMovement(shift.id, { kind: 'pay_in', amount: 4000, reason: 'Change from the safe' }));
    expect(voidOrder(paid.id, { reason: 'Refund', managerPin: MANAGER_PIN }).ok).toBe(true);
    expect(shiftRunningTotals(data(), shift.id)!.refunds).toEqual({ count: 1, total: 4400, net: 4190, vat: 210, cash: 4400, card: 0, delivery_app: 0 });
  });
});
