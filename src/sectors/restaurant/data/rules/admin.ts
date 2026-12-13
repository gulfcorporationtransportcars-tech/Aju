/** Back-office rules: compliance documents, branches and floor plans, delivery channels, overhead expenses. */
import { err, ok, type Result } from '@/core/types';
import type { BranchError, ChannelError, ComplianceError, ExpenseError } from '../errors';
import { LEDGER, REF_TYPES } from '../ledger';
import type { Tx } from '../tx';
import {
  COMPLIANCE_DOC_TYPES,
  TABLE_ZONES,
  type BranchConfig,
  type BranchInput,
  type BranchPatch,
  type ComplianceDoc,
  type ComplianceDocInput,
  type ComplianceDocPatch,
  type ComplianceRenewalInput,
  type DeliveryChannel,
  type DeliveryChannelConfig,
  type DiningTable,
  type ExpenseInput,
  type OverheadCategory,
} from '../types';
import { bilingual, clean, isISODate, isMoney, isPositiveMoney, moneyText, pair, summary } from './shared';

/* ------------------------------- compliance ------------------------------- */

/** Register a licence, contract, certificate or staff health card. */
export function addComplianceDoc(tx: Tx, input: ComplianceDocInput): Result<ComplianceDoc, ComplianceError> {
  if (!tx.can('compliance')) return err('forbidden');
  if (!COMPLIANCE_DOC_TYPES.includes(input.type)) return err('invalid_type');
  const branchId = input.branchId ?? tx.data.activeBranchId;
  if (!tx.branch(branchId)) return err('branch_not_found');
  const title = pair(input.title_ar, input.title_en);
  if (!title.en) return err('title_required');
  const number = clean(input.number, 40);
  if (!number) return err('number_required');
  if (!isISODate(input.issueDate) || !isISODate(input.expiryDate) || input.expiryDate <= input.issueDate) return err('invalid_dates');
  const holder = pair(input.holderName_ar, input.holderName_en);
  const notes = clean(input.notes, 300);
  const doc: ComplianceDoc = {
    id: tx.id('cmp'),
    branchId,
    type: input.type,
    title_ar: title.ar,
    title_en: title.en,
    number,
    issueDate: input.issueDate,
    expiryDate: input.expiryDate,
    history: [],
  };
  if (input.holderId) doc.holderId = clean(input.holderId, 24);
  if (holder.en) {
    doc.holderName_ar = holder.ar;
    doc.holderName_en = holder.en;
  }
  if (notes) doc.notes = notes;
  tx.put('compliance', doc);
  tx.audit(
    'create',
    'compliance_doc',
    doc.number,
    summary('Registered {title} {number}, valid until {expiry}', 'تسجيل {title} رقم {number}، سارٍ حتى {expiry}', {
      title: { en: doc.title_en, ar: doc.title_ar },
      number: doc.number,
      expiry: doc.expiryDate,
    }),
    { type: doc.type, expiryDate: doc.expiryDate },
  );
  return ok(doc);
}

/**
 * Correct the title, holder or notes of a compliance document — and, when they were typed wrong, the number and
 * the dates of its current validity period (manager only, audited with the values it replaced). A new validity
 * period is a renewal (`renewComplianceDoc`), which keeps the previous one in the history.
 */
export function updateComplianceDoc(tx: Tx, id: string, patch: ComplianceDocPatch): Result<ComplianceDoc, ComplianceError> {
  if (!tx.can('compliance')) return err('forbidden');
  const current = tx.data.compliance.find((d) => d.id === id);
  if (!current) return err('document_not_found');
  const title = pair(patch.title_ar ?? current.title_ar, patch.title_en ?? current.title_en);
  if (!title.en) return err('title_required');
  const next: ComplianceDoc = { ...current, title_ar: title.ar, title_en: title.en };
  if (patch.holderId !== undefined) {
    const holderId = clean(patch.holderId, 24);
    if (holderId) next.holderId = holderId;
    else delete next.holderId;
  }
  if (patch.holderName_ar !== undefined || patch.holderName_en !== undefined) {
    const holder = pair(patch.holderName_ar ?? current.holderName_ar, patch.holderName_en ?? current.holderName_en);
    if (holder.en) {
      next.holderName_ar = holder.ar;
      next.holderName_en = holder.en;
    } else {
      delete next.holderName_ar;
      delete next.holderName_en;
    }
  }
  if (patch.notes !== undefined) {
    const notes = clean(patch.notes, 300);
    if (notes) next.notes = notes;
    else delete next.notes;
  }
  if (patch.number !== undefined) {
    const number = clean(patch.number, 40);
    if (!number) return err('number_required');
    next.number = number;
  }
  if (patch.issueDate !== undefined) next.issueDate = patch.issueDate;
  if (patch.expiryDate !== undefined) next.expiryDate = patch.expiryDate;
  if (!isISODate(next.issueDate) || !isISODate(next.expiryDate) || next.expiryDate <= next.issueDate) return err('invalid_dates');
  const corrected = next.number !== current.number || next.issueDate !== current.issueDate || next.expiryDate !== current.expiryDate;
  tx.put('compliance', next);
  if (corrected) {
    tx.audit(
      'update',
      'compliance_doc',
      next.number,
      summary(
        'Corrected {title}: number {number}, valid {issue} to {expiry} (was {oldNumber}, {oldIssue} to {oldExpiry})',
        'تصحيح {title}: الرقم {number}، سارٍ من {issue} إلى {expiry} (كان {oldNumber}، من {oldIssue} إلى {oldExpiry})',
        {
          title: { en: next.title_en, ar: next.title_ar },
          number: next.number,
          issue: next.issueDate,
          expiry: next.expiryDate,
          oldNumber: current.number,
          oldIssue: current.issueDate,
          oldExpiry: current.expiryDate,
        },
      ),
      { previousNumber: current.number, previousIssueDate: current.issueDate, previousExpiryDate: current.expiryDate, expiryDate: next.expiryDate },
    );
  } else {
    tx.audit(
      'update',
      'compliance_doc',
      next.number,
      summary('Updated {title} {number}', 'تحديث {title} رقم {number}', { title: { en: next.title_en, ar: next.title_ar }, number: next.number }),
    );
  }
  return ok(next);
}

/**
 * Renew a compliance document: the previous validity period moves to its
 * history and the new dates (and number, when it changes) take its place. A
 * renewal fee is posted to licences & other.
 */
export function renewComplianceDoc(tx: Tx, id: string, input: ComplianceRenewalInput): Result<ComplianceDoc, ComplianceError> {
  if (!tx.can('compliance')) return err('forbidden');
  const current = tx.data.compliance.find((d) => d.id === id);
  if (!current) return err('document_not_found');
  if (!isISODate(input.issueDate) || !isISODate(input.expiryDate) || input.expiryDate <= input.issueDate) return err('invalid_dates');
  if (input.fee !== undefined && !isMoney(input.fee)) return err('invalid_amount');
  const number = input.number === undefined ? current.number : clean(input.number, 40);
  if (!number) return err('number_required');
  const next: ComplianceDoc = {
    ...current,
    number,
    issueDate: input.issueDate,
    expiryDate: input.expiryDate,
    history: [
      ...current.history,
      { number: current.number, issueDate: current.issueDate, expiryDate: current.expiryDate, renewedAt: tx.now, by: tx.userId },
    ],
  };
  tx.put('compliance', next);
  if (input.fee) {
    tx.post({
      category: LEDGER.LICENSES_OTHER,
      amount: input.fee,
      ref: number,
      refType: REF_TYPES.compliance,
      dimension: next.branchId,
      memo_en: `Renewal of ${next.title_en}`,
      memo_ar: `تجديد ${next.title_ar}`,
    });
  }
  tx.audit(
    'update',
    'compliance_doc',
    next.number,
    summary('Renewed {title} {number} until {expiry}', 'تجديد {title} رقم {number} حتى {expiry}', {
      title: { en: next.title_en, ar: next.title_ar },
      number: next.number,
      expiry: next.expiryDate,
    }),
    { expiryDate: next.expiryDate, previousExpiry: current.expiryDate, fee: input.fee ?? 0 },
  );
  return ok(next);
}

/* --------------------------------- branches ------------------------------- */

/** A small starter floor plan for a new branch: six indoor tables and two on the terrace. */
export function starterTables(branchId: string): DiningTable[] {
  const tables: DiningTable[] = [];
  for (let i = 0; i < 6; i++) {
    tables.push({
      id: `${branchId}-T${i + 1}`,
      label: `T${i + 1}`,
      seats: i % 3 === 2 ? 6 : 4,
      zone: 'indoor',
      x: 8 + (i % 3) * 30,
      y: 12 + Math.floor(i / 3) * 30,
      w: 18,
      h: 16,
      shape: 'rect',
    });
  }
  for (let i = 0; i < 2; i++) {
    tables.push({ id: `${branchId}-O${i + 1}`, label: `O${i + 1}`, seats: 2, zone: 'terrace', x: 20 + i * 40, y: 76, w: 14, h: 14, shape: 'round' });
  }
  return tables;
}

function validTables(tables: readonly DiningTable[]): boolean {
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const table of tables) {
    const label = clean(table.label, 8);
    if (!table.id || !label || ids.has(table.id) || labels.has(label.toLowerCase())) return false;
    ids.add(table.id);
    labels.add(label.toLowerCase());
    if (!Number.isInteger(table.seats) || table.seats < 1 || table.seats > 40) return false;
    if (!TABLE_ZONES.includes(table.zone) || (table.shape !== 'rect' && table.shape !== 'round')) return false;
    const inGrid = [table.x, table.y, table.w, table.h].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100);
    if (!inGrid || table.w <= 0 || table.h <= 0 || table.x + table.w > 100 || table.y + table.h > 100) return false;
  }
  return true;
}

/**
 * Add a branch. It shares the menu, modifiers, recipes and ingredient
 * catalogue, and starts with its own tables, an empty stock room, no shifts
 * and no compliance documents.
 */
export function addBranch(tx: Tx, input: BranchInput): Result<BranchConfig, BranchError> {
  if (!tx.can('admin')) return err('forbidden');
  const id = clean(input.id, 24).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(id)) return err('invalid_branch_id');
  if (tx.data.branches.some((b) => b.id === id)) return err('duplicate_branch');
  const name = pair(input.name_ar, input.name_en);
  if (!name.en) return err('name_required');
  const licenseNo = clean(input.licenseNo, 24);
  if (!licenseNo) return err('license_required');
  const tables = input.tables ?? starterTables(id);
  if (!validTables(tables)) return err('invalid_tables');
  if (tables.some((t) => tx.data.branches.some((b) => b.tables.some((other) => other.id === t.id)))) return err('invalid_tables');
  const address = pair(input.address_ar, input.address_en, 160);
  const footer = pair(input.receiptFooter_ar, input.receiptFooter_en, 160);
  const phone = clean(input.phone, 24);
  const branch: BranchConfig = {
    id,
    name_ar: name.ar,
    name_en: name.en,
    address_ar: address.ar,
    address_en: address.en,
    licenseNo,
    activityCode: clean(input.activityCode, 16),
    receiptFooter_ar: footer.ar,
    receiptFooter_en: footer.en,
    tables: tables.map((t) => ({ ...t, label: clean(t.label, 8) })),
    active: true,
    createdAt: tx.now,
    ...(phone ? { phone } : {}),
  };
  tx.put('branches', branch);
  tx.audit(
    'create',
    'branch',
    branch.id,
    summary('Added branch {name} (licence {license})', 'إضافة الفرع {name} (ترخيص {license})', {
      name: { en: branch.name_en, ar: branch.name_ar },
      license: branch.licenseNo,
    }),
    { tables: branch.tables.length },
  );
  return ok(branch);
}

/**
 * Change a branch's details, receipt footer or floor plan. A table with an
 * open order cannot be removed; a branch with open orders, or the branch this
 * device is working in, cannot be deactivated.
 */
export function updateBranch(tx: Tx, id: string, patch: BranchPatch): Result<BranchConfig, BranchError> {
  if (!tx.can('admin')) return err('forbidden');
  const current = tx.branch(id);
  if (!current) return err('branch_not_found');
  const name = pair(patch.name_ar ?? current.name_ar, patch.name_en ?? current.name_en);
  if (!name.en) return err('name_required');
  const licenseNo = clean(patch.licenseNo ?? current.licenseNo, 24);
  if (!licenseNo) return err('license_required');
  let tables = current.tables;
  if (patch.tables) {
    if (!validTables(patch.tables)) return err('invalid_tables');
    const kept = new Set(patch.tables.map((t) => t.id));
    if (patch.tables.some((t) => tx.data.branches.some((b) => b.id !== id && b.tables.some((other) => other.id === t.id)))) {
      return err('invalid_tables');
    }
    if (tx.data.orders.some((o) => o.status === 'open' && o.branchId === id && o.tableId && !kept.has(o.tableId))) return err('table_occupied');
    tables = patch.tables.map((t) => ({ ...t, label: clean(t.label, 8) }));
  }
  if (patch.active === false && current.active) {
    if (tx.data.orders.some((o) => o.status === 'open' && o.branchId === id)) return err('branch_has_open_orders');
    // The till would go on trading in a branch that no longer exists on paper.
    if (tx.data.activeBranchId === id) return err('branch_in_use');
  }
  const address = pair(patch.address_ar ?? current.address_ar, patch.address_en ?? current.address_en, 160);
  const footer = pair(patch.receiptFooter_ar ?? current.receiptFooter_ar, patch.receiptFooter_en ?? current.receiptFooter_en, 160);
  const next: BranchConfig = {
    ...current,
    name_ar: name.ar,
    name_en: name.en,
    address_ar: address.ar,
    address_en: address.en,
    licenseNo,
    activityCode: clean(patch.activityCode ?? current.activityCode, 16),
    receiptFooter_ar: footer.ar,
    receiptFooter_en: footer.en,
    tables,
    active: patch.active ?? current.active,
  };
  if (patch.phone !== undefined) {
    const phone = clean(patch.phone, 24);
    if (phone) next.phone = phone;
    else delete next.phone;
  }
  tx.put('branches', next);
  tx.audit(
    'update',
    'branch',
    next.id,
    summary('Updated branch {name}', 'تحديث بيانات الفرع {name}', { name: { en: next.name_en, ar: next.name_ar } }),
    { tables: next.tables.length, active: next.active },
  );
  return ok(next);
}

/** Switch this device to another branch (its tables, stock, shifts and documents). */
export function setActiveBranch(tx: Tx, id: string): Result<BranchConfig, BranchError> {
  if (!tx.can('admin')) return err('forbidden');
  const branch = tx.branch(id);
  if (!branch) return err('branch_not_found');
  if (!branch.active) return err('branch_inactive');
  if (tx.data.activeBranchId !== id) {
    tx.set('activeBranchId', id);
    tx.audit(
      'settings',
      'branch',
      branch.id,
      summary('Switched this device to branch {name}', 'تحويل هذا الجهاز إلى الفرع {name}', { name: { en: branch.name_en, ar: branch.name_ar } }),
    );
  }
  return ok(branch);
}

/* ----------------------------- delivery channels -------------------------- */

/** Change a delivery channel's commission rate or switch it on or off. */
export function updateDeliveryChannel(
  tx: Tx,
  id: DeliveryChannel,
  patch: { commissionPct?: number; active?: boolean },
): Result<DeliveryChannelConfig, ChannelError> {
  if (!tx.can('admin')) return err('forbidden');
  const current = tx.data.deliveryChannels.find((c) => c.id === id);
  if (!current) return err('channel_not_found');
  if (patch.commissionPct !== undefined) {
    const pct = patch.commissionPct;
    if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 60) return err('invalid_commission');
  }
  const next: DeliveryChannelConfig = {
    ...current,
    commissionPct: patch.commissionPct ?? current.commissionPct,
    active: patch.active ?? current.active,
  };
  tx.put('deliveryChannels', next);
  tx.audit(
    'settings',
    'delivery_channel',
    next.id,
    summary('Updated delivery channel {name}: commission {pct}%', 'تحديث قناة التوصيل {name}: العمولة {pct}%', {
      name: { en: next.name_en, ar: next.name_ar },
      pct: next.commissionPct,
    }),
    { commissionPct: next.commissionPct, active: next.active },
  );
  return ok(next);
}

/* --------------------------------- expenses ------------------------------- */

const OVERHEADS: readonly OverheadCategory[] = ['SALARIES', 'RENT', 'UTILITIES', 'LICENSES_OTHER'];

/** Record an overhead expense of the active branch (salaries, rent, utilities, licences & other) in the group ledger. */
export function recordExpense(tx: Tx, input: ExpenseInput): Result<{ number: string }, ExpenseError> {
  if (!tx.can('admin')) return err('forbidden');
  if (!OVERHEADS.includes(input.category)) return err('invalid_category');
  if (!isPositiveMoney(input.amount)) return err('invalid_amount');
  if (input.vat !== undefined && !isMoney(input.vat)) return err('invalid_amount');
  const memo = bilingual(input.memo, 160);
  if (!memo.en) return err('memo_required');
  const date = input.date ?? tx.today;
  if (!isISODate(date) || date > tx.today) return err('invalid_date');
  const number = tx.nextNumber('EXP');
  tx.post({
    date,
    category: LEDGER[input.category],
    amount: input.amount,
    vat: input.vat ?? 0,
    ref: number,
    refType: REF_TYPES.expense,
    dimension: tx.data.activeBranchId,
    memo_en: memo.en,
    memo_ar: memo.ar,
  });
  tx.audit(
    'post',
    'expense',
    number,
    summary('Recorded expense {number}: {memo} ({amount})', 'تسجيل المصروف {number}: {memo} ({amount})', {
      number,
      memo: { en: memo.en, ar: memo.ar },
      amount: moneyText(input.amount),
    }),
    { category: input.category, amount: input.amount, vat: input.vat ?? 0 },
  );
  return ok({ number });
}
