/** Any address that leads nowhere — including `/login/<unknown department>`. */
import { ArrowLeft, Compass } from 'lucide-react';
import { useCurrentUser } from '@/core/auth';
import { defineMessages, useI18n } from '@/core/i18n';
import { m as shell } from '@/core/layout/messages';
import { StatusMessage } from '@/core/layout/StatusMessage';
import { useDocumentTitle } from '@/core/lib/hooks';
import { LinkButton } from '@/core/ui';
import { GatewayHeader } from '../components/GatewayHeader';
import { SignedInNotice } from '../components/SignedInNotice';

const m = defineMessages({
  text: {
    en: 'This address does not lead anywhere. Go back to the sector selection and choose your department.',
    ar: 'هذا العنوان لا يؤدي إلى أي صفحة. ارجع إلى اختيار القطاع واختر قسمك.',
  },
});

export default function NotFoundPage() {
  const { tr } = useI18n();
  const user = useCurrentUser();
  useDocumentTitle(tr(shell.notFoundTitle));
  return (
    <div data-sector="group" className="flex min-h-dvh flex-col bg-canvas text-ink">
      <GatewayHeader linkHome />
      {user ? <SignedInNotice /> : null}
      <main className="grid flex-1 place-items-center">
        <StatusMessage
          icon={Compass}
          title={tr(shell.notFoundTitle)}
          actions={
            <LinkButton to="/" variant="primary" icon={ArrowLeft} flipIcon>
              {tr(shell.backToSectors)}
            </LinkButton>
          }
        >
          <p>{tr(m.text)}</p>
        </StatusMessage>
      </main>
    </div>
  );
}
