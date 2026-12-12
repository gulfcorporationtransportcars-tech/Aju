/**
 * Logistics (S13) domain model — fleet, dispatch, waybills, fuel, workshop,
 * contracts and freight billing.
 *
 * Conventions (see docs/ARCHITECTURE.md):
 *  - Money is integer baisa (`Baisa`). Calendar dates are Oman-local
 *    `YYYY-MM-DD` (`ISODate`); instants are ISO UTC (`ISODateTime`).
 *  - User-facing data is stored as `<field>_ar` / `<field>_en` pairs and read
 *    with `L(record, 'field')`. Free text typed once (notes, remarks, reasons)
 *    is stored in both fields, so `L()` always has something to show; an
 *    absent text is the empty string, never `undefined`.
 *  - `by` / `createdBy` / `recordedBy` hold the employee id of the signed-in
 *    user (`findUser(employeeId)` resolves the display name).
 */
import type { DocumentTotals } from '@/core/money';
import type { Baisa, ISODate, ISODateTime } from '@/core/types';

/* -------------------------------- locations ------------------------------- */

export type LocationKind = 'city' | 'port' | 'border' | 'free_zone';

/** A node of the Oman corridor network. Static reference data (not persisted). */
export interface Location {
  id: string;
  name_ar: string;
  name_en: string;
  kind: LocationKind;
  /** Governorate (or the neighbouring country for a border crossing). */
  region_ar: string;
  region_en: string;
  /** Schematic map position in a 0–100 box: x grows eastwards, y grows southwards. */
  x: number;
  y: number;
  /** Real-world coordinates (decimal degrees). */
  lat: number;
  lng: number;
  /** Vehicle gate pass needed to enter this node, when it is a gated port / free zone. */
  gatePass: VehicleDocumentType | null;
  /** Typical gate / port / border handling fee per call, used to default a trip's gate fees. */
  gateFee: Baisa;
}

/** A directly connected pair of nodes (the road is usable in both directions). */
export interface RouteLeg {
  a: string;
  b: string;
  /** Road distance in km. */
  km: number;
  /** Typical loaded-truck driving time in hours. */
  hours: number;
}

/** Shortest road route between two nodes. */
export interface RouteResult {
  km: number;
  hours: number;
  /** Node ids from origin to destination, both included. */
  path: string[];
}

/* --------------------------------- clients -------------------------------- */

export interface Client {
  id: string;
  /** Short account code, e.g. `CL-004`. */
  code: string;
  name_ar: string;
  name_en: string;
  /** Commercial Registration number. */
  cr: string;
  /** VAT identification number (blank when the client is not VAT registered). */
  vatin: string;
  contactName_ar: string;
  contactName_en: string;
  phone: string;
  email: string;
  address_ar: string;
  address_en: string;
  /** Credit terms: invoices fall due this many days after the invoice date. */
  paymentTermsDays: number;
  /** Maximum open exposure (receivables + unbilled deliveries). `0` = no limit set. */
  creditLimit: Baisa;
  active: boolean;
  createdAt: ISODateTime;
}

/* ---------------------------- vehicles & drivers --------------------------- */

export type VehicleKind = 'truck' | 'trailer';

/** Body types; `VEHICLE_TYPE_KIND` says which are trucks and which are trailers. */
export type VehicleType =
  | 'tractor_head'
  | 'rigid_truck'
  | 'flatbed'
  | 'tipper'
  | 'reefer'
  | 'flatbed_trailer'
  | 'lowbed_trailer'
  | 'curtain_side_trailer'
  | 'reefer_trailer';

/** `on_trip` is set by dispatch and cleared by delivery or cancellation; the rest can be set by hand. */
export type VehicleStatus = 'available' | 'on_trip' | 'in_workshop' | 'out_of_service';

/** Expiring documents a vehicle carries. */
export type VehicleDocumentType =
  | 'mulkiya'
  | 'insurance'
  | 'gate_pass_sohar'
  | 'gate_pass_duqm'
  | 'gate_pass_salalah'
  | 'industrial_gate_pass'
  | 'fitness_certificate';

/** One expiring document of a vehicle. */
export interface VehicleDocument {
  id: string;
  type: VehicleDocumentType;
  number: string;
  issueDate: ISODate;
  expiryDate: ISODate;
}

/** Trucks and trailers share one master list (`kind` tells them apart). */
export interface Vehicle {
  id: string;
  /** Fleet number, e.g. `TR-04` / `TL-02`. */
  code: string;
  kind: VehicleKind;
  type: VehicleType;
  /** Omani plate as shown on the Arabic side of a document, e.g. `4821 ر ب`. */
  plate_ar: string;
  /** Same plate in Latin letters, e.g. `4821 RB`. */
  plate_en: string;
  /** Display name (make and model). */
  name_ar: string;
  name_en: string;
  make: string;
  model: string;
  year: number;
  /**
   * Payload in tonnes. For a tractor head this is what it may tow; the usable
   * payload of a tractor + trailer is the smaller of the two (`payloadCapacityTons`).
   */
  capacityTons: number;
  /** Load volume in m³ (`0` for open bodies and tractor heads). */
  capacityCbm: number;
  odometerKm: number;
  /** Service interval in km (`0` = not serviced by odometer, e.g. some trailers). */
  serviceIntervalKm: number;
  lastServiceOdometerKm: number;
  lastServiceDate: ISODate | null;
  status: VehicleStatus;
  defaultDriverId: string | null;
  documents: VehicleDocument[];
  notes_ar: string;
  notes_en: string;
  createdAt: ISODateTime;
}

/** `on_trip` is set by dispatch; `on_leave` and `available` by hand. */
export type DriverStatus = 'available' | 'on_trip' | 'on_leave';
/** Driving licence class: light vehicle, heavy vehicle, or heavy vehicle with trailer. */
export type LicenseClass = 'light' | 'heavy' | 'articulated';
/** Driver-held documents that expire. */
export type DriverDocumentType = 'driving_license' | 'id_card' | 'port_pass';

/** Default trip allowance: a fixed part per trip plus a rate per km. */
export interface AllowanceRule {
  perTrip: Baisa;
  perKm: Baisa;
}

/** A driver with his expiring documents and trip allowance rule. */
export interface Driver {
  id: string;
  /** Staff number, e.g. `DRV-07`. */
  code: string;
  name_ar: string;
  name_en: string;
  /** ISO 3166 alpha-2 country code (`OM`, `IN`, `PK` …); labels are in `messages.ts`. */
  nationality: string;
  phone: string;
  licenseNo: string;
  licenseClass: LicenseClass;
  licenseExpiry: ISODate;
  /** Civil ID (Omani) or resident card (expatriate) number. */
  idCardNo: string;
  idCardExpiry: ISODate | null;
  /** Port / free-zone personal entry pass. `null` = the driver holds none. */
  portPassExpiry: ISODate | null;
  status: DriverStatus;
  allowance: AllowanceRule;
  createdAt: ISODateTime;
}

/** A row of the compliance register: one expiring document of a vehicle or a driver. */
export type ComplianceDocType = VehicleDocumentType | DriverDocumentType;

/* ---------------------------------- trips --------------------------------- */

export type TripStatus = 'booked' | 'dispatched' | 'in_transit' | 'at_checkpoint' | 'delivered' | 'cancelled';

/** Broad cargo category. */
export type CargoType =
  | 'general'
  | 'bagged'
  | 'steel'
  | 'building_materials'
  | 'foodstuff'
  | 'frozen'
  | 'machinery'
  | 'pipes'
  | 'bulk'
  | 'container';

/** Unit the package count is expressed in. */
export type PackageUnit = 'bags' | 'pallets' | 'bundles' | 'cartons' | 'pieces' | 'units' | 'loads';

/** Shipper / consignee block printed on the waybill. */
export interface Party {
  name_ar: string;
  name_en: string;
  phone: string;
  address_ar: string;
  address_en: string;
}

/** What a trip carries. */
export interface Cargo {
  description_ar: string;
  description_en: string;
  type: CargoType;
  weightTons: number;
  volumeCbm: number;
  packages: number;
  packageUnit: PackageUnit;
}

/** One step of a trip's status history. */
export interface TripStatusEvent {
  status: TripStatus;
  at: ISODateTime;
  /** Employee id of the user who recorded the step. */
  by: string;
  note_ar: string;
  note_en: string;
  /** Where the truck was when the step was recorded (corridor node id). */
  locationId: string | null;
}

/** Condition of the goods on receipt. */
export type PodCondition = 'good' | 'damaged' | 'shortage';

/** Proof of delivery — the receiver's signature log. */
export interface ProofOfDelivery {
  receiverName_ar: string;
  receiverName_en: string;
  /** Receiver's civil ID / resident card number (optional). */
  receiverId: string;
  receiverPhone: string;
  /** Signature image data URL (PNG from the signature pad). `null` when not captured. */
  signature: string | null;
  receivedAt: ISODateTime;
  condition: PodCondition;
  remarks_ar: string;
  remarks_en: string;
  recordedBy: string;
  recordedAt: ISODateTime;
}

/** Direct costs carried by one trip (all net, integer baisa). */
export interface TripCosts {
  driverAllowance: Baisa;
  gateFees: Baisa;
  otherCosts: Baisa;
}

/** Recorded when a manager dispatches a trip despite an overridable compliance issue. */
export interface DispatchOverride {
  by: string;
  at: ISODateTime;
  /** The overridden issue codes, e.g. `['gate_pass_expired']`. */
  issues: DispatchIssueCode[];
}

/** One shipment = one waybill. */
export interface Trip {
  id: string;
  /** `WB-<year>-<seq>` */
  waybillNo: string;
  /** Unguessable token for the public tracking page `/track/<code>`. */
  trackingCode: string;
  clientId: string;
  /** Set when the trip runs under a monthly haulage contract (billed by the contract, `freightCharge` is 0). */
  contractId: string | null;
  shipper: Party;
  consignee: Party;
  originId: string;
  destinationId: string;
  distanceKm: number;
  cargo: Cargo;
  truckId: string | null;
  trailerId: string | null;
  driverId: string | null;
  pickupAt: ISODateTime;
  promisedDeliveryAt: ISODateTime;
  status: TripStatus;
  statusHistory: TripStatusEvent[];
  dispatchedAt: ISODateTime | null;
  deliveredAt: ISODateTime | null;
  cancelledAt: ISODateTime | null;
  cancelReason_ar: string;
  cancelReason_en: string;
  dispatchOverride: DispatchOverride | null;
  pod: ProofOfDelivery | null;
  /** Freight charge, net of VAT. */
  freightCharge: Baisa;
  costs: TripCosts;
  /** The cost amounts already posted to the ledger (set at delivery, kept in step by `updateTripCosts`). */
  costsPosted: TripCosts | null;
  invoiceId: string | null;
  notes_ar: string;
  notes_en: string;
  createdAt: ISODateTime;
  createdBy: string;
  updatedAt: ISODateTime;
  updatedBy: string;
}

/** Why a trip cannot be dispatched (see `dispatchReadiness`). */
export type DispatchIssueCode =
  | 'truck_required'
  | 'driver_required'
  | 'trailer_required'
  | 'trailer_not_supported'
  | 'truck_unavailable'
  | 'trailer_unavailable'
  | 'driver_busy'
  | 'driver_unavailable'
  | 'mulkiya_expired'
  | 'insurance_expired'
  | 'trailer_mulkiya_expired'
  | 'license_expired'
  | 'overweight'
  | 'gate_pass_missing'
  | 'gate_pass_expired'
  | 'driver_port_pass_expired';

/** One reason a trip cannot (yet) be dispatched. */
export interface DispatchIssue {
  code: DispatchIssueCode;
  /** Which part of the assignment the issue is about (`trip` = nothing assigned yet). */
  subject: 'trip' | 'truck' | 'trailer' | 'driver';
  /** `true` = a logistics manager may dispatch anyway with `{ override: true }`. */
  overridable: boolean;
  /** Extra detail for the message: the gate-pass type, the capacity, the expiry date … */
  detail: {
    documentType?: VehicleDocumentType;
    locationId?: string;
    expiryDate?: ISODate;
    capacityTons?: number;
    weightTons?: number;
  };
}

/* ------------------------------ fuel & workshop --------------------------- */

export interface FuelLog {
  id: string;
  /** `FL-<year>-<seq>` — also the ledger reference. */
  number: string;
  vehicleId: string;
  driverId: string | null;
  date: ISODate;
  station_ar: string;
  station_en: string;
  litres: number;
  /** Gross amount paid at the pump (VAT inclusive). */
  cost: Baisa;
  /** Net cost posted to the ledger (`cost` split with the VAT rate in force when recorded). */
  net: Baisa;
  /** Recoverable input VAT. `net + vat === cost`. */
  vat: Baisa;
  odometerKm: number;
  /** `true` = filled to the brim, which closes a full-to-full consumption interval. */
  fullTank: boolean;
  tripId: string | null;
  createdAt: ISODateTime;
  createdBy: string;
}

/** Kind of workshop job. Only `service` resets the vehicle's service reading. */
export type MaintenanceType = 'service' | 'tires' | 'repair' | 'inspection' | 'accident';
/** A job card is `open` until it is completed with its final costs. */
export type MaintenanceStatus = 'open' | 'completed';

/** A workshop job card for a truck or trailer. */
export interface MaintenanceJob {
  id: string;
  /** Job card number `MJ-<year>-<seq>` — also the ledger reference. */
  number: string;
  vehicleId: string;
  /** Date the job was opened. */
  date: ISODate;
  type: MaintenanceType;
  description_ar: string;
  description_en: string;
  /** Workshop or supplier. */
  vendor_ar: string;
  vendor_en: string;
  odometerKm: number;
  /** Net labour cost. */
  labourCost: Baisa;
  /** Net parts / tyres cost. */
  partsCost: Baisa;
  /** `true` when the workshop issues a tax invoice (input VAT is recoverable). */
  vatable: boolean;
  /** Input VAT fixed at completion (0 while the job is open). */
  vat: Baisa;
  status: MaintenanceStatus;
  completedDate: ISODate | null;
  createdAt: ISODateTime;
  createdBy: string;
  completedBy: string | null;
}

/* --------------------------- contracts & invoices -------------------------- */

/** Monthly client haulage contract with dedicated vehicles. */
export interface Contract {
  id: string;
  /** `CTR-<year>-<seq>` */
  number: string;
  clientId: string;
  title_ar: string;
  title_en: string;
  /** Monthly rate, net of VAT. */
  monthlyRate: Baisa;
  startDate: ISODate;
  endDate: ISODate;
  vehicleIds: string[];
  /** `YYYY-MM` keys that already carry a (non-void) contract invoice. */
  invoicedMonths: string[];
  createdAt: ISODateTime;
  createdBy: string;
}

/** Payment state of an invoice. "Overdue" is derived: see `isInvoiceOverdue`. */
export type InvoiceStatus = 'unpaid' | 'partially_paid' | 'paid' | 'void';
/** What an invoice bills: delivered waybills or one month of a contract. */
export type InvoiceSource = 'waybills' | 'contract';
/** How a payment was received. */
export type PaymentMethod = 'cash' | 'bank_transfer' | 'cheque' | 'card';

/** One line of a freight tax invoice: a waybill or a contract month. */
export interface InvoiceLine {
  id: string;
  description_ar: string;
  description_en: string;
  /** Waybill line: the trip it bills. */
  tripId: string | null;
  waybillNo: string | null;
  /** Contract line: the contract and the `YYYY-MM` month it bills. */
  contractId: string | null;
  contractMonth: string | null;
  /** Net amount. */
  amount: Baisa;
}

/** A payment received against an invoice. */
export interface Payment {
  id: string;
  /** Receipt voucher number `RCPT-<year>-<seq>`. */
  receiptNo: string;
  date: ISODate;
  amount: Baisa;
  method: PaymentMethod;
  /** Bank reference, cheque number … */
  reference: string;
  recordedAt: ISODateTime;
  recordedBy: string;
  /** A reversed payment stays on record but no longer counts as paid. */
  reversedAt: ISODateTime | null;
  reversedBy: string | null;
  reversalReason_ar: string;
  reversalReason_en: string;
}

/** Client details frozen on the tax invoice at issue. */
export interface InvoiceClientSnapshot {
  /** Account code, e.g. `CL-004`. */
  code: string;
  name_ar: string;
  name_en: string;
  cr: string;
  vatin: string;
  address_ar: string;
  address_en: string;
}

/** Freight tax invoice. */
export interface Invoice {
  id: string;
  /** `FINV-<year>-<seq>` */
  number: string;
  clientId: string;
  client: InvoiceClientSnapshot;
  date: ISODate;
  dueDate: ISODate;
  paymentTermsDays: number;
  source: InvoiceSource;
  contractId: string | null;
  contractMonth: string | null;
  lines: InvoiceLine[];
  /** Built with `computeTotals` under the VAT configuration in force at issue. */
  totals: DocumentTotals;
  status: InvoiceStatus;
  payments: Payment[];
  voidedAt: ISODateTime | null;
  voidedBy: string | null;
  voidReason_ar: string;
  voidReason_en: string;
  createdAt: ISODateTime;
  createdBy: string;
}

/* ---------------------------------- state --------------------------------- */

/** Everything the logistics store persists. */
export interface LogisticsData {
  clients: Client[];
  vehicles: Vehicle[];
  drivers: Driver[];
  trips: Trip[];
  fuelLogs: FuelLog[];
  maintenanceJobs: MaintenanceJob[];
  contracts: Contract[];
  invoices: Invoice[];
}

/** Inclusive range of Oman calendar dates. */
export interface Period {
  from: ISODate;
  to: ISODate;
}

/** Free text entered once, or already in both languages. */
export type TextInput = string | { ar?: string; en?: string };

/* --------------------------------- constants ------------------------------ */

export const TRIP_STATUSES: readonly TripStatus[] = ['booked', 'dispatched', 'in_transit', 'at_checkpoint', 'delivered', 'cancelled'];
/** On the road: dispatched but not yet delivered. */
export const ACTIVE_TRIP_STATUSES: readonly TripStatus[] = ['dispatched', 'in_transit', 'at_checkpoint'];
/** Not yet delivered and not cancelled. */
export const OPEN_TRIP_STATUSES: readonly TripStatus[] = ['booked', 'dispatched', 'in_transit', 'at_checkpoint'];

/** Vehicle statuses in display order. */
export const VEHICLE_STATUSES: readonly VehicleStatus[] = ['available', 'on_trip', 'in_workshop', 'out_of_service'];
/** Driver statuses in display order. */
export const DRIVER_STATUSES: readonly DriverStatus[] = ['available', 'on_trip', 'on_leave'];
/** Licence classes in display order. */
export const LICENSE_CLASSES: readonly LicenseClass[] = ['light', 'heavy', 'articulated'];

/** Whether each vehicle type is a truck or a trailer. */
export const VEHICLE_TYPE_KIND: Readonly<Record<VehicleType, VehicleKind>> = {
  tractor_head: 'truck',
  rigid_truck: 'truck',
  flatbed: 'truck',
  tipper: 'truck',
  reefer: 'truck',
  flatbed_trailer: 'trailer',
  lowbed_trailer: 'trailer',
  curtain_side_trailer: 'trailer',
  reefer_trailer: 'trailer',
};
/** Every vehicle type, trucks first. */
export const VEHICLE_TYPES = Object.keys(VEHICLE_TYPE_KIND) as VehicleType[];

/** Vehicle document types in display order. */
export const VEHICLE_DOCUMENT_TYPES: readonly VehicleDocumentType[] = [
  'mulkiya',
  'insurance',
  'fitness_certificate',
  'gate_pass_sohar',
  'gate_pass_duqm',
  'gate_pass_salalah',
  'industrial_gate_pass',
];
/** Driver document types in display order. */
export const DRIVER_DOCUMENT_TYPES: readonly DriverDocumentType[] = ['driving_license', 'id_card', 'port_pass'];

/** Cargo types in display order. */
export const CARGO_TYPES: readonly CargoType[] = [
  'general',
  'bagged',
  'steel',
  'building_materials',
  'foodstuff',
  'frozen',
  'machinery',
  'pipes',
  'bulk',
  'container',
];
/** Package units in display order. */
export const PACKAGE_UNITS: readonly PackageUnit[] = ['bags', 'pallets', 'bundles', 'cartons', 'pieces', 'units', 'loads'];
/** POD conditions in display order. */
export const POD_CONDITIONS: readonly PodCondition[] = ['good', 'damaged', 'shortage'];
/** Job types in display order. */
export const MAINTENANCE_TYPES: readonly MaintenanceType[] = ['service', 'tires', 'repair', 'inspection', 'accident'];
/** Payment methods in display order. */
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['bank_transfer', 'cheque', 'cash', 'card'];
/** Invoice statuses in display order. */
export const INVOICE_STATUSES: readonly InvoiceStatus[] = ['unpaid', 'partially_paid', 'paid', 'void'];

/** A fill is flagged when its km/L is more than this many percent below the vehicle's trailing average. */
export const EFFICIENCY_ALERT_DROP_PCT = 15;
/** How many previous full-to-full intervals form the trailing average. */
export const EFFICIENCY_TRAILING_INTERVALS = 5;
/** Minimum previous intervals before an alert can be raised. */
export const EFFICIENCY_MIN_INTERVALS = 2;
/** Fleet-wide consumption assumed for a truck with no fuel history at all. */
export const DEFAULT_KM_PER_LITRE = 3;
/** A service is "due soon" when fewer than this many km remain. */
export const SERVICE_DUE_SOON_KM = 1500;
/** Trailing window (days) of the fleet maintenance cost per km used for trip allocation. */
export const MAINTENANCE_RATE_WINDOW_DAYS = 90;
/** Default credit terms for a new client. */
export const DEFAULT_PAYMENT_TERMS_DAYS = 30;
