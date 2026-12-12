import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, daysFromToday, todayISO } from '@/core/date';
import { profitAndLoss } from '@/core/ledger';
import { omr } from '@/core/money';
import { useSettings } from '@/core/settings';
import {
  addDriver,
  addFuelLog,
  addMaintenanceJob,
  addVehicle,
  addVehicleDocument,
  assignTrip,
  cancelMaintenanceJob,
  complianceCounts,
  complianceDocuments,
  completeMaintenanceJob,
  dispatchTrip,
  expiringDocuments,
  expiryStatusOn,
  fleetFuelEfficiency,
  fuelEfficiency,
  fuelSeries,
  getLogistics,
  LEDGER,
  maintenanceByType,
  maintenanceCostPerKm,
  openMaintenanceJobs,
  removeFuelLog,
  renewDocument,
  renewDriverDocument,
  renewDriverIdCard,
  serviceStatus,
  setDriverStatus,
  setVehicleStatus,
  updateDriver,
  updateMaintenanceJob,
  updateVehicle,
  validateLogisticsData,
  vehicleCostSummary,
  vehicleServiceDue,
  lastDays,
  type FuelLog,
} from '..';
import {
  auditCount,
  book,
  deliver,
  driverById,
  ledger,
  ledgerByRef,
  makeDriver,
  makeTrailer,
  makeTruck,
  must,
  resetAll,
  signIn,
  vehicleById,
  world,
} from './helpers';

beforeEach(resetAll);

describe('vehicles', () => {
  it('adds trucks and trailers with generated fleet numbers', () => {
    const truck = makeTruck();
    const second = makeTruck();
    const trailer = makeTrailer();
    expect([truck.code, second.code, trailer.code]).toEqual(['TR-01', 'TR-02', 'TL-01']);
    expect([truck.kind, trailer.kind]).toEqual(['truck', 'trailer']);
    expect(truck.name_en).toBe('Hino 500');
    expect(truck.status).toBe('available');
    expect(truck.lastServiceOdometerKm).toBe(100_000);
    expect(truck.documents.map((d) => d.type)).toEqual(['mulkiya', 'insurance']);
  });

  it('validates plates, capacity, odometer and the default driver', () => {
    const truck = makeTruck();
    const base = { type: 'rigid_truck' as const, plate_en: '9999 ZZ', make: 'Isuzu', model: 'FVR', capacityTons: 9 };
    expect(addVehicle({ ...base, plate_en: ' ' })).toEqual({ ok: false, error: 'plate_required' });
    expect(addVehicle({ ...base, plate_en: truck.plate_en.replace(' ', '') })).toEqual({ ok: false, error: 'duplicate_plate' });
    expect(addVehicle({ ...base, make: '', model: '' })).toEqual({ ok: false, error: 'name_required' });
    expect(addVehicle({ ...base, code: truck.code })).toEqual({ ok: false, error: 'duplicate_code' });
    expect(addVehicle({ ...base, year: 1950 })).toEqual({ ok: false, error: 'invalid_year' });
    expect(addVehicle({ ...base, capacityTons: -1 })).toEqual({ ok: false, error: 'invalid_capacity' });
    expect(addVehicle({ ...base, type: 'flatbed_trailer', capacityTons: 0 })).toEqual({ ok: false, error: 'invalid_capacity' });
    expect(addVehicle({ ...base, odometerKm: 500, lastServiceOdometerKm: 600 })).toEqual({ ok: false, error: 'invalid_odometer' });
    expect(addVehicle({ ...base, defaultDriverId: 'ghost' })).toEqual({ ok: false, error: 'driver_not_found' });
    expect(addVehicle({ ...base, type: 'spaceship' as never })).toEqual({ ok: false, error: 'invalid_type' });
    expect(
      addVehicle({ ...base, documents: [{ type: 'mulkiya', number: 'X', issueDate: daysFromToday(10), expiryDate: daysFromToday(1) }] }),
    ).toEqual({ ok: false, error: 'invalid_dates' });
    expect(getLogistics().vehicles).toHaveLength(1);
  });

  it('updates master data but keeps a truck a truck and the odometer honest', () => {
    const truck = makeTruck();
    const driver = makeDriver();
    const updated = must(updateVehicle(truck.id, { capacityTons: 12, defaultDriverId: driver.id, notes: 'Tail lift fitted', type: 'flatbed' }));
    expect(updated).toMatchObject({ capacityTons: 12, defaultDriverId: driver.id, notes_en: 'Tail lift fitted', type: 'flatbed', kind: 'truck' });
    expect(updateVehicle(truck.id, { type: 'flatbed_trailer' })).toEqual({ ok: false, error: 'invalid_type' });
    must(addFuelLog({ vehicleId: truck.id, litres: 100, cost: omr(26), odometerKm: 100_400 }));
    expect(updateVehicle(truck.id, { odometerKm: 100_300 })).toEqual({ ok: false, error: 'invalid_odometer' });
    expect(must(updateVehicle(truck.id, { odometerKm: 100_450 })).odometerKm).toBe(100_450);
    expect(updateVehicle('ghost', {})).toEqual({ ok: false, error: 'vehicle_not_found' });
  });

  it('controls manual status changes', () => {
    const w = world();
    expect(setVehicleStatus(w.truck.id, 'on_trip')).toEqual({ ok: false, error: 'invalid_status' });
    expect(must(setVehicleStatus(w.truck.id, 'out_of_service')).status).toBe('out_of_service');
    expect(must(setVehicleStatus(w.truck.id, 'available')).status).toBe('available');

    const trip = book(w.client.id);
    must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    must(dispatchTrip(trip.id));
    expect(setVehicleStatus(w.truck.id, 'out_of_service')).toEqual({ ok: false, error: 'vehicle_on_trip' });
    expect(setDriverStatus(w.driver.id, 'on_leave')).toEqual({ ok: false, error: 'driver_on_trip' });

    const other = makeTruck();
    must(addMaintenanceJob({ vehicleId: other.id, type: 'repair', description_en: 'Radiator' }));
    expect(setVehicleStatus(other.id, 'available')).toEqual({ ok: false, error: 'open_maintenance_job' });
  });
});

describe('documents and expiry alerts', () => {
  it('adds, renews and reports documents', () => {
    const truck = makeTruck();
    expect(addVehicleDocument(truck.id, { type: 'mulkiya', number: 'X', issueDate: todayISO(), expiryDate: daysFromToday(365) })).toEqual({
      ok: false,
      error: 'duplicate_document',
    });
    expect(addVehicleDocument(truck.id, { type: 'gate_pass_duqm', number: '', issueDate: todayISO(), expiryDate: daysFromToday(365) })).toEqual({
      ok: false,
      error: 'number_required',
    });
    const withPass = must(addVehicleDocument(truck.id, { type: 'gate_pass_duqm', number: 'SEZAD-1', issueDate: daysFromToday(-360), expiryDate: daysFromToday(5) }));
    const pass = withPass.documents.find((d) => d.type === 'gate_pass_duqm')!;
    expect(renewDocument(truck.id, pass.id, { issueDate: daysFromToday(10), expiryDate: daysFromToday(5) })).toEqual({ ok: false, error: 'invalid_dates' });
    expect(renewDocument(truck.id, 'ghost', { issueDate: todayISO(), expiryDate: daysFromToday(5) })).toEqual({ ok: false, error: 'document_not_found' });
    const renewed = must(renewDocument(truck.id, pass.id, { number: 'SEZAD-2', issueDate: todayISO(), expiryDate: daysFromToday(365) }));
    expect(renewed.documents.find((d) => d.id === pass.id)).toMatchObject({ number: 'SEZAD-2', expiryDate: daysFromToday(365) });
    expect(renewed.documents).toHaveLength(3);
  });

  it('classifies expiry like the core helper: expired, ≤ 7 days critical, ≤ 30 days warning', () => {
    const today = '2026-06-15';
    expect(expiryStatusOn('2026-06-14', today)).toBe('expired');
    expect(expiryStatusOn('2026-06-15', today)).toBe('critical');
    expect(expiryStatusOn('2026-06-22', today)).toBe('critical');
    expect(expiryStatusOn('2026-06-23', today)).toBe('warning');
    expect(expiryStatusOn('2026-07-15', today)).toBe('warning');
    expect(expiryStatusOn('2026-07-16', today)).toBe('ok');
    expect(expiryStatusOn(null, today)).toBe('ok');
  });

  it('builds one flat, sorted alert list across vehicles and drivers', () => {
    const truck = makeTruck({
      documents: [
        { type: 'mulkiya', number: 'MK', issueDate: daysFromToday(-370), expiryDate: daysFromToday(-5) },
        { type: 'insurance', number: 'INS', issueDate: daysFromToday(-360), expiryDate: daysFromToday(4) },
        { type: 'gate_pass_sohar', number: 'GP', issueDate: daysFromToday(-100), expiryDate: daysFromToday(200) },
      ],
    });
    const driver = makeDriver({ licenseExpiry: daysFromToday(20), idCardExpiry: daysFromToday(31), portPassExpiry: daysFromToday(-1), idCardNo: 'ID-7' });
    makeDriver({ licenseExpiry: daysFromToday(400), portPassExpiry: null });

    const alerts = expiringDocuments(getLogistics(), 30);
    expect(alerts.map((a) => [a.ownerKind, a.docType, a.daysLeft, a.expiryStatus])).toEqual([
      ['vehicle', 'mulkiya', -5, 'expired'],
      ['driver', 'port_pass', -1, 'expired'],
      ['vehicle', 'insurance', 4, 'critical'],
      ['driver', 'driving_license', 20, 'warning'],
    ]);
    expect(alerts[0]).toMatchObject({ ownerId: truck.id, ownerCode: truck.code, plate_en: truck.plate_en, number: 'MK' });
    expect(alerts[1]).toMatchObject({ ownerId: driver.id, ownerName_en: driver.name_en, docId: null, plate_en: '' });
    expect(expiringDocuments(getLogistics(), 31).map((a) => a.docType)).toContain('id_card');
    expect(expiringDocuments(getLogistics(), 7)).toHaveLength(3);
    // Every document, including the valid ones: 3 vehicle docs + 3 for the first driver + 1 for the second.
    expect(complianceDocuments(getLogistics())).toHaveLength(7);
    expect(complianceCounts(getLogistics())).toEqual({ expired: 2, critical: 1, warning: 1, ok: 3 });
  });

  it('renews driver documents', () => {
    const driver = makeDriver({ licenseExpiry: daysFromToday(-3), idCardNo: 'ID-1', idCardExpiry: daysFromToday(2) });
    const other = makeDriver();
    expect(renewDriverDocument(driver.id, 'driving_license', { expiryDate: '2026-13-40' })).toEqual({ ok: false, error: 'invalid_dates' });
    expect(renewDriverDocument(driver.id, 'driving_license', { number: other.licenseNo, expiryDate: daysFromToday(700) })).toEqual({
      ok: false,
      error: 'duplicate_license',
    });
    expect(must(renewDriverDocument(driver.id, 'driving_license', { expiryDate: daysFromToday(700) })).licenseExpiry).toBe(daysFromToday(700));
    expect(must(renewDriverIdCard(driver.id, { idCardNo: 'ID-2', expiryDate: daysFromToday(730) }))).toMatchObject({
      idCardNo: 'ID-2',
      idCardExpiry: daysFromToday(730),
    });
    expect(expiringDocuments(getLogistics(), 30).filter((a) => a.ownerId === driver.id)).toHaveLength(0);
  });
});

describe('drivers', () => {
  it('adds and updates drivers with validation', () => {
    const driver = makeDriver();
    expect(driver.code).toBe('DRV-01');
    expect(driver.nationality).toBe('OM');
    expect(addDriver({ licenseNo: 'Z1', licenseExpiry: daysFromToday(100) })).toEqual({ ok: false, error: 'name_required' });
    expect(addDriver({ name_en: 'A', licenseNo: ' ', licenseExpiry: daysFromToday(100) })).toEqual({ ok: false, error: 'license_required' });
    expect(addDriver({ name_en: 'A', licenseNo: driver.licenseNo, licenseExpiry: daysFromToday(100) })).toEqual({ ok: false, error: 'duplicate_license' });
    expect(addDriver({ name_en: 'A', licenseNo: 'Z2', licenseExpiry: 'soon' })).toEqual({ ok: false, error: 'invalid_dates' });
    expect(addDriver({ name_en: 'A', licenseNo: 'Z3', licenseExpiry: daysFromToday(100), allowance: { perKm: 1.5 } })).toEqual({
      ok: false,
      error: 'invalid_amount',
    });
    const updated = must(updateDriver(driver.id, { phone: '+968 9000 0000', allowance: { perTrip: omr(5) }, nationality: 'in' }));
    expect(updated).toMatchObject({ phone: '+968 9000 0000', nationality: 'IN', allowance: { perTrip: 5000, perKm: 16 } });
    expect(must(setDriverStatus(driver.id, 'on_leave')).status).toBe('on_leave');
    expect(setDriverStatus(driver.id, 'on_trip')).toEqual({ ok: false, error: 'invalid_status' });
  });
});

describe('fuel logs', () => {
  it('splits the pump amount into net + input VAT and posts FUEL', () => {
    const truck = makeTruck();
    const { log } = must(addFuelLog({ vehicleId: truck.id, litres: 200, cost: omr(52.5), odometerKm: 100_600, station: 'Shell Rusayl' }));
    expect(log.number).toMatch(/^FL-\d{4}-\d{5}$/);
    // 52.500 gross at 5% → 50.000 net + 2.500 VAT
    expect([log.cost, log.net, log.vat]).toEqual([52500, 50000, 2500]);
    expect(log.station_ar).toBe('Shell Rusayl');
    const [posting] = ledgerByRef(log.number);
    expect(posting).toMatchObject({ category: LEDGER.FUEL, kind: 'direct_cost', amount: 50000, vat: 2500, date: todayISO(), dimension: truck.plate_en });
    expect(vehicleById(truck.id).odometerKm).toBe(100_600);
    expect(profitAndLoss(ledger(), { sector: 'logistics' })).toMatchObject({ directCost: 50000, inputVat: 2500 });
  });

  it('follows the VAT configuration: disabled, and another rate', () => {
    const truck = makeTruck();
    useSettings.setState({ vatEnabled: false });
    const off = must(addFuelLog({ vehicleId: truck.id, litres: 200, cost: omr(52.5), odometerKm: 100_600 })).log;
    expect([off.net, off.vat]).toEqual([52500, 0]);
    useSettings.setState({ vatEnabled: true, vatRatePct: 10 });
    const ten = must(addFuelLog({ vehicleId: truck.id, litres: 200, cost: omr(52.5), odometerKm: 101_200 })).log;
    // 52,500 × 100 / 110 = 47,727.27 → 47,727 net, 4,773 VAT (never loses a baisa)
    expect([ten.net, ten.vat]).toEqual([47727, 4773]);
    expect(ten.net + ten.vat).toBe(ten.cost);
    expect(ledgerByRef(ten.number)[0]).toMatchObject({ amount: 47727, vat: 4773 });
  });

  it('validates the entry and the odometer against the vehicle’s other fills', () => {
    const truck = makeTruck();
    const trailer = makeTrailer();
    const ok = { vehicleId: truck.id, litres: 150, cost: omr(39), odometerKm: 100_500 };
    expect(addFuelLog({ ...ok, vehicleId: 'ghost' })).toEqual({ ok: false, error: 'vehicle_not_found' });
    expect(addFuelLog({ ...ok, vehicleId: trailer.id })).toEqual({ ok: false, error: 'not_a_truck' });
    expect(addFuelLog({ ...ok, litres: 0 })).toEqual({ ok: false, error: 'invalid_litres' });
    expect(addFuelLog({ ...ok, cost: 0 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(addFuelLog({ ...ok, cost: 39000.5 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(addFuelLog({ ...ok, date: daysFromToday(1) })).toEqual({ ok: false, error: 'invalid_date' });
    expect(addFuelLog({ ...ok, odometerKm: 0 })).toEqual({ ok: false, error: 'invalid_odometer' });
    expect(addFuelLog({ ...ok, driverId: 'ghost' })).toEqual({ ok: false, error: 'driver_not_found' });
    expect(addFuelLog({ ...ok, tripId: 'ghost' })).toEqual({ ok: false, error: 'trip_not_found' });

    must(addFuelLog({ ...ok, date: daysFromToday(-4), odometerKm: 100_500 }));
    must(addFuelLog({ ...ok, date: daysFromToday(-1), odometerKm: 101_100 }));
    expect(addFuelLog({ ...ok, date: todayISO(), odometerKm: 101_000 })).toEqual({ ok: false, error: 'odometer_below_previous' });
    // A back-dated entry must sit between its neighbours.
    expect(addFuelLog({ ...ok, date: daysFromToday(-3), odometerKm: 101_200 })).toEqual({ ok: false, error: 'odometer_above_later' });
    expect(addFuelLog({ ...ok, date: daysFromToday(-3), odometerKm: 100_400 })).toEqual({ ok: false, error: 'odometer_below_previous' });
    expect(addFuelLog({ ...ok, date: daysFromToday(-3), odometerKm: 100_800 }).ok).toBe(true);
    expect(getLogistics().fuelLogs).toHaveLength(3);
    expect(vehicleById(truck.id).odometerKm).toBe(101_100);

    const w = world();
    const otherTrip = book(w.client.id);
    must(assignTrip(otherTrip.id, { truckId: w.truck.id, driverId: w.driver.id }));
    expect(addFuelLog({ ...ok, date: todayISO(), odometerKm: 101_500, tripId: otherTrip.id })).toEqual({ ok: false, error: 'trip_vehicle_mismatch' });
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('measures km/L full-to-full, including a partial fill in between', () => {
    const truck = makeTruck({ odometerKm: 10_000 });
    const fill = (daysAgo: number, odometerKm: number, litres: number, fullTank = true) =>
      must(addFuelLog({ vehicleId: truck.id, date: daysFromToday(-daysAgo), odometerKm, litres, cost: Math.round(litres * 260), fullTank }));

    expect(fill(30, 10_000, 180).kmPerLitre).toBeNull(); // first fill: nothing to measure against
    expect(fill(25, 10_600, 200).kmPerLitre).toBeCloseTo(3.0, 10);
    expect(fill(20, 11_200, 200).kmPerLitre).toBeCloseTo(3.0, 10);
    const third = fill(15, 11_800, 200);
    expect(third).toMatchObject({ efficiencyAlert: false });
    expect(third.trailingAverage).toBeCloseTo(3.0, 10);

    // 300 km later a partial top-up of 60 L, then 300 km more and 140 L to the brim:
    // 600 km on 60 + 140 = 200 L → still 3.0 km/L, measured on the full fill only.
    const partial = fill(12, 12_100, 60, false);
    expect(partial).toMatchObject({ kmPerLitre: null, efficiencyAlert: false });
    const afterPartial = fill(10, 12_400, 140);
    expect(afterPartial.kmPerLitre).toBeCloseTo(3.0, 10);

    const efficiency = fuelEfficiency(getLogistics(), truck.id);
    expect(efficiency.fills).toHaveLength(6);
    expect(efficiency.averageKmPerLitre).toBeCloseTo(2400 / 800, 10);
    expect(efficiency.totalLitres).toBe(980);
    // Net per litre: every fill costs 260 gross per litre → 247.619… net
    expect(efficiency.averageCostPerLitre).toBeCloseTo(efficiency.totalCost / 980, 10);
    expect(efficiency.totalGross).toBe(980 * 260);
    expect(efficiency.alerts).toHaveLength(0);
  });

  it('raises an alert only when a fill is MORE than 15% below the trailing average', () => {
    const run = (lastKm: number) => {
      const truck = makeTruck({ odometerKm: 50_000 });
      const add = (daysAgo: number, odometerKm: number) =>
        must(addFuelLog({ vehicleId: truck.id, date: daysFromToday(-daysAgo), odometerKm, litres: 200, cost: omr(52) }));
      add(20, 50_000);
      add(16, 50_600); // 3.0
      add(12, 51_200); // 3.0
      return { truck, result: add(8, 51_200 + lastKm) };
    };
    // 510 km on 200 L = 2.55 km/L — exactly 15% below 3.0: no alert.
    const boundary = run(510);
    expect(boundary.result.kmPerLitre).toBeCloseTo(2.55, 10);
    expect(boundary.result.dropPct).toBeCloseTo(15, 8);
    expect(boundary.result.efficiencyAlert).toBe(false);
    // 509 km → 2.545 km/L: alert.
    const below = run(509);
    expect(below.result.efficiencyAlert).toBe(true);
    expect(fuelEfficiency(getLogistics(), below.truck.id)).toMatchObject({ hasActiveAlert: true });
    expect(fuelEfficiency(getLogistics(), below.truck.id).alerts.map((f) => f.log.id)).toEqual([below.result.log.id]);
    expect(fleetFuelEfficiency(getLogistics()).alertVehicleIds).toEqual([below.truck.id]);
    // 480 km → 2.4 km/L, 20% down.
    const clear = run(480);
    expect(clear.result).toMatchObject({ efficiencyAlert: true });
    expect(clear.result.dropPct).toBeCloseTo(20, 8);
  });

  it('needs two measured intervals before it can alert, and uses at most the last five', () => {
    const mk = (id: number, odometerKm: number, litres: number): FuelLog => ({
      id: `f${id}`,
      number: `FL-${id}`,
      vehicleId: 'v',
      driverId: null,
      date: addDays('2026-01-01', id),
      station_ar: '',
      station_en: '',
      litres,
      cost: litres * 260,
      net: litres * 250,
      vat: litres * 10,
      odometerKm,
      fullTank: true,
      tripId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: 'x',
    });
    // One interval of history only → no trailing average yet, so a poor fill cannot alert.
    const early = fuelSeries([mk(1, 1000, 100), mk(2, 1300, 100), mk(3, 1400, 100)]);
    expect(early.map((f) => f.kmPerLitre)).toEqual([null, 3, 1]);
    expect(early[2]).toMatchObject({ trailingAverage: null, alert: false });

    // Seven intervals: 2, 2, then 3 ×5. The eighth is judged against the last five (3.0), not all seven.
    const logs = [mk(1, 0, 100), mk(2, 200, 100), mk(3, 400, 100)];
    for (let i = 0; i < 5; i++) logs.push(mk(4 + i, 700 + i * 300, 100));
    logs.push(mk(9, 1900 + 250, 100)); // 2.5 km/L: 16.7% below 3.0, but only about 8% below the all-time 2.71
    const series = fuelSeries([...logs].reverse()); // input order does not matter
    const last = series[series.length - 1];
    expect(last.trailingAverage).toBeCloseTo(3.0, 10);
    expect(last.alert).toBe(true);
  });

  it('removes a mistaken fuel log and takes its cost back out of the ledger', () => {
    const truck = makeTruck();
    const { log } = must(addFuelLog({ vehicleId: truck.id, litres: 100, cost: omr(26.25), odometerKm: 100_300 }));
    expect(removeFuelLog(log.id, '')).toEqual({ ok: false, error: 'reason_required' });
    expect(removeFuelLog('ghost', 'x')).toEqual({ ok: false, error: 'fuel_log_not_found' });
    const before = auditCount();
    must(removeFuelLog(log.id, 'Entered against the wrong truck'));
    expect(auditCount()).toBe(before + 1);
    expect(getLogistics().fuelLogs).toHaveLength(0);
    expect(ledgerByRef(log.number).reduce((sum, entry) => sum + entry.amount, 0)).toBe(0);
    expect(ledgerByRef(log.number).reduce((sum, entry) => sum + entry.vat, 0)).toBe(0);
    expect(ledgerByRef(log.number)).toHaveLength(2); // append-only: the posting and its reversal
  });
});

describe('maintenance jobs', () => {
  it('puts the vehicle in the workshop while a job is open and posts nothing yet', () => {
    const truck = makeTruck();
    const job = must(
      addMaintenanceJob({ vehicleId: truck.id, type: 'repair', description_en: 'Gearbox overhaul', vendor_en: 'Darwas workshop', labourCost: omr(60), partsCost: omr(340) }),
    );
    expect(job).toMatchObject({ status: 'open', odometerKm: 100_000, description_ar: 'Gearbox overhaul', vat: 0, completedDate: null });
    expect(job.number).toMatch(/^MJ-\d{4}-\d{5}$/);
    expect(vehicleById(truck.id).status).toBe('in_workshop');
    expect(ledger()).toHaveLength(0);
    expect(openMaintenanceJobs(getLogistics()).map((j) => j.id)).toEqual([job.id]);

    expect(addMaintenanceJob({ vehicleId: truck.id, type: 'repair' })).toEqual({ ok: false, error: 'description_required' });
    expect(addMaintenanceJob({ vehicleId: 'ghost', type: 'repair', description_en: 'x' })).toEqual({ ok: false, error: 'vehicle_not_found' });
    expect(addMaintenanceJob({ vehicleId: truck.id, type: 'repair', description_en: 'x', partsCost: 1.5 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(addMaintenanceJob({ vehicleId: truck.id, type: 'repair', description_en: 'x', date: daysFromToday(2) })).toEqual({ ok: false, error: 'invalid_date' });
    expect(addMaintenanceJob({ vehicleId: truck.id, type: 'paint' as never, description_en: 'x' })).toEqual({ ok: false, error: 'invalid_type' });
  });

  it('posts MAINTENANCE with input VAT on completion and returns the vehicle to service', () => {
    const truck = makeTruck();
    const job = must(addMaintenanceJob({ vehicleId: truck.id, type: 'tires', description_en: 'Two steer tyres', labourCost: omr(8), partsCost: omr(230) }));
    must(updateMaintenanceJob(job.id, { partsCost: omr(236) }));
    const before = auditCount();
    const done = must(completeMaintenanceJob(job.id, { labourCost: omr(8.5) }));
    expect(auditCount()).toBe(before + 1);
    // 8.500 + 236.000 = 244.500 net; VAT 5% = 12.225
    expect(done).toMatchObject({ status: 'completed', labourCost: 8500, partsCost: 236000, vat: 12225, completedDate: todayISO(), completedBy: 'LG-1001' });
    expect(ledgerByRef(done.number)).toHaveLength(1);
    expect(ledgerByRef(done.number)[0]).toMatchObject({ category: LEDGER.MAINTENANCE, kind: 'direct_cost', amount: 244500, vat: 12225, dimension: truck.plate_en });
    expect(vehicleById(truck.id).status).toBe('available');
    // A tyre job does not reset the service counter.
    expect(vehicleById(truck.id).lastServiceOdometerKm).toBe(100_000);

    expect(completeMaintenanceJob(job.id)).toEqual({ ok: false, error: 'job_already_completed' });
    expect(updateMaintenanceJob(job.id, { partsCost: 0 })).toEqual({ ok: false, error: 'job_already_completed' });
    expect(cancelMaintenanceJob(job.id)).toEqual({ ok: false, error: 'job_already_completed' });
    expect(completeMaintenanceJob('ghost')).toEqual({ ok: false, error: 'job_not_found' });
    expect(ledger()).toHaveLength(1);
  });

  it('records no VAT for a non-vatable job or when VAT is disabled', () => {
    const truck = makeTruck();
    const internal = must(addMaintenanceJob({ vehicleId: truck.id, type: 'repair', description_en: 'In-house weld', labourCost: omr(20), vatable: false }));
    expect(must(completeMaintenanceJob(internal.id)).vat).toBe(0);
    useSettings.setState({ vatEnabled: false });
    const external = must(addMaintenanceJob({ vehicleId: truck.id, type: 'repair', description_en: 'Brake linings', partsCost: omr(100) }));
    expect(must(completeMaintenanceJob(external.id)).vat).toBe(0);
    useSettings.setState({ vatEnabled: true, vatRatePct: 7.5 });
    const third = must(addMaintenanceJob({ vehicleId: truck.id, type: 'repair', description_en: 'Alternator', partsCost: omr(77.7) }));
    // 77,700 × 7.5% = 5,827.5 → 5,828
    expect(must(completeMaintenanceJob(third.id)).vat).toBe(5828);
  });

  it('resets the service reading for a service job and keeps the vehicle in the workshop until its last job closes', () => {
    const truck = makeTruck({ odometerKm: 112_000, lastServiceOdometerKm: 100_500, serviceIntervalKm: 10_000 });
    expect(serviceStatus(vehicleById(truck.id))).toMatchObject({ status: 'overdue', kmSinceService: 11_500, kmRemaining: -1500, nextServiceAtKm: 110_500 });
    expect(vehicleServiceDue(getLogistics()).map((s) => s.vehicleId)).toEqual([truck.id]);

    const service = must(addMaintenanceJob({ vehicleId: truck.id, type: 'service', description_en: 'Oil and filters', odometerKm: 112_050, partsCost: omr(60) }));
    const tyres = must(addMaintenanceJob({ vehicleId: truck.id, type: 'tires', description_en: 'Rotate tyres' }));
    must(completeMaintenanceJob(service.id));
    expect(vehicleById(truck.id)).toMatchObject({ status: 'in_workshop', lastServiceOdometerKm: 112_050, lastServiceDate: todayISO(), odometerKm: 112_050 });
    expect(serviceStatus(vehicleById(truck.id))).toMatchObject({ status: 'ok', kmSinceService: 0, kmRemaining: 10_000 });
    expect(vehicleServiceDue(getLogistics())).toEqual([]);
    expect(vehicleServiceDue(getLogistics(), { includeOk: true })).toHaveLength(1);

    must(cancelMaintenanceJob(tyres.id));
    expect(vehicleById(truck.id).status).toBe('available');
    expect(getLogistics().maintenanceJobs).toHaveLength(1);
    expect(validateLogisticsData(getLogistics())).toEqual([]);
  });

  it('flags a service that is due soon and ignores vehicles without a km interval', () => {
    const soon = makeTruck({ odometerKm: 108_600, lastServiceOdometerKm: 100_000, serviceIntervalKm: 10_000 });
    makeTrailer();
    expect(serviceStatus(vehicleById(soon.id))).toMatchObject({ status: 'due_soon', kmRemaining: 1400 });
    expect(vehicleServiceDue(getLogistics()).map((s) => s.status)).toEqual(['due_soon']);
  });

  it('validates the completion', () => {
    const truck = makeTruck();
    const job = must(addMaintenanceJob({ vehicleId: truck.id, type: 'inspection', description_en: 'Annual inspection', date: daysFromToday(-3) }));
    expect(completeMaintenanceJob(job.id, { completedDate: daysFromToday(-4) })).toEqual({ ok: false, error: 'invalid_date' });
    expect(completeMaintenanceJob(job.id, { completedDate: daysFromToday(1) })).toEqual({ ok: false, error: 'invalid_date' });
    expect(completeMaintenanceJob(job.id, { labourCost: -1 })).toEqual({ ok: false, error: 'invalid_amount' });
    expect(must(completeMaintenanceJob(job.id, { completedDate: daysFromToday(-2), labourCost: omr(15), vatable: false }))).toMatchObject({
      completedDate: daysFromToday(-2),
      vat: 0,
    });
    expect(ledger()[0].date).toBe(daysFromToday(-2));
  });
});

describe('running costs', () => {
  it('summarises fuel, maintenance and cost per km for a vehicle and the fleet rate per km', () => {
    const w = world(); // truck odometer 100,000
    const job = must(addMaintenanceJob({ vehicleId: w.truck.id, type: 'repair', description_en: 'Brake pads', date: daysFromToday(-8), labourCost: omr(10), partsCost: omr(50), vatable: false }));
    must(completeMaintenanceJob(job.id, { completedDate: daysFromToday(-8) }));
    must(addFuelLog({ vehicleId: w.truck.id, date: daysFromToday(-10), odometerKm: 100_000, litres: 200, cost: omr(52.5) }));
    must(addFuelLog({ vehicleId: w.truck.id, date: daysFromToday(-5), odometerKm: 100_600, litres: 200, cost: omr(52.5) }));
    deliver(w); // + 215 km → odometer 100,815

    const period = lastDays(30);
    const summary = vehicleCostSummary(getLogistics(), w.truck.id, period);
    expect(summary).toMatchObject({
      fuelCost: 100_000, // 2 × 50.000 net
      fuelLitres: 400,
      maintenanceCost: 60_000,
      runningCost: 160_000,
      km: 815,
      trips: 1,
      revenue: omr(100),
      tripCosts: 7440,
    });
    expect(summary.costPerKm).toBeCloseTo(160_000 / 815, 10);

    const rate = maintenanceCostPerKm(getLogistics());
    expect(rate).toMatchObject({ cost: 60_000, km: 815 });
    expect(rate.perKm).toBeCloseTo(60_000 / 815, 10);
    expect(maintenanceByType(getLogistics(), period)).toEqual([{ type: 'repair', jobs: 1, labourCost: 10_000, partsCost: 50_000, total: 60_000 }]);

    // A period that excludes everything reports zeros and no rate.
    const old = vehicleCostSummary(getLogistics(), w.truck.id, { from: daysFromToday(-400), to: daysFromToday(-300) });
    expect(old).toMatchObject({ fuelCost: 0, maintenanceCost: 0, km: 0, costPerKm: null, trips: 0 });
  });

  it('falls back to delivered trip distance when there are no odometer readings', () => {
    const w = world();
    deliver(w);
    const rate = maintenanceCostPerKm(getLogistics());
    expect(rate).toMatchObject({ cost: 0, km: 215, perKm: 0 });
  });
});

describe('roles', () => {
  it('lets only fleet roles change fleet records', () => {
    const truck = makeTruck();
    const driver = makeDriver();
    for (const role of ['dispatcher', 'logistics_accountant', 'waiter'] as const) {
      signIn(role);
      expect(addVehicle({ type: 'tipper', plate_en: '1 A', make: 'M', model: 'N', capacityTons: 18 })).toEqual({ ok: false, error: 'forbidden' });
      expect(updateVehicle(truck.id, { capacityTons: 1 })).toEqual({ ok: false, error: 'forbidden' });
      expect(setVehicleStatus(truck.id, 'out_of_service')).toEqual({ ok: false, error: 'forbidden' });
      expect(renewDocument(truck.id, truck.documents[0].id, { issueDate: todayISO(), expiryDate: daysFromToday(9) })).toEqual({ ok: false, error: 'forbidden' });
      expect(addDriver({ name_en: 'X', licenseNo: 'Q', licenseExpiry: daysFromToday(9) })).toEqual({ ok: false, error: 'forbidden' });
      expect(setDriverStatus(driver.id, 'on_leave')).toEqual({ ok: false, error: 'forbidden' });
      expect(addFuelLog({ vehicleId: truck.id, litres: 10, cost: omr(2.6), odometerKm: 100_050 })).toEqual({ ok: false, error: 'forbidden' });
      expect(addMaintenanceJob({ vehicleId: truck.id, type: 'repair', description_en: 'x' })).toEqual({ ok: false, error: 'forbidden' });
    }
    signIn('fleet_supervisor');
    expect(addFuelLog({ vehicleId: truck.id, litres: 10, cost: omr(2.6), odometerKm: 100_050 }).ok).toBe(true);
    expect(getLogistics().fuelLogs[0].createdBy).toBe('LG-1003');
    expect(driverById(driver.id).status).toBe('available');
  });
});
