import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays, daysBetween, startOfMonth, todayISO } from '@/core/date';
import { getLedgerCategory } from '@/core/ledger';
import { omr } from '@/core/money';
import {
  LEDGER,
  SKU_CATEGORIES,
  boqBudgetVsActual,
  budgetAlerts,
  buildSeed,
  customerCreditStatus,
  dlpEndDate,
  equipmentAllocationRows,
  isCertified,
  lowStockSkus,
  payablesAging,
  pendingCustomerLpos,
  projectSummary,
  quotationStatus,
  receivablesAging,
  retentionLedger,
  revisedContractValue,
  supplierPriceComparison,
  weightedProgress,
  type ConstructionData,
  type SeedBundle,
} from '../index';

afterEach(() => vi.useRealTimers());

const seed: SeedBundle = buildSeed();
const data: ConstructionData = seed.data;
const today = todayISO();
const ids = <T extends { id: string }>(list: readonly T[]) => new Set(list.map((x) => x.id));
const project = (key: 'villa' | 'commercial' | 'boundary') =>
  data.projects.find((p) => (key === 'villa' ? p.type === 'villa' : key === 'commercial' ? p.type === 'commercial' : p.type === 'infrastructure'))!;

/** Numeric fields that are quantities, rates or counters rather than money. */
const NOT_MONEY = new Set([
  'qty', 'baseQty', 'factor', 'stockQty', 'minStock', 'reorderQty', 'balanceAfter', 'deliveredQty', 'invoicedQty', 'receivedQty',
  'issuedQty', 'minOrderQty', 'leadTimeDays', 'paymentTermsDays', 'quantity', 'progressPct', 'completionPct', 'previousPct',
  'cumulativePct', 'discountPct', 'ratePct', 'vatRatePct', 'advancePct', 'advanceRecoveryPct', 'retentionPct', 'retentionCapPct',
  'dlpMonths', 'count', 'hours', 'seq', 'sort', 'stockBefore', 'stockAfter',
]);

function walk(value: unknown, visit: (key: string, value: unknown, path: string) => void, path = ''): void {
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, visit, `${path}[${i}]`));
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      visit(key, v, `${path}.${key}`);
      walk(v, visit, `${path}.${key}`);
    }
  }
}

describe('seed — integrity', () => {
  it('replays every step of the scenario without a refusal', () => {
    expect(seed.errors).toEqual([]);
  });

  it('is deterministic for a given moment', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-03-17T09:30:00Z'));
    const a = buildSeed();
    const b = buildSeed();
    expect(a.errors).toEqual([]);
    expect(JSON.stringify(a.data)).toBe(JSON.stringify(b.data));
    expect(JSON.stringify(a.ledger)).toBe(JSON.stringify(b.ledger));
    expect(a.audits.length).toBe(b.audits.length);
  });

  it('depends on the time of day only through the counter tickets rung up so far today', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-03-17T00:30:00Z')); // 04:30 in Oman — before opening
    const early = buildSeed();
    vi.setSystemTime(new Date('2027-03-17T13:30:00Z')); // 17:30 in Oman
    const late = buildSeed();
    // Today's voided sale is rung up and voided whatever the hour; the tickets that stand depend on the time of day.
    const standing = (b: SeedBundle) => b.data.invoices.filter((i) => i.kind === 'counter' && i.status !== 'void' && i.date === todayISO());
    const rungUp = (b: SeedBundle) => standing(b).length;
    expect(rungUp(early)).toBe(3);
    expect(rungUp(late)).toBeGreaterThan(5);
    expect(rungUp(late)).toBeLessThanOrEqual(10);
    // Everything that happened before today is identical, including the opening stock count.
    for (const key of ['suppliers', 'supplierPrices', 'siteLogs', 'grns', 'supplierBills', 'ipcs', 'boqItems', 'subcontractPayments', 'retentionReleases'] as const) {
      expect(JSON.stringify(late.data[key]), key).toBe(JSON.stringify(early.data[key]));
    }
    const before = (b: SeedBundle) => JSON.stringify(b.data.stockMovements.filter((m) => m.date < todayISO()));
    expect(before(late)).toBe(before(early));
    // Stock only differs by what was sold in between.
    const soldLater = standing(late).slice(3);
    for (const sku of early.data.skus) {
      const sold = soldLater.reduce((s, i) => s + i.lines.filter((l) => l.skuId === sku.id).reduce((x, l) => x + l.baseQty, 0), 0);
      expect(late.data.skus.find((x) => x.id === sku.id)!.stockQty).toBeCloseTo(sku.stockQty - sold, 4);
    }
  });

  it('keeps every money field an integer number of baisa', () => {
    const offenders: string[] = [];
    walk(data, (key, value, path) => {
      if (typeof value === 'number' && !NOT_MONEY.has(key) && !Number.isInteger(value)) offenders.push(`${path} = ${value}`);
    });
    expect(offenders).toEqual([]);
    for (const posting of seed.ledger) {
      expect(Number.isInteger(posting.amount)).toBe(true);
      expect(Number.isInteger(posting.vat ?? 0)).toBe(true);
    }
  });

  it('resolves every reference', () => {
    const skus = ids(data.skus);
    const customers = ids(data.customers);
    const suppliers = ids(data.suppliers);
    const orders = ids(data.salesOrders);
    const challans = ids(data.challans);
    const invoices = ids(data.invoices);
    const quotations = ids(data.quotations);
    const pos = ids(data.purchaseOrders);
    const grns = ids(data.grns);
    const bills = ids(data.supplierBills);
    const projects = ids(data.projects);
    const boq = ids(data.boqItems);
    const equipment = ids(data.equipment);
    const subcontractors = ids(data.subcontractors);
    const swos = ids(data.subcontractOrders);
    const variations = ids(data.variations);
    const requisitions = ids(data.requisitions);
    const check = (set: Set<string>, id: string | undefined, what: string) => {
      if (id !== undefined && !set.has(id)) throw new Error(`dangling ${what}: ${id}`);
    };
    for (const m of data.stockMovements) {
      check(skus, m.skuId, 'movement.skuId');
      check(projects, m.projectId, 'movement.projectId');
    }
    for (const q of data.quotations) {
      check(customers, q.customerId, 'quotation.customerId');
      check(orders, q.salesOrderId, 'quotation.salesOrderId');
      q.lines.forEach((l) => check(skus, l.skuId, 'quotation line'));
    }
    for (const o of data.salesOrders) {
      check(customers, o.customerId, 'order.customerId');
      check(quotations, o.quotationId, 'order.quotationId');
      o.lines.forEach((l) => check(skus, l.skuId, 'order line'));
    }
    for (const c of data.challans) {
      check(orders, c.salesOrderId, 'challan.salesOrderId');
      check(invoices, c.invoiceId, 'challan.invoiceId');
      const order = data.salesOrders.find((o) => o.id === c.salesOrderId)!;
      c.lines.forEach((l) => expect(order.lines.some((ol) => ol.id === l.orderLineId)).toBe(true));
    }
    for (const i of data.invoices) {
      check(customers, i.customerId, 'invoice.customerId');
      check(orders, i.salesOrderId, 'invoice.salesOrderId');
      i.challanIds.forEach((id) => check(challans, id, 'invoice.challanIds'));
      i.lines.forEach((l) => check(skus, l.skuId, 'invoice line'));
    }
    for (const p of data.supplierPrices) {
      check(suppliers, p.supplierId, 'price.supplierId');
      check(skus, p.skuId, 'price.skuId');
    }
    for (const o of data.purchaseOrders) {
      check(suppliers, o.supplierId, 'po.supplierId');
      o.lines.forEach((l) => check(skus, l.skuId, 'po line'));
    }
    for (const g of data.grns) {
      check(pos, g.purchaseOrderId, 'grn.purchaseOrderId');
      check(bills, g.billId, 'grn.billId');
    }
    for (const b of data.supplierBills) {
      check(grns, b.grnId, 'bill.grnId');
      check(suppliers, b.supplierId, 'bill.supplierId');
    }
    for (const b of data.boqItems) check(projects, b.projectId, 'boq.projectId');
    for (const c of data.projectCosts) {
      check(projects, c.projectId, 'cost.projectId');
      check(boq, c.boqItemId, 'cost.boqItemId');
    }
    for (const r of data.requisitions) {
      check(projects, r.projectId, 'requisition.projectId');
      check(boq, r.boqItemId, 'requisition.boqItemId');
      r.lines.forEach((l) => check(skus, l.skuId, 'requisition line'));
    }
    for (const l of data.siteLogs) {
      check(projects, l.projectId, 'log.projectId');
      l.manpower.forEach((m) => check(boq, m.boqItemId, 'log manpower item'));
      l.progressUpdates.forEach((u) => check(boq, u.boqItemId, 'log progress item'));
    }
    for (const a of data.equipmentAllocations) {
      check(equipment, a.equipmentId, 'allocation.equipmentId');
      check(projects, a.projectId, 'allocation.projectId');
    }
    for (const o of data.subcontractOrders) {
      check(projects, o.projectId, 'swo.projectId');
      check(subcontractors, o.subcontractorId, 'swo.subcontractorId');
      check(boq, o.boqItemId, 'swo.boqItemId');
    }
    for (const c of data.subcontractPayments) check(swos, c.orderId, 'certificate.orderId');
    for (const v of data.variations) check(projects, v.projectId, 'variation.projectId');
    for (const i of data.ipcs) {
      check(projects, i.projectId, 'ipc.projectId');
      i.items.forEach((item) => check(boq, item.boqItemId, 'ipc item'));
      i.variations.forEach((v) => check(variations, v.variationId, 'ipc variation'));
    }
    for (const r of data.retentionReleases) check(projects, r.projectId, 'release.projectId');
    for (const c of data.projectCosts.filter((c) => c.source === 'requisition')) check(requisitions, c.refId, 'cost.refId');
  });

  it('issues unique document numbers and reports the sequences to continue from', () => {
    const numbered: [string, { number: string }[]][] = [
      ['QT', data.quotations], ['SO', data.salesOrders], ['DC', data.challans], ['SINV', data.invoices], ['PO', data.purchaseOrders],
      ['GRN', data.grns], ['BILL', data.supplierBills], ['MR', data.requisitions], ['SWO', data.subcontractOrders],
      ['SPC', data.subcontractPayments], ['VO', data.variations], ['EQA', data.equipmentAllocations], ['IPC', data.ipcs], ['DSR', data.siteLogs],
    ];
    for (const [prefix, list] of numbered) {
      const numbers = list.map((d) => d.number);
      expect(new Set(numbers).size).toBe(numbers.length);
      expect(numbers.every((n) => n.startsWith(`${prefix}-`))).toBe(true);
      const year = Number(today.slice(0, 4));
      const sequence = seed.sequences.find((s) => s.prefix === prefix && s.year === year);
      if (!sequence) continue;
      const highest = Math.max(0, ...numbers.filter((n) => n.startsWith(`${prefix}-${year}-`)).map((n) => Number(n.split('-').pop())));
      expect(sequence.last).toBe(highest);
    }
    expect(new Set(data.skus.map((s) => s.code)).size).toBe(data.skus.length);
    expect(new Set(data.skus.flatMap((s) => [s.barcode, ...s.units.map((u) => u.barcode).filter(Boolean)])).size).toBeGreaterThan(data.skus.length);
    expect(new Set(data.projects.map((p) => p.code)).size).toBe(4);
  });

  it('reconciles the stock ledger with stock on hand and never goes negative', () => {
    const running = new Map<string, number>();
    let previousAt = '';
    for (const m of data.stockMovements) {
      expect(m.at >= previousAt).toBe(true); // chronological
      previousAt = m.at;
      const balance = Math.round(((running.get(m.skuId) ?? 0) + m.qty) * 10000) / 10000;
      expect(m.balanceAfter).toBe(balance);
      expect(balance).toBeGreaterThanOrEqual(0);
      expect(m.value).toBe(m.type === 'grn' || m.type === 'return' ? m.value : Math.sign(m.qty) * Math.round(Math.abs(m.qty * m.unitCost) + 1e-9));
      running.set(m.skuId, balance);
    }
    for (const sku of data.skus) {
      expect(running.get(sku.id) ?? 0).toBe(sku.stockQty);
      expect(sku.avgCost).toBeGreaterThan(0);
      expect(sku.avgCost).toBeLessThan(sku.wholesalePrice);
      expect(sku.wholesalePrice).toBeLessThan(sku.retailPrice);
    }
    // Movements agree with their documents.
    const sold = data.stockMovements.filter((m) => m.refType === 'challan').reduce((s, m) => s - m.qty, 0);
    const delivered = data.challans.reduce((s, c) => s + c.lines.reduce((x, l) => x + l.baseQty, 0), 0);
    expect(sold).toBeCloseTo(delivered, 3);
    const received = data.stockMovements.filter((m) => m.type === 'grn').reduce((s, m) => s + m.value, 0);
    expect(received).toBe(data.grns.reduce((s, g) => s + g.net, 0));
    const issued = data.stockMovements.filter((m) => m.type === 'requisition').reduce((s, m) => s - m.value, 0);
    expect(issued).toBe(data.requisitions.reduce((s, r) => s + r.issuedCost, 0));
    expect(issued).toBe(data.projectCosts.filter((c) => c.source === 'requisition').reduce((s, c) => s + c.amount, 0));
  });

  it('stores document totals that equal their recomputed values', () => {
    for (const invoice of data.invoices) {
      const net = invoice.lines.reduce((s, l) => s + l.amount, 0);
      expect(invoice.totals.taxable + invoice.totals.exempt).toBe(net);
      expect(invoice.totals.vat).toBe(Math.round(invoice.totals.taxable * 0.05 + 1e-9));
      expect(invoice.totals.total).toBe(net + invoice.totals.vat);
      expect(invoice.cogs).toBe(invoice.lines.reduce((s, l) => s + l.cost, 0));
      const paid = invoice.payments.reduce((s, p) => s + p.amount, 0);
      if (invoice.status !== 'void') expect(invoice.paidAmount).toBe(paid);
      expect(invoice.paidAmount).toBeLessThanOrEqual(invoice.totals.total);
      expect(invoice.status).toBe(invoice.status === 'void' ? 'void' : paid >= invoice.totals.total ? 'paid' : paid > 0 ? 'partially_paid' : 'unpaid');
    }
    for (const bill of data.supplierBills) {
      const grn = data.grns.find((g) => g.id === bill.grnId)!;
      expect([bill.net, bill.vat, bill.total]).toEqual([grn.net, grn.vat, grn.net + grn.vat]);
      expect(bill.paidAmount).toBe(bill.payments.reduce((s, p) => s + p.amount, 0));
    }
    for (const ipc of data.ipcs) {
      expect(ipc.grossCumulative).toBe(ipc.boqWorkDone + ipc.variationWorkDone);
      expect(ipc.thisGross).toBe(ipc.grossCumulative - ipc.previousCertified);
      expect(ipc.netCertified).toBe(ipc.thisGross - ipc.advanceRecovery - ipc.retention);
      expect(ipc.totalReceivable).toBe(ipc.netCertified + ipc.vat);
      expect(ipc.vat).toBe(Math.round(ipc.thisGross * 0.05 + 1e-9));
      expect(ipc.paidAmount).toBe(ipc.payments.reduce((s, p) => s + p.amount, 0));
    }
    for (const p of data.projects) {
      const boq = data.boqItems.filter((b) => b.projectId === p.id);
      expect(boq.reduce((s, b) => s + b.amount, 0)).toBe(p.contractValue);
      for (const b of boq) expect(b.amount).toBe(Math.round(b.quantity * b.rate));
    }
    for (const log of data.siteLogs) {
      expect(log.laborCost).toBe(log.manpower.reduce((s, r) => s + Math.round((r.count * r.dailyRate * r.hours) / 8 + 1e-9), 0));
    }
  });

  it('is fully bilingual: Arabic fields in Arabic script, English fields without it', () => {
    const arabic = /[؀-ۿ]/;
    const problems: string[] = [];
    walk(data, (key, value, path) => {
      if (typeof value !== 'string') return;
      if (key.endsWith('_ar') && (!value.trim() || !arabic.test(value))) problems.push(`${path} = "${value}"`);
      if (key.endsWith('_en') && (!value.trim() || arabic.test(value))) problems.push(`${path} = "${value}"`);
    });
    expect(problems).toEqual([]);
    for (const event of seed.audits) {
      expect(arabic.test(event.summary.ar)).toBe(true);
      expect(arabic.test(event.summary.en)).toBe(false);
    }
    // Reasons the staff gave (void, rejections, cancellation) are on file in both languages.
    const reasons: string[] = [];
    walk(data, (key, value, path) => {
      if (['voidReason', 'rejectionReason', 'cancelledReason'].includes(key) && typeof value === 'string') reasons.push(path);
    });
    expect(reasons.length).toBeGreaterThanOrEqual(6);
    const twinned = [
      ...data.invoices.filter((i) => i.voidReason).map((i) => [i.voidReason_ar, i.voidReason_en]),
      ...data.quotations.filter((q) => q.rejectionReason).map((q) => [q.rejectionReason_ar, q.rejectionReason_en]),
      ...data.salesOrders.filter((o) => o.cancelledReason).map((o) => [o.cancelledReason_ar, o.cancelledReason_en]),
      ...data.purchaseOrders.filter((o) => o.rejectionReason).map((o) => [o.rejectionReason_ar, o.rejectionReason_en]),
      ...data.requisitions.filter((r) => r.rejectionReason).map((r) => [r.rejectionReason_ar, r.rejectionReason_en]),
      ...data.variations.filter((v) => v.rejectionReason).map((v) => [v.rejectionReason_ar, v.rejectionReason_en]),
    ];
    expect(twinned.length).toBe(reasons.length);
    for (const [ar, en] of twinned) {
      expect(arabic.test(ar ?? '')).toBe(true);
      expect(en && !arabic.test(en)).toBe(true);
    }
  });

  it('dates everything relative to today, with nothing recorded in the future', () => {
    const now = new Date().toISOString();
    const future: string[] = [];
    // A project still in planning starts on a later day.
    const plannedDates = new Set(['validUntil', 'dueDate', 'expectedDate', 'neededBy', 'handoverDate', 'plannedTo', 'from', 'startDate']);
    walk(data, (key, value, path) => {
      if (typeof value !== 'string') return;
      if (/^\d{4}-\d{2}-\d{2}T/.test(value) && value > now) future.push(path);
      if (/^\d{4}-\d{2}-\d{2}$/.test(value) && value > today && !plannedDates.has(key)) future.push(path);
    });
    expect(future).toEqual([]);
    const dated = [...data.invoices.map((i) => i.date), ...data.stockMovements.map((m) => m.date)];
    expect(dated.some((d) => d === today)).toBe(true);
    expect(daysBetween(dated.reduce((a, b) => (a < b ? a : b)), today)).toBeLessThanOrEqual(125);
  });

  it('stays well under the 1.5 MB persistence budget', () => {
    expect(JSON.stringify(data).length).toBeLessThan(1_000_000);
  });

  it('builds cleanly whatever the day — month ends, year ends, leap days, every weekday', () => {
    vi.useFakeTimers();
    const moments = [
      '2026-01-01T00:00:30Z', '2026-01-02T20:30:00Z', '2026-01-31T12:00:00Z', '2026-02-28T19:59:00Z', '2026-03-01T03:00:00Z',
      '2026-05-06T08:00:00Z', '2026-07-31T23:59:00Z', '2026-12-31T19:59:59Z', '2026-12-31T20:00:00Z', '2027-06-15T06:00:00Z',
      '2028-02-29T10:00:00Z', '2028-03-01T10:00:00Z', '2029-10-11T15:00:00Z', '2029-10-12T15:00:00Z', '2029-10-13T15:00:00Z',
      '2029-10-14T15:00:00Z', '2029-10-15T15:00:00Z', '2029-10-16T15:00:00Z', '2029-10-17T15:00:00Z',
    ];
    for (const moment of moments) {
      vi.setSystemTime(new Date(moment));
      const built = buildSeed();
      expect(built.errors, moment).toEqual([]);
      const low = built.data.skus.filter((s) => s.stockQty < s.minStock).length;
      expect(low, moment).toBeGreaterThanOrEqual(5);
      expect(low, moment).toBeLessThanOrEqual(7);
      expect(built.data.skus.every((s) => s.stockQty >= 0), moment).toBe(true);
      const monthStart = startOfMonth(todayISO());
      expect(built.ledger.every((p) => p.date! >= monthStart && p.date! <= todayISO()), moment).toBe(true);
      const numbers = built.data.invoices.map((i) => i.number);
      expect(new Set(numbers).size, moment).toBe(numbers.length);
      expect(built.data.projects.map((p) => p.status), moment).toEqual(['completed', 'active', 'active', 'planning']);
      expect(built.data.ipcs.filter((i) => isCertified(i)).length, moment).toBe(9);
      expect(built.data.ipcs.filter((i) => i.status === 'submitted').length, moment).toBe(1);
      // Today's voided counter sale: its postings are in this month's ledger, to be reversed by reference.
      expect(built.reversals.map((r) => r.by), moment).toEqual(['CN-2001']);
    }
  });
});

describe('seed — the demo scenario', () => {
  it('stocks about 48 SKUs across the nine categories with five to seven below minimum', () => {
    expect(data.skus).toHaveLength(48);
    for (const category of SKU_CATEGORIES) expect(data.skus.filter((s) => s.category === category).length).toBeGreaterThanOrEqual(4);
    const low = lowStockSkus(data);
    expect(low.length).toBeGreaterThanOrEqual(5);
    expect(low.length).toBeLessThanOrEqual(7);
    // Multi-unit: rebar by the ton, cement by ton and pallet, sand by the tipper trip.
    const unit = (code: string, u: string) => data.skus.find((s) => s.code === code)!.units.find((x) => x.unit === u)?.factor;
    expect(unit('STL-RB-12', 'ton')).toBe(93.75);
    expect([unit('CEM-OPC-50', 'ton'), unit('CEM-OPC-50', 'pallet')]).toEqual([20, 40]);
    expect(unit('AGG-SND-W', 'trip')).toBe(20);
    // Every SKU can be compared across at least two suppliers.
    for (const sku of data.skus) expect(supplierPriceComparison(data, sku.id)!.offers.length).toBeGreaterThanOrEqual(2);
    expect(data.suppliers.length).toBeGreaterThanOrEqual(7);
    expect(data.stockMovements.filter((m) => m.type === 'opening')).toHaveLength(48);
    for (const type of ['grn', 'sale', 'requisition', 'adjustment', 'return'] as const) {
      expect(data.stockMovements.some((m) => m.type === type && daysBetween(m.date, today) <= 30)).toBe(true);
    }
  });

  it('has customers on cash and credit, one of them a single order away from its limit', () => {
    expect(data.customers.length).toBeGreaterThanOrEqual(10);
    const credit = data.customers.filter((c) => c.type === 'credit');
    expect(credit.length).toBeGreaterThanOrEqual(6);
    const qalhat = credit.find((c) => c.name_en.startsWith('Qalhat'))!;
    const status = customerCreditStatus(data, qalhat.id, omr(2000));
    expect(status.overLimit).toBe(false);
    expect(status.usagePct).toBeGreaterThan(85);
    expect(status.wouldExceed).toBe(true);
    // The quotation waiting on that account cannot be accepted without the manager.
    const pending = data.quotations.find((q) => q.customerId === qalhat.id && quotationStatus(q, today) === 'sent')!;
    expect(customerCreditStatus(data, qalhat.id, pending.totals.total).wouldExceed).toBe(true);
    // One order was approved over the limit by the manager.
    const overridden = data.salesOrders.filter((o) => o.creditOverride);
    expect(overridden).toHaveLength(1);
    expect(overridden[0]!.creditOverride).toMatchObject({ approvedBy: 'CN-2001' });
  });

  it('covers the sales chain in every state', () => {
    const quotationStates = new Set(data.quotations.map((q) => quotationStatus(q, today)));
    expect([...quotationStates].sort()).toEqual(['accepted', 'draft', 'expired', 'rejected', 'sent']);
    expect(data.quotations.length).toBeGreaterThanOrEqual(10);
    const orderStates = new Set(data.salesOrders.map((o) => o.status));
    expect([...orderStates].sort()).toEqual(['cancelled', 'closed', 'delivered', 'open', 'partially_delivered']);
    const recent = data.salesOrders.filter((o) => daysBetween(o.date, today) <= 30);
    expect(recent.length).toBeGreaterThanOrEqual(12);
    const lpos = pendingCustomerLpos(data);
    expect(lpos.filter((r) => r.stage === 'awaiting_delivery' && r.order.lpoNumber).length).toBeGreaterThanOrEqual(3);
    expect(lpos.some((r) => r.stage === 'awaiting_invoice')).toBe(true);

    const orderInvoices = data.invoices.filter((i) => i.kind === 'order');
    expect(orderInvoices.length).toBeGreaterThanOrEqual(22);
    expect(orderInvoices.some((i) => i.paymentType === 'cash')).toBe(true);
    expect(orderInvoices.some((i) => i.paymentType === 'credit')).toBe(true);
    expect([...new Set(data.invoices.map((i) => i.status))].sort()).toEqual(['paid', 'partially_paid', 'unpaid', 'void']);
    for (let day = 0; day <= 14; day++) {
      const counter = data.invoices.filter((i) => i.kind === 'counter' && i.status !== 'void' && i.date === addDays(today, -day));
      expect(counter.length, `counter sales ${day} day(s) ago`).toBeGreaterThanOrEqual(1);
    }
    const aging = receivablesAging(data, today).totals;
    for (const bucket of ['current', 'd1_30', 'd31_60', 'd61_90', 'd90plus'] as const) expect(aging[bucket], bucket).toBeGreaterThan(0);
  });

  it('covers procurement in every state with payables spread across the aging buckets', () => {
    const count = (status: string) => data.purchaseOrders.filter((o) => o.status === status).length;
    expect(count('pending_approval')).toBe(2);
    expect(count('approved')).toBe(2);
    expect(count('partially_received')).toBe(1);
    expect(count('draft')).toBeGreaterThanOrEqual(1);
    expect(count('cancelled')).toBeGreaterThanOrEqual(1);
    expect(count('received')).toBeGreaterThanOrEqual(8);
    expect(data.purchaseOrders.some((o) => o.rejectionReason)).toBe(true);
    expect(data.grns.length).toBe(data.supplierBills.length);
    const aging = payablesAging(data, today).totals;
    expect(aging.current).toBeGreaterThan(0);
    expect([aging.d1_30, aging.d31_60, aging.d61_90, aging.d90plus].filter((v) => v > 0).length).toBeGreaterThanOrEqual(3);
    expect([...new Set(data.supplierBills.map((b) => b.status))].sort()).toEqual(['paid', 'partially_paid', 'unpaid']);
  });

  it('runs an active villa at about 55 % with three certificates (and a fourth submitted), variations and a capped retention', () => {
    const villa = project('villa');
    expect(villa).toMatchObject({ status: 'active', contractValue: omr(86500), advancePct: 10, advanceRecoveryPct: 10, retentionPct: 10, retentionCapPct: 5, dlpMonths: 12, advanceReceived: omr(8650) });
    expect(villa.name_en).toContain('G+1');
    const boq = data.boqItems.filter((b) => b.projectId === villa.id);
    expect(boq.length).toBeGreaterThanOrEqual(20);
    expect(new Set(boq.map((b) => b.section_en)).size).toBe(6);
    const progress = weightedProgress(data, villa.id);
    expect(progress).toBeGreaterThan(52);
    expect(progress).toBeLessThan(58);

    const all = data.ipcs.filter((i) => i.projectId === villa.id).sort((a, b) => a.seq - b.seq);
    expect(all.map((i) => i.status)).toEqual(['paid', 'paid', 'certified', 'submitted']);
    expect(all.map((i) => i.number)).toEqual([1, 2, 3, 4].map((n) => `IPC-${villa.code.replace('PRJ-', '')}-0${n}`));
    // 10 % advance recovery on every certificate; retention stops at 5 % of the contract (4,325.000).
    for (const ipc of all) expect(ipc.advanceRecovery).toBe(Math.round(ipc.thisGross * 0.1));
    expect(all.map((i) => i.retentionCapped)).toEqual([false, false, true, true]);
    expect(all[3]!.retention).toBe(0);
    const ipcs = all.filter(isCertified);
    expect(ipcs.reduce((s, i) => s + i.retention, 0)).toBe(omr(4325));
    expect(retentionLedger(data, villa.id, today)).toMatchObject({ held: omr(4325), released: 0, capReached: true });

    const states = new Set(data.variations.filter((v) => v.projectId === villa.id).map((v) => v.status));
    expect([...states].sort()).toEqual(['approved', 'proposed', 'rejected']);
    expect(revisedContractValue(data, villa)).toBe(omr(86500 + 2850 - 420));
    const summary = projectSummary(data, villa.id, today)!;
    expect(summary.uncertifiedWork).toBeGreaterThan(0); // work done since IPC 3 — IPC 4 awaits certification
    expect(summary.advanceOutstanding).toBe(omr(8650) - ipcs.reduce((s, i) => s + i.advanceRecovery, 0));
    expect(summary.outstanding).toBe(ipcs[2]!.totalReceivable);
    expect(summary.daysToHandover).toBe(95);
  });

  it('drives budget alerts from at least two villa items over budget', () => {
    const villa = project('villa');
    const rows = boqBudgetVsActual(data, villa.id).rows;
    const over = rows.filter((r) => r.alert === 'over_budget').map((r) => r.item.code);
    expect(over).toEqual(expect.arrayContaining(['B.2', 'C.1']));
    expect(rows.some((r) => r.alert === 'ahead_of_progress')).toBe(true);
    const alerts = budgetAlerts(data);
    expect(alerts.filter((a) => a.project.id === villa.id && a.kind === 'over_budget').length).toBeGreaterThanOrEqual(2);
    expect(alerts.some((a) => a.project.id === project('commercial').id)).toBe(true);
    // Untouched items carry no cost and no alert.
    expect(rows.filter((r) => r.progressPct === 0).every((r) => r.alert === null)).toBe(true);
  });

  it('shows the warehouse-to-site link: requisitions in every status, logs, equipment and subcontracts', () => {
    const villa = project('villa');
    const mrs = data.requisitions.filter((r) => r.projectId === villa.id);
    const count = (status: string) => mrs.filter((r) => r.status === status).length;
    expect(count('submitted')).toBe(2);
    expect(count('approved')).toBe(1);
    expect(count('issued')).toBeGreaterThanOrEqual(4);
    expect(count('partially_issued')).toBe(1);
    expect(count('rejected')).toBe(1);
    expect(count('cancelled')).toBe(1);
    for (const mr of data.requisitions.filter((r) => r.issues.length)) {
      expect(mr.issuedCost).toBe(mr.issues.reduce((s, i) => s + i.total, 0));
      expect(mr.decidedBy).toBe('CN-2001');
    }

    const logs = data.siteLogs.filter((l) => l.projectId === villa.id);
    expect(logs.length).toBeGreaterThanOrEqual(17);
    expect(new Set(logs.map((l) => l.date)).size).toBe(logs.length);
    expect(logs.every((l) => daysBetween(l.date, today) <= 21 && l.manpower.length >= 3)).toBe(true);
    expect(data.siteLogs.some((l) => l.projectId === project('commercial').id)).toBe(true);

    expect(data.equipment.length).toBeGreaterThanOrEqual(10);
    expect([...new Set(data.equipment.map((e) => e.status))].sort()).toEqual(['allocated', 'available', 'maintenance']);
    const onSite = equipmentAllocationRows(data, { projectId: villa.id, status: 'active' }, today);
    expect(onSite.length).toBeGreaterThanOrEqual(2);
    expect(onSite.every((a) => a.costToDate > 0)).toBe(true);
    expect([...new Set(data.equipmentAllocations.map((a) => a.status))].sort()).toEqual(['active', 'released', 'requested']);

    const swos = data.subcontractOrders.filter((o) => o.projectId === villa.id);
    expect(swos.length).toBeGreaterThanOrEqual(3);
    expect(swos.filter((o) => data.subcontractPayments.some((c) => c.orderId === o.id)).length).toBeGreaterThanOrEqual(3);
    expect([...new Set(data.subcontractOrders.map((o) => o.status))].sort()).toEqual(['closed', 'completed', 'in_progress', 'issued']);
    for (const cert of data.subcontractPayments) {
      const order = data.subcontractOrders.find((o) => o.id === cert.orderId)!;
      expect(cert.retention).toBe(Math.round((cert.gross * order.retentionPct) / 100));
      if (cert.kind === 'retention_release') {
        // The retention held on a closed order, owed (and here paid) to the subcontractor.
        expect(order.status).toBe('closed');
        expect(cert).toMatchObject({ gross: 0, vat: 0, net: order.retentionReleased, payable: order.retentionReleased, status: 'paid' });
        expect(cert.payments[0]!.reference).toBeTruthy();
      } else {
        expect(cert.payable).toBe(cert.gross - cert.retention + cert.vat);
      }
    }
    expect(data.subcontractPayments.filter((c) => c.kind === 'retention_release')).toHaveLength(1);
  });

  it('has a commercial building at about 30 % with three certificates, a completed job past its DLP and a project in planning', () => {
    const commercial = project('commercial');
    expect(commercial).toMatchObject({ status: 'active', contractValue: omr(412000) });
    expect(commercial.name_en).toContain('G+3');
    const progress = weightedProgress(data, commercial.id);
    expect(progress).toBeGreaterThan(26);
    expect(progress).toBeLessThan(34);
    const certificates = data.ipcs.filter((i) => i.projectId === commercial.id).sort((a, b) => a.seq - b.seq);
    expect(certificates.map((i) => i.status)).toEqual(['paid', 'paid', 'partially_paid']);
    // About a certificate a month: only the latest falls in the current month.
    expect(daysBetween(certificates[2]!.certifiedDate!, today)).toBe(8);
    expect(daysBetween(certificates[1]!.certifiedDate!, today)).toBeGreaterThan(31);

    const boundary = project('boundary');
    expect(boundary.status).toBe('completed');
    expect(boundary.practicalCompletionDate! < today).toBe(true);
    // Its short defects period has ended: the second half of the retention is due for release.
    expect(dlpEndDate(boundary)! < today).toBe(true);
    expect(weightedProgress(data, boundary.id)).toBe(100);
    const ledger = retentionLedger(data, boundary.id, today)!;
    expect(ledger).toMatchObject({ held: omr(3840), released: omr(1920), balance: omr(1920) });
    expect(ledger.schedule.map((s) => s.status)).toEqual(['released', 'due']);
    expect(ledger.nextRelease).toMatchObject({ kind: 'dlp_end', amount: omr(1920), dueDate: dlpEndDate(boundary) });

    const planning = data.projects.find((p) => p.status === 'planning')!;
    expect(planning).toMatchObject({ type: 'fit_out', advanceReceived: 0 });
    expect(planning.startDate > today).toBe(true);
    expect(data.projectCosts.some((c) => c.projectId === planning.id)).toBe(false);
    expect(data.boqItems.filter((b) => b.projectId === planning.id).reduce((s, b) => s + b.amount, 0)).toBe(planning.contractValue);
    expect(data.ipcs.filter((i) => i.projectId === boundary.id).every((i) => i.status === 'paid')).toBe(true);
  });
});

describe('seed — ledger and audit extracts', () => {
  const monthStart = startOfMonth(today);
  const inMonth = (date: string) => date >= monthStart;
  const posted = (category: string) => seed.ledger.filter((p) => p.category === category).reduce((s, p) => s + p.amount, 0);
  const vat = (category: string) => seed.ledger.filter((p) => p.category === category).reduce((s, p) => s + (p.vat ?? 0), 0);

  it('posts exactly what the documents of the current month imply', () => {
    // A voided invoice of this month posts here too: the store reverses it by reference after seeding.
    const reversed = new Set(seed.reversals.map((r) => r.ref));
    const invoices = data.invoices.filter((i) => (i.status !== 'void' || reversed.has(i.number)) && inMonth(i.date));
    expect(posted(LEDGER.MATERIAL_SALES)).toBe(invoices.reduce((s, i) => s + i.totals.taxable + i.totals.exempt, 0));
    expect(vat(LEDGER.MATERIAL_SALES)).toBe(invoices.reduce((s, i) => s + i.totals.vat, 0));
    expect(posted(LEDGER.MATERIAL_COGS)).toBe(invoices.reduce((s, i) => s + i.cogs, 0));

    const ipcs = data.ipcs.filter((i) => isCertified(i) && inMonth(i.certifiedDate!));
    expect(posted(LEDGER.CONTRACT_REVENUE)).toBe(ipcs.reduce((s, i) => s + i.thisGross, 0));
    expect(vat(LEDGER.CONTRACT_REVENUE)).toBe(ipcs.reduce((s, i) => s + i.vat, 0));

    const costs = data.projectCosts.filter((c) => inMonth(c.date));
    const cost = (type: string) => costs.filter((c) => c.type === type).reduce((s, c) => s + c.amount, 0);
    expect(posted(LEDGER.SITE_MATERIALS)).toBe(cost('material'));
    expect(posted(LEDGER.SITE_LABOR)).toBe(cost('labor'));
    expect(posted(LEDGER.EQUIPMENT)).toBe(cost('equipment'));
    expect(posted(LEDGER.SUBCONTRACT)).toBe(cost('subcontract'));
    expect(posted(LEDGER.SITE_EXPENSES)).toBe(cost('other'));
    expect(vat(LEDGER.SITE_MATERIALS)).toBe(
      costs.filter((c) => c.source === 'expense' && c.type === 'material').reduce((s, c) => s + Math.round(c.amount * 0.05), 0),
    );
    expect(vat(LEDGER.SITE_LABOR)).toBe(0);

    expect(posted(LEDGER.PURCHASE_VAT)).toBe(0);
    expect(vat(LEDGER.PURCHASE_VAT)).toBe(data.grns.filter((g) => inMonth(g.date)).reduce((s, g) => s + g.vat, 0));
    const adjustments = data.stockMovements.filter((m) => m.type === 'adjustment' && inMonth(m.date));
    expect(posted(LEDGER.STOCK_ADJUSTMENT)).toBe(adjustments.reduce((s, m) => s - m.value, 0));
  });

  it('keeps the month-to-date margin in the range of an ordinary month (the 13th, as the group audit saw it)', () => {
    vi.useFakeTimers();
    for (const moment of ['2026-12-11T05:00:00Z', '2026-12-13T08:00:00Z', '2026-12-14T15:00:00Z']) {
      vi.setSystemTime(new Date(moment));
      const built = buildSeed();
      const reversed = new Set(built.reversals.map((r) => r.ref));
      let revenue = 0;
      let costs = 0;
      for (const posting of built.ledger) {
        if (posting.ref && reversed.has(posting.ref)) continue; // netted to zero once the store reverses it
        if (getLedgerCategory('construction', posting.category).kind === 'revenue') revenue += posting.amount;
        else costs += posting.amount;
      }
      const margin = ((revenue - costs) * 100) / revenue;
      // The baseline months run at 8–14 %; certified work this month is matched by the site cost behind it.
      expect(margin, moment).toBeGreaterThanOrEqual(8);
      expect(margin, moment).toBeLessThanOrEqual(20);
    }
  });

  it('voids one counter sale of today the way a live void does: originals posted, then reversed by reference', () => {
    expect(seed.reversals).toHaveLength(1);
    const voided = data.invoices.find((i) => i.number === seed.reversals[0]!.ref)!;
    expect(voided).toMatchObject({ kind: 'counter', status: 'void', date: today, voidedBy: 'CN-2001' });
    expect(voided.voidReason_ar).toMatch(/[؀-ۿ]/);
    expect(voided.voidReason_en).not.toMatch(/[؀-ۿ]/);
    const own = seed.ledger.filter((p) => p.ref === voided.number);
    expect(own.map((p) => p.category).sort()).toEqual([LEDGER.MATERIAL_COGS, LEDGER.MATERIAL_SALES]);
    expect(own.find((p) => p.category === LEDGER.MATERIAL_SALES)!.amount).toBe(voided.totals.taxable + voided.totals.exempt);
    expect(seed.reversals[0]).toMatchObject({ by: 'CN-2001', memo: { en: expect.stringContaining(voided.number) } });
  });

  it('accrues overheads to date and never posts a zero or a foreign category', () => {
    const categories = new Set<string>(Object.values(LEDGER));
    for (const posting of seed.ledger) {
      expect(posting.sector).toBe('construction');
      expect(categories.has(posting.category)).toBe(true);
      expect(posting.amount !== 0 || (posting.vat ?? 0) !== 0).toBe(true);
      expect(posting.date! >= monthStart && posting.date! <= today).toBe(true);
    }
    const share = Number(today.slice(8, 10)) / new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
    expect(posted(LEDGER.SALARIES)).toBe(Math.round(omr(9500) * share));
    expect(posted(LEDGER.RENT_UTILITIES)).toBe(Math.round(omr(2800) * share));
    expect(posted(LEDGER.ADMIN)).toBe(Math.round(omr(1900) * share));
    // Each document posts once.
    const revenueRefs = seed.ledger.filter((p) => p.category === LEDGER.MATERIAL_SALES).map((p) => p.ref);
    expect(new Set(revenueRefs).size).toBe(revenueRefs.length);
  });

  it('extracts a varied, chronological slice of audit history', () => {
    expect(seed.audits.length).toBeGreaterThanOrEqual(12);
    expect(seed.audits.length).toBeLessThanOrEqual(40);
    const times = seed.audits.map((e) => e.at!);
    expect([...times].sort()).toEqual(times);
    expect(new Set(seed.audits.map((e) => e.action)).size).toBeGreaterThanOrEqual(5);
    expect(seed.audits.every((e) => e.workspace === 'construction' && e.actor && e.actor.id.startsWith('CN-'))).toBe(true);
    expect(seed.audits.some((e) => e.meta?.creditOverride === true)).toBe(true);
  });
});
