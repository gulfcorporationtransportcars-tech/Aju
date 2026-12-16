/**
 * Settings: the company's regulatory profile and letterhead (read-only), tax
 * settings, currency and fiscal-year reference, language and appearance, and
 * — while the platform runs in demo mode — the demo data tools.
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { DEMO_MODE } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { isServerMode } from '@/core/server/mode';
import { PageHeader } from '@/core/ui';
import { scrollToInPage } from '@/group/shared/scroll';
import { CompanyProfilePanel } from './CompanyProfilePanel';
import { DemoDataPanel } from './DemoDataPanel';
import { m } from './messages';
import { AppearancePanel, CurrencyPanel, FiscalYearPanel } from './ReferencePanels';
import { ServerPanel } from './ServerPanel';
import { TaxPanel } from './TaxPanel';

/** What a reader does to move the page themselves; following a panel stops there. */
const TAKE_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export default function SettingsPage() {
  const { tr } = useI18n();
  useDocumentTitle(tr(m.title));

  // A link to one panel (`settings#tax` from the VAT summary) opens the page on that panel.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash.length < 2) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!target) return;
    const show = () => scrollToInPage(target);
    show();
    // The panels above settle their height a moment after the first paint (the letterhead preview scales to
    // fit): keep the panel in place until they have, or until the reader takes over.
    const panels = target.parentElement;
    if (!panels || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(show);
    for (const panel of Array.from(panels.children)) observer.observe(panel);
    const stop = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      for (const type of TAKE_OVER) window.removeEventListener(type, stop, true);
    };
    const timer = window.setTimeout(stop, 1500);
    for (const type of TAKE_OVER) window.addEventListener(type, stop, true);
    return stop;
  }, [hash]);

  return (
    <>
      <PageHeader title={tr(m.title)} subtitle={tr(m.subtitle)} />
      <div className="flex flex-col gap-5">
        <CompanyProfilePanel />
        {isServerMode() ? <ServerPanel /> : null}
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
