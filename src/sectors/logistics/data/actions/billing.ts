/**
 * Client, contract, freight invoice and payment actions. Each returns
 * `Result<T, ErrorCode>`; a success updates the store, posts revenue and
 * output VAT to the ledger when a tax invoice is issued and writes exactly
 * one audit entry.
 */
import { monthKey, nowISO, todayISO, toOmanDate } from '@/core/date';
import { postLedgerMany } from '@/core/ledger';
import { uid } from '@/core/lib/ids';
import { nextDocNumber } from '@/core/numbering';
import { getVatConfig } from '@/core/settings';
import { err, ok, type Baisa, type ISODate, type Result } from '@/core/types';
import type {
  ClientError,
  ContractError,
  ContractInvoiceError,
  PaymentError,
  ReversePaymentError,
  TripInvoiceError,
  VoidInvoiceError,
} from '../errors';
import { invoicePostings } from '../ledger';
import { contractInvoiceLine, dueDateFor, invoiceBalance, invoicePaid, invoiceTotals, waybillInvoiceLine } from '../selectors/finance';
import { useLogistics } from '../state';
import {
  DEFAULT_PAYMENT_TERMS_DAYS,
  PAYMENT_METHODS,
  type Client,
  type Contract,
  type Invoice,
  type InvoiceLine,
  type InvoiceStatus,
  type Payment,
  type PaymentMethod,
  type TextInput,
  type Trip,
} from '../types';
import { actorId, bilingual, can, isISODate, isMoney, isMonthKey, pair, record, reverseOrCredit } from './shared';

/* ---------------------------------- inputs --------------------------------- */

export interface ClientInput {
  name_ar?: string;
  name_en?: string;
  cr?: string;
  vatin?: string;
  contactName_ar?: string;
  contactName_en?: string;
  phone?: string;
  email?: string;
  address_ar?: string;
  address_en?: string;
  /** Defaults to 30 days. */
  paymentTermsDays?: number;
  /** `0` = no credit limit. */
  creditLimit?: Baisa;
}

/** Fields of a client that `updateClient` can change, plus the `active` switch. */
export type ClientPatch = ClientInput & { active?: boolean };

/** Input of `addContract`. */
export interface ContractInput {
  clientId: string;
  title_ar?: string;
  title_en?: string;
  /** Monthly rate, net of VAT. */
  monthlyRate: Baisa;
  startDate: ISODate;
  endDate: ISODate;
  /** Dedicated trucks and trailers. */
  vehicleIds?: string[];
}

/** Fields of a contract that `updateContract` can change. */
export type ContractPatch = Partial<Omit<ContractInput, 'clientId'>>;

/** Input of `recordPayment`. */
export interface PaymentInput {
  amount: Baisa;
  method: PaymentMethod;
  /** Defaults to today. */
  date?: ISODate;
  /** Bank reference, cheque number … */
  reference?: string;
}

/* --------------------------------- helpers --------------------------------- */

const replaceById = <T extends { id: string }>(items: readonly T[], next: T): T[] => items.map((item) => (item.id === next.id ? next : item));

function statusFor(invoice: Pick<Invoice, 'payments' | 'totals'>): InvoiceStatus {
  const paid = invoicePaid(invoice);
  return paid >= invoice.totals.total ? 'paid' : paid > 0 ? 'partially_paid' : 'unpaid';
}

function newInvoice(client: Client, date: ISODate, source: Invoice['source'], lines: InvoiceLine[], contract: Contract | null, month: string | null): Invoice {
  const vat = getVatConfig();
  return {
    id: uid('inv'),
    number: nextDocNumber('FINV'),
    clientId: client.id,
    client: {
      code: client.code,
      name_ar: client.name_ar,
      name_en: client.name_en,
      cr: client.cr,
      vatin: client.vatin,
      address_ar: client.address_ar,
      address_en: client.address_en,
    },
    date,
    dueDate: dueDateFor(date, client.paymentTermsDays),
    paymentTermsDays: client.paymentTermsDays,
    source,
    contractId: contract?.id ?? null,
    contractMonth: month,
    lines,
    totals: invoiceTotals(lines, vat),
    status: 'unpaid',
    payments: [],
    voidedAt: null,
    voidedBy: null,
    voidReason_ar: '',
    voidReason_en: '',
    createdAt: nowISO(),
    createdBy: actorId(),
  };
}

/* ---------------------------------- clients -------------------------------- */

/**
 * Add a client. Dispatchers may add one so they can book a shipment, but
 * credit terms are a finance decision: when the user is not a manager or
 * accountant the record starts on the default terms with no credit limit.
 */
export function addClient(input: ClientInput): Result<Client, ClientError> {
  if (!can('clients')) return err('forbidden');
  input = input ?? {};
  const data = useLogistics.getState();
  const name = pair(input.name_ar, input.name_en);
  if (!name.ar) return err('name_required');
  const cr = (input.cr ?? '').trim();
  if (cr && data.clients.some((c) => c.cr === cr)) return err('duplicate_cr');
  const finance = can('billing');
  const paymentTermsDays = finance ? (input.paymentTermsDays ?? DEFAULT_PAYMENT_TERMS_DAYS) : DEFAULT_PAYMENT_TERMS_DAYS;
  const creditLimit = finance ? (input.creditLimit ?? 0) : 0;
  if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365) return err('invalid_terms');
  if (!isMoney(creditLimit)) return err('invalid_amount');
  const contact = pair(input.contactName_ar, input.contactName_en);
  const address = pair(input.address_ar, input.address_en);
  let highest = 0;
  for (const c of data.clients) {
    const n = Number(c.code.replace(/^CL-/, ''));
    if (Number.isInteger(n) && n > highest) highest = n;
  }
  const client: Client = {
    id: uid('cl'),
    code: `CL-${String(highest + 1).padStart(3, '0')}`,
    name_ar: name.ar,
    name_en: name.en,
    cr,
    vatin: (input.vatin ?? '').trim(),
    contactName_ar: contact.ar,
    contactName_en: contact.en,
    phone: (input.phone ?? '').trim(),
    email: (input.email ?? '').trim(),
    address_ar: address.ar,
    address_en: address.en,
    paymentTermsDays,
    creditLimit,
    active: true,
    createdAt: nowISO(),
  };
  useLogistics.setState((state) => ({ clients: [...state.clients, client] }));
  record({
    action: 'create',
    entity: 'client',
    entityId: client.code,
    summary: { en: `Added client ${client.name_en}`, ar: `إضافة العميل ${client.name_ar}` },
  });
  return ok(client);
}

/**
 * Edit a client. Changing the payment terms or the credit limit needs a
 * manager or accountant (`forbidden` otherwise). `active: false` stops new
 * bookings for the client without touching its history.
 */
export function updateClient(clientId: string, patch: ClientPatch): Result<Client, ClientError> {
  if (!can('clients')) return err('forbidden');
  const data = useLogistics.getState();
  const current = data.clients.find((c) => c.id === clientId);
  if (!current) return err('client_not_found');
  patch = patch ?? {};
  const paymentTermsDays = patch.paymentTermsDays ?? current.paymentTermsDays;
  const creditLimit = patch.creditLimit ?? current.creditLimit;
  if ((paymentTermsDays !== current.paymentTermsDays || creditLimit !== current.creditLimit) && !can('billing')) return err('forbidden');
  if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 365) return err('invalid_terms');
  if (!isMoney(creditLimit)) return err('invalid_amount');
  const name = pair(patch.name_ar ?? current.name_ar, patch.name_en ?? current.name_en);
  if (!name.ar) return err('name_required');
  const cr = patch.cr !== undefined ? patch.cr.trim() : current.cr;
  if (cr && data.clients.some((c) => c.id !== clientId && c.cr === cr)) return err('duplicate_cr');
  const contact = pair(patch.contactName_ar ?? current.contactName_ar, patch.contactName_en ?? current.contactName_en);
  const address = pair(patch.address_ar ?? current.address_ar, patch.address_en ?? current.address_en);
  const updated: Client = {
    ...current,
    name_ar: name.ar,
    name_en: name.en,
    cr,
    vatin: patch.vatin !== undefined ? patch.vatin.trim() : current.vatin,
    contactName_ar: contact.ar,
    contactName_en: contact.en,
    phone: patch.phone !== undefined ? patch.phone.trim() : current.phone,
    email: patch.email !== undefined ? patch.email.trim() : current.email,
    address_ar: address.ar,
    address_en: address.en,
    paymentTermsDays,
    creditLimit,
    active: patch.active ?? current.active,
  };
  useLogistics.setState((state) => ({ clients: replaceById(state.clients, updated) }));
  record({
    action: 'update',
    entity: 'client',
    entityId: updated.code,
    summary: { en: `Updated client ${updated.name_en}`, ar: `تعديل بيانات العميل ${updated.name_ar}` },
    meta: { paymentTermsDays, creditLimit, active: updated.active },
  });
  return ok(updated);
}

/* --------------------------------- contracts ------------------------------- */

/** Add a monthly haulage contract for a client. */
export function addContract(input: ContractInput): Result<Contract, ContractError> {
  if (!can('billing')) return err('forbidden');
  input = input ?? ({} as ContractInput);
  const data = useLogistics.getState();
  const client = data.clients.find((c) => c.id === input.clientId);
  if (!client) return err('client_not_found');
  const title = pair(input.title_ar, input.title_en);
  if (!title.ar) return err('title_required');
  if (!isMoney(input.monthlyRate) || input.monthlyRate <= 0) return err('invalid_amount');
  if (!isISODate(input.startDate) || !isISODate(input.endDate) || input.startDate > input.endDate) return err('invalid_dates');
  const vehicleIds = Array.from(new Set(input.vehicleIds ?? []));
  if (vehicleIds.some((id) => !data.vehicles.some((v) => v.id === id))) return err('vehicle_not_found');
  const contract: Contract = {
    id: uid('ctr'),
    number: nextDocNumber('CTR'),
    clientId: client.id,
    title_ar: title.ar,
    title_en: title.en,
    monthlyRate: input.monthlyRate,
    startDate: input.startDate,
    endDate: input.endDate,
    vehicleIds,
    invoicedMonths: [],
    createdAt: nowISO(),
    createdBy: actorId(),
  };
  useLogistics.setState((state) => ({ contracts: [...state.contracts, contract] }));
  record({
    action: 'create',
    entity: 'contract',
    entityId: contract.number,
    summary: { en: `Added contract ${contract.number} for ${client.name_en}`, ar: `إضافة العقد ${contract.number} للعميل ${client.name_ar}` },
    meta: { monthlyRate: contract.monthlyRate, startDate: contract.startDate, endDate: contract.endDate },
  });
  return ok(contract);
}

/**
 * Edit a contract's title, rate, period or dedicated vehicles. The period
 * cannot be cut so that an already invoiced month falls outside it
 * (`contract_period_invoiced`); a new rate applies to months invoiced from now on.
 */
export function updateContract(contractId: string, patch: ContractPatch): Result<Contract, ContractError> {
  if (!can('billing')) return err('forbidden');
  const data = useLogistics.getState();
  const current = data.contracts.find((c) => c.id === contractId);
  if (!current) return err('contract_not_found');
  patch = patch ?? {};
  const title = pair(patch.title_ar ?? current.title_ar, patch.title_en ?? current.title_en);
  if (!title.ar) return err('title_required');
  const monthlyRate = patch.monthlyRate ?? current.monthlyRate;
  if (!isMoney(monthlyRate) || monthlyRate <= 0) return err('invalid_amount');
  const startDate = patch.startDate ?? current.startDate;
  const endDate = patch.endDate ?? current.endDate;
  if (!isISODate(startDate) || !isISODate(endDate) || startDate > endDate) return err('invalid_dates');
  if (current.invoicedMonths.some((month) => month < monthKey(startDate) || month > monthKey(endDate))) return err('contract_period_invoiced');
  const vehicleIds = patch.vehicleIds ? Array.from(new Set(patch.vehicleIds)) : current.vehicleIds;
  if (vehicleIds.some((id) => !data.vehicles.some((v) => v.id === id))) return err('vehicle_not_found');
  const updated: Contract = { ...current, title_ar: title.ar, title_en: title.en, monthlyRate, startDate, endDate, vehicleIds };
  useLogistics.setState((state) => ({ contracts: replaceById(state.contracts, updated) }));
  record({
    action: 'update',
    entity: 'contract',
    entityId: updated.number,
    summary: { en: `Updated contract ${updated.number}`, ar: `تعديل العقد ${updated.number}` },
    meta: { monthlyRate, startDate, endDate },
  });
  return ok(updated);
}

/* ---------------------------------- invoices ------------------------------- */

/**
 * Issue one freight tax invoice for delivered waybills of a client: one line
 * per waybill, VAT from the current configuration, due date from the client's
 * terms. Posts FREIGHT revenue (net) and output VAT to the ledger under the
 * invoice number and marks the trips invoiced.
 *
 * Refused when a trip is unknown, repeated, of another client, not yet
 * delivered, already invoiced or under a monthly contract, when the selection
 * is empty or carries no charge, or when the date is in the future or before
 * the latest delivery.
 */
export function createInvoiceFromTrips(clientId: string, tripIds: readonly string[], opts: { date?: ISODate } = {}): Result<Invoice, TripInvoiceError> {
  if (!can('billing')) return err('forbidden');
  const data = useLogistics.getState();
  const client = data.clients.find((c) => c.id === clientId);
  if (!client) return err('client_not_found');
  if (!Array.isArray(tripIds) || !tripIds.length) return err('no_trips');
  opts = opts ?? {};
  const selected: Trip[] = [];
  const seen = new Set<string>();
  for (const tripId of tripIds) {
    if (seen.has(tripId)) return err('duplicate_trip');
    seen.add(tripId);
    const trip = data.trips.find((t) => t.id === tripId);
    if (!trip) return err('trip_not_found');
    if (trip.clientId !== clientId) return err('trip_wrong_client');
    if (trip.status !== 'delivered' || !trip.deliveredAt) return err('trip_not_delivered');
    if (trip.invoiceId) return err('trip_already_invoiced');
    if (trip.contractId) return err('trip_under_contract');
    if (trip.freightCharge <= 0) return err('nothing_to_invoice');
    selected.push(trip);
  }
  const date = opts.date ?? todayISO();
  if (!isISODate(date) || date > todayISO()) return err('invalid_date');
  if (selected.some((trip) => toOmanDate(trip.deliveredAt as string) > date)) return err('invalid_date');

  selected.sort((a, b) => (a.deliveredAt as string).localeCompare(b.deliveredAt as string) || a.waybillNo.localeCompare(b.waybillNo));
  const invoice = newInvoice(client, date, 'waybills', selected.map((trip) => waybillInvoiceLine(trip, uid('line'))), null, null);
  useLogistics.setState((state) => ({
    invoices: [...state.invoices, invoice],
    trips: state.trips.map((trip) => (seen.has(trip.id) ? { ...trip, invoiceId: invoice.id } : trip)),
  }));
  postLedgerMany(invoicePostings(invoice));
  record({
    action: 'post',
    entity: 'invoice',
    entityId: invoice.number,
    summary: {
      en: `Issued freight invoice ${invoice.number} to ${client.name_en} for ${selected.length} waybill(s)`,
      ar: `إصدار فاتورة الشحن ${invoice.number} إلى ${client.name_ar} عن ${selected.length} بوليصة`,
    },
    meta: { net: invoice.totals.taxable + invoice.totals.exempt, vat: invoice.totals.vat, total: invoice.totals.total, waybills: selected.length },
  });
  return ok(invoice);
}

/**
 * Issue the tax invoice for one month (`YYYY-MM`) of a haulage contract at
 * its monthly rate. Refused for a month outside the contract period, a month
 * that already has an invoice, or a month that has not started yet. Posts
 * CONTRACT revenue (net) and output VAT under the invoice number.
 */
export function createContractInvoice(contractId: string, month: string, opts: { date?: ISODate } = {}): Result<Invoice, ContractInvoiceError> {
  if (!can('billing')) return err('forbidden');
  const data = useLogistics.getState();
  const contract = data.contracts.find((c) => c.id === contractId);
  if (!contract) return err('contract_not_found');
  if (!isMonthKey(month)) return err('invalid_month');
  if (month < monthKey(contract.startDate) || month > monthKey(contract.endDate)) return err('month_outside_contract');
  if (contract.invoicedMonths.includes(month)) return err('month_already_invoiced');
  const today = todayISO();
  if (month > monthKey(today)) return err('month_in_future');
  const date = opts?.date ?? today;
  if (!isISODate(date) || date > today) return err('invalid_date');
  const client = data.clients.find((c) => c.id === contract.clientId);
  if (!client) return err('contract_not_found');

  const invoice = newInvoice(client, date, 'contract', [contractInvoiceLine(contract, month, uid('line'))], contract, month);
  useLogistics.setState((state) => ({
    invoices: [...state.invoices, invoice],
    contracts: state.contracts.map((c) => (c.id === contract.id ? { ...c, invoicedMonths: [...c.invoicedMonths, month].sort() } : c)),
  }));
  postLedgerMany(invoicePostings(invoice));
  record({
    action: 'post',
    entity: 'invoice',
    entityId: invoice.number,
    summary: {
      en: `Issued contract invoice ${invoice.number} to ${client.name_en} for ${month}`,
      ar: `إصدار فاتورة العقد ${invoice.number} إلى ${client.name_ar} عن شهر ${month}`,
    },
    meta: { contract: contract.number, month, net: invoice.totals.taxable + invoice.totals.exempt, vat: invoice.totals.vat, total: invoice.totals.total },
  });
  return ok(invoice);
}

/**
 * Record a payment against an invoice and issue its receipt number. Refused
 * for a void invoice, a non-positive amount, an amount above the outstanding
 * balance (`overpayment`), or a date in the future or before the invoice date.
 * The status moves to `partially_paid` or `paid`.
 */
export function recordPayment(invoiceId: string, input: PaymentInput): Result<Invoice, PaymentError> {
  if (!can('billing')) return err('forbidden');
  const invoice = useLogistics.getState().invoices.find((i) => i.id === invoiceId);
  if (!invoice) return err('invoice_not_found');
  if (invoice.status === 'void') return err('invoice_void');
  input = input ?? ({} as PaymentInput);
  if (!isMoney(input.amount) || input.amount <= 0) return err('invalid_amount');
  if (!PAYMENT_METHODS.includes(input.method)) return err('invalid_method');
  if (input.amount > invoiceBalance(invoice)) return err('overpayment');
  const date = input.date ?? todayISO();
  if (!isISODate(date) || date > todayISO() || date < invoice.date) return err('invalid_date');

  const payment: Payment = {
    id: uid('pay'),
    receiptNo: nextDocNumber('RCPT'),
    date,
    amount: input.amount,
    method: input.method,
    reference: (input.reference ?? '').trim(),
    recordedAt: nowISO(),
    recordedBy: actorId(),
    reversedAt: null,
    reversedBy: null,
    reversalReason_ar: '',
    reversalReason_en: '',
  };
  const payments = [...invoice.payments, payment];
  const updated: Invoice = { ...invoice, payments, status: statusFor({ payments, totals: invoice.totals }) };
  useLogistics.setState((state) => ({ invoices: replaceById(state.invoices, updated) }));
  record({
    action: 'payment',
    entity: 'invoice',
    entityId: updated.number,
    summary: {
      en: `Recorded payment ${payment.receiptNo} on invoice ${updated.number}`,
      ar: `تسجيل الدفعة ${payment.receiptNo} على الفاتورة ${updated.number}`,
    },
    meta: { amount: payment.amount, method: payment.method, balance: invoiceBalance(updated) },
  });
  return ok(updated);
}

/**
 * Reverse a payment keyed in by mistake or returned by the bank. The payment
 * stays on the invoice, marked reversed, and no longer counts as paid.
 */
export function reversePayment(invoiceId: string, paymentId: string, reason: TextInput): Result<Invoice, ReversePaymentError> {
  if (!can('billing')) return err('forbidden');
  const invoice = useLogistics.getState().invoices.find((i) => i.id === invoiceId);
  if (!invoice) return err('invoice_not_found');
  if (invoice.status === 'void') return err('invoice_void');
  const payment = invoice.payments.find((p) => p.id === paymentId);
  if (!payment) return err('payment_not_found');
  if (payment.reversedAt) return err('payment_already_reversed');
  const text = bilingual(reason);
  if (!text.ar) return err('reason_required');
  const payments = invoice.payments.map((p) =>
    p.id === paymentId ? { ...p, reversedAt: nowISO(), reversedBy: actorId(), reversalReason_ar: text.ar, reversalReason_en: text.en } : p,
  );
  const updated: Invoice = { ...invoice, payments, status: statusFor({ payments, totals: invoice.totals }) };
  useLogistics.setState((state) => ({ invoices: replaceById(state.invoices, updated) }));
  record({
    action: 'payment',
    entity: 'invoice',
    entityId: updated.number,
    summary: {
      en: `Reversed payment ${payment.receiptNo} on invoice ${updated.number}`,
      ar: `عكس الدفعة ${payment.receiptNo} على الفاتورة ${updated.number}`,
    },
    meta: { amount: -payment.amount, reason: text.en, balance: invoiceBalance(updated) },
  });
  return ok(updated);
}

/**
 * Void an invoice (logistics manager or accountant only, and only while it
 * carries no payment): its revenue and output VAT are reversed out of the
 * ledger and its waybills — or its contract month — are released so they can
 * be invoiced again. The invoice stays on record with status `void`.
 */
export function voidInvoice(invoiceId: string, reason: TextInput): Result<Invoice, VoidInvoiceError> {
  if (!can('billing')) return err('forbidden');
  const invoice = useLogistics.getState().invoices.find((i) => i.id === invoiceId);
  if (!invoice) return err('invoice_not_found');
  if (invoice.status === 'void') return err('invoice_already_void');
  if (invoicePaid(invoice) > 0) return err('invoice_has_payments');
  const text = bilingual(reason);
  if (!text.ar) return err('reason_required');

  const postings = invoicePostings(invoice);
  const voided: Invoice = {
    ...invoice,
    status: 'void',
    voidedAt: nowISO(),
    voidedBy: actorId(),
    voidReason_ar: text.ar,
    voidReason_en: text.en,
  };
  useLogistics.setState((state) => ({
    invoices: replaceById(state.invoices, voided),
    trips: state.trips.map((trip) => (trip.invoiceId === invoice.id ? { ...trip, invoiceId: null } : trip)),
    contracts: state.contracts.map((contract) =>
      contract.id === invoice.contractId && invoice.contractMonth
        ? { ...contract, invoicedMonths: contract.invoicedMonths.filter((month) => month !== invoice.contractMonth) }
        : contract,
    ),
  }));
  reverseOrCredit(invoice.number, postings, {
    en: `Invoice ${invoice.number} voided: ${text.en}`,
    ar: `إلغاء الفاتورة ${invoice.number}: ${text.ar}`,
  });
  record({
    action: 'void',
    entity: 'invoice',
    entityId: voided.number,
    summary: { en: `Voided invoice ${voided.number}`, ar: `إلغاء الفاتورة ${voided.number}` },
    meta: { total: invoice.totals.total, reason: text.en },
  });
  return ok(voided);
}
