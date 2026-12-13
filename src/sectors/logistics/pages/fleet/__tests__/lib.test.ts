import { describe, expect, it } from 'vitest';
import { toOmanDate } from '@/core/date';
import { ALL_TIME, seedLogisticsData, type MaintenanceJob } from '@/sectors/logistics/data';
import {
  buildDriverRows,
  buildFuelReport,
  buildJobRows,
  buildVehicleRows,
  compareJobRows,
  csvMoney,
  dayMonth,
  defaultFleetPeriod,
  documentProblems,
  FLEET_COST_ROLES,
  monthlyFuelSpend,
  monthsBetween,
  needsRenewal,
  oneYearFrom,
  partialMonth,
  periodFor,
  serviceProgressPct,
  summariseFleet,
  vehicleDocumentsNeedAttention,
  vehicleProblems,
  type VehicleDraft,
} from '../lib';

const NOW = Date.parse('2026-12-13T08:00:00.000Z');
const TODAY = toOmanDate(NOW);
const data = seedLogisticsData(NOW);

describe('roles', () => {
  it('lets the fleet roles and the accountant see fuel and maintenance money, not the dispatcher', () => {
    expect([...FLEET_COST_ROLES].sort()).toEqual(['fleet_supervisor', 'logistics_accountant', 'logistics_manager']);
    expect(FLEET_COST_ROLES).not.toContain('dispatcher');
  });
});

describe('periods', () => {
  it('resolves the presets to inclusive date ranges', () => {
    expect(periodFor('this_month', '2026-12-13')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(periodFor('last_30', '2026-12-13')).toEqual({ from: '2026-11-14', to: '2026-12-13' });
    expect(periodFor('last_90', '2026-12-13')).toEqual({ from: '2026-09-15', to: '2026-12-13' });
    expect(periodFor('this_year', '2026-12-13')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(periodFor('all', '2026-12-13')).toEqual(ALL_TIME);
  });

  it('falls back to what is usable for a custom range', () => {
    expect(periodFor('custom', '2026-12-13', { from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(periodFor('custom', '2026-12-13', { from: '2026-11-01', to: '' })).toEqual({ from: '2026-11-01', to: '2026-12-13' });
    expect(periodFor('custom', '2026-12-13', { from: '', to: '2026-11-30' })).toEqual({ from: ALL_TIME.from, to: '2026-11-30' });
    // A reversed range is read the other way round rather than matching nothing.
    expect(periodFor('custom', '2026-12-13', { from: '2026-11-30', to: '2026-11-01' })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('lists the months between two keys, across a year end', () => {
    expect(monthsBetween('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthsBetween('2026-05', '2026-05')).toEqual(['2026-05']);
    expect(monthsBetween('2026-06', '2026-05')).toEqual([]);
  });

  it('labels a date as day / month', () => {
    expect(dayMonth('2026-12-05')).toBe('05/12');
  });
});

describe('vehicle rows', () => {
  const rows = buildVehicleRows(data, TODAY);
  const byCode = (code: string) => rows.find((row) => row.vehicle.code === code)!;

  it('joins every vehicle to its driver, service position and most urgent document', () => {
    expect(rows).toHaveLength(data.vehicles.length);
    const tr09 = byCode('TR-09');
    // TR-09's Mulkiya expired before the seed day: dispatch refuses it.
    expect(tr09.documentsValid).toBe(false);
    expect(tr09.worstDocument?.docType).toBe('mulkiya');
    expect(vehicleDocumentsNeedAttention(tr09)).toBe(true);
    expect(byCode('TR-05').service?.status).toBe('overdue');
    expect(byCode('TR-01').driver?.code).toBe('DRV-01');
    // Trailers are not serviced by odometer in the seed.
    expect(byCode('TL-01').service).toBeNull();
  });

  it('finds a vehicle by plate, fleet number, model or driver in either language', () => {
    const tr01 = byCode('TR-01');
    for (const term of ['4821', 'TR-01', 'Actros', tr01.driver!.name_ar, tr01.driver!.name_en]) expect(tr01.searchText).toContain(term);
  });

  it('counts the fleet for the summary tiles', () => {
    const summary = summariseFleet(rows);
    expect(summary.trucks + summary.trailers).toBe(rows.length);
    expect(summary.inService + summary.outOfService).toBe(rows.length);
    expect(summary.onTrip).toBe(rows.filter((row) => row.vehicle.status === 'on_trip').length);
    expect(summary.serviceOverdue).toBeGreaterThanOrEqual(1);
    expect(summary.blocked).toBe(rows.filter((row) => !row.documentsValid).length);
    expect(summary.documentsAttention).toBeGreaterThanOrEqual(summary.blocked);
  });

  it('flags a document inside its renewal window', () => {
    expect(needsRenewal(undefined)).toBe(false);
    expect(needsRenewal(byCode('TR-09').worstDocument)).toBe(true);
  });
});

describe('driver rows', () => {
  const rows = buildDriverRows(data, TODAY);

  it('joins every driver to his licence state, current trip, record and usual truck', () => {
    expect(rows).toHaveLength(data.drivers.length);
    const expired = rows.find((row) => row.driver.code === 'DRV-10')!;
    expect(expired.licenceValid).toBe(false);
    const onTrip = rows.find((row) => row.driver.status === 'on_trip')!;
    expect(onTrip.currentTrip?.driverId).toBe(onTrip.driver.id);
    expect(rows.find((row) => row.driver.code === 'DRV-01')!.vehicle?.code).toBe('TR-01');
    for (const row of rows) expect(row.stats.driverId).toBe(row.driver.id);
  });
});

describe('fuel report', () => {
  const all = buildFuelReport(data, ALL_TIME, null);

  it('lists every fill newest first and totals what was paid', () => {
    expect(all.rows).toHaveLength(data.fuelLogs.length);
    for (let i = 1; i < all.rows.length; i += 1) expect(all.rows[i - 1]!.fill.log.date >= all.rows[i]!.fill.log.date).toBe(true);
    expect(all.totals.gross).toBe(data.fuelLogs.reduce((sum, log) => sum + log.cost, 0));
    expect(all.totals.net).toBe(data.fuelLogs.reduce((sum, log) => sum + log.net, 0));
    expect(all.totals.vat).toBe(all.totals.gross - all.totals.net);
    expect(all.totals.averageKmPerLitre).toBeCloseTo(all.efficiency.averageKmPerLitre!, 6);
    expect(Number.isInteger(all.totals.pricePerLitre)).toBe(true);
  });

  it('narrows to one truck and to a period', () => {
    const truck = data.vehicles.find((vehicle) => vehicle.code === 'TR-02')!;
    const one = buildFuelReport(data, ALL_TIME, truck.id);
    expect(one.rows.length).toBeGreaterThan(0);
    expect(one.rows.every((row) => row.vehicle.id === truck.id)).toBe(true);
    // TR-02 carries the seeded efficiency alert.
    expect(one.totals.alerts).toBeGreaterThanOrEqual(1);
    const recent = buildFuelReport(data, { from: TODAY, to: TODAY }, null);
    expect(recent.rows.every((row) => row.fill.log.date === TODAY)).toBe(true);
    expect(buildFuelReport(data, { from: '1990-01-01', to: '1990-12-31' }, null).totals).toMatchObject({ litres: 0, gross: 0, averageKmPerLitre: null, pricePerLitre: null });
  });

  it('adds the net spend up by month without gaps', () => {
    const months = monthlyFuelSpend(all.rows);
    expect(months.reduce((sum, month) => sum + month.net, 0)).toBe(all.totals.net);
    expect(months.map((month) => month.month)).toEqual(monthsBetween(months[0]!.month, months[months.length - 1]!.month));
    expect(monthlyFuelSpend([])).toEqual([]);
  });
});

describe('job rows', () => {
  it('puts open jobs first (longest waiting on top), then history newest first', () => {
    const rows = buildJobRows(data);
    expect(rows).toHaveLength(data.maintenanceJobs.length);
    const firstCompleted = rows.findIndex((row) => row.job.status === 'completed');
    expect(rows.slice(0, firstCompleted).every((row) => row.job.status === 'open')).toBe(true);
    expect(rows.slice(firstCompleted).every((row) => row.job.status === 'completed')).toBe(true);
    const history = rows.slice(firstCompleted).map((row) => row.job.completedDate!);
    expect([...history].sort().reverse()).toEqual(history);
    for (const row of rows) expect(row.total).toBe(row.job.labourCost + row.job.partsCost);
  });

  it('orders two open jobs by the date they were opened', () => {
    const job = (patch: Partial<MaintenanceJob>) => ({ job: { status: 'open', date: '2026-12-01', number: 'MJ-1', completedDate: null, ...patch } as MaintenanceJob });
    expect(compareJobRows(job({ date: '2026-12-01' }), job({ date: '2026-12-05' }))).toBeLessThan(0);
    expect(compareJobRows(job({ status: 'completed', completedDate: '2026-12-09' }), job({}))).toBeGreaterThan(0);
  });
});

describe('service progress', () => {
  it('is the share of the interval already driven, capped at 100', () => {
    const service = { vehicleId: 'v', kmSinceService: 5000, nextServiceAtKm: 0, kmRemaining: 5000, status: 'ok' as const, lastServiceDate: null };
    expect(serviceProgressPct(service, 10_000)).toBe(50);
    expect(serviceProgressPct({ ...service, kmSinceService: 12_000 }, 10_000)).toBe(100);
    expect(serviceProgressPct(service, 0)).toBe(0);
  });
});

describe('form validation', () => {
  const draft = (patch: Partial<VehicleDraft> = {}): VehicleDraft => ({
    type: 'rigid_truck',
    code: '',
    plate: { ar: '', en: '1234 AB' },
    name: { ar: '', en: '' },
    make: 'Isuzu',
    model: 'FVR',
    year: 2024,
    capacityTons: 9,
    capacityCbm: 36,
    odometerKm: 1000,
    serviceIntervalKm: 10_000,
    lastServiceOdometerKm: null,
    lastServiceDate: '',
    defaultDriverId: null,
    notes: { ar: '', en: '' },
    documents: [],
    ...patch,
  });

  it('accepts a complete vehicle and names each problem with the store’s own code', () => {
    expect(vehicleProblems(draft())).toEqual({});
    expect(vehicleProblems(draft({ plate: { ar: ' ', en: '' } })).plate).toBe('plate_required');
    expect(vehicleProblems(draft({ make: '', model: '' })).name).toBe('name_required');
    expect(vehicleProblems(draft({ year: 1970 })).year).toBe('invalid_year');
    expect(vehicleProblems(draft({ capacityTons: null })).capacityTons).toBe('invalid_capacity');
    expect(vehicleProblems(draft({ type: 'flatbed_trailer', capacityTons: 0 })).capacityTons).toBe('invalid_capacity');
    // A tractor head may carry no payload of its own.
    expect(vehicleProblems(draft({ type: 'tractor_head', capacityTons: 0 })).capacityTons).toBeUndefined();
    expect(vehicleProblems(draft({ odometerKm: null })).odometerKm).toBe('invalid_odometer');
    expect(vehicleProblems(draft({ lastServiceOdometerKm: 2000 })).lastServiceOdometerKm).toBe('invalid_odometer');
  });

  it('checks the first documents the same way the store does', () => {
    const document = { key: 'a', type: 'mulkiya' as const, number: 'M-1', issueDate: '2026-01-01', expiryDate: '2026-12-31' };
    expect(vehicleProblems(draft({ documents: [document] }))).toEqual({});
    expect(vehicleProblems(draft({ documents: [{ ...document, number: ' ' }] })).documents).toBe('number_required');
    expect(vehicleProblems(draft({ documents: [{ ...document, expiryDate: '2025-12-31' }] })).documents).toBe('invalid_dates');
    expect(vehicleProblems(draft({ documents: [document, { ...document, key: 'b' }] })).documents).toBe('duplicate_document');
    expect(documentProblems({ number: 'X', issueDate: '', expiryDate: '2026-01-01' })).toEqual({ dates: 'invalid_dates' });
    expect(documentProblems({ number: 'X', issueDate: '2026-01-01', expiryDate: '2026-01-01' })).toEqual({});
  });

  it('proposes a one-year validity', () => {
    // The same day of the following year, as the seeded Mulkiyas and insurance policies run.
    expect(oneYearFrom('2026-12-13')).toBe('2027-12-13');
    expect(oneYearFrom('2026-01-01')).toBe('2027-01-01');
    // 29 February has no anniversary in a common year.
    expect(oneYearFrom('2028-02-29')).toBe('2029-02-28');
  });

  it('writes money for a CSV cell with three decimals and no grouping', () => {
    expect(csvMoney(1234500)).toBe('1234.500');
    expect(csvMoney(0)).toBe('0.000');
  });
});

describe('periods against the records on file', () => {
  it('opens on 90 days only once the fleet records reach that far back', () => {
    expect(defaultFleetPeriod('2026-11-13', '2026-12-13')).toBe('last_30');
    expect(defaultFleetPeriod('2026-09-15', '2026-12-13')).toBe('last_90');
    expect(defaultFleetPeriod('2025-01-01', '2026-12-13')).toBe('last_90');
    expect(defaultFleetPeriod(null, '2026-12-13')).toBe('last_30');
  });

  it('marks the ends of a month the report window cuts', () => {
    const window = { from: '2026-11-13', to: '2026-12-13' };
    expect(partialMonth('2026-11', window)).toEqual({ from: '2026-11-13', to: null });
    expect(partialMonth('2026-12', window)).toEqual({ from: null, to: '2026-12-13' });
    expect(partialMonth('2026-10', { from: '2026-10-01', to: '2026-12-13' })).toEqual({ from: null, to: null });
    expect(partialMonth('2026-12', { from: '2026-12-05', to: '2026-12-13' })).toEqual({ from: '2026-12-05', to: '2026-12-13' });
  });
});
