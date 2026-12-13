/**
 * Business rules — construction contracting & project control (S63):
 * projects, BOQ, job cost, site requisitions, site logs, equipment, subcontracts.
 * Each rule is a function of a `Tx`; `store.ts` exposes them as live actions.
 */
import { arabicDays } from '@/core/date';
import { formatAmount, formatOMR, lineTotal, percentOf } from '@/core/money';
import { err, ok, type Baisa, type ISODate, type Result } from '@/core/types';
import {
  allocationDays,
  isCertified,
  laborCostOf,
  manpowerRowCost,
  purchaseVatRatePct,
  requisitionBaseQty,
  retentionPosition,
  subcontractCertificateAmounts,
  subcontractTotals,
} from '../calc';
import { LEDGER, type LedgerCode } from '../ledger';
import { CAN } from '../permissions';
import type { Tx } from '../tx';
import type {
  AllocationInput,
  BoqItem,
  BoqItemInput,
  BoqProgressUpdate,
  CostBudget,
  CostType,
  Equipment,
  EquipmentAllocation,
  EquipmentInput,
  EquipmentStatus,
  InsufficientStockError,
  ManpowerRow,
  PaymentInput,
  Project,
  ProjectCost,
  ProjectExpenseInput,
  ProjectInput,
  ProjectStatus,
  ReasonInput,
  Requisition,
  RequisitionInput,
  RequisitionIssue,
  RequisitionIssueLine,
  RequisitionLine,
  SiteLog,
  SiteLogInput,
  Subcontractor,
  SubcontractorInput,
  SubcontractOrder,
  SubcontractOrderInput,
  SubcontractPayment,
  SubcontractStatus,
  Trade,
  Unit,
  Weather,
} from '../types';
import { roundQty } from '../units';
import {
  addNeed,
  applyPayment,
  buildPayment,
  clean,
  isDate,
  isMoney,
  isPct,
  isQty,
  moveStock,
  freeTextFields,
  patchFreeText,
  reasonFields,
  reasonIn,
  stockShortfall,
  type PaymentError,
} from './shared';

/** "1 day" / "12 days" — the English twin of `arabicDays` for texts the data layer writes. */
const englishDays = (count: number): string => `${count} ${count === 1 ? 'day' : 'days'}`;

const PROJECT_TYPES = ['villa', 'commercial', 'infrastructure', 'fit_out'];
const COST_TYPES: readonly CostType[] = ['material', 'labor', 'equipment', 'subcontract', 'other'];
const TRADES: readonly Trade[] = [
  'foreman', 'mason', 'carpenter', 'steel_fixer', 'labourer', 'electrician', 'plumber', 'painter', 'operator',
];
const WEATHER: readonly Weather[] = ['clear', 'hot', 'humid', 'windy', 'dusty', 'rain'];
const EQUIPMENT_TYPES = ['excavator', 'loader', 'mixer', 'lighting', 'compactor', 'scaffolding', 'vehicle', 'crane', 'pump', 'other'];
const BOQ_UNITS: readonly Unit[] = [
  'bag', 'ton', 'pallet', 'bar', 'pcs', 'm3', 'trip', 'sheet', 'roll', 'length', 'kg', 'carton',
  'box', 'bundle', 'drum', 'gallon', 'litre', 'm2', 'm', 'set', 'nr', 'ls', 'day',
];

const COST_LEDGER: Record<CostType, LedgerCode> = {
  material: LEDGER.SITE_MATERIALS,
  labor: LEDGER.SITE_LABOR,
  equipment: LEDGER.EQUIPMENT,
  subcontract: LEDGER.SUBCONTRACT,
  other: LEDGER.SITE_EXPENSES,
};

/* -------------------------------------------------------------------------- */
/*  Projects                                                                  */
/* -------------------------------------------------------------------------- */

type ProjectError = 'forbidden' | 'not_found' | 'invalid_input' | 'invalid_amount' | 'invalid_date' | 'invalid_status';

type ProjectTerms = Pick<
  Project,
  | 'name_ar' | 'name_en' | 'clientName_ar' | 'clientName_en' | 'location_ar' | 'location_en' | 'wilayat_ar' | 'wilayat_en'
  | 'type' | 'contractValue' | 'startDate' | 'handoverDate' | 'advancePct' | 'advanceRecoveryPct' | 'retentionPct'
  | 'retentionCapPct' | 'dlpMonths' | 'paymentTermsDays' | 'siteEngineerId' | 'qsId'
>;

function projectProblem(p: ProjectTerms): 'invalid_input' | 'invalid_amount' | 'invalid_date' | null {
  if (!p.name_ar || !p.name_en || !p.clientName_ar || !p.clientName_en || !p.location_ar || !p.location_en) return 'invalid_input';
  if (!PROJECT_TYPES.includes(p.type) || !p.siteEngineerId || !p.qsId) return 'invalid_input';
  if (!isMoney(p.contractValue) || p.contractValue <= 0) return 'invalid_amount';
  if (!isDate(p.startDate) || !isDate(p.handoverDate) || p.handoverDate <= p.startDate) return 'invalid_date';
  if (!isPct(p.advancePct) || !isPct(p.advanceRecoveryPct) || !isPct(p.retentionPct)) return 'invalid_input';
  if (p.retentionCapPct !== undefined && !isPct(p.retentionCapPct)) return 'invalid_input';
  if (!Number.isInteger(p.dlpMonths) || p.dlpMonths < 0 || p.dlpMonths > 120) return 'invalid_input';
  if (!Number.isInteger(p.paymentTermsDays) || p.paymentTermsDays < 0 || p.paymentTermsDays > 365) return 'invalid_input';
  return null;
}

export function createProject(tx: Tx, input: ProjectInput): Result<Project, Exclude<ProjectError, 'not_found'>> {
  if (!tx.can(CAN.manageProjects)) return err('forbidden');
  const terms: ProjectTerms = {
    name_ar: clean(input.name_ar),
    name_en: clean(input.name_en),
    clientName_ar: clean(input.clientName_ar),
    clientName_en: clean(input.clientName_en),
    location_ar: clean(input.location_ar),
    location_en: clean(input.location_en),
    wilayat_ar: clean(input.wilayat_ar),
    wilayat_en: clean(input.wilayat_en),
    type: input.type,
    contractValue: input.contractValue,
    startDate: input.startDate,
    handoverDate: input.handoverDate,
    advancePct: input.advancePct,
    advanceRecoveryPct: input.advanceRecoveryPct,
    retentionPct: input.retentionPct,
    ...(input.retentionCapPct !== undefined ? { retentionCapPct: input.retentionCapPct } : {}),
    dlpMonths: input.dlpMonths,
    paymentTermsDays: input.paymentTermsDays ?? 30,
    siteEngineerId: clean(input.siteEngineerId),
    qsId: clean(input.qsId),
  };
  const problem = projectProblem(terms);
  if (problem) return err(problem);
  const status = input.status ?? 'planning';
  if (status !== 'planning' && status !== 'active') return err('invalid_status');
  const project: Project = {
    ...terms,
    id: tx.id('prj'),
    code: tx.number('PRJ', { pad: 3 }),
    clientContact: '',
    ...freeTextFields('clientContact', input.clientContact, input.clientContact_ar, input.clientContact_en),
    clientPhone: clean(input.clientPhone),
    status,
    advanceReceived: 0,
    advanceReceipts: [],
    createdBy: tx.userId,
    createdAt: tx.now,
  };
  tx.add('projects', project);
  tx.log(
    'create',
    'project',
    project.code,
    {
      en: `Registered project ${project.code} — ${project.name_en} (contract ${formatOMR(project.contractValue, 'en')})`,
      ar: `تسجيل المشروع ${project.code} — ${project.name_ar} (قيمة العقد ${formatOMR(project.contractValue, 'ar')})`,
    },
    { contractValue: project.contractValue, retentionPct: project.retentionPct, advancePct: project.advancePct },
  );
  return ok(project);
}

export type ProjectPatch = Partial<Omit<ProjectInput, 'status'>>;

export function updateProject(tx: Tx, projectId: string, patch: ProjectPatch): Result<Project, ProjectError> {
  if (!tx.can(CAN.manageProjects)) return err('forbidden');
  const current = tx.find('projects', projectId);
  if (!current) return err('not_found');
  if (current.status === 'closed') return err('invalid_status');
  const text = (value: string | undefined, fallback: string) => (value !== undefined ? clean(value) : fallback);
  const next: Project = {
    ...current,
    name_ar: text(patch.name_ar, current.name_ar),
    name_en: text(patch.name_en, current.name_en),
    clientName_ar: text(patch.clientName_ar, current.clientName_ar),
    clientName_en: text(patch.clientName_en, current.clientName_en),
    location_ar: text(patch.location_ar, current.location_ar),
    location_en: text(patch.location_en, current.location_en),
    wilayat_ar: text(patch.wilayat_ar, current.wilayat_ar),
    wilayat_en: text(patch.wilayat_en, current.wilayat_en),
    clientContact: text(patch.clientContact, current.clientContact),
    clientPhone: text(patch.clientPhone, current.clientPhone),
    type: patch.type ?? current.type,
    contractValue: patch.contractValue ?? current.contractValue,
    startDate: patch.startDate ?? current.startDate,
    handoverDate: patch.handoverDate ?? current.handoverDate,
    advancePct: patch.advancePct ?? current.advancePct,
    advanceRecoveryPct: patch.advanceRecoveryPct ?? current.advanceRecoveryPct,
    retentionPct: patch.retentionPct ?? current.retentionPct,
    dlpMonths: patch.dlpMonths ?? current.dlpMonths,
    paymentTermsDays: patch.paymentTermsDays ?? current.paymentTermsDays,
    siteEngineerId: text(patch.siteEngineerId, current.siteEngineerId),
    qsId: text(patch.qsId, current.qsId),
  };
  patchFreeText(next, 'clientContact', patch);
  next.clientContact ??= '';
  if ('retentionCapPct' in patch) {
    if (patch.retentionCapPct === undefined) delete next.retentionCapPct;
    else next.retentionCapPct = patch.retentionCapPct;
  }
  const problem = projectProblem(next);
  if (problem) return err(problem);
  // Contract terms are frozen once a certificate has been certified — changes go through variation orders.
  const termsChanged =
    next.contractValue !== current.contractValue ||
    next.retentionPct !== current.retentionPct ||
    next.retentionCapPct !== current.retentionCapPct ||
    next.advanceRecoveryPct !== current.advanceRecoveryPct ||
    next.advancePct !== current.advancePct;
  if (termsChanged && tx.data.ipcs.some((ipc) => ipc.projectId === projectId && isCertified(ipc))) return err('invalid_status');
  if (next.advanceReceived > percentOf(next.contractValue, next.advancePct)) return err('invalid_amount');
  tx.put('projects', next);
  tx.log(
    'update',
    'project',
    next.code,
    termsChanged
      ? {
          en: `Changed contract terms of ${next.code}: value ${formatOMR(next.contractValue, 'en')}, retention ${next.retentionPct}%, advance ${next.advancePct}%`,
          ar: `تعديل شروط عقد المشروع ${next.code}: القيمة ${formatOMR(next.contractValue, 'ar')}، المحتجز ${next.retentionPct}%، الدفعة المقدمة ${next.advancePct}%`,
        }
      : { en: `Updated project ${next.code} — ${next.name_en}`, ar: `تحديث بيانات المشروع ${next.code} — ${next.name_ar}` },
    { contractValue: next.contractValue },
  );
  return ok(next);
}

const STATUS_FLOW: Record<ProjectStatus, readonly ProjectStatus[]> = {
  planning: ['active'],
  active: ['on_hold', 'completed'],
  on_hold: ['active', 'completed'],
  completed: ['closed'],
  closed: [],
};

export function setProjectStatus(
  tx: Tx,
  projectId: string,
  status: ProjectStatus,
  opts: { practicalCompletionDate?: ISODate } = {},
): Result<Project, 'forbidden' | 'not_found' | 'invalid_status' | 'invalid_date' | 'future_date' | 'retention_outstanding'> {
  if (!tx.can(CAN.manageProjects)) return err('forbidden');
  const current = tx.find('projects', projectId);
  if (!current) return err('not_found');
  if (!STATUS_FLOW[current.status].includes(status)) return err('invalid_status');
  const next: Project = { ...current, status };
  if (status === 'completed') {
    const date = opts.practicalCompletionDate ?? tx.today;
    if (!isDate(date) || date < current.startDate) return err('invalid_date');
    if (date > tx.today) return err('future_date');
    next.practicalCompletionDate = date;
  }
  if (status === 'closed') {
    // A project is closed once the client has released all retention and no certificate is open.
    if (retentionPosition(tx.data, projectId).balance > 0) return err('retention_outstanding');
    if (tx.data.ipcs.some((ipc) => ipc.projectId === projectId && !isCertified(ipc))) return err('invalid_status');
  }
  tx.put('projects', next);
  tx.log(
    'status',
    'project',
    next.code,
    status === 'completed'
      ? {
          en: `Project ${next.code} reached practical completion on ${next.practicalCompletionDate}; ${next.dlpMonths}-month defects liability period started`,
          ar: `بلغ المشروع ${next.code} الإنجاز العملي بتاريخ ${next.practicalCompletionDate}؛ بدأت فترة ضمان العيوب (${next.dlpMonths} شهراً)`,
        }
      : { en: `Project ${next.code} status changed to ${status.replace('_', ' ')}`, ar: `تغيير حالة المشروع ${next.code}` },
    { from: current.status, to: status },
  );
  return ok(next);
}

/** A project that can take costs, requisitions, site logs and equipment. */
const isLive = (project: Project | undefined): project is Project => !!project && project.status === 'active';

/* -------------------------------------------------------------------------- */
/*  BOQ                                                                       */
/* -------------------------------------------------------------------------- */

type BoqError = 'forbidden' | 'not_found' | 'invalid_input' | 'invalid_amount' | 'invalid_status' | 'duplicate_code';

function validBudget(budget: CostBudget | undefined): budget is CostBudget {
  return !!budget && isMoney(budget.material) && isMoney(budget.labor) && isMoney(budget.equipment) && isMoney(budget.subcontract);
}

export function addBoqItem(tx: Tx, projectId: string, input: BoqItemInput): Result<BoqItem, BoqError> {
  if (!tx.can(CAN.manageBoq)) return err('forbidden');
  const project = tx.find('projects', projectId);
  if (!project) return err('not_found');
  if (project.status === 'closed') return err('invalid_status');
  const code = clean(input.code).toUpperCase();
  const fields = {
    section_ar: clean(input.section_ar),
    section_en: clean(input.section_en),
    description_ar: clean(input.description_ar),
    description_en: clean(input.description_en),
  };
  if (!code || !fields.section_ar || !fields.section_en || !fields.description_ar || !fields.description_en) return err('invalid_input');
  if (!BOQ_UNITS.includes(input.unit) || !isQty(input.quantity)) return err('invalid_input');
  if (!isMoney(input.rate) || !validBudget(input.budget)) return err('invalid_amount');
  const siblings = tx.data.boqItems.filter((b) => b.projectId === projectId);
  if (siblings.some((b) => b.code.toUpperCase() === code)) return err('duplicate_code');
  const item: BoqItem = {
    id: tx.id('boq'),
    projectId,
    code,
    ...fields,
    unit: input.unit,
    quantity: input.quantity,
    rate: input.rate,
    amount: lineTotal(input.rate, input.quantity),
    budget: { ...input.budget },
    progressPct: 0,
    sort: siblings.reduce((max, b) => Math.max(max, b.sort), 0) + 1,
  };
  tx.add('boqItems', item);
  tx.log(
    'create',
    'boq_item',
    `${project.code}/${code}`,
    {
      en: `Added BOQ item ${code} to ${project.code} — ${item.description_en} (${formatOMR(item.amount, 'en')})`,
      ar: `إضافة البند ${code} إلى جدول كميات المشروع ${project.code} — ${item.description_ar} (${formatOMR(item.amount, 'ar')})`,
    },
    { amount: item.amount },
  );
  return ok(item);
}

export function updateBoqItem(tx: Tx, itemId: string, patch: Partial<BoqItemInput>): Result<BoqItem, BoqError> {
  if (!tx.can(CAN.manageBoq)) return err('forbidden');
  const current = tx.find('boqItems', itemId);
  if (!current) return err('not_found');
  const project = tx.find('projects', current.projectId);
  if (!project) return err('not_found');
  if (project.status === 'closed') return err('invalid_status');
  const text = (value: string | undefined, fallback: string) => (value !== undefined ? clean(value) : fallback);
  const quantity = patch.quantity ?? current.quantity;
  const rate = patch.rate ?? current.rate;
  const next: BoqItem = {
    ...current,
    code: patch.code !== undefined ? clean(patch.code).toUpperCase() : current.code,
    section_ar: text(patch.section_ar, current.section_ar),
    section_en: text(patch.section_en, current.section_en),
    description_ar: text(patch.description_ar, current.description_ar),
    description_en: text(patch.description_en, current.description_en),
    unit: patch.unit ?? current.unit,
    quantity,
    rate,
    budget: patch.budget ? { ...patch.budget } : current.budget,
  };
  if (!next.code || !next.section_ar || !next.section_en || !next.description_ar || !next.description_en) return err('invalid_input');
  if (!BOQ_UNITS.includes(next.unit) || !isQty(quantity)) return err('invalid_input');
  if (!isMoney(rate) || !validBudget(next.budget)) return err('invalid_amount');
  if (tx.data.boqItems.some((b) => b.projectId === current.projectId && b.id !== itemId && b.code.toUpperCase() === next.code)) {
    return err('duplicate_code');
  }
  next.amount = lineTotal(rate, quantity);
  tx.put('boqItems', next);
  tx.log(
    'update',
    'boq_item',
    `${project.code}/${next.code}`,
    {
      en: `Updated BOQ item ${next.code} of ${project.code} (${formatOMR(next.amount, 'en')})`,
      ar: `تحديث البند ${next.code} في جدول كميات المشروع ${project.code} (${formatOMR(next.amount, 'ar')})`,
    },
    { amount: next.amount },
  );
  return ok(next);
}

export function setBoqProgress(
  tx: Tx,
  itemId: string,
  progressPct: number,
): Result<BoqItem, 'forbidden' | 'not_found' | 'invalid_input' | 'invalid_status'> {
  if (!tx.can(CAN.manageBoq)) return err('forbidden');
  const current = tx.find('boqItems', itemId);
  if (!current) return err('not_found');
  const project = tx.find('projects', current.projectId);
  if (!project) return err('not_found');
  if (project.status === 'closed') return err('invalid_status');
  if (!isPct(progressPct)) return err('invalid_input');
  const next: BoqItem = { ...current, progressPct, progressUpdatedAt: tx.now, progressAsOf: tx.today };
  tx.put('boqItems', next);
  tx.log(
    'update',
    'boq_progress',
    `${project.code}/${next.code}`,
    {
      en: `Progress of ${project.code} item ${next.code} set to ${progressPct}% (was ${current.progressPct}%)`,
      ar: `تحديث نسبة إنجاز البند ${next.code} في المشروع ${project.code} إلى ${progressPct}% (كانت ${current.progressPct}%)`,
    },
    { from: current.progressPct, to: progressPct },
  );
  return ok(next);
}

function boqItemOf(tx: Tx, projectId: string, boqItemId: string | undefined): BoqItem | null | undefined {
  if (!boqItemId) return undefined;
  const item = tx.find('boqItems', boqItemId);
  return item && item.projectId === projectId ? item : null;
}

/* -------------------------------------------------------------------------- */
/*  Direct project expenses                                                   */
/* -------------------------------------------------------------------------- */

export function recordProjectExpense(
  tx: Tx,
  projectId: string,
  input: ProjectExpenseInput,
): Result<
  ProjectCost,
  'forbidden' | 'not_found' | 'project_not_active' | 'invalid_input' | 'invalid_amount' | 'invalid_date' | 'future_date'
> {
  if (!tx.can(CAN.manageProjects)) return err('forbidden');
  const project = tx.find('projects', projectId);
  if (!project) return err('not_found');
  if (project.status !== 'active' && project.status !== 'completed') return err('project_not_active');
  const item = boqItemOf(tx, projectId, input.boqItemId);
  if (item === null) return err('not_found');
  const description_ar = clean(input.description_ar);
  const description_en = clean(input.description_en);
  const reference = clean(input.reference);
  if (!COST_TYPES.includes(input.type) || !description_ar || !description_en || !reference) return err('invalid_input');
  const vat = input.vat ?? 0;
  if (!isMoney(input.amount) || input.amount <= 0 || !isMoney(vat)) return err('invalid_amount');
  const date = input.date ?? tx.today;
  if (!isDate(date) || date < project.startDate) return err('invalid_date');
  if (date > tx.today) return err('future_date');

  const number = tx.number('PEX');
  const cost: ProjectCost = {
    id: tx.id('cost'),
    projectId,
    ...(item ? { boqItemId: item.id } : {}),
    date,
    type: input.type,
    amount: input.amount,
    ref: number,
    externalRef: reference,
    source: 'expense',
    description_ar,
    description_en,
    createdBy: tx.userId,
  };
  tx.add('projectCosts', cost);
  tx.post({
    date,
    category: COST_LEDGER[input.type],
    amount: input.amount,
    vat,
    ref: number,
    refType: 'project_expense',
    dimension: project.code,
    memo_en: description_en,
    memo_ar: description_ar,
  });
  tx.log(
    'post',
    'project_expense',
    number,
    {
      en: `Booked ${formatOMR(input.amount, 'en')} ${input.type} expense to ${project.code} — ${description_en} (${reference})`,
      ar: `قيد مصروف بمبلغ ${formatOMR(input.amount, 'ar')} على المشروع ${project.code} — ${description_ar} (${reference})`,
    },
    { project: project.code, type: input.type, amount: input.amount, vat, reference },
  );
  return ok(cost);
}

/* -------------------------------------------------------------------------- */
/*  Site material requisitions                                                */
/* -------------------------------------------------------------------------- */

export function createRequisition(
  tx: Tx,
  input: RequisitionInput,
): Result<
  Requisition,
  'forbidden' | 'not_found' | 'project_not_active' | 'invalid_date' | 'invalid_lines' | 'invalid_unit' | 'sku_inactive'
> {
  if (!tx.can(CAN.requisition)) return err('forbidden');
  const project = tx.find('projects', input?.projectId);
  if (!project) return err('not_found');
  if (!isLive(project)) return err('project_not_active');
  const item = boqItemOf(tx, project.id, input.boqItemId);
  if (item === null) return err('not_found');
  if (!isDate(input.neededBy) || input.neededBy < tx.today) return err('invalid_date');
  if (!Array.isArray(input.lines) || input.lines.length === 0) return err('invalid_lines');

  const lines: RequisitionLine[] = [];
  for (const line of input.lines) {
    const sku = line ? tx.find('skus', line.skuId) : undefined;
    const base = requisitionBaseQty(sku, line);
    if (!base.ok || !sku) return base.ok ? err('not_found') : base;
    const qty = base.value;
    const existing = lines.find((l) => l.skuId === sku.id);
    if (existing) existing.qty = roundQty(existing.qty + qty);
    else {
      lines.push({
        id: tx.id('rl'),
        skuId: sku.id,
        skuCode: sku.code,
        name_ar: sku.name_ar,
        name_en: sku.name_en,
        unit: sku.baseUnit,
        qty,
        issuedQty: 0,
      });
    }
  }
  const requisition: Requisition = {
    id: tx.id('mr'),
    number: tx.number('MR'),
    projectId: project.id,
    ...(item ? { boqItemId: item.id } : {}),
    requestedBy: tx.userId,
    requestedAt: tx.now,
    date: tx.today,
    neededBy: input.neededBy,
    lines,
    status: 'submitted',
    ...freeTextFields('note', input.note, input.note_ar, input.note_en),
    issues: [],
    issuedCost: 0,
  };
  tx.add('requisitions', requisition);
  tx.log(
    'create',
    'requisition',
    requisition.number,
    {
      en: `Raised material requisition ${requisition.number} for ${project.code} (${lines.length} item(s), needed by ${input.neededBy})`,
      ar: `إنشاء طلب المواد ${requisition.number} للمشروع ${project.code} (${lines.length} صنف، مطلوب قبل ${input.neededBy})`,
    },
    { project: project.code, lines: lines.length },
  );
  return ok(requisition);
}

type RequisitionFlowError = 'forbidden' | 'not_found' | 'invalid_status';

export function approveRequisition(tx: Tx, requisitionId: string): Result<Requisition, RequisitionFlowError> {
  if (!tx.can(CAN.approveRequisition)) return err('forbidden');
  const current = tx.find('requisitions', requisitionId);
  if (!current) return err('not_found');
  if (current.status !== 'submitted') return err('invalid_status');
  const next: Requisition = { ...current, status: 'approved', decidedBy: tx.userId, decidedAt: tx.now };
  tx.put('requisitions', next);
  const project = tx.find('projects', current.projectId);
  tx.log(
    'approve',
    'requisition',
    next.number,
    {
      en: `Approved material requisition ${next.number} for ${project?.code ?? ''}`,
      ar: `اعتماد طلب المواد ${next.number} للمشروع ${project?.code ?? ''}`,
    },
    { project: project?.code ?? '' },
  );
  return ok(next);
}

export function rejectRequisition(
  tx: Tx,
  requisitionId: string,
  reason: ReasonInput,
): Result<Requisition, RequisitionFlowError | 'reason_required'> {
  if (!tx.can(CAN.approveRequisition)) return err('forbidden');
  const current = tx.find('requisitions', requisitionId);
  if (!current) return err('not_found');
  if (current.status !== 'submitted') return err('invalid_status');
  if (!reasonIn(reason, 'ar')) return err('reason_required');
  const next: Requisition = {
    ...current,
    status: 'rejected',
    decidedBy: tx.userId,
    decidedAt: tx.now,
    ...reasonFields('rejectionReason', reason),
  };
  tx.put('requisitions', next);
  tx.log('reject', 'requisition', next.number, {
    en: `Rejected material requisition ${next.number} — ${reasonIn(reason, 'en')}`,
    ar: `رفض طلب المواد ${next.number} — ${reasonIn(reason, 'ar')}`,
  });
  return ok(next);
}

export function cancelRequisition(tx: Tx, requisitionId: string): Result<Requisition, RequisitionFlowError> {
  if (!tx.can(CAN.requisition)) return err('forbidden');
  const current = tx.find('requisitions', requisitionId);
  if (!current) return err('not_found');
  if (current.status !== 'submitted' && current.status !== 'approved') return err('invalid_status');
  // A site engineer may only withdraw their own request.
  if (!tx.isManager && current.requestedBy !== tx.userId) return err('forbidden');
  const next: Requisition = { ...current, status: 'cancelled' };
  tx.put('requisitions', next);
  tx.log('status', 'requisition', next.number, {
    en: `Cancelled material requisition ${next.number}`,
    ar: `إلغاء طلب المواد ${next.number}`,
  });
  return ok(next);
}

export function closeRequisition(tx: Tx, requisitionId: string): Result<Requisition, RequisitionFlowError> {
  if (!tx.can(CAN.requisition) && !tx.can(CAN.issueRequisition)) return err('forbidden');
  const current = tx.find('requisitions', requisitionId);
  if (!current) return err('not_found');
  if (current.status !== 'partially_issued') return err('invalid_status');
  const next: Requisition = { ...current, status: 'issued' };
  tx.put('requisitions', next);
  tx.log('status', 'requisition', next.number, {
    en: `Closed material requisition ${next.number} with the unissued balance dropped`,
    ar: `إقفال طلب المواد ${next.number} مع إسقاط الكميات غير المصروفة`,
  });
  return ok(next);
}

export function issueRequisition(
  tx: Tx,
  requisitionId: string,
  lines?: readonly { lineId: string; qty: number }[],
): Result<
  Requisition,
  | 'forbidden'
  | 'not_found'
  | 'invalid_status'
  | 'project_not_active'
  | 'invalid_lines'
  | 'exceeds_requested'
  | 'nothing_to_issue'
  | InsufficientStockError
> {
  if (!tx.can(CAN.issueRequisition)) return err('forbidden');
  const requisition = tx.find('requisitions', requisitionId);
  if (!requisition) return err('not_found');
  if (requisition.status !== 'approved' && requisition.status !== 'partially_issued') return err('invalid_status');
  const project = tx.find('projects', requisition.projectId);
  if (!project) return err('not_found');
  if (!isLive(project)) return err('project_not_active');

  const picked: { line: RequisitionLine; qty: number }[] = [];
  if (lines === undefined) {
    for (const line of requisition.lines) {
      const remaining = roundQty(line.qty - line.issuedQty);
      if (remaining > 0) picked.push({ line, qty: remaining });
    }
  } else {
    if (!Array.isArray(lines)) return err('invalid_lines');
    const seen = new Set<string>();
    for (const input of lines) {
      const line = requisition.lines.find((l) => l.id === input.lineId);
      if (!line || seen.has(input.lineId) || !isQty(input.qty)) return err('invalid_lines');
      seen.add(input.lineId);
      const qty = roundQty(input.qty);
      if (qty <= 0) return err('invalid_lines');
      if (qty > roundQty(line.qty - line.issuedQty) + 1e-6) return err('exceeds_requested');
      picked.push({ line, qty });
    }
  }
  if (picked.length === 0) return err('nothing_to_issue');
  const needs = new Map<string, number>();
  for (const { line, qty } of picked) addNeed(needs, line.skuId, qty);
  const shortfall = stockShortfall(tx, needs);
  if (shortfall) return err(shortfall);

  const issueLines: RequisitionIssueLine[] = [];
  for (const { line, qty } of picked) {
    const { before, after, movement } = moveStock(tx, line.skuId, {
      qty: -qty,
      type: 'requisition',
      ref: requisition.number,
      refType: 'requisition',
      refId: requisition.id,
      projectId: project.id,
    });
    const cost = -movement.value;
    issueLines.push({
      lineId: line.id,
      skuId: line.skuId,
      qty,
      unitCost: movement.unitCost,
      cost,
      stockBefore: before.stockQty,
      stockAfter: after.stockQty,
    });
    // Internal transfer at cost: straight to the project's actual job cost.
    tx.add('projectCosts', {
      id: tx.id('cost'),
      projectId: project.id,
      ...(requisition.boqItemId ? { boqItemId: requisition.boqItemId } : {}),
      date: tx.today,
      type: 'material',
      amount: cost,
      ref: requisition.number,
      source: 'requisition',
      refId: requisition.id,
      description_ar: `${line.name_ar} — ${qty} × ${line.skuCode}`,
      description_en: `${line.name_en} — ${qty} × ${line.skuCode}`,
      createdBy: tx.userId,
    });
  }
  const total = issueLines.reduce((s, l) => s + l.cost, 0);
  const issue: RequisitionIssue = { id: tx.id('iss'), date: tx.today, at: tx.now, issuedBy: tx.userId, lines: issueLines, total };
  const nextLines = requisition.lines.map((l) => {
    const issued = picked.find((p) => p.line.id === l.id);
    return issued ? { ...l, issuedQty: roundQty(l.issuedQty + issued.qty) } : l;
  });
  const complete = nextLines.every((l) => l.issuedQty + 1e-6 >= l.qty);
  const next: Requisition = {
    ...requisition,
    lines: nextLines,
    status: complete ? 'issued' : 'partially_issued',
    issues: [...requisition.issues, issue],
    issuedCost: requisition.issuedCost + total,
  };
  tx.put('requisitions', next);
  // No revenue and no VAT — the warehouse and the site are the same company.
  tx.post({
    category: LEDGER.SITE_MATERIALS,
    amount: total,
    ref: requisition.number,
    refType: 'requisition',
    dimension: project.code,
    memo_en: `Warehouse issue to ${project.code}`,
    memo_ar: `صرف مواد من المستودع إلى المشروع ${project.code}`,
  });
  tx.log(
    'stock',
    'requisition',
    requisition.number,
    {
      en: `Issued ${issueLines.length} item(s) on ${requisition.number} to ${project.code} — ${formatOMR(total, 'en')} posted to job cost${complete ? '' : ' (partial issue)'}`,
      ar: `صرف ${issueLines.length} صنف على طلب المواد ${requisition.number} للمشروع ${project.code} — قيد ${formatOMR(total, 'ar')} على تكلفة المشروع${complete ? '' : ' (صرف جزئي)'}`,
    },
    { project: project.code, cost: total, partial: !complete },
  );
  return ok(next);
}

/**
 * The manager's one-step "approve and issue": approve a submitted requisition, then issue everything on it from
 * the warehouse at average cost — the owner's "manager approval → stock auto-deducts and posts to the project's
 * job cost". All or nothing: when the stock does not cover every line (or the project is not on site) nothing
 * is approved either, and the error says why. Needs both rights (`approveRequisition` and `issueRequisition`).
 */
export function approveAndIssueRequisition(
  tx: Tx,
  requisitionId: string,
): Result<
  Requisition,
  RequisitionFlowError | 'project_not_active' | 'invalid_lines' | 'exceeds_requested' | 'nothing_to_issue' | InsufficientStockError
> {
  if (!tx.can(CAN.approveRequisition) || !tx.can(CAN.issueRequisition)) return err('forbidden');
  const approved = approveRequisition(tx, requisitionId);
  if (!approved.ok) return approved;
  return issueRequisition(tx, requisitionId);
}

/* -------------------------------------------------------------------------- */
/*  Daily site logs                                                           */
/* -------------------------------------------------------------------------- */

type SiteLogError =
  | 'forbidden'
  | 'not_found'
  | 'project_not_active'
  | 'invalid_input'
  | 'invalid_date'
  | 'future_date'
  | 'duplicate_site_log';

function cleanManpower(tx: Tx, projectId: string, rows: readonly ManpowerRow[] | undefined): ManpowerRow[] | null {
  if (!Array.isArray(rows)) return null;
  const out: ManpowerRow[] = [];
  for (const row of rows) {
    if (!TRADES.includes(row.trade)) return null;
    if (!Number.isInteger(row.count) || row.count <= 0) return null;
    if (!isQty(row.hours) || row.hours > 24 || !isMoney(row.dailyRate)) return null;
    const item = boqItemOf(tx, projectId, row.boqItemId);
    if (item === null) return null;
    out.push({ trade: row.trade, count: row.count, hours: row.hours, dailyRate: row.dailyRate, ...(item ? { boqItemId: item.id } : {}) });
  }
  return out;
}

function cleanProgress(tx: Tx, projectId: string, updates: readonly BoqProgressUpdate[] | undefined): BoqProgressUpdate[] | null {
  const out: BoqProgressUpdate[] = [];
  for (const update of updates ?? []) {
    const item = boqItemOf(tx, projectId, update.boqItemId);
    if (!item || !isPct(update.progressPct) || out.some((u) => u.boqItemId === item.id)) return null;
    out.push({ boqItemId: item.id, progressPct: update.progressPct });
  }
  return out;
}

/** Labour cost per BOQ item ('' = not allocated to an item). */
function laborByItem(rows: readonly ManpowerRow[]): Map<string, Baisa> {
  const map = new Map<string, Baisa>();
  for (const row of rows) map.set(row.boqItemId ?? '', (map.get(row.boqItemId ?? '') ?? 0) + manpowerRowCost(row));
  return map;
}

/**
 * Apply a site report's BOQ progress updates as of the report's date. A figure that already refers to a LATER day
 * (a newer report, or the QS's own entry) is left alone: a back-dated or amended old report never takes progress —
 * and with it the next certificate — backwards. Returns how many updates were applied and how many were superseded.
 */
function applyProgress(tx: Tx, updates: readonly BoqProgressUpdate[], asOf: ISODate): { applied: number; superseded: number } {
  let applied = 0;
  let superseded = 0;
  for (const update of updates) {
    const item = tx.find('boqItems', update.boqItemId);
    if (!item) continue;
    if (item.progressAsOf !== undefined && item.progressAsOf > asOf) {
      superseded += 1;
      continue;
    }
    applied += 1;
    if (item.progressPct !== update.progressPct || item.progressAsOf !== asOf) {
      tx.put('boqItems', { ...item, progressPct: update.progressPct, progressUpdatedAt: tx.now, progressAsOf: asOf });
    }
  }
  return { applied, superseded };
}

export const siteLogNumber = (projectCode: string, date: ISODate): string =>
  `DSR-${projectCode.replace(/^PRJ-/, '')}-${date.replace(/-/g, '')}`;

export function addSiteLog(tx: Tx, input: SiteLogInput): Result<SiteLog, SiteLogError> {
  if (!tx.can(CAN.siteLog)) return err('forbidden');
  const project = tx.find('projects', input?.projectId);
  if (!project) return err('not_found');
  if (!isLive(project)) return err('project_not_active');
  const date = input.date ?? tx.today;
  if (!isDate(date) || date < project.startDate) return err('invalid_date');
  if (date > tx.today) return err('future_date');
  if (tx.data.siteLogs.some((l) => l.projectId === project.id && l.date === date)) return err('duplicate_site_log');
  const progress_ar = clean(input.progress_ar);
  const progress_en = clean(input.progress_en);
  if (!WEATHER.includes(input.weather) || !progress_ar || !progress_en) return err('invalid_input');
  const manpower = cleanManpower(tx, project.id, input.manpower);
  const progressUpdates = cleanProgress(tx, project.id, input.progressUpdates);
  if (!manpower || !progressUpdates) return err('invalid_input');

  const number = siteLogNumber(project.code, date);
  const laborCost = laborCostOf(manpower);
  const log: SiteLog = {
    id: tx.id('log'),
    number,
    projectId: project.id,
    date,
    weather: input.weather,
    progress_ar,
    progress_en,
    issues_ar: clean(input.issues_ar),
    issues_en: clean(input.issues_en),
    manpower,
    progressUpdates,
    laborCost,
    loggedBy: tx.userId,
    loggedAt: tx.now,
  };
  tx.add('siteLogs', log);
  for (const [boqItemId, amount] of laborByItem(manpower)) {
    if (!amount) continue;
    tx.add('projectCosts', {
      id: tx.id('cost'),
      projectId: project.id,
      ...(boqItemId ? { boqItemId } : {}),
      date,
      type: 'labor',
      amount,
      ref: number,
      source: 'site_log',
      refId: log.id,
      description_ar: `أجور عمالة الموقع — تقرير ${date}`,
      description_en: `Site labour — daily report ${date}`,
      createdBy: tx.userId,
    });
  }
  const progress = applyProgress(tx, progressUpdates, date);
  tx.post({
    date,
    category: LEDGER.SITE_LABOR,
    amount: laborCost,
    ref: number,
    refType: 'site_log',
    dimension: project.code,
    memo_en: `Site labour ${project.code} — ${date}`,
    memo_ar: `عمالة موقع المشروع ${project.code} — ${date}`,
  });
  const headcount = manpower.reduce((s, r) => s + r.count, 0);
  tx.log(
    'create',
    'site_log',
    number,
    {
      en: `Logged site report for ${project.code} on ${date}: ${headcount} workers, labour ${formatOMR(laborCost, 'en')}, ${progressUpdates.length} progress update(s)`,
      ar: `تسجيل تقرير الموقع للمشروع ${project.code} بتاريخ ${date}: ${headcount} عاملاً، أجور ${formatOMR(laborCost, 'ar')}، ${progressUpdates.length} تحديث للإنجاز`,
    },
    { project: project.code, headcount, laborCost, progressApplied: progress.applied, progressSuperseded: progress.superseded },
  );
  return ok(log);
}

export type SiteLogPatch = Partial<Omit<SiteLogInput, 'projectId' | 'date'>>;

export function updateSiteLog(
  tx: Tx,
  logId: string,
  patch: SiteLogPatch,
): Result<SiteLog, 'forbidden' | 'not_found' | 'invalid_status' | 'invalid_input'> {
  if (!tx.can(CAN.siteLog)) return err('forbidden');
  const current = tx.find('siteLogs', logId);
  if (!current) return err('not_found');
  const project = tx.find('projects', current.projectId);
  if (!project) return err('not_found');
  if (project.status === 'closed') return err('invalid_status');
  const manpower = patch.manpower !== undefined ? cleanManpower(tx, project.id, patch.manpower) : current.manpower;
  const progressUpdates =
    patch.progressUpdates !== undefined ? cleanProgress(tx, project.id, patch.progressUpdates) : current.progressUpdates;
  if (!manpower || !progressUpdates) return err('invalid_input');
  const next: SiteLog = {
    ...current,
    weather: patch.weather ?? current.weather,
    progress_ar: patch.progress_ar !== undefined ? clean(patch.progress_ar) : current.progress_ar,
    progress_en: patch.progress_en !== undefined ? clean(patch.progress_en) : current.progress_en,
    issues_ar: patch.issues_ar !== undefined ? clean(patch.issues_ar) : current.issues_ar,
    issues_en: patch.issues_en !== undefined ? clean(patch.issues_en) : current.issues_en,
    manpower,
    progressUpdates,
    laborCost: laborCostOf(manpower),
    updatedAt: tx.now,
  };
  if (!WEATHER.includes(next.weather) || !next.progress_ar || !next.progress_en) return err('invalid_input');
  tx.put('siteLogs', next);

  // Job cost and the ledger are append-only: a changed attendance posts the difference today.
  const before = laborByItem(current.manpower);
  const after = laborByItem(manpower);
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const delta = (after.get(key) ?? 0) - (before.get(key) ?? 0);
    if (!delta) continue;
    tx.add('projectCosts', {
      id: tx.id('cost'),
      projectId: project.id,
      ...(key ? { boqItemId: key } : {}),
      date: tx.today,
      type: 'labor',
      amount: delta,
      ref: current.number,
      source: 'site_log',
      refId: current.id,
      description_ar: `تصحيح أجور عمالة الموقع — تقرير ${current.date}`,
      description_en: `Site labour correction — daily report ${current.date}`,
      createdBy: tx.userId,
    });
  }
  const delta = next.laborCost - current.laborCost;
  tx.post({
    category: LEDGER.SITE_LABOR,
    amount: delta,
    ref: current.number,
    refType: 'site_log',
    dimension: project.code,
    memo_en: `Site labour correction ${project.code} — ${current.date}`,
    memo_ar: `تصحيح عمالة موقع المشروع ${project.code} — ${current.date}`,
  });
  if (patch.progressUpdates !== undefined) applyProgress(tx, progressUpdates, current.date);
  tx.log(
    'update',
    'site_log',
    current.number,
    {
      en: `Amended site report ${current.number}${delta ? ` — labour cost ${delta > 0 ? '+' : '−'}${formatOMR(Math.abs(delta), 'en')}` : ''}`,
      ar: `تعديل تقرير الموقع ${current.number}${delta ? ` — فرق الأجور ${formatOMR(delta, 'ar')}` : ''}`,
    },
    { project: project.code, laborDelta: delta },
  );
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Equipment                                                                 */
/* -------------------------------------------------------------------------- */

type EquipmentError = 'forbidden' | 'not_found' | 'invalid_input' | 'invalid_amount' | 'duplicate_code';

export function addEquipment(tx: Tx, input: EquipmentInput): Result<Equipment, Exclude<EquipmentError, 'not_found'>> {
  if (!tx.can(CAN.manageEquipment)) return err('forbidden');
  const code = clean(input.code).toUpperCase();
  const name_ar = clean(input.name_ar);
  const name_en = clean(input.name_en);
  if (!code || !name_ar || !name_en || !EQUIPMENT_TYPES.includes(input.type)) return err('invalid_input');
  if (input.ownership !== 'owned' && input.ownership !== 'rented') return err('invalid_input');
  if (!isMoney(input.dailyRate)) return err('invalid_amount');
  if (tx.data.equipment.some((e) => e.code.toUpperCase() === code)) return err('duplicate_code');
  const equipment: Equipment = {
    id: tx.id('eq'),
    code,
    name_ar,
    name_en,
    type: input.type,
    ownership: input.ownership,
    dailyRate: input.dailyRate,
    status: 'available',
    ...(clean(input.plate) ? { plate: clean(input.plate) } : {}),
    ...(clean(input.rentedFrom) ? { rentedFrom: clean(input.rentedFrom) } : {}),
    active: true,
  };
  tx.add('equipment', equipment);
  tx.log('create', 'equipment', code, {
    en: `Added equipment ${code} — ${name_en} (${formatOMR(equipment.dailyRate, 'en')} per day)`,
    ar: `إضافة المعدة ${code} — ${name_ar} (${formatOMR(equipment.dailyRate, 'ar')} في اليوم)`,
  });
  return ok(equipment);
}

export type EquipmentPatch = Partial<EquipmentInput> & { active?: boolean };

export function updateEquipment(
  tx: Tx,
  equipmentId: string,
  patch: EquipmentPatch,
): Result<Equipment, EquipmentError | 'equipment_unavailable'> {
  if (!tx.can(CAN.manageEquipment)) return err('forbidden');
  const current = tx.find('equipment', equipmentId);
  if (!current) return err('not_found');
  const next: Equipment = {
    ...current,
    code: patch.code !== undefined ? clean(patch.code).toUpperCase() : current.code,
    name_ar: patch.name_ar !== undefined ? clean(patch.name_ar) : current.name_ar,
    name_en: patch.name_en !== undefined ? clean(patch.name_en) : current.name_en,
    type: patch.type ?? current.type,
    ownership: patch.ownership ?? current.ownership,
    dailyRate: patch.dailyRate ?? current.dailyRate,
    active: patch.active ?? current.active,
  };
  for (const key of ['plate', 'rentedFrom'] as const) {
    if (patch[key] === undefined) continue;
    const value = clean(patch[key]);
    if (value) next[key] = value;
    else delete next[key];
  }
  if (!next.code || !next.name_ar || !next.name_en || !EQUIPMENT_TYPES.includes(next.type)) return err('invalid_input');
  if (next.ownership !== 'owned' && next.ownership !== 'rented') return err('invalid_input');
  if (!isMoney(next.dailyRate)) return err('invalid_amount');
  if (tx.data.equipment.some((e) => e.id !== equipmentId && e.code.toUpperCase() === next.code)) return err('duplicate_code');
  if (!next.active && current.status === 'allocated') return err('equipment_unavailable');
  tx.put('equipment', next);
  tx.log('update', 'equipment', next.code, {
    en: `Updated equipment ${next.code} — ${next.name_en}`,
    ar: `تحديث بيانات المعدة ${next.code} — ${next.name_ar}`,
  });
  return ok(next);
}

export function setEquipmentStatus(
  tx: Tx,
  equipmentId: string,
  status: Extract<EquipmentStatus, 'available' | 'maintenance'>,
): Result<Equipment, 'forbidden' | 'not_found' | 'invalid_status' | 'equipment_unavailable'> {
  if (!tx.can(CAN.manageEquipment)) return err('forbidden');
  const current = tx.find('equipment', equipmentId);
  if (!current) return err('not_found');
  if (status !== 'available' && status !== 'maintenance') return err('invalid_status');
  if (current.status === 'allocated') return err('equipment_unavailable');
  if (current.status === status) return err('invalid_status');
  const next: Equipment = { ...current, status };
  tx.put('equipment', next);
  tx.log('status', 'equipment', next.code, {
    en: status === 'maintenance' ? `Equipment ${next.code} sent to maintenance` : `Equipment ${next.code} back in service`,
    ar: status === 'maintenance' ? `إحالة المعدة ${next.code} إلى الصيانة` : `إعادة المعدة ${next.code} إلى الخدمة`,
  });
  return ok(next);
}

type AllocationError =
  | 'forbidden'
  | 'not_found'
  | 'project_not_active'
  | 'invalid_date'
  | 'future_date'
  | 'invalid_amount'
  | 'equipment_unavailable';

/**
 * `immediate`: the machine goes on site now (direct allocation), so the first day cannot be in the future.
 * A request may name a later day. Either way the machine cannot be charged to a project before it started.
 */
function draftAllocation(
  tx: Tx,
  input: AllocationInput,
  immediate: boolean,
): Result<{ equipment: Equipment; project: Project; allocation: Omit<EquipmentAllocation, 'status' | 'number'> }, AllocationError> {
  const equipment = tx.find('equipment', input?.equipmentId);
  const project = tx.find('projects', input?.projectId);
  if (!equipment || !project) return err('not_found');
  if (!isLive(project)) return err('project_not_active');
  if (!equipment.active) return err('equipment_unavailable');
  const item = boqItemOf(tx, project.id, input.boqItemId);
  if (item === null) return err('not_found');
  const from = input.from ?? tx.today;
  if (!isDate(from) || from < project.startDate) return err('invalid_date');
  if (immediate && from > tx.today) return err('future_date');
  if (input.plannedTo !== undefined && (!isDate(input.plannedTo) || input.plannedTo < from)) return err('invalid_date');
  const dailyRate = input.dailyRate ?? equipment.dailyRate;
  if (!isMoney(dailyRate)) return err('invalid_amount');
  return ok({
    equipment,
    project,
    allocation: {
      id: tx.id('alloc'),
      equipmentId: equipment.id,
      projectId: project.id,
      ...(item ? { boqItemId: item.id } : {}),
      from,
      ...(input.plannedTo ? { plannedTo: input.plannedTo } : {}),
      dailyRate,
      cost: 0,
      requestedBy: tx.userId,
      requestedAt: tx.now,
      ...freeTextFields('note', input.note, input.note_ar, input.note_en),
    },
  });
}

/**
 * A machine is on one site at a time — in hindsight too: a back-dated first day cannot fall inside an earlier
 * stay of the same machine (its days would be charged twice). Handing it over on the day it was released is fine.
 */
function overlapsEarlierStay(tx: Tx, equipmentId: string, from: ISODate): boolean {
  return tx.data.equipmentAllocations.some(
    (a) => a.equipmentId === equipmentId && a.status === 'released' && a.to !== undefined && a.to >= a.from && from < a.to,
  );
}

export function requestEquipment(tx: Tx, input: AllocationInput): Result<EquipmentAllocation, AllocationError> {
  if (!tx.can(CAN.requestEquipment)) return err('forbidden');
  const draft = draftAllocation(tx, input, false);
  if (!draft.ok) return draft;
  const { equipment, project } = draft.value;
  const allocation: EquipmentAllocation = { ...draft.value.allocation, number: tx.number('EQA'), status: 'requested' };
  tx.add('equipmentAllocations', allocation);
  tx.log('create', 'equipment_request', allocation.number, {
    en: `Requested ${equipment.code} (${equipment.name_en}) for ${project.code} from ${allocation.from}`,
    ar: `طلب المعدة ${equipment.code} (${equipment.name_ar}) للمشروع ${project.code} اعتباراً من ${allocation.from}`,
  });
  return ok(allocation);
}

export function allocateEquipment(tx: Tx, input: AllocationInput): Result<EquipmentAllocation, AllocationError> {
  if (!tx.can(CAN.manageEquipment)) return err('forbidden');
  const draft = draftAllocation(tx, input, true);
  if (!draft.ok) return draft;
  const { equipment, project } = draft.value;
  if (equipment.status !== 'available') return err('equipment_unavailable');
  if (overlapsEarlierStay(tx, equipment.id, draft.value.allocation.from)) return err('equipment_unavailable');
  const allocation: EquipmentAllocation = {
    ...draft.value.allocation,
    number: tx.number('EQA'),
    status: 'active',
    approvedBy: tx.userId,
  };
  tx.add('equipmentAllocations', allocation);
  tx.put('equipment', { ...equipment, status: 'allocated' });
  tx.log(
    'create',
    'equipment_allocation',
    allocation.number,
    {
      en: `Allocated ${equipment.code} (${equipment.name_en}) to ${project.code} from ${allocation.from} at ${formatOMR(allocation.dailyRate, 'en')} per day`,
      ar: `تخصيص المعدة ${equipment.code} (${equipment.name_ar}) للمشروع ${project.code} اعتباراً من ${allocation.from} بسعر ${formatOMR(allocation.dailyRate, 'ar')} في اليوم`,
    },
    { project: project.code, dailyRate: allocation.dailyRate },
  );
  return ok(allocation);
}

export function approveEquipmentRequest(
  tx: Tx,
  allocationId: string,
): Result<EquipmentAllocation, 'forbidden' | 'not_found' | 'invalid_status' | 'project_not_active' | 'equipment_unavailable'> {
  if (!tx.can(CAN.manageEquipment)) return err('forbidden');
  const current = tx.find('equipmentAllocations', allocationId);
  if (!current) return err('not_found');
  if (current.status !== 'requested') return err('invalid_status');
  const equipment = tx.find('equipment', current.equipmentId);
  const project = tx.find('projects', current.projectId);
  if (!equipment || !project) return err('not_found');
  if (!isLive(project)) return err('project_not_active');
  if (equipment.status !== 'available' || !equipment.active) return err('equipment_unavailable');
  if (overlapsEarlierStay(tx, equipment.id, current.from)) return err('equipment_unavailable');
  const next: EquipmentAllocation = { ...current, status: 'active', approvedBy: tx.userId };
  tx.put('equipmentAllocations', next);
  tx.put('equipment', { ...equipment, status: 'allocated' });
  tx.log(
    'approve',
    'equipment_allocation',
    next.number,
    {
      en: `Approved ${equipment.code} (${equipment.name_en}) for ${project.code} from ${next.from}`,
      ar: `اعتماد تخصيص المعدة ${equipment.code} (${equipment.name_ar}) للمشروع ${project.code} اعتباراً من ${next.from}`,
    },
    { project: project.code, dailyRate: next.dailyRate },
  );
  return ok(next);
}

export function rejectEquipmentRequest(
  tx: Tx,
  allocationId: string,
  reason: string,
): Result<EquipmentAllocation, 'forbidden' | 'not_found' | 'invalid_status' | 'reason_required'> {
  if (!tx.can(CAN.manageEquipment)) return err('forbidden');
  const current = tx.find('equipmentAllocations', allocationId);
  if (!current) return err('not_found');
  if (current.status !== 'requested') return err('invalid_status');
  if (!clean(reason)) return err('reason_required');
  const next: EquipmentAllocation = { ...current, status: 'rejected', rejectionReason: clean(reason) };
  tx.put('equipmentAllocations', next);
  tx.log('reject', 'equipment_request', next.number, {
    en: `Rejected equipment request ${next.number} — ${clean(reason)}`,
    ar: `رفض طلب المعدة ${next.number} — ${clean(reason)}`,
  });
  return ok(next);
}

export function releaseEquipment(
  tx: Tx,
  allocationId: string,
  opts: { date?: ISODate } = {},
): Result<EquipmentAllocation, 'forbidden' | 'not_found' | 'invalid_status' | 'invalid_date' | 'future_date'> {
  if (!tx.can(CAN.requestEquipment)) return err('forbidden');
  const current = tx.find('equipmentAllocations', allocationId);
  if (!current) return err('not_found');
  if (current.status !== 'active') return err('invalid_status');
  const equipment = tx.find('equipment', current.equipmentId);
  const project = tx.find('projects', current.projectId);
  if (!equipment || !project) return err('not_found');
  const to = opts.date ?? tx.today;
  if (!isDate(to)) return err('invalid_date');
  if (to > tx.today) return err('future_date');
  // A booking that has not started yet (approved for a later day) can still be released: it never went to
  // site, so nothing is charged. Once on site, the last day cannot precede the first.
  const started = current.from <= tx.today;
  if (started && to < current.from) return err('invalid_date');

  const days = started ? allocationDays(current.from, to) : 0;
  const cost = days * current.dailyRate;
  const next: EquipmentAllocation = { ...current, status: 'released', to, cost, releasedBy: tx.userId };
  tx.put('equipmentAllocations', next);
  tx.put('equipment', { ...equipment, status: 'available' });
  if (cost > 0) {
    tx.add('projectCosts', {
      id: tx.id('cost'),
      projectId: project.id,
      ...(current.boqItemId ? { boqItemId: current.boqItemId } : {}),
      date: to,
      type: 'equipment',
      amount: cost,
      ref: current.number,
      source: 'equipment',
      refId: current.id,
      description_ar: `${equipment.name_ar} — ${arabicDays(days)} × ${formatAmount(current.dailyRate)}`,
      description_en: `${equipment.name_en} — ${englishDays(days)} × ${formatAmount(current.dailyRate)}`,
      createdBy: tx.userId,
    });
  }
  tx.post({
    date: to,
    category: LEDGER.EQUIPMENT,
    amount: cost,
    ref: current.number,
    refType: 'equipment_allocation',
    dimension: project.code,
    memo_en: `${equipment.code} on ${project.code}, ${englishDays(days)}`,
    memo_ar: `${equipment.code} في المشروع ${project.code}، ${arabicDays(days)}`,
  });
  tx.log(
    'post',
    'equipment_allocation',
    current.number,
    {
      en: `Released ${equipment.code} from ${project.code} after ${englishDays(days)} — ${formatOMR(cost, 'en')} posted to job cost`,
      ar: `إخلاء المعدة ${equipment.code} من المشروع ${project.code} بعد ${arabicDays(days)} — قيد ${formatOMR(cost, 'ar')} على تكلفة المشروع`,
    },
    { project: project.code, days, cost },
  );
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Subcontractors                                                            */
/* -------------------------------------------------------------------------- */

export function addSubcontractor(tx: Tx, input: SubcontractorInput): Result<Subcontractor, 'forbidden' | 'invalid_input'> {
  if (!tx.can(CAN.manageSubcontracts)) return err('forbidden');
  const subcontractor: Subcontractor = {
    id: tx.id('sub'),
    name_ar: clean(input.name_ar),
    name_en: clean(input.name_en),
    trade_ar: clean(input.trade_ar),
    trade_en: clean(input.trade_en),
    phone: clean(input.phone),
    ...freeTextFields('contactName', input.contactName, input.contactName_ar, input.contactName_en),
    ...(clean(input.cr) ? { cr: clean(input.cr) } : {}),
    vatRegistered: input.vatRegistered ?? false,
    active: true,
  };
  if (!subcontractor.name_ar || !subcontractor.name_en || !subcontractor.trade_ar || !subcontractor.trade_en || !subcontractor.phone) {
    return err('invalid_input');
  }
  tx.add('subcontractors', subcontractor);
  tx.log('create', 'subcontractor', subcontractor.name_en, {
    en: `Added subcontractor ${subcontractor.name_en} (${subcontractor.trade_en})`,
    ar: `إضافة مقاول الباطن ${subcontractor.name_ar} (${subcontractor.trade_ar})`,
  });
  return ok(subcontractor);
}

export type SubcontractorPatch = Partial<SubcontractorInput> & { active?: boolean };

export function updateSubcontractor(
  tx: Tx,
  subcontractorId: string,
  patch: SubcontractorPatch,
): Result<Subcontractor, 'forbidden' | 'not_found' | 'invalid_input'> {
  if (!tx.can(CAN.manageSubcontracts)) return err('forbidden');
  const current = tx.find('subcontractors', subcontractorId);
  if (!current) return err('not_found');
  const text = <K extends 'name_ar' | 'name_en' | 'trade_ar' | 'trade_en' | 'phone'>(key: K) =>
    patch[key] !== undefined ? clean(patch[key]) : current[key];
  const next: Subcontractor = {
    ...current,
    name_ar: text('name_ar'),
    name_en: text('name_en'),
    trade_ar: text('trade_ar'),
    trade_en: text('trade_en'),
    phone: text('phone'),
    vatRegistered: patch.vatRegistered ?? current.vatRegistered,
    active: patch.active ?? current.active,
  };
  patchFreeText(next, 'contactName', patch);
  for (const key of ['cr'] as const) {
    if (patch[key] === undefined) continue;
    const value = clean(patch[key]);
    if (value) next[key] = value;
    else delete next[key];
  }
  if (!next.name_ar || !next.name_en || !next.trade_ar || !next.trade_en || !next.phone) return err('invalid_input');
  tx.put('subcontractors', next);
  tx.log('update', 'subcontractor', next.name_en, {
    en: `Updated subcontractor ${next.name_en}`,
    ar: `تحديث بيانات مقاول الباطن ${next.name_ar}`,
  });
  return ok(next);
}

export function createSubcontractOrder(
  tx: Tx,
  input: SubcontractOrderInput,
): Result<
  SubcontractOrder,
  'forbidden' | 'not_found' | 'project_not_active' | 'invalid_input' | 'invalid_amount' | 'invalid_date' | 'future_date'
> {
  if (!tx.can(CAN.manageSubcontracts)) return err('forbidden');
  const project = tx.find('projects', input?.projectId);
  const subcontractor = tx.find('subcontractors', input?.subcontractorId);
  if (!project || !subcontractor) return err('not_found');
  if (project.status !== 'active' && project.status !== 'planning') return err('project_not_active');
  const item = boqItemOf(tx, project.id, input.boqItemId);
  if (item === null) return err('not_found');
  const scope_ar = clean(input.scope_ar);
  const scope_en = clean(input.scope_en);
  if (!scope_ar || !scope_en || !subcontractor.active || !isPct(input.retentionPct)) return err('invalid_input');
  if (!isMoney(input.value) || input.value <= 0) return err('invalid_amount');
  const date = input.date ?? tx.today;
  if (!isDate(date)) return err('invalid_date');
  if (date > tx.today) return err('future_date');
  const order: SubcontractOrder = {
    id: tx.id('swo'),
    number: tx.number('SWO'),
    projectId: project.id,
    subcontractorId: subcontractor.id,
    ...(item ? { boqItemId: item.id } : {}),
    scope_ar,
    scope_en,
    date,
    value: input.value,
    retentionPct: input.retentionPct,
    status: 'issued',
    progressPct: 0,
    retentionReleased: 0,
    createdBy: tx.userId,
  };
  tx.add('subcontractOrders', order);
  tx.log(
    'create',
    'subcontract_order',
    order.number,
    {
      en: `Issued subcontract work order ${order.number} to ${subcontractor.name_en} on ${project.code} (${formatOMR(order.value, 'en')}, ${order.retentionPct}% retention)`,
      ar: `إصدار أمر عمل مقاول الباطن ${order.number} إلى ${subcontractor.name_ar} في المشروع ${project.code} (${formatOMR(order.value, 'ar')}، محتجز ${order.retentionPct}%)`,
    },
    { project: project.code, value: order.value, retentionPct: order.retentionPct },
  );
  return ok(order);
}

export function updateSubcontractProgress(
  tx: Tx,
  orderId: string,
  progressPct: number,
): Result<SubcontractOrder, 'forbidden' | 'not_found' | 'invalid_status' | 'invalid_input'> {
  if (!tx.can(CAN.subcontractProgress)) return err('forbidden');
  const current = tx.find('subcontractOrders', orderId);
  if (!current) return err('not_found');
  if (current.status === 'closed') return err('invalid_status');
  if (!isPct(progressPct)) return err('invalid_input');
  const status: SubcontractStatus = progressPct >= 100 ? 'completed' : progressPct > 0 ? 'in_progress' : current.status === 'issued' ? 'issued' : 'in_progress';
  const next: SubcontractOrder = { ...current, progressPct, status };
  tx.put('subcontractOrders', next);
  tx.log(
    'update',
    'subcontract_order',
    next.number,
    {
      en: `Progress of subcontract ${next.number} set to ${progressPct}% (was ${current.progressPct}%)`,
      ar: `تحديث نسبة إنجاز أمر مقاول الباطن ${next.number} إلى ${progressPct}% (كانت ${current.progressPct}%)`,
    },
    { from: current.progressPct, to: progressPct },
  );
  return ok(next);
}

export function certifySubcontractPayment(
  tx: Tx,
  orderId: string,
  input: { grossAmount: Baisa; reference: string; date?: ISODate },
): Result<
  SubcontractPayment,
  | 'forbidden'
  | 'not_found'
  | 'invalid_status'
  | 'invalid_amount'
  | 'invalid_input'
  | 'exceeds_order_value'
  | 'invalid_date'
  | 'future_date'
> {
  if (!tx.can(CAN.manageSubcontracts)) return err('forbidden');
  const order = tx.find('subcontractOrders', orderId);
  if (!order) return err('not_found');
  if (order.status === 'closed') return err('invalid_status');
  const project = tx.find('projects', order.projectId);
  const subcontractor = tx.find('subcontractors', order.subcontractorId);
  if (!project || !subcontractor) return err('not_found');
  if (!isMoney(input?.grossAmount) || input.grossAmount <= 0) return err('invalid_amount');
  const reference = clean(input.reference);
  if (!reference) return err('invalid_input');
  const date = input.date ?? tx.today;
  if (!isDate(date) || date < order.date) return err('invalid_date');
  if (date > tx.today) return err('future_date');
  const totals = subcontractTotals(tx.data, order);
  if (totals.certified + input.grossAmount > order.value) return err('exceeds_order_value');

  const { gross, retention, net, vat, payable } = subcontractCertificateAmounts(
    input.grossAmount,
    order.retentionPct,
    subcontractor.vatRegistered,
    tx.vat.ratePct,
  );
  const certificate: SubcontractPayment = {
    id: tx.id('spc'),
    number: tx.number('SPC'),
    orderId: order.id,
    projectId: project.id,
    date,
    reference,
    gross,
    retention,
    net,
    vat,
    payable,
    vatRatePct: purchaseVatRatePct(subcontractor.vatRegistered, tx.vat),
    payments: [],
    paidAmount: 0,
    status: 'unpaid',
    certifiedBy: tx.userId,
  };
  tx.add('subcontractPayments', certificate);
  if (order.status === 'issued') tx.put('subcontractOrders', { ...order, status: 'in_progress' });
  tx.add('projectCosts', {
    id: tx.id('cost'),
    projectId: project.id,
    ...(order.boqItemId ? { boqItemId: order.boqItemId } : {}),
    date,
    type: 'subcontract',
    amount: gross,
    ref: certificate.number,
    source: 'subcontract',
    refId: certificate.id,
    description_ar: `${subcontractor.name_ar} — ${order.scope_ar}`,
    description_en: `${subcontractor.name_en} — ${order.scope_en}`,
    createdBy: tx.userId,
  });
  tx.post({
    date,
    category: LEDGER.SUBCONTRACT,
    amount: gross,
    vat,
    ref: certificate.number,
    refType: 'subcontract_certificate',
    dimension: project.code,
    memo_en: `${subcontractor.name_en} — ${order.number}`,
    memo_ar: `${subcontractor.name_ar} — ${order.number}`,
  });
  tx.log(
    'post',
    'subcontract_certificate',
    certificate.number,
    {
      en: `Certified ${formatOMR(gross, 'en')} to ${subcontractor.name_en} on ${order.number}: retention ${formatOMR(retention, 'en')}, net payable ${formatOMR(certificate.payable, 'en')}`,
      ar: `اعتماد ${formatOMR(gross, 'ar')} لمقاول الباطن ${subcontractor.name_ar} على ${order.number}: محتجز ${formatOMR(retention, 'ar')}، صافي المستحق ${formatOMR(certificate.payable, 'ar')}`,
    },
    { order: order.number, gross, retention, vat, payable: certificate.payable },
  );
  return ok(certificate);
}

export function recordSubcontractPayment(
  tx: Tx,
  certificateId: string,
  input: PaymentInput,
): Result<SubcontractPayment, 'forbidden' | 'not_found' | 'invalid_status' | PaymentError> {
  if (!tx.can(CAN.manageSubcontracts)) return err('forbidden');
  const certificate = tx.find('subcontractPayments', certificateId);
  if (!certificate) return err('not_found');
  if (certificate.status === 'paid') return err('invalid_status');
  const payment = buildPayment(tx, input, certificate.payable - certificate.paidAmount, { notBefore: certificate.date });
  if (!payment.ok) return payment;
  const next: SubcontractPayment = applyPayment(certificate, payment.value, certificate.payable);
  tx.put('subcontractPayments', next);
  tx.log(
    'payment',
    'subcontract_certificate',
    certificate.number,
    {
      en: `Paid ${formatOMR(payment.value.amount, 'en')} against subcontract certificate ${certificate.number}; balance ${formatOMR(next.payable - next.paidAmount, 'en')}`,
      ar: `سداد ${formatOMR(payment.value.amount, 'ar')} عن شهادة مقاول الباطن ${certificate.number}؛ الرصيد ${formatOMR(next.payable - next.paidAmount, 'ar')}`,
    },
    { amount: payment.value.amount, method: payment.value.method, balance: next.payable - next.paidAmount },
  );
  return ok(next);
}

export function closeSubcontractOrder(
  tx: Tx,
  orderId: string,
  opts: { date?: ISODate } = {},
): Result<SubcontractOrder, 'forbidden' | 'not_found' | 'invalid_status' | 'unpaid_certificates' | 'invalid_date' | 'future_date'> {
  if (!tx.can(CAN.manageSubcontracts)) return err('forbidden');
  const order = tx.find('subcontractOrders', orderId);
  if (!order) return err('not_found');
  if (order.status !== 'completed') return err('invalid_status');
  const date = opts.date ?? tx.today;
  if (!isDate(date) || date < order.date) return err('invalid_date');
  if (date > tx.today) return err('future_date');
  const totals = subcontractTotals(tx.data, order);
  if (totals.balance > 0) return err('unpaid_certificates');
  const next: SubcontractOrder = {
    ...order,
    status: 'closed',
    retentionReleased: totals.retentionHeld,
    ...(totals.retentionHeld > 0 ? { retentionReleasedOn: date } : {}),
  };
  tx.put('subcontractOrders', next);
  // The retention held becomes money owed to the subcontractor: a release certificate that stays in the work
  // order's balance until it is paid (`recordSubcontractPayment`). No cost is posted — the certificates already
  // posted their gross.
  let release: SubcontractPayment | undefined;
  if (totals.retentionHeld > 0) {
    release = {
      id: tx.id('spc'),
      number: tx.number('SPC', { date }),
      orderId: order.id,
      projectId: order.projectId,
      date,
      reference: `${order.number}/RET`,
      gross: 0,
      retention: 0,
      net: totals.retentionHeld,
      vat: 0,
      payable: totals.retentionHeld,
      vatRatePct: 0,
      payments: [],
      paidAmount: 0,
      status: 'unpaid',
      certifiedBy: tx.userId,
      kind: 'retention_release',
    };
    tx.add('subcontractPayments', release);
  }
  tx.log(
    'status',
    'subcontract_order',
    order.number,
    release
      ? {
          en: `Closed subcontract ${order.number}; retention of ${formatOMR(totals.retentionHeld, 'en')} released to the subcontractor and payable under ${release.number}`,
          ar: `إقفال أمر مقاول الباطن ${order.number}؛ الإفراج عن محتجز بقيمة ${formatOMR(totals.retentionHeld, 'ar')} للمقاول، مستحق الدفع بموجب ${release.number}`,
        }
      : {
          en: `Closed subcontract ${order.number}`,
          ar: `إقفال أمر مقاول الباطن ${order.number}`,
        },
    { certified: totals.certified, retentionReleased: totals.retentionHeld, ...(release ? { releaseCertificate: release.number } : {}) },
  );
  return ok(next);
}
