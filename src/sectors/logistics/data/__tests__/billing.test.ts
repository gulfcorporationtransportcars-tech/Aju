import { beforeEach, describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@/core/audit';
import { addDays, addMonths, daysFromToday, monthKey, startOfMonth, todayISO } from '@/core/date';
import { profitAndLoss, totalsByCategory, useLedger } from '@/core/ledger';
import { omr } from '@/core/money';
import { useSettings } from '@/core/settings';
import {
  addClient,
  addContract,
  advanceTrip,
  agingBucket,
  assignTrip,
  clientBalance,
  clientStatement,
  contractMonths,
  createContractInvoice,
  createInvoiceFromTrips,
  dispatchTrip,
  documentPostings,
  getLogistics,
  invoiceBalance,
  invoiceDaysPastDue,
  invoicePaid,
  isInvoiceOverdue,
  LEDGER,
  previewInvoiceFromTrips,
  receivablesAging,
  recordPayment,
  recordPod,
  reversePayment,
  uninvoicedDeliveredTrips,
  updateClient,
  updateContract,
  updateTripCosts,
  validateLogisticsData,
  voidInvoice,
  type Contract,
  type Invoice,
} from '..';
import { auditCount, book, deliver, ledger, ledgerByRef, makeClient, makeDriver, makeTruck, must, resetAll, signIn, signOut, tripById, world } from './helpers';

beforeEach(resetAll);

const invoiceById = (id: string): Invoice => getLogistics().invoices.find((i) => i.id === id)!;

function contractFor(clientId: string, monthsBack = 9, monthlyRate = omr(3000)): Contract {
  const start = addMonths(startOfMonth(todayISO()), -monthsBack);
  return must(
    addContract({
      clientId,
      title_en: 'Monthly haulage',
      title_ar: 'نقل شهري',
      monthlyRate,
      startDate: start,
      endDate: addDays(addMonths(start, 24), -1),
    }),
  );
}

describe('createInvoiceFromTrips', () => {
  it('bills delivered waybills with 5% VAT and posts revenue and output VAT', () => {
    const w = world();
    const a = deliver(w, {}, { freight: omr(100) });
    const b = deliver(w, {}, { freight: omr(250.5) });
    const costsOnly = ledger().length;
    const preview = previewInvoiceFromTrips(getLogistics(), w.client.id, [a.id, b.id], { vatEnabled: true, ratePct: 5 });
    const before = auditCount();
    const invoice = must(createInvoiceFromTrips(w.client.id, [b.id, a.id]));
    expect(auditCount()).toBe(before + 1);

    expect(invoice.number).toMatch(/^FINV-\d{4}-\d{5}$/);
    expect(invoice.source).toBe('waybills');
    expect(invoice.lines.map((l) => [l.waybillNo, l.amount])).toEqual([
      [a.waybillNo, 100_000],
      [b.waybillNo, 250_500],
    ]);
    expect(invoice.lines[0].description_ar).toMatch(/[؀-ۿ]/);
    // 350.500 net; 5% VAT = 17.525; total 368.025
    expect(invoice.totals).toEqual({ subtotal: 350_500, discount: 0, taxable: 350_500, exempt: 0, vat: 17_525, total: 368_025, ratePct: 5 });
    expect(preview.totals).toEqual(invoice.totals);
    expect(invoice).toMatchObject({ status: 'unpaid', date: todayISO(), dueDate: daysFromToday(30), paymentTermsDays: 30, createdBy: 'LG-1001' });
    expect(invoice.client).toMatchObject({ code: w.client.code, name_en: w.client.name_en, cr: w.client.cr, vatin: w.client.vatin });

    const postings = ledgerByRef(invoice.number);
    expect(postings).toHaveLength(1);
    expect(postings[0]).toMatchObject({
      category: LEDGER.FREIGHT,
      kind: 'revenue',
      amount: 350_500,
      vat: 17_525,
      date: todayISO(),
      refType: 'freight_invoice',
      dimension: w.client.code,
    });
    expect(ledger()).toHaveLength(costsOnly + 1);
    expect(profitAndLoss(ledger(), { sector: 'logistics' })).toMatchObject({ revenue: 350_500, outputVat: 17_525 });

    expect([tripById(a.id).invoiceId, tripById(b.id).invoiceId]).toEqual([invoice.id, invoice.id]);
    expect(uninvoicedDeliveredTrips(getLogistics())).toHaveLength(0);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('charges no VAT when VAT is disabled', () => {
    const w = world();
    const trip = deliver(w, {}, { freight: omr(250.5) });
    useSettings.setState({ vatEnabled: false });
    const invoice = must(createInvoiceFromTrips(w.client.id, [trip.id]));
    expect(invoice.totals).toMatchObject({ subtotal: 250_500, taxable: 250_500, vat: 0, total: 250_500, ratePct: 0 });
    expect(ledgerByRef(invoice.number)[0]).toMatchObject({ amount: 250_500, vat: 0 });
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('uses a changed VAT rate and rounds to the baisa', () => {
    const w = world();
    const a = deliver(w, {}, { freight: omr(100) });
    const b = deliver(w, {}, { freight: omr(250.5) });
    useSettings.setState({ vatEnabled: true, vatRatePct: 7.5 });
    const invoice = must(createInvoiceFromTrips(w.client.id, [a.id, b.id]));
    // 350,500 × 7.5% = 26,287.5 → 26,288 baisa (half away from zero)
    expect(invoice.totals).toMatchObject({ taxable: 350_500, vat: 26_288, total: 376_788, ratePct: 7.5 });
    expect(ledgerByRef(invoice.number)[0]).toMatchObject({ amount: 350_500, vat: 26_288 });
    // An invoice keeps the rate it was issued at.
    useSettings.setState({ vatRatePct: 5 });
    expect(invoiceById(invoice.id).totals.vat).toBe(26_288);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('refuses trips that cannot be invoiced', () => {
    const w = world();
    const other = makeClient();
    const delivered = deliver(w);
    const booked = book(w.client.id);
    const foreign = deliver({ ...w, client: other });
    const free = deliver(w, {}, { freight: 0 });

    expect(createInvoiceFromTrips('ghost', [delivered.id])).toEqual({ ok: false, error: 'client_not_found' });
    expect(createInvoiceFromTrips(w.client.id, [])).toEqual({ ok: false, error: 'no_trips' });
    expect(createInvoiceFromTrips(w.client.id, ['ghost'])).toEqual({ ok: false, error: 'trip_not_found' });
    expect(createInvoiceFromTrips(w.client.id, [delivered.id, delivered.id])).toEqual({ ok: false, error: 'duplicate_trip' });
    expect(createInvoiceFromTrips(w.client.id, [delivered.id, booked.id])).toEqual({ ok: false, error: 'trip_not_delivered' });
    expect(createInvoiceFromTrips(w.client.id, [delivered.id, foreign.id])).toEqual({ ok: false, error: 'trip_wrong_client' });
    expect(createInvoiceFromTrips(w.client.id, [free.id])).toEqual({ ok: false, error: 'nothing_to_invoice' });
    expect(createInvoiceFromTrips(w.client.id, [delivered.id], { date: daysFromToday(1) })).toEqual({ ok: false, error: 'invalid_date' });
    expect(createInvoiceFromTrips(w.client.id, [delivered.id], { date: daysFromToday(-1) })).toEqual({ ok: false, error: 'invalid_date' }); // before delivery
    expect(getLogistics().invoices).toHaveLength(0);
    expect(ledger().filter((e) => e.kind === 'revenue')).toHaveLength(0);

    const invoice = must(createInvoiceFromTrips(w.client.id, [delivered.id]));
    expect(createInvoiceFromTrips(w.client.id, [delivered.id])).toEqual({ ok: false, error: 'trip_already_invoiced' });
    expect(updateTripCosts(delivered.id, { freightCharge: omr(1) })).toEqual({ ok: false, error: 'trip_invoiced' });
    expect(ledgerByRef(invoice.number)).toHaveLength(1);
    expect(previewInvoiceFromTrips(getLogistics(), w.client.id, [delivered.id, foreign.id, 'ghost'], { vatEnabled: true, ratePct: 5 })).toMatchObject({
      lines: [],
      rejectedTripIds: [delivered.id, foreign.id, 'ghost'],
      totals: { total: 0 },
    });
  });

  it('keeps contract trips off waybill invoices', () => {
    const w = world();
    const contract = contractFor(w.client.id);
    const trip = deliver(w, { contractId: contract.id, freightCharge: omr(100) });
    expect(trip.freightCharge).toBe(0); // billed through the contract
    expect(createInvoiceFromTrips(w.client.id, [trip.id])).toEqual({ ok: false, error: 'trip_under_contract' });
    expect(updateTripCosts(trip.id, { freightCharge: omr(50) })).toEqual({ ok: false, error: 'trip_under_contract' });
    expect(uninvoicedDeliveredTrips(getLogistics())).toHaveLength(0);
  });
});

describe('contracts', () => {
  it('validates a new contract and its edits', () => {
    const w = world();
    const base = { clientId: w.client.id, title_en: 'Haulage', monthlyRate: omr(2000), startDate: '2026-01-01', endDate: '2026-12-31' };
    expect(addContract({ ...base, clientId: 'ghost' })).toEqual({ ok: false, error: 'client_not_found' });
    expect(addContract({ ...base, title_en: '' })).toEqual({ ok: false, error: 'title_required' });
    expect(addContract({ ...base, monthlyRate: 0 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(addContract({ ...base, monthlyRate: 1000.5 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(addContract({ ...base, endDate: '2025-12-31' })).toEqual({ ok: false, error: 'invalid_dates' });
    expect(addContract({ ...base, vehicleIds: ['ghost'] })).toEqual({ ok: false, error: 'vehicle_not_found' });
    const contract = must(addContract({ ...base, vehicleIds: [w.truck.id, w.truck.id] }));
    expect(contract.number).toMatch(/^CTR-\d{4}-\d{5}$/);
    expect(contract.vehicleIds).toEqual([w.truck.id]);
    expect(must(updateContract(contract.id, { monthlyRate: omr(2200), title_ar: 'نقل' })).monthlyRate).toBe(2_200_000);
    expect(updateContract(contract.id, { monthlyRate: -1 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(updateContract('ghost', {})).toEqual({ ok: false, error: 'contract_not_found' });
  });

  it('invoices a contract month once, inside the period, and posts CONTRACT revenue', () => {
    const w = world();
    const contract = contractFor(w.client.id, 3, omr(3400));
    const thisMonth = monthKey(todayISO());
    const lastMonth = monthKey(addMonths(startOfMonth(todayISO()), -1));

    const invoice = must(createContractInvoice(contract.id, lastMonth));
    expect(invoice).toMatchObject({ source: 'contract', contractId: contract.id, contractMonth: lastMonth, status: 'unpaid' });
    // 3,400.000 net + 5% VAT = 170.000 → 3,570.000
    expect(invoice.totals).toMatchObject({ taxable: 3_400_000, vat: 170_000, total: 3_570_000 });
    expect(invoice.lines).toHaveLength(1);
    expect(invoice.lines[0]).toMatchObject({ contractId: contract.id, contractMonth: lastMonth, amount: 3_400_000, tripId: null });
    expect(invoice.lines[0].description_en).toContain(contract.number);
    expect(ledgerByRef(invoice.number)).toHaveLength(1);
    expect(ledgerByRef(invoice.number)[0]).toMatchObject({ category: LEDGER.CONTRACT, kind: 'revenue', amount: 3_400_000, vat: 170_000 });

    // Double invoicing the same month is refused, and nothing more is posted.
    expect(createContractInvoice(contract.id, lastMonth)).toEqual({ ok: false, error: 'month_already_invoiced' });
    expect(ledger().filter((e) => e.category === LEDGER.CONTRACT)).toHaveLength(1);
    expect(getLogistics().contracts[0].invoicedMonths).toEqual([lastMonth]);

    // Outside the period, in the future, malformed.
    expect(createContractInvoice(contract.id, monthKey(addMonths(contract.startDate, -1)))).toEqual({ ok: false, error: 'month_outside_contract' });
    expect(createContractInvoice(contract.id, monthKey(addMonths(contract.endDate, 1)))).toEqual({ ok: false, error: 'month_outside_contract' });
    expect(createContractInvoice(contract.id, monthKey(addMonths(startOfMonth(todayISO()), 1)))).toEqual({ ok: false, error: 'month_in_future' });
    expect(createContractInvoice(contract.id, '2026-13')).toEqual({ ok: false, error: 'invalid_month' });
    expect(createContractInvoice(contract.id, thisMonth, { date: daysFromToday(1) })).toEqual({ ok: false, error: 'invalid_date' });
    expect(createContractInvoice('ghost', thisMonth)).toEqual({ ok: false, error: 'contract_not_found' });

    must(createContractInvoice(contract.id, thisMonth));
    expect(getLogistics().contracts[0].invoicedMonths).toEqual([lastMonth, thisMonth]);
    const months = contractMonths(getLogistics(), getLogistics().contracts[0]);
    expect(months.slice(0, 4).map((m) => m.state)).toEqual(['billable', 'billable', 'invoiced', 'invoiced']);
    expect(months[2].invoiceId).toBe(invoice.id);
    expect(months[4].state).toBe('upcoming');
    expect(totalsByCategory(ledger(), { sector: 'logistics' }).find((c) => c.code === LEDGER.CONTRACT)!.amount).toBe(6_800_000);

    // The period cannot be cut below an invoiced month.
    expect(updateContract(contract.id, { startDate: startOfMonth(todayISO()) })).toEqual({ ok: false, error: 'contract_period_invoiced' });
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });
});

describe('payments', () => {
  it('moves an invoice from unpaid to partially paid to paid and refuses overpayment', () => {
    const w = world();
    const invoice = must(createInvoiceFromTrips(w.client.id, [deliver(w).id])); // 100.000 + 5.000 VAT = 105.000
    expect(invoice.totals.total).toBe(105_000);

    expect(recordPayment(invoice.id, { amount: 0, method: 'cash' })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(recordPayment(invoice.id, { amount: 10.5, method: 'cash' })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(recordPayment(invoice.id, { amount: omr(10), method: 'bitcoin' as never })).toEqual({ ok: false, error: 'invalid_method' });
    expect(recordPayment(invoice.id, { amount: 105_001, method: 'cash' })).toEqual({ ok: false, error: 'overpayment' });
    expect(recordPayment(invoice.id, { amount: omr(10), method: 'cash', date: daysFromToday(1) })).toEqual({ ok: false, error: 'invalid_date' });
    expect(recordPayment(invoice.id, { amount: omr(10), method: 'cash', date: daysFromToday(-1) })).toEqual({ ok: false, error: 'invalid_date' });
    expect(recordPayment('ghost', { amount: omr(10), method: 'cash' })).toEqual({ ok: false, error: 'invoice_not_found' });
    expect(invoiceById(invoice.id).payments).toHaveLength(0);

    const ledgerBefore = ledger().length;
    const partial = must(recordPayment(invoice.id, { amount: omr(40), method: 'bank_transfer', reference: 'TRF 1' }));
    expect(partial.status).toBe('partially_paid');
    expect(partial.payments[0]).toMatchObject({ amount: 40_000, method: 'bank_transfer', reference: 'TRF 1', date: todayISO(), recordedBy: 'LG-1001' });
    expect(partial.payments[0].receiptNo).toMatch(/^RCPT-\d{4}-\d{5}$/);
    expect([invoicePaid(partial), invoiceBalance(partial)]).toEqual([40_000, 65_000]);

    expect(recordPayment(invoice.id, { amount: 65_001, method: 'cheque' })).toEqual({ ok: false, error: 'overpayment' });
    const paid = must(recordPayment(invoice.id, { amount: 65_000, method: 'cheque', reference: 'CHQ 778812' }));
    expect(paid.status).toBe('paid');
    expect(invoiceBalance(paid)).toBe(0);
    expect(recordPayment(invoice.id, { amount: 1, method: 'cash' })).toEqual({ ok: false, error: 'overpayment' });
    // Payments settle a receivable; they are not revenue and post nothing to the P&L ledger.
    expect(ledger()).toHaveLength(ledgerBefore);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('reverses a payment without deleting it', () => {
    const w = world();
    const invoice = must(createInvoiceFromTrips(w.client.id, [deliver(w).id]));
    const paid = must(recordPayment(invoice.id, { amount: 105_000, method: 'cheque' }));
    const payment = paid.payments[0];
    expect(reversePayment(invoice.id, payment.id, '')).toEqual({ ok: false, error: 'reason_required' });
    expect(reversePayment(invoice.id, 'ghost', 'x')).toEqual({ ok: false, error: 'payment_not_found' });
    const reversed = must(reversePayment(invoice.id, payment.id, 'Cheque returned by the bank'));
    expect(reversed.status).toBe('unpaid');
    expect(reversed.payments).toHaveLength(1);
    expect(reversed.payments[0]).toMatchObject({ reversedBy: 'LG-1001', reversalReason_en: 'Cheque returned by the bank' });
    expect([invoicePaid(reversed), invoiceBalance(reversed)]).toEqual([0, 105_000]);
    expect(reversePayment(invoice.id, payment.id, 'again')).toEqual({ ok: false, error: 'payment_already_reversed' });
    // The full amount can be collected again.
    expect(must(recordPayment(invoice.id, { amount: 105_000, method: 'bank_transfer' })).status).toBe('paid');
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });
});

describe('voidInvoice', () => {
  it('reverses the ledger and releases the waybills so they can be invoiced again', () => {
    const w = world();
    const trip = deliver(w, {}, { freight: omr(250.5) });
    const invoice = must(createInvoiceFromTrips(w.client.id, [trip.id]));
    const costs = profitAndLoss(ledger(), { sector: 'logistics' }).directCost;
    expect(profitAndLoss(ledger(), { sector: 'logistics' })).toMatchObject({ revenue: 250_500, outputVat: 12_525 });

    expect(voidInvoice(invoice.id, ' ')).toEqual({ ok: false, error: 'reason_required' });
    expect(voidInvoice('ghost', 'x')).toEqual({ ok: false, error: 'invoice_not_found' });
    const before = auditCount();
    const voided = must(voidInvoice(invoice.id, { ar: 'خطأ في أجور الشحن', en: 'Wrong freight charge' }));
    expect(auditCount()).toBe(before + 1);
    expect(voided).toMatchObject({ status: 'void', voidedBy: 'LG-1001', voidReason_ar: 'خطأ في أجور الشحن', voidReason_en: 'Wrong freight charge' });
    expect(voided.totals.total).toBe(263_025); // the document itself is kept as issued

    // Ledger: the original posting plus its mirror — revenue and VAT net to zero, costs untouched.
    const entries = ledgerByRef(invoice.number);
    expect(entries.map((e) => [e.amount, e.vat])).toEqual([
      [250_500, 12_525],
      [-250_500, -12_525],
    ]);
    expect(entries[1].reversalOf).toBe(entries[0].id);
    expect(profitAndLoss(ledger(), { sector: 'logistics' })).toMatchObject({ revenue: 0, outputVat: 0, directCost: costs });

    expect(tripById(trip.id).invoiceId).toBeNull();
    expect(uninvoicedDeliveredTrips(getLogistics()).map((t) => t.id)).toEqual([trip.id]);
    expect(voidInvoice(invoice.id, 'again')).toEqual({ ok: false, error: 'invoice_already_void' });
    expect(recordPayment(invoice.id, { amount: omr(1), method: 'cash' })).toEqual({ ok: false, error: 'invoice_void' });
    expect(invoiceBalance(voided)).toBe(0);

    // Correct the charge and invoice again under a new number.
    must(updateTripCosts(trip.id, { freightCharge: omr(240) }));
    const second = must(createInvoiceFromTrips(w.client.id, [trip.id]));
    expect(second.number).not.toBe(invoice.number);
    expect(profitAndLoss(ledger(), { sector: 'logistics' })).toMatchObject({ revenue: 240_000, outputVat: 12_000 });
    expect(validateLogisticsData(getLogistics())).toEqual([]);
    expect(verifyAuditChain().valid).toBe(true);
  });

  it('is refused while the invoice carries a payment', () => {
    const w = world();
    const invoice = must(createInvoiceFromTrips(w.client.id, [deliver(w).id]));
    const paid = must(recordPayment(invoice.id, { amount: omr(5), method: 'cash' }));
    expect(voidInvoice(invoice.id, 'x')).toEqual({ ok: false, error: 'invoice_has_payments' });
    expect(invoiceById(invoice.id).status).toBe('partially_paid');
    expect(ledgerByRef(invoice.number)).toHaveLength(1);
    must(reversePayment(invoice.id, paid.payments[0].id, 'Keyed against the wrong invoice'));
    expect(voidInvoice(invoice.id, 'x').ok).toBe(true);
  });

  it('releases the contract month of a voided contract invoice', () => {
    const w = world();
    const contract = contractFor(w.client.id);
    const month = monthKey(todayISO());
    const invoice = must(createContractInvoice(contract.id, month));
    must(voidInvoice(invoice.id, 'Rate was revised'));
    expect(getLogistics().contracts[0].invoicedMonths).toEqual([]);
    expect(profitAndLoss(ledger(), { sector: 'logistics' }).revenue).toBe(0);
    must(updateContract(contract.id, { monthlyRate: omr(3200) }));
    const again = must(createContractInvoice(contract.id, month));
    expect(again.totals.taxable).toBe(3_200_000);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('is limited to the manager and the accountant, like every billing action', () => {
    const w = world();
    const trip = deliver(w);
    const contract = contractFor(w.client.id);
    const invoice = must(createInvoiceFromTrips(w.client.id, [trip.id]));
    for (const role of ['dispatcher', 'fleet_supervisor', 'cashier', 'construction_manager'] as const) {
      signIn(role);
      expect(voidInvoice(invoice.id, 'x')).toEqual({ ok: false, error: 'forbidden' });
      expect(recordPayment(invoice.id, { amount: omr(1), method: 'cash' })).toEqual({ ok: false, error: 'forbidden' });
      expect(createInvoiceFromTrips(w.client.id, [trip.id])).toEqual({ ok: false, error: 'forbidden' });
      expect(createContractInvoice(contract.id, monthKey(todayISO()))).toEqual({ ok: false, error: 'forbidden' });
      expect(addContract({ clientId: w.client.id, title_en: 'x', monthlyRate: omr(1), startDate: '2026-01-01', endDate: '2026-02-01' })).toEqual({
        ok: false,
        error: 'forbidden',
      });
    }
    signOut();
    expect(voidInvoice(invoice.id, 'x')).toEqual({ ok: false, error: 'forbidden' });
    expect(invoiceById(invoice.id).status).toBe('unpaid');
    expect(ledgerByRef(invoice.number)).toHaveLength(1);

    signIn('logistics_accountant');
    const paid = must(recordPayment(invoice.id, { amount: omr(5), method: 'cash' }));
    must(reversePayment(invoice.id, paid.payments[0].id, 'Test'));
    expect(must(voidInvoice(invoice.id, 'Issued to the wrong client')).voidedBy).toBe('LG-1004');
    signIn('super_admin');
    expect(createInvoiceFromTrips(w.client.id, [trip.id]).ok).toBe(true);
  });

  it('credits the ledger when the invoice belongs to a period that only has an opening summary', () => {
    const w = world();
    const trip = deliver(w);
    const invoice = must(createInvoiceFromTrips(w.client.id, [trip.id]));
    // Simulate a seeded prior-period invoice: its revenue sits in a monthly summary, not under its own reference.
    useLedger.setState((s) => ({ entries: s.entries.filter((e) => e.ref !== invoice.number) }));
    must(voidInvoice(invoice.id, 'Disputed'));
    const credit = ledgerByRef(invoice.number);
    expect(credit).toHaveLength(1);
    expect(credit[0]).toMatchObject({ category: LEDGER.FREIGHT, kind: 'revenue', amount: -100_000, vat: -5_000, date: todayISO() });
  });
});

describe('clients', () => {
  it('adds and edits clients, keeping credit terms with finance', () => {
    const client = makeClient({ paymentTermsDays: 45, creditLimit: omr(5000) });
    expect(client).toMatchObject({ code: 'CL-001', paymentTermsDays: 45, creditLimit: 5_000_000, active: true });
    expect(addClient({ name_en: '' })).toEqual({ ok: false, error: 'name_required' });
    expect(addClient({ name_en: 'Dup', cr: client.cr })).toEqual({ ok: false, error: 'duplicate_cr' });
    expect(addClient({ name_en: 'Bad', paymentTermsDays: 400 })).toEqual({ ok: false, error: 'invalid_terms' });
    expect(addClient({ name_en: 'Bad', creditLimit: 10.5 })).toEqual({ ok: false, error: 'invalid_amount' });

    signIn('dispatcher');
    const quick = must(addClient({ name_ar: 'مؤسسة جديدة', paymentTermsDays: 90, creditLimit: omr(99999) }));
    expect(quick).toMatchObject({ code: 'CL-002', name_en: 'مؤسسة جديدة', paymentTermsDays: 30, creditLimit: 0 });
    expect(updateClient(quick.id, { creditLimit: omr(1000) })).toEqual({ ok: false, error: 'forbidden' });
    expect(must(updateClient(quick.id, { phone: '+968 2400 1122' })).phone).toBe('+968 2400 1122');
    signIn('logistics_accountant');
    expect(must(updateClient(quick.id, { creditLimit: omr(1000), paymentTermsDays: 60 }))).toMatchObject({ creditLimit: 1_000_000, paymentTermsDays: 60 });
    signIn('fleet_supervisor');
    expect(addClient({ name_en: 'Nope' })).toEqual({ ok: false, error: 'forbidden' });
  });

  it('stops bookings for an inactive client', () => {
    const w = world();
    must(updateClient(w.client.id, { active: false }));
    expect(() => book(w.client.id)).toThrow(/client_inactive/);
  });

  it('freezes the client details and terms on an issued invoice', () => {
    const w = world();
    const invoice = must(createInvoiceFromTrips(w.client.id, [deliver(w).id]));
    must(updateClient(w.client.id, { name_en: 'Renamed LLC', paymentTermsDays: 60 }));
    expect(invoiceById(invoice.id)).toMatchObject({ client: { name_en: w.client.name_en }, paymentTermsDays: 30, dueDate: daysFromToday(30) });
    const next = must(createInvoiceFromTrips(w.client.id, [deliver(w).id]));
    expect(next).toMatchObject({ client: { name_en: 'Renamed LLC' }, dueDate: daysFromToday(60) });
  });
});

describe('receivables', () => {
  it('sorts days past due into the five buckets at the right boundaries', () => {
    expect([-5, 0].map(agingBucket)).toEqual(['current', 'current']);
    expect([1, 30].map(agingBucket)).toEqual(['d1_30', 'd1_30']);
    expect([31, 60].map(agingBucket)).toEqual(['d31_60', 'd31_60']);
    expect([61, 90].map(agingBucket)).toEqual(['d61_90', 'd61_90']);
    expect([91, 400].map(agingBucket)).toEqual(['d90_plus', 'd90_plus']);
  });

  it('ages open invoices per client by due date, net of payments', () => {
    const a = makeClient({ paymentTermsDays: 30 });
    const b = makeClient({ paymentTermsDays: 0 });
    const contractA = contractFor(a.id, 9, omr(1000)); // 1,050.000 gross per month
    const contractB = contractFor(b.id, 9, omr(2000)); // 2,100.000 gross per month
    const month = (back: number) => monthKey(addMonths(startOfMonth(todayISO()), -back));
    // Client A (30-day terms): invoice dates chosen so the days past due are 0, 1, 30, 31, 60, 61, 90, 91.
    const ages = [30, 31, 60, 61, 90, 91, 120, 121];
    const invoicesA = ages.map((age, index) => must(createContractInvoice(contractA.id, month(index), { date: daysFromToday(-age) })));
    expect(invoicesA.map((i) => invoiceDaysPastDue(i))).toEqual([0, 1, 30, 31, 60, 61, 90, 91]);
    expect(invoicesA.map((i) => isInvoiceOverdue(i))).toEqual([false, true, true, true, true, true, true, true]);
    // Partly pay the oldest one, fully pay the 61-day one (it then drops out of the aging).
    must(recordPayment(invoicesA[7].id, { amount: omr(50), method: 'cash' }));
    must(recordPayment(invoicesA[5].id, { amount: 1_050_000, method: 'bank_transfer' }));
    // Client B (due on the invoice date): one due today, one 45 days ago, one voided.
    must(createContractInvoice(contractB.id, month(0)));
    must(createContractInvoice(contractB.id, month(1), { date: daysFromToday(-45) }));
    must(voidInvoice(must(createContractInvoice(contractB.id, month(2), { date: daysFromToday(-200) })).id, 'Duplicate'));

    const aging = receivablesAging(getLogistics());
    expect(aging.asOf).toBe(todayISO());
    const rowA = aging.rows.find((r) => r.clientId === a.id)!;
    expect(rowA).toMatchObject({
      current: 1_050_000,
      d1_30: 2_100_000,
      d31_60: 2_100_000,
      d61_90: 1_050_000, // the 61-day invoice is paid; the 90-day one remains
      d90_plus: 1_000_000, // 1,050.000 − 50.000 paid
      total: 7_300_000,
      overdue: 6_250_000,
      openInvoices: 7,
      oldestDueDate: daysFromToday(-91),
      code: a.code,
    });
    const rowB = aging.rows.find((r) => r.clientId === b.id)!;
    expect(rowB).toMatchObject({ current: 2_100_000, d31_60: 2_100_000, total: 4_200_000, overdue: 2_100_000, openInvoices: 2 });
    expect(aging.rows.map((r) => r.clientId)).toEqual([a.id, b.id]); // largest balance first
    expect(aging.totals).toEqual({
      current: 3_150_000,
      d1_30: 2_100_000,
      d31_60: 4_200_000,
      d61_90: 1_050_000,
      d90_plus: 1_000_000,
      total: 11_500_000,
      overdue: 8_350_000,
      openInvoices: 9,
    });
    // Aging as of an earlier date shifts every bucket.
    expect(receivablesAging(getLogistics(), daysFromToday(-31)).rows.find((r) => r.clientId === a.id)).toMatchObject({ d90_plus: 0 });
  });

  it('reports a client balance with unbilled deliveries and credit headroom', () => {
    const w = world();
    must(updateClient(w.client.id, { creditLimit: omr(300) }));
    const invoice = must(createInvoiceFromTrips(w.client.id, [deliver(w).id])); // 105.000
    must(recordPayment(invoice.id, { amount: omr(25), method: 'cash' }));
    deliver(w, {}, { freight: omr(150) }); // delivered, not yet invoiced
    book(w.client.id); // booked only — not exposure yet
    expect(clientBalance(getLogistics(), w.client.id)).toEqual({
      clientId: w.client.id,
      invoiced: 105_000,
      paid: 25_000,
      balance: 80_000,
      overdue: 0,
      openInvoices: 1,
      oldestDueDate: daysFromToday(30),
      unbilled: 150_000,
      unbilledTrips: 1,
      exposure: 230_000,
      creditLimit: 300_000,
      creditAvailable: 70_000,
      overLimit: false,
    });
    deliver(w, {}, { freight: omr(80) });
    expect(clientBalance(getLogistics(), w.client.id)).toMatchObject({ exposure: 310_000, creditAvailable: -10_000, overLimit: true });
    expect(clientBalance(getLogistics(), w.client.id, daysFromToday(31))).toMatchObject({ overdue: 80_000 });
    const noLimit = makeClient();
    expect(clientBalance(getLogistics(), noLimit.id)).toMatchObject({ balance: 0, creditAvailable: null, overLimit: false });
  });

  it('builds a statement of account with opening and running balances', () => {
    const client = makeClient({ paymentTermsDays: 30 });
    const contract = contractFor(client.id, 6, omr(1000));
    const month = (back: number) => monthKey(addMonths(startOfMonth(todayISO()), -back));
    const old = must(createContractInvoice(contract.id, month(3), { date: daysFromToday(-80) }));
    must(recordPayment(old.id, { amount: omr(400), method: 'cheque', date: daysFromToday(-70) }));
    const mid = must(createContractInvoice(contract.id, month(1), { date: daysFromToday(-20) }));
    const bounced = must(recordPayment(mid.id, { amount: omr(1050), method: 'cheque', date: daysFromToday(-12) }));
    must(reversePayment(mid.id, bounced.payments[0].id, 'Returned'));
    must(recordPayment(old.id, { amount: omr(650), method: 'bank_transfer', date: daysFromToday(-10) }));
    must(voidInvoice(must(createContractInvoice(contract.id, month(0))).id, 'Mistake'));

    const all = clientStatement(getLogistics(), client.id);
    expect(all.opening).toBe(0);
    expect(all.entries.map((e) => [e.type, e.debit, e.credit, e.balance])).toEqual([
      ['invoice', 1_050_000, 0, 1_050_000],
      ['payment', 0, 400_000, 650_000],
      ['invoice', 1_050_000, 0, 1_700_000],
      ['payment', 0, 650_000, 1_050_000],
    ]);
    expect(all).toMatchObject({ totalDebit: 2_100_000, totalCredit: 1_050_000, closing: 1_050_000 });
    expect(all.entries[0].ref).toBe(old.number);
    expect(all.entries[1].ref).toMatch(/^RCPT-/);
    expect(all.closing).toBe(clientBalance(getLogistics(), client.id).balance);

    const recent = clientStatement(getLogistics(), client.id, { from: daysFromToday(-30), to: todayISO() });
    expect(recent.opening).toBe(650_000); // 1,050.000 invoiced − 400.000 paid before the period
    expect(recent.entries.map((e) => e.balance)).toEqual([1_700_000, 1_050_000]);
    expect(recent.closing).toBe(1_050_000);
  });
});

describe('ledger reconciliation', () => {
  it('ledger postings equal what the documents imply after a mixed run of actions', () => {
    const w = world();
    const second = { client: makeClient({ paymentTermsDays: 45 }), truck: makeTruck(), driver: makeDriver() };
    const contract = contractFor(second.client.id, 2, omr(2500));
    const t1 = deliver(w, { otherCosts: omr(3) }, { freight: omr(120) });
    const t2 = deliver(w, { originId: 'muscat', destinationId: 'nizwa' }, { freight: omr(75.25) });
    const t3 = deliver(second, {}, { freight: omr(98.5) });
    const inv1 = must(createInvoiceFromTrips(w.client.id, [t1.id, t2.id]));
    must(voidInvoice(inv1.id, 'Reissue'));
    must(createInvoiceFromTrips(w.client.id, [t1.id]));
    must(createInvoiceFromTrips(second.client.id, [t3.id]));
    must(createContractInvoice(contract.id, monthKey(todayISO())));
    must(updateTripCosts(t2.id, { gateFees: omr(2) }));

    // Open trip: no postings yet.
    const open = book(w.client.id);
    must(assignTrip(open.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(open.id));
    must(advanceTrip(open.id, 'in_transit'));

    const expected = documentPostings(getLogistics(), { from: daysFromToday(-1), to: todayISO() });
    const sum = (rows: { category: string; amount: number; vat?: number }[], category: string) =>
      rows.filter((r) => r.category === category).reduce((s, r) => s + r.amount, 0);
    for (const category of [LEDGER.FREIGHT, LEDGER.CONTRACT, LEDGER.DRIVER_ALLOWANCE, LEDGER.GATE_FEES, LEDGER.TRIP_OTHER]) {
      expect(sum(ledger(), category), category).toBe(sum(expected, category));
    }
    const pnl = profitAndLoss(ledger(), { sector: 'logistics' });
    expect(pnl.revenue).toBe(120_000 + 98_500 + 2_500_000);
    expect(pnl.outputVat).toBe(6_000 + 4_925 + 125_000);
    expect(pnl.outputVat).toBe(expected.filter((p) => p.category === LEDGER.FREIGHT || p.category === LEDGER.CONTRACT).reduce((s, p) => s + (p.vat ?? 0), 0));

    must(recordPod(open.id, { receiverName: 'R' }));
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });
});
