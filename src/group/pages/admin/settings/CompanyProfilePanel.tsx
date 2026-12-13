/** Company & regulatory profile (read-only, from `@/core/company`) with the document letterhead preview. */
import { Building2, Lock, MapPin } from 'lucide-react';
import { BRANCHES, COMPANY } from '@/core/company';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Badge, KeyValue, Panel } from '@/core/ui';
import { LetterheadPreview } from './LetterheadPreview';
import { m } from './messages';

export function CompanyProfilePanel() {
  const { tr, L } = useI18n();
  const code = (value: string) => <span className="num">{value}</span>;

  return (
    <Panel
      id="company"
      title={tr(m.companyTitle)}
      subtitle={tr(m.companySubtitle)}
      actions={
        <Badge tone="neutral" icon={Lock}>
          {tr(m.readOnly)}
        </Badge>
      }
    >
      <div className="grid gap-x-8 gap-y-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
        <div className="min-w-0" data-testid="company-profile">
          <KeyValue
            items={[
              {
                label: tr(m.legalNameAr),
                value: (
                  <span lang="ar" dir="rtl" className="inline-block">
                    {COMPANY.name_ar}
                  </span>
                ),
              },
              {
                label: tr(m.legalNameEn),
                value: (
                  <span lang="en" dir="ltr" className="inline-block">
                    {COMPANY.name_en}
                  </span>
                ),
              },
              { label: tr(m.legalType), value: L(COMPANY, 'legalType') },
              { label: tr(m.country), value: L(COMPANY, 'country') },
              { label: tr(m.cr), value: code(COMPANY.cr) },
              { label: tr(m.tin), value: code(COMPANY.tin) },
              { label: tr(m.headOffice), value: L(COMPANY.hq, 'address') },
              {
                label: tr(m.postal),
                value: (
                  <span className="inline-flex flex-wrap gap-x-4">
                    <span>
                      {tr(m.poBox)} {code(COMPANY.hq.poBox)}
                    </span>
                    <span>
                      {tr(m.postalCode)} {code(COMPANY.hq.postalCode)}
                    </span>
                  </span>
                ),
              },
              { label: tr(common.phone), value: code(COMPANY.phone) },
              { label: tr(common.email), value: <span className="num break-all whitespace-normal">{COMPANY.email}</span> },
            ]}
          />

          <h3 className="mt-6 mb-3 text-sm font-semibold text-ink">{tr(m.branches)}</h3>
          <ul className="flex flex-col gap-3">
            {BRANCHES.map((branch) => {
              const Icon = branch.isHeadOffice ? Building2 : MapPin;
              const registrations = [
                branch.license ? { label: tr(m.branchLicence), value: code(branch.license) } : null,
                branch.poa ? { label: tr(m.branchPoa), value: code(branch.poa) } : null,
                branch.activityCode ? { label: tr(m.branchActivity), value: code(branch.activityCode) } : null,
              ].filter((item) => item !== null);
              return (
                <li key={branch.id} className="rounded-lg border border-line p-3.5" data-testid={`branch-${branch.id}`}>
                  <div className="flex items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-ink">
                      <Icon className="size-4.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="text-sm font-semibold text-ink">{L(branch)}</p>
                        <Badge tone={branch.isHeadOffice ? 'accent' : 'neutral'} size="sm">
                          {tr(branch.isHeadOffice ? m.headOfficeBadge : m.branchBadge)}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[13px] text-ink-2">{L(branch, 'address')}</p>
                      {registrations.length > 0 ? <KeyValue className="mt-3" columns={3} dense items={registrations} /> : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <LetterheadPreview />
      </div>
    </Panel>
  );
}
