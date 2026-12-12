/** In-shell status pages: a page the role may not open, and an address that leads nowhere. */
import { useContext } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowLeft, Compass, ShieldAlert } from 'lucide-react';
import { ROLES, useCurrentUser } from '../auth';
import { useI18n } from '../i18n';
import { common } from '../i18n/common';
import { WORKSPACES } from '../sectors';
import { LinkButton } from '../ui';
import { ShellContext } from './context';
import { m, workspaceLabel } from './messages';
import { StatusMessage } from './StatusMessage';

const samePath = (a: string, b: string) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

/**
 * Shown instead of a page the signed-in role may not open. Explains why and
 * leads back to the user's home in this workspace.
 */
export function AccessDenied() {
  const { tr } = useI18n();
  const user = useCurrentUser();
  const shell = useContext(ShellContext);
  const { pathname } = useLocation();
  const home = shell?.homePath ?? (user ? WORKSPACES[user.workspace].basePath : '/');
  // Already at home (the role has no page here at all): the way out is the sector selection.
  const stuck = samePath(pathname, home);
  return (
    <StatusMessage
      icon={ShieldAlert}
      tone="warn"
      title={tr(common.accessDenied)}
      actions={
        stuck ? (
          <LinkButton to="/" icon={ArrowLeft} flipIcon>
            {tr(m.backToSectors)}
          </LinkButton>
        ) : (
          <LinkButton to={home} variant="primary" icon={ArrowLeft} flipIcon>
            {tr(m.backHome)}
          </LinkButton>
        )
      }
    >
      {user ? <p>{tr(m.accessDeniedText, { role: tr(ROLES[user.role].label) })}</p> : null}
    </StatusMessage>
  );
}

/** An address inside the workspace that matches no page. */
export function ShellNotFound() {
  const { tr, lang } = useI18n();
  const shell = useContext(ShellContext);
  if (!shell) return null;
  return (
    <StatusMessage
      icon={Compass}
      title={tr(m.notFoundTitle)}
      actions={
        <LinkButton to={shell.homePath} variant="primary" icon={ArrowLeft} flipIcon>
          {tr(m.backHome)}
        </LinkButton>
      }
    >
      <p>{tr(m.notFoundInWorkspace, { department: workspaceLabel(shell.api.workspace, lang) })}</p>
    </StatusMessage>
  );
}
