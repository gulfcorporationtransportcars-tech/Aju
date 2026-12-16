/**
 * First run of a production office server (an empty data folder): the owner confirms the company details and
 * creates their own account. Nothing else exists yet: no sample data, no demo sign-ins. Submitting signs the owner
 * in (`POST /api/setup`, accepted only while the server has no user) and opens the Group Executive Portal, where
 * the other accounts are added.
 *
 * Shown by `main.tsx` before the app, on a store that keeps nothing (only the language and the theme are kept on
 * this computer).
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { Building2, Check, CircleDashed, ShieldCheck, UserRoundCog } from 'lucide-react';
import { isWeakPassword, MIN_PASSWORD_LENGTH } from '@/core/auth';
import { COMPANY } from '@/core/company';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useDocumentTitle } from '@/core/lib/hooks';
import { serverSetup, ServerError } from '@/core/server/api';
import { applyDocumentSettings, useSettings } from '@/core/settings';
import { Alert, Button, cn, Field, Input } from '@/core/ui';
import { GatewayHeader } from '../components/GatewayHeader';

const m = defineMessages({
  title: { en: 'Set up the office server', ar: 'إعداد خادم المكتب' },
  lead: {
    en: 'This is the first start of the office server. Confirm the company details and create the owner account. Everyone else is added afterwards, from the Group Executive Portal.',
    ar: 'هذا أول تشغيل لخادم المكتب. أكّد بيانات الشركة وأنشئ حساب المالك. يُضاف بقية الموظفين بعد ذلك من بوابة المجموعة التنفيذية.',
  },
  company: { en: 'Company details', ar: 'بيانات الشركة' },
  companyHint: { en: 'Printed on every invoice, receipt and letterhead.', ar: 'تُطبع على كل فاتورة وإيصال وترويسة.' },
  nameEn: { en: 'Company name (English)', ar: 'اسم الشركة (بالإنجليزية)' },
  nameAr: { en: 'Company name (Arabic)', ar: 'اسم الشركة (بالعربية)' },
  cr: { en: 'Commercial Registration (C.R.)', ar: 'السجل التجاري' },
  tin: { en: 'Tax Identification Number (TIN)', ar: 'الرقم الضريبي' },
  owner: { en: 'Owner account', ar: 'حساب المالك' },
  ownerHint: {
    en: 'The Group Owner / Super-Admin: signs in to every department and manages the accounts.',
    ar: 'مالك المجموعة / المدير العام: يدخل إلى جميع الأقسام ويدير الحسابات.',
  },
  ownerNameEn: { en: 'Full name (English)', ar: 'الاسم الكامل (بالإنجليزية)' },
  ownerNameAr: { en: 'Full name (Arabic)', ar: 'الاسم الكامل (بالعربية)' },
  employeeId: { en: 'Employee ID', ar: 'الرقم الوظيفي' },
  employeeIdHint: { en: 'Letters, digits and hyphens, for example DH-0001.', ar: 'أحرف وأرقام وشرطة، مثل DH-0001.' },
  email: { en: 'Email', ar: 'البريد الإلكتروني' },
  password: { en: 'Password', ar: 'كلمة المرور' },
  confirm: { en: 'Confirm password', ar: 'تأكيد كلمة المرور' },
  pin: { en: 'Approval PIN', ar: 'رمز الاعتماد' },
  pinHint: { en: '4 digits, to approve discounts, voids and overrides in any department.', ar: '4 أرقام، لاعتماد الخصومات والإلغاءات والاستثناءات في أي قسم.' },
  ruleLength: { en: 'At least {n} characters', ar: '{n} أحرف على الأقل' },
  ruleLetter: { en: 'At least one letter', ar: 'حرف واحد على الأقل' },
  ruleDigit: { en: 'At least one digit', ar: 'رقم واحد على الأقل' },
  rules: { en: 'Password rules', ar: 'شروط كلمة المرور' },
  submit: { en: 'Create the owner account and start', ar: 'إنشاء حساب المالك والبدء' },
  mismatch: { en: 'The two passwords are not the same.', ar: 'كلمتا المرور غير متطابقتين.' },
  weak: {
    en: 'Use at least {n} characters, with at least one letter and one digit.',
    ar: 'استخدم {n} أحرف على الأقل، منها حرف ورقم على الأقل.',
  },
  pinFormat: { en: 'The PIN must be exactly 4 digits.', ar: 'يجب أن يتكوّن الرمز من 4 أرقام بالضبط.' },
  employeeIdFormat: { en: 'Use letters, digits and hyphens, for example DH-0001.', ar: 'استخدم الأحرف والأرقام والشرطة، مثل DH-0001.' },
  emailFormat: { en: 'Enter a valid email address, for example owner@company.om.', ar: 'أدخل بريداً إلكترونياً صحيحاً، مثل owner@company.om.' },
  bothNames: { en: 'Enter the name in both Arabic and English.', ar: 'أدخل الاسم بالعربية والإنجليزية.' },
  companyRequired: { en: 'Fill in every company detail.', ar: 'املأ جميع بيانات الشركة.' },
  alreadySetUp: {
    en: 'This server has just been set up from another computer. The page will open the sign-in screen.',
    ar: 'تم إعداد هذا الخادم للتو من جهاز آخر. ستنتقل الصفحة إلى شاشة تسجيل الدخول.',
  },
  failed: { en: 'The office server did not accept the details. Check them and try again.', ar: 'لم يقبل خادم المكتب البيانات. تحقق منها وحاول مجدداً.' },
});

type FieldName = 'companyNameEn' | 'companyNameAr' | 'cr' | 'tin' | 'nameEn' | 'nameAr' | 'employeeId' | 'email' | 'password' | 'confirm' | 'pin';
type Values = Record<FieldName, string>;

const EMPLOYEE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What is wrong with the form, field by field (empty: ready to send). */
function problems(values: Values): Partial<Record<FieldName, keyof typeof m>> {
  const out: Partial<Record<FieldName, keyof typeof m>> = {};
  for (const field of ['companyNameEn', 'companyNameAr', 'cr', 'tin'] as const) if (!values[field].trim()) out[field] = 'companyRequired';
  if (!values.nameEn.trim()) out.nameEn = 'bothNames';
  if (!values.nameAr.trim()) out.nameAr = 'bothNames';
  if (!EMPLOYEE_ID.test(values.employeeId.trim())) out.employeeId = 'employeeIdFormat';
  if (!EMAIL.test(values.email.trim())) out.email = 'emailFormat';
  if (isWeakPassword(values.password, true)) out.password = 'weak';
  if (values.confirm !== values.password) out.confirm = 'mismatch';
  if (!/^\d{4}$/.test(values.pin)) out.pin = 'pinFormat';
  return out;
}

/** The server's refusal, as the field it concerns and its message. */
function refusalOf(error: unknown): { field: FieldName | null; message: keyof typeof m | 'network' } {
  if (!(error instanceof ServerError) || error.status === 0 || error.status >= 500) return { field: null, message: 'network' };
  switch (error.code) {
    case 'already_set_up':
      return { field: null, message: 'alreadySetUp' };
    case 'invalid_employee_id':
      return { field: 'employeeId', message: 'employeeIdFormat' };
    case 'invalid_email':
      return { field: 'email', message: 'emailFormat' };
    case 'invalid_name':
      return { field: 'nameEn', message: 'bothNames' };
    case 'weak_password':
      return { field: 'password', message: 'weak' };
    case 'invalid_pin':
      return { field: 'pin', message: 'pinFormat' };
    case 'invalid_company':
      return { field: null, message: 'companyRequired' };
    default:
      return { field: null, message: 'failed' };
  }
}

function DocumentSettings() {
  const lang = useSettings((s) => s.lang);
  const theme = useSettings((s) => s.theme);
  useEffect(() => applyDocumentSettings(lang, theme), [lang, theme]);
  return null;
}

export function FirstRunSetup() {
  return (
    <BrowserRouter>
      <DocumentSettings />
      <SetupScreen />
    </BrowserRouter>
  );
}

function Section({ icon: Icon, title, hint, children }: { icon: typeof Building2; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="border-t border-line px-6 py-5 first:border-t-0 sm:px-7">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink" aria-hidden="true">
          <Icon className="size-[18px]" strokeWidth={1.7} />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
          <p className="mt-0.5 text-sm text-ink-3">{hint}</p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function SetupScreen() {
  const { tr } = useI18n();
  useDocumentTitle(tr(m.title));
  const [values, setValues] = useState<Values>(() => ({
    companyNameEn: COMPANY.name_en,
    companyNameAr: COMPANY.name_ar,
    cr: COMPANY.cr,
    tin: COMPANY.tin,
    nameEn: '',
    nameAr: '',
    employeeId: 'DH-0001',
    email: '',
    password: '',
    confirm: '',
    pin: '',
  }));
  const [touched, setTouched] = useState<ReadonlySet<FieldName>>(() => new Set());
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ field: FieldName | null; message: keyof typeof m | 'network' } | null>(null);
  const invalid = useMemo(() => problems(values), [values]);

  const set = (field: FieldName, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setTouched((current) => (current.has(field) ? current : new Set(current).add(field)));
    if (refusal && (refusal.field === field || refusal.field === null)) setRefusal(null);
  };
  const messageOf = (key: keyof typeof m | 'network') => (key === 'network' ? tr(common.serverNoAnswer) : tr(m[key], { n: MIN_PASSWORD_LENGTH }));
  const errorOf = (field: FieldName): string | undefined => {
    if (refusal?.field === field) return messageOf(refusal.message);
    const problem = touched.has(field) ? invalid[field] : undefined;
    return problem ? messageOf(problem) : undefined;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (Object.keys(invalid).length) {
      setTouched(new Set(Object.keys(values) as FieldName[]));
      return;
    }
    setPending(true);
    setRefusal(null);
    try {
      await serverSetup({
        company: { name_en: values.companyNameEn.trim(), name_ar: values.companyNameAr.trim(), cr: values.cr.trim(), tin: values.tin.trim() },
        owner: {
          employeeId: values.employeeId.trim(),
          email: values.email.trim(),
          name_en: values.nameEn.trim(),
          name_ar: values.nameAr.trim(),
          password: values.password,
          pin: values.pin,
        },
      });
      // Signed in as the owner: load the app on the server's data, in the Group Executive Portal.
      window.location.assign('/group');
    } catch (error) {
      const next = refusalOf(error);
      setPending(false);
      setRefusal(next);
      if (next.message === 'alreadySetUp') window.setTimeout(() => window.location.assign('/'), 2500);
    }
  };

  const rules = [
    { ok: values.password.length >= MIN_PASSWORD_LENGTH, label: tr(m.ruleLength, { n: MIN_PASSWORD_LENGTH }) },
    { ok: /\p{L}/u.test(values.password), label: tr(m.ruleLetter) },
    { ok: /\d/.test(values.password), label: tr(m.ruleDigit) },
  ];
  const formRefusal = refusal && refusal.field === null ? messageOf(refusal.message) : null;

  const input = (field: FieldName, props: { ltr?: boolean; type?: string; autoComplete?: string; inputMode?: 'numeric' | 'email'; maxLength?: number } = {}) => (
    <Input
      data-testid={`setup-${field}`}
      name={field}
      value={values[field]}
      onChange={(event) => set(field, field === 'pin' ? event.target.value.replace(/\D/g, '').slice(0, 4) : event.target.value)}
      onBlur={() => setTouched((current) => (current.has(field) ? current : new Set(current).add(field)))}
      ltr={props.ltr}
      type={props.type}
      autoComplete={props.autoComplete ?? 'off'}
      inputMode={props.inputMode}
      maxLength={props.maxLength}
      spellCheck={false}
      inputSize="lg"
    />
  );

  return (
    <div data-sector="group" className="relative isolate flex min-h-dvh flex-col bg-canvas text-ink">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[36rem] bg-[radial-gradient(52rem_24rem_at_30%_-4rem,rgb(197_165_103/0.13),transparent_70%)] rtl:bg-[radial-gradient(52rem_24rem_at_70%_-4rem,rgb(197_165_103/0.13),transparent_70%)]"
      />
      <GatewayHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-8 pb-14 sm:px-6">
        <p className="micro-label text-ink-3">{tr(m.owner)}</p>
        <h1 className="mt-2 font-display text-[1.75rem] leading-tight font-semibold text-ink">{tr(m.title)}</h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-2">{tr(m.lead)}</p>

        <form
          noValidate
          onSubmit={(event) => void submit(event)}
          data-testid="first-run-setup"
          className="relative mt-6 overflow-hidden rounded-xl border border-line bg-surface shadow-raised"
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/80 to-transparent" />
          {formRefusal ? (
            <div className="px-6 pt-5 sm:px-7" data-testid="setup-error">
              <Alert tone="bad">{formRefusal}</Alert>
            </div>
          ) : null}
          <Section icon={Building2} title={tr(m.company)} hint={tr(m.companyHint)}>
            <Field label={tr(m.nameEn)} required error={errorOf('companyNameEn')}>
              {input('companyNameEn', { ltr: true })}
            </Field>
            <Field label={tr(m.nameAr)} required error={errorOf('companyNameAr')}>
              {input('companyNameAr')}
            </Field>
            <Field label={tr(m.cr)} required error={errorOf('cr')}>
              {input('cr', { ltr: true })}
            </Field>
            <Field label={tr(m.tin)} required error={errorOf('tin')}>
              {input('tin', { ltr: true })}
            </Field>
          </Section>
          <Section icon={UserRoundCog} title={tr(m.owner)} hint={tr(m.ownerHint)}>
            <Field label={tr(m.ownerNameEn)} required error={errorOf('nameEn')}>
              {input('nameEn', { autoComplete: 'name' })}
            </Field>
            <Field label={tr(m.ownerNameAr)} required error={errorOf('nameAr')}>
              {input('nameAr')}
            </Field>
            <Field label={tr(m.employeeId)} required hint={tr(m.employeeIdHint)} error={errorOf('employeeId')}>
              {input('employeeId', { ltr: true, autoComplete: 'username' })}
            </Field>
            <Field label={tr(m.email)} required error={errorOf('email')}>
              {input('email', { ltr: true, type: 'email', inputMode: 'email', autoComplete: 'email' })}
            </Field>
            <Field label={tr(m.password)} required error={errorOf('password')}>
              {input('password', { ltr: true, type: 'password', autoComplete: 'new-password' })}
            </Field>
            <Field label={tr(m.confirm)} required error={errorOf('confirm')}>
              {input('confirm', { ltr: true, type: 'password', autoComplete: 'new-password' })}
            </Field>
            <ul aria-label={tr(m.rules)} className="flex flex-col gap-1 text-sm sm:col-span-2" data-testid="setup-password-rules">
              {rules.map((rule) => (
                <li key={rule.label} className={cn('flex items-center gap-2', rule.ok ? 'text-good' : 'text-ink-3')}>
                  {rule.ok ? <Check className="size-4" aria-hidden="true" /> : <CircleDashed className="size-4" aria-hidden="true" />}
                  <span className={rule.ok ? 'text-ink' : undefined}>{rule.label}</span>
                </li>
              ))}
            </ul>
            <Field label={tr(m.pin)} required hint={tr(m.pinHint)} error={errorOf('pin')}>
              {input('pin', { ltr: true, type: 'password', inputMode: 'numeric', maxLength: 4, autoComplete: 'off' })}
            </Field>
          </Section>
          <div className="flex justify-end border-t border-line px-6 py-5 sm:px-7">
            <Button type="submit" variant="primary" size="lg" icon={ShieldCheck} loading={pending} data-testid="setup-submit">
              {tr(m.submit)}
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}
