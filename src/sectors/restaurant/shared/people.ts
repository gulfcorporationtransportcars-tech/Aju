/**
 * People and counted nouns as every café screen writes them. One definition, so a cashier's name, a
 * "3 receipts" / "3 إيصالات" count and a printed signer read the same on the till, the registers and the paper.
 */
import { findUser } from '@/core/auth';
import type { Lang } from '@/core/types';

/** A person's name in both languages (as printed on paper, or searched in either language). */
export interface BiName {
  en: string;
  ar: string;
}

/** Name of an employee in both languages; the employee id (or "—") when the person is no longer on the staff list. */
export function staffBi(employeeId: string | undefined): BiName {
  const user = findUser(employeeId);
  if (user) return { en: user.name_en, ar: user.name_ar };
  return { en: employeeId || '—', ar: employeeId || '—' };
}

/** Name of an employee in the interface language; the employee id when the person is no longer on the staff list. */
export function staffName(employeeId: string | undefined, lang: Lang): string {
  const name = staffBi(employeeId);
  return (lang === 'ar' ? name.ar || name.en : name.en || name.ar) || '—';
}

/** A counted noun in both languages: English singular / plural, Arabic one / two / 3–10 / 11 and above. */
export interface CountForms {
  en: readonly [one: string, other: string];
  ar: readonly [one: string, two: string, few: string, many: string];
}

/** A counted noun with the right plural: "1 receipt", "3 receipts" / "إيصال واحد", "3 إيصالات", "12 إيصالاً". */
export function countText(n: number, forms: CountForms, lang: Lang): string {
  const count = Math.abs(Math.round(n));
  let template: string;
  if (lang === 'ar') {
    const tail = count % 100;
    template = count === 1 ? forms.ar[0] : count === 2 ? forms.ar[1] : count === 0 || (tail >= 3 && tail <= 10) ? forms.ar[2] : forms.ar[3];
  } else {
    template = count === 1 ? forms.en[0] : forms.en[1];
  }
  return template.replace('{n}', new Intl.NumberFormat('en-US').format(count));
}
