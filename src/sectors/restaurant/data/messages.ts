/**
 * Shared vocabulary of the Restaurants & Cafés sector: labels of every status
 * and enumeration, common nouns of the domain, and the bilingual text of every
 * error code the store actions return.
 *
 * ```ts
 * tr(ORDER_MODE_LABELS[order.mode])
 * tr(errorMessage(result.error))
 * ```
 */
import type { ExpiryStatus } from '@/core/date';
import { defineMessages, type Msg } from '@/core/i18n';
import type { RestaurantError } from './errors';
import type { MenuClass, StockStatus, TableStatus } from './selectors';
import type {
  CashMovementKind,
  ComplianceDocType,
  DeliveryChannel,
  DiscountKind,
  IngredientCategory,
  IngredientUnit,
  KdsState,
  LineStatus,
  OrderMode,
  OrderStatus,
  OverheadCategory,
  PaymentMethod,
  RestockPaymentMethod,
  RestockPaymentStatus,
  RevenueClass,
  Station,
  TableZone,
  WastageReason,
} from './types';

/* -------------------------------------------------------------------------- */
/*  Enumerations                                                              */
/* -------------------------------------------------------------------------- */

export const ORDER_MODE_LABELS: Record<OrderMode, Msg> = {
  dine_in: { en: 'Dine-in', ar: 'الصالة' },
  takeaway: { en: 'Takeaway', ar: 'سفري' },
  drive_up: { en: 'Drive-up', ar: 'طلبات السيارات' },
  delivery: { en: 'Delivery', ar: 'توصيل' },
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, Msg> = {
  open: { en: 'Open', ar: 'مفتوح' },
  paid: { en: 'Paid', ar: 'مدفوع' },
  void: { en: 'Void', ar: 'ملغي' },
};

export const LINE_STATUS_LABELS: Record<LineStatus, Msg> = {
  draft: { en: 'Not sent', ar: 'لم يُرسل' },
  sent: { en: 'Sent to kitchen', ar: 'أُرسل للتحضير' },
  preparing: { en: 'Preparing', ar: 'قيد التحضير' },
  ready: { en: 'Ready', ar: 'جاهز' },
  served: { en: 'Served', ar: 'قُدِّم' },
  void: { en: 'Void', ar: 'ملغي' },
};

export const KDS_STATE_LABELS: Record<KdsState, Msg> = {
  new: { en: 'New', ar: 'جديد' },
  preparing: { en: 'Preparing', ar: 'قيد التحضير' },
  delayed: { en: 'Delayed', ar: 'متأخر' },
  ready: { en: 'Ready', ar: 'جاهز' },
};

export const STATION_LABELS: Record<Station, Msg> = {
  kitchen: { en: 'Hot kitchen', ar: 'المطبخ الساخن' },
  barista: { en: 'Barista & beverages', ar: 'الباريستا والمشروبات' },
};

export const TABLE_ZONE_LABELS: Record<TableZone, Msg> = {
  indoor: { en: 'Indoor hall', ar: 'الصالة الداخلية' },
  family: { en: 'Family section', ar: 'قسم العائلات' },
  terrace: { en: 'Terrace', ar: 'الجلسة الخارجية' },
};

export const TABLE_STATUS_LABELS: Record<TableStatus, Msg> = {
  free: { en: 'Free', ar: 'شاغرة' },
  occupied: { en: 'Occupied', ar: 'مشغولة' },
  bill_printed: { en: 'Bill printed', ar: 'طُبعت الفاتورة' },
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, Msg> = {
  cash: { en: 'Cash', ar: 'نقداً' },
  card: { en: 'Card', ar: 'بطاقة' },
  delivery_app: { en: 'Delivery app', ar: 'تطبيق التوصيل' },
};

export const DELIVERY_CHANNEL_LABELS: Record<DeliveryChannel, Msg> = {
  talabat: { en: 'Talabat', ar: 'طلبات' },
  akeed: { en: 'Akeed', ar: 'أكيد' },
  own_driver: { en: 'Own driver', ar: 'سائق المطعم' },
};

export const DISCOUNT_KIND_LABELS: Record<DiscountKind, Msg> = {
  percent: { en: 'Percentage', ar: 'نسبة مئوية' },
  amount: { en: 'Amount', ar: 'مبلغ' },
};

export const CASH_MOVEMENT_LABELS: Record<CashMovementKind, Msg> = {
  drop: { en: 'Cash drop', ar: 'إيداع في الخزنة' },
  pay_in: { en: 'Pay-in', ar: 'إضافة نقدية' },
  pay_out: { en: 'Pay-out', ar: 'صرف نقدي' },
};

export const SHIFT_STATUS_LABELS: Record<'open' | 'closed', Msg> = {
  open: { en: 'Open', ar: 'مفتوحة' },
  closed: { en: 'Closed', ar: 'مغلقة' },
};

export const INGREDIENT_UNIT_LABELS: Record<IngredientUnit, Msg> = {
  g: { en: 'g', ar: 'غ' },
  ml: { en: 'ml', ar: 'مل' },
  pcs: { en: 'pcs', ar: 'حبة' },
};

export const INGREDIENT_CATEGORY_LABELS: Record<IngredientCategory, Msg> = {
  dairy: { en: 'Dairy', ar: 'الألبان' },
  meat_poultry: { en: 'Meat & poultry', ar: 'اللحوم والدواجن' },
  seafood: { en: 'Seafood', ar: 'المأكولات البحرية' },
  produce: { en: 'Produce', ar: 'الخضار والفواكه' },
  dry_goods: { en: 'Dry goods', ar: 'المواد الجافة' },
  coffee_tea: { en: 'Coffee & tea', ar: 'القهوة والشاي' },
  bakery: { en: 'Bakery', ar: 'المخبوزات' },
  packaging: { en: 'Packaging', ar: 'مواد التعبئة' },
};

export const STOCK_STATUS_LABELS: Record<StockStatus, Msg> = {
  out: { en: 'Out of stock', ar: 'نفد المخزون' },
  low: { en: 'Low stock', ar: 'مخزون منخفض' },
  ok: { en: 'In stock', ar: 'متوفر' },
};

export const WASTAGE_REASON_LABELS: Record<WastageReason, Msg> = {
  expired: { en: 'Expired', ar: 'منتهي الصلاحية' },
  spoiled: { en: 'Spoiled', ar: 'تالف' },
  overcooked: { en: 'Overcooked', ar: 'احترق أثناء الطهي' },
  dropped: { en: 'Dropped', ar: 'سقط' },
  returned: { en: 'Returned by guest', ar: 'مرتجع من الزبون' },
  staff_meal: { en: 'Staff meal', ar: 'وجبة موظفين' },
  other: { en: 'Other', ar: 'سبب آخر' },
};

export const RESTOCK_PAYMENT_STATUS_LABELS: Record<RestockPaymentStatus, Msg> = {
  unpaid: { en: 'Unpaid', ar: 'غير مدفوعة' },
  partial: { en: 'Partly paid', ar: 'مدفوعة جزئياً' },
  paid: { en: 'Paid', ar: 'مدفوعة' },
};

export const RESTOCK_PAYMENT_METHOD_LABELS: Record<RestockPaymentMethod, Msg> = {
  cash: { en: 'Cash', ar: 'نقداً' },
  bank_transfer: { en: 'Bank transfer', ar: 'تحويل بنكي' },
  card: { en: 'Card', ar: 'بطاقة' },
  cheque: { en: 'Cheque', ar: 'شيك' },
};

export const COMPLIANCE_TYPE_LABELS: Record<ComplianceDocType, Msg> = {
  municipal_license: { en: 'Municipal licence', ar: 'الترخيص البلدي' },
  tenancy_contract: { en: 'Tenancy contract', ar: 'عقد الإيجار' },
  health_card: { en: 'Staff health card', ar: 'البطاقة الصحية للموظف' },
  civil_defense: { en: 'Civil defence certificate', ar: 'شهادة الدفاع المدني' },
  food_safety_certificate: { en: 'Food safety certificate', ar: 'شهادة سلامة الغذاء' },
  pest_control: { en: 'Pest-control contract', ar: 'عقد مكافحة الحشرات' },
  signboard_license: { en: 'Signboard licence', ar: 'ترخيص اللوحة الإعلانية' },
};

export const EXPIRY_STATUS_LABELS: Record<ExpiryStatus, Msg> = {
  expired: { en: 'Expired', ar: 'منتهٍ' },
  critical: { en: 'Expires this week', ar: 'ينتهي هذا الأسبوع' },
  warning: { en: 'Expires soon', ar: 'ينتهي قريباً' },
  ok: { en: 'Valid', ar: 'سارٍ' },
};

export const REVENUE_CLASS_LABELS: Record<RevenueClass, Msg> = {
  food: { en: 'Food', ar: 'الأطعمة' },
  beverage: { en: 'Beverages', ar: 'المشروبات' },
};

export const MENU_CLASS_LABELS: Record<MenuClass, Msg> = {
  star: { en: 'Star', ar: 'نجم القائمة' },
  plowhorse: { en: 'Plowhorse', ar: 'رائج قليل الربح' },
  puzzle: { en: 'Puzzle', ar: 'مربح قليل الطلب' },
  dog: { en: 'Dog', ar: 'ضعيف الأداء' },
};

/** What each menu-engineering class means and what to do about it. */
export const MENU_CLASS_HINTS: Record<MenuClass, Msg> = {
  star: { en: 'Popular and profitable. Keep it visible and consistent.', ar: 'مطلوب ومربح: حافظ على حضوره وجودته.' },
  plowhorse: { en: 'Popular with a thin margin. Review the portion or the price.', ar: 'مطلوب بهامش ضعيف: راجع حجم الحصة أو السعر.' },
  puzzle: { en: 'Profitable but slow. Promote it or reposition it on the menu.', ar: 'مربح وقليل الطلب: روّج له أو غيّر موضعه في القائمة.' },
  dog: { en: 'Neither popular nor profitable. Consider replacing it.', ar: 'غير مطلوب وغير مربح: فكّر في استبداله.' },
};

export const OVERHEAD_LABELS: Record<OverheadCategory, Msg> = {
  SALARIES: { en: 'Salaries & wages', ar: 'الرواتب والأجور' },
  RENT: { en: 'Rent', ar: 'الإيجار' },
  UTILITIES: { en: 'Utilities', ar: 'الكهرباء والمياه والخدمات' },
  LICENSES_OTHER: { en: 'Licences & other', ar: 'التراخيص ومصروفات أخرى' },
};

/** Weekday names, Sunday first — the row labels of the peak-hour heatmap (`peakHours`). */
export const WEEKDAY_LABELS: readonly Msg[] = [
  { en: 'Sunday', ar: 'الأحد' },
  { en: 'Monday', ar: 'الإثنين' },
  { en: 'Tuesday', ar: 'الثلاثاء' },
  { en: 'Wednesday', ar: 'الأربعاء' },
  { en: 'Thursday', ar: 'الخميس' },
  { en: 'Friday', ar: 'الجمعة' },
  { en: 'Saturday', ar: 'السبت' },
];

/** Short weekday names, Sunday first. */
export const WEEKDAY_SHORT_LABELS: readonly Msg[] = [
  { en: 'Sun', ar: 'أحد' },
  { en: 'Mon', ar: 'إثنين' },
  { en: 'Tue', ar: 'ثلاثاء' },
  { en: 'Wed', ar: 'أربعاء' },
  { en: 'Thu', ar: 'خميس' },
  { en: 'Fri', ar: 'جمعة' },
  { en: 'Sat', ar: 'سبت' },
];

/* -------------------------------------------------------------------------- */
/*  Domain vocabulary                                                         */
/* -------------------------------------------------------------------------- */

/** Common nouns and phrases of the restaurant, so the wording is the same on every screen. */
export const rc = defineMessages({
  order: { en: 'Order', ar: 'الطلب' },
  orders: { en: 'Orders', ar: 'الطلبات' },
  orderNo: { en: 'Order no.', ar: 'رقم الطلب' },
  ticketNo: { en: 'Ticket', ar: 'رقم التذكرة' },
  receipt: { en: 'Receipt', ar: 'الإيصال' },
  receiptNo: { en: 'Receipt no.', ar: 'رقم الإيصال' },
  taxInvoice: { en: 'Simplified tax invoice', ar: 'فاتورة ضريبية مبسطة' },
  table: { en: 'Table', ar: 'الطاولة' },
  tables: { en: 'Tables', ar: 'الطاولات' },
  floorMap: { en: 'Floor map', ar: 'مخطط الصالة' },
  guests: { en: 'Guests', ar: 'الضيوف' },
  customer: { en: 'Customer', ar: 'الزبون' },
  phone: { en: 'Phone', ar: 'الهاتف' },
  carPlate: { en: 'Car plate', ar: 'رقم اللوحة' },
  carDescription: { en: 'Car', ar: 'السيارة' },
  deliveryChannel: { en: 'Delivery channel', ar: 'قناة التوصيل' },
  externalRef: { en: 'App order no.', ar: 'رقم طلب التطبيق' },
  deliveryAddress: { en: 'Delivery address', ar: 'عنوان التوصيل' },
  waiter: { en: 'Waiter', ar: 'النادل' },
  cashier: { en: 'Cashier', ar: 'أمين الصندوق' },
  menu: { en: 'Menu', ar: 'قائمة الطعام' },
  category: { en: 'Category', ar: 'الفئة' },
  menuItem: { en: 'Menu item', ar: 'الصنف' },
  size: { en: 'Size', ar: 'الحجم' },
  modifiers: { en: 'Modifiers', ar: 'الإضافات' },
  kitchenNote: { en: 'Kitchen note', ar: 'ملاحظة للمطبخ' },
  soldOut: { en: 'Sold out', ar: 'غير متوفر' },
  prepTime: { en: 'Prep time', ar: 'مدة التحضير' },
  sendToKitchen: { en: 'Send to kitchen', ar: 'إرسال للمطبخ' },
  printBill: { en: 'Print bill', ar: 'طباعة الفاتورة' },
  pay: { en: 'Take payment', ar: 'تحصيل المبلغ' },
  tendered: { en: 'Tendered', ar: 'المبلغ المستلم' },
  change: { en: 'Change', ar: 'الباقي' },
  balanceDue: { en: 'Balance due', ar: 'المتبقي' },
  splitTender: { en: 'Split tender', ar: 'دفع متعدد' },
  splitBill: { en: 'Split bill', ar: 'تقسيم الفاتورة' },
  splitEvenly: { en: 'Split evenly', ar: 'تقسيم بالتساوي' },
  mergeTables: { en: 'Merge tables', ar: 'دمج الطاولات' },
  moveTable: { en: 'Move table', ar: 'نقل الطاولة' },
  discount: { en: 'Discount', ar: 'الخصم' },
  voidLine: { en: 'Void line', ar: 'إلغاء الصنف' },
  voidOrder: { en: 'Void order', ar: 'إلغاء الطلب' },
  refund: { en: 'Refund', ar: 'استرداد' },
  reason: { en: 'Reason', ar: 'السبب' },
  managerApproval: { en: 'Manager approval', ar: 'اعتماد المدير' },
  managerPin: { en: 'Manager PIN', ar: 'رمز المدير' },
  kds: { en: 'Kitchen display', ar: 'شاشة المطبخ' },
  ticket: { en: 'Ticket', ar: 'التذكرة' },
  bump: { en: 'Bump', ar: 'جاهز' },
  recall: { en: 'Recall', ar: 'استرجاع' },
  served: { en: 'Served', ar: 'قُدِّم' },
  cancelled: { en: 'Cancelled', ar: 'أُلغي' },
  elapsed: { en: 'Elapsed', ar: 'الوقت المنقضي' },
  shift: { en: 'Shift', ar: 'الوردية' },
  openShift: { en: 'Open shift', ar: 'فتح الوردية' },
  closeShift: { en: 'Close shift', ar: 'إغلاق الوردية' },
  openingFloat: { en: 'Opening float', ar: 'الرصيد الافتتاحي' },
  cashDrawer: { en: 'Cash drawer', ar: 'درج النقد' },
  countedCash: { en: 'Counted cash', ar: 'النقد المعدود' },
  expectedCash: { en: 'Expected cash', ar: 'النقد المتوقع' },
  variance: { en: 'Variance', ar: 'الفرق' },
  zReport: { en: 'Z-report', ar: 'تقرير Z' },
  grossSales: { en: 'Gross sales', ar: 'إجمالي المبيعات' },
  netSales: { en: 'Net sales', ar: 'صافي المبيعات' },
  discounts: { en: 'Discounts', ar: 'الخصومات' },
  voids: { en: 'Voids', ar: 'الإلغاءات' },
  refunds: { en: 'Refunds', ar: 'المبالغ المستردة' },
  averageTicket: { en: 'Average ticket', ar: 'متوسط الفاتورة' },
  revenueToday: { en: 'Revenue today', ar: 'إيرادات اليوم' },
  bestSellers: { en: 'Best sellers', ar: 'الأكثر مبيعاً' },
  peakHours: { en: 'Peak hours', ar: 'ساعات الذروة' },
  foodCost: { en: 'Food cost', ar: 'تكلفة الطعام' },
  foodCostTarget: { en: 'Food cost target', ar: 'هدف تكلفة الطعام' },
  cogs: { en: 'Food cost (COGS)', ar: 'تكلفة الأطعمة والمشروبات المباعة' },
  margin: { en: 'Margin', ar: 'هامش الربح' },
  recipe: { en: 'Recipe', ar: 'الوصفة' },
  ingredient: { en: 'Ingredient', ar: 'المادة الخام' },
  ingredients: { en: 'Ingredients', ar: 'المواد الخام' },
  stock: { en: 'Stock', ar: 'المخزون' },
  reorderPoint: { en: 'Reorder point', ar: 'حد إعادة الطلب' },
  unitCost: { en: 'Unit cost', ar: 'تكلفة الوحدة' },
  batch: { en: 'Lot', ar: 'الدفعة' },
  expiryDate: { en: 'Expiry date', ar: 'تاريخ الانتهاء' },
  lowStock: { en: 'Low stock', ar: 'مخزون منخفض' },
  expiringSoon: { en: 'Expiring soon', ar: 'قارب على الانتهاء' },
  wastage: { en: 'Wastage', ar: 'الهدر' },
  restockInvoice: { en: 'Restock invoice', ar: 'فاتورة توريد' },
  supplier: { en: 'Supplier', ar: 'المورّد' },
  supplierInvoiceNo: { en: 'Supplier invoice no.', ar: 'رقم فاتورة المورّد' },
  stockCount: { en: 'Stock count', ar: 'جرد المخزون' },
  compliance: { en: 'Licences & compliance', ar: 'التراخيص والامتثال' },
  renewal: { en: 'Renewal', ar: 'التجديد' },
  branch: { en: 'Branch', ar: 'الفرع' },
  licenseNo: { en: 'Municipal licence no.', ar: 'رقم الترخيص البلدي' },
  activityCode: { en: 'Activity code', ar: 'رمز النشاط' },
  commission: { en: 'Commission', ar: 'العمولة' },
});

/* -------------------------------------------------------------------------- */
/*  Errors                                                                    */
/* -------------------------------------------------------------------------- */

/** What went wrong and how to put it right, for every error code a restaurant action can return. */
export const RESTAURANT_ERRORS: Record<RestaurantError, Msg> = {
  forbidden: { en: 'Your role does not allow this action.', ar: 'صلاحياتك لا تسمح بهذا الإجراء.' },
  data_unavailable: {
    en: 'The café data saved on this device could not be read. Nothing was recorded: reload the page.',
    ar: 'تعذّرت قراءة بيانات المقهى المحفوظة على هذا الجهاز. لم يُسجَّل شيء: أعد تحميل الصفحة.',
  },
  reason_required: { en: 'Type a reason before continuing.', ar: 'اكتب السبب قبل المتابعة.' },
  approval_required: { en: 'This needs a manager. Ask a manager to enter their PIN.', ar: 'يتطلب هذا الإجراء اعتماد المدير. اطلب من المدير إدخال رمزه.' },
  invalid_pin: { en: 'That PIN is not a manager PIN. Try again.', ar: 'الرمز المدخل ليس رمز مدير. حاول مرة أخرى.' },
  pin_locked: {
    en: 'Too many wrong PINs. Approval by PIN is locked for a minute; a manager can also sign in to approve.',
    ar: 'تكرر إدخال رمز خاطئ. أُوقف الاعتماد بالرمز لمدة دقيقة، ويمكن للمدير تسجيل الدخول للاعتماد.',
  },

  order_not_found: { en: 'This order no longer exists.', ar: 'هذا الطلب لم يعد موجوداً.' },
  order_not_open: { en: 'This order is already paid or void and cannot be changed.', ar: 'هذا الطلب مدفوع أو ملغي ولا يمكن تعديله.' },
  order_already_void: { en: 'This order is already void.', ar: 'هذا الطلب ملغي مسبقاً.' },
  empty_order: { en: 'Add at least one item to the order first.', ar: 'أضف صنفاً واحداً على الأقل إلى الطلب أولاً.' },
  invalid_mode: { en: 'Choose dine-in, takeaway, drive-up or delivery.', ar: 'اختر نوع الطلب: الصالة أو سفري أو السيارات أو التوصيل.' },
  branch_not_found: { en: 'This branch does not exist.', ar: 'هذا الفرع غير موجود.' },
  table_required: { en: 'Choose a table for a dine-in order.', ar: 'اختر طاولة لطلب الصالة.' },
  table_not_found: { en: 'This table is not on the floor plan.', ar: 'هذه الطاولة غير موجودة في مخطط الصالة.' },
  table_occupied: { en: 'That table is occupied. Choose a free table or merge the orders.', ar: 'الطاولة مشغولة. اختر طاولة شاغرة أو ادمج الطلبين.' },
  invalid_guests: { en: 'Enter the number of guests (1 to 60).', ar: 'أدخل عدد الضيوف (من 1 إلى 60).' },
  channel_required: { en: 'Choose the delivery channel.', ar: 'اختر قناة التوصيل.' },
  channel_not_found: { en: 'This delivery channel is switched off or does not exist.', ar: 'قناة التوصيل هذه متوقفة أو غير موجودة.' },
  not_dine_in: { en: 'Only dine-in orders sit at a table.', ar: 'طلبات الصالة فقط هي التي ترتبط بطاولة.' },

  item_not_found: { en: 'This item is no longer on the menu.', ar: 'هذا الصنف لم يعد في القائمة.' },
  item_unavailable: { en: 'This item is sold out. Mark it available again to sell it.', ar: 'هذا الصنف غير متوفر حالياً. أعد تفعيله ليُباع.' },
  size_not_found: { en: 'Choose one of the sizes this item is sold in.', ar: 'اختر أحد الأحجام المتاحة لهذا الصنف.' },
  invalid_qty: { en: 'Enter a valid quantity.', ar: 'أدخل كمية صحيحة.' },
  modifier_not_found: { en: 'One of the chosen options does not belong to this item.', ar: 'أحد الخيارات المحددة لا يخص هذا الصنف.' },
  modifier_min: { en: 'A required choice is missing. Complete the options.', ar: 'هناك خيار إلزامي لم يُحدد. أكمل الخيارات.' },
  modifier_max: { en: 'Too many options chosen in one group.', ar: 'عدد الخيارات المحددة في إحدى المجموعات أكثر من المسموح.' },
  line_not_found: { en: 'This line is no longer on the order.', ar: 'هذا الصنف لم يعد ضمن الطلب.' },
  line_already_sent: { en: 'This line was already sent to the kitchen. Void it instead.', ar: 'أُرسل هذا الصنف إلى المطبخ. استخدم الإلغاء بدلاً من التعديل.' },
  line_already_void: { en: 'This line is already void.', ar: 'هذا الصنف ملغي مسبقاً.' },
  nothing_to_send: { en: 'Everything on this order was already sent.', ar: 'جميع أصناف هذا الطلب أُرسلت مسبقاً.' },

  invalid_discount: { en: 'Enter a discount between 0 and 100%, or an amount above zero.', ar: 'أدخل خصماً بين 0 و100% أو مبلغاً أكبر من صفر.' },
  discount_exceeds_subtotal: { en: 'The discount cannot be more than the bill.', ar: 'لا يمكن أن يتجاوز الخصم قيمة الفاتورة.' },
  no_discount: { en: 'This order has no discount.', ar: 'لا يوجد خصم على هذا الطلب.' },

  no_open_shift: { en: 'Open a shift before taking payment.', ar: 'افتح الوردية قبل تحصيل المبالغ.' },
  invalid_payment: { en: 'Enter a payment amount above zero.', ar: 'أدخل مبلغ دفع أكبر من صفر.' },
  invalid_tender: { en: 'Delivery-app settlement is only for orders placed through an app.', ar: 'التسوية عبر تطبيق التوصيل خاصة بالطلبات الواردة من التطبيقات.' },
  tender_exceeds_balance: { en: 'A card or app payment cannot be more than the balance due.', ar: 'لا يمكن أن يتجاوز الدفع بالبطاقة أو التطبيق المبلغ المتبقي.' },
  underpaid: { en: 'The payments do not cover the total yet.', ar: 'المبالغ المدفوعة لا تغطي الإجمالي بعد.' },
  insufficient_drawer_cash: { en: 'There is not enough cash in the drawer.', ar: 'النقد في الدرج لا يكفي.' },

  invalid_split: { en: 'Choose the lines to move and leave at least one on the original bill.', ar: 'اختر الأصناف المراد نقلها واترك صنفاً واحداً على الأقل في الفاتورة الأصلية.' },
  invalid_split_qty: { en: 'The quantity to move is more than the line holds.', ar: 'الكمية المراد نقلها أكبر من كمية الصنف.' },
  discount_blocks_split: { en: 'Remove the amount discount before splitting the bill.', ar: 'أزل خصم المبلغ قبل تقسيم الفاتورة.' },
  invalid_parts: { en: 'Enter how many guests share the bill (2 or more).', ar: 'أدخل عدد المشاركين في الفاتورة (اثنان فأكثر).' },
  same_order: { en: 'Choose two different orders to merge.', ar: 'اختر طلبين مختلفين للدمج.' },
  branch_mismatch: { en: 'Orders of different branches cannot be merged.', ar: 'لا يمكن دمج طلبات من فروع مختلفة.' },
  discount_blocks_merge: { en: 'Remove the discounts before merging, then apply one to the merged bill.', ar: 'أزل الخصومات قبل الدمج ثم طبّق الخصم على الفاتورة المدمجة.' },

  ticket_not_found: { en: 'This ticket is no longer on the board.', ar: 'هذه التذكرة لم تعد على الشاشة.' },
  nothing_to_start: { en: 'This ticket was already started.', ar: 'بدأ تحضير هذه التذكرة مسبقاً.' },
  nothing_to_bump: { en: 'This ticket is already ready.', ar: 'هذه التذكرة جاهزة مسبقاً.' },
  nothing_to_recall: { en: 'Nothing on this ticket is ready to recall.', ar: 'لا يوجد في هذه التذكرة ما يمكن استرجاعه.' },
  nothing_to_serve: { en: 'Nothing on this ticket is ready to serve.', ar: 'لا يوجد في هذه التذكرة ما هو جاهز للتقديم.' },
  invalid_transition: { en: 'This line cannot move to that status from where it is.', ar: 'لا يمكن نقل هذا الصنف إلى تلك الحالة من حالته الحالية.' },

  shift_already_open: { en: 'A shift is already open in this branch. Close it first.', ar: 'توجد وردية مفتوحة في هذا الفرع. أغلقها أولاً.' },
  shift_not_found: { en: 'This shift does not exist.', ar: 'هذه الوردية غير موجودة.' },
  shift_not_open: { en: 'This shift is already closed.', ar: 'هذه الوردية مغلقة.' },
  invalid_kind: { en: 'Choose cash drop, pay-in or pay-out.', ar: 'اختر نوع الحركة: إيداع أو إضافة نقدية أو صرف.' },
  invalid_amount: { en: 'Enter a valid amount.', ar: 'أدخل مبلغاً صحيحاً.' },
  open_orders: { en: 'Orders are still open. Settle them first, or ask a manager to close the shift anyway.', ar: 'ما زالت هناك طلبات مفتوحة. سوِّها أولاً أو اطلب من المدير إغلاق الوردية.' },

  category_not_found: { en: 'This category does not exist.', ar: 'هذه الفئة غير موجودة.' },
  name_required: { en: 'Enter a name.', ar: 'أدخل الاسم.' },
  invalid_price: { en: 'Enter a valid price.', ar: 'أدخل سعراً صحيحاً.' },
  invalid_sizes: { en: 'Each size needs a name and a price, and sizes must be different.', ar: 'يلزم لكل حجم اسم وسعر، ولا يجوز تكرار الأحجام.' },
  modifier_group_not_found: { en: 'This modifier group does not exist.', ar: 'مجموعة الإضافات هذه غير موجودة.' },
  invalid_station: { en: 'Choose the hot kitchen or the barista station.', ar: 'اختر المطبخ الساخن أو محطة الباريستا.' },
  invalid_prep_minutes: { en: 'Enter a preparation time between 0 and 240 minutes.', ar: 'أدخل مدة تحضير بين 0 و240 دقيقة.' },
  invalid_min_max: { en: 'Check the minimum and maximum number of choices.', ar: 'راجع الحد الأدنى والأقصى لعدد الخيارات.' },
  invalid_options: { en: 'Add at least one option, each with a name.', ar: 'أضف خياراً واحداً على الأقل ولكل خيار اسم.' },

  ingredient_not_found: { en: 'This ingredient does not exist.', ar: 'هذه المادة الخام غير موجودة.' },
  duplicate_ingredient: { en: 'An ingredient with this name already exists.', ar: 'توجد مادة خام بهذا الاسم مسبقاً.' },
  invalid_unit: { en: 'Choose grams, millilitres or pieces.', ar: 'اختر الوحدة: غرام أو مليلتر أو حبة.' },
  invalid_category: { en: 'Choose a category.', ar: 'اختر الفئة.' },
  supplier_required: { en: 'Enter the supplier name.', ar: 'أدخل اسم المورّد.' },
  invoice_no_required: { en: 'Enter the supplier invoice number.', ar: 'أدخل رقم فاتورة المورّد.' },
  duplicate_invoice: { en: 'This supplier invoice was already recorded.', ar: 'سُجلت فاتورة المورّد هذه مسبقاً.' },
  invalid_date: { en: 'Enter a valid date that is not in the future.', ar: 'أدخل تاريخاً صحيحاً لا يتجاوز اليوم.' },
  lines_required: { en: 'Add at least one line to the invoice.', ar: 'أضف بنداً واحداً على الأقل إلى الفاتورة.' },
  invalid_method: { en: 'Choose a payment method.', ar: 'اختر طريقة الدفع.' },
  invoice_not_found: { en: 'This invoice does not exist.', ar: 'هذه الفاتورة غير موجودة.' },
  exceeds_balance: { en: 'The payment is more than the amount still owed.', ar: 'المبلغ المدفوع أكبر من الرصيد المستحق.' },
  invalid_target: { en: 'Choose either an ingredient or a menu item.', ar: 'اختر مادة خام أو صنفاً من القائمة.' },
  no_recipe: { en: 'This item has no recipe yet. Add its recipe or log the ingredients.', ar: 'لا توجد وصفة لهذا الصنف بعد. أضف الوصفة أو سجّل المواد الخام مباشرة.' },
  invalid_reason: { en: 'Choose a wastage reason.', ar: 'اختر سبب الهدر.' },
  insufficient_stock: {
    en: 'That is more than the stock on record. Check the quantity, or ask the manager to run a stock count first.',
    ar: 'الكمية أكبر من المخزون المسجّل. راجع الكمية أو اطلب من المدير جرد المادة أولاً.',
  },

  document_not_found: { en: 'This document does not exist.', ar: 'هذا المستند غير موجود.' },
  invalid_type: { en: 'Choose a document type.', ar: 'اختر نوع المستند.' },
  title_required: { en: 'Enter a title.', ar: 'أدخل العنوان.' },
  number_required: { en: 'Enter the document number.', ar: 'أدخل رقم المستند.' },
  invalid_dates: { en: 'The expiry date must be after the issue date.', ar: 'يجب أن يكون تاريخ الانتهاء بعد تاريخ الإصدار.' },

  duplicate_branch: { en: 'A branch with this code already exists.', ar: 'يوجد فرع بهذا الرمز مسبقاً.' },
  invalid_branch_id: { en: 'Use a short code of capital letters, digits and hyphens.', ar: 'استخدم رمزاً قصيراً من أحرف لاتينية كبيرة وأرقام وشرطات.' },
  license_required: { en: 'Enter the municipal licence number.', ar: 'أدخل رقم الترخيص البلدي.' },
  invalid_tables: { en: 'Check the floor plan: each table needs a unique label, seats and a position on the map.', ar: 'راجع مخطط الصالة: يلزم لكل طاولة رمز فريد وعدد مقاعد وموضع داخل المخطط.' },
  branch_inactive: { en: 'This branch is inactive. Activate it first.', ar: 'هذا الفرع غير نشط. فعّله أولاً.' },
  branch_has_open_orders: { en: 'Settle the open orders of this branch before deactivating it.', ar: 'سوِّ الطلبات المفتوحة في هذا الفرع قبل تعطيله.' },
  branch_in_use: {
    en: 'This device is working in this branch. Switch to another branch before deactivating it.',
    ar: 'هذا الجهاز يعمل على هذا الفرع. انتقل إلى فرع آخر قبل تعطيله.',
  },
  invalid_commission: { en: 'Enter a commission between 0 and 60%.', ar: 'أدخل نسبة عمولة بين 0 و60%.' },
  memo_required: { en: 'Describe the expense.', ar: 'اكتب وصف المصروف.' },
};

/** Bilingual message of an error code returned by a restaurant action. */
export function errorMessage(code: RestaurantError): Msg {
  return RESTAURANT_ERRORS[code];
}
