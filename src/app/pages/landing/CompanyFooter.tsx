/** Landing footer: legal identity, the two premises and contact details — all from the company profile. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BRANCHES, COMPANY } from '@/core/company';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';

const m = defineMessages({
  companyDetails: { en: 'Company details', ar: 'بيانات الشركة' },
  licence: { en: 'Municipal licence', ar: 'الترخيص البلدي' },
  contact: { en: 'Contact', ar: 'التواصل' },
  executivePortal: { en: 'Group executive portal', ar: 'بوابة الإدارة التنفيذية' },
});

/**
 * "Head Office — Sur" → "Head Office": the address under the heading already
 * names the place, so the heading keeps only what kind of premises it is.
 */
const premisesName = (branchName: string) => branchName.split(/\s+[—–]\s+/)[0] ?? branchName;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <dt className="text-ink-3">{label}</dt>
      <dd className="text-ink-2">{children}</dd>
    </div>
  );
}

export function CompanyFooter() {
  const { tr, L } = useI18n();
  return (
    <footer className="border-t border-line bg-surface/60">
      <div className="mx-auto w-full max-w-7xl px-4 pt-10 pb-8 sm:px-6 lg:px-8">
        <h2 className="sr-only">{tr(m.companyDetails)}</h2>
        <div className="grid gap-x-10 gap-y-8 text-[13px] leading-6 text-ink-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.15fr_1.4fr_0.95fr]">
          <section>
            <h3 className="micro-label mb-2 text-accent-ink">{L(COMPANY)}</h3>
            <p className="mt-1">{L(COMPANY, 'legalType')}</p>
            <dl className="mt-1">
              <Fact label={tr(common.crNo)}>
                <span className="num">{COMPANY.cr}</span>
              </Fact>
              <Fact label={tr(common.tinNo)}>
                <span className="num">{COMPANY.tin}</span>
              </Fact>
            </dl>
          </section>

          {BRANCHES.map((branch) => (
            <section key={branch.id}>
              <h3 className="micro-label mb-2 text-pretty text-ink-2">{premisesName(L(branch))}</h3>
              <p className="mt-1 text-balance">{L(branch, 'address')}</p>
              {branch.license ? (
                <dl className="mt-1">
                  <Fact label={tr(m.licence)}>
                    <span className="num">{branch.license}</span>
                  </Fact>
                </dl>
              ) : null}
            </section>
          ))}

          <section>
            <h3 className="micro-label mb-2 text-ink-2">{tr(m.contact)}</h3>
            <dl className="mt-1">
              <Fact label={tr(common.phone)}>
                <a href={`tel:${COMPANY.phone.replace(/\s+/g, '')}`} className="num rounded-sm underline-offset-4 hover:underline">
                  {COMPANY.phone}
                </a>
              </Fact>
              <Fact label={tr(common.email)}>
                <a href={`mailto:${COMPANY.email}`} className="num rounded-sm underline-offset-4 hover:underline">
                  {COMPANY.email}
                </a>
              </Fact>
            </dl>
          </section>
        </div>

        <p className="mt-10 flex border-t border-line pt-5 text-[13px]">
          <Link
            to="/login/group"
            data-testid="executive-portal-link"
            className="rounded-sm font-medium text-accent-ink underline-offset-4 transition-colors hover:text-ink hover:underline"
          >
            {tr(m.executivePortal)}
          </Link>
        </p>
      </div>
    </footer>
  );
}
