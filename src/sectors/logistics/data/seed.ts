/**
 * Deterministic demo data for the logistics sector.
 *
 * `buildLogisticsSeed()` simulates the last 30 days of a ten-truck fleet at the
 * scale of the ledger baseline (about 45,000 OMR of revenue a month): each
 * truck works through its lanes day after day, runs empty to its next load,
 * rests when the driver's hours are used up, burns fuel against its odometer,
 * visits the workshop and leaves a trail of waybills, fuel logs, job cards
 * and invoices that all agree with one another. Earlier months exist as the
 * monthly ledger summaries plus the open items carried over from them (the
 * older invoices and the waybills behind them). Dates are relative to today,
 * so expiry alerts, receivables aging and the live trip board are always
 * meaningful.
 *
 * The volume is bounded by the storage budget of the persisted store: a month
 * of waybills at this scale is about 630,000 characters, so trips older than a
 * few days are stored compactly (no signature image, only the status steps
 * that matter).
 *
 * Today's scenario (see the API reference for the full list):
 *  - TR-01 … TR-07 are on the road (2 dispatched, 4 in transit — one delayed,
 *    one dispatched under a manager override — and 1 at a border checkpoint);
 *  - TR-08 is in the workshop, TR-09 cannot be dispatched (Mulkiya expired),
 *    TR-10 is free and assigned to a booked waybill;
 *  - 2 booked waybills (one assigned and ready, one waiting for a truck).
 */
import type { AuditActor, AuditEvent } from '@/core/audit';
import { DEMO_ACCOUNTS } from '@/core/auth';
import { COMPANY } from '@/core/company';
import { addDays, addMonths, atOmanTime, daysBetween, endOfMonth, fiscalYearOf, monthKey, startOfMonth, toOmanDate } from '@/core/date';
import { buildMonthlyBaseline, type LedgerInput } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import { computeTotals, omr, roundBaisa, splitGross, vatOnNet } from '@/core/money';
import { formatDocNumber } from '@/core/numbering';
import type { Baisa, ISODate } from '@/core/types';
import { LEDGER, LEDGER_REF, documentPostings } from './ledger';
import { defaultGateFees, getLocation, routeBetween, routeDistance } from './locations';
import { contractInvoiceLine, dueDateFor, waybillInvoiceLine } from './selectors/finance';
import { CLIENT_SPECS, DRIVER_SPECS, TRAILER_SPECS, TRUCK_SPECS, type TruckSpec, type VehicleSpec } from './seed/master';
import { JOB_SPECS, LANES, NOTES, RECEIVERS, STATIONS, type JobSpec, type LaneSpec } from './seed/lanes';
import type {
  Client,
  Contract,
  Driver,
  FuelLog,
  Invoice,
  LogisticsData,
  MaintenanceJob,
  Payment,
  PaymentMethod,
  Trip,
  TripStatus,
  Vehicle,
} from './types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Seeded documents were issued under the standard Oman VAT rate. */
const SEED_VAT_PCT = COMPANY.defaultVatPct;
const OMAN_OFFSET = 4 * HOUR;
/** Simulated history window in days: the fleet's documents at full scale (the trailing 30 days every KPI looks at). */
const WINDOW_DAYS = 30;
/** Waybills picked up within this many days keep their checkpoint log and the receiver's signature; older ones are stored compactly. */
const DETAIL_DAYS = 4;
/** A run at least this long starts on a full tank and ends with a fill at the destination, linked to the trip. */
const LINKED_FILL_KM = 500;
/** Before such a run the tank is topped up once the truck has covered this many km since its last fill. */
const TOP_UP_KM = 520;
/** Hours a driver spends at the wheel in one day before he stops for the night. */
const MAX_DUTY_HOURS = 10.5;

/** Seed of the pseudo-random generator behind every drawn value. */
const SEED = 0x13529bb;

const STAFF = { manager: 'LG-1001', dispatcher: 'LG-1002', fleet: 'LG-1003', accountant: 'LG-1004' } as const;

const iso = (ms: number) => new Date(ms).toISOString();
const pad = (value: number, size = 2) => String(value).padStart(size, '0');
const round1 = (value: number) => Math.round(value * 10) / 10;
const ceilHour = (ms: number) => Math.ceil(ms / HOUR) * HOUR;
const vehicleId = (code: string) => `veh_${code.toLowerCase().replace('-', '')}`;
const clientId = (key: string) => `cl_${key.toLowerCase()}`;
const driverId = (index: number) => `drv_${pad(index + 1)}`;

/** Everything `buildLogisticsSeed` produces. */
export interface LogisticsSeed {
  data: LogisticsData;
  /** Highest sequence used per document prefix and fiscal year (feed to `ensureDocSequence`). */
  sequences: { prefix: string; year: number; seq: number }[];
  /** Historical audit entries for `seedAuditOnce`. */
  auditEvents: AuditEvent[];
}

/** Gross diesel pump price (baisa per litre) for a month — set monthly in Oman, 0.255–0.266 here. */
function dieselPrice(date: ISODate): Baisa {
  const [year, month] = date.split('-').map(Number) as [number, number];
  return [258, 262, 255, 266][(year * 12 + month) % 4];
}

function actor(employeeId: string): AuditActor {
  const account = DEMO_ACCOUNTS.find((a) => a.employeeId === employeeId);
  return {
    id: employeeId,
    name_en: account?.name_en ?? employeeId,
    name_ar: account?.name_ar ?? employeeId,
    role: account?.role ?? 'logistics_manager',
  };
}

interface FuelDraft {
  truck: TruckSpec;
  driverIndex: number;
  at: number;
  locationId: string;
  /** Km on the simulated clock (added to the opening odometer afterwards). */
  km: number;
  litres: number;
  fullTank: boolean;
  trip: Trip | null;
}

interface JobDraft {
  spec: JobSpec;
  date: ISODate;
  /** Truck km on the simulated clock when the job was done (truck jobs only). */
  km: number;
}

interface TruckRun {
  spec: TruckSpec;
  km: number;
  kmSinceFull: number;
  litresSinceFull: number;
  fills: number;
  /** Oman date the driving hours below belong to. */
  dutyDate: ISODate;
  /** Hours at the wheel on `dutyDate`. */
  dutyHours: number;
}

/**
 * Build the complete, internally consistent demo state as of `now`.
 * The same `now` always yields the same data.
 */
export function buildLogisticsSeed(now: number = Date.now()): LogisticsSeed {
  // Fixed generator seed: the demo is identical on every machine. Each truck's history is drawn from a stream
  // of its own (see the fleet history below), so one truck's duty can change without disturbing the others.
  let tools = seededTools(SEED);
  const today = toOmanDate(now);
  /** Today 00:00 Oman time — the history is laid out against it so it does not depend on the time of day. */
  const anchor = Date.parse(atOmanTime(today, 0));
  const day = (offset: number): ISODate => addDays(today, offset);
  const at = (offset: number, hour: number, minute = 0) => Date.parse(atOmanTime(day(offset), hour, minute));

  /* ------------------------------- master data ------------------------------ */

  const clients: Client[] = CLIENT_SPECS.map((spec, index) => ({
    id: clientId(spec.key),
    code: `CL-${pad(index + 1, 3)}`,
    name_ar: spec.name_ar,
    name_en: spec.name_en,
    cr: spec.cr,
    vatin: spec.vatin,
    contactName_ar: spec.contactName_ar,
    contactName_en: spec.contactName_en,
    phone: spec.phone,
    email: spec.email,
    address_ar: spec.address_ar,
    address_en: spec.address_en,
    paymentTermsDays: spec.paymentTermsDays,
    creditLimit: spec.creditLimit,
    active: true,
    createdAt: iso(at(-(690 - index * 41), 9, 30)),
  }));
  const clientByKey = new Map(CLIENT_SPECS.map((spec, index) => [spec.key, clients[index]]));

  const drivers: Driver[] = DRIVER_SPECS.map((spec, index) => ({
    id: driverId(index),
    code: `DRV-${pad(index + 1)}`,
    name_ar: spec.name_ar,
    name_en: spec.name_en,
    nationality: spec.nationality,
    phone: spec.phone,
    licenseNo: spec.licenseNo,
    licenseClass: spec.licenseClass,
    licenseExpiry: day(spec.licenseIn),
    idCardNo: spec.idCardNo,
    idCardExpiry: day(spec.idCardIn),
    portPassExpiry: spec.portPassIn === null ? null : day(spec.portPassIn),
    status: 'available',
    allowance: { perTrip: spec.perTrip, perKm: spec.perKm },
    createdAt: iso(at(-(640 - index * 33), 8)),
  }));

  const makeVehicle = (spec: VehicleSpec, kind: Vehicle['kind'], defaultDriverId: string | null, index: number): Vehicle => ({
    id: vehicleId(spec.code),
    code: spec.code,
    kind,
    type: spec.type,
    plate_ar: spec.plate_ar,
    plate_en: spec.plate_en,
    name_ar: spec.name_ar,
    name_en: spec.name_en,
    make: spec.make,
    model: spec.model,
    year: Number(today.slice(0, 4)) - spec.ageYears,
    capacityTons: spec.capacityTons,
    capacityCbm: spec.capacityCbm,
    odometerKm: spec.odometerKm,
    serviceIntervalKm: spec.serviceIntervalKm,
    lastServiceOdometerKm: spec.serviceIntervalKm > 0 ? spec.odometerKm - spec.kmSinceService : 0,
    lastServiceDate: day(-spec.lastServiceDaysAgo),
    status: 'available',
    defaultDriverId,
    documents: spec.documents.map((document) => ({
      id: `doc_${spec.code.toLowerCase().replace('-', '')}_${document.type}`,
      type: document.type,
      number: document.number,
      issueDate: day(document.expiresIn - 365),
      expiryDate: day(document.expiresIn),
    })),
    notes_ar: '',
    notes_en: '',
    createdAt: iso(at(-(600 - index * 29), 10)),
  });
  const trucks = TRUCK_SPECS.map((spec, index) => makeVehicle(spec, 'truck', driverId(spec.driver), index));
  const trailers = TRAILER_SPECS.map((spec, index) => makeVehicle(spec, 'trailer', null, index + TRUCK_SPECS.length));
  const vehicles = [...trucks, ...trailers];
  const vehicleByCode = new Map(vehicles.map((vehicle) => [vehicle.code, vehicle]));
  const trailerSpecByCode = new Map(TRAILER_SPECS.map((spec) => [spec.code, spec]));
  const truckSpecByCode = new Map(TRUCK_SPECS.map((spec) => [spec.code, spec]));

  /* -------------------------------- contracts ------------------------------- */

  const thisMonth = startOfMonth(today);
  const contractAStart = addMonths(thisMonth, -2);
  const contractBStart = addMonths(thisMonth, -1);
  const contracts: Contract[] = [
    {
      id: 'ctr_a',
      number: '',
      clientId: clientId('C02'),
      title_ar: 'نقل الإسمنت الشهري من مصنع صور إلى مستودع إبراء',
      title_en: 'Monthly cement haulage from the Sur plant to the Ibra depot',
      monthlyRate: omr(3400),
      startDate: contractAStart,
      endDate: addDays(addMonths(contractAStart, 12), -1),
      vehicleIds: [vehicleId('TR-08'), vehicleId('TR-09')],
      invoicedMonths: [],
      createdAt: iso(Date.parse(atOmanTime(addDays(contractAStart, -9), 11))),
      createdBy: STAFF.manager,
    },
    {
      id: 'ctr_b',
      number: '',
      clientId: clientId('C04'),
      title_ar: 'التوزيع اليومي للمواد الغذائية من مسقط إلى نزوى',
      title_en: 'Daily foodstuff distribution from Muscat to Nizwa',
      monthlyRate: omr(3100),
      startDate: contractBStart,
      endDate: addDays(addMonths(contractBStart, 12), -1),
      vehicleIds: [vehicleId('TR-06')],
      invoicedMonths: [],
      createdAt: iso(Date.parse(atOmanTime(addDays(contractBStart, -6), 12, 15))),
      createdBy: STAFF.manager,
    },
  ];
  const contractFor = (lane: LaneSpec, pickupDate: ISODate): Contract | null => {
    const contract = lane.contract === 'A' ? contracts[0] : lane.contract === 'B' ? contracts[1] : null;
    return contract && pickupDate >= contract.startDate ? contract : null;
  };

  /* ---------------------------------- trips --------------------------------- */

  const trips: Trip[] = [];
  const fuelDrafts: FuelDraft[] = [];
  const jobDrafts: JobDraft[] = [];
  let receiverCursor = 0;

  const trackingCode = (): string => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 10; i++) code += alphabet[tools.int(0, alphabet.length - 1)];
    return code;
  };

  const signature = (): string => {
    let x = 6;
    let path = `M${x} ${tools.int(18, 30)}`;
    for (let i = 0; i < 5; i++) {
      x += tools.int(14, 21);
      path += `Q${x - tools.int(4, 9)} ${tools.int(4, 36)} ${x} ${tools.int(14, 30)}`;
    }
    return `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><path d="${path}" fill="none" stroke="#1d2b3a" stroke-width="1.6" stroke-linecap="round"/></svg>`,
    )}`;
  };

  const pushEvent = (
    trip: Trip,
    status: TripStatus,
    atMs: number,
    locationId: string | null,
    note: { ar: string; en: string } | null = null,
    by: string = STAFF.dispatcher,
  ) => {
    trip.statusHistory.push({ status, at: iso(atMs), by, note_ar: note?.ar ?? '', note_en: note?.en ?? '', locationId });
    trip.status = status;
    trip.updatedAt = iso(atMs);
    trip.updatedBy = by;
  };

  interface TripPlan {
    lane: LaneSpec;
    truck: TruckSpec | null;
    driverIndex: number | null;
    pickupAt: number;
    bookedAt: number;
    promisedAt?: number;
  }

  /** Create a booked waybill for a lane; assignment and freight follow the truck's tariff. */
  const bookTrip = (plan: TripPlan): Trip => {
    const { lane, truck } = plan;
    const route = routeBetween(lane.from, lane.to);
    if (!route) throw new Error(`seed: no route for lane ${lane.from} → ${lane.to}`);
    const trailerSpec = truck?.trailer ? (trailerSpecByCode.get(truck.trailer) ?? null) : null;
    const capacity = truck ? (trailerSpec ? Math.min(truck.capacityTons, trailerSpec.capacityTons) : truck.capacityTons) : 32;
    const cargo = tools.pick(lane.cargo);
    const weightTons = cargo.weightTons ?? round1(capacity * tools.float(cargo.load[0], cargo.load[1]));
    const bodyCbm = trailerSpec?.capacityCbm ?? truck?.capacityCbm ?? 0;
    const volume = round1(weightTons * cargo.cbmPerTon);
    const pickupDate = toOmanDate(plan.pickupAt);
    const contract = contractFor(lane, pickupDate);
    const tariff = truck ?? { baseCharge: omr(45), ratePerKm: 600 };
    const charge = tariff.baseCharge + route.km * tariff.ratePerKm * (0.8 + 0.2 * Math.min(1, weightTons / capacity)) + (lane.surcharge ?? 0);
    const driver = plan.driverIndex === null ? null : drivers[plan.driverIndex];
    const promisedAt = plan.promisedAt ?? ceilHour(plan.pickupAt + (route.hours * 1.3 + 6 + (route.hours > 9 ? 9 : 0)) * HOUR);
    const trip: Trip = {
      id: '',
      waybillNo: '',
      trackingCode: trackingCode(),
      clientId: clientId(lane.client),
      contractId: contract?.id ?? null,
      shipper: { ...lane.shipper },
      consignee: { ...lane.consignee },
      originId: lane.from,
      destinationId: lane.to,
      distanceKm: route.km,
      cargo: {
        description_ar: cargo.description_ar,
        description_en: cargo.description_en,
        type: cargo.type,
        weightTons,
        volumeCbm: bodyCbm > 0 ? Math.min(volume, bodyCbm) : volume,
        packages: cargo.units ?? Math.max(1, Math.round(weightTons * cargo.perTon)),
        packageUnit: cargo.unit,
      },
      truckId: truck ? vehicleId(truck.code) : null,
      trailerId: truck?.trailer ? vehicleId(truck.trailer) : null,
      driverId: driver?.id ?? null,
      pickupAt: iso(plan.pickupAt),
      promisedDeliveryAt: iso(promisedAt),
      status: 'booked',
      statusHistory: [],
      dispatchedAt: null,
      deliveredAt: null,
      cancelledAt: null,
      cancelReason_ar: '',
      cancelReason_en: '',
      dispatchOverride: null,
      pod: null,
      freightCharge: contract ? 0 : Math.round(charge / 500) * 500,
      costs: {
        driverAllowance: driver ? driver.allowance.perTrip + roundBaisa(driver.allowance.perKm * route.km) : 0,
        gateFees: defaultGateFees(lane.from, lane.to) + (lane.fees ?? 0),
        otherCosts: 0,
      },
      costsPosted: null,
      invoiceId: null,
      notes_ar: '',
      notes_en: '',
      createdAt: iso(plan.bookedAt),
      createdBy: STAFF.dispatcher,
      updatedAt: iso(plan.bookedAt),
      updatedBy: STAFF.dispatcher,
    };
    pushEvent(trip, 'booked', plan.bookedAt, null);
    return trip;
  };

  const dispatch = (trip: Trip, atMs: number, note: { ar: string; en: string } | null = null, by: string = STAFF.dispatcher) => {
    trip.dispatchedAt = iso(atMs);
    pushEvent(trip, 'dispatched', atMs, trip.originId, note, by);
  };

  /**
   * Run a dispatched trip through to its proof of delivery. Returns the delivery instant.
   * `serial` (the trip's number in its truck's history) decides the exceptions: every eighth load arrives late,
   * every fifth costs something extra on the way, and now and then a receiver notes damage or a shortage.
   * A `compact` trip keeps the timing but logs only the stops that matter (the driver's rest on a long haul,
   * the cause of a late delivery) and stores no signature image.
   */
  const deliver = (trip: Trip, serial: number, compact: boolean, onTime = false): number => {
    const late = !onTime && serial % 8 === 5;
    const route = routeBetween(trip.originId, trip.destinationId)!;
    const pickupAt = Date.parse(trip.pickupAt);
    const promisedAt = Date.parse(trip.promisedDeliveryAt);
    const destination = getLocation(trip.destinationId)!;
    const departAt = pickupAt + tools.int(35, 80) * MIN;
    const driveMs = route.hours * tools.float(0.96, 1.12) * HOUR;
    const unloadMs = tools.int(30, 75) * MIN;

    interface Stop {
      locationId: string | null;
      fraction: number;
      dwell: number;
      note: { ar: string; en: string };
      /** Recorded in the status history. */
      log: boolean;
    }
    const stops: Stop[] = [];
    const inner = route.path.slice(1, -1);
    const fractionOf = (id: string) => (routeDistance(trip.originId, id) ?? 0) / route.km;
    if (route.hours > 9 && inner.length) {
      const rest = inner.reduce((best, id) => (Math.abs(fractionOf(id) - 0.55) < Math.abs(fractionOf(best) - 0.55) ? id : best));
      stops.push({ locationId: rest, fraction: fractionOf(rest), dwell: tools.int(450, 540) * MIN, note: NOTES.rest, log: true });
    } else if (!compact && inner.length && route.hours >= 2.5 && tools.chance(0.5)) {
      const mid = inner[Math.floor(inner.length / 2)];
      stops.push({ locationId: mid, fraction: fractionOf(mid), dwell: tools.int(15, 35) * MIN, note: NOTES.weighbridge, log: true });
    }
    if (destination.kind !== 'city') {
      stops.push({
        locationId: destination.id,
        fraction: 1,
        dwell: tools.int(25, 70) * MIN,
        note: destination.kind === 'border' ? NOTES.customs : NOTES.gate,
        log: !compact,
      });
    }
    if (late) {
      const planned = departAt + driveMs + stops.reduce((sum, stop) => sum + stop.dwell, 0) + unloadMs;
      const extra = Math.max(0, promisedAt - planned) + tools.int(70, 420) * MIN;
      const reason = tools.pick(NOTES.late);
      const last = stops[stops.length - 1];
      if (last) {
        last.dwell += extra;
        last.note = reason;
        last.log = true;
      } else {
        stops.push({ locationId: null, fraction: 0.6, dwell: extra, note: reason, log: true });
      }
    }

    pushEvent(trip, 'in_transit', departAt, trip.originId);
    let waited = 0;
    for (const stop of stops) {
      const arriveAt = departAt + driveMs * stop.fraction + waited;
      if (stop.log) pushEvent(trip, 'at_checkpoint', arriveAt, stop.locationId, stop.note);
      waited += stop.dwell;
      if (stop.log && stop.fraction < 1) pushEvent(trip, 'in_transit', arriveAt + stop.dwell, stop.locationId);
    }
    const deliveredAt = departAt + driveMs + waited + unloadMs;

    const receiver = RECEIVERS[receiverCursor++ % RECEIVERS.length];
    const damaged = serial % 31 === 11;
    const shortage = serial % 41 === 17;
    trip.deliveredAt = iso(deliveredAt);
    trip.pod = {
      receiverName_ar: receiver.ar,
      receiverName_en: receiver.en,
      receiverId: String(tools.int(10_000_000, 99_999_999)),
      receiverPhone: `+968 9${tools.int(100, 999)} ${tools.int(1000, 9999)}`,
      signature: compact ? null : signature(),
      receivedAt: iso(deliveredAt),
      condition: damaged ? 'damaged' : shortage ? 'shortage' : 'good',
      remarks_ar: damaged ? 'طبلية واحدة متضررة عند التفريغ، تم التوثيق بالصور' : shortage ? 'نقص عبوتين عن الكمية المدونة في البوليصة' : '',
      remarks_en: damaged ? 'One pallet damaged at unloading; photographed' : shortage ? 'Two packages short of the waybill quantity' : '',
      recordedBy: STAFF.dispatcher,
      recordedAt: iso(deliveredAt + tools.int(5, 40) * MIN),
    };
    // Now and then a run costs extra on the way: loading labour, a weighbridge ticket, parking at the port.
    if (serial % 5 === 3) trip.costs.otherCosts = tools.int(16, 40) * 500;
    trip.costsPosted = { ...trip.costs };
    pushEvent(trip, 'delivered', deliveredAt, trip.destinationId);
    return deliveredAt;
  };

  /* --------------------------- fleet history (the last 30 days) ----------------------- */

  /**
   * Hours before today's midnight by which a truck made its last delivery. Today's board is laid out against
   * the clock, so each truck on it is free (and back at its loading point) well before the earliest moment its
   * current trip could have started: by noon yesterday as a rule, earlier for the trucks with a long way back
   * (TR-04 returns from Salalah, TR-03 from Duqm). TR-10's relief driver went on leave yesterday morning,
   * TR-08 went into the workshop two days ago and TR-09 has been standing since its Mulkiya ran out.
   */
  const HISTORY_END_HOURS: Record<string, number> = { 'TR-02': 16, 'TR-03': 24, 'TR-04': 36, 'TR-05': 14, 'TR-08': 48, 'TR-09': 8 * 24, 'TR-10': 24 };
  /** TR-05's Duqm gate pass lapsed 12 days ago: from the day before, its Duqm loads went to other lanes. */
  const DUQM_SUBSTITUTE: Record<string, string> = { 'muscat-duqm-pipes': 'sohar-sur-steel', 'duqm-muscat-pipes': 'sur-muscat-cement' };
  const runs: TruckRun[] = TRUCK_SPECS.map((spec) => ({ spec, km: 0, kmSinceFull: 0, litresSinceFull: 0, fills: 0, dutyDate: '', dutyHours: 0 }));

  /** Oman clock time of an instant in hours (13.5 = 13:30). */
  const clockOf = (ms: number) => ((((ms + OMAN_OFFSET) % DAY) + DAY) % DAY) / HOUR;
  /** A loading slot on the morning of `date`. */
  const morningOf = (date: ISODate) => Date.parse(atOmanTime(date, tools.int(5, 8), tools.pick([0, 15, 30, 45])));
  const ceilQuarter = (ms: number) => Math.ceil(ms / (15 * MIN)) * 15 * MIN;
  const dutyOn = (run: TruckRun, date: ISODate) => (run.dutyDate === date ? run.dutyHours : 0);
  const addDuty = (run: TruckRun, date: ISODate, hours: number) => {
    run.dutyHours = dutyOn(run, date) + hours;
    run.dutyDate = date;
  };

  /**
   * Drive `hours` empty from `fromMs`: between 05:00 and 21:00 and within the driver's daily hours, resting
   * overnight when the day is used up. Returns the arrival instant.
   */
  const driveEmpty = (run: TruckRun, fromMs: number, hours: number): number => {
    let at = fromMs;
    let left = hours;
    while (left > 0.01) {
      const date = toOmanDate(at);
      const clock = clockOf(at);
      if (clock < 5) {
        at = Date.parse(atOmanTime(date, 5));
        continue;
      }
      const room = Math.min(MAX_DUTY_HOURS - dutyOn(run, date), 21 - clock);
      if (room < Math.min(left, 0.5)) {
        at = Date.parse(atOmanTime(addDays(date, 1), 5));
        continue;
      }
      const leg = Math.min(left, room);
      addDuty(run, date, leg);
      at += leg * HOUR;
      left -= leg;
    }
    return at;
  };

  const fill = (run: TruckRun, atMs: number, locationId: string, driverIndex: number, trip: Trip | null, partial = false) => {
    const consumed = run.kmSinceFull / (run.spec.kmPerLitre * tools.float(0.97, 1.03));
    const due = Math.max(20, consumed - run.litresSinceFull);
    const litres = round1(partial ? due * 0.55 : due);
    fuelDrafts.push({ truck: run.spec, driverIndex, at: atMs, locationId, km: run.km, litres, fullTank: !partial, trip });
    run.fills += 1;
    if (partial) run.litresSinceFull += litres;
    else {
      run.kmSinceFull = 0;
      run.litresSinceFull = 0;
    }
  };
  const drive = (run: TruckRun, km: number) => {
    run.km += km;
    run.kmSinceFull += km;
  };

  const lastLocation = new Map<string, string>();
  TRUCK_SPECS.forEach((spec, index) => {
    tools = seededTools(SEED + (index + 1) * 7919);
    const run = runs[index];
    const limit = anchor - (HISTORY_END_HOURS[spec.code] ?? 12) * HOUR;
    // The trucks do not all start on the same morning.
    let cursor = anchor - (WINDOW_DAYS - (index % 2)) * DAY;
    let location = spec.home;
    let tripIndex = 0;
    let lastDeliveryDate: ISODate | null = null;
    let calledOffDone = false;
    const pendingJobs = JOB_SPECS.filter((job) => job.scheduleWith === spec.code && !job.open).sort((a, b) => b.daysAgo - a.daysAgo);
    /** Put the job cards that fall before `before` on the truck's next free day (from `earliest`). Returns the last job date. */
    const scheduleJobs = (before: ISODate | null, earliest: ISODate): ISODate | null => {
      let latest: ISODate | null = null;
      while (pendingJobs.length && (before === null || day(-pendingJobs[0].daysAgo) < before)) {
        const job = pendingJobs.shift()!;
        const nominal = day(-job.daysAgo);
        const date = nominal < earliest ? earliest : nominal;
        jobDrafts.push({ spec: job, date, km: run.km });
        if (!latest || date > latest) latest = date;
      }
      return latest;
    };

    // Opening fill so the first consumption interval has a starting point.
    fuelDrafts.push({ truck: spec, driverIndex: spec.driver, at: cursor, locationId: location, km: 0, litres: round1(tools.float(180, 320)), fullTank: true, trip: null });
    run.fills += 1;

    for (;;) {
      let laneKey = spec.pattern[tripIndex % spec.pattern.length];
      if (spec.code === 'TR-05' && DUQM_SUBSTITUTE[laneKey] && addDays(toOmanDate(cursor), 1) >= day(-13)) laneKey = DUQM_SUBSTITUTE[laneKey];
      const lane = LANES[laneKey];
      const route = routeBetween(lane.from, lane.to);
      const approach = routeBetween(location, lane.from);
      if (!route || !approach) throw new Error(`seed: no route for lane ${laneKey} from ${location}`);

      // Run empty to the loading point, then load the same day while the clock and the driver's hours allow it,
      // otherwise the next morning. A long haul is driven in two days with a night's rest on the way.
      const ready = approach.km > 0 ? driveEmpty(run, cursor + 30 * MIN, approach.hours * 1.05) : cursor + (tripIndex ? 30 * MIN : 0);
      const readyDate = toOmanDate(ready);
      const clock = clockOf(ready);
      const firstDayHours = route.hours > 9 ? route.hours * 0.55 : route.hours;
      const latestStart = route.hours > 9 ? 13 : Math.min(15, 18.5 - route.hours * 1.15);
      let pickupAt: number;
      if (clock <= 5) pickupAt = morningOf(readyDate);
      else if (clock <= latestStart && dutyOn(run, readyDate) + firstDayHours <= MAX_DUTY_HOURS && (spec.sameDay || lastDeliveryDate !== readyDate)) {
        pickupAt = ceilQuarter(ready + tools.int(20, 50) * MIN);
      } else pickupAt = morningOf(addDays(readyDate, 1));
      const restDays = spec.rest[tripIndex % spec.rest.length];
      if (restDays > 0) pickupAt = morningOf(addDays(toOmanDate(pickupAt), restDays));
      // Workshop visits take the truck's next free day and push the load to the morning after.
      const freeFrom = clock > 12 || (tripIndex > 0 && readyDate === toOmanDate(cursor)) ? addDays(readyDate, 1) : readyDate;
      const jobDate = scheduleJobs(toOmanDate(pickupAt), freeFrom);
      if (jobDate && jobDate >= toOmanDate(pickupAt)) pickupAt = morningOf(addDays(jobDate, 1));
      let pickupDate = toOmanDate(pickupAt);
      // TR-10's regular driver stopped driving when his licence lapsed; the relief driver took over.
      const driverIndex = spec.code === 'TR-10' && pickupDate >= day(-11) ? 10 : spec.driver;

      // One shipment was called off at the loading gate and re-booked for the next day.
      if (spec.code === 'TR-01' && tripIndex === 3 && !calledOffDone && pickupAt + 2 * DAY < limit) {
        const calledOff = bookTrip({ lane, truck: spec, driverIndex, pickupAt, bookedAt: pickupAt - 30 * HOUR });
        dispatch(calledOff, pickupAt - 35 * MIN);
        const cancelledAt = pickupAt + 95 * MIN;
        calledOff.cancelledAt = iso(cancelledAt);
        calledOff.cancelReason_ar = 'ألغى الشاحن التحميل لعدم جاهزية البضاعة، وأعيد الحجز لليوم التالي';
        calledOff.cancelReason_en = 'The shipper cancelled loading because the cargo was not ready; re-booked for the next day';
        pushEvent(calledOff, 'cancelled', cancelledAt, calledOff.originId, { ar: calledOff.cancelReason_ar, en: calledOff.cancelReason_en });
        trips.push(calledOff);
        calledOffDone = true;
        pickupAt = morningOf(addDays(pickupDate, 1));
        pickupDate = toOmanDate(pickupAt);
      }

      const trip = bookTrip({ lane, truck: spec, driverIndex, pickupAt, bookedAt: pickupAt - tools.int(20, 70) * HOUR });
      dispatch(trip, pickupAt - tools.int(15, 50) * MIN);
      const deliveredAt = deliver(trip, index * 17 + tripIndex, pickupAt < anchor - DETAIL_DAYS * DAY);
      if (deliveredAt > limit) break;

      // The truck refuels where it stands when the tank will not take it to the loading point …
      if (approach.km > 0 && run.kmSinceFull + approach.km > spec.rangeKm) fill(run, cursor + 20 * MIN, location, driverIndex, null);
      drive(run, approach.km);
      // … and before loading when it will not last the run. The longest runs end with a fill at the destination,
      // linked to the trip: it measures the fuel the trip burnt (with the empty approach, unless the tank was
      // topped up before loading).
      const linkedFill = trip.distanceKm >= LINKED_FILL_KM;
      if (linkedFill ? run.kmSinceFull >= TOP_UP_KM : run.kmSinceFull + trip.distanceKm > spec.rangeKm) {
        const partial = !linkedFill && !spec.trailer && run.fills % 7 === 3;
        fill(run, pickupAt - 40 * MIN, lane.from, driverIndex, null, partial);
      }
      trips.push(trip);
      drive(run, trip.distanceKm);
      if (linkedFill) fill(run, deliveredAt + 30 * MIN, lane.to, driverIndex, trip);

      const deliveryDate = toOmanDate(deliveredAt);
      if (deliveryDate === pickupDate) addDuty(run, pickupDate, route.hours);
      else {
        run.dutyDate = deliveryDate;
        run.dutyHours = route.hours * 0.45;
      }
      cursor = deliveredAt;
      lastDeliveryDate = deliveryDate;
      location = lane.to;
      tripIndex += 1;
    }
    scheduleJobs(null, addDays(toOmanDate(cursor), 1));
    lastLocation.set(spec.code, location);
  });

  /* ---------------------- waybills behind the invoices carried over ------------------ */

  /** Deliveries from before the window whose invoices were still open when it began. */
  const OLD_TRIPS: readonly { daysAgo: number; lane: string; truck: string }[] = [
    { daysAgo: 149, lane: 'sohar-buraimi-equipment', truck: 'TR-03' },
    { daysAgo: 144, lane: 'buraimi-hafeet-equipment', truck: 'TR-03' },
    { daysAgo: 97, lane: 'muscat-salalah-general', truck: 'TR-04' },
    { daysAgo: 92, lane: 'muscat-salalah-general', truck: 'TR-04' },
    { daysAgo: 89, lane: 'sohar-buraimi-equipment', truck: 'TR-03' },
    { daysAgo: 85, lane: 'sohar-wajajah-equipment', truck: 'TR-03' },
    { daysAgo: 77, lane: 'muscat-sohar-tiles', truck: 'TR-04' },
    { daysAgo: 69, lane: 'muscat-sur-building', truck: 'TR-10' },
    { daysAgo: 52, lane: 'sur-sohar-fish', truck: 'TR-02' },
    { daysAgo: 45, lane: 'muscat-sur-building', truck: 'TR-10' },
    { daysAgo: 38, lane: 'nizwa-muscat-marble', truck: 'TR-05' },
  ];
  // From here on (the carried-over waybills, today's board, payments) one more stream of its own.
  tools = seededTools(SEED ^ 0x5eed);
  for (const old of OLD_TRIPS) {
    const truck = truckSpecByCode.get(old.truck)!;
    const pickupAt = at(-old.daysAgo, tools.int(5, 8), tools.pick([0, 30]));
    const trip = bookTrip({ lane: LANES[old.lane], truck, driverIndex: truck.driver, pickupAt, bookedAt: pickupAt - tools.int(24, 60) * HOUR });
    dispatch(trip, pickupAt - tools.int(15, 50) * MIN);
    deliver(trip, 0, true, true);
    trips.push(trip);
  }

  /* ----------------------------- a cancelled booking ------------------------- */
  {
    const pickupAt = at(-11, 7);
    const trip = bookTrip({ lane: LANES['muscat-sohar-tiles'], truck: null, driverIndex: null, pickupAt, bookedAt: at(-13, 10, 20) });
    const cancelledAt = at(-12, 9, 5);
    trip.cancelledAt = iso(cancelledAt);
    trip.cancelReason_ar = 'أجّل العميل الطلبية إلى الشهر القادم';
    trip.cancelReason_en = 'The client postponed the order to next month';
    pushEvent(trip, 'cancelled', cancelledAt, null, { ar: trip.cancelReason_ar, en: trip.cancelReason_en });
    trips.push(trip);
  }

  /* ------------------------------ today's trip board ------------------------- */

  const truckSpec = (code: string) => truckSpecByCode.get(code)!;
  const activeTrips: Trip[] = [];
  const startActive = (code: string, laneKey: string, bookedHoursAgo: number, pickupMinutes: number, promisedAt: number): Trip => {
    const spec = truckSpec(code);
    const run = runs[TRUCK_SPECS.indexOf(spec)];
    const lane = LANES[laneKey];
    const trip = bookTrip({
      lane,
      truck: spec,
      driverIndex: spec.driver,
      pickupAt: now + pickupMinutes * MIN,
      bookedAt: now - bookedHoursAgo * HOUR,
      promisedAt,
    });
    // The truck ran empty to the loading point and topped up there.
    drive(run, routeDistance(lastLocation.get(code) ?? spec.home, lane.from) ?? 0);
    if (run.kmSinceFull >= 120) fill(run, now + (pickupMinutes - 45) * MIN, lane.from, spec.driver, null);
    activeTrips.push(trip);
    trips.push(trip);
    return trip;
  };

  // Dispatched, loading now.
  const tripA = startActive('TR-06', 'muscat-nizwa-food', 26, 25, ceilHour(now + 5.5 * HOUR));
  dispatch(tripA, now - 35 * MIN);
  const tripB = startActive('TR-07', 'sur-muscat-fish', 20, 40, ceilHour(now + 7.5 * HOUR));
  dispatch(tripB, now - 20 * MIN);

  // In transit, on schedule.
  const tripC = startActive('TR-01', 'sohar-muscat-steel', 30, -150, ceilHour(now + 2.5 * HOUR));
  dispatch(tripC, now - 170 * MIN);
  pushEvent(tripC, 'in_transit', now - 95 * MIN, 'sohar');

  // In transit to Salalah, rested at Haima.
  const tripD = startActive('TR-04', 'muscat-salalah-general', 40, -660, ceilHour(now + 9.5 * HOUR));
  dispatch(tripD, now - 690 * MIN);
  pushEvent(tripD, 'in_transit', now - 612 * MIN, 'muscat');
  pushEvent(tripD, 'at_checkpoint', now - 198 * MIN, 'haima', NOTES.rest);
  pushEvent(tripD, 'in_transit', now - 108 * MIN, 'haima');

  // In transit and delayed: a tyre failure near Rusayl cost two hours and the promised time has passed.
  const tripE = startActive('TR-02', 'sur-sohar-fish', 36, -420, now - 95 * MIN);
  dispatch(tripE, now - 450 * MIN);
  pushEvent(tripE, 'in_transit', now - 372 * MIN, 'sur');
  pushEvent(tripE, 'at_checkpoint', now - 186 * MIN, 'muscat', {
    ar: 'عطل في إطار المقطورة قرب الرسيل، جارٍ تبديله',
    en: 'Trailer tyre failure near Rusayl; changing the wheel',
  });
  pushEvent(tripE, 'in_transit', now - 72 * MIN, 'muscat');

  // In transit to Duqm, dispatched by the manager although the Duqm gate pass has lapsed.
  const tripF = startActive('TR-05', 'muscat-duqm-pipes', 28, -240, ceilHour(now + 6 * HOUR));
  const overrideAt = now - 258 * MIN;
  tripF.dispatchOverride = { by: STAFF.manager, at: iso(overrideAt), issues: ['gate_pass_expired'] };
  dispatch(
    tripF,
    overrideAt,
    {
      ar: 'تم الإرسال بموافقة المدير: تجديد تصريح بوابة الدقم قيد الإجراء وسيصدر تصريح مؤقت عند البوابة',
      en: 'Dispatched with manager approval: the Duqm gate pass renewal is in progress and a day pass will be issued at the gate',
    },
    STAFF.manager,
  );
  pushEvent(tripF, 'in_transit', now - 192 * MIN, 'muscat');

  // At the border checkpoint.
  const tripG = startActive('TR-03', 'sohar-wajajah-equipment', 30, -180, ceilHour(now + 1.5 * HOUR));
  dispatch(tripG, now - 192 * MIN);
  pushEvent(tripG, 'in_transit', now - 126 * MIN, 'sohar');
  pushEvent(tripG, 'at_checkpoint', now - 45 * MIN, 'al_wajajah', NOTES.customs);

  // Booked for tomorrow: one assigned and ready, one still waiting for a truck.
  const tomorrow = (hour: number, minute = 0) => Date.parse(atOmanTime(day(1), hour, minute));
  const tr10 = truckSpec('TR-10');
  const bookedReady = bookTrip({
    lane: LANES['muscat-sur-building'],
    truck: tr10,
    driverIndex: 8,
    pickupAt: tomorrow(7),
    bookedAt: now - 5 * HOUR,
    promisedAt: tomorrow(15),
  });
  const bookedOpen = bookTrip({
    lane: LANES['sohar-muscat-steel'],
    truck: null,
    driverIndex: null,
    pickupAt: tomorrow(6, 30),
    bookedAt: now - 2 * HOUR,
    promisedAt: tomorrow(14),
  });
  trips.push(bookedReady, bookedOpen);

  // A clear and worsening efficiency drop on TR-02: its last three full fills burn a quarter to a half more diesel.
  const tr02Fills = fuelDrafts
    .filter((draft) => draft.truck.code === 'TR-02' && draft.fullTank)
    .sort((x, y) => x.at - y.at)
    .slice(-3);
  tr02Fills.forEach((draft, index) => (draft.litres = round1(draft.litres / [0.8, 0.74, 0.66][index])));

  /* --------------------------- statuses and odometers ------------------------ */

  for (const trip of activeTrips) {
    for (const id of [trip.truckId, trip.trailerId]) {
      const vehicle = vehicles.find((v) => v.id === id);
      if (vehicle) vehicle.status = 'on_trip';
    }
    const driver = drivers.find((d) => d.id === trip.driverId);
    if (driver) driver.status = 'on_trip';
  }
  vehicleByCode.get('TR-08')!.status = 'in_workshop';
  drivers[10].status = 'on_leave';

  const openingOdometer = new Map(runs.map((run) => [run.spec.code, run.spec.odometerKm - run.km]));

  /* --------------------------------- numbering ------------------------------- */

  const sequences: LogisticsSeed['sequences'] = [];
  const windowStart = day(-WINDOW_DAYS);
  /**
   * Number documents in date order without gaps. A fiscal year that began inside the simulated window starts
   * at 1; otherwise the numbers end where a year at `perDay` documents a day would have reached by the last one.
   */
  const numberDocuments = <T>(items: T[], dateOf: (item: T) => ISODate, prefix: string, perDay: number, assign: (item: T, number: string) => void) => {
    const byYear = new Map<number, T[]>();
    for (const item of [...items].sort((a, b) => dateOf(a).localeCompare(dateOf(b)))) {
      const year = fiscalYearOf(dateOf(item));
      const list = byYear.get(year);
      if (list) list.push(item);
      else byYear.set(year, [item]);
    }
    for (const [year, list] of byYear) {
      const reached = Math.floor((daysBetween(`${year}-01-01`, dateOf(list[list.length - 1])) + 1) * perDay);
      const first = `${year}-01-01` >= windowStart ? 1 : Math.max(1, reached - list.length + 1);
      list.forEach((item, index) => assign(item, formatDocNumber(prefix, year, first + index)));
      sequences.push({ prefix, year, seq: first + list.length - 1 });
    }
  };

  trips.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  trips.forEach((trip, index) => (trip.id = `trip_${pad(index + 1, 4)}`));
  numberDocuments(trips, (trip) => toOmanDate(trip.createdAt), 'WB', 6, (trip, number) => (trip.waybillNo = number));
  numberDocuments(contracts, (contract) => toOmanDate(contract.createdAt), 'CTR', 0.02, (contract, number) => (contract.number = number));

  /* --------------------------------- fuel logs ------------------------------- */

  fuelDrafts.sort((a, b) => a.at - b.at || a.km - b.km);
  const fuelLogs: FuelLog[] = fuelDrafts.map((draft, index) => {
    const date = toOmanDate(draft.at);
    const cost = roundBaisa(draft.litres * dieselPrice(date));
    const { net, vat } = splitGross(cost, SEED_VAT_PCT);
    const station = STATIONS[draft.locationId] ?? STATIONS.muscat;
    return {
      id: `fuel_${pad(index + 1, 4)}`,
      number: '',
      vehicleId: vehicleId(draft.truck.code),
      driverId: driverId(draft.driverIndex),
      date,
      station_ar: station.ar,
      station_en: station.en,
      litres: draft.litres,
      cost,
      net,
      vat,
      odometerKm: (openingOdometer.get(draft.truck.code) ?? 0) + draft.km,
      fullTank: draft.fullTank,
      tripId: draft.trip?.id ?? null,
      createdAt: iso(Math.min(now, Date.parse(atOmanTime(date, 17, 10 + (index % 40))))),
      createdBy: STAFF.fleet,
    };
  });
  numberDocuments(fuelLogs, (log) => log.date, 'FL', 3.9, (log, number) => (log.number = number));

  /* ------------------------------ maintenance jobs --------------------------- */

  const openSpec = JOB_SPECS.find((job) => job.open);
  if (openSpec) jobDrafts.push({ spec: openSpec, date: day(-openSpec.daysAgo), km: runs[TRUCK_SPECS.indexOf(truckSpec(openSpec.scheduleWith))].km });
  jobDrafts.sort((a, b) => a.date.localeCompare(b.date) || a.spec.vehicle.localeCompare(b.spec.vehicle));
  const maintenanceJobs: MaintenanceJob[] = jobDrafts.map((draft, index) => {
    const { spec } = draft;
    const vehicle = vehicleByCode.get(spec.vehicle)!;
    // A trailer's odometer moves with the loads it carries: its reading on the job date is today's minus what it has hauled since.
    const odometerKm =
      vehicle.kind === 'truck'
        ? (openingOdometer.get(spec.vehicle) ?? 0) + draft.km
        : vehicle.odometerKm -
          trips.reduce((km, trip) => (trip.trailerId === vehicle.id && trip.deliveredAt && toOmanDate(trip.deliveredAt) >= draft.date ? km + trip.distanceKm : km), 0);
    const completed = !spec.open;
    if (completed && spec.type === 'service') {
      if (vehicle.kind === 'truck') vehicle.lastServiceOdometerKm = odometerKm;
      vehicle.lastServiceDate = draft.date;
    }
    return {
      id: `job_${pad(index + 1, 4)}`,
      number: '',
      vehicleId: vehicle.id,
      date: draft.date,
      type: spec.type,
      description_ar: spec.description_ar,
      description_en: spec.description_en,
      vendor_ar: spec.vendor_ar,
      vendor_en: spec.vendor_en,
      odometerKm,
      labourCost: spec.labourCost,
      partsCost: spec.partsCost,
      vatable: spec.vatable,
      vat: completed && spec.vatable ? vatOnNet(spec.labourCost + spec.partsCost, SEED_VAT_PCT) : 0,
      status: completed ? 'completed' : 'open',
      completedDate: completed ? draft.date : null,
      createdAt: iso(Math.min(now, Date.parse(atOmanTime(draft.date, 8, 20)))),
      createdBy: STAFF.fleet,
      completedBy: completed ? STAFF.fleet : null,
    };
  });
  numberDocuments(maintenanceJobs, (job) => job.date, 'MJ', 0.85, (job, number) => (job.number = number));

  /* ---------------------------------- invoices ------------------------------- */

  const invoices: Invoice[] = [];
  interface PaymentPlan {
    /** Share of the invoice total paid (1 = in full). */
    share: number;
    /** Days after the invoice date. */
    after: number;
    method: PaymentMethod;
  }
  const paymentDrafts: { invoice: Invoice; date: ISODate; amount: Baisa; method: PaymentMethod }[] = [];

  const issue = (client: Client, date: ISODate, source: Invoice['source'], lines: Invoice['lines'], contract: Contract | null, month: string | null, pay: PaymentPlan | null) => {
    const totals = computeTotals(lines.map((line) => ({ amount: line.amount })), { vatEnabled: true, ratePct: SEED_VAT_PCT });
    const invoice: Invoice = {
      id: '',
      number: '',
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
      totals,
      status: 'unpaid',
      payments: [],
      voidedAt: null,
      voidedBy: null,
      voidReason_ar: '',
      voidReason_en: '',
      createdAt: iso(Math.min(now, Date.parse(atOmanTime(date, 10, 30 + (invoices.length % 25))))),
      createdBy: STAFF.accountant,
    };
    invoices.push(invoice);
    if (pay && addDays(date, pay.after) <= today) {
      const amount = pay.share >= 1 ? totals.total : Math.round((totals.total * pay.share) / 1000) * 1000;
      paymentDrafts.push({ invoice, date: addDays(date, pay.after), amount, method: pay.method });
    }
    return invoice;
  };

  /** Invoices carried over from before the window: [client, invoice age in days, payment]. Each bills the client's deliveries up to that date. */
  const CARRIED_INVOICES: readonly [string, number, PaymentPlan | null][] = [
    ['C09', 140, { share: 0.3, after: 52, method: 'cheque' }],
    ['C07', 86, { share: 0.4, after: 47, method: 'bank_transfer' }],
    ['C09', 80, null],
    ['C06', 66, { share: 1, after: 38, method: 'bank_transfer' }],
    ['C01', 47, { share: 1, after: 27, method: 'bank_transfer' }],
    ['C06', 41, null],
    ['C08', 34, { share: 0.6, after: 20, method: 'cheque' }],
  ];
  /**
   * Billing rhythm inside the window: the accountant bills the large accounts in a run every five or six days
   * and the smaller ones once a week, each invoice covering the client's deliveries since the previous one.
   * `phase` is the age in days of the latest invoice. `pay` settles an invoice in full that many days after its
   * date (clients on 30-day terms pay within them); `part` is a payment on account against the invoice `cycle`
   * rounds back.
   */
  const BILLING: readonly { client: string; every: number; phase: number; pay: PaymentPlan | null; part?: { cycle: number; plan: PaymentPlan } }[] = [
    { client: 'C01', every: 5, phase: 3, pay: { share: 1, after: 24, method: 'bank_transfer' } },
    { client: 'C02', every: 7, phase: 1, pay: null },
    { client: 'C03', every: 5, phase: 4, pay: null, part: { cycle: 2, plan: { share: 0.5, after: 7, method: 'bank_transfer' } } },
    { client: 'C04', every: 7, phase: 2, pay: { share: 1, after: 22, method: 'bank_transfer' } },
    { client: 'C05', every: 6, phase: 3, pay: null },
    { client: 'C06', every: 7, phase: 0, pay: { share: 1, after: 26, method: 'cheque' } },
    { client: 'C07', every: 5, phase: 3, pay: null, part: { cycle: 3, plan: { share: 0.4, after: 12, method: 'cheque' } } },
    { client: 'C08', every: 7, phase: 6, pay: { share: 1, after: 25, method: 'bank_transfer' } },
    { client: 'C09', every: 7, phase: 5, pay: null },
  ];
  const WAYBILL_INVOICES: [string, number, PaymentPlan | null][] = [...CARRIED_INVOICES];
  for (const { client, every, phase, pay, part } of BILLING) {
    for (let age = phase, cycle = 0; age < WINDOW_DAYS; age += every, cycle += 1) {
      WAYBILL_INVOICES.push([client, age, part && part.cycle === cycle ? part.plan : pay]);
    }
  }
  // Oldest first, so each invoice takes the deliveries the earlier ones left.
  WAYBILL_INVOICES.sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  for (const [key, age, pay] of WAYBILL_INVOICES) {
    const client = clientByKey.get(key)!;
    const date = day(-age);
    const billable = trips
      .filter((trip) => trip.clientId === client.id && trip.status === 'delivered' && !trip.invoiceId && !trip.contractId && trip.freightCharge > 0)
      .filter((trip) => toOmanDate(trip.deliveredAt!) <= date)
      .sort((a, b) => a.deliveredAt!.localeCompare(b.deliveredAt!));
    if (!billable.length) continue;
    const invoice = issue(client, date, 'waybills', billable.map((trip, index) => waybillInvoiceLine(trip, `line_${index + 1}`)), null, null, pay);
    // Marked as billed so a later invoice of the same client skips them; the real id is set after numbering.
    for (const trip of billable) trip.invoiceId = `pending:${invoice.date}`;
  }

  /** Contract invoices are raised on the first of each month. */
  const contractInvoice = (contract: Contract, monthsAgo: number, pay: PaymentPlan | null) => {
    const month = monthKey(addMonths(thisMonth, -monthsAgo));
    const client = clients.find((c) => c.id === contract.clientId)!;
    issue(client, `${month}-01`, 'contract', [contractInvoiceLine(contract, month, 'line_1')], contract, month, pay);
    contract.invoicedMonths.push(month);
  };
  contractInvoice(contracts[0], 2, { share: 1, after: 28, method: 'bank_transfer' });
  contractInvoice(contracts[0], 1, { share: 1, after: 38, method: 'bank_transfer' });
  contractInvoice(contracts[0], 0, null);
  contractInvoice(contracts[1], 1, { share: 1, after: 21, method: 'bank_transfer' });

  invoices.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const pendingKey = new Map<string, Invoice>();
  // Trips were linked by position before the sort; resolve the links against stable ids now.
  for (const invoice of invoices) {
    for (const line of invoice.lines) {
      if (line.tripId) pendingKey.set(line.tripId, invoice);
    }
  }
  invoices.forEach((invoice, index) => (invoice.id = `inv_${pad(index + 1, 4)}`));
  numberDocuments(invoices, (invoice) => invoice.date, 'FINV', 1.7, (invoice, number) => (invoice.number = number));
  for (const trip of trips) {
    const invoice = pendingKey.get(trip.id);
    trip.invoiceId = invoice ? invoice.id : null;
  }
  for (const invoice of invoices) {
    for (const line of invoice.lines) {
      // The contract number is only known after numbering — refresh the contract line text.
      if (line.contractId && line.contractMonth) {
        const contract = contracts.find((c) => c.id === line.contractId)!;
        Object.assign(line, contractInvoiceLine(contract, line.contractMonth, line.id));
      }
    }
  }

  paymentDrafts.sort((a, b) => a.date.localeCompare(b.date));
  const payments: { invoice: Invoice; payment: Payment }[] = paymentDrafts.map((draft, index) => {
    const payment: Payment = {
      id: `pay_${pad(index + 1, 4)}`,
      receiptNo: '',
      date: draft.date,
      amount: draft.amount,
      method: draft.method,
      reference: draft.method === 'cheque' ? `CHQ ${tools.int(100000, 999999)}` : `TRF${tools.int(10_000_000, 99_999_999)}`,
      recordedAt: iso(Math.min(now, Date.parse(atOmanTime(draft.date, 13, 5 + (index % 30))))),
      recordedBy: STAFF.accountant,
      reversedAt: null,
      reversedBy: null,
      reversalReason_ar: '',
      reversalReason_en: '',
    };
    draft.invoice.payments.push(payment);
    return { invoice: draft.invoice, payment };
  });
  numberDocuments(payments, (entry) => entry.payment.date, 'RCPT', 0.4, (entry, number) => (entry.payment.receiptNo = number));
  for (const invoice of invoices) {
    const paid = invoice.payments.reduce((sum, payment) => sum + payment.amount, 0);
    invoice.status = paid >= invoice.totals.total ? 'paid' : paid > 0 ? 'partially_paid' : 'unpaid';
  }

  const data: LogisticsData = { clients, vehicles, drivers, trips, fuelLogs, maintenanceJobs, contracts, invoices };

  /* ---------------------------------- audit ---------------------------------- */

  const auditEvents: AuditEvent[] = [];
  const log = (event: Omit<AuditEvent, 'workspace' | 'actor' | 'at'>, employeeId: string, atInstant: string) =>
    auditEvents.push({ ...event, workspace: 'logistics', actor: actor(employeeId), at: atInstant });

  const delivered = trips.filter((trip) => trip.status === 'delivered');
  const firstDelivered = delivered.find((trip) => Date.parse(trip.createdAt) > anchor - WINDOW_DAYS * DAY);
  if (firstDelivered) {
    log(
      { action: 'create', entity: 'trip', entityId: firstDelivered.waybillNo, summary: { en: `Created waybill ${firstDelivered.waybillNo}`, ar: `إنشاء بوليصة الشحن ${firstDelivered.waybillNo}` } },
      STAFF.dispatcher,
      firstDelivered.createdAt,
    );
    log(
      { action: 'status', entity: 'trip', entityId: firstDelivered.waybillNo, summary: { en: `Dispatched waybill ${firstDelivered.waybillNo}`, ar: `إرسال بوليصة الشحن ${firstDelivered.waybillNo}` } },
      STAFF.dispatcher,
      firstDelivered.dispatchedAt!,
    );
    log(
      {
        action: 'status',
        entity: 'trip',
        entityId: firstDelivered.waybillNo,
        summary: { en: `Recorded proof of delivery for waybill ${firstDelivered.waybillNo}`, ar: `تسجيل إثبات التسليم لبوليصة الشحن ${firstDelivered.waybillNo}` },
      },
      STAFF.dispatcher,
      firstDelivered.pod!.recordedAt,
    );
  }
  const cancelled = trips.find((trip) => trip.status === 'cancelled' && !trip.dispatchedAt);
  if (cancelled) {
    log(
      { action: 'status', entity: 'trip', entityId: cancelled.waybillNo, summary: { en: `Cancelled waybill ${cancelled.waybillNo}`, ar: `إلغاء بوليصة الشحن ${cancelled.waybillNo}` } },
      STAFF.dispatcher,
      cancelled.cancelledAt!,
    );
  }
  const tyreJob = maintenanceJobs.find((job) => job.type === 'tires' && job.status === 'completed');
  if (tyreJob) {
    const vehicle = vehicles.find((v) => v.id === tyreJob.vehicleId)!;
    log(
      {
        action: 'post',
        entity: 'maintenance_job',
        entityId: tyreJob.number,
        summary: { en: `Completed job card ${tyreJob.number} for ${vehicle.plate_en}`, ar: `إغلاق أمر العمل ${tyreJob.number} للمركبة ${vehicle.plate_ar}` },
        meta: { total: tyreJob.labourCost + tyreJob.partsCost },
      },
      STAFF.fleet,
      iso(Date.parse(atOmanTime(tyreJob.date, 15, 40))),
    );
  }
  const paidInvoice = invoices.find((invoice) => invoice.status === 'paid' && invoice.source === 'waybills');
  if (paidInvoice) {
    log(
      {
        action: 'post',
        entity: 'invoice',
        entityId: paidInvoice.number,
        summary: { en: `Issued freight invoice ${paidInvoice.number} to ${paidInvoice.client.name_en}`, ar: `إصدار فاتورة الشحن ${paidInvoice.number} إلى ${paidInvoice.client.name_ar}` },
        meta: { total: paidInvoice.totals.total },
      },
      STAFF.accountant,
      paidInvoice.createdAt,
    );
    const payment = paidInvoice.payments[0];
    log(
      {
        action: 'payment',
        entity: 'invoice',
        entityId: paidInvoice.number,
        summary: { en: `Recorded payment ${payment.receiptNo} on invoice ${paidInvoice.number}`, ar: `تسجيل الدفعة ${payment.receiptNo} على الفاتورة ${paidInvoice.number}` },
        meta: { amount: payment.amount, method: payment.method },
      },
      STAFF.accountant,
      payment.recordedAt,
    );
  }
  const renewed = vehicleByCode.get('TR-03')!;
  const renewedInsurance = renewed.documents.find((document) => document.type === 'insurance')!;
  log(
    {
      action: 'update',
      entity: 'vehicle_document',
      entityId: renewed.plate_en,
      summary: { en: `Renewed the insurance of ${renewed.plate_en} until ${renewedInsurance.expiryDate}`, ar: `تجديد تأمين المركبة ${renewed.plate_ar} حتى ${renewedInsurance.expiryDate}` },
    },
    STAFF.fleet,
    iso(Date.parse(atOmanTime(renewedInsurance.issueDate, 11, 25))),
  );
  const alertFill = fuelLogs.filter((entry) => entry.vehicleId === vehicleId('TR-02') && entry.fullTank).slice(-1)[0];
  if (alertFill) {
    log(
      {
        action: 'create',
        entity: 'fuel_log',
        entityId: alertFill.number,
        summary: { en: `Recorded fuel log ${alertFill.number} for 7315 BS with a low-efficiency alert`, ar: `تسجيل تعبئة الوقود ${alertFill.number} للمركبة 7315 ب س مع تنبيه انخفاض الكفاءة` },
        meta: { litres: alertFill.litres, cost: alertFill.cost },
      },
      STAFF.fleet,
      alertFill.createdAt,
    );
  }
  const currentContractInvoice = invoices.find((invoice) => invoice.contractId === 'ctr_a' && invoice.contractMonth === monthKey(today));
  if (currentContractInvoice) {
    log(
      {
        action: 'post',
        entity: 'invoice',
        entityId: currentContractInvoice.number,
        summary: {
          en: `Issued contract invoice ${currentContractInvoice.number} to ${currentContractInvoice.client.name_en}`,
          ar: `إصدار فاتورة العقد ${currentContractInvoice.number} إلى ${currentContractInvoice.client.name_ar}`,
        },
        meta: { total: currentContractInvoice.totals.total },
      },
      STAFF.accountant,
      currentContractInvoice.createdAt,
    );
  }
  const openJob = maintenanceJobs.find((job) => job.status === 'open');
  if (openJob) {
    log(
      { action: 'create', entity: 'maintenance_job', entityId: openJob.number, summary: { en: `Opened job card ${openJob.number} for 6690 TM`, ar: `فتح أمر العمل ${openJob.number} للمركبة 6690 ط م` } },
      STAFF.fleet,
      openJob.createdAt,
    );
  }
  log(
    {
      action: 'status',
      entity: 'driver',
      entityId: drivers[10].code,
      summary: { en: `${drivers[10].name_en} marked on leave`, ar: `تسجيل السائق ${drivers[10].name_ar} في إجازة` },
    },
    STAFF.fleet,
    iso(Math.min(now, at(-1, 8, 45))),
  );
  log(
    {
      action: 'approve',
      entity: 'trip',
      entityId: tripF.waybillNo,
      summary: {
        en: `Dispatched waybill ${tripF.waybillNo} with a manager override (Duqm gate pass expired)`,
        ar: `إرسال بوليصة الشحن ${tripF.waybillNo} بموافقة المدير (تصريح بوابة الدقم منتهٍ)`,
      },
      meta: { override: true, issues: 'gate_pass_expired' },
    },
    STAFF.manager,
    tripF.dispatchedAt!,
  );
  log(
    {
      action: 'status',
      entity: 'trip',
      entityId: tripE.waybillNo,
      summary: { en: `Waybill ${tripE.waybillNo} stopped at a checkpoint (tyre failure near Rusayl)`, ar: `توقف بوليصة الشحن ${tripE.waybillNo} عند نقطة (عطل إطار قرب الرسيل)` },
    },
    STAFF.dispatcher,
    tripE.statusHistory[3].at,
  );

  return { data, sequences, auditEvents };
}

/* ---------------------------------- ledger ---------------------------------- */

const SEASON_FREIGHT = [0.98, 0.97, 1.02, 1.0, 0.99, 0.94, 0.92, 0.95, 1.01, 1.06, 1.08, 1.07] as const;
const SEASON_RUNNING = [0.98, 0.97, 1.01, 1.0, 1.0, 0.96, 0.95, 0.96, 1.0, 1.04, 1.06, 1.05] as const;

/** Typical monthly overheads of the department (net). */
const MONTHLY_OVERHEADS: readonly { category: string; monthly: Baisa; vatable: boolean }[] = [
  { category: LEDGER.SALARIES, monthly: omr(7800), vatable: false },
  { category: LEDGER.INSURANCE_REGISTRATION, monthly: omr(1500), vatable: false },
  { category: LEDGER.DEPRECIATION, monthly: omr(3000), vatable: false },
  { category: LEDGER.ADMIN, monthly: omr(1200), vatable: true },
];

/** Month-end summary postings for the 23 months before the current one. */
export function logisticsBaselineLedger(): LedgerInput[] {
  return buildMonthlyBaseline({
    sector: 'logistics',
    seed: 1307,
    yearlyGrowth: 0.09,
    vatRatePct: SEED_VAT_PCT,
    lines: [
      { category: LEDGER.FREIGHT, monthly: omr(38000), seasonality: SEASON_FREIGHT, vatable: true, jitter: 0.05 },
      { category: LEDGER.CONTRACT, monthly: omr(6500), vatable: true, jitter: 0.02 },
      { category: LEDGER.FUEL, monthly: omr(11500), seasonality: SEASON_RUNNING, vatable: true, jitter: 0.05 },
      { category: LEDGER.DRIVER_ALLOWANCE, monthly: omr(3200), seasonality: SEASON_RUNNING, jitter: 0.05 },
      { category: LEDGER.GATE_FEES, monthly: omr(1400), seasonality: SEASON_RUNNING, jitter: 0.07 },
      { category: LEDGER.MAINTENANCE, monthly: omr(3600), vatable: true, jitter: 0.12 },
      { category: LEDGER.SALARIES, monthly: omr(7800), jitter: 0.015 },
      { category: LEDGER.INSURANCE_REGISTRATION, monthly: omr(1500), jitter: 0.03 },
      { category: LEDGER.DEPRECIATION, monthly: omr(3000), jitter: 0 },
      { category: LEDGER.ADMIN, monthly: omr(1200), vatable: true, jitter: 0.08 },
    ],
  });
}

/**
 * The current month's ledger: exactly what the seeded invoices, fuel logs,
 * completed job cards and delivered trips dated this month imply, plus the
 * overheads accrued for the days of the month elapsed so far.
 */
export function logisticsCurrentMonthLedger(data: LogisticsData, now: number = Date.now()): LedgerInput[] {
  const today = toOmanDate(now);
  const from = startOfMonth(today);
  const postings = documentPostings(data, { from, to: today });
  const elapsed = Number(today.slice(8, 10));
  const daysInMonth = Number(endOfMonth(today).slice(8, 10));
  const month = monthKey(today);
  for (const overhead of MONTHLY_OVERHEADS) {
    const amount = roundBaisa((overhead.monthly * elapsed) / daysInMonth);
    postings.push({
      date: today,
      sector: 'logistics',
      category: overhead.category,
      amount,
      vat: overhead.vatable ? vatOnNet(amount, SEED_VAT_PCT) : 0,
      ref: `ACR-${month}`,
      refType: LEDGER_REF.accrual,
      memo_en: `Overheads accrued for ${elapsed} of ${daysInMonth} days`,
      memo_ar: `مصاريف عمومية مستحقة عن ${elapsed} من ${daysInMonth} يوماً`,
    });
  }
  return postings;
}
