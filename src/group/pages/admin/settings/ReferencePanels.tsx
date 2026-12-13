/** Read-only reference panels (currency & precision, fiscal year) and the language & appearance toggles. */
import { Lock, Moon, Sun } from 'lucide-react';
import { COMPANY } from '@/core/company';
import { arabicDays, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { omr } from '@/core/money';
import { amountInWords } from '@/core/print';
import { useSettings } from '@/core/settings';
import type { Baisa, Lang, Theme } from '@/core/types';
import { Badge, Field, KeyValue, Money, Panel, ProgressBar, SegmentedControl } from '@/core/ui';
import { fiscalPosition } from './lib';
import { m } from './messages';

const ReadOnlyBadge = () => {
  const { tr } = useI18n();
  return (
    <Badge tone="neutral" icon={Lock}>
      {tr(m.readOnly)}
    </Badge>
  );
};

/** One whole amount, one with baisa, and one below a rial. */
const EXAMPLES: readonly Baisa[] = [omr(1234.5), omr(18.75), omr(0.05)];

export function CurrencyPanel() {
  const { tr, L, lang } = useI18n();
  const { currency } = COMPANY;
  return (
    <Panel id="currency" title={tr(m.currencyTitle)} subtitle={tr(m.currencySubtitle)} actions={<ReadOnlyBadge />}>
      <KeyValue
        items={[
          { label: tr(m.currency), value: L(currency) },
          {
            label: tr(m.currencyCode),
            value: (
              <span className="inline-flex gap-3">
                <span className="num">{currency.code}</span>
                <span lang="ar">{currency.symbol_ar}</span>
              </span>
            ),
          },
          { label: tr(m.decimals), value: tr(m.decimalsValue, { n: currency.decimals }) },
          { label: tr(m.subunit), value: tr(m.subunitValue) },
        ]}
      />
      <h3 className="mt-5 mb-2 text-sm font-semibold text-ink">{tr(m.examples)}</h3>
      <ul className="divide-y divide-line rounded-lg border border-line" data-testid="currency-examples">
        {EXAMPLES.map((value) => (
          <li key={value} className="flex flex-col gap-0.5 px-3.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
            <Money value={value} strong className="shrink-0 sm:w-36" />
            <span className="text-[13px] text-ink-2">{amountInWords(value, lang)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function FiscalYearPanel() {
  const { tr, lang, date, num, pct } = useI18n();
  const position = fiscalPosition(todayISO());
  const remaining =
    position.remainingDays === 0
      ? tr(m.closesToday)
      : lang === 'ar'
        ? arabicDays(position.remainingDays)
        : tr(position.remainingDays === 1 ? m.oneDay : m.daysCount, { n: num(position.remainingDays) });
  const elapsedPct = (position.elapsedDays / position.totalDays) * 100;

  return (
    <Panel id="fiscal-year" title={tr(m.fiscalTitle)} subtitle={tr(m.fiscalSubtitle)} actions={<ReadOnlyBadge />}>
      <div data-testid="fiscal-year">
        <KeyValue
          items={[
            { label: tr(m.fiscalPeriod), value: tr(m.fiscalPeriodValue) },
            { label: tr(m.currentFy), value: tr(m.fyLabel, { year: position.year }) },
            { label: tr(m.closeDate), value: <span className="tabular">{date(position.end, 'long')}</span> },
            { label: tr(m.daysRemaining), value: <span data-testid="fy-days-remaining">{remaining}</span> },
          ]}
        />
        <div className="mt-5">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="text-ink-2">{tr(m.dayOf, { day: num(position.elapsedDays), total: num(position.totalDays) })}</span>
            <span className="num font-medium text-ink">{pct(elapsedPct, 0)}</span>
          </div>
          <ProgressBar value={position.elapsedDays} max={position.totalDays} />
          <div className="mt-1 flex justify-between text-xs text-ink-3">
            <span className="tabular">{date(position.start, 'medium')}</span>
            <span className="tabular">{date(position.end, 'medium')}</span>
          </div>
        </div>
      </div>
    </Panel>
  );
}

export function AppearancePanel() {
  const { tr } = useI18n();
  const lang = useSettings((state) => state.lang);
  const theme = useSettings((state) => state.theme);
  const setLang = useSettings((state) => state.setLang);
  const setTheme = useSettings((state) => state.setTheme);

  return (
    <Panel id="appearance" title={tr(m.appearanceTitle)} subtitle={tr(m.appearanceSubtitle)}>
      <div className="flex flex-col gap-5">
        <Field label={tr(m.interfaceLanguage)} hint={tr(m.languageHint)}>
          <SegmentedControl<Lang>
            label={tr(m.interfaceLanguage)}
            value={lang}
            onChange={setLang}
            className="w-fit"
            options={[
              { value: 'ar', label: tr(m.arabic), testId: 'lang-ar' },
              { value: 'en', label: tr(m.english), testId: 'lang-en' },
            ]}
          />
        </Field>
        <Field label={tr(m.theme)} hint={tr(m.themeHint)}>
          <SegmentedControl<Theme>
            label={tr(m.theme)}
            value={theme}
            onChange={setTheme}
            className="w-fit"
            options={[
              { value: 'light', label: tr(m.themeLight), icon: Sun, testId: 'theme-light' },
              { value: 'dark', label: tr(m.themeDark), icon: Moon, testId: 'theme-dark' },
            ]}
          />
        </Field>
      </div>
    </Panel>
  );
}
