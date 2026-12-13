import { describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@/core/audit';
import { addDays, todayISO } from '@/core/date';
import { reverseLedgerByRef, seedLedgerOnce } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import type { Result } from '@/core/types';
import * as store from '../store';
import {
  LEDGER,
  buildSeed,
  isCertified,
  percentOfContract,
  subcontractTotals,
  unitsOf,
  type ConstructionData,
} from '../index';
import { as, ledger, resetAll, type Who } from './helpers';

const NOT_MONEY = new Set([
  'qty', 'baseQty', 'factor', 'stockQty', 'minStock', 'reorderQty', 'balanceAfter', 'deliveredQty', 'invoicedQty', 'receivedQty',
  'issuedQty', 'minOrderQty', 'leadTimeDays', 'paymentTermsDays', 'quantity', 'progressPct', 'completionPct', 'previousPct',
  'cumulativePct', 'discountPct', 'maxDiscountPct', 'ratePct', 'vatRatePct', 'advancePct', 'advanceRecoveryPct', 'retentionPct', 'retentionCapPct',
  'dlpMonths', 'count', 'hours', 'seq', 'sort', 'stockBefore', 'stockAfter',
]);
// Mostly users who are allowed to act (so the rules themselves get hammered), with every other role mixed in.
const USERS: Who[] = [
  'owner', 'owner', 'owner', 'owner', 'owner', 'owner', 'mgr', 'mgr', 'mgr', 'mgr', 'mgr', 'mgr',
  'sales', 'proc', 'store', 'site', 'qs', 'dispatcher', 'nobody',
];
const DISPATCH = { vehiclePlate: '7214 AS', driverName: 'Driver', receiverName: 'Receiver' };

/** Thousands of random, often illegal, requests from random users against the seeded company. */
function hammer(seed: number, steps: number): { ok: number; refused: Record<string, number> } {
  const r = seededTools(seed);
  const refused: Record<string, number> = {};
  let ok = 0;
  const today = todayISO();
  const d = (): ConstructionData => store.getConstruction();
  const any = <T>(list: readonly T[]): T | undefined => (list.length ? r.pick(list) : undefined);
  const qty = () => r.pick([0, 0.5, 1, 2, 3, 7.25, 12, 40, 250, 5000]);
  const money = () => r.pick([0, 1, 999, 12_500, 150_000, 2_000_000, 90_000_000, 1.5]);
  const lines = () =>
    Array.from({ length: r.int(0, 3) }, () => {
      const sku = any(d().skus)!;
      return { skuId: sku.id, unit: r.chance(0.9) ? r.pick(unitsOf(sku)).unit : ('trip' as const), qty: qty(), ...(r.chance(0.2) ? { discountPct: r.pick([5, 10, 120]) } : {}) };
    });
  const payment = () => ({ amount: money(), method: r.pick(['cash', 'bank_transfer', 'cheque'] as const), ...(r.chance(0.1) ? { date: addDays(today, r.int(-3, 2)) } : {}) });

  const moves: (() => Result<unknown, string> | undefined)[] = [
    () => store.counterSale({ ...(r.chance(0.3) ? { customerId: any(d().customers)!.id } : {}), lines: lines(), payment: { method: r.pick(['cash', 'card'] as const) } }),
    () => store.createSalesOrder({ customerId: any(d().customers)!.id, lines: lines(), ...(r.chance(0.7) ? { lpoNumber: 'LPO-F' } : {}) }, r.chance(0.3) ? { managerOverride: true } : undefined),
    () => {
      const order = any(d().salesOrders)!;
      return store.createDeliveryChallan(order.id, order.lines.filter(() => r.chance(0.7)).map((l) => ({ lineId: l.id, qty: r.chance(0.6) ? Math.max(0, l.qty - l.deliveredQty) : qty() })), DISPATCH);
    },
    () => store.createInvoiceFromOrder(any(d().salesOrders)!.id, { paymentType: r.pick(['cash', 'credit'] as const) }),
    () => store.recordCustomerPayment(any(d().invoices)!.id, payment()),
    () => store.voidInvoice(any(d().invoices)!.id, r.chance(0.8) ? 'fuzz' : ''),
    () => store.cancelSalesOrder(any(d().salesOrders)!.id, 'fuzz'),
    () => store.closeSalesOrder(any(d().salesOrders)!.id),
    () => {
      const q = store.createQuotation({ customerId: any(d().customers)!.id, validUntil: addDays(today, r.int(-1, 9)), lines: lines() });
      return q.ok && r.chance(0.6) ? store.acceptQuotation(q.value.id, { lpoNumber: r.chance(0.8) ? 'LPO-Q' : '' }) : q;
    },
    () => store.acceptQuotation(any(d().quotations)!.id, { lpoNumber: 'LPO-Q2' }),
    () => store.adjustStock(any(d().skus)!.id, r.pick([-5000, -12, -0.5, 3, 40]), r.pick(['damaged', 'found', 'count_correction'] as const)),
    () => {
      const po = store.createPurchaseOrder({ supplierId: any(d().suppliers)!.id, expectedDate: addDays(today, r.int(-1, 5)), lines: lines().map((l) => ({ skuId: l.skuId, unit: l.unit, qty: l.qty })) });
      return po.ok ? store.submitPurchaseOrder(po.value.id) : po;
    },
    () => store.approvePurchaseOrder(any(d().purchaseOrders)!.id),
    () => store.rejectPurchaseOrder(any(d().purchaseOrders)!.id, 'fuzz'),
    () => store.cancelPurchaseOrder(any(d().purchaseOrders)!.id, 'fuzz'),
    () => {
      const po = any(d().purchaseOrders)!;
      return store.receiveGoods(po.id, po.lines.filter(() => r.chance(0.8)).map((l) => ({ lineId: l.id, qty: r.chance(0.6) ? Math.max(0, l.qty - l.receivedQty) : qty() })), { supplierInvoiceNo: 'FZ-1' });
    },
    () => store.recordSupplierPayment(any(d().supplierBills)!.id, payment()),
    () => store.setSupplierPrice({ supplierId: any(d().suppliers)!.id, skuId: any(d().skus)!.id, unitCost: money() }),
    () => {
      const project = any(d().projects)!;
      const item = any(d().boqItems.filter((b) => b.projectId === project.id));
      return store.createRequisition({ projectId: project.id, ...(item && r.chance(0.7) ? { boqItemId: item.id } : {}), neededBy: addDays(today, r.int(-1, 4)), lines: lines().map((l) => ({ skuId: l.skuId, qty: l.qty, unit: l.unit })) });
    },
    () => store.approveRequisition(any(d().requisitions)!.id),
    () => store.rejectRequisition(any(d().requisitions)!.id, 'fuzz'),
    () => store.cancelRequisition(any(d().requisitions)!.id),
    () => {
      const mr = any(d().requisitions)!;
      return store.issueRequisition(mr.id, r.chance(0.5) ? undefined : mr.lines.filter(() => r.chance(0.7)).map((l) => ({ lineId: l.id, qty: qty() })));
    },
    () => {
      const project = any(d().projects)!;
      const item = any(d().boqItems.filter((b) => b.projectId === project.id));
      return store.addSiteLog({
        projectId: project.id, date: addDays(today, r.int(-40, 1)), weather: 'clear', progress_en: 'Work continued', progress_ar: 'استمرار الأعمال',
        manpower: [{ trade: 'mason', count: r.int(0, 6), hours: r.pick([4, 8, 10.5]), dailyRate: r.pick([9500, 9333, 1.5]), ...(item ? { boqItemId: item.id } : {}) }],
        ...(item ? { progressUpdates: [{ boqItemId: item.id, progressPct: r.pick([10, 33.3, 80, 100, 140]) }] } : {}),
      });
    },
    () => {
      const log = any(d().siteLogs)!;
      return store.updateSiteLog(log.id, { manpower: log.manpower.map((m) => ({ ...m, count: r.int(1, 9) })) });
    },
    () => store.setBoqProgress(any(d().boqItems)!.id, r.pick([0, 12.5, 50, 77.7, 100, -3])),
    () => store.recordProjectExpense(any(d().projects)!.id, { type: r.pick(['material', 'other', 'labor'] as const), amount: money(), vat: r.pick([0, 500]), reference: 'FZ-EXP', description_en: 'Expense', description_ar: 'مصروف' }),
    () => store.allocateEquipment({ equipmentId: any(d().equipment)!.id, projectId: any(d().projects)!.id, from: addDays(today, r.int(-10, 2)) }),
    () => store.requestEquipment({ equipmentId: any(d().equipment)!.id, projectId: any(d().projects)!.id }),
    () => store.approveEquipmentRequest(any(d().equipmentAllocations)!.id),
    () => store.releaseEquipment(any(d().equipmentAllocations)!.id, r.chance(0.3) ? { date: addDays(today, r.int(-20, 1)) } : {}),
    () => store.updateSubcontractProgress(any(d().subcontractOrders)!.id, r.pick([0, 40, 100])),
    () => store.certifySubcontractPayment(any(d().subcontractOrders)!.id, { grossAmount: money(), reference: 'FZ-APP' }),
    () => store.recordSubcontractPayment(any(d().subcontractPayments)!.id, payment()),
    () => store.closeSubcontractOrder(any(d().subcontractOrders)!.id),
    () => store.proposeVariation({ projectId: any(d().projects)!.id, amount: r.pick([1_250_500, -300_000, 0]), description_en: 'Change', description_ar: 'تغيير' }),
    () => store.approveVariation(any(d().variations)!.id),
    () => store.setVariationProgress(any(d().variations)!.id, r.pick([25, 100])),
    () => store.recordAdvanceReceived(any(d().projects)!.id, payment()),
    () => store.draftIpc(any(d().projects)!.id),
    () => store.recalculateIpc(any(d().ipcs)!.id),
    () => store.submitIpc(any(d().ipcs)!.id),
    () => store.certifyIpc(any(d().ipcs)!.id),
    () => store.discardIpcDraft(any(d().ipcs)!.id),
    () => store.recordIpcPayment(any(d().ipcs)!.id, payment()),
    () => store.setProjectStatus(any(d().projects)!.id, r.pick(['active', 'on_hold', 'completed', 'closed'] as const)),
    () => store.releaseRetention(any(d().projects)!.id, r.pick(['practical_completion', 'dlp_end'] as const)),
  ];

  for (let step = 0; step < steps; step++) {
    as(r.pick(USERS));
    const result = r.pick(moves)();
    if (!result) continue;
    if (result.ok) ok += 1;
    else refused[result.error.split(':')[0]!] = (refused[result.error.split(':')[0]!] ?? 0) + 1;
  }
  return { ok, refused };
}

function assertInvariants(): void {
  const data = store.getConstruction();

  // Money stays integer baisa everywhere, including the ledger.
  const offenders: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path}[${i}]`));
    else if (value && typeof value === 'object') {
      for (const [key, v] of Object.entries(value)) {
        if (typeof v === 'number' && !NOT_MONEY.has(key) && !Number.isInteger(v)) offenders.push(`${path}.${key} = ${v}`);
        walk(v, `${path}.${key}`);
      }
    }
  };
  walk(data, '');
  walk(ledger(), 'ledger');
  expect(offenders).toEqual([]);

  // Stock: ledger reconciles, nothing negative.
  const running = new Map<string, number>();
  for (const m of data.stockMovements) {
    const balance = Math.round(((running.get(m.skuId) ?? 0) + m.qty) * 10000) / 10000;
    expect(m.balanceAfter).toBe(balance);
    expect(balance).toBeGreaterThanOrEqual(0);
    running.set(m.skuId, balance);
  }
  for (const sku of data.skus) {
    expect(running.get(sku.id) ?? 0).toBe(sku.stockQty);
    expect(sku.avgCost).toBeGreaterThanOrEqual(0);
  }

  // Nothing over-delivered, over-invoiced, over-received, over-issued, over-certified or over-paid.
  for (const order of data.salesOrders) {
    for (const line of order.lines) {
      expect(line.deliveredQty).toBeLessThanOrEqual(line.qty + 1e-6);
      expect(line.invoicedQty).toBeLessThanOrEqual(line.deliveredQty + 1e-6);
    }
  }
  for (const challan of data.challans) {
    const invoices = data.invoices.filter((i) => i.status !== 'void' && i.challanIds.includes(challan.id));
    expect(invoices.length).toBeLessThanOrEqual(1); // never invoiced twice
    expect(challan.invoiceId).toBe(invoices[0]?.id);
  }
  for (const invoice of data.invoices) {
    const paid = invoice.payments.reduce((s, p) => s + p.amount, 0);
    expect(invoice.paidAmount).toBeLessThanOrEqual(invoice.totals.total);
    if (invoice.status !== 'void') expect(invoice.paidAmount).toBe(paid);
    expect(invoice.status).toBe(invoice.status === 'void' ? 'void' : paid >= invoice.totals.total ? 'paid' : paid > 0 ? 'partially_paid' : 'unpaid');
  }
  for (const po of data.purchaseOrders) for (const line of po.lines) expect(line.receivedQty).toBeLessThanOrEqual(line.qty + 1e-6);
  for (const bill of data.supplierBills) expect(bill.paidAmount).toBeLessThanOrEqual(bill.total);
  for (const mr of data.requisitions) {
    for (const line of mr.lines) expect(line.issuedQty).toBeLessThanOrEqual(line.qty + 1e-6);
    expect(mr.issuedCost).toBe(mr.issues.reduce((s, i) => s + i.total, 0));
  }
  for (const order of data.subcontractOrders) expect(subcontractTotals(data, order).certified).toBeLessThanOrEqual(order.value);
  for (const cert of data.subcontractPayments) expect(cert.paidAmount).toBeLessThanOrEqual(cert.payable);
  for (const project of data.projects) {
    expect(project.advanceReceived).toBeLessThanOrEqual(percentOfContract(project));
    const ipcs = data.ipcs.filter((i) => i.projectId === project.id);
    expect(ipcs.filter((i) => !isCertified(i)).length).toBeLessThanOrEqual(1); // one open certificate at most
    expect(new Set(ipcs.map((i) => i.number)).size).toBe(ipcs.length);
    const certified = ipcs.filter(isCertified);
    expect(certified.reduce((s, i) => s + i.advanceRecovery, 0)).toBeLessThanOrEqual(project.advanceReceived);
    const held = certified.reduce((s, i) => s + i.retention, 0);
    if (project.retentionCapPct !== undefined) expect(held).toBeLessThanOrEqual(Math.round((project.contractValue * project.retentionCapPct) / 100));
    expect(data.retentionReleases.filter((x) => x.projectId === project.id).reduce((s, x) => s + x.amount, 0)).toBeLessThanOrEqual(held);
    const logDays = data.siteLogs.filter((l) => l.projectId === project.id).map((l) => l.date);
    expect(new Set(logDays).size).toBe(logDays.length); // one site log per project per day
  }
  for (const ipc of data.ipcs) {
    expect(ipc.paidAmount).toBeLessThanOrEqual(ipc.totalReceivable);
    expect(ipc.netCertified).toBe(ipc.thisGross - ipc.advanceRecovery - ipc.retention);
    expect(ipc.thisGross).toBeGreaterThan(0);
  }
  for (const item of data.boqItems) expect(item.progressPct >= 0 && item.progressPct <= 100).toBe(true);
  for (const machine of data.equipment) {
    const active = data.equipmentAllocations.filter((a) => a.equipmentId === machine.id && a.status === 'active').length;
    expect(active).toBe(machine.status === 'allocated' ? 1 : 0); // a machine is on one site at a time
  }

  // Unique document numbers.
  for (const list of [data.quotations, data.salesOrders, data.challans, data.invoices, data.purchaseOrders, data.grns, data.supplierBills, data.requisitions, data.subcontractPayments, data.variations]) {
    const numbers = (list as { number: string }[]).map((x) => x.number);
    expect(new Set(numbers).size).toBe(numbers.length);
  }

  // Ledger: each document posted once and voids net to zero.
  const byRef = new Map<string, { sales: number; vat: number; cogs: number }>();
  for (const entry of ledger()) {
    if (!entry.ref) continue;
    const sum = byRef.get(entry.ref) ?? { sales: 0, vat: 0, cogs: 0 };
    if (entry.category === LEDGER.MATERIAL_SALES) {
      sum.sales += entry.amount;
      sum.vat += entry.vat;
    }
    if (entry.category === LEDGER.MATERIAL_COGS) sum.cogs += entry.amount;
    byRef.set(entry.ref, sum);
  }
  for (const invoice of data.invoices) {
    const posted = byRef.get(invoice.number);
    if (!posted) continue; // an earlier month, covered by the baseline
    const full = { sales: invoice.totals.taxable + invoice.totals.exempt, vat: invoice.totals.vat, cogs: invoice.cogs };
    if (invoice.status !== 'void') expect(posted).toEqual(full);
    else {
      // Reversed to zero — or, for an invoice the baseline covers, a negative mirror posted on the day of the void.
      const mirror = { sales: -full.sales || 0, vat: -full.vat || 0, cogs: -full.cogs || 0 };
      expect([{ sales: 0, vat: 0, cogs: 0 }, mirror]).toContainEqual(posted);
    }
  }
  for (const ipc of data.ipcs.filter(isCertified)) {
    const entries = ledger().filter((e) => e.ref === ipc.number);
    if (entries.length) expect(entries.reduce((s, e) => s + e.amount, 0)).toBe(ipc.thisGross);
  }
  expect(verifyAuditChain().valid).toBe(true);
}

describe('fuzz — the rules hold under random pressure', () => {
  it.each([11, 2024, 77123])('seed %i: 1,500 random requests leave the books consistent', (seed) => {
    resetAll();
    // The seeded company with this month's postings — and, deliberately, the document counters wiped:
    // numbers must stay unique all the same.
    const demo = buildSeed();
    store.resetConstructionData(demo.data);
    seedLedgerOnce(`fuzz-${seed}`, demo.ledger);
    // As the store does on first load: today's voided counter sale is reversed by reference.
    for (const reversal of demo.reversals) reverseLedgerByRef(reversal.ref, reversal.memo);
    const outcome = hammer(seed, 1500);
    // The run really exercised both paths.
    expect(outcome.ok).toBeGreaterThan(200);
    expect(Object.keys(outcome.refused).length).toBeGreaterThan(15);
    expect(outcome.refused.forbidden).toBeGreaterThan(100);
    assertInvariants();
  });
});
