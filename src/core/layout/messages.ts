/** Strings of the workspace shell (and the few the gateway screens share with it). */
import { defineMessages, translate } from '../i18n';
import type { WorkspaceMeta } from '../sectors';
import type { Lang } from '../types';

export const m = defineMessages({
  skipToContent: { en: 'Skip to content', ar: 'انتقل إلى المحتوى' },
  navigation: { en: '{department} navigation', ar: 'قائمة {department}' },
  openNav: { en: 'Open navigation menu', ar: 'فتح قائمة التنقل' },
  closeNav: { en: 'Close navigation menu', ar: 'إغلاق قائمة التنقل' },
  collapseNav: { en: 'Collapse sidebar', ar: 'طيّ الشريط الجانبي' },
  expandNav: { en: 'Expand sidebar', ar: 'توسيع الشريط الجانبي' },
  signedInAs: { en: 'Signed in as {name}, {role}', ar: 'تسجيل الدخول باسم {name}، {role}' },

  /** The group portal's name where the full one does not fit (phone top bar). */
  portalShort: { en: 'Executive portal', ar: 'الإدارة التنفيذية' },

  sectorOne: { en: 'Sector {a}', ar: 'القطاع {a}' },
  sectorTwo: { en: 'Sectors {a} & {b}', ar: 'القطاعان {a} و {b}' },

  switchSector: { en: 'Switch sector', ar: 'تبديل القطاع' },
  switchSectorHint: { en: 'You stay signed in as {name}.', ar: 'ستبقى مسجّلاً باسم {name}.' },
  current: { en: 'Current', ar: 'الحالي' },

  accountMenu: { en: 'Account menu', ar: 'قائمة الحساب' },
  employeeId: { en: 'Employee ID', ar: 'رقم الموظف' },
  switchUser: { en: 'Switch user', ar: 'تبديل المستخدم' },
  resetDemo: { en: 'Reset demo data', ar: 'إعادة ضبط البيانات التجريبية' },
  resetDemoTitle: { en: 'Reset demo data?', ar: 'إعادة ضبط البيانات التجريبية؟' },
  resetDemoMessage: {
    en: 'Everything entered on this device is erased and the demo starts again from its original data. You will be signed out.',
    ar: 'سيُحذف كل ما أُدخل على هذا الجهاز وتعود النسخة التجريبية إلى بياناتها الأصلية، وسيُسجَّل خروجك.',
  },

  accessDeniedText: {
    en: 'You are signed in as {role}. If you need this page, ask your department manager.',
    ar: 'أنت مسجّل بدور «{role}». إن كنت تحتاج إلى هذه الصفحة فراجع مدير القسم.',
  },
  backHome: { en: 'Back to home', ar: 'العودة إلى الرئيسية' },
  backToSectors: { en: 'Back to sector selection', ar: 'العودة لاختيار القطاع' },
  notFoundTitle: { en: 'Page not found', ar: 'الصفحة غير موجودة' },
  notFoundInWorkspace: {
    en: 'This address does not match any page in {department}.',
    ar: 'هذا العنوان لا يطابق أي صفحة في {department}.',
  },
  errorTitle: { en: 'Something went wrong', ar: 'حدث خطأ غير متوقع' },
  errorText: {
    en: 'This page could not be displayed. Reload it to try again. Data you already saved is not affected.',
    ar: 'تعذّر عرض هذه الصفحة. أعد تحميلها للمحاولة مجدداً. البيانات التي حفظتها لم تتأثر.',
  },
  reload: { en: 'Reload page', ar: 'إعادة تحميل الصفحة' },

  storageFullTitle: { en: 'This device has run out of storage space.', ar: 'مساحة التخزين على هذا الجهاز ممتلئة.' },
  storageFullText: {
    en: 'New entries are kept only while this window stays open. Tell the group administrator before you close it.',
    ar: 'الإدخالات الجديدة محفوظة ما دامت هذه النافذة مفتوحة فقط. أبلغ مدير النظام قبل إغلاقها.',
  },
  writeConflictTitle: { en: 'Your last action was not saved.', ar: 'لم يُحفظ آخر إجراء قمت به.' },
  writeConflictText: {
    en: 'Another window changed the same records at that moment. The screen now shows the current figures: please do it again.',
    ar: 'غيّرت نافذة أخرى السجلات نفسها في اللحظة ذاتها. تعرض الشاشة الآن الأرقام الحالية، فأعد تنفيذ الإجراء من فضلك.',
  },
  storageOffTitle: { en: 'This browser is not saving data.', ar: 'هذا المتصفح لا يحفظ البيانات.' },
  storageOffText: {
    en: 'It is a private window or storage is switched off, so nothing entered here will survive a reload.',
    ar: 'النافذة خاصة أو التخزين معطَّل، ولن يبقى أي إدخال بعد إعادة تحميل الصفحة.',
  },
  errorDetails: { en: 'Technical details', ar: 'التفاصيل التقنية' },
  // System-status pill at the foot of the sidebar.
  statusSaved: { en: 'All data saved on this device', ar: 'كل البيانات محفوظة على هذا الجهاز' },
  statusFull: { en: 'Storage full: not saving', ar: 'التخزين ممتلئ: لا يتم الحفظ' },
  statusOff: { en: 'Not saving on this device', ar: 'لا يتم الحفظ على هذا الجهاز' },
  // Server mode.
  statusServer: { en: 'All data saved on the office server', ar: 'كل البيانات محفوظة على خادم المكتب' },
  statusOffline: { en: 'Server not connected: not saving', ar: 'الخادم غير متصل: لا يتم الحفظ' },
  storageOfflineTitle: { en: 'Not connected to the office server.', ar: 'لا يوجد اتصال بخادم المكتب.' },
  storageOfflineText: {
    en: 'Changes are not being saved. The screen reconnects by itself; check that the server computer is on.',
    ar: 'لا يتم حفظ التغييرات. ستُعيد الشاشة الاتصال تلقائياً؛ تأكد من تشغيل جهاز الخادم.',
  },
});

/** "Sector S13" / "Sectors S42 & S63" — empty for the group portal, which has no activity code. */
export function sectorCodesLabel(workspace: Pick<WorkspaceMeta, 'codes'>, lang: Lang): string {
  const [a, b] = workspace.codes;
  if (!a) return '';
  return b ? translate(m.sectorTwo, lang, { a, b }) : translate(m.sectorOne, lang, { a });
}

/**
 * The name a workspace goes by in running text and tight chrome: the short
 * department name for the sectors, the portal's full name for the group.
 */
export function workspaceLabel(workspace: Pick<WorkspaceMeta, 'id' | 'name' | 'shortName'>, lang: Lang): string {
  return translate(workspace.id === 'group' ? workspace.name : workspace.shortName, lang);
}
