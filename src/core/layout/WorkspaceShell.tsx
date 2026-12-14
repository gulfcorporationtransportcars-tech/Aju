/**
 * The frame every workspace (three sectors + group portal) renders inside:
 * authentication, department and role guards; the navigation rail; the top
 * bar; and the page area with its Suspense and error boundaries.
 */
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { canAccessWorkspace, hasRole, logout, switchWorkspace, useCurrentUser, useSession, type User } from '../auth';
import { COMPANY } from '../company';
import { useI18n } from '../i18n';
import { useMediaQuery } from '../lib/hooks';
import { WORKSPACES, type WorkspaceMeta } from '../sectors';
import { cn, LanguageToggle, OverlaySectorContext, Spinner, ThemeToggle, useTouchUi } from '../ui';
import { activeNavItem, findRoute, resolveHome, toRouteObjects } from './access';
import { AccessDenied, ShellNotFound } from './AccessDenied';
import { joinPath, normalizeRelative, ShellContext, type ShellContextValue } from './context';
import { ErrorBoundary } from './ErrorBoundary';
import { m, workspaceLabel } from './messages';
import { NavDrawer } from './NavDrawer';
import { Rail } from './Rail';
import { Redirect } from './Redirect';
import { useRailPrefs } from './railStore';
import { StorageNotice, WriteConflictNotice } from './StorageNotice';
import { TopBar } from './TopBar';
import type { WorkspaceRoute, WorkspaceShellProps } from './types';

const MAIN_ID = 'workspace-main';
const RAIL_ID = 'workspace-rail';

export function WorkspaceShell({ workspace, nav, routes, homeByRole }: WorkspaceShellProps) {
  const meta = WORKSPACES[workspace];
  const user = useCurrentUser();
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  /** Set by "Sign out", so the next person to sign in is not sent to this user's last page. */
  const signedOutHere = useRef(false);

  const mayEnter = canAccessWorkspace(user, workspace);
  const sessionWorkspace = session?.workspace;
  // The super-admin moves between workspaces by URL: keep the session (and the audit trail) in step.
  useEffect(() => {
    if (mayEnter && sessionWorkspace !== undefined && sessionWorkspace !== workspace) switchWorkspace(workspace);
  }, [mayEnter, sessionWorkspace, workspace]);

  const signOut = useCallback(() => {
    signedOutHere.current = true;
    logout();
  }, []);

  // Another person takes over this window; nobody is signed out anywhere else.
  const loginPath = meta.loginPath;
  const switchUser = useCallback(() => navigate(`${loginPath}?switch=1`), [navigate, loginPath]);

  if (!user || !session) {
    // The whole address is remembered, so a link to a filtered list or a section of a page survives the sign-in.
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Redirect to={meta.loginPath} state={signedOutHere.current ? null : { from }} />;
  }
  if (!mayEnter) {
    return <Redirect to={WORKSPACES[user.workspace].basePath} />;
  }
  return <ShellFrame meta={meta} nav={nav} routes={routes} homeByRole={homeByRole} user={user} onSignOut={signOut} onSwitchUser={switchUser} />;
}

interface ShellFrameProps extends Omit<WorkspaceShellProps, 'workspace'> {
  meta: WorkspaceMeta;
  user: User;
  onSignOut: () => void;
  onSwitchUser: () => void;
}

function ShellFrame({ meta, nav, routes, homeByRole, user, onSignOut, onSwitchUser }: ShellFrameProps) {
  const { tr, lang } = useI18n();
  const { pathname } = useLocation();
  const desktop = useMediaQuery('(min-width: 1024px)');
  const railCollapsed = useRailPrefs((state) => state.collapsed);
  const toggleRail = useRailPrefs((state) => state.toggleCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  /**
   * Address of a page that was still on its way when the menu was opened. While a page loads,
   * the address bar is already ahead of the screen: its arrival must not close the menu again.
   */
  const arriving = useRef<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  const { role } = user;
  const relative = normalizeRelative(pathname.slice(meta.basePath.length));
  const routeObjects = useMemo(() => toRouteObjects(routes), [routes]);
  const visibleNav = useMemo(() => nav.filter((item) => hasRole({ role }, item.roles)), [nav, role]);
  const home = useMemo(() => resolveHome({ role }, nav, routeObjects, homeByRole), [role, nav, routeObjects, homeByRole]);

  const context = useMemo<ShellContextValue>(
    () => ({
      api: { workspace: meta, basePath: meta.basePath, path: (to: string) => joinPath(meta.basePath, to) },
      homePath: joinPath(meta.basePath, home ?? ''),
    }),
    [meta, home],
  );

  // At the workspace root of a role whose home is another page, the user is on the way there:
  // the chrome already shows that page as current while it loads.
  const heading = relative === '' && home ? home : relative;
  const currentRoute = findRoute(routeObjects, heading);
  const currentNav = activeNavItem(visibleNav, heading);
  // A fullscreen route the user may not open shows "access denied" inside the normal chrome.
  const fullscreen = Boolean(currentRoute?.fullscreen) && hasRole(user, currentRoute?.roles);
  const railDocked = desktop && !fullscreen;
  // Fullscreen routes are the touch screens (POS, kitchen display): the kit grows to the touch floor there.
  useTouchUi(fullscreen);

  // The drawer closes when the rail docks beside the content …
  useEffect(() => setDrawerOpen(false), [railDocked]);
  // … and when the page changes (a link in it, the browser's Back) — except when the "change" is only
  // the page that was already loading when the menu was opened finally showing up.
  useEffect(() => {
    const expected = arriving.current;
    arriving.current = null;
    if (expected !== pathname) setDrawerOpen(false);
  }, [pathname]);
  // Each page starts at its top.
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [pathname]);

  const department = workspaceLabel(meta, lang);
  const pageTitle = currentNav && normalizeRelative(currentNav.to) !== '' ? tr(currentNav.label) : department;
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const openDrawer = useCallback(() => {
    const address = window.location.pathname;
    arriving.current = address === pathname ? null : address;
    setDrawerOpen(true);
  }, [pathname]);

  const guard = (route: WorkspaceRoute): ReactNode => (hasRole(user, route.roles) ? route.element : <AccessDenied />);
  const homeRoute = routes.find((route) => normalizeRelative(route.path) === '');
  const indexElement =
    home === null ? <AccessDenied /> : home !== '' ? <RedirectHome to={joinPath(meta.basePath, home)} /> : homeRoute ? guard(homeRoute) : <ShellNotFound />;

  return (
    <OverlaySectorContext.Provider value={meta.id}>
      <ShellContext.Provider value={context}>
        <div data-sector={meta.id} className="flex h-dvh overflow-hidden bg-canvas text-ink print:block print:h-auto print:overflow-visible">
          <a
            href={`#${MAIN_ID}`}
            onClick={(event) => {
              event.preventDefault();
              mainRef.current?.focus();
            }}
            className="no-print sr-only rounded-md bg-surface text-sm font-medium text-ink shadow-overlay focus:not-sr-only focus:fixed focus:start-3 focus:top-2.5 focus:z-50 focus:px-3.5 focus:py-2"
          >
            {tr(m.skipToContent)}
          </a>

          {railDocked ? (
            <aside id={RAIL_ID} className={cn('no-print h-full shrink-0 transition-[width] duration-[220ms] ease-lux', railCollapsed ? 'w-[4.5rem]' : 'w-[16.5rem]')}>
              <Rail meta={meta} items={visibleNav} active={currentNav} user={user} homePath={context.homePath} collapsed={railCollapsed} />
            </aside>
          ) : (
            <NavDrawer open={drawerOpen} onClose={closeDrawer} label={tr(m.navigation, { department })}>
              <Rail
                meta={meta}
                items={visibleNav}
                active={currentNav}
                user={user}
                homePath={context.homePath}
                onNavigate={closeDrawer}
                headerAction={
                  <button
                    type="button"
                    onClick={closeDrawer}
                    aria-label={tr(m.closeNav)}
                    title={tr(m.closeNav)}
                    className="grid size-9 shrink-0 place-items-center rounded-md text-rail-ink-2 transition-colors hover:bg-rail-raised hover:text-rail-ink"
                  >
                    <X className="size-5" aria-hidden="true" />
                  </button>
                }
                tools={
                  <>
                    <LanguageToggle variant="rail" />
                    <ThemeToggle variant="rail" />
                  </>
                }
              />
            </NavDrawer>
          )}

          <div inert={drawerOpen && !railDocked ? true : undefined} className="flex min-w-0 flex-1 flex-col print:block">
            <TopBar
              meta={meta}
              user={user}
              railDocked={railDocked}
              railCollapsed={railCollapsed}
              railId={RAIL_ID}
              drawerOpen={drawerOpen}
              slim={fullscreen}
              page={pageTitle === department ? undefined : pageTitle}
              onToggleRail={toggleRail}
              onOpenDrawer={openDrawer}
              onSignOut={onSignOut}
              onSwitchUser={onSwitchUser}
            />
            <DocumentTitle title={pageTitle} />
            <StorageNotice />
            <WriteConflictNotice />
            <main
              id={MAIN_ID}
              ref={mainRef}
              tabIndex={-1}
              className="scrollbar-thin relative min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none print:static print:overflow-visible"
            >
              <div className={fullscreen ? 'h-full' : 'mx-auto w-full max-w-[100rem] px-4 py-6 sm:px-6 sm:py-7 lg:px-8 lg:py-8 print:max-w-none print:p-0'}>
                <ErrorBoundary resetKey={pathname}>
                  <Suspense fallback={<PageLoader />}>
                    <Routes>
                      <Route index element={indexElement} />
                      {routes.map((route) => {
                        const path = normalizeRelative(route.path);
                        return path === '' ? null : <Route key={path} path={path} element={guard(route)} />;
                      })}
                      <Route path="*" element={<ShellNotFound />} />
                    </Routes>
                  </Suspense>
                </ErrorBoundary>
              </div>
            </main>
          </div>
        </div>
      </ShellContext.Provider>
    </OverlaySectorContext.Provider>
  );
}

/**
 * The workspace root of a role whose home is another page. While that page is
 * still loading, the router keeps this one on screen: show that something is
 * on its way rather than an empty page.
 */
function RedirectHome({ to }: { to: string }) {
  return (
    <>
      <Navigate to={to} replace />
      <PageLoader />
    </>
  );
}

function PageLoader() {
  return (
    <div className="grid min-h-[40vh] place-items-center">
      <Spinner size="lg" className="text-accent" />
    </div>
  );
}

/**
 * Browser tab title: "<page or department> | <company>" in the current language.
 * Rendered before the page so a page that sets its own title (`useDocumentTitle`)
 * runs after it and wins.
 */
function DocumentTitle({ title }: { title: string }) {
  const { L } = useI18n();
  const { pathname } = useLocation();
  const company = L(COMPANY, 'shortName');
  useEffect(() => {
    const before = document.title;
    return () => {
      document.title = before;
    };
  }, []);
  useEffect(() => {
    document.title = `${title} | ${company}`;
  }, [title, company, pathname]);
  return null;
}
