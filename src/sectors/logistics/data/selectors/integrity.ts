/**
 * Referential and arithmetic integrity check for the whole logistics state.
 * The seed must pass it, and so must the state after any sequence of store
 * actions — the test suite asserts both.
 */
import { addDays, toOmanDate } from '@/core/date';
import { computeTotals } from '@/core/money';
import { getLocation } from '../locations';
import { VEHICLE_TYPE_KIND, type LogisticsData, type TripCosts } from '../types';
import { invoicePaid } from './finance';
import { isActiveTrip } from './operations';
import { indexById } from './shared';

const isMoney = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/** The highest sequence number in use for a document prefix and fiscal year. */
export interface DocumentSequence {
  prefix: string;
  year: number;
  seq: number;
}

/**
 * Where each document sequence stands in the data: the highest number used
 * per prefix and fiscal year across waybills, fuel logs, job cards, contracts,
 * invoices and receipts. The store feeds this to `ensureDocSequence` when it
 * loads, so new documents always continue after the ones on record — for a
 * fresh seed and for a state restored from storage alike.
 */
export function documentSequences(data: LogisticsData): DocumentSequence[] {
  const highest = new Map<string, DocumentSequence>();
  const note = (number: string | null | undefined) => {
    const match = /^([A-Z]+)-(\d{4})-(\d+)$/.exec(number ?? '');
    if (!match) return;
    const [, prefix, year, seq] = match;
    const key = `${prefix}-${year}`;
    const current = highest.get(key);
    if (!current || Number(seq) > current.seq) highest.set(key, { prefix, year: Number(year), seq: Number(seq) });
  };
  for (const trip of data.trips) note(trip.waybillNo);
  for (const log of data.fuelLogs) note(log.number);
  for (const job of data.maintenanceJobs) note(job.number);
  for (const contract of data.contracts) note(contract.number);
  for (const invoice of data.invoices) {
    note(invoice.number);
    for (const payment of invoice.payments) note(payment.receiptNo);
  }
  return Array.from(highest.values()).sort((a, b) => a.prefix.localeCompare(b.prefix) || a.year - b.year);
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return Array.from(repeated);
}

/**
 * Returns a list of problems (empty when the state is consistent): unresolved
 * references, non-integer or negative money, document totals that do not
 * recompute, resource statuses that disagree with the trips, broken document
 * sequences and so on. Messages are for developers, not for the UI.
 */
export function validateLogisticsData(data: LogisticsData): string[] {
  const problems: string[] = [];
  const fail = (message: string) => problems.push(message);
  const clients = indexById(data.clients);
  const vehicles = indexById(data.vehicles);
  const drivers = indexById(data.drivers);
  const trips = indexById(data.trips);
  const contracts = indexById(data.contracts);
  const invoices = indexById(data.invoices);

  const unique = (label: string, values: readonly string[]) => {
    for (const value of duplicates(values)) fail(`duplicate ${label}: ${value}`);
  };
  unique('client id', data.clients.map((c) => c.id));
  unique('client code', data.clients.map((c) => c.code));
  unique('vehicle id', data.vehicles.map((v) => v.id));
  unique('vehicle code', data.vehicles.map((v) => v.code));
  unique('vehicle plate', data.vehicles.map((v) => v.plate_en));
  unique('driver id', data.drivers.map((d) => d.id));
  unique('driver code', data.drivers.map((d) => d.code));
  unique('trip id', data.trips.map((t) => t.id));
  unique('waybill number', data.trips.map((t) => t.waybillNo));
  unique('tracking code', data.trips.map((t) => t.trackingCode));
  unique('fuel log id', data.fuelLogs.map((f) => f.id));
  unique('fuel log number', data.fuelLogs.map((f) => f.number));
  unique('job id', data.maintenanceJobs.map((j) => j.id));
  unique('job number', data.maintenanceJobs.map((j) => j.number));
  unique('contract id', data.contracts.map((c) => c.id));
  unique('contract number', data.contracts.map((c) => c.number));
  unique('invoice id', data.invoices.map((i) => i.id));
  unique('invoice number', data.invoices.map((i) => i.number));
  unique('receipt number', data.invoices.flatMap((i) => i.payments.map((p) => p.receiptNo)));
  unique('vehicle document id', data.vehicles.flatMap((v) => v.documents.map((d) => d.id)));

  for (const client of data.clients) {
    if (!isMoney(client.creditLimit) || client.creditLimit < 0) fail(`client ${client.code}: credit limit is not a non-negative integer`);
    if (!Number.isInteger(client.paymentTermsDays) || client.paymentTermsDays < 0) fail(`client ${client.code}: invalid payment terms`);
  }

  const activeTripsOf = new Map<string, number>();
  for (const trip of data.trips) {
    if (!isActiveTrip(trip)) continue;
    for (const id of [trip.truckId, trip.trailerId, trip.driverId]) if (id) activeTripsOf.set(id, (activeTripsOf.get(id) ?? 0) + 1);
  }
  const openJobVehicles = new Set(data.maintenanceJobs.filter((j) => j.status === 'open').map((j) => j.vehicleId));

  for (const vehicle of data.vehicles) {
    const label = `vehicle ${vehicle.code}`;
    if (VEHICLE_TYPE_KIND[vehicle.type] !== vehicle.kind) fail(`${label}: type ${vehicle.type} is not a ${vehicle.kind}`);
    if (vehicle.defaultDriverId && !drivers.has(vehicle.defaultDriverId)) fail(`${label}: default driver not found`);
    if (!(vehicle.capacityTons >= 0) || !(vehicle.capacityCbm >= 0)) fail(`${label}: negative capacity`);
    if (!(vehicle.odometerKm >= 0) || vehicle.lastServiceOdometerKm > vehicle.odometerKm) fail(`${label}: odometer is behind the last service reading`);
    for (const document of vehicle.documents) {
      if (document.issueDate > document.expiryDate) fail(`${label}: document ${document.type} expires before it was issued`);
    }
    for (const type of duplicates(vehicle.documents.map((document) => document.type))) fail(`${label}: more than one ${type} document`);
    const active = activeTripsOf.get(vehicle.id) ?? 0;
    if (vehicle.status === 'on_trip' && active !== 1) fail(`${label}: on trip but has ${active} active trips`);
    if (vehicle.status !== 'on_trip' && active > 0) fail(`${label}: has an active trip but status is ${vehicle.status}`);
    if (vehicle.status === 'available' && openJobVehicles.has(vehicle.id)) fail(`${label}: available with an open job card`);
  }

  for (const driver of data.drivers) {
    const label = `driver ${driver.code}`;
    if (!isMoney(driver.allowance.perTrip) || !isMoney(driver.allowance.perKm) || driver.allowance.perTrip < 0 || driver.allowance.perKm < 0) {
      fail(`${label}: allowance rule is not integer baisa`);
    }
    const active = activeTripsOf.get(driver.id) ?? 0;
    if (driver.status === 'on_trip' && active !== 1) fail(`${label}: on trip but has ${active} active trips`);
    if (driver.status !== 'on_trip' && active > 0) fail(`${label}: has an active trip but status is ${driver.status}`);
  }

  const costsOk = (costs: TripCosts) =>
    [costs.driverAllowance, costs.gateFees, costs.otherCosts].every((value) => isMoney(value) && value >= 0);

  for (const trip of data.trips) {
    const label = `trip ${trip.waybillNo}`;
    if (!clients.has(trip.clientId)) fail(`${label}: client not found`);
    if (!getLocation(trip.originId) || !getLocation(trip.destinationId)) fail(`${label}: unknown origin or destination`);
    if (trip.originId === trip.destinationId) fail(`${label}: origin equals destination`);
    if (!(trip.distanceKm > 0)) fail(`${label}: distance must be positive`);
    if (!(trip.cargo.weightTons > 0)) fail(`${label}: cargo weight must be positive`);
    if (trip.truckId && vehicles.get(trip.truckId)?.kind !== 'truck') fail(`${label}: truck not found`);
    if (trip.trailerId && vehicles.get(trip.trailerId)?.kind !== 'trailer') fail(`${label}: trailer not found`);
    if (trip.driverId && !drivers.has(trip.driverId)) fail(`${label}: driver not found`);
    if (!isMoney(trip.freightCharge) || trip.freightCharge < 0) fail(`${label}: freight charge is not a non-negative integer`);
    if (!costsOk(trip.costs)) fail(`${label}: costs are not non-negative integers`);
    if (trip.costsPosted && !costsOk(trip.costsPosted)) fail(`${label}: posted costs are not non-negative integers`);
    if (Date.parse(trip.promisedDeliveryAt) < Date.parse(trip.pickupAt)) fail(`${label}: promised delivery is before pickup`);
    if (trip.deliveredAt && Date.parse(trip.deliveredAt) < Date.parse(trip.pickupAt)) fail(`${label}: delivered before pickup`);

    if (trip.contractId) {
      const contract = contracts.get(trip.contractId);
      if (!contract) fail(`${label}: contract not found`);
      else if (contract.clientId !== trip.clientId) fail(`${label}: contract belongs to another client`);
      if (trip.freightCharge !== 0) fail(`${label}: a contract trip must not carry a freight charge`);
      if (trip.invoiceId) fail(`${label}: a contract trip must not be on a waybill invoice`);
    }

    const history = trip.statusHistory;
    if (!history.length) fail(`${label}: empty status history`);
    else {
      if (history[0].status !== 'booked') fail(`${label}: history does not start at booked`);
      if (history[history.length - 1].status !== trip.status) fail(`${label}: status differs from the last history step`);
      for (let i = 1; i < history.length; i++) {
        if (history[i].at < history[i - 1].at) fail(`${label}: history is not chronological`);
      }
      for (const event of history) {
        if (event.locationId && !getLocation(event.locationId)) fail(`${label}: unknown history location ${event.locationId}`);
      }
    }

    const dispatched = trip.status !== 'booked' && (trip.status !== 'cancelled' || !!trip.dispatchedAt);
    if (dispatched && (!trip.truckId || !trip.driverId || !trip.dispatchedAt)) fail(`${label}: dispatched without truck, driver or dispatch time`);
    if (trip.status === 'booked' && trip.dispatchedAt) fail(`${label}: booked trip has a dispatch time`);
    if (trip.status === 'delivered') {
      if (!trip.pod || !trip.deliveredAt) fail(`${label}: delivered without proof of delivery`);
      if (!trip.costsPosted) fail(`${label}: delivered without posted costs`);
      else if (
        trip.costsPosted.driverAllowance !== trip.costs.driverAllowance ||
        trip.costsPosted.gateFees !== trip.costs.gateFees ||
        trip.costsPosted.otherCosts !== trip.costs.otherCosts
      ) {
        fail(`${label}: posted costs differ from the trip costs`);
      }
    } else {
      if (trip.pod || trip.deliveredAt) fail(`${label}: proof of delivery on an undelivered trip`);
      if (trip.costsPosted) fail(`${label}: costs posted before delivery`);
      if (trip.invoiceId) fail(`${label}: invoiced before delivery`);
    }
    if (trip.status === 'cancelled' && !trip.cancelledAt) fail(`${label}: cancelled without a cancellation time`);
    if (trip.status !== 'cancelled' && trip.cancelledAt) fail(`${label}: cancellation time on a live trip`);

    if (trip.invoiceId) {
      const invoice = invoices.get(trip.invoiceId);
      if (!invoice) fail(`${label}: invoice not found`);
      else {
        if (invoice.status === 'void') fail(`${label}: still linked to void invoice ${invoice.number}`);
        const line = invoice.lines.find((l) => l.tripId === trip.id);
        if (!line) fail(`${label}: invoice ${invoice.number} has no line for it`);
        else if (line.amount !== trip.freightCharge) fail(`${label}: invoice line differs from the freight charge`);
        if (invoice.clientId !== trip.clientId) fail(`${label}: invoiced to another client`);
      }
    }
  }

  const fuelByVehicle = new Map<string, { date: string; km: number }[]>();
  for (const log of data.fuelLogs) {
    const label = `fuel log ${log.number}`;
    const vehicle = vehicles.get(log.vehicleId);
    if (!vehicle || vehicle.kind !== 'truck') fail(`${label}: truck not found`);
    if (log.driverId && !drivers.has(log.driverId)) fail(`${label}: driver not found`);
    if (log.tripId) {
      const trip = trips.get(log.tripId);
      if (!trip) fail(`${label}: trip not found`);
      else if (trip.truckId !== log.vehicleId) fail(`${label}: linked trip uses another truck`);
      else if (trip.status === 'booked') fail(`${label}: linked to a trip that has not been dispatched`);
    }
    if (!(log.litres > 0)) fail(`${label}: litres must be positive`);
    if (!isMoney(log.cost) || !isMoney(log.net) || !isMoney(log.vat) || log.cost <= 0 || log.net < 0 || log.vat < 0) {
      fail(`${label}: amounts are not integer baisa`);
    }
    if (log.net + log.vat !== log.cost) fail(`${label}: net + VAT differs from the pump amount`);
    if (vehicle && log.odometerKm > vehicle.odometerKm) fail(`${label}: reading is ahead of the vehicle odometer`);
    const list = fuelByVehicle.get(log.vehicleId);
    if (list) list.push({ date: log.date, km: log.odometerKm });
    else fuelByVehicle.set(log.vehicleId, [{ date: log.date, km: log.odometerKm }]);
  }
  for (const [vehicleId, readings] of fuelByVehicle) {
    readings.sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
    for (let i = 1; i < readings.length; i++) {
      if (readings[i].km < readings[i - 1].km) {
        fail(`vehicle ${vehicles.get(vehicleId)?.code ?? vehicleId}: fuel odometer readings go backwards on ${readings[i].date}`);
        break;
      }
    }
  }

  for (const job of data.maintenanceJobs) {
    const label = `job ${job.number}`;
    if (!vehicles.has(job.vehicleId)) fail(`${label}: vehicle not found`);
    if (![job.labourCost, job.partsCost, job.vat].every((value) => isMoney(value) && value >= 0)) fail(`${label}: amounts are not non-negative integers`);
    if (job.status === 'completed') {
      if (!job.completedDate || job.completedDate < job.date) fail(`${label}: completed before it was opened`);
      if (!job.vatable && job.vat !== 0) fail(`${label}: VAT on a non-vatable job`);
    } else if (job.completedDate || job.vat !== 0) {
      fail(`${label}: open job carries completion data`);
    }
  }

  for (const contract of data.contracts) {
    const label = `contract ${contract.number}`;
    if (!clients.has(contract.clientId)) fail(`${label}: client not found`);
    if (!isMoney(contract.monthlyRate) || contract.monthlyRate <= 0) fail(`${label}: monthly rate is not a positive integer`);
    if (contract.startDate > contract.endDate) fail(`${label}: ends before it starts`);
    for (const id of contract.vehicleIds) if (!vehicles.has(id)) fail(`${label}: vehicle ${id} not found`);
    for (const month of duplicates(contract.invoicedMonths)) fail(`${label}: month ${month} listed twice`);
    const invoicedByInvoices = data.invoices
      .filter((i) => i.contractId === contract.id && i.status !== 'void' && i.contractMonth)
      .map((i) => i.contractMonth as string)
      .sort();
    if (invoicedByInvoices.join() !== [...contract.invoicedMonths].sort().join()) {
      fail(`${label}: invoiced months do not match its invoices`);
    }
  }

  const billedTrips = new Map<string, string>();
  for (const invoice of data.invoices) {
    const label = `invoice ${invoice.number}`;
    if (!clients.has(invoice.clientId)) fail(`${label}: client not found`);
    if (!invoice.lines.length) fail(`${label}: no lines`);
    if (invoice.dueDate !== addDays(invoice.date, invoice.paymentTermsDays)) fail(`${label}: due date does not follow the terms`);
    const totals = computeTotals(
      invoice.lines.map((line) => ({ amount: line.amount })),
      { vatEnabled: invoice.totals.ratePct > 0, ratePct: invoice.totals.ratePct },
    );
    if (
      totals.subtotal !== invoice.totals.subtotal ||
      totals.vat !== invoice.totals.vat ||
      totals.total !== invoice.totals.total ||
      totals.taxable !== invoice.totals.taxable
    ) {
      fail(`${label}: stored totals do not recompute`);
    }
    for (const line of invoice.lines) {
      if (!isMoney(line.amount) || line.amount <= 0) fail(`${label}: line amount is not a positive integer`);
      if (invoice.source === 'waybills') {
        const trip = line.tripId ? trips.get(line.tripId) : undefined;
        if (!trip) fail(`${label}: line references an unknown trip`);
        else if (invoice.status !== 'void') {
          if (trip.invoiceId !== invoice.id) fail(`${label}: trip ${trip.waybillNo} is not linked back`);
          const other = billedTrips.get(trip.id);
          if (other) fail(`${label}: trip ${trip.waybillNo} is also on ${other}`);
          billedTrips.set(trip.id, invoice.number);
        }
      } else if (!line.contractId || !contracts.has(line.contractId) || !line.contractMonth) {
        fail(`${label}: contract line without a contract month`);
      }
    }
    if (invoice.source === 'contract' && (!invoice.contractId || !contracts.has(invoice.contractId) || !invoice.contractMonth)) {
      fail(`${label}: contract invoice without a contract month`);
    }
    const paid = invoicePaid(invoice);
    for (const payment of invoice.payments) {
      if (!isMoney(payment.amount) || payment.amount <= 0) fail(`${label}: payment ${payment.receiptNo} is not a positive integer`);
      if (payment.date < invoice.date) fail(`${label}: payment ${payment.receiptNo} predates the invoice`);
    }
    if (paid > invoice.totals.total) fail(`${label}: paid more than the total`);
    if (invoice.status === 'void') {
      if (paid > 0) fail(`${label}: void invoice with payments`);
      if (!invoice.voidedAt) fail(`${label}: void without a void time`);
    } else {
      const expected = paid >= invoice.totals.total ? 'paid' : paid > 0 ? 'partially_paid' : 'unpaid';
      if (invoice.status !== expected) fail(`${label}: status ${invoice.status} should be ${expected}`);
      if (invoice.voidedAt) fail(`${label}: void time on a live invoice`);
    }
    if (invoice.createdAt && toOmanDate(invoice.createdAt) < invoice.date) fail(`${label}: dated after it was created`);
  }

  return problems;
}
