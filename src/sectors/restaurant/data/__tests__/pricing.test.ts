import { describe, expect, it } from 'vitest';
import { omr } from '@/core/money';
import {
  applyTenders,
  changeDue,
  computeOrderTotals,
  costMilliFromPack,
  discountAmount,
  evenShares,
  fromPrice,
  ingredientCost,
  movingAverageCostMilli,
  netByLine,
  orderTotals,
  quickCashOptions,
  recipeCostOf,
  resolveSize,
  ticketTargetMinutes,
  unitPriceOf,
  validateModifiers,
  type OrderLine,
  type VatMode,
} from '..';
import { tinyCafe } from './helpers';

const INCLUSIVE: VatMode = { vatEnabled: true, ratePct: 5, menuPricesIncludeVat: true };
const EXCLUSIVE: VatMode = { vatEnabled: true, ratePct: 5, menuPricesIncludeVat: false };
const NO_VAT: VatMode = { vatEnabled: false, ratePct: 0, menuPricesIncludeVat: true };

let n = 0;
function line(unitPrice: number, qty = 1, extra: Partial<OrderLine> = {}): OrderLine {
  n += 1;
  return {
    id: `l${n}`,
    itemId: `i${n}`,
    categoryId: 'cat_food',
    name_ar: 'صنف',
    name_en: 'Item',
    modifiers: [],
    qty,
    unitPrice,
    vatable: true,
    station: 'kitchen',
    prepMinutes: 10,
    status: 'sent',
    ...extra,
  };
}

describe('ingredient cost rates', () => {
  it('derives thousandths of a baisa per base unit from a purchase pack', () => {
    // 10 kg of flour at OMR 4.000 → 0.400 baisa per gram.
    expect(costMilliFromPack(omr(4), 10_000)).toBe(400);
    // A tray of 30 eggs at OMR 1.800 → 60 baisa each.
    expect(costMilliFromPack(omr(1.8), 30)).toBe(60_000);
    // 5 g of saffron at OMR 9.000 → 1.800 OMR per gram.
    expect(costMilliFromPack(omr(9), 5)).toBe(1_800_000);
    expect(costMilliFromPack(omr(4), 0)).toBe(0);
  });

  it('costs a quantity to the nearest baisa', () => {
    expect(ingredientCost(250, 400)).toBe(100);
    expect(ingredientCost(2, 60_000)).toBe(120);
    expect(ingredientCost(0.03, 1_800_000)).toBe(54);
    expect(ingredientCost(1, 400)).toBe(0); // 0.4 baisa rounds down
    expect(ingredientCost(2, 250)).toBe(1); // 0.5 baisa rounds half up
  });

  it('sums a recipe before rounding, so sub-baisa quantities are not lost', () => {
    const cost = { a: 400, b: 400, c: 400 } as Record<string, number>;
    const lines = ['a', 'b', 'c'].map((ingredientId) => ({ ingredientId, qty: 1 }));
    // Each gram costs 0.4 baisa (rounds to 0 on its own); together 1.2 baisa → 1.
    expect(recipeCostOf(lines, (id) => cost[id]!)).toBe(1);
    expect(lines.reduce((sum, l) => sum + ingredientCost(l.qty, cost[l.ingredientId]!), 0)).toBe(0);
    // flour 100 g at 400 + 2 eggs at 60,000 → 40 + 120 = 160 baisa.
    expect(
      recipeCostOf(
        [
          { ingredientId: 'flour', qty: 100 },
          { ingredientId: 'eggs', qty: 2 },
        ],
        (id) => (id === 'flour' ? 400 : 60_000),
      ),
    ).toBe(160);
  });

  it('re-averages the cost rate on a delivery', () => {
    // 10 kg on hand at 400, 10 kg delivered for OMR 5.000 (500 per g) → 450.
    expect(movingAverageCostMilli(10_000, 400, 10_000, omr(5))).toBe(450);
    // Nothing on hand (or a deficit): the delivery sets the rate.
    expect(movingAverageCostMilli(0, 400, 10_000, omr(5))).toBe(500);
    expect(movingAverageCostMilli(-300, 400, 10_000, omr(5))).toBe(500);
    expect(movingAverageCostMilli(10_000, 400, 0, 0)).toBe(400);
  });
});

describe('menu prices', () => {
  const cafe = tinyCafe();
  const latte = cafe.items.find((i) => i.id === 'latte')!;
  const biryani = cafe.items.find((i) => i.id === 'biryani')!;

  it('charges the size price plus paid add-ons', () => {
    expect(resolveSize(latte)?.id).toBe('regular');
    expect(resolveSize(latte, 'large')?.price).toBe(1800);
    expect(resolveSize(latte, 'huge')).toBeUndefined();
    expect(resolveSize(biryani)).toBeUndefined();
    expect(unitPriceOf(latte, resolveSize(latte, 'large'), [{ price: 300 }, { price: 200 }])).toBe(2300);
    expect(unitPriceOf(biryani, undefined, [{ price: 0 }])).toBe(2200);
    expect(fromPrice(latte)).toBe(1500);
  });

  it("enforces every modifier group's minimum and maximum", () => {
    expect(validateModifiers(biryani, cafe.modifierGroups, [])).toEqual({ ok: false, error: 'modifier_min' });
    expect(validateModifiers(biryani, cafe.modifierGroups, ['opt_mild', 'opt_hot'])).toEqual({ ok: false, error: 'modifier_max' });
    expect(validateModifiers(biryani, cafe.modifierGroups, ['opt_mild', 'opt_shot'])).toEqual({ ok: false, error: 'modifier_not_found' });
    expect(validateModifiers(latte, cafe.modifierGroups, ['opt_shot', 'opt_cheese', 'opt_syrup'])).toEqual({ ok: false, error: 'modifier_max' });
    const chosen = validateModifiers(latte, cafe.modifierGroups, ['opt_cheese', 'opt_shot']);
    expect(chosen.ok && chosen.value.map((c) => c.option.id)).toEqual(['opt_shot', 'opt_cheese']); // menu order
    expect(validateModifiers(latte, cafe.modifierGroups, []).ok).toBe(true);
  });
});

describe('order totals', () => {
  const lines = [line(2200, 2), line(1500), line(300, 3)]; // 4.400 + 1.500 + 0.900 = 6.800

  it('splits VAT out of inclusive menu prices', () => {
    const totals = computeOrderTotals(lines, null, INCLUSIVE);
    expect(totals.gross).toBe(6800);
    expect(totals.total).toBe(6800);
    expect(totals.taxable).toBe(6476); // 6800 / 1.05
    expect(totals.vat).toBe(324);
    expect(totals.subtotal).toBe(6476);
    expect(totals.itemCount).toBe(6);
    expect(totals.taxable + totals.vat).toBe(totals.total);
  });

  it('adds VAT on top of exclusive menu prices', () => {
    const totals = computeOrderTotals(lines, null, EXCLUSIVE);
    expect(totals.subtotal).toBe(6800);
    expect(totals.vat).toBe(340);
    expect(totals.total).toBe(7140);
  });

  it('charges menu prices as they are when VAT is disabled', () => {
    const totals = computeOrderTotals(lines, null, NO_VAT);
    expect(totals).toMatchObject({ subtotal: 6800, taxable: 6800, vat: 0, total: 6800, ratePct: 0 });
  });

  it('leaves voided lines out', () => {
    const withVoid = [...lines, line(5000, 1, { status: 'void' })];
    expect(computeOrderTotals(withVoid, null, INCLUSIVE).total).toBe(6800);
    expect(orderTotals({ lines: withVoid }, EXCLUSIVE).total).toBe(7140);
  });

  it('applies percentage and amount discounts at menu prices', () => {
    const tenPct = computeOrderTotals(lines, { kind: 'percent', value: 10 }, INCLUSIVE);
    expect(tenPct.discountGross).toBe(680);
    expect(tenPct.total).toBe(6120);
    expect(tenPct.taxable + tenPct.vat).toBe(6120);
    expect(tenPct.subtotal - tenPct.discount).toBe(tenPct.taxable);

    const amount = computeOrderTotals(lines, { kind: 'amount', value: 800 }, EXCLUSIVE);
    expect(amount.discount).toBe(800);
    expect(amount.taxable).toBe(6000);
    expect(amount.vat).toBe(300);
    expect(amount.total).toBe(6300);

    // Never more than the bill.
    expect(discountAmount({ kind: 'amount', value: 99_000 }, 6800)).toBe(6800);
    expect(computeOrderTotals(lines, { kind: 'percent', value: 100 }, INCLUSIVE).total).toBe(0);
  });

  it('keeps non-vatable lines out of the VAT base', () => {
    const mixed = [line(2100), line(200, 2, { vatable: false })];
    const inclusive = computeOrderTotals(mixed, null, INCLUSIVE);
    expect(inclusive).toMatchObject({ taxable: 2000, vat: 100, exempt: 400, total: 2500 });
    const exclusive = computeOrderTotals(mixed, null, EXCLUSIVE);
    expect(exclusive).toMatchObject({ taxable: 2100, vat: 105, exempt: 400, total: 2605 });
  });

  it('returns the totals frozen on a paid order whatever the VAT mode is now', () => {
    const frozen = computeOrderTotals(lines, null, INCLUSIVE);
    expect(orderTotals({ lines, totals: frozen }, EXCLUSIVE)).toBe(frozen);
  });

  it('shares the net revenue between lines without losing a baisa', () => {
    const totals = computeOrderTotals(lines, { kind: 'percent', value: 15 }, INCLUSIVE);
    const nets = netByLine(lines, totals);
    expect(nets.reduce((a, b) => a + b, 0)).toBe(totals.taxable + totals.exempt);
    expect(nets[0]).toBeGreaterThan(nets[1]!);
  });
});

describe('tenders and change', () => {
  it('computes change on cash to the baisa', () => {
    const result = applyTenders(3650, [{ method: 'cash', amount: 5000 }]);
    expect(result).toEqual({
      ok: true,
      value: { payments: [{ method: 'cash', amount: 3650, tendered: 5000, change: 1350 }], paid: 3650, balance: 0, change: 1350 },
    });
    expect(changeDue(3650, 5000)).toBe(1350);
    expect(changeDue(3650, 3000)).toBe(0);
    // 2.363 due, 10 rial note → 7.637 back.
    expect(applyTenders(2363, [{ method: 'cash', amount: 10_000 }])).toMatchObject({ ok: true, value: { change: 7637 } });
  });

  it('applies card first and cash to the rest, in any keying order', () => {
    const result = applyTenders(8000, [
      { method: 'cash', amount: 10_000 },
      { method: 'card', amount: 3000, reference: ' APP123 ' },
    ]);
    expect(result.ok && result.value).toEqual({
      payments: [
        { method: 'cash', amount: 5000, tendered: 10_000, change: 5000 },
        { method: 'card', amount: 3000, reference: 'APP123' },
      ],
      paid: 8000,
      balance: 0,
      change: 5000,
    });
  });

  it('reports the balance still due on a part payment', () => {
    expect(applyTenders(8000, [{ method: 'card', amount: 3000 }])).toMatchObject({ ok: true, value: { paid: 3000, balance: 5000, change: 0 } });
  });

  it('refuses card over the balance, cash on a settled bill and bad amounts', () => {
    expect(applyTenders(8000, [{ method: 'card', amount: 8001 }])).toEqual({ ok: false, error: 'tender_exceeds_balance' });
    expect(
      applyTenders(8000, [
        { method: 'card', amount: 8000 },
        { method: 'cash', amount: 1000 },
      ]),
    ).toEqual({ ok: false, error: 'tender_exceeds_balance' });
    expect(applyTenders(8000, [{ method: 'cash', amount: 0 }])).toEqual({ ok: false, error: 'invalid_payment' });
    expect(applyTenders(8000, [{ method: 'cash', amount: 12.5 }])).toEqual({ ok: false, error: 'invalid_payment' });
  });

  it('offers quick-cash buttons from the exact amount up to a 50 rial note', () => {
    expect(quickCashOptions(3650)).toEqual([3650, 4000, 5000, 10_000, 20_000, 50_000]);
    expect(quickCashOptions(12_400)).toEqual([12_400, 12_500, 13_000, 15_000, 20_000, 50_000]);
    expect(quickCashOptions(5000)).toEqual([5000, 10_000, 20_000, 50_000]);
    expect(quickCashOptions(0)).toEqual([]);
  });

  it('splits a bill evenly without losing a baisa', () => {
    expect(evenShares(10_000, 3)).toEqual([3334, 3333, 3333]);
    expect(evenShares(7141, 4).reduce((a, b) => a + b, 0)).toBe(7141);
  });
});

describe('kitchen targets', () => {
  it('uses the longest preparation time of the ticket, or the station default', () => {
    expect(ticketTargetMinutes([line(1, 1, { prepMinutes: 6 }), line(1, 1, { prepMinutes: 14 })], 'kitchen')).toBe(14);
    expect(ticketTargetMinutes([line(1, 1, { prepMinutes: 0 })], 'kitchen')).toBe(12);
    expect(ticketTargetMinutes([line(1, 1, { prepMinutes: 0 })], 'barista')).toBe(5);
    expect(ticketTargetMinutes([line(1, 1, { prepMinutes: 20, status: 'void' }), line(1, 1, { prepMinutes: 4 })], 'barista')).toBe(4);
  });
});
