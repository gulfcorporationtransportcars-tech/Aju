import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GENESIS_HASH, useAudit } from '@/core/audit';
import { DEMO_ACCOUNTS, login, useAuth, type Role } from '@/core/auth';
import { todayISO } from '@/core/date';
import { ShellContext, type ShellContextValue } from '@/core/layout/context';
import { useLedger } from '@/core/ledger';
import { useNumbering } from '@/core/numbering';
import { WORKSPACES } from '@/core/sectors';
import { useSettings } from '@/core/settings';
import { ToastProvider } from '@/core/ui';
import {
  buildRestaurantSeed,
  expiredBatches,
  expiringBatches,
  findRecipe,
  getRestaurant,
  inventoryRows,
  itemCosting,
  lowStockIngredients,
  useRestaurant,
} from '@/sectors/restaurant/data';
import InventoryPage from '../InventoryPage';
import RecipesPage from '../RecipesPage';
import RestockPage from '../RestockPage';
import WastagePage from '../WastagePage';
import { EXPIRY_ALERT_DAYS } from '../lib';
import { routes, useInventoryBadge } from '../routes';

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

function frame(at: string) {
  return function Frame({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter initialEntries={[`/restaurants-cafe/${at}`]}>
        <ShellContext.Provider value={shell}>
          <ToastProvider>{children}</ToastProvider>
        </ShellContext.Provider>
      </MemoryRouter>
    );
  };
}

const data = () => getRestaurant();
const stockOf = (id: string) => inventoryRows(data()).find((row) => row.id === id)!;

beforeEach(() => {
  useSettings.setState({ lang: 'en', vatEnabled: true, vatRatePct: 5, menuPricesIncludeVat: true });
  useRestaurant.setState(buildRestaurantSeed(NOW).data, true);
  useLedger.setState({ entries: [], seededKeys: [] });
  useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] });
  useNumbering.setState({ counters: {} });
});
afterEach(() => {
  useAuth.setState({ session: null });
});

describe('kitchen module manifest', () => {
  it('declares the four routes with the roles of the sector route map', () => {
    expect(routes.map((route) => route.path)).toEqual(['recipes', 'inventory', 'wastage', 'restock']);
    const roles = Object.fromEntries(routes.map((route) => [route.path, route.roles]));
    expect(roles.recipes).toEqual(['restaurant_manager', 'chef']);
    expect(roles.inventory).toEqual(['restaurant_manager', 'chef', 'barista']);
    expect(roles.wastage).toEqual(['restaurant_manager', 'chef', 'barista']);
    expect(roles.restock).toEqual(['restaurant_manager', 'chef']);
    expect(routes.some((route) => route.fullscreen || route.path === '*')).toBe(false);
  });

  it('badges the inventory item with low stock plus expiring and expired lots', () => {
    const expected = lowStockIngredients(data()).length + expiringBatches(data(), EXPIRY_ALERT_DAYS).length + expiredBatches(data()).length;
    expect(expected).toBeGreaterThan(5);
    expect(renderHook(() => useInventoryBadge()).result.current).toBe(expected);
  });
});

describe('RecipesPage', () => {
  it('lists every dish and size with its costing and flags the ones above target', () => {
    signIn('restaurant_manager');
    render(<RecipesPage />, { wrapper: frame('recipes') });
    const rows = itemCosting(data());
    const over = rows.filter((row) => row.overTarget).length;
    expect(over).toBeGreaterThan(0);
    const tiles = within(screen.getByTestId('recipes-tiles'));
    expect(tiles.getByText(String(rows.length))).toBeInTheDocument();
    expect(tiles.getByText(String(over))).toBeInTheDocument();
    // Sorted by food cost, highest first: the first page starts with the flagged dishes.
    // The flag is a badge in the status column; on a phone it also travels with the figure as an icon and hidden text.
    const flags = () => screen.getAllByText('Above target').filter((element) => !element.classList.contains('sr-only'));
    const body = screen.getAllByRole('row').slice(1, 1 + over);
    for (const row of body) expect(within(row).getAllByText('Above target').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Above target only' }));
    expect(flags()).toHaveLength(over);
    expect(screen.getAllByText('Above target', { selector: '.sr-only' })).toHaveLength(over);
    expect(screen.queryByText('Within target')).not.toBeInTheDocument();
  });

  it('lets the manager change a recipe, and stores what was saved', () => {
    signIn('restaurant_manager');
    render(<RecipesPage />, { wrapper: frame('recipes?item=itm_water') });
    const dialog = within(screen.getByRole('dialog'));
    const save = screen.getByTestId('recipe-save');
    expect(save).toBeDisabled();
    const qty = dialog.getByLabelText('Quantity of line 1');
    fireEvent.change(qty, { target: { value: '2' } });
    fireEvent.blur(qty);
    expect(dialog.getByText('Unsaved changes')).toBeInTheDocument();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(findRecipe(data().recipes, 'itm_water', null)?.lines).toEqual([{ ingredientId: 'ing_water', qty: 2 }]);
    expect(screen.getByText('Recipe saved')).toBeInTheDocument();
    expect(save).toBeDisabled();
  });

  it('refuses to save a line without an ingredient or a quantity', () => {
    signIn('restaurant_manager');
    render(<RecipesPage />, { wrapper: frame('recipes?item=itm_water') });
    const dialog = within(screen.getByRole('dialog'));
    const stored = findRecipe(data().recipes, 'itm_water', null)!.lines;
    fireEvent.click(dialog.getByRole('button', { name: 'Add ingredient' }));
    fireEvent.click(screen.getByTestId('recipe-save'));
    expect(dialog.getAllByText('Choose an ingredient').length).toBeGreaterThan(0);
    expect(findRecipe(data().recipes, 'itm_water', null)!.lines).toEqual(stored);
  });

  it('lets the chef keep the dish recipes, but leaves add-on recipes to the manager', () => {
    signIn('chef');
    render(<RecipesPage />, { wrapper: frame('recipes?item=itm_water') });
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByText(/Only the branch manager can change them/)).not.toBeInTheDocument();
    const qty = dialog.getByLabelText('Quantity of line 1');
    fireEvent.change(qty, { target: { value: '3' } });
    fireEvent.blur(qty);
    fireEvent.click(screen.getByTestId('recipe-save'));
    expect(findRecipe(data().recipes, 'itm_water', null)?.lines).toEqual([{ ingredientId: 'ing_water', qty: 3 }]);
  });

  it('shows the chef add-on recipes without an edit button', () => {
    signIn('chef');
    const withAddons = data().items.find((item) => item.modifierGroupIds.length > 0)!;
    render(<RecipesPage />, { wrapper: frame(`recipes?item=${withAddons.id}`) });
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(/the branch manager changes them/)).toBeInTheDocument();
    expect(dialog.queryAllByTestId(/^addon-edit-/)).toHaveLength(0);
  });

  it('explains a link to a dish that is not on the menu', () => {
    signIn('restaurant_manager');
    render(<RecipesPage />, { wrapper: frame('recipes?item=itm_gone') });
    expect(within(screen.getByRole('dialog')).getAllByText('This dish is not on the menu').length).toBeGreaterThan(0);
  });
});

describe('InventoryPage', () => {
  it('shows the tiles the selectors compute and the expiry advice for each lot', () => {
    signIn('restaurant_manager');
    render(<InventoryPage />, { wrapper: frame('inventory') });
    const expiring = expiringBatches(data(), EXPIRY_ALERT_DAYS);
    const expired = expiredBatches(data());
    expect(expired.length).toBeGreaterThan(0);
    expect(expiring.length).toBeGreaterThan(0);
    expect(within(screen.getByTestId('inventory-tiles')).getByText(`Lots expiring within ${EXPIRY_ALERT_DAYS} days`)).toBeInTheDocument();
    // The panel shows the first six lots; the rest are one tap away.
    if (expired.length + expiring.length > 6) fireEvent.click(screen.getByRole('button', { name: `Show all ${expired.length + expiring.length}` }));
    const alerts = within(screen.getByTestId('expiry-alerts'));
    expect(alerts.getAllByRole('listitem')).toHaveLength(expired.length + expiring.length);
    // Lots past their date come first and are to be discarded.
    expect(alerts.getAllByText('Discard')).toHaveLength(expired.length);
    expect(screen.getByTestId('discard-expired')).toBeInTheDocument();
  });

  it('writes off the expired lots as wastage after a confirmation', () => {
    signIn('chef');
    render(<InventoryPage />, { wrapper: frame('inventory') });
    const expired = expiredBatches(data());
    const before = data().wastage.length;
    fireEvent.click(screen.getByTestId('discard-expired'));
    // Nothing happens until the cook confirms.
    expect(data().wastage).toHaveLength(before);
    const confirm = within(screen.getAllByRole('dialog').pop()!);
    fireEvent.click(confirm.getByRole('button', { name: 'Discard expired lots' }));
    expect(expiredBatches(data())).toHaveLength(0);
    expect(data().wastage.length).toBe(before + new Set(expired.map((alert) => alert.ingredient.id)).size);
    expect(data().wastage.slice(-1)[0]).toMatchObject({ reason: 'expired', by: 'RC-3004' });
    expect(screen.queryByTestId('discard-expired')).not.toBeInTheDocument();
  });

  it('keeps ingredient management to the manager', () => {
    signIn('barista');
    const { unmount } = render(<InventoryPage />, { wrapper: frame('inventory?ingredient=ing_milk') });
    expect(screen.queryByTestId('add-ingredient')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ingredient-count')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ingredient-edit')).not.toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Log wastage' })).toBeInTheDocument();
    // The barista cannot open the recipes screen, so dishes are named without a link to it.
    expect(within(screen.getByTestId('ingredient-uses')).queryAllByRole('link')).toHaveLength(0);
    unmount();

    signIn('restaurant_manager');
    render(<InventoryPage />, { wrapper: frame('inventory?ingredient=ing_milk') });
    expect(screen.getByTestId('add-ingredient')).toBeInTheDocument();
    expect(screen.getByTestId('ingredient-count')).toBeInTheDocument();
    expect(within(screen.getByTestId('ingredient-uses')).getAllByRole('link').length).toBeGreaterThan(0);
  });

  it('records a stock count with its variance and reason', () => {
    signIn('restaurant_manager');
    render(<InventoryPage />, { wrapper: frame('inventory?ingredient=ing_rice') });
    const before = stockOf('ing_rice');
    fireEvent.click(screen.getByTestId('ingredient-count'));
    const submit = screen.getByTestId('count-submit');
    expect(submit).toBeDisabled();
    const counted = screen.getByLabelText(/Counted quantity/);
    // Typed in kilograms: two kilograms less than the records.
    const typed = String(before.stockQty / 1000 - 2);
    fireEvent.change(counted, { target: { value: typed } });
    fireEvent.blur(counted);
    expect(within(screen.getByTestId('count-variance')).getByText(/Short by/)).toBeInTheDocument();
    // A difference needs a reason.
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Earlier miscount' }));
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(stockOf('ing_rice').stockQty).toBeCloseTo(before.stockQty - 2000, 3);
    expect(useAudit.getState().entries.slice(-1)[0]).toMatchObject({ action: 'stock', entity: 'ingredient', entityId: 'ing_rice' });
    expect(useAudit.getState().entries.slice(-1)[0]!.meta).toMatchObject({ note: 'Earlier miscount' });
    // The count shows among the movements of the ingredient.
    expect(within(screen.getByTestId('ingredient-movements')).getByText('Stock count')).toBeInTheDocument();
  });
});

describe('WastagePage', () => {
  it('logs wastage of an ingredient: the stock goes down and the cost is shown', () => {
    signIn('chef');
    render(<WastagePage />, { wrapper: frame('wastage?log=ing_tomato') });
    const before = stockOf('ing_tomato');
    const entries = data().wastage.length;
    const submit = screen.getByTestId('wastage-submit');
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /500\s*g/ }));
    fireEvent.click(screen.getByTestId('wastage-reason-spoiled'));
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(data().wastage).toHaveLength(entries + 1);
    const entry = data().wastage.slice(-1)[0]!;
    expect(entry).toMatchObject({ ingredientId: 'ing_tomato', qty: 500, reason: 'spoiled', by: 'RC-3004' });
    expect(stockOf('ing_tomato').stockQty).toBeCloseTo(before.stockQty - 500, 3);
    const result = within(screen.getByTestId('wastage-result'));
    expect(result.getByText(entry.number)).toBeInTheDocument();
    expect(result.getByText('Cost written off')).toBeInTheDocument();
  });

  it('will not write off more of an ingredient than the records hold', () => {
    signIn('barista');
    render(<WastagePage />, { wrapper: frame('wastage?log=ing_oat_milk') });
    const entries = data().wastage.length;
    const qty = screen.getByLabelText(/Quantity wasted/);
    fireEvent.change(qty, { target: { value: '500' } });
    fireEvent.blur(qty);
    fireEvent.click(screen.getByTestId('wastage-reason-dropped'));
    expect(screen.getByText(/That is more than the/)).toBeInTheDocument();
    expect(screen.getByTestId('wastage-submit')).toBeDisabled();
    expect(data().wastage).toHaveLength(entries);
  });

  it('counts only the chosen ingredient when the history is filtered by it', () => {
    signIn('restaurant_manager');
    render(<WastagePage />, { wrapper: frame('wastage?ingredient=ing_chicken') });
    const table = within(screen.getByRole('table', { name: 'Wastage entries of the period' }));
    const rows = table.getAllByRole('row').slice(1, -1);
    expect(rows.length).toBeGreaterThan(0);
    // Every listed entry wrote chicken off, on its own or inside a dish.
    const chicken = data().wastage.filter((entry) => entry.components.some((component) => component.ingredientId === 'ing_chicken'));
    for (const row of rows) {
      const number = within(row).getAllByText(/^WST-/)[0]!.textContent;
      expect(chicken.some((entry) => entry.number === number)).toBe(true);
    }
  });
});

describe('RestockPage', () => {
  it('lets the chef record a delivery but not pay the supplier', () => {
    signIn('chef');
    render(<RestockPage />, { wrapper: frame('restock?new=1') });
    expect(screen.getByText(/Paying suppliers is for the branch manager/)).toBeInTheDocument();
    expect(screen.getByTestId('new-restock')).toBeInTheDocument();
    const dialog = within(screen.getByRole('dialog'));
    // No "paid by" choice: the invoice is recorded on account.
    expect(dialog.getByTestId('restock-pay-later')).toBeInTheDocument();
    expect(dialog.queryByRole('combobox', { name: 'Payment' })).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Supplier restock invoices' })).toBeInTheDocument();
  });

  it('starts an invoice from the reorder list and refuses it until it is complete', () => {
    signIn('restaurant_manager');
    render(<RestockPage />, { wrapper: frame('restock') });
    const invoices = data().restocks.length;
    const low = lowStockIngredients(data());
    fireEvent.click(screen.getByTestId('reorder-start'));
    expect(screen.getAllByTestId(/^restock-line-\d+$/)).toHaveLength(low.length);
    fireEvent.click(screen.getByTestId('restock-submit'));
    expect(screen.getByText('Choose the supplier or enter a new one.')).toBeInTheDocument();
    expect(screen.getByText('Enter the number printed on the supplier’s invoice.')).toBeInTheDocument();
    expect(screen.getByTestId('restock-submit')).toBeDisabled();
    expect(data().restocks).toHaveLength(invoices);
  });

  it('opens an invoice from the address and offers the payment to the manager only', () => {
    const unpaid = data().restocks.find((invoice) => invoice.paymentStatus === 'unpaid')!;
    signIn('restaurant_manager');
    const { unmount } = render(<RestockPage />, { wrapper: frame(`restock?invoice=${unpaid.number}`) });
    expect(within(screen.getByRole('dialog')).getByText(unpaid.supplierInvoiceNo)).toBeInTheDocument();
    expect(screen.getByTestId('restock-pay')).toBeInTheDocument();
    expect(screen.getByTestId('restock-print')).toBeInTheDocument();
    unmount();
    signIn('chef');
    render(<RestockPage />, { wrapper: frame(`restock?invoice=${unpaid.number}`) });
    expect(screen.queryByTestId('restock-pay')).not.toBeInTheDocument();
    expect(screen.getByTestId('restock-print')).toBeInTheDocument();
  });
});
