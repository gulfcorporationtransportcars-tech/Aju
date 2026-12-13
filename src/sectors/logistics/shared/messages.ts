/**
 * Interface strings that more than one logistics module shows: the wording
 * around a route, a delay, a day and the renewal of a document. Domain
 * vocabulary (statuses, document types, error messages) stays in
 * `data/messages.ts`.
 */
import { defineMessages } from '@/core/i18n';

export const sharedMessages = defineMessages({
  to: { en: 'to', ar: 'إلى' },
  routeFromTo: { en: '{from} to {to}', ar: 'من {from} إلى {to}' },
  delayedBy: { en: 'Delayed {time}', ar: 'متأخرة {time}' },

  dayToday: { en: 'today', ar: 'اليوم' },
  dayTomorrow: { en: 'tomorrow', ar: 'غداً' },
  dayYesterday: { en: 'yesterday', ar: 'أمس' },

  cannotDispatchVehicle: { en: 'Cannot be dispatched', ar: 'لا يمكن إرسالها' },
  cannotDispatchDriver: { en: 'Cannot be dispatched', ar: 'لا يمكن تكليفه برحلة' },

  /* ------------------------------ renew a document ----------------------------- */
  renew: { en: 'Renew', ar: 'تجديد' },
  renewTitle: { en: 'Renew {document}', ar: 'تجديد {document}' },
  issueTitle: { en: 'Record {document}', ar: 'تسجيل {document}' },
  renewCurrent: { en: 'Current expiry', ar: 'الانتهاء الحالي' },
  renewNumber: { en: 'Document number', ar: 'رقم الوثيقة' },
  renewNumberHint: { en: 'Leave it as it is when the number did not change.', ar: 'اتركه كما هو إذا لم يتغيّر الرقم.' },
  renewIssue: { en: 'Issue date', ar: 'تاريخ الإصدار' },
  renewExpiry: { en: 'New expiry date', ar: 'تاريخ الانتهاء الجديد' },
  firstExpiry: { en: 'Expiry date', ar: 'تاريخ الانتهاء' },
  renewExpiryRequired: { en: 'Enter the new expiry date.', ar: 'أدخل تاريخ الانتهاء الجديد.' },
  renewIssueRequired: { en: 'Enter the issue date.', ar: 'أدخل تاريخ الإصدار.' },
  renewPastNote: {
    en: 'This date has already passed, so the document will still show as expired.',
    ar: 'هذا التاريخ مضى بالفعل، وستبقى الوثيقة ظاهرة كمنتهية.',
  },
  renewNoIssueDate: {
    en: 'Driver documents are recorded with their expiry date only.',
    ar: 'تُسجَّل وثائق السائقين بتاريخ انتهائها فقط.',
  },
  renewed: { en: '{document} renewed until {date}', ar: 'تم تجديد {document} حتى {date}' },
  issued: { en: '{document} recorded, valid until {date}', ar: 'تم تسجيل {document}، سارية حتى {date}' },
  renewedDispatchable: { en: '{holder} can be dispatched again.', ar: 'أصبح إرسال {holder} ممكناً من جديد.' },
});
