/**
 * Slim notice for someone who is already signed in but is looking at a screen
 * outside their workspace: who they are, and the way back in.
 */
import { ArrowRight } from 'lucide-react';
import { logout, useCurrentUser, useSession } from '@/core/auth';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { workspaceLabel } from '@/core/layout/messages';
import { WORKSPACES } from '@/core/sectors';
import { Avatar, Button, LinkButton } from '@/core/ui';

const m = defineMessages({
  signedInAs: { en: 'Signed in as', ar: 'تم تسجيل الدخول باسم' },
  continueTo: { en: 'Continue to {workspace}', ar: 'المتابعة إلى {workspace}' },
});

export function SignedInNotice() {
  const { tr, L, lang } = useI18n();
  const user = useCurrentUser();
  const session = useSession();
  if (!user || !session) return null;
  const workspace = WORKSPACES[session.workspace];
  const name = L(user);
  return (
    <div data-sector={workspace.id} data-testid="signed-in-notice" role="status" className="no-print border-b border-line bg-accent-soft">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 sm:px-6 lg:px-8">
        <Avatar name={name} size="sm" className="bg-surface" />
        <p className="min-w-0 flex-1 basis-48 text-sm text-ink">
          {tr(m.signedInAs)} <strong className="font-semibold">{name}</strong>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <LinkButton to={workspace.basePath} variant="primary" size="sm" iconEnd={ArrowRight} flipIcon>
            {tr(m.continueTo, { workspace: workspaceLabel(workspace, lang) })}
          </LinkButton>
          <Button variant="ghost" size="sm" onClick={logout}>
            {tr(common.signOut)}
          </Button>
        </div>
      </div>
    </div>
  );
}
