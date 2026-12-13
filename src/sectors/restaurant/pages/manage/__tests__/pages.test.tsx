import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GENESIS_HASH, useAudit } from '@/core/audit';
import { DEMO_ACCOUNTS, login, useAuth, type Role } from '@/core/auth';
import { addMonths, todayISO } from '@/core/date';
import { ShellContext, type ShellContextValue } from '@/core/layout/context';
import { useLedger } from '@/core/ledger';
import { useNumbering } from '@/core/numbering';
import { WORKSPACES } from '@/core/sectors';
import { useSettings } from '@/core/settings';
import { ToastProvider } from '@/core/ui';
import { buildRestaurantSeed, complianceDocs, findBranch, getRestaurant, useRestaurant } from '@/sectors/restaurant/data';
import AnalyticsPage from '../AnalyticsPage';
import BranchesPage from '../BranchesPage';
import CompliancePage from '../CompliancePage';
import DashboardPage from '../DashboardPage';
import MenuPage from '../MenuPage';
import { routes, useComplianceBadge } from '../routes';

/** Mid-morning in Oman, so the seeded day already holds receipts. */
const NOW = Date.parse(`${todayISO()}T06:30:00.000Z`);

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

function show(page: ReactNode, at = '') {
  return render(
    <MemoryRouter initialEntries={[`/restaurants-cafe/${at}`]}>
      <ShellContext.Provider value={shell}>
        <ToastProvider>{page}</ToastProvider>
      </ShellContext.Provider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useSettings.setState({ lang: 'en', vatEnabled: true, vatRatePct: 5, menuPricesIncludeVat: true });
  useRestaurant.setState(buildRestaurantSeed(NOW).data, true);
  useLedger.setState({ entries: [], seededKeys: [] });
  useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] });
  useNumbering.setState({ counters: {} });
  signIn('restaurant_manager');
});
afterEach(() => {
  useAuth.setState({ session: null });
});

describe('management module manifest', () => {
  it('declares the five manager routes of the sector route map', () => {
    expect(routes.map((route) => route.path)).toEqual(['', 'analytics', 'menu', 'compliance', 'branches']);
    for (const route of routes) expect(route.roles).toEqual(['restaurant_manager']);
    expect(routes.some((route) => route.fullscreen || route.path === '*')).toBe(false);
  });

  it('badges compliance with the expired and critical documents', () => {
    const expected = complianceDocs(getRestaurant()).filter((alert) => alert.status === 'expired' || alert.status === 'critical').length;
    expect(expected).toBe(2);
    expect(renderHook(() => useComplianceBadge()).result.current).toBe(expected);
  });
});

describe('screens', () => {
  it('renders the dashboard with today at a glance', () => {
    show(<DashboardPage />);
    expect(screen.getByRole('heading', { name: 'Branch dashboard' })).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-tiles')).toHaveTextContent('Net sales today');
    expect(screen.getByTestId('attention-compliance-expired')).toHaveTextContent('Licences and cards that have expired');
  });

  it('renders analytics for the period in the address', () => {
    show(<AnalyticsPage />, 'analytics?period=30d');
    expect(screen.getByRole('heading', { name: 'Café analytics' })).toBeInTheDocument();
    expect(screen.getByTestId('analytics-range')).toHaveTextContent('(30 days)');
  });

  it('marks an item sold out from the menu', () => {
    show(<MenuPage />, 'menu');
    const row = screen.getByText('Balaleet').closest('tr')!;
    fireEvent.click(within(row).getByRole('switch'));
    expect(getRestaurant().items.find((item) => item.id === 'itm_balaleet')!.available).toBe(false);
  });

  it('renews an expired health card', () => {
    show(<CompliancePage />, 'compliance');
    fireEvent.click(screen.getByTestId('compliance-renew-HC-109852'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByTestId('compliance-renew-save'));
    const doc = getRestaurant().compliance.find((candidate) => candidate.history.some((period) => period.number === 'HC-109852'))!;
    expect(doc.expiryDate).toBe(addMonths(todayISO(), 12));
    expect(complianceDocs(getRestaurant()).filter((alert) => alert.status === 'expired')).toHaveLength(0);
  });

  it('asks for the health card of a staff member who has none, with the holder filled in', () => {
    useRestaurant.setState((state) => ({ compliance: state.compliance.filter((doc) => doc.holderId !== 'RC-3005') }));
    show(<CompliancePage />, 'compliance');
    const button = screen.getByRole('button', { name: /^Add card for / });
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Add a compliance document' });
    expect((dialog.querySelector('select[name="type"]') as HTMLSelectElement).value).toBe('health_card');
    expect((dialog.querySelector('input[lang="en"]') as HTMLInputElement).value).toMatch(/^Health card: /);
    fireEvent.change(dialog.querySelector('input[name="number"]')!, { target: { value: 'HC-200001' } });
    fireEvent.click(within(dialog).getByTestId('compliance-doc-save'));
    const card = getRestaurant().compliance.find((doc) => doc.number === 'HC-200001')!;
    expect(card).toMatchObject({ type: 'health_card', holderId: 'RC-3005' });
    expect(screen.queryByRole('button', { name: /^Add card for / })).toBeNull();
  });

  it('nudges a table with the arrow keys and saves the floor plan', () => {
    show(<BranchesPage />, 'branches');
    const before = findBranch(getRestaurant(), getRestaurant().activeBranchId)!.tables.find((table) => table.label === 'T2')!;
    const tile = screen.getByTestId('floor-table-T2');
    fireEvent.keyDown(tile, { key: 'ArrowRight' });
    fireEvent.keyDown(tile, { key: 'ArrowDown', shiftKey: true });
    fireEvent.click(screen.getByTestId('floor-save'));
    const after = findBranch(getRestaurant(), getRestaurant().activeBranchId)!.tables.find((table) => table.label === 'T2')!;
    expect([after.x, after.y]).toEqual([before.x + 1, before.y + 5]);
  });

  it('refuses a duplicate branch code before the store is asked', () => {
    show(<BranchesPage />, 'branches');
    fireEvent.click(screen.getByTestId('branch-add'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(dialog.querySelector('input[name="id"]')!, { target: { value: 'br1-mawaleh' } });
    expect(dialog).toHaveTextContent('A branch with this code already exists.');
    expect(within(dialog).getByTestId('branch-save')).toBeDisabled();
  });
});
