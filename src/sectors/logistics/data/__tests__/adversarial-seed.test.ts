/**
 * Adversarial review of the seed and of the way the store boots: each test
 * loads the data layer into a clean module registry (as a browser tab does),
 * sometimes on a later day, and checks the demo data with logic written
 * independently of the selectors under test.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LedgerEntry } from '@/core/ledger';
import type { LogisticsData } from '..';

const DAY = 86_400_000;
const ARABIC = /[؀-ۿ]/;
const LOGISTICS_KEY = 'darwas:v1:logistics';

interface Booted {
  api: typeof import('..');
  ledger: typeof import('@/core/ledger');
  audit: typeof import('@/core/audit');
  numbering: typeof import('@/core/numbering');
  auth: typeof import('@/core/auth');
  date: typeof import('@/core/date');
  settings: typeof import('@/core/settings');
}

/** Load the data layer the way a new browser tab does: fresh modules, whatever is in storage. */
async function boot(opts: { clear?: boolean; at?: string } = {}): Promise<Booted> {
  if (opts.clear) window.localStorage.clear();
  if (opts.at) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(opts.at));
  }
  vi.resetModules();
  const api = await import('..');
  return {
    api,
    ledger: await import('@/core/ledger'),
    audit: await import('@/core/audit'),
    numbering: await import('@/core/numbering'),
    auth: await import('@/core/auth'),
    date: await import('@/core/date'),
    settings: await import('@/core/settings'),
  };
}

function signInManager(app: Booted): void {
  const account = app.auth.DEMO_ACCOUNTS.find((a) => a.role === 'logistics_manager')!;
  expect(app.auth.login('logistics', account.employeeId, account.password).ok).toBe(true);
}

const stored = (): { state: LogisticsData; version: number } => JSON.parse(window.localStorage.getItem(LOGISTICS_KEY)!);
const omanDate = (instant: string) => new Date(Date.parse(instant) + 4 * 3_600_000).toISOString().slice(0, 10);
const seqOf = (number: string) => Number(number.split('-')[2]);
const highest = (numbers: string[], year: string) => Math.max(0, ...numbers.filter((n) => n.split('-')[1] === year).map(seqOf));

/** What the documents dated in [from, to] put into the P&L, summed by hand from the raw records. */
function documentTotals(data: LogisticsData, from: string, to: string) {
  const within = (date: string | null) => !!date && date >= from && date <= to;
  const totals = { freight: 0, contract: 0, outputVat: 0, fuel: 0, fuelVat: 0, maintenance: 0, maintenanceVat: 0, allowance: 0, gate: 0, other: 0 };
  for (const invoice of data.invoices) {
    if (invoice.status === 'void' || !within(invoice.date)) continue;
    const net = invoice.lines.reduce((sum, line) => sum + line.amount, 0);
    if (invoice.source === 'contract') totals.contract += net;
    else totals.freight += net;
    totals.outputVat += invoice.totals.vat;
  }
  for (const log of data.fuelLogs) {
    if (!within(log.date)) continue;
    totals.fuel += log.net;
    totals.fuelVat += log.vat;
  }
  for (const job of data.maintenanceJobs) {
    if (job.status !== 'completed' || !within(job.completedDate)) continue;
    totals.maintenance += job.labourCost + job.partsCost;
    totals.maintenanceVat += job.vat;
  }
  for (const trip of data.trips) {
    if (trip.status !== 'delivered' || !within(omanDate(trip.deliveredAt!))) continue;
    totals.allowance += trip.costs.driverAllowance;
    totals.gate += trip.costs.gateFees;
    totals.other += trip.costs.otherCosts;
  }
  return totals;
}

/** The same figures read from the ledger. */
function ledgerTotals(entries: readonly LedgerEntry[], from: string, to: string) {
  const rows = entries.filter((e) => e.sector === 'logistics' && e.date >= from && e.date <= to);
  const sum = (category: string, field: 'amount' | 'vat' = 'amount') => rows.filter((e) => e.category === category).reduce((s, e) => s + e[field], 0);
  return {
    freight: sum('FREIGHT'),
    contract: sum('CONTRACT'),
    outputVat: sum('FREIGHT', 'vat') + sum('CONTRACT', 'vat'),
    fuel: sum('FUEL'),
    fuelVat: sum('FUEL', 'vat'),
    maintenance: sum('MAINTENANCE'),
    maintenanceVat: sum('MAINTENANCE', 'vat'),
    allowance: sum('DRIVER_ALLOWANCE'),
    gate: sum('GATE_FEES'),
    other: sum('TRIP_OTHER'),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('first run and later visits', () => {
  it('saves the seeded state at once, so documents, ledger and numbering stay one snapshot', async () => {
    const app = await boot({ clear: true });
    const raw = window.localStorage.getItem(LOGISTICS_KEY);
    expect(raw, 'the seed must be on disk before any action runs').not.toBeNull();
    expect(raw!.length).toBeLessThan(650_000); // the storage budget of the seeded logistics store
    expect(stored().version).toBe(1);
    expect(stored().state).toEqual(app.api.getLogistics());
    expect(app.api.validateLogisticsData(stored().state)).toEqual([]);
  });

  it('shows the same documents on a visit days later, with the ledger still agreeing with them', async () => {
    const first = await boot({ clear: true, at: '2027-03-10T08:00:00Z' });
    const seeded = first.api.getLogistics();
    const ledgerRows = first.ledger.useLedger.getState().entries.length;
    const auditRows = first.audit.useAudit.getState().entries.length;
    const counters = { ...first.numbering.useNumbering.getState().counters };
    expect(seeded.trips.length).toBeGreaterThan(50);

    // Nobody touched anything. Four days later the page is opened again.
    const later = await boot({ at: '2027-03-14T09:30:00Z' });
    expect(later.date.todayISO()).toBe('2027-03-14');
    expect(later.api.getLogistics()).toEqual(seeded);
    expect(later.ledger.useLedger.getState().entries).toHaveLength(ledgerRows);
    expect(later.audit.useAudit.getState().entries).toHaveLength(auditRows);
    expect(later.numbering.useNumbering.getState().counters).toEqual(counters);
    expect(later.audit.verifyAuditChain().valid).toBe(true);

    // The ledger of the seed month (up to the seed day) is exactly what the documents on screen imply …
    const entries = later.ledger.useLedger.getState().entries;
    expect(ledgerTotals(entries, '2027-03-01', '2027-03-31')).toEqual(documentTotals(later.api.getLogistics(), '2027-03-01', '2027-03-10'));
    // … and every posting that names a document carries that document's own amount.
    const data = later.api.getLogistics();
    const refs = new Map<string, LedgerEntry[]>();
    for (const entry of entries) if (entry.ref) refs.set(entry.ref, [...(refs.get(entry.ref) ?? []), entry]);
    for (const invoice of data.invoices) {
      const rows = refs.get(invoice.number) ?? [];
      expect(rows.length, invoice.number).toBe(invoice.date >= '2027-03-01' ? 1 : 0);
      for (const row of rows) expect([row.amount, row.vat]).toEqual([invoice.totals.taxable, invoice.totals.vat]);
    }
    for (const log of data.fuelLogs) {
      const rows = refs.get(log.number) ?? [];
      expect(rows.length, log.number).toBe(log.date >= '2027-03-01' ? 1 : 0);
      for (const row of rows) expect([row.amount, row.vat]).toEqual([log.net, log.vat]);
    }

    // Voiding a seeded invoice of the month therefore reverses its own revenue, to the baisa.
    signInManager(later);
    const invoice = data.invoices.find((i) => i.date >= '2027-03-01' && i.status === 'unpaid')!;
    expect(later.api.voidInvoice(invoice.id, 'Raised twice').ok).toBe(true);
    const after = later.ledger.useLedger.getState().entries.filter((e) => e.ref === invoice.number);
    expect(after.map((e) => [e.amount, e.vat])).toEqual([
      [invoice.totals.taxable, invoice.totals.vat],
      [-invoice.totals.taxable, -invoice.totals.vat],
    ]);
  });

  it('continues every sequence from the documents on record, without jumps on later visits or in a new year', async () => {
    const app = await boot({ clear: true, at: '2027-03-10T08:00:00Z' });
    signInManager(app);
    const { api } = app;
    const data = api.getLogistics();
    const next = (numbers: string[], prefix: string) => `${prefix}-2027-${String(highest(numbers, '2027') + 1).padStart(5, '0')}`;
    const expected = {
      waybill: next(data.trips.map((t) => t.waybillNo), 'WB'),
      invoice: next(data.invoices.map((i) => i.number), 'FINV'),
      receipt: next(data.invoices.flatMap((i) => i.payments.map((p) => p.receiptNo)), 'RCPT'),
      fuel: next(data.fuelLogs.map((l) => l.number), 'FL'),
      job: next(data.maintenanceJobs.map((j) => j.number), 'MJ'),
      contract: next(data.contracts.map((c) => c.number), 'CTR'),
    };

    const client = data.clients[0];
    const trip = api.createTrip({
      clientId: client.id,
      shipper: { name_en: 'Shipper', name_ar: 'الشاحن' },
      consignee: { name_en: 'Consignee', name_ar: 'المستلم' },
      originId: 'muscat',
      destinationId: 'sur',
      cargo: { description_en: 'Tiles', description_ar: 'بلاط', type: 'building_materials', weightTons: 5 },
      pickupAt: app.date.minutesFromNow(60),
      promisedDeliveryAt: app.date.minutesFromNow(600),
      freightCharge: 90_000,
    });
    expect(trip.ok && trip.value.waybillNo).toBe(expected.waybill);
    const billable = api.uninvoicedByClient(data)[0];
    const invoice = api.createInvoiceFromTrips(billable.clientId, billable.trips.map((t) => t.id));
    expect(invoice.ok && invoice.value.number).toBe(expected.invoice);
    const paid = invoice.ok ? api.recordPayment(invoice.value.id, { amount: 1_000, method: 'cash' }) : invoice;
    expect(paid.ok && paid.value.payments[0].receiptNo).toBe(expected.receipt);
    const idle = data.vehicles.find((v) => v.code === 'TR-10')!;
    const fuel = api.addFuelLog({ vehicleId: idle.id, litres: 100, cost: 25_800, odometerKm: idle.odometerKm + 300 });
    expect(fuel.ok && fuel.value.log.number).toBe(expected.fuel);
    const job = api.addMaintenanceJob({ vehicleId: idle.id, type: 'inspection', description_en: 'Annual inspection' });
    expect(job.ok && job.value.number).toBe(expected.job);
    const contract = api.addContract({ clientId: client.id, title_en: 'Shuttle', monthlyRate: 500_000, startDate: '2027-03-01', endDate: '2027-12-31' });
    expect(contract.ok && contract.value.number).toBe(expected.contract);
    const counters = { ...app.numbering.useNumbering.getState().counters };

    // Six weeks later nothing has skipped ahead: the next waybill follows the last one issued.
    const april = await boot({ at: '2027-04-21T08:00:00Z' });
    expect(april.numbering.useNumbering.getState().counters).toEqual(counters);
    expect(april.numbering.peekDocNumber('WB')).toBe(`WB-2027-${String(seqOf(expected.waybill) + 1).padStart(5, '0')}`);

    // In January the new fiscal year starts at 1 for every document type.
    const january = await boot({ at: '2028-01-05T08:00:00Z' });
    for (const prefix of ['WB', 'FINV', 'RCPT', 'FL', 'MJ', 'CTR']) expect(january.numbering.peekDocNumber(prefix)).toBe(`${prefix}-2028-00001`);
    expect(january.numbering.useNumbering.getState().counters).toEqual(counters);

    // Even if the sequence store is lost, numbers already on documents are never issued again.
    window.localStorage.removeItem('darwas:v1:numbering');
    const recovered = await boot({ at: '2027-04-22T08:00:00Z' });
    expect(recovered.numbering.peekDocNumber('WB')).toBe(`WB-2027-${String(seqOf(expected.waybill) + 1).padStart(5, '0')}`);
    expect(recovered.numbering.peekDocNumber('FINV')).toBe(`FINV-2027-${String(seqOf(expected.invoice) + 1).padStart(5, '0')}`);
    expect(recovered.numbering.peekDocNumber('RCPT')).toBe(`RCPT-2027-${String(seqOf(expected.receipt) + 1).padStart(5, '0')}`);
  });

  it('does not seed the ledger or the audit trail twice, however the stores are loaded', async () => {
    const first = await boot({ clear: true });
    const ledgerRows = first.ledger.useLedger.getState().entries.length;
    const auditRows = first.audit.useAudit.getState().entries.length;
    const logisticsRows = first.ledger.useLedger.getState().entries.filter((e) => e.sector === 'logistics');
    expect(logisticsRows.filter((e) => e.source === 'baseline')).toHaveLength(23 * 10);

    const again = await boot();
    expect(again.ledger.useLedger.getState().entries).toHaveLength(ledgerRows);
    expect(again.audit.useAudit.getState().entries).toHaveLength(auditRows);
    again.ledger.seedLedgerOnce('logistics-baseline', again.api.logisticsBaselineLedger());
    again.ledger.seedLedgerOnce('logistics-current', again.api.logisticsCurrentMonthLedger(again.api.getLogistics()));
    again.audit.seedAuditOnce('logistics-seed', again.api.buildLogisticsSeed().auditEvents);
    expect(again.ledger.useLedger.getState().entries).toHaveLength(ledgerRows);
    expect(again.audit.useAudit.getState().entries).toHaveLength(auditRows);

    // The logistics store is lost but the ledger is not: the data is seeded again, the ledger is not doubled.
    window.localStorage.removeItem(LOGISTICS_KEY);
    const reseeded = await boot();
    expect(reseeded.api.getLogistics().trips.length).toBeGreaterThan(50);
    expect(reseeded.ledger.useLedger.getState().entries).toHaveLength(ledgerRows);
    expect(reseeded.audit.useAudit.getState().entries).toHaveLength(auditRows);
    expect(window.localStorage.getItem(LOGISTICS_KEY)).not.toBeNull();

    // The ledger is lost but the documents are not: it is rebuilt from the documents on record, once.
    window.localStorage.removeItem('darwas:v1:ledger');
    const rebuilt = await boot();
    const today = rebuilt.date.todayISO();
    const from = rebuilt.date.startOfMonth(today);
    const entries = rebuilt.ledger.useLedger.getState().entries;
    expect(entries.filter((e) => e.sector === 'logistics' && e.source === 'baseline')).toHaveLength(23 * 10);
    expect(ledgerTotals(entries, from, today)).toEqual(documentTotals(rebuilt.api.getLogistics(), from, today));
  });

  it('restores everything it saved: nothing is lost or altered by a reload', async () => {
    const app = await boot({ clear: true });
    signInManager(app);
    const { api } = app;
    const ready = api.getLogistics().trips.find((t) => t.status === 'booked' && t.truckId)!;
    expect(api.dispatchTrip(ready.id).ok).toBe(true);
    const arriving = api.getLogistics().trips.find((t) => t.status === 'in_transit')!;
    const signature = `data:image/png;base64,${'iVBORw0KGgo'.repeat(40)}`;
    expect(api.recordPod(arriving.id, { receiverName: { ar: 'سلطان الحجري', en: 'Sultan Al Hajri' }, signature, condition: 'shortage', remarks: 'Two cartons short' }).ok).toBe(true);
    const before = api.getLogistics();
    const ledgerRows = app.ledger.useLedger.getState().entries;

    const reloaded = await boot();
    expect(reloaded.api.getLogistics()).toEqual(before);
    expect(reloaded.api.getLogistics().trips.find((t) => t.id === arriving.id)!.pod).toMatchObject({ signature, condition: 'shortage', receiverName_ar: 'سلطان الحجري' });
    expect(reloaded.ledger.useLedger.getState().entries).toEqual(ledgerRows);
    expect(reloaded.api.validateLogisticsData(reloaded.api.getLogistics())).toEqual([]);
  });
});

describe('seed integrity, checked independently of the selectors', () => {
  it('resolves every reference and keeps every number unique', async () => {
    const { api } = await boot({ clear: true });
    const data = api.getLogistics();
    const ids = <T extends { id: string }>(items: T[]) => new Set(items.map((item) => item.id));
    const clients = ids(data.clients);
    const vehicles = new Map(data.vehicles.map((v) => [v.id, v]));
    const drivers = ids(data.drivers);
    const trips = new Map(data.trips.map((t) => [t.id, t]));
    const contracts = new Map(data.contracts.map((c) => [c.id, c]));
    const invoices = new Map(data.invoices.map((i) => [i.id, i]));
    const places = new Set(api.LOCATIONS.map((l) => l.id));

    for (const vehicle of data.vehicles) if (vehicle.defaultDriverId) expect(drivers.has(vehicle.defaultDriverId), vehicle.code).toBe(true);
    for (const trip of data.trips) {
      expect(clients.has(trip.clientId), trip.waybillNo).toBe(true);
      expect(places.has(trip.originId) && places.has(trip.destinationId)).toBe(true);
      if (trip.truckId) expect(vehicles.get(trip.truckId)?.kind).toBe('truck');
      if (trip.trailerId) expect(vehicles.get(trip.trailerId)?.kind).toBe('trailer');
      if (trip.driverId) expect(drivers.has(trip.driverId)).toBe(true);
      if (trip.contractId) expect(contracts.get(trip.contractId)?.clientId).toBe(trip.clientId);
      if (trip.invoiceId) expect(invoices.get(trip.invoiceId)?.lines.some((line) => line.tripId === trip.id)).toBe(true);
      for (const event of trip.statusHistory) if (event.locationId) expect(places.has(event.locationId)).toBe(true);
    }
    for (const log of data.fuelLogs) {
      expect(vehicles.get(log.vehicleId)?.kind).toBe('truck');
      if (log.driverId) expect(drivers.has(log.driverId)).toBe(true);
      if (log.tripId) expect(trips.get(log.tripId)?.truckId).toBe(log.vehicleId);
    }
    for (const job of data.maintenanceJobs) expect(vehicles.has(job.vehicleId)).toBe(true);
    for (const contract of data.contracts) {
      expect(clients.has(contract.clientId)).toBe(true);
      for (const id of contract.vehicleIds) expect(vehicles.has(id)).toBe(true);
    }
    for (const invoice of data.invoices) {
      expect(clients.has(invoice.clientId)).toBe(true);
      for (const line of invoice.lines) {
        if (line.tripId) expect(trips.get(line.tripId)?.invoiceId).toBe(invoice.id);
        if (line.contractId) expect(contracts.get(line.contractId)?.invoicedMonths).toContain(line.contractMonth);
      }
    }

    const unique = (label: string, values: string[], pattern: RegExp) => {
      expect(new Set(values).size, label).toBe(values.length);
      for (const value of values) expect(value, label).toMatch(pattern);
    };
    unique('waybill', data.trips.map((t) => t.waybillNo), /^WB-\d{4}-\d{5}$/);
    unique('tracking code', data.trips.map((t) => t.trackingCode), /^[A-HJ-NP-Z2-9]{10}$/);
    unique('invoice', data.invoices.map((i) => i.number), /^FINV-\d{4}-\d{5}$/);
    unique('receipt', data.invoices.flatMap((i) => i.payments.map((p) => p.receiptNo)), /^RCPT-\d{4}-\d{5}$/);
    unique('fuel log', data.fuelLogs.map((l) => l.number), /^FL-\d{4}-\d{5}$/);
    unique('job card', data.maintenanceJobs.map((j) => j.number), /^MJ-\d{4}-\d{5}$/);
    unique('contract', data.contracts.map((c) => c.number), /^CTR-\d{4}-\d{5}$/);
    unique('plate', data.vehicles.map((v) => v.plate_en), /^\d{4} [A-Z]{2}$/);
    unique('fleet number', data.vehicles.map((v) => v.code), /^(TR|TL)-\d{2}$/);
    unique('licence', data.drivers.map((d) => d.licenseNo), /^\d{8}$/);
    unique('C.R.', data.clients.map((c) => c.cr), /^\d{7}$/);
    unique('id', [...data.trips, ...data.invoices, ...data.fuelLogs, ...data.maintenanceJobs, ...data.vehicles, ...data.drivers, ...data.clients, ...data.contracts].map((r) => r.id), /./);
  });

  it('stores totals that recompute by hand and figures that reconcile with each other', async () => {
    const app = await boot({ clear: true });
    const { api } = app;
    const data = api.getLogistics();
    const today = app.date.todayISO();
    const trips = new Map(data.trips.map((t) => [t.id, t]));
    const drivers = new Map(data.drivers.map((d) => [d.id, d]));

    let receivable = 0;
    for (const invoice of data.invoices) {
      const net = invoice.lines.reduce((sum, line) => sum + line.amount, 0);
      const vat = Math.round((net * 5) / 100);
      expect(invoice.totals, invoice.number).toEqual({ subtotal: net, discount: 0, taxable: net, exempt: 0, vat, total: net + vat, ratePct: 5 });
      for (const line of invoice.lines) {
        if (line.tripId) expect(line.amount).toBe(trips.get(line.tripId)!.freightCharge);
        else expect(line.amount).toBe(data.contracts.find((c) => c.id === line.contractId)!.monthlyRate);
        expect(Number.isInteger(line.amount) && line.amount > 0).toBe(true);
      }
      const terms = data.clients.find((c) => c.id === invoice.clientId)!.paymentTermsDays;
      expect(invoice.dueDate).toBe(new Date(Date.parse(`${invoice.date}T00:00:00Z`) + terms * DAY).toISOString().slice(0, 10));
      const paid = invoice.payments.reduce((sum, payment) => sum + payment.amount, 0);
      expect(paid).toBeLessThanOrEqual(invoice.totals.total);
      expect(invoice.status).toBe(paid === 0 ? 'unpaid' : paid < invoice.totals.total ? 'partially_paid' : 'paid');
      for (const payment of invoice.payments) expect(payment.date >= invoice.date && payment.date <= today).toBe(true);
      receivable += invoice.totals.total - paid;
    }
    // Aging, client balances and the dashboard all report the same receivable.
    const aging = api.receivablesAging(data, today);
    expect(aging.totals.total).toBe(receivable);
    expect(aging.totals.current + aging.totals.d1_30 + aging.totals.d31_60 + aging.totals.d61_90 + aging.totals.d90_plus).toBe(receivable);
    expect(aging.rows.reduce((sum, row) => sum + row.total, 0)).toBe(receivable);
    expect(data.clients.reduce((sum, client) => sum + api.clientBalance(data, client.id, today).balance, 0)).toBe(receivable);
    expect(api.dashboardKpis(data, app.ledger.useLedger.getState().entries).receivables).toBe(receivable);

    for (const log of data.fuelLogs) {
      const net = Math.round((log.cost * 100) / 105);
      expect([log.net, log.vat], log.number).toEqual([net, log.cost - net]);
      expect(log.odometerKm).toBeLessThanOrEqual(data.vehicles.find((v) => v.id === log.vehicleId)!.odometerKm);
    }
    for (const job of data.maintenanceJobs) {
      const expectedVat = job.status === 'completed' && job.vatable ? Math.round(((job.labourCost + job.partsCost) * 5) / 100) : 0;
      expect(job.vat, job.number).toBe(expectedVat);
    }
    for (const trip of data.trips) {
      if (trip.driverId) {
        const rule = drivers.get(trip.driverId)!.allowance;
        expect(trip.costs.driverAllowance, trip.waybillNo).toBe(rule.perTrip + Math.round(rule.perKm * trip.distanceKm));
      }
      if (trip.status === 'delivered') expect(trip.costsPosted).toEqual(trip.costs);
      if (trip.contractId) expect(trip.freightCharge).toBe(0);
    }

    // The current month in the group ledger = this month's documents + the overheads accrued so far.
    const from = app.date.startOfMonth(today);
    const entries = app.ledger.useLedger.getState().entries;
    expect(ledgerTotals(entries, from, today)).toEqual(documentTotals(data, from, today));
    const documents = documentTotals(data, from, today);
    const pnl = app.ledger.profitAndLoss(entries, { sector: 'logistics', from, to: today });
    expect(pnl.revenue).toBe(documents.freight + documents.contract);
    expect(pnl.directCost).toBe(documents.fuel + documents.maintenance + documents.allowance + documents.gate + documents.other);
    expect(pnl.outputVat).toBe(documents.outputVat);
    const elapsed = Number(today.slice(8, 10));
    const daysInMonth = Number(app.date.endOfMonth(today).slice(8, 10));
    const accrued = [7_800_000, 1_500_000, 3_000_000, 1_200_000].reduce((sum, monthly) => sum + Math.round((monthly * elapsed) / daysInMonth), 0);
    expect(pnl.overhead).toBe(accrued);
    // No logistics posting names a document that does not exist, and none is there twice.
    const numbers = new Set([
      ...data.invoices.map((i) => i.number),
      ...data.fuelLogs.map((l) => l.number),
      ...data.maintenanceJobs.map((j) => j.number),
      ...data.trips.map((t) => t.waybillNo),
    ]);
    const seen = new Set<string>();
    for (const entry of entries.filter((e) => e.sector === 'logistics' && e.ref && e.refType !== 'overhead_accrual')) {
      expect(numbers.has(entry.ref!), entry.ref).toBe(true);
      const key = `${entry.ref}:${entry.category}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
  });

  it('contains every demo state the brief asks for', async () => {
    const app = await boot({ clear: true });
    const { api } = app;
    const data = api.getLogistics();
    const today = app.date.todayISO();
    const now = Date.now();
    const daysLeft = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
    const spread = (dates: string[]) => ({
      expired: dates.filter((d) => daysLeft(d) < 0).length,
      week: dates.filter((d) => daysLeft(d) >= 0 && daysLeft(d) <= 7).length,
      month: dates.filter((d) => daysLeft(d) > 7 && daysLeft(d) <= 30).length,
      valid: dates.filter((d) => daysLeft(d) > 30).length,
    });

    const trucks = data.vehicles.filter((v) => v.kind === 'truck');
    const trailers = data.vehicles.filter((v) => v.kind === 'trailer');
    expect(trucks.length === 9 || trucks.length === 10).toBe(true);
    expect(trailers.length === 4 || trailers.length === 5).toBe(true);
    expect(data.drivers.length === 10 || data.drivers.length === 11).toBe(true);
    expect(data.clients.length === 8 || data.clients.length === 9).toBe(true);
    expect(new Set(data.clients.map((c) => c.paymentTermsDays))).toEqual(new Set([30, 45, 60]));
    expect(data.contracts).toHaveLength(2);

    // Vehicle documents: at least one expired, two within 7 days, three within 30 days, the rest valid.
    const vehicleDocs = spread(data.vehicles.flatMap((v) => v.documents.map((d) => d.expiryDate)));
    expect(vehicleDocs.expired).toBeGreaterThanOrEqual(1);
    expect(vehicleDocs.week).toBeGreaterThanOrEqual(2);
    expect(vehicleDocs.month).toBeGreaterThanOrEqual(3);
    expect(vehicleDocs.valid).toBeGreaterThan(vehicleDocs.expired + vehicleDocs.week + vehicleDocs.month);
    // Licences are spread the same way.
    const licences = spread(data.drivers.map((d) => d.licenseExpiry));
    expect(licences.expired).toBeGreaterThanOrEqual(1);
    expect(licences.week).toBeGreaterThanOrEqual(2);
    expect(licences.month).toBeGreaterThanOrEqual(3);
    expect(licences.valid).toBeGreaterThanOrEqual(4);
    // Nobody on the road is driving on an expired licence or in a truck without valid papers.
    for (const trip of data.trips.filter((t) => ['dispatched', 'in_transit', 'at_checkpoint'].includes(t.status))) {
      expect(daysLeft(data.drivers.find((d) => d.id === trip.driverId)!.licenseExpiry)).toBeGreaterThanOrEqual(0);
      const truck = data.vehicles.find((v) => v.id === trip.truckId)!;
      for (const type of ['mulkiya', 'insurance']) expect(daysLeft(truck.documents.find((d) => d.type === type)!.expiryDate), `${truck.code} ${type}`).toBeGreaterThanOrEqual(0);
    }

    // One truck overdue for service by odometer, one truck in the workshop with an open job card.
    expect(trucks.filter((v) => v.odometerKm - v.lastServiceOdometerKm > v.serviceIntervalKm)).toHaveLength(1);
    const inWorkshop = data.vehicles.filter((v) => v.status === 'in_workshop');
    expect(inWorkshop).toHaveLength(1);
    expect(data.maintenanceJobs.filter((j) => j.status === 'open').map((j) => j.vehicleId)).toEqual([inWorkshop[0].id]);

    // Trips: a month at the scale of the ledger baseline (180–215 waybills); today 2 booked, 2 dispatched, 3–4 in transit, 1–2 at a checkpoint, a couple cancelled.
    expect(data.trips.length).toBeGreaterThanOrEqual(180);
    expect(data.trips.length).toBeLessThanOrEqual(215);
    const count = (status: string) => data.trips.filter((t) => t.status === status).length;
    expect(count('booked')).toBe(2);
    expect(count('dispatched')).toBe(2);
    expect([3, 4]).toContain(count('in_transit'));
    expect([1, 2]).toContain(count('at_checkpoint'));
    expect(count('cancelled')).toBeGreaterThanOrEqual(2);
    const onRoad = data.trips.filter((t) => ['dispatched', 'in_transit', 'at_checkpoint'].includes(t.status));
    expect(onRoad.filter((t) => Date.parse(t.promisedDeliveryAt) < now).length).toBeGreaterThanOrEqual(1); // at least one delayed
    // Every vehicle and driver status agrees with the board.
    const busy = new Set(onRoad.flatMap((t) => [t.truckId, t.trailerId, t.driverId]));
    for (const vehicle of data.vehicles) expect(vehicle.status === 'on_trip', vehicle.code).toBe(busy.has(vehicle.id));
    for (const driver of data.drivers) expect(driver.status === 'on_trip', driver.code).toBe(busy.has(driver.id));

    // Delivered trips: proof of delivery on each (the signature image on the latest ones only), about 85–90% on time.
    const delivered = data.trips.filter((t) => t.status === 'delivered');
    expect(delivered.every((t) => t.pod && t.pod.receiverName_ar && t.pod.receiverName_en && t.pod.receiverId && t.deliveredAt === t.pod.receivedAt)).toBe(true);
    expect(delivered.every((t) => t.pod!.signature === null || t.pod!.signature.startsWith('data:image/'))).toBe(true);
    const lastWeek = delivered.filter((t) => Date.parse(t.pickupAt) >= now - 3 * DAY);
    expect(lastWeek.length).toBeGreaterThanOrEqual(5);
    expect(lastWeek.every((t) => t.pod!.signature)).toBe(true);
    const onTime = delivered.filter((t) => Date.parse(t.deliveredAt!) <= Date.parse(t.promisedDeliveryAt)).length;
    expect(onTime / delivered.length).toBeGreaterThanOrEqual(0.85);
    expect(onTime / delivered.length).toBeLessThanOrEqual(0.92);
    expect(delivered.length - onTime).toBeGreaterThanOrEqual(3);
    const corridor = (a: string, b: string) => data.trips.some((t) => (t.originId === a && t.destinationId === b) || (t.originId === b && t.destinationId === a));
    for (const [a, b] of [['muscat', 'sur'], ['sur', 'sohar'], ['muscat', 'sohar'], ['muscat', 'nizwa'], ['sohar', 'buraimi'], ['muscat', 'duqm'], ['muscat', 'salalah']]) {
      expect(corridor(a, b), `${a}–${b}`).toBe(true);
    }
    const borders = new Set(api.LOCATIONS.filter((l) => l.kind === 'border').map((l) => l.id));
    expect(data.trips.some((t) => t.originId === 'sohar' && borders.has(t.destinationId))).toBe(true);

    // Fuel: about 120 logs at 0.250–0.270 per litre; maintenance: about 26 jobs including tyres.
    expect(data.fuelLogs.length).toBeGreaterThanOrEqual(100);
    expect(data.fuelLogs.length).toBeLessThanOrEqual(140);
    for (const log of data.fuelLogs) {
      expect(log.cost / log.litres).toBeGreaterThanOrEqual(250);
      expect(log.cost / log.litres).toBeLessThanOrEqual(270);
    }
    expect(data.maintenanceJobs.length).toBeGreaterThanOrEqual(22);
    expect(data.maintenanceJobs.length).toBeLessThanOrEqual(30);
    expect(data.maintenanceJobs.some((j) => j.type === 'tires')).toBe(true);
    expect(api.fleetFuelEfficiency(data).alertVehicleIds).toHaveLength(1); // one truck with a clear efficiency drop

    // Invoices: 45–62 in the last three months; receivables current, 1–30, 31–60 and exactly one invoice beyond 90 days.
    const recent = data.invoices.filter((i) => daysLeft(i.date) >= -92);
    expect(recent.length).toBeGreaterThanOrEqual(45);
    expect(recent.length).toBeLessThanOrEqual(62);
    const open = data.invoices
      .map((i) => ({ pastDue: -daysLeft(i.dueDate), balance: i.totals.total - i.payments.reduce((s, p) => s + p.amount, 0) }))
      .filter((i) => i.balance > 0);
    expect(open.some((i) => i.pastDue <= 0)).toBe(true);
    expect(open.some((i) => i.pastDue >= 1 && i.pastDue <= 30)).toBe(true);
    expect(open.some((i) => i.pastDue >= 31 && i.pastDue <= 60)).toBe(true);
    expect(open.filter((i) => i.pastDue > 90)).toHaveLength(1);
    expect(delivered.filter((t) => !t.invoiceId && !t.contractId).length).toBeGreaterThanOrEqual(5); // several still un-invoiced

    // A dozen historical audit entries.
    const trail = app.audit.useAudit.getState().entries.filter((e) => e.workspace === 'logistics');
    expect(trail.length).toBeGreaterThanOrEqual(12);
    expect(trail.every((e) => ARABIC.test(e.summary_ar) && !ARABIC.test(e.summary_en))).toBe(true);
    expect(app.audit.verifyAuditChain().valid).toBe(true);
  });

  it('is bilingual in every field pair: Arabic script on the Arabic side only, and never one side alone', async () => {
    const { api } = await boot({ clear: true });
    const problems: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (Array.isArray(value)) return value.forEach((item, index) => walk(item, `${path}[${index}]`));
      if (!value || typeof value !== 'object') return;
      const record = value as Record<string, unknown>;
      for (const [key, child] of Object.entries(record)) {
        if (key.endsWith('_ar')) {
          const english = record[`${key.slice(0, -3)}_en`];
          if (typeof child !== 'string' || typeof english !== 'string') problems.push(`${path}.${key}: not a text pair`);
          else {
            if (!!child !== !!english) problems.push(`${path}.${key}: one side is empty`);
            if (child && !ARABIC.test(child)) problems.push(`${path}.${key}: no Arabic script`);
            if (ARABIC.test(english)) problems.push(`${path}.${key}: Arabic script on the English side`);
          }
        } else if (key.endsWith('_en')) {
          if (!(`${key.slice(0, -3)}_ar` in record)) problems.push(`${path}.${key}: no Arabic twin`);
        } else walk(child, `${path}.${key}`);
      }
    };
    const data = api.getLogistics();
    walk(data, 'data');
    walk(api.LOCATIONS, 'locations');
    expect(problems).toEqual([]);
    // Names that a screen always shows are never blank.
    for (const record of [...data.clients, ...data.vehicles, ...data.drivers]) expect(record.name_ar && record.name_en).toBeTruthy();
    for (const trip of data.trips) expect(trip.shipper.name_ar && trip.consignee.name_ar && trip.cargo.description_ar).toBeTruthy();
    for (const job of data.maintenanceJobs) expect(job.description_ar && job.vendor_ar).toBeTruthy();
    for (const log of data.fuelLogs) expect(log.station_ar).toBeTruthy();
    for (const contract of data.contracts) expect(contract.title_ar).toBeTruthy();
    for (const invoice of data.invoices) for (const line of invoice.lines) expect(line.description_ar).toBeTruthy();
  });

  it('dates everything relative to today, whatever the calendar says', async () => {
    const { api } = await boot({ clear: true });
    const offsets = (now: number) => {
      const { data } = api.buildLogisticsSeed(now);
      const today = omanDate(new Date(now).toISOString());
      const days = (date: string) => Math.round((Date.parse(`${date.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
      return {
        documents: data.vehicles.flatMap((v) => v.documents.map((d) => `${v.code}:${d.type}:${days(d.expiryDate)}`)),
        licences: data.drivers.map((d) => `${d.code}:${days(d.licenseExpiry)}:${d.idCardExpiry ? days(d.idCardExpiry) : ''}:${d.portPassExpiry ? days(d.portPassExpiry) : ''}`),
        pickups: data.trips.map((t) => days(omanDate(t.pickupAt))),
        deliveries: data.trips.map((t) => (t.deliveredAt ? days(omanDate(t.deliveredAt)) : null)),
        fuel: data.fuelLogs.map((l) => days(l.date)),
        jobs: data.maintenanceJobs.map((j) => days(j.date)),
        // Dates only: how many of a client's trips fall under its monthly contract depends on where the month starts.
        waybillInvoices: data.invoices.filter((i) => i.source === 'waybills').map((i) => `${days(i.date)}:${days(i.dueDate)}`),
        earliest: Math.min(...data.trips.map((t) => days(omanDate(t.createdAt)))),
        latest: Math.max(...data.trips.map((t) => days(omanDate(t.pickupAt)))),
      };
    };
    // Same hour of the day, 137 and 415 days apart, across a year end and a leap day.
    const reference = offsets(Date.UTC(2026, 9, 20, 9, 0, 0));
    expect(offsets(Date.UTC(2027, 2, 6, 9, 0, 0))).toEqual(reference);
    expect(offsets(Date.UTC(2028, 0, 9, 9, 0, 0))).toEqual(reference);
    expect(offsets(Date.UTC(2028, 1, 29, 9, 0, 0))).toEqual(reference);
    // History reaches back about five months for the oldest receivable and forward only to tomorrow's bookings.
    expect(reference.earliest).toBeGreaterThan(-160);
    expect(reference.latest).toBe(1);
    expect(reference.fuel.every((d) => d <= 0 && d >= -62)).toBe(true);
  });
});
