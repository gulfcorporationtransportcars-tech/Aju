/** Strings of the kitchen & barista display. Shared vocabulary comes from the sector's `messages.ts`. */
import { defineMessages, type Msg } from '@/core/i18n';
import type { Station } from '@/sectors/restaurant/data';
import type { StationView } from './board';

export const m = defineMessages({
  pageTitle: { en: 'Kitchen display', ar: 'شاشة المطبخ' },
  allStations: { en: 'All stations', ar: 'كل المحطات' },
  stationSwitch: { en: 'Station', ar: 'المحطة' },
  kitchenShort: { en: 'Kitchen', ar: 'المطبخ' },
  baristaShort: { en: 'Barista', ar: 'الباريستا' },
  allShort: { en: 'All', ar: 'الكل' },
  openTickets: { en: 'Open tickets: {n}', ar: 'التذاكر المفتوحة: {n}' },
  openTicketsDelayed: { en: 'Open tickets: {n}, delayed: {late}', ar: 'التذاكر المفتوحة: {n}، المتأخرة: {late}' },

  // Counters and figures
  counters: { en: 'Tickets by state', ar: 'التذاكر حسب الحالة' },
  avgPrep: { en: 'Average prep today', ar: 'متوسط التحضير اليوم' },
  avgPrepNone: { en: 'No ticket completed yet today', ar: 'لم تُنجز أي تذكرة اليوم بعد' },
  avgPrepCount: { en: 'Tickets completed: {n}', ar: 'التذاكر المنجزة: {n}' },

  // Sound
  enableSound: { en: 'Enable sound', ar: 'تشغيل الصوت' },
  soundOn: { en: 'Sound on', ar: 'الصوت مفعّل' },
  soundWaiting: { en: 'Tap to start sound', ar: 'المس لبدء الصوت' },
  soundUnsupported: { en: 'No sound on this browser', ar: 'المتصفح لا يدعم الصوت' },
  soundOnHint: { en: 'Chimes are on. Tap to switch them off.', ar: 'التنبيهات الصوتية مفعّلة. المس لإيقافها.' },
  soundOffHint: {
    en: 'Play a chime when a ticket arrives and an alert when one is delayed.',
    ar: 'تنبيه صوتي عند وصول تذكرة جديدة، وتنبيه آخر عند تأخر تذكرة.',
  },
  soundBlockedTitle: { en: 'Sound is on, but the browser is waiting for a tap', ar: 'الصوت مفعّل، لكن المتصفح ينتظر لمسة منك' },
  soundBlockedBody: {
    en: 'Browsers stay silent until the screen is touched once. Tap anywhere, or use the button, and the chimes will play.',
    ar: 'لا يُصدر المتصفح أي صوت قبل لمس الشاشة مرة واحدة. المس أي مكان أو استخدم الزر لتعمل التنبيهات.',
  },
  startSound: { en: 'Start sound', ar: 'بدء الصوت' },
  testChime: { en: 'Test chime', ar: 'تجربة التنبيه' },
  testChimeHint: { en: 'Plays the new-ticket chime, then the delay alert.', ar: 'يُشغّل تنبيه التذكرة الجديدة ثم تنبيه التأخير.' },
  soundFailed: {
    en: 'The browser did not allow sound. Check that the device is not muted and try again.',
    ar: 'لم يسمح المتصفح بتشغيل الصوت. تأكد من أن الجهاز غير مكتوم ثم حاول مجدداً.',
  },
  testPlayed: { en: 'New-ticket chime, then the delay alert', ar: 'تنبيه التذكرة الجديدة ثم تنبيه التأخير' },

  // Lanes and panes
  panes: { en: 'Board sections', ar: 'أقسام الشاشة' },
  inProgress: { en: 'In progress', ar: 'قيد العمل' },
  readyLane: { en: 'Ready for pickup', ar: 'جاهز للاستلام' },
  readyLaneShort: { en: 'Ready', ar: 'جاهز' },
  readyEmpty: { en: 'Nothing is waiting for pickup', ar: 'لا شيء بانتظار الاستلام' },
  readyEmptyHint: { en: 'Bumped tickets wait here until they are handed over.', ar: 'تنتظر هنا التذاكر الجاهزة إلى أن تُسلَّم.' },
  emptyTitle: { en: 'No tickets. All caught up.', ar: 'لا توجد تذاكر. أنجزتم كل الطلبات.' },
  emptyBody: {
    en: 'New orders appear here the moment they are sent from the point of sale.',
    ar: 'تظهر الطلبات الجديدة هنا فور إرسالها من نقطة البيع.',
  },
  emptyActiveTitle: { en: 'Nothing left to prepare', ar: 'لا يوجد ما يُحضَّر الآن' },
  emptyActiveBody: { en: 'Ready tickets are waiting to be handed over.', ar: 'التذاكر الجاهزة بانتظار التسليم.' },
  openPos: { en: 'Open point of sale', ar: 'فتح نقطة البيع' },

  // All day
  allDay: { en: 'All day', ar: 'إجمالي المطلوب' },
  allDayHint: { en: 'Portions still to prepare, across all tickets', ar: 'الكميات التي لم تُجهَّز بعد في جميع التذاكر' },
  allDayEmpty: { en: 'Nothing to prepare right now', ar: 'لا يوجد ما يُحضَّر الآن' },
  allDayTotal: { en: 'Total portions', ar: 'إجمالي الحصص' },
  allDayStarted: { en: 'Started', ar: 'بدأ تحضيره' },
  showAllDay: { en: 'Show the all-day totals', ar: 'إظهار إجمالي المطلوب' },
  hideAllDay: { en: 'Hide the all-day totals', ar: 'إخفاء إجمالي المطلوب' },

  // Ticket
  ticketLabel: { en: 'Ticket {no}, {state}', ar: 'التذكرة {no}، {state}' },
  target: { en: 'Target {n} min', ar: 'المستهدف {n} د' },
  overBy: { en: 'Over by', ar: 'تأخير' },
  madeIn: { en: 'Made in', ar: 'مدة التحضير' },
  waiting: { en: 'Waiting', ar: 'بانتظار الاستلام' },
  elapsedLabel: { en: 'Time since the ticket was sent', ar: 'الوقت منذ إرسال التذكرة' },
  waitingLabel: { en: 'Time waiting for pickup', ar: 'مدة انتظار الاستلام' },
  table: { en: 'Table', ar: 'طاولة' },
  takenBy: { en: 'Order taken by', ar: 'أخذ الطلب' },
  splitBills: { en: 'Split across {n} bills', ar: 'موزّعة على {n} فواتير' },
  splitTwoBills: { en: 'Split across 2 bills', ar: 'موزّعة على فاتورتين' },
  linesList: { en: 'Items of ticket {no}', ar: 'أصناف التذكرة {no}' },
  kitchenNote: { en: 'Kitchen note', ar: 'ملاحظة للمطبخ' },
  lineReady: { en: 'Ready', ar: 'جاهز' },
  lineServed: { en: 'Served', ar: 'قُدِّم' },
  lineCancelled: { en: 'Cancelled', ar: 'أُلغي' },
  markLineReady: { en: 'Mark this item ready', ar: 'تحديد الصنف جاهزاً' },
  undoLineReady: { en: 'Put this item back to preparing', ar: 'إعادة الصنف إلى التحضير' },
  start: { en: 'Start', ar: 'بدء التحضير' },
  bump: { en: 'Bump', ar: 'جاهز' },
  served: { en: 'Served', ar: 'تم التقديم' },
  handedOver: { en: 'Handed over', ar: 'تم التسليم' },
  recall: { en: 'Recall', ar: 'استرجاع' },
  cancelledTitle: { en: 'Order cancelled', ar: 'أُلغي الطلب' },
  cancelledBody: { en: 'Stop preparing this ticket.', ar: 'أوقفوا تحضير هذه التذكرة.' },
  clearNotice: { en: 'Clear from screen', ar: 'إزالة من الشاشة' },
  viewOnly: { en: 'View only. This ticket is worked by {station}.', ar: 'للعرض فقط. تُحضَّر هذه التذكرة في {station}.' },
  servedNotice: { en: 'Ticket {no} handed over', ar: 'سُلّمت التذكرة {no}' },
  undo: { en: 'Undo', ar: 'تراجع' },
  soldOutButton: { en: 'Sold out', ar: 'غير المتوفر' },
  soldOutCount: { en: '{n} sold out', ar: 'غير المتوفر: {n}' },
  soldOutTitle: { en: 'Sold-out items', ar: 'الأصناف غير المتوفرة' },
  soldOutHint: {
    en: 'Switch off a dish or a drink the moment it runs out: the till stops selling it at once. Switch it back on when it is in again.',
    ar: 'أوقف الطبق أو المشروب فور نفاده فيتوقف بيعه في نقطة البيع فوراً، وأعد تشغيله عند توفره.',
  },
  soldOutSearch: { en: 'Search the menu', ar: 'ابحث في القائمة' },
  soldOutNone: { en: 'Nothing matches the search.', ar: 'لا شيء يطابق البحث.' },
  available: { en: 'Available', ar: 'متوفر' },
  markedSoldOut: { en: '{name} is sold out on the till', ar: '{name} غير متوفر الآن في نقطة البيع' },
  markedAvailable: { en: '{name} is back on the till', ar: 'عاد {name} إلى نقطة البيع' },
  availabilityAria: { en: '{name} available', ar: '{name} متوفر' },
});

export const STATION_SHORT_LABELS: Record<StationView, Msg> = {
  kitchen: m.kitchenShort,
  barista: m.baristaShort,
  all: m.allShort,
};

/** How a station is named inside a sentence ("worked by the hot kitchen"). */
export const STATION_IN_SENTENCE: Record<Station, Msg> = {
  kitchen: { en: 'the hot kitchen', ar: 'المطبخ الساخن' },
  barista: { en: 'the barista station', ar: 'محطة الباريستا' },
};
