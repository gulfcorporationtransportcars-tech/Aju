/**
 * Shared vocabulary of the Building Materials & Construction division:
 * entity names, status / type labels and the text of every store error code.
 * Module-specific strings stay beside the screens that use them.
 *
 * ```tsx
 * const { tr } = useI18n();
 * tr(salesOrderStatusLabels[order.status]);
 * const result = createDeliveryChallan(...);
 * if (!result.ok) toast.error(tr(errorMessage(result.error)));
 * ```
 */
import { defineMessages, type Msg } from '@/core/i18n';
import type { BudgetAlertKind, StockStatus } from './selectors';
import type {
  AllocationStatus,
  ConstructionError,
  CostSource,
  CostType,
  CustomerType,
  EquipmentOwnership,
  EquipmentStatus,
  EquipmentType,
  InsufficientStockError,
  InvoiceKind,
  InvoiceStatus,
  IpcStatus,
  PaymentMethod,
  PriceTier,
  ProjectStatus,
  ProjectType,
  PurchaseOrderStatus,
  QuotationStatus,
  RequisitionStatus,
  RetentionReleaseKind,
  SalesOrderStatus,
  SettlementStatus,
  SkuCategory,
  StockAdjustmentReason,
  StockMovementType,
  SubcontractStatus,
  Trade,
  Unit,
  VariationStatus,
  Weather,
} from './types';

/* ------------------------------- vocabulary ------------------------------- */

/** Entity and field names used across the sector's screens and printed documents. */
export const vocab = defineMessages({
  // trading
  sku: { en: 'SKU', ar: 'الصنف' },
  skuCode: { en: 'SKU code', ar: 'رمز الصنف' },
  barcode: { en: 'Barcode', ar: 'الباركود' },
  catalog: { en: 'Catalog & stock', ar: 'الأصناف والمخزون' },
  warehouse: { en: 'Warehouse', ar: 'المستودع' },
  onHand: { en: 'On hand', ar: 'الرصيد المتوفر' },
  minStock: { en: 'Minimum stock', ar: 'الحد الأدنى للمخزون' },
  reorderQty: { en: 'Reorder quantity', ar: 'كمية إعادة الطلب' },
  bin: { en: 'Bin', ar: 'موقع التخزين' },
  avgCost: { en: 'Average cost', ar: 'متوسط التكلفة' },
  retailPrice: { en: 'Retail price', ar: 'سعر التجزئة' },
  wholesalePrice: { en: 'Wholesale price', ar: 'سعر الجملة' },
  stockValue: { en: 'Stock value', ar: 'قيمة المخزون' },
  stockMovement: { en: 'Stock movement', ar: 'حركة مخزون' },
  stockAdjustment: { en: 'Stock adjustment', ar: 'تسوية مخزون' },
  baseUnit: { en: 'Base unit', ar: 'الوحدة الأساسية' },
  quotation: { en: 'Quotation', ar: 'عرض سعر' },
  quotations: { en: 'Quotations', ar: 'عروض الأسعار' },
  validUntil: { en: 'Valid until', ar: 'ساري حتى' },
  salesOrder: { en: 'Sales order', ar: 'أمر بيع' },
  salesOrders: { en: 'Sales orders', ar: 'أوامر البيع' },
  lpo: { en: 'LPO', ar: 'أمر الشراء المحلي' },
  lpoNumber: { en: 'LPO no.', ar: 'رقم أمر الشراء' },
  lpoDate: { en: 'LPO date', ar: 'تاريخ أمر الشراء' },
  deliveryChallan: { en: 'Delivery challan', ar: 'إشعار تسليم' },
  deliveryChallans: { en: 'Delivery challans', ar: 'إشعارات التسليم' },
  vehiclePlate: { en: 'Vehicle plate', ar: 'رقم المركبة' },
  driver: { en: 'Driver', ar: 'السائق' },
  receiver: { en: 'Received by', ar: 'المستلم' },
  taxInvoice: { en: 'Tax invoice', ar: 'فاتورة ضريبية' },
  invoices: { en: 'Invoices', ar: 'الفواتير' },
  counterSale: { en: 'Counter sale', ar: 'بيع نقدي من المعرض' },
  walkInCustomer: { en: 'Walk-in customer', ar: 'عميل نقدي' },
  refunded: { en: 'Refunded', ar: 'المبلغ المردود' },
  creditLimit: { en: 'Credit limit', ar: 'الحد الائتماني' },
  creditUsed: { en: 'Credit used', ar: 'الائتمان المستخدم' },
  creditAvailable: { en: 'Available credit', ar: 'الائتمان المتاح' },
  paymentTerms: { en: 'Payment terms', ar: 'شروط السداد' },
  receivables: { en: 'Receivables', ar: 'الذمم المدينة' },
  ordered: { en: 'Ordered', ar: 'المطلوب' },
  delivered: { en: 'Delivered', ar: 'المسلَّم' },
  invoiced: { en: 'Invoiced', ar: 'المفوتر' },
  remaining: { en: 'Remaining', ar: 'المتبقي' },
  // procurement
  purchaseOrder: { en: 'Purchase order', ar: 'أمر شراء' },
  purchaseOrders: { en: 'Purchase orders', ar: 'أوامر الشراء' },
  grn: { en: 'Goods received note', ar: 'إشعار استلام بضاعة' },
  supplierBill: { en: 'Supplier bill', ar: 'فاتورة مورّد' },
  supplierInvoiceNo: { en: 'Supplier invoice no.', ar: 'رقم فاتورة المورّد' },
  payables: { en: 'Payables', ar: 'الذمم الدائنة' },
  priceList: { en: 'Price list', ar: 'قائمة الأسعار' },
  priceComparison: { en: 'Price comparison', ar: 'مقارنة الأسعار' },
  leadTime: { en: 'Lead time', ar: 'مدة التوريد' },
  minOrderQty: { en: 'Minimum order', ar: 'أقل كمية للطلب' },
  bestPrice: { en: 'Best price', ar: 'أفضل سعر' },
  fastestDelivery: { en: 'Fastest delivery', ar: 'أسرع توريد' },
  expectedDate: { en: 'Expected date', ar: 'تاريخ التوريد المتوقع' },
  received: { en: 'Received', ar: 'المستلَم' },
  outstanding: { en: 'Outstanding', ar: 'غير المستلَم' },
  // contracting
  project: { en: 'Project', ar: 'المشروع' },
  projects: { en: 'Projects', ar: 'المشاريع' },
  client: { en: 'Client', ar: 'المالك' },
  siteLocation: { en: 'Site location', ar: 'موقع المشروع' },
  contractValue: { en: 'Contract value', ar: 'قيمة العقد' },
  revisedContractValue: { en: 'Revised contract value', ar: 'قيمة العقد المعدّلة' },
  startDate: { en: 'Start date', ar: 'تاريخ البدء' },
  handoverDate: { en: 'Handover date', ar: 'تاريخ التسليم' },
  practicalCompletion: { en: 'Practical completion', ar: 'الإنجاز العملي' },
  dlp: { en: 'Defects liability period', ar: 'فترة ضمان العيوب' },
  boq: { en: 'Bill of quantities', ar: 'جدول الكميات' },
  boqItem: { en: 'BOQ item', ar: 'بند جدول الكميات' },
  rate: { en: 'Rate', ar: 'سعر الوحدة' },
  progress: { en: 'Progress', ar: 'نسبة الإنجاز' },
  workDone: { en: 'Work done', ar: 'قيمة الأعمال المنجزة' },
  budget: { en: 'Budget', ar: 'الموازنة' },
  actualCost: { en: 'Actual cost', ar: 'التكلفة الفعلية' },
  variance: { en: 'Variance', ar: 'الانحراف' },
  jobCost: { en: 'Job cost', ar: 'تكلفة المشروع' },
  requisition: { en: 'Material requisition', ar: 'طلب مواد' },
  requisitions: { en: 'Site requisitions', ar: 'طلبات مواد المواقع' },
  neededBy: { en: 'Needed by', ar: 'مطلوب قبل' },
  issued: { en: 'Issued', ar: 'المصروف' },
  siteLog: { en: 'Daily site report', ar: 'تقرير الموقع اليومي' },
  siteLogs: { en: 'Site logs', ar: 'تقارير المواقع' },
  manpower: { en: 'Manpower', ar: 'القوى العاملة' },
  headcount: { en: 'Headcount', ar: 'عدد العمال' },
  manDays: { en: 'Man-days', ar: 'أيام العمل' },
  dailyRate: { en: 'Daily rate', ar: 'الأجر اليومي' },
  weather: { en: 'Weather', ar: 'حالة الطقس' },
  equipment: { en: 'Equipment', ar: 'المعدات' },
  allocation: { en: 'Allocation', ar: 'تخصيص معدة' },
  subcontractor: { en: 'Subcontractor', ar: 'مقاول الباطن' },
  subcontractOrder: { en: 'Subcontract work order', ar: 'أمر عمل مقاول باطن' },
  subcontractCertificate: { en: 'Subcontract payment certificate', ar: 'شهادة دفع مقاول باطن' },
  certified: { en: 'Certified', ar: 'المعتمد' },
  // progress billing
  ipc: { en: 'Interim payment certificate', ar: 'شهادة دفع مرحلية' },
  ipcs: { en: 'Payment certificates', ar: 'المستخلصات' },
  periodEnd: { en: 'Period end', ar: 'نهاية الفترة' },
  grossCumulative: { en: 'Gross cumulative work done', ar: 'إجمالي الأعمال المنجزة التراكمي' },
  previousCertified: { en: 'Less previous certificates', ar: 'يخصم: المستخلصات السابقة' },
  thisGross: { en: 'This certificate (gross)', ar: 'إجمالي هذا المستخلص' },
  advancePayment: { en: 'Advance payment', ar: 'الدفعة المقدمة' },
  advanceRecovery: { en: 'Advance recovery', ar: 'استرداد الدفعة المقدمة' },
  retention: { en: 'Retention', ar: 'المحتجز' },
  retentionHeld: { en: 'Retention held', ar: 'المحتجزات' },
  retentionReleased: { en: 'Retention released', ar: 'المحتجزات المفرج عنها' },
  retentionLedger: { en: 'Retention ledger', ar: 'دفتر المحتجزات' },
  netCertified: { en: 'Net certified', ar: 'صافي المستخلص' },
  totalReceivable: { en: 'Total receivable', ar: 'إجمالي المستحق' },
  variation: { en: 'Variation order', ar: 'أمر تغيير' },
  variations: { en: 'Variation orders', ar: 'أوامر التغيير' },
});

/* --------------------------------- labels --------------------------------- */

export const skuCategoryLabels: Record<SkuCategory, Msg> = {
  cement: { en: 'Cement', ar: 'الأسمنت' },
  steel: { en: 'Steel', ar: 'الحديد' },
  blocks: { en: 'Blocks', ar: 'الطابوق' },
  timber: { en: 'Timber', ar: 'الأخشاب' },
  aggregates: { en: 'Aggregates', ar: 'الرمل والكنكري' },
  plumbing: { en: 'Plumbing', ar: 'الأدوات الصحية' },
  electrical: { en: 'Electrical', ar: 'الكهربائيات' },
  paints: { en: 'Paints', ar: 'الدهانات' },
  hardware: { en: 'Hardware', ar: 'العدد والأدوات' },
};

/** The nine catalog categories in display order. */
export const SKU_CATEGORIES: readonly SkuCategory[] = [
  'cement',
  'steel',
  'blocks',
  'timber',
  'aggregates',
  'plumbing',
  'electrical',
  'paints',
  'hardware',
];

export const unitLabels: Record<Unit, Msg> = {
  bag: { en: 'bag', ar: 'كيس' },
  ton: { en: 'ton', ar: 'طن' },
  pallet: { en: 'pallet', ar: 'طبلية' },
  bar: { en: 'bar', ar: 'سيخ' },
  pcs: { en: 'pcs', ar: 'حبة' },
  m3: { en: 'm³', ar: 'م³' },
  trip: { en: 'trip', ar: 'نقلة' },
  sheet: { en: 'sheet', ar: 'لوح' },
  roll: { en: 'roll', ar: 'لفة' },
  length: { en: 'length', ar: 'عود' },
  kg: { en: 'kg', ar: 'كجم' },
  carton: { en: 'carton', ar: 'كرتون' },
  box: { en: 'box', ar: 'علبة' },
  bundle: { en: 'bundle', ar: 'ربطة' },
  drum: { en: 'drum', ar: 'برميل' },
  gallon: { en: 'gallon', ar: 'جالون' },
  litre: { en: 'litre', ar: 'لتر' },
  m2: { en: 'm²', ar: 'م²' },
  m: { en: 'm', ar: 'م' },
  set: { en: 'set', ar: 'طقم' },
  nr: { en: 'nr', ar: 'عدد' },
  ls: { en: 'lump sum', ar: 'مقطوعية' },
  day: { en: 'day', ar: 'يوم' },
};

/** Every unit of measure, for unit pickers. */
export const UNITS = Object.keys(unitLabels) as Unit[];

export const stockStatusLabels: Record<StockStatus, Msg> = {
  ok: { en: 'In stock', ar: 'متوفر' },
  low: { en: 'Below minimum', ar: 'أقل من الحد الأدنى' },
  out: { en: 'Out of stock', ar: 'نفد المخزون' },
};

export const movementTypeLabels: Record<StockMovementType, Msg> = {
  opening: { en: 'Opening stock', ar: 'رصيد افتتاحي' },
  grn: { en: 'Goods received', ar: 'استلام بضاعة' },
  sale: { en: 'Sale', ar: 'بيع' },
  requisition: { en: 'Site issue', ar: 'صرف لموقع' },
  adjustment: { en: 'Adjustment', ar: 'تسوية' },
  return: { en: 'Return', ar: 'مرتجع' },
};

export const adjustmentReasonLabels: Record<StockAdjustmentReason, Msg> = {
  count_correction: { en: 'Stock count correction', ar: 'تصحيح بعد الجرد' },
  damaged: { en: 'Damaged', ar: 'تالف' },
  lost: { en: 'Lost or stolen', ar: 'مفقود' },
  found: { en: 'Found', ar: 'زيادة وُجدت' },
  expired: { en: 'Expired', ar: 'منتهي الصلاحية' },
  other: { en: 'Other', ar: 'سبب آخر' },
};

export const customerTypeLabels: Record<CustomerType, Msg> = {
  cash: { en: 'Cash', ar: 'نقدي' },
  credit: { en: 'Credit account', ar: 'حساب آجل' },
};

export const priceTierLabels: Record<PriceTier, Msg> = {
  retail: { en: 'Retail', ar: 'تجزئة' },
  wholesale: { en: 'Wholesale', ar: 'جملة' },
};

export const paymentMethodLabels: Record<PaymentMethod, Msg> = {
  cash: { en: 'Cash', ar: 'نقداً' },
  card: { en: 'Card', ar: 'بطاقة' },
  bank_transfer: { en: 'Bank transfer', ar: 'تحويل بنكي' },
  cheque: { en: 'Cheque', ar: 'شيك' },
};

export const settlementStatusLabels: Record<SettlementStatus, Msg> = {
  unpaid: { en: 'Unpaid', ar: 'غير مدفوع' },
  partially_paid: { en: 'Partially paid', ar: 'مدفوع جزئياً' },
  paid: { en: 'Paid', ar: 'مدفوع' },
};

/** Quotation status — use with `quotationStatus(q)` so expired quotations read as expired. */
export const quotationStatusLabels: Record<QuotationStatus, Msg> = {
  draft: { en: 'Draft', ar: 'مسودة' },
  sent: { en: 'Sent', ar: 'مُرسل' },
  accepted: { en: 'Accepted', ar: 'مقبول' },
  rejected: { en: 'Rejected', ar: 'مرفوض' },
  expired: { en: 'Expired', ar: 'منتهي الصلاحية' },
};

export const salesOrderStatusLabels: Record<SalesOrderStatus, Msg> = {
  open: { en: 'Awaiting delivery', ar: 'بانتظار التسليم' },
  partially_delivered: { en: 'Partially delivered', ar: 'مسلَّم جزئياً' },
  delivered: { en: 'Delivered', ar: 'مسلَّم' },
  closed: { en: 'Closed', ar: 'مقفل' },
  cancelled: { en: 'Cancelled', ar: 'ملغى' },
};

export const invoiceStatusLabels: Record<InvoiceStatus | 'overdue', Msg> = {
  ...settlementStatusLabels,
  void: { en: 'Void', ar: 'ملغاة' },
  overdue: { en: 'Overdue', ar: 'متأخرة السداد' },
};

export const invoiceKindLabels: Record<InvoiceKind, Msg> = {
  order: { en: 'Wholesale', ar: 'جملة' },
  counter: { en: 'Counter', ar: 'المعرض' },
};

export const purchaseOrderStatusLabels: Record<PurchaseOrderStatus, Msg> = {
  draft: { en: 'Draft', ar: 'مسودة' },
  pending_approval: { en: 'Awaiting approval', ar: 'بانتظار الاعتماد' },
  approved: { en: 'Approved', ar: 'معتمد' },
  partially_received: { en: 'Partially received', ar: 'مستلَم جزئياً' },
  received: { en: 'Received', ar: 'مستلَم' },
  cancelled: { en: 'Cancelled', ar: 'ملغى' },
};

export const projectTypeLabels: Record<ProjectType, Msg> = {
  villa: { en: 'Villa', ar: 'فيلا سكنية' },
  commercial: { en: 'Commercial building', ar: 'مبنى تجاري' },
  infrastructure: { en: 'Infrastructure', ar: 'أعمال بنية أساسية' },
  fit_out: { en: 'Fit-out', ar: 'تشطيبات داخلية' },
};

export const projectStatusLabels: Record<ProjectStatus, Msg> = {
  planning: { en: 'Planning', ar: 'قيد التخطيط' },
  active: { en: 'Active', ar: 'قيد التنفيذ' },
  on_hold: { en: 'On hold', ar: 'متوقف مؤقتاً' },
  completed: { en: 'Completed', ar: 'منجز' },
  closed: { en: 'Closed', ar: 'مقفل' },
};

export const costTypeLabels: Record<CostType, Msg> = {
  material: { en: 'Material', ar: 'المواد' },
  labor: { en: 'Labour', ar: 'العمالة' },
  equipment: { en: 'Equipment', ar: 'المعدات' },
  subcontract: { en: 'Subcontract', ar: 'مقاولو الباطن' },
  other: { en: 'Other', ar: 'أخرى' },
};

export const costSourceLabels: Record<CostSource, Msg> = {
  requisition: { en: 'Material requisition', ar: 'طلب مواد' },
  site_log: { en: 'Daily site report', ar: 'تقرير الموقع اليومي' },
  equipment: { en: 'Equipment allocation', ar: 'تخصيص معدة' },
  subcontract: { en: 'Subcontract certificate', ar: 'شهادة مقاول باطن' },
  expense: { en: 'Direct expense', ar: 'مصروف مباشر' },
  opening: { en: 'Brought forward', ar: 'رصيد مرحّل' },
};

export const budgetAlertLabels: Record<BudgetAlertKind, Msg> = {
  over_budget: { en: 'Over budget', ar: 'تجاوز الموازنة' },
  ahead_of_progress: { en: 'Cost ahead of progress', ar: 'التكلفة تسبق الإنجاز' },
};

export const requisitionStatusLabels: Record<RequisitionStatus, Msg> = {
  submitted: { en: 'Awaiting approval', ar: 'بانتظار الاعتماد' },
  approved: { en: 'Approved, awaiting issue', ar: 'معتمد بانتظار الصرف' },
  rejected: { en: 'Rejected', ar: 'مرفوض' },
  partially_issued: { en: 'Partially issued', ar: 'مصروف جزئياً' },
  issued: { en: 'Issued', ar: 'مصروف' },
  cancelled: { en: 'Cancelled', ar: 'ملغى' },
};

export const tradeLabels: Record<Trade, Msg> = {
  foreman: { en: 'Foreman', ar: 'مراقب عمال' },
  mason: { en: 'Mason', ar: 'بنّاء' },
  carpenter: { en: 'Carpenter', ar: 'نجّار' },
  steel_fixer: { en: 'Steel fixer', ar: 'حدّاد مسلّح' },
  labourer: { en: 'Labourer', ar: 'عامل' },
  electrician: { en: 'Electrician', ar: 'كهربائي' },
  plumber: { en: 'Plumber', ar: 'سبّاك' },
  painter: { en: 'Painter', ar: 'دهّان' },
  operator: { en: 'Operator', ar: 'مشغّل معدات' },
};

export const weatherLabels: Record<Weather, Msg> = {
  clear: { en: 'Clear', ar: 'صحو' },
  hot: { en: 'Very hot', ar: 'شديد الحرارة' },
  humid: { en: 'Humid', ar: 'رطب' },
  windy: { en: 'Windy', ar: 'رياح نشطة' },
  dusty: { en: 'Dusty', ar: 'غبار' },
  rain: { en: 'Rain', ar: 'ممطر' },
};

/** Weather options in display order. */
export const WEATHER_OPTIONS = Object.keys(weatherLabels) as Weather[];

export const equipmentTypeLabels: Record<EquipmentType, Msg> = {
  excavator: { en: 'Excavator', ar: 'حفّارة' },
  loader: { en: 'Loader', ar: 'محمِّلة' },
  mixer: { en: 'Concrete mixer', ar: 'خلاطة خرسانة' },
  lighting: { en: 'Lighting', ar: 'إنارة' },
  compactor: { en: 'Compactor', ar: 'دكّاكة' },
  scaffolding: { en: 'Scaffolding', ar: 'سقالات' },
  vehicle: { en: 'Vehicle', ar: 'مركبة' },
  crane: { en: 'Crane', ar: 'رافعة' },
  pump: { en: 'Concrete pump', ar: 'مضخة خرسانة' },
  other: { en: 'Other', ar: 'أخرى' },
};

/** Equipment types in display order. */
export const EQUIPMENT_TYPES = Object.keys(equipmentTypeLabels) as EquipmentType[];

export const equipmentOwnershipLabels: Record<EquipmentOwnership, Msg> = {
  owned: { en: 'Owned', ar: 'مملوكة' },
  rented: { en: 'Rented', ar: 'مستأجرة' },
};

export const equipmentStatusLabels: Record<EquipmentStatus, Msg> = {
  available: { en: 'Available', ar: 'متاحة' },
  allocated: { en: 'On site', ar: 'في الموقع' },
  maintenance: { en: 'Maintenance', ar: 'في الصيانة' },
};

export const allocationStatusLabels: Record<AllocationStatus, Msg> = {
  requested: { en: 'Requested', ar: 'بانتظار الاعتماد' },
  active: { en: 'On site', ar: 'في الموقع' },
  released: { en: 'Released', ar: 'تم الإخلاء' },
  rejected: { en: 'Rejected', ar: 'مرفوض' },
};

export const subcontractStatusLabels: Record<SubcontractStatus, Msg> = {
  issued: { en: 'Issued', ar: 'صادر' },
  in_progress: { en: 'In progress', ar: 'قيد التنفيذ' },
  completed: { en: 'Completed', ar: 'منجز' },
  closed: { en: 'Closed', ar: 'مقفل' },
};

export const variationStatusLabels: Record<VariationStatus, Msg> = {
  proposed: { en: 'Proposed', ar: 'مقترح' },
  approved: { en: 'Approved', ar: 'معتمد' },
  rejected: { en: 'Rejected', ar: 'مرفوض' },
};

export const ipcStatusLabels: Record<IpcStatus, Msg> = {
  draft: { en: 'Draft', ar: 'مسودة' },
  submitted: { en: 'Submitted', ar: 'مقدَّم' },
  certified: { en: 'Certified', ar: 'معتمد' },
  partially_paid: { en: 'Partially paid', ar: 'مدفوع جزئياً' },
  paid: { en: 'Paid', ar: 'مدفوع' },
};

export const retentionReleaseLabels: Record<RetentionReleaseKind, Msg> = {
  practical_completion: { en: 'At practical completion', ar: 'عند الإنجاز العملي' },
  dlp_end: { en: 'At the end of the defects liability period', ar: 'عند انتهاء فترة ضمان العيوب' },
};

/** Usual BOQ sections, offered as presets when adding an item (free text is allowed too). */
export const BOQ_SECTIONS: readonly { section_en: string; section_ar: string }[] = [
  { section_en: 'Substructure', section_ar: 'أعمال الأساسات' },
  { section_en: 'Superstructure', section_ar: 'الهيكل الخرساني' },
  { section_en: 'Blockwork', section_ar: 'أعمال الطابوق' },
  { section_en: 'Finishes', section_ar: 'التشطيبات' },
  { section_en: 'MEP', section_ar: 'الأعمال الكهربائية والصحية' },
  { section_en: 'External works', section_ar: 'الأعمال الخارجية' },
];

/* --------------------------------- errors --------------------------------- */

type PlainError = Exclude<ConstructionError, InsufficientStockError>;

/** What went wrong and how to fix it, for every plain error code. */
export const errorMessages: Record<PlainError, Msg> = {
  forbidden: { en: 'Your role is not allowed to do this.', ar: 'دورك الوظيفي لا يملك صلاحية تنفيذ هذا الإجراء.' },
  not_found: { en: 'The record no longer exists. Refresh and try again.', ar: 'السجل غير موجود. حدّث الصفحة وحاول مجدداً.' },
  invalid_input: { en: 'Some details are missing or not valid. Check the form and try again.', ar: 'بعض البيانات ناقصة أو غير صحيحة. راجع النموذج وحاول مجدداً.' },
  invalid_lines: { en: 'Add at least one line with a quantity above zero.', ar: 'أضف بنداً واحداً على الأقل بكمية أكبر من صفر.' },
  invalid_unit: { en: 'This SKU is not handled in that unit. Pick one of its units.', ar: 'هذا الصنف لا يُتداول بهذه الوحدة. اختر إحدى وحداته.' },
  invalid_amount: { en: 'Enter a valid amount in OMR (up to 3 decimals).', ar: 'أدخل مبلغاً صحيحاً بالريال العُماني (حتى 3 خانات عشرية).' },
  invalid_date: { en: 'The date is not valid for this document.', ar: 'التاريخ غير صالح لهذا المستند.' },
  invalid_status: { en: 'This action is not available in the current status.', ar: 'هذا الإجراء غير متاح في الحالة الحالية.' },
  future_date: { en: 'The date cannot be in the future.', ar: 'لا يمكن أن يكون التاريخ في المستقبل.' },
  reason_required: { en: 'Enter a reason.', ar: 'أدخل السبب.' },
  duplicate_code: { en: 'This code is already in use. Choose another.', ar: 'هذا الرمز مستخدم من قبل. اختر رمزاً آخر.' },
  duplicate_barcode: { en: 'This barcode already belongs to another SKU or pack.', ar: 'هذا الباركود مسجّل لصنف أو عبوة أخرى.' },
  sku_inactive: { en: 'This SKU is inactive. Reactivate it in the catalog first.', ar: 'هذا الصنف غير نشط. فعّله من قائمة الأصناف أولاً.' },
  customer_inactive: { en: 'This customer is inactive. Reactivate the account first.', ar: 'هذا العميل غير نشط. فعّل الحساب أولاً.' },
  supplier_inactive: { en: 'This supplier is inactive. Reactivate it first.', ar: 'هذا المورّد غير نشط. فعّله أولاً.' },
  walk_in_customer: { en: 'The walk-in customer cannot be edited.', ar: 'لا يمكن تعديل حساب العميل النقدي.' },
  credit_terms_manager_only: { en: 'Only the division manager can set a credit limit or payment terms.', ar: 'تحديد الحد الائتماني وشروط السداد من صلاحية مدير القطاع فقط.' },
  credit_limit_exceeded: { en: 'This order takes the customer over their credit limit. Ask the manager to approve it, or collect a payment first.', ar: 'هذا الطلب يتجاوز الحد الائتماني للعميل. اطلب اعتماد المدير أو حصّل دفعة أولاً.' },
  credit_not_allowed: { en: 'This is a cash customer. Issue a cash invoice, or ask the manager to open a credit account.', ar: 'هذا عميل نقدي. أصدر فاتورة نقدية أو اطلب من المدير فتح حساب آجل.' },
  quotation_expired: { en: 'This quotation has expired. Extend its validity before sending or accepting it.', ar: 'انتهت صلاحية عرض السعر. مدّد صلاحيته قبل إرساله أو قبوله.' },
  lpo_required: { en: "Enter the customer's LPO number.", ar: 'أدخل رقم أمر الشراء الصادر من العميل.' },
  exceeds_ordered: { en: 'The quantity is more than what remains on the order.', ar: 'الكمية أكبر من المتبقي في أمر البيع.' },
  dispatch_details_required: { en: 'Enter the vehicle plate, the driver and who receives the goods.', ar: 'أدخل رقم المركبة واسم السائق واسم المستلم.' },
  nothing_to_invoice: { en: 'Nothing has been delivered that is not already invoiced.', ar: 'لا توجد كميات مسلَّمة غير مفوترة.' },
  insufficient_tender: { en: 'The cash received is less than the invoice total.', ar: 'المبلغ المستلم أقل من إجمالي الفاتورة.' },
  overpayment: { en: 'The amount is more than the balance due.', ar: 'المبلغ أكبر من الرصيد المستحق.' },
  has_payments: { en: 'Payments were received against this invoice, so it cannot be voided.', ar: 'تم استلام دفعات على هذه الفاتورة، لذا لا يمكن إلغاؤها.' },
  has_deliveries: { en: 'Goods were already delivered on this order, so it cannot be cancelled. Close it instead.', ar: 'تم تسليم بضاعة على هذا الأمر، لذا لا يمكن إلغاؤه. أقفله بدلاً من ذلك.' },
  uninvoiced_deliveries: { en: 'Invoice the delivered quantities before closing the order.', ar: 'أصدر فاتورة بالكميات المسلَّمة قبل إقفال الأمر.' },
  exceeds_outstanding: { en: 'The quantity is more than what is still outstanding on the purchase order.', ar: 'الكمية أكبر من المتبقي في أمر الشراء.' },
  supplier_invoice_required: { en: "Enter the supplier's invoice number.", ar: 'أدخل رقم فاتورة المورّد.' },
  project_not_active: { en: 'The project is not active.', ar: 'المشروع ليس قيد التنفيذ.' },
  project_not_billable: { en: 'Certificates can only be raised for projects that have started and are not closed.', ar: 'لا تُصدر المستخلصات إلا للمشاريع التي بدأت ولم تُقفل.' },
  exceeds_requested: { en: 'The quantity is more than what remains on the requisition.', ar: 'الكمية أكبر من المتبقي في طلب المواد.' },
  nothing_to_issue: { en: 'Everything on this requisition has already been issued.', ar: 'تم صرف جميع كميات هذا الطلب.' },
  duplicate_site_log: { en: 'A report already exists for this project and day. Open it to amend it.', ar: 'يوجد تقرير لهذا المشروع في هذا اليوم. افتحه لتعديله.' },
  equipment_unavailable: { en: 'This machine is on another site or in maintenance.', ar: 'هذه المعدة في موقع آخر أو في الصيانة.' },
  exceeds_order_value: { en: 'The certified total would exceed the work order value.', ar: 'إجمالي المعتمد سيتجاوز قيمة أمر العمل.' },
  unpaid_certificates: { en: 'Pay the outstanding certificates before closing the work order.', ar: 'سدّد الشهادات المستحقة قبل إقفال أمر العمل.' },
  nothing_to_certify: { en: 'No new work has been done since the last certificate. Update the BOQ progress first.', ar: 'لا توجد أعمال جديدة منذ المستخلص السابق. حدّث نسب الإنجاز أولاً.' },
  ipc_in_progress: { en: 'A certificate of this project is still open. Certify or discard it first.', ar: 'يوجد مستخلص مفتوح لهذا المشروع. اعتمده أو احذفه أولاً.' },
  advance_exceeds_contract: { en: 'The amount is more than the advance payment allowed by the contract.', ar: 'المبلغ أكبر من الدفعة المقدمة المنصوص عليها في العقد.' },
  practical_completion_not_reached: { en: 'The project has not reached practical completion yet.', ar: 'لم يبلغ المشروع الإنجاز العملي بعد.' },
  dlp_not_ended: { en: 'The defects liability period has not ended yet.', ar: 'لم تنتهِ فترة ضمان العيوب بعد.' },
  already_released: { en: 'This retention release has already been made.', ar: 'تم الإفراج عن هذا المحتجز من قبل.' },
  nothing_to_release: { en: 'There is no retention to release.', ar: 'لا يوجد محتجز للإفراج عنه.' },
  retention_outstanding: { en: 'Retention is still held on this project. Release it before closing the project.', ar: 'ما زالت هناك محتجزات على هذا المشروع. أفرج عنها قبل إقفاله.' },
  variation_exceeds_contract: { en: 'This omission is larger than what is left of the contract value. Reduce the amount.', ar: 'قيمة هذا الحذف أكبر من المتبقي من قيمة العقد. خفّض المبلغ.' },
  vat_rate_changed: {
    en: 'The VAT rate has changed since this certificate was calculated. Recalculate it before submitting it.',
    ar: 'تغيّرت نسبة ضريبة القيمة المضافة منذ احتساب هذا المستخلص. أعد احتسابه قبل تقديمه.',
  },
  discount_approval_required: {
    en: 'This discount or price needs the manager’s approval: more than the allowed discount, below cost or free of charge. Ask the manager to enter their PIN.',
    ar: 'هذا الخصم أو السعر يحتاج إلى اعتماد المدير: خصم أكبر من المسموح أو بيع بأقل من التكلفة أو بلا مقابل. اطلب من المدير إدخال رمزه السري.',
  },
};

/**
 * The standard terms a new quotation starts with (and the demo quotations carry). Document text, not interface
 * text: both languages travel together and print as typed.
 */
export const STANDARD_QUOTATION_TERMS = [
  'Prices are in Omani Rials and exclude VAT, which is added at the rate in force. Delivery within Sur is included; other areas by arrangement. Goods remain subject to availability at the time of order.',
  'الأسعار بالريال العُماني ولا تشمل ضريبة القيمة المضافة التي تُضاف بالنسبة السارية. التوصيل داخل صور مشمول، والمناطق الأخرى حسب الاتفاق. توفّر الأصناف مرهون بالمخزون وقت تأكيد الطلب.',
].join('\n');

/**
 * A free-text reason (void, rejection, cancellation) in the reader's language: the `<field>_ar` / `<field>_en`
 * twin when it was given in both languages, else the text as it was typed.
 * `reasonText(invoice, 'voidReason', lang)`.
 */
export function reasonText(record: object | null | undefined, field: string, lang: 'ar' | 'en'): string {
  if (!record) return '';
  const r = record as Record<string, unknown>;
  for (const key of [`${field}_${lang}`, `${field}_${lang === 'ar' ? 'en' : 'ar'}`, field]) {
    const value = r[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

/**
 * Any free text kept as `<field>` plus optional `<field>_ar` / `<field>_en` twins (contact names, reasons), in
 * the reader's language: `bilingualText(customer, 'contactName', lang)`.
 */
export const bilingualText = reasonText;

const INSUFFICIENT_STOCK = 'insufficient_stock:';

/** The SKU code carried by an `insufficient_stock:<SKU>` error, or `undefined` for any other code. */
export function insufficientStockSku(code: string): string | undefined {
  return code.startsWith(INSUFFICIENT_STOCK) ? code.slice(INSUFFICIENT_STOCK.length) : undefined;
}

/**
 * Bilingual message for any error code returned by a construction store action, including
 * `insufficient_stock:<SKU>` (the SKU code is named in the text). Unknown codes get a generic message.
 */
export function errorMessage(code: string): Msg {
  const sku = insufficientStockSku(code);
  if (sku !== undefined) {
    return {
      en: `Not enough stock of ${sku} in the warehouse. Reduce the quantity or receive goods first.`,
      ar: `الكمية المتوفرة من الصنف ${sku} في المستودع لا تكفي. خفّض الكمية أو استلم بضاعة أولاً.`,
    };
  }
  return (
    (errorMessages as Record<string, Msg>)[code] ?? {
      en: 'The action could not be completed. Try again.',
      ar: 'تعذّر تنفيذ الإجراء. حاول مجدداً.',
    }
  );
}
