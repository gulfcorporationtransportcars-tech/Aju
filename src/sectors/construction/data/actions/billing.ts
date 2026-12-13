/**
 * Business rules — progress billing: variation orders, client advance,
 * interim payment certificates (IPCs) and the retention ledger.
 * Each rule is a function of a `Tx`; `store.ts` exposes them as live actions.
 */
import { formatOMR, percentOf, roundBaisa } from '@/core/money';
import { err, ok, type ISODate, type Result } from '@/core/types';
import { approvedVariationsValue, computeIpc, dlpEndDate, dueDateFrom, ipcVatAt, retentionPosition, settlementStatus } from '../calc';
import { LEDGER } from '../ledger';
import { CAN } from '../permissions';
import type { Tx } from '../tx';
import type {
  Ipc,
  IpcStatus,
  PaymentInput,
  Project,
  ReasonInput,
  RetentionRelease,
  RetentionReleaseKind,
  VariationInput,
  VariationOrder,
} from '../types';
import { buildPayment, clean, isDate, isPct, reasonFields, reasonIn, type PaymentError } from './shared';

/* -------------------------------------------------------------------------- */
/*  Variation orders                                                          */
/* -------------------------------------------------------------------------- */

/** Revised contract value if a variation of `amount` were approved on top of those already approved. */
const revisedWith = (tx: Tx, project: Project, amount: number): number =>
  project.contractValue + approvedVariationsValue(tx.data, project.id) + amount;

export function proposeVariation(
  tx: Tx,
  input: VariationInput,
): Result<
  VariationOrder,
  | 'forbidden'
  | 'not_found'
  | 'project_not_active'
  | 'invalid_input'
  | 'invalid_amount'
  | 'variation_exceeds_contract'
  | 'invalid_date'
  | 'future_date'
> {
  if (!tx.can(CAN.proposeVariation)) return err('forbidden');
  const project = tx.find('projects', input?.projectId);
  if (!project) return err('not_found');
  if (project.status !== 'active' && project.status !== 'on_hold') return err('project_not_active');
  const description_ar = clean(input.description_ar);
  const description_en = clean(input.description_en);
  if (!description_ar || !description_en) return err('invalid_input');
  if (!Number.isInteger(input.amount) || input.amount === 0) return err('invalid_amount');
  // An omission can take out no more than what is left of the contract.
  if (revisedWith(tx, project, input.amount) < 0) return err('variation_exceeds_contract');
  const date = input.date ?? tx.today;
  if (!isDate(date) || date < project.startDate) return err('invalid_date');
  if (date > tx.today) return err('future_date');
  const variation: VariationOrder = {
    id: tx.id('vo'),
    number: tx.number('VO'),
    projectId: project.id,
    description_ar,
    description_en,
    amount: input.amount,
    status: 'proposed',
    proposedDate: date,
    proposedBy: tx.userId,
    completionPct: 0,
  };
  tx.add('variations', variation);
  tx.log(
    'create',
    'variation',
    variation.number,
    {
      en: `Proposed variation ${variation.number} on ${project.code}: ${description_en} (${variation.amount < 0 ? '−' : '+'}${formatOMR(Math.abs(variation.amount), 'en')})`,
      ar: `اقتراح أمر تغيير ${variation.number} على المشروع ${project.code}: ${description_ar} (${formatOMR(variation.amount, 'ar')})`,
    },
    { project: project.code, amount: variation.amount },
  );
  return ok(variation);
}

export function approveVariation(
  tx: Tx,
  variationId: string,
): Result<VariationOrder, 'forbidden' | 'not_found' | 'invalid_status' | 'variation_exceeds_contract'> {
  if (!tx.can(CAN.approveVariation)) return err('forbidden');
  const current = tx.find('variations', variationId);
  if (!current) return err('not_found');
  if (current.status !== 'proposed') return err('invalid_status');
  const project = tx.find('projects', current.projectId);
  if (!project) return err('not_found');
  // Other omissions may have been approved since this one was proposed.
  const revised = revisedWith(tx, project, current.amount);
  if (revised < 0) return err('variation_exceeds_contract');
  const next: VariationOrder = { ...current, status: 'approved', decidedDate: tx.today, decidedBy: tx.userId };
  tx.put('variations', next);
  tx.log(
    'approve',
    'variation',
    next.number,
    {
      en: `Approved variation ${next.number} on ${project.code} (${next.amount < 0 ? '−' : '+'}${formatOMR(Math.abs(next.amount), 'en')}); revised contract value ${formatOMR(revised, 'en')}`,
      ar: `اعتماد أمر التغيير ${next.number} على المشروع ${project.code} (${formatOMR(next.amount, 'ar')})؛ قيمة العقد المعدّلة ${formatOMR(revised, 'ar')}`,
    },
    { project: project.code, amount: next.amount, revisedContract: revised },
  );
  return ok(next);
}

export function rejectVariation(
  tx: Tx,
  variationId: string,
  reason: ReasonInput,
): Result<VariationOrder, 'forbidden' | 'not_found' | 'invalid_status' | 'reason_required'> {
  if (!tx.can(CAN.approveVariation)) return err('forbidden');
  const current = tx.find('variations', variationId);
  if (!current) return err('not_found');
  if (current.status !== 'proposed') return err('invalid_status');
  if (!reasonIn(reason, 'ar')) return err('reason_required');
  const next: VariationOrder = {
    ...current,
    status: 'rejected',
    decidedDate: tx.today,
    decidedBy: tx.userId,
    ...reasonFields('rejectionReason', reason),
  };
  tx.put('variations', next);
  tx.log('reject', 'variation', next.number, {
    en: `Rejected variation ${next.number} — ${reasonIn(reason, 'en')}`,
    ar: `رفض أمر التغيير ${next.number} — ${reasonIn(reason, 'ar')}`,
  });
  return ok(next);
}

export function setVariationProgress(
  tx: Tx,
  variationId: string,
  completionPct: number,
): Result<VariationOrder, 'forbidden' | 'not_found' | 'invalid_status' | 'invalid_input'> {
  if (!tx.can(CAN.proposeVariation)) return err('forbidden');
  const current = tx.find('variations', variationId);
  if (!current) return err('not_found');
  if (current.status !== 'approved') return err('invalid_status');
  if (!isPct(completionPct)) return err('invalid_input');
  const next: VariationOrder = { ...current, completionPct };
  tx.put('variations', next);
  tx.log(
    'update',
    'variation',
    next.number,
    {
      en: `Completion of variation ${next.number} set to ${completionPct}% (was ${current.completionPct}%)`,
      ar: `تحديث نسبة إنجاز أمر التغيير ${next.number} إلى ${completionPct}% (كانت ${current.completionPct}%)`,
    },
    { from: current.completionPct, to: completionPct },
  );
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Client advance                                                            */
/* -------------------------------------------------------------------------- */

export function recordAdvanceReceived(
  tx: Tx,
  projectId: string,
  input: PaymentInput,
): Result<Project, 'forbidden' | 'not_found' | 'invalid_status' | 'advance_exceeds_contract' | PaymentError> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const project = tx.find('projects', projectId);
  if (!project) return err('not_found');
  if (project.status === 'closed') return err('invalid_status');
  const entitlement = percentOf(project.contractValue, project.advancePct);
  const payment = buildPayment(tx, input, Number.MAX_SAFE_INTEGER);
  if (!payment.ok) return payment;
  if (project.advanceReceived + payment.value.amount > entitlement) return err('advance_exceeds_contract');
  const next: Project = {
    ...project,
    advanceReceived: project.advanceReceived + payment.value.amount,
    advanceReceipts: [...project.advanceReceipts, payment.value],
  };
  tx.put('projects', next);
  tx.log(
    'payment',
    'project_advance',
    project.code,
    {
      en: `Received advance payment of ${formatOMR(payment.value.amount, 'en')} on ${project.code} (${formatOMR(next.advanceReceived, 'en')} of ${formatOMR(entitlement, 'en')})`,
      ar: `استلام دفعة مقدمة بمبلغ ${formatOMR(payment.value.amount, 'ar')} للمشروع ${project.code} (${formatOMR(next.advanceReceived, 'ar')} من ${formatOMR(entitlement, 'ar')})`,
    },
    { amount: payment.value.amount, received: next.advanceReceived, entitlement },
  );
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Interim payment certificates                                              */
/* -------------------------------------------------------------------------- */

const isOpen = (status: IpcStatus) => status === 'draft' || status === 'submitted';

/** A VAT rate as the settings screen writes it (`7.5%`), kept in reading order inside Arabic text. */
const ratePct = (pct: number): string => `\u2066${Number(pct.toFixed(2))}%\u2069`;

export const ipcNumber = (projectCode: string, seq: number): string =>
  `IPC-${projectCode.replace(/^PRJ-/, '')}-${String(seq).padStart(2, '0')}`;

type IpcDraftError =
  | 'forbidden'
  | 'not_found'
  | 'project_not_billable'
  | 'invalid_date'
  | 'future_date'
  | 'ipc_in_progress'
  | 'nothing_to_certify';

export function draftIpc(tx: Tx, projectId: string, opts: { periodEnd?: ISODate } = {}): Result<Ipc, IpcDraftError> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const project = tx.find('projects', projectId);
  if (!project) return err('not_found');
  if (project.status === 'planning' || project.status === 'closed') return err('project_not_billable');
  const periodEnd = opts.periodEnd ?? tx.today;
  if (!isDate(periodEnd) || periodEnd < project.startDate) return err('invalid_date');
  if (periodEnd > tx.today) return err('future_date');
  const existing = tx.data.ipcs.filter((ipc) => ipc.projectId === projectId);
  if (existing.some((ipc) => isOpen(ipc.status))) return err('ipc_in_progress');
  // Periods run forward: a certificate cannot end before an earlier one did.
  if (existing.some((ipc) => ipc.periodEnd > periodEnd)) return err('invalid_date');
  const computation = computeIpc(tx.data, project, tx.vat.ratePct);
  if (computation.thisGross <= 0) return err('nothing_to_certify');

  const seq = existing.reduce((max, ipc) => Math.max(max, ipc.seq), 0) + 1;
  const ipc: Ipc = {
    ...computation,
    id: tx.id('ipc'),
    number: ipcNumber(project.code, seq),
    projectId,
    seq,
    periodEnd,
    date: tx.today,
    status: 'draft',
    payments: [],
    paidAmount: 0,
    createdBy: tx.userId,
  };
  tx.add('ipcs', ipc);
  tx.log(
    'create',
    'ipc',
    ipc.number,
    {
      en: `Drafted ${ipc.number} for ${project.code}: gross this certificate ${formatOMR(ipc.thisGross, 'en')}, net ${formatOMR(ipc.netCertified, 'en')}`,
      ar: `إعداد المستخلص ${ipc.number} للمشروع ${project.code}: إجمالي هذا المستخلص ${formatOMR(ipc.thisGross, 'ar')}، الصافي ${formatOMR(ipc.netCertified, 'ar')}`,
    },
    { project: project.code, thisGross: ipc.thisGross, netCertified: ipc.netCertified },
  );
  return ok(ipc);
}

export function recalculateIpc(
  tx: Tx,
  ipcId: string,
  opts: { periodEnd?: ISODate } = {},
): Result<Ipc, 'forbidden' | 'not_found' | 'invalid_status' | 'invalid_date' | 'future_date' | 'nothing_to_certify'> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const current = tx.find('ipcs', ipcId);
  if (!current) return err('not_found');
  if (!isOpen(current.status)) return err('invalid_status');
  const project = tx.find('projects', current.projectId);
  if (!project) return err('not_found');
  const periodEnd = opts.periodEnd ?? current.periodEnd;
  if (!isDate(periodEnd) || periodEnd < project.startDate) return err('invalid_date');
  if (periodEnd > tx.today) return err('future_date');
  if (tx.data.ipcs.some((ipc) => ipc.projectId === project.id && ipc.id !== ipcId && ipc.periodEnd > periodEnd)) {
    return err('invalid_date');
  }
  const computation = computeIpc(tx.data, project, tx.vat.ratePct);
  if (computation.thisGross <= 0) return err('nothing_to_certify');
  const next: Ipc = { ...current, ...computation, periodEnd };
  if (computation.retentionCap === undefined) delete next.retentionCap;
  tx.put('ipcs', next);
  tx.log(
    'update',
    'ipc',
    next.number,
    {
      en: `Recalculated ${next.number} from current progress: gross this certificate ${formatOMR(next.thisGross, 'en')} (was ${formatOMR(current.thisGross, 'en')})`,
      ar: `إعادة احتساب المستخلص ${next.number} وفق نسب الإنجاز الحالية: إجمالي هذا المستخلص ${formatOMR(next.thisGross, 'ar')} (كان ${formatOMR(current.thisGross, 'ar')})`,
    },
    { thisGross: next.thisGross, previous: current.thisGross },
  );
  return ok(next);
}

export function submitIpc(tx: Tx, ipcId: string): Result<Ipc, 'forbidden' | 'not_found' | 'invalid_status' | 'vat_rate_changed'> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const current = tx.find('ipcs', ipcId);
  if (!current) return err('not_found');
  if (current.status !== 'draft') return err('invalid_status');
  // The certificate goes to the client with the VAT rate in force: a draft computed at another rate is recalculated first.
  if (current.vatRatePct !== tx.vat.ratePct) return err('vat_rate_changed');
  const next: Ipc = { ...current, status: 'submitted', submittedAt: tx.now };
  tx.put('ipcs', next);
  tx.log('status', 'ipc', next.number, {
    en: `Submitted ${next.number} to the client's engineer (${formatOMR(next.totalReceivable, 'en')} incl. VAT)`,
    ar: `تقديم المستخلص ${next.number} إلى استشاري المالك (${formatOMR(next.totalReceivable, 'ar')} شاملاً الضريبة)`,
  });
  return ok(next);
}

/** Take a submitted certificate back to draft (submitted by mistake, or returned by the client's engineer for changes). */
export function withdrawIpc(tx: Tx, ipcId: string): Result<Ipc, 'forbidden' | 'not_found' | 'invalid_status'> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const current = tx.find('ipcs', ipcId);
  if (!current) return err('not_found');
  if (current.status !== 'submitted') return err('invalid_status');
  const { submittedAt: _submitted, ...rest } = current;
  const next: Ipc = { ...rest, status: 'draft' };
  tx.put('ipcs', next);
  tx.log('status', 'ipc', next.number, {
    en: `Withdrew ${next.number} back to draft`,
    ar: `سحب المستخلص ${next.number} وإعادته إلى مسودة`,
  });
  return ok(next);
}

export function discardIpcDraft(tx: Tx, ipcId: string): Result<true, 'forbidden' | 'not_found' | 'invalid_status'> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const current = tx.find('ipcs', ipcId);
  if (!current) return err('not_found');
  if (current.status !== 'draft') return err('invalid_status');
  tx.remove('ipcs', ipcId);
  tx.log('delete', 'ipc', current.number, {
    en: `Discarded draft certificate ${current.number}`,
    ar: `حذف مسودة المستخلص ${current.number}`,
  });
  return ok(true);
}

export function certifyIpc(
  tx: Tx,
  ipcId: string,
  opts: { date?: ISODate } = {},
): Result<Ipc, 'forbidden' | 'not_found' | 'invalid_status' | 'invalid_date' | 'future_date'> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const current = tx.find('ipcs', ipcId);
  if (!current) return err('not_found');
  if (current.status !== 'submitted') return err('invalid_status');
  const project = tx.find('projects', current.projectId);
  if (!project) return err('not_found');
  const date = opts.date ?? tx.today;
  if (!isDate(date) || date < current.periodEnd) return err('invalid_date');
  if (date > tx.today) return err('future_date');
  // Certification is the tax point: VAT is charged at the rate in force now, on the work certified. The progress
  // snapshot and the other amounts stay as submitted; from here every amount of the certificate is frozen.
  const taxed = ipcVatAt(current, tx.vat.ratePct);
  const rateChanged = taxed.vatRatePct !== current.vatRatePct;
  const next: Ipc = {
    ...current,
    ...taxed,
    status: taxed.totalReceivable <= 0 ? 'paid' : 'certified',
    certifiedDate: date,
    certifiedBy: tx.userId,
    dueDate: dueDateFrom(date, project.paymentTermsDays),
  };
  tx.put('ipcs', next);
  tx.post({
    date,
    category: LEDGER.CONTRACT_REVENUE,
    amount: next.thisGross,
    vat: next.vat,
    ref: next.number,
    refType: 'ipc',
    dimension: project.code,
    memo_en: `Certified work — ${project.name_en}`,
    memo_ar: `أعمال معتمدة — ${project.name_ar}`,
  });
  tx.log(
    'post',
    'ipc',
    next.number,
    {
      en: `Certified ${next.number} on ${project.code}: gross ${formatOMR(next.thisGross, 'en')}, advance recovery ${formatOMR(next.advanceRecovery, 'en')}, retention ${formatOMR(next.retention, 'en')}, receivable ${formatOMR(next.totalReceivable, 'en')}${rateChanged ? `; VAT at the rate in force on certification, ${ratePct(next.vatRatePct)} (submitted at ${ratePct(current.vatRatePct)})` : ''}`,
      ar: `اعتماد المستخلص ${next.number} للمشروع ${project.code}: الإجمالي ${formatOMR(next.thisGross, 'ar')}، استرداد الدفعة المقدمة ${formatOMR(next.advanceRecovery, 'ar')}، المحتجز ${formatOMR(next.retention, 'ar')}، المستحق ${formatOMR(next.totalReceivable, 'ar')}${rateChanged ? `؛ الضريبة بالنسبة السارية عند الاعتماد ${ratePct(next.vatRatePct)} (قُدّم بنسبة ${ratePct(current.vatRatePct)})` : ''}`,
    },
    {
      project: project.code,
      thisGross: next.thisGross,
      advanceRecovery: next.advanceRecovery,
      retention: next.retention,
      vat: next.vat,
      totalReceivable: next.totalReceivable,
      ...(rateChanged ? { vatRatePct: next.vatRatePct, submittedVatRatePct: current.vatRatePct } : {}),
    },
  );
  return ok(next);
}

export function recordIpcPayment(
  tx: Tx,
  ipcId: string,
  input: PaymentInput,
): Result<Ipc, 'forbidden' | 'not_found' | 'invalid_status' | PaymentError> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const current = tx.find('ipcs', ipcId);
  if (!current) return err('not_found');
  if (current.status !== 'certified' && current.status !== 'partially_paid') return err('invalid_status');
  const payment = buildPayment(tx, input, current.totalReceivable - current.paidAmount, {
    ...(current.certifiedDate ? { notBefore: current.certifiedDate } : {}),
  });
  if (!payment.ok) return payment;
  const paidAmount = current.paidAmount + payment.value.amount;
  const settled = settlementStatus(current.totalReceivable, paidAmount);
  const next: Ipc = {
    ...current,
    payments: [...current.payments, payment.value],
    paidAmount,
    status: settled === 'paid' ? 'paid' : 'partially_paid',
  };
  tx.put('ipcs', next);
  tx.log(
    'payment',
    'ipc',
    current.number,
    {
      en: `Received ${formatOMR(payment.value.amount, 'en')} against ${current.number}; balance ${formatOMR(next.totalReceivable - paidAmount, 'en')}`,
      ar: `استلام ${formatOMR(payment.value.amount, 'ar')} عن المستخلص ${current.number}؛ الرصيد ${formatOMR(next.totalReceivable - paidAmount, 'ar')}`,
    },
    { amount: payment.value.amount, method: payment.value.method, balance: next.totalReceivable - paidAmount },
  );
  return ok(next);
}

/* -------------------------------------------------------------------------- */
/*  Retention release                                                         */
/* -------------------------------------------------------------------------- */

const RELEASE_KINDS: readonly RetentionReleaseKind[] = ['practical_completion', 'dlp_end'];

export function releaseRetention(
  tx: Tx,
  projectId: string,
  kind: RetentionReleaseKind,
  opts: { date?: ISODate; reference?: string } = {},
): Result<
  RetentionRelease,
  | 'forbidden'
  | 'not_found'
  | 'invalid_input'
  | 'invalid_date'
  | 'future_date'
  | 'practical_completion_not_reached'
  | 'dlp_not_ended'
  | 'already_released'
  | 'nothing_to_release'
> {
  if (!tx.can(CAN.billing)) return err('forbidden');
  const project = tx.find('projects', projectId);
  if (!project) return err('not_found');
  if (!RELEASE_KINDS.includes(kind)) return err('invalid_input');
  const date = opts.date ?? tx.today;
  if (!isDate(date)) return err('invalid_date');
  if (date > tx.today) return err('future_date');
  const completion = project.practicalCompletionDate;
  if (!completion || completion > date) return err('practical_completion_not_reached');
  if (kind === 'dlp_end') {
    const dlpEnd = dlpEndDate(project);
    if (!dlpEnd || dlpEnd > date) return err('dlp_not_ended');
  }
  const releases = tx.data.retentionReleases.filter((r) => r.projectId === projectId);
  if (releases.some((r) => r.kind === kind)) return err('already_released');
  if (kind === 'practical_completion' && releases.some((r) => r.kind === 'dlp_end')) return err('already_released');

  // Half of the retention held is released at practical completion, the remainder when the DLP ends.
  const position = retentionPosition(tx.data, projectId);
  const amount = kind === 'practical_completion' ? roundBaisa(position.held / 2) - position.released : position.balance;
  if (amount <= 0) return err('nothing_to_release');
  const release: RetentionRelease = {
    id: tx.id('ret'),
    projectId,
    kind,
    date,
    amount,
    ...(clean(opts.reference) ? { reference: clean(opts.reference) } : {}),
    releasedBy: tx.userId,
  };
  tx.add('retentionReleases', release);
  tx.log(
    'payment',
    'retention_release',
    `${project.code}/${kind}`,
    {
      en: `Retention of ${formatOMR(amount, 'en')} released on ${project.code} (${kind === 'practical_completion' ? 'practical completion' : 'end of defects liability period'}); ${formatOMR(position.balance - amount, 'en')} still held`,
      ar: `الإفراج عن محتجز بقيمة ${formatOMR(amount, 'ar')} للمشروع ${project.code} (${kind === 'practical_completion' ? 'عند الإنجاز العملي' : 'عند انتهاء فترة ضمان العيوب'})؛ المتبقي ${formatOMR(position.balance - amount, 'ar')}`,
    },
    { project: project.code, kind, amount, balance: position.balance - amount },
  );
  return ok(release);
}
