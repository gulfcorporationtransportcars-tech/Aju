/**
 * Shared logistics vocabulary in both languages: statuses, document types,
 * vehicle types, cargo, payment methods, aging buckets, entity names and the
 * message for every action error code. Screens declare their own page-level
 * strings; anything that names a domain value comes from here so the wording
 * is identical on every screen and on printed documents.
 *
 * ```ts
 * const { tr } = useI18n();
 * <Badge tone={TRIP_STATUS_TONE[trip.status]}>{tr(tripStatus[trip.status])}</Badge>
 * toast.error(tr(errorMessage(result.error)));
 * ```
 */
import type { ExpiryStatus } from '@/core/date';
import { defineMessages } from '@/core/i18n';
import type { Msg } from '@/core/types';
import type { LogisticsErrorCode } from './errors';
import type { AgingBucket, ContractMonthState, InvoiceDisplayStatus, ProfitabilityDimension, ServiceState, TripAction } from './selectors';
import type {
  CargoType,
  ComplianceDocType,
  DispatchIssue,
  DriverStatus,
  InvoiceSource,
  InvoiceStatus,
  LicenseClass,
  LocationKind,
  MaintenanceStatus,
  MaintenanceType,
  PackageUnit,
  PaymentMethod,
  PodCondition,
  TripStatus,
  VehicleKind,
  VehicleStatus,
  VehicleType,
} from './types';

/** Same values as the UI kit's `Tone` (kept structural so the data layer has no UI import). */
export type StatusTone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad' | 'info';

/* ---------------------------------- trips ---------------------------------- */

export const tripStatus: Record<TripStatus, Msg> = {
  booked: { en: 'Booked', ar: 'محجوزة' },
  dispatched: { en: 'Dispatched', ar: 'تم الإرسال' },
  in_transit: { en: 'In transit', ar: 'في الطريق' },
  at_checkpoint: { en: 'At checkpoint or port', ar: 'عند نقطة تفتيش أو ميناء' },
  delivered: { en: 'Delivered', ar: 'تم التسليم' },
  cancelled: { en: 'Cancelled', ar: 'ملغاة' },
};

/** Badge tone for each trip status. */
export const TRIP_STATUS_TONE: Record<TripStatus, StatusTone> = {
  booked: 'neutral',
  dispatched: 'info',
  in_transit: 'accent',
  at_checkpoint: 'warn',
  delivered: 'good',
  cancelled: 'bad',
};

/** The five pipeline steps in order (cancelled is off the pipeline). */
export const TRIP_PIPELINE: readonly TripStatus[] = ['booked', 'dispatched', 'in_transit', 'at_checkpoint', 'delivered'];

/** Button labels for the next steps of a trip (`tripNextActions`). */
export const tripAction: Record<TripAction, Msg> = {
  assign: { en: 'Assign truck and driver', ar: 'إسناد شاحنة وسائق' },
  unassign: { en: 'Remove assignment', ar: 'إلغاء الإسناد' },
  dispatch: { en: 'Dispatch', ar: 'إرسال الرحلة' },
  depart: { en: 'Mark in transit', ar: 'تسجيل الانطلاق' },
  checkpoint: { en: 'Arrive at checkpoint', ar: 'تسجيل الوصول إلى نقطة توقف' },
  deliver: { en: 'Record proof of delivery', ar: 'تسجيل إثبات التسليم' },
  cancel: { en: 'Cancel trip', ar: 'إلغاء الرحلة' },
};

/** Cargo categories. */
export const cargoType: Record<CargoType, Msg> = {
  general: { en: 'General cargo', ar: 'بضائع عامة' },
  bagged: { en: 'Bagged goods', ar: 'بضائع مكيّسة' },
  steel: { en: 'Steel', ar: 'حديد' },
  building_materials: { en: 'Building materials', ar: 'مواد بناء' },
  foodstuff: { en: 'Foodstuff', ar: 'مواد غذائية' },
  frozen: { en: 'Frozen goods', ar: 'بضائع مجمدة' },
  machinery: { en: 'Machinery', ar: 'معدات وآليات' },
  pipes: { en: 'Pipes', ar: 'أنابيب' },
  bulk: { en: 'Bulk material', ar: 'مواد سائبة' },
  container: { en: 'Container', ar: 'حاوية' },
};

/** Package units, for use after a count (`240 bags` / `240 كيس`). */
export const packageUnit: Record<PackageUnit, Msg> = {
  bags: { en: 'bags', ar: 'كيس' },
  pallets: { en: 'pallets', ar: 'طبلية' },
  bundles: { en: 'bundles', ar: 'حزمة' },
  cartons: { en: 'cartons', ar: 'كرتون' },
  pieces: { en: 'pieces', ar: 'قطعة' },
  units: { en: 'units', ar: 'وحدة' },
  loads: { en: 'loads', ar: 'حمولة' },
};

/** Condition of the goods recorded on the proof of delivery. */
export const podCondition: Record<PodCondition, Msg> = {
  good: { en: 'Received in good condition', ar: 'استُلمت بحالة سليمة' },
  damaged: { en: 'Received with damage', ar: 'استُلمت مع وجود تلف' },
  shortage: { en: 'Received with a shortage', ar: 'استُلمت مع وجود نقص' },
};

/** Badge tone for each POD condition. */
export const POD_CONDITION_TONE: Record<PodCondition, StatusTone> = { good: 'good', damaged: 'bad', shortage: 'warn' };

/** Kinds of corridor node. */
export const locationKind: Record<LocationKind, Msg> = {
  city: { en: 'City', ar: 'مدينة' },
  port: { en: 'Port', ar: 'ميناء' },
  border: { en: 'Border crossing', ar: 'منفذ حدودي' },
  free_zone: { en: 'Free zone', ar: 'منطقة حرة' },
};

/* ---------------------------------- fleet ---------------------------------- */

export const vehicleKind: Record<VehicleKind, Msg> = {
  truck: { en: 'Truck', ar: 'شاحنة' },
  trailer: { en: 'Trailer', ar: 'مقطورة' },
};

/** Truck and trailer body types. */
export const vehicleType: Record<VehicleType, Msg> = {
  tractor_head: { en: 'Tractor head', ar: 'رأس قاطرة' },
  rigid_truck: { en: 'Rigid box truck', ar: 'شاحنة صندوق' },
  flatbed: { en: 'Flatbed truck', ar: 'شاحنة سطحة' },
  tipper: { en: 'Tipper', ar: 'قلاب' },
  reefer: { en: 'Reefer truck', ar: 'شاحنة مبرّدة' },
  flatbed_trailer: { en: 'Flatbed trailer', ar: 'مقطورة سطحة' },
  lowbed_trailer: { en: 'Lowbed trailer', ar: 'مقطورة لوبد' },
  curtain_side_trailer: { en: 'Curtain-side trailer', ar: 'مقطورة ستائر جانبية' },
  reefer_trailer: { en: 'Reefer trailer', ar: 'مقطورة مبرّدة' },
};

/** Vehicle availability. */
export const vehicleStatus: Record<VehicleStatus, Msg> = {
  available: { en: 'Available', ar: 'متاحة' },
  on_trip: { en: 'On trip', ar: 'في رحلة' },
  in_workshop: { en: 'In workshop', ar: 'في الورشة' },
  out_of_service: { en: 'Out of service', ar: 'خارج الخدمة' },
};

/** Badge tone for each vehicle status. */
export const VEHICLE_STATUS_TONE: Record<VehicleStatus, StatusTone> = {
  available: 'good',
  on_trip: 'accent',
  in_workshop: 'warn',
  out_of_service: 'bad',
};

/** Driver availability. */
export const driverStatus: Record<DriverStatus, Msg> = {
  available: { en: 'Available', ar: 'متاح' },
  on_trip: { en: 'On trip', ar: 'في رحلة' },
  on_leave: { en: 'On leave', ar: 'في إجازة' },
};

/** Badge tone for each driver status. */
export const DRIVER_STATUS_TONE: Record<DriverStatus, StatusTone> = { available: 'good', on_trip: 'accent', on_leave: 'neutral' };

/** Driving licence classes. */
export const licenseClass: Record<LicenseClass, Msg> = {
  light: { en: 'Light vehicle', ar: 'مركبة خفيفة' },
  heavy: { en: 'Heavy vehicle', ar: 'مركبة ثقيلة' },
  articulated: { en: 'Heavy vehicle with trailer', ar: 'مركبة ثقيلة مع مقطورة' },
};

/** Vehicle documents and driver documents share one label map. */
export const documentType: Record<ComplianceDocType, Msg> = {
  mulkiya: { en: 'Mulkiya (vehicle registration)', ar: 'ملكية المركبة' },
  insurance: { en: 'Insurance', ar: 'التأمين' },
  fitness_certificate: { en: 'Roadworthiness certificate', ar: 'شهادة الفحص الفني' },
  gate_pass_sohar: { en: 'Sohar Port gate pass', ar: 'تصريح بوابة ميناء صحار' },
  gate_pass_duqm: { en: 'Duqm Port gate pass', ar: 'تصريح بوابة ميناء الدقم' },
  gate_pass_salalah: { en: 'Salalah Port gate pass', ar: 'تصريح بوابة ميناء صلالة' },
  industrial_gate_pass: { en: 'Industrial area gate pass', ar: 'تصريح بوابة المنطقة الصناعية' },
  driving_license: { en: 'Driving licence', ar: 'رخصة السياقة' },
  id_card: { en: 'ID or resident card', ar: 'البطاقة الشخصية أو بطاقة المقيم' },
  port_pass: { en: 'Port entry pass', ar: 'تصريح دخول الميناء' },
};

/** Expiry states of a document. */
export const expiryLabel: Record<ExpiryStatus, Msg> = {
  expired: { en: 'Expired', ar: 'منتهية' },
  critical: { en: 'Expires within 7 days', ar: 'تنتهي خلال 7 أيام' },
  warning: { en: 'Expires within 30 days', ar: 'تنتهي خلال 30 يوماً' },
  ok: { en: 'Valid', ar: 'سارية' },
};

/** Badge tone for each expiry state. */
export const EXPIRY_TONE: Record<ExpiryStatus, StatusTone> = { expired: 'bad', critical: 'bad', warning: 'warn', ok: 'good' };

/** Service position of a vehicle by odometer. */
export const serviceState: Record<ServiceState, Msg> = {
  overdue: { en: 'Service overdue', ar: 'الصيانة متأخرة' },
  due_soon: { en: 'Service due soon', ar: 'الصيانة قريبة' },
  ok: { en: 'Service up to date', ar: 'الصيانة في موعدها' },
};

/** Badge tone for each service state. */
export const SERVICE_TONE: Record<ServiceState, StatusTone> = { overdue: 'bad', due_soon: 'warn', ok: 'good' };

/** Job card types. */
export const maintenanceType: Record<MaintenanceType, Msg> = {
  service: { en: 'Periodic service', ar: 'صيانة دورية' },
  tires: { en: 'Tyres', ar: 'إطارات' },
  repair: { en: 'Repair', ar: 'إصلاح' },
  inspection: { en: 'Inspection', ar: 'فحص' },
  accident: { en: 'Accident repair', ar: 'إصلاح حادث' },
};

/** Job card states. */
export const maintenanceStatus: Record<MaintenanceStatus, Msg> = {
  open: { en: 'Open', ar: 'مفتوح' },
  completed: { en: 'Completed', ar: 'مكتمل' },
};

/** Badge tone for each job card state. */
export const MAINTENANCE_STATUS_TONE: Record<MaintenanceStatus, StatusTone> = { open: 'warn', completed: 'good' };

/** Common driver nationalities (ISO 3166 alpha-2). Unknown codes fall back to the code itself. */
export const nationality: Record<string, Msg> = {
  OM: { en: 'Omani', ar: 'عُماني' },
  IN: { en: 'Indian', ar: 'هندي' },
  PK: { en: 'Pakistani', ar: 'باكستاني' },
  BD: { en: 'Bangladeshi', ar: 'بنغلاديشي' },
  EG: { en: 'Egyptian', ar: 'مصري' },
  SD: { en: 'Sudanese', ar: 'سوداني' },
  YE: { en: 'Yemeni', ar: 'يمني' },
  LK: { en: 'Sri Lankan', ar: 'سريلانكي' },
  NP: { en: 'Nepali', ar: 'نيبالي' },
  PH: { en: 'Filipino', ar: 'فلبيني' },
};

/** Label for a nationality code. */
export function nationalityLabel(code: string): Msg {
  return nationality[code.toUpperCase()] ?? { en: code, ar: code };
}

/* --------------------------------- billing --------------------------------- */

export const invoiceStatus: Record<InvoiceStatus, Msg> = {
  unpaid: { en: 'Unpaid', ar: 'غير مدفوعة' },
  partially_paid: { en: 'Partially paid', ar: 'مدفوعة جزئياً' },
  paid: { en: 'Paid', ar: 'مدفوعة' },
  void: { en: 'Void', ar: 'ملغاة' },
};

/** Badge tone for each stored invoice status (for a badge that also shows "overdue", use `invoiceStatusOn` with `INVOICE_DISPLAY_TONE`). */
export const INVOICE_STATUS_TONE: Record<InvoiceStatus, StatusTone> = {
  unpaid: 'warn',
  partially_paid: 'info',
  paid: 'good',
  void: 'neutral',
};

/** Labels for the invoice badge, including the derived `overdue` state: `tr(invoiceDisplayStatus[invoiceStatusOn(invoice)])`. */
export const invoiceDisplayStatus: Record<InvoiceDisplayStatus, Msg> = {
  ...invoiceStatus,
  overdue: { en: 'Overdue', ar: 'متأخرة السداد' },
};

/** Badge tone for each invoice display status. */
export const INVOICE_DISPLAY_TONE: Record<InvoiceDisplayStatus, StatusTone> = { ...INVOICE_STATUS_TONE, overdue: 'bad' };

/** What an invoice bills. */
export const invoiceSource: Record<InvoiceSource, Msg> = {
  waybills: { en: 'Waybills', ar: 'بوالص شحن' },
  contract: { en: 'Monthly contract', ar: 'عقد شهري' },
};

/** Payment methods. */
export const paymentMethod: Record<PaymentMethod, Msg> = {
  bank_transfer: { en: 'Bank transfer', ar: 'تحويل بنكي' },
  cheque: { en: 'Cheque', ar: 'شيك' },
  cash: { en: 'Cash', ar: 'نقداً' },
  card: { en: 'Card', ar: 'بطاقة' },
};

/** Column headings of the receivables aging report. */
export const agingBucketLabel: Record<AgingBucket, Msg> = {
  current: { en: 'Not yet due', ar: 'غير مستحقة بعد' },
  d1_30: { en: '1–30 days overdue', ar: 'متأخرة 1–30 يوماً' },
  d31_60: { en: '31–60 days overdue', ar: 'متأخرة 31–60 يوماً' },
  d61_90: { en: '61–90 days overdue', ar: 'متأخرة 61–90 يوماً' },
  d90_plus: { en: 'More than 90 days overdue', ar: 'متأخرة أكثر من 90 يوماً' },
};

/** Tone for each aging bucket. */
export const AGING_TONE: Record<AgingBucket, StatusTone> = { current: 'good', d1_30: 'info', d31_60: 'warn', d61_90: 'warn', d90_plus: 'bad' };

/** Billing state of a contract month. */
export const contractMonthState: Record<ContractMonthState, Msg> = {
  invoiced: { en: 'Invoiced', ar: 'تمت الفوترة' },
  billable: { en: 'Ready to invoice', ar: 'جاهز للفوترة' },
  upcoming: { en: 'Upcoming', ar: 'قادم' },
};

/** Views of the trip profitability report. */
export const profitabilityDimension: Record<ProfitabilityDimension, Msg> = {
  client: { en: 'By client', ar: 'حسب العميل' },
  vehicle: { en: 'By truck', ar: 'حسب الشاحنة' },
  corridor: { en: 'By corridor', ar: 'حسب الممر' },
  driver: { en: 'By driver', ar: 'حسب السائق' },
};

/* ------------------------------ shared vocabulary -------------------------- */

/** Entity names and field labels reused across logistics screens and printed documents. */
export const terms = defineMessages({
  trip: { en: 'Trip', ar: 'رحلة' },
  trips: { en: 'Trips', ar: 'الرحلات' },
  waybill: { en: 'Waybill', ar: 'بوليصة شحن' },
  waybills: { en: 'Waybills', ar: 'بوالص الشحن' },
  waybillNo: { en: 'Waybill no.', ar: 'رقم البوليصة' },
  deliveryNote: { en: 'Delivery note', ar: 'إشعار تسليم' },
  trackingCode: { en: 'Tracking code', ar: 'رمز التتبع' },
  client: { en: 'Client', ar: 'العميل' },
  clients: { en: 'Clients', ar: 'العملاء' },
  shipper: { en: 'Shipper', ar: 'الشاحن' },
  consignee: { en: 'Consignee', ar: 'المرسل إليه' },
  origin: { en: 'Origin', ar: 'نقطة التحميل' },
  destination: { en: 'Destination', ar: 'وجهة التسليم' },
  corridor: { en: 'Corridor', ar: 'الممر' },
  distance: { en: 'Distance', ar: 'المسافة' },
  cargo: { en: 'Cargo', ar: 'البضاعة' },
  weight: { en: 'Weight', ar: 'الوزن' },
  volume: { en: 'Volume', ar: 'الحجم' },
  packages: { en: 'Packages', ar: 'عدد الطرود' },
  tonnes: { en: 't', ar: 'طن' },
  cubicMetres: { en: 'm³', ar: 'م³' },
  km: { en: 'km', ar: 'كم' },
  litres: { en: 'L', ar: 'لتر' },
  kmPerLitre: { en: 'km/L', ar: 'كم/لتر' },
  pickup: { en: 'Pickup', ar: 'موعد التحميل' },
  promisedDelivery: { en: 'Promised delivery', ar: 'موعد التسليم المتفق عليه' },
  eta: { en: 'Estimated arrival', ar: 'الوصول المتوقع' },
  delivered: { en: 'Delivered', ar: 'تم التسليم' },
  delayed: { en: 'Delayed', ar: 'متأخرة' },
  onTime: { en: 'On time', ar: 'في الموعد' },
  late: { en: 'Late', ar: 'متأخرة عن الموعد' },
  proofOfDelivery: { en: 'Proof of delivery', ar: 'إثبات التسليم' },
  receivedBy: { en: 'Received by', ar: 'المستلم' },
  signature: { en: 'Receiver signature', ar: 'توقيع المستلم' },
  vehicle: { en: 'Vehicle', ar: 'المركبة' },
  vehicles: { en: 'Vehicles', ar: 'المركبات' },
  truck: { en: 'Truck', ar: 'الشاحنة' },
  trailer: { en: 'Trailer', ar: 'المقطورة' },
  plate: { en: 'Plate no.', ar: 'رقم اللوحة' },
  driver: { en: 'Driver', ar: 'السائق' },
  drivers: { en: 'Drivers', ar: 'السائقون' },
  odometer: { en: 'Odometer', ar: 'عداد المسافة' },
  capacity: { en: 'Capacity', ar: 'الحمولة' },
  document: { en: 'Document', ar: 'الوثيقة' },
  documents: { en: 'Documents', ar: 'الوثائق' },
  expiryDate: { en: 'Expiry date', ar: 'تاريخ الانتهاء' },
  fuelLog: { en: 'Fuel log', ar: 'تعبئة وقود' },
  fuelLogs: { en: 'Fuel logs', ar: 'سجل الوقود' },
  station: { en: 'Fuel station', ar: 'محطة الوقود' },
  fullTank: { en: 'Full tank', ar: 'خزان ممتلئ' },
  efficiencyAlert: { en: 'Low fuel efficiency', ar: 'انخفاض كفاءة الوقود' },
  maintenanceJob: { en: 'Job card', ar: 'أمر عمل' },
  maintenanceJobs: { en: 'Job cards', ar: 'أوامر العمل' },
  workshop: { en: 'Workshop', ar: 'الورشة' },
  labourCost: { en: 'Labour', ar: 'أجور العمل' },
  partsCost: { en: 'Parts and tyres', ar: 'قطع الغيار والإطارات' },
  contract: { en: 'Contract', ar: 'العقد' },
  contracts: { en: 'Contracts', ar: 'العقود' },
  monthlyRate: { en: 'Monthly rate', ar: 'القيمة الشهرية' },
  invoice: { en: 'Freight tax invoice', ar: 'فاتورة ضريبية للشحن' },
  invoices: { en: 'Freight invoices', ar: 'فواتير الشحن' },
  invoiceNo: { en: 'Invoice no.', ar: 'رقم الفاتورة' },
  dueDate: { en: 'Due date', ar: 'تاريخ الاستحقاق' },
  overdue: { en: 'Overdue', ar: 'متأخرة السداد' },
  payment: { en: 'Payment', ar: 'دفعة' },
  receiptNo: { en: 'Receipt no.', ar: 'رقم الإيصال' },
  balance: { en: 'Balance due', ar: 'الرصيد المستحق' },
  paymentTerms: { en: 'Payment terms', ar: 'شروط السداد' },
  creditLimit: { en: 'Credit limit', ar: 'الحد الائتماني' },
  freightCharge: { en: 'Freight charge', ar: 'أجور الشحن' },
  freightRevenue: { en: 'Freight revenue', ar: 'إيرادات الشحن' },
  contractRevenue: { en: 'Contract revenue', ar: 'إيرادات العقود' },
  underContract: { en: 'Billed under contract', ar: 'تُفوتر ضمن العقد' },
  fuelCost: { en: 'Fuel', ar: 'الوقود' },
  fuelActual: { en: 'From linked fuel logs', ar: 'من تعبئات الوقود المرتبطة' },
  fuelEstimate: { en: 'Estimated from average consumption', ar: 'تقدير حسب متوسط الاستهلاك' },
  fuelBasisTruck: { en: 'Based on this truck’s own fills', ar: 'حسب تعبئات هذه الشاحنة' },
  fuelBasisFleet: { en: 'Based on the fleet average', ar: 'حسب متوسط الأسطول' },
  breakEvenFreight: { en: 'Break-even freight charge', ar: 'أجور الشحن عند نقطة التعادل' },
  driverAllowance: { en: 'Driver trip allowance', ar: 'بدل رحلة السائق' },
  gateFees: { en: 'Gate and port fees', ar: 'رسوم البوابات والموانئ' },
  maintenanceAllocation: { en: 'Maintenance allocation', ar: 'نصيب الرحلة من الصيانة' },
  otherCosts: { en: 'Other costs', ar: 'مصاريف أخرى' },
  totalCost: { en: 'Total cost', ar: 'إجمالي التكلفة' },
  margin: { en: 'Margin', ar: 'هامش الربح' },
  marginPct: { en: 'Margin %', ar: 'نسبة الهامش' },
  managerOverride: { en: 'Dispatched with manager override', ar: 'أُرسلت بموافقة المدير' },
});

/* ---------------------------------- errors --------------------------------- */

/** What went wrong and how to fix it, for every action error code. */
export const LOGISTICS_ERRORS: Record<LogisticsErrorCode, Msg> = {
  forbidden: { en: 'Your role is not allowed to do this. Ask the logistics manager.', ar: 'صلاحياتك لا تسمح بهذا الإجراء. راجع مدير اللوجستيات.' },

  // clients
  client_not_found: { en: 'This client no longer exists. Refresh and choose another.', ar: 'هذا العميل غير موجود. حدّث الصفحة واختر عميلاً آخر.' },
  client_inactive: { en: 'This client is inactive. Reactivate the client before booking.', ar: 'هذا العميل غير نشط. فعّل العميل قبل الحجز.' },
  name_required: { en: 'Enter a name in Arabic or English.', ar: 'أدخل الاسم بالعربية أو الإنجليزية.' },
  invalid_terms: { en: 'Payment terms must be a whole number of days between 0 and 365.', ar: 'شروط السداد يجب أن تكون عدداً صحيحاً من الأيام بين 0 و365.' },
  duplicate_cr: { en: 'Another client already has this C.R. number.', ar: 'يوجد عميل آخر بنفس رقم السجل التجاري.' },
  invalid_amount: { en: 'Enter a valid amount in rials (up to 3 decimals, not negative).', ar: 'أدخل مبلغاً صحيحاً بالريال (حتى 3 خانات عشرية وغير سالب).' },

  // vehicles and documents
  vehicle_not_found: { en: 'This vehicle no longer exists. Refresh and try again.', ar: 'هذه المركبة غير موجودة. حدّث الصفحة وحاول مجدداً.' },
  plate_required: { en: 'Enter the plate number.', ar: 'أدخل رقم اللوحة.' },
  duplicate_plate: { en: 'Another vehicle already has this plate number.', ar: 'توجد مركبة أخرى بنفس رقم اللوحة.' },
  duplicate_code: { en: 'This fleet or staff number is already in use.', ar: 'هذا الرقم مستخدم من قبل.' },
  invalid_type: { en: 'Choose a valid type. A truck cannot become a trailer or the reverse.', ar: 'اختر نوعاً صحيحاً. لا يمكن تحويل الشاحنة إلى مقطورة أو العكس.' },
  invalid_year: { en: 'Enter a valid model year.', ar: 'أدخل سنة صنع صحيحة.' },
  invalid_capacity: { en: 'Enter a valid capacity. A trailer needs a payload above zero.', ar: 'أدخل حمولة صحيحة. يجب أن تكون حمولة المقطورة أكبر من صفر.' },
  invalid_odometer: { en: 'The odometer reading is not valid. It cannot be below the last fuel or service reading.', ar: 'قراءة العداد غير صحيحة. لا يمكن أن تقل عن آخر قراءة وقود أو صيانة.' },
  invalid_service_interval: { en: 'Enter a valid service interval in km.', ar: 'أدخل فترة صيانة صحيحة بالكيلومتر.' },
  invalid_dates: { en: 'Check the dates. The expiry date cannot be before the issue date.', ar: 'تحقق من التواريخ. لا يمكن أن يسبق تاريخ الانتهاء تاريخ الإصدار.' },
  driver_not_found: { en: 'This driver no longer exists. Refresh and choose another.', ar: 'هذا السائق غير موجود. حدّث الصفحة واختر سائقاً آخر.' },
  vehicle_on_trip: { en: 'The vehicle is on a trip. Deliver or cancel the trip first.', ar: 'المركبة في رحلة. سلّم الرحلة أو ألغها أولاً.' },
  invalid_status: { en: 'This status cannot be set by hand.', ar: 'لا يمكن تعيين هذه الحالة يدوياً.' },
  open_maintenance_job: { en: 'The vehicle has an open job card. Complete or cancel it before returning the vehicle to service.', ar: 'للمركبة أمر عمل مفتوح. أغلقه أو ألغه قبل إعادتها إلى الخدمة.' },
  document_not_found: { en: 'This document no longer exists. Refresh and try again.', ar: 'هذه الوثيقة غير موجودة. حدّث الصفحة وحاول مجدداً.' },
  duplicate_document: { en: 'The vehicle already has this document. Renew it instead of adding another.', ar: 'هذه الوثيقة مسجلة للمركبة. جدّدها بدلاً من إضافة أخرى.' },
  number_required: { en: 'Enter the document number.', ar: 'أدخل رقم الوثيقة.' },

  // drivers
  license_required: { en: 'Enter the driving licence number.', ar: 'أدخل رقم رخصة السياقة.' },
  duplicate_license: { en: 'Another driver already has this licence number.', ar: 'يوجد سائق آخر بنفس رقم الرخصة.' },
  driver_on_trip: { en: 'The driver is on a trip. Deliver or cancel the trip first.', ar: 'السائق في رحلة. سلّم الرحلة أو ألغها أولاً.' },

  // trip input
  contract_not_found: { en: 'This contract no longer exists. Refresh and try again.', ar: 'هذا العقد غير موجود. حدّث الصفحة وحاول مجدداً.' },
  contract_client_mismatch: { en: 'This contract belongs to another client.', ar: 'هذا العقد يخص عميلاً آخر.' },
  contract_not_active: { en: 'The pickup date is outside the contract period.', ar: 'تاريخ التحميل خارج فترة العقد.' },
  shipper_required: { en: 'Enter the shipper name.', ar: 'أدخل اسم الشاحن.' },
  consignee_required: { en: 'Enter the consignee name.', ar: 'أدخل اسم المرسل إليه.' },
  invalid_route: { en: 'Choose a different origin and destination, and enter the distance if the route is not in the table.', ar: 'اختر نقطة تحميل ووجهة مختلفتين، وأدخل المسافة إذا لم يكن المسار في الجدول.' },
  cargo_required: { en: 'Describe the cargo.', ar: 'أدخل وصف البضاعة.' },
  invalid_weight: { en: 'Enter the cargo weight in tonnes (above zero).', ar: 'أدخل وزن البضاعة بالطن (أكبر من صفر).' },
  invalid_cargo: { en: 'Check the cargo type, volume and package count.', ar: 'تحقق من نوع البضاعة وحجمها وعدد الطرود.' },
  invalid_schedule: { en: 'The promised delivery time must be after the pickup time.', ar: 'يجب أن يكون موعد التسليم بعد موعد التحميل.' },

  // trip pipeline
  trip_not_found: { en: 'This trip no longer exists. Refresh and try again.', ar: 'هذه الرحلة غير موجودة. حدّث الصفحة وحاول مجدداً.' },
  trip_closed: { en: 'This trip is already delivered or cancelled and can no longer be changed.', ar: 'هذه الرحلة سُلّمت أو أُلغيت ولا يمكن تعديلها.' },
  trip_locked: { en: 'The client, route, weight and pickup time cannot change after dispatch.', ar: 'لا يمكن تغيير العميل أو المسار أو الوزن أو موعد التحميل بعد الإرسال.' },
  trip_not_booked: { en: 'Only a booked trip can be assigned or dispatched.', ar: 'يمكن إسناد أو إرسال الرحلات المحجوزة فقط.' },
  truck_not_found: { en: 'Choose a truck from the fleet.', ar: 'اختر شاحنة من الأسطول.' },
  trailer_not_found: { en: 'Choose a trailer from the fleet.', ar: 'اختر مقطورة من الأسطول.' },
  truck_required: { en: 'Assign a truck before dispatch.', ar: 'أسند شاحنة قبل الإرسال.' },
  driver_required: { en: 'Assign a driver before dispatch.', ar: 'أسند سائقاً قبل الإرسال.' },
  trailer_required: { en: 'A tractor head needs a trailer. Assign one.', ar: 'رأس القاطرة يحتاج إلى مقطورة. أسند مقطورة.' },
  trailer_not_supported: { en: 'Only a tractor head can pull a trailer. Remove the trailer or choose a tractor head.', ar: 'رأس القاطرة فقط يسحب مقطورة. أزل المقطورة أو اختر رأس قاطرة.' },
  truck_unavailable: { en: 'The truck is not available (on a trip, in the workshop or out of service). Choose another truck.', ar: 'الشاحنة غير متاحة (في رحلة أو في الورشة أو خارج الخدمة). اختر شاحنة أخرى.' },
  trailer_unavailable: { en: 'The trailer is not available. Choose another trailer.', ar: 'المقطورة غير متاحة. اختر مقطورة أخرى.' },
  driver_busy: { en: 'The driver is already on another trip. Choose another driver.', ar: 'السائق في رحلة أخرى. اختر سائقاً آخر.' },
  driver_unavailable: { en: 'The driver is on leave. Choose another driver.', ar: 'السائق في إجازة. اختر سائقاً آخر.' },
  mulkiya_expired: { en: 'The truck’s Mulkiya is missing or expired. Renew it before dispatch.', ar: 'ملكية الشاحنة غير مسجلة أو منتهية. جدّدها قبل الإرسال.' },
  insurance_expired: { en: 'The truck’s insurance is missing or expired. Renew it before dispatch.', ar: 'تأمين الشاحنة غير مسجل أو منتهٍ. جدّده قبل الإرسال.' },
  trailer_mulkiya_expired: { en: 'The trailer’s Mulkiya is missing or expired. Renew it before dispatch.', ar: 'ملكية المقطورة غير مسجلة أو منتهية. جدّدها قبل الإرسال.' },
  license_expired: { en: 'The driver’s licence has expired. Renew it or choose another driver.', ar: 'رخصة سياقة السائق منتهية. جدّدها أو اختر سائقاً آخر.' },
  overweight: { en: 'The cargo is heavier than the payload of this truck and trailer. Choose a larger vehicle or split the load.', ar: 'وزن البضاعة يتجاوز حمولة الشاحنة والمقطورة. اختر مركبة أكبر أو قسّم الحمولة.' },
  gate_pass_missing: { en: 'The truck has no gate pass for this port. Add one, or ask the manager to override.', ar: 'لا يوجد للشاحنة تصريح بوابة لهذا الميناء. أضف تصريحاً أو اطلب موافقة المدير.' },
  gate_pass_expired: { en: 'The truck’s gate pass for this port has expired. Renew it, or ask the manager to override.', ar: 'تصريح بوابة الميناء للشاحنة منتهٍ. جدّده أو اطلب موافقة المدير.' },
  driver_port_pass_expired: { en: 'The driver’s port entry pass has expired. Renew it, or ask the manager to override.', ar: 'تصريح دخول الميناء للسائق منتهٍ. جدّده أو اطلب موافقة المدير.' },
  override_forbidden: { en: 'Only the logistics manager can override a gate-pass check.', ar: 'تجاوز فحص تصاريح البوابات من صلاحية مدير اللوجستيات فقط.' },
  illegal_transition: { en: 'This step is not allowed from the trip’s current status.', ar: 'هذه الخطوة غير مسموحة من الحالة الحالية للرحلة.' },
  pod_required: { en: 'Record the proof of delivery to mark the trip as delivered.', ar: 'سجّل إثبات التسليم لتغيير حالة الرحلة إلى «تم التسليم».' },
  location_not_found: { en: 'Choose a location from the corridor list.', ar: 'اختر موقعاً من قائمة الممرات.' },
  receiver_required: { en: 'Enter the receiver’s name.', ar: 'أدخل اسم المستلم.' },
  invalid_received_at: { en: 'The delivery time cannot be in the future or before the last recorded step.', ar: 'لا يمكن أن يكون وقت التسليم في المستقبل أو قبل آخر خطوة مسجلة.' },
  invalid_signature: { en: 'The signature could not be saved. Clear it and sign again.', ar: 'تعذّر حفظ التوقيع. امسحه ووقّع مجدداً.' },
  invalid_condition: { en: 'Choose the condition of the goods on receipt.', ar: 'اختر حالة البضاعة عند الاستلام.' },
  reason_required: { en: 'Enter a reason.', ar: 'أدخل السبب.' },
  trip_cancelled: { en: 'This trip is cancelled.', ar: 'هذه الرحلة ملغاة.' },
  trip_invoiced: { en: 'The waybill is already invoiced. Void the invoice to change the freight charge.', ar: 'تمت فوترة البوليصة. ألغِ الفاتورة لتعديل أجور الشحن.' },
  trip_under_contract: { en: 'This trip runs under a monthly contract and is billed by the contract invoice.', ar: 'هذه الرحلة ضمن عقد شهري وتُفوتر عبر فاتورة العقد.' },

  // fuel
  not_a_truck: { en: 'Fuel is logged against a truck, not a trailer.', ar: 'تُسجَّل تعبئة الوقود على الشاحنة وليس المقطورة.' },
  trip_vehicle_mismatch: { en: 'The linked trip uses a different truck.', ar: 'الرحلة المرتبطة تخص شاحنة أخرى.' },
  trip_not_dispatched: {
    en: 'A fill can only be linked to a trip that is on the road or delivered. Dispatch the trip first, or save the fill without a trip.',
    ar: 'لا تُربط تعبئة الوقود إلا برحلة في الطريق أو مسلّمة. أرسل الرحلة أولاً أو احفظ التعبئة بدون رحلة.',
  },
  invalid_litres: { en: 'Enter the litres filled (above zero).', ar: 'أدخل كمية اللترات (أكبر من صفر).' },
  invalid_date: { en: 'Check the date. It cannot be in the future.', ar: 'تحقق من التاريخ. لا يمكن أن يكون في المستقبل.' },
  odometer_below_previous: { en: 'The odometer is below an earlier fill of this truck. Check the reading.', ar: 'قراءة العداد أقل من تعبئة سابقة لهذه الشاحنة. تحقق من القراءة.' },
  odometer_above_later: { en: 'The odometer is above a later fill of this truck. Check the reading and the date.', ar: 'قراءة العداد أعلى من تعبئة لاحقة لهذه الشاحنة. تحقق من القراءة والتاريخ.' },
  fuel_log_not_found: { en: 'This fuel log no longer exists.', ar: 'تعبئة الوقود غير موجودة.' },

  // maintenance
  job_not_found: { en: 'This job card no longer exists.', ar: 'أمر العمل غير موجود.' },
  job_already_completed: { en: 'This job card is already completed.', ar: 'أمر العمل مكتمل بالفعل.' },
  description_required: { en: 'Describe the work.', ar: 'أدخل وصف العمل.' },

  // contracts and invoices
  title_required: { en: 'Enter the contract title.', ar: 'أدخل عنوان العقد.' },
  contract_period_invoiced: { en: 'The new period would leave an invoiced month outside the contract.', ar: 'الفترة الجديدة تُخرج شهراً تمت فوترته من مدة العقد.' },
  invalid_month: { en: 'Choose a month.', ar: 'اختر شهراً.' },
  month_outside_contract: { en: 'This month is outside the contract period.', ar: 'هذا الشهر خارج فترة العقد.' },
  month_already_invoiced: { en: 'This month is already invoiced. Void that invoice to issue it again.', ar: 'تمت فوترة هذا الشهر. ألغِ تلك الفاتورة لإصدارها مجدداً.' },
  month_in_future: { en: 'This month has not started yet.', ar: 'هذا الشهر لم يبدأ بعد.' },
  no_trips: { en: 'Select at least one delivered waybill.', ar: 'اختر بوليصة مسلّمة واحدة على الأقل.' },
  duplicate_trip: { en: 'A waybill is selected twice.', ar: 'تم اختيار بوليصة مرتين.' },
  trip_wrong_client: { en: 'A selected waybill belongs to another client.', ar: 'إحدى البوالص المختارة تخص عميلاً آخر.' },
  trip_not_delivered: { en: 'Only delivered waybills can be invoiced.', ar: 'يمكن فوترة البوالص المسلّمة فقط.' },
  trip_already_invoiced: { en: 'A selected waybill is already invoiced.', ar: 'إحدى البوالص المختارة تمت فوترتها.' },
  nothing_to_invoice: { en: 'A selected waybill has no freight charge. Set the charge first.', ar: 'إحدى البوالص المختارة بلا أجور شحن. حدّد الأجور أولاً.' },
  invoice_not_found: { en: 'This invoice no longer exists.', ar: 'الفاتورة غير موجودة.' },
  invoice_void: { en: 'This invoice is void.', ar: 'هذه الفاتورة ملغاة.' },
  invoice_already_void: { en: 'This invoice is already void.', ar: 'هذه الفاتورة ملغاة بالفعل.' },
  invoice_has_payments: { en: 'The invoice has payments. Reverse them before voiding it.', ar: 'على الفاتورة دفعات. اعكسها قبل إلغاء الفاتورة.' },
  invalid_method: { en: 'Choose a payment method.', ar: 'اختر طريقة الدفع.' },
  overpayment: { en: 'The amount is more than the balance due.', ar: 'المبلغ يتجاوز الرصيد المستحق.' },
  payment_not_found: { en: 'This payment no longer exists.', ar: 'الدفعة غير موجودة.' },
  payment_already_reversed: { en: 'This payment is already reversed.', ar: 'تم عكس هذه الدفعة بالفعل.' },
};

/** Bilingual message for an action error code. */
export function errorMessage(code: LogisticsErrorCode): Msg {
  return LOGISTICS_ERRORS[code];
}

/**
 * Message for a dispatch issue, e.g. to list the pre-dispatch checklist from
 * `dispatchReadiness`. The same wording as the matching error code.
 */
export function dispatchIssueMessage(issue: Pick<DispatchIssue, 'code'>): Msg {
  return LOGISTICS_ERRORS[issue.code];
}
