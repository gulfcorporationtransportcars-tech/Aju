/**
 * Shared pure calculations used by both the store actions and the selectors,
 * so a figure on a screen is always the figure the business rule enforced.
 */
import { addDays, addMonths, daysBetween, todayISO } from '@/core/date';
import { computeTotals, lineTotal, percentOf, roundBaisa, type DocumentTotals } from '@/core/money';
import { err, ok, type Baisa, type ISODate, type Result } from '@/core/types';
import type {
  ConstructionData,
  CostBudget,
  DeliveryChallan,
  DiscountCheck,
  EquipmentAllocation,
  Ipc,
  IpcComputation,
  IpcItem,
  LineError,
  ManpowerRow,
  PricedInvoiceLine,
  PricedPurchaseLine,
  PricedSalesLine,
  PriceTier,
  Project,
  PurchaseLineInput,
  Quotation,
  QuotationStatus,
  RequisitionLineInput,
  SalesInvoice,
  SalesLineInput,
  SalesOrder,
  SettlementStatus,
  Sku,
  SubcontractOrder,
  VatSetting,
} from './types';
import { isWholeUnit, roundQty, unitFactor, unitPriceFor } from './units';
import { isMoney, isPct, isQty } from './validate';

/* --------------------------------- trading -------------------------------- */

/** Net amount of a document line: `unitPrice × qty` less the line discount, rounded to the baisa. */
export function lineAmount(unitPrice: Baisa, qty: number, discountPct = 0): Baisa {
  const gross = lineTotal(unitPrice, qty);
  return gross - percentOf(gross, discountPct);
}

/**
 * THE pricing rule of a quotation / order / counter-sale line: resolves the unit, defaults the price to the
 * customer's tier price for that unit, applies the line discount and rounds to the baisa. The store actions and
 * the previews both call this, so a preview is always what the action will store.
 * Errors: `not_found` (no such SKU) · `sku_inactive` · `invalid_unit` · `invalid_lines` (quantity, price or discount).
 */
export function priceSalesLine(sku: Sku | undefined, input: SalesLineInput, tier: PriceTier): Result<PricedSalesLine, LineError> {
  if (!sku || !input) return err('not_found');
  if (!sku.active) return err('sku_inactive');
  const factor = unitFactor(sku, input.unit);
  if (factor === undefined) return err('invalid_unit');
  const discountPct = input.discountPct ?? 0;
  const unitPrice = input.unitPrice ?? unitPriceFor(sku, input.unit, tier);
  if (!isQty(input.qty) || !isPct(discountPct) || !isMoney(unitPrice)) return err('invalid_lines');
  const qty = roundQty(input.qty);
  if (qty <= 0) return err('invalid_lines');
  // Bags, bars, pieces, pallets … are sold whole.
  if (isWholeUnit(input.unit) && !Number.isInteger(qty)) return err('invalid_lines');
  return ok({
    skuId: sku.id,
    skuCode: sku.code,
    name_ar: sku.name_ar,
    name_en: sku.name_en,
    unit: input.unit,
    factor,
    qty,
    baseQty: roundQty(qty * factor),
    unitPrice,
    discountPct,
    amount: lineAmount(unitPrice, qty, discountPct),
    vatable: sku.vatable,
  });
}

/**
 * Largest line discount (%) a sales officer may give on their own, counted against the customer's tier price
 * for the unit — a unit price typed below that price counts as a discount too. Beyond it, a sale below the
 * average cost of the goods, or a document worth nothing, the manager approves (`CreditApproval`).
 */
export const DISCOUNT_APPROVAL_PCT = 5;

/**
 * THE discount rule of quotations, sales orders and counter sales: the deepest discount against the tier
 * price, whether a line sells below the average cost of its goods, and whether the whole document is free.
 * The actions refuse `discount_approval_required` when `needsApproval` and no manager approves; the previews
 * call the same function.
 */
export function discountCheck(
  lines: readonly Pick<PricedSalesLine, 'skuId' | 'unit' | 'factor' | 'qty' | 'amount'>[],
  skus: ReadonlyMap<string, Pick<Sku, 'baseUnit' | 'units' | 'retailPrice' | 'wholesalePrice' | 'avgCost'>>,
  tier: PriceTier,
): DiscountCheck {
  let maxDiscountPct = 0;
  let belowCost = false;
  let total = 0;
  for (const line of lines) {
    total += line.amount;
    const sku = skus.get(line.skuId);
    if (!sku) continue;
    const list = lineTotal(unitPriceFor(sku, line.unit, tier), line.qty);
    if (Number.isFinite(list) && list > 0 && line.amount < list) {
      maxDiscountPct = Math.max(maxDiscountPct, Math.round(((list - line.amount) * 10000) / list) / 100);
    }
    const cost = roundBaisa(sku.avgCost * line.factor * line.qty);
    if (cost > 0 && line.amount < cost) belowCost = true;
  }
  const zeroTotal = lines.length > 0 && total <= 0;
  return {
    maxDiscountPct,
    belowCost,
    zeroTotal,
    needsApproval: maxDiscountPct > DISCOUNT_APPROVAL_PCT + 1e-9 || belowCost || zeroTotal,
  };
}

/** Totals of a sales document at a VAT configuration (prices are net of VAT; zero-rated lines stay out of the taxable amount). */
export function documentTotals(lines: readonly { amount: Baisa; vatable: boolean }[], vat: VatSetting): DocumentTotals {
  return computeTotals(
    lines.map((l) => ({ amount: l.amount, vatable: l.vatable })),
    { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct },
  );
}

/** Stock quantities are compared with this tolerance (well below the 4-decimal resolution of a quantity). */
export const STOCK_EPSILON = 1e-6;

/** Whether `onHand` base units cover `required` base units. */
export const coversStock = (onHand: number, required: number): boolean => onHand + STOCK_EPSILON >= required;

/**
 * The lines a tax invoice for these delivery challans carries: per order line, the delivered quantity at the
 * ordered price and discount, with the cost the goods left the warehouse at. Lines follow the order's sequence.
 */
export function invoiceLinesFor(order: Pick<SalesOrder, 'lines'>, challans: readonly Pick<DeliveryChallan, 'lines'>[]): PricedInvoiceLine[] {
  const delivered = new Map<string, { qty: number; baseQty: number; cost: Baisa }>();
  for (const challan of challans) {
    for (const cl of challan.lines) {
      const sum = delivered.get(cl.orderLineId) ?? { qty: 0, baseQty: 0, cost: 0 };
      delivered.set(cl.orderLineId, { qty: roundQty(sum.qty + cl.qty), baseQty: roundQty(sum.baseQty + cl.baseQty), cost: sum.cost + cl.cost });
    }
  }
  const lines: PricedInvoiceLine[] = [];
  for (const ol of order.lines) {
    const d = delivered.get(ol.id);
    if (!d) continue;
    lines.push({
      skuId: ol.skuId,
      skuCode: ol.skuCode,
      name_ar: ol.name_ar,
      name_en: ol.name_en,
      unit: ol.unit,
      factor: ol.factor,
      qty: d.qty,
      baseQty: d.baseQty,
      unitPrice: ol.unitPrice,
      discountPct: ol.discountPct,
      amount: lineAmount(ol.unitPrice, d.qty, ol.discountPct),
      vatable: ol.vatable,
      cost: d.cost,
      orderLineId: ol.id,
    });
  }
  return lines;
}

/**
 * Base-unit quantity a requisition line asks for (`unit` defaults to the SKU's base unit).
 * Errors: `not_found` · `sku_inactive` · `invalid_unit` · `invalid_lines`.
 */
export function requisitionBaseQty(sku: Sku | undefined, input: RequisitionLineInput): Result<number, LineError> {
  if (!sku || !input) return err('not_found');
  if (!sku.active) return err('sku_inactive');
  const factor = unitFactor(sku, input.unit ?? sku.baseUnit);
  if (factor === undefined) return err('invalid_unit');
  if (!isQty(input.qty)) return err('invalid_lines');
  const qty = roundQty(input.qty * factor);
  return qty > 0 ? ok(qty) : err('invalid_lines');
}

/* ------------------------------- procurement ------------------------------ */

export type PurchaseLineError = LineError;

/**
 * THE pricing rule of a purchase-order line: cost defaults to the supplier's list price for the unit
 * (`listedUnitCost`, per BASE unit), else the SKU's last purchase cost, else its average cost.
 * Errors: `not_found` · `sku_inactive` · `invalid_unit` · `invalid_lines`.
 */
export function pricePurchaseLine(
  sku: Sku | undefined,
  input: PurchaseLineInput,
  listedUnitCost: Baisa | undefined,
): Result<PricedPurchaseLine, PurchaseLineError> {
  if (!sku || !input) return err('not_found');
  if (!sku.active) return err('sku_inactive');
  const factor = unitFactor(sku, input.unit);
  if (factor === undefined) return err('invalid_unit');
  const basePrice = listedUnitCost ?? sku.lastPurchaseCost ?? sku.avgCost;
  const unitCost = input.unitCost ?? roundBaisa(basePrice * factor);
  if (!isQty(input.qty) || !isMoney(unitCost)) return err('invalid_lines');
  const qty = roundQty(input.qty);
  if (qty <= 0) return err('invalid_lines');
  return ok({
    skuId: sku.id,
    skuCode: sku.code,
    name_ar: sku.name_ar,
    name_en: sku.name_en,
    unit: input.unit,
    factor,
    qty,
    baseQty: roundQty(qty * factor),
    unitCost,
    amount: lineTotal(unitCost, qty),
  });
}

/** Net, input VAT (only when the supplier charges VAT) and total of purchase lines / a goods receipt. */
export function purchaseTotals(
  lines: readonly { amount: Baisa }[],
  supplierVatRegistered: boolean,
  vat: VatSetting,
): { subtotal: Baisa; vat: Baisa; total: Baisa } {
  let subtotal = 0;
  for (const line of lines) subtotal += line.amount;
  const inputVat = supplierVatRegistered ? percentOf(subtotal, vat.ratePct) : 0;
  return { subtotal, vat: inputVat, total: subtotal + inputVat };
}

/** VAT rate (%) of a purchase document: the configured rate for a VAT-registered party, else 0 (also while VAT is off). */
export function purchaseVatRatePct(supplierVatRegistered: boolean, vat: VatSetting): number {
  return supplierVatRegistered && vat.vatEnabled ? vat.ratePct : 0;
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

export interface SubcontractCertificateAmounts {
  /** Value of work certified, net of VAT. */
  gross: Baisa;
  /** `gross × retention %`. */
  retention: Baisa;
  /** `gross − retention`. */
  net: Baisa;
  /** Input VAT on `gross` for a VAT-registered subcontractor. */
  vat: Baisa;
  /** `net + vat` — paid to the subcontractor now. */
  payable: Baisa;
}

/** The arithmetic of a subcontract payment certificate. */
export function subcontractCertificateAmounts(
  gross: Baisa,
  retentionPct: number,
  vatRegistered: boolean,
  vatRatePct: number,
): SubcontractCertificateAmounts {
  const retention = percentOf(gross, retentionPct);
  const net = gross - retention;
  const vat = vatRegistered ? percentOf(gross, vatRatePct) : 0;
  return { gross, retention, net, vat, payable: net + vat };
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
    // A retention release is money owed like a certificate, but certifies no work.
    payable += cert.payable;
    paid += cert.paidAmount;
    if (cert.kind !== 'retention_release') certificates += 1;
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

/**
 * Moving-average cost of a SKU after a receipt of `inQty` base units worth `inValue`:
 * `(oldQty × oldAvg + inValue) ÷ (oldQty + inQty)`, rounded to the baisa. With nothing on hand the receipt's own
 * unit cost becomes the average. The same arithmetic `receiveGoods` applies to each line (`previewGoodsReceipt`
 * uses it to show the new average before the receipt is posted).
 */
export function movingAverageCost(stockQty: number, avgCost: Baisa, inQty: number, inValue: Baisa): Baisa {
  const after = roundQty(stockQty + inQty);
  return stockQty > STOCK_EPSILON && after > 0 ? roundBaisa((stockQty * avgCost + inValue) / after) : roundBaisa(inValue / inQty);
}

/**
 * The VAT of a payment certificate at `vatRatePct` — charged on the value of work this certificate covers
 * (`thisGross`, never below zero), the base `computeIpc` uses — and the amount receivable that follows.
 * Certification is the tax point: `certifyIpc` charges VAT at the rate in force on that day with this function,
 * and screens use it to show what certifying would post.
 */
export function ipcVatAt(
  ipc: Pick<IpcComputation, 'thisGross' | 'netCertified'>,
  vatRatePct: number,
): { vatRatePct: number; vat: Baisa; totalReceivable: Baisa } {
  const vat = percentOf(Math.max(0, ipc.thisGross), vatRatePct);
  return { vatRatePct, vat, totalReceivable: ipc.netCertified + vat };
}
