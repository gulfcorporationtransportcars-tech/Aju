/**
 * What the records on file cover, and contract revenue matched to the days
 * the trucks worked. The demo keeps 30 days of documents; earlier months are
 * ledger totals plus a few older documents still open when records began. A
 * 90-day or fiscal-year report must neither pass those 30 days off as the
 * whole period nor set months of contract revenue against weeks of trip costs.
 */
import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, fiscalYearOf, todayISO, toOmanDate } from '@/core/date';
import type { ISODate } from '@/core/types';
import {
  continuousRecordsStart,
  earnedContractRevenue,
  fiscalYearPeriod,
  fleetRecordsStart,
  lastDays,
  profitabilityBy,
  recordedPart,
  seedLogisticsData,
  startsBeforeRecords,
  tripRecordsStart,
  type Contract,
  type Invoice,
} from '..';

const today = todayISO();
const daysAgo = (n: number): ISODate => addDays(today, -n);
const repeat = (from: number, to: number, perDay: number): ISODate[] => {
  const dates: ISODate[] = [];
  for (let n = from; n >= to; n -= 1) for (let i = 0; i < perDay; i += 1) dates.push(daysAgo(n));
  return dates;
};

describe('continuousRecordsStart', () => {
  it('finds where the unbroken run of records begins, ignoring a few stray older documents', () => {
    expect(continuousRecordsStart([], today)).toBeNull();
    const window = repeat(29, 0, 5);
    expect(continuousRecordsStart(window, today)).toBe(daysAgo(29));
    // Older waybills still open when records began: one every week or two, months back.
    const strays = [38, 45, 52, 69, 85, 149].map(daysAgo);
    expect(continuousRecordsStart([...strays, ...window], today)).toBe(daysAgo(29));
    // Dates after today (a booking for tomorrow) do not count.
    expect(continuousRecordsStart([...window, addDays(today, 1)], today)).toBe(daysAgo(29));
  });

  it('keeps a quiet but steady record whole and stops at a week with nothing at all', () => {
    // One job card a week for ten weeks: sparse, but every week has one.
    const weekly = Array.from({ length: 10 }, (_, week) => daysAgo(week * 7 + 2));
    expect(continuousRecordsStart(weekly, today)).toBe(daysAgo(65));
    // A week without a single record breaks the run.
    const gap = [...repeat(10, 0, 3), ...repeat(40, 25, 3)];
    expect(continuousRecordsStart(gap, today)).toBe(daysAgo(10));
    // An empty current week (nothing since the weekend) does not hide the run before it.
    expect(continuousRecordsStart(repeat(40, 9, 4), today)).toBe(daysAgo(40));
  });

  it('gives the recorded part of a report period', () => {
    const start = daysAgo(29);
    const fy = fiscalYearPeriod(fiscalYearOf(today));
    expect(startsBeforeRecords(fy, start)).toBe(fy.from < start);
    expect(recordedPart(fy, start, today)).toEqual({ from: fy.from > start ? fy.from : start, to: today });
    expect(startsBeforeRecords(lastDays(30, today), start)).toBe(false);
    expect(startsBeforeRecords(lastDays(90, today), start)).toBe(true);
    expect(recordedPart({ from: daysAgo(200), to: daysAgo(100) }, start, today)).toBeNull();
    expect(recordedPart(lastDays(90, today), null, today)).toBeNull();
  });
});

describe('the seeded history', () => {
  const data = seedLogisticsData();

  it('starts trip and fleet records about 30 days ago, although older waybills are on file', () => {
    const delivered = data.trips.filter((trip) => trip.status === 'delivered' && trip.deliveredAt).map((trip) => toOmanDate(trip.deliveredAt!));
    const oldest = delivered.reduce((min, date) => (date < min ? date : min));
    expect(daysBetween(oldest, today)).toBeGreaterThan(100); // the carried-over waybills
    const trips = tripRecordsStart(data, today)!;
    expect(daysBetween(trips, today)).toBeGreaterThanOrEqual(27);
    expect(daysBetween(trips, today)).toBeLessThanOrEqual(31);
    const fleet = fleetRecordsStart(data, today)!;
    expect(daysBetween(fleet, today)).toBeGreaterThanOrEqual(27);
    expect(daysBetween(fleet, today)).toBeLessThanOrEqual(31);
  });

  it('counts fiscal-year contract revenue only for the days on record, not three whole invoiced months', () => {
    const fy = fiscalYearPeriod(fiscalYearOf(today));
    const report = profitabilityBy(data, 'client', fy, today);
    const start = tripRecordsStart(data, today)!;
    expect(report.recordsStart).toBe(start);
    expect(report.contractWindow).toEqual({ from: start, to: today });

    const contractA = data.contracts.find((contract) => contract.id === 'ctr_a')!;
    const invoicedA = data.invoices
      .filter((invoice) => invoice.contractId === 'ctr_a' && invoice.status !== 'void')
      .reduce((sum, invoice) => sum + invoice.totals.taxable + invoice.totals.exempt, 0);
    const row = report.rows.find((entry) => entry.key === contractA.clientId)!;
    const daysOnRecord = daysBetween(start, today) + 1;
    expect(invoicedA).toBe(3 * contractA.monthlyRate); // October, November and December are invoiced …
    // … but only the days on record are earned against the trips on record (about one month's worth).
    expect(row.contractRevenue).toBeLessThan(invoicedA / 2);
    expect(row.contractRevenue).toBeGreaterThanOrEqual(Math.floor((contractA.monthlyRate * (daysOnRecord - 1)) / 31));
    expect(row.contractRevenue).toBeLessThanOrEqual(Math.ceil((contractA.monthlyRate * (daysOnRecord + 1)) / 28));
    expect(row.marginPct!).toBeLessThan(85);
  });

  it('gives a dedicated contract truck its share for the last 30 days even when no contract invoice is dated inside them', () => {
    const period = lastDays(30, today);
    const contractB = data.contracts.find((contract) => contract.id === 'ctr_b')!;
    const datedInside = data.invoices.filter((invoice) => invoice.contractId === 'ctr_b' && invoice.date >= period.from);
    expect(datedInside).toEqual([]); // November's invoice is dated 1 November; December is not invoiced yet
    const truck = profitabilityBy(data, 'vehicle', period, today).rows.find((row) => row.key === contractB.vehicleIds[0])!;
    expect(truck.contractRevenue).toBeGreaterThan(contractB.monthlyRate * 0.8);
    expect(truck.margin).toBeGreaterThan(0);
  });
});

describe('earnedContractRevenue', () => {
  const contract = {
    id: 'ctr_x',
    clientId: 'cl_x',
    monthlyRate: 3_100_000,
    startDate: '2026-01-15',
    endDate: '2026-12-31',
    vehicleIds: [],
    invoicedMonths: ['2026-03'],
  } as unknown as Contract;
  const discounted = {
    id: 'inv_x',
    source: 'contract',
    status: 'unpaid',
    contractId: 'ctr_x',
    contractMonth: '2026-03',
    totals: { subtotal: 3_100_000, discount: 100_000, taxable: 3_000_000, exempt: 0, vat: 150_000, total: 3_150_000, ratePct: 5 },
  } as unknown as Invoice;
  const data = { contracts: [contract], invoices: [discounted] };

  it('spreads each month over the contract days in it', () => {
    // February: 14 of 28 days.
    expect(earnedContractRevenue(data, { from: '2026-02-01', to: '2026-02-14' }).get('ctr_x')).toBe(1_550_000);
    // January holds 17 contract days (15–31): the whole month's worth when the window covers them all.
    expect(earnedContractRevenue(data, { from: '2026-01-01', to: '2026-01-31' }).get('ctr_x')).toBe(3_100_000);
    // An invoiced month is worth its invoice, net of the discount.
    expect(earnedContractRevenue(data, { from: '2026-03-01', to: '2026-03-31' }).get('ctr_x')).toBe(3_000_000);
    // Outside the contract term nothing is earned.
    expect(earnedContractRevenue(data, { from: '2025-12-01', to: '2026-01-14' }).has('ctr_x')).toBe(false);
    // A void invoice does not set the month's worth.
    const voided = { ...data, invoices: [{ ...discounted, status: 'void' } as Invoice] };
    expect(earnedContractRevenue(voided, { from: '2026-03-01', to: '2026-03-31' }).get('ctr_x')).toBe(3_100_000);
  });
});
