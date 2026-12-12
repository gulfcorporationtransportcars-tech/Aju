/**
 * The company signboard — the one bold element of the product. Like the
 * signboard over an Omani shopfront it always carries both scripts, whatever
 * the interface language: English on the left, Arabic on the right, and the
 * commercial registration plate between them. It is a physical object, so its
 * layout is fixed left-to-right and never mirrors.
 */
import { COMPANY } from '@/core/company';

export function Signboard() {
  return (
    <div
      className={
        'relative rounded-lg bg-brand text-brand-fg dark:bg-brand-soft dark:text-ink ' +
        'motion-safe:transition-[opacity,translate] motion-safe:duration-500 motion-safe:ease-out motion-safe:starting:-translate-y-2 motion-safe:starting:opacity-0'
      }
    >
      {/* Brass rule, set in from the edge the way a sign-painter frames a board. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-1.5 rounded-[5px] border border-brass sm:inset-2" />
      <h1
        dir="ltr"
        className={
          'relative grid items-center justify-items-center gap-y-4 px-6 py-9 font-display font-medium sm:py-10 ' +
          'lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-x-6 lg:px-10 lg:py-14'
        }
      >
        <span lang="ar" dir="rtl" className="text-center text-[clamp(1.75rem,8.2vw,2.875rem)] leading-[1.3] lg:order-3 lg:justify-self-end lg:text-start lg:text-[clamp(2rem,3.4vw,3rem)] lg:whitespace-nowrap">
          {COMPANY.name_ar}
        </span>
        <span className="inline-flex items-center gap-2.5 rounded-md border border-brass px-3.5 py-1 font-sans text-sm font-medium lg:order-2">
          <span lang="en" className="opacity-80">
            C.R.
          </span>
          <span className="num text-base font-semibold">{COMPANY.cr}</span>
          <span lang="ar" dir="rtl" className="opacity-80">
            س.ت
          </span>
        </span>
        <span lang="en" className="text-center text-[clamp(1.25rem,5.7vw,2.125rem)] leading-[1.25] lg:order-1 lg:justify-self-start lg:text-start lg:text-[clamp(1.5rem,2.6vw,2.375rem)] lg:whitespace-nowrap">
          {COMPANY.name_en}
        </span>
      </h1>
    </div>
  );
}
