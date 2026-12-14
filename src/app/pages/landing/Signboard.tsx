/**
 * The company plaque — the one bold element of the front page. Like the
 * signboard over an Omani shopfront it always carries both scripts, whatever
 * the interface language: the English name, the commercial registration
 * plate on a gold hairline, and the Arabic name. It is a physical object, so
 * its layout is fixed left-to-right and never mirrors; the composition is
 * centred, so it reads the same in both directions.
 */
import { COMPANY } from '@/core/company';
import { defineMessages, useI18n } from '@/core/i18n';

const m = defineMessages({
  platform: { en: 'Enterprise operations platform', ar: 'منصة العمليات المؤسسية' },
});

const ENTRANCE =
  'motion-safe:transition-[opacity,translate] motion-safe:duration-700 motion-safe:ease-lux motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0';

export function Signboard() {
  const { tr } = useI18n();
  return (
    <div className={`relative flex flex-col items-center text-center ${ENTRANCE}`}>
      <p className="micro-label flex items-center gap-3 text-accent-ink">
        <span aria-hidden="true" className="h-px w-8 bg-gradient-to-r from-transparent to-accent/70 rtl:bg-gradient-to-l" />
        {tr(m.platform)}
        <span aria-hidden="true" className="h-px w-8 bg-gradient-to-l from-transparent to-accent/70 rtl:bg-gradient-to-r" />
      </p>
      <h1 dir="ltr" className="mt-6 flex w-full flex-col items-center gap-5 sm:mt-7 sm:gap-6">
        <span
          lang="en"
          className="font-display text-[clamp(2.25rem,7.4vw,4.75rem)] leading-[1.02] font-light tracking-[-0.03em] text-ink"
        >
          {COMPANY.name_en}
        </span>
        {/* The registration plate on a gold hairline between the two scripts. */}
        <span className="flex w-full max-w-xl items-center gap-4">
          <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-r from-transparent via-accent/50 to-accent/70" />
          <span className="inline-flex shrink-0 items-center gap-2.5 rounded-full border border-accent/45 bg-accent-soft px-4 py-1 font-sans text-[13px] font-medium text-ink-2 backdrop-blur-sm">
            <span lang="en" className="tracking-[0.08em] text-ink-3">
              C.R.
            </span>
            <span className="num text-[14px] font-semibold text-accent-ink">{COMPANY.cr}</span>
            <span lang="ar" dir="rtl" className="text-ink-3">
              س.ت
            </span>
          </span>
          <span aria-hidden="true" className="h-px flex-1 bg-gradient-to-l from-transparent via-accent/50 to-accent/70" />
        </span>
        <span lang="ar" dir="rtl" className="font-brand text-[clamp(1.875rem,6vw,3.5rem)] leading-[1.35] font-normal text-ink">
          {COMPANY.name_ar}
        </span>
      </h1>
    </div>
  );
}
