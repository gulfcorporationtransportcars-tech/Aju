import { describe, expect, it } from 'vitest';
import { useAudit, verifyAuditChain } from '@/core/audit';
import { addMonths, daysFromToday, minutesFromNow, monthKey, startOfMonth, todayISO } from '@/core/date';
import { useLedger } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import { useSettings } from '@/core/settings';
import {
  addFuelLog,
  addMaintenanceJob,
  advanceTrip,
  assignTrip,
  cancelMaintenanceJob,
  cancelTrip,
  completeMaintenanceJob,
  createContractInvoice,
  createInvoiceFromTrips,
  createTrip,
  dispatchTrip,
  getLogistics,
  invoiceBalance,
  isActiveTrip,
  isOpenTrip,
  LEDGER,
  LOCATIONS,
  receivablesAging,
  recordPayment,
  recordPod,
  removeFuelLog,
  renewDocument,
  renewDriverDocument,
  reversePayment,
  setDriverStatus,
  setVehicleStatus,
  uninvoicedDeliveredTrips,
  unassignTrip,
  updateTrip,
  updateTripCosts,
  validateLogisticsData,
  voidInvoice,
  type LogisticsData,
} from '..';
import { nonIntegerMoney, signIn } from './helpers';

/**
 * A long, deterministic, deliberately careless run of every action against the
 * seeded store — legal and illegal calls alike, with the VAT configuration
 * changing along the way. Whatever is accepted or refused, the state must stay
 * consistent, money must stay integer, the audit chain must verify and the
 * ledger must equal what the documents say.
 */
describe('state integrity under a long random run of actions', () => {
  it('keeps the data, the audit chain and the ledger consistent', { timeout: 120_000 }, () => {
    signIn('logistics_manager');
    const tools = seededTools(4242);
    const pick = <T>(items: readonly T[]): T | undefined => (items.length ? items[Math.floor(tools.rnd() * items.length)] : undefined);
    const money = () => tools.int(0, 400) * 250;
    const data = (): LogisticsData => getLogistics();

    const seededInvoices = new Map(data().invoices.map((i) => [i.id, i]));
    const seededTrips = new Set(data().trips.map((t) => t.id));
    const seededFuel = new Set(data().fuelLogs.map((l) => l.id));
    const ledgerAtStart = useLedger.getState().entries.length;
    const removedFuel: { number: string }[] = [];
    let accepted = 0;
    let refused = 0;
    const count = (result: { ok: boolean }) => (result.ok ? (accepted += 1) : (refused += 1));

    const cities = LOCATIONS.filter((l) => l.kind === 'city');
    const createRandomTrip = () => {
      const client = pick(data().clients)!;
      // Mostly ordinary city-to-city loads a rigid truck can take; sometimes anything at all.
      const ordinary = tools.chance(0.7);
      const origin = pick(ordinary ? cities : LOCATIONS)!;
      const destination = pick(ordinary ? cities : LOCATIONS)!;
      return createTrip({
        clientId: client.id,
        shipper: { name_en: 'Shipper', name_ar: 'الشاحن' },
        consignee: { name_en: 'Consignee', name_ar: 'المستلم' },
        originId: origin.id,
        destinationId: destination.id,
        cargo: {
          description_en: 'Mixed goods',
          description_ar: 'بضائع متنوعة',
          type: 'general',
          weightTons: ordinary ? tools.int(1, 8) + tools.int(0, 9) / 10 : tools.int(1, 34) + tools.int(0, 9) / 10,
        },
        pickupAt: minutesFromNow(tools.int(-300, 300)),
        promisedDeliveryAt: minutesFromNow(tools.int(301, 2000)),
        freightCharge: money() + 500,
        ...(tools.chance(0.3) ? { otherCosts: money() } : {}),
      });
    };
    /** Assign whatever is free to a booked trip and try to send it out. */
    const assignAndDispatch = () => {
      const trip = pick(data().trips.filter((t) => t.status === 'booked'));
      const truck = pick(data().vehicles.filter((v) => v.kind === 'truck' && v.status === 'available'));
      const driver = pick(data().drivers.filter((d) => d.status === 'available'));
      if (!trip || !truck || !driver) return;
      const trailer = truck.type === 'tractor_head' ? pick(data().vehicles.filter((v) => v.kind === 'trailer' && v.status === 'available')) : undefined;
      count(assignTrip(trip.id, { truckId: truck.id, trailerId: trailer?.id ?? null, driverId: driver.id }));
      return dispatchTrip(trip.id, { override: true });
    };
    const advance = () => {
      const trip = pick(data().trips.filter(isActiveTrip));
      const status = pick(['in_transit', 'in_transit', 'at_checkpoint', 'delivered', 'dispatched', 'booked'] as const)!;
      return trip ? advanceTrip(trip.id, status, { locationId: tools.chance(0.5) ? pick(LOCATIONS)!.id : null, note: 'checkpoint' }) : undefined;
    };
    const deliverOne = () => {
      const trip = pick(data().trips.filter(isActiveTrip));
      return trip ? recordPod(trip.id, { receiverName: 'Receiver', condition: pick(['good', 'damaged', 'shortage'] as const)! }) : undefined;
    };

    const actions: (() => { ok: boolean } | void)[] = [
      createRandomTrip,
      createRandomTrip,
      assignAndDispatch,
      assignAndDispatch,
      assignAndDispatch,
      advance,
      advance,
      deliverOne,
      deliverOne,
      () => {
        const client = pick(data().clients)!;
        const origin = pick(LOCATIONS)!;
        const destination = pick(LOCATIONS)!;
        return createTrip({
          clientId: client.id,
          shipper: { name_en: 'Shipper', name_ar: 'الشاحن' },
          consignee: { name_en: 'Consignee', name_ar: 'المستلم' },
          originId: origin.id,
          destinationId: destination.id,
          cargo: { description_en: 'Mixed goods', description_ar: 'بضائع متنوعة', type: 'general', weightTons: tools.int(1, 34) + tools.int(0, 9) / 10 },
          pickupAt: minutesFromNow(tools.int(-300, 300)),
          promisedDeliveryAt: minutesFromNow(tools.int(301, 2000)),
          freightCharge: money() + 500,
          ...(tools.chance(0.3) ? { otherCosts: money() } : {}),
        });
      },
      () => {
        const trip = pick(data().trips.filter((t) => t.status === 'booked'));
        const truck = pick(data().vehicles.filter((v) => v.kind === 'truck'));
        const driver = pick(data().drivers);
        if (!trip || !truck || !driver) return;
        const trailer = truck.type === 'tractor_head' || tools.chance(0.1) ? pick(data().vehicles.filter((v) => v.kind === 'trailer')) : undefined;
        return assignTrip(trip.id, { truckId: truck.id, trailerId: trailer?.id ?? null, driverId: driver.id });
      },
      () => {
        const trip = pick(data().trips.filter((t) => t.status === 'booked'));
        return trip ? dispatchTrip(trip.id, { override: tools.chance(0.7) }) : undefined;
      },
      () => {
        const trip = pick(data().trips.filter((t) => t.status === 'booked'));
        return trip && tools.chance(0.2) ? unassignTrip(trip.id) : undefined;
      },
      () => {
        const trip = pick(data().trips.filter(isActiveTrip));
        const status = pick(['in_transit', 'at_checkpoint', 'delivered', 'dispatched', 'booked'] as const)!;
        return trip ? advanceTrip(trip.id, status, { locationId: tools.chance(0.5) ? pick(LOCATIONS)!.id : null, note: 'checkpoint' }) : undefined;
      },
      () => {
        const trip = pick(data().trips.filter(isActiveTrip));
        return trip ? recordPod(trip.id, { receiverName: 'Receiver', condition: pick(['good', 'damaged', 'shortage'] as const)! }) : undefined;
      },
      () => {
        const trip = pick(data().trips.filter(isOpenTrip));
        return trip && tools.chance(0.25) ? cancelTrip(trip.id, 'Called off') : undefined;
      },
      () => {
        const trip = pick(data().trips);
        if (!trip) return;
        return updateTripCosts(trip.id, {
          ...(tools.chance(0.5) ? { freightCharge: money() } : {}),
          ...(tools.chance(0.6) ? { driverAllowance: money() } : {}),
          ...(tools.chance(0.6) ? { gateFees: money() } : {}),
          ...(tools.chance(0.6) ? { otherCosts: money() } : {}),
        });
      },
      () => {
        const trip = pick(data().trips);
        if (!trip) return;
        return updateTrip(trip.id, tools.chance(0.5) ? { notes: 'Call the consignee before arrival' } : { cargo: { weightTons: tools.int(1, 30) }, destinationId: pick(LOCATIONS)!.id });
      },
      () => {
        const truck = pick(data().vehicles);
        if (!truck) return;
        const litres = tools.int(40, 400);
        const trip = tools.chance(0.3) ? pick(data().trips.filter((t) => t.truckId === truck.id)) : undefined;
        return addFuelLog({
          vehicleId: truck.id,
          litres,
          cost: litres * tools.int(250, 270),
          odometerKm: truck.odometerKm + tools.int(-50, 900),
          fullTank: tools.chance(0.85),
          date: daysFromToday(-tools.int(0, 3)),
          ...(trip ? { tripId: trip.id } : {}),
        });
      },
      () => {
        const log = pick(data().fuelLogs);
        if (!log || !tools.chance(0.3)) return;
        const result = removeFuelLog(log.id, 'Entered twice');
        if (result.ok) removedFuel.push({ number: log.number });
        return result;
      },
      () => {
        const vehicle = pick(data().vehicles);
        return vehicle
          ? addMaintenanceJob({ vehicleId: vehicle.id, type: pick(['service', 'tires', 'repair', 'inspection', 'accident'] as const)!, description_en: 'Workshop job', labourCost: money(), partsCost: money(), vatable: tools.chance(0.6) })
          : undefined;
      },
      () => {
        const job = pick(data().maintenanceJobs.filter((j) => j.status === 'open'));
        if (!job) return;
        return tools.chance(0.8) ? completeMaintenanceJob(job.id, { partsCost: money() }) : cancelMaintenanceJob(job.id);
      },
      () => {
        const vehicle = pick(data().vehicles);
        return vehicle ? setVehicleStatus(vehicle.id, pick(['available', 'available', 'available', 'in_workshop', 'out_of_service', 'on_trip'] as const)!) : undefined;
      },
      () => {
        const driver = pick(data().drivers);
        return driver ? setDriverStatus(driver.id, pick(['available', 'available', 'on_leave', 'on_trip'] as const)!) : undefined;
      },
      () => {
        const vehicle = pick(data().vehicles);
        const document = vehicle ? pick(vehicle.documents) : undefined;
        return vehicle && document ? renewDocument(vehicle.id, document.id, { issueDate: todayISO(), expiryDate: daysFromToday(tools.int(-3, 400)) }) : undefined;
      },
      () => {
        const driver = pick(data().drivers);
        return driver ? renewDriverDocument(driver.id, pick(['driving_license', 'id_card', 'port_pass'] as const)!, { expiryDate: daysFromToday(tools.int(-3, 700)) }) : undefined;
      },
      () => {
        const client = pick(data().clients);
        if (!client) return;
        const candidates = tools.chance(0.8) ? uninvoicedDeliveredTrips(data(), client.id) : data().trips.filter((t) => t.clientId === client.id);
        const selection = candidates.filter(() => tools.chance(0.7)).map((t) => t.id);
        return createInvoiceFromTrips(client.id, selection);
      },
      () => {
        const contract = pick(data().contracts);
        return contract ? createContractInvoice(contract.id, monthKey(addMonths(startOfMonth(todayISO()), tools.int(-4, 1)))) : undefined;
      },
      () => {
        const invoice = pick(data().invoices);
        if (!invoice) return;
        const balance = invoiceBalance(invoice);
        const amount = tools.chance(0.15) ? balance + 1 : tools.chance(0.5) ? balance : Math.floor((balance * tools.rnd()) / 250) * 250;
        return recordPayment(invoice.id, { amount, method: pick(['cash', 'cheque', 'bank_transfer', 'card'] as const)! });
      },
      () => {
        const invoice = pick(data().invoices.filter((i) => i.payments.some((p) => !p.reversedAt)));
        const payment = invoice ? pick(invoice.payments) : undefined;
        return invoice && payment && tools.chance(0.4) ? reversePayment(invoice.id, payment.id, 'Returned by the bank') : undefined;
      },
      () => {
        const invoice = pick(data().invoices);
        return invoice && tools.chance(0.35) ? voidInvoice(invoice.id, 'Raised in error') : undefined;
      },
      () => {
        if (tools.chance(0.15)) useSettings.setState({ vatEnabled: tools.chance(0.8), vatRatePct: pick([5, 5, 7.5, 10, 0])! });
      },
    ];

    const auditAtStart = useAudit.getState().entries.length;
    const check = (step: number) => {
      expect(validateLogisticsData(data()), `after step ${step}`).toEqual([]);
      expect(nonIntegerMoney(data()), `after step ${step}`).toEqual([]);
    };

    for (let step = 1; step <= 1500; step++) {
      const result = pick(actions)!();
      if (result) count(result);
      if (step % 100 === 0) check(step);
    }
    check(1500);
    useSettings.setState({ vatEnabled: true, vatRatePct: 5 });

    // The run really exercised both paths.
    expect(accepted).toBeGreaterThan(300);
    expect(refused).toBeGreaterThan(200);
    // One audit entry per accepted action, nothing for a refusal, and the chain still verifies.
    expect(useAudit.getState().entries.length - auditAtStart).toBe(accepted);
    expect(verifyAuditChain().valid).toBe(true);

    const entries = useLedger.getState().entries;
    expect(entries.every((e) => Number.isInteger(e.amount) && Number.isInteger(e.vat))).toBe(true);
    const byRef = (ref: string) => entries.filter((e) => e.ref === ref);
    const total = (rows: typeof entries, field: 'amount' | 'vat', category?: string) =>
      rows.filter((e) => !category || e.category === category).reduce((sum, e) => sum + e[field], 0);

    // Invoices issued during the run: revenue and VAT in the ledger equal the document, and a void nets to zero.
    const issued = data().invoices.filter((i) => !seededInvoices.has(i.id));
    expect(issued.length).toBeGreaterThan(10);
    for (const invoice of issued) {
      const rows = byRef(invoice.number);
      const category = invoice.source === 'contract' ? LEDGER.CONTRACT : LEDGER.FREIGHT;
      expect(rows.every((e) => e.category === category && e.kind === 'revenue')).toBe(true);
      expect(total(rows, 'amount'), invoice.number).toBe(invoice.status === 'void' ? 0 : invoice.totals.taxable);
      expect(total(rows, 'vat'), invoice.number).toBe(invoice.status === 'void' ? 0 : invoice.totals.vat);
      expect(rows).toHaveLength(invoice.status === 'void' ? 2 : 1); // never posted twice
      expect(invoice.totals.total).toBe(invoice.totals.taxable + invoice.totals.vat);
    }
    expect(issued.some((i) => i.status === 'void')).toBe(true);
    expect(new Set(issued.map((i) => i.totals.ratePct)).size).toBeGreaterThan(1);

    // Trips delivered during the run: each cost category in the ledger equals the trip, whatever was edited since.
    const deliveredInRun = data().trips.filter((t) => t.status === 'delivered' && !seededTrips.has(t.id));
    for (const trip of deliveredInRun) {
      const rows = byRef(trip.waybillNo);
      expect(total(rows, 'amount', LEDGER.DRIVER_ALLOWANCE), trip.waybillNo).toBe(trip.costs.driverAllowance);
      expect(total(rows, 'amount', LEDGER.GATE_FEES), trip.waybillNo).toBe(trip.costs.gateFees);
      expect(total(rows, 'amount', LEDGER.TRIP_OTHER), trip.waybillNo).toBe(trip.costs.otherCosts);
      expect(total(rows, 'vat')).toBe(0);
    }
    // How many of the run's own trips get as far as a POD depends on how the random picks fall on the seeded
    // store (the more seeded trips, the more picks land on them); a couple of dozen is plenty to check the postings.
    expect(deliveredInRun.length).toBeGreaterThan(15);
    // Trips that never reached delivery posted nothing.
    for (const trip of data().trips.filter((t) => !seededTrips.has(t.id) && t.status !== 'delivered')) {
      expect(byRef(trip.waybillNo)).toEqual([]);
    }

    // Fuel logs recorded during the run are in the ledger at net + VAT; removed ones net to zero.
    for (const log of data().fuelLogs.filter((l) => !seededFuel.has(l.id))) {
      const rows = byRef(log.number);
      expect([total(rows, 'amount'), total(rows, 'vat')], log.number).toEqual([log.net, log.vat]);
      expect(log.net + log.vat).toBe(log.cost);
    }
    for (const { number } of removedFuel) {
      const rows = byRef(number);
      // Either the posting and its reversal, or (for a seeded log of an earlier month) a single credit.
      const net = total(rows, 'amount');
      expect(net <= 0, number).toBe(true);
      if (rows.length === 2) expect(net).toBe(0);
    }

    // Completed job cards: labour + parts once, with the VAT fixed at completion.
    for (const job of data().maintenanceJobs.filter((j) => j.status === 'completed' && byRef(j.number).length > 0)) {
      const rows = byRef(job.number);
      expect(rows).toHaveLength(1);
      expect([rows[0].amount, rows[0].vat, rows[0].category]).toEqual([job.labourCost + job.partsCost, job.vat, LEDGER.MAINTENANCE]);
    }
    for (const job of data().maintenanceJobs.filter((j) => j.status === 'open')) expect(byRef(job.number)).toEqual([]);

    // Revenue added to the ledger during the run = invoices issued and still valid − seeded invoices voided.
    const added = entries.slice(ledgerAtStart);
    const voidedSeeded = data().invoices.filter((i) => seededInvoices.has(i.id) && i.status === 'void');
    const liveIssued = issued.filter((i) => i.status !== 'void');
    for (const category of [LEDGER.FREIGHT, LEDGER.CONTRACT] as const) {
      const source = category === LEDGER.FREIGHT ? 'waybills' : 'contract';
      const expected =
        liveIssued.filter((i) => i.source === source).reduce((s, i) => s + i.totals.taxable, 0) -
        voidedSeeded.filter((i) => i.source === source).reduce((s, i) => s + i.totals.taxable, 0);
      expect(total(added, 'amount', category), category).toBe(expected);
    }

    // Receivables still add up invoice by invoice, and payments never exceed an invoice.
    const aging = receivablesAging(data());
    expect(aging.totals.total).toBe(data().invoices.reduce((sum, invoice) => sum + invoiceBalance(invoice), 0));
    expect(aging.totals.total).toBe(aging.totals.current + aging.totals.overdue);
    for (const invoice of data().invoices) {
      expect(invoiceBalance(invoice)).toBeGreaterThanOrEqual(0);
      if (invoice.status === 'paid') expect(invoiceBalance(invoice)).toBe(0);
    }

    // The whole state survives a JSON round trip (what persistence stores).
    expect(JSON.parse(JSON.stringify(data()))).toEqual(data());
  });
});
