/**
 * Freight billing selectors: invoice balances, receivables aging, client
 * statements, trip margins and profitability (pure — see `operations.ts` for
 * how to call them from components).
 */
import { addDays, daysBetween, endOfMonth, fiscalMonths, formatMonth, monthKey, todayISO, toOmanDate } from '@/core/date';
import { filterLedger, type LedgerEntry } from '@/core/ledger';
import { allocate, computeTotals, roundBaisa, type DocumentTotals } from '@/core/money';
import type { Baisa, ISODate } from '@/core/types';
import { LEDGER } from '../ledger';
import { corridorName, corridorOf, defaultGateFees, getLocation, routeDistance } from '../locations';
import {
  DEFAULT_KM_PER_LITRE,
  type Client,
  type Contract,
  type FuelLog,
  type Invoice,
  type InvoiceLine,
  type InvoiceStatus,
  type LogisticsData,
  type Period,
  type Trip,
} from '../types';
import { recordedPart, tripRecordsStart } from './coverage';
import { fuelSeries, maintenanceCostPerKm } from './fleet';
import { defaultDriverAllowance, isInvoiceable } from './operations';
import { fiscalYearPeriod, inPeriod, indexById, roundQuantity } from './shared';

/* --------------------------------- invoices -------------------------------- */

/** Amount received on an invoice (reversed payments do not count). */
export function invoicePaid(invoice: Pick<Invoice, 'payments'>): Baisa {
  let paid = 0;
  for (const payment of invoice.payments) if (!payment.reversedAt) paid += payment.amount;
  return paid;
}

/** Amount still owed on an invoice; 0 for a void invoice. */
export function invoiceBalance(invoice: Pick<Invoice, 'payments' | 'totals' | 'status'>): Baisa {
  return invoice.status === 'void' ? 0 : Math.max(0, invoice.totals.total - invoicePaid(invoice));
}

/** Days past the due date as of `today` (0 when not yet due, paid or void). */
export function invoiceDaysPastDue(invoice: Invoice, today: ISODate = todayISO()): number {
  if (invoiceBalance(invoice) <= 0) return 0;
  return Math.max(0, daysBetween(invoice.dueDate, today));
}

/** An invoice with money still owed after its due date. */
export function isInvoiceOverdue(invoice: Invoice, today: ISODate = todayISO()): boolean {
  return invoiceDaysPastDue(invoice, today) > 0;
}

/** The status to show on an invoice badge: its payment status, or `overdue` while money is owed after the due date. */
export type InvoiceDisplayStatus = InvoiceStatus | 'overdue';

/**
 * Status for an invoice badge as of `today`: `overdue` when a balance is still
 * owed after the due date (whether unpaid or partially paid), otherwise the
 * stored status. Labels and tones: `invoiceDisplayStatus` / `INVOICE_DISPLAY_TONE`.
 */
export function invoiceStatusOn(invoice: Invoice, today: ISODate = todayISO()): InvoiceDisplayStatus {
  return isInvoiceOverdue(invoice, today) ? 'overdue' : invoice.status;
}

/** Due date for an invoice dated `date` on `paymentTermsDays` credit terms. */
export function dueDateFor(date: ISODate, paymentTermsDays: number): ISODate {
  return addDays(date, Math.max(0, Math.floor(paymentTermsDays)));
}

/** Net freight charge line for one delivered waybill. */
export function waybillInvoiceLine(trip: Trip, lineId: string): InvoiceLine {
  const origin = getLocation(trip.originId);
  const destination = getLocation(trip.destinationId);
  return {
    id: lineId,
    description_en: `Freight from ${origin?.name_en ?? trip.originId} to ${destination?.name_en ?? trip.destinationId} (${trip.cargo.description_en}, ${trip.cargo.weightTons} t)`,
    description_ar: `أجور نقل من ${origin?.name_ar ?? trip.originId} إلى ${destination?.name_ar ?? trip.destinationId} (${trip.cargo.description_ar}، ${trip.cargo.weightTons} طن)`,
    tripId: trip.id,
    waybillNo: trip.waybillNo,
    contractId: null,
    contractMonth: null,
    amount: trip.freightCharge,
  };
}

/** Monthly rate line for one month of a haulage contract. */
export function contractInvoiceLine(contract: Contract, month: string, lineId: string): InvoiceLine {
  return {
    id: lineId,
    description_en: `${contract.title_en}, ${formatMonth(month, 'en', 'long')} (contract ${contract.number})`,
    description_ar: `${contract.title_ar}، ${formatMonth(month, 'ar', 'long')} (العقد ${contract.number})`,
    tripId: null,
    waybillNo: null,
    contractId: contract.id,
    contractMonth: month,
    amount: contract.monthlyRate,
  };
}

/** Document totals for freight invoice lines under a VAT configuration (`getVatConfig()` / `useVat()`). */
export function invoiceTotals(lines: readonly Pick<InvoiceLine, 'amount'>[], vat: { vatEnabled: boolean; ratePct: number }): DocumentTotals {
  return computeTotals(
    lines.map((line) => ({ amount: line.amount })),
    { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct },
  );
}

/** Lines and totals an invoice would have (see `previewInvoiceFromTrips`). */
export interface InvoicePreview {
  lines: InvoiceLine[];
  totals: DocumentTotals;
  /** Selected trips that cannot be invoiced (wrong client, not delivered, already invoiced, under a contract, unknown). */
  rejectedTripIds: string[];
}

/**
 * What `createInvoiceFromTrips` would issue for these waybills — lines and
 * totals — without writing anything. Pass the reactive `useVat()` value.
 */
export function previewInvoiceFromTrips(
  data: LogisticsData,
  clientId: string,
  tripIds: readonly string[],
  vat: { vatEnabled: boolean; ratePct: number },
): InvoicePreview {
  const trips = indexById(data.trips);
  const lines: InvoiceLine[] = [];
  const rejectedTripIds: string[] = [];
  const seen = new Set<string>();
  for (const tripId of tripIds) {
    const trip = trips.get(tripId);
    if (!trip || seen.has(tripId) || trip.clientId !== clientId || !isInvoiceable(trip)) {
      rejectedTripIds.push(tripId);
      continue;
    }
    seen.add(tripId);
    lines.push(waybillInvoiceLine(trip, `line_${lines.length + 1}`));
  }
  return { lines, totals: invoiceTotals(lines, vat), rejectedTripIds };
}

/** Billing state of one contract month. */
export type ContractMonthState = 'invoiced' | 'billable' | 'upcoming';

/** One month of a contract period with its billing state. */
export interface ContractMonth {
  /** `YYYY-MM` */
  month: string;
  state: ContractMonthState;
  /** The (non-void) invoice for the month, when one exists. */
  invoiceId: string | null;
}

/** Every month of a contract's period with its billing state as of `today`, oldest first. */
export function contractMonths(data: LogisticsData, contract: Contract, today: ISODate = todayISO()): ContractMonth[] {
  const invoiceByMonth = new Map<string, string>();
  for (const invoice of data.invoices) {
    if (invoice.contractId === contract.id && invoice.contractMonth && invoice.status !== 'void') {
      invoiceByMonth.set(invoice.contractMonth, invoice.id);
    }
  }
  const months: ContractMonth[] = [];
  const last = monthKey(contract.endDate);
  const current = monthKey(today);
  let [year, month] = monthKey(contract.startDate).split('-').map(Number) as [number, number];
  for (let guard = 0; guard < 600; guard++) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (key > last) break;
    const invoiced = contract.invoicedMonths.includes(key);
    months.push({
      month: key,
      state: invoiced ? 'invoiced' : key > current ? 'upcoming' : 'billable',
      invoiceId: invoiceByMonth.get(key) ?? null,
    });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/** `true` when `date` falls inside the contract period. */
export function isContractActiveOn(contract: Contract, date: ISODate): boolean {
  return date >= contract.startDate && date <= contract.endDate;
}

/* -------------------------------- receivables ------------------------------ */

export type AgingBucket = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus';
/** The aging buckets in report order. */
export const AGING_BUCKETS: readonly AgingBucket[] = ['current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus'];

/** Aging bucket for a number of days past due (0 or less = `current`). */
export function agingBucket(daysPastDue: number): AgingBucket {
  if (daysPastDue <= 0) return 'current';
  if (daysPastDue <= 30) return 'd1_30';
  if (daysPastDue <= 60) return 'd31_60';
  if (daysPastDue <= 90) return 'd61_90';
  return 'd90_plus';
}

/** An amount per aging bucket. */
export type AgingAmounts = Record<AgingBucket, Baisa>;

/** Receivables of one client by age. */
export interface AgingRow extends AgingAmounts {
  clientId: string;
  code: string;
  name_ar: string;
  name_en: string;
  /** Sum of the five buckets. */
  total: Baisa;
  /** Everything past due (total − current). */
  overdue: Baisa;
  openInvoices: number;
  /** Due date of the oldest open invoice. */
  oldestDueDate: ISODate | null;
}

/** The receivables aging report. */
export interface ReceivablesAging {
  asOf: ISODate;
  /** Clients with money outstanding, largest balance first. */
  rows: AgingRow[];
  totals: AgingAmounts & { total: Baisa; overdue: Baisa; openInvoices: number };
}

const emptyAging = (): AgingAmounts => ({ current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 });

/** Accounts receivable aging by client: not yet due / 1–30 / 31–60 / 61–90 / 90+ days past due. */
export function receivablesAging(data: LogisticsData, today: ISODate = todayISO()): ReceivablesAging {
  const clients = indexById(data.clients);
  const rows = new Map<string, AgingRow>();
  const totals = { ...emptyAging(), total: 0, overdue: 0, openInvoices: 0 };
  for (const invoice of data.invoices) {
    const balance = invoiceBalance(invoice);
    if (balance <= 0) continue;
    const bucket = agingBucket(daysBetween(invoice.dueDate, today));
    let row = rows.get(invoice.clientId);
    if (!row) {
      const client = clients.get(invoice.clientId);
      row = {
        clientId: invoice.clientId,
        code: client?.code ?? '',
        name_ar: client?.name_ar ?? invoice.client.name_ar,
        name_en: client?.name_en ?? invoice.client.name_en,
        ...emptyAging(),
        total: 0,
        overdue: 0,
        openInvoices: 0,
        oldestDueDate: null,
      };
      rows.set(invoice.clientId, row);
    }
    row[bucket] += balance;
    row.total += balance;
    row.openInvoices += 1;
    if (bucket !== 'current') row.overdue += balance;
    if (!row.oldestDueDate || invoice.dueDate < row.oldestDueDate) row.oldestDueDate = invoice.dueDate;
    totals[bucket] += balance;
    totals.total += balance;
    totals.openInvoices += 1;
    if (bucket !== 'current') totals.overdue += balance;
  }
  return {
    asOf: today,
    rows: Array.from(rows.values()).sort((a, b) => b.total - a.total || a.clientId.localeCompare(b.clientId)),
    totals,
  };
}

/** Receivable position of one client (see `clientBalance`). */
export interface ClientBalance {
  clientId: string;
  /** Gross total of all non-void invoices. */
  invoiced: Baisa;
  paid: Baisa;
  /** Open receivable (invoiced − paid). */
  balance: Baisa;
  /** Part of the balance past its due date. */
  overdue: Baisa;
  openInvoices: number;
  oldestDueDate: ISODate | null;
  /** Net freight of delivered waybills not yet invoiced. */
  unbilled: Baisa;
  unbilledTrips: number;
  /** Open receivable + unbilled deliveries. */
  exposure: Baisa;
  creditLimit: Baisa;
  /** Credit still available; `null` when the client has no limit. */
  creditAvailable: Baisa | null;
  /** Exposure exceeds the credit limit. */
  overLimit: boolean;
}

/** Receivable position of one client, with unbilled deliveries and credit-limit headroom. */
export function clientBalance(data: LogisticsData, clientId: string, today: ISODate = todayISO()): ClientBalance {
  const client = data.clients.find((c) => c.id === clientId);
  let invoiced = 0;
  let paid = 0;
  let overdue = 0;
  let openInvoices = 0;
  let oldestDueDate: ISODate | null = null;
  for (const invoice of data.invoices) {
    if (invoice.clientId !== clientId || invoice.status === 'void') continue;
    invoiced += invoice.totals.total;
    paid += invoicePaid(invoice);
    const balance = invoiceBalance(invoice);
    if (balance > 0) {
      openInvoices += 1;
      if (invoice.dueDate < today) overdue += balance;
      if (!oldestDueDate || invoice.dueDate < oldestDueDate) oldestDueDate = invoice.dueDate;
    }
  }
  let unbilled = 0;
  let unbilledTrips = 0;
  for (const trip of data.trips) {
    if (trip.clientId === clientId && isInvoiceable(trip)) {
      unbilled += trip.freightCharge;
      unbilledTrips += 1;
    }
  }
  const balance = invoiced - paid;
  const exposure = balance + unbilled;
  const creditLimit = client?.creditLimit ?? 0;
  return {
    clientId,
    invoiced,
    paid,
    balance,
    overdue,
    openInvoices,
    oldestDueDate,
    unbilled,
    unbilledTrips,
    exposure,
    creditLimit,
    creditAvailable: creditLimit > 0 ? creditLimit - exposure : null,
    overLimit: creditLimit > 0 && exposure > creditLimit,
  };
}

/** One line of a client statement. */
export interface StatementEntry {
  date: ISODate;
  type: 'invoice' | 'payment';
  /** Invoice number, or the receipt voucher number of a payment. */
  ref: string;
  invoiceId: string;
  invoiceNumber: string;
  description_ar: string;
  description_en: string;
  /** Invoice total (gross). */
  debit: Baisa;
  /** Payment received. */
  credit: Baisa;
  /** Running balance after this entry. */
  balance: Baisa;
}

/** A client statement of account (see `clientStatement`). */
export interface ClientStatement {
  clientId: string;
  period: Period | null;
  /** Balance brought forward from before the period. */
  opening: Baisa;
  entries: StatementEntry[];
  totalDebit: Baisa;
  totalCredit: Baisa;
  closing: Baisa;
}

/**
 * Statement of account for one client: invoices (debit) and payments (credit)
 * in date order with a running balance. Void invoices and reversed payments
 * are left out. Without a `period` the statement covers everything.
 */
export function clientStatement(data: LogisticsData, clientId: string, period?: Period): ClientStatement {
  let opening = 0;
  const raw: Omit<StatementEntry, 'balance'>[] = [];
  for (const invoice of data.invoices) {
    if (invoice.clientId !== clientId || invoice.status === 'void') continue;
    if (period && invoice.date < period.from) opening += invoice.totals.total;
    else if (!period || invoice.date <= period.to) {
      raw.push({
        date: invoice.date,
        type: 'invoice',
        ref: invoice.number,
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        description_en: invoice.source === 'contract' ? 'Contract tax invoice' : 'Freight tax invoice',
        description_ar: invoice.source === 'contract' ? 'فاتورة ضريبية لعقد نقل' : 'فاتورة ضريبية للشحن',
        debit: invoice.totals.total,
        credit: 0,
      });
    }
    for (const payment of invoice.payments) {
      if (payment.reversedAt) continue;
      if (period && payment.date < period.from) opening -= payment.amount;
      else if (!period || payment.date <= period.to) {
        raw.push({
          date: payment.date,
          type: 'payment',
          ref: payment.receiptNo,
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          description_en: `Payment received for ${invoice.number}`,
          description_ar: `دفعة مستلمة عن الفاتورة ${invoice.number}`,
          debit: 0,
          credit: payment.amount,
        });
      }
    }
  }
  raw.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? a.ref.localeCompare(b.ref) : a.type === 'invoice' ? -1 : 1));
  let balance = opening;
  let totalDebit = 0;
  let totalCredit = 0;
  const entries = raw.map((entry) => {
    balance += entry.debit - entry.credit;
    totalDebit += entry.debit;
    totalCredit += entry.credit;
    return { ...entry, balance };
  });
  return { clientId, period: period ?? null, opening, entries, totalDebit, totalCredit, closing: balance };
}

/* ------------------------------- trip margins ------------------------------ */

/** Pre-computed inputs for trip margins — build once, then price any number of trips. */
export interface MarginContext {
  /** Net cost of the fuel logs linked to each trip. */
  fuelByTrip: Map<string, Baisa>;
  /** Average consumption and net cost per litre of each truck that has fuel history. */
  truckFuel: Map<string, { kmPerLitre: number | null; costPerLitre: number | null }>;
  /** Fleet average km/L (falls back to `DEFAULT_KM_PER_LITRE`). */
  fleetKmPerLitre: number;
  /** Fleet average net baisa per litre (0 when there are no fuel logs at all). */
  fleetCostPerLitre: number;
  /** Fleet maintenance cost per km in baisa (trailing window). */
  maintenancePerKm: number;
}

/** Build the shared inputs for `tripMargin` once: fuel per trip, each truck's consumption, the fleet averages and the maintenance rate. */
export function createMarginContext(data: LogisticsData, today: ISODate = todayISO()): MarginContext {
  const fuelByTrip = new Map<string, Baisa>();
  const logsByVehicle = new Map<string, FuelLog[]>();
  for (const log of data.fuelLogs) {
    if (log.tripId) fuelByTrip.set(log.tripId, (fuelByTrip.get(log.tripId) ?? 0) + log.net);
    const list = logsByVehicle.get(log.vehicleId);
    if (list) list.push(log);
    else logsByVehicle.set(log.vehicleId, [log]);
  }
  const truckFuel: MarginContext['truckFuel'] = new Map();
  let fleetKm = 0;
  let fleetMeasuredLitres = 0;
  let fleetLitres = 0;
  let fleetCost = 0;
  for (const [vehicleId, logs] of logsByVehicle) {
    let km = 0;
    let measuredLitres = 0;
    let litres = 0;
    let cost = 0;
    for (const fill of fuelSeries(logs)) {
      litres += fill.log.litres;
      cost += fill.log.net;
      if (fill.kmPerLitre !== null && fill.km !== null && fill.litres !== null) {
        km += fill.km;
        measuredLitres += fill.litres;
      }
    }
    truckFuel.set(vehicleId, {
      kmPerLitre: measuredLitres > 0 ? km / measuredLitres : null,
      costPerLitre: litres > 0 ? cost / litres : null,
    });
    fleetKm += km;
    fleetMeasuredLitres += measuredLitres;
    fleetLitres += litres;
    fleetCost += cost;
  }
  return {
    fuelByTrip,
    truckFuel,
    fleetKmPerLitre: fleetMeasuredLitres > 0 ? fleetKm / fleetMeasuredLitres : DEFAULT_KM_PER_LITRE,
    fleetCostPerLitre: fleetLitres > 0 ? fleetCost / fleetLitres : 0,
    maintenancePerKm: maintenanceCostPerKm(data, { today }).perKm,
  };
}

/** The margin of one trip (see `tripMargin`). */
export interface TripMargin {
  tripId: string;
  /** Freight charge, net of VAT (0 for a trip billed through a monthly contract). */
  revenue: Baisa;
  /** Fuel cost, net of VAT. */
  fuel: Baisa;
  /** `actual` = from the fuel logs linked to the trip; `estimate` = distance ÷ km/L × cost per litre. */
  fuelSource: 'actual' | 'estimate';
  driverAllowance: Baisa;
  gateFees: Baisa;
  /** Distance × fleet maintenance cost per km. */
  maintenanceAllocation: Baisa;
  otherCosts: Baisa;
  totalCost: Baisa;
  margin: Baisa;
  /** Margin as a percentage of revenue; `null` when there is no revenue. */
  marginPct: number | null;
  /** The trip runs under a monthly haulage contract. */
  underContract: boolean;
}

const isMarginContext = (value: MarginContext | LogisticsData): value is MarginContext => 'fuelByTrip' in value;

/**
 * Per-trip margin: freight revenue minus fuel, driver trip allowance, gate /
 * port fees, maintenance allocation and other costs.
 *
 *  - Fuel is the net cost of the fuel logs linked to the trip; with none
 *    linked it is estimated as distance ÷ the truck's average km/L × its
 *    average net cost per litre (fleet averages when the truck has no history).
 *  - Maintenance allocation is distance × the fleet's trailing maintenance
 *    cost per km.
 *  - A cancelled trip has no revenue and no cost.
 *
 * Pass a `MarginContext` when pricing many trips; passing the store data
 * builds one on the fly.
 */
export function tripMargin(trip: Trip, source: MarginContext | LogisticsData, today: ISODate = todayISO()): TripMargin {
  const context = isMarginContext(source) ? source : createMarginContext(source, today);
  const underContract = !!trip.contractId;
  if (trip.status === 'cancelled') {
    return {
      tripId: trip.id,
      revenue: 0,
      fuel: 0,
      fuelSource: 'estimate',
      driverAllowance: 0,
      gateFees: 0,
      maintenanceAllocation: 0,
      otherCosts: 0,
      totalCost: 0,
      margin: 0,
      marginPct: null,
      underContract,
    };
  }
  const linkedFuel = context.fuelByTrip.get(trip.id);
  let fuel: Baisa;
  let fuelSource: TripMargin['fuelSource'];
  if (linkedFuel !== undefined) {
    fuel = linkedFuel;
    fuelSource = 'actual';
  } else {
    const truck = trip.truckId ? context.truckFuel.get(trip.truckId) : undefined;
    const kmPerLitre = truck?.kmPerLitre ?? context.fleetKmPerLitre;
    const costPerLitre = truck?.costPerLitre ?? context.fleetCostPerLitre;
    fuel = kmPerLitre > 0 ? roundBaisa((trip.distanceKm / kmPerLitre) * costPerLitre) : 0;
    fuelSource = 'estimate';
  }
  const maintenanceAllocation = roundBaisa(trip.distanceKm * context.maintenancePerKm);
  const revenue = trip.freightCharge;
  const { driverAllowance, gateFees, otherCosts } = trip.costs;
  const totalCost = fuel + driverAllowance + gateFees + maintenanceAllocation + otherCosts;
  const margin = revenue - totalCost;
  return {
    tripId: trip.id,
    revenue,
    fuel,
    fuelSource,
    driverAllowance,
    gateFees,
    maintenanceAllocation,
    otherCosts,
    totalCost,
    margin,
    marginPct: revenue ? (margin / revenue) * 100 : null,
    underContract,
  };
}

/** Margins for many trips with one shared context, keyed by trip id. */
export function tripMargins(data: LogisticsData, trips: readonly Trip[] = data.trips, today: ISODate = todayISO()): Map<string, TripMargin> {
  const context = createMarginContext(data, today);
  return new Map(trips.map((trip) => [trip.id, tripMargin(trip, context)]));
}

/** Inputs of the what-if margin calculator (see `estimateTripMargin`). */
export interface MarginEstimateInput {
  originId: string;
  destinationId: string;
  /** Defaults to the shortest route in the corridor table. */
  distanceKm?: number | null;
  /** Truck whose average km/L and fuel price are used; fleet averages when omitted or when the truck has no fuel history. */
  truckId?: string | null;
  /** Driver whose allowance rule applies when `driverAllowance` is not given. */
  driverId?: string | null;
  /** Proposed freight charge, net of VAT. */
  freightCharge?: Baisa | null;
  /** Defaults to the driver's rule for the distance (0 without a driver). */
  driverAllowance?: Baisa | null;
  /** Defaults to the typical gate / port / border fees of the origin and destination. */
  gateFees?: Baisa | null;
  otherCosts?: Baisa | null;
}

/** Result of the what-if margin calculator (see `estimateTripMargin`). */
export interface MarginEstimate {
  distanceKm: number;
  revenue: Baisa;
  /** Estimated fuel cost, net of VAT: distance ÷ km/L × net price per litre. */
  fuel: Baisa;
  /** Litres the estimate assumes (one decimal). */
  fuelLitres: number;
  /** Consumption used for the estimate. */
  kmPerLitre: number;
  /** Net fuel price used for the estimate, in baisa per litre (not rounded). */
  costPerLitre: number;
  /** Whether the consumption comes from the chosen truck's own fills or from the fleet average. */
  fuelBasis: 'truck' | 'fleet';
  driverAllowance: Baisa;
  gateFees: Baisa;
  /** Distance × the fleet maintenance cost per km. */
  maintenanceAllocation: Baisa;
  /** Fleet maintenance cost per km used, in baisa (not rounded). */
  maintenancePerKm: number;
  otherCosts: Baisa;
  totalCost: Baisa;
  margin: Baisa;
  /** Margin as a percentage of the freight charge; `null` without a charge. */
  marginPct: number | null;
  /** The freight charge at which the trip only covers its costs (= `totalCost`). */
  breakEvenFreight: Baisa;
}

const wholeBaisa = (value: number | null | undefined): Baisa | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;

/**
 * What-if margin for a shipment that does not exist yet — the margin
 * calculator and the "expected margin" of the booking form. Uses exactly the
 * rules of `tripMargin`: fuel = distance ÷ the truck's average km/L × its
 * average net cost per litre (fleet averages without a truck or without fuel
 * history), maintenance allocation = distance × the fleet maintenance cost
 * per km, plus the driver allowance, gate / port fees and other costs.
 *
 * Returns `null` when no distance is given and the route is not in the
 * corridor table. Pass a `MarginContext` when calling it on every keystroke.
 */
export function estimateTripMargin(
  data: LogisticsData,
  input: MarginEstimateInput,
  context: MarginContext = createMarginContext(data),
): MarginEstimate | null {
  const given = typeof input.distanceKm === 'number' && Number.isFinite(input.distanceKm) && input.distanceKm > 0 ? input.distanceKm : null;
  const distanceKm = given ?? routeDistance(input.originId, input.destinationId);
  if (!distanceKm || !(distanceKm > 0)) return null;

  const truck = input.truckId ? context.truckFuel.get(input.truckId) : undefined;
  const fuelBasis: MarginEstimate['fuelBasis'] = truck?.kmPerLitre ? 'truck' : 'fleet';
  const kmPerLitre = truck?.kmPerLitre ?? context.fleetKmPerLitre;
  const costPerLitre = truck?.costPerLitre ?? context.fleetCostPerLitre;
  const litres = kmPerLitre > 0 ? distanceKm / kmPerLitre : 0;
  const fuel = roundBaisa(litres * costPerLitre);

  const driver = input.driverId ? data.drivers.find((d) => d.id === input.driverId) : undefined;
  const driverAllowance = wholeBaisa(input.driverAllowance) ?? (driver ? defaultDriverAllowance(driver, distanceKm) : 0);
  const gateFees = wholeBaisa(input.gateFees) ?? defaultGateFees(input.originId, input.destinationId);
  const otherCosts = wholeBaisa(input.otherCosts) ?? 0;
  const maintenanceAllocation = roundBaisa(distanceKm * context.maintenancePerKm);
  const revenue = wholeBaisa(input.freightCharge) ?? 0;
  const totalCost = fuel + driverAllowance + gateFees + maintenanceAllocation + otherCosts;
  const margin = revenue - totalCost;
  return {
    distanceKm,
    revenue,
    fuel,
    fuelLitres: Math.round(litres * 10) / 10,
    kmPerLitre,
    costPerLitre,
    fuelBasis,
    driverAllowance,
    gateFees,
    maintenanceAllocation,
    maintenancePerKm: context.maintenancePerKm,
    otherCosts,
    totalCost,
    margin,
    marginPct: revenue ? (margin / revenue) * 100 : null,
    breakEvenFreight: totalCost,
  };
}

/* ------------------------------- profitability ----------------------------- */

export type ProfitabilityDimension = 'client' | 'vehicle' | 'corridor' | 'driver';

/** Revenue, costs and margin of a group of trips. */
export interface ProfitabilityFigures {
  trips: number;
  distanceKm: number;
  /** Waybill freight revenue (net). */
  revenue: Baisa;
  /** Monthly contract revenue invoiced in the period (client and vehicle views only). */
  contractRevenue: Baisa;
  fuel: Baisa;
  driverAllowance: Baisa;
  gateFees: Baisa;
  maintenanceAllocation: Baisa;
  otherCosts: Baisa;
  totalCost: Baisa;
  /** revenue + contractRevenue − totalCost */
  margin: Baisa;
  marginPct: number | null;
}

/** One client, truck, corridor or driver in the profitability report. */
export interface ProfitabilityRow extends ProfitabilityFigures {
  /** Client id, truck id, driver id or corridor key. */
  key: string;
  /** Client code, fleet number or staff number (empty for corridors). */
  code: string;
  name_ar: string;
  name_en: string;
}

/** The trip profitability report (see `profitabilityBy`). */
export interface Profitability {
  dimension: ProfitabilityDimension;
  period: Period;
  /** Best margin first. */
  rows: ProfitabilityRow[];
  totals: ProfitabilityFigures;
  /** Contract revenue of the period that this view cannot attribute to a row (corridor and driver views; contracts without trucks). */
  unattributedContractRevenue: Baisa;
  /** First day of continuous trip records (`tripRecordsStart`); `null` when no trip was ever delivered. */
  recordsStart: ISODate | null;
  /** The days contract revenue was counted for: the period from the records start up to today; `null` when none. */
  contractWindow: Period | null;
}

const emptyFigures = (): ProfitabilityFigures => ({
  trips: 0,
  distanceKm: 0,
  revenue: 0,
  contractRevenue: 0,
  fuel: 0,
  driverAllowance: 0,
  gateFees: 0,
  maintenanceAllocation: 0,
  otherCosts: 0,
  totalCost: 0,
  margin: 0,
  marginPct: null,
});

function closeFigures<T extends ProfitabilityFigures>(figures: T): T {
  figures.distanceKm = roundQuantity(figures.distanceKm);
  figures.margin = figures.revenue + figures.contractRevenue - figures.totalCost;
  const income = figures.revenue + figures.contractRevenue;
  figures.marginPct = income ? (figures.margin / income) * 100 : null;
  return figures;
}

/**
 * Contract revenue earned in `window`, per contract: each contract month is
 * worth the net of its (non-void) invoice, or the monthly rate while the month
 * is not invoiced yet, spread evenly over the contract's days in that month.
 * Revenue is matched to the days the trucks worked, not to the invoice date,
 * so a period never gains a whole month for a few days of trips or loses one
 * because the invoice was raised on the 1st.
 */
export function earnedContractRevenue(data: Pick<LogisticsData, 'contracts' | 'invoices'>, window: Period): Map<string, Baisa> {
  const invoicedNet = new Map<string, Baisa>();
  for (const invoice of data.invoices) {
    if (invoice.source !== 'contract' || invoice.status === 'void' || !invoice.contractId || !invoice.contractMonth) continue;
    const key = `${invoice.contractId}|${invoice.contractMonth}`;
    invoicedNet.set(key, (invoicedNet.get(key) ?? 0) + invoice.totals.taxable + invoice.totals.exempt);
  }
  const earned = new Map<string, Baisa>();
  for (const contract of data.contracts) {
    const from = contract.startDate > window.from ? contract.startDate : window.from;
    const to = contract.endDate < window.to ? contract.endDate : window.to;
    if (from > to) continue;
    let amount = 0;
    for (let month = monthKey(from), guard = 0; month <= monthKey(to) && guard < 1200; guard += 1) {
      const monthStart = `${month}-01`;
      const monthEnd = endOfMonth(monthStart);
      const termFrom = contract.startDate > monthStart ? contract.startDate : monthStart;
      const termTo = contract.endDate < monthEnd ? contract.endDate : monthEnd;
      const inFrom = from > termFrom ? from : termFrom;
      const inTo = to < termTo ? to : termTo;
      if (termFrom <= termTo && inFrom <= inTo) {
        const worth = invoicedNet.get(`${contract.id}|${month}`) ?? contract.monthlyRate;
        amount += Math.round((worth * (daysBetween(inFrom, inTo) + 1)) / (daysBetween(termFrom, termTo) + 1));
      }
      month = monthKey(addDays(monthEnd, 1));
    }
    if (amount) earned.set(contract.id, amount);
  }
  return earned;
}

/**
 * Trip profitability grouped by client, truck, corridor or driver for the
 * trips DELIVERED in `period` (Oman delivery date), using `tripMargin`.
 *
 * Trips under a monthly contract carry no freight of their own, so the
 * contract revenue EARNED in the period (`earnedContractRevenue`) is added as
 * `contractRevenue`: to the client in the client view and, split evenly, to
 * the contract's dedicated trucks in the vehicle view. Corridor and driver
 * views report it as `unattributedContractRevenue`. It is counted only from
 * the first day of continuous trip records (`tripRecordsStart`) up to today,
 * the days whose trip costs the report holds.
 */
export function profitabilityBy(
  data: LogisticsData,
  dimension: ProfitabilityDimension,
  period: Period,
  today: ISODate = todayISO(),
): Profitability {
  const context = createMarginContext(data, today);
  const clients = indexById(data.clients);
  const vehicles = indexById(data.vehicles);
  const drivers = indexById(data.drivers);
  const rows = new Map<string, ProfitabilityRow>();

  const rowFor = (key: string): ProfitabilityRow => {
    let row = rows.get(key);
    if (row) return row;
    let code = '';
    let name_ar = key;
    let name_en = key;
    if (dimension === 'client') {
      const client: Client | undefined = clients.get(key);
      code = client?.code ?? '';
      name_ar = client?.name_ar ?? key;
      name_en = client?.name_en ?? key;
    } else if (dimension === 'vehicle') {
      const vehicle = vehicles.get(key);
      code = vehicle?.code ?? '';
      name_ar = vehicle ? `${vehicle.plate_ar} ${vehicle.name_ar}` : 'بدون شاحنة';
      name_en = vehicle ? `${vehicle.plate_en} ${vehicle.name_en}` : 'No truck';
    } else if (dimension === 'driver') {
      const driver = drivers.get(key);
      code = driver?.code ?? '';
      name_ar = driver?.name_ar ?? 'بدون سائق';
      name_en = driver?.name_en ?? 'No driver';
    } else {
      const [aId = '', bId = ''] = key.split('~');
      ({ name_ar, name_en } = corridorName(aId, bId));
    }
    row = { key, code, name_ar, name_en, ...emptyFigures() };
    rows.set(key, row);
    return row;
  };

  for (const trip of data.trips) {
    if (trip.status !== 'delivered' || !trip.deliveredAt || !inPeriod(toOmanDate(trip.deliveredAt), period)) continue;
    const key =
      dimension === 'client'
        ? trip.clientId
        : dimension === 'vehicle'
          ? (trip.truckId ?? '')
          : dimension === 'driver'
            ? (trip.driverId ?? '')
            : corridorOf(trip.originId, trip.destinationId).key;
    const row = rowFor(key);
    const margin = tripMargin(trip, context);
    row.trips += 1;
    row.distanceKm += trip.distanceKm;
    row.revenue += margin.revenue;
    row.fuel += margin.fuel;
    row.driverAllowance += margin.driverAllowance;
    row.gateFees += margin.gateFees;
    row.maintenanceAllocation += margin.maintenanceAllocation;
    row.otherCosts += margin.otherCosts;
    row.totalCost += margin.totalCost;
  }

  let unattributedContractRevenue = 0;
  const contracts = indexById(data.contracts);
  const recordsStart = tripRecordsStart(data, today);
  const contractWindow = recordedPart(period, recordsStart, today);
  const earned = contractWindow ? earnedContractRevenue(data, contractWindow) : new Map<string, Baisa>();
  for (const [contractId, net] of earned) {
    const contract = contracts.get(contractId);
    if (!contract) continue;
    if (dimension === 'client') {
      rowFor(contract.clientId).contractRevenue += net;
    } else if (dimension === 'vehicle') {
      const trucks = contract.vehicleIds.filter((id) => vehicles.get(id)?.kind === 'truck');
      if (!trucks.length) unattributedContractRevenue += net;
      else allocate(net, trucks.map(() => 1)).forEach((share, index) => (rowFor(trucks[index]).contractRevenue += share));
    } else {
      unattributedContractRevenue += net;
    }
  }

  const totals = emptyFigures();
  for (const row of rows.values()) {
    closeFigures(row);
    totals.trips += row.trips;
    totals.distanceKm += row.distanceKm;
    totals.revenue += row.revenue;
    totals.contractRevenue += row.contractRevenue;
    totals.fuel += row.fuel;
    totals.driverAllowance += row.driverAllowance;
    totals.gateFees += row.gateFees;
    totals.maintenanceAllocation += row.maintenanceAllocation;
    totals.otherCosts += row.otherCosts;
    totals.totalCost += row.totalCost;
  }
  closeFigures(totals);
  return {
    dimension,
    period,
    rows: Array.from(rows.values()).sort((a, b) => b.margin - a.margin || a.key.localeCompare(b.key)),
    totals,
    unattributedContractRevenue,
    recordsStart,
    contractWindow: earned.size ? contractWindow : null,
  };
}

/* ------------------------------ ledger reporting --------------------------- */

export interface FuelVsRevenueMonth {
  /** `YYYY-MM` */
  month: string;
  /** Waybill freight revenue (net). */
  freight: Baisa;
  /** Monthly contract revenue (net). */
  contract: Baisa;
  /** freight + contract */
  revenue: Baisa;
  /** Fuel spend (net). */
  fuel: Baisa;
  /** Fuel as a percentage of revenue; `null` for a month with no revenue. */
  fuelPct: number | null;
}

/**
 * Fuel spend against freight revenue for each month of a fiscal year, read
 * from the group ledger (so it always agrees with the group P&L).
 */
export function fuelVsRevenueByMonth(entries: readonly LedgerEntry[], fy: number): FuelVsRevenueMonth[] {
  const { from, to } = fiscalYearPeriod(fy);
  const months = new Map<string, FuelVsRevenueMonth>(
    fiscalMonths(fy).map((month) => [month, { month, freight: 0, contract: 0, revenue: 0, fuel: 0, fuelPct: null }]),
  );
  for (const entry of filterLedger(entries, { sector: 'logistics', from, to })) {
    const row = months.get(monthKey(entry.date));
    if (!row) continue;
    if (entry.category === LEDGER.FREIGHT) row.freight += entry.amount;
    else if (entry.category === LEDGER.CONTRACT) row.contract += entry.amount;
    else if (entry.category === LEDGER.FUEL) row.fuel += entry.amount;
  }
  return Array.from(months.values()).map((row) => {
    const revenue = row.freight + row.contract;
    return { ...row, revenue, fuelPct: revenue ? (row.fuel / revenue) * 100 : null };
  });
}
