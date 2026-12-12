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
  choose: { en: 'Choose your department to sign in', ar: 'اختر القسم لتسجيل الدخول' },
});

/** The cards follow the signboard in: one orchestrated entrance, skipped under reduced motion. */
const CARD_ENTRANCE =
  'motion-safe:transition-[opacity,translate] motion-safe:duration-500 motion-safe:ease-out motion-safe:starting:translate-y-3 motion-safe:starting:opacity-0';

export default function LandingPage() {
  const { tr } = useI18n();
  const user = useCurrentUser();
  useDocumentTitle('');
  return (
    // `group` gives the page (and anything portalled from it) the indigo group accent.
    <div data-sector="group" className="flex min-h-dvh flex-col bg-canvas text-ink">
      <GatewayHeader />
      {user ? <SignedInNotice /> : null}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-10 sm:px-6 sm:pt-8 lg:px-8 lg:pb-12">
        <Signboard />
        <section aria-labelledby="choose-department" className="mt-8 lg:mt-10">
          <h2 id="choose-department" className="text-lg font-semibold text-ink sm:text-xl">
            {tr(m.choose)}
          </h2>
          <ul className="mt-4 grid gap-4 md:grid-cols-3 lg:gap-5">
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
