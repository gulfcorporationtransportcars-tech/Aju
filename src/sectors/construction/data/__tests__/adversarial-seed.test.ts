/**
 * Adversarial review, part 3 — the demo data as a fresh browser tab loads it: cleared storage, modules
 * re-imported, the real store, ledger, audit trail and document counters. Every figure is recomputed here
 * independently of the code that produced it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConstructionData, Ipc, SalesInvoice } from '../index';

type Boot = Awaited<ReturnType<typeof boot>>;

/** Load the data layer the way a fresh browser tab does (same storage unless cleared first). */
async function boot() {
  vi.resetModules();
  const construction = await import('../index');
  const ledger = await import('@/core/ledger');
  const audit = await import('@/core/audit');
  const numbering = await import('@/core/numbering');
  const auth = await import('@/core/auth');
  const date = await import('@/core/date');
  const settings = await import('@/core/settings');
  return { construction, ledger, audit, numbering, auth, date, settings };
}

const half = (value: number) => Math.sign(value) * Math.round(Math.abs(value) + 1e-9) || 0;
const pctOf = (amount: number, pct: number) => half((amount * pct) / 100);
const sum = <T>(list: readonly T[], pick: (item: T) => number) => list.reduce((s, item) => s + pick(item), 0);
const ARABIC = /[؀-ۿ]/;
const STAFF = ['CN-2001', 'CN-2002', 'CN-2003', 'CN-2004', 'CN-2005', 'CN-2006'];

function walk(value: unknown, visit: (key: string, value: unknown, path: string, parent: Record<string, unknown>) => void, path = ''): void {
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, visit, `${path}[${i}]`));
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      visit(key, v, `${path}.${key}`, value as Record<string, unknown>);
      walk(v, visit, `${path}.${key}`);
    }
  }
}

let app: Boot;
let data: ConstructionData;
let today: string;

beforeEach(async () => {
  localStorage.clear();
  app = await boot();
  data = app.construction.getConstruction();
  today = app.date.todayISO();
});
afterEach(() => vi.useRealTimers());

describe('S1. references', () => {
  it('every id, document link and user reference resolves', () => {
    const collections: Record<string, Set<string>> = {};
    for (const [key, list] of Object.entries(data)) {
      if (Array.isArray(list)) collections[key] = new Set((list as { id: string }[]).map((r) => r.id));
    }
    // ids are unique within their collection
    for (const [key, list] of Object.entries(data)) {
      if (Array.isArray(list)) expect(collections[key]!.size, key).toBe(list.length);
    }
    const FK: Record<string, string> = {
      skuId: 'skus', customerId: 'customers', supplierId: 'suppliers', lastSupplierId: 'suppliers', projectId: 'projects', boqItemId: 'boqItems',
      salesOrderId: 'salesOrders', quotationId: 'quotations', invoiceId: 'invoices', purchaseOrderId: 'purchaseOrders', grnId: 'grns',
      billId: 'supplierBills', equipmentId: 'equipment', subcontractorId: 'subcontractors', orderId: 'subcontractOrders', variationId: 'variations',
    };
    const USERS = new Set([
      'createdBy', 'recordedBy', 'approvedBy', 'rejectedBy', 'receivedBy', 'requestedBy', 'decidedBy', 'issuedBy', 'loggedBy', 'releasedBy',
      'certifiedBy', 'proposedBy', 'voidedBy', 'userId', 'siteEngineerId', 'qsId',
    ]);
    const dangling: string[] = [];
    let checked = 0;
    walk(data, (key, value, path) => {
      if (typeof value === 'string' && FK[key]) {
        checked += 1;
        if (!collections[FK[key]!]!.has(value)) dangling.push(`${path} → ${value}`);
      }
      if (typeof value === 'string' && USERS.has(key)) {
        checked += 1;
        if (!STAFF.includes(value) || !app.auth.findUser(value)) dangling.push(`${path} → user ${value}`);
      }
      if (key === 'challanIds') for (const id of value as string[]) if (!collections.challans!.has(id)) dangling.push(`${path} → ${id}`);
    });
    expect(dangling).toEqual([]);
    expect(checked).toBeGreaterThan(3000);

    // Links that depend on context.
    const byId = <T extends { id: string }>(list: readonly T[]) => new Map(list.map((r) => [r.id, r]));
    const orders = byId(data.salesOrders);
    const pos = byId(data.purchaseOrders);
    const boq = byId(data.boqItems);
    for (const c of data.challans) {
      const order = orders.get(c.salesOrderId)!;
      expect(c.customerId).toBe(order.customerId);
      for (const l of c.lines) expect(order.lines.find((ol) => ol.id === l.orderLineId)?.skuId).toBe(l.skuId);
      if (c.invoiceId) expect(data.invoices.find((i) => i.id === c.invoiceId)!.challanIds).toContain(c.id);
    }
    for (const i of data.invoices) {
      if (i.kind === 'order') {
        const order = orders.get(i.salesOrderId!)!;
        expect(i.customerId).toBe(order.customerId);
        for (const l of i.lines) expect(order.lines.some((ol) => ol.id === l.orderLineId)).toBe(true);
        for (const id of i.challanIds) expect(data.challans.find((c) => c.id === id)!.salesOrderId).toBe(order.id);
      } else {
        expect(i.salesOrderId).toBeUndefined();
        expect(i.challanIds).toEqual([]);
      }
    }
    for (const q of data.quotations) if (q.salesOrderId) expect(orders.get(q.salesOrderId)!.quotationId).toBe(q.id);
    for (const g of data.grns) {
      const po = pos.get(g.purchaseOrderId)!;
      expect(g.supplierId).toBe(po.supplierId);
      for (const l of g.lines) expect(po.lines.find((pl) => pl.id === l.orderLineId)?.skuId).toBe(l.skuId);
      const bill = data.supplierBills.find((b) => b.id === g.billId)!;
      expect([bill.grnId, bill.purchaseOrderId, bill.supplierId, bill.supplierInvoiceNo]).toEqual([g.id, po.id, g.supplierId, g.supplierInvoiceNo]);
    }
    for (const p of data.supplierPrices) expect(p.id).toBe(`${p.supplierId}:${p.skuId}`);
    // A BOQ item named on a document belongs to the document's project.
    for (const list of [data.projectCosts, data.requisitions, data.equipmentAllocations, data.subcontractOrders]) {
      for (const record of list as { projectId: string; boqItemId?: string }[]) {
        if (record.boqItemId) expect(boq.get(record.boqItemId)!.projectId).toBe(record.projectId);
      }
    }
    for (const log of data.siteLogs) {
      for (const id of [...log.manpower.map((m) => m.boqItemId), ...log.progressUpdates.map((u) => u.boqItemId)]) {
        if (id) expect(boq.get(id)!.projectId).toBe(log.projectId);
      }
    }
    for (const ipc of data.ipcs) {
      for (const item of ipc.items) expect(boq.get(item.boqItemId)!.projectId).toBe(ipc.projectId);
      for (const v of ipc.variations) expect(data.variations.find((x) => x.id === v.variationId)!.projectId).toBe(ipc.projectId);
    }
    for (const r of data.requisitions) for (const issue of r.issues) for (const l of issue.lines) expect(r.lines.find((x) => x.id === l.lineId)?.skuId).toBe(l.skuId);
    for (const c of data.subcontractPayments) expect(data.subcontractOrders.find((o) => o.id === c.orderId)!.projectId).toBe(c.projectId);
    // Stock movements point at the document that caused them.
    const numbers = {
      grn: new Map(data.grns.map((g) => [g.number, g.id])),
      challan: new Map(data.challans.map((c) => [c.number, c.id])),
      counter_sale: new Map(data.invoices.map((i) => [i.number, i.id])),
      void: new Map(data.invoices.map((i) => [i.number, i.id])),
      requisition: new Map(data.requisitions.map((r) => [r.number, r.id])),
    };
    for (const m of data.stockMovements) {
      if (m.refType === 'opening') continue;
      if (m.refType === 'adjustment') {
        expect(m.ref).toMatch(/^ADJ-\d{4}-\d{5}$/);
        continue;
      }
      expect(numbers[m.refType].get(m.ref), `${m.refType} ${m.ref}`).toBe(m.refId);
    }
    // Job-cost rows point at their source document.
    const costRefs = new Set([
      ...data.requisitions.map((r) => r.number), ...data.siteLogs.map((l) => l.number), ...data.equipmentAllocations.map((a) => a.number),
      ...data.subcontractPayments.map((c) => c.number),
    ]);
    for (const c of data.projectCosts) {
      if (c.source === 'opening') expect(c.ref).toMatch(/^BF-/);
      else if (c.source === 'expense') expect(c.ref).toMatch(/^PEX-\d{4}-\d{5}$/);
      else expect(costRefs.has(c.ref), `${c.source} ${c.ref}`).toBe(true);
    }
  });
});

describe('S2. document numbers', () => {
  it('are unique, carry the fiscal year of their document, and new documents of every kind continue the sequence', () => {
    const { construction: c, numbering, auth } = app;
    const year = Number(today.slice(0, 4));
    const numbered: [string, { number: string; date?: string }[]][] = [
      ['QT', data.quotations], ['SO', data.salesOrders], ['DC', data.challans], ['SINV', data.invoices], ['PO', data.purchaseOrders],
      ['GRN', data.grns], ['BILL', data.supplierBills], ['MR', data.requisitions], ['EQA', data.equipmentAllocations.map((a) => ({ number: a.number }))],
      ['SWO', data.subcontractOrders], ['SPC', data.subcontractPayments], ['VO', data.variations.map((v) => ({ number: v.number, date: v.proposedDate }))],
      ['PRJ', data.projects.map((p) => ({ number: p.code }))],
      ['ADJ', data.stockMovements.filter((m) => m.type === 'adjustment').map((m) => ({ number: m.ref, date: m.date }))],
      ['PEX', data.projectCosts.filter((x) => x.source === 'expense').map((x) => ({ number: x.ref }))],
    ];
    const highest = new Map<string, number>();
    for (const [prefix, list] of numbered) {
      const seen = new Set<string>();
      for (const doc of list) {
        expect(doc.number, prefix).toMatch(new RegExp(`^${prefix}-\\d{4}-\\d{${prefix === 'PRJ' ? 3 : 5}}$`));
        expect(seen.has(doc.number), `duplicate ${doc.number}`).toBe(false);
        seen.add(doc.number);
        if (doc.date) expect(doc.number.split('-')[1], doc.number).toBe(doc.date.slice(0, 4));
        if (doc.number.startsWith(`${prefix}-${year}-`)) highest.set(prefix, Math.max(highest.get(prefix) ?? 0, Number(doc.number.split('-')[2])));
      }
      // The shared counter already stands on the last seeded number of this year.
      expect(numbering.peekDocNumber(prefix, prefix === 'PRJ' ? { pad: 3 } : {}), prefix).toBe(
        numbering.formatDocNumber(prefix, year, (highest.get(prefix) ?? 0) + 1, prefix === 'PRJ' ? 3 : 5),
      );
    }
    const ipcNumbers = data.ipcs.map((i) => i.number);
    expect(new Set(ipcNumbers).size).toBe(ipcNumbers.length);
    for (const ipc of data.ipcs) {
      const project = data.projects.find((p) => p.id === ipc.projectId)!;
      expect(ipc.number).toBe(`IPC-${project.code.slice(4)}-${String(ipc.seq).padStart(2, '0')}`);
    }
    const logNumbers = data.siteLogs.map((l) => l.number);
    expect(new Set(logNumbers).size).toBe(logNumbers.length);

    // One new document of every kind, each as the role that raises it.
    const expectNext = (prefix: string, number: string) => {
      const next = (highest.get(prefix) ?? 0) + 1;
      expect(number, prefix).toBe(numbering.formatDocNumber(prefix, year, next, prefix === 'PRJ' ? 3 : 5));
      highest.set(prefix, next);
    };
    const signIn = (id: string, password: string) => {
      auth.logout();
      expect(auth.login('construction', id, password).ok).toBe(true);
    };
    const must = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
      if (!result.ok) throw new Error(result.error);
      return result.value;
    };
    const cash = data.customers.find((x) => x.type === 'cash' && !x.walkIn)!;
    const tiles = data.skus.find((s) => s.code === 'CEM-TA-25')!;
    const villa = data.projects.find((p) => p.type === 'villa')!;
    const lines = [{ skuId: tiles.id, unit: 'bag' as const, qty: 2 }];

    signIn('CN-2002', 'Sales@2026');
    expectNext('QT', must(c.createQuotation({ customerId: cash.id, validUntil: today, lines })).number);
    const so = must(c.createSalesOrder({ customerId: cash.id, lines }));
    expectNext('SO', so.number);
    expectNext('DC', must(c.createDeliveryChallan(so.id, [{ lineId: so.lines[0]!.id, qty: 2 }], { vehiclePlate: 'X', driverName: 'Y', receiverName: 'Z' })).number);
    expectNext('SINV', must(c.createInvoiceFromOrder(so.id, { paymentType: 'cash' })).number);
    expectNext('SINV', must(c.counterSale({ lines, payment: { method: 'cash' } })).number);
    signIn('CN-2003', 'Procure@2026');
    const po = must(c.createPurchaseOrder({ supplierId: data.suppliers[0]!.id, expectedDate: today, lines }));
    expectNext('PO', po.number);
    must(c.submitPurchaseOrder(po.id));
    signIn('CN-2001', 'Build@2026');
    must(c.approvePurchaseOrder(po.id));
    expectNext('EQA', must(c.allocateEquipment({ equipmentId: data.equipment.find((e) => e.status === 'available')!.id, projectId: villa.id })).number);
    expectNext('PRJ', must(c.createProject({ ...villa, status: 'planning' })).code);
    signIn('CN-2004', 'Store@2026');
    const grn = must(c.receiveGoods(po.id, [{ lineId: po.lines[0]!.id, qty: 2 }], { supplierInvoiceNo: 'T-1' }));
    expectNext('GRN', grn.number);
    expectNext('BILL', c.getConstruction().supplierBills.find((b) => b.id === grn.billId)!.number);
    expectNext('ADJ', must(c.adjustStock(tiles.id, -1, 'damaged')).ref);
    signIn('CN-2005', 'Site@2026');
    expectNext('MR', must(c.createRequisition({ projectId: villa.id, neededBy: today, lines: [{ skuId: tiles.id, qty: 1 }] })).number);
    signIn('CN-2006', 'Survey@2026');
    expectNext('PEX', must(c.recordProjectExpense(villa.id, { type: 'other', amount: 1000, reference: 'R', description_en: 'Permit', description_ar: 'تصريح' })).ref);
    const swo = must(c.createSubcontractOrder({ projectId: villa.id, subcontractorId: data.subcontractors[0]!.id, value: 10000, retentionPct: 10, scope_en: 'Test', scope_ar: 'اختبار' }));
    expectNext('SWO', swo.number);
    expectNext('SPC', must(c.certifySubcontractPayment(swo.id, { grossAmount: 5000, reference: 'A' })).number);
    expectNext('VO', must(c.proposeVariation({ projectId: villa.id, amount: 1000, description_en: 'Test', description_ar: 'اختبار' })).number);
    // IPC 4 of the commercial building continues its own sequence (the villa's IPC 4 is already submitted).
    const commercial = data.projects.find((p) => p.type === 'commercial')!;
    const ipc = must(c.draftIpc(commercial.id));
    expect(ipc).toMatchObject({ seq: 4, number: `IPC-${commercial.code.slice(4)}-04` });
    expect(app.audit.verifyAuditChain().valid).toBe(true);
  });
});

describe('S3. stored totals equal independently recomputed totals', () => {
  it('sales documents, purchases, receipts, bills and payments', () => {
    const recompute = (lines: readonly { unitPrice: number; qty: number; discountPct: number; amount: number; vatable: boolean; factor: number; baseQty: number }[], ratePct: number) => {
      let taxable = 0;
      let exempt = 0;
      for (const l of lines) {
        const gross = half(l.unitPrice * l.qty);
        expect(l.amount).toBe(gross - pctOf(gross, l.discountPct));
        expect(l.baseQty).toBe(Math.round(l.qty * l.factor * 10000) / 10000);
        if (l.vatable) taxable += l.amount;
        else exempt += l.amount;
      }
      const vat = pctOf(taxable, ratePct);
      return { subtotal: taxable + exempt, discount: 0, taxable, exempt, vat, total: taxable + exempt + vat, ratePct };
    };
    for (const doc of [...data.quotations, ...data.salesOrders, ...data.invoices]) {
      expect(doc.totals.ratePct).toBe(5);
      expect(doc.totals, doc.number).toEqual(recompute(doc.lines, 5));
      expect(doc.lines.length).toBeGreaterThan(0);
    }
    const skus = new Map(data.skus.map((s) => [s.id, s]));
    const customers = new Map(data.customers.map((x) => [x.id, x]));
    // Seeded prices are the tier price of the customer for the unit sold.
    for (const doc of [...data.quotations, ...data.salesOrders, ...data.invoices]) {
      const tier = customers.get(doc.customerId)!.priceTier;
      for (const l of doc.lines) {
        const sku = skus.get(l.skuId)!;
        expect(l.unitPrice, `${doc.number} ${l.skuCode}`).toBe(half((tier === 'wholesale' ? sku.wholesalePrice : sku.retailPrice) * l.factor));
        expect([l.skuCode, l.name_en, l.name_ar]).toEqual([sku.code, sku.name_en, sku.name_ar]);
      }
    }
    for (const order of data.salesOrders) {
      const challans = data.challans.filter((x) => x.salesOrderId === order.id);
      const invoices = data.invoices.filter((x) => x.salesOrderId === order.id && x.status !== 'void');
      for (const line of order.lines) {
        expect(line.deliveredQty).toBeCloseTo(sum(challans, (x) => sum(x.lines.filter((l) => l.orderLineId === line.id), (l) => l.qty)), 6);
        expect(line.invoicedQty).toBeCloseTo(sum(invoices, (x) => sum(x.lines.filter((l) => l.orderLineId === line.id), (l) => l.qty)), 6);
        expect(line.deliveredQty).toBeLessThanOrEqual(line.qty);
        expect(line.invoicedQty).toBeLessThanOrEqual(line.deliveredQty);
      }
      const delivered = order.lines.every((l) => l.deliveredQty === l.qty);
      const invoiced = order.lines.every((l) => l.invoicedQty === l.qty);
      const any = order.lines.some((l) => l.deliveredQty > 0);
      if (order.status !== 'cancelled') expect(order.status, order.number).toBe(delivered && invoiced ? 'closed' : delivered ? 'delivered' : any ? 'partially_delivered' : 'open');
      else expect(any).toBe(false);
      if (order.creditOverride) expect(order.creditOverride.approvedBy).toBe('CN-2001');
    }
    for (const challan of data.challans) {
      for (const l of challan.lines) expect(l.cost).toBe(half(l.baseQty * l.unitCost));
      expect(challan.date >= data.salesOrders.find((o) => o.id === challan.salesOrderId)!.date).toBe(true);
    }
    for (const invoice of data.invoices) {
      expect(invoice.cogs).toBe(sum(invoice.lines, (l) => l.cost));
      if (invoice.kind === 'order') {
        const challans = data.challans.filter((x) => invoice.challanIds.includes(x.id));
        expect(invoice.cogs).toBe(sum(challans, (x) => sum(x.lines, (l) => l.cost)));
        expect(challans.every((x) => x.invoiceId === invoice.id && x.date <= invoice.date)).toBe(true);
      }
      const paid = sum(invoice.payments, (p) => p.amount);
      if (invoice.status === 'void') {
        expect(invoice).toMatchObject({ paidAmount: 0, refundedAmount: paid });
        expect(invoice.voidReason).toBeTruthy();
      } else {
        expect(invoice.paidAmount).toBe(paid);
        expect(invoice.status).toBe(paid >= invoice.totals.total ? 'paid' : paid > 0 ? 'partially_paid' : 'unpaid');
      }
      for (const p of invoice.payments) expect(p.date >= invoice.date && p.date <= today && p.amount > 0).toBe(true);
      const terms = customers.get(invoice.customerId)!.paymentTermsDays;
      expect(invoice.dueDate).toBe(invoice.paymentType === 'credit' ? app.date.addDays(invoice.date, terms) : invoice.date);
      if (invoice.paymentType === 'credit') expect(customers.get(invoice.customerId)!.type).toBe('credit');
      if (invoice.tendered !== undefined) expect(invoice.change).toBe(invoice.tendered - invoice.totals.total);
    }
    const suppliers = new Map(data.suppliers.map((s) => [s.id, s]));
    for (const po of data.purchaseOrders) {
      for (const l of po.lines) expect(l.amount).toBe(half(l.unitCost * l.qty));
      const subtotal = sum(po.lines, (l) => l.amount);
      expect([po.subtotal, po.vat, po.total]).toEqual([subtotal, pctOf(subtotal, 5), subtotal + pctOf(subtotal, 5)]);
      const grns = data.grns.filter((g) => g.purchaseOrderId === po.id);
      for (const l of po.lines) expect(l.receivedQty).toBeCloseTo(sum(grns, (g) => sum(g.lines.filter((x) => x.orderLineId === l.id), (x) => x.qty)), 6);
      const all = po.lines.every((l) => l.receivedQty === l.qty);
      const some = po.lines.some((l) => l.receivedQty > 0);
      if (some) expect(po.status).toBe(all ? 'received' : 'partially_received');
      else expect(['draft', 'pending_approval', 'approved', 'cancelled']).toContain(po.status);
      if (po.status === 'approved' || some) expect(po.approvedBy).toBe('CN-2001');
    }
    for (const grn of data.grns) {
      for (const l of grn.lines) {
        expect(l.amount).toBe(half(l.unitCost * l.qty));
        expect(l.stockAfter).toBeCloseTo(l.stockBefore + l.baseQty, 4);
        // The moving-average rule, recomputed.
        expect(l.avgCostAfter).toBe(l.stockBefore > 0 ? half((l.stockBefore * l.avgCostBefore + l.amount) / l.stockAfter) : half(l.amount / l.baseQty));
      }
      const net = sum(grn.lines, (l) => l.amount);
      expect([grn.net, grn.vat, grn.total]).toEqual([net, pctOf(net, 5), net + pctOf(net, 5)]);
      const bill = data.supplierBills.find((b) => b.id === grn.billId)!;
      expect([bill.net, bill.vat, bill.total, bill.date]).toEqual([grn.net, grn.vat, grn.total, grn.date]);
      expect(bill.dueDate).toBe(app.date.addDays(grn.date, suppliers.get(grn.supplierId)!.paymentTermsDays));
      const paid = sum(bill.payments, (p) => p.amount);
      expect(bill.paidAmount).toBe(paid);
      expect(bill.status).toBe(paid >= bill.total ? 'paid' : paid > 0 ? 'partially_paid' : 'unpaid');
    }
  });

  it('projects: BOQ, job cost, site logs, equipment, subcontracts and the whole IPC chain', () => {
    for (const project of data.projects) {
      const boq = data.boqItems.filter((b) => b.projectId === project.id).sort((a, b) => a.sort - b.sort);
      for (const b of boq) expect(b.amount).toBe(half(b.quantity * b.rate));
      expect(sum(boq, (b) => b.amount)).toBe(project.contractValue);
      expect(project.advanceReceived).toBe(sum(project.advanceReceipts, (p) => p.amount));
      // The advance is paid when the site starts: none yet on a project still in planning.
      expect(project.advanceReceived).toBe(project.status === 'planning' ? 0 : pctOf(project.contractValue, project.advancePct));

      // Certificates, replayed from the snapshots with the contract terms (a submitted one is checked below).
      const ipcs = data.ipcs.filter((i) => i.projectId === project.id && i.certifiedDate).sort((a, b) => a.seq - b.seq);
      for (const open of data.ipcs.filter((i) => i.projectId === project.id && !i.certifiedDate)) {
        expect(open.status).toBe('submitted');
        expect(open.seq).toBe(ipcs.length + 1);
        expect(open.previousCertified).toBe(sum(ipcs, (i) => i.thisGross));
        expect(open.totalReceivable).toBe(open.netCertified + open.vat);
        expect(open.paidAmount).toBe(0);
      }
      const cap = project.retentionCapPct !== undefined ? pctOf(project.contractValue, project.retentionCapPct) : undefined;
      let previousCertified = 0;
      let recovered = 0;
      let held = 0;
      let before: Ipc | undefined;
      ipcs.forEach((ipc, index) => {
        expect(ipc.seq).toBe(index + 1);
        expect(ipc.items.map((i) => i.boqItemId)).toEqual(boq.map((b) => b.id));
        for (const item of ipc.items) {
          const b = boq.find((x) => x.id === item.boqItemId)!;
          const prior = before?.items.find((x) => x.boqItemId === item.boqItemId);
          expect(item.amount).toBe(b.amount);
          expect(item.cumulativeValue).toBe(pctOf(b.amount, item.cumulativePct));
          expect([item.previousPct, item.previousValue]).toEqual([prior?.cumulativePct ?? 0, prior?.cumulativeValue ?? 0]);
          expect(item.thisValue).toBe(item.cumulativeValue - item.previousValue);
          expect(item.cumulativePct).toBeGreaterThanOrEqual(item.previousPct);
        }
        for (const v of ipc.variations) {
          const vo = data.variations.find((x) => x.id === v.variationId)!;
          expect(vo.status).toBe('approved');
          expect(v.value).toBe(pctOf(vo.amount, v.completionPct));
        }
        const boqWorkDone = sum(ipc.items, (i) => i.cumulativeValue);
        const variationWorkDone = sum(ipc.variations, (v) => v.value);
        const thisGross = boqWorkDone + variationWorkDone - previousCertified;
        const advanceRecovery = Math.min(pctOf(thisGross, project.advanceRecoveryPct), project.advanceReceived - recovered);
        const retention = Math.min(pctOf(thisGross, project.retentionPct), cap === undefined ? Infinity : cap - held);
        const vat = pctOf(thisGross, 5);
        expect(ipc, ipc.number).toMatchObject({
          boqWorkDone, variationWorkDone, grossCumulative: boqWorkDone + variationWorkDone, previousCertified, thisGross,
          advanceReceived: project.advanceReceived, advanceRecoveredBefore: recovered, advanceOutstandingBefore: project.advanceReceived - recovered,
          advanceRecovery, retentionHeldBefore: held, retention, retentionCapped: retention < pctOf(thisGross, project.retentionPct),
          netCertified: thisGross - advanceRecovery - retention, vatRatePct: 5, vat, totalReceivable: thisGross - advanceRecovery - retention + vat,
        });
        expect(ipc.retentionCap).toBe(cap);
        expect(ipc.thisGross).toBeGreaterThan(0);
        const paid = sum(ipc.payments, (p) => p.amount);
        expect(ipc.paidAmount).toBe(paid);
        expect(ipc.status).toBe(paid >= ipc.totalReceivable ? 'paid' : paid > 0 ? 'partially_paid' : 'certified');
        expect(ipc.dueDate).toBe(app.date.addDays(ipc.certifiedDate!, project.paymentTermsDays));
        expect(ipc.periodEnd <= ipc.date && ipc.date <= ipc.certifiedDate! && ipc.certifiedDate! <= today).toBe(true);
        if (before) expect(ipc.periodEnd > before.periodEnd).toBe(true);
        previousCertified += thisGross;
        recovered += advanceRecovery;
        held += retention;
        before = ipc;
      });
      expect(recovered).toBeLessThanOrEqual(project.advanceReceived);
      if (cap !== undefined) expect(held).toBeLessThanOrEqual(cap);
      const released = sum(data.retentionReleases.filter((r) => r.projectId === project.id), (r) => r.amount);
      expect(released).toBeLessThanOrEqual(held);
      // Current progress is never behind what has been certified.
      const last = ipcs.at(-1);
      if (last) for (const item of last.items) expect(boq.find((b) => b.id === item.boqItemId)!.progressPct).toBeGreaterThanOrEqual(item.cumulativePct);
    }
    for (const log of data.siteLogs) {
      expect(log.laborCost).toBe(sum(log.manpower, (r) => half((r.count * r.dailyRate * r.hours) / 8)));
      expect(sum(data.projectCosts.filter((x) => x.ref === log.number), (x) => x.amount)).toBe(log.laborCost);
      expect(log.number).toBe(`DSR-${data.projects.find((p) => p.id === log.projectId)!.code.slice(4)}-${log.date.replace(/-/g, '')}`);
    }
    for (const a of data.equipmentAllocations) {
      const posted = sum(data.projectCosts.filter((x) => x.ref === a.number), (x) => x.amount);
      if (a.status === 'released') {
        const days = app.date.daysBetween(a.from, a.to!) + 1;
        expect(a.cost).toBe(days * a.dailyRate);
        expect(posted).toBe(a.cost);
      } else {
        expect([a.cost, posted, a.to]).toEqual([0, 0, undefined]);
      }
      expect(a.dailyRate).toBe(data.equipment.find((e) => e.id === a.equipmentId)!.dailyRate);
    }
    for (const machine of data.equipment) {
      const active = data.equipmentAllocations.filter((a) => a.equipmentId === machine.id && a.status === 'active');
      expect(active.length).toBe(machine.status === 'allocated' ? 1 : 0);
      // No two stays of a machine overlap.
      const stays = data.equipmentAllocations.filter((a) => a.equipmentId === machine.id && a.status !== 'requested' && a.status !== 'rejected').sort((a, b) => a.from.localeCompare(b.from));
      for (let i = 1; i < stays.length; i++) expect(stays[i]!.from >= stays[i - 1]!.to!).toBe(true);
    }
    for (const order of data.subcontractOrders) {
      const certs = data.subcontractPayments.filter((x) => x.orderId === order.id && x.kind !== 'retention_release');
      const subcontractor = data.subcontractors.find((s) => s.id === order.subcontractorId)!;
      // Closing an order turns the retention held into a release certificate owed to the subcontractor.
      const releases = data.subcontractPayments.filter((x) => x.orderId === order.id && x.kind === 'retention_release');
      expect(releases).toHaveLength(order.status === 'closed' && order.retentionReleased > 0 ? 1 : 0);
      for (const release of releases) {
        expect(release).toMatchObject({ gross: 0, retention: 0, vat: 0, net: order.retentionReleased, payable: order.retentionReleased, date: order.retentionReleasedOn });
        expect(release.paidAmount).toBe(sum(release.payments, (p) => p.amount));
        expect(data.projectCosts.some((x) => x.ref === release.number)).toBe(false);
      }
      for (const cert of certs) {
        const retention = pctOf(cert.gross, order.retentionPct);
        const vat = subcontractor.vatRegistered ? pctOf(cert.gross, 5) : 0;
        expect(cert).toMatchObject({ retention, net: cert.gross - retention, vat, payable: cert.gross - retention + vat });
        expect(cert.paidAmount).toBe(sum(cert.payments, (p) => p.amount));
        expect(cert.status).toBe(cert.paidAmount >= cert.payable ? 'paid' : cert.paidAmount > 0 ? 'partially_paid' : 'unpaid');
        expect(sum(data.projectCosts.filter((x) => x.ref === cert.number), (x) => x.amount)).toBe(cert.gross);
      }
      expect(sum(certs, (x) => x.gross)).toBeLessThanOrEqual(order.value);
      if (order.status === 'closed') expect(order.retentionReleased).toBe(sum(certs, (x) => x.retention));
      else expect(order.retentionReleased).toBe(0);
    }
    for (const r of data.requisitions) {
      expect(r.issuedCost).toBe(sum(r.issues, (i) => i.total));
      for (const issue of r.issues) {
        expect(issue.total).toBe(sum(issue.lines, (l) => l.cost));
        for (const l of issue.lines) {
          expect(l.cost).toBe(half(l.qty * l.unitCost));
          expect(l.stockAfter).toBeCloseTo(l.stockBefore - l.qty, 4);
        }
      }
      for (const line of r.lines) expect(line.issuedQty).toBeCloseTo(sum(r.issues, (i) => sum(i.lines.filter((l) => l.lineId === line.id), (l) => l.qty)), 6);
      const all = r.lines.every((l) => l.issuedQty === l.qty);
      const some = r.lines.some((l) => l.issuedQty > 0);
      if (some) expect(r.status).toBe(all ? 'issued' : 'partially_issued');
      else expect(['submitted', 'approved', 'rejected', 'cancelled']).toContain(r.status);
      expect(sum(data.projectCosts.filter((x) => x.ref === r.number), (x) => x.amount)).toBe(r.issuedCost);
      if (['approved', 'rejected', 'issued', 'partially_issued'].includes(r.status)) expect(r.decidedBy).toBe('CN-2001');
      expect(data.projects.find((p) => p.id === r.projectId)!.status).toBe('active');
    }
  });
});

describe('S4. stock', () => {
  it('the stock ledger reconciles with stock on hand, with every document line, and never goes negative', () => {
    const running = new Map<string, number>();
    const seenOpening = new Set<string>();
    for (const m of data.stockMovements) {
      if (!running.has(m.skuId)) {
        expect(m.type, 'the first movement of a SKU is its opening count').toBe('opening');
        seenOpening.add(m.skuId);
      }
      const balance = Math.round(((running.get(m.skuId) ?? 0) + m.qty) * 10000) / 10000;
      expect(m.balanceAfter).toBe(balance);
      expect(balance).toBeGreaterThanOrEqual(0);
      running.set(m.skuId, balance);
      expect(m.qty).not.toBe(0);
      expect(Math.sign(m.qty)).toBe(m.type === 'sale' || m.type === 'requisition' ? -1 : m.type === 'adjustment' ? Math.sign(m.qty) : 1);
      expect(app.date.toOmanDate(m.at) <= today).toBe(true);
    }
    expect(seenOpening.size).toBe(data.skus.length);
    for (const sku of data.skus) expect(running.get(sku.id)).toBe(sku.stockQty);

    const moved = (refType: string, ref: string, skuId: string) => sum(data.stockMovements.filter((m) => m.refType === refType && m.ref === ref && m.skuId === skuId), (m) => m.qty);
    for (const challan of data.challans) {
      for (const sku of new Set(challan.lines.map((l) => l.skuId))) {
        expect(moved('challan', challan.number, sku)).toBeCloseTo(-sum(challan.lines.filter((l) => l.skuId === sku), (l) => l.baseQty), 4);
      }
    }
    for (const invoice of data.invoices.filter((i) => i.kind === 'counter')) {
      for (const sku of new Set(invoice.lines.map((l) => l.skuId))) {
        const sold = sum(invoice.lines.filter((l) => l.skuId === sku), (l) => l.baseQty);
        expect(moved('counter_sale', invoice.number, sku)).toBeCloseTo(-sold, 4);
        expect(moved('void', invoice.number, sku)).toBeCloseTo(invoice.status === 'void' ? sold : 0, 4);
      }
    }
    for (const grn of data.grns) for (const l of grn.lines) expect(moved('grn', grn.number, l.skuId)).toBeCloseTo(sum(grn.lines.filter((x) => x.skuId === l.skuId), (x) => x.baseQty), 4);
    for (const r of data.requisitions) {
      for (const line of r.lines) expect(moved('requisition', r.number, line.skuId)).toBeCloseTo(-line.issuedQty, 4);
    }
    // Every outflow in the ledger belongs to a document; nothing else moved stock.
    const types = new Set(data.stockMovements.map((m) => m.type));
    expect([...types].sort()).toEqual(['adjustment', 'grn', 'opening', 'requisition', 'return', 'sale']);
    // History for the last 30 days exists on most days.
    const recent = new Set(data.stockMovements.filter((m) => m.date >= app.date.addDays(today, -30)).map((m) => m.date));
    expect(recent.size).toBeGreaterThanOrEqual(24);

    // Valuation: Σ round(stock × average cost), and close to what the movements carried in and out.
    const valuation = app.construction.stockValuation(data);
    expect(valuation.total).toBe(sum(data.skus, (s) => half(s.stockQty * s.avgCost)));
    expect(sum(valuation.byCategory, (x) => x.value)).toBe(valuation.total);
    const carried = sum(data.stockMovements, (m) => m.value);
    expect(Math.abs(carried - valuation.total) / valuation.total).toBeLessThan(0.005); // moving-average rounding only
    for (const sku of data.skus) {
      expect(sku.avgCost).toBeGreaterThan(0);
      expect(sku.avgCost).toBeLessThan(sku.wholesalePrice);
      expect(sku.wholesalePrice).toBeLessThan(sku.retailPrice);
      expect(sku.barcode).toMatch(/^\d{13}$/);
      expect(app.construction.isValidEan13(sku.barcode)).toBe(true);
      expect(sku.bin).toBeTruthy();
    }
    const barcodes = data.skus.flatMap((s) => [s.barcode, ...s.units.flatMap((u) => (u.barcode ? [u.barcode] : []))]);
    expect(new Set(barcodes).size).toBe(barcodes.length);
    expect(new Set(data.skus.map((s) => s.code)).size).toBe(48);
  });
});

describe('S5. ledger and audit as seeded in the real stores', () => {
  it('this month: every posting belongs to one document and equals it; the P&L is what the documents imply', () => {
    const { construction: c, ledger } = app;
    const all = ledger.useLedger.getState().entries.filter((e) => e.sector === 'construction');
    const monthStart = app.date.startOfMonth(today);
    const baseline = all.filter((e) => e.source === 'baseline');
    const current = all.filter((e) => e.source !== 'baseline');
    expect(all.every((e) => Number.isInteger(e.amount) && Number.isInteger(e.vat))).toBe(true);
    expect(baseline.every((e) => e.date < monthStart && e.amount > 0)).toBe(true);
    // Seeded postings — and the reversal of today's voided counter sale, made by reference like a live void.
    expect(current.every((e) => e.date >= monthStart && e.date <= today && (e.source === 'seed' || e.reversalOf !== undefined))).toBe(true);
    const reversals = current.filter((e) => e.reversalOf !== undefined);
    expect(reversals).toHaveLength(2);
    for (const r of reversals) {
      const original = current.find((e) => e.id === r.reversalOf)!;
      expect(original).toMatchObject({ ref: r.ref, category: r.category, amount: -r.amount, source: 'seed' });
      expect(r).toMatchObject({ date: today, postedBy: 'CN-2001' });
      expect(data.invoices.find((i) => i.number === r.ref)).toMatchObject({ status: 'void', kind: 'counter' });
    }
    expect(new Set(baseline.map((e) => e.date.slice(0, 7))).size).toBe(23);
    // Kinds come from the registered categories.
    const kinds = Object.fromEntries(ledger.listLedgerCategories('construction').map((x) => [x.code, x.kind]));
    expect(kinds).toMatchObject({
      MATERIAL_SALES: 'revenue', CONTRACT_REVENUE: 'revenue', MATERIAL_COGS: 'direct_cost', SITE_MATERIALS: 'direct_cost', SITE_LABOR: 'direct_cost',
      EQUIPMENT: 'direct_cost', SUBCONTRACT: 'direct_cost', STOCK_ADJUSTMENT: 'direct_cost', SALARIES: 'overhead', RENT_UTILITIES: 'overhead', ADMIN: 'overhead',
    });
    for (const e of all) expect(e.kind, e.category).toBe(kinds[e.category]);

    const byRef = (ref: string, category: string) => current.filter((e) => e.ref === ref && e.category === category);
    const total = (entries: readonly { amount: number; vat: number }[]) => ({ amount: sum(entries, (e) => e.amount), vat: sum(entries, (e) => e.vat) });
    const inMonth = (d: string) => d >= monthStart;
    const net = (i: SalesInvoice) => i.totals.taxable + i.totals.exempt;
    let checked = 0;
    for (const invoice of data.invoices) {
      const sales = byRef(invoice.number, c.LEDGER.MATERIAL_SALES);
      const cogs = byRef(invoice.number, c.LEDGER.MATERIAL_COGS);
      if (inMonth(invoice.date) && invoice.status !== 'void') {
        expect(sales).toHaveLength(1);
        expect(total(sales)).toEqual({ amount: net(invoice), vat: invoice.totals.vat });
        expect(total(cogs)).toEqual({ amount: invoice.cogs, vat: 0 });
        expect(sales[0]!.date).toBe(invoice.date);
        checked += 1;
      } else {
        expect(total([...sales, ...cogs])).toEqual({ amount: 0, vat: 0 });
      }
    }
    for (const ipc of data.ipcs) {
      const posted = byRef(ipc.number, c.LEDGER.CONTRACT_REVENUE);
      if (inMonth(ipc.certifiedDate!)) {
        expect(posted).toHaveLength(1);
        expect(posted[0]).toMatchObject({ amount: ipc.thisGross, vat: ipc.vat, date: ipc.certifiedDate, dimension: data.projects.find((p) => p.id === ipc.projectId)!.code });
        checked += 1;
      } else expect(posted).toHaveLength(0);
    }
    for (const grn of data.grns) {
      const posted = byRef(grn.number, c.LEDGER.PURCHASE_VAT);
      expect(total(posted)).toEqual(inMonth(grn.date) ? { amount: 0, vat: grn.vat } : { amount: 0, vat: 0 });
    }
    const project = (id: string) => data.projects.find((p) => p.id === id)!;
    const COST: Record<string, string> = { material: c.LEDGER.SITE_MATERIALS, labor: c.LEDGER.SITE_LABOR, equipment: c.LEDGER.EQUIPMENT, subcontract: c.LEDGER.SUBCONTRACT, other: c.LEDGER.SITE_EXPENSES };
    const costRefs = new Set(data.projectCosts.filter((x) => inMonth(x.date)).map((x) => `${x.ref}|${x.type}|${x.projectId}`));
    for (const key of costRefs) {
      const [ref, type, projectId] = key.split('|') as [string, string, string];
      const posted = byRef(ref, COST[type]!);
      const rows = data.projectCosts.filter((x) => x.ref === ref && x.type === type && inMonth(x.date));
      expect(sum(posted, (e) => e.amount), key).toBe(sum(rows, (x) => x.amount));
      expect(posted.every((e) => e.dimension === project(projectId).code)).toBe(true);
      checked += 1;
    }
    for (const m of data.stockMovements.filter((x) => x.type === 'adjustment')) {
      const posted = byRef(m.ref, c.LEDGER.STOCK_ADJUSTMENT);
      expect(total(posted)).toEqual(inMonth(m.date) ? { amount: -m.value, vat: 0 } : { amount: 0, vat: 0 });
    }
    expect(checked).toBeGreaterThan(20);
    // Nothing is posted that is not one of the above (or the overhead accrual).
    const known = new Set([
      ...data.invoices.map((i) => i.number), ...data.ipcs.map((i) => i.number), ...data.grns.map((g) => g.number), ...data.projectCosts.map((x) => x.ref),
      ...data.stockMovements.filter((m) => m.type === 'adjustment').map((m) => m.ref), `ACC-${today.slice(0, 7)}`,
    ]);
    expect(current.filter((e) => !known.has(e.ref ?? ''))).toEqual([]);

    // Month-to-date P&L from the ledger = documents.
    const pnl = c.divisionPnl(ledger.useLedger.getState().entries);
    const live = data.invoices.filter((i) => i.status !== 'void' && inMonth(i.date));
    const certified = data.ipcs.filter((i) => inMonth(i.certifiedDate!));
    const costs = data.projectCosts.filter((x) => inMonth(x.date));
    const adjustments = sum(data.stockMovements.filter((m) => m.type === 'adjustment' && inMonth(m.date)), (m) => -m.value);
    const day = Number(today.slice(8, 10));
    const days = Number(app.date.endOfMonth(today).slice(8, 10));
    const overhead = half((9500000 * day) / days) + half((2800000 * day) / days) + half((1900000 * day) / days);
    expect(pnl.revenue).toBe(sum(live, net) + sum(certified, (i) => i.thisGross));
    expect(pnl.directCost).toBe(sum(live, (i) => i.cogs) + sum(costs, (x) => x.amount) + adjustments);
    expect(pnl.overhead).toBe(overhead);
    expect(pnl.netProfit).toBe(pnl.revenue - pnl.directCost - overhead);
    expect(pnl.outputVat).toBe(sum(live, (i) => i.totals.vat) + sum(certified, (i) => i.vat));
    // Earlier months sit at the magnitudes of the brief (≈ 157,000 OMR of revenue a month) and the division is profitable.
    const lastMonthEnd = app.date.addDays(monthStart, -1);
    const prior = ledger.profitAndLoss(ledger.useLedger.getState().entries, { sector: 'construction', from: app.date.startOfMonth(lastMonthEnd), to: lastMonthEnd });
    expect(prior.revenue).toBeGreaterThan(100_000_000);
    expect(prior.revenue).toBeLessThan(200_000_000);
    const history = ledger.profitAndLoss(ledger.useLedger.getState().entries, { sector: 'construction', to: lastMonthEnd });
    expect(history.revenue / 23).toBeGreaterThan(130_000_000);
    expect(history.revenue / 23).toBeLessThan(175_000_000);
    expect(history.grossMarginPct).toBeGreaterThan(12);
    expect(history.netMarginPct).toBeGreaterThan(3);
    expect(history.netMarginPct).toBeLessThan(20);
  });

  it('seeds a plausible, verifiable slice of audit history', () => {
    const entries = app.audit.useAudit.getState().entries.filter((e) => e.workspace === 'construction');
    expect(entries.length).toBeGreaterThanOrEqual(12);
    expect(entries.length).toBeLessThanOrEqual(40);
    expect(app.audit.verifyAuditChain().valid).toBe(true);
    for (const e of entries) {
      expect(STAFF).toContain(e.actorId);
      expect(e.at <= new Date().toISOString()).toBe(true);
      expect(ARABIC.test(e.summary_ar) && !ARABIC.test(e.summary_en)).toBe(true);
      expect(e.entityId).toBeTruthy();
    }
    // Approvals and voids were made by the manager, never by department staff.
    for (const e of entries.filter((x) => x.action === 'approve' || x.action === 'void' || (x.action === 'reject' && x.entity !== 'quotation'))) {
      expect(e.actorRole, e.summary_en).toBe('construction_manager');
    }
    expect(entries.some((e) => e.meta?.creditOverride === true)).toBe(true);
    expect([...entries].sort((a, b) => a.at.localeCompare(b.at)).map((e) => e.seq)).toEqual(entries.map((e) => e.seq));
  });
});

describe('S6. aging and credit reconcile with the documents', () => {
  it('receivables, payables and credit positions', () => {
    const c = app.construction;
    const balance = (i: SalesInvoice) => (i.status === 'void' ? 0 : i.totals.total - i.paidAmount);
    const ar = c.receivablesAging(data);
    expect(ar.totals.total).toBe(sum(data.invoices, balance));
    expect(ar.totals.current + ar.totals.d1_30 + ar.totals.d31_60 + ar.totals.d61_90 + ar.totals.d90plus).toBe(ar.totals.total);
    expect(ar.totals.overdue).toBe(ar.totals.total - ar.totals.current);
    expect(ar.totals.overdue).toBe(sum(data.invoices.filter((i) => i.dueDate < today), balance));
    for (const row of ar.rows) {
      expect(row.total).toBe(c.customerBalance(data, row.customer.id));
      expect(row.customer.type).toBe('credit'); // cash customers never owe
    }
    expect(sum(ar.rows, (r) => r.total)).toBe(ar.totals.total);
    // A spread across the buckets, as the brief asks.
    expect([ar.totals.current, ar.totals.d1_30, ar.totals.d31_60, ar.totals.d61_90, ar.totals.d90plus].filter((v) => v > 0).length).toBeGreaterThanOrEqual(4);

    const ap = c.payablesAging(data);
    expect(ap.totals.total).toBe(sum(data.supplierBills, (b) => b.total - b.paidAmount));
    expect(ap.totals.current + ap.totals.d1_30 + ap.totals.d31_60 + ap.totals.d61_90 + ap.totals.d90plus).toBe(ap.totals.total);
    for (const row of ap.rows) expect(row.total).toBe(c.supplierBalance(data, row.supplier.id));
    expect([ap.totals.current, ap.totals.d1_30, ap.totals.d31_60, ap.totals.d61_90, ap.totals.d90plus].filter((v) => v > 0).length).toBeGreaterThanOrEqual(4);

    for (const customer of data.customers) {
      const receivables = sum(data.invoices.filter((i) => i.customerId === customer.id), balance);
      let open = 0;
      for (const order of data.salesOrders.filter((o) => o.customerId === customer.id && o.status !== 'cancelled' && o.status !== 'closed')) {
        const taxable = sum(order.lines.filter((l) => l.vatable), (l) => half(l.unitPrice * (l.qty - l.invoicedQty)) - pctOf(half(l.unitPrice * (l.qty - l.invoicedQty)), l.discountPct));
        open += taxable + pctOf(taxable, 5);
      }
      const status = c.customerCreditStatus(data, customer.id);
      expect([status.receivables, status.openOrders, status.used], customer.name_en).toEqual([receivables, open, receivables + open]);
      expect(status.limit).toBe(customer.type === 'credit' ? customer.creditLimit : 0);
      if (customer.type === 'cash') expect(receivables).toBe(0);
    }
    const dashboard = c.divisionDashboard(data);
    expect(dashboard.receivables).toEqual({ total: ar.totals.total, overdue: ar.totals.overdue });
    expect(dashboard.payables).toEqual({ total: ap.totals.total, overdue: ap.totals.overdue });
    // A submitted certificate is not owed until the client's engineer certifies it.
    expect(dashboard.certificatesOutstanding).toBe(sum(data.ipcs.filter((i) => i.certifiedDate), (i) => i.totalReceivable - i.paidAmount));
    expect(dashboard.stock.total).toBe(c.stockValuation(data).total);
  });
});

describe('S7. every demo state the brief asks for exists', () => {
  it('trading and procurement', () => {
    const c = app.construction;
    expect(data.skus).toHaveLength(48);
    expect(new Set(data.skus.map((s) => s.category)).size).toBe(9);
    for (const category of c.SKU_CATEGORIES) expect(data.skus.filter((s) => s.category === category).length, category).toBeGreaterThanOrEqual(4);
    const cement = data.skus.find((s) => s.code === 'CEM-OPC-50')!;
    const rebar = data.skus.find((s) => s.code === 'STL-RB-12')!;
    expect(cement).toMatchObject({ baseUnit: 'bag', retailPrice: 1450, units: [{ unit: 'ton', factor: 20 }, expect.objectContaining({ unit: 'pallet', factor: 40 })] });
    expect(rebar).toMatchObject({ baseUnit: 'bar', retailPrice: 2600, units: [{ unit: 'ton', factor: 93.75 }] });
    expect(c.unitPriceFor(rebar, 'ton', 'retail')).toBe(243750); // ≈ 245.000 per ton
    expect(data.skus.find((s) => s.code === 'AGG-SND-W')).toMatchObject({ baseUnit: 'm3', retailPrice: 4500, units: [{ unit: 'trip', factor: 20 }] });
    expect(data.skus.find((s) => s.code === 'BLK-H8')!.retailPrice).toBe(210);
    expect(data.skus.find((s) => s.code === 'PNT-EMU-18')!.retailPrice).toBe(14500);
    expect(data.skus.find((s) => s.code === 'CEM-SRC-50')!.retailPrice).toBe(1650);
    const low = c.lowStockSkus(data);
    expect(low.length).toBeGreaterThanOrEqual(5);
    expect(low.length).toBeLessThanOrEqual(7);
    expect(c.stockValuation(data).lowStockCount).toBe(low.length);
    expect(low.every((r) => r.bestOffer !== undefined && r.shortfall > 0)).toBe(true);

    const customers = data.customers.filter((x) => !x.walkIn);
    expect(customers.length).toBeGreaterThanOrEqual(10);
    expect(customers.length).toBeLessThanOrEqual(12);
    const credit = customers.filter((x) => x.type === 'credit');
    expect(credit.length).toBeGreaterThanOrEqual(6);
    expect(credit.every((x) => x.creditLimit > 0 && x.paymentTermsDays > 0 && !!x.cr && x.priceTier === 'wholesale')).toBe(true);
    expect(credit.filter((x) => x.vatin).length).toBeGreaterThanOrEqual(4); // VAT-registered companies carry their VATIN
    expect(customers.some((x) => x.type === 'cash')).toBe(true);
    // One account is close to its limit: its pending quotation cannot be accepted without the manager.
    const near = credit.map((x) => ({ x, s: c.customerCreditStatus(data, x.id) })).filter(({ s }) => s.usagePct >= 85 && s.usagePct < 100);
    expect(near).toHaveLength(1);
    const pending = data.quotations.find((q) => q.customerId === near[0]!.x.id && c.quotationStatus(q) === 'sent')!;
    expect(c.customerCreditStatus(data, near[0]!.x.id, pending.totals.total).wouldExceed).toBe(true);
    app.auth.login('construction', 'CN-2002', 'Sales@2026');
    expect(c.acceptQuotation(pending.id, { lpoNumber: 'QCS-PO-0999' })).toEqual({ ok: false, error: 'credit_limit_exceeded' });
    expect(c.acceptQuotation(pending.id, { lpoNumber: 'QCS-PO-0999' }, { managerPin: '4263' }).ok).toBe(true);

    expect(data.suppliers.length).toBeGreaterThanOrEqual(7);
    expect(data.suppliers.length).toBeLessThanOrEqual(8);
    for (const sku of data.skus) {
      const comparison = c.supplierPriceComparison(data, sku.id)!;
      expect(comparison.offers.length, sku.code).toBeGreaterThanOrEqual(2); // overlapping price lists
      expect(comparison.offers.filter((o) => o.isFastest)).toHaveLength(1);
      expect(comparison.bestPrice!.unitCost).toBe(Math.min(...comparison.offers.map((o) => o.unitCost)));
    }
    expect(data.skus.filter((s) => { const x = c.supplierPriceComparison(data, s.id)!; return x.bestPrice!.supplier.id !== x.fastest!.supplier.id; }).length).toBeGreaterThan(5);

    const quotes = data.quotations.map((q) => c.quotationStatus(q));
    expect(data.quotations.length).toBeGreaterThanOrEqual(9);
    for (const status of ['draft', 'sent', 'accepted', 'rejected', 'expired']) expect(quotes, status).toContain(status);
    const recent = (d: string) => d >= app.date.addDays(today, -30);
    expect(data.salesOrders.filter((o) => recent(o.date)).length).toBeGreaterThanOrEqual(12);
    for (const status of ['open', 'partially_delivered', 'delivered', 'closed', 'cancelled']) expect(data.salesOrders.map((o) => o.status), status).toContain(status);
    expect(data.salesOrders.filter((o) => o.status === 'open' && o.lpoNumber).length).toBeGreaterThanOrEqual(3); // LPOs awaiting delivery
    expect(c.pendingCustomerLpos(data).filter((r) => r.stage === 'awaiting_invoice').length).toBeGreaterThanOrEqual(1);
    expect(data.challans.length).toBeGreaterThanOrEqual(20);
    const orderInvoices = data.invoices.filter((i) => i.kind === 'order');
    expect(orderInvoices.length).toBeGreaterThanOrEqual(20);
    expect(orderInvoices.length).toBeLessThanOrEqual(30);
    for (const type of ['cash', 'credit']) expect(orderInvoices.map((i) => i.paymentType)).toContain(type);
    for (const status of ['unpaid', 'partially_paid', 'paid']) expect(orderInvoices.map((i) => i.status)).toContain(status);
    expect(data.invoices.some((i) => i.status === 'void')).toBe(true);
    for (let day = 0; day <= 14; day++) {
      const sales = data.invoices.filter((i) => i.kind === 'counter' && i.status !== 'void' && i.date === app.date.addDays(today, -day));
      expect(sales.length, `counter sales ${day} day(s) ago`).toBeGreaterThanOrEqual(3);
    }
    expect(c.dailySales(data, 15).every((d) => d.counter > 0)).toBe(true);

    const po = (status: string) => data.purchaseOrders.filter((o) => o.status === status);
    expect(po('pending_approval')).toHaveLength(2);
    expect(po('approved')).toHaveLength(2);
    expect(po('partially_received')).toHaveLength(1);
    expect(po('draft').length).toBeGreaterThanOrEqual(1);
    expect(po('received').length).toBeGreaterThanOrEqual(5);
    expect(po('cancelled').some((o) => o.rejectedBy === 'CN-2001' && o.rejectionReason)).toBe(true);
    expect(data.grns.length).toBe(data.supplierBills.length);
    for (const status of ['unpaid', 'partially_paid', 'paid']) expect(data.supplierBills.map((b) => b.status)).toContain(status);
  });

  it('contracting and progress billing', () => {
    const c = app.construction;
    const villa = data.projects.find((p) => p.type === 'villa')!;
    const commercial = data.projects.find((p) => p.type === 'commercial')!;
    const boundary = data.projects.find((p) => p.status === 'completed')!;
    expect(data.projects).toHaveLength(4);
    expect(data.projects.map((p) => p.status).sort()).toEqual(['active', 'active', 'completed', 'planning']);

    expect(villa).toMatchObject({ status: 'active', contractValue: 86500000, advancePct: 10, advanceRecoveryPct: 10, retentionPct: 10, retentionCapPct: 5, dlpMonths: 12, wilayat_en: 'Sur' });
    const villaBoq = data.boqItems.filter((b) => b.projectId === villa.id);
    expect(villaBoq.length).toBeGreaterThanOrEqual(20);
    expect(new Set(villaBoq.map((b) => b.section_en)).size).toBeGreaterThanOrEqual(6);
    expect(villaBoq.every((b) => b.budget.material + b.budget.labor + b.budget.equipment + b.budget.subcontract > 0)).toBe(true);
    const villaSummary = c.projectSummary(data, villa)!;
    expect(villaSummary.progressPct).toBeGreaterThan(52);
    expect(villaSummary.progressPct).toBeLessThan(58);
    const villaIpcs = data.ipcs.filter((i) => i.projectId === villa.id).sort((a, b) => a.seq - b.seq);
    expect(villaIpcs.map((i) => i.status)).toEqual(['paid', 'paid', 'certified', 'submitted']);
    expect(villaIpcs[2]!.retentionCapped).toBe(true);
    expect(villaSummary.uncertifiedWork).toBeGreaterThan(0); // IPC 4 is submitted, not yet certified
    const variations = (id: string) => data.variations.filter((v) => v.projectId === id).map((v) => v.status);
    expect(variations(villa.id)).toEqual(expect.arrayContaining(['approved', 'proposed', 'rejected']));
    expect(villaSummary.revisedContractValue).toBe(86500000 + sum(data.variations.filter((v) => v.projectId === villa.id && v.status === 'approved'), (v) => v.amount));
    const reqs = data.requisitions.filter((r) => r.projectId === villa.id);
    for (const status of ['submitted', 'approved', 'rejected', 'issued', 'partially_issued', 'cancelled']) expect(reqs.map((r) => r.status), status).toContain(status);
    expect(reqs.filter((r) => r.status === 'submitted')).toHaveLength(2);
    expect(reqs.filter((r) => r.status === 'approved')).toHaveLength(1);
    const logs = data.siteLogs.filter((l) => l.projectId === villa.id).map((l) => l.date).sort();
    expect(logs.length).toBeGreaterThanOrEqual(17);
    // Up to yesterday — or the day before when yesterday was a Friday (no site work).
    const lastWorkingDay = app.date.addDays(today, app.date.omanWeekday(app.date.addDays(today, -1)) === 5 ? -2 : -1);
    expect(logs[0]! <= app.date.addDays(today, -20) && logs.at(-1) === lastWorkingDay).toBe(true);
    expect(logs.every((d) => app.date.omanWeekday(d) !== 5)).toBe(true);
    expect(data.equipmentAllocations.filter((a) => a.projectId === villa.id && a.status === 'active').length).toBeGreaterThanOrEqual(2);
    expect(data.equipmentAllocations.some((a) => a.status === 'requested')).toBe(true);
    const swos = data.subcontractOrders.filter((o) => o.projectId === villa.id);
    expect(swos.length).toBeGreaterThanOrEqual(3);
    expect(swos.filter((o) => data.subcontractPayments.some((x) => x.orderId === o.id)).length).toBeGreaterThanOrEqual(3);
    const alerts = c.budgetAlerts(data);
    expect(alerts.filter((a) => a.project.id === villa.id && a.level === 'item' && a.kind === 'over_budget').length).toBeGreaterThanOrEqual(2);
    expect(alerts.some((a) => a.kind === 'ahead_of_progress')).toBe(true);

    expect(commercial).toMatchObject({ status: 'active', contractValue: 412000000 });
    const commercialSummary = c.projectSummary(data, commercial)!;
    expect(commercialSummary.progressPct).toBeGreaterThan(26);
    expect(commercialSummary.progressPct).toBeLessThan(33);
    expect(data.ipcs.filter((i) => i.projectId === commercial.id)).toHaveLength(3);
    expect(data.boqItems.filter((b) => b.projectId === commercial.id).length).toBeGreaterThanOrEqual(12);

    expect(boundary.practicalCompletionDate! < today).toBe(true);
    expect(c.dlpEndDate(boundary)! < today).toBe(true); // its DLP has ended
    const retention = c.retentionLedger(data, boundary)!;
    expect(retention.released).toBe(retention.held / 2);
    expect(retention.balance).toBeGreaterThan(0);
    // The second half is due now: "Release retention" can be shown on a fresh device.
    expect(retention.nextRelease).toMatchObject({ kind: 'dlp_end', status: 'due', amount: retention.balance });
    expect(c.weightedProgress(data, boundary.id)).toBe(100);

    const types = new Set(data.equipment.map((e) => e.type));
    for (const type of ['excavator', 'loader', 'mixer', 'lighting', 'compactor', 'scaffolding', 'vehicle']) expect(types.has(type as never), type).toBe(true);
    expect(data.equipment.some((e) => e.ownership === 'rented' && e.rentedFrom)).toBe(true);
    for (const status of ['available', 'allocated', 'maintenance']) expect(data.equipment.map((e) => e.status)).toContain(status);
  });
});

describe('S8. bilingual data', () => {
  it('every Arabic field holds Arabic script and every English field does not; nothing is blank', () => {
    const problems: string[] = [];
    let pairs = 0;
    walk(data, (key, value, path, parent) => {
      if (typeof value !== 'string') return;
      if (key.endsWith('_ar')) {
        pairs += 1;
        if (!value.trim() || !ARABIC.test(value)) problems.push(`${path} = "${value}"`);
        if (typeof parent[`${key.slice(0, -3)}_en`] !== 'string') problems.push(`${path} has no English twin`);
      }
      if (key.endsWith('_en')) {
        if (!value.trim() || ARABIC.test(value)) problems.push(`${path} = "${value}"`);
        if (typeof parent[`${key.slice(0, -3)}_ar`] !== 'string') problems.push(`${path} has no Arabic twin`);
      }
    });
    expect(problems).toEqual([]);
    expect(pairs).toBeGreaterThan(1200);
    // Omani phone numbers and C.R. numbers look the part.
    for (const party of [...data.customers.filter((x) => !x.walkIn), ...data.suppliers, ...data.subcontractors]) expect(party.phone).toMatch(/^\+968 \d{4} \d{4}$/);
  });
});

describe('S9. dates', () => {
  it('nothing is in the future except what is planned, and nothing is older than the oldest project', () => {
    const now = new Date().toISOString();
    const planned = new Set(['validUntil', 'dueDate', 'expectedDate', 'neededBy', 'handoverDate', 'plannedTo', 'from', 'startDate']);
    const oldest = data.projects.map((p) => p.createdAt.slice(0, 10)).sort()[0]!;
    const bad: string[] = [];
    let dates = 0;
    walk(data, (key, value, path) => {
      if (typeof value !== 'string') return;
      if (/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value)) {
        dates += 1;
        if (value > now || (value.slice(0, 10) < app.date.addDays(oldest, -10) && !value.startsWith('1970'))) bad.push(`${path} = ${value}`);
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        dates += 1;
        if (value > today && !planned.has(key)) bad.push(`${path} = ${value}`);
        if (value < app.date.addDays(oldest, -10) || value > app.date.addDays(today, 400)) bad.push(`${path} = ${value}`);
      }
    });
    expect(bad).toEqual([]);
    expect(dates).toBeGreaterThan(3000);
    expect(app.construction.getConstruction().seededOn).toBe(today);
  });

  it('the whole data set moves with the calendar: seeded a year of weeks later, every date is 364 days later', async () => {
    const { buildSeed } = app.construction;
    vi.useFakeTimers();
    const base = Date.UTC(2027, 3, 14, 9, 30); // a Wednesday, 13:30 in Oman
    vi.setSystemTime(new Date(base));
    const a = buildSeed();
    const todayA = app.date.todayISO();
    vi.setSystemTime(new Date(base + 364 * 86_400_000));
    const b = buildSeed();
    const todayB = app.date.todayISO();
    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
    expect(app.date.daysBetween(todayA, todayB)).toBe(364);
    // Replace every date by its distance from "today" and drop the year out of document numbers.
    const normalise = (bundle: typeof a, t: string) =>
      JSON.stringify(bundle.data, (_key, value: unknown) => {
        if (typeof value !== 'string') return value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `D${app.date.daysBetween(t, value)}`;
        if (/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value)) return `T${Math.round((Date.parse(value) - Date.parse(`${t}T00:00:00Z`)) / 60000)}`;
        return value
          .replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => `D${app.date.daysBetween(t, d)}`)
          .replace(/\b(20\d\d)(\d\d)(\d\d)\b/g, (_all, y: string, m: string, d: string) => `D${app.date.daysBetween(t, `${y}-${m}-${d}`)}`)
          .replace(/\b20\d\d-/g, 'YYYY-')
          .replace(/-\d{5}\b|-\d{3}\b/g, '-N');
      });
    const first = normalise(a, todayA);
    const second = normalise(b, todayB);
    expect(first).toContain('"date":"D-1"');
    expect(first).not.toMatch(/20\d\d-\d\d-\d\d/);
    expect(second.length).toBe(first.length);
    expect(second === first).toBe(true);
    // And the seed sources carry no literal calendar dates.
    const sources = import.meta.glob(['../seed.ts', '../seed/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(4);
    for (const [file, text] of Object.entries(sources)) expect(text.match(/['"`]20\d\d-\d\d-\d\d/g), file).toBeNull();
  });
});

describe('S10/11/12. storage: budget, idempotent seeding, rehydration', () => {
  it('stays within the persistence budget', () => {
    const stored = localStorage.getItem('darwas:v1:construction')!;
    expect(stored.length).toBeLessThan(1_000_000); // "well under 1.5 MB"
    expect(new Blob([stored]).size).toBeLessThan(1_500_000); // Arabic text counted in UTF-8 bytes too
    const parsed = JSON.parse(stored) as { state: ConstructionData; version: number };
    expect(parsed.version).toBe(1);
    expect(JSON.stringify(parsed.state)).toBe(JSON.stringify(data));
  });

  it('seeding again — same storage, new tab — duplicates nothing and loses nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    localStorage.clear();
    const first = await boot();
    const snapshot = JSON.stringify(first.construction.getConstruction());
    const ledgerCount = first.ledger.useLedger.getState().entries.length;
    const ledgerKeys = [...first.ledger.useLedger.getState().seededKeys];
    const auditCount = first.audit.useAudit.getState().entries.length;
    const counters = JSON.stringify(first.numbering.useNumbering.getState().counters);
    expect(ledgerKeys).toEqual(['construction-baseline', 'construction-current']);

    for (let i = 0; i < 2; i++) {
      const again = await boot();
      expect(again.construction.useConstruction).not.toBe(first.construction.useConstruction);
      expect(JSON.stringify(again.construction.getConstruction())).toBe(snapshot);
      expect(again.ledger.useLedger.getState().entries).toHaveLength(ledgerCount);
      expect(again.ledger.useLedger.getState().seededKeys).toEqual(ledgerKeys);
      expect(again.audit.useAudit.getState().entries).toHaveLength(auditCount);
      expect(JSON.stringify(again.numbering.useNumbering.getState().counters)).toBe(counters);
      expect(again.audit.verifyAuditChain().valid).toBe(true);
    }

    // The data set alone is lost (e.g. a schema bump): it is rebuilt, the ledger and audit trail are not posted twice.
    localStorage.removeItem('darwas:v1:construction');
    const rebuilt = await boot();
    expect(JSON.stringify(rebuilt.construction.getConstruction())).toBe(snapshot);
    expect(rebuilt.ledger.useLedger.getState().entries).toHaveLength(ledgerCount);
    expect(rebuilt.audit.useAudit.getState().entries).toHaveLength(auditCount);
    expect(JSON.stringify(rebuilt.numbering.useNumbering.getState().counters)).toBe(counters);

    // The ledger alone is lost: it is re-seeded once, to the same postings.
    const amounts = (b: Boot) => b.ledger.useLedger.getState().entries.map((e) => [e.date, e.category, e.amount, e.vat, e.ref ?? '']);
    const before = JSON.stringify(amounts(rebuilt));
    localStorage.removeItem('darwas:v1:ledger');
    const reposted = await boot();
    expect(JSON.stringify(amounts(reposted))).toBe(before);
    expect(JSON.stringify(reposted.construction.getConstruction())).toBe(snapshot);
  });

  it('rehydrates every record and carries on working: stock, numbers, ledger and audit continue', async () => {
    const { construction: c, auth } = app;
    expect(auth.login('construction', 'CN-2002', 'Sales@2026').ok).toBe(true);
    const cement = data.skus.find((s) => s.code === 'CEM-SRC-50')!;
    const sale = c.counterSale({ lines: [{ skuId: cement.id, unit: 'bag', qty: 4 }], payment: { method: 'cash' } });
    expect(sale.ok).toBe(true);
    const snapshot = JSON.stringify(c.getConstruction());
    const ledgerCount = app.ledger.useLedger.getState().entries.length;
    const auditCount = app.audit.useAudit.getState().entries.length;

    const next = await boot();
    const restored = next.construction.getConstruction();
    expect(JSON.stringify(restored)).toBe(snapshot);
    expect(restored.skus.find((s) => s.id === cement.id)!.stockQty).toBe(cement.stockQty - 4);
    expect(next.ledger.useLedger.getState().entries).toHaveLength(ledgerCount);
    expect(next.audit.useAudit.getState().entries).toHaveLength(auditCount);
    // The session survives the reload, and the next invoice continues the sequence.
    const second = next.construction.counterSale({ lines: [{ skuId: cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } });
    expect(second.ok && sale.ok && Number(second.value.number.split('-')[2])).toBe(sale.ok ? Number(sale.value.number.split('-')[2]) + 1 : -1);
    expect(next.ledger.useLedger.getState().entries).toHaveLength(ledgerCount + 2);
    expect(next.audit.useAudit.getState().entries).toHaveLength(auditCount + 1);
    expect(next.audit.verifyAuditChain().valid).toBe(true);
    // Selectors work on rehydrated (plain JSON) data exactly as on the live objects.
    expect(next.construction.stockValuation(restored).total).toBe(c.stockValuation(JSON.parse(snapshot) as ConstructionData).total);
    expect(next.construction.divisionDashboard(next.construction.getConstruction()).activeProjects).toHaveLength(2);
  });
});
