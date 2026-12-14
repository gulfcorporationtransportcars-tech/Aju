/**
 * Corporate front gateway (`/`): the bilingual company signboard, and under it
 * the three departments as shopfronts. Choosing one opens its sign-in screen.
 */
import { useCurrentUser } from '@/core/auth';
import { defineMessages, useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { SECTOR_IDS, WORKSPACES } from '@/core/sectors';
import { GatewayHeader } from '../components/GatewayHeader';
import { SignedInNotice } from '../components/SignedInNotice';
import { CompanyFooter } from './landing/CompanyFooter';
import { SectorCard } from './landing/SectorCard';
import { Signboard } from './landing/Signboard';

const m = defineMessages({
  departments: { en: 'Departments', ar: 'الأقسام' },
  choose: { en: 'Choose your department to sign in', ar: 'اختر القسم لتسجيل الدخول' },
});

/** The cards follow the plaque in: one orchestrated entrance, skipped under reduced motion. */
const CARD_ENTRANCE =
  'motion-safe:transition-[opacity,translate] motion-safe:duration-700 motion-safe:ease-lux motion-safe:starting:translate-y-3 motion-safe:starting:opacity-0';

export default function LandingPage() {
  const { tr } = useI18n();
  const user = useCurrentUser();
  useDocumentTitle('');
  return (
    // `group` gives the page (and anything portalled from it) the group's identity marker.
    <div data-sector="group" className="relative isolate flex min-h-dvh flex-col bg-canvas text-ink">
      <GatewayBackdrop />
      <GatewayHeader />
      {user ? <SignedInNotice /> : null}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-12 pb-14 sm:px-6 sm:pt-16 lg:px-8 lg:pt-16 lg:pb-20">
        <Signboard />
        <section aria-labelledby="choose-department" className="mt-14 sm:mt-16">
          <div className="flex flex-col items-center text-center">
            <p className="micro-label text-ink-3">{tr(m.departments)}</p>
            <h2 id="choose-department" className="mt-2 text-xl font-semibold text-ink sm:text-2xl">
              {tr(m.choose)}
            </h2>
          </div>
          <ul className="mt-8 grid gap-4 md:grid-cols-3 lg:gap-6">
            {SECTOR_IDS.map((id, index) => (
              <li key={id} className={CARD_ENTRANCE} style={{ transitionDelay: `${200 + index * 90}ms` }}>
                <SectorCard workspace={WORKSPACES[id]} />
              </li>
            ))}
          </ul>
        </section>
      </main>
      <CompanyFooter />
    </div>
  );
}

/**
 * The page's atmosphere: a low champagne glow from the top and a fine architectural grid that
 * fades out towards the content. Pure CSS — nothing is fetched.
 */
function GatewayBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[46rem] overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(60rem_28rem_at_50%_-6rem,rgb(197_165_103/0.16),transparent_70%)]" />
      <div
        className={
          'absolute inset-0 opacity-50 [background-image:linear-gradient(to_right,var(--line)_1px,transparent_1px),linear-gradient(to_bottom,var(--line)_1px,transparent_1px)] ' +
          '[background-size:72px_72px] [background-position:center_top] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,black_30%,transparent_75%)]'
        }
      />
    </div>
  );
}
