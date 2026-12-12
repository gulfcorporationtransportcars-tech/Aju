/**
 * Shared pure calculations used by both the store actions and the selectors,
 * so a figure on a screen is always the figure the business rule enforced.
 */
import { addDays, addMonths, daysBetween, todayISO } from '@/core/date';
import { lineTotal, percentOf, roundBaisa } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import type {
  ConstructionData,
  CostBudget,
  EquipmentAllocation,
  Ipc,
  IpcComputation,
  IpcItem,
  ManpowerRow,
  Project,
  Quotation,
  QuotationStatus,
  SalesInvoice,
  SalesOrder,
  SettlementStatus,
  SubcontractOrder,
} from './types';

/* --------------------------------- trading -------------------------------- */

/** Net amount of a document line: `unitPrice × qty` less the line discount, rounded to the baisa. */
export function lineAmount(unitPrice: Baisa, qty: number, discountPct = 0): Baisa {
  const gross = lineTotal(unitPrice, qty);
  return gross - percentOf(gross, discountPct);
}

/** `unpaid` / `partially_paid` / `paid` from a total and the amount settled. */
export function settlementStatus(total: Baisa, paid: Baisa): SettlementStatus {
  if (paid <= 0) return total <= 0 ? 'paid' : 'unpaid';
  return paid >= total ? 'paid' : 'partially_paid';
}

/**
 * Effective quotation status: a `draft` or `sent` quotation whose validity
 * date has passed reads as `expired` (expiry is derived, never stored).
 */
export function quotationStatus(quotation: Pick<Quotation, 'status' | 'validUntil'>, today: ISODate = todayISO()): QuotationStatus {
  if ((quotation.status === 'draft' || quotation.status === 'sent') && quotation.validUntil < today) return 'expired';
  return quotation.status;
}

/** Amount still owed on an invoice (0 for void invoices). */
export function invoiceBalance(invoice: Pick<SalesInvoice, 'status' | 'totals' | 'paidAmount'>): Baisa {
  return invoice.status === 'void' ? 0 : Math.max(0, invoice.totals.total - invoice.paidAmount);
}

/** A credit invoice that is past its due date and not fully paid. */
export function isInvoiceOverdue(
  invoice: Pick<SalesInvoice, 'status' | 'totals' | 'paidAmount' | 'dueDate'>,
  today: ISODate = todayISO(),
): boolean {
  return invoiceBalance(invoice) > 0 && invoice.dueDate < today;
}

/**
 * Status to show on an invoice badge: the stored status, except that an invoice with a balance past its due
 * date reads `overdue`.
 */
export function invoiceDisplayStatus(
  invoice: Pick<SalesInvoice, 'status' | 'totals' | 'paidAmount' | 'dueDate'>,
  today: ISODate = todayISO(),
): SalesInvoice['status'] | 'overdue' {
  return isInvoiceOverdue(invoice, today) ? 'overdue' : invoice.status;
}

function orderValueOf(order: SalesOrder, remaining: (line: SalesOrder['lines'][number]) => number): Baisa {
  let vatable = 0;
  let exempt = 0;
  for (const line of order.lines) {
    const qty = remaining(line);
    if (qty <= 0) continue;
    const value = lineAmount(line.unitPrice, qty, line.discountPct);
    if (line.vatable) vatable += value;
    else exempt += value;
  }
  return vatable + exempt + percentOf(vatable, order.totals.ratePct);
}

const orderIsLive = (order: SalesOrder) => order.status !== 'cancelled' && order.status !== 'closed';

/** Value (incl. VAT) of the ordered quantities not yet invoiced. 0 for cancelled / closed orders. */
export function orderUninvoicedValue(order: SalesOrder): Baisa {
  return orderIsLive(order) ? orderValueOf(order, (l) => l.qty - l.invoicedQty) : 0;
}

/** Value (incl. VAT) of the ordered quantities not yet delivered. 0 for cancelled / closed orders. */
export function orderUndeliveredValue(order: SalesOrder): Baisa {
  return orderIsLive(order) ? orderValueOf(order, (l) => l.qty - l.deliveredQty) : 0;
}

/** Value (incl. VAT) of quantities delivered but not yet invoiced. */
export function orderDeliveredUninvoicedValue(order: SalesOrder): Baisa {
  return order.status === 'cancelled' ? 0 : orderValueOf(order, (l) => l.deliveredQty - l.invoicedQty);
}

export interface CreditExposure {
  /** Unpaid balance of the customer's invoices (incl. VAT). */
  receivables: Baisa;
  /** Value (incl. VAT) of open sales orders not yet invoiced. */
  openOrders: Baisa;
  /** `receivables + openOrders`. */
  used: Baisa;
}

/** What a customer currently owes plus what is on order — the figure compared with the credit limit. */
export function creditExposure(
  data: Pick<ConstructionData, 'invoices' | 'salesOrders'>,
  customerId: string,
  opts: { excludeOrderId?: string } = {},
): CreditExposure {
  let receivables = 0;
  for (const invoice of data.invoices) {
    if (invoice.customerId === customerId) receivables += invoiceBalance(invoice);
  }
  let openOrders = 0;
  for (const order of data.salesOrders) {
    if (order.customerId === customerId && order.id !== opts.excludeOrderId) openOrders += orderUninvoicedValue(order);
  }
  return { receivables, openOrders, used: receivables + openOrders };
}

/* ------------------------------ site operations --------------------------- */

/** Cost of one manpower row: `count × dailyRate × hours / 8`, rounded to the baisa. */
export function manpowerRowCost(row: Pick<ManpowerRow, 'count' | 'hours' | 'dailyRate'>): Baisa {
  return roundBaisa((row.count * row.dailyRate * row.hours) / 8);
}

/** Labour cost of a day's attendance: Σ `count × dailyRate × hours / 8`. */
export function laborCostOf(manpower: readonly Pick<ManpowerRow, 'count' | 'hours' | 'dailyRate'>[]): Baisa {
  let total = 0;
  for (const row of manpower) total += manpowerRowCost(row);
  return total;
}

/** Man-days of a day's attendance: Σ `count × hours / 8`. */
export function manDaysOf(manpower: readonly Pick<ManpowerRow, 'count' | 'hours'>[]): number {
  let total = 0;
  for (const row of manpower) total += (row.count * row.hours) / 8;
  return Math.round(total * 100) / 100;
}

/** Chargeable days of an allocation: both the first and the last day on site count. */
export function allocationDays(from: ISODate, to: ISODate): number {
  return Math.max(0, daysBetween(from, to) + 1);
}

/**
 * Cost of an equipment allocation to date: the posted cost once released,
 * otherwise the accrual `days on site × daily rate` up to `today`.
 */
export function allocationCostToDate(allocation: EquipmentAllocation, today: ISODate = todayISO()): Baisa {
  if (allocation.status === 'released') return allocation.cost;
  if (allocation.status !== 'active' || allocation.from > today) return 0;
  return allocationDays(allocation.from, today) * allocation.dailyRate;
}

/* ------------------------------- contracting ------------------------------ */

export const budgetTotal = (budget: CostBudget): Baisa =>
  budget.material + budget.labor + budget.equipment + budget.subcontract;

/** Net value of a project's APPROVED variation orders. */
export function approvedVariationsValue(data: Pick<ConstructionData, 'variations'>, projectId: string): Baisa {
  let total = 0;
  for (const vo of data.variations) if (vo.projectId === projectId && vo.status === 'approved') total += vo.amount;
  return total;
}

/** Original contract value plus approved variations. */
export function revisedContractValue(data: Pick<ConstructionData, 'variations'>, project: Pick<Project, 'id' | 'contractValue'>): Baisa {
  return project.contractValue + approvedVariationsValue(data, project.id);
}

/** The advance payment the contract entitles the contractor to: `contractValue × advancePct %`. */
export function percentOfContract(project: Pick<Project, 'contractValue' | 'advancePct'>): Baisa {
  return percentOf(project.contractValue, project.advancePct);
}

/** Last day of the defects liability period, once practical completion is known. */
export function dlpEndDate(project: Pick<Project, 'practicalCompletionDate' | 'dlpMonths'>): ISODate | undefined {
  return project.practicalCompletionDate ? addMonths(project.practicalCompletionDate, project.dlpMonths) : undefined;
}

/** A certificate that has been certified (and so counts towards "previous certificates"). */
export const isCertified = (ipc: Pick<Ipc, 'status'>): boolean =>
  ipc.status === 'certified' || ipc.status === 'paid' || ipc.status === 'partially_paid';

/** Certified certificates of a project, oldest first. */
export function certifiedIpcs(data: Pick<ConstructionData, 'ipcs'>, projectId: string): Ipc[] {
  return data.ipcs.filter((ipc) => ipc.projectId === projectId && isCertified(ipc)).sort((a, b) => a.seq - b.seq);
}

export interface RetentionPosition {
  /** Σ retention withheld on certified certificates. */
  held: Baisa;
  /** Σ retention released back by the client. */
  released: Baisa;
  /** `held − released`. */
  balance: Baisa;
}

export function retentionPosition(
  data: Pick<ConstructionData, 'ipcs' | 'retentionReleases'>,
  projectId: string,
): RetentionPosition {
  let held = 0;
  for (const ipc of data.ipcs) if (ipc.projectId === projectId && isCertified(ipc)) held += ipc.retention;
  let released = 0;
  for (const release of data.retentionReleases) if (release.projectId === projectId) released += release.amount;
  return { held, released, balance: held - released };
}

/**
 * The arithmetic of an interim payment certificate, from the project's
 * CURRENT BOQ progress and approved-variation completion:
 *
 *   grossCumulative = Σ(BOQ amount × progress %) + Σ(approved VO amount × completion %)
 *   thisGross       = grossCumulative − Σ previous certified certificates' gross
 *   advanceRecovery = min(thisGross × advanceRecoveryPct %, advance outstanding)
 *   retention       = thisGross × retentionPct %, limited by the retention cap (% of the original contract)
 *   netCertified    = thisGross − advanceRecovery − retention
 *   vat             = thisGross × VAT %        (VAT is charged on the value of work)
 *   totalReceivable = netCertified + vat
 *
 * Every component is rounded to the baisa. `thisGross` may be ≤ 0 — the
 * caller decides whether that is certifiable.
 */
export function computeIpc(
  data: Pick<ConstructionData, 'boqItems' | 'variations' | 'ipcs'>,
  project: Project,
  vatRatePct: number,
): IpcComputation {
  const previous = certifiedIpcs(data, project.id);
  const last = previous[previous.length - 1];
  const lastItems = new Map<string, IpcItem>();
  if (last) for (const item of last.items) lastItems.set(item.boqItemId, item);

  const items: IpcItem[] = [];
  let boqWorkDone = 0;
  const boq = data.boqItems.filter((b) => b.projectId === project.id).sort((a, b) => a.sort - b.sort);
  for (const b of boq) {
    const before = lastItems.get(b.id);
    const cumulativeValue = percentOf(b.amount, b.progressPct);
    const previousValue = before?.cumulativeValue ?? 0;
    items.push({
      boqItemId: b.id,
      code: b.code,
      amount: b.amount,
      previousPct: before?.cumulativePct ?? 0,
      previousValue,
      cumulativePct: b.progressPct,
      cumulativeValue,
      thisValue: cumulativeValue - previousValue,
    });
    boqWorkDone += cumulativeValue;
  }

  const variations = data.variations
    .filter((vo) => vo.projectId === project.id && vo.status === 'approved')
    .map((vo) => ({
      variationId: vo.id,
      number: vo.number,
      amount: vo.amount,
      completionPct: vo.completionPct,
      value: percentOf(vo.amount, vo.completionPct),
    }));
  let variationWorkDone = 0;
  for (const v of variations) variationWorkDone += v.value;

  const grossCumulative = boqWorkDone + variationWorkDone;
  let previousCertified = 0;
  let advanceRecoveredBefore = 0;
  let retentionHeldBefore = 0;
  for (const ipc of previous) {
    previousCertified += ipc.thisGross;
    advanceRecoveredBefore += ipc.advanceRecovery;
    retentionHeldBefore += ipc.retention;
  }
  const thisGross = grossCumulative - previousCertified;
  const billable = Math.max(0, thisGross);

  const advanceOutstandingBefore = Math.max(0, project.advanceReceived - advanceRecoveredBefore);
  const advanceRecovery = Math.min(percentOf(billable, project.advanceRecoveryPct), advanceOutstandingBefore);

  const rawRetention = percentOf(billable, project.retentionPct);
  const retentionCap =
    project.retentionCapPct !== undefined ? percentOf(project.contractValue, project.retentionCapPct) : undefined;
  const room = retentionCap === undefined ? rawRetention : Math.max(0, retentionCap - retentionHeldBefore);
  const retention = Math.min(rawRetention, room);

  const netCertified = thisGross - advanceRecovery - retention;
  const vat = percentOf(billable, vatRatePct);
  return {
    items,
    variations,
    boqWorkDone,
    variationWorkDone,
    grossCumulative,
    previousCertified,
    thisGross,
    advanceReceived: project.advanceReceived,
    advanceRecoveredBefore,
    advanceOutstandingBefore,
    advanceRecovery,
    retentionHeldBefore,
    ...(retentionCap !== undefined ? { retentionCap } : {}),
    retentionCapped: retention < rawRetention,
    retention,
    netCertified,
    vatRatePct,
    vat,
    totalReceivable: netCertified + vat,
  };
}

export interface SubcontractTotals {
  /** Order value. */
  value: Baisa;
  /** Σ gross certified. */
  certified: Baisa;
  /** `value − certified` — work still to be certified. */
  uncertified: Baisa;
  /** Σ retention withheld on certificates. */
  retentionHeld: Baisa;
  /** Retention paid back at close-out. */
  retentionReleased: Baisa;
  /** Σ payable (net + VAT) of the certificates. */
  payable: Baisa;
  /** Σ payments made against certificates (excludes released retention). */
  paid: Baisa;
  /** `payable − paid` — certified but not yet paid. */
  balance: Baisa;
  certificates: number;
}

/** Value, certified, retention and payment totals of a subcontract work order. */
export function subcontractTotals(
  data: Pick<ConstructionData, 'subcontractPayments'>,
  order: Pick<SubcontractOrder, 'id' | 'value' | 'retentionReleased'>,
): SubcontractTotals {
  let certified = 0;
  let retentionHeld = 0;
  let payable = 0;
  let paid = 0;
  let certificates = 0;
  for (const cert of data.subcontractPayments) {
    if (cert.orderId !== order.id) continue;
    certified += cert.gross;
    retentionHeld += cert.retention;
    payable += cert.payable;
    paid += cert.paidAmount;
    certificates += 1;
  }
  return {
    value: order.value,
    certified,
    uncertified: order.value - certified,
    retentionHeld,
    retentionReleased: order.retentionReleased,
    payable,
    paid,
    balance: payable - paid,
    certificates,
  };
}

/** Due date from a document date and payment terms. */
export const dueDateFrom = (date: ISODate, termsDays: number): ISODate => addDays(date, Math.max(0, Math.round(termsDays)));
