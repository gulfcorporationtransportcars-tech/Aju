/**
 * A redirect that never leaves the screen empty. The router keeps the current
 * screen up until the next one has loaded (workspaces and the login page are
 * separate chunks), and a bare `<Navigate>` renders nothing — so without this
 * a sign-in on a slow connection is followed by a blank page.
 */
import { Navigate, type NavigateProps } from 'react-router-dom';
import { FullPageLoader } from '../ui';

export function Redirect({ to, state }: Pick<NavigateProps, 'to' | 'state'>) {
  return (
    <>
      <Navigate to={to} state={state} replace />
      <FullPageLoader />
    </>
  );
}
