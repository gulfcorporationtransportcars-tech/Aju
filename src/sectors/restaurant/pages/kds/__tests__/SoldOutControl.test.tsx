import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS, login, useAuth, type Role } from '@/core/auth';
import { useSettings } from '@/core/settings';
import { ToastProvider } from '@/core/ui';
import { buildRestaurantSeed, findMenuItem, getRestaurant, useRestaurant } from '@/sectors/restaurant/data';
import { SoldOutControl } from '../components/SoldOutControl';

function signIn(role: Role): void {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role)!;
  useAuth.setState({ session: null });
  const result = login('restaurant', account.employeeId, account.password);
  if (!result.ok) throw new Error(`sign-in failed: ${result.error}`);
}

function renderControl(view: 'kitchen' | 'barista' | 'all') {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <SoldOutControl view={view} />
      </ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useRestaurant.setState(buildRestaurantSeed(Date.parse('2026-12-12T09:30:00.000Z')).data, true);
  useSettings.setState({ lang: 'en' });
});

describe('sold-out items on the kitchen display', () => {
  it('lets the chef switch a dish of the station off and back on, and the till sees it at once', () => {
    signIn('chef');
    renderControl('kitchen');
    fireEvent.click(screen.getByTestId('kds-sold-out'));
    const drawer = screen.getByTestId('kds-sold-out-drawer');
    // Only the hot kitchen's dishes: no coffee.
    expect(within(drawer).queryByText('Cappuccino')).toBeNull();
    const biryani = within(drawer).getByRole('switch', { name: /Chicken biryani/ });
    expect(biryani).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(biryani);
    expect(findMenuItem(getRestaurant(), 'itm_chicken_biryani')?.available).toBe(false);
    expect(within(drawer).getByRole('switch', { name: /Chicken biryani/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('kds-sold-out')).toHaveTextContent('1');
    fireEvent.click(within(drawer).getByRole('switch', { name: /Chicken biryani/ }));
    expect(findMenuItem(getRestaurant(), 'itm_chicken_biryani')?.available).toBe(true);
  });

  it('filters by name in either language and shows the barista only the drinks', () => {
    signIn('barista');
    renderControl('barista');
    fireEvent.click(screen.getByTestId('kds-sold-out'));
    const drawer = screen.getByTestId('kds-sold-out-drawer');
    expect(within(drawer).queryByText('Chicken biryani')).toBeNull();
    fireEvent.change(within(drawer).getByRole('searchbox'), { target: { value: 'كرك' } });
    const names = within(drawer)
      .getAllByRole('switch')
      .map((el) => el.closest('label')?.textContent ?? '');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(/karak/i);
  });

  it('is not offered to a role that may not mark items sold out', () => {
    signIn('waiter');
    renderControl('all');
    expect(screen.queryByTestId('kds-sold-out')).toBeNull();
  });
});
