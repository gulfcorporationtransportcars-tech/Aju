/**
 * Settings: the company's regulatory profile and letterhead (read-only), tax
 * settings, currency and fiscal-year reference, language and appearance, and
 * — while the platform runs in demo mode — the demo data tools.
 */
import { DEMO_MODE } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { PageHeader } from '@/core/ui';
import { CompanyProfilePanel } from './CompanyProfilePanel';
import { DemoDataPanel } from './DemoDataPanel';
import { m } from './messages';
import { AppearancePanel, CurrencyPanel, FiscalYearPanel } from './ReferencePanels';
import { TaxPanel } from './TaxPanel';

export default function SettingsPage() {
  const { tr } = useI18n();
  useDocumentTitle(tr(m.title));

  return (
    <>
      <PageHeader title={tr(m.title)} subtitle={tr(m.subtitle)} />
      <div className="flex flex-col gap-5">
        <CompanyProfilePanel />
        <TaxPanel />
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <CurrencyPanel />
          <FiscalYearPanel />
        </div>
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <AppearancePanel />
          {DEMO_MODE ? <DemoDataPanel /> : null}
        </div>
      </div>
    </>
  );
}
