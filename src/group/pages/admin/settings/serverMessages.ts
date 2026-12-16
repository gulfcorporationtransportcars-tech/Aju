/** Strings of the office-server panel of the settings screen (server mode only). */
import { defineMessages } from '@/core/i18n';

export const sm = defineMessages({
  title: { en: 'Office server and backups', ar: 'خادم المكتب والنسخ الاحتياطية' },
  subtitle: {
    en: 'Every computer of the office works on the data kept on the server computer. It is backed up when the server starts and stops, and every day.',
    ar: 'تعمل جميع أجهزة المكتب على البيانات المحفوظة في جهاز الخادم. تُؤخذ منها نسخة احتياطية عند تشغيل الخادم وإيقافه وكل يوم.',
  },
  dataFolder: { en: 'Data folder on the server computer', ar: 'مجلد البيانات على جهاز الخادم' },
  backupFolder: { en: 'Backups folder', ar: 'مجلد النسخ الاحتياطية' },
  lastBackup: { en: 'Last backup', ar: 'آخر نسخة احتياطية' },
  never: { en: 'No backup yet', ar: 'لا توجد نسخة احتياطية بعد' },
  backupNow: { en: 'Back up now', ar: 'نسخ احتياطي الآن' },
  backedUp: { en: 'Backup made', ar: 'تم إنشاء النسخة الاحتياطية' },
  backupFailed: { en: 'The backup could not be made. Check the free space on the server computer.', ar: 'تعذّر إنشاء النسخة الاحتياطية. تحقق من المساحة المتاحة على جهاز الخادم.' },
  download: { en: 'Download backup', ar: 'تنزيل النسخة الاحتياطية' },
  loadFailed: { en: 'The backup details could not be read from the server.', ar: 'تعذّرت قراءة بيانات النسخ الاحتياطية من الخادم.' },
  lastError: { en: 'The last backup failed: {error}', ar: 'فشلت آخر نسخة احتياطية: {error}' },
  count: { en: '{n} backups kept', ar: 'عدد النسخ المحفوظة: {n}' },
  restoreHint: {
    en: 'To go back to a backup, stop the server and run Restore-Backup on the server computer. The current data is kept aside first.',
    ar: 'للرجوع إلى نسخة احتياطية، أوقف الخادم وشغّل Restore-Backup على جهاز الخادم. تُحفظ البيانات الحالية جانباً أولاً.',
  },
  kind_daily: { en: 'Daily', ar: 'يومية' },
  kind_start: { en: 'Server start', ar: 'تشغيل الخادم' },
  kind_stop: { en: 'Server stop', ar: 'إيقاف الخادم' },
  kind_manual: { en: 'Made by hand', ar: 'يدوية' },
});
