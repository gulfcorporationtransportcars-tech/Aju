// Matcher types for the sector tsconfigs, which do not include src/test-setup.ts.
import '@testing-library/jest-dom/vitest';
import { lazy } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClipboardList, LayoutDashboard, MonitorSmartphone, Truck, Wallet } from 'lucide-react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAudit } from '../../audit';
import { reportStorageProblem } from '../../lib/storageHealth';
import { login, useAuth } from '../../auth';
import { useSettings } from '../../settings';
import { AccessDenied, useWorkspace, WorkspaceShell, type WorkspaceNavItem, type WorkspaceRoute } from '..';
import { activeNavItem, findRoute, groupNav, resolveHome, toRouteObjects } from '../access';
import { useRailPrefs } from '../railStore';

/* ------------------------------- fixtures --------------------------------- */

const operations = { en: 'Operations', ar: 'العمليات' };
const finance = { en: 'Finance', ar: 'المالية' };

function TripDetail() {
  const { id } = useParams();
  const { path, workspace, basePath } = useWorkspace();
  return (
    <p>
      Trip {id} in {workspace.id} at {basePath} — list: {path('trips')} — home: {path('')}
    </p>
  );
}

const nav: WorkspaceNavItem[] = [
  { to: '', label: { en: 'Dashboard', ar: 'لوحة التحكم' }, icon: LayoutDashboard, roles: ['logistics_manager', 'dispatcher', 'logistics_accountant'] },
  { to: 'trips', label: { en: 'Trips', ar: 'الرحلات' }, icon: Truck, section: operations, badge: () => 3 },
  { to: 'fleet', label: { en: 'Fleet', ar: 'الأسطول' }, icon: ClipboardList, section: operations, roles: ['logistics_manager', 'fleet_supervisor'] },
  { to: 'invoices', label: { en: 'Invoices', ar: 'الفواتير' }, icon: Wallet, section: finance, roles: ['logistics_manager', 'logistics_accountant'] },
  { to: 'board', label: { en: 'Dispatch board', ar: 'لوحة التوزيع' }, icon: MonitorSmartphone, section: operations, roles: ['logistics_manager', 'dispatcher'] },
];

const routes: WorkspaceRoute[] = [
  { path: '', element: <h1>Dashboard page</h1>, roles: ['logistics_manager', 'dispatcher', 'logistics_accountant'] },
  { path: 'trips', element: <h1>Trips page</h1> },
  { path: 'trips/:id', element: <TripDetail /> },
  { path: 'fleet', element: <h1>Fleet page</h1>, roles: ['logistics_manager', 'fleet_supervisor'] },
  { path: 'invoices', element: <h1>Invoices page</h1>, roles: ['logistics_manager', 'logistics_accountant'] },
  { path: 'board', element: <h1>Board page</h1>, roles: ['logistics_manager', 'dispatcher'], fullscreen: true },
];

const stubNav: WorkspaceNavItem[] = [{ to: '', label: { en: 'Dashboard', ar: 'لوحة التحكم' }, icon: LayoutDashboard }];

function Probe({ name }: { name: string }) {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  return (
    <p data-testid="probe">
      {name} {location.pathname} from={from ?? 'none'}
    </p>
  );
}

function renderApp(initialPath: string, shell: Partial<Parameters<typeof WorkspaceShell>[0]> = {}) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/" element={<Probe name="landing" />} />
        <Route path="/login/:sector" element={<Probe name="login" />} />
        <Route path="/logistics/*" element={<WorkspaceShell workspace="logistics" nav={nav} routes={routes} {...shell} />} />
        <Route path="/construction/*" element={<WorkspaceShell workspace="construction" nav={stubNav} routes={[{ path: '', element: <h1>Construction home</h1> }]} />} />
        <Route path="/restaurants-cafe/*" element={<WorkspaceShell workspace="restaurant" nav={stubNav} routes={[{ path: '', element: <h1>Restaurant home</h1> }]} />} />
        <Route path="/group/*" element={<WorkspaceShell workspace="group" nav={stubNav} routes={[{ path: '', element: <h1>Group home</h1> }]} />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** jsdom has no layout: answer media queries as a 1440px desktop, or as a phone. */
function setViewport(kind: 'desktop' | 'phone') {
  const width = kind === 'desktop' ? 1440 : 390;
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    return {
      matches: min ? width >= Number(min[1]) : false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    };
  }) as typeof window.matchMedia;
}

const initialAuth = useAuth.getState();
const signIn = (workspace: Parameters<typeof login>[0], id: string, password: string) => {
  const result = login(workspace, id, password);
  expect(result.ok).toBe(true);
};
const asDispatcher = () => signIn('logistics', 'LG-1002', 'Dispatch@2026');
const asManager = () => signIn('logistics', 'LG-1001', 'Logistics@2026');
const asFleetSupervisor = () => signIn('logistics', 'LG-1003', 'Fleet@2026');
const asOwner = (workspace: Parameters<typeof login>[0] = 'group') => signIn(workspace, 'DH-0001', 'Darwas@2026');

beforeEach(() => {
  useAuth.setState({ ...initialAuth, session: null }, true);
  useSettings.setState({ lang: 'en', theme: 'light' });
  useRailPrefs.setState({ collapsed: false });
  setViewport('desktop');
});

/* --------------------------------- guards --------------------------------- */

describe('WorkspaceShell — guards', () => {
  it('sends an unauthenticated visitor to the department login and remembers where they were going', () => {
    renderApp('/logistics/trips/42');
    expect(screen.getByTestId('probe')).toHaveTextContent('login /login/logistics from=/logistics/trips/42');
  });

  it('remembers the query and the fragment of the address as well', () => {
    renderApp('/logistics/trips?status=late#costs');
    expect(screen.getByTestId('probe')).toHaveTextContent('login /login/logistics from=/logistics/trips?status=late#costs');
  });

  it('sends staff of another department back to their own workspace', () => {
    signIn('construction', 'CN-2002', 'Sales@2026');
    renderApp('/logistics/trips');
    expect(screen.getByRole('heading', { name: 'Construction home' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Trips page' })).not.toBeInTheDocument();
    expect(useAuth.getState().session?.workspace).toBe('construction');
  });

  it('keeps department staff out of the group portal', () => {
    asManager();
    renderApp('/group');
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Group home' })).not.toBeInTheDocument();
  });

  it('hides a role-gated navigation item and shows "access denied" on its route', () => {
    asDispatcher();
    renderApp('/logistics/invoices');
    const navigation = screen.getByRole('navigation', { name: 'Logistics navigation' });
    expect(within(navigation).getByRole('link', { name: /Trips/ })).toBeInTheDocument();
    expect(within(navigation).queryByRole('link', { name: 'Invoices' })).not.toBeInTheDocument();
    expect(within(navigation).queryByRole('link', { name: 'Fleet' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Invoices page' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your role does not have access to this page' })).toBeInTheDocument();
    expect(screen.getByText(/You are signed in as Dispatcher/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/logistics');
  });

  it('shows the same item and page to a role that is allowed', () => {
    asManager();
    renderApp('/logistics/invoices');
    const navigation = screen.getByRole('navigation', { name: 'Logistics navigation' });
    expect(within(navigation).getByRole('link', { name: 'Invoices' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: 'Invoices page' })).toBeInTheDocument();
  });

  it('lets the super-admin through every role gate and moves the session to the workspace in the URL', () => {
    asOwner('group');
    renderApp('/logistics/invoices');
    expect(screen.getByRole('heading', { name: 'Invoices page' })).toBeInTheDocument();
    expect(useAuth.getState().session?.workspace).toBe('logistics');
    expect(useAudit.getState().entries.some((entry) => entry.action === 'switch_workspace' && entry.workspace === 'logistics')).toBe(true);
  });

  it('shows a page-not-found message with a way home for an unknown address inside the workspace', () => {
    asDispatcher();
    renderApp('/logistics/no-such-page');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText('This address does not match any page in Logistics.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/logistics');
    // The chrome stays: the user can still navigate.
    expect(screen.getByRole('navigation', { name: 'Logistics navigation' })).toBeInTheDocument();
  });
});

/* ------------------------------ home redirect ------------------------------ */

describe('WorkspaceShell — home', () => {
  it('opens the role home from homeByRole instead of the workspace home', () => {
    asDispatcher();
    renderApp('/logistics', { homeByRole: { dispatcher: 'trips' } });
    expect(screen.getByRole('heading', { name: 'Trips page' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Dashboard page' })).not.toBeInTheDocument();
  });

  it('leaves roles without a homeByRole entry on the workspace home', () => {
    asManager();
    renderApp('/logistics', { homeByRole: { dispatcher: 'trips' } });
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument();
  });

  it('opens the first page a role may see when it is not allowed on the workspace home', () => {
    asFleetSupervisor();
    renderApp('/logistics');
    expect(screen.getByRole('heading', { name: 'Trips page' })).toBeInTheDocument();
  });

  it('ignores a homeByRole entry that leads to a page the role may not open', () => {
    asDispatcher();
    renderApp('/logistics', { homeByRole: { dispatcher: 'invoices' } });
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument();
  });

  it('shows a loader, with the role home already marked current, while that page is still loading', () => {
    // A page whose code never arrives: the router keeps the workspace root on screen meanwhile.
    const NeverLoaded = lazy(() => new Promise<never>(() => {}));
    asDispatcher();
    renderApp('/logistics', {
      routes: [
        { path: '', element: <h1>Dashboard page</h1> },
        { path: 'trips', element: <NeverLoaded /> },
      ],
      homeByRole: { dispatcher: 'trips' },
    });
    expect(screen.queryByRole('heading', { name: 'Dashboard page' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('status')).toBeInTheDocument();
    const navigation = screen.getByRole('navigation', { name: 'Logistics navigation' });
    expect(within(navigation).getByRole('link', { name: /Trips/ })).toHaveAttribute('aria-current', 'page');
    expect(within(navigation).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
    expect(document.title).toBe('Trips | Darwas Al Hadithah');
  });

  it('points "Back to home" at the role home', () => {
    asDispatcher();
    renderApp('/logistics/fleet', { homeByRole: { dispatcher: 'trips' } });
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/logistics/trips');
  });
});

/* --------------------------------- chrome --------------------------------- */

describe('WorkspaceShell — chrome', () => {
  it('carries the department accent, names the navigation and marks the current page', () => {
    asManager();
    const { container } = renderApp('/logistics/trips/42');
    expect(container.querySelector('[data-sector]')).toHaveAttribute('data-sector', 'logistics');
    const navigation = screen.getByRole('navigation', { name: 'Logistics navigation' });
    // A detail page keeps its list item current.
    expect(within(navigation).getByRole('link', { name: /Trips/ })).toHaveAttribute('aria-current', 'page');
    expect(within(navigation).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
    expect(screen.getByText(/Trip 42 in logistics at \/logistics — list: \/logistics\/trips — home: \/logistics$/)).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'workspace-main');
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#workspace-main');
  });

  it('warns under the top bar while the device is not saving, on fullscreen pages too', () => {
    asManager();
    renderApp('/logistics/board');
    expect(screen.queryByTestId('storage-notice')).not.toBeInTheDocument();
    act(() => reportStorageProblem('full'));
    expect(screen.getByTestId('storage-notice')).toHaveTextContent('This device has run out of storage space.');
    act(() => reportStorageProblem('unavailable'));
    expect(screen.getByRole('alert')).toHaveTextContent('This browser is not saving data.');
    act(() => useSettings.setState({ lang: 'ar' }));
    expect(screen.getByRole('alert')).toHaveTextContent('هذا المتصفح لا يحفظ البيانات.');
    act(() => reportStorageProblem(null));
    expect(screen.queryByTestId('storage-notice')).not.toBeInTheDocument();
  });

  it('tells the user when another window took an action back', async () => {
    const { vi } = await import('vitest');
    const persist = await import('../../lib/persist');
    let fire: ((stores: string[]) => void) | null = null;
    const spy = vi.spyOn(persist, 'subscribeWriteConflicts').mockImplementation((listener) => {
      fire = listener;
      return () => {
        fire = null;
      };
    });
    try {
      asManager();
      const { ToastProvider } = await import('../../ui');
      render(
        <ToastProvider>
          <MemoryRouter initialEntries={['/logistics/trips']}>
            <Routes>
              <Route path="/logistics/*" element={<WorkspaceShell workspace="logistics" nav={nav} routes={routes} />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>,
      );
      expect(fire).not.toBeNull();
      act(() => fire!(['logistics', 'ledger']));
      expect(await screen.findByText('Your last action was not saved.')).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it('groups navigation items under their section and shows a live badge', () => {
    asManager();
    renderApp('/logistics');
    const operationsGroup = screen.getByRole('group', { name: 'Operations' });
    expect(within(operationsGroup).getAllByRole('link').map((link) => link.textContent)).toEqual(['Trips3', 'Fleet', 'Dispatch board']);
    expect(within(screen.getByRole('group', { name: 'Finance' })).getByRole('link', { name: 'Invoices' })).toBeInTheDocument();
  });

  it('shows the signed-in user and sets the tab title in the current language', () => {
    asDispatcher();
    renderApp('/logistics/trips');
    expect(screen.getAllByText('Nasser bin Ali Al Alawi').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Dispatcher').length).toBeGreaterThan(0);
    expect(document.title).toBe('Trips | Darwas Al Hadithah');
    act(() => useSettings.setState({ lang: 'ar' }));
    expect(document.title).toBe('الرحلات | درواس الحديثة');
    expect(screen.getByRole('navigation', { name: 'قائمة اللوجستيات' })).toBeInTheDocument();
  });

  it('shows the sector switcher to the super-admin only', () => {
    asDispatcher();
    const staff = renderApp('/logistics');
    expect(screen.queryByTestId('sector-switcher')).not.toBeInTheDocument();
    staff.unmount();

    act(() => useAuth.setState({ ...initialAuth, session: null }, true));
    asOwner('logistics');
    renderApp('/logistics');
    expect(screen.getByTestId('sector-switcher')).toHaveTextContent('Switch sector');
  });

  it('switches sector without signing out', async () => {
    const user = userEvent.setup();
    asOwner('logistics');
    renderApp('/logistics');
    await user.click(screen.getByTestId('sector-switcher'));
    const dialog = screen.getByRole('dialog', { name: 'Switch sector' });
    expect(within(dialog).getByTestId('switch-to-logistics')).toHaveAttribute('aria-current', 'true');
    expect(within(dialog).getByTestId('switch-to-group')).toHaveTextContent('Group Consolidated View');
    expect(within(dialog).getByTestId('switch-to-restaurant')).toBeInTheDocument();

    await user.click(within(dialog).getByTestId('switch-to-construction'));
    expect(await screen.findByRole('heading', { name: 'Construction home' })).toBeInTheDocument();
    const { session } = useAuth.getState();
    expect(session?.userId).toBe('usr_dh-0001');
    expect(session?.workspace).toBe('construction');
  });

  it('signs out to the department login without remembering the previous page', async () => {
    const user = userEvent.setup();
    asDispatcher();
    renderApp('/logistics/trips');
    await user.click(screen.getByTestId('user-menu'));
    const menu = screen.getByRole('menu', { name: 'Account menu' });
    // Who is signed in is information, not a choice: it is not offered as menu items.
    const identity = within(menu).getByTestId('user-menu-identity');
    expect(identity).toHaveTextContent('Nasser bin Ali Al Alawi');
    expect(identity).toHaveTextContent('Dispatcher');
    expect(identity).toHaveTextContent('LG-1002');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Switch user', 'Reset demo data', 'Sign out']);
    expect(within(menu).getByRole('menuitem', { name: 'Sign out' })).toHaveAttribute('data-testid', 'user-menu-sign-out');
    await user.click(within(menu).getByRole('menuitem', { name: 'Sign out' }));
    expect(screen.getByTestId('probe')).toHaveTextContent('login /login/logistics from=none');
    expect(useAuth.getState().session).toBeNull();
  });

  it('opens the department sign-in for another person without signing anyone out', async () => {
    const user = userEvent.setup();
    asDispatcher();
    renderApp('/logistics/trips');
    await user.click(screen.getByTestId('user-menu'));
    await user.click(screen.getByTestId('user-menu-switch-user'));
    expect(screen.getByTestId('probe')).toHaveTextContent('login /login/logistics');
    expect(useAuth.getState().session?.userId).toBe('usr_lg-1002');
  });

  it('collapses the rail to icons and remembers the choice', async () => {
    const user = userEvent.setup();
    asManager();
    renderApp('/logistics');
    const toggle = screen.getByTestId('rail-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(screen.getByTestId('rail-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(useRailPrefs.getState().collapsed).toBe(true);
    expect(JSON.parse(localStorage.getItem('darwas:v1:ui-rail') ?? '{}').state).toEqual({ collapsed: true });
    // Icons keep their accessible names.
    expect(within(screen.getByRole('navigation', { name: 'Logistics navigation' })).getByRole('link', { name: 'Invoices' })).toBeInTheDocument();
  });

  it('names the user once: in the rail while it is expanded, beside the avatar once it is collapsed', async () => {
    const user = userEvent.setup();
    asManager();
    renderApp('/logistics');
    const name = 'Khalid bin Said Al Mukhaini';
    expect(screen.getByTestId('user-menu')).toHaveAccessibleName(`Account menu: ${name}`);
    expect(within(screen.getByTestId('user-menu')).queryByText(name)).not.toBeInTheDocument();
    expect(screen.getAllByText(name)).toHaveLength(1);
    await user.click(screen.getByTestId('rail-toggle'));
    expect(within(screen.getByTestId('user-menu')).getByText(name)).toBeInTheDocument();
    expect(within(screen.getByTestId('user-menu')).getByText('Logistics Manager')).toBeInTheDocument();
  });

  it('marks exactly one navigation item as the current page', () => {
    asManager();
    renderApp('/logistics/fleet');
    const navigation = screen.getByRole('navigation', { name: 'Logistics navigation' });
    const current = within(navigation)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Fleet']);
  });

  it('gives the group portal its short name on a phone, where the full one does not fit the bar', () => {
    asOwner('group');
    const desktop = renderApp('/group');
    expect(screen.getByTestId('topbar-department')).toHaveTextContent('Group Executive Portal');
    desktop.unmount();

    setViewport('phone');
    const phone = renderApp('/group');
    expect(screen.getByTestId('topbar-department')).toHaveTextContent('Executive portal');
    expect(screen.getByTestId('topbar-department')).toHaveAttribute('title', 'Group Executive Portal');
    phone.unmount();

    // A department keeps its name at every width.
    renderApp('/construction');
    expect(screen.getByTestId('topbar-department')).toHaveTextContent('Materials & Construction');
  });

  it('hides the rail on a fullscreen route but keeps a menu button that opens the navigation', async () => {
    const user = userEvent.setup();
    asDispatcher();
    renderApp('/logistics/board');
    expect(screen.getByRole('heading', { name: 'Board page' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Logistics navigation' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('rail-toggle')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('nav-menu-button'));
    const drawer = screen.getByRole('dialog', { name: 'Logistics navigation' });
    expect(within(drawer).getByRole('link', { name: 'Dispatch board' })).toHaveAttribute('aria-current', 'page');
    await user.click(within(drawer).getByRole('link', { name: /Trips/ }));
    expect(screen.getByRole('heading', { name: 'Trips page' })).toBeInTheDocument();
  });

  it('turns the rail into a drawer on a phone', async () => {
    const user = userEvent.setup();
    setViewport('phone');
    asDispatcher();
    renderApp('/logistics');
    expect(screen.queryByRole('navigation', { name: 'Logistics navigation' })).not.toBeInTheDocument();
    await user.click(screen.getByTestId('nav-menu-button'));
    const drawer = screen.getByRole('dialog', { name: 'Logistics navigation' });
    expect(within(drawer).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
    await user.click(within(drawer).getByRole('button', { name: 'Close navigation menu' }));
    expect(screen.getByTestId('nav-menu-button')).toHaveAttribute('aria-expanded', 'false');
  });
});

/* ---------------------------- drawer and navigation ------------------------ */

describe('WorkspaceShell — navigation drawer and page changes', () => {
  /** A page that moves on by itself, the way a redirect or a slow page arriving does. */
  function MoveOn({ to }: { to: string }) {
    const navigate = useNavigate();
    return (
      <button type="button" onClick={() => navigate(to)}>
        Move on
      </button>
    );
  }
  const movingRoutes: WorkspaceRoute[] = [
    { path: '', element: <MoveOn to="/logistics/trips" /> },
    { path: 'trips', element: <h1>Trips page</h1> },
  ];
  const movingNav: WorkspaceNavItem[] = [
    { to: '', label: { en: 'Dashboard', ar: 'لوحة التحكم' }, icon: LayoutDashboard },
    { to: 'trips', label: { en: 'Trips', ar: 'الرحلات' }, icon: Truck },
  ];

  beforeEach(() => setViewport('phone'));
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('closes the drawer as soon as one of its links is followed, even the link to the page already open', async () => {
    const user = userEvent.setup();
    asDispatcher();
    renderApp('/logistics', { nav: movingNav, routes: movingRoutes });
    await user.click(screen.getByTestId('nav-menu-button'));
    await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Dashboard' }));
    expect(screen.getByTestId('nav-menu-button')).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes the drawer when the page changes underneath it', async () => {
    const user = userEvent.setup();
    asDispatcher();
    renderApp('/logistics', { nav: movingNav, routes: movingRoutes });
    await user.click(screen.getByTestId('nav-menu-button'));
    expect(screen.getByTestId('nav-menu-button')).toHaveAttribute('aria-expanded', 'true');
    // The page behind the drawer is inert for a person; the test reaches it directly, as the browser's Back would.
    fireEvent.click(screen.getByRole('button', { name: 'Move on' }));
    expect(screen.getByRole('heading', { name: 'Trips page' })).toBeInTheDocument();
    expect(screen.getByTestId('nav-menu-button')).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the drawer open when the page that arrives is the one that was already loading as it was opened', async () => {
    const user = userEvent.setup();
    asDispatcher();
    renderApp('/logistics', { nav: movingNav, routes: movingRoutes });
    // The address bar is already on the next page while the screen still shows this one.
    window.history.replaceState(null, '', '/logistics/trips');
    await user.click(screen.getByTestId('nav-menu-button'));
    fireEvent.click(screen.getByRole('button', { name: 'Move on' }));
    expect(screen.getByRole('heading', { name: 'Trips page' })).toBeInTheDocument();
    expect(screen.getByTestId('nav-menu-button')).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Trips' })).toHaveAttribute('aria-current', 'page');
  });
});

/* ------------------------- useWorkspace / AccessDenied --------------------- */

describe('useWorkspace and AccessDenied outside the shell', () => {
  it('useWorkspace refuses to run outside the shell', () => {
    function Lost() {
      useWorkspace();
      return null;
    }
    const error = console.error;
    console.error = () => {};
    try {
      expect(() => render(<Lost />)).toThrow(/inside <WorkspaceShell>/);
    } finally {
      console.error = error;
    }
  });

  it('AccessDenied outside the shell leads to the user’s own workspace', () => {
    asDispatcher();
    render(
      <MemoryRouter initialEntries={['/somewhere']}>
        <AccessDenied />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/logistics');
  });
});

/* ------------------------------- pure rules ------------------------------- */

describe('shell routing rules', () => {
  const objects = toRouteObjects(routes);

  it('matches a relative path to its route the way <Routes> ranks them', () => {
    expect(findRoute(objects, '')?.path).toBe('');
    expect(findRoute(objects, '/trips/')?.path).toBe('trips');
    expect(findRoute(objects, 'trips/42')?.path).toBe('trips/:id');
    expect(findRoute(objects, 'nowhere')).toBeUndefined();
  });

  it('resolves the home of each role', () => {
    expect(resolveHome({ role: 'logistics_manager' }, nav, objects)).toBe('');
    expect(resolveHome({ role: 'dispatcher' }, nav, objects, { dispatcher: '/trips/' })).toBe('trips');
    expect(resolveHome({ role: 'dispatcher' }, nav, objects, { dispatcher: 'invoices' })).toBe('');
    expect(resolveHome({ role: 'fleet_supervisor' }, nav, objects)).toBe('trips');
    expect(resolveHome({ role: 'super_admin' }, nav, objects, { dispatcher: 'trips' })).toBe('');
    // No page at all for the role.
    const locked = toRouteObjects([{ path: '', element: null, roles: ['logistics_manager'] }]);
    expect(resolveHome({ role: 'dispatcher' }, [], locked)).toBeNull();
    // No navigation item to fall back on: the first plain route the role may open.
    const plain = toRouteObjects([
      { path: '', element: null, roles: ['logistics_manager'] },
      { path: 'trips/:id', element: null },
      { path: 'trips', element: null },
    ]);
    expect(resolveHome({ role: 'dispatcher' }, [], plain)).toBe('trips');
  });

  it('picks the navigation item with the longest matching path', () => {
    const items = [{ to: '' }, { to: 'trips' }, { to: 'trips/board' }, { to: 'fleet' }];
    expect(activeNavItem(items, '')?.to).toBe('');
    expect(activeNavItem(items, 'trips/42')?.to).toBe('trips');
    expect(activeNavItem(items, 'trips/board/today')?.to).toBe('trips/board');
    expect(activeNavItem(items, 'tripsheet')).toBeUndefined();
    expect(activeNavItem(items, 'settings')).toBeUndefined();
  });

  it('groups navigation items by section, keeping first-appearance order', () => {
    const groups = groupNav(nav);
    expect(groups.map((group) => group.section?.en ?? null)).toEqual([null, 'Operations', 'Finance']);
    expect(groups[1]?.items.map((item) => item.to)).toEqual(['trips', 'fleet', 'board']);
  });
});
