/** Strings of the audit-log screen. Names of actions, record types and metadata keys live in `lib.ts`. */
import { defineMessages } from '@/core/i18n';
import type { Msg } from '@/core/types';
import type { QuickFilter } from './lib';

export const m = defineMessages({
  /* ---------------------------------- page ---------------------------------- */
  title: { en: 'Audit log', ar: 'سجل التدقيق' },
  subtitle: {
    en: 'Every sign-in, approval, posting and administrative change across the group, in the order it happened.',
    ar: 'كل تسجيل دخول واعتماد وترحيل مالي وتغيير إداري في المجموعة، بترتيب وقوعه.',
  },

  /* ------------------------------ integrity banner -------------------------- */
  /** `{entries}` is a counted noun from `countText`: "117 entries" / "117 قيداً". */
  chainVerified: {
    en: 'Chain verified — {entries}, hash-chained (SHA‑256)',
    ar: 'السلسلة سليمة — {entries}، مترابطة بتجزئة SHA‑256',
  },
  chainBroken: { en: 'Chain broken at entry no. {seq}', ar: 'السلسلة مكسورة عند القيد رقم {seq}' },
  chainBrokenBody: {
    en: 'Entry no. {seq} no longer matches its recorded hash or its link to the entry before it. From that point on the log may have been altered: do not rely on it until the cause is found.',
    ar: 'القيد رقم {seq} لم يعد يطابق التجزئة المسجّلة له أو ارتباطه بالقيد السابق. من هذه النقطة قد يكون السجل قد عُدّل، فلا تعتمد عليه حتى يُعرف السبب.',
  },
  chainEmpty: { en: 'The audit log is empty', ar: 'سجل التدقيق فارغ' },
  chainEmptyBody: {
    en: 'Entries appear here as soon as someone signs in or records a transaction.',
    ar: 'تظهر القيود هنا فور تسجيل أي دخول أو عملية.',
  },
  checking: { en: 'Verifying the hash chain…', ar: 'جارٍ التحقق من سلسلة التجزئة…' },
  lastEntry: { en: 'Last entry no. {seq}, hash', ar: 'آخر قيد رقم {seq}، تجزئته' },
  checkedAt: { en: 'Checked at {time}.', ar: 'تم التحقق الساعة {time}.' },
  /** `{segments}` is a counted noun too: "2 archive segments" / "مقطعَي أرشيف". */
  archiveVerified: {
    en: 'This includes {entries} in {segments} kept on this device, verified link by link with the live log.',
    ar: 'يشمل ذلك {entries} في {segments} على هذا الجهاز، وقد تم التحقق منها حلقةً حلقة مع السجل الحي.',
  },
  archiveNote: {
    en: 'Older entries were archived; the retained chain starts at entry no. {seq} and continues from its recorded anchor.',
    ar: 'أُرشفت القيود الأقدم؛ تبدأ السلسلة المحفوظة من القيد رقم {seq} وتستمر من نقطة الارتكاز المسجّلة.',
  },
  appendOnly: {
    en: 'Entries are append-only: nothing on this screen, or anywhere in the system, can edit or delete one. Each entry stores the SHA‑256 hash of the entry before it, so any change to history breaks the chain and is reported here.',
    ar: 'القيود تُضاف فقط: لا شيء في هذه الشاشة أو في النظام يستطيع تعديل قيد أو حذفه. يحفظ كل قيد تجزئة SHA‑256 للقيد السابق له، فأي تغيير في السجل يكسر السلسلة ويظهر هنا.',
  },
  verifyNow: { en: 'Verify now', ar: 'تحقّق الآن' },
  verifiedToast: { en: 'Chain verified: {entries}, none altered', ar: 'السلسلة سليمة: {entries} دون أي تغيير' },
  brokenToast: { en: 'Chain broken at entry no. {seq}', ar: 'السلسلة مكسورة عند القيد رقم {seq}' },

  /* --------------------------------- archive -------------------------------- */
  archiveTitle: { en: 'Older entries are in the archive', ar: 'القيود الأقدم محفوظة في الأرشيف' },
  archiveBody: {
    en: 'The log below starts at entry no. {seq}. {entries} recorded before it (no. {from} to {to}) are kept in the archive on this device.',
    ar: 'يبدأ السجل أدناه من القيد رقم {seq}. أما {entries} المسجّلة قبله (من رقم {from} إلى {to}) فمحفوظة في الأرشيف على هذا الجهاز.',
  },
  archiveLoad: { en: 'Show archived entries', ar: 'عرض القيود المؤرشفة' },
  archiveLoadedTitle: { en: 'Archived entries are shown', ar: 'القيود المؤرشفة معروضة' },
  archiveLoadedBody: {
    en: 'The log, the filters and the CSV export now cover the whole history: {entries} from the archive plus the live log.',
    ar: 'يشمل السجل وعوامل التصفية وتصدير CSV الآن التاريخ كاملاً: {entries} من الأرشيف إضافةً إلى السجل الحي.',
  },
  archiveHide: { en: 'Hide archived entries', ar: 'إخفاء القيود المؤرشفة' },
  archiveErrorTitle: { en: 'The archive could not be read', ar: 'تعذّرت قراءة الأرشيف' },
  archiveErrorBody: {
    en: 'An archive segment is missing from this device or cannot be read. Run "Verify now" to see which entry is affected, then try again.',
    ar: 'أحد مقاطع الأرشيف مفقود من هذا الجهاز أو تتعذّر قراءته. اضغط «تحقّق الآن» لمعرفة القيد المتأثر ثم أعد المحاولة.',
  },
  archiveRetry: { en: 'Try again', ar: 'إعادة المحاولة' },
  activityArchiveNote: {
    en: 'The live log starts on {date}; earlier days of this period are in the archive. Show the archived entries to count them here.',
    ar: 'يبدأ السجل الحي بتاريخ {date}، والأيام الأسبق من هذه الفترة في الأرشيف. اعرض القيود المؤرشفة لاحتسابها هنا.',
  },

  /* --------------------------------- filters -------------------------------- */
  quickFilters: { en: 'Quick filters', ar: 'عوامل التصفية السريعة' },
  searchAudit: { en: 'Search summary, record or user', ar: 'ابحث في الوصف أو السجل أو المستخدم' },
  allDepartments: { en: 'All departments', ar: 'كل الأقسام' },
  allActions: { en: 'All action types', ar: 'كل أنواع الإجراءات' },
  anyUser: { en: 'Any user', ar: 'أي مستخدم' },
  filterDepartment: { en: 'Filter by department', ar: 'تصفية حسب القسم' },
  filterAction: { en: 'Filter by action type', ar: 'تصفية حسب نوع الإجراء' },
  filterActor: { en: 'Filter by user', ar: 'تصفية حسب المستخدم' },
  filterFrom: { en: 'From date', ar: 'من تاريخ' },
  filterTo: { en: 'To date', ar: 'إلى تاريخ' },
  clearFilters: { en: 'Clear filters', ar: 'مسح عوامل التصفية' },
  showing: { en: 'Showing {shown} of {entries}', ar: 'يُعرض {shown} من أصل {entries}' },
  dateRangeInvalid: { en: 'The "from" date is after the "to" date.', ar: 'تاريخ البداية بعد تاريخ النهاية.' },
  noMatchTitle: { en: 'No entries match these filters', ar: 'لا توجد قيود مطابقة لعوامل التصفية' },
  noMatchBody: { en: 'Change the filters or clear them to see the whole log.', ar: 'غيّر عوامل التصفية أو امسحها لعرض السجل كاملاً.' },
  noUserMatch: { en: 'No user matches', ar: 'لا يوجد مستخدم مطابق' },

  /* ---------------------------------- table --------------------------------- */
  tableCaption: { en: 'Audit entries, newest first', ar: 'قيود التدقيق، الأحدث أولاً' },
  timeOman: { en: 'Time (Oman)', ar: 'الوقت (عُمان)' },
  actor: { en: 'User', ar: 'المستخدم' },
  department: { en: 'Department', ar: 'القسم' },
  action: { en: 'Action', ar: 'الإجراء' },
  record: { en: 'Record', ar: 'السجل' },
  summary: { en: 'Summary', ar: 'الوصف' },
  seq: { en: 'Seq. no.', ar: 'التسلسل' },

  /* ------------------------------- entry drawer ----------------------------- */
  entryTitle: { en: 'Audit entry no. {seq}', ar: 'قيد التدقيق رقم {seq}' },
  entryReadOnly: { en: 'Read-only record. It cannot be edited or deleted.', ar: 'سجل للقراءة فقط، لا يمكن تعديله أو حذفه.' },
  entryNotFoundTitle: { en: 'Entry not found', ar: 'القيد غير موجود' },
  entryNotFoundBody: { en: 'Entry no. {seq} is not in the audit trail.', ar: 'القيد رقم {seq} غير موجود في سجل التدقيق.' },
  entryNotFoundRange: {
    en: 'The log on screen runs from entry no. {first} to no. {last}.',
    ar: 'السجل المعروض يبدأ بالقيد رقم {first} وينتهي بالقيد رقم {last}.',
  },
  what: { en: 'What happened', ar: 'ما حدث' },
  who: { en: 'Who and where', ar: 'من وأين' },
  recordedAt: { en: 'Recorded at (Oman time)', ar: 'وقت التسجيل (توقيت عُمان)' },
  recordedUtc: { en: 'Timestamp (UTC)', ar: 'الطابع الزمني (UTC)' },
  recordType: { en: 'Record type', ar: 'نوع السجل' },
  recordId: { en: 'Record no.', ar: 'رقم السجل' },
  summaryEn: { en: 'Summary (English)', ar: 'الوصف (إنجليزي)' },
  summaryAr: { en: 'Summary (Arabic)', ar: 'الوصف (عربي)' },
  employeeId: { en: 'Employee ID', ar: 'الرقم الوظيفي' },
  nameAr: { en: 'Name (Arabic)', ar: 'الاسم (عربي)' },
  nameEn: { en: 'Name (English)', ar: 'الاسم (إنجليزي)' },
  roleAtTime: { en: 'Role at the time', ar: 'الدور وقت الإجراء' },
  openUserFile: { en: 'Open user file', ar: 'فتح ملف المستخدم' },
  showUserEntries: { en: 'Show this user’s entries', ar: 'عرض قيود هذا المستخدم' },
  openInLedger: { en: 'Find in the group ledger', ar: 'البحث في دفتر المجموعة' },
  metadata: { en: 'Recorded details', ar: 'التفاصيل المسجّلة' },
  metadataNote: {
    en: 'Values are shown exactly as recorded. Amounts are stored in baisa (1,000 baisa = 1 OMR); the rial amount beside them is a reading aid.',
    ar: 'تُعرض القيم كما سُجّلت تماماً. المبالغ محفوظة بالبيسة (1,000 بيسة = ريال عُماني واحد)، والمبلغ بالريال بجانبها للتوضيح.',
  },
  noMetadata: { en: 'No extra details were recorded with this entry.', ar: 'لم تُسجّل تفاصيل إضافية مع هذا القيد.' },
  chain: { en: 'Position in the chain', ar: 'الموقع في السلسلة' },
  chainPosition: { en: 'Entry {position} of {entries} in the retained chain', ar: 'القيد {position} من أصل {entries} في السلسلة المحفوظة' },
  hash: { en: 'Hash of this entry (SHA‑256)', ar: 'تجزئة هذا القيد (SHA‑256)' },
  prevHash: { en: 'Hash of the previous entry', ar: 'تجزئة القيد السابق' },
  prevIsGenesis: { en: 'First entry of the chain: it links to the genesis value.', ar: 'أول قيد في السلسلة: يرتبط بقيمة البداية.' },
  prevIsAnchor: { en: 'First retained entry: it links to the archive anchor.', ar: 'أول قيد محفوظ: يرتبط بنقطة ارتكاز الأرشيف.' },
  linkOk: { en: 'Hash and link verified', ar: 'التجزئة والارتباط سليمان' },
  linkBroken: { en: 'Hash or link does not match', ar: 'التجزئة أو الارتباط غير مطابق' },
  copyHash: { en: 'Copy hash', ar: 'نسخ التجزئة' },
  previousEntry: { en: 'Previous entry in the chain', ar: 'القيد السابق في السلسلة' },
  nextEntry: { en: 'Next entry in the chain', ar: 'القيد التالي في السلسلة' },
  yes: { en: 'Yes', ar: 'نعم' },
  no: { en: 'No', ar: 'لا' },
  emptyValue: { en: 'Empty', ar: 'فارغ' },

  /* ----------------------------- activity summary --------------------------- */
  activityTitle: { en: 'Activity summary', ar: 'ملخص النشاط' },
  activitySubtitle: {
    en: 'The last 14 days across the whole log. The filters above do not change it.',
    ar: 'آخر 14 يوماً من السجل كاملاً، ولا تتأثر بعوامل التصفية أعلاه.',
  },
  perDayTitle: { en: 'Entries per day by department', ar: 'القيود اليومية حسب القسم' },
  perDaySubtitle: { en: '{from} to {to}, Oman time', ar: 'من {from} إلى {to} بتوقيت عُمان' },
  perDayAria: { en: 'Stacked bars: audit entries per day for the last 14 days, by department', ar: 'أعمدة متراكمة: قيود التدقيق اليومية لآخر 14 يوماً حسب القسم' },
  day: { en: 'Day', ar: 'اليوم' },
  entriesTotal: { en: 'Total', ar: 'الإجمالي' },
  mostActive: { en: 'Most active users', ar: 'المستخدمون الأكثر نشاطاً' },
  mostActiveSubtitle: { en: 'Entries recorded in the last 14 days', ar: 'القيود المسجّلة خلال آخر 14 يوماً' },
  mostActiveEmpty: { en: 'No signed-in user recorded an entry in the last 14 days.', ar: 'لم يسجّل أي مستخدم قيداً خلال آخر 14 يوماً.' },
  filterToUser: { en: 'Show entries of {name}', ar: 'عرض قيود {name}' },

  /* ----------------------------------- CSV ---------------------------------- */
  csvTimeUtc: { en: 'Time (UTC)', ar: 'الوقت (UTC)' },
  csvMeta: { en: 'Details', ar: 'التفاصيل' },
  csvPrevHash: { en: 'Previous hash', ar: 'التجزئة السابقة' },
  csvHash: { en: 'Hash', ar: 'التجزئة' },
  csvRole: { en: 'Role', ar: 'الدور' },
});

export const QUICK_LABELS: Record<QuickFilter, Msg> = {
  all: { en: 'All entries', ar: 'كل القيود' },
  signins: { en: 'Sign-ins', ar: 'تسجيلات الدخول' },
  failed: { en: 'Failed sign-ins', ar: 'الدخول الفاشل' },
  approvals: { en: 'Approvals', ar: 'الاعتمادات' },
  voids: { en: 'Voids & discounts', ar: 'الإلغاءات والخصومات' },
  user_admin: { en: 'User administration', ar: 'إدارة المستخدمين' },
  money: { en: 'Money postings', ar: 'الترحيلات المالية' },
};
