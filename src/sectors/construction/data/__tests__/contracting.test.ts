import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayISO } from '@/core/date';
import { profitAndLoss } from '@/core/ledger';
import { omr } from '@/core/money';
import { useSettings } from '@/core/settings';
import {
  LEDGER,
  addBoqItem,
  addEquipment,
  addSiteLog,
  addSubcontractor,
  allocateEquipment,
  allocationCostToDate,
  approveAndIssueRequisition,
  approveEquipmentRequest,
  approveRequisition,
  cancelRequisition,
  certifySubcontractPayment,
  closeRequisition,
  closeSubcontractOrder,
  createProject,
  createRequisition,
  createSubcontractOrder,
  equipmentUtilisation,
  getConstruction,
  issueRequisition,
  projectCostLedger,
  recordProjectExpense,
  recordSubcontractPayment,
  rejectEquipmentRequest,
  rejectRequisition,
  releaseEquipment,
  requestEquipment,
  requisitionEstimate,
  requisitionsAwaiting,
  setBoqProgress,
  setEquipmentStatus,
  setProjectStatus,
  siteManpowerSummary,
  skuMovements,
  subcontractSummary,
  updateBoqItem,
  updateProject,
  updateSiteLog,
  updateSubcontractProgress,
  type BoqItem,
  type Project,
  type Requisition,
} from '../index';
import { PROJECT_TERMS, as, auditCount, errorOf, fixture, lastAudit, ledger, ledgerFor, ok, project, resetAll, sku, type Fixture } from './helpers';

let f: Fixture;
let p: Project;
let items: BoqItem[];
beforeEach(() => {
  resetAll();
  f = fixture();
  // A: 600 × 100 = 60,000 (budget 30,000 + 15,000); B: 400 × 100 = 40,000 (budget 20,000 + 10,000)
  ({ project: p, items } = project([['A.1', 600, 100, 30000, 15000], ['B.1', 400, 100, 20000, 10000]]));
});

const req = (id: string): Requisition => getConstruction().requisitions.find((r) => r.id === id)!;
const costs = () => getConstruction().projectCosts;

describe('projects and BOQ', () => {
  it('registers a project with a code and keeps BOQ amounts as quantity × rate', () => {
    expect(p.code).toMatch(/^PRJ-\d{4}-001$/);
    expect(p).toMatchObject({ status: 'active', advanceReceived: 0, contractValue: omr(100000) });
    expect(items.map((i) => [i.code, i.amount, i.progressPct])).toEqual([['A.1', omr(60000), 0], ['B.1', omr(40000), 0]]);
    expect(ok(updateBoqItem(items[0]!.id, { quantity: 610 })).amount).toBe(omr(61000));
    expect(errorOf(addBoqItem(p.id, { ...boqInput('a.1') }))).toBe('duplicate_code');
    expect(errorOf(addBoqItem(p.id, { ...boqInput('C.1'), quantity: 0 }))).toBe('invalid_input');
    expect(errorOf(addBoqItem(p.id, { ...boqInput('C.1'), rate: 1.5 }))).toBe('invalid_amount');
    as('site');
    expect(errorOf(addBoqItem(p.id, boqInput('C.1')))).toBe('forbidden');
    expect(errorOf(setBoqProgress(items[0]!.id, 10))).toBe('forbidden');
    expect(errorOf(createProject(PROJECT_TERMS))).toBe('forbidden');
    as('qs');
    expect(ok(setBoqProgress(items[0]!.id, 42.5)).progressPct).toBe(42.5);
    expect(errorOf(setBoqProgress(items[0]!.id, 101))).toBe('invalid_input');
    expect(errorOf(createProject({ ...PROJECT_TERMS, handoverDate: '2019-01-01' }))).toBe('invalid_date');
    expect(errorOf(createProject({ ...PROJECT_TERMS, retentionPct: 120 }))).toBe('invalid_input');
  });

  it('moves a project through its life and refuses illegal transitions', () => {
    expect(errorOf(setProjectStatus(p.id, 'closed'))).toBe('invalid_status');
    expect(errorOf(setProjectStatus(p.id, 'planning'))).toBe('invalid_status');
    expect(ok(setProjectStatus(p.id, 'on_hold')).status).toBe('on_hold');
    expect(ok(setProjectStatus(p.id, 'active')).status).toBe('active');
    expect(errorOf(setProjectStatus(p.id, 'completed', { practicalCompletionDate: addDays(todayISO(), 1) }))).toBe('future_date');
    expect(ok(setProjectStatus(p.id, 'completed'))).toMatchObject({ status: 'completed', practicalCompletionDate: todayISO() });
    expect(errorOf(setProjectStatus(p.id, 'active'))).toBe('invalid_status');
    expect(ok(setProjectStatus(p.id, 'closed')).status).toBe('closed');
    expect(errorOf(updateProject(p.id, { name_en: 'x' }))).toBe('invalid_status');
  });

  it('books direct project expenses to job cost and the matching ledger category', () => {
    as('qs');
    const cost = ok(
      recordProjectExpense(p.id, { boqItemId: items[0]!.id, type: 'material', amount: omr(2677.5), vat: omr(133.875), reference: 'RMX-1', description_en: 'Ready-mix concrete', description_ar: 'خرسانة جاهزة' }),
    );
    expect(cost).toMatchObject({ type: 'material', amount: omr(2677.5), source: 'expense', externalRef: 'RMX-1', boqItemId: items[0]!.id });
    expect(cost.ref).toMatch(/^PEX-\d{4}-00001$/);
    expect(ledgerFor(cost.ref)).toMatchObject([{ category: LEDGER.SITE_MATERIALS, amount: omr(2677.5), vat: omr(133.875), dimension: p.code }]);
    // The supplier's own reference never doubles as a ledger reference, so it cannot collide with a document number.
    expect(ledgerFor('RMX-1')).toHaveLength(0);
    const lab = ok(recordProjectExpense(p.id, { type: 'other', amount: omr(185), reference: 'LAB-1', description_en: 'Cube tests', description_ar: 'فحص المكعبات' }));
    expect(ledgerFor(lab.ref)[0]).toMatchObject({ category: LEDGER.SITE_EXPENSES, kind: 'direct_cost' });
    expect(errorOf(recordProjectExpense(p.id, { type: 'other', amount: 0, reference: 'X', description_en: 'x', description_ar: 'س' }))).toBe('invalid_amount');
    as('site');
    expect(errorOf(recordProjectExpense(p.id, { type: 'other', amount: 1000, reference: 'X', description_en: 'x', description_ar: 'س' }))).toBe('forbidden');
  });
});

describe('site material requisitions', () => {
  function requisition(): Requisition {
    as('site');
    return ok(
      createRequisition({
        projectId: p.id,
        boqItemId: items[0]!.id,
        neededBy: addDays(todayISO(), 2),
        lines: [{ skuId: f.cement.id, qty: 3, unit: 'ton' }, { skuId: f.sand.id, qty: 12.5 }],
      }),
    );
  }

  it('is raised by the site engineer in base units, for active projects only', () => {
    const mr = requisition();
    expect(mr.number).toMatch(/^MR-\d{4}-00001$/);
    expect(mr).toMatchObject({ status: 'submitted', requestedBy: 'CN-2005', issuedCost: 0 });
    expect(mr.lines.map((l) => [l.skuCode, l.unit, l.qty, l.issuedQty])).toEqual([['CEM-OPC-50', 'bag', 60, 0], ['AGG-SND-W', 'm3', 12.5, 0]]);
    expect(errorOf(createRequisition({ projectId: p.id, neededBy: addDays(todayISO(), -1), lines: [{ skuId: f.cement.id, qty: 1 }] }))).toBe('invalid_date');
    expect(errorOf(createRequisition({ projectId: p.id, neededBy: todayISO(), lines: [] }))).toBe('invalid_lines');
    expect(errorOf(createRequisition({ projectId: p.id, neededBy: todayISO(), lines: [{ skuId: f.cement.id, qty: 1, unit: 'trip' }] }))).toBe('invalid_unit');
    as('store');
    expect(errorOf(createRequisition({ projectId: p.id, neededBy: todayISO(), lines: [{ skuId: f.cement.id, qty: 1 }] }))).toBe('forbidden');
    as('mgr');
    ok(setProjectStatus(p.id, 'on_hold'));
    as('site');
    expect(errorOf(createRequisition({ projectId: p.id, neededBy: todayISO(), lines: [{ skuId: f.cement.id, qty: 1 }] }))).toBe('project_not_active');
  });

  it('can only be approved or rejected by the manager', () => {
    const mr = requisition();
    for (const who of ['site', 'store', 'qs', 'proc', 'sales', 'nobody'] as const) {
      as(who);
      expect(errorOf(approveRequisition(mr.id))).toBe('forbidden');
      expect(errorOf(rejectRequisition(mr.id, 'no'))).toBe('forbidden');
    }
    expect(req(mr.id).status).toBe('submitted');
    expect(requisitionsAwaiting(getConstruction(), 'construction_manager').map((r) => r.id)).toEqual([mr.id]);
    expect(requisitionsAwaiting(getConstruction(), 'storekeeper')).toHaveLength(0);
    as('mgr');
    expect(errorOf(rejectRequisition(mr.id, ' '))).toBe('reason_required');
    expect(ok(approveRequisition(mr.id))).toMatchObject({ status: 'approved', decidedBy: 'CN-2001' });
    expect(errorOf(approveRequisition(mr.id))).toBe('invalid_status');
    expect(requisitionsAwaiting(getConstruction(), 'storekeeper').map((r) => r.id)).toEqual([mr.id]);
    const other = requisition();
    as('owner');
    expect(ok(rejectRequisition(other.id, 'Use site stock first'))).toMatchObject({ status: 'rejected', rejectionReason: 'Use site stock first' });
  });

  it('cannot be issued before approval; issuing deducts stock and posts job cost + ledger with no VAT', () => {
    const mr = requisition();
    as('store');
    expect(errorOf(issueRequisition(mr.id))).toBe('invalid_status');
    as('mgr');
    ok(approveRequisition(mr.id));
    as('site');
    expect(errorOf(issueRequisition(mr.id))).toBe('forbidden');
    as('store');
    const before = auditCount();
    const issued = ok(issueRequisition(mr.id));
    expect(auditCount()).toBe(before + 1);
    expect(lastAudit()).toMatchObject({ action: 'stock', entity: 'requisition', entityId: mr.number, actorId: 'CN-2004' });

    // Stock: 60 bags of cement and 12.5 m³ of sand left the warehouse.
    expect(sku(f.cement.id).stockQty).toBe(940);
    expect(sku(f.sand.id).stockQty).toBe(87.5);
    expect(skuMovements(getConstruction(), f.cement.id)[0]).toMatchObject({ type: 'requisition', qty: -60, unitCost: omr(1.27), ref: mr.number, projectId: p.id, balanceAfter: 940 });

    // Job cost: qty × average cost per line, on the requested BOQ item.
    expect(issued).toMatchObject({ status: 'issued', issuedCost: omr(76.2 + 40) });
    expect(issued.issues[0]!.lines.map((l) => [l.qty, l.unitCost, l.cost, l.stockBefore, l.stockAfter])).toEqual([
      [60, omr(1.27), omr(76.2), 1000, 940],
      [12.5, omr(3.2), omr(40), 100, 87.5],
    ]);
    expect(costs().map((c) => [c.type, c.amount, c.boqItemId, c.source, c.ref])).toEqual([
      ['material', omr(76.2), items[0]!.id, 'requisition', mr.number],
      ['material', omr(40), items[0]!.id, 'requisition', mr.number],
    ]);

    // Ledger: one direct-cost posting at cost, project code as dimension, no VAT, no revenue.
    expect(ledgerFor(mr.number)).toMatchObject([{ category: LEDGER.SITE_MATERIALS, kind: 'direct_cost', amount: omr(116.2), vat: 0, dimension: p.code, refType: 'requisition' }]);
    const pnl = profitAndLoss(ledger(), { sector: 'construction' });
    expect([pnl.revenue, pnl.directCost, pnl.outputVat, pnl.inputVat]).toEqual([0, omr(116.2), 0, 0]);
    expect(errorOf(issueRequisition(mr.id))).toBe('invalid_status');
  });

  it('lets the manager approve and issue in one step, all or nothing (CN-A-09)', () => {
    const mr = requisition();
    // Only someone who may both approve and issue.
    as('store');
    expect(errorOf(approveAndIssueRequisition(mr.id))).toBe('forbidden');
    as('site');
    expect(errorOf(approveAndIssueRequisition(mr.id))).toBe('forbidden');
    as('mgr');
    const done = ok(approveAndIssueRequisition(mr.id));
    expect(done).toMatchObject({ status: 'issued', decidedBy: 'CN-2001', issuedCost: omr(116.2) });
    expect(done.issues[0]!.issuedBy).toBe('CN-2001');
    // Approval moved the stock: 60 bags of cement and 12.5 m³ of sand left, cost on the project's job cost.
    expect(sku(f.cement.id).stockQty).toBe(940);
    expect(sku(f.sand.id).stockQty).toBe(87.5);
    expect(costs().map((c) => [c.type, c.amount, c.source, c.ref])).toEqual([
      ['material', omr(76.2), 'requisition', mr.number],
      ['material', omr(40), 'requisition', mr.number],
    ]);
    expect(ledgerFor(mr.number)).toMatchObject([{ category: LEDGER.SITE_MATERIALS, amount: omr(116.2), vat: 0, dimension: p.code }]);
    expect(errorOf(approveAndIssueRequisition(mr.id))).toBe('invalid_status');

    // Short of stock: nothing happens — the requisition stays submitted and no stock moves.
    as('site');
    const big = ok(createRequisition({ projectId: p.id, neededBy: addDays(todayISO(), 2), lines: [{ skuId: f.sand.id, qty: 500 }] }));
    as('mgr');
    expect(errorOf(approveAndIssueRequisition(big.id))).toBe(`insufficient_stock:${f.sand.code}`);
    expect(req(big.id).status).toBe('submitted');
    expect(sku(f.sand.id).stockQty).toBe(87.5);
  });

  it('allows partial issues up to the approved quantity and never beyond stock', () => {
    const mr = requisition();
    as('mgr');
    ok(approveRequisition(mr.id));
    as('store');
    const [cementLine, sandLine] = mr.lines;
    expect(errorOf(issueRequisition(mr.id, [{ lineId: cementLine!.id, qty: 61 }]))).toBe('exceeds_requested');
    expect(errorOf(issueRequisition(mr.id, [{ lineId: cementLine!.id, qty: 0 }]))).toBe('invalid_lines');
    expect(errorOf(issueRequisition(mr.id, []))).toBe('nothing_to_issue');
    const part = ok(issueRequisition(mr.id, [{ lineId: cementLine!.id, qty: 20 }]));
    expect(part).toMatchObject({ status: 'partially_issued', issuedCost: omr(25.4) });
    expect(part.lines.map((l) => l.issuedQty)).toEqual([20, 0]);
    expect(requisitionsAwaiting(getConstruction(), 'storekeeper')).toHaveLength(1);
    expect(errorOf(issueRequisition(mr.id, [{ lineId: cementLine!.id, qty: 41 }]))).toBe('exceeds_requested');

    // Someone sells most of the sand: the outstanding 12.5 m³ can no longer be issued in full.
    ok(issueRequisition(mr.id, [{ lineId: cementLine!.id, qty: 40 }]));
    as('mgr');
    const stock = sku(f.sand.id).stockQty;
    expect(stock).toBe(100);
    as('store');
    const estimate = requisitionEstimate(getConstruction(), req(mr.id));
    expect(estimate).toMatchObject({ estimatedCost: omr(40), issuedCost: omr(76.2), inStock: true, budget: { materialBudget: omr(30000), materialActual: omr(76.2), remainingAfter: omr(30000 - 76.2 - 40) } });
    ok(issueRequisition(mr.id, [{ lineId: sandLine!.id, qty: 2.5 }]));
    expect(req(mr.id).status).toBe('partially_issued');
    expect(ok(closeRequisition(mr.id)).status).toBe('issued');
    expect(ledgerFor(mr.number).reduce((s, e) => s + e.amount, 0)).toBe(omr(76.2 + 8));
    expect(costs().reduce((s, c) => s + c.amount, 0)).toBe(omr(84.2));
  });

  it('refuses to issue more than the warehouse holds, naming the SKU, and changes nothing', () => {
    as('site');
    const mr = ok(createRequisition({ projectId: p.id, neededBy: todayISO(), lines: [{ skuId: f.cement.id, qty: 10 }, { skuId: f.sand.id, qty: 100.5 }] }));
    as('mgr');
    ok(approveRequisition(mr.id));
    as('store');
    expect(errorOf(issueRequisition(mr.id))).toBe('insufficient_stock:AGG-SND-W');
    expect(sku(f.cement.id).stockQty).toBe(1000);
    expect(costs()).toHaveLength(0);
    expect(ledger()).toHaveLength(0);
    expect(requisitionEstimate(getConstruction(), req(mr.id))).toMatchObject({ inStock: false });
    ok(issueRequisition(mr.id, [{ lineId: mr.lines[1]!.id, qty: 100 }]));
    expect(sku(f.sand.id).stockQty).toBe(0);
  });

  it('lets the requester withdraw an unissued requisition', () => {
    const mr = requisition();
    as('qs');
    expect(errorOf(cancelRequisition(mr.id))).toBe('forbidden');
    as('site');
    expect(ok(cancelRequisition(mr.id)).status).toBe('cancelled');
    expect(errorOf(cancelRequisition(mr.id))).toBe('invalid_status');
    as('mgr');
    expect(errorOf(approveRequisition(mr.id))).toBe('invalid_status');
  });
});

describe('daily site logs', () => {
  const manpower = () => [
    { trade: 'mason' as const, count: 4, hours: 8, dailyRate: omr(9.5), boqItemId: items[0]!.id },
    { trade: 'labourer' as const, count: 6, hours: 10, dailyRate: omr(5.5), boqItemId: items[0]!.id },
    { trade: 'foreman' as const, count: 1, hours: 4, dailyRate: omr(12) },
    { trade: 'carpenter' as const, count: 3, hours: 5, dailyRate: omr(9.333) },
  ];
  const input = () => ({
    projectId: p.id,
    weather: 'clear' as const,
    progress_en: 'Blockwork to the ground floor',
    progress_ar: 'أعمال الطابوق للطابق الأرضي',
    manpower: manpower(),
    progressUpdates: [{ boqItemId: items[0]!.id, progressPct: 12 }],
  });

  it('costs manpower as count × daily rate × hours / 8, posts it and applies BOQ progress', () => {
    as('site');
    const log = ok(addSiteLog(input()));
    // 4×9.500 = 38.000; 6×5.500×10/8 = 41.250; 1×12×4/8 = 6.000; 3×9.333×5/8 = 17.499375 → 17.499
    expect(log.laborCost).toBe(omr(38) + omr(41.25) + omr(6) + 17499);
    expect(log.number).toBe(`DSR-${p.code.replace('PRJ-', '')}-${todayISO().replace(/-/g, '')}`);
    expect(costs().map((c) => [c.type, c.amount, c.boqItemId ?? null, c.source])).toEqual([
      ['labor', omr(79.25), items[0]!.id, 'site_log'],
      ['labor', omr(6) + 17499, null, 'site_log'],
    ]);
    expect(ledgerFor(log.number)).toMatchObject([{ category: LEDGER.SITE_LABOR, amount: log.laborCost, vat: 0, dimension: p.code }]);
    expect(getConstruction().boqItems.find((b) => b.id === items[0]!.id)!.progressPct).toBe(12);
    expect(errorOf(addSiteLog(input()))).toBe('duplicate_site_log');
    expect(errorOf(addSiteLog({ ...input(), date: addDays(todayISO(), 1) }))).toBe('future_date');
    ok(addSiteLog({ ...input(), date: addDays(todayISO(), -1), manpower: [] }));
    as('qs');
    expect(errorOf(addSiteLog({ ...input(), date: addDays(todayISO(), -2) }))).toBe('forbidden');
  });

  it('rejects impossible attendance rows', () => {
    as('site');
    const bad = (row: object) => errorOf(addSiteLog({ ...input(), manpower: [{ ...manpower()[0]!, ...row }] }));
    expect(bad({ count: 0 })).toBe('invalid_input');
    expect(bad({ count: 1.5 })).toBe('invalid_input');
    expect(bad({ hours: 25 })).toBe('invalid_input');
    expect(bad({ dailyRate: 9.5 })).toBe('invalid_input');
    expect(bad({ boqItemId: 'other-project-item' })).toBe('invalid_input');
    expect(errorOf(addSiteLog({ ...input(), progress_ar: '' }))).toBe('invalid_input');
    expect(costs()).toHaveLength(0);
  });

  it('posts only the difference when the attendance is amended', () => {
    as('site');
    const log = ok(addSiteLog(input()));
    const amended = ok(updateSiteLog(log.id, { manpower: [{ ...manpower()[0]!, count: 5 }, ...manpower().slice(1)] }));
    expect(amended.laborCost).toBe(log.laborCost + omr(9.5));
    expect(ledgerFor(log.number).map((e) => e.amount)).toEqual([log.laborCost, omr(9.5)]);
    expect(costs().reduce((s, c) => s + c.amount, 0)).toBe(amended.laborCost);
    expect(costs()[costs().length - 1]).toMatchObject({ amount: omr(9.5), boqItemId: items[0]!.id });
    const fewer = ok(updateSiteLog(log.id, { manpower: [] }));
    expect(fewer.laborCost).toBe(0);
    expect(ledgerFor(log.number).reduce((s, e) => s + e.amount, 0)).toBe(0);
    expect(costs().reduce((s, c) => s + c.amount, 0)).toBe(0);
  });

  it('summarises manpower by trade and day', () => {
    as('site');
    ok(addSiteLog(input()));
    ok(addSiteLog({ ...input(), date: addDays(todayISO(), -1), manpower: [{ trade: 'mason', count: 2, hours: 8, dailyRate: omr(9.5) }], progressUpdates: [] }));
    const summary = siteManpowerSummary(getConstruction(), p.id);
    expect(summary).toMatchObject({ logCount: 2, totalManDays: 15.88, averageHeadcount: 8 });
    expect(summary.days.map((d) => [d.date, d.headcount])).toEqual([[addDays(todayISO(), -1), 2], [todayISO(), 14]]);
    expect(summary.byTrade.find((t) => t.trade === 'mason')).toMatchObject({ headcount: 6, manDays: 6, cost: omr(57) });
    expect(siteManpowerSummary(getConstruction(), p.id, { from: todayISO() }).logCount).toBe(1);
  });
});

describe('equipment', () => {
  function mixer() {
    as('mgr');
    return ok(addEquipment({ code: 'EQ-03', name_en: 'Concrete mixer', name_ar: 'خلاطة خرسانة', type: 'mixer', ownership: 'owned', dailyRate: omr(6) }));
  }

  it('accrues days × daily rate while on site and posts the cost on release', () => {
    const machine = mixer();
    const allocation = ok(allocateEquipment({ equipmentId: machine.id, projectId: p.id, boqItemId: items[1]!.id, from: addDays(todayISO(), -9) }));
    expect(allocation.number).toMatch(/^EQA-\d{4}-00001$/);
    expect(getConstruction().equipment[0]!.status).toBe('allocated');
    expect(allocationCostToDate(allocation)).toBe(omr(60)); // 10 days incl. today
    expect(ledger()).toHaveLength(0);
    expect(errorOf(allocateEquipment({ equipmentId: machine.id, projectId: p.id }))).toBe('equipment_unavailable');
    expect(equipmentUtilisation(getConstruction(), 30)[0]).toMatchObject({ daysAllocated: 10, value: omr(60), current: { days: 10, costToDate: omr(60) } });

    as('site');
    expect(errorOf(releaseEquipment(allocation.id, { date: addDays(todayISO(), -10) }))).toBe('invalid_date');
    const released = ok(releaseEquipment(allocation.id, { date: addDays(todayISO(), -2) }));
    expect(released).toMatchObject({ status: 'released', to: addDays(todayISO(), -2), cost: omr(48) }); // 8 days
    expect(costs()).toMatchObject([{ type: 'equipment', amount: omr(48), boqItemId: items[1]!.id, source: 'equipment', ref: allocation.number }]);
    expect(ledgerFor(allocation.number)).toMatchObject([{ category: LEDGER.EQUIPMENT, amount: omr(48), vat: 0, dimension: p.code }]);
    expect(getConstruction().equipment[0]!.status).toBe('available');
    expect(errorOf(releaseEquipment(allocation.id))).toBe('invalid_status');
  });

  it('routes site-engineer requests through the manager', () => {
    const machine = mixer();
    as('site');
    expect(errorOf(allocateEquipment({ equipmentId: machine.id, projectId: p.id }))).toBe('forbidden');
    const request = ok(requestEquipment({ equipmentId: machine.id, projectId: p.id, from: addDays(todayISO(), 1), plannedTo: addDays(todayISO(), 5) }));
    expect(request.status).toBe('requested');
    expect(getConstruction().equipment[0]!.status).toBe('available');
    expect(errorOf(approveEquipmentRequest(request.id))).toBe('forbidden');
    const second = ok(requestEquipment({ equipmentId: machine.id, projectId: p.id }));
    as('mgr');
    expect(ok(approveEquipmentRequest(request.id))).toMatchObject({ status: 'active', approvedBy: 'CN-2001' });
    expect(allocationCostToDate(getConstruction().equipmentAllocations[0]!)).toBe(0); // starts tomorrow
    expect(errorOf(approveEquipmentRequest(second.id))).toBe('equipment_unavailable');
    expect(errorOf(rejectEquipmentRequest(second.id, ''))).toBe('reason_required');
    expect(ok(rejectEquipmentRequest(second.id, 'Already on this site')).status).toBe('rejected');
    expect(errorOf(setEquipmentStatus(machine.id, 'maintenance'))).toBe('equipment_unavailable');
  });
});

describe('subcontracts', () => {
  function order(vatRegistered: boolean, retentionPct = 10) {
    as('qs');
    const sub = ok(addSubcontractor({ name_en: 'Gulf Aluminium', name_ar: 'ألمنيوم الخليج', trade_en: 'Aluminium', trade_ar: 'الألمنيوم', phone: '1', vatRegistered }));
    return ok(createSubcontractOrder({ projectId: p.id, subcontractorId: sub.id, boqItemId: items[1]!.id, value: omr(3400), retentionPct, scope_en: 'Windows', scope_ar: 'النوافذ' }));
  }

  it('holds retention on each certificate and never certifies beyond the order value', () => {
    const swo = order(true);
    expect(swo.number).toMatch(/^SWO-\d{4}-00001$/);
    const cert = ok(certifySubcontractPayment(swo.id, { grossAmount: omr(1234.567), reference: 'APP-01' }));
    // retention 10 % of 1,234.567 = 123.4567 → 123.457; VAT 5 % of gross = 61.72835 → 61.728
    expect(cert).toMatchObject({ gross: omr(1234.567), retention: 123457, net: 1111110, vat: 61728, payable: 1172838, status: 'unpaid' });
    expect(cert.number).toMatch(/^SPC-\d{4}-00001$/);
    expect(costs()).toMatchObject([{ type: 'subcontract', amount: omr(1234.567), boqItemId: items[1]!.id, ref: cert.number }]);
    expect(ledgerFor(cert.number)).toMatchObject([{ category: LEDGER.SUBCONTRACT, amount: omr(1234.567), vat: 61728, dimension: p.code }]);
    expect(getConstruction().subcontractOrders[0]!.status).toBe('in_progress');
    expect(errorOf(certifySubcontractPayment(swo.id, { grossAmount: omr(2165.434), reference: 'APP-02' }))).toBe('exceeds_order_value');
    expect(errorOf(certifySubcontractPayment(swo.id, { grossAmount: omr(100), reference: '' }))).toBe('invalid_input');
    const last = ok(certifySubcontractPayment(swo.id, { grossAmount: omr(2165.433), reference: 'APP-02' }));
    const summary = subcontractSummary(getConstruction(), swo.id)!;
    expect(summary).toMatchObject({
      value: omr(3400), certified: omr(3400), uncertified: 0, certifiedPct: 100, retentionHeld: 123457 + 216543,
      payable: cert.payable + last.payable, paid: 0, balance: cert.payable + last.payable, certificates: 2,
    });
    expect(summary.retentionHeld).toBe(omr(340));
  });

  it('charges no VAT for a non-registered subcontractor or with VAT disabled', () => {
    const swo = order(false, 5);
    expect(ok(certifySubcontractPayment(swo.id, { grossAmount: omr(780), reference: 'A' }))).toMatchObject({ retention: omr(39), net: omr(741), vat: 0, payable: omr(741) });
    const registered = order(true, 5);
    useSettings.setState({ vatEnabled: false });
    expect(ok(certifySubcontractPayment(registered.id, { grossAmount: omr(780), reference: 'B' })).vat).toBe(0);
  });

  it('tracks payments and releases the retention when a completed order is closed', () => {
    const swo = order(false);
    const cert = ok(certifySubcontractPayment(swo.id, { grossAmount: omr(3400), reference: 'FINAL' }));
    expect(errorOf(closeSubcontractOrder(swo.id))).toBe('invalid_status');
    as('site');
    expect(ok(updateSubcontractProgress(swo.id, 100)).status).toBe('completed');
    expect(errorOf(recordSubcontractPayment(cert.id, { amount: omr(100), method: 'cash' }))).toBe('forbidden');
    as('qs');
    expect(errorOf(closeSubcontractOrder(swo.id))).toBe('unpaid_certificates');
    expect(errorOf(recordSubcontractPayment(cert.id, { amount: omr(3060.001), method: 'bank_transfer' }))).toBe('overpayment');
    expect(ok(recordSubcontractPayment(cert.id, { amount: omr(3060), method: 'bank_transfer' })).status).toBe('paid');
    expect(ok(closeSubcontractOrder(swo.id))).toMatchObject({ status: 'closed', retentionReleased: omr(340), retentionReleasedOn: todayISO() });
    // The released retention is now owed to the subcontractor: a release certificate in the order's balance …
    const release = getConstruction().subcontractPayments.find((c) => c.orderId === swo.id && c.kind === 'retention_release')!;
    expect(release).toMatchObject({ gross: 0, retention: 0, vat: 0, net: omr(340), payable: omr(340), paidAmount: 0, status: 'unpaid', date: todayISO() });
    expect(release.number).toMatch(/^SPC-/);
    expect(subcontractSummary(getConstruction(), swo.id)).toMatchObject({ retentionBalance: 0, paid: omr(3060), balance: omr(340), certificates: 1 });
    expect(lastAudit().summary_en).toContain(release.number);
    // … paid like a certificate (date, method, reference), and no cost is posted twice.
    const ledgerBefore = ledger().length;
    expect(errorOf(recordSubcontractPayment(release.id, { amount: omr(340.001), method: 'bank_transfer' }))).toBe('overpayment');
    expect(ok(recordSubcontractPayment(release.id, { amount: omr(340), method: 'cheque', reference: 'CHQ-118' }))).toMatchObject({ status: 'paid', paidAmount: omr(340) });
    expect(ledger().length).toBe(ledgerBefore);
    expect(subcontractSummary(getConstruction(), swo.id)).toMatchObject({ retentionBalance: 0, paid: omr(3400), balance: 0 });
    expect(errorOf(certifySubcontractPayment(swo.id, { grossAmount: 1000, reference: 'X' }))).toBe('invalid_status');
    // The whole gross — including the retained part — was costed once.
    expect(projectCostLedger(getConstruction(), p.id).reduce((s, r) => s + r.cost.amount, 0)).toBe(omr(3400));
  });
});

function boqInput(code: string) {
  return {
    code, section_en: 'Works', section_ar: 'الأعمال', description_en: 'Extra', description_ar: 'إضافي', unit: 'ls' as const, quantity: 1,
    rate: omr(100), budget: { material: 0, labor: 0, equipment: 0, subcontract: 0 },
  };
}
