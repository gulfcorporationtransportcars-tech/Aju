import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, monthKey, todayISO } from '@/core/date';
import { omr } from '@/core/money';
import {
  addEquipment,
  allocateEquipment,
  boqBudgetVsActual,
  budgetAlerts,
  counterSale,
  createDeliveryChallan,
  createInvoiceFromOrder,
  createProject,
  createSalesOrder,
  customerAccount,
  customerCreditStatus,
  customerRows,
  dailySales,
  divisionDashboard,
  divisionPnl,
  equipmentAllocationRows,
  getConstruction,
  invoiceDisplayStatus,
  isInvoiceOverdue,
  orderDocuments,
  orderFulfilment,
  pendingCustomerLpos,
  projectCostBreakdown,
  projectSummary,
  receivablesAging,
  recordCustomerPayment,
  recordProjectExpense,
  setBoqProgress,
  setProjectStatus,
  skuStockSeries,
  stockStatus,
  stockValuation,
  todaySales,
  salesSoFarToday,
  voidInvoice,
  weightedProgress,
  type SalesInvoice,
  type SalesOrder,
} from '../index';
import { PROJECT_TERMS, as, fixture, ledger, ok, project, resetAll, sku, type Fixture } from './helpers';

let f: Fixture;
beforeEach(() => {
  resetAll();
  f = fixture();
});

const DISPATCH = { vehiclePlate: '7214 AS', driverName: 'Abdullah', receiverName: 'Site store' };

describe('stock selectors', () => {
  it('values the warehouse at moving-average cost, in total and by category', () => {
    const valuation = stockValuation(getConstruction());
    // cement 1,270 + rebar 1,150 + sand 320 + zero-rated item 350
    expect(valuation).toMatchObject({ total: omr(3090), skuCount: 4, lowStockCount: 0 });
    expect(valuation.byCategory.map((c) => [c.category, c.value])).toEqual([
      ['cement', omr(1270)], ['steel', omr(1150)], ['hardware', omr(350)], ['aggregates', omr(320)],
    ]);
    expect(valuation.byCategory.reduce((s, c) => s + c.sharePct, 0)).toBeCloseTo(100, 6);
    ok(counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 50 }], payment: { method: 'cash' } }));
    expect(stockValuation(getConstruction())).toMatchObject({ total: omr(2930), lowStockCount: 1 });
    expect(stockStatus(sku(f.sand.id))).toBe('low');
    ok(counterSale({ lines: [{ skuId: f.sand.id, unit: 'm3', qty: 50 }], payment: { method: 'cash' } }));
    expect(stockStatus(sku(f.sand.id))).toBe('out');
    expect(stockStatus(sku(f.cement.id))).toBe('ok');
  });

  it('builds the daily stock series of a SKU', () => {
    ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 30 }], payment: { method: 'cash' } }));
    const series = skuStockSeries(getConstruction(), f.cement.id, 5);
    expect(series).toHaveLength(5);
    expect(series[4]).toEqual({ date: todayISO(), balance: 970, qtyIn: 1000, qtyOut: 30 });
    expect(series[3]).toMatchObject({ date: addDays(todayISO(), -1), balance: 0 });
    // Seen from next week, today's closing balance carries forward.
    expect(skuStockSeries(getConstruction(), f.cement.id, 3, addDays(todayISO(), 7)).map((d) => d.balance)).toEqual([970, 970, 970]);
  });
});

describe('sales selectors', () => {
  function deliveredOrder(): SalesOrder {
    as('sales');
    const so = ok(createSalesOrder({ customerId: f.creditCustomer.id, lpoNumber: 'LPO-1', lines: [{ skuId: f.cement.id, unit: 'ton', qty: 5 }, { skuId: f.rebar.id, unit: 'ton', qty: 2 }] }));
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 3 }, { lineId: so.lines[1]!.id, qty: 1 }], DISPATCH));
    return getConstruction().salesOrders.find((o) => o.id === so.id)!;
  }

  it('splits daily sales into counter and wholesale, net of VAT, ignoring void invoices', () => {
    const so = deliveredOrder();
    ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' })); // 315.300 net
    ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }], payment: { method: 'cash' } })); // 14.500 net
    const voided = ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 20 }], payment: { method: 'cash' } }));
    as('mgr');
    ok(voidInvoice(voided.id, 'Mistake'));
    const series = dailySales(getConstruction(), 14);
    expect(series).toHaveLength(14);
    expect(series[13]).toEqual({ date: todayISO(), counter: omr(14.5), wholesale: omr(315.3), total: omr(329.8), vat: omr(0.725 + 15.765), counterCount: 1, wholesaleCount: 1 });
    expect(series.slice(0, 13).every((d) => d.total === 0)).toBe(true);
    expect(todaySales(getConstruction())).toMatchObject({ total: omr(329.8), average14: 0, deltaPct: 0 });
    // Tomorrow, today's sales are the 14-day history: average = 329.8 / 14.
    expect(todaySales(getConstruction(), addDays(todayISO(), 1))).toMatchObject({ total: 0, average14: Math.round(omr(329.8) / 14), deltaPct: -100 });
    // The ledger agrees with the screen.
    expect(divisionPnl(ledger())).toMatchObject({ revenue: omr(329.8), from: `${monthKey(todayISO())}-01`, to: todayISO() });
  });

  it('compares today so far with the same hours of the previous 14 days, not with whole days', () => {
    const at = (day: number, hhmm: string) => new Date(Date.parse(`${addDays(todayISO(), day)}T${hhmm}:00+04:00`)).toISOString();
    const sale = (day: number, hhmm: string, net: number) => ({
      id: `inv_${day}_${hhmm}`, number: `SINV-T-${day}-${hhmm}`, kind: 'counter', status: 'paid', date: addDays(todayISO(), day), issuedAt: at(day, hhmm),
      totals: { subtotal: net, discount: 0, taxable: net, exempt: 0, vat: 0, total: net, ratePct: 0 },
    }) as unknown as SalesInvoice;
    // Each of the last 14 days: 100.000 by 09:00 and 900.000 in the afternoon; today 90.000 by 08:30.
    const invoices: SalesInvoice[] = [sale(0, '08:30', omr(90))];
    for (let day = -14; day <= -1; day++) invoices.push(sale(day, '08:45', omr(100)), sale(day, '15:00', omr(900)));
    const morning = salesSoFarToday({ invoices }, at(0, '09:00'));
    expect(morning).toMatchObject({ asOf: '09:00', total: omr(90), average14: omr(1000), averageSoFar14: omr(100), deltaSoFarPct: -10 });
    // Against whole days the same morning would read -91 %.
    expect(morning.deltaPct).toBe(-91);
    expect(salesSoFarToday({ invoices }, at(0, '16:00'))).toMatchObject({ averageSoFar14: omr(1000), deltaSoFarPct: -91 });
    expect(salesSoFarToday({ invoices: [] }, at(0, '10:00'))).toMatchObject({ averageSoFar14: 0, deltaSoFarPct: 0 });
  });

  it('reports order fulfilment and pending LPOs', () => {
    const so = deliveredOrder();
    const position = orderFulfilment(so, getConstruction());
    expect(position.lines.map((l) => [l.toDeliver, l.toInvoice, l.onHand, l.deliverable])).toEqual([[2, 3, 47, 2], [1, 1, 4.3333, 1]]);
    // delivered value: 3/5 × 138 + 1/2 × 465 = 315.3 of 603
    expect(position.deliveredPct).toBeCloseTo((315.3 / 603) * 100, 6);
    expect(position).toMatchObject({ invoicedPct: 0, toDeliverValue: omr(302.085), toInvoiceValue: omr(331.065), fullyDeliverable: true });
    expect(pendingCustomerLpos(getConstruction())).toMatchObject([{ order: { id: so.id }, customer: { id: f.creditCustomer.id }, stage: 'awaiting_delivery', toDeliverValue: omr(302.085), toInvoiceValue: omr(331.065) }]);
    ok(createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 2 }, { lineId: so.lines[1]!.id, qty: 1 }], DISPATCH));
    expect(pendingCustomerLpos(getConstruction())[0]).toMatchObject({ stage: 'awaiting_invoice', toDeliverValue: 0, toInvoiceValue: omr(633.15) });
    ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' }));
    expect(pendingCustomerLpos(getConstruction())).toHaveLength(0);
  });

  it('ages receivables into current, 1–30, 31–60, 61–90 and 90+ days past due', () => {
    const so = deliveredOrder();
    const inv = ok(createInvoiceFromOrder(so.id, { paymentType: 'credit' })); // 331.065, due in 30 days
    const cash = ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } }));
    expect(cash.status).toBe('paid');
    const aged = (late: number) => receivablesAging(getConstruction(), addDays(inv.dueDate, late)).totals;
    const total = omr(331.065);
    expect(aged(-5)).toEqual({ current: total, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0, total, overdue: 0 });
    expect(aged(0).current).toBe(total);
    expect(aged(1)).toMatchObject({ current: 0, d1_30: total, overdue: total });
    expect(aged(30).d1_30).toBe(total);
    expect(aged(31).d31_60).toBe(total);
    expect(aged(60).d31_60).toBe(total);
    expect(aged(61).d61_90).toBe(total);
    expect(aged(90).d61_90).toBe(total);
    expect(aged(91)).toMatchObject({ d90plus: total, total, overdue: total });
    expect(isInvoiceOverdue(inv, inv.dueDate)).toBe(false);
    expect(isInvoiceOverdue(inv, addDays(inv.dueDate, 1))).toBe(true);

    ok(recordCustomerPayment(inv.id, { amount: omr(131.065), method: 'bank_transfer', reference: 'TRF-9' }));
    const report = receivablesAging(getConstruction(), addDays(inv.dueDate, 40));
    expect(report.rows).toMatchObject([{ customer: { id: f.creditCustomer.id }, d31_60: omr(200), total: omr(200), oldestDueDate: inv.dueDate }]);
    expect(report.rows[0]!.invoices.map((i) => i.id)).toEqual([inv.id]);

    const account = customerAccount(getConstruction(), f.creditCustomer.id, addDays(inv.dueDate, 40))!;
    expect(account).toMatchObject({ overdue: omr(200), lastPurchaseDate: todayISO(), invoicedTotal: total, credit: { receivables: omr(200), openOrders: omr(302.085) } });
    expect(account.statement.map((l) => [l.kind, l.debit, l.credit, l.balance])).toEqual([
      ['invoice', total, 0, total],
      ['payment', 0, omr(131.065), omr(200)],
    ]);
    expect(account.statement[1]!.ref).toBe(`${inv.number} / TRF-9`);
    expect(account.openOrders.map((o) => o.id)).toEqual([so.id]);

    // Register rows agree with the per-customer figures.
    const row = customerRows(getConstruction(), addDays(inv.dueDate, 40)).find((r) => r.customer.id === f.creditCustomer.id)!;
    expect(row).toMatchObject({ outstanding: omr(200), overdue: omr(200), lastPurchaseDate: todayISO(), openOrders: 1 });
    expect(row.credit).toEqual(customerCreditStatus(getConstruction(), f.creditCustomer.id));
    expect(customerRows(getConstruction()).find((r) => r.customer.walkIn)).toMatchObject({ outstanding: 0, credit: { limit: 0, overLimit: false } });
    expect(invoiceDisplayStatus(getConstruction().invoices[0]!)).toBe('partially_paid');
    expect(invoiceDisplayStatus(getConstruction().invoices[0]!, addDays(inv.dueDate, 1))).toBe('overdue');
    expect(invoiceDisplayStatus(cash, addDays(inv.dueDate, 99))).toBe('paid');
    const docs = orderDocuments(getConstruction(), so);
    expect([docs.quotation, docs.challans.length, docs.invoices.map((i) => i.id)]).toEqual([undefined, 1, [inv.id]]);
  });
});

describe('project budget vs actual', () => {
  it('flags items over budget or running more than 10 points ahead of progress', () => {
    // X: amount 1,500, budget 600 + 400 = 1,000. Y: amount 3,000, budget 2,000.
    const { project: p, items } = project([['X', 1, 1500, 600, 400], ['Y', 1, 3000, 1200, 800]]);
    const [X, Y] = items;
    as('qs');
    ok(setBoqProgress(X!.id, 50));
    const spend = (amount: number, boqItemId?: string) =>
      ok(recordProjectExpense(p.id, { ...(boqItemId ? { boqItemId } : {}), type: boqItemId ? 'material' : 'other', amount: omr(amount), reference: `INV-${amount}`, description_en: 'Cost', description_ar: 'تكلفة' }));

    spend(600, X!.id); // 60 % used vs 50 % progress: exactly 10 points — no alert yet
    let rows = boqBudgetVsActual(getConstruction(), p.id).rows;
    expect(rows[0]).toMatchObject({ budgetTotal: omr(1000), plannedMargin: omr(500), workDone: omr(750), usedPct: 60, progressPct: 50, aheadPts: 10, variance: omr(400), alert: null });
    expect(budgetAlerts(getConstruction()).filter((a) => a.level === 'item')).toHaveLength(0);

    spend(100, X!.id); // 70 % used vs 50 %
    rows = boqBudgetVsActual(getConstruction(), p.id).rows;
    expect(rows[0]).toMatchObject({ usedPct: 70, alert: 'ahead_of_progress' });
    expect(budgetAlerts(getConstruction()).find((a) => a.level === 'item')).toMatchObject({ kind: 'ahead_of_progress', item: { id: X!.id }, budget: omr(1000), actual: omr(700), variance: omr(300) });

    spend(300.001, X!.id); // 1,000.001 > 1,000
    spend(50); // not allocated to an item
    const bva = boqBudgetVsActual(getConstruction(), p.id);
    expect(bva.rows[0]).toMatchObject({ alert: 'over_budget', variance: -1, actual: { material: omr(1000.001), total: omr(1000.001) } });
    expect(bva.rows[1]).toMatchObject({ item: { id: Y!.id }, alert: null, usedPct: 0 });
    expect(bva.unallocated).toMatchObject({ other: omr(50), total: omr(50) });
    expect(bva.totals).toMatchObject({ amount: omr(4500), workDone: omr(750), budget: { material: omr(1800), labor: omr(1200), total: omr(3000) }, actual: { total: omr(1050.001) }, variance: omr(1949.999) });
    expect(weightedProgress(getConstruction(), p.id)).toBeCloseTo(16.6667, 3);

    // Project level: 35 % of the budget used at 16.7 % progress.
    const alerts = budgetAlerts(getConstruction());
    expect(alerts.map((a) => [a.level, a.kind])).toEqual([['item', 'over_budget'], ['project', 'ahead_of_progress']]);
    const summary = projectSummary(getConstruction(), p.id)!;
    expect(summary).toMatchObject({ alertCount: 2, variance: { material: omr(799.999), other: -omr(50), total: omr(1949.999) } });
    expect(summary.costUsedPct).toBeCloseTo(35, 3);

    const breakdown = projectCostBreakdown(getConstruction(), p.id);
    expect(breakdown.byType.map((t) => [t.type, t.budget, t.actual])).toEqual([
      ['material', omr(1800), omr(1000.001)], ['labor', omr(1200), 0], ['equipment', 0, 0], ['subcontract', 0, 0], ['other', 0, omr(50)],
    ]);
    expect(breakdown.bySource).toEqual([{ source: 'expense', amount: omr(1050.001), count: 4 }]);
    expect(breakdown.byMonth).toMatchObject([{ month: monthKey(todayISO()), total: omr(1050.001) }]);

    // Closed projects raise no alerts.
    as('mgr');
    ok(setProjectStatus(p.id, 'completed'));
    expect(budgetAlerts(getConstruction())).toHaveLength(2);
    ok(setProjectStatus(p.id, 'closed'));
    expect(budgetAlerts(getConstruction())).toHaveLength(0);
  });
});

describe('division dashboard', () => {
  it('gathers the headline figures in one call', () => {
    const { project: p, items } = project([['X', 1, 1500, 600, 400]]);
    as('mgr');
    ok(createProject({ ...PROJECT_TERMS, name_en: 'Planned', status: 'planning' }));
    ok(setBoqProgress(items[0]!.id, 40));
    const machine = ok(addEquipment({ code: 'EQ-1', name_en: 'Mixer', name_ar: 'خلاطة', type: 'mixer', ownership: 'owned', dailyRate: omr(6) }));
    ok(allocateEquipment({ equipmentId: machine.id, projectId: p.id, from: addDays(todayISO(), -4) }));
    as('sales');
    const so = ok(createSalesOrder({ customerId: f.creditCustomer.id, lpoNumber: 'L-1', lines: [{ skuId: f.cement.id, unit: 'ton', qty: 5 }] }));
    ok(counterSale({ lines: [{ skuId: f.cement.id, unit: 'bag', qty: 10 }], payment: { method: 'cash' } }));
    const board = divisionDashboard(getConstruction());
    expect(board.activeProjects.map((s) => s.project.id)).toEqual([p.id]);
    expect(board.averageProgressPct).toBe(40);
    expect(board).toMatchObject({
      stock: { total: omr(3090 - 12.7) },
      sales: { counter: omr(14.5), wholesale: 0 },
      pendingLpos: { count: 1, toDeliverValue: so.totals.total, toInvoiceValue: 0 },
      purchaseOrders: { awaitingApproval: 0, awaitingReceipt: 0 },
      requisitions: { awaitingApproval: 0, awaitingIssue: 0 },
      budgetAlertCount: 0,
      receivables: { total: 0 },
      payables: { total: 0 },
    });
    expect(board.activeProjects[0]).toMatchObject({ accruedEquipment: omr(30), progressPct: 40 });
    expect(equipmentAllocationRows(getConstruction(), { projectId: p.id })).toMatchObject([{ equipment: { id: machine.id }, project: { id: p.id }, days: 5, costToDate: omr(30) }]);
  });
});
