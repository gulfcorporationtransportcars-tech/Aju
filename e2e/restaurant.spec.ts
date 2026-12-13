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
import { expect, test, type Locator, type Page } from '@playwright/test';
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
    await page.getByTestId('close-shift').click();
    // A blind count by denomination: six 20-rial notes.
    await page.getByRole('textbox', { name: 'Pieces of 20 rials' }).fill('6');
    await expect(page.getByTestId('close-count-total')).toContainText('120.000');
    await page.getByRole('checkbox', { name: /Close the shift anyway/ }).check();
    await page.getByTestId('close-submit').click();
    await keyPin(page, '1234');
    await expect(page.getByTestId('z-report')).toBeVisible();
    await page.getByTestId('z-close').click();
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
});
