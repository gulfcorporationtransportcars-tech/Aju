import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_ACCOUNTS, login, useAuth, type Role } from '@/core/auth';
import { ShellContext, type ShellContextValue } from '@/core/layout/context';
import { WORKSPACES } from '@/core/sectors';
import { useSettings } from '@/core/settings';
import { ToastProvider } from '@/core/ui';
import { buildRestaurantSeed, getRestaurant, kdsCounts, kdsTickets, useRestaurant, type KdsTicket } from '@/sectors/restaurant/data';
import KdsPage from '../KdsPage';
import { useKdsPrefs } from '../prefs';
import { routes, useKdsBadge } from '../routes';

const NOW = Date.parse('2026-12-12T09:30:00.000Z');

function signIn(role: Role): void {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role)!;
  useAuth.setState({ session: null });
  const result = login('restaurant', account.employeeId, account.password);
  if (!result.ok) throw new Error(`sign-in failed: ${result.error}`);
}

const shell: ShellContextValue = {
  api: { workspace: WORKSPACES.restaurant, basePath: WORKSPACES.restaurant.basePath, path: (to) => `${WORKSPACES.restaurant.basePath}/${to}` },
  homePath: WORKSPACES.restaurant.basePath,
};

function Frame({ children, at = '/restaurants-cafe/kds' }: { children: ReactNode; at?: string }) {
  return (
    <MemoryRouter initialEntries={[at]}>
      <ShellContext.Provider value={shell}>
        <ToastProvider>{children}</ToastProvider>
      </ShellContext.Provider>
    </MemoryRouter>
  );
}

const board = () => screen.getByTestId('kds-board');
const cards = () => screen.queryAllByTestId('kds-ticket');
const keysOnScreen = () => cards().map((el) => el.getAttribute('data-ticket-key'));
const cardOf = (ticket: KdsTicket) => cards().find((el) => el.getAttribute('data-ticket-key') === ticket.key)!;
const kitchen = () => kdsTickets(getRestaurant(), 'kitchen', NOW);
const barista = () => kdsTickets(getRestaurant(), 'barista', NOW);

/** A viewport of the given width for `useMediaQuery` (the board lays out in panes below 1024px). */
function stubViewport(width: number): void {
  vi.stubGlobal('matchMedia', (query: string) => {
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
  });
}

/** Let the board settle between taps (taps right behind a tap that moved a card are ignored). */
const wait = (ms = 1000) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  vi.setSystemTime(NOW);
  stubViewport(800);
  useSettings.setState({ lang: 'en' });
  useKdsPrefs.setState({ soundOn: false, allDayOpen: null });
  useRestaurant.setState(buildRestaurantSeed(NOW).data, true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useAuth.setState({ session: null });
});

describe('kitchen display manifest', () => {
  it('declares the fullscreen route for the manager, both stations and the cashier', () => {
    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatchObject({ path: 'kds', fullscreen: true, roles: ['restaurant_manager', 'chef', 'barista', 'cashier'] });
  });

  it('badges the sidebar with the open tickets of the signed-in station', () => {
    const counts = kdsCounts(getRestaurant(), NOW);
    expect(counts.kitchen.active).toBeGreaterThan(0);
    expect(counts.barista.active).toBeGreaterThan(0);

    signIn('chef');
    expect(renderHook(() => useKdsBadge()).result.current).toBe(counts.kitchen.active);
    signIn('barista');
    expect(renderHook(() => useKdsBadge()).result.current).toBe(counts.barista.active);
    signIn('restaurant_manager');
    expect(renderHook(() => useKdsBadge()).result.current).toBe(counts.kitchen.active + counts.barista.active);
  });
});

describe('KdsPage', () => {
  it('shows the cook the hot kitchen, in the order of the selector', () => {
    signIn('chef');
    render(<KdsPage />, { wrapper: Frame });
    expect(board()).toHaveAttribute('data-station-view', 'kitchen');
    expect(screen.getByTestId('kds-station-title')).toHaveTextContent('Hot kitchen');
    // Below 1024px the board is laid out in panes: the first one holds the tickets still to make.
    expect(keysOnScreen()).toEqual(
      kitchen()
        .filter((t) => t.state !== 'ready')
        .map((t) => t.key),
    );
    const counts = kdsCounts(getRestaurant(), NOW).kitchen;
    for (const state of ['new', 'preparing', 'delayed', 'ready'] as const) {
      expect(screen.getByTestId(`kds-count-${state}`)).toHaveAttribute('data-count', String(counts[state]));
    }
  });

  it('honours ?station= and falls back to the role for anything else', () => {
    signIn('chef');
    const { unmount } = render(<KdsPage />, { wrapper: ({ children }) => <Frame at="/restaurants-cafe/kds?station=barista">{children}</Frame> });
    expect(board()).toHaveAttribute('data-station-view', 'barista');
    expect(keysOnScreen().every((key) => key!.endsWith(':barista'))).toBe(true);
    unmount();
    render(<KdsPage />, { wrapper: ({ children }) => <Frame at="/restaurants-cafe/kds?station=grill">{children}</Frame> });
    expect(board()).toHaveAttribute('data-station-view', 'kitchen');
  });

  it('starts, bumps, recalls and serves a ticket with one tap each', () => {
    signIn('chef');
    render(<KdsPage />, { wrapper: Frame });
    const fresh = kitchen().find((t) => t.state === 'new')!;
    expect(fresh).toBeDefined();

    fireEvent.click(within(cardOf(fresh)).getByTestId('kds-start'));
    expect(kitchen().find((t) => t.key === fresh.key)).toMatchObject({ state: 'preparing', started: true });
    expect(within(cardOf(fresh)).queryByTestId('kds-start')).toBeNull();

    // A second tap right behind the first is the same tap: nothing happens until the board has settled.
    fireEvent.click(within(cardOf(fresh)).getByTestId('kds-bump'));
    expect(kitchen().find((t) => t.key === fresh.key)!.state).toBe('preparing');
    wait();
    fireEvent.click(within(cardOf(fresh)).getByTestId('kds-bump'));
    expect(kitchen().find((t) => t.key === fresh.key)!.state).toBe('ready');
    expect(keysOnScreen()).not.toContain(fresh.key); // gone to the ready pane

    fireEvent.click(screen.getByTestId('kds-pane-ready'));
    expect(keysOnScreen()).toContain(fresh.key);
    wait();
    fireEvent.click(within(cardOf(fresh)).getByTestId('kds-recall'));
    expect(kitchen().find((t) => t.key === fresh.key)!.state).toBe('preparing');

    wait();
    fireEvent.click(screen.getByTestId('kds-pane-active'));
    fireEvent.click(within(cardOf(fresh)).getByTestId('kds-bump'));
    fireEvent.click(screen.getByTestId('kds-pane-ready'));
    wait();
    fireEvent.click(within(cardOf(fresh)).getByTestId('kds-serve'));
    expect(kitchen().some((t) => t.key === fresh.key)).toBe(false);

    // Handed over by mistake: the notice offers to take it back.
    wait();
    fireEvent.click(within(screen.getByTestId('kds-undo-serve')).getByRole('button'));
    expect(kitchen().find((t) => t.key === fresh.key)!.state).toBe('ready');
  });

  it('ticks single lines ready and finishes the ticket with the last one', () => {
    signIn('chef');
    render(<KdsPage />, { wrapper: Frame });
    const ticket = kitchen().find((t) => t.state !== 'ready' && !t.cancelled && t.lines.filter((l) => l.status === 'sent' || l.status === 'preparing').length >= 2)!;
    const open = ticket.lines.filter((l) => l.status === 'sent' || l.status === 'preparing');

    const buttons = () => within(cardOf(ticket)).getAllByRole('button', { pressed: false });
    fireEvent.click(buttons()[0]!);
    expect(kitchen().find((t) => t.key === ticket.key)!.lines.find((l) => l.id === open[0]!.id)!.status).toBe('ready');
    // Tap it again to take it back.
    fireEvent.click(within(cardOf(ticket)).getByRole('button', { pressed: true }));
    expect(kitchen().find((t) => t.key === ticket.key)!.lines.find((l) => l.id === open[0]!.id)!.status).toBe('preparing');

    for (let i = 0; i < open.length; i += 1) fireEvent.click(buttons()[0]!);
    expect(kitchen().find((t) => t.key === ticket.key)!.state).toBe('ready');
  });

  it('lets the cook watch the barista station without working it, and hand its ready drinks over', () => {
    signIn('chef');
    render(<KdsPage />, { wrapper: ({ children }) => <Frame at="/restaurants-cafe/kds?station=barista">{children}</Frame> });
    expect(screen.queryByTestId('kds-start')).toBeNull();
    expect(screen.queryByTestId('kds-bump')).toBeNull();
    expect(screen.getAllByTestId('kds-view-only')[0]).toHaveTextContent('View only. This ticket is worked by the barista station.');

    const ready = barista().find((t) => t.state === 'ready')!;
    fireEvent.click(screen.getByTestId('kds-pane-ready'));
    expect(within(cardOf(ready)).queryByTestId('kds-recall')).toBeNull();
    fireEvent.click(within(cardOf(ready)).getByTestId('kds-serve'));
    expect(barista().some((t) => t.key === ready.key)).toBe(false);
  });

  it('shows the cashier every station, read-only', () => {
    signIn('cashier');
    render(<KdsPage />, { wrapper: Frame });
    expect(board()).toHaveAttribute('data-station-view', 'all');
    expect(cards().length).toBeGreaterThan(0);
    expect(screen.queryByTestId('kds-start')).toBeNull();
    expect(screen.queryByTestId('kds-bump')).toBeNull();
    expect(screen.getAllByTestId('kds-ticket-station')).toHaveLength(cards().length);
  });

  it('strikes a voided line through and totals what is left to prepare', () => {
    signIn('chef');
    render(<KdsPage />, { wrapper: Frame });
    const withVoid = kitchen().find((t) => t.lines.some((l) => l.status === 'void'))!;
    expect(within(cardOf(withVoid)).getByTestId('kds-line-cancelled')).toHaveTextContent('Cancelled');

    fireEvent.click(screen.getByTestId('kds-pane-all-day'));
    const expected = kitchen()
      .flatMap((t) => t.lines)
      .filter((l) => l.status === 'sent' || l.status === 'preparing')
      .reduce((sum, l) => sum + l.qty, 0);
    expect(screen.getByTestId('kds-all-day-total')).toHaveTextContent(String(expected));
  });

  it('reads in Arabic too', () => {
    signIn('barista');
    useSettings.setState({ lang: 'ar' });
    render(<KdsPage />, { wrapper: Frame });
    expect(screen.getByTestId('kds-station-title')).toHaveTextContent('الباريستا والمشروبات');
    expect(screen.getByTestId('kds-count-delayed')).toHaveTextContent('متأخر');
    // jsdom has no Web Audio: the screen says so instead of offering a switch that cannot work.
    expect(screen.queryByTestId('kds-sound-toggle')).toBeNull();
    expect(screen.getByTestId('kds-sound-unsupported')).toHaveTextContent('المتصفح لا يدعم الصوت');
  });

  it('puts the lanes side by side on a wide screen and docks the all-day panel on request', () => {
    stubViewport(1366);
    signIn('restaurant_manager');
    render(<KdsPage />, { wrapper: Frame });
    expect(screen.queryByTestId('kds-pane-ready')).toBeNull();
    const all = [...kitchen(), ...barista()];
    expect(cards()).toHaveLength(all.length);
    expect(within(screen.getByTestId('kds-ready-lane')).getAllByTestId('kds-ticket')).toHaveLength(all.filter((t) => t.state === 'ready').length);
    expect(screen.queryByTestId('kds-all-day')).toBeNull();
    fireEvent.click(screen.getByTestId('kds-all-day-toggle'));
    expect(screen.getByTestId('kds-all-day')).toBeInTheDocument();
    expect(useKdsPrefs.getState().allDayOpen).toBe(true);
  });
});
