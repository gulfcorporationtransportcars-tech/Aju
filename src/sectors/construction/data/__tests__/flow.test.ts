import { beforeEach, describe, expect, it } from 'vitest';
import { useAudit, verifyAuditChain } from '@/core/audit';
import { addDays, addMonths, todayISO } from '@/core/date';
import { profitAndLoss } from '@/core/ledger';
import { omr } from '@/core/money';
import type { Result } from '@/core/types';
import * as store from '../store';
import { LEDGER, isCertified, progressTrend, type ConstructionData } from '../index';
import { PROJECT_TERMS, as, auditCount, ledger, resetAll } from './helpers';

/** Store exports that are not business actions. */
const NOT_ACTIONS = new Set(['useConstruction', 'getConstruction', 'resetConstructionData', 'findSkuByBarcode']);
const NOT_MONEY = new Set([
  'qty', 'baseQty', 'factor', 'stockQty', 'minStock', 'reorderQty', 'balanceAfter', 'deliveredQty', 'invoicedQty', 'receivedQty',
  'issuedQty', 'minOrderQty', 'leadTimeDays', 'paymentTermsDays', 'quantity', 'progressPct', 'completionPct', 'previousPct',
  'cumulativePct', 'discountPct', 'ratePct', 'vatRatePct', 'advancePct', 'advanceRecoveryPct', 'retentionPct', 'retentionCapPct',
  'dlpMonths', 'count', 'hours', 'seq', 'sort', 'stockBefore', 'stockAfter',
]);

const called = new Set<string>();
let succeeded = 0;

/**
 * The store, instrumented: every action call is recorded, and it must write exactly one audit entry when it
 * succeeds and none when it is refused.
 */
const api = new Proxy(store, {
  get(target, name: string) {
    const member = (target as Record<string, unknown>)[name];
    if (typeof member !== 'function' || NOT_ACTIONS.has(name)) return member;
    return (...args: unknown[]) => {
      called.add(name);
      const before = auditCount();
      const result = (member as (...a: unknown[]) => Result<unknown, string>)(...args);
      expect(auditCount(), `audit entries written by ${name}`).toBe(before + (result.ok ? 1 : 0));
      if (result.ok) succeeded += 1;
      return result;
    };
  },
});

function must<T>(result: Result<T, string>): T {
  if (!result.ok) throw new Error(`unexpected refusal: ${result.error}`);
  return result.value;
}
const refused = (result: Result<unknown, string>): string => (result.ok ? 'ok' : result.error);
const data = (): ConstructionData => store.getConstruction();
const sum = (ref: string, category?: string) => {
  const entries = ledger().filter((e) => e.ref === ref && (!category || e.category === category));
  return { amount: entries.reduce((s, e) => s + e.amount, 0), vat: entries.reduce((s, e) => s + e.vat, 0) };
};

describe('end-to-end: one working month through every action', () => {
  beforeEach(() => {
    resetAll();
    called.clear();
    succeeded = 0;
  });

  it('keeps stock, job cost, ledger and audit trail consistent', () => {
    const today = todayISO();

    /* ------------------------------ set-up (manager) ------------------------------ */
    as('mgr');
    const cement = must(api.addSku({ code: 'CEM-OPC-50', name_en: 'OPC cement', name_ar: 'أسمنت', category: 'cement', baseUnit: 'bag', units: [{ unit: 'ton', factor: 20 }], retailPrice: omr(1.45), wholesalePrice: omr(1.38), cost: omr(1.27), openingQty: 2000, minStock: 500, reorderQty: 1000 }));
    const rebar = must(api.addSku({ code: 'STL-RB-12', name_en: 'Rebar 12 mm', name_ar: 'حديد 12 ملم', category: 'steel', baseUnit: 'bar', units: [{ unit: 'ton', factor: 93.75 }], retailPrice: omr(2.6), wholesalePrice: omr(2.48), cost: omr(2.3), openingQty: 900, minStock: 300, reorderQty: 750 }));
    must(api.updateSku(cement.id, { retailPrice: omr(1.455), bin: 'A-01' }));
    const customer = must(api.addCustomer({ name_en: 'Sur Contracting', name_ar: 'صور للمقاولات', address_en: 'Sur', address_ar: 'صور', type: 'credit', priceTier: 'wholesale', phone: '1', creditLimit: omr(20000), paymentTermsDays: 30 }));
    must(api.updateCustomer(customer.id, { contactName: 'Hamad' }));
    const supplier = must(api.addSupplier({ name_en: 'Cement Est.', name_ar: 'مؤسسة الأسمنت', address_en: 'Muscat', address_ar: 'مسقط', phone: '2', vatRegistered: true, paymentTermsDays: 30, categories: ['cement', 'steel'], leadTimeDays: 2 }));
    must(api.updateSupplier(supplier.id, { leadTimeDays: 3 }));
    must(api.setSupplierPrice({ supplierId: supplier.id, skuId: cement.id, unitCost: omr(1.31) }));
    must(api.setSupplierPrice({ supplierId: supplier.id, skuId: rebar.id, unitCost: omr(2.35) }));
    must(api.removeSupplierPrice(supplier.id, rebar.id));
    const mixer = must(api.addEquipment({ code: 'EQ-1', name_en: 'Mixer', name_ar: 'خلاطة', type: 'mixer', ownership: 'owned', dailyRate: omr(6) }));
    must(api.updateEquipment(mixer.id, { dailyRate: omr(6.5) }));
    must(api.setEquipmentStatus(mixer.id, 'maintenance'));
    must(api.setEquipmentStatus(mixer.id, 'available'));
    const sub = must(api.addSubcontractor({ name_en: 'Gulf Aluminium', name_ar: 'ألمنيوم الخليج', trade_en: 'Aluminium', trade_ar: 'الألمنيوم', phone: '3', vatRegistered: true }));
    must(api.updateSubcontractor(sub.id, { contactName: 'Nabil' }));
    const project = must(api.createProject({ ...PROJECT_TERMS, contractValue: omr(50000), status: 'planning' }));
    must(api.updateProject(project.id, { clientPhone: '+968 9911 0000' }));
    must(api.setProjectStatus(project.id, 'active'));
    const boqA = must(api.addBoqItem(project.id, { code: 'A', section_en: 'Structure', section_ar: 'الهيكل', description_en: 'Frame', description_ar: 'الهيكل الخرساني', unit: 'ls', quantity: 1, rate: omr(30000), budget: { material: omr(15000), labor: omr(6000), equipment: omr(1500), subcontract: 0 } }));
    const boqB = must(api.addBoqItem(project.id, { code: 'B', section_en: 'Finishes', section_ar: 'التشطيبات', description_en: 'Windows', description_ar: 'النوافذ', unit: 'm2', quantity: 100, rate: omr(190), budget: { material: 0, labor: 0, equipment: 0, subcontract: omr(16000) } }));
    must(api.updateBoqItem(boqB.id, { rate: omr(200) }));

    /* ------------------------------------ sales ----------------------------------- */
    as('store');
    const writeOff = must(api.adjustStock(cement.id, -8, 'damaged', 'Torn bags'));
    as('sales');
    const quotation = must(api.createQuotation({ customerId: customer.id, validUntil: addDays(today, 10), lines: [{ skuId: cement.id, unit: 'ton', qty: 30 }] }));
    must(api.updateQuotation(quotation.id, { lines: [{ skuId: cement.id, unit: 'ton', qty: 30 }, { skuId: rebar.id, unit: 'ton', qty: 4, discountPct: 2.5 }] }));
    must(api.sendQuotation(quotation.id));
    const order = must(api.acceptQuotation(quotation.id, { lpoNumber: 'LPO-1' }));
    const lost = must(api.createQuotation({ customerId: customer.id, validUntil: today, lines: [{ skuId: rebar.id, unit: 'bar', qty: 50 }] }));
    must(api.rejectQuotation(lost.id, 'Too expensive'));
    const spare = must(api.createSalesOrder({ customerId: customer.id, lpoNumber: 'LPO-2', lines: [{ skuId: rebar.id, unit: 'ton', qty: 1 }] }));
    must(api.cancelSalesOrder(spare.id, 'Duplicate LPO'));
    as('store');
    must(api.createDeliveryChallan(order.id, [{ lineId: order.lines[0]!.id, qty: 20 }, { lineId: order.lines[1]!.id, qty: 4 }], { vehiclePlate: '1 A', driverName: 'D', receiverName: 'R' }));
    expect(refused(api.createDeliveryChallan(order.id, [{ lineId: order.lines[0]!.id, qty: 11 }], { vehiclePlate: '1 A', driverName: 'D', receiverName: 'R' }))).toBe('exceeds_ordered');
    as('sales');
    const invoice = must(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }));
    expect(refused(api.createInvoiceFromOrder(order.id, { paymentType: 'credit' }))).toBe('nothing_to_invoice');
    must(api.recordCustomerPayment(invoice.id, { amount: omr(500), method: 'bank_transfer' }));
    expect(refused(api.recordCustomerPayment(invoice.id, { amount: invoice.totals.total, method: 'cash' }))).toBe('overpayment');
    must(api.closeSalesOrder(order.id));
    const counter = must(api.counterSale({ lines: [{ skuId: cement.id, unit: 'bag', qty: 37 }, { skuId: rebar.id, unit: 'bar', qty: 13 }], payment: { method: 'cash', tendered: omr(100) } }));
    const mistake = must(api.counterSale({ lines: [{ skuId: rebar.id, unit: 'bar', qty: 7 }], payment: { method: 'card' } }));
    as('mgr');
    must(api.voidInvoice(mistake.id, 'Rung up twice'));

    /* --------------------------------- procurement -------------------------------- */
    as('proc');
    const po = must(api.createPurchaseOrder({ supplierId: supplier.id, expectedDate: addDays(today, 2), lines: [{ skuId: cement.id, unit: 'ton', qty: 40 }] }));
    must(api.updatePurchaseOrder(po.id, { lines: [{ skuId: cement.id, unit: 'ton', qty: 40 }, { skuId: rebar.id, unit: 'ton', qty: 3, unitCost: omr(221.333) }] }));
    must(api.submitPurchaseOrder(po.id));
    as('mgr');
    const approved = must(api.approvePurchaseOrder(po.id));
    as('store');
    const grn = must(api.receiveGoods(po.id, [{ lineId: approved.lines[0]!.id, qty: 25 }, { lineId: approved.lines[1]!.id, qty: 3 }], { supplierInvoiceNo: 'INV-77' }));
    expect(refused(api.receiveGoods(po.id, [{ lineId: approved.lines[0]!.id, qty: 16 }], { supplierInvoiceNo: 'INV-78' }))).toBe('exceeds_outstanding');
    as('proc');
    must(api.closePurchaseOrder(po.id, 'Supplier short of stock'));
    must(api.recordSupplierPayment(grn.billId, { amount: omr(1000), method: 'bank_transfer' }));
    const refusedPo = must(api.createPurchaseOrder({ supplierId: supplier.id, expectedDate: today, lines: [{ skuId: rebar.id, unit: 'ton', qty: 1 }] }));
    must(api.submitPurchaseOrder(refusedPo.id));
    const dropped = must(api.createPurchaseOrder({ supplierId: supplier.id, expectedDate: today, lines: [{ skuId: rebar.id, unit: 'ton', qty: 2 }] }));
    must(api.cancelPurchaseOrder(dropped.id, 'Not needed'));
    as('mgr');
    must(api.rejectPurchaseOrder(refusedPo.id, 'Requote'));

    /* ------------------------------- site operations ------------------------------ */
    as('site');
    const mr = must(api.createRequisition({ projectId: project.id, boqItemId: boqA.id, neededBy: addDays(today, 1), lines: [{ skuId: cement.id, qty: 5, unit: 'ton' }, { skuId: rebar.id, qty: 1.5, unit: 'ton' }] }));
    const unwanted = must(api.createRequisition({ projectId: project.id, neededBy: today, lines: [{ skuId: cement.id, qty: 1 }] }));
    const withdrawn = must(api.createRequisition({ projectId: project.id, neededBy: today, lines: [{ skuId: cement.id, qty: 2 }] }));
    must(api.cancelRequisition(withdrawn.id));
    expect(refused(api.approveRequisition(mr.id))).toBe('forbidden');
    as('mgr');
    must(api.approveRequisition(mr.id));
    must(api.rejectRequisition(unwanted.id, 'Use site stock'));
    // The one-step approve-and-issue refuses a requisition that is no longer awaiting approval (its success path,
    // two audit entries and all, is covered in contracting.test.ts).
    expect(refused(api.approveAndIssueRequisition(unwanted.id))).toBe('invalid_status');
    as('store');
    must(api.issueRequisition(mr.id, [{ lineId: mr.lines[0]!.id, qty: 60 }, { lineId: mr.lines[1]!.id, qty: 140.625 }]));
    must(api.issueRequisition(mr.id, [{ lineId: mr.lines[0]!.id, qty: 20 }]));
    must(api.closeRequisition(mr.id));
    as('site');
    const log = must(api.addSiteLog({ projectId: project.id, weather: 'clear', progress_en: 'Columns cast', progress_ar: 'صب الأعمدة', manpower: [{ trade: 'mason', count: 3, hours: 9, dailyRate: omr(9.5), boqItemId: boqA.id }, { trade: 'foreman', count: 1, hours: 8, dailyRate: omr(12) }], progressUpdates: [{ boqItemId: boqA.id, progressPct: 35 }] }));
    must(api.updateSiteLog(log.id, { manpower: [{ trade: 'mason', count: 4, hours: 9, dailyRate: omr(9.5), boqItemId: boqA.id }, { trade: 'foreman', count: 1, hours: 8, dailyRate: omr(12) }], progressUpdates: [{ boqItemId: boqA.id, progressPct: 40 }] }));
    const request = must(api.requestEquipment({ equipmentId: mixer.id, projectId: project.id, boqItemId: boqA.id, from: addDays(today, -6) }));
    const second = must(api.requestEquipment({ equipmentId: mixer.id, projectId: project.id }));
    as('mgr');
    must(api.approveEquipmentRequest(request.id));
    must(api.rejectEquipmentRequest(second.id, 'Already on site'));
    as('site');
    must(api.releaseEquipment(request.id, { date: addDays(today, -1) }));
    as('mgr');
    const direct = must(api.allocateEquipment({ equipmentId: mixer.id, projectId: project.id }));
    as('site');
    must(api.releaseEquipment(direct.id));

    /* ------------------------------ QS: cost and billing -------------------------- */
    as('qs');
    const expense = must(api.recordProjectExpense(project.id, { boqItemId: boqA.id, type: 'material', amount: omr(2677.5), vat: omr(133.875), reference: 'RMX-1', description_en: 'Ready-mix', description_ar: 'خرسانة جاهزة' }));
    const swo = must(api.createSubcontractOrder({ projectId: project.id, subcontractorId: sub.id, boqItemId: boqB.id, value: omr(15000), retentionPct: 10, scope_en: 'Windows', scope_ar: 'النوافذ' }));
    must(api.updateSubcontractProgress(swo.id, 100));
    const cert = must(api.certifySubcontractPayment(swo.id, { grossAmount: omr(15000), reference: 'APP-1' }));
    must(api.recordSubcontractPayment(cert.id, { amount: cert.payable, method: 'bank_transfer' }));
    must(api.closeSubcontractOrder(swo.id));
    const vo = must(api.proposeVariation({ projectId: project.id, amount: omr(1250.5), description_en: 'Pergola', description_ar: 'برجولة' }));
    const declined = must(api.proposeVariation({ projectId: project.id, amount: -omr(300), description_en: 'Omission', description_ar: 'إلغاء' }));
    as('mgr');
    must(api.approveVariation(vo.id));
    must(api.rejectVariation(declined.id, 'Client kept the item'));
    as('qs');
    must(api.setVariationProgress(vo.id, 33));
    must(api.recordAdvanceReceived(project.id, { amount: omr(5000), method: 'bank_transfer' }));
    must(api.setBoqProgress(boqB.id, 60));
    const draft = must(api.draftIpc(project.id));
    must(api.setBoqProgress(boqB.id, 100));
    must(api.recalculateIpc(draft.id));
    must(api.discardIpcDraft(draft.id));
    const ipcDraft = must(api.draftIpc(project.id));
    must(api.submitIpc(ipcDraft.id));
    must(api.withdrawIpc(ipcDraft.id));
    must(api.submitIpc(ipcDraft.id));
    const ipc = must(api.certifyIpc(ipcDraft.id));
    must(api.recordIpcPayment(ipc.id, { amount: omr(10000), method: 'bank_transfer' }));
    as('mgr');
    must(api.setProjectStatus(project.id, 'completed', { practicalCompletionDate: addMonths(today, -13) }));
    as('qs');
    const firstRelease = must(api.releaseRetention(project.id, 'practical_completion'));
    const finalRelease = must(api.releaseRetention(project.id, 'dlp_end'));

    /* --------------------------------- invariants --------------------------------- */

    // Every business action of the store was exercised, and each success wrote one audit entry.
    const actions = Object.keys(store).filter((name) => typeof (store as Record<string, unknown>)[name] === 'function' && !NOT_ACTIONS.has(name));
    expect(actions.filter((name) => !called.has(name))).toEqual([]);
    expect(useAudit.getState().entries).toHaveLength(succeeded);
    expect(verifyAuditChain().valid).toBe(true);
    expect(useAudit.getState().entries.every((e) => e.workspace === 'construction' && e.actorId.startsWith('CN-') && e.summary_en && e.summary_ar)).toBe(true);

    // Money never leaves integer baisa.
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
    walk(data(), '');
    walk(ledger(), 'ledger');
    expect(offenders).toEqual([]);

    // Stock ledger reconciles and never dips below zero.
    const running = new Map<string, number>();
    for (const m of data().stockMovements) {
      const balance = Math.round(((running.get(m.skuId) ?? 0) + m.qty) * 10000) / 10000;
      expect(m.balanceAfter).toBe(balance);
      expect(balance).toBeGreaterThanOrEqual(0);
      running.set(m.skuId, balance);
    }
    for (const s of data().skus) expect(running.get(s.id)).toBe(s.stockQty);
    // cement: 2000 − 8 − 400 (challan) − 37 + 500 (GRN) − 80 (site) = 1975; rebar: 900 − 375 − 13 − 7 + 7 + 281.25 − 140.625 = 652.625
    expect(data().skus.map((s) => s.stockQty)).toEqual([1975, 652.625]);

    // The ledger says exactly what each document says.
    const live = data();
    expect(sum(invoice.number, LEDGER.MATERIAL_SALES)).toEqual({ amount: invoice.totals.taxable, vat: invoice.totals.vat });
    expect(sum(invoice.number, LEDGER.MATERIAL_COGS).amount).toBe(invoice.cogs);
    expect(sum(counter.number, LEDGER.MATERIAL_SALES)).toEqual({ amount: counter.totals.taxable, vat: counter.totals.vat });
    expect(sum(mistake.number)).toEqual({ amount: 0, vat: 0 });
    expect(sum(grn.number)).toEqual({ amount: 0, vat: grn.vat });
    expect(sum(writeOff.ref).amount).toBe(-writeOff.value);
    const requisition = live.requisitions.find((r) => r.id === mr.id)!;
    expect(sum(mr.number)).toEqual({ amount: requisition.issuedCost, vat: 0 });
    const siteLog = live.siteLogs[0]!;
    expect(sum(siteLog.number)).toEqual({ amount: siteLog.laborCost, vat: 0 });
    for (const allocation of live.equipmentAllocations.filter((a) => a.status === 'released')) expect(sum(allocation.number).amount).toBe(allocation.cost);
    expect(sum(expense.ref)).toEqual({ amount: omr(2677.5), vat: omr(133.875) });
    expect(sum(cert.number)).toEqual({ amount: cert.gross, vat: cert.vat });
    expect(sum(ipc.number)).toEqual({ amount: ipc.thisGross, vat: ipc.vat });

    // P&L of the ledger = P&L implied by the documents.
    const invoices = live.invoices.filter((i) => i.status !== 'void');
    const certifiedIpcs = live.ipcs.filter(isCertified);
    const jobCost = live.projectCosts.reduce((s, c) => s + c.amount, 0);
    const pnl = profitAndLoss(ledger(), { sector: 'construction' });
    expect(pnl.revenue).toBe(invoices.reduce((s, i) => s + i.totals.taxable + i.totals.exempt, 0) + certifiedIpcs.reduce((s, i) => s + i.thisGross, 0));
    expect(pnl.directCost).toBe(invoices.reduce((s, i) => s + i.cogs, 0) + jobCost - writeOff.value);
    expect(pnl.outputVat).toBe(invoices.reduce((s, i) => s + i.totals.vat, 0) + certifiedIpcs.reduce((s, i) => s + i.vat, 0));
    expect(pnl.inputVat).toBe(grn.vat + omr(133.875) + cert.vat);
    expect(pnl.overhead).toBe(0);
    // Job cost by project = the project's dimension in the ledger.
    expect(ledger().filter((e) => e.dimension === project.code && e.kind === 'direct_cost').reduce((s, e) => s + e.amount, 0)).toBe(jobCost);

    // Billing arithmetic of the certificate and the retention released.
    expect(ipc.grossCumulative).toBe(omr(30000 * 0.4 + 20000) + Math.round(omr(1250.5) * 0.33));
    expect(ipc.netCertified).toBe(ipc.thisGross - ipc.advanceRecovery - ipc.retention);
    expect(firstRelease.amount + finalRelease.amount).toBe(ipc.retention);
    expect(progressTrend(live, project.id).map((p) => p.source)).toEqual(['today']);
    expect(progressTrend(live, project.id, addDays(today, 3)).map((p) => [p.source, Math.round(p.progressPct)])).toEqual([['ipc', 64], ['today', 64]]);
  });
});
