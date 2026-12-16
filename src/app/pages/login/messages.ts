/** Strings of the department sign-in screen. */
import type { LoginError } from '@/core/auth';
import { defineMessages, type Msg } from '@/core/i18n';
import type { Lang } from '@/core/types';

export const m = defineMessages({
  switchHint: {
    en: 'Sign in to use this window as someone else. Other windows stay as they are.',
    ar: 'سجّل الدخول لاستخدام هذه النافذة بحساب آخر، وتبقى النوافذ الأخرى كما هي.',
  },
  signInTo: { en: 'Sign in to {department}', ar: 'تسجيل الدخول إلى {department}' },
  executivePortal: { en: 'the executive portal', ar: 'بوابة الإدارة التنفيذية' },

  method: { en: 'Sign-in method', ar: 'طريقة تسجيل الدخول' },
  tabPin: { en: 'Fast PIN', ar: 'الرمز السريع' },
  tabPassword: { en: 'Password', ar: 'كلمة المرور' },
  pinPrompt: { en: 'Enter your 4-digit PIN', ar: 'أدخل رمزك السريع المكوّن من 4 أرقام' },

  identifier: { en: 'Employee ID or email', ar: 'رقم الموظف أو البريد الإلكتروني' },
  password: { en: 'Password', ar: 'كلمة المرور' },
  showPassword: { en: 'Show password', ar: 'إظهار كلمة المرور' },
  hidePassword: { en: 'Hide password', ar: 'إخفاء كلمة المرور' },

  lockedLead: { en: 'Too many failed attempts. Try again in', ar: 'محاولات فاشلة كثيرة. حاول مجدداً بعد' },

  demoTitle: { en: 'Demo accounts', ar: 'حسابات تجريبية' },
  demoHintPassword: { en: 'Choose an account to fill in the sign-in form.', ar: 'اختر حساباً لتعبئة نموذج تسجيل الدخول.' },
  demoHintPin: {
    en: 'Enter an account’s PIN on the pad, or choose the account to sign in with its password.',
    ar: 'أدخل الرمز السريع لأحد الحسابات على لوحة الأرقام، أو اختر الحساب للدخول بكلمة المرور.',
  },
  useAccount: { en: 'Use this account', ar: 'استخدم هذا الحساب' },
  employeeId: { en: 'Employee ID', ar: 'رقم الموظف' },
  pin: { en: 'PIN', ar: 'الرمز السريع' },
  everyDepartment: { en: 'Signs in to every department', ar: 'يدخل إلى جميع الأقسام' },
});

/** What went wrong, and what to do about it, for every sign-in error code. */
export const LOGIN_ERRORS: Record<Exclude<LoginError, 'locked'>, Msg> = {
  invalid_credentials: {
    en: 'The Employee ID, email or password is incorrect. Check them and try again.',
    ar: 'رقم الموظف أو البريد الإلكتروني أو كلمة المرور غير صحيحة. تحقق منها ثم حاول مجدداً.',
  },
  wrong_department: {
    en: 'This account belongs to another department. Go back and choose your own department.',
    ar: 'هذا الحساب تابع لقسم آخر. ارجع واختر القسم الخاص بك.',
  },
  inactive: {
    en: 'This account has been deactivated. Ask the group administrator to reactivate it.',
    ar: 'تم تعطيل هذا الحساب. اطلب من مدير المجموعة إعادة تفعيله.',
  },
  pin_not_enabled: {
    en: 'PIN sign-in is not available for this department. Sign in with your Employee ID and password.',
    ar: 'الدخول بالرمز السريع غير متاح في هذا القسم. سجّل الدخول برقم الموظف وكلمة المرور.',
  },
  network: {
    en: 'The office server did not answer. Check that this computer is on the office network, then try again.',
    ar: 'لم يستجب خادم المكتب. تأكد من اتصال هذا الجهاز بشبكة المكتب، ثم حاول مجدداً.',
  },
};

/** The PIN pad has no identifier to get wrong, so its "invalid" message speaks about the PIN. */
export const INVALID_PIN: Msg = {
  en: 'This PIN is not recognised. Try again, or use your password.',
  ar: 'هذا الرمز غير معروف. أدخله مجدداً، أو سجّل الدخول بكلمة المرور.',
};

/** "1 second" / "42 seconds" — with the Arabic number agreement (ثانية واحدة، ثانيتين، 5 ثوانٍ، 42 ثانية). */
export function secondsText(seconds: number, lang: Lang): string {
  const n = Math.max(0, Math.ceil(seconds));
  if (lang === 'en') return n === 1 ? '1 second' : `${n} seconds`;
  if (n === 1) return 'ثانية واحدة';
  if (n === 2) return 'ثانيتين';
  if (n >= 3 && n <= 10) return `${n} ثوانٍ`;
  return `${n} ثانية`;
}
