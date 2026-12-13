import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GENESIS_HASH, useAudit, verifyAuditChain } from '@/core/audit';
import { addMonths, endOfMonth, fiscalYearOf, monthKey, startOfMonth, todayISO, toOmanDate } from '@/core/date';
import { filterLedger, profitAndLoss, seedLedgerOnce, totalsByCategory, useLedger } from '@/core/ledger';
import { omr } from '@/core/money';
import { peekDocNumber, useNumbering } from '@/core/numbering';
import { useSettings } from '@/core/settings';
import {
  addFuelLog,
  assignmentIssues,
  assignTrip,
  buildLogisticsSeed,
  clientBalance,
  completeMaintenanceJob,
  complianceDocuments,
  contractMonths,
  corridorOf,
  createContractInvoice,
  createInvoiceFromTrips,
  dashboardKpis,
  delayedTrips,
  dispatchReadiness,
  dispatchTrip,
  documentPostings,
  expiringDocuments,
  fleetFuelEfficiency,
  fleetUtilization,
  getLocation,
  getLogistics,
  invoiceBalance,
  invoiceDaysPastDue,
  LEDGER,
  logisticsBaselineLedger,
  logisticsCurrentMonthLedger,
  onTimeDeliveryRate,
  receivablesAging,
  recordPayment,
  recordPod,
  tripMargins,
  tripStatusCounts,
  uninvoicedDeliveredTrips,
  useLogistics,
  validateLogisticsData,
  vehicleServiceDue,
  voidInvoice,
  ALL_TIME,
  type LogisticsData,
} from '..';
import { ledgerByRef, must, nonIntegerMoney, signIn, signOut } from './helpers';

// Captured before any test touches the stores: the state the app boots with.
const bootData = getLogistics();
const bootLedger = useLedger.getState();
const bootAudit = useAudit.getState();
const bootCounters = { ...useNumbering.getState().counters };

const ARABIC = /[؀-ۿ]/;
const DAY = 86_400_000;

/** Every `<field>_ar` / `<field>_en` pair in the data that is half-filled or in the wrong script. */
function bilingualProblems(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => bilingualProblems(item, `${path}[${index}]`));
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  const problems: string[] = [];
  for (const [key, child] of Object.entries(record)) {
    const childPath = path ? `${path}.${key}` : key;
    if (key.endsWith('_ar') && typeof child === 'string') {
      const english = record[`${key.slice(0, -3)}_en`];
      if (typeof english !== 'string') problems.push(`${childPath}: no English twin`);
      else if (!!child !== !!english) problems.push(`${childPath}: only one language filled`);
      if (child && !ARABIC.test(child)) problems.push(`${childPath}: no Arabic script in "${child}"`);
      if (typeof english === 'string' && ARABIC.test(english)) problems.push(`${childPath}: Arabic script in the English field "${english}"`);
    } else {
      problems.push(...bilingualProblems(child, childPath));
    }
  }
  return problems;
}

const statusOf = (data: LogisticsData, code: string) => data.vehicles.find((v) => v.code === code)!.status;

describe('buildLogisticsSeed', () => {
  const now = Date.now();
  const today = toOmanDate(now);
  const { data, sequences, auditEvents } = buildLogisticsSeed(now);

  it('passes its own integrity validation', () => {
    expect(validateLogisticsData(data)).toEqual([]);
    expect(nonIntegerMoney(data)).toEqual([]);
  });

  it('is deterministic for a given moment', () => {
    expect(buildLogisticsSeed(now)).toEqual({ data, sequences, auditEvents });
  });

  it('has the fleet, the drivers and the clients of the brief', () => {
    const trucks = data.vehicles.filter((v) => v.kind === 'truck');
    const trailers = data.vehicles.filter((v) => v.kind === 'trailer');
    expect(trucks.length).toBeGreaterThanOrEqual(9);
    expect(trucks.length).toBeLessThanOrEqual(10);
    expect(trailers.length).toBeGreaterThanOrEqual(4);
    expect(trailers.length).toBeLessThanOrEqual(5);
    for (const vehicle of data.vehicles) {
      expect(vehicle.plate_en).toMatch(/^\d{4} [A-Z]{2}$/);
      expect(vehicle.plate_ar).toMatch(/^\d{4} [؀-ۿ] [؀-ۿ]$/);
      expect(vehicle.plate_ar.slice(0, 4)).toBe(vehicle.plate_en.slice(0, 4));
      expect(vehicle.capacityTons).toBeGreaterThan(0);
      expect(vehicle.documents.some((d) => d.type === 'mulkiya')).toBe(true);
    }
    expect(new Set(trucks.map((t) => t.make)).size).toBeGreaterThanOrEqual(5);
    expect(trucks.every((t) => t.serviceIntervalKm > 0 && t.odometerKm > 100_000 && t.defaultDriverId)).toBe(true);

    expect(data.drivers.length).toBeGreaterThanOrEqual(10);
    expect(data.drivers.length).toBeLessThanOrEqual(11);
    const nationalities = new Set(data.drivers.map((d) => d.nationality));
    expect(nationalities.has('OM')).toBe(true);
    expect(nationalities.size).toBeGreaterThanOrEqual(3);

    expect(data.clients.length).toBeGreaterThanOrEqual(8);
    expect(data.clients.length).toBeLessThanOrEqual(9);
    expect(new Set(data.clients.map((c) => c.paymentTermsDays))).toEqual(new Set([30, 45, 60]));
    expect(data.clients.every((c) => /^\d{7}$/.test(c.cr) && /^OM\d{10}$/.test(c.vatin) && c.creditLimit > 0)).toBe(true);
  });

  it('spreads document expiries: expired, within 7 days, within 30 days, valid', () => {
    const documents = complianceDocuments(data, today);
    const count = (kind: 'vehicle' | 'driver', status: string) => documents.filter((d) => d.ownerKind === kind && d.expiryStatus === status).length;
    expect(count('vehicle', 'expired')).toBeGreaterThanOrEqual(1);
    expect(count('vehicle', 'critical')).toBeGreaterThanOrEqual(2);
    expect(count('vehicle', 'warning')).toBeGreaterThanOrEqual(3);
    expect(count('vehicle', 'ok')).toBeGreaterThanOrEqual(15);
    const licences = documents.filter((d) => d.docType === 'driving_license');
    expect(licences).toHaveLength(data.drivers.length);
    // Licences are spread the same way as the vehicle documents: one expired, two within 7 days, three within 30.
    expect(licences.filter((d) => d.expiryStatus === 'expired')).toHaveLength(1);
    expect(licences.filter((d) => d.expiryStatus === 'critical')).toHaveLength(2);
    expect(licences.filter((d) => d.expiryStatus === 'warning')).toHaveLength(3);
    expect(licences.filter((d) => d.expiryStatus === 'ok').length).toBeGreaterThanOrEqual(5);
    // The alert list is one flat list, soonest expiry first.
    const alerts = expiringDocuments(data, 30, today);
    expect(alerts.map((a) => a.expiryDate)).toEqual([...alerts.map((a) => a.expiryDate)].sort());
    expect(alerts.some((a) => a.ownerKind === 'vehicle') && alerts.some((a) => a.ownerKind === 'driver')).toBe(true);
    expect(alerts.every((a) => a.daysLeft <= 30)).toBe(true);
  });

  it('has one truck overdue for service and one in the workshop', () => {
    const due = vehicleServiceDue(data);
    expect(due.filter((d) => d.status === 'overdue')).toHaveLength(1);
    const inWorkshop = data.vehicles.filter((v) => v.status === 'in_workshop');
    expect(inWorkshop).toHaveLength(1);
    const openJobs = data.maintenanceJobs.filter((j) => j.status === 'open');
    expect(openJobs.map((j) => j.vehicleId)).toEqual([inWorkshop[0].id]);
    // A month of job cards for a fleet covering more than 100,000 km in it.
    expect(data.maintenanceJobs.length).toBeGreaterThanOrEqual(22);
    expect(data.maintenanceJobs.length).toBeLessThanOrEqual(30);
    expect(data.maintenanceJobs.filter((j) => j.type === 'tires').length).toBeGreaterThanOrEqual(3);
    expect(new Set(data.maintenanceJobs.map((j) => j.type)).size).toBe(5);
  });

  it('has a month of trips at the scale of the ledger baseline (180–215 waybills) on the corridors of the brief', () => {
    expect(data.trips.length).toBeGreaterThanOrEqual(180);
    expect(data.trips.length).toBeLessThanOrEqual(215);
    // All but the waybills behind the invoices carried over were booked within the last five weeks.
    const recent = data.trips.filter((t) => Date.parse(t.createdAt) >= now - 34 * DAY);
    expect(recent.length).toBeGreaterThanOrEqual(170);
    expect(data.trips.length - recent.length).toBeGreaterThanOrEqual(8);
    expect(data.trips.length - recent.length).toBeLessThanOrEqual(14);
    for (const trip of data.trips) {
      expect(Date.parse(trip.createdAt)).toBeLessThanOrEqual(now);
      expect(Date.parse(trip.createdAt)).toBeGreaterThan(now - 160 * DAY);
      for (const event of trip.statusHistory) expect(Date.parse(event.at)).toBeLessThanOrEqual(now);
    }
    const corridors = new Set(data.trips.map((t) => corridorOf(t.originId, t.destinationId).key));
    for (const [a, b] of [
      ['muscat', 'sur'],
      ['sur', 'sohar'],
      ['muscat', 'sohar'],
      ['muscat', 'nizwa'],
      ['sohar', 'buraimi'],
      ['muscat', 'duqm'],
      ['muscat', 'salalah'],
    ]) {
      expect(corridors.has(corridorOf(a, b).key), `${a}–${b}`).toBe(true);
    }
    expect(data.trips.some((t) => t.originId === 'sohar' && getLocation(t.destinationId)!.kind === 'border')).toBe(true);
    expect(new Set(data.trips.map((t) => t.cargo.type)).size).toBeGreaterThanOrEqual(6);
  });

  it('is mostly delivered on time with proof of delivery, a few late', () => {
    const delivered = data.trips.filter((t) => t.status === 'delivered');
    expect(delivered.length).toBeGreaterThanOrEqual(170);
    const rate = onTimeDeliveryRate(data, ALL_TIME);
    expect(rate.ratePct!).toBeGreaterThanOrEqual(85);
    expect(rate.ratePct!).toBeLessThanOrEqual(92);
    expect(rate.late).toBeGreaterThanOrEqual(3);
    for (const trip of delivered) {
      expect(trip.pod!.receiverName_en.length).toBeGreaterThan(3);
      expect(trip.pod!.receivedAt).toBe(trip.deliveredAt);
      // The PODs of the last few days carry the receiver's signature; older ones are stored without the image.
      if (trip.pod!.signature !== null) {
        expect(trip.pod!.signature.startsWith('data:image/')).toBe(true);
        expect(trip.pod!.signature.length).toBeLessThan(700); // a tiny placeholder stroke
      }
    }
    const signed = delivered.filter((t) => t.pod!.signature);
    expect(signed.length).toBeGreaterThanOrEqual(8);
    expect(signed.length).toBeLessThanOrEqual(30);
    const latestSigned = [...delivered].sort((a, b) => b.deliveredAt!.localeCompare(a.deliveredAt!)).slice(0, 8);
    expect(latestSigned.every((t) => t.pod!.signature)).toBe(true);
    expect(delivered.some((t) => t.pod!.condition !== 'good')).toBe(true);
  });

  it('prices freight consistently with distance and weight', () => {
    const spot = data.trips.filter((t) => !t.contractId && t.status !== 'cancelled');
    for (const trip of spot) {
      expect(trip.freightCharge % 500).toBe(0);
      expect(trip.freightCharge).toBeGreaterThanOrEqual(omr(60));
      expect(trip.freightCharge).toBeLessThanOrEqual(omr(700));
      const truck = data.vehicles.find((v) => v.id === trip.truckId);
      const trailer = data.vehicles.find((v) => v.id === trip.trailerId);
      if (truck) expect(trip.cargo.weightTons).toBeLessThanOrEqual(trailer ? Math.min(truck.capacityTons, trailer.capacityTons) : truck.capacityTons);
    }
    // On one truck's tariff, a longer run never costs less than a much shorter one.
    const byTruck = new Map<string, typeof spot>();
    for (const trip of spot) if (trip.truckId) byTruck.set(trip.truckId, [...(byTruck.get(trip.truckId) ?? []), trip]);
    for (const trips of byTruck.values()) {
      for (const a of trips) {
        for (const b of trips) {
          if (a.distanceKm > b.distanceKm * 1.5 && getLocation(b.destinationId)!.kind !== 'border') {
            expect(a.freightCharge, `${a.waybillNo} vs ${b.waybillNo}`).toBeGreaterThan(b.freightCharge);
          }
        }
      }
    }
    expect(data.trips.filter((t) => t.contractId).every((t) => t.freightCharge === 0)).toBe(true);
    expect(data.trips.filter((t) => t.contractId).length).toBeGreaterThanOrEqual(4);
  });

  it("puts today's board in the states the product demonstrates", () => {
    const counts = tripStatusCounts(data);
    expect(counts.booked).toBe(2);
    expect(counts.dispatched).toBe(2);
    expect(counts.in_transit).toBeGreaterThanOrEqual(3);
    expect(counts.in_transit).toBeLessThanOrEqual(4);
    expect(counts.at_checkpoint).toBeGreaterThanOrEqual(1);
    expect(counts.at_checkpoint).toBeLessThanOrEqual(2);
    expect(counts.cancelled).toBeGreaterThanOrEqual(2);
    expect(delayedTrips(data, now).length).toBeGreaterThanOrEqual(1);
    expect(delayedTrips(data, now).every((t) => t.status === 'in_transit')).toBe(true);
    expect(fleetUtilization(data)).toMatchObject({ onTrip: 7, inService: 10, pct: 70 });

    // One booked waybill is assigned and ready to dispatch; the other still needs a truck.
    const booked = data.trips.filter((t) => t.status === 'booked');
    const ready = booked.find((t) => t.truckId)!;
    const open = booked.find((t) => !t.truckId)!;
    expect(dispatchReadiness(data, ready, today)).toMatchObject({ ready: true, issues: [] });
    expect(dispatchReadiness(data, open, today).blocking.map((i) => i.code)).toEqual(['truck_required', 'driver_required']);

    // A truck with an expired Mulkiya and a driver with an expired licence are standing by to demonstrate the refusals.
    expect(statusOf(data, 'TR-09')).toBe('available');
    const tr09 = data.vehicles.find((v) => v.code === 'TR-09')!;
    const expiredDriver = data.drivers.find((d) => d.licenseExpiry < today)!;
    expect(expiredDriver.status).toBe('available');
    expect(assignmentIssues(data, ready, { truckId: tr09.id, trailerId: null, driverId: ready.driverId }, today).map((i) => i.code)).toContain('mulkiya_expired');
    expect(assignmentIssues(data, ready, { truckId: ready.truckId, trailerId: null, driverId: expiredDriver.id }, today).map((i) => i.code)).toEqual(['license_expired']);

    // Every trip on the road was dispatchable under the rules (leaving aside that its own resources are now busy) …
    const busy = new Set(['truck_unavailable', 'trailer_unavailable', 'driver_busy']);
    for (const trip of data.trips.filter((t) => ['dispatched', 'in_transit', 'at_checkpoint'].includes(t.status))) {
      const issues = assignmentIssues(data, trip, trip, today).filter((i) => !busy.has(i.code));
      expect(issues.map((i) => i.code), trip.waybillNo).toEqual(trip.dispatchOverride ? trip.dispatchOverride.issues : []);
    }
    // … and exactly one is on the road under a manager override for an expired Duqm gate pass.
    const overridden = data.trips.filter((t) => t.dispatchOverride);
    expect(overridden).toHaveLength(1);
    expect(overridden[0]).toMatchObject({ destinationId: 'duqm', status: 'in_transit', dispatchOverride: { by: 'LG-1001', issues: ['gate_pass_expired'] } });
    expect(data.drivers.filter((d) => d.status === 'on_leave')).toHaveLength(1);
  });

  it('has about 120 fuel logs at realistic prices and consumption, with one truck raising an alert', () => {
    expect(data.fuelLogs.length).toBeGreaterThanOrEqual(100);
    expect(data.fuelLogs.length).toBeLessThanOrEqual(140);
    for (const log of data.fuelLogs) {
      const perLitre = log.cost / log.litres;
      expect(perLitre).toBeGreaterThanOrEqual(250);
      expect(perLitre).toBeLessThanOrEqual(270);
      expect(log.date <= today).toBe(true);
    }
    const fleet = fleetFuelEfficiency(data);
    expect(fleet.alertVehicleIds).toHaveLength(1);
    for (const vehicle of fleet.vehicles) {
      expect(vehicle.fills.length).toBeGreaterThanOrEqual(4);
      const normal = vehicle.fills.filter((f) => f.kmPerLitre !== null && !f.alert).map((f) => f.kmPerLitre!);
      expect(Math.min(...normal)).toBeGreaterThanOrEqual(2.5);
      expect(Math.max(...normal)).toBeLessThanOrEqual(3.7);
    }
    const alerting = fleet.vehicles.find((v) => v.hasActiveAlert)!;
    expect(alerting.alerts.length).toBeGreaterThanOrEqual(2);
    expect(alerting.latest!.dropPct!).toBeGreaterThan(15);
    expect(data.fuelLogs.some((l) => !l.fullTank)).toBe(true);
    // Linked fills give real fuel costs on the longer trips; the rest are estimated.
    const margins = tripMargins(data, data.trips, today);
    const sources = data.trips.filter((t) => t.status === 'delivered').map((t) => margins.get(t.id)!.fuelSource);
    expect(sources.filter((s) => s === 'actual').length).toBeGreaterThanOrEqual(20);
    expect(sources.filter((s) => s === 'estimate').length).toBeGreaterThanOrEqual(5);
    for (const trip of data.trips.filter((t) => t.status === 'delivered' && !t.contractId)) {
      const margin = margins.get(trip.id)!;
      expect(margin.margin, trip.waybillNo).toBeGreaterThan(0);
      expect(margin.marginPct!).toBeLessThan(90);
    }
  });

  it('has two monthly contracts, one with the current month still to invoice', () => {
    expect(data.contracts).toHaveLength(2);
    const [a, b] = data.contracts;
    const month = monthKey(today);
    expect(a.invoicedMonths).toContain(month);
    expect(contractMonths(data, b, today).find((m) => m.month === month)!.state).toBe('billable');
    expect(a.vehicleIds.length + b.vehicleIds.length).toBeGreaterThanOrEqual(3);
    expect(a.monthlyRate + b.monthlyRate).toBe(omr(6500));
  });

  it('has 45–62 invoices over three months with a meaningful receivables spread', () => {
    const recent = data.invoices.filter((i) => i.date >= toOmanDate(now - 92 * DAY));
    expect(recent.length).toBeGreaterThanOrEqual(45);
    expect(recent.length).toBeLessThanOrEqual(62);
    expect(new Set(data.invoices.map((i) => i.status))).toEqual(new Set(['unpaid', 'partially_paid', 'paid']));
    expect(new Set(data.invoices.map((i) => i.source))).toEqual(new Set(['waybills', 'contract']));
    for (const invoice of data.invoices) {
      expect(invoice.totals.ratePct).toBe(5);
      expect(invoice.totals.vat).toBe(Math.round(invoice.totals.taxable * 0.05));
      expect(invoice.totals.total).toBe(invoice.totals.taxable + invoice.totals.vat);
    }
    const aging = receivablesAging(data, today);
    expect(aging.totals.current).toBeGreaterThan(0);
    expect(aging.totals.d1_30).toBeGreaterThan(0);
    expect(aging.totals.d31_60).toBeGreaterThan(0);
    expect(aging.totals.d90_plus).toBeGreaterThan(0);
    expect(data.invoices.filter((i) => invoiceBalance(i) > 0 && invoiceDaysPastDue(i, today) > 90)).toHaveLength(1);
    expect(aging.totals.total).toBe(data.invoices.reduce((sum, i) => sum + invoiceBalance(i), 0));
    // The slow payer is over its credit limit.
    expect(data.clients.filter((c) => clientBalance(data, c.id, today).overLimit)).toHaveLength(1);
    // Several deliveries are still waiting to be invoiced.
    expect(uninvoicedDeliveredTrips(data).length).toBeGreaterThanOrEqual(5);
  });

  it('is bilingual throughout: Arabic in the Arabic fields, none in the English ones', () => {
    expect(bilingualProblems(data)).toEqual([]);
    expect(bilingualProblems(auditEvents.map((e) => ({ summary_ar: e.summary.ar, summary_en: e.summary.en })))).toEqual([]);
    for (const client of data.clients) expect(client.name_ar && client.contactName_ar && client.address_ar).toBeTruthy();
  });

  it('keeps the persisted state small and the tracking codes unguessable', () => {
    expect(JSON.stringify(data).length).toBeLessThan(650_000);
    expect(JSON.parse(JSON.stringify(data))).toEqual(data); // nothing that JSON would drop or change
    const codes = data.trips.map((t) => t.trackingCode);
    expect(new Set(codes).size).toBe(codes.length);
    for (const trip of data.trips) expect(trip.trackingCode).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
  });

  it('numbers documents without gaps and reports where each sequence ended', () => {
    const numbered: [string, string[]][] = [
      ['WB', data.trips.map((t) => t.waybillNo)],
      ['FL', data.fuelLogs.map((l) => l.number)],
      ['MJ', data.maintenanceJobs.map((j) => j.number)],
      ['FINV', data.invoices.map((i) => i.number)],
      ['RCPT', data.invoices.flatMap((i) => i.payments.map((p) => p.receiptNo))],
      ['CTR', data.contracts.map((c) => c.number)],
    ];
    for (const [prefix, numbers] of numbered) {
      const byYear = new Map<number, number[]>();
      for (const number of numbers) {
        const match = new RegExp(`^${prefix}-(\\d{4})-(\\d{5})$`).exec(number);
        expect(match, number).not.toBeNull();
        const year = Number(match![1]);
        byYear.set(year, [...(byYear.get(year) ?? []), Number(match![2])]);
      }
      for (const [year, seqs] of byYear) {
        seqs.sort((x, y) => x - y);
        expect(seqs, `${prefix}-${year}`).toEqual(Array.from({ length: seqs.length }, (_, i) => seqs[0] + i));
        expect(sequences).toContainEqual({ prefix, year, seq: seqs[seqs.length - 1] });
      }
    }
    expect(auditEvents.length).toBeGreaterThanOrEqual(12);
    expect(auditEvents.every((e) => e.at! <= new Date(now).toISOString() && e.workspace === 'logistics' && e.actor)).toBe(true);
  });
});

describe('the seed on any date', () => {
  const reference = buildLogisticsSeed(Date.UTC(2026, 5, 15, 6, 0, 0));
  const moments: [string, number][] = [
    ['New Year morning', Date.UTC(2027, 0, 1, 3, 0, 0)],
    ['second week of January', Date.UTC(2027, 0, 9, 11, 30, 0)],
    ['last second of January (Oman time)', Date.UTC(2027, 0, 31, 19, 59, 59)],
    ['first second of March (Oman time)', Date.UTC(2027, 1, 28, 20, 0, 1)],
    ['leap day', Date.UTC(2028, 1, 29, 8, 0, 0)],
    ['New Year’s Eve', Date.UTC(2026, 11, 31, 12, 0, 0)],
    ['just after midnight in July', Date.UTC(2027, 6, 9, 20, 5, 0)],
  ];

  it.each(moments)('is complete and consistent on %s', (_label, now) => {
    const today = toOmanDate(now);
    const { data, sequences } = buildLogisticsSeed(now);
    expect(validateLogisticsData(data)).toEqual([]);
    expect(nonIntegerMoney(data)).toEqual([]);

    // The same scenario regardless of the calendar: only dates move.
    expect(data.trips).toHaveLength(reference.data.trips.length);
    expect(data.fuelLogs).toHaveLength(reference.data.fuelLogs.length);
    expect(data.invoices).toHaveLength(reference.data.invoices.length);
    expect(data.maintenanceJobs).toHaveLength(reference.data.maintenanceJobs.length);
    expect(tripStatusCounts(data)).toEqual(tripStatusCounts(reference.data));
    expect(data.trips.map((t) => [t.originId, t.destinationId, t.truckId, t.cargo.weightTons])).toEqual(
      reference.data.trips.map((t) => [t.originId, t.destinationId, t.truckId, t.cargo.weightTons]),
    );
    expect(delayedTrips(data, now)).toHaveLength(1);
    expect(expiringDocuments(data, 30, today)).toHaveLength(expiringDocuments(reference.data, 30, '2026-06-15').length);

    // Nothing is dated in the future, and document numbers carry the right fiscal year.
    for (const trip of data.trips) {
      expect(Date.parse(trip.createdAt)).toBeLessThanOrEqual(now);
      expect(trip.waybillNo.slice(3, 7)).toBe(String(fiscalYearOf(trip.createdAt)));
    }
    for (const invoice of data.invoices) {
      expect(invoice.date <= today).toBe(true);
      expect(invoice.number.slice(5, 9)).toBe(invoice.date.slice(0, 4));
      for (const payment of invoice.payments) expect(payment.date >= invoice.date && payment.date <= today).toBe(true);
    }
    for (const log of data.fuelLogs) expect(log.date <= today && log.number.slice(3, 7) === log.date.slice(0, 4)).toBe(true);
    for (const job of data.maintenanceJobs) expect(job.date <= today).toBe(true);
    expect(sequences.every((s) => s.year === fiscalYearOf(today) || s.year === fiscalYearOf(today) - 1)).toBe(true);
    expect(sequences.filter((s) => s.prefix === 'WB').some((s) => s.year === fiscalYearOf(today))).toBe(true);

    const aging = receivablesAging(data, today);
    expect(aging.totals.d90_plus).toBeGreaterThan(0);
    expect(aging.totals.d31_60).toBeGreaterThan(0);
    expect(aging.totals.d1_30).toBeGreaterThan(0);
    expect(contractMonths(data, data.contracts[1], today).find((m) => m.month === monthKey(today))!.state).toBe('billable');

    // The current month's ledger is exactly what this month's documents imply, plus pro-rated overheads.
    const postings = logisticsCurrentMonthLedger(data, now);
    const from = startOfMonth(today);
    expect(postings.every((p) => p.date! >= from && p.date! <= today && Number.isInteger(p.amount) && p.amount > 0)).toBe(true);
    const sum = (category: string) => postings.filter((p) => p.category === category).reduce((s, p) => s + p.amount, 0);
    const invoiced = (source: string) =>
      data.invoices.filter((i) => i.source === source && i.date >= from).reduce((s, i) => s + i.totals.taxable, 0);
    expect(sum(LEDGER.FREIGHT)).toBe(invoiced('waybills'));
    expect(sum(LEDGER.CONTRACT)).toBe(invoiced('contract'));
    expect(sum(LEDGER.CONTRACT)).toBe(omr(3400));
    expect(sum(LEDGER.FUEL)).toBe(data.fuelLogs.filter((l) => l.date >= from).reduce((s, l) => s + l.net, 0));
    const elapsed = Number(today.slice(8, 10));
    const daysInMonth = Number(endOfMonth(today).slice(8, 10));
    expect(sum(LEDGER.SALARIES)).toBe(Math.round((omr(7800) * elapsed) / daysInMonth));
    expect(sum(LEDGER.DEPRECIATION)).toBe(Math.round((omr(3000) * elapsed) / daysInMonth));
  });
});

describe('the store as it boots', () => {
  it('starts from the seed and passes validation', () => {
    expect(validateLogisticsData(bootData)).toEqual([]);
    expect(bootData.trips.length).toBeGreaterThanOrEqual(180);
    expect(bootData.invoices.length).toBeGreaterThanOrEqual(45);
    expect(Object.keys(bootData).sort()).toEqual(['clients', 'contracts', 'drivers', 'fuelLogs', 'invoices', 'maintenanceJobs', 'trips', 'vehicles']);
  });

  it('seeds a 23-month ledger baseline at the magnitudes of the brief', () => {
    expect(bootLedger.seededKeys).toEqual(expect.arrayContaining(['logistics-baseline', 'logistics-current']));
    const baseline = bootLedger.entries.filter((e) => e.sector === 'logistics' && e.source === 'baseline');
    const thisMonth = startOfMonth(todayISO());
    expect(new Set(baseline.map((e) => e.date.slice(0, 7))).size).toBe(23);
    expect(baseline.every((e) => e.date < thisMonth && Number.isInteger(e.amount) && Number.isInteger(e.vat))).toBe(true);
    expect(baseline).toHaveLength(23 * 10);
    const lastMonth = monthKey(addMonths(thisMonth, -1));
    const amount = (category: string) => baseline.find((e) => e.category === category && e.date.startsWith(lastMonth))!.amount;
    const near = (value: number, target: number, tolerance: number) => {
      expect(value).toBeGreaterThanOrEqual(target * (1 - tolerance));
      expect(value).toBeLessThanOrEqual(target * (1 + tolerance));
    };
    near(amount(LEDGER.FREIGHT), omr(38000), 0.16);
    near(amount(LEDGER.CONTRACT), omr(6500), 0.05);
    near(amount(LEDGER.FUEL), omr(11500), 0.14);
    near(amount(LEDGER.DRIVER_ALLOWANCE), omr(3200), 0.14);
    near(amount(LEDGER.GATE_FEES), omr(1400), 0.16);
    near(amount(LEDGER.MAINTENANCE), omr(3600), 0.15);
    near(amount(LEDGER.SALARIES), omr(7800), 0.04);
    near(amount(LEDGER.INSURANCE_REGISTRATION), omr(1500), 0.05);
    near(amount(LEDGER.DEPRECIATION), omr(3000), 0.02);
    near(amount(LEDGER.ADMIN), omr(1200), 0.1);
    // Every baseline month is profitable and revenue carries 5% output VAT.
    const pnl = profitAndLoss(baseline, { from: `${lastMonth}-01`, to: endOfMonth(`${lastMonth}-01`) });
    expect(pnl.netProfit).toBeGreaterThan(0);
    expect(pnl.outputVat).toBe(Math.round(amount(LEDGER.FREIGHT) * 0.05) + Math.round(amount(LEDGER.CONTRACT) * 0.05));
  });

  it("derives the current month's ledger from the seeded documents", () => {
    const today = todayISO();
    const period = { from: startOfMonth(today), to: today };
    const ledgerRows = totalsByCategory(filterLedger(bootLedger.entries, { sector: 'logistics', ...period }));
    const expected = documentPostings(bootData, period);
    const expectedAmount = (category: string) => expected.filter((p) => p.category === category).reduce((s, p) => s + p.amount, 0);
    const expectedVat = (category: string) => expected.filter((p) => p.category === category).reduce((s, p) => s + (p.vat ?? 0), 0);
    for (const category of [LEDGER.FREIGHT, LEDGER.CONTRACT, LEDGER.FUEL, LEDGER.MAINTENANCE, LEDGER.DRIVER_ALLOWANCE, LEDGER.GATE_FEES, LEDGER.TRIP_OTHER]) {
      const row = ledgerRows.find((r) => r.code === category);
      expect(row?.amount ?? 0, category).toBe(expectedAmount(category));
      expect(row?.vat ?? 0, category).toBe(expectedVat(category));
    }
    // Each seeded document of the month is in the ledger once, under its own number.
    for (const invoice of bootData.invoices.filter((i) => i.date >= period.from)) {
      const rows = bootLedger.entries.filter((e) => e.ref === invoice.number);
      expect(rows.map((e) => [e.amount, e.vat])).toEqual([[invoice.totals.taxable, invoice.totals.vat]]);
    }
    for (const log of bootData.fuelLogs.filter((l) => l.date >= period.from)) {
      expect(bootLedger.entries.filter((e) => e.ref === log.number).map((e) => [e.amount, e.vat])).toEqual([[log.net, log.vat]]);
    }
    // Documents of earlier months are covered by the monthly summaries, not posted again.
    const earlier = bootData.invoices.find((i) => i.date < period.from)!;
    expect(bootLedger.entries.some((e) => e.ref === earlier.number)).toBe(false);
    // The dashboard reads the same figures.
    const kpis = dashboardKpis(bootData, bootLedger.entries);
    expect(kpis.freightRevenueMtd).toBe(expectedAmount(LEDGER.FREIGHT));
    expect(kpis.contractRevenueMtd).toBe(expectedAmount(LEDGER.CONTRACT));
    expect(kpis.fuelSpendMtd).toBe(expectedAmount(LEDGER.FUEL));
  });

  it('seeds a dozen historical audit entries into a valid chain', () => {
    const seeded = bootAudit.entries.filter((e) => e.workspace === 'logistics');
    expect(bootAudit.seededKeys).toContain('logistics-seed');
    expect(seeded.length).toBeGreaterThanOrEqual(12);
    expect(new Set(seeded.map((e) => e.actorId))).toEqual(new Set(['LG-1001', 'LG-1002', 'LG-1003', 'LG-1004']));
    expect(seeded.every((e) => ARABIC.test(e.summary_ar) && !ARABIC.test(e.summary_en))).toBe(true);
    expect(verifyAuditChain(bootAudit.entries, bootAudit.anchorHash).valid).toBe(true);
  });

  it('continues every document sequence after the seeded documents', () => {
    const year = fiscalYearOf(todayISO());
    const lastSeq = (numbers: string[]) => Math.max(0, ...numbers.filter((n) => n.includes(`-${year}-`)).map((n) => Number(n.slice(-5))));
    expect(bootCounters[`WB-${year}`]).toBe(lastSeq(bootData.trips.map((t) => t.waybillNo)));
    expect(bootCounters[`FINV-${year}`]).toBe(lastSeq(bootData.invoices.map((i) => i.number)));
    expect(bootCounters[`FL-${year}`]).toBe(lastSeq(bootData.fuelLogs.map((l) => l.number)));
    expect(bootCounters[`MJ-${year}`]).toBe(lastSeq(bootData.maintenanceJobs.map((j) => j.number)));
    expect(bootCounters[`RCPT-${year}`]).toBe(lastSeq(bootData.invoices.flatMap((i) => i.payments.map((p) => p.receiptNo))));
  });

  it('does not seed twice', () => {
    const entries = useLedger.getState().entries.length;
    seedLedgerOnce('logistics-baseline', logisticsBaselineLedger());
    seedLedgerOnce('logistics-current', logisticsCurrentMonthLedger(bootData));
    expect(useLedger.getState().entries).toHaveLength(entries);
  });
});

describe('the demo scenario through the actions', () => {
  beforeEach(() => {
    useLogistics.setState(bootData, true);
    useLedger.setState({ entries: bootLedger.entries, seededKeys: bootLedger.seededKeys });
    useAudit.setState({ entries: bootAudit.entries, anchorHash: bootAudit.anchorHash, seededKeys: bootAudit.seededKeys });
    useNumbering.setState({ counters: { ...bootCounters } });
    useSettings.setState({ vatEnabled: true, vatRatePct: 5 });
    signOut();
    signIn('logistics_manager');
  });

  it('dispatches the ready waybill and refuses the non-compliant alternatives', () => {
    const data = getLogistics();
    const ready = data.trips.find((t) => t.status === 'booked' && t.truckId)!;
    const tr09 = data.vehicles.find((v) => v.code === 'TR-09')!;
    const expiredDriver = data.drivers.find((d) => d.licenseExpiry < todayISO())!;

    must(assignTrip(ready.id, { truckId: tr09.id, driverId: ready.driverId! }));
    expect(dispatchTrip(ready.id)).toEqual({ ok: false, error: 'mulkiya_expired' });
    must(assignTrip(ready.id, { truckId: ready.truckId!, driverId: expiredDriver.id }));
    expect(dispatchTrip(ready.id)).toEqual({ ok: false, error: 'license_expired' });
    must(assignTrip(ready.id, { truckId: ready.truckId!, driverId: ready.driverId! }));
    const dispatched = must(dispatchTrip(ready.id));
    expect(dispatched.waybillNo).toBe(ready.waybillNo);
    expect(fleetUtilization(getLogistics())).toMatchObject({ onTrip: 8, pct: 80 });
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('delivers a truck on the road and sends it out again on the waiting waybill', () => {
    const data = getLogistics();
    const open = data.trips.find((t) => t.status === 'booked' && !t.truckId)!; // steel, Sohar → Muscat, needs a tractor and a flatbed
    const arriving = data.trips.find((t) => t.status === 'in_transit' && t.originId === 'sohar' && t.destinationId === 'muscat')!;
    const truck = data.vehicles.find((v) => v.id === arriving.truckId)!;
    expect(dispatchTrip(open.id)).toEqual({ ok: false, error: 'truck_required' });
    must(assignTrip(open.id, { truckId: arriving.truckId!, trailerId: arriving.trailerId, driverId: arriving.driverId! }));
    expect(dispatchTrip(open.id)).toEqual({ ok: false, error: 'truck_unavailable' });

    const delivered = must(recordPod(arriving.id, { receiverName: { ar: 'سلطان الحجري', en: 'Sultan Al Hajri' } }));
    expect(getLogistics().vehicles.find((v) => v.id === truck.id)).toMatchObject({ status: 'available', odometerKm: truck.odometerKm + arriving.distanceKm });
    expect(ledgerByRef(delivered.waybillNo).reduce((s, e) => s + e.amount, 0)).toBe(
      delivered.costs.driverAllowance + delivered.costs.gateFees + delivered.costs.otherCosts,
    );
    expect(must(dispatchTrip(open.id)).status).toBe('dispatched');
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('issues new documents with numbers that follow the seeded ones', () => {
    const data = getLogistics();
    const client = data.clients.find((c) => uninvoicedDeliveredTrips(data, c.id).length >= 2)!;
    const trips = uninvoicedDeliveredTrips(data, client.id);
    const expectedNumber = peekDocNumber('FINV');
    const invoice = must(createInvoiceFromTrips(client.id, trips.map((t) => t.id)));
    expect(invoice.number).toBe(expectedNumber);
    expect(data.invoices.some((i) => i.number === invoice.number)).toBe(false);
    const net = trips.reduce((s, t) => s + t.freightCharge, 0);
    expect(invoice.totals).toMatchObject({ taxable: net, vat: Math.round(net * 0.05) });
    expect(ledgerByRef(invoice.number).map((e) => [e.amount, e.vat])).toEqual([[net, invoice.totals.vat]]);
    expect(uninvoicedDeliveredTrips(getLogistics(), client.id)).toEqual([]);

    const paid = must(recordPayment(invoice.id, { amount: invoice.totals.total, method: 'bank_transfer' }));
    expect(data.invoices.flatMap((i) => i.payments).some((p) => p.receiptNo === paid.payments[0].receiptNo)).toBe(false);

    const idle = data.vehicles.find((v) => v.code === 'TR-10')!;
    const fuel = must(addFuelLog({ vehicleId: idle.id, litres: 120, cost: omr(31.2), odometerKm: idle.odometerKm + 380 }));
    expect(data.fuelLogs.some((l) => l.number === fuel.log.number)).toBe(false);
    expect(fuel.kmPerLitre).toBeGreaterThan(2.5);
    expect(fuel.efficiencyAlert).toBe(false);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('invoices the open contract month and refuses the month already invoiced', () => {
    const [a, b] = getLogistics().contracts;
    const month = monthKey(todayISO());
    expect(createContractInvoice(a.id, month)).toEqual({ ok: false, error: 'month_already_invoiced' });
    const invoice = must(createContractInvoice(b.id, month));
    expect(invoice.totals).toMatchObject({ taxable: omr(3100), vat: omr(155), total: omr(3255) });
    expect(createContractInvoice(b.id, month)).toEqual({ ok: false, error: 'month_already_invoiced' });
  });

  it('voids seeded invoices of this month and of earlier months with the right ledger effect', () => {
    const today = todayISO();
    const from = startOfMonth(today);
    const revenue = () => profitAndLoss(useLedger.getState().entries, { sector: 'logistics', from, to: today }).revenue;
    const before = revenue();

    // This month's contract invoice was posted under its own number: the void reverses that entry.
    const current = getLogistics().invoices.find((i) => i.source === 'contract' && i.date >= from && i.status === 'unpaid')!;
    must(voidInvoice(current.id, 'Raised twice'));
    expect(ledgerByRef(current.number).map((e) => e.amount)).toEqual([current.totals.taxable, -current.totals.taxable]);
    expect(revenue()).toBe(before - current.totals.taxable);
    expect(getLogistics().contracts[0].invoicedMonths).not.toContain(monthKey(today));

    // An unpaid invoice of an earlier month only exists inside a monthly summary: the void posts a credit today.
    const earlier = getLogistics().invoices.find((i) => i.source === 'waybills' && i.date < from && i.status === 'unpaid')!;
    const released = earlier.lines.map((l) => l.tripId!);
    must(voidInvoice(earlier.id, 'Disputed by the client'));
    expect(ledgerByRef(earlier.number).map((e) => [e.amount, e.vat, e.date])).toEqual([[-earlier.totals.taxable, -earlier.totals.vat, today]]);
    expect(revenue()).toBe(before - current.totals.taxable - earlier.totals.taxable);
    expect(uninvoicedDeliveredTrips(getLogistics()).map((t) => t.id)).toEqual(expect.arrayContaining(released));
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('closes the open job card and collects the oldest receivable', () => {
    const job = getLogistics().maintenanceJobs.find((j) => j.status === 'open')!;
    const done = must(completeMaintenanceJob(job.id, { labourCost: omr(75), partsCost: omr(362.4) }));
    expect(getLogistics().vehicles.find((v) => v.id === job.vehicleId)!.status).toBe('available');
    expect(ledgerByRef(done.number).map((e) => [e.category, e.amount, e.vat])).toEqual([[LEDGER.MAINTENANCE, 437_400, 0]]);

    const oldest = getLogistics().invoices.find((i) => invoiceDaysPastDue(i) > 90)!;
    const balance = invoiceBalance(oldest);
    expect(recordPayment(oldest.id, { amount: balance + 1, method: 'cheque' })).toEqual({ ok: false, error: 'overpayment' });
    expect(must(recordPayment(oldest.id, { amount: balance, method: 'cheque', reference: 'CHQ 104455' })).status).toBe('paid');
    expect(receivablesAging(getLogistics()).totals.d90_plus).toBe(0);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
    expect(verifyAuditChain().valid).toBe(true);
  });
});

describe('persistence', () => {
  it('writes the whole state to storage and rehydrates it instead of re-seeding', async () => {
    useLogistics.setState(bootData, true);
    useLedger.setState({ entries: bootLedger.entries, seededKeys: bootLedger.seededKeys });
    useAudit.setState({ entries: bootAudit.entries, anchorHash: bootAudit.anchorHash, seededKeys: bootAudit.seededKeys });
    useNumbering.setState({ counters: { ...bootCounters } });
    signOut();
    signIn('logistics_manager');
    const ready = getLogistics().trips.find((t) => t.status === 'booked' && t.truckId)!;
    must(dispatchTrip(ready.id));

    const raw = window.localStorage.getItem('darwas:v1:logistics')!;
    expect(raw.length).toBeLessThan(650_000);
    const persisted = JSON.parse(raw) as { state: LogisticsData; version: number };
    expect(persisted.version).toBe(1);
    expect(persisted.state).toEqual(getLogistics());

    const ledgerEntries = useLedger.getState().entries.length;
    const auditEntries = useAudit.getState().entries.length;
    vi.resetModules();
    const fresh = await import('..');
    const freshLedger = await import('@/core/ledger');
    const freshAudit = await import('@/core/audit');
    const freshNumbering = await import('@/core/numbering');
    // The reloaded app shows the dispatched trip — it did not fall back to a new seed …
    expect(fresh.getLogistics()).toEqual(persisted.state);
    expect(fresh.getLogistics().trips.find((t) => t.id === ready.id)!.status).toBe('dispatched');
    expect(fresh.validateLogisticsData(fresh.getLogistics())).toEqual([]);
    // … and neither the ledger nor the audit trail was seeded a second time.
    expect(freshLedger.useLedger.getState().entries).toHaveLength(ledgerEntries);
    expect(freshAudit.useAudit.getState().entries).toHaveLength(auditEntries);
    expect(freshAudit.verifyAuditChain().valid).toBe(true);
    expect(freshNumbering.useNumbering.getState().counters).toEqual(useNumbering.getState().counters);
    expect(GENESIS_HASH).toHaveLength(64);
  });
});
