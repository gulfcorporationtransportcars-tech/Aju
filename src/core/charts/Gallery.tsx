/**
 * Chart kit gallery (/__kit/charts): every chart with the kind of data it
 * meets in production, plus the degenerate cases each one must survive.
 */
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { addDays, addMonths, omanWeekday, startOfMonth, todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { omr } from '@/core/money';
import type { Msg } from '@/core/types';
import {
  BarChart,
  ChartCard,
  HeatmapChart,
  LineChart,
  Meter,
  ShareBar,
  Sparkline,
  chartTable,
  formatAxisOMR,
  type ChartDatum,
  type ChartSeries,
} from './index';

const m = defineMessages({
  title: { en: 'Chart kit', ar: 'مكتبة المخططات' },
  intro: {
    en: 'Every chart on the platform, shown with the data it will meet in daily work. Hover or focus a chart and use the arrow keys to read its values.',
    ar: 'جميع مخططات المنصة معروضة ببيانات تشبه ما ستعرضه في العمل اليومي. مرّر المؤشر فوق المخطط أو انتقل إليه بلوحة المفاتيح واستخدم الأسهم لقراءة القيم.',
  },
  sectionAmounts: { en: 'Comparing amounts', ar: 'مقارنة المبالغ' },
  sectionTrends: { en: 'Trends over time', ar: 'الاتجاهات عبر الزمن' },
  sectionPatterns: { en: 'Patterns and shares', ar: 'الأنماط والحصص' },
  sectionRatios: { en: 'Ratios and small trends', ar: 'النِّسب والاتجاهات المصغّرة' },
  sectionEdges: { en: 'Edge cases', ar: 'حالات خاصة' },

  month: { en: 'Month', ar: 'الشهر' },
  day: { en: 'Day', ar: 'اليوم' },
  week: { en: 'Week starting', ar: 'الأسبوع الذي يبدأ في' },
  total: { en: 'Total', ar: 'الإجمالي' },

  freightTitle: { en: 'Freight revenue and fuel spend', ar: 'إيرادات الشحن ومصروف الوقود' },
  freightSubtitle: { en: 'Last 12 months, Omani rial', ar: 'آخر 12 شهراً بالريال العُماني' },
  freightAria: {
    en: 'Monthly freight revenue compared with fuel spend over the last 12 months',
    ar: 'مقارنة إيرادات الشحن الشهرية بمصروف الوقود خلال آخر 12 شهراً',
  },
  freightRevenue: { en: 'Freight revenue', ar: 'إيرادات الشحن' },
  fuel: { en: 'Fuel', ar: 'الوقود' },

  groupTitle: { en: 'Group revenue by sector', ar: 'إيرادات المجموعة حسب القطاع' },
  groupSubtitle: { en: 'Last 6 months, Omani rial', ar: 'آخر ستة أشهر بالريال العُماني' },
  groupAria: { en: 'Monthly group revenue stacked by sector over the last six months', ar: 'إيرادات المجموعة الشهرية موزعة على القطاعات خلال آخر ستة أشهر' },
  logistics: { en: 'Logistics', ar: 'الخدمات اللوجستية' },
  construction: { en: 'Building materials and contracting', ar: 'مواد البناء والمقاولات' },
  restaurants: { en: 'Restaurants and cafés', ar: 'المطاعم والمقاهي' },

  costsTitle: { en: 'Logistics operating costs by category', ar: 'المصروفات التشغيلية للخدمات اللوجستية حسب البند' },
  costsSubtitle: { en: 'Last 6 months. Eight series is the ceiling: all eight colours in their fixed order.', ar: 'آخر ستة أشهر. ثماني سلاسل هي الحد الأقصى، وهذه ألوانها الثمانية بترتيبها الثابت.' },
  costsAria: { en: 'Monthly logistics operating costs stacked by category over the last six months', ar: 'المصروفات التشغيلية الشهرية للخدمات اللوجستية موزعة على البنود خلال آخر ستة أشهر' },
  customersTitle: { en: 'Top customers by freight revenue', ar: 'أكبر العملاء حسب إيرادات الشحن' },
  customersSubtitle: { en: 'This fiscal year. Select a bar to open the customer.', ar: 'السنة المالية الحالية. اختر شريطاً لفتح حساب العميل.' },
  customersAria: { en: 'Freight revenue by customer this fiscal year, largest first', ar: 'إيرادات الشحن حسب العميل في السنة المالية الحالية مرتبة من الأكبر' },
  customer: { en: 'Customer', ar: 'العميل' },
  revenue: { en: 'Revenue', ar: 'الإيراد' },
  selected: { en: 'Selected: {name}', ar: 'المحدد: {name}' },
  nothingSelected: { en: 'Nothing selected yet', ar: 'لم يُحدَّد عميل بعد' },

  cafeTitle: { en: 'Daily café revenue', ar: 'إيراد المقهى اليومي' },
  cafeSubtitle: { en: 'Sur corniche branch, last 30 days', ar: 'فرع كورنيش صور، آخر 30 يوماً' },
  cafeAria: { en: 'Daily revenue of the Sur corniche café over the last 30 days', ar: 'الإيراد اليومي لمقهى كورنيش صور خلال آخر 30 يوماً' },

  onTimeTitle: { en: 'On-time delivery', ar: 'التسليم في الموعد' },
  onTimeSubtitle: { en: 'Share of waybills delivered on time, by week', ar: 'نسبة بوالص الشحن المسلَّمة في موعدها أسبوعياً' },
  onTimeAria: { en: 'Weekly on-time delivery rate for each depot over the last 12 weeks', ar: 'نسبة التسليم في الموعد أسبوعياً لكل مستودع خلال آخر 12 أسبوعاً' },
  depotSur: { en: 'Sur depot', ar: 'مستودع صور' },
  depotMuscat: { en: 'Muscat depot', ar: 'مستودع مسقط' },
  depotSohar: { en: 'Sohar depot', ar: 'مستودع صحار' },

  peakTitle: { en: 'Peak hours', ar: 'ساعات الذروة' },
  peakSubtitle: { en: 'Average orders per hour over the last four weeks', ar: 'متوسط عدد الطلبات في الساعة خلال آخر أربعة أسابيع' },
  peakAria: { en: 'Average orders per hour for each weekday, 7 in the morning to 10 at night', ar: 'متوسط عدد الطلبات في الساعة لكل يوم من أيام الأسبوع من السابعة صباحاً حتى العاشرة مساءً' },
  quiet: { en: 'Quiet', ar: 'هادئ' },
  busy: { en: 'Busy', ar: 'مزدحم' },
  weekday: { en: 'Weekday', ar: 'اليوم' },

  varianceTitle: { en: 'Spend against budget by project', ar: 'المصروف مقارنةً بالميزانية حسب المشروع' },
  varianceSubtitle: { en: 'Monthly difference from budget, percent', ar: 'الفرق الشهري عن الميزانية بالنسبة المئوية' },
  varianceAria: { en: 'Monthly spend difference from budget for each construction project', ar: 'الفرق الشهري بين المصروف والميزانية لكل مشروع مقاولات' },
  under: { en: 'Under budget', ar: 'أقل من الميزانية' },
  over: { en: 'Over budget', ar: 'أعلى من الميزانية' },
  project: { en: 'Project', ar: 'المشروع' },

  mixTitle: { en: 'Sales by channel', ar: 'المبيعات حسب قناة البيع' },
  mixSubtitle: { en: 'This month, Omani rial', ar: 'هذا الشهر بالريال العُماني' },
  mixAria: { en: 'Share of this month’s sales by channel', ar: 'حصة كل قناة بيع من مبيعات هذا الشهر' },
  channel: { en: 'Channel', ar: 'القناة' },
  sales: { en: 'Sales', ar: 'المبيعات' },
  share: { en: 'Share', ar: 'الحصة' },
  dineIn: { en: 'Dine-in', ar: 'داخل المطعم' },
  takeaway: { en: 'Takeaway', ar: 'سفري' },
  driveUp: { en: 'Drive-up', ar: 'طلبات السيارات' },
  delivery: { en: 'Delivery', ar: 'توصيل' },

  fleetTitle: { en: 'Fleet by vehicle type', ar: 'الأسطول حسب نوع المركبة' },
  fleetSubtitle: { en: '24 vehicles on the road register', ar: '24 مركبة في سجل الأسطول' },
  fleetAria: { en: 'Number of vehicles of each type in the fleet', ar: 'عدد المركبات من كل نوع في الأسطول' },
  trailers: { en: 'Tractor-trailers', ar: 'قاطرات ومقطورات' },
  tippers: { en: 'Tippers', ar: 'قلّابات' },
  flatbeds: { en: 'Flatbeds', ar: 'شاحنات مسطّحة' },
  reefers: { en: 'Refrigerated trucks', ar: 'شاحنات مبرّدة' },
  pickups: { en: 'Pickups', ar: 'بيك أب' },
  vehicleType: { en: 'Vehicle type', ar: 'نوع المركبة' },
  vehicles: { en: 'Vehicles', ar: 'المركبات' },

  ratiosTitle: { en: 'Operating ratios', ar: 'مؤشرات التشغيل' },
  ratiosSubtitle: { en: 'Each ratio against its own target', ar: 'كل مؤشر مقابل هدفه' },
  utilisation: { en: 'Fleet utilisation', ar: 'نسبة تشغيل الأسطول' },
  foodCost: { en: 'Food cost of sales', ar: 'تكلفة المواد الغذائية من المبيعات' },
  budgetUsed: { en: 'Budget used, Sur warehouse extension', ar: 'المصروف من ميزانية توسعة مستودع صور' },
  compactTitle: { en: 'Compact meters', ar: 'مؤشرات مصغّرة' },
  compactSubtitle: { en: 'For lists and table rows', ar: 'للقوائم وصفوف الجداول' },
  licences: { en: 'Driver licences valid', ar: 'رخص السائقين السارية' },
  stockCover: { en: 'Cement stock against reorder level', ar: 'مخزون الإسمنت مقابل حد إعادة الطلب' },
  kitchenTime: { en: 'Orders ready within 12 minutes', ar: 'طلبات جاهزة خلال 12 دقيقة' },

  sparkTitle: { en: 'Vehicle activity', ar: 'نشاط المركبات' },
  sparkSubtitle: { en: 'Trips per week over the last 12 weeks', ar: 'عدد الرحلات أسبوعياً خلال آخر 12 أسبوعاً' },
  vehicle: { en: 'Vehicle', ar: 'المركبة' },
  tripsThisWeek: { en: 'This week', ar: 'هذا الأسبوع' },
  trend: { en: 'Trend', ar: 'الاتجاه' },
  trendAria: { en: 'Weekly trips for {name} over 12 weeks, now {n}', ar: 'الرحلات الأسبوعية للمركبة {name} خلال 12 أسبوعاً، وهي الآن {n}' },

  emptyTitle: { en: 'No data', ar: 'بلا بيانات' },
  emptySubtitle: { en: 'A period with nothing recorded', ar: 'فترة لم يُسجَّل فيها شيء' },
  emptyAria: { en: 'Freight revenue for a period with no waybills', ar: 'إيرادات الشحن لفترة بلا بوالص شحن' },
  singleTitle: { en: 'A single point', ar: 'نقطة واحدة' },
  singleSubtitle: { en: 'First day of a new branch', ar: 'اليوم الأول لفرع جديد' },
  singleAria: { en: 'Revenue of the new branch on its first day', ar: 'إيراد الفرع الجديد في يومه الأول' },
  zeroTitle: { en: 'All zeros', ar: 'قيم كلها صفر' },
  zeroSubtitle: { en: 'Recorded days with no sales', ar: 'أيام مسجَّلة بلا مبيعات' },
  zeroAria: { en: 'Daily sales for a week with no sales', ar: 'المبيعات اليومية لأسبوع بلا مبيعات' },
  negativeTitle: { en: 'Net result, Salalah branch', ar: 'صافي نتيجة فرع صلالة' },
  negativeSubtitle: { en: 'Profit above the line, loss below it', ar: 'الربح فوق الخط والخسارة تحته' },
  negativeAria: { en: 'Monthly net result of the Salalah branch, with losses below zero', ar: 'صافي النتيجة الشهرية لفرع صلالة، والخسائر تحت الصفر' },
  netResult: { en: 'Net result', ar: 'صافي النتيجة' },
  manyTitle: { en: 'Trips per day', ar: 'عدد الرحلات اليومي' },
  manySubtitle: { en: 'Last 45 days', ar: 'آخر 45 يوماً' },
  manyAria: { en: 'Number of trips dispatched each day over the last 45 days', ar: 'عدد الرحلات المرسلة يومياً خلال آخر 45 يوماً' },
  trips: { en: 'Trips', ar: 'الرحلات' },
  gapsTitle: { en: 'Missing readings', ar: 'قراءات ناقصة' },
  gapsSubtitle: { en: 'Fuel price per litre, baisa', ar: 'سعر لتر الوقود بالبيسة' },
  gapsAria: { en: 'Fuel price per litre by month with two months missing', ar: 'سعر لتر الوقود شهرياً مع شهرين بلا قراءة' },
  diesel: { en: 'Diesel', ar: 'الديزل' },
});

/** Deterministic noise in [0, 1) so the gallery renders the same on every load. */
const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

const CUSTOMERS: { en: string; ar: string; value: number }[] = [
  { en: 'Al Sharqiyah Cement Industries', ar: 'صناعات إسمنت الشرقية', value: omr(184_250) },
  { en: 'Sur Fisheries and Cold Stores Company', ar: 'شركة صور للأسماك ومخازن التبريد', value: omr(141_900) },
  { en: 'Oman Gulf Building Materials Trading', ar: 'خليج عُمان لتجارة مواد البناء', value: omr(118_430.5) },
  { en: 'Ras Al Hadd Hospitality', ar: 'رأس الحد للضيافة', value: omr(86_120) },
  { en: 'Jalan Bani Bu Ali Farms Cooperative', ar: 'جمعية مزارع جعلان بني بو علي التعاونية', value: omr(64_775) },
  { en: 'Qalhat Steel Fabrication', ar: 'قلهات لتشكيل الحديد', value: omr(52_300) },
  { en: 'Wadi Shab Water Bottling', ar: 'وادي شاب لتعبئة المياه', value: omr(31_480) },
  { en: 'Al Ashkharah Marine Supplies', ar: 'الأشخرة للتوريدات البحرية', value: omr(22_915) },
  { en: 'Tiwi Stone Crushers', ar: 'كسارات طيوي', value: omr(18_240) },
  { en: 'Bilad Sur Printing Press', ar: 'مطبعة بلاد صور', value: omr(9_660) },
];

const VEHICLES: { plate: string; en: string; ar: string; seed: number; base: number; slope: number }[] = [
  { plate: '4521 BR', en: 'Mercedes Actros tractor', ar: 'قاطرة مرسيدس أكتروس', seed: 3, base: 9, slope: 0.5 },
  { plate: '7783 AD', en: 'Isuzu refrigerated truck', ar: 'شاحنة إيسوزو مبرّدة', seed: 11, base: 14, slope: -0.4 },
  { plate: '2096 HM', en: 'MAN tipper', ar: 'قلّاب مان', seed: 23, base: 6, slope: 0.1 },
  { plate: '9310 RS', en: 'Hino flatbed', ar: 'شاحنة هينو مسطّحة', seed: 37, base: 11, slope: 0.3 },
];

const WEEKDAYS: Msg[] = [
  { en: 'Sunday', ar: 'الأحد' },
  { en: 'Monday', ar: 'الاثنين' },
  { en: 'Tuesday', ar: 'الثلاثاء' },
  { en: 'Wednesday', ar: 'الأربعاء' },
  { en: 'Thursday', ar: 'الخميس' },
  { en: 'Friday', ar: 'الجمعة' },
  { en: 'Saturday', ar: 'السبت' },
];

const COSTS: { id: string; label: Msg; base: number }[] = [
  { id: 'fuel', label: { en: 'Fuel', ar: 'الوقود' }, base: 12_400 },
  { id: 'salaries', label: { en: 'Salaries and wages', ar: 'الرواتب والأجور' }, base: 15_800 },
  { id: 'maintenance', label: { en: 'Maintenance', ar: 'الصيانة' }, base: 5_300 },
  { id: 'tyres', label: { en: 'Tyres', ar: 'الإطارات' }, base: 2_100 },
  { id: 'insurance', label: { en: 'Insurance', ar: 'التأمين' }, base: 2_900 },
  { id: 'fees', label: { en: 'Permits and road fees', ar: 'التصاريح ورسوم الطرق' }, base: 1_700 },
  { id: 'depreciation', label: { en: 'Depreciation', ar: 'الإهلاك' }, base: 6_200 },
  { id: 'rent', label: { en: 'Yard rent', ar: 'إيجار الساحة' }, base: 1_500 },
];

const PROJECTS: Msg[] = [
  { en: 'Sur warehouse extension', ar: 'توسعة مستودع صور' },
  { en: 'Al Kamil villas', ar: 'فلل الكامل' },
  { en: 'Ibra school block', ar: 'مبنى مدرسة إبراء' },
  { en: 'Masirah jetty repair', ar: 'صيانة رصيف مصيرة' },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export default function Gallery() {
  const { tr, lang, money, month, num, pct } = useI18n();
  const [selectedCustomer, setSelectedCustomer] = useState<string | null>(null);

  const today = todayISO();
  const monthKeys = useMemo(() => Array.from({ length: 12 }, (_, i) => addMonths(startOfMonth(today), i - 11).slice(0, 7)), [today]);
  const dayLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

  /* --------------------------- comparing amounts -------------------------- */
  const freightSeries: ChartSeries[] = [
    { id: 'revenue', label: tr(m.freightRevenue) },
    { id: 'fuel', label: tr(m.fuel) },
  ];
  const freightData: ChartDatum[] = monthKeys.map((key, i) => ({
    key,
    label: month(key, 'narrow'),
    values: {
      revenue: omr(41_800 + i * 1_450 + Math.round(noise(i + 1) * 9_000)),
      fuel: omr(10_900 + i * 210 + Math.round(noise(i + 40) * 2_600)),
    },
  }));

  const groupSeries: ChartSeries[] = [
    { id: 'logistics', label: tr(m.logistics) },
    { id: 'construction', label: tr(m.construction) },
    { id: 'restaurant', label: tr(m.restaurants) },
  ];
  const groupData: ChartDatum[] = monthKeys.slice(6).map((key, i) => ({
    key,
    label: month(key, 'short'),
    values: {
      logistics: omr(52_000 + i * 1_800 + Math.round(noise(i + 7) * 6_000)),
      construction: omr(78_500 + Math.round(noise(i + 19) * 21_000)),
      restaurant: omr(24_300 + i * 900 + Math.round(noise(i + 31) * 4_500)),
    },
  }));

  const customerSeries: ChartSeries[] = [{ id: 'revenue', label: tr(m.revenue) }];
  const customerData: ChartDatum[] = CUSTOMERS.map((c) => ({ key: c.en, label: c[lang], values: { revenue: c.value } }));

  /* ------------------------------- trends -------------------------------- */
  const cafeSeries: ChartSeries[] = [{ id: 'revenue', label: tr(m.revenue), color: 'accent' }];
  const cafeData: ChartDatum[] = Array.from({ length: 30 }, (_, i) => {
    const iso = addDays(today, i - 29);
    const weekend = omanWeekday(iso) >= 5;
    return { key: iso, label: dayLabel(iso), values: { revenue: omr(310 + (weekend ? 190 : 0) + Math.round(noise(i + 3) * 120) + i * 2) } };
  });

  const depotSeries: ChartSeries[] = [
    { id: 'sur', label: tr(m.depotSur) },
    { id: 'muscat', label: tr(m.depotMuscat) },
    { id: 'sohar', label: tr(m.depotSohar) },
  ];
  const onTimeData: ChartDatum[] = Array.from({ length: 12 }, (_, i) => {
    const iso = addDays(today, (i - 11) * 7);
    return {
      key: iso,
      label: dayLabel(iso),
      values: {
        sur: 93.5 + noise(i + 5) * 3.5 + i * 0.15,
        muscat: 89 + noise(i + 17) * 3 + i * 0.1,
        sohar: 84.5 + noise(i + 29) * 3.2 - i * 0.05,
      },
    };
  });

  /* -------------------------- patterns and shares ------------------------- */
  const hours = Array.from({ length: 16 }, (_, i) => `${String(i + 7).padStart(2, '0')}:00`);
  const peakValues = WEEKDAYS.map((_, d) =>
    hours.map((__, h) => {
      const hour = h + 7;
      const friday = d === 5;
      const weekendEve = d === 4 || d === 5;
      const morning = Math.exp(-((hour - 8) ** 2) / 2.2) * (friday ? 8 : 34);
      const lunch = Math.exp(-((hour - 13) ** 2) / 3) * (friday ? 12 : 30);
      const evening = Math.exp(-((hour - 20) ** 2) / 4.5) * (weekendEve ? 62 : 38);
      return Math.round(morning + lunch + evening + noise(d * 31 + h) * 5);
    }),
  );

  const varianceMonths = monthKeys.slice(6).map((key) => month(key, 'narrow'));
  // The jetty repair only broke ground in the third month: its first two months have no value, not a zero.
  const varianceValues = PROJECTS.map((_, p) =>
    varianceMonths.map((__, c) => (p === 3 && c < 2 ? Number.NaN : Math.round((noise(p * 13 + c * 7 + 2) - 0.45) * 30 + (p === 0 ? c * 2.2 : 0)))),
  );

  const mixSegments = [
    { id: 'dine', label: tr(m.dineIn), value: omr(12_480.5) },
    { id: 'takeaway', label: tr(m.takeaway), value: omr(7_915.25) },
    { id: 'drive', label: tr(m.driveUp), value: omr(4_260) },
    { id: 'delivery', label: tr(m.delivery), value: omr(2_874.75) },
  ];
  const mixTotal = mixSegments.reduce((sum, s) => sum + s.value, 0);

  const fleetSegments = [
    { id: 'trailers', label: tr(m.trailers), value: 9 },
    { id: 'tippers', label: tr(m.tippers), value: 6 },
    { id: 'flatbeds', label: tr(m.flatbeds), value: 5 },
    { id: 'reefers', label: tr(m.reefers), value: 3 },
    { id: 'pickups', label: tr(m.pickups), value: 1 },
  ];

  const costSeries: ChartSeries[] = COSTS.map((c) => ({ id: c.id, label: tr(c.label) }));
  const costData: ChartDatum[] = monthKeys.slice(6).map((key, i) => ({
    key,
    label: month(key, 'short'),
    values: Object.fromEntries(COSTS.map((c, k) => [c.id, omr(Math.round(c.base * (0.9 + noise(i * 11 + k) * 0.25)))])),
  }));

  /* ------------------------------ edge cases ----------------------------- */
  const netSeries: ChartSeries[] = [{ id: 'net', label: tr(m.netResult) }];
  const netData: ChartDatum[] = monthKeys.slice(4).map((key, i) => ({
    key,
    label: month(key, 'narrow'),
    values: { net: omr([-6_240, -3_910.5, -1_125, 840, 2_660, -480, 3_975, 5_310.25][i] ?? 0) },
  }));

  const tripSeries: ChartSeries[] = [{ id: 'trips', label: tr(m.trips) }];
  const tripData: ChartDatum[] = Array.from({ length: 45 }, (_, i) => {
    const iso = addDays(today, i - 44);
    const friday = omanWeekday(iso) === 5;
    return { key: iso, label: dayLabel(iso), values: { trips: friday ? Math.round(noise(i) * 4) : 14 + Math.round(noise(i + 9) * 12) } };
  });

  const dieselSeries: ChartSeries[] = [{ id: 'diesel', label: tr(m.diesel) }];
  const dieselData: ChartDatum[] = monthKeys.slice(2).map((key, i) => {
    const values: Record<string, number> = {};
    if (i !== 3 && i !== 6) values.diesel = 248 + Math.round(noise(i + 2) * 14) + i;
    return { key, label: month(key, 'narrow'), values };
  });

  const zeroSeries: ChartSeries[] = [{ id: 'sales', label: tr(m.sales) }];
  const zeroData: ChartDatum[] = Array.from({ length: 7 }, (_, i) => ({ label: dayLabel(addDays(today, i - 6)), values: { sales: 0 } }));
  const singleData: ChartDatum[] = [{ label: dayLabel(today), values: { revenue: omr(486.75) } }];

  const percent = (v: number) => pct(v, 1);
  const tableCell = 'px-3 py-2 text-start';

  return (
    <div className="space-y-10">
      <header className="max-w-3xl space-y-1">
        <h1 className="text-xl font-semibold text-ink">{tr(m.title)}</h1>
        <p className="text-sm text-ink-2">{tr(m.intro)}</p>
      </header>

      <Section title={tr(m.sectionAmounts)}>
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard
            title={tr(m.freightTitle)}
            subtitle={tr(m.freightSubtitle)}
            legend={freightSeries}
            table={chartTable(freightData, freightSeries, { categoryHeader: tr(m.month), format: money })}
          >
            <BarChart data={freightData} series={freightSeries} valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(m.freightAria)} />
          </ChartCard>
          <ChartCard
            title={tr(m.groupTitle)}
            subtitle={tr(m.groupSubtitle)}
            legend={groupSeries}
            table={chartTable(groupData, groupSeries, { categoryHeader: tr(m.month), format: money, total: tr(m.total) })}
          >
            <BarChart data={groupData} series={groupSeries} mode="stacked" showValues valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(m.groupAria)} />
          </ChartCard>
          <ChartCard
            className="lg:col-span-2"
            title={tr(m.costsTitle)}
            subtitle={tr(m.costsSubtitle)}
            legend={costSeries}
            table={chartTable(costData, costSeries, { categoryHeader: tr(m.month), format: money, total: tr(m.total) })}
          >
            <BarChart data={costData} series={costSeries} mode="stacked" valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(m.costsAria)} />
          </ChartCard>
          <ChartCard
            className="lg:col-span-2"
            title={tr(m.customersTitle)}
            subtitle={tr(m.customersSubtitle)}
            table={chartTable(customerData, customerSeries, { categoryHeader: tr(m.customer), format: money })}
            footer={selectedCustomer ? tr(m.selected, { name: selectedCustomer }) : tr(m.nothingSelected)}
          >
            <BarChart
              data={customerData}
              series={customerSeries}
              orientation="horizontal"
              maxBars={8}
              showValues
              valueFormat={formatAxisOMR}
              tooltipFormat={money}
              ariaLabel={tr(m.customersAria)}
              onSelect={(datum) => setSelectedCustomer(datum.label)}
            />
          </ChartCard>
        </div>
      </Section>

      <Section title={tr(m.sectionTrends)}>
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title={tr(m.cafeTitle)} subtitle={tr(m.cafeSubtitle)} table={chartTable(cafeData, cafeSeries, { categoryHeader: tr(m.day), format: money })}>
            <LineChart data={cafeData} series={cafeSeries} area valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(m.cafeAria)} />
          </ChartCard>
          <ChartCard
            title={tr(m.onTimeTitle)}
            subtitle={tr(m.onTimeSubtitle)}
            legend={depotSeries}
            table={chartTable(onTimeData, depotSeries, { categoryHeader: tr(m.week), format: percent })}
          >
            <LineChart data={onTimeData} series={depotSeries} yMin={80} valueFormat={(v) => pct(v, 0)} tooltipFormat={percent} ariaLabel={tr(m.onTimeAria)} />
          </ChartCard>
        </div>
      </Section>

      <Section title={tr(m.sectionPatterns)}>
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard
            className="lg:col-span-2"
            title={tr(m.peakTitle)}
            subtitle={tr(m.peakSubtitle)}
            table={{ headers: [tr(m.weekday), ...hours], rows: WEEKDAYS.map((d, i) => [tr(d), ...peakValues[i]!]) }}
          >
            <HeatmapChart
              rows={WEEKDAYS.map((d) => tr(d))}
              columns={hours}
              values={peakValues}
              ariaLabel={tr(m.peakAria)}
              legendLabel={{ low: tr(m.quiet), high: tr(m.busy) }}
            />
          </ChartCard>
          <ChartCard
            title={tr(m.mixTitle)}
            subtitle={tr(m.mixSubtitle)}
            table={{
              headers: [tr(m.channel), tr(m.sales), tr(m.share)],
              rows: mixSegments.map((s) => [s.label, money(s.value), pct((s.value / mixTotal) * 100, 1)]),
            }}
          >
            <ShareBar segments={mixSegments} valueFormat={money} ariaLabel={tr(m.mixAria)} />
          </ChartCard>
          <ChartCard
            title={tr(m.fleetTitle)}
            subtitle={tr(m.fleetSubtitle)}
            table={{ headers: [tr(m.vehicleType), tr(m.vehicles)], rows: fleetSegments.map((s) => [s.label, s.value]) }}
          >
            <ShareBar segments={fleetSegments} height={28} ariaLabel={tr(m.fleetAria)} />
          </ChartCard>
          <ChartCard
            className="lg:col-span-2"
            title={tr(m.varianceTitle)}
            subtitle={tr(m.varianceSubtitle)}
            table={{
              headers: [tr(m.project), ...varianceMonths],
              rows: PROJECTS.map((p, i) => [tr(p), ...varianceValues[i]!.map((v) => (Number.isFinite(v) ? pct(v, 0) : '—'))]),
            }}
          >
            <HeatmapChart
              rows={PROJECTS.map((p) => tr(p))}
              columns={varianceMonths}
              values={varianceValues}
              scale="diverging"
              cellHeight={28}
              valueFormat={(v) => pct(v, 0)}
              ariaLabel={tr(m.varianceAria)}
              legendLabel={{ low: tr(m.under), high: tr(m.over) }}
            />
          </ChartCard>
        </div>
      </Section>

      <Section title={tr(m.sectionRatios)}>
        <div className="grid gap-4 lg:grid-cols-3">
          <ChartCard title={tr(m.ratiosTitle)} subtitle={tr(m.ratiosSubtitle)}>
            <div className="space-y-5">
              <Meter label={tr(m.utilisation)} value={78} target={85} />
              <Meter label={tr(m.foodCost)} value={31} max={50} valueLabel="31%" target={30} targetLabel="30%" tone="warn" />
              <Meter label={tr(m.budgetUsed)} value={104} tone="bad" />
            </div>
          </ChartCard>
          <ChartCard title={tr(m.compactTitle)} subtitle={tr(m.compactSubtitle)}>
            <div className="space-y-4">
              <Meter size="sm" label={tr(m.licences)} value={22} max={24} valueLabel="22 / 24" tone="good" />
              <Meter size="sm" label={tr(m.stockCover)} value={640} max={1600} valueLabel={num(640)} target={400} tone="accent" />
              <Meter size="sm" label={tr(m.kitchenTime)} value={71} target={90} tone="warn" />
            </div>
          </ChartCard>
          <ChartCard title={tr(m.sparkTitle)} subtitle={tr(m.sparkSubtitle)}>
            <table className="w-full table-fixed border-collapse text-sm">
              <thead className="text-xs text-ink-2">
                <tr className="border-b border-line">
                  <th scope="col" className={`${tableCell} ps-0 font-medium`}>
                    {tr(m.vehicle)}
                  </th>
                  <th scope="col" className="w-24 px-3 py-2 text-end font-medium whitespace-nowrap">
                    {tr(m.tripsThisWeek)}
                  </th>
                  <th scope="col" className="w-27 py-2 ps-3 text-end font-medium">
                    {tr(m.trend)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {VEHICLES.map((v) => {
                  const values = Array.from({ length: 12 }, (_, i) => Math.max(0, Math.round(v.base + v.slope * i + (noise(v.seed + i) - 0.5) * 5)));
                  const now = values[values.length - 1]!;
                  return (
                    <tr key={v.plate} className="border-b border-line last:border-b-0">
                      <th scope="row" className={`${tableCell} ps-0 font-normal`}>
                        <span className="block truncate text-ink">{v[lang]}</span>
                        <span className="num text-xs text-ink-3">{v.plate}</span>
                      </th>
                      <td className="px-3 py-2 text-end">
                        <span className="num font-medium text-ink">{num(now)}</span>
                      </td>
                      <td className="py-2 ps-3 text-end">
                        <Sparkline values={values} area ariaLabel={tr(m.trendAria, { name: v[lang], n: now })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ChartCard>
        </div>
      </Section>

      <Section title={tr(m.sectionEdges)}>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <ChartCard title={tr(m.emptyTitle)} subtitle={tr(m.emptySubtitle)}>
            <BarChart data={[]} series={freightSeries} height={200} ariaLabel={tr(m.emptyAria)} />
          </ChartCard>
          <ChartCard title={tr(m.singleTitle)} subtitle={tr(m.singleSubtitle)} table={chartTable(singleData, cafeSeries, { categoryHeader: tr(m.day), format: money })}>
            <LineChart
              data={singleData}
              series={cafeSeries}
              height={200}
              valueFormat={formatAxisOMR}
              tooltipFormat={money}
              ariaLabel={tr(m.singleAria)}
            />
          </ChartCard>
          <ChartCard title={tr(m.zeroTitle)} subtitle={tr(m.zeroSubtitle)} table={chartTable(zeroData, zeroSeries, { categoryHeader: tr(m.day) })}>
            <BarChart data={zeroData} series={zeroSeries} height={200} ariaLabel={tr(m.zeroAria)} />
          </ChartCard>
          <ChartCard
            className="md:col-span-2"
            title={tr(m.negativeTitle)}
            subtitle={tr(m.negativeSubtitle)}
            table={chartTable(netData, netSeries, { categoryHeader: tr(m.month), format: money })}
          >
            <BarChart data={netData} series={netSeries} height={220} showValues valueFormat={formatAxisOMR} tooltipFormat={money} ariaLabel={tr(m.negativeAria)} />
          </ChartCard>
          <ChartCard title={tr(m.gapsTitle)} subtitle={tr(m.gapsSubtitle)} table={chartTable(dieselData, dieselSeries, { categoryHeader: tr(m.month) })}>
            <LineChart data={dieselData} series={dieselSeries} height={220} yMin={240} ariaLabel={tr(m.gapsAria)} />
          </ChartCard>
          <ChartCard
            className="md:col-span-2 lg:col-span-3"
            title={tr(m.manyTitle)}
            subtitle={tr(m.manySubtitle)}
            table={chartTable(tripData, tripSeries, { categoryHeader: tr(m.day) })}
          >
            <BarChart data={tripData} series={tripSeries} height={220} ariaLabel={tr(m.manyAria)} />
          </ChartCard>
        </div>
      </Section>
    </div>
  );
}
