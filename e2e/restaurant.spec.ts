/**
 * Restaurants & Cafés (S28): role-based navigation, the café's core journeys end to end through the screens,
 * the language switch and three-decimal money on the printed paper.
 *
 *   E2E_PORT=5329 npx playwright test e2e/restaurant.spec.ts --trace off
 *
 * Every test starts from a fresh browser context, so the device seeds a fresh demo day (relative to the moment
 * of the run, deterministic otherwise). The touch screens are driven at 1024×768 — the tablet the till and the
 * kitchen display are designed for. The till and the kitchen display are two windows of the SAME context (one
 * device, one store), each signed in as its own person, as in the café.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type Locator, type Page } from '@playwright/test';
import { OWNER, setLang, signIn, signInWithPin, STAFF, enterPin, expectInWorkspace } from './helpers';

const SLUG = 'restaurants-cafe';
const BASE = `/${SLUG}`;
const [MANAGER, CASHIER, WAITER, CHEF, BARISTA] = STAFF[SLUG];
const TABLET = { width: 1024, height: 768 };

/** An amount as the screens print it: three decimals, with or without the currency. */
const AMOUNT = /\d{1,3}(?:,\d{3})*\.\d{3}/;

/** The first amount in a text, in baisa. */
function baisaOf(text: string): number {
  const match = text.match(AMOUNT);
  if (!match) throw new Error(`no amount in "${text}"`);
  return Math.round(Number(match[0].replace(/,/g, '')) * 1000);
}

/** Open a page of the workspace and wait for the shell. */
async function go(page: Page, path: string): Promise<void> {
  await page.goto(`${BASE}/${path}`);
  await expect(page.getByTestId('user-menu')).toBeVisible();
}

async function openPos(page: Page): Promise<void> {
  await go(page, 'pos');
  await expect(page.getByTestId('pos')).toBeVisible();
}

/** Another person takes over this window (the account menu's "Switch user"), by PIN. */
async function switchUser(page: Page, pin: string): Promise<void> {
  await page.goto(`/login/${SLUG}?switch=1`);
  await enterPin(page, pin);
  await expectInWorkspace(page, SLUG);
}

/** A second window of the same device, signed in as someone else. */
async function secondWindow(page: Page, pin: string): Promise<Page> {
  const other = await page.context().newPage();
  await switchUser(other, pin);
  return other;
}

/** Keys of the PIN pad in the dialog on top. */
async function keyPin(page: Page, pin: string): Promise<void> {
  for (const digit of pin) await page.getByTestId(`pin-key-${digit}`).last().click();
}

async function mode(page: Page, value: 'dine_in' | 'takeaway' | 'drive_up' | 'delivery'): Promise<void> {
  await page.getByTestId(`pos-mode-${value}`).click();
}

/** Seat guests at a free table on the floor map. */
async function seat(page: Page, table: string, guests = 2): Promise<void> {
  await mode(page, 'dine_in');
  const map = page.getByTestId('pos-open-map');
  if (await map.isVisible().catch(() => false)) await map.click();
  await page.getByTestId(`pos-table-${table}`).first().click();
  await page.getByTestId(`pos-guests-${guests}`).click();
  await page.getByTestId('pos-guests-start').click();
}

interface ItemChoice {
  size?: string;
  options?: string[];
  note?: string;
}

/** Add a menu item to the order on screen, through the menu search and, when it has options, its item sheet. */
async function addItem(page: Page, itemId: string, search: string, choice: ItemChoice = {}): Promise<void> {
  const tile = page.getByTestId(`pos-item-${itemId}`).first();
  if (!(await tile.isVisible().catch(() => false))) {
    await page.getByRole('searchbox').first().fill(search);
  }
  await tile.click();
  const submit = page.getByTestId('pos-sheet-submit');
  if (await submit.isVisible({ timeout: 1500 }).catch(() => false)) {
    if (choice.size) await page.getByTestId(`pos-size-${choice.size}`).click();
    for (const option of choice.options ?? []) await page.getByTestId(`pos-option-${option}`).click();
    if (choice.note) await page.getByTestId('pos-sheet-note').fill(choice.note);
    await submit.click();
    await expect(submit).toBeHidden();
  }
  const searchbox = page.getByRole('searchbox').first();
  if ((await searchbox.inputValue().catch(() => '')) !== '') await searchbox.fill('');
}

async function cartTotal(page: Page): Promise<number> {
  return baisaOf(await page.getByTestId('pos-cart-total').innerText());
}

async function openCheckout(page: Page): Promise<Locator> {
  await page.getByTestId('pos-pay').click();
  const dialog = page.getByTestId('checkout');
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Finish a payment and return the payment-complete view. */
async function completePayment(page: Page): Promise<Locator> {
  await page.getByTestId('checkout-complete').click();
  const done = page.getByTestId('checkout-done');
  await expect(done).toBeVisible();
  return done;
}

async function closeDone(page: Page): Promise<void> {
  await page.getByTestId('checkout-new-order').click();
  await expect(page.getByTestId('checkout-done')).toBeHidden();
}

/**
 * Every window the test opens is watched: an error or a React warning in the console fails the test (the till
 * and the kitchen display open second windows of the same context).
 */
const consoleProblems = new WeakMap<object, string[]>();
test.beforeEach(async ({ context }) => {
  const problems: string[] = [];
  consoleProblems.set(context, problems);
  const watch = (page: Page) => {
    page.on('console', (message) => {
      if (message.type() === 'error' || (message.type() === 'warning' && /Warning:|React/.test(message.text()))) problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  };
  context.pages().forEach(watch);
  context.on('page', watch);
});
test.afterEach(async ({ context }) => {
  expect(consoleProblems.get(context) ?? [], 'console errors and React warnings').toEqual([]);
});

/* -------------------------------------------------------------------------- */
/*  Roles                                                                     */
/* -------------------------------------------------------------------------- */

const NAV = ['pos', 'kds', 'orders', 'shift', 'recipes', 'inventory', 'wastage', 'restock', '', 'analytics', 'menu', 'compliance', 'branches'] as const;
type NavPath = (typeof NAV)[number];

const ROLE_CASES: { who: string; account: typeof MANAGER; home: string; pages: NavPath[] }[] = [
  { who: 'manager', account: MANAGER, home: '', pages: [...NAV] },
  { who: 'cashier', account: CASHIER, home: 'pos', pages: ['pos', 'kds', 'orders', 'shift'] },
  { who: 'waiter', account: WAITER, home: 'pos', pages: ['pos'] },
  { who: 'chef', account: CHEF, home: 'kds', pages: ['kds', 'recipes', 'inventory', 'wastage', 'restock'] },
  { who: 'barista', account: BARISTA, home: 'kds', pages: ['kds', 'inventory', 'wastage'] },
  { who: 'group owner', account: OWNER, home: '', pages: [...NAV] },
];

test.describe('roles', () => {
  for (const { who, account, home, pages } of ROLE_CASES) {
    test(`the ${who} lands on their home, sees only their pages and is refused the others`, async ({ page }) => {
      await setLang(page, 'en');
      await signIn(page, SLUG, account.employeeId, account.password);
      await expect(page).toHaveURL(new RegExp(`${BASE}${home ? `/${home}` : ''}/?(?:\\?.*)?$`));
      // The sidebar is docked beside the ordinary pages (the touch screens fold it away): look at it on one.
      const ordinary = pages.find((path) => path !== 'pos' && path !== 'kds');
      await go(page, ordinary ?? 'analytics');
      const links = await page.locator(`nav a[href^="${BASE}"]`).evaluateAll((anchors, base) => anchors.map((a) => (a.getAttribute('href') ?? '').slice(base.length).replace(/^\//, '')), BASE);
      expect([...links].sort()).toEqual([...pages].sort());
      for (const path of NAV) {
        if (pages.includes(path) || path === '') continue;
        await go(page, path);
        await expect(page.getByText('Your role does not have access to this page')).toBeVisible();
      }
    });
  }

  test('the waiter cannot take payment or work the drawer, the chef cannot sell or manage, the cashier cannot edit the menu', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await setLang(page, 'en');
    await signInWithPin(page, WAITER.pin ?? '2222');
    await expect(page).toHaveURL(new RegExp(`${BASE}/pos`));
    await seat(page, 'T7');
    await addItem(page, 'itm_karak', 'Karak');
    await expect(page.getByTestId('pos-pay')).toBeDisabled();
    await expect(page.getByTestId('pos-pay-hint')).toBeVisible();
    await go(page, 'shift');
    await expect(page.getByText('Your role does not have access to this page')).toBeVisible();

    await switchUser(page, '3333');
    await expect(page).toHaveURL(new RegExp(`${BASE}/kds`));
    await expect(page.getByTestId('kds-board')).toBeVisible();
    for (const path of ['pos', 'menu', 'analytics', 'orders']) {
      await go(page, path);
      await expect(page.getByText('Your role does not have access to this page')).toBeVisible();
    }
    // The kitchen receives deliveries: the chef records a restock invoice; paying the supplier stays with the manager.
    await go(page, 'restock');
    await expect(page.getByTestId('new-restock')).toBeVisible();
    await expect(page.getByText('Paying suppliers is for the branch manager.')).toBeVisible();
    // The workspace root (the manager's dashboard) sends the chef back to the kitchen display.
    await page.goto(BASE);
    await expect(page).toHaveURL(new RegExp(`${BASE}/kds`));

    await switchUser(page, '1111');
    await go(page, 'menu');
    await expect(page.getByText('Your role does not have access to this page')).toBeVisible();
  });
});

/* -------------------------------------------------------------------------- */
/*  Journeys                                                                  */
/* -------------------------------------------------------------------------- */

test.describe('journeys', () => {
  test.use({ viewport: TABLET });
  test.beforeEach(async ({ page }) => {
    await setLang(page, 'en');
  });

  test('1. dine-in: open the shift, seat a table, the kitchen and the barista bump, pay cash, the table frees', async ({ page }) => {
    test.setTimeout(120_000);
    await signInWithPin(page, CASHIER.pin ?? '1111');

    // The seeded shift is still open: count the drawer and close it (orders are open, so with a manager's PIN) …
    await go(page, 'shift');
    await expect(page.getByTestId('close-shift').or(page.getByTestId('open-shift-submit'))).toBeVisible();
    if (await page.getByTestId('close-shift').isVisible()) {
      await page.getByTestId('close-shift').click();
      // A blind count by denomination: six 20-rial notes.
      await page.getByRole('textbox', { name: 'Pieces of 20 rials' }).fill('6');
      await expect(page.getByTestId('close-count-total')).toContainText('120.000');
      await page.getByRole('checkbox', { name: /Close the shift anyway/ }).check();
      await page.getByTestId('close-submit').click();
      await keyPin(page, '1234');
      await expect(page.getByTestId('z-report')).toBeVisible();
      await page.getByTestId('z-close').click();
    }
    // … and open a new one with an opening float.
    await page.getByTestId('open-float-quick-50000').click();
    await page.getByTestId('open-shift-submit').click();
    await expect(page.getByTestId('live-shift')).toBeVisible();

    await openPos(page);
    await seat(page, 'T7', 2);
    await addItem(page, 'itm_chicken_biryani', 'biryani', { size: 'large', options: ['opt_medium', 'opt_add_egg'], note: 'No onion please' });
    await addItem(page, 'itm_americano', 'Americano');
    await expect(page.getByTestId('pos-line-draft')).toHaveCount(2);
    await page.getByTestId('pos-send').click();
    await expect(page.getByTestId('pos-line-sent')).toHaveCount(2);

    // The hot kitchen shows the meal (not the coffee), with its note and a running timer.
    const kitchen = await secondWindow(page, CHEF.pin ?? '3333');
    await expect(kitchen).toHaveURL(new RegExp(`${BASE}/kds`));
    const meal = kitchen.getByTestId('kds-ticket').filter({ hasText: 'T7' });
    await expect(meal).toHaveCount(1);
    await expect(meal).toContainText('Chicken biryani');
    await expect(meal).toContainText('No onion please');
    await expect(meal).not.toContainText('Americano');
    await expect(meal.getByTestId('kds-ticket-timer')).toHaveText(/\d{2}:\d{2}/);
    await expect(meal.getByTestId('kds-ticket-state')).toContainText('New');
    await meal.getByTestId('kds-start').click();
    await expect(meal.getByTestId('kds-ticket-state')).toContainText('Preparing');
    // The display ignores a tap for a moment after a card moves, so a double tap cannot hit the next ticket.
    await kitchen.waitForTimeout(600);
    await meal.getByTestId('kds-bump').click();
    await expect(kitchen.getByTestId('kds-ready-lane').getByTestId('kds-ticket').filter({ hasText: 'T7' })).toBeVisible();

    // The barista station shows the coffee.
    const bar = await secondWindow(page, BARISTA.pin ?? '4444');
    const coffee = bar.getByTestId('kds-ticket').filter({ hasText: 'T7' });
    await expect(coffee).toContainText('Americano');
    await expect(coffee).not.toContainText('Chicken biryani');
    await coffee.getByTestId('kds-start').click();
    await expect(coffee.getByTestId('kds-ticket-state')).toContainText('Preparing');
    await bar.waitForTimeout(600);
    await coffee.getByTestId('kds-bump').click();
    await expect(bar.getByTestId('kds-ready-lane').getByTestId('kds-ticket').filter({ hasText: 'T7' })).toBeVisible();

    // Back at the till: both lines are ready; take cash with the next note above the total.
    await page.bringToFront();
    await expect(page.locator('[data-testid="pos-line-sent"][data-status="ready"]')).toHaveCount(2);
    const total = await cartTotal(page);
    await openCheckout(page);
    const quick = page.getByTestId('checkout-quick-1');
    const tendered = baisaOf(await quick.innerText());
    expect(tendered).toBeGreaterThan(total);
    await quick.click();
    await expect(page.getByTestId('checkout-change-live')).toContainText(new RegExp(((tendered - total) / 1000).toFixed(3).replace('.', '\\.')));
    const done = await completePayment(page);
    const change = await page.getByTestId('checkout-change').innerText();
    expect(change).toMatch(AMOUNT);
    expect(baisaOf(change)).toBe(tendered - total);

    // The 80mm receipt: bilingual, with C.R., TIN and VAT, three decimals.
    const receipt = done.getByTestId('checkout-receipt-preview');
    await expect(receipt).toContainText('1248706');
    await expect(receipt).toContainText('1367238');
    await expect(receipt).toContainText('Chicken biryani');
    await expect(receipt).toContainText('برياني دجاج');
    await expect(receipt).toContainText(/VAT/);
    await expect(receipt).toContainText(/ضريبة/);
    await expect(receipt).toContainText((total / 1000).toFixed(3));
    await closeDone(page);

    // The table is free again, its timer gone.
    await mode(page, 'dine_in');
    const t7 = page.getByTestId('pos-table-T7').first();
    await expect(t7).toContainText('Free');
    await expect(t7).not.toContainText(/\d{1,2}:\d{2}/);
  });

  test('2. takeaway by card, drive-up with the car, a delivery-app order, and a bill paid part cash part card', async ({ page }) => {
    test.setTimeout(90_000);
    await signInWithPin(page, CASHIER.pin ?? '1111');
    await openPos(page);

    // Takeaway paid by card.
    await mode(page, 'takeaway');
    await addItem(page, 'itm_karak', 'Karak');
    await addItem(page, 'itm_cheesecake', 'cheesecake');
    const takeawayTotal = await cartTotal(page);
    await openCheckout(page);
    await page.getByTestId('checkout-method-card').click();
    expect(baisaOf(await page.getByTestId('checkout-amount').inputValue())).toBe(takeawayTotal);
    await page.getByTestId('checkout-reference').fill('4821');
    let done = await completePayment(page);
    await expect(done.getByTestId('checkout-done-tenders')).toContainText('Card');
    await closeDone(page);

    // Drive-up / curbside with the car's plate and description.
    await mode(page, 'drive_up');
    await page.getByTestId('pos-new-order').click();
    await page.getByTestId('pos-details-plate').fill('31415 MS');
    await page.getByTestId('pos-details-submit').click();
    await addItem(page, 'itm_americano', 'Americano');
    await expect(page.getByTestId('pos-cart-header')).toContainText('31415 MS');
    await page.getByTestId('pos-send').click();
    await openCheckout(page);
    await page.getByTestId('checkout-quick-0').click();
    done = await completePayment(page);
    await expect(done.getByTestId('checkout-receipt-preview')).toContainText('31415 MS');
    await closeDone(page);

    // A delivery-app order, settled by the app.
    await mode(page, 'delivery');
    await page.getByTestId('pos-new-order').click();
    await page.getByTestId('pos-details-ref').fill('TLB-5550001');
    await page.getByTestId('pos-details-submit').click();
    await addItem(page, 'itm_chicken_biryani', 'biryani', { options: ['opt_mild'] });
    await openCheckout(page);
    await expect(page.getByTestId('checkout-reference')).toHaveValue('TLB-5550001');
    done = await completePayment(page);
    await expect(done.getByTestId('checkout-done-tenders')).toContainText('Delivery app');
    await closeDone(page);

    // Split tender: 2.000 in cash, the rest on card.
    await mode(page, 'takeaway');
    await addItem(page, 'itm_chicken_biryani', 'biryani', { options: ['opt_hot'] });
    await addItem(page, 'itm_karak', 'Karak');
    const splitTotal = await cartTotal(page);
    await openCheckout(page);
    await page.getByTestId('keypad-2').click();
    await page.getByTestId('checkout-add-payment').click();
    await page.getByTestId('checkout-method-card').click();
    expect(baisaOf(await page.getByTestId('checkout-amount').inputValue())).toBe(splitTotal - 2000);
    done = await completePayment(page);
    await expect(done.getByTestId('checkout-done-tenders')).toContainText('Cash');
    await expect(done.getByTestId('checkout-done-tenders')).toContainText('Card');

    // All four in the orders register, paid.
    await closeDone(page);
    await go(page, 'orders');
    const register = page.locator('table');
    await expect(register).toContainText('31415 MS');
    await expect(register).toContainText('TLB-5550001');
  });

  test('3. split and merge: two tables merged into one bill, then that bill split evenly and each share paid', async ({ page }) => {
    test.setTimeout(90_000);
    await signInWithPin(page, WAITER.pin ?? '2222');
    await openPos(page);
    await seat(page, 'T7');
    await addItem(page, 'itm_chicken_biryani', 'biryani', { options: ['opt_mild'] });
    await page.getByTestId('pos-send').click();
    await seat(page, 'T8');
    await addItem(page, 'itm_americano', 'Americano');
    await page.getByTestId('pos-send').click();

    // T7's bill moves onto T8's: one bill, T7 free.
    await page.getByTestId('pos-merge').click();
    await page.getByTestId('merge-table').filter({ hasText: 'T7' }).click();
    await page.getByTestId('merge-confirm').click();
    await expect(page.getByTestId('merge')).toBeHidden();
    await expect(page.getByTestId('pos-line-sent')).toHaveCount(2);
    await expect(page.getByTestId('pos-cart-header')).toContainText('T8');
    const total = await cartTotal(page);
    await mode(page, 'dine_in');
    await expect(page.getByTestId('pos-table-T7').first()).toContainText('Free');

    // The cashier takes over the till and splits T8's bill between two guests, one paying cash, one card.
    await switchUser(page, CASHIER.pin ?? '1111');
    await openPos(page);
    await mode(page, 'dine_in');
    await page.getByTestId('pos-table-T8').first().click();
    await expect(page.getByTestId('pos-cart-header')).toContainText('T8');
    await page.getByTestId('pos-split').click();
    await page.getByTestId('split-mode-evenly').click();
    await page.getByTestId('split-guests-2').click();
    const shares = page.getByTestId('split-share');
    await expect(shares).toHaveCount(2);
    const amounts = await shares.evaluateAll((rows) => rows.map((row) => row.textContent ?? ''));
    expect(amounts.map(baisaOf).reduce((sum, value) => sum + value, 0)).toBe(total);

    await shares.nth(0).getByTestId('split-share-take').click();
    await page.getByTestId('share-quick-0').click();
    await page.getByTestId('split-share-record').click();
    await shares.nth(1).getByTestId('split-share-take').click();
    await page.getByTestId('share-method-card').click();
    await page.getByTestId('split-share-record').click();
    await expect(page.locator('[data-testid="split-share"][data-paid]')).toHaveCount(2);
    await page.getByTestId('split-complete').click();
    const done = page.getByTestId('checkout-done');
    await expect(done).toBeVisible();
    await expect(done.getByTestId('checkout-done-tenders')).toContainText('Cash');
    await expect(done.getByTestId('checkout-done-tenders')).toContainText('Card');
    await closeDone(page);
    await mode(page, 'dine_in');
    await expect(page.getByTestId('pos-table-T8').first()).toContainText('Free');
  });

  test('4. manager approval: a discount and a void each ask for the manager PIN, a wrong PIN is refused, the discount is on the receipt', async ({ page }) => {
    test.setTimeout(90_000);
    await signInWithPin(page, CASHIER.pin ?? '1111');
    await openPos(page);
    await seat(page, 'T7');
    await addItem(page, 'itm_chicken_biryani', 'biryani', { options: ['opt_mild'] });
    await addItem(page, 'itm_americano', 'Americano');
    await page.getByTestId('pos-send').click();
    const before = await cartTotal(page);

    // 10% for a loyal guest: refused with a wrong PIN, applied with the manager's.
    await page.getByTestId('pos-discount').click();
    await page.getByTestId('discount-pct-10').click();
    await page.getByTestId('reason-chip').nth(1).click();
    await keyPin(page, '0000');
    await expect(page.getByTestId('manager-approval')).toContainText(/not a manager PIN|wrong|incorrect/i);
    await expect(page.getByTestId('discount')).toBeVisible();
    await keyPin(page, '1234');
    await expect(page.getByTestId('discount')).toBeHidden();
    await expect(page.getByTestId('pos-cart-discount')).toBeVisible();
    await expect(page.getByTestId('pos-cart-discount-by')).toContainText(MANAGER.name.split(' ')[0]);
    const discounted = await cartTotal(page);
    expect(discounted).toBeLessThan(before);

    // Voiding the coffee that already went to the bar needs the PIN too.
    await page.getByTestId('pos-line-sent').filter({ hasText: 'Americano' }).click();
    await page.getByTestId('pos-line-void').first().click();
    await expect(page.getByTestId('void-line')).toBeVisible();
    await page.getByTestId('reason-chip').first().click();
    await keyPin(page, '0000');
    await expect(page.getByTestId('manager-approval')).toContainText(/not a manager PIN|wrong|incorrect/i);
    await keyPin(page, '1234');
    await expect(page.getByTestId('void-line')).toBeHidden();
    await expect(page.getByTestId('pos-line-void-row')).toHaveCount(1);
    const afterVoid = await cartTotal(page);
    expect(afterVoid).toBeLessThan(discounted);

    // Paid by card: the receipt shows the discount and who approved it.
    await openCheckout(page);
    await page.getByTestId('checkout-method-card').click();
    const done = await completePayment(page);
    const receipt = done.getByTestId('checkout-receipt-preview');
    await expect(receipt).toContainText(/Discount/);
    await expect(receipt).toContainText(MANAGER.name.split(' ')[0]);
    await expect(receipt).toContainText((afterVoid / 1000).toFixed(3));
  });

  test('5. stock follows sales: a sale deducts its recipe, alerts are raised, wastage and a restock invoice move the stock, costing shows margins', async ({ page }) => {
    test.setTimeout(120_000);
    await signInWithPin(page, MANAGER.pin ?? '1234');

    /** Eggs on the shelf, as the inventory table shows them. */
    const eggsOnHand = async (): Promise<number> => {
      await go(page, 'inventory');
      await page.getByRole('searchbox').first().fill('Eggs');
      const row = page.locator('tbody tr').filter({ hasText: /^Eggs/ }).first();
      const match = (await row.innerText()).match(/([\d,]+)\s*pcs/);
      if (!match) throw new Error('no eggs on hand');
      return Number(match[1].replace(/,/g, ''));
    };

    const before = await eggsOnHand();
    // A biryani with an added egg: the egg comes off the shelf with the sale.
    await openPos(page);
    await mode(page, 'takeaway');
    await addItem(page, 'itm_chicken_biryani', 'biryani', { size: 'large', options: ['opt_mild', 'opt_add_egg'] });
    await openCheckout(page);
    await page.getByTestId('checkout-quick-0').click();
    await completePayment(page);
    await closeDone(page);
    expect(await eggsOnHand()).toBe(before - 1);

    // Low stock and expiring perishables are flagged.
    await page.getByRole('searchbox').first().fill('');
    const tiles = page.getByTestId('inventory-tiles');
    await expect(tiles).toContainText(/Low|low/);
    await expect(page.locator('tbody tr').filter({ hasText: 'Oat milk' }).first()).toContainText('Low stock');
    await expect(page.getByTestId('expiry-alerts')).toBeVisible();

    // Log wastage: two eggs dropped.
    await go(page, 'wastage');
    await page.getByTestId('log-wastage').first().click();
    const ingredientKind = page.getByTestId('wastage-kind-ingredient');
    if (await ingredientKind.isVisible().catch(() => false)) await ingredientKind.click();
    await page.getByPlaceholder('Choose an ingredient').fill('Eggs');
    await page.getByRole('option', { name: /^Eggs/ }).first().click();
    await page.getByLabel('Quantity wasted').fill('2');
    await page.getByTestId('wastage-reason-dropped').click();
    await page.getByTestId('wastage-submit').click();
    await expect(page.getByTestId('wastage-result')).toContainText(/WST-\d{4}-\d+/);
    await page.getByTestId('wastage-done').click();
    expect(await eggsOnHand()).toBe(before - 3);

    // A supplier restock invoice for the reorder list: stock and average cost update.
    await go(page, 'restock');
    await page.getByTestId('reorder-start').click();
    await page.locator('select[name="restock-supplier"]').selectOption({ index: 1 });
    await page.locator('input[name="restock-invoice-no"]').fill('E2E-0001');
    await page.getByTestId('restock-submit').click();
    const received = page.getByTestId('restock-received');
    await expect(received).toBeVisible();
    await expect(received).toContainText('Oat milk');
    await page.getByTestId('restock-done').click();
    await expect(page.locator('tbody').first()).toContainText('E2E-0001');
    await go(page, 'inventory');
    await page.getByRole('searchbox').first().fill('Oat milk');
    await expect(page.locator('tbody tr').filter({ hasText: 'Oat milk' }).first()).not.toContainText('Low stock');

    // Recipe costing: cost, food-cost % and margin per dish.
    await go(page, 'recipes');
    await page.getByRole('searchbox').first().fill('biryani');
    const dish = page.locator('tbody tr').filter({ hasText: 'Chicken biryani' }).first();
    await expect(dish).toContainText(AMOUNT);
    await expect(dish).toContainText(/\d+\.\d%/);
  });

  test('6. cash drawer: a cash drop mid-shift, then a blind close and the Z-report on 80mm', async ({ page }) => {
    test.setTimeout(90_000);
    await signInWithPin(page, CASHIER.pin ?? '1111');
    await go(page, 'shift');
    await expect(page.getByTestId('live-shift').or(page.getByTestId('open-shift-submit'))).toBeVisible();
    if (await page.getByTestId('open-shift-submit').isVisible()) {
      await page.getByTestId('open-float-quick-50000').click();
      await page.getByTestId('open-shift-submit').click();
    }
    await expect(page.getByTestId('live-shift')).toBeVisible();
    // Blind: the expected cash is not on the screen while the shift is open — nor any figure it could be worked
    // out from (cash, card or app takings, sales totals, refund amounts): the cashier sees counts only.
    await expect(page.getByText('Expected cash')).toHaveCount(0);
    await expect(page.getByTestId('shift-running')).toContainText('Counted at close');
    await expect(page.getByTestId('shift-running')).not.toContainText(AMOUNT);
    await expect(page.getByText('Sales by tender')).toHaveCount(0);

    await page.getByTestId('movement-drop').click();
    await page.locator('input[name="movement-amount"]').fill('10');
    await page.locator('input[name="movement-reason"]').fill('Drop to the safe');
    await page.getByTestId('movement-submit').click();
    const slip = page.getByRole('dialog').filter({ hasText: /drop slip/i });
    await expect(slip).toContainText('10.000');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('live-shift')).toContainText('10.000');
    // A drop larger than the drawer can hold is recorded, not refused: a refusal would bracket the expected cash.
    await page.getByTestId('movement-drop').click();
    await page.locator('input[name="movement-amount"]').fill('5000');
    await page.locator('input[name="movement-reason"]').fill('Probe');
    await page.getByTestId('movement-submit').click();
    await expect(page.getByRole('dialog').filter({ hasText: /drop slip/i })).toContainText('5,000.000');
    await page.keyboard.press('Escape');

    await page.getByTestId('close-shift').click();
    await expect(page.getByRole('dialog')).not.toContainText('Expected cash');
    await page.getByRole('textbox', { name: 'Pieces of 20 rials' }).fill('4');
    await page.getByRole('checkbox', { name: /Close the shift anyway/ }).check();
    await page.getByTestId('close-submit').click();
    await keyPin(page, '1234');
    const z = page.getByTestId('z-report');
    await expect(z).toBeVisible();
    await expect(z).toContainText('Expected cash');
    await expect(z).toContainText('80.000');
    await expect(z).toContainText('Cash drops');
    await expect(z).toContainText('Card');
    await expect(page.getByTestId('z-variance')).toContainText(/Over|Short|Balanced/);
    // The forced close names the manager who approved it; the sales are shown before and after refunds.
    await expect(z).toContainText('Approved by Aisha');
    await expect(z).toContainText('Net sales excl. VAT, after refunds');
    await expect(z).toContainText('Net collected');
    await page.getByTestId('z-print').click();
    const paper = page.locator('article[data-paper="receipt80"]').first();
    await expect(paper).toBeVisible();
    await expect(paper).toContainText('1248706');
    await expect(paper).toContainText(AMOUNT);
  });

  test('7. management: analytics populated, renewals listed, a new menu item sells on the POS, a second branch can be chosen', async ({ page }) => {
    test.setTimeout(120_000);
    await signInWithPin(page, MANAGER.pin ?? '1234');
    await expect(page).toHaveURL(new RegExp(`${BASE}/?$`));
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Branch dashboard');

    await go(page, 'analytics');
    for (const title of ['Daily revenue', 'Top 10 by quantity', 'Food cost trend', 'Peak-hour heatmap']) {
      await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByTestId('analytics-tiles')).toContainText(AMOUNT);

    await go(page, 'compliance');
    const register = page.locator('table').first();
    await expect(register).toContainText('L3326069');
    await expect(register).toContainText('Tenancy contract');
    await expect(register).toContainText('Health card');
    // A mistyped licence number is corrected in place (audited), not by a renewal.
    await page.getByRole('button', { name: 'Actions for Muscat Municipality licence' }).click();
    await page.getByRole('menuitem', { name: 'Edit details' }).click();
    const number = page.getByRole('dialog').getByLabel('Document number');
    await number.fill('L3326096');
    await page.getByTestId('compliance-doc-save').click();
    await expect(page.getByTestId('compliance-doc-save')).toBeHidden();
    await expect(register).toContainText('L3326096');

    // A new dish with a spice choice, on the till at once.
    await go(page, 'menu');
    await page.getByTestId('menu-add-item').first().click();
    await page.locator('select[name="categoryId"]').selectOption({ label: 'Main Meals' });
    await page.getByLabel('Name (English)').fill('Harees bowl');
    await page.getByLabel('Name (Arabic)').fill('صحن هريس');
    await page.locator('input[name="price"]').fill('1.900');
    await page.getByTestId('item-groups').getByText('Spice level').click();
    await page.getByTestId('item-save').click();
    await expect(page.getByTestId('item-save')).toBeHidden();
    await openPos(page);
    await mode(page, 'takeaway');
    await page.getByRole('searchbox').first().fill('Harees');
    const tile = page.locator('[data-testid^="pos-item-"]').filter({ hasText: 'Harees bowl' });
    await expect(tile).toContainText('1.900');
    await tile.click();
    await expect(page.getByTestId('pos-sheet-submit')).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('Spice level');

    // A second branch, and this device switched to it: the till shows its own floor.
    await go(page, 'branches');
    await page.getByTestId('branch-add').click();
    await page.locator('input[name="id"]').fill('BR2-QURUM');
    await page.getByLabel('Branch name (English)').fill('Qurum Branch');
    await page.locator('input[name="licenseNo"]').fill('L4410022');
    await page.getByTestId('branch-save').click();
    await expect(page.locator('table').first()).toContainText('Qurum Branch');
    await page.getByRole('button', { name: 'Actions for Qurum Branch' }).click();
    await page.getByRole('menuitem', { name: 'Work in this branch' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Switch branch' }).click();
    await expect(page.locator('table').first()).toContainText('This device');
    await go(page, '');
    await expect(page.locator('#workspace-main')).toContainText('Qurum Branch');

    // Its receipts carry its own letterhead: its name and municipal licence, not the head office's.
    await go(page, 'shift');
    await page.getByTestId('open-float-quick-50000').click();
    await page.getByTestId('open-shift-submit').click();
    await expect(page.getByTestId('live-shift')).toBeVisible();
    await openPos(page);
    await mode(page, 'takeaway');
    await addItem(page, 'itm_karak', 'Karak');
    await openCheckout(page);
    await page.getByTestId('checkout-quick-1').click();
    await completePayment(page);
    await page.getByTestId('checkout-print-receipt').click();
    const receipt = page.locator('article[data-paper="receipt80"]').first();
    await expect(receipt).toContainText('Qurum Branch');
    await expect(receipt).toContainText('L4410022');
    await expect(receipt).not.toContainText('Head Office');
  });
});

test.describe('robustness', () => {
  test('turning the tablet keeps the keyed tender and the payment-complete view, and the receipt prints itself', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await setLang(page, 'en');
    await signInWithPin(page, CASHIER.pin ?? '1111');
    await openPos(page);
    await mode(page, 'takeaway');
    await addItem(page, 'itm_karak', 'Karak');
    const checkout = await openCheckout(page);
    await page.getByTestId('checkout-quick-3').click();
    await expect(checkout).toContainText('4.700');
    // Portrait, then landscape again: the till changes layout, the dialog and what was keyed stay.
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(checkout).toContainText('4.700');
    await page.setViewportSize(TABLET);
    const done = await completePayment(page);
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(done).toBeVisible();
    await expect(done).toContainText('4.700');
    await expect(page.getByText('This order was closed on another screen.')).toHaveCount(0);
    // Printing lays the page out at 80mm: the receipt, not the till, is what prints.
    await page.getByTestId('checkout-print-receipt').click();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('[data-print-target] article[data-paper="receipt80"]')).toBeVisible();
    await expect(page.getByTestId('checkout-done')).toBeAttached();
    await page.emulateMedia({ media: 'screen' });
  });

  test('a reload on a browser profile that keeps its data never replaces the day with a new demo seed', async ({ baseURL }) => {
    test.setTimeout(90_000);
    const dir = mkdtempSync(join(tmpdir(), 'cafe-profile-'));
    const context = await chromium.launchPersistentContext(dir, { baseURL, viewport: TABLET });
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      page.on('console', (m) => console.log('DBGC', Math.round(performance.now()), m.type(), m.text().slice(0, 200)));
      await setLang(page, 'en');
      // The cashier lands on the till without another page load.
      await signInWithPin(page, CASHIER.pin ?? '1111');
      await expect(page.getByTestId('pos')).toBeVisible();
      await mode(page, 'takeaway');
      await addItem(page, 'itm_karak', 'Karak');
      await openCheckout(page);
      await page.getByTestId('checkout-quick-1').click();
      const done = await completePayment(page);
      const receiptNo = (await done.getByTestId('checkout-receipt-no').innerText()).match(/RC-\d{4}-\d+/)?.[0] ?? '';
      expect(receiptNo).not.toBe('');
      await page.waitForTimeout(1500);
      for (let load = 0; load < 3; load++) {
        await page.goto(`${BASE}/orders?order=${receiptNo}`);
        await expect(page.getByTestId('user-menu')).toBeVisible();
        console.log('DBG', load, await page.evaluate(() => JSON.stringify({ b: window.__darwasDeviceStore?.backend, s: window.__darwasDeviceStore?.sizes(), n: localStorage.getItem('darwas:v1:numbering') })));
        // The day comes back from the device database with the receipt: no "could not be read" notice, no
        // "this browser keeps no data" strip, and never a fresh demo day without the receipt.
        await expect(page.getByTestId('order-reprint')).toBeVisible();
        await expect(page.getByTestId('restaurant-data-unavailable')).toHaveCount(0);
        await expect(page.getByTestId('storage-notice')).toHaveCount(0);
        expect(await page.evaluate(() => window.__darwasDeviceStore?.backend)).toBe('indexeddb');
      }
      // The till is usable after the reloads.
      await go(page, 'pos');
      await expect(page.getByTestId('pos')).toBeVisible();
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('language and money', () => {
  test('the language switch flips the point of sale to Arabic, right to left, mid-order', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await setLang(page, 'en');
    await signInWithPin(page, CASHIER.pin ?? '1111');
    await openPos(page);
    await mode(page, 'takeaway');
    await addItem(page, 'itm_karak', 'Karak');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await page.getByRole('button', { name: /العربية/ }).first().click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.getByTestId('pos-cart')).toContainText('شاي كرك');
    await expect(page.getByTestId('pos-mode-takeaway')).toContainText('سفري');
  });

  test('money is printed with three decimals on the receipt, the Z-report and the goods receipt', async ({ page }) => {
    test.setTimeout(90_000);
    await setLang(page, 'en');
    await signInWithPin(page, MANAGER.pin ?? '1234');
    // A receipt of this test (the demo day may hold none yet just after midnight), reprinted from the orders register.
    await openPos(page);
    await mode(page, 'takeaway');
    await addItem(page, 'itm_karak', 'Karak');
    await openCheckout(page);
    await page.getByTestId('checkout-quick-1').click();
    const done = await completePayment(page);
    const receiptNo = (await done.getByTestId('checkout-receipt-no').innerText()).match(/RC-\d{4}-\d+/)?.[0] ?? '';
    expect(receiptNo).not.toBe('');
    await closeDone(page);
    await go(page, `orders?order=${receiptNo}`);
    await page.getByTestId('order-reprint').click();
    let paper = page.locator('article[data-paper="receipt80"]').first();
    await expect(paper).toContainText('1367238');
    const figures = (await paper.innerText()).match(/\d+\.\d+/g) ?? [];
    expect(figures.length).toBeGreaterThan(3);
    for (const figure of figures) expect(figure).toMatch(/^\d+\.\d{3}$/);
    await page.keyboard.press('Escape');

    // Yesterday's Z-report.
    await go(page, 'shift?tab=history');
    await page.locator('tbody tr').first().click();
    await expect(page.getByTestId('z-report')).toContainText(AMOUNT);
    await page.getByTestId('z-print').click();
    paper = page.locator('article[data-paper="receipt80"]').first();
    for (const figure of (await paper.innerText()).match(/\d+\.\d+/g) ?? []) expect(figure).toMatch(/^\d+\.\d{3}$/);
    await page.keyboard.press('Escape');

    // The A4 goods receipt of a restock invoice.
    await go(page, 'restock');
    await page.locator('tbody tr').filter({ hasText: /RST-\d{4}-\d+/ }).first().click();
    await page.getByTestId('restock-print').click();
    const sheet = page.locator('article[data-paper="a4"]');
    await expect(sheet).toContainText('1248706');
    await expect(sheet).toContainText(AMOUNT);
  });
});
