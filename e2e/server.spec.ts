/**
 * Server mode — the office server (`server/server.cjs`) end to end: the real server, on its own port and a fresh
 * data folder, serving a fresh production build of the app.
 *
 *   SERVER_E2E_PORT=8111 E2E_PORT=5611 npx playwright test e2e/server.spec.ts --trace off
 *
 * The production server starts empty: the owner sets it up on the first-run screen, signs in on the app's own
 * sign-in screen (checked by the server), and adds the other accounts in the Group Executive Portal. Two browser
 * contexts are two computers of the office. At the end the same port serves the demo server (`--demo`), with its
 * sample data, demo sign-ins and DEMO label.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { expectInWorkspace, openLogin, setLang, signIn, signInWithPin, signOut, submitCredentials } from './helpers';

const PORT = Number(process.env.SERVER_E2E_PORT ?? 8111);
const BASE = `http://localhost:${PORT}`;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'server', 'server.cjs');
const OWNER = { employeeId: 'MM-0001', email: 'owner@modernmastiff.om', password: 'Owner2026pass', nameEn: 'Test Owner', nameAr: 'المالك التجريبي', pin: '8642' };
/** The logistics manager the owner adds in the first test (the Employee ID is the one the form suggests). */
const MANAGER = { employeeId: '', email: 'fleet.lead@modernmastiff.om', password: 'Logistics2026x', nameEn: 'Test Logistics Manager', nameAr: 'مدير اللوجستيات التجريبي' };
const CLIENT = 'Al Wafa Trading LLC';
const WAYBILL = /WB-\d{4}-\d{5}/;
const CSRF = { 'X-Requested-With': 'darwas' };

let appDir = '';
let dataDir = '';
let server: ChildProcess | null = null;

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 150; i++) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The server did not start');
}

async function startServer(data = dataDir, extra: string[] = []): Promise<void> {
  server = spawn(process.execPath, [SERVER, '--data', data, '--app', appDir, '--port', String(PORT), '--no-open', ...extra], { stdio: 'ignore' });
  await waitForServer();
}

async function stopServer(): Promise<void> {
  const running = server;
  server = null;
  if (!running || running.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    running.once('exit', () => resolve());
    running.kill('SIGTERM');
  });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  appDir = mkdtempSync(path.join(tmpdir(), 'mm-e2e-app-'));
  dataDir = mkdtempSync(path.join(tmpdir(), 'mm-e2e-data-'));
  // A production build of the current code, as the office server serves it.
  execFileSync(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', appDir, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  await startServer();
});

test.afterAll(async () => {
  await stopServer();
  rmSync(appDir, { recursive: true, force: true });
  rmSync(dataDir, { recursive: true, force: true });
});

/** A browser context on the office server: a computer of the office. */
async function computer(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
  const page = await context.newPage();
  await setLang(page, 'en');
  return { context, page };
}

const main = (page: Page) => page.locator('#workspace-main');
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 });
const options = (page: Page) => page.locator('[role="listbox"] [role="option"]');

async function choose(page: Page, box: Locator, text?: string): Promise<void> {
  await box.click();
  if (text) await box.fill(text);
  const option = text === undefined ? options(page).first() : options(page).filter({ hasText: text }).first();
  await expect(option).toBeVisible();
  await option.click();
}

function nextDay(shown: string): string {
  const [day, month, year] = shown.split('/');
  const next = new Date(`${year}-${month}-${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const iso = next.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Book a Sur to Sohar shipment for the (only) client from the new-shipment form; returns its waybill number. */
async function bookShipment(page: Page): Promise<string> {
  await page.goto('/logistics/trips/new');
  await expect(heading(page)).toBeVisible();
  await choose(page, page.getByRole('combobox', { name: /^Client/ }), CLIENT);
  await page.getByTestId('shipper-use-client').click();
  await page.getByLabel('Consignee name (English)').fill('Sohar Ceramics LLC');
  await choose(page, page.getByRole('combobox', { name: /^Origin/ }), 'Sur');
  await choose(page, page.getByRole('combobox', { name: /^Destination/ }), 'Sohar');
  await expect(page.getByLabel(/^Distance/)).toHaveValue(/^\d/);
  await page.getByLabel('Cargo description (English)').fill('Ceramic tiles on pallets');
  await page.getByLabel(/^Weight/).fill('12');
  const pickup = await page.getByLabel('Pickup — date').inputValue();
  await page.getByLabel('Promised delivery — date').fill(nextDay(pickup));
  await page.getByLabel('Promised delivery — time').fill('1800');
  await page.getByLabel('Promised delivery — time').blur();
  await expect(page.getByTestId('trip-form-submit')).toBeEnabled();
  await page.getByTestId('trip-form-submit').click();
  await expect(page).toHaveURL(/\/logistics\/trips\/(?!new)[^/?]+$/);
  await expect(heading(page)).toHaveText(WAYBILL);
  return (await heading(page).innerText()).trim();
}

test('first run: the owner sets the server up, signs in again, and adds a user', async ({ browser }) => {
  test.setTimeout(90_000);
  const { context, page } = await computer(browser);
  await page.goto('/');
  await expect(page.getByTestId('first-run-setup')).toBeVisible();
  // A production server: no demo label and no demo sign-ins anywhere.
  await expect(page.getByTestId('demo-badge')).toHaveCount(0);
  // The company details come prefilled, to be confirmed.
  await expect(page.getByTestId('setup-cr')).toHaveValue('1248706');
  await expect(page.getByTestId('setup-tin')).toHaveValue('1367238');
  await expect(page.getByTestId('setup-companyNameEn')).toHaveValue('Modern Mastiff LLC');

  await page.getByTestId('setup-nameEn').fill(OWNER.nameEn);
  await page.getByTestId('setup-nameAr').fill(OWNER.nameAr);
  await page.getByTestId('setup-employeeId').fill(OWNER.employeeId);
  await page.getByTestId('setup-email').fill(OWNER.email);
  // The password rule: a letter and a digit.
  await page.getByTestId('setup-password').fill('onlyletters');
  await page.getByTestId('setup-confirm').fill('onlyletters');
  await page.getByTestId('setup-pin').fill(OWNER.pin);
  await page.getByTestId('setup-submit').click();
  await expect(page.getByText('Use at least 8 characters, with at least one letter and one digit.')).toBeVisible();
  await page.getByTestId('setup-password').fill(OWNER.password);
  await page.getByTestId('setup-confirm').fill(OWNER.password);
  await page.getByTestId('setup-submit').click();

  // Signed in as the owner, in the Group Executive Portal, on the server's data (empty: no sample data).
  await expectInWorkspace(page, 'group');
  await expect(page.getByTestId('user-menu')).toHaveAttribute('aria-label', new RegExp(OWNER.nameEn));
  await expect(page.getByText('All data saved on the office server')).toBeVisible();
  const health = await (await page.request.get('/api/health')).json();
  expect(health).toMatchObject({ setupRequired: false, demo: false });
  const kv = await (await page.request.get('/api/kv')).json();
  expect(JSON.stringify(kv.entries)).not.toContain('WB-');

  // Sign out, and in again on the app's own sign-in screen (the server checks the password). With the server, signing
  // out loads the page again without data once the session has ended there: going elsewhere before that load would
  // be cut short by it.
  const reloaded = page.waitForEvent('load');
  await signOut(page);
  await reloaded;
  await openLogin(page, 'group');
  await expect(page.getByTestId('demo-accounts')).toHaveCount(0);
  await submitCredentials(page, OWNER.employeeId, 'not-the-password1');
  await expect(page.getByTestId('login-error')).toHaveAttribute('data-error', 'invalid_credentials');
  await submitCredentials(page, OWNER.employeeId, OWNER.password);
  await expectInWorkspace(page, 'group');

  // Add the logistics manager in the user directory.
  await page.goto('/group/users');
  await page.getByTestId('add-user').click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Full name (English)').fill(MANAGER.nameEn);
  await form.getByLabel('Full name (Arabic)').fill(MANAGER.nameAr);
  await form.getByRole('combobox', { name: 'Role', exact: true }).click();
  await page.locator('ul[role="listbox"]').getByRole('option', { name: /Logistics Manager/ }).click();
  MANAGER.employeeId = await form.getByLabel('Employee ID').inputValue();
  expect(MANAGER.employeeId).toMatch(/^LG-\d{4}$/);
  await form.getByLabel('Email').fill(MANAGER.email);
  await page.getByTestId('password-input').fill(MANAGER.password);
  await page.getByTestId('user-form-submit').click();
  await expect(page.getByTestId('credentials-card')).toContainText(MANAGER.employeeId);
  await page.getByTestId('user-form-done').click();
  await expect(page.locator('table tbody tr').filter({ hasText: MANAGER.employeeId })).toContainText('Logistics Manager');

  // It is an account on the server, and no hash ever reaches a browser.
  const { users } = await (await page.request.get('/api/users')).json();
  const added = users.find((user: { employeeId: string }) => user.employeeId === MANAGER.employeeId);
  expect(added).toMatchObject({ role: 'logistics_manager', workspace: 'logistics', active: true, hasPin: false });
  expect(added.passwordHash).toBeUndefined();
  // The audit trail says who added it.
  await page.goto('/group/audit?quick=user_admin');
  await expect(main(page).getByText(`Created user ${MANAGER.nameEn}`).first()).toBeVisible();
  await context.close();
});

test('a signed-out request for the data is refused, and so is a change without the CSRF header', async ({ playwright }) => {
  const api = await playwright.request.newContext({ baseURL: BASE });
  expect((await api.get('/api/kv')).status()).toBe(401);
  expect((await api.get('/api/events')).status()).toBe(401);
  expect((await api.post('/api/kv/write', { data: { writes: [] }, headers: CSRF })).status()).toBe(401);
  // The setup is done once only.
  expect((await api.post('/api/setup', { data: { owner: { ...OWNER, employeeId: 'MM-0002' } }, headers: CSRF })).status()).toBe(409);
  // Signed in, a change still needs the header a page of another site cannot send.
  expect((await api.post('/api/auth/login', { data: { identifier: OWNER.employeeId, password: OWNER.password }, headers: CSRF })).status()).toBe(200);
  expect((await api.get('/api/kv')).status()).toBe(200);
  expect((await api.post('/api/kv/write', { data: { writes: [] } })).status()).toBe(403);
  // Security headers on every answer.
  const page = await api.get('/');
  expect(page.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(page.headers()['x-content-type-options']).toBe('nosniff');
  expect(page.headers()['referrer-policy']).toBe('no-referrer');
  await api.dispose();
});

test('two computers see each other\'s changes live, and a restart of the server keeps them', async ({ browser }) => {
  test.setTimeout(150_000);
  const a = await computer(browser);
  const b = await computer(browser);
  await signIn(a.page, 'logistics', OWNER.employeeId, OWNER.password);
  await signIn(b.page, 'logistics', MANAGER.employeeId, MANAGER.password);
  await expect(b.page.getByTestId('user-menu')).toHaveAttribute('aria-label', new RegExp(MANAGER.nameEn));

  // The company file is empty: the first client is added on A and appears on B without a reload.
  await b.page.goto('/logistics/clients');
  await expect(heading(b.page)).toBeVisible();
  await a.page.goto('/logistics/clients');
  await a.page.getByTestId('new-client').first().click();
  await a.page.getByLabel('Client name (English)').fill(CLIENT);
  await a.page.getByRole('button', { name: 'Add client' }).click();
  await expect(main(a.page).getByText(CLIENT).first()).toBeVisible();
  await expect(main(b.page).getByText(CLIENT).first()).toBeVisible({ timeout: 15_000 });

  await b.page.goto('/logistics/waybills');
  await expect(heading(b.page)).toBeVisible();
  const waybill = await bookShipment(a.page);
  // On the other computer, without a reload.
  await expect(main(b.page).getByText(waybill)).toBeVisible({ timeout: 15_000 });

  // It is on the server, not only in the browsers.
  const kv = await (await a.page.request.get('/api/kv')).json();
  expect(JSON.stringify(kv.entries)).toContain(waybill);

  // A restart keeps it: the server comes back with the same data and both computers reconnect.
  await stopServer();
  await expect(b.page.getByTestId('server-offline-banner')).toBeVisible({ timeout: 15_000 });
  await startServer();
  await expect(b.page.getByTestId('server-offline-banner')).toHaveCount(0, { timeout: 30_000 });
  await b.page.reload();
  await expect(main(b.page).getByText(waybill)).toBeVisible();

  // The next waybill continues the sequence on the other computer: document numbers are shared.
  const next = await bookShipment(b.page);
  const seq = (text: string) => Number(text.slice(-5));
  expect(seq(next)).toBe(seq(waybill) + 1);
  await a.page.goto('/logistics/waybills');
  await expect(main(a.page).getByText(next)).toBeVisible();
  // The document opens on the other computer.
  await main(a.page).getByText(next).first().click();
  await expect(heading(a.page)).toHaveText(next);
  await a.context.close();
  await b.context.close();
});

test('wrong passwords lock the account, on the server', async ({ browser }) => {
  const { context, page } = await computer(browser);
  await openLogin(page, 'logistics');
  for (let attempt = 1; attempt <= 4; attempt++) {
    await submitCredentials(page, MANAGER.employeeId, `wrong-pass-${attempt}`);
    await expect(page.getByTestId('login-error')).toHaveAttribute('data-error', 'invalid_credentials');
  }
  await submitCredentials(page, MANAGER.employeeId, 'wrong-pass-5');
  await expect(page.getByTestId('login-error')).toHaveAttribute('data-error', 'locked');
  await expect(page.getByTestId('login-lock-seconds')).toBeVisible();
  // Locked on the server, even with the right password and from another computer.
  const other = await computer(browser);
  const refused = await other.page.request.post('/api/auth/login', { data: { identifier: MANAGER.employeeId, password: MANAGER.password }, headers: CSRF });
  expect(refused.status()).toBe(429);
  await other.context.close();
  await context.close();
});

test('the demo server: sample data, demo sign-ins and the DEMO label', async ({ browser }) => {
  test.setTimeout(90_000);
  await stopServer();
  const demoData = mkdtempSync(path.join(tmpdir(), 'mm-e2e-demo-'));
  try {
    await startServer(demoData, ['--demo']);
    const { context, page } = await computer(browser);
    await openLogin(page, 'logistics');
    await expect(page.getByTestId('demo-badge')).toBeVisible();
    await expect(page.getByTestId('demo-accounts')).toBeVisible();
    await signIn(page, 'logistics', 'LG-1001', 'Logistics@2026');
    await expect(page.locator('header').getByTestId('demo-badge')).toBeVisible();
    await page.goto('/logistics/waybills');
    await expect(main(page).getByText(WAYBILL).first()).toBeVisible();
    await context.close();

    // The café's PIN pad signs in through the server too, and a discount at the till asks the server for the
    // manager's approval PIN: a cashier's PIN is refused, the manager's is taken.
    const till = await computer(browser);
    await signInWithPin(till.page, '1111');
    await expect(till.page.getByTestId('user-menu')).toHaveAttribute('aria-label', /Mohammed bin Rashid Al Salti/);
    const pos = till.page;
    await pos.goto('/restaurants-cafe/pos');
    await expect(pos.getByTestId('pos')).toBeVisible();
    await pos.getByTestId('pos-mode-takeaway').click();
    await pos.getByRole('searchbox').first().fill('Americano');
    await pos.getByTestId('pos-item-itm_americano').first().click();
    const sheet = pos.getByTestId('pos-sheet-submit');
    if (await sheet.isVisible({ timeout: 1500 }).catch(() => false)) await sheet.click();
    await expect(pos.getByTestId('pos-cart-total')).toBeVisible();
    await pos.getByTestId('pos-discount').click();
    await pos.getByTestId('discount-pct-10').click();
    await pos.getByTestId('reason-chip').nth(1).click();
    for (const digit of '1111') await pos.getByTestId(`pin-key-${digit}`).last().click();
    await expect(pos.getByTestId('manager-approval')).toContainText(/not a manager PIN|wrong|incorrect/i);
    await expect(pos.getByTestId('discount')).toBeVisible();
    for (const digit of '1234') await pos.getByTestId(`pin-key-${digit}`).last().click();
    await expect(pos.getByTestId('discount')).toBeHidden();
    await expect(pos.getByTestId('pos-cart-discount-by')).toContainText('Aisha');
    await till.context.close();
  } finally {
    await stopServer();
    rmSync(demoData, { recursive: true, force: true });
  }
});
