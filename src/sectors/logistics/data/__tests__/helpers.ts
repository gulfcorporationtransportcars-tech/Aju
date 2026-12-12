/** Shared fixtures for the logistics data-layer tests. */
import { GENESIS_HASH, useAudit } from '@/core/audit';
import { DEMO_ACCOUNTS, login, ROLES, useAuth, type Role } from '@/core/auth';
import { daysFromToday, minutesFromNow } from '@/core/date';
import { useLedger, type LedgerEntry } from '@/core/ledger';
import { omr } from '@/core/money';
import { useNumbering } from '@/core/numbering';
import { useSettings } from '@/core/settings';
import type { Baisa, Result } from '@/core/types';
import {
  addClient,
  addDriver,
  addVehicle,
  advanceTrip,
  assignTrip,
  createTrip,
  dispatchTrip,
  emptyLogisticsData,
  getLogistics,
  recordPod,
  useLogistics,
  type Client,
  type Driver,
  type NewTripInput,
  type Trip,
  type Vehicle,
  type VehicleDocumentInput,
  type VehicleInput,
} from '..';

/** Unwrap a successful `Result` or fail the test with the error code. */
export function must<T>(result: Result<T, string>): T {
  if (!result.ok) throw new Error(`expected success, got error "${result.error}"`);
  return result.value;
}

/** Sign in one of the seeded demo users by role. */
export function signIn(role: Role): void {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role);
  if (!account) throw new Error(`no demo account for ${role}`);
  must(login(ROLES[role].workspace, account.employeeId, account.password));
}

export function signOut(): void {
  useAuth.setState({ session: null });
}

/** Empty logistics store, empty ledger / audit / sequences, 5% VAT, manager signed in. */
export function resetAll(): void {
  useLogistics.setState(emptyLogisticsData(), true);
  useLedger.setState({ entries: [], seededKeys: [] });
  useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] });
  useNumbering.setState({ counters: {} });
  useSettings.setState({ vatEnabled: true, vatRatePct: 5 });
  signOut();
  signIn('logistics_manager');
}

export const ledger = (): LedgerEntry[] => useLedger.getState().entries;
export const ledgerByRef = (ref: string): LedgerEntry[] => ledger().filter((entry) => entry.ref === ref);
export const auditCount = (): number => useAudit.getState().entries.length;

export const validDocs = (extra: VehicleDocumentInput[] = []): VehicleDocumentInput[] => [
  { type: 'mulkiya', number: 'MK-1', issueDate: daysFromToday(-100), expiryDate: daysFromToday(265) },
  { type: 'insurance', number: 'INS-1', issueDate: daysFromToday(-100), expiryDate: daysFromToday(265) },
  ...extra,
];

let plateSeq = 1000;

export function makeTruck(overrides: Partial<VehicleInput> = {}): Vehicle {
  plateSeq += 1;
  return must(
    addVehicle({
      type: 'rigid_truck',
      plate_en: `${plateSeq} AB`,
      plate_ar: `${plateSeq} أ ب`,
      make: 'Hino',
      model: '500',
      capacityTons: 10,
      capacityCbm: 40,
      odometerKm: 100_000,
      serviceIntervalKm: 10_000,
      documents: validDocs(),
      ...overrides,
    }),
  );
}

export function makeTractor(overrides: Partial<VehicleInput> = {}): Vehicle {
  return makeTruck({ type: 'tractor_head', make: 'Volvo', model: 'FH', capacityTons: 40, capacityCbm: 0, ...overrides });
}

export function makeTrailer(overrides: Partial<VehicleInput> = {}): Vehicle {
  return makeTruck({
    type: 'flatbed_trailer',
    make: 'Schmitz',
    model: 'Flatbed',
    capacityTons: 32,
    capacityCbm: 0,
    odometerKm: 0,
    serviceIntervalKm: 0,
    documents: [{ type: 'mulkiya', number: 'MK-T', issueDate: daysFromToday(-100), expiryDate: daysFromToday(265) }],
    ...overrides,
  });
}

let driverSeq = 0;

export function makeDriver(overrides: Partial<Parameters<typeof addDriver>[0]> = {}): Driver {
  driverSeq += 1;
  return must(
    addDriver({
      name_en: `Driver ${driverSeq}`,
      name_ar: `السائق ${driverSeq}`,
      licenseNo: `L${100000 + driverSeq}`,
      licenseExpiry: daysFromToday(300),
      portPassExpiry: daysFromToday(200),
      allowance: { perTrip: omr(4), perKm: 16 },
      ...overrides,
    }),
  );
}

let clientSeq = 0;

export function makeClient(overrides: Partial<Parameters<typeof addClient>[0]> = {}): Client {
  clientSeq += 1;
  return must(
    addClient({
      name_en: `Client ${clientSeq} LLC`,
      name_ar: `العميل ${clientSeq} ش.م.م`,
      cr: `${1_100_000 + clientSeq}`,
      vatin: `OM11000${10000 + clientSeq}`,
      paymentTermsDays: 30,
      ...overrides,
    }),
  );
}

/** Book a Muscat → Sur trip (215 km, 8 t, OMR 100.000 freight) for the client. */
export function book(clientId: string, overrides: Partial<NewTripInput> = {}): Trip {
  return must(
    createTrip({
      clientId,
      shipper: { name_en: 'Shipper Co.', name_ar: 'شركة الشاحن', phone: '+968 2400 0000', address_en: 'Rusayl', address_ar: 'الرسيل' },
      consignee: { name_en: 'Consignee Co.', name_ar: 'شركة المستلم', phone: '+968 2550 0000', address_en: 'Sur', address_ar: 'صور' },
      originId: 'muscat',
      destinationId: 'sur',
      cargo: { description_en: 'Tiles on pallets', description_ar: 'بلاط على طبليات', type: 'building_materials', weightTons: 8, packages: 10, packageUnit: 'pallets' },
      pickupAt: minutesFromNow(-30),
      promisedDeliveryAt: minutesFromNow(600),
      freightCharge: omr(100),
      ...overrides,
    }),
  );
}

export interface World {
  client: Client;
  truck: Vehicle;
  driver: Driver;
}

/** One client, one rigid truck with valid documents and one driver. */
export function world(): World {
  return { client: makeClient(), truck: makeTruck(), driver: makeDriver() };
}

/** Book, assign, dispatch, drive and deliver a trip in one go. */
export function deliver(w: World, overrides: Partial<NewTripInput> = {}, costs: { freight?: Baisa } = {}): Trip {
  const trip = book(w.client.id, { ...(costs.freight !== undefined ? { freightCharge: costs.freight } : {}), ...overrides });
  must(assignTrip(trip.id, { truckId: w.truck.id, driverId: w.driver.id }));
  must(dispatchTrip(trip.id));
  must(advanceTrip(trip.id, 'in_transit'));
  return must(recordPod(trip.id, { receiverName: 'Receiver' }));
}

export const tripById = (id: string): Trip => {
  const trip = getLogistics().trips.find((t) => t.id === id);
  if (!trip) throw new Error(`trip ${id} not found`);
  return trip;
};
export const vehicleById = (id: string): Vehicle => {
  const vehicle = getLogistics().vehicles.find((v) => v.id === id);
  if (!vehicle) throw new Error(`vehicle ${id} not found`);
  return vehicle;
};
export const driverById = (id: string): Driver => {
  const driver = getLogistics().drivers.find((d) => d.id === id);
  if (!driver) throw new Error(`driver ${id} not found`);
  return driver;
};

const MONEY_KEYS = new Set([
  'amount',
  'cost',
  'net',
  'vat',
  'freightCharge',
  'driverAllowance',
  'gateFees',
  'otherCosts',
  'labourCost',
  'partsCost',
  'monthlyRate',
  'creditLimit',
  'subtotal',
  'discount',
  'taxable',
  'exempt',
  'total',
  'perTrip',
  'perKm',
]);

/** Paths of every money field in a value that is not an integer. */
export function nonIntegerMoney(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => nonIntegerMoney(item, `${path}[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => {
      const childPath = path ? `${path}.${key}` : key;
      if (MONEY_KEYS.has(key) && typeof child === 'number') return Number.isInteger(child) ? [] : [childPath];
      return nonIntegerMoney(child, childPath);
    });
  }
  return [];
}
