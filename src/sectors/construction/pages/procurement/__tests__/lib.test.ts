import { describe, expect, it } from 'vitest';
import {
  atLeast,
  billDisplayStatus,
  emptyPoLine,
  hasMissingCost,
  isReceivable,
  lineOutstanding,
  matchesPoFilter,
  poDisplayStatus,
  poPrefillQuery,
  readPoPrefill,
  toPurchaseInputs,
  type PoLineDraft,
} from '../lib';

describe('purchase-order statuses', () => {
  it('tells a rejection apart from a plain cancellation', () => {
    expect(poDisplayStatus({ status: 'cancelled', rejectedBy: 'CN-2001' })).toBe('rejected');
    expect(poDisplayStatus({ status: 'cancelled' })).toBe('cancelled');
    expect(poDisplayStatus({ status: 'approved' })).toBe('approved');
  });

  it('groups approved and part-received orders under "to receive"', () => {
    expect(matchesPoFilter({ status: 'approved' }, 'to_receive')).toBe(true);
    expect(matchesPoFilter({ status: 'partially_received' }, 'to_receive')).toBe(true);
    expect(matchesPoFilter({ status: 'received' }, 'to_receive')).toBe(false);
    expect(matchesPoFilter({ status: 'draft' }, 'all')).toBe(true);
    expect(matchesPoFilter({ status: 'draft' }, 'pending_approval')).toBe(false);
    expect(isReceivable({ status: 'approved' })).toBe(true);
    expect(isReceivable({ status: 'pending_approval' })).toBe(false);
  });

  it('keeps outstanding quantities free of floating-point noise', () => {
    expect(lineOutstanding({ qty: 2.3, receivedQty: 2.1 })).toBe(0.2);
    expect(lineOutstanding({ qty: 10, receivedQty: 10 })).toBe(0);
    expect(lineOutstanding({ qty: 10, receivedQty: 12 })).toBe(0);
  });
});

describe('supplier bill status', () => {
  const bill = { status: 'unpaid' as const, total: 1000, paidAmount: 0, dueDate: '2026-06-10' };

  it('reads an open bill past its due date as overdue, and one due today as not', () => {
    expect(billDisplayStatus(bill, '2026-06-11')).toBe('overdue');
    expect(billDisplayStatus(bill, '2026-06-10')).toBe('unpaid');
    expect(billDisplayStatus({ ...bill, status: 'partially_paid', paidAmount: 400 }, '2026-07-01')).toBe('overdue');
  });

  it('never calls a settled bill overdue', () => {
    expect(billDisplayStatus({ ...bill, status: 'paid', paidAmount: 1000 }, '2026-12-31')).toBe('paid');
  });
});

describe('purchase-order line drafts', () => {
  const draft = (patch: Partial<PoLineDraft>): PoLineDraft => ({ ...emptyPoLine(), ...patch });

  it('leaves blank rows out and sends a cost only when the buyer typed one', () => {
    const lines = [
      draft({ skuId: 'sku_a', unit: 'bag', qty: 400 }),
      draft({}),
      draft({ skuId: 'sku_b', unit: 'ton', qty: 2, unitCost: 225000, costEdited: true }),
      draft({ skuId: 'sku_c', unit: 'pcs', qty: null }),
    ];
    expect(toPurchaseInputs(lines)).toEqual([
      { skuId: 'sku_a', unit: 'bag', qty: 400 },
      { skuId: 'sku_b', unit: 'ton', qty: 2, unitCost: 225000 },
      { skuId: 'sku_c', unit: 'pcs', qty: 0 },
    ]);
  });

  it('flags a typed cost that was cleared', () => {
    expect(hasMissingCost([draft({ skuId: 'sku_a', unit: 'bag', qty: 1, costEdited: true, unitCost: null })])).toBe(true);
    expect(hasMissingCost([draft({ skuId: 'sku_a', unit: 'bag', qty: 1 })])).toBe(false);
    expect(hasMissingCost([draft({ costEdited: true })])).toBe(false);
  });

  it('respects a minimum order quantity', () => {
    expect(atLeast(40, 100)).toBe(100);
    expect(atLeast(800, 100)).toBe(800);
  });
});

describe('pre-filling the purchase-order form from the address bar', () => {
  it('round-trips a supplier and items with quantities', () => {
    const query = poPrefillQuery({ supplierId: 'sup_1', items: [{ skuId: 'sku_a', qty: 800 }, { skuId: 'sku_b' }, { skuId: 'sku_c', qty: 2.5 }] });
    expect(readPoPrefill(new URLSearchParams(query))).toEqual({
      supplierId: 'sup_1',
      items: [{ skuId: 'sku_a', qty: 800 }, { skuId: 'sku_b' }, { skuId: 'sku_c', qty: 2.5 }],
    });
  });

  it('opens a blank form for a bare new=1 and nothing without it', () => {
    expect(readPoPrefill(new URLSearchParams('new=1'))).toEqual({ items: [] });
    expect(readPoPrefill(new URLSearchParams('supplier=sup_1&items=sku_a:5'))).toBeNull();
    expect(readPoPrefill(new URLSearchParams(''))).toBeNull();
  });

  it('accepts the short form sku=…&qty=… and ignores bad quantities', () => {
    expect(readPoPrefill(new URLSearchParams('new=1&sku=sku_a&qty=120'))).toEqual({ items: [{ skuId: 'sku_a', qty: 120 }] });
    expect(readPoPrefill(new URLSearchParams('new=1&supplier=sup_2&items=sku_a:abc,sku_b:-4,,sku_c:0'))).toEqual({
      supplierId: 'sup_2',
      items: [{ skuId: 'sku_a' }, { skuId: 'sku_b' }, { skuId: 'sku_c' }],
    });
  });
});
