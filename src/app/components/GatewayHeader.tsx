/**
 * Top bar of the screens outside a workspace (sector selection, department
 * login, page not found): brand mark + company name, the live Oman date and
 * time, the language toggle and the theme switch. Frosted and sticky.
 */
import { Link } from 'react-router-dom';
import { COMPANY } from '@/core/company';
import { defineMessages, useI18n } from '@/core/i18n';
import { DemoBadge } from '@/core/layout/DemoBadge';
import { useMediaQuery } from '@/core/lib/hooks';
import { CompanyWordmark, LanguageToggle, LiveClock, ThemeToggle } from '@/core/ui';

const m = defineMessages({
  home: { en: '{company}: sector selection', ar: '{company}: اختيار القطاع' },
});

export interface GatewayHeaderProps {
  /** Make the brand a link back to the sector selection (every screen but the selection itself). */
  linkHome?: boolean;
}

export function GatewayHeader({ linkHome = false }: GatewayHeaderProps) {
  const { tr, L } = useI18n();
  const wide = useMediaQuery('(min-width: 768px)');
  return (
    <header className="glass no-print sticky top-0 z-30 border-b border-line">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-h-16 min-w-0 flex-1 items-center">
          {linkHome ? (
            <Link to="/" aria-label={tr(m.home, { company: L(COMPANY, 'shortName') })} className="flex min-w-0 rounded-md">
              <CompanyWordmark compact />
            </Link>
          ) : (
            <CompanyWordmark compact />
          )}
          <DemoBadge className="ms-3" />
        </div>
        {wide ? <LiveClock className="me-3" /> : null}
        <div className="flex shrink-0 items-center gap-1">
          <LanguageToggle />
          <ThemeToggle />
        </div>
        {/* On phones the full date and time take their own line under the brand. */}
        {wide ? null : (
          <div className="flex w-full border-t border-line py-2">
            <LiveClock className="text-[12.5px]" />
          </div>
        )}
      </div>
    </header>
  );
}
