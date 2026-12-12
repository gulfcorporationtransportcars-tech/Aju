/**
 * Live gallery of the overlay, table and complex-input kit (/__kit/overlays).
 * Every component is shown the way a sector screen would use it, and every
 * control on the page works.
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  Ban,
  Bike,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  Ellipsis,
  Eye,
  ListChecks,
  LockKeyhole,
  PackageCheck,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  Users,
  Utensils,
  Wallet,
} from 'lucide-react';
import { addDays, currentFiscalYear, daysFromToday, minutesFromNow, todayISO } from '../date';
import { defineMessages, useI18n, type Msg } from '../i18n';
import { common } from '../i18n/common';
import { seededTools } from '../lib/ids';
import { formatAmount, sumBy } from '../money';
import type { Baisa, ISODate } from '../types';
import { Badge, type Tone } from './Badge';
import { Button, IconButton } from './Button';
import { Combobox, type ComboOption } from './Combobox';
import { DataTable, type Column } from './DataTable';
import { DropdownMenu, type MenuItem } from './DropdownMenu';
import { Checkbox, DateInput, Field, Input, MoneyInput, SegmentedControl, Textarea } from './form';
import { ConfirmDialog, Drawer, Modal, type ModalSize } from './Modal';
import { Money } from './Money';
import { PageHeader, Panel } from './Panel';
import { PinPad } from './PinPad';
import { SignaturePad } from './SignaturePad';
import { StatusPipeline, type PipelineStep } from './Stepper';
import { Tabs, type TabItem } from './Tabs';
import { ToastProvider, useToast } from './Toast';

const m = defineMessages({
  title: { en: 'Overlays, tables and complex inputs', ar: 'النوافذ المنبثقة والجداول وحقول الإدخال المركّبة' },
  subtitle: {
    en: 'Live examples of the shared kit. Every control on this page works.',
    ar: 'أمثلة حيّة لمكوّنات الواجهة المشتركة، وكل عنصر في هذه الصفحة يعمل فعلياً.',
  },

  // invoices table
  invoices: { en: 'Freight invoices', ar: 'فواتير الشحن' },
  invoicesHint: {
    en: 'Search, sort and export the list, or open a row for its details.',
    ar: 'ابحث في القائمة ورتّبها وصدّرها، أو افتح أي صف لعرض تفاصيله.',
  },
  newInvoice: { en: 'New invoice', ar: 'فاتورة جديدة' },
  listActions: { en: 'List actions', ar: 'إجراءات القائمة' },
  restoreSample: { en: 'Restore sample data', ar: 'استعادة البيانات التجريبية' },
  sampleRestored: { en: 'Sample data restored', ar: 'تمت استعادة البيانات التجريبية' },
  invoiceNo: { en: 'Invoice no.', ar: 'رقم الفاتورة' },
  route: { en: 'Route', ar: 'المسار' },
  issued: { en: 'Issued', ar: 'تاريخ الإصدار' },
  searchInvoices: { en: 'Search by number, customer or city', ar: 'ابحث برقم الفاتورة أو العميل أو المدينة' },
  statusFilter: { en: 'Filter by status', ar: 'تصفية حسب الحالة' },
  open: { en: 'Open', ar: 'المفتوحة' },
  statusDraft: { en: 'Draft', ar: 'مسودة' },
  statusUnpaid: { en: 'Unpaid', ar: 'غير مدفوعة' },
  statusPartial: { en: 'Partially paid', ar: 'مدفوعة جزئياً' },
  statusOverdue: { en: 'Overdue', ar: 'متأخرة' },
  statusPaid: { en: 'Paid', ar: 'مدفوعة' },
  statusVoid: { en: 'Void', ar: 'ملغاة' },
  rowActions: { en: 'Actions for invoice {number}', ar: 'إجراءات الفاتورة {number}' },
  viewDetails: { en: 'View details', ar: 'عرض التفاصيل' },
  markPaid: { en: 'Mark as paid', ar: 'تسجيل كمدفوعة' },
  copyNumber: { en: 'Copy invoice number', ar: 'نسخ رقم الفاتورة' },
  voidInvoice: { en: 'Void invoice', ar: 'إلغاء الفاتورة' },
  numberCopied: { en: 'Invoice number copied', ar: 'تم نسخ رقم الفاتورة' },
  copyFailed: { en: 'Could not copy the number', ar: 'تعذّر نسخ الرقم' },
  copyFailedHint: { en: 'Select it in the table and copy it manually.', ar: 'حدّده في الجدول وانسخه يدوياً.' },
  markPaidTitle: { en: 'Mark {number} as paid?', ar: 'تسجيل الفاتورة {number} كمدفوعة؟' },
  markPaidMessage: {
    en: 'The full amount of {amount} will be recorded as received today.',
    ar: 'سيُسجَّل كامل المبلغ {amount} كمبلغ مستلم اليوم.',
  },
  markedPaid: { en: 'Invoice marked as paid', ar: 'تم تسجيل الفاتورة كمدفوعة' },
  voidTitle: { en: 'Void {number}?', ar: 'إلغاء الفاتورة {number}؟' },
  voidMessage: {
    en: 'The invoice stays in the register as void and can no longer be collected. This cannot be undone.',
    ar: 'تبقى الفاتورة في السجل بحالة «ملغاة» ولا يمكن تحصيلها بعد ذلك. لا يمكن التراجع عن هذا الإجراء.',
  },
  voided: { en: 'Invoice voided', ar: 'تم إلغاء الفاتورة' },
  noInvoices: { en: 'No invoices in this view', ar: 'لا توجد فواتير في هذا العرض' },

  // invoice drawer
  invoiceSections: { en: 'Invoice sections', ar: 'أقسام الفاتورة' },
  history: { en: 'Status history', ar: 'سجل الحالة' },
  waybill: { en: 'Waybill', ar: 'بوليصة الشحن' },
  stepCreated: { en: 'Draft created', ar: 'إنشاء المسودة' },
  stepIssued: { en: 'Invoice issued', ar: 'إصدار الفاتورة' },
  stepSent: { en: 'Sent to customer', ar: 'الإرسال إلى العميل' },
  stepPaid: { en: 'Payment received', ar: 'استلام الدفعة' },
  invoiceProgress: { en: 'Invoice progress', ar: 'مراحل الفاتورة' },
  voidNote: { en: 'This invoice was voided and is no longer collectable.', ar: 'أُلغيت هذه الفاتورة ولم تعد قابلة للتحصيل.' },

  // new invoice form
  formTitle: { en: 'New freight invoice', ar: 'فاتورة شحن جديدة' },
  formHint: { en: 'The invoice is added to the list as unpaid.', ar: 'تُضاف الفاتورة إلى القائمة بحالة «غير مدفوعة».' },
  chooseCustomer: { en: 'Choose a customer', ar: 'اختر عميلاً' },
  waybillNumber: { en: 'Waybill number', ar: 'رقم بوليصة الشحن' },
  waybillHint: { en: 'As printed on the waybill, for example {example}.', ar: 'كما هو مطبوع على البوليصة، مثل {example}.' },
  amountBeforeVat: { en: 'Amount before VAT', ar: 'المبلغ قبل الضريبة' },
  createInvoice: { en: 'Create invoice', ar: 'إنشاء الفاتورة' },
  invoiceCreated: { en: 'Invoice created', ar: 'تم إنشاء الفاتورة' },
  errCustomer: { en: 'Choose the customer to invoice.', ar: 'اختر العميل المراد إصدار الفاتورة له.' },
  errWaybill: { en: 'Enter the waybill number.', ar: 'أدخل رقم بوليصة الشحن.' },
  errAmount: { en: 'Enter an amount greater than zero.', ar: 'أدخل مبلغاً أكبر من صفر.' },

  // dialogs
  dialogs: { en: 'Dialogs and drawers', ar: 'النوافذ الحوارية واللوحات الجانبية' },
  dialogsHint: {
    en: 'Focus moves into the dialog and stays there; Escape closes it and focus returns to the button.',
    ar: 'ينتقل التركيز إلى النافذة ويبقى داخلها، ويغلقها مفتاح Esc ليعود التركيز إلى الزر.',
  },
  inspection: { en: 'Pre-trip inspection', ar: 'فحص ما قبل الرحلة' },
  inspectionHint: { en: 'Truck {plate}. Tick every item before the trip is dispatched.', ar: 'الشاحنة {plate}. أشّر على كل بند قبل إرسال الرحلة.' },
  inspectionProgress: { en: '{n} of {total} checked', ar: 'تم فحص {n} من {total}' },
  confirmInspection: { en: 'Confirm inspection', ar: 'تأكيد الفحص' },
  inspectionSaved: { en: 'Inspection confirmed', ar: 'تم تأكيد الفحص' },
  modalSize: { en: 'Size of the inspection dialog', ar: 'حجم نافذة الفحص' },
  sizeSm: { en: 'Small', ar: 'صغير' },
  sizeMd: { en: 'Medium', ar: 'متوسط' },
  sizeLg: { en: 'Large', ar: 'كبير' },
  sizeXl: { en: 'Extra large', ar: 'كبير جداً' },
  sizeFull: { en: 'Full screen', ar: 'ملء الشاشة' },
  customers: { en: 'Customer directory', ar: 'دليل العملاء' },
  customersHint: { en: 'Opens from the start edge of the screen.', ar: 'يُفتح من حافة بداية الشاشة.' },
  dispatchTrip: { en: 'Dispatch trip', ar: 'إرسال الرحلة' },
  dispatchTitle: { en: 'Dispatch trip {number}?', ar: 'إرسال الرحلة {number}؟' },
  dispatchMessage: {
    en: 'The driver is notified and the trip moves to "In transit".',
    ar: 'يُبلَّغ السائق وتنتقل الرحلة إلى حالة «في الطريق».',
  },
  dispatched: { en: 'Trip dispatched', ar: 'تم إرسال الرحلة' },
  deleteDraft: { en: 'Delete draft', ar: 'حذف المسودة' },
  deleteDraftTitle: { en: 'Delete this draft quotation?', ar: 'حذف مسودة عرض السعر هذه؟' },
  deleteDraftMessage: {
    en: 'Its 6 lines will be removed. This cannot be undone.',
    ar: 'ستُحذف بنودها الستة. لا يمكن التراجع عن هذا الإجراء.',
  },
  draftDeleted: { en: 'Draft deleted', ar: 'تم حذف المسودة' },

  // toasts
  toasts: { en: 'Toasts', ar: 'الإشعارات السريعة' },
  toastsHint: {
    en: 'Shown at the bottom corner and dismissed automatically. Hover to keep one open.',
    ar: 'تظهر في الزاوية السفلية وتختفي تلقائياً. مرّر المؤشر فوق الإشعار لإبقائه ظاهراً.',
  },
  toastSuccess: { en: 'Success', ar: 'نجاح' },
  toastError: { en: 'Error', ar: 'خطأ' },
  toastInfo: { en: 'Information', ar: 'معلومة' },
  toastWarn: { en: 'Warning', ar: 'تنبيه' },
  dismissAll: { en: 'Dismiss all', ar: 'إغلاق الكل' },
  waybillCreated: { en: 'Waybill created', ar: 'تم إنشاء بوليصة الشحن' },
  lowStock: { en: 'Not enough stock', ar: 'الكمية المتوفرة غير كافية' },
  lowStockDetail: { en: 'Only 12 bags of Portland cement are left in the Sur warehouse.', ar: 'لم يتبقَّ في مستودع صور سوى 12 كيساً من الإسمنت البورتلاندي.' },
  reportPreparing: { en: 'The shift report is being prepared', ar: 'جارٍ إعداد تقرير الوردية' },
  mulkiyaExpiring: { en: 'Mulkiya expires in 5 days', ar: 'تنتهي الملكية بعد 5 أيام' },
  truckPlate: { en: 'Truck {plate}', ar: 'الشاحنة {plate}' },

  // tabs
  tabs: { en: 'Tabs', ar: 'علامات التبويب' },
  tabsHint: { en: 'Arrow keys move between tabs; Home and End jump to the ends.', ar: 'تنقّل بين التبويبات بمفاتيح الأسهم، وانتقل إلى أولها أو آخرها بمفتاحي Home و End.' },
  tripViews: { en: 'Trip views', ar: 'عروض الرحلات' },
  tripsActive: { en: 'Active', ar: 'النشطة' },
  tripsScheduled: { en: 'Scheduled', ar: 'المجدولة' },
  tripsCompleted: { en: 'Completed', ar: 'المكتملة' },
  tripsCancelled: { en: 'Cancelled', ar: 'الملغاة' },
  tripsActiveText: { en: '12 trips are on the road right now.', ar: '12 رحلة على الطريق الآن.' },
  tripsScheduledText: { en: '5 trips are booked for the next seven days.', ar: '5 رحلات محجوزة خلال الأيام السبعة القادمة.' },
  tripsCompletedText: { en: '148 trips were delivered this month.', ar: '148 رحلة سُلّمت هذا الشهر.' },
  orderType: { en: 'Order type', ar: 'نوع الطلب' },
  dineIn: { en: 'Dine-in', ar: 'محلي' },
  takeaway: { en: 'Takeaway', ar: 'سفري' },
  delivery: { en: 'Delivery', ar: 'توصيل' },
  dineInText: { en: 'The order is sent to the kitchen with a table number.', ar: 'يُرسل الطلب إلى المطبخ مع رقم الطاولة.' },
  takeawayText: { en: 'The order is packed and called by ticket number.', ar: 'يُجهَّز الطلب للسفري ويُنادى برقم التذكرة.' },
  deliveryText: { en: 'The order needs a phone number and an address.', ar: 'يتطلب الطلب رقم هاتف وعنواناً.' },

  // combobox
  combobox: { en: 'Combobox', ar: 'قائمة الاختيار مع البحث' },
  comboboxHint: { en: '{n} building-material items. Type part of a name or an SKU.', ar: '{n} صنفاً من مواد البناء. اكتب جزءاً من الاسم أو رمز الصنف.' },
  item: { en: 'Item', ar: 'الصنف' },
  searchItems: { en: 'Search items', ar: 'ابحث عن صنف' },
  selectedSku: { en: 'Selected SKU', ar: 'رمز الصنف المختار' },
  noItem: { en: 'No item selected yet', ar: 'لم يُختر صنف بعد' },
  vehicle: { en: 'Vehicle', ar: 'المركبة' },
  chooseVehicle: { en: 'Choose a vehicle', ar: 'اختر مركبة' },
  errVehicle: { en: 'Choose a vehicle for this trip.', ar: 'اختر مركبة لهذه الرحلة.' },
  inWorkshop: { en: 'in workshop', ar: 'في الورشة' },

  // pipeline
  pipeline: { en: 'Status pipeline', ar: 'مسار الحالة' },
  pipelineHint: { en: 'Completed, current and upcoming steps of a document.', ar: 'الخطوات المكتملة والحالية والقادمة للمستند.' },
  tripStatus: { en: 'Trip status', ar: 'حالة الرحلة' },
  booked: { en: 'Booked', ar: 'محجوزة' },
  dispatchedStep: { en: 'Dispatched', ar: 'أُرسلت' },
  inTransit: { en: 'In transit', ar: 'في الطريق' },
  atCheckpoint: { en: 'At checkpoint', ar: 'عند نقطة التفتيش' },
  delivered: { en: 'Delivered', ar: 'سُلّمت' },
  previousStep: { en: 'Previous step', ar: 'الخطوة السابقة' },
  nextStep: { en: 'Next step', ar: 'الخطوة التالية' },
  salesFlow: { en: 'Sales flow', ar: 'مسار البيع' },
  quotation: { en: 'Quotation', ar: 'عرض سعر' },
  order: { en: 'Order', ar: 'أمر بيع' },
  challan: { en: 'Delivery challan', ar: 'إذن تسليم' },
  invoice: { en: 'Invoice', ar: 'فاتورة' },
  tripTimeline: { en: 'Trip timeline', ar: 'الخط الزمني للرحلة' },
  expectedAt: { en: 'Expected {time}', ar: 'متوقّع {time}' },

  // pin
  pinPad: { en: 'PIN pad', ar: 'لوحة الرمز السري' },
  pinHint: { en: 'The demo PIN is 1234. Any other PIN is rejected.', ar: 'الرمز التجريبي هو 1234، وأي رمز آخر يُرفض.' },
  pinPrompt: { en: 'Enter your PIN to open the till', ar: 'أدخل رمزك السري لفتح الصندوق' },
  wrongPin: { en: 'Wrong PIN. Try again.', ar: 'الرمز غير صحيح. حاول مرة أخرى.' },
  tillOpened: { en: 'Till opened', ar: 'تم فتح الصندوق' },
  tillOpen: { en: 'Till open', ar: 'الصندوق مفتوح' },
  tillOpenText: { en: 'Cashier Salim Al Harthi is signed in.', ar: 'سُجّل دخول أمين الصندوق سالم الحارثي.' },
  lockTill: { en: 'Lock till', ar: 'قفل الصندوق' },

  // signature
  signaturePad: { en: 'Signature pad', ar: 'لوحة التوقيع' },
  signatureHint: { en: 'Proof of delivery signed on the driver’s phone.', ar: 'إثبات تسليم يُوقَّع على هاتف السائق.' },
  receiverSignature: { en: 'Receiver signature', ar: 'توقيع المستلم' },
  captured: { en: 'Signature captured', ar: 'تم التقاط التوقيع' },
  awaiting: { en: 'Waiting for signature', ar: 'بانتظار التوقيع' },
  savedImage: { en: 'Saved signature image', ar: 'صورة التوقيع المحفوظة' },

  // dense table
  stock: { en: 'Stock on hand', ar: 'المخزون المتوفر' },
  stockHint: { en: 'A dense table with a pinned header, totals and no toolbar.', ar: 'جدول مضغوط بترويسة ثابتة وصف إجمالي ومن دون شريط أدوات.' },
  sku: { en: 'SKU', ar: 'رمز الصنف' },
  onHand: { en: 'On hand', ar: 'المتوفر' },
  valueOmr: { en: 'Value (OMR)', ar: 'القيمة (ر.ع.)' },
});

/* -------------------------------------------------------------------------- */
/* Sample data                                                                 */
/* -------------------------------------------------------------------------- */

interface Customer {
  id: string;
  name_en: string;
  name_ar: string;
  city_en: string;
  city_ar: string;
  phone: string;
}

const CUSTOMERS: readonly Customer[] = [
  { id: 'c01', name_en: 'Sur Trading Est.', name_ar: 'مؤسسة صور للتجارة', city_en: 'Sur', city_ar: 'صور', phone: '+968 2554 0112' },
  { id: 'c02', name_en: 'Al Sharqiyah Fisheries Co.', name_ar: 'شركة الشرقية للأسماك', city_en: 'Sur', city_ar: 'صور', phone: '+968 2554 2290' },
  { id: 'c03', name_en: 'Jaalan Block Factory', name_ar: 'مصنع جعلان للطابوق', city_en: 'Jalan Bani Bu Ali', city_ar: 'جعلان بني بو علي', phone: '+968 2555 3471' },
  { id: 'c04', name_en: 'Muscat Foods Co.', name_ar: 'شركة مسقط للأغذية', city_en: 'Muscat', city_ar: 'مسقط', phone: '+968 2449 8830' },
  { id: 'c05', name_en: 'Ras Al Hadd Contracting Est.', name_ar: 'مؤسسة رأس الحد للمقاولات', city_en: 'Ras Al Hadd', city_ar: 'رأس الحد', phone: '+968 2556 9044' },
  { id: 'c06', name_en: 'Al Batinah Steel Co.', name_ar: 'شركة الباطنة للحديد', city_en: 'Sohar', city_ar: 'صحار', phone: '+968 2684 1507' },
  { id: 'c07', name_en: 'Nizwa Modern Warehouses', name_ar: 'مخازن نزوى الحديثة', city_en: 'Nizwa', city_ar: 'نزوى', phone: '+968 2541 6628' },
  { id: 'c08', name_en: 'Salalah Green Farms', name_ar: 'مزارع صلالة الخضراء', city_en: 'Salalah', city_ar: 'صلالة', phone: '+968 2329 7715' },
  { id: 'c09', name_en: 'Ibra Sanitaryware Est.', name_ar: 'مؤسسة إبراء للأدوات الصحية', city_en: 'Ibra', city_ar: 'إبراء', phone: '+968 2557 0346' },
  { id: 'c10', name_en: 'Duqm Marine Services Co.', name_ar: 'شركة الدقم للخدمات البحرية', city_en: 'Duqm', city_ar: 'الدقم', phone: '+968 2542 7193' },
  { id: 'c11', name_en: 'Bidiyah Markets', name_ar: 'أسواق بدية', city_en: 'Bidiyah', city_ar: 'بدية', phone: '+968 2558 3260' },
  { id: 'c12', name_en: 'Barka Poultry Co.', name_ar: 'شركة بركاء للدواجن', city_en: 'Barka', city_ar: 'بركاء', phone: '+968 2688 4051' },
];

const DEPOTS = [
  { city_en: 'Sur', city_ar: 'صور' },
  { city_en: 'Muscat', city_ar: 'مسقط' },
  { city_en: 'Sohar', city_ar: 'صحار' },
] as const;

type InvoiceStatus = 'draft' | 'unpaid' | 'partial' | 'overdue' | 'paid' | 'void';

interface Invoice {
  id: string;
  number: string;
  waybill: string;
  customer: Customer;
  from: { city_en: string; city_ar: string };
  issued: ISODate;
  due: ISODate;
  status: InvoiceStatus;
  amount: Baisa;
}

const STATUS_META: Record<InvoiceStatus, { label: Msg; tone: Tone }> = {
  draft: { label: m.statusDraft, tone: 'neutral' },
  unpaid: { label: m.statusUnpaid, tone: 'info' },
  partial: { label: m.statusPartial, tone: 'warn' },
  overdue: { label: m.statusOverdue, tone: 'bad' },
  paid: { label: m.statusPaid, tone: 'good' },
  void: { label: m.statusVoid, tone: 'neutral' },
};

const docNumber = (prefix: string, sequence: number) => `${prefix}-${currentFiscalYear()}-${String(sequence).padStart(5, '0')}`;

/** Forty invoices issued over the last eleven weeks; identical on every machine, dated relative to today. */
function buildInvoices(): Invoice[] {
  const random = seededTools(1248706);
  return Array.from({ length: 40 }, (_, index) => {
    const customer = CUSTOMERS[(index * 5 + random.int(0, 2)) % CUSTOMERS.length]!;
    const depot = DEPOTS.find((d) => d.city_en !== customer.city_en && random.chance(0.6)) ?? DEPOTS.find((d) => d.city_en !== customer.city_en)!;
    const age = index * 2 + random.int(0, 1);
    const issued = daysFromToday(-age);
    const roll = random.rnd();
    const status: InvoiceStatus =
      age > 30
        ? roll < 0.66 ? 'paid' : roll < 0.9 ? 'overdue' : 'partial'
        : roll < 0.5 ? 'unpaid' : roll < 0.76 ? 'paid' : roll < 0.9 ? 'partial' : 'draft';
    return {
      id: `inv-${index}`,
      number: docNumber('FI', 412 - index),
      waybill: docNumber('WB', 1290 - index * 3),
      customer,
      from: depot,
      issued,
      due: addDays(issued, 30),
      status,
      // 45.000 – 1,850.000 OMR in quarter-rial steps.
      amount: random.int(180, 7400) * 250,
    };
  });
}

type Pair = readonly [en: string, ar: string];
const pair = (en: string, ar: string): Pair => [en, ar];
const sized = (values: readonly string[], unitEn: string, unitAr: string): Pair[] =>
  values.map((value) => pair(`${value} ${unitEn}`, `${value} ${unitAr}`));

const PIPE_SIZES = sized(['20', '25', '32', '40', '50', '63', '75', '90', '110', '160'], 'mm', 'مم');
const CEMENT_PACKS = [pair('50 kg bag', 'كيس 50 كجم'), pair('1.5 t jumbo bag', 'كيس جامبو 1.5 طن'), pair('bulk, per tonne', 'سائب بالطن')];
const PAINT_PACKS = sized(['4', '10', '18'], 'L', 'لتر');
const PAINT_COLOURS = [pair('white', 'أبيض'), pair('ivory', 'عاجي'), pair('sand', 'رملي')];

/** A product family and its attribute lists; every combination is one SKU. */
const SKU_FAMILIES: readonly { code: string; name: Pair; attributes: readonly (readonly Pair[])[] }[] = [
  { code: 'CEM', name: pair('Portland cement', 'إسمنت بورتلاندي'), attributes: [CEMENT_PACKS] },
  { code: 'SRC', name: pair('Sulphate-resistant cement', 'إسمنت مقاوم للكبريتات'), attributes: [CEMENT_PACKS] },
  { code: 'WCM', name: pair('White cement', 'إسمنت أبيض'), attributes: [[pair('25 kg bag', 'كيس 25 كجم'), pair('50 kg bag', 'كيس 50 كجم')]] },
  {
    code: 'RBR',
    name: pair('Steel rebar', 'حديد تسليح'),
    attributes: [sized(['8', '10', '12', '14', '16', '18', '20', '25', '32'], 'mm', 'مم'), sized(['6', '12'], 'm', 'م')],
  },
  { code: 'MSH', name: pair('Welded mesh', 'شبك حديد ملحوم'), attributes: [['A142', 'A193', 'A252', 'A393'].map((g) => pair(g, g))] },
  {
    code: 'BLK',
    name: pair('Concrete block', 'طابوق خرساني'),
    attributes: [sized(['10', '15', '20', '25'], 'cm', 'سم'), [pair('hollow', 'مفرّغ'), pair('solid', 'مصمت'), pair('insulated', 'معزول')]],
  },
  { code: 'PVC', name: pair('PVC pipe', 'أنبوب PVC'), attributes: [PIPE_SIZES, [pair('PN10', 'PN10'), pair('PN16', 'PN16')]] },
  { code: 'ELB', name: pair('PVC elbow', 'كوع PVC'), attributes: [PIPE_SIZES, [pair('90°', '90°'), pair('45°', '45°')]] },
  { code: 'TEE', name: pair('PVC tee', 'مشترك PVC'), attributes: [PIPE_SIZES] },
  { code: 'PPR', name: pair('PPR hot-water pipe', 'أنبوب PPR للماء الساخن'), attributes: [PIPE_SIZES.slice(0, 6)] },
  {
    code: 'TIL',
    name: pair('Ceramic tile', 'بلاط سيراميك'),
    attributes: [
      sized(['30×30', '40×40', '60×60', '60×120'], 'cm', 'سم'),
      [pair('matt', 'مطفي'), pair('glossy', 'لامع'), pair('anti-slip', 'مانع للانزلاق')],
      [pair('white', 'أبيض'), pair('beige', 'بيج'), pair('grey', 'رمادي')],
    ],
  },
  {
    code: 'PLY',
    name: pair('Plywood sheet', 'لوح خشب معاكس'),
    attributes: [sized(['6', '9', '12', '15', '18'], 'mm', 'مم'), [pair('commercial', 'تجاري'), pair('marine', 'بحري')]],
  },
  { code: 'PNT', name: pair('Emulsion paint', 'دهان مستحلب'), attributes: [PAINT_PACKS, PAINT_COLOURS] },
  { code: 'EXT', name: pair('Exterior paint', 'دهان خارجي'), attributes: [PAINT_PACKS, PAINT_COLOURS] },
  { code: 'PRM', name: pair('Wall primer', 'أساس جدران'), attributes: [sized(['4', '18'], 'L', 'لتر')] },
  {
    code: 'CBL',
    name: pair('Copper cable', 'كابل نحاسي'),
    attributes: [sized(['1.5', '2.5', '4', '6', '10', '16'], 'mm²', 'مم²'), [pair('single core', 'مفرد'), pair('3-core', 'ثلاثي')]],
  },
  {
    code: 'AGG',
    name: pair('', ''),
    attributes: [
      [
        pair('Washed sand', 'رمل مغسول'),
        pair('Crusher sand', 'رمل كسارة'),
        pair('Aggregate 10 mm', 'ركام 10 مم'),
        pair('Aggregate 20 mm', 'ركام 20 مم'),
        pair('Sub-base', 'طبقة أساس'),
      ],
      [pair('per tonne', 'بالطن'), pair('20 m³ load', 'حمولة 20 م³')],
    ],
  },
  {
    code: 'GYP',
    name: pair('Gypsum board', 'لوح جبس'),
    attributes: [sized(['9.5', '12.5', '15'], 'mm', 'مم'), [pair('regular', 'عادي'), pair('moisture-resistant', 'مقاوم للرطوبة')]],
  },
  {
    code: 'DOR',
    name: pair('Flush door', 'باب مسطّح'),
    attributes: [sized(['80', '90', '100'], 'cm', 'سم'), [pair('teak veneer', 'قشرة تيك'), pair('primed white', 'مؤسَّس أبيض')]],
  },
  {
    code: 'WPM',
    name: pair('Waterproofing membrane', 'غشاء عازل للماء'),
    attributes: [[pair('3 mm', '3 مم'), pair('4 mm', '4 مم'), pair('4 mm, mineral finish', '4 مم بسطح معدني')]],
  },
];

interface Sku {
  code: string;
  name_en: string;
  name_ar: string;
}

function buildSkus(): Sku[] {
  const skus: Sku[] = [];
  for (const family of SKU_FAMILIES) {
    let combinations: Pair[] = [family.name];
    for (const attribute of family.attributes) {
      combinations = combinations.flatMap(([en, ar]) => attribute.map(([attrEn, attrAr]) => pair(`${en} ${attrEn}`.trim(), `${ar} ${attrAr}`.trim())));
    }
    combinations.forEach(([name_en, name_ar], index) => {
      skus.push({ code: `${family.code}-${String(index + 1).padStart(3, '0')}`, name_en, name_ar });
    });
  }
  return skus;
}

const SKUS = buildSkus();

const VEHICLES = [
  { plate: '4521 AB', name_en: 'Hino 700 tipper', name_ar: 'هينو 700 قلاب', available: true },
  { plate: '7718 RS', name_en: 'Mercedes Actros tractor', name_ar: 'مرسيدس أكتروس رأس قاطرة', available: true },
  { plate: '3306 YK', name_en: 'Isuzu NPR box truck', name_ar: 'إيسوزو NPR صندوق مغلق', available: true },
  { plate: '9140 BD', name_en: 'MAN TGS flatbed', name_ar: 'مان TGS سطحة', available: false },
  { plate: '2857 HW', name_en: 'Mitsubishi Fuso reefer', name_ar: 'ميتسوبيشي فوسو مبرّدة', available: true },
  { plate: '6093 MA', name_en: 'Volvo FH tanker', name_ar: 'فولفو FH صهريج', available: true },
] as const;

const INSPECTION_ITEMS: readonly Msg[] = [
  { en: 'Tyres and wheel nuts', ar: 'الإطارات وصواميل العجلات' },
  { en: 'Brakes and air pressure', ar: 'المكابح وضغط الهواء' },
  { en: 'Head, tail and indicator lights', ar: 'المصابيح الأمامية والخلفية والإشارات' },
  { en: 'Engine oil and coolant', ar: 'زيت المحرك وسائل التبريد' },
  { en: 'Fuel level above half', ar: 'مستوى الوقود فوق النصف' },
  { en: 'Mirrors and windscreen', ar: 'المرايا والزجاج الأمامي' },
  { en: 'Load secured with straps', ar: 'تثبيت الحمولة بالأحزمة' },
  { en: 'Tarpaulin in place', ar: 'غطاء الحمولة في مكانه' },
  { en: 'Fire extinguisher charged', ar: 'طفاية الحريق مشحونة' },
  { en: 'First-aid kit on board', ar: 'حقيبة الإسعافات الأولية موجودة' },
  { en: 'Mulkiya and insurance on board', ar: 'الملكية ووثيقة التأمين في المركبة' },
  { en: 'Driver licence and waybill', ar: 'رخصة السائق وبوليصة الشحن' },
];

/* -------------------------------------------------------------------------- */
/* Freight invoices: DataTable + DropdownMenu + Drawer + Modal + ConfirmDialog  */
/* -------------------------------------------------------------------------- */

type InvoiceFilter = 'all' | 'open' | 'overdue' | 'paid';
const OPEN_STATUSES: readonly InvoiceStatus[] = ['unpaid', 'partial', 'overdue'];

function StatusBadge({ status, size }: { status: InvoiceStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const meta = STATUS_META[status];
  return (
    <Badge tone={meta.tone} size={size} icon={status === 'void' ? Ban : undefined}>
      {tr(meta.label)}
    </Badge>
  );
}

interface NewInvoiceInput {
  customerId: string;
  waybill: string;
  amount: Baisa;
  due: ISODate;
}

function NewInvoiceForm({ formId, onSubmit }: { formId: string; onSubmit: (input: NewInvoiceInput) => void }) {
  const { tr, L } = useI18n();
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [waybill, setWaybill] = useState('');
  const [amount, setAmount] = useState<Baisa | null>(null);
  const [due, setDue] = useState<ISODate | ''>(() => daysFromToday(30));
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const customerOptions = useMemo<ComboOption[]>(
    () => CUSTOMERS.map((customer) => ({ value: customer.id, label: L(customer), hint: L(customer, 'city') })),
    [L],
  );

  const errors = {
    customer: customerId === null ? tr(m.errCustomer) : undefined,
    waybill: waybill.trim() === '' ? tr(m.errWaybill) : undefined,
    amount: amount === null || amount <= 0 ? tr(m.errAmount) : undefined,
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (errors.customer || errors.waybill || errors.amount || customerId === null || amount === null) return;
    onSubmit({ customerId, waybill: waybill.trim(), amount, due: due || daysFromToday(30) });
  };

  return (
    <form id={formId} noValidate onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
      <Field label={tr(common.customer)} required error={submitted ? errors.customer : undefined} className="sm:col-span-2">
        <Combobox options={customerOptions} value={customerId} onChange={setCustomerId} placeholder={tr(m.chooseCustomer)} clearable />
      </Field>
      <Field
        label={tr(m.waybillNumber)}
        required
        hint={tr(m.waybillHint, { example: docNumber('WB', 418) })}
        error={submitted ? errors.waybill : undefined}
        className="sm:col-span-2"
      >
        <Input value={waybill} onChange={(event) => setWaybill(event.target.value)} dir="ltr" autoComplete="off" />
      </Field>
      <Field label={tr(m.amountBeforeVat)} required error={submitted ? errors.amount : undefined}>
        <MoneyInput value={amount} onChange={setAmount} />
      </Field>
      <Field label={tr(common.dueDate)}>
        <DateInput value={due} onChange={setDue} min={todayISO()} />
      </Field>
      <Field label={tr(common.notes)} className="sm:col-span-2">
        <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} />
      </Field>
    </form>
  );
}

function InvoiceDrawerBody({ invoice }: { invoice: Invoice }) {
  const { tr, L, date } = useI18n();
  const [tab, setTab] = useState<'details' | 'history'>('details');
  const panelId = useId();

  const tabs: TabItem<'details' | 'history'>[] = [
    { id: 'details', label: tr(common.details) },
    { id: 'history', label: tr(m.history) },
  ];

  const facts: { label: string; value: ReactNode }[] = [
    { label: tr(common.customer), value: L(invoice.customer) },
    { label: tr(m.route), value: <RouteText invoice={invoice} /> },
    { label: tr(m.waybill), value: <span className="num">{invoice.waybill}</span> },
    { label: tr(m.issued), value: date(invoice.issued, 'long') },
    { label: tr(common.dueDate), value: date(invoice.due, 'long') },
    { label: tr(common.status), value: <StatusBadge status={invoice.status} /> },
    { label: tr(common.amount), value: <Money value={invoice.amount} strong /> },
  ];

  const steps: PipelineStep[] = [
    { id: 'created', label: tr(m.stepCreated), caption: date(invoice.issued) },
    { id: 'issued', label: tr(m.stepIssued), caption: invoice.status === 'draft' ? undefined : date(invoice.issued) },
    { id: 'sent', label: tr(m.stepSent), caption: invoice.status === 'draft' || invoice.status === 'void' ? undefined : date(addDays(invoice.issued, 1)) },
    { id: 'paid', label: tr(m.stepPaid), caption: invoice.status === 'paid' ? date(addDays(invoice.issued, 9)) : undefined },
  ];
  const current = invoice.status === 'draft' ? 'created' : invoice.status === 'void' ? 'issued' : invoice.status === 'paid' ? 'paid' : 'sent';
  const tone: Tone = invoice.status === 'paid' ? 'good' : invoice.status === 'overdue' ? 'bad' : invoice.status === 'void' ? 'neutral' : 'accent';

  return (
    <div className="flex flex-col gap-4">
      <Tabs label={tr(m.invoiceSections)} tabs={tabs} value={tab} onChange={setTab} panelId={panelId} />
      <div id={panelId} role="tabpanel" aria-label={tabs.find((item) => item.id === tab)?.label}>
        {tab === 'details' ? (
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-6 gap-y-3 text-sm">
            {facts.map((fact) => (
              <div key={fact.label} className="contents">
                <dt className="text-ink-2">{fact.label}</dt>
                <dd className="min-w-0 text-ink">{fact.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <div className="flex flex-col gap-4">
            <StatusPipeline label={tr(m.invoiceProgress)} steps={steps} current={current} tone={tone} orientation="vertical" />
            {invoice.status === 'void' ? <p className="text-sm text-ink-2">{tr(m.voidNote)}</p> : null}
          </div>
        )}
      </div>
    </div>
  );
}

function RouteText({ invoice }: { invoice: Invoice }) {
  const { L } = useI18n();
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {L(invoice.from, 'city')}
      <ArrowRight className="rtl-flip size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      {L(invoice.customer, 'city')}
    </span>
  );
}

function InvoicesSection() {
  const { tr, L, lang, date, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const [invoices, setInvoices] = useState(buildInvoices);
  const [filter, setFilter] = useState<InvoiceFilter>('all');
  // The drawer and the confirmation keep their subject while they animate out.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'paid' | 'void'; id: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const selected = invoices.find((invoice) => invoice.id === selectedId) ?? null;
  const confirming = confirm ? (invoices.find((invoice) => invoice.id === confirm.id) ?? null) : null;

  const counts = useMemo(
    () => ({
      all: invoices.length,
      open: invoices.filter((invoice) => OPEN_STATUSES.includes(invoice.status)).length,
      overdue: invoices.filter((invoice) => invoice.status === 'overdue').length,
      paid: invoices.filter((invoice) => invoice.status === 'paid').length,
    }),
    [invoices],
  );

  const rows = useMemo(() => {
    if (filter === 'all') return invoices;
    if (filter === 'open') return invoices.filter((invoice) => OPEN_STATUSES.includes(invoice.status));
    return invoices.filter((invoice) => invoice.status === filter);
  }, [invoices, filter]);

  const openInvoice = (id: string) => {
    setSelectedId(id);
    setDrawerOpen(true);
  };
  const askConfirm = (kind: 'paid' | 'void', id: string) => {
    setConfirm({ kind, id });
    setConfirmOpen(true);
  };

  const setStatus = (id: string, status: InvoiceStatus) =>
    setInvoices((current) => current.map((invoice) => (invoice.id === id ? { ...invoice, status } : invoice)));

  const copyNumber = (invoice: Invoice) => {
    const failed = () => toast.error(tr(m.copyFailed), { description: tr(m.copyFailedHint) });
    if (!navigator.clipboard) {
      failed();
      return;
    }
    navigator.clipboard.writeText(invoice.number).then(() => toast.info(tr(m.numberCopied), { description: invoice.number }), failed);
  };

  const runConfirmed = () => {
    if (!confirm) return;
    const { kind, id } = confirm;
    setBusy(true);
    // Stands in for the store action; long enough to show the busy state.
    timer.current = window.setTimeout(() => {
      setStatus(id, kind === 'paid' ? 'paid' : 'void');
      setBusy(false);
      setConfirmOpen(false);
      toast.success(tr(kind === 'paid' ? m.markedPaid : m.voided));
    }, 600);
  };

  const createInvoice = (input: NewInvoiceInput) => {
    const customer = CUSTOMERS.find((item) => item.id === input.customerId)!;
    const sequence = 413 + invoices.filter((invoice) => invoice.id.startsWith('new-')).length;
    const invoice: Invoice = {
      id: `new-${sequence}`,
      number: docNumber('FI', sequence),
      waybill: input.waybill,
      customer,
      from: DEPOTS.find((depot) => depot.city_en !== customer.city_en) ?? DEPOTS[0],
      issued: todayISO(),
      due: input.due,
      status: 'unpaid',
      amount: input.amount,
    };
    setInvoices((current) => [invoice, ...current]);
    setFilter('all');
    setFormOpen(false);
    toast.success(tr(m.invoiceCreated), { description: invoice.number });
  };

  const rowMenu = (invoice: Invoice): MenuItem[] => {
    const collectable = OPEN_STATUSES.includes(invoice.status);
    return [
      { id: 'view', label: tr(m.viewDetails), icon: Eye, onSelect: () => openInvoice(invoice.id) },
      { id: 'paid', label: tr(m.markPaid), icon: Wallet, onSelect: () => askConfirm('paid', invoice.id), disabled: !collectable },
      { id: 'copy', label: tr(m.copyNumber), icon: Copy, onSelect: () => copyNumber(invoice) },
      { separator: true },
      {
        id: 'void',
        label: tr(m.voidInvoice),
        icon: Ban,
        tone: 'danger',
        onSelect: () => askConfirm('void', invoice.id),
        hidden: invoice.status === 'void' || invoice.status === 'paid',
      },
    ];
  };

  const columns: Column<Invoice>[] = [
    {
      key: 'number',
      header: tr(m.invoiceNo),
      cell: (invoice) => <span className="num font-medium">{invoice.number}</span>,
      sortValue: (invoice) => invoice.number,
    },
    {
      key: 'customer',
      header: tr(common.customer),
      cell: (invoice) => (
        <div className="flex min-w-24 flex-col items-start gap-1 sm:min-w-36">
          <span>{L(invoice.customer)}</span>
          <span className="sm:hidden">
            <StatusBadge status={invoice.status} size="sm" />
          </span>
        </div>
      ),
      sortValue: (invoice) => L(invoice.customer),
      footer: tr(common.total),
    },
    { key: 'route', header: tr(m.route), cell: (invoice) => <RouteText invoice={invoice} />, hideBelow: 'lg' },
    {
      key: 'issued',
      header: tr(m.issued),
      cell: (invoice) => <span className="whitespace-nowrap">{date(invoice.issued)}</span>,
      sortValue: (invoice) => invoice.issued,
      hideBelow: 'md',
    },
    {
      key: 'status',
      header: tr(common.status),
      cell: (invoice) => <StatusBadge status={invoice.status} />,
      sortValue: (invoice) => tr(STATUS_META[invoice.status].label),
      hideBelow: 'sm',
    },
    {
      key: 'amount',
      header: tr(common.amountOmr),
      align: 'end',
      cell: (invoice) => <Money value={invoice.amount} plain />,
      sortValue: (invoice) => invoice.amount,
      footer: <Money value={sumBy(rows, (invoice) => invoice.amount)} plain />,
    },
    {
      key: 'actions',
      header: tr(common.actions),
      align: 'center',
      className: 'w-px',
      // On phones the same actions are one tap away in the row's drawer.
      hideBelow: 'sm',
      cell: (invoice) => (
        <DropdownMenu
          label={tr(m.rowActions, { number: invoice.number })}
          trigger={<IconButton icon={Ellipsis} size="sm" label={tr(m.rowActions, { number: invoice.number })} />}
          items={rowMenu(invoice)}
        />
      ),
    },
  ];
  const filterTabs: TabItem<InvoiceFilter>[] = [
    { id: 'all', label: tr(common.all), badge: counts.all },
    { id: 'open', label: tr(m.open), badge: counts.open },
    { id: 'overdue', label: tr(common.overdue), badge: counts.overdue },
    { id: 'paid', label: tr(m.statusPaid), badge: counts.paid },
  ];

  const listMenu: MenuItem[] = [
    { id: 'new', label: tr(m.newInvoice), icon: Plus, onSelect: () => setFormOpen(true) },
    { separator: true },
    {
      id: 'restore',
      label: tr(m.restoreSample),
      icon: RotateCcw,
      onSelect: () => {
        setInvoices(buildInvoices());
        setFilter('all');
        toast.info(tr(m.sampleRestored));
      },
    },
  ];

  return (
    <Panel
      title={tr(m.invoices)}
      subtitle={tr(m.invoicesHint)}
      padding="none"
      actions={
        <Button variant="primary" icon={Plus} onClick={() => setFormOpen(true)}>
          {tr(m.newInvoice)}
        </Button>
      }
    >
      <DataTable
        bare
        caption={tr(m.invoices)}
        columns={columns}
        rows={rows}
        rowKey={(invoice) => invoice.id}
        onRowClick={(invoice) => openInvoice(invoice.id)}
        search={{
          placeholder: tr(m.searchInvoices),
          text: (invoice) =>
            `${invoice.number} ${invoice.waybill} ${invoice.customer.name_ar} ${invoice.customer.name_en} ${invoice.customer.city_ar} ${invoice.customer.city_en}`,
        }}
        toolbar={
          <>
            <Tabs variant="pills" label={tr(m.statusFilter)} tabs={filterTabs} value={filter} onChange={setFilter} />
            <DropdownMenu
              label={tr(m.listActions)}
              align="start"
              trigger={
                <Button size="sm" iconEnd={ChevronDown}>
                  {tr(m.listActions)}
                </Button>
              }
              items={listMenu}
            />
          </>
        }
        pageSize={10}
        initialSort={{ key: 'number', dir: 'desc' }}
        empty={<p className="py-6 text-center text-sm text-ink-2">{tr(m.noInvoices)}</p>}
        rowClassName={(invoice) => (invoice.status === 'void' ? 'text-ink-3 [&>td]:text-ink-3' : undefined)}
        csv={{
          filename: `freight-invoices-${todayISO()}`,
          headers: [tr(m.invoiceNo), tr(m.waybill), tr(common.customer), tr(m.issued), tr(common.dueDate), tr(common.status), tr(common.amountOmr)],
          row: (invoice) => [
            invoice.number,
            invoice.waybill,
            lang === 'ar' ? invoice.customer.name_ar : invoice.customer.name_en,
            invoice.issued,
            invoice.due,
            tr(STATUS_META[invoice.status].label),
            formatAmount(invoice.amount, { grouping: false }),
          ],
        }}
      />

      <Drawer
        open={drawerOpen && selected !== null}
        onClose={() => setDrawerOpen(false)}
        title={selected ? <span className="num">{selected.number}</span> : ''}
        description={selected ? L(selected.customer) : undefined}
        footer={
          selected ? (
            <>
              <Button onClick={() => setDrawerOpen(false)}>{tr(common.close)}</Button>
              <Button
                variant="primary"
                icon={Wallet}
                disabled={!OPEN_STATUSES.includes(selected.status)}
                onClick={() => askConfirm('paid', selected.id)}
              >
                {tr(m.markPaid)}
              </Button>
            </>
          ) : undefined
        }
      >
        {selected ? <InvoiceDrawerBody key={selected.id} invoice={selected} /> : null}
      </Drawer>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={tr(m.formTitle)}
        description={tr(m.formHint)}
        footer={
          <>
            <Button onClick={() => setFormOpen(false)}>{tr(common.cancel)}</Button>
            <Button variant="primary" type="submit" form={formId}>
              {tr(m.createInvoice)}
            </Button>
          </>
        }
      >
        <NewInvoiceForm formId={formId} onSubmit={createInvoice} />
      </Modal>

      <ConfirmDialog
        open={confirmOpen && confirming !== null}
        tone={confirm?.kind === 'void' ? 'danger' : 'default'}
        busy={busy}
        title={confirming ? tr(confirm?.kind === 'void' ? m.voidTitle : m.markPaidTitle, { number: confirming.number }) : ''}
        message={
          confirming ? (confirm?.kind === 'void' ? tr(m.voidMessage) : tr(m.markPaidMessage, { amount: money(confirming.amount) })) : undefined
        }
        confirmLabel={tr(confirm?.kind === 'void' ? m.voidInvoice : m.markPaid)}
        onConfirm={runConfirmed}
        onCancel={() => setConfirmOpen(false)}
      />
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Dialogs and drawers                                                         */
/* -------------------------------------------------------------------------- */

function DialogsSection() {
  const { tr, L } = useI18n();
  const toast = useToast();
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [size, setSize] = useState<ModalSize>('lg');
  const [checked, setChecked] = useState<readonly boolean[]>(() => INSPECTION_ITEMS.map(() => false));
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const done = checked.filter(Boolean).length;
  const tripNumber = docNumber('TR', 87);

  const openInspection = () => {
    setChecked(INSPECTION_ITEMS.map(() => false));
    setInspectionOpen(true);
  };

  return (
    <Panel title={tr(m.dialogs)} subtitle={tr(m.dialogsHint)}>
      <SegmentedControl
        label={tr(m.modalSize)}
        value={size}
        onChange={setSize}
        size="sm"
        className="mb-3"
        options={[
          { value: 'sm', label: tr(m.sizeSm) },
          { value: 'md', label: tr(m.sizeMd) },
          { value: 'lg', label: tr(m.sizeLg) },
          { value: 'xl', label: tr(m.sizeXl) },
          { value: 'full', label: tr(m.sizeFull) },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <Button icon={ListChecks} onClick={openInspection}>
          {tr(m.inspection)}
        </Button>
        <Button icon={Users} onClick={() => setDirectoryOpen(true)}>
          {tr(m.customers)}
        </Button>
        <Button icon={Send} onClick={() => setDispatchOpen(true)}>
          {tr(m.dispatchTrip)}
        </Button>
        <Button icon={Trash2} onClick={() => setDeleteOpen(true)}>
          {tr(m.deleteDraft)}
        </Button>
      </div>

      <Modal
        open={inspectionOpen}
        onClose={() => setInspectionOpen(false)}
        size={size}
        title={tr(m.inspection)}
        description={tr(m.inspectionHint, { plate: '4521 AB' })}
        footer={
          <>
            <span className="me-auto text-sm text-ink-2">{tr(m.inspectionProgress, { n: done, total: INSPECTION_ITEMS.length })}</span>
            <Button onClick={() => setInspectionOpen(false)}>{tr(common.cancel)}</Button>
            <Button
              variant="primary"
              disabled={done < INSPECTION_ITEMS.length}
              onClick={() => {
                setInspectionOpen(false);
                toast.success(tr(m.inspectionSaved), { description: tr(m.truckPlate, { plate: '4521 AB' }) });
              }}
            >
              {tr(m.confirmInspection)}
            </Button>
          </>
        }
      >
        <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {INSPECTION_ITEMS.map((item, index) => (
            <li key={item.en}>
              <Checkbox
                label={tr(item)}
                checked={checked[index] ?? false}
                onChange={(value) => setChecked((current) => current.map((old, i) => (i === index ? value : old)))}
              />
            </li>
          ))}
        </ul>
      </Modal>

      <Drawer open={directoryOpen} onClose={() => setDirectoryOpen(false)} side="start" title={tr(m.customers)} description={tr(m.customersHint)}>
        <ul className="-my-3 divide-y divide-line">
          {CUSTOMERS.map((customer) => (
            <li key={customer.id} className="flex items-start justify-between gap-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="block font-medium text-ink">{L(customer)}</span>
                <span className="block text-ink-2">{L(customer, 'city')}</span>
              </span>
              <a href={`tel:${customer.phone.replace(/\s/g, '')}`} className="num shrink-0 text-accent-ink hover:underline">
                {customer.phone}
              </a>
            </li>
          ))}
        </ul>
      </Drawer>

      <ConfirmDialog
        open={dispatchOpen}
        title={tr(m.dispatchTitle, { number: tripNumber })}
        message={tr(m.dispatchMessage)}
        confirmLabel={tr(m.dispatchTrip)}
        onCancel={() => setDispatchOpen(false)}
        onConfirm={() => {
          setDispatchOpen(false);
          toast.success(tr(m.dispatched), { description: tripNumber });
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        tone="danger"
        busy={deleting}
        title={tr(m.deleteDraftTitle)}
        message={tr(m.deleteDraftMessage)}
        confirmLabel={tr(m.deleteDraft)}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => {
          setDeleting(true);
          timer.current = window.setTimeout(() => {
            setDeleting(false);
            setDeleteOpen(false);
            toast.success(tr(m.draftDeleted));
          }, 700);
        }}
      />
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Toasts                                                                      */
/* -------------------------------------------------------------------------- */

function ToastsSection() {
  const { tr } = useI18n();
  const toast = useToast();
  return (
    <Panel title={tr(m.toasts)} subtitle={tr(m.toastsHint)}>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => toast.success(tr(m.waybillCreated), { description: docNumber('WB', 418) })}>{tr(m.toastSuccess)}</Button>
        <Button onClick={() => toast.error(tr(m.lowStock), { description: tr(m.lowStockDetail) })}>{tr(m.toastError)}</Button>
        <Button onClick={() => toast.info(tr(m.reportPreparing))}>{tr(m.toastInfo)}</Button>
        <Button onClick={() => toast.warn(tr(m.mulkiyaExpiring), { description: tr(m.truckPlate, { plate: '7718 RS' }) })}>
          {tr(m.toastWarn)}
        </Button>
        <Button variant="ghost" onClick={() => toast.dismiss()}>
          {tr(m.dismissAll)}
        </Button>
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Tabs                                                                        */
/* -------------------------------------------------------------------------- */

type TripView = 'active' | 'scheduled' | 'completed' | 'cancelled';
type OrderType = 'dineIn' | 'takeaway' | 'delivery';

function TabsSection() {
  const { tr } = useI18n();
  const [view, setView] = useState<TripView>('active');
  const [orderType, setOrderType] = useState<OrderType>('dineIn');
  const tripPanel = useId();
  const orderPanel = useId();

  const tripTabs: TabItem<TripView>[] = [
    { id: 'active', label: tr(m.tripsActive), icon: Truck, badge: 12 },
    { id: 'scheduled', label: tr(m.tripsScheduled), badge: 5 },
    { id: 'completed', label: tr(m.tripsCompleted) },
    { id: 'cancelled', label: tr(m.tripsCancelled), disabled: true },
  ];
  const tripText: Record<TripView, Msg> = {
    active: m.tripsActiveText,
    scheduled: m.tripsScheduledText,
    completed: m.tripsCompletedText,
    cancelled: m.tripsCompletedText,
  };

  const orderTabs: TabItem<OrderType>[] = [
    { id: 'dineIn', label: tr(m.dineIn), icon: Utensils },
    { id: 'takeaway', label: tr(m.takeaway), icon: ShoppingBag },
    { id: 'delivery', label: tr(m.delivery), icon: Bike },
  ];
  const orderText: Record<OrderType, Msg> = { dineIn: m.dineInText, takeaway: m.takeawayText, delivery: m.deliveryText };

  return (
    <Panel title={tr(m.tabs)} subtitle={tr(m.tabsHint)}>
      <div className="flex flex-col gap-6">
        <div>
          <Tabs label={tr(m.tripViews)} tabs={tripTabs} value={view} onChange={setView} panelId={tripPanel} />
          <p id={tripPanel} role="tabpanel" aria-label={tr(m.tripViews)} className="pt-3 text-sm text-ink-2">
            {tr(tripText[view])}
          </p>
        </div>
        <div>
          <Tabs variant="pills" size="touch" label={tr(m.orderType)} tabs={orderTabs} value={orderType} onChange={setOrderType} panelId={orderPanel} />
          <p id={orderPanel} role="tabpanel" aria-label={tr(m.orderType)} className="pt-3 text-sm text-ink-2">
            {tr(orderText[orderType])}
          </p>
        </div>
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Combobox                                                                    */
/* -------------------------------------------------------------------------- */

function ComboboxSection() {
  const { tr, lang, num } = useI18n();
  const [sku, setSku] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState<string | null>(null);

  const skuOptions = useMemo<ComboOption[]>(
    () => SKUS.map((item) => ({ value: item.code, label: lang === 'ar' ? item.name_ar : item.name_en, hint: item.code })),
    [lang],
  );
  const vehicleOptions = useMemo<ComboOption[]>(
    () =>
      VEHICLES.map((item) => ({
        value: item.plate,
        label: lang === 'ar' ? item.name_ar : item.name_en,
        hint: item.available ? item.plate : `${item.plate}, ${tr(m.inWorkshop)}`,
        disabled: !item.available,
      })),
    [lang, tr],
  );

  return (
    <Panel title={tr(m.combobox)} subtitle={tr(m.comboboxHint, { n: num(SKUS.length) })}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={tr(m.item)}
          hint={
            sku ? (
              <>
                {tr(m.selectedSku)} <span className="num font-medium text-ink">{sku}</span>
              </>
            ) : (
              tr(m.noItem)
            )
          }
        >
          <Combobox options={skuOptions} value={sku} onChange={setSku} placeholder={tr(m.searchItems)} clearable />
        </Field>
        <Field label={tr(m.vehicle)} required error={vehicle === null ? tr(m.errVehicle) : undefined}>
          <Combobox options={vehicleOptions} value={vehicle} onChange={setVehicle} placeholder={tr(m.chooseVehicle)} />
        </Field>
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Status pipeline                                                             */
/* -------------------------------------------------------------------------- */

const TRIP_STEP_IDS = ['booked', 'dispatched', 'transit', 'checkpoint', 'delivered'] as const;

function PipelineSection() {
  const { tr, dateTime, time } = useI18n();
  const [stepIndex, setStepIndex] = useState(2);
  // Fixed for the life of the page so the captions do not drift on every render.
  const [moments] = useState(() => [minutesFromNow(-26 * 60), minutesFromNow(-190), minutesFromNow(-95), minutesFromNow(40), minutesFromNow(150)]);

  const tripLabels = [m.booked, m.dispatchedStep, m.inTransit, m.atCheckpoint, m.delivered];
  const tripIcons = [ClipboardList, Send, Truck, ShieldCheck, PackageCheck];
  const tripSteps: PipelineStep[] = TRIP_STEP_IDS.map((id, index) => ({ id, label: tr(tripLabels[index]!), icon: tripIcons[index] }));
  const timeline: PipelineStep[] = TRIP_STEP_IDS.map((id, index) => ({
    id,
    label: tr(tripLabels[index]!),
    caption: index <= stepIndex ? dateTime(moments[index]) : tr(m.expectedAt, { time: time(moments[index]) }),
  }));
  const salesSteps: PipelineStep[] = [
    { id: 'quotation', label: tr(m.quotation) },
    { id: 'order', label: tr(m.order) },
    { id: 'challan', label: tr(m.challan) },
    { id: 'invoice', label: tr(m.invoice) },
  ];
  const finished = stepIndex === TRIP_STEP_IDS.length - 1;
  const current = TRIP_STEP_IDS[stepIndex]!;

  return (
    <Panel
      title={tr(m.pipeline)}
      subtitle={tr(m.pipelineHint)}
      actions={
        <>
          <IconButton
            variant="secondary"
            size="sm"
            icon={ChevronLeft}
            flipIcon
            label={tr(m.previousStep)}
            disabled={stepIndex === 0}
            onClick={() => setStepIndex(stepIndex - 1)}
          />
          <IconButton
            variant="secondary"
            size="sm"
            icon={ChevronRight}
            flipIcon
            label={tr(m.nextStep)}
            disabled={finished}
            onClick={() => setStepIndex(stepIndex + 1)}
          />
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <StatusPipeline label={tr(m.tripStatus)} steps={tripSteps} current={current} tone={finished ? 'good' : 'accent'} />
        <div className="grid gap-6 border-t border-line pt-5 sm:grid-cols-2">
          <StatusPipeline label={tr(m.tripTimeline)} steps={timeline} current={current} tone={finished ? 'good' : 'accent'} orientation="vertical" />
          <StatusPipeline label={tr(m.salesFlow)} steps={salesSteps} current="challan" size="sm" className="self-start" />
        </div>
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* PIN pad                                                                     */
/* -------------------------------------------------------------------------- */

function PinSection() {
  const { tr } = useI18n();
  const toast = useToast();
  const [wrong, setWrong] = useState(false);
  const [checking, setChecking] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const verify = (pin: string) => {
    setWrong(false);
    setChecking(true);
    // Stands in for the credential check.
    timer.current = window.setTimeout(() => {
      setChecking(false);
      if (pin === '1234') {
        setUnlocked(true);
        toast.success(tr(m.tillOpened));
      } else {
        setWrong(true);
      }
    }, 450);
  };

  return (
    <Panel title={tr(m.pinPad)} subtitle={tr(m.pinHint)}>
      {unlocked ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <Badge tone="good">{tr(m.tillOpen)}</Badge>
          <p className="text-sm text-ink-2">{tr(m.tillOpenText)}</p>
          <Button
            icon={LockKeyhole}
            onClick={() => {
              setUnlocked(false);
              setResetKey((key) => key + 1);
            }}
          >
            {tr(m.lockTill)}
          </Button>
        </div>
      ) : (
        <PinPad
          label={tr(m.pinPrompt)}
          onComplete={verify}
          error={wrong ? tr(m.wrongPin) : null}
          busy={checking}
          resetKey={resetKey}
        />
      )}
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Signature pad                                                               */
/* -------------------------------------------------------------------------- */

function SignatureSection() {
  const { tr } = useI18n();
  const [signature, setSignature] = useState<string | null>(null);
  return (
    <Panel title={tr(m.signaturePad)} subtitle={tr(m.signatureHint)}>
      <div className="flex flex-col gap-4">
        <SignaturePad label={tr(m.receiverSignature)} value={signature} onChange={setSignature} />
        <div className="flex min-h-14 flex-wrap items-center gap-3">
          {signature ? (
            <>
              <Badge tone="good">{tr(m.captured)}</Badge>
              <img src={signature} alt={tr(m.savedImage)} className="h-14 rounded-md border border-line bg-white" />
            </>
          ) : (
            <Badge tone="neutral">{tr(m.awaiting)}</Badge>
          )}
        </div>
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */
/* Dense table with a pinned header                                            */
/* -------------------------------------------------------------------------- */

interface StockLine extends Sku {
  onHand: number;
  value: Baisa;
}

function buildStock(): StockLine[] {
  const random = seededTools(1367238);
  return SKUS.filter((_, index) => index % 14 === 3).map((sku) => {
    const onHand = random.int(4, 480);
    // Unit cost between 0.450 and 18.000 OMR, in 50-baisa steps.
    return { ...sku, onHand, value: onHand * random.int(9, 360) * 50 };
  });
}

function StockSection() {
  const { tr, L, num } = useI18n();
  const [stock] = useState(buildStock);
  const columns: Column<StockLine>[] = [
    { key: 'code', header: tr(m.sku), cell: (line) => <span className="num">{line.code}</span>, sortValue: (line) => line.code, hideBelow: 'sm' },
    {
      key: 'name',
      header: tr(m.item),
      // On phones the SKU moves under the name instead of taking a column.
      cell: (line) => (
        <>
          {L(line)}
          <span className="num block text-xs text-ink-3 sm:hidden">{line.code}</span>
        </>
      ),
      sortValue: (line) => L(line),
      footer: tr(common.total),
    },
    {
      key: 'onHand',
      header: tr(m.onHand),
      align: 'end',
      cell: (line) => <span className="num">{num(line.onHand)}</span>,
      sortValue: (line) => line.onHand,
      footer: <span className="num">{num(sumBy(stock, (line) => line.onHand))}</span>,
    },
    {
      key: 'value',
      header: tr(m.valueOmr),
      align: 'end',
      cell: (line) => <Money value={line.value} plain />,
      sortValue: (line) => line.value,
      footer: <Money value={sumBy(stock, (line) => line.value)} plain />,
    },
  ];
  return (
    <Panel title={tr(m.stock)} subtitle={tr(m.stockHint)} padding="none">
      <DataTable bare dense caption={tr(m.stock)} columns={columns} rows={stock} rowKey={(line) => line.code} pageSize={0} maxHeight="13.5rem" />
    </Panel>
  );
}

/* -------------------------------------------------------------------------- */

export default function GalleryOverlays() {
  const { tr } = useI18n();
  return (
    <ToastProvider>
      <PageHeader title={tr(m.title)} subtitle={tr(m.subtitle)} />
      <div className="flex flex-col gap-5">
        <InvoicesSection />
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <DialogsSection />
          <ToastsSection />
          <TabsSection />
          <ComboboxSection />
        </div>
        <PipelineSection />
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <PinSection />
          <div className="flex min-w-0 flex-col gap-5">
            <SignatureSection />
            <StockSection />
          </div>
        </div>
      </div>
    </ToastProvider>
  );
}
