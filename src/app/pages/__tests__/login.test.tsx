import '@testing-library/jest-dom/vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { login, useAuth } from '@/core/auth';
import { useSettings } from '@/core/settings';
import LoginPage from '../LoginPage';

function Probe({ name }: { name: string }) {
  const location = useLocation();
  return (
    <p data-testid="probe">
      {name} {location.pathname}
      {location.search}
      {location.hash}
    </p>
  );
}

type Entry = string | { pathname: string; state?: unknown };

function renderLogin(entry: Entry) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/" element={<Probe name="landing" />} />
        <Route path="/login/:sector" element={<LoginPage />} />
        <Route path="/logistics/*" element={<Probe name="workspace" />} />
        <Route path="/construction/*" element={<Probe name="workspace" />} />
        <Route path="/restaurants-cafe/*" element={<Probe name="workspace" />} />
        <Route path="/group/*" element={<Probe name="workspace" />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function submit(user: ReturnType<typeof userEvent.setup>, identifier: string, password: string) {
  const id = screen.getByTestId('login-identifier');
  const secret = screen.getByTestId('login-password');
  await user.clear(id);
  if (identifier) await user.type(id, identifier);
  await user.clear(secret);
  if (password) await user.type(secret, password);
  await user.click(screen.getByTestId('login-submit'));
}

async function pressPin(user: ReturnType<typeof userEvent.setup>, pin: string) {
  for (const digit of pin) await user.click(screen.getByTestId(`pin-key-${digit}`));
}

const initialAuth = useAuth.getState();
/**
 * Sign-in locks live in the auth module for a minute. Each test starts five
 * minutes after the previous one, so a lock never leaks into the next test.
 */
let clock = Date.now();

beforeEach(() => {
  clock += 5 * 60_000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  useAuth.setState({ ...initialAuth, session: null }, true);
  useSettings.setState({ lang: 'en', theme: 'light' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LoginPage — which department', () => {
  it('names the department being signed in to, on the heading and on the button', () => {
    renderLogin('/login/construction');
    expect(screen.getByRole('heading', { level: 1, name: 'Building Materials & Construction' })).toBeInTheDocument();
    expect(screen.getByText('Sectors S42 & S63')).toBeInTheDocument();
    expect(screen.getByTestId('login-submit')).toHaveTextContent('Sign in to Materials & Construction');
    expect(screen.getByRole('link', { name: 'Back to sector selection' })).toHaveAttribute('href', '/');
  });

  it('accepts the department slug in any letter case, and shows the 404 for an unknown one', () => {
    const mixed = renderLogin('/login/Restaurants-Cafe');
    expect(screen.getByRole('heading', { level: 1, name: 'Restaurants & Cafés' })).toBeInTheDocument();
    mixed.unmount();

    renderLogin('/login/warehouse');
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.queryByTestId('login-submit')).not.toBeInTheDocument();
  });

  it('offers the PIN pad on the restaurant login only, as the default method there', async () => {
    const user = userEvent.setup();
    const logistics = renderLogin('/login/logistics');
    expect(screen.queryByTestId('login-tab-pin')).not.toBeInTheDocument();
    expect(screen.queryByTestId('pin-key-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('login-identifier')).toBeInTheDocument();
    logistics.unmount();

    renderLogin('/login/restaurants-cafe');
    expect(screen.getByTestId('login-tab-pin')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('pin-key-1')).toBeInTheDocument();
    expect(screen.queryByTestId('login-identifier')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('login-tab-password'));
    expect(screen.getByTestId('login-identifier')).toBeInTheDocument();
    expect(screen.queryByTestId('pin-key-1')).not.toBeInTheDocument();
  });

  it('lists the demo accounts of the department, then the Group Owner, and fills the form from one', async () => {
    const user = userEvent.setup();
    renderLogin('/login/logistics');
    const buttons = within(screen.getByTestId('demo-accounts')).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('data-testid'))).toEqual([
      'demo-use-LG-1001',
      'demo-use-LG-1002',
      'demo-use-LG-1003',
      'demo-use-LG-1004',
      'demo-use-DH-0001',
    ]);
    await user.click(screen.getByTestId('demo-use-LG-1003'));
    expect(screen.getByTestId('login-identifier')).toHaveValue('LG-1003');
    expect(screen.getByTestId('login-password')).toHaveValue('Fleet@2026');
    expect(screen.getByTestId('login-submit')).toHaveFocus();
  });
});

describe('LoginPage — signing in', () => {
  it('opens the workspace home after a plain sign-in', async () => {
    const user = userEvent.setup();
    renderLogin('/login/logistics');
    await submit(user, 'LG-1002', 'Dispatch@2026');
    expect(screen.getByTestId('probe')).toHaveTextContent('workspace /logistics');
    expect(useAuth.getState().session?.workspace).toBe('logistics');
  });

  it('returns to the remembered address inside the workspace, with its query and fragment', async () => {
    const user = userEvent.setup();
    renderLogin({ pathname: '/login/logistics', state: { from: '/logistics/trips?status=late#costs' } });
    await submit(user, 'dispatch@darwas.om', 'Dispatch@2026');
    expect(screen.getByTestId('probe')).toHaveTextContent('workspace /logistics/trips?status=late#costs');
  });

  it('ignores a remembered address that belongs to another workspace', async () => {
    const user = userEvent.setup();
    renderLogin({ pathname: '/login/logistics', state: { from: '/construction/projects' } });
    await submit(user, 'LG-1002', 'Dispatch@2026');
    expect(screen.getByTestId('probe').textContent?.replace(/\s+/g, ' ').trim()).toBe('workspace /logistics');
  });

  it('sends someone who is already signed in straight into the workspace', () => {
    expect(login('group', 'DH-0001', 'Darwas@2026').ok).toBe(true);
    renderLogin('/login/restaurants-cafe');
    expect(screen.getByTestId('probe')).toHaveTextContent('workspace /restaurants-cafe');
  });

  it('lets another person take over this window when it was opened to switch user', async () => {
    const user = userEvent.setup();
    expect(login('logistics', 'LG-1002', 'Dispatch@2026').ok).toBe(true);
    renderLogin('/login/logistics?switch=1');
    // The form stays, with the hint, and the dispatcher is still signed in until someone else signs in.
    expect(screen.getByTestId('login-switch-hint')).toBeInTheDocument();
    expect(useAuth.getState().session?.userId).toBe('usr_lg-1002');
    await submit(user, 'LG-1004', 'Accounts@2026');
    expect(screen.getByTestId('probe')).toHaveTextContent('workspace /logistics');
    expect(useAuth.getState().session?.userId).toBe('usr_lg-1004');
  });

  it('keeps staff of another department on the form, with a notice of who is signed in', () => {
    expect(login('construction', 'CN-2002', 'Sales@2026').ok).toBe(true);
    renderLogin('/login/logistics');
    expect(screen.getByTestId('login-submit')).toBeInTheDocument();
    expect(within(screen.getByTestId('signed-in-notice')).getByRole('link', { name: 'Continue to Materials & Construction' })).toHaveAttribute('href', '/construction');
  });
});

describe('LoginPage — refusals', () => {
  it('explains a wrong department and points back to the sector selection', async () => {
    const user = userEvent.setup();
    renderLogin('/login/construction');
    await submit(user, 'LG-1002', 'Dispatch@2026');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('data-testid', 'login-error');
    expect(alert).toHaveAttribute('data-error', 'wrong_department');
    expect(alert).toHaveTextContent('This account belongs to another department. Go back and choose your own department.');
    expect(within(alert).getByRole('link', { name: 'Back to sector selection' })).toHaveAttribute('href', '/');
    expect(useAuth.getState().session).toBeNull();
  });

  it('asks for the missing fields, and drops the refusal of the attempt before', async () => {
    const user = userEvent.setup();
    renderLogin('/login/logistics');
    await submit(user, 'LG-1004', 'not-the-password');
    expect(screen.getByTestId('login-error')).toHaveAttribute('data-error', 'invalid_credentials');

    await submit(user, 'LG-1004', '');
    expect(screen.queryByTestId('login-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('login-password')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('login-password')).toHaveFocus();
    expect(screen.getByTestId('login-identifier')).not.toHaveAttribute('aria-invalid');
  });

  it('locks an account after five wrong passwords, for that account only', async () => {
    const user = userEvent.setup();
    renderLogin('/login/logistics');
    for (let attempt = 1; attempt <= 5; attempt++) {
      await submit(user, 'LG-1003', `wrong-${attempt}`);
      expect(screen.getByTestId('login-error')).toHaveAttribute('data-error', attempt < 5 ? 'invalid_credentials' : 'locked');
    }
    expect(screen.getByTestId('login-lock-seconds')).toHaveTextContent('60 seconds');
    expect(screen.getByTestId('login-submit')).toBeDisabled();

    // Another identifier is not locked: the button comes back as soon as it is typed.
    await user.clear(screen.getByTestId('login-identifier'));
    await user.type(screen.getByTestId('login-identifier'), 'LG-1001');
    expect(screen.getByTestId('login-submit')).toBeEnabled();

    // Back to the locked one, in other letter case: locked again.
    await user.clear(screen.getByTestId('login-identifier'));
    await user.type(screen.getByTestId('login-identifier'), 'lg-1003');
    expect(screen.getByTestId('login-submit')).toBeDisabled();
  });

  it('lifts the lock notice by itself once the minute is over', async () => {
    const user = userEvent.setup();
    renderLogin('/login/construction');
    for (let attempt = 1; attempt <= 5; attempt++) await submit(user, 'CN-2006', `wrong-${attempt}`);
    expect(screen.getByTestId('login-error')).toHaveAttribute('data-error', 'locked');

    clock += 61_000;
    // The countdown re-reads the lock twice a second.
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(screen.queryByTestId('login-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('login-submit')).toBeEnabled();
    await user.clear(screen.getByTestId('login-password'));
    await user.type(screen.getByTestId('login-password'), 'Survey@2026');
    await user.click(screen.getByTestId('login-submit'));
    expect(screen.getByTestId('probe')).toHaveTextContent('workspace /construction');
  });
});

describe('LoginPage — PIN pad', () => {
  it('signs in with a PIN of the department, and refuses an unknown one and one of another department', async () => {
    const user = userEvent.setup();
    renderLogin('/login/restaurants-cafe');
    await pressPin(user, '0000');
    expect(screen.getByTestId('login-error')).toHaveAttribute('data-error', 'invalid_credentials');
    expect(screen.getByTestId('login-error')).toHaveTextContent('This PIN is not recognised');

    // The logistics manager's approval PIN.
    await pressPin(user, '1313');
    expect(screen.getByTestId('login-error')).toHaveAttribute('data-error', 'wrong_department');
    expect(useAuth.getState().session).toBeNull();

    await pressPin(user, '1111');
    expect(screen.getByTestId('probe')).toHaveTextContent('workspace /restaurants-cafe');
    expect(useAuth.getState().session).toMatchObject({ userId: 'usr_rc-3002', workspace: 'restaurant', method: 'pin' });
  });

  it('keeps the pad locked after five wrong PINs — through the other tab, and through leaving the screen', async () => {
    const user = userEvent.setup();
    const first = renderLogin('/login/restaurants-cafe');
    for (let attempt = 1; attempt <= 5; attempt++) await pressPin(user, '0000');
    expect(screen.getByTestId('login-error')).toHaveAttribute('data-error', 'locked');
    expect(screen.getByTestId('pin-key-1')).toBeDisabled();

    await user.click(screen.getByTestId('login-tab-password'));
    expect(screen.queryByTestId('login-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('login-submit')).toBeEnabled();
    await user.click(screen.getByTestId('login-tab-pin'));
    expect(screen.getByTestId('login-error')).toHaveAttribute('data-error', 'locked');
    expect(screen.getByTestId('pin-key-1')).toBeDisabled();

    first.unmount();
    renderLogin('/login/restaurants-cafe');
    expect(screen.getByTestId('login-error')).toHaveAttribute('data-error', 'locked');
    expect(screen.getByTestId('pin-key-1')).toBeDisabled();
  });
});
