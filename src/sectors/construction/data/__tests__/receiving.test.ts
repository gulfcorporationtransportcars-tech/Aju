import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayISO } from '@/core/date';
import { omr } from '@/core/money';
import { getVatConfig, useSettings } from '@/core/settings';
import {
  adjustStock,
  approvePurchaseOrder,
  createPurchaseOrder,
  getConstruction,
  movingAverageCost,
  receiveGoods,
  submitPurchaseOrder,
  type GrnLineInput,
  type PurchaseLineInput,
  type PurchaseOrder,
} from '../index';
import { previewGoodsReceipt } from '../receiving';
import { as, errorOf, fixture, ok, resetAll, sku, type Fixture } from './helpers';

let f: Fixture;
beforeEach(() => {
  resetAll();
  f = fixture();
  as('proc');
});

function approvedOrder(lines: PurchaseLineInput[], supplierId = f.supplier.id): PurchaseOrder {
  as('proc');
  const order = ok(createPurchaseOrder({ supplierId, expectedDate: addDays(todayISO(), 3), lines }));
  ok(submitPurchaseOrder(order.id));
  as('mgr');
  const approved = ok(approvePurchaseOrder(order.id));
  as('store');
  return approved;
}

const preview = (orderId: string, lines: GrnLineInput[]) => previewGoodsReceipt(getConstruction(), orderId, lines, getVatConfig());

describe('movingAverageCost', () => {
  it('weights the stock on hand and the receipt, rounded to the baisa', () => {
    // 1,000 bags at 1.270 + 400 bags worth 600.000 → 1,870 / 1,400 = 1.3357…
    expect(movingAverageCost(1000, omr(1.27), 400, omr(600))).toBe(1336);
    expect(movingAverageCost(500, omr(2.3), 93.75, omr(225))).toBe(Math.round((500 * 2300 + 225000) / 593.75));
  });

  it('takes the cost of the receipt when nothing is on hand', () => {
    expect(movingAverageCost(0, omr(1.27), 400, omr(600))).toBe(omr(1.5));
  });
});

describe('previewGoodsReceipt', () => {
  it('shows exactly what receiveGoods then records, line by line', () => {
    const order = approvedOrder([
      { skuId: f.cement.id, unit: 'bag', qty: 400, unitCost: omr(1.5) },
      { skuId: f.rebar.id, unit: 'ton', qty: 2, unitCost: omr(225) },
    ]);
    const inputs: GrnLineInput[] = [
      { lineId: order.lines[0]!.id, qty: 250 },
      { lineId: order.lines[1]!.id, qty: 2 },
    ];
    const before = preview(order.id, inputs);
    expect(before.receivable).toBe(true);
    expect(before.lineError).toBeUndefined();
    expect(before.completesOrder).toBe(false);
    expect(before.lines.map((l) => l.outstanding)).toEqual([400, 2]);

    const grn = ok(receiveGoods(order.id, inputs, { supplierInvoiceNo: 'INV-77' }));
    expect(before.lines.map((l) => l.line)).toEqual(
      grn.lines.map((l) => ({
        qty: l.qty,
        baseQty: l.baseQty,
        unitCost: l.unitCost,
        amount: l.amount,
        stockBefore: l.stockBefore,
        stockAfter: l.stockAfter,
        avgCostBefore: l.avgCostBefore,
        avgCostAfter: l.avgCostAfter,
      })),
    );
    expect({ net: before.net, vat: before.vat, total: before.total }).toEqual({ net: grn.net, vat: grn.vat, total: grn.total });
    const bill = getConstruction().supplierBills.find((b) => b.id === grn.billId)!;
    expect(before.billDueDate).toBe(bill.dueDate);
    expect(sku(f.cement.id).avgCost).toBe(before.lines[0]!.line!.avgCostAfter);
    expect(sku(f.rebar.id).stockQty).toBe(before.lines[1]!.line!.stockAfter);

    // The balance of the order: receiving it completes the order.
    const rest = preview(order.id, [{ lineId: order.lines[0]!.id, qty: 150 }]);
    expect(rest.lines[0]!.outstanding).toBe(150);
    expect(rest.completesOrder).toBe(true);
    ok(receiveGoods(order.id, [{ lineId: order.lines[0]!.id, qty: 150 }], { supplierInvoiceNo: 'INV-78' }));
    expect(getConstruction().purchaseOrders.find((o) => o.id === order.id)!.status).toBe('received');
  });

  it('carries stock and average cost from one line to the next line of the same SKU', () => {
    const order = approvedOrder([
      { skuId: f.cement.id, unit: 'bag', qty: 100, unitCost: omr(1.6) },
      { skuId: f.cement.id, unit: 'pallet', qty: 5, unitCost: omr(52) },
    ]);
    const inputs: GrnLineInput[] = order.lines.map((l) => ({ lineId: l.id, qty: l.qty }));
    const before = preview(order.id, inputs);
    expect(before.lines[1]!.line!.stockBefore).toBe(before.lines[0]!.line!.stockAfter);
    expect(before.lines[1]!.line!.avgCostBefore).toBe(before.lines[0]!.line!.avgCostAfter);
    expect(before.completesOrder).toBe(true);
    const grn = ok(receiveGoods(order.id, inputs, { supplierInvoiceNo: 'INV-80' }));
    expect(before.lines.map((l) => [l.line!.stockAfter, l.line!.avgCostAfter])).toEqual(grn.lines.map((l) => [l.stockAfter, l.avgCostAfter]));
  });

  it('takes the receipt cost as the average when the bin is empty, and charges no VAT for an unregistered supplier', () => {
    as('mgr');
    ok(adjustStock(f.sand.id, -sku(f.sand.id).stockQty, 'count_correction'));
    const order = approvedOrder([{ skuId: f.sand.id, unit: 'trip', qty: 2, unitCost: omr(58) }], f.smallSupplier.id);
    const inputs: GrnLineInput[] = [{ lineId: order.lines[0]!.id, qty: 2 }];
    const before = preview(order.id, inputs);
    expect(before.lines[0]!.line).toMatchObject({ stockBefore: 0, stockAfter: 40, avgCostAfter: omr(2.9) });
    expect(before).toMatchObject({ net: omr(116), vat: 0, total: omr(116) });
    expect(before.billDueDate).toBe(addDays(todayISO(), f.smallSupplier.paymentTermsDays));
    const grn = ok(receiveGoods(order.id, inputs, { supplierInvoiceNo: 'LC-9' }));
    expect(grn.lines[0]).toMatchObject({ stockBefore: 0, stockAfter: 40, avgCostAfter: omr(2.9) });
    expect(grn.vat).toBe(0);
  });

  it('follows the VAT setting in force', () => {
    const order = approvedOrder([{ skuId: f.cement.id, unit: 'bag', qty: 100, unitCost: omr(1.5) }]);
    useSettings.setState({ vatEnabled: false });
    const off = preview(order.id, [{ lineId: order.lines[0]!.id, qty: 100 }]);
    expect(off).toMatchObject({ net: omr(150), vat: 0, total: omr(150) });
  });

  it('reports the refusal receiveGoods would give', () => {
    const order = approvedOrder([{ skuId: f.cement.id, unit: 'bag', qty: 100, unitCost: omr(1.5) }]);
    const lineId = order.lines[0]!.id;
    const cases: GrnLineInput[][] = [
      [],
      [{ lineId, qty: 100.5 }],
      [{ lineId, qty: 0 }],
      [{ lineId: 'nope', qty: 1 }],
      [{ lineId, qty: 10 }, { lineId, qty: 10 }],
    ];
    for (const lines of cases) {
      const before = preview(order.id, lines);
      expect(before.lineError).toBe(errorOf(receiveGoods(order.id, lines, { supplierInvoiceNo: 'X-1' })));
      expect(before.completesOrder).toBe(false);
    }
    // A refused line contributes nothing to the totals.
    expect(preview(order.id, [{ lineId, qty: 100.5 }])).toMatchObject({ net: 0, vat: 0, total: 0 });
  });

  it('marks orders that cannot be received yet', () => {
    as('proc');
    const draft = ok(createPurchaseOrder({ supplierId: f.supplier.id, expectedDate: todayISO(), lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }] }));
    expect(preview(draft.id, [{ lineId: draft.lines[0]!.id, qty: 10 }]).receivable).toBe(false);
    expect(preview('missing', []).order).toBeUndefined();
  });
});
