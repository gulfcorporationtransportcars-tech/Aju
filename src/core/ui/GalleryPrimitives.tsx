/**
 * Live gallery of the primitive UI kit (/__kit/ui). Every component is shown the
 * way a sector screen would use it, in both languages and themes.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  Ban,
  CalendarClock,
  Download,
  FileText,
  Fuel,
  LayoutGrid,
  List,
  Map as MapIcon,
  PackageOpen,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  Route,
  Save,
  Trash2,
  Truck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { daysFromToday, minutesFromNow } from '../date';
import { defineMessages, useI18n, type Msg } from '../i18n';
import { common } from '../i18n/common';
import { useClickOutside, useDebouncedValue, useDisclosure, useDocumentTitle, useEscapeKey, useMediaQuery } from '../lib/hooks';
import { omr, sumBy, vatOnNet } from '../money';
import { useVat } from '../settings';
import type { Baisa, ISODate } from '../types';
import { Badge, ExpiryBadge, type Tone } from './Badge';
import { cn } from './cn';
import { Button, buttonClasses, IconButton, LinkButton } from './Button';
import { Alert, EmptyState, FullPageLoader, Skeleton, Spinner } from './feedback';
import {
  BilingualInput,
  Checkbox,
  DateInput,
  Field,
  Input,
  MoneyInput,
  NumberInput,
  QtyStepper,
  SearchInput,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
} from './form';
import { Avatar, BrandMark, CompanyWordmark, KeyValue, LanguageToggle, LiveClock, ThemeToggle } from './misc';
import { Money } from './Money';
import { PageHeader, Panel } from './Panel';
import { ProgressBar, StatTile } from './StatTile';

const m = defineMessages({
  title: { en: 'UI primitives', ar: 'عناصر الواجهة الأساسية' },
  subtitle: {
    en: 'Buttons, badges, figures, form controls and feedback, shown the way the sector screens use them.',
    ar: 'الأزرار والشارات والمؤشرات وحقول النماذج والتنبيهات كما تستخدمها شاشات القطاعات.',
  },
  back: { en: 'Kit gallery', ar: 'معرض المكوّنات' },
  sampleData: { en: 'Sample data', ar: 'بيانات تجريبية' },

  // figures
  figures: { en: 'Stat tiles', ar: 'بطاقات المؤشرات' },
  figuresHint: {
    en: 'Four across for headline figures, six across for a dense operations strip.',
    ar: 'أربع بطاقات للمؤشرات الرئيسية، وست بطاقات لشريط العمليات المكثّف.',
  },
  revenue: { en: 'Freight revenue this month', ar: 'إيرادات الشحن هذا الشهر' },
  vsLastMonth: { en: 'vs last month', ar: 'عن الشهر الماضي' },
  fuel: { en: 'Fuel cost', ar: 'تكلفة الوقود' },
  tripsOnRoad: { en: 'Trips on the road', ar: 'رحلات على الطريق' },
  arrivingToday: { en: '3 arriving today', ar: '3 رحلات تصل اليوم' },
  overdue: { en: 'Overdue invoices', ar: 'فواتير متأخرة السداد' },
  overdueHint: { en: '5 invoices past 30 days', ar: '5 فواتير تجاوزت 30 يوماً' },
  utilisation: { en: 'Fleet utilisation', ar: 'تشغيل الأسطول' },
  trucksAssigned: { en: '18 of 22 trucks assigned', ar: '18 من 22 شاحنة مكلّفة' },
  docsExpiring: { en: 'Documents expiring', ar: 'وثائق قاربت على الانتهاء' },
  within30: { en: 'within 30 days', ar: 'خلال 30 يوماً' },
  onTime: { en: 'On-time delivery', ar: 'التسليم في الموعد' },
  margin: { en: 'Average trip margin', ar: 'متوسط هامش الرحلة' },
  requisitions: { en: 'Open requisitions', ar: 'طلبات مواد مفتوحة' },
  awaitingApproval: { en: '2 awaiting approval', ar: 'طلبان بانتظار الاعتماد' },
  guests: { en: 'Guests today', ar: 'ضيوف اليوم' },
  vsYesterday: { en: 'vs yesterday', ar: 'عن أمس' },
  progress: { en: 'Progress bars', ar: 'أشرطة التقدّم' },
  billed: { en: 'Sur villa project, billed to date', ar: 'مشروع فيلا صور، المفوتر حتى تاريخه' },
  shiftTarget: { en: 'Evening shift sales target', ar: 'هدف مبيعات الوردية المسائية' },
  cementStock: { en: 'Cement stock above reorder level', ar: 'مخزون الأسمنت فوق حد إعادة الطلب' },
  creditUsed: { en: 'Customer credit limit used', ar: 'المستخدم من الحد الائتماني للعميل' },

  // buttons
  buttons: { en: 'Buttons', ar: 'الأزرار' },
  variants: { en: 'Variants', ar: 'الأنماط' },
  sizes: { en: 'Sizes', ar: 'الأحجام' },
  states: { en: 'States', ar: 'الحالات' },
  iconButtons: { en: 'Icon buttons', ar: 'أزرار الأيقونات' },
  links: { en: 'Links and full width', ar: 'الروابط والعرض الكامل' },
  createWaybill: { en: 'Create waybill', ar: 'إنشاء بوليصة شحن' },
  recordPayment: { en: 'Record payment', ar: 'تسجيل دفعة' },
  viewTrip: { en: 'View trip', ar: 'عرض الرحلة' },
  voidInvoice: { en: 'Void invoice', ar: 'إلغاء الفاتورة' },
  small: { en: 'Small', ar: 'صغير' },
  medium: { en: 'Medium', ar: 'متوسط' },
  large: { en: 'Large', ar: 'كبير' },
  charge: { en: 'Charge {amount}', ar: 'تحصيل {amount}' },
  savePressed: { en: 'Press to see the loading state', ar: 'اضغط لمشاهدة حالة التحميل' },
  unavailable: { en: 'Not available', ar: 'غير متاح' },
  editVehicle: { en: 'Edit vehicle', ar: 'تعديل المركبة' },
  downloadCsv: { en: 'Download CSV', ar: 'تنزيل ملف CSV' },
  deleteLine: { en: 'Delete line', ar: 'حذف البند' },
  nextStep: { en: 'Next step', ar: 'الخطوة التالية' },
  openCharts: { en: 'Open the chart kit', ar: 'فتح معرض الرسوم البيانية' },
  openOverlays: { en: 'Open overlays and tables', ar: 'فتح النوافذ والجداول' },
  attachMulkiya: { en: 'Attach Mulkiya copy', ar: 'إرفاق نسخة الملكية' },
  attached: { en: 'Attached: {file}', ar: 'تم إرفاق: {file}' },

  // badges
  badges: { en: 'Badges', ar: 'الشارات' },
  tripStatus: { en: 'Trip status', ar: 'حالة الرحلة' },
  invoiceStatus: { en: 'Invoice status', ar: 'حالة الفاتورة' },
  tableSize: { en: 'Small, for table rows', ar: 'حجم صغير لصفوف الجداول' },
  scheduled: { en: 'Scheduled', ar: 'مجدولة' },
  loadingCargo: { en: 'Loading', ar: 'قيد التحميل' },
  inTransit: { en: 'In transit', ar: 'في الطريق' },
  delivered: { en: 'Delivered', ar: 'تم التسليم' },
  delayed: { en: 'Delayed', ar: 'متأخرة' },
  cancelled: { en: 'Cancelled', ar: 'ملغاة' },
  draft: { en: 'Draft', ar: 'مسودة' },
  issued: { en: 'Issued', ar: 'صادرة' },
  partiallyPaid: { en: 'Partially paid', ar: 'مدفوعة جزئياً' },
  paid: { en: 'Paid', ar: 'مدفوعة' },
  overdueStatus: { en: 'Overdue', ar: 'متأخرة السداد' },
  voided: { en: 'Void', ar: 'ملغاة' },
  expiry: { en: 'Document expiry', ar: 'انتهاء الوثائق' },
  expiryHint: {
    en: 'Critical inside 7 days, warning inside 30, valid beyond that.',
    ar: 'حرجة خلال 7 أيام، وتنبيه خلال 30 يوماً، وسارية بعد ذلك.',
  },
  mulkiya: { en: 'Mulkiya (vehicle registration)', ar: 'الملكية (رخصة المركبة)' },
  insurance: { en: 'Vehicle insurance', ar: 'تأمين المركبة' },
  licence: { en: 'Driver licence', ar: 'رخصة القيادة' },
  healthCard: { en: 'Food handler health card', ar: 'البطاقة الصحية للعاملين' },
  civilDefence: { en: 'Civil defence certificate', ar: 'شهادة الدفاع المدني' },

  // form
  addVehicle: { en: 'Add vehicle', ar: 'إضافة مركبة' },
  addVehicleHint: {
    en: 'Register a truck so dispatch can assign it to trips.',
    ar: 'سجّل الشاحنة ليتمكّن قسم التوزيع من تكليفها بالرحلات.',
  },
  plate: { en: 'Plate number', ar: 'رقم اللوحة' },
  plateHint: { en: 'As printed on the Mulkiya, for example 4521 AB.', ar: 'كما هو مدوّن في الملكية، مثل \u20664521 AB\u2069.' },
  vehicleName: { en: 'Vehicle name', ar: 'اسم المركبة' },
  vehicleType: { en: 'Vehicle type', ar: 'نوع المركبة' },
  chooseType: { en: 'Choose a type', ar: 'اختر النوع' },
  flatbed: { en: 'Flatbed trailer', ar: 'مقطورة مسطّحة' },
  reefer: { en: 'Refrigerated truck', ar: 'شاحنة مبرّدة' },
  tipper: { en: 'Tipper', ar: 'قلّاب' },
  tanker: { en: 'Water tanker', ar: 'صهريج مياه' },
  pickup: { en: 'Pickup', ar: 'بيك أب' },
  modelYear: { en: 'Model year', ar: 'سنة الصنع' },
  odometer: { en: 'Odometer', ar: 'قراءة العدّاد' },
  km: { en: 'km', ar: 'كم' },
  purchasePrice: { en: 'Purchase price', ar: 'سعر الشراء' },
  mulkiyaExpiry: { en: 'Mulkiya expiry', ar: 'تاريخ انتهاء الملكية' },
  ownership: { en: 'Ownership', ar: 'نوع الحيازة' },
  owned: { en: 'Owned', ar: 'مملوكة' },
  leased: { en: 'Leased', ar: 'مستأجرة' },
  subcontracted: { en: 'Subcontracted', ar: 'من الباطن' },
  notesPlaceholder: {
    en: 'Body condition, tyres, anything dispatch should know',
    ar: 'حالة الهيكل والإطارات وأي ملاحظة تهمّ قسم التوزيع',
  },
  gps: { en: 'GPS tracker installed', ar: 'جهاز التتبّع مركّب' },
  available: { en: 'Available for dispatch', ar: 'متاحة للتوزيع' },
  saveVehicle: { en: 'Save vehicle', ar: 'حفظ المركبة' },
  errPlate: { en: 'Enter the plate number.', ar: 'أدخل رقم اللوحة.' },
  errName: { en: 'Enter the vehicle name in both languages.', ar: 'أدخل اسم المركبة باللغتين.' },
  errType: { en: 'Choose the vehicle type.', ar: 'اختر نوع المركبة.' },
  errYear: { en: 'Enter the model year.', ar: 'أدخل سنة الصنع.' },
  errPrice: { en: 'Enter the purchase price in rials.', ar: 'أدخل سعر الشراء بالريال.' },
  errMulkiya: { en: 'Enter the Mulkiya expiry date.', ar: 'أدخل تاريخ انتهاء الملكية.' },
  notSaved: { en: 'The vehicle was not saved', ar: 'لم تُحفظ المركبة' },
  notSavedBody: { en: 'Complete the highlighted fields, then save again.', ar: 'أكمل الحقول المميّزة ثم احفظ مرة أخرى.' },
  vehicleSaved: { en: 'Vehicle saved', ar: 'تم حفظ المركبة' },
  vehicleSavedBody: { en: '{name} is ready to be assigned to trips.', ar: 'أصبحت «{name}» جاهزة للتكليف بالرحلات.' },

  // controls
  controls: { en: 'Controls', ar: 'عناصر التحكّم' },
  controlsHint: { en: 'Each control also works on its own, outside a field.', ar: 'يعمل كل عنصر بمفرده أيضاً خارج الحقول.' },
  searchTrips: { en: 'Search trips, plates or customers', ar: 'ابحث عن رحلة أو لوحة أو عميل' },
  resultsFor: { en: 'Showing results for “{q}”', ar: 'نتائج البحث عن «{q}»' },
  typeToSearch: { en: 'Type to search. Escape clears the box.', ar: 'اكتب للبحث. مفتاح Escape يمسح الخانة.' },
  view: { en: 'View', ar: 'طريقة العرض' },
  list: { en: 'List', ar: 'قائمة' },
  board: { en: 'Board', ar: 'لوحة' },
  map: { en: 'Map', ar: 'خريطة' },
  orderType: { en: 'Order type', ar: 'نوع الطلب' },
  dineIn: { en: 'Dine-in', ar: 'صالة' },
  takeaway: { en: 'Takeaway', ar: 'سفري' },
  delivery: { en: 'Delivery', ar: 'توصيل' },
  amountReceived: { en: 'Amount received', ar: 'المبلغ المستلم' },
  waybillNo: { en: 'Waybill number', ar: 'رقم بوليصة الشحن' },
  assignedAutomatically: { en: 'Assigned automatically when the waybill is created.', ar: 'يُخصَّص تلقائياً عند إنشاء البوليصة.' },
  pricesIncludeVat: { en: 'Menu prices include VAT', ar: 'أسعار القائمة شاملة الضريبة' },
  receiptFooter: { en: 'Receipt footer', ar: 'تذييل الإيصال' },
  receiptFooterHint: {
    en: 'Printed under the total on every receipt, in both languages.',
    ar: 'يُطبع أسفل الإجمالي في كل إيصال باللغتين.',
  },
  emailWaybill: { en: 'Email the waybill to the customer', ar: 'إرسال بوليصة الشحن إلى بريد العميل' },
  postLedger: { en: 'Post to the group ledger on save (always on)', ar: 'الترحيل إلى دفتر المجموعة عند الحفظ (مفعّل دائماً)' },
  cementBags: { en: 'Cement bags', ar: 'أكياس الأسمنت' },
  karak: { en: 'Karak tea', ar: 'شاي كرك' },

  // money
  money: { en: 'Money', ar: 'المبالغ' },
  moneyHint: {
    en: 'Always three decimals and Latin digits. Negative amounts turn to the bad tone.',
    ar: 'ثلاث خانات عشرية وأرقام لاتينية دائماً، والمبالغ السالبة تظهر بلون التحذير.',
  },
  freightLine: { en: 'Freight, Sur to Muscat', ar: 'شحن من صور إلى مسقط' },
  handlingLine: { en: 'Loading and unloading', ar: 'تحميل وتنزيل' },
  waitingLine: { en: 'Waiting time, 2 hours', ar: 'وقت انتظار، ساعتان' },
  creditNote: { en: 'Credit note', ar: 'إشعار دائن' },

  // feedback
  alerts: { en: 'Alerts', ar: 'التنبيهات' },
  vatDue: { en: 'VAT return due', ar: 'موعد الإقرار الضريبي' },
  vatDueBody: {
    en: 'The return for the fourth quarter must be filed within 30 days of the period end.',
    ar: 'يجب تقديم إقرار الربع الرابع خلال 30 يوماً من نهاية الفترة الضريبية.',
  },
  shiftClosed: { en: 'Shift closed', ar: 'تم إغلاق الوردية' },
  shiftClosedBody: { en: 'The cash drawer matches the expected amount.', ar: 'رصيد درج النقد مطابق للمبلغ المتوقّع.' },
  insuranceSoon: { en: 'Insurance expires in 5 days', ar: 'ينتهي التأمين بعد 5 أيام' },
  insuranceSoonBody: {
    en: 'Renew the policy for truck 4521 AB to keep it available for dispatch.',
    ar: 'جدّد وثيقة تأمين الشاحنة \u20664521 AB\u2069 لتبقى متاحة للتوزيع.',
  },
  renew: { en: 'Renew policy', ar: 'تجديد الوثيقة' },
  paymentRejected: { en: 'Payment not recorded', ar: 'لم تُسجَّل الدفعة' },
  paymentRejectedBody: {
    en: 'The amount is greater than the balance due. Enter {amount} or less.',
    ar: 'المبلغ أكبر من الرصيد المستحق. أدخل {amount} أو أقل.',
  },
  boardUpdated: { en: 'Dispatch board updated', ar: 'تم تحديث لوحة التوزيع' },
  boardUpdatedBody: { en: 'Two new trip requests are waiting for a driver.', ar: 'طلبا رحلة جديدان بانتظار تعيين سائق.' },
  sampleNote: {
    en: 'Figures on this page are sample data for the component gallery.',
    ar: 'الأرقام في هذه الصفحة بيانات تجريبية لمعرض المكوّنات.',
  },
  emptyAndLoading: { en: 'Empty and loading states', ar: 'الحالات الفارغة وحالات التحميل' },
  noWaybills: { en: 'No waybills yet', ar: 'لا توجد بوالص شحن بعد' },
  noWaybillsBody: {
    en: 'Create the first waybill to start tracking deliveries.',
    ar: 'أنشئ أول بوليصة شحن لبدء تتبّع عمليات التسليم.',
  },
  spinners: { en: 'Spinners', ar: 'مؤشرات الانتظار' },
  skeleton: { en: 'Skeleton rows', ar: 'صفوف الهيكل المؤقت' },
  pageLoader: { en: 'Full-page loader', ar: 'شاشة التحميل الكاملة' },

  // key-value
  tripDetails: { en: 'Trip details', ar: 'تفاصيل الرحلة' },
  route: { en: 'Route', ar: 'المسار' },
  surToMuscat: { en: 'Sur to Muscat', ar: 'من صور إلى مسقط' },
  driver: { en: 'Driver', ar: 'السائق' },
  vehicle: { en: 'Vehicle', ar: 'المركبة' },
  freightCharge: { en: 'Freight charge', ar: 'أجرة الشحن' },
  departure: { en: 'Departure', ar: 'وقت المغادرة' },
  showContact: { en: 'Show driver contact', ar: 'إظهار بيانات السائق' },
  hideContact: { en: 'Hide driver contact', ar: 'إخفاء بيانات السائق' },
  licenceNo: { en: 'Licence number', ar: 'رقم الرخصة' },

  // shell pieces
  shell: { en: 'Shell pieces', ar: 'عناصر الإطار العام' },
  omanClock: { en: 'Oman clock', ar: 'ساعة عُمان' },
  toggles: { en: 'Language and theme', ar: 'اللغة والمظهر' },
  onRail: { en: 'On the navigation rail', ar: 'على شريط التنقّل' },
  brand: { en: 'Brand mark and wordmark', ar: 'العلامة والاسم التجاري' },
  avatars: { en: 'Avatars', ar: 'الصور الرمزية' },
});

const PEOPLE = [
  { name_ar: 'سالم بن حمد الحارثي', name_en: 'Salim bin Hamad Al Harthy' },
  { name_ar: 'فاطمة بنت علي البلوشية', name_en: 'Fatma bint Ali Al Balushi' },
  { name_ar: 'راجيش كومار', name_en: 'Rajesh Kumar' },
  { name_ar: 'خالد المعمري', name_en: 'Khalid Al Maamari' },
] as const;

const CUSTOMER = { name_ar: 'الحجر لمواد البناء ش م م', name_en: 'Al Hajar Building Materials LLC' } as const;

/** Small caption above a group of examples. */
function Group({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="mb-2 text-[13px] text-ink-2">
        <span className="font-medium text-ink">{label}</span>
        {hint ? <span className="ms-2">{hint}</span> : null}
      </p>
      {children}
    </div>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

export default function GalleryPrimitives() {
  const { tr } = useI18n();
  const sector = new URLSearchParams(window.location.search).get('sector') ?? 'logistics';
  const kit = (section: string) => `/__kit/${section}?sector=${sector}`;
  useDocumentTitle(tr(m.title));
  return (
    <div className="space-y-6">
      <PageHeader
        title={tr(m.title)}
        subtitle={tr(m.subtitle)}
        back={{ to: kit('ui'), label: tr(m.back) }}
        meta={<Badge tone="accent">{tr(m.sampleData)}</Badge>}
        actions={
          <>
            <LanguageToggle />
            <ThemeToggle />
            <LinkButton to={kit('overlays')} variant="primary" iconEnd={ArrowRight} flipIcon>
              {tr(m.openOverlays)}
            </LinkButton>
          </>
        }
      />
      <FiguresSection chartsPath={kit('charts')} />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <ButtonsSection chartsPath={kit('charts')} />
        <BadgesSection />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <VehicleFormSection />
        <ControlsSection />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <MoneySection />
        <AlertsSection />
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <TripDetailsSection />
        <EmptyAndLoadingSection />
      </div>
      <ShellSection />
    </div>
  );
}

/* --------------------------------- figures -------------------------------- */

function FiguresSection({ chartsPath }: { chartsPath: string }) {
  const { tr, pct } = useI18n();
  return (
    <Panel title={tr(m.figures)} subtitle={tr(m.figuresHint)}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label={tr(m.revenue)}
          value={<Money value={omr(48250.75)} />}
          icon={Wallet}
          delta={{ pct: 12.4, label: tr(m.vsLastMonth) }}
          to={chartsPath}
        />
        <StatTile
          label={tr(m.fuel)}
          value={<Money value={omr(9120.3)} />}
          icon={Fuel}
          tone="neutral"
          delta={{ pct: 8.1, goodWhen: 'down', label: tr(m.vsLastMonth) }}
        />
        <StatTile label={tr(m.tripsOnRoad)} value={14} icon={Truck} hint={tr(m.arrivingToday)} />
        <StatTile
          label={tr(m.overdue)}
          value={<Money value={omr(6480)} />}
          tone="bad"
          hint={tr(m.overdueHint)}
          onClick={() => document.getElementById('gallery-money')?.scrollIntoView({ block: 'start' })}
        />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label={tr(m.utilisation)}
          value={pct(82, 0)}
          footer={<ProgressBar value={18} max={22} size="sm" label={tr(m.trucksAssigned)} />}
        />
        <StatTile label={tr(m.docsExpiring)} value={4} tone="warn" hint={tr(m.within30)} />
        <StatTile label={tr(m.onTime)} value={pct(94.6)} delta={{ pct: 1.8, label: tr(m.vsLastMonth) }} />
        <StatTile label={tr(m.margin)} value={<Money value={omr(86.4)} />} delta={{ pct: -3.2, label: tr(m.vsLastMonth) }} />
        <StatTile label={tr(m.requisitions)} value={7} hint={tr(m.awaitingApproval)} />
        <StatTile label={tr(m.guests)} value={1284} delta={{ pct: 0, label: tr(m.vsYesterday) }} />
      </div>
      <Group label={tr(m.progress)} className="mt-5">
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          <ProgressBar value={64} label={tr(m.billed)} showValue />
          <ProgressBar value={91} tone="good" label={tr(m.shiftTarget)} showValue />
          <ProgressBar value={22} tone="warn" label={tr(m.cementStock)} showValue />
          <ProgressBar value={96} tone="bad" label={tr(m.creditUsed)} showValue />
        </div>
      </Group>
    </Panel>
  );
}

/* --------------------------------- buttons -------------------------------- */

function ButtonsSection({ chartsPath }: { chartsPath: string }) {
  const { tr, money } = useI18n();
  const [saving, setSaving] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const save = () => {
    setSaving(true);
    timer.current = window.setTimeout(() => setSaving(false), 1600);
  };
  return (
    <Panel title={tr(m.buttons)}>
      <div className="space-y-5">
        <Group label={tr(m.variants)}>
          <Row>
            <Button variant="primary" icon={Plus}>
              {tr(m.createWaybill)}
            </Button>
            <Button icon={Receipt}>{tr(m.recordPayment)}</Button>
            <Button variant="outline" icon={Printer}>
              {tr(common.print)}
            </Button>
            <Button variant="ghost">{tr(common.cancel)}</Button>
            <Button variant="danger" icon={Ban}>
              {tr(m.voidInvoice)}
            </Button>
          </Row>
        </Group>
        <Group label={tr(m.sizes)}>
          <Row>
            <Button size="sm" variant="primary">
              {tr(m.small)}
            </Button>
            <Button size="md" variant="primary">
              {tr(m.medium)}
            </Button>
            <Button size="lg" variant="primary">
              {tr(m.large)}
            </Button>
            <Button size="touch" variant="primary" icon={Wallet}>
              {tr(m.charge, { amount: money(omr(4.2)) })}
            </Button>
          </Row>
        </Group>
        <Group label={tr(m.states)}>
          <Row>
            <Button variant="primary" icon={Save} loading={saving} onClick={save} title={tr(m.savePressed)}>
              {tr(common.saveChanges)}
            </Button>
            <Button loading>{tr(common.refresh)}</Button>
            <Button variant="primary" disabled>
              {tr(m.unavailable)}
            </Button>
            <Button disabled icon={Download}>
              {tr(common.exportCsv)}
            </Button>
            <Button variant="outline" iconEnd={ArrowRight} flipIcon>
              {tr(m.nextStep)}
            </Button>
          </Row>
        </Group>
        <Group label={tr(m.iconButtons)}>
          <Row>
            <IconButton icon={Pencil} label={tr(m.editVehicle)} />
            <IconButton icon={Download} label={tr(m.downloadCsv)} variant="secondary" />
            <IconButton icon={Printer} label={tr(common.print)} variant="outline" />
            <IconButton icon={Trash2} label={tr(m.deleteLine)} variant="danger" size="sm" />
            <IconButton icon={ArrowRight} flipIcon label={tr(common.next)} variant="primary" size="lg" />
            <IconButton icon={Plus} label={tr(common.add)} variant="secondary" size="touch" />
            <IconButton icon={Pencil} label={tr(common.edit)} disabled />
          </Row>
        </Group>
        <Group label={tr(m.links)}>
          <div className="grid gap-2 sm:grid-cols-2">
            <LinkButton to={chartsPath} icon={Route} block>
              {tr(m.openCharts)}
            </LinkButton>
            <Button variant="primary" block icon={FileText}>
              {tr(m.viewTrip)}
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            {/* buttonClasses() dresses any element as a button — here the label of a file input. */}
            <label className={cn(buttonClasses({ variant: 'outline' }), 'cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent')}>
              <Paperclip className="size-4 shrink-0" aria-hidden="true" />
              <span>{tr(m.attachMulkiya)}</span>
              <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)} />
            </label>
            {fileName ? (
              <span className="min-w-0 truncate text-[13px] text-ink-2" aria-live="polite">
                {tr(m.attached, { file: fileName })}
              </span>
            ) : null}
          </div>
        </Group>
      </div>
    </Panel>
  );
}

/* --------------------------------- badges --------------------------------- */

function BadgesSection() {
  const { tr } = useI18n();
  const trip: { label: Msg; tone: Tone; icon?: LucideIcon }[] = [
    { label: m.scheduled, tone: 'neutral', icon: CalendarClock },
    { label: m.loadingCargo, tone: 'info' },
    { label: m.inTransit, tone: 'accent', icon: Truck },
    { label: m.delivered, tone: 'good' },
    { label: m.delayed, tone: 'warn' },
    { label: m.cancelled, tone: 'bad' },
  ];
  const invoice: { label: Msg; tone: Tone; icon?: LucideIcon }[] = [
    { label: m.draft, tone: 'neutral', icon: Pencil },
    { label: m.issued, tone: 'info' },
    { label: m.partiallyPaid, tone: 'warn' },
    { label: m.paid, tone: 'good' },
    { label: m.overdueStatus, tone: 'bad' },
    { label: m.voided, tone: 'neutral', icon: Ban },
  ];
  const documents: { label: Msg; date: ISODate | null }[] = [
    { label: m.mulkiya, date: daysFromToday(-12) },
    { label: m.insurance, date: daysFromToday(5) },
    { label: m.licence, date: daysFromToday(20) },
    { label: m.healthCard, date: daysFromToday(200) },
    { label: m.civilDefence, date: null },
  ];
  return (
    <Panel title={tr(m.badges)}>
      <div className="space-y-5">
        <Group label={tr(m.tripStatus)}>
          <Row>
            {trip.map((status) => (
              <Badge key={status.label.en} tone={status.tone} icon={status.icon}>
                {tr(status.label)}
              </Badge>
            ))}
          </Row>
        </Group>
        <Group label={tr(m.invoiceStatus)}>
          <Row>
            {invoice.map((status) => (
              <Badge key={status.label.en} tone={status.tone} icon={status.icon}>
                {tr(status.label)}
              </Badge>
            ))}
          </Row>
        </Group>
        <Group label={tr(m.tableSize)}>
          <Row>
            {invoice.map((status) => (
              <Badge key={status.label.en} tone={status.tone} icon={status.icon} size="sm">
                {tr(status.label)}
              </Badge>
            ))}
          </Row>
        </Group>
        <Group label={tr(m.expiry)} hint={tr(m.expiryHint)}>
          <ul className="divide-y divide-line rounded-md border border-line">
            {documents.map((document) => (
              <li key={document.label.en} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                <span className="text-ink">{tr(document.label)}</span>
                <ExpiryBadge date={document.date} showDate />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ExpiryBadge date={daysFromToday(-1)} size="sm" />
            <ExpiryBadge date={daysFromToday(0)} size="sm" />
            <ExpiryBadge date={daysFromToday(1)} size="sm" />
            <ExpiryBadge date={daysFromToday(45)} size="sm" warnDays={60} />
            <ExpiryBadge date={daysFromToday(45)} size="sm" />
          </div>
        </Group>
      </div>
    </Panel>
  );
}

/* ------------------------------ vehicle form ------------------------------ */

type Ownership = 'owned' | 'leased' | 'subcontracted';

interface VehicleDraft {
  plate: string;
  name: { ar: string; en: string };
  type: string;
  year: number | null;
  odometer: number | null;
  price: Baisa | null;
  mulkiya: ISODate | '';
  ownership: Ownership;
  notes: string;
  gps: boolean;
  available: boolean;
}

/** Starts half-filled so the gallery shows the error states straight away. */
const STARTING_DRAFT: VehicleDraft = {
  plate: '',
  name: { ar: 'شاحنة مرسيدس أكتروس', en: '' },
  type: '',
  year: 2023,
  odometer: 48250,
  price: null,
  mulkiya: '',
  ownership: 'owned',
  notes: '',
  gps: true,
  available: true,
};

const BLANK_DRAFT: VehicleDraft = { ...STARTING_DRAFT, name: { ar: '', en: '' }, year: null, odometer: null };

type VehicleErrors = Partial<Record<'plate' | 'name' | 'type' | 'year' | 'price' | 'mulkiya', Msg>>;

function validateVehicle(draft: VehicleDraft): VehicleErrors {
  const errors: VehicleErrors = {};
  if (!draft.plate.trim()) errors.plate = m.errPlate;
  if (!draft.name.ar.trim() || !draft.name.en.trim()) errors.name = m.errName;
  if (!draft.type) errors.type = m.errType;
  if (draft.year === null) errors.year = m.errYear;
  if (draft.price === null || draft.price <= 0) errors.price = m.errPrice;
  if (!draft.mulkiya) errors.mulkiya = m.errMulkiya;
  return errors;
}

function VehicleFormSection() {
  const { tr, lang } = useI18n();
  const [draft, setDraft] = useState<VehicleDraft>(STARTING_DRAFT);
  const [showErrors, setShowErrors] = useState(true);
  const [savedName, setSavedName] = useState<string | null>(null);
  const patch = (changes: Partial<VehicleDraft>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setSavedName(null);
  };
  const errors = showErrors ? validateVehicle(draft) : {};
  const errorOf = (key: keyof VehicleErrors) => (errors[key] ? tr(errors[key]) : undefined);
  const hasErrors = Object.keys(errors).length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (Object.keys(validateVehicle(draft)).length > 0) {
      setShowErrors(true);
      setSavedName(null);
      return;
    }
    setSavedName(draft.name[lang]);
    setDraft(BLANK_DRAFT);
    setShowErrors(false);
  };
  const reset = () => {
    setDraft(BLANK_DRAFT);
    setShowErrors(false);
    setSavedName(null);
  };

  return (
    <Panel title={tr(m.addVehicle)} subtitle={tr(m.addVehicleHint)}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {savedName !== null ? (
          <Alert tone="good" title={tr(m.vehicleSaved)}>
            {tr(m.vehicleSavedBody, { name: savedName })}
          </Alert>
        ) : hasErrors ? (
          <Alert tone="bad" title={tr(m.notSaved)}>
            {tr(m.notSavedBody)}
          </Alert>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.plate)} hint={tr(m.plateHint)} error={errorOf('plate')} required>
            <Input value={draft.plate} onChange={(event) => patch({ plate: event.target.value })} ltr autoComplete="off" />
          </Field>
          <Field label={tr(m.vehicleType)} error={errorOf('type')} required>
            <Select
              value={draft.type}
              onChange={(type) => patch({ type })}
              placeholder={tr(m.chooseType)}
              options={[
                { value: 'flatbed', label: tr(m.flatbed) },
                { value: 'reefer', label: tr(m.reefer) },
                { value: 'tipper', label: tr(m.tipper) },
                { value: 'tanker', label: tr(m.tanker) },
                { value: 'pickup', label: tr(m.pickup) },
              ]}
            />
          </Field>
        </div>
        <BilingualInput label={tr(m.vehicleName)} value={draft.name} onChange={(name) => patch({ name })} error={errorOf('name')} required />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={tr(m.modelYear)} error={errorOf('year')} required>
            <NumberInput value={draft.year} onChange={(year) => patch({ year })} min={1990} max={2030} />
          </Field>
          <Field label={tr(m.odometer)}>
            <NumberInput value={draft.odometer} onChange={(odometer) => patch({ odometer })} min={0} step={100} suffix={tr(m.km)} />
          </Field>
          <Field label={tr(m.purchasePrice)} error={errorOf('price')} required>
            <MoneyInput value={draft.price} onChange={(price) => patch({ price })} />
          </Field>
          <Field label={tr(m.mulkiyaExpiry)} error={errorOf('mulkiya')} required>
            <DateInput value={draft.mulkiya} onChange={(mulkiya) => patch({ mulkiya })} />
          </Field>
        </div>
        <Field label={tr(m.ownership)}>
          <SegmentedControl<Ownership>
            label={tr(m.ownership)}
            value={draft.ownership}
            onChange={(ownership) => patch({ ownership })}
            options={[
              { value: 'owned', label: tr(m.owned) },
              { value: 'leased', label: tr(m.leased) },
              { value: 'subcontracted', label: tr(m.subcontracted) },
            ]}
          />
        </Field>
        <Field label={tr(common.notes)}>
          <Textarea value={draft.notes} onChange={(event) => patch({ notes: event.target.value })} placeholder={tr(m.notesPlaceholder)} />
        </Field>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <Checkbox checked={draft.gps} onChange={(gps) => patch({ gps })} label={tr(m.gps)} />
          <Switch checked={draft.available} onChange={(available) => patch({ available })} label={tr(m.available)} />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button type="submit" variant="primary" icon={Save}>
            {tr(m.saveVehicle)}
          </Button>
          <Button variant="ghost" onClick={reset}>
            {tr(common.reset)}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/* -------------------------------- controls -------------------------------- */

function ControlsSection() {
  const { tr } = useI18n();
  const [query, setQuery] = useState('');
  const settled = useDebouncedValue(query, 300);
  const [view, setView] = useState<'list' | 'board' | 'map'>('list');
  const [orderType, setOrderType] = useState<'dine_in' | 'takeaway' | 'delivery'>('dine_in');
  const [method, setMethod] = useState('cash');
  const [discount, setDiscount] = useState<number | null>(5);
  const [received, setReceived] = useState<Baisa | null>(omr(20));
  const [due, setDue] = useState<ISODate | ''>(daysFromToday(30));
  const [includeVat, setIncludeVat] = useState(true);
  const [email, setEmail] = useState(false);
  const [bags, setBags] = useState(40);
  const [cups, setCups] = useState(2);
  const [footer, setFooter] = useState({
    ar: 'شكراً لزيارتكم. الأسعار شاملة ضريبة القيمة المضافة.',
    en: 'Thank you for your visit. Prices include VAT.',
  });
  return (
    <Panel title={tr(m.controls)} subtitle={tr(m.controlsHint)}>
      <div className="space-y-4">
        <div>
          <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchTrips)} />
          <p className="mt-1.5 text-[13px] text-ink-2" aria-live="polite">
            {settled.trim() ? tr(m.resultsFor, { q: settled.trim() }) : tr(m.typeToSearch)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            label={tr(m.view)}
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: 'list', label: tr(m.list), icon: List },
              { value: 'board', label: tr(m.board), icon: LayoutGrid },
              { value: 'map', label: tr(m.map), icon: MapIcon },
            ]}
          />
          <QtyStepper label={tr(m.cementBags)} value={bags} onChange={setBags} min={10} max={60} step={10} />
        </div>
        <SegmentedControl
          label={tr(m.orderType)}
          size="touch"
          block
          value={orderType}
          onChange={setOrderType}
          options={[
            { value: 'dine_in', label: tr(m.dineIn) },
            { value: 'takeaway', label: tr(m.takeaway) },
            { value: 'delivery', label: tr(m.delivery) },
          ]}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-base font-medium text-ink">{tr(m.karak)}</span>
          <QtyStepper label={tr(m.karak)} size="touch" value={cups} onChange={setCups} max={12} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(common.paymentMethod)}>
            <Select
              value={method}
              onChange={setMethod}
              options={[
                { value: 'cash', label: tr(common.cash) },
                { value: 'card', label: tr(common.card) },
                { value: 'transfer', label: tr(common.bankTransfer) },
                { value: 'cheque', label: tr(common.cheque), disabled: true },
              ]}
            />
          </Field>
          <Field label={tr(common.discount)}>
            <NumberInput value={discount} onChange={setDiscount} min={0} max={100} step={0.5} suffix="%" />
          </Field>
          <Field label={tr(m.amountReceived)}>
            <MoneyInput value={received} onChange={setReceived} inputSize="lg" />
          </Field>
          <Field label={tr(common.dueDate)}>
            <DateInput value={due} onChange={setDue} inputSize="lg" />
          </Field>
        </div>
        <Field label={tr(m.waybillNo)} hint={tr(m.assignedAutomatically)}>
          <Input value="WB-2026-00042" readOnly disabled ltr />
        </Field>
        <BilingualInput label={tr(m.receiptFooter)} multiline value={footer} onChange={setFooter} hint={tr(m.receiptFooterHint)} />
        <div className="flex flex-col items-start gap-3">
          <Switch checked={includeVat} onChange={setIncludeVat} label={tr(m.pricesIncludeVat)} />
          <Checkbox checked={email} onChange={setEmail} label={tr(m.emailWaybill)} />
          <Checkbox checked onChange={() => undefined} label={tr(m.postLedger)} disabled />
        </div>
      </div>
    </Panel>
  );
}

/* ---------------------------------- money --------------------------------- */

function MoneySection() {
  const { tr } = useI18n();
  const { ratePct } = useVat();
  const lines: { label: Msg; amount: Baisa }[] = [
    { label: m.freightLine, amount: omr(185) },
    { label: m.handlingLine, amount: omr(24.5) },
    { label: m.waitingLine, amount: omr(12.25) },
  ];
  const subtotal = sumBy(lines, (line) => line.amount);
  const discount = omr(10);
  const taxable = subtotal - discount;
  const vat = vatOnNet(taxable, ratePct);
  const total = taxable + vat;
  const paid = omr(100);
  return (
    <Panel id="gallery-money" title={tr(m.money)} subtitle={tr(m.moneyHint)}>
      <table className="w-full text-sm">
        <caption className="sr-only">{tr(m.money)}</caption>
        <thead>
          <tr className="border-b border-line text-[13px] text-ink-2">
            <th scope="col" className="pb-2 text-start font-medium">
              {tr(common.description)}
            </th>
            {/* A content-wide column, flush right in both languages, so the decimals line up (as DataTable align="end" does). */}
            <th scope="col" className="w-px pb-2 font-medium whitespace-nowrap ltr:text-end rtl:text-start">
              {tr(common.amountOmr)}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {lines.map((line) => (
            <tr key={line.label.en}>
              <td className="py-2 text-ink">{tr(line.label)}</td>
              <td className="py-2 ltr:text-end rtl:text-start">
                <Money value={line.amount} plain />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <KeyValue
        className="mt-3 border-t border-line-strong"
        columns={1}
        dense
        items={[
          { label: tr(common.subtotal), value: <Money value={subtotal} /> },
          { label: tr(common.discount), value: <Money value={-discount} /> },
          { label: tr(common.vatPct, { rate: ratePct }), value: <Money value={vat} /> },
          { label: tr(common.total), value: <Money value={total} strong /> },
          { label: tr(common.paid), value: <Money value={paid} /> },
          { label: tr(common.balanceDue), value: <Money value={total - paid} strong /> },
          { label: tr(m.creditNote), value: <Money value={omr(-125.5)} strong /> },
        ]}
      />
    </Panel>
  );
}

/* ---------------------------------- alerts -------------------------------- */

function AlertsSection() {
  const { tr, money } = useI18n();
  return (
    <Panel title={tr(m.alerts)}>
      <div className="space-y-3">
        <Alert tone="info" title={tr(m.vatDue)}>
          {tr(m.vatDueBody)}
        </Alert>
        <Alert tone="good" title={tr(m.shiftClosed)}>
          {tr(m.shiftClosedBody)}
        </Alert>
        <Alert tone="warn" title={tr(m.insuranceSoon)} action={<Button size="sm">{tr(m.renew)}</Button>}>
          {tr(m.insuranceSoonBody)}
        </Alert>
        <Alert tone="bad" title={tr(m.paymentRejected)}>
          {tr(m.paymentRejectedBody, { amount: money(omr(240)) })}
        </Alert>
        <Alert tone="accent" icon={Route} title={tr(m.boardUpdated)}>
          {tr(m.boardUpdatedBody)}
        </Alert>
        <Alert tone="neutral">{tr(m.sampleNote)}</Alert>
      </div>
    </Panel>
  );
}

/* ------------------------------- trip details ------------------------------ */

function TripDetailsSection() {
  const { tr, L, dateTime } = useI18n();
  const driver = L(PEOPLE[0]);
  const contact = useDisclosure();
  const contactRef = useRef<HTMLDivElement>(null);
  // The contact details fold away again on Escape or on a press anywhere else.
  useEscapeKey(contact.hide, contact.open);
  useClickOutside(contactRef, contact.hide, contact.open);
  return (
    <Panel
      title={tr(m.tripDetails)}
      subtitle={<span className="num">WB-2026-00042</span>}
      actions={
        <>
          <Badge tone="accent" icon={Truck}>
            {tr(m.inTransit)}
          </Badge>
          <IconButton icon={Printer} label={tr(common.print)} size="sm" onClick={() => window.print()} />
        </>
      }
    >
      <KeyValue
        columns={3}
        items={[
          { label: tr(common.customer), value: L(CUSTOMER) },
          { label: tr(m.route), value: tr(m.surToMuscat) },
          {
            label: tr(m.driver),
            value: (
              <span className="inline-flex items-center gap-2">
                <Avatar name={driver} size="sm" />
                {driver}
              </span>
            ),
          },
          { label: tr(m.vehicle), value: <span className="num">4521 AB</span> },
          { label: tr(m.freightCharge), value: <Money value={omr(185)} /> },
          { label: tr(m.departure), value: dateTime(minutesFromNow(-95)) },
          { label: tr(m.insurance), value: <ExpiryBadge date={daysFromToday(5)} size="sm" /> },
          { label: tr(m.mulkiya), value: <ExpiryBadge date={daysFromToday(140)} size="sm" /> },
          {
            label: tr(m.odometer),
            value: (
              <>
                <span className="num">48,250</span> {tr(m.km)}
              </>
            ),
          },
        ]}
      />
      <div ref={contactRef} className="mt-4 border-t border-line pt-3">
        <Button size="sm" variant="ghost" icon={Phone} aria-expanded={contact.open} aria-controls="gallery-driver-contact" onClick={contact.toggle}>
          {tr(contact.open ? m.hideContact : m.showContact)}
        </Button>
        <div id="gallery-driver-contact">
          {contact.open ? (
            <KeyValue
              className="mt-2"
              columns={1}
              dense
              items={[
                { label: tr(common.phone), value: <span className="num">+968 9123 4567</span> },
                { label: tr(m.licenceNo), value: <span className="num">71204583</span> },
                { label: tr(m.licence), value: <ExpiryBadge date={daysFromToday(20)} size="sm" showDate /> },
              ]}
            />
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

/* ---------------------------- empty and loading --------------------------- */

function EmptyAndLoadingSection() {
  const { tr } = useI18n();
  return (
    <Panel title={tr(m.emptyAndLoading)} padding="none">
      <EmptyState
        icon={PackageOpen}
        title={tr(m.noWaybills)}
        description={tr(m.noWaybillsBody)}
        action={
          <Button variant="primary" icon={Plus}>
            {tr(m.createWaybill)}
          </Button>
        }
      />
      <div className="grid gap-5 border-t border-line p-4 sm:grid-cols-3">
        <Group label={tr(m.spinners)}>
          <Row>
            <Spinner size="sm" />
            <Spinner />
            <Spinner size="lg" className="text-accent" />
          </Row>
        </Group>
        <Group label={tr(m.skeleton)}>
          <div className="space-y-2">
            <Skeleton className="w-3/4" />
            <Skeleton className="w-full" />
            <Skeleton className="w-1/2" />
          </div>
        </Group>
        <Group label={tr(m.pageLoader)}>
          <div className="overflow-hidden rounded-md border border-line">
            <FullPageLoader className="min-h-24" />
          </div>
        </Group>
      </div>
    </Panel>
  );
}

/* ------------------------------- shell pieces ------------------------------ */

function ShellSection() {
  const { tr, L } = useI18n();
  const wide = useMediaQuery('(min-width: 640px)');
  return (
    <Panel title={tr(m.shell)}>
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-4">
        <Group label={tr(m.omanClock)}>
          <div className="flex flex-col items-start gap-2">
            <LiveClock showSeconds dateVariant={wide ? 'weekday' : 'medium'} />
            <LiveClock dateVariant="medium" />
            <LiveClock showDate={false} className="text-base" />
          </div>
        </Group>
        <Group label={tr(m.toggles)}>
          <Row>
            <LanguageToggle />
            <ThemeToggle />
          </Row>
          <p className="mt-4 mb-2 text-[13px] text-ink-2">{tr(m.onRail)}</p>
          <div className="flex flex-col gap-2 rounded-lg bg-rail p-3">
            <CompanyWordmark compact className="text-rail-ink" />
            <div className="flex items-center justify-between gap-1 border-t border-rail-line pt-2">
              <LanguageToggle variant="rail" />
              <ThemeToggle variant="rail" />
            </div>
          </div>
        </Group>
        <Group label={tr(m.brand)}>
          <div className="flex flex-col items-start gap-4">
            <CompanyWordmark />
            <div className="flex items-end gap-3">
              <BrandMark size={20} />
              <BrandMark />
              <BrandMark size={48} />
              <BrandMark size={72} />
            </div>
          </div>
        </Group>
        <Group label={tr(m.avatars)}>
          <ul className="space-y-2">
            {PEOPLE.map((person, index) => (
              <li key={person.name_en} className="flex items-center gap-2.5 text-sm text-ink">
                <Avatar name={L(person)} size={index === 0 ? 'lg' : index === 1 ? 'md' : 'sm'} />
                {L(person)}
              </li>
            ))}
          </ul>
        </Group>
      </div>
    </Panel>
  );
}
