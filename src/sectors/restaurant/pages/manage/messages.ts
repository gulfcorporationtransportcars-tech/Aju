/**
 * Strings of the management module: branch dashboard, café analytics, the menu editor, municipal compliance
 * and the branches screen. Statuses, enumerations and error messages come from the sector's `data/messages.ts`.
 */
import { defineMessages } from '@/core/i18n';

/** A counted noun in both languages: English singular / plural, Arabic one / two / 3–10 / 11 and above. */
export interface CountForms {
  en: readonly [one: string, other: string];
  ar: readonly [one: string, two: string, few: string, many: string];
}

export const COUNTS = {
  receipts: { en: ['1 receipt', '{n} receipts'], ar: ['إيصال واحد', 'إيصالان', '{n} إيصالات', '{n} إيصالاً'] },
  orders: { en: ['1 open order', '{n} open orders'], ar: ['طلب مفتوح واحد', 'طلبان مفتوحان', '{n} طلبات مفتوحة', '{n} طلباً مفتوحاً'] },
  tickets: { en: ['1 ticket', '{n} tickets'], ar: ['تذكرة واحدة', 'تذكرتان', '{n} تذاكر', '{n} تذكرة'] },
  drops: { en: ['1 drop', '{n} drops'], ar: ['إيداع واحد', 'إيداعان', '{n} إيداعات', '{n} إيداعاً'] },
  items: { en: ['1 item', '{n} items'], ar: ['صنف واحد', 'صنفان', '{n} أصناف', '{n} صنفاً'] },
  options: { en: ['1 option', '{n} options'], ar: ['خيار واحد', 'خياران', '{n} خيارات', '{n} خياراً'] },
  sizes: { en: ['1 size', '{n} sizes'], ar: ['حجم واحد', 'حجمان', '{n} أحجام', '{n} حجماً'] },
  groups: { en: ['1 group', '{n} groups'], ar: ['مجموعة واحدة', 'مجموعتان', '{n} مجموعات', '{n} مجموعة'] },
  documents: { en: ['1 document', '{n} documents'], ar: ['مستند واحد', 'مستندان', '{n} مستندات', '{n} مستنداً'] },
  tables: { en: ['1 table', '{n} tables'], ar: ['طاولة واحدة', 'طاولتان', '{n} طاولات', '{n} طاولة'] },
  seats: { en: ['1 seat', '{n} seats'], ar: ['مقعد واحد', 'مقعدان', '{n} مقاعد', '{n} مقعداً'] },
  shifts: { en: ['1 shift', '{n} shifts'], ar: ['وردية واحدة', 'ورديتان', '{n} ورديات', '{n} وردية'] },
  days: { en: ['1 day', '{n} days'], ar: ['يوم واحد', 'يومان', '{n} أيام', '{n} يوماً'] },
  weeks: { en: ['week', '{n} weeks'], ar: ['أسبوع', 'أسبوعين', '{n} أسابيع', '{n} أسبوعاً'] },
  invoices: { en: ['1 invoice', '{n} invoices'], ar: ['فاتورة واحدة', 'فاتورتان', '{n} فواتير', '{n} فاتورة'] },
  ingredients: { en: ['1 ingredient', '{n} ingredients'], ar: ['مادة واحدة', 'مادتان', '{n} مواد', '{n} مادة'] },
  lots: { en: ['1 lot', '{n} lots'], ar: ['دفعة واحدة', 'دفعتان', '{n} دفعات', '{n} دفعة'] },
  renewals: { en: ['1 renewal', '{n} renewals'], ar: ['تجديد واحد', 'تجديدان', '{n} تجديدات', '{n} تجديداً'] },
  minutes: { en: ['1 minute', '{n} minutes'], ar: ['دقيقة واحدة', 'دقيقتان', '{n} دقائق', '{n} دقيقة'] },
} as const satisfies Record<string, CountForms>;

/* -------------------------------------------------------------------------- */
/*  Shared                                                                    */
/* -------------------------------------------------------------------------- */

export const m = defineMessages({
  branch: { en: 'Branch', ar: 'الفرع' },
  thisDevice: { en: 'this device', ar: 'هذا الجهاز' },
  otherBranchTitle: { en: 'You are looking at {branch}', ar: 'تعرض الآن بيانات {branch}' },
  otherBranchBody: {
    en: 'The point of sale, kitchen display, stock and shift screens of this device work in {active}.',
    ar: 'نقطة البيع وشاشة المطبخ والمخزون والوردية على هذا الجهاز تعمل على {active}.',
  },
  backToActive: { en: 'Back to {active}', ar: 'العودة إلى {active}' },
  manageBranches: { en: 'Manage branches', ar: 'إدارة الفروع' },
  inactive: { en: 'Inactive', ar: 'غير نشط' },
  optional: { en: 'optional', ar: 'اختياري' },
  moveUp: { en: 'Move {name} up', ar: 'نقل {name} إلى أعلى' },
  moveDown: { en: 'Move {name} down', ar: 'نقل {name} إلى أسفل' },
  noVat: { en: 'No VAT', ar: 'بلا ضريبة' },
  exclVat: { en: 'excl. VAT', ar: 'قبل الضريبة' },
  inclVat: { en: 'incl. VAT', ar: 'شامل الضريبة' },
  clearFilters: { en: 'Clear filters', ar: 'مسح التصفية' },
  noMatchTitle: { en: 'Nothing matches these filters', ar: 'لا شيء يطابق هذه التصفية' },
  noMatchBody: { en: 'Widen the filters or clear them to see everything.', ar: 'وسّع التصفية أو امسحها لعرض الكل.' },
  unsaved: { en: 'Unsaved changes', ar: 'تغييرات غير محفوظة' },
  unreadableAmount: { en: 'This amount cannot be read. Type it as 1.250.', ar: 'تعذّرت قراءة المبلغ. اكتبه بهذه الصيغة: 1.250' },
});

/* -------------------------------------------------------------------------- */
/*  Dashboard                                                                 */
/* -------------------------------------------------------------------------- */

export const dash = defineMessages({
  title: { en: 'Branch dashboard', ar: 'لوحة تحكم الفرع' },
  subtitle: {
    en: 'Today at a glance: sales, the floor, the kitchen and what needs your attention.',
    ar: 'نظرة على اليوم: المبيعات والصالة والمطبخ وما يحتاج إلى متابعتك.',
  },
  openPos: { en: 'Point of sale', ar: 'نقطة البيع' },
  openKds: { en: 'Kitchen display', ar: 'شاشة المطبخ' },
  openShift: { en: 'Shift & cash drawer', ar: 'الوردية ودرج النقد' },

  revenue: { en: 'Net sales today', ar: 'صافي مبيعات اليوم' },
  vsTypical: { en: 'against a usual {weekday} by this hour', ar: 'مقارنة بمتوسط أيام {weekday} حتى هذه الساعة' },
  noTypical: { en: 'No earlier {weekday} to compare with yet', ar: 'لا توجد أيام {weekday} سابقة للمقارنة بعد' },
  refundedMore: {
    en: 'Refunds of earlier receipts exceed today’s sales so far.',
    ar: 'المبالغ المستردة عن إيصالات سابقة تتجاوز مبيعات اليوم حتى الآن.',
  },
  receipts: { en: 'Receipts today', ar: 'إيصالات اليوم' },
  receiptsHint: { en: 'Incl. VAT {total}', ar: 'شامل الضريبة {total}' },
  ticketHint: { en: 'Net sales per receipt', ar: 'صافي المبيعات لكل إيصال' },
  foodCost: { en: 'Food cost today', ar: 'تكلفة الطعام اليوم' },
  foodCostTarget: { en: 'Target {pct} of net sales', ar: 'الهدف {pct} من صافي المبيعات' },
  foodCostNoSales: { en: 'No sales yet today', ar: 'لا مبيعات اليوم بعد' },
  tables: { en: 'Tables occupied', ar: 'الطاولات المشغولة' },
  tablesHint: { en: '{orders} in all', ar: 'الإجمالي: {orders}' },
  noOpenOrders: { en: 'No open orders', ar: 'لا طلبات مفتوحة' },
  billPrinted: { en: '{n} with the bill printed', ar: 'طُبعت فاتورة {n}' },
  kitchen: { en: 'Kitchen tickets in progress', ar: 'تذاكر قيد التحضير' },
  kitchenDelayed: { en: '{n} delayed', ar: 'المتأخر منها: {n}' },
  kitchenOnTime: { en: 'None delayed', ar: 'لا تذاكر متأخرة' },
  kitchenReady: { en: '{n} ready to serve', ar: 'الجاهز للتقديم: {n}' },

  hourlyTitle: { en: 'Sales by hour', ar: 'المبيعات بالساعة' },
  hourlySubtitle: {
    en: 'Net sales today against the average {weekday} of the last {weeks}',
    ar: 'صافي مبيعات اليوم مقارنة بمتوسط أيام {weekday} في آخر {weeks}',
  },
  seriesToday: { en: 'Today', ar: 'اليوم' },
  seriesTypical: { en: 'Usual {weekday}', ar: 'متوسط أيام {weekday}' },
  hour: { en: 'Hour', ar: 'الساعة' },
  hourlyAria: { en: 'Net sales per hour today against a usual {weekday}', ar: 'صافي المبيعات لكل ساعة اليوم مقارنة بمتوسط أيام {weekday}' },

  modesTitle: { en: 'Sales by order mode', ar: 'المبيعات حسب نوع الطلب' },
  modesSubtitle: { en: 'Net sales today', ar: 'صافي مبيعات اليوم' },
  modesAria: { en: 'Share of today’s net sales per order mode', ar: 'حصة كل نوع طلب من صافي مبيعات اليوم' },
  mode: { en: 'Order mode', ar: 'نوع الطلب' },
  colReceipts: { en: 'Receipts', ar: 'الإيصالات' },
  colNet: { en: 'Net sales', ar: 'صافي المبيعات' },
  colShare: { en: 'Share', ar: 'الحصة' },
  noSalesYet: { en: 'No sales yet today', ar: 'لا مبيعات اليوم بعد' },
  noSalesBody: { en: 'Figures appear with the first receipt of the day.', ar: 'تظهر الأرقام مع أول إيصال في اليوم.' },

  topTitle: { en: 'Top 5 sellers today', ar: 'الأصناف الخمسة الأكثر مبيعاً اليوم' },
  topSubtitle: { en: 'By portions sold', ar: 'حسب عدد الحصص المباعة' },
  topAll: { en: 'All best sellers', ar: 'كل الأصناف الأكثر مبيعاً' },
  portionsSold: { en: '{n} sold', ar: 'بيع منه {n}' },
  topShare: { en: 'Share of the top seller’s portions', ar: 'النسبة إلى حصص الصنف الأول' },

  shiftTitle: { en: 'Shift', ar: 'الوردية' },
  shiftOpenSince: { en: 'Open since {time}', ar: 'مفتوحة منذ {time}' },
  shiftCashier: { en: 'Cashier', ar: 'أمين الصندوق' },
  shiftFloat: { en: 'Opening float', ar: 'الرصيد الافتتاحي' },
  shiftReceipts: { en: 'Receipts', ar: 'الإيصالات' },
  shiftNet: { en: 'Net sales', ar: 'صافي المبيعات' },
  shiftDrops: { en: 'Cash drops', ar: 'الإيداعات في الخزنة' },
  shiftNoDrops: { en: 'None yet', ar: 'لا شيء بعد' },
  shiftPayOuts: { en: 'Pay-outs', ar: 'المصروفات النقدية' },
  shiftRefunds: { en: 'Refunds', ar: 'المبالغ المستردة' },
  shiftBlind: {
    en: 'The cash expected in the drawer is shown only after the count.',
    ar: 'لا يظهر النقد المتوقع في الدرج إلا بعد الجرد.',
  },
  shiftNone: { en: 'No shift is open', ar: 'لا توجد وردية مفتوحة' },
  shiftNoneBody: { en: 'Orders can be taken, but no payment until a shift is opened.', ar: 'يمكن تسجيل الطلبات، لكن لا يُحصَّل أي مبلغ قبل فتح الوردية.' },
  shiftOpenNow: { en: 'Open a shift', ar: 'افتح الوردية' },
  shiftGo: { en: 'Shift details', ar: 'تفاصيل الوردية' },

  alertsTitle: { en: 'Needs attention', ar: 'يحتاج إلى متابعة' },
  alertsClearTitle: { en: 'All clear', ar: 'لا شيء يحتاج إلى متابعة' },
  alertsClearBody: {
    en: 'Stock, expiry dates, licences and supplier invoices are in order.',
    ar: 'المخزون وتواريخ الصلاحية والتراخيص وفواتير المورّدين كلها على ما يرام.',
  },
  alertDelayed: { en: 'Kitchen tickets past their time', ar: 'تذاكر تجاوزت وقت التحضير' },
  alertExpired: { en: 'Expired lots on the shelf', ar: 'دفعات منتهية الصلاحية على الرف' },
  alertExpiredHint: { en: 'Worth {amount}. Discard them.', ar: 'قيمتها {amount}. تخلّص منها.' },
  alertExpiring: { en: 'Lots expiring within {days}', ar: 'دفعات تنتهي خلال {days}' },
  alertExpiringHint: { en: 'Worth {amount}. Use them first.', ar: 'قيمتها {amount}. استخدمها أولاً.' },
  alertLow: { en: 'Ingredients low or out of stock', ar: 'مواد منخفضة أو نافدة' },
  alertLowHint: { en: '{names}', ar: '{names}' },
  alertCount: { en: 'Ingredients that need a stock count', ar: 'مواد تحتاج إلى جرد' },
  alertCountHint: { en: 'Sold beyond the stock on record.', ar: 'بيع منها أكثر من المسجّل في المخزون.' },
  alertComplianceExpired: { en: 'Licences and cards that have expired', ar: 'تراخيص وبطاقات منتهية' },
  alertComplianceDue: { en: 'Renewals due within {days}', ar: 'تجديدات مستحقة خلال {days}' },
  alertPayables: { en: 'Unpaid restock invoices', ar: 'فواتير توريد غير مسدّدة' },
  alertPayablesHint: { en: '{amount} owed to suppliers', ar: 'المستحق للمورّدين {amount}' },
  alertNoShift: { en: 'Open orders, but no shift to take payment', ar: 'طلبات مفتوحة ولا توجد وردية لتحصيلها' },
  andMore: { en: '{names} and {n} more', ar: '{names} و{n} غيرها' },
  seeAlert: { en: 'Open', ar: 'فتح' },
});
