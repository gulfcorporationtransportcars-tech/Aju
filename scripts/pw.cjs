/**
 * Playwright helpers for visual checks and smoke tests against a running dev server.
 *
 *   const { open, login, shot } = require('/home/user/Aju/scripts/pw.cjs');
 *   const s = await open({ lang: 'ar', theme: 'dark', width: 1440, height: 900 });
 *   await login(s.page, 'http://localhost:5173', 'logistics', 'LG-1001', 'Logistics@2026');
 *   await shot(s.page, '/tmp/out.png', { full: true });
 *   console.log(s.errors); await s.browser.close();
 */
const { chromium } = require('playwright');

/** Launch Chromium with a fresh profile pre-set to a language + theme. */
async function open({ lang = 'ar', theme = 'light', width = 1440, height = 900, scale = 1 } = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  await context.addInitScript(
    ([l, t]) => {
      try {
        if (sessionStorage.getItem('__pw_settings')) return; // only on first load, so in-app toggles persist
        const key = 'darwas:v1:settings';
        const raw = localStorage.getItem(key);
        const current = raw ? JSON.parse(raw) : { state: {}, version: 1 };
        current.state = { vatEnabled: true, vatRatePct: 5, menuPricesIncludeVat: true, ...current.state, lang: l, theme: t };
        localStorage.setItem(key, JSON.stringify(current));
        sessionStorage.setItem('__pw_settings', '1');
      } catch (e) {}
    },
    [lang, theme],
  );
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  return { browser, context, page, errors };
}

/** The workspace has rendered once the account menu is on screen (client-side navigation never goes idle). */
async function workspaceReady(page) {
  await page.getByTestId('user-menu').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForLoadState('networkidle');
}

/** Sign in through the real login screen with Employee ID / email + password. */
async function login(page, baseUrl, slug, identifier, password) {
  await page.goto(`${baseUrl}/login/${slug}`, { waitUntil: 'networkidle' });
  const passwordTab = page.getByTestId('login-tab-password');
  if (await passwordTab.count()) await passwordTab.click();
  await page.getByTestId('login-identifier').fill(identifier);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 10000 });
  await workspaceReady(page);
}

/** Sign in with the restaurant PIN pad. */
async function loginWithPin(page, baseUrl, pin, slug = 'restaurants-cafe') {
  await page.goto(`${baseUrl}/login/${slug}`, { waitUntil: 'networkidle' });
  const pinTab = page.getByTestId('login-tab-pin');
  if (await pinTab.count()) await pinTab.click();
  for (const digit of String(pin)) await page.getByTestId(`pin-key-${digit}`).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 10000 });
  await workspaceReady(page);
}

async function shot(page, path, { full = false } = {}) {
  await page.waitForTimeout(250);
  await page.screenshot({ path, fullPage: full });
  return path;
}

module.exports = { open, login, loginWithPin, shot };
