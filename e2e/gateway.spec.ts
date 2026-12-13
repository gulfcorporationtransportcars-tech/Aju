/**
 * Gateway, department login and workspace shell — end to end.
 *
 * Run (starts or reuses the dev server on port 4317):
 *
 *   npx playwright test --trace off
 *
 * `@playwright/test` is pinned to 1.63.0, whose Chromium build (revision 1243)
 * is the one preinstalled under `PLAYWRIGHT_BROWSERS_PATH` (/opt/pw-browsers in
 * the build environment), so no browser download is needed. If Playwright
 * reports that the browser executable does not exist, name it explicitly:
 *
 *   PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --trace off
 *
 * (`/opt/pw-browsers/chromium` links to
 * `/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`.)
 *
 * The specs assert on the gateway and on the shell around the pages, never on
 * what a department's own pages show, so they keep passing as the modules grow.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  DEPARTMENT_SLUGS,
  enterPin,
  expectInWorkspace,
  loginUrl,
  openLogin,
  OWNER,
  readSession,
  setLang,
  signIn,
  signInWithPin,
  signOut,
  SLUGS,
  STAFF,
  submitCredentials,
  userIdOf,
  WORKSPACES,
  workspaceUrl,
  type Slug,
} from './helpers';

const html = (page: Page) => page.locator('html');
const loginError = (page: Page) => page.getByTestId('login-error');

/* -------------------------------------------------------------------------- */
/* Landing page                                                                */
/* -------------------------------------------------------------------------- */

test.describe('landing page', () => {
  test('shows the bilingual signboard, the three departments in order and the company details', async ({ page }) => {
    await page.goto('/');

    // Arabic and right-to-left by default.
    await expect(html(page)).toHaveAttribute('lang', 'ar');
    await expect(html(page)).toHaveAttribute('dir', 'rtl');

    // The signboard is the page's only h1 and carries both scripts and the C.R. at once.
    const signboard = page.getByRole('heading', { level: 1 });
    await expect(signboard).toHaveCount(1);
    await expect(signboard).toContainText('درواس الحديثة ش م م');
    await expect(signboard).toContainText('Darwas Al Hadithah LLC');
    await expect(signboard).toContainText('1248706');

    await expect(page.getByRole('heading', { level: 2, name: 'اختر القسم لتسجيل الدخول' })).toBeVisible();
    const cards = page.locator('[data-testid^="sector-card-"]');
    await expect(cards).toHaveText(['الخدمات اللوجستية', 'تجارة مواد البناء ومقاولات التشييد', 'المطاعم والمقاهي']);
    await expect(page.locator('article[data-sector="logistics"]')).toContainText('S13');
    await expect(page.locator('article[data-sector="construction"]')).toContainText('S42');
    await expect(page.locator('article[data-sector="construction"]')).toContainText('S63');
    await expect(page.locator('article[data-sector="restaurant"]')).toContainText('S28');

    await setLang(page, 'en');
    await expect(page.getByRole('heading', { level: 2, name: 'Choose your department to sign in' })).toBeVisible();
    await expect(cards).toHaveText(['Logistics Services', 'Building Materials & Construction', 'Restaurants & Cafés']);
    // The signboard does not change with the interface language.
    await expect(signboard).toContainText('درواس الحديثة ش م م');
    await expect(signboard).toContainText('Darwas Al Hadithah LLC');

    const footer = page.getByRole('contentinfo');
    for (const fact of ['Limited Liability Company', '1248706', '1367238', 'P.O. Box 60', 'P.C. 111', 'South Al Mawaleh', 'L3326069', '+968 71209583', 'gguul78@gmail.com']) {
      await expect(footer).toContainText(fact);
    }
    await expect(footer.getByRole('link', { name: '+968 71209583' })).toHaveAttribute('href', 'tel:+96871209583');
    await expect(footer.getByRole('link', { name: 'gguul78@gmail.com' })).toHaveAttribute('href', 'mailto:gguul78@gmail.com');
  });

  test('every department card opens its login page, by click and by keyboard', async ({ page }) => {
    for (const slug of DEPARTMENT_SLUGS) {
      const card = page.getByTestId(`sector-card-${WORKSPACES[slug].id}`);

      await page.goto('/');
      await card.click();
      await expect(page).toHaveURL(loginUrl(slug));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(WORKSPACES[slug].name.ar);

      await page.goto('/');
      await card.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(loginUrl(slug));
    }
  });

  test('the whole card is the link, and the executive portal has its own discreet one', async ({ page }) => {
    await page.goto('/');
    // A click on the sign strip, far from the card's title, still opens the department.
    await page.locator('article[data-sector="construction"]').click({ position: { x: 12, y: 12 } });
    await expect(page).toHaveURL(loginUrl('construction'));

    await page.goto('/');
    await page.getByTestId('executive-portal-link').click();
    await expect(page).toHaveURL(loginUrl('group'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(WORKSPACES.group.name.ar);
  });

  test.describe('clock', () => {
    // A browser far from Oman: the clock must not follow the device's own time zone.
    test.use({ timezoneId: 'America/Los_Angeles' });

    test('shows the current date and time in Oman (UTC+4) and keeps ticking', async ({ page }) => {
      await setLang(page, 'en');
      await page.goto('/');
      const clock = page.getByRole('banner').locator('time');
      await expect(clock).toBeVisible();
      await expect(clock).toHaveAttribute('data-timezone', 'Asia/Muscat');

      const omanMinute = (shiftMinutes: number) => {
        const oman = new Date(Date.now() + 4 * 3_600_000 + shiftMinutes * 60_000);
        return `${String(oman.getUTCHours()).padStart(2, '0')}:${String(oman.getUTCMinutes()).padStart(2, '0')}`;
      };
      // The minute may turn between reading the page and reading the system clock.
      const shown = (await clock.innerText()).replace(/\s+/g, ' ');
      expect([omanMinute(-1), omanMinute(0), omanMinute(1)].some((minute) => shown.includes(minute)), `clock shows "${shown}"`).toBe(true);
      const omanNow = new Date(Date.now() + 4 * 3_600_000);
      expect(shown).toContain(String(omanNow.getUTCFullYear()));

      const before = await clock.getAttribute('datetime');
      await expect.poll(() => clock.getAttribute('datetime'), { timeout: 5_000 }).not.toBe(before);
    });
  });
});

/* -------------------------------------------------------------------------- */
/* Language and theme                                                          */
/* -------------------------------------------------------------------------- */

test.describe('language and theme', () => {
  test('the language toggle flips the direction at once and survives a reload', async ({ page }) => {
    await page.goto('/');
    await expect(html(page)).toHaveAttribute('dir', 'rtl');
    await expect(html(page)).toHaveAttribute('lang', 'ar');

    await page.getByRole('button', { name: 'English' }).click();
    await expect(html(page)).toHaveAttribute('dir', 'ltr');
    await expect(html(page)).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 2, name: 'Choose your department to sign in' })).toBeVisible();

    await page.reload();
    await expect(html(page)).toHaveAttribute('dir', 'ltr');
    await expect(html(page)).toHaveAttribute('lang', 'en');

    // The choice follows the visitor to the login page, and back to Arabic from there.
    await page.getByTestId('sector-card-logistics').click();
    await expect(page.getByRole('link', { name: 'Back to sector selection' })).toBeVisible();
    await page.getByRole('button', { name: 'العربية' }).click();
    await expect(html(page)).toHaveAttribute('dir', 'rtl');
    await expect(html(page)).toHaveAttribute('lang', 'ar');
    await expect(page.getByRole('link', { name: 'العودة لاختيار القطاع' })).toBeVisible();
  });

  test('the theme toggle switches to dark and survives a reload', async ({ page }) => {
    await setLang(page, 'en', 'light');
    await page.goto('/');
    const toggle = page.getByRole('button', { name: 'Dark mode' });
    await expect(html(page)).not.toHaveClass(/(^|\s)dark(\s|$)/);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await toggle.click();
    await expect(html(page)).toHaveClass(/(^|\s)dark(\s|$)/);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await expect(html(page)).toHaveClass(/(^|\s)dark(\s|$)/);

    await page.getByRole('button', { name: 'Dark mode' }).click();
    await expect(html(page)).not.toHaveClass(/(^|\s)dark(\s|$)/);
  });

  test('both toggles also work inside a workspace', async ({ page }) => {
    await setLang(page, 'en');
    const [manager] = STAFF.logistics;
    await signIn(page, 'logistics', manager.employeeId, manager.password);

    await page.getByRole('banner').getByRole('button', { name: 'العربية' }).click();
    await expect(html(page)).toHaveAttribute('dir', 'rtl');
    await page.getByRole('banner').getByRole('button', { name: 'الوضع الداكن' }).click();
    await expect(html(page)).toHaveClass(/(^|\s)dark(\s|$)/);
    await expectInWorkspace(page, 'logistics');
  });
});

/* -------------------------------------------------------------------------- */
/* Password sign-in                                                            */
/* -------------------------------------------------------------------------- */

test.describe('password sign-in', () => {
  for (const slug of DEPARTMENT_SLUGS) {
    test(`${slug}: staff sign in with their Employee ID and with their email`, async ({ page }) => {
      await setLang(page, 'en');
      const [manager, colleague] = STAFF[slug];

      await signIn(page, slug, manager.employeeId, manager.password);
      expect(await readSession(page)).toMatchObject({ userId: userIdOf(manager), workspace: WORKSPACES[slug].id, method: 'password' });
      await expect(page.getByTestId('user-menu')).toHaveAccessibleName(new RegExp(manager.name));
      await signOut(page);
      await expect(page).toHaveURL(loginUrl(slug));

      // Email, typed in capitals with stray spaces: identifiers are not case-sensitive.
      await submitCredentials(page, `  ${colleague.email.toUpperCase()} `, colleague.password);
      await expectInWorkspace(page, slug);
      expect(await readSession(page)).toMatchObject({ userId: userIdOf(colleague), workspace: WORKSPACES[slug].id });
    });
  }

  test('a wrong password is refused with a clear message, and an empty form asks for both fields', async ({ page }) => {
    await setLang(page, 'en');
    await openLogin(page, 'logistics');

    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-identifier')).toBeFocused();
    await expect(page.getByTestId('login-identifier')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('login-password')).toHaveAttribute('aria-invalid', 'true');
    await expect(loginError(page)).toHaveCount(0);

    await submitCredentials(page, 'LG-1002', 'not-the-password');
    await expect(loginError(page)).toHaveAttribute('data-error', 'invalid_credentials');
    await expect(loginError(page)).toHaveAttribute('role', 'alert');
    await expect(loginError(page)).toContainText('The Employee ID, email or password is incorrect');
    await expect(page).toHaveURL(loginUrl('logistics'));
    expect(await readSession(page)).toBeNull();

    // An unknown account gets the same answer as a wrong password.
    await submitCredentials(page, 'nobody@darwas.om', 'Dispatch@2026');
    await expect(loginError(page)).toHaveAttribute('data-error', 'invalid_credentials');
  });

  test('"Use this account" fills the form from the demo accounts of the department', async ({ page }) => {
    await setLang(page, 'en');
    await openLogin(page, 'construction');
    const demoButtons = page.locator('[data-testid^="demo-use-"]');
    // The department's own accounts, then the Group Owner; nobody from another department.
    await expect(demoButtons).toHaveCount(STAFF.construction.length + 1);
    await expect(demoButtons.last()).toHaveAttribute('data-testid', `demo-use-${OWNER.employeeId}`);

    const storekeeper = STAFF.construction[3];
    await page.getByTestId(`demo-use-${storekeeper.employeeId}`).click();
    await expect(page.getByTestId('login-identifier')).toHaveValue(storekeeper.employeeId);
    await expect(page.getByTestId('login-password')).toHaveValue(storekeeper.password);
    await expect(page.getByTestId('login-submit')).toBeFocused();
    await page.keyboard.press('Enter');
    await expectInWorkspace(page, 'construction');

    // The executive portal lists the Group Owner only.
    await signOut(page);
    await openLogin(page, 'group');
    await expect(demoButtons).toHaveCount(1);
    await expect(demoButtons).toHaveAttribute('data-testid', `demo-use-${OWNER.employeeId}`);
  });

  test('"Back to sector selection" returns to the landing page, and an unknown department is a 404', async ({ page }) => {
    await setLang(page, 'en');
    await openLogin(page, 'logistics');
    await page.getByRole('link', { name: 'Back to sector selection' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Darwas Al Hadithah LLC');

    await page.goto('/login/no-such-department');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(page.getByTestId('login-submit')).toHaveCount(0);
    await page.getByRole('main').getByRole('link', { name: 'Back to sector selection' }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

/* -------------------------------------------------------------------------- */
/* Department isolation                                                        */
/* -------------------------------------------------------------------------- */

test.describe('department isolation', () => {
  for (const home of DEPARTMENT_SLUGS) {
    test(`${home} staff are refused on every other login page`, async ({ page }) => {
      // Every account of the department, on each of the three other login pages.
      test.slow();
      await setLang(page, 'en');
      const elsewhere = SLUGS.filter((slug) => slug !== home);
      for (const slug of elsewhere) {
        for (const [index, account] of STAFF[home].entries()) {
          // A fresh page for every attempt, so each refusal is observed on its own.
          await openLogin(page, slug);
          // Alternate between the Employee ID and the email.
          await submitCredentials(page, index % 2 === 0 ? account.employeeId : account.email, account.password);
          await expect(loginError(page), `${account.employeeId} on /login/${slug}`).toHaveAttribute('data-error', 'wrong_department');
          await expect(loginError(page)).toContainText('This account belongs to another department');
          await expect(page).toHaveURL(loginUrl(slug));
          expect(await readSession(page), `${account.employeeId} on /login/${slug}`).toBeNull();
        }
      }
    });
  }

  test('signed-in staff cannot open another workspace by its address, and never see the sector switcher', async ({ page }) => {
    await setLang(page, 'en');
    for (const home of DEPARTMENT_SLUGS) {
      const account = STAFF[home][1];
      await signIn(page, home, account.employeeId, account.password);
      await expect(page.getByTestId('sector-switcher')).toHaveCount(0);

      for (const other of SLUGS.filter((slug) => slug !== home)) {
        await page.goto(`/${other}`);
        await expectInWorkspace(page, home);
        await page.goto(`/${other}/any/deeper/page`);
        await expectInWorkspace(page, home);
        expect(await readSession(page)).toMatchObject({ userId: userIdOf(account), workspace: WORKSPACES[home].id });
      }
      await expect(page.getByTestId('sector-switcher')).toHaveCount(0);
      await signOut(page);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Group Owner and the sector switcher                                         */
/* -------------------------------------------------------------------------- */

test.describe('group owner', () => {
  test('signs in on all four login pages', async ({ page }) => {
    await setLang(page, 'en');
    for (const slug of SLUGS) {
      await signIn(page, slug, slug === 'group' ? OWNER.email : OWNER.employeeId, OWNER.password);
      expect(await readSession(page)).toMatchObject({ userId: userIdOf(OWNER), workspace: WORKSPACES[slug].id });
      await signOut(page);
      await expect(page).toHaveURL(loginUrl(slug));
    }
  });

  test('moves between all four workspaces with the sector switcher, without signing in again', async ({ page }) => {
    await setLang(page, 'en');
    await signIn(page, 'group', OWNER.employeeId, OWNER.password);
    const started = await readSession(page);
    expect(started).not.toBeNull();

    const route: Slug[] = ['logistics', 'construction', 'restaurants-cafe', 'group', 'restaurants-cafe', 'logistics'];
    let current: Slug = 'group';
    for (const slug of route) {
      const switcher = page.getByTestId('sector-switcher');
      await expect(switcher).toBeVisible();
      await switcher.click();

      const dialog = page.getByRole('dialog', { name: 'Switch sector' });
      await expect(dialog.locator('[data-testid^="switch-to-"]')).toHaveCount(4);
      for (const id of ['logistics', 'construction', 'restaurant', 'group']) {
        await expect(dialog.getByTestId(`switch-to-${id}`)).toBeVisible();
      }
      // Exactly one workspace is marked as the current one: the one that is open.
      await expect(dialog.locator('[aria-current="true"]')).toHaveCount(1);
      await expect(dialog.getByTestId(`switch-to-${WORKSPACES[current].id}`)).toHaveAttribute('aria-current', 'true');
      await expect(dialog.getByTestId('switch-to-group')).toContainText('Group Consolidated View');

      await dialog.getByTestId(`switch-to-${WORKSPACES[slug].id}`).click();
      await expect(dialog).toHaveCount(0);
      await expectInWorkspace(page, slug);
      // No login screen in between, and the same session throughout: only its workspace moves.
      await expect(page.getByTestId('login-submit')).toHaveCount(0);
      await expect.poll(async () => (await readSession(page))?.workspace).toBe(WORKSPACES[slug].id);
      expect(await readSession(page)).toMatchObject({ userId: userIdOf(OWNER), method: 'password', startedAt: started?.startedAt });
      current = slug;
    }
  });

  test('can also enter any workspace by its address, and the session follows', async ({ page }) => {
    await setLang(page, 'en');
    await signIn(page, 'logistics', OWNER.employeeId, OWNER.password);
    for (const slug of ['construction', 'group', 'restaurants-cafe'] as const) {
      await page.goto(`/${slug}`);
      await expectInWorkspace(page, slug);
      await expect.poll(async () => (await readSession(page))?.workspace).toBe(WORKSPACES[slug].id);
    }
    // A login page of a workspace the owner may enter leads straight in.
    await page.goto('/login/construction');
    await expectInWorkspace(page, 'construction');
  });
});

/* -------------------------------------------------------------------------- */
/* PIN sign-in                                                                 */
/* -------------------------------------------------------------------------- */

test.describe('PIN sign-in', () => {
  test('the PIN pad is offered on the restaurant login only, where it is the default', async ({ page }) => {
    for (const slug of ['logistics', 'construction', 'group'] as const) {
      await openLogin(page, slug);
      await expect(page.getByTestId('login-submit')).toBeVisible();
      await expect(page.getByTestId('login-tab-pin')).toHaveCount(0);
      await expect(page.getByTestId('pin-key-1')).toHaveCount(0);
    }
    await openLogin(page, 'restaurants-cafe');
    await expect(page.getByTestId('login-tab-pin')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('login-tab-password')).toHaveAttribute('aria-selected', 'false');
    for (const digit of '0123456789') await expect(page.getByTestId(`pin-key-${digit}`)).toBeVisible();
    await expect(page.getByTestId('login-identifier')).toHaveCount(0);
    // Each demo account shows its PIN beside the pad.
    await expect(page.getByTestId('demo-pin-RC-3002')).toHaveText('1111');

    await page.getByTestId('login-tab-password').click();
    await expect(page.getByTestId('login-identifier')).toBeVisible();
    await expect(page.getByTestId('pin-key-1')).toHaveCount(0);
  });

  test('1111 signs the cashier in; the owner’s 9999 works too', async ({ page }) => {
    const cashier = STAFF['restaurants-cafe'][1];
    await signInWithPin(page, '1111');
    expect(await readSession(page)).toMatchObject({ userId: userIdOf(cashier), workspace: 'restaurant', method: 'pin' });

    // Forget this window's session and the device's data, then sign in as someone else.
    await page.evaluate(() => {
      sessionStorage.clear();
      localStorage.clear();
    });
    await signInWithPin(page, OWNER.pin ?? '');
    expect(await readSession(page)).toMatchObject({ userId: userIdOf(OWNER), workspace: 'restaurant', method: 'pin' });
  });

  test('0000 is refused, the pad empties, and the next PIN can be typed on the keyboard', async ({ page }) => {
    await setLang(page, 'en');
    await openLogin(page, 'restaurants-cafe');
    await enterPin(page, '0000');
    await expect(loginError(page)).toHaveAttribute('data-error', 'invalid_credentials');
    await expect(loginError(page)).toContainText('This PIN is not recognised');
    await expect(page).toHaveURL(loginUrl('restaurants-cafe'));
    expect(await readSession(page)).toBeNull();

    // A manager PIN of another department is recognised, and turned away.
    await enterPin(page, STAFF.logistics[0].pin ?? '');
    await expect(loginError(page)).toHaveAttribute('data-error', 'wrong_department');
    expect(await readSession(page)).toBeNull();

    await page.keyboard.type('2222');
    await expectInWorkspace(page, 'restaurants-cafe');
    expect(await readSession(page)).toMatchObject({ userId: userIdOf(STAFF['restaurants-cafe'][2]), method: 'pin' });
  });
});

/* -------------------------------------------------------------------------- */
/* Lockout                                                                     */
/* -------------------------------------------------------------------------- */

test.describe('lockout', () => {
  test('five wrong passwords lock the account for a minute, with a countdown', async ({ page }) => {
    await setLang(page, 'en');
    const dispatcher = STAFF.logistics[1];
    await openLogin(page, 'logistics');

    // The form answers each attempt before the next one is typed, so four refusals are four failures on record.
    for (let attempt = 1; attempt <= 4; attempt++) {
      await submitCredentials(page, dispatcher.employeeId, `wrong-${attempt}`);
      await expect(loginError(page)).toHaveAttribute('data-error', 'invalid_credentials');
    }
    await submitCredentials(page, dispatcher.employeeId, 'wrong-5');
    await expect(loginError(page)).toHaveAttribute('data-error', 'locked');
    await expect(loginError(page)).toContainText('Too many failed attempts');

    const seconds = page.getByTestId('login-lock-seconds');
    await expect(seconds).toHaveText(/^\d+ seconds?$/);
    const first = Number.parseInt(await seconds.innerText(), 10);
    expect(first).toBeGreaterThan(50);
    expect(first).toBeLessThanOrEqual(60);
    await expect.poll(async () => Number.parseInt(await seconds.innerText(), 10), { timeout: 6_000 }).toBeLessThan(first);

    // Locked means locked: the button is off, and the right password sent with Enter is still refused.
    await expect(page.getByTestId('login-submit')).toBeDisabled();
    await page.getByTestId('login-password').fill(dispatcher.password);
    await page.getByTestId('login-password').press('Enter');
    await expect(loginError(page)).toHaveAttribute('data-error', 'locked');
    await expect(page).toHaveURL(loginUrl('logistics'));
    expect(await readSession(page)).toBeNull();

    // The lock is on that account only: a colleague still signs in.
    const supervisor = STAFF.logistics[2];
    await submitCredentials(page, supervisor.employeeId, supervisor.password);
    await expectInWorkspace(page, 'logistics');
  });

  test('five wrong PINs lock the pad, and the lock survives a look at the other tab', async ({ page }) => {
    await setLang(page, 'en');
    await openLogin(page, 'restaurants-cafe');
    for (let attempt = 1; attempt <= 5; attempt++) {
      await enterPin(page, '0000');
      await expect(loginError(page)).toHaveAttribute('data-error', attempt < 5 ? 'invalid_credentials' : 'locked');
    }
    await expect(page.getByTestId('login-lock-seconds')).toBeVisible();
    await expect(page.getByTestId('pin-key-1')).toBeDisabled();

    await page.getByTestId('login-tab-password').click();
    await expect(loginError(page)).toHaveCount(0);
    await page.getByTestId('login-tab-pin').click();
    await expect(loginError(page)).toHaveAttribute('data-error', 'locked');
    await expect(page.getByTestId('pin-key-1')).toBeDisabled();

    // The password route stays open while the pad is locked.
    const manager = STAFF['restaurants-cafe'][0];
    await submitCredentials(page, manager.employeeId, manager.password);
    await expectInWorkspace(page, 'restaurants-cafe');
  });
});

/* -------------------------------------------------------------------------- */
/* Deep links and sign-out                                                     */
/* -------------------------------------------------------------------------- */

test.describe('deep links and sign-out', () => {
  // An address no module defines: the shell answers with its own "page not found", and the address stays put.
  const deepPath = '/logistics/e2e-deep-link/42';
  const deepLink = `${deepPath}?status=late#notes`;

  test('an unauthenticated deep link leads to the right login page, then back to the deep link', async ({ page }) => {
    await setLang(page, 'en');
    await page.goto(deepLink);
    await expect(page).toHaveURL(loginUrl('logistics'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Logistics Services');

    const dispatcher = STAFF.logistics[1];
    await submitCredentials(page, dispatcher.employeeId, dispatcher.password);
    await expect(page).toHaveURL(new RegExp(`${deepPath}\\?status=late#notes$`));
    await expect(page.getByTestId('user-menu')).toBeVisible();
    await expect(page.locator('#workspace-main').getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });

  test('each workspace sends an anonymous visitor to its own login page', async ({ page }) => {
    for (const slug of SLUGS) {
      await page.goto(`/${slug}/some/page`);
      await expect(page).toHaveURL(loginUrl(slug));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(WORKSPACES[slug].name.ar);
    }
  });

  test('a deep link into another department does not carry over to the department one signs in to', async ({ page }) => {
    await setLang(page, 'en');
    await page.goto('/construction/e2e-deep-link');
    await expect(page).toHaveURL(loginUrl('construction'));
    // Wrong page for this account: go back and choose the right department.
    const dispatcher = STAFF.logistics[1];
    await submitCredentials(page, dispatcher.employeeId, dispatcher.password);
    await expect(loginError(page)).toHaveAttribute('data-error', 'wrong_department');
    await loginError(page).getByRole('link', { name: 'Back to sector selection' }).click();
    await page.getByTestId('sector-card-logistics').click();
    await submitCredentials(page, dispatcher.employeeId, dispatcher.password);
    await expectInWorkspace(page, 'logistics');
    await expect(page).not.toHaveURL(/e2e-deep-link/);
  });

  test('sign out returns to the login page, and Back does not re-enter the workspace', async ({ page }) => {
    await setLang(page, 'en');
    const [manager] = STAFF.logistics;
    await signIn(page, 'logistics', manager.employeeId, manager.password);
    await page.goto(deepPath);
    await expect(page.getByTestId('user-menu')).toBeVisible();

    await page.getByTestId('user-menu').click();
    const menu = page.getByRole('menu', { name: 'Account menu' });
    await expect(menu).toContainText(manager.name);
    await expect(menu).toContainText('Logistics Manager');
    await expect(menu).toContainText(manager.employeeId);
    await menu.getByRole('menuitem', { name: 'Sign out' }).click();

    await expect(page).toHaveURL(loginUrl('logistics'));
    await expect(page.getByTestId('login-submit')).toBeVisible();
    expect(await readSession(page)).toBeNull();

    // The next person to sign in on this screen starts at their own home, not on the previous user's page.
    const dispatcher = STAFF.logistics[1];
    await submitCredentials(page, dispatcher.employeeId, dispatcher.password);
    await expectInWorkspace(page, 'logistics');
    await expect(page).not.toHaveURL(/e2e-deep-link/);

    await signOut(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/login\//);
    await expect(page.getByTestId('login-submit')).toBeVisible();
    await expect(page.getByTestId('user-menu')).toHaveCount(0);
    await page.goForward();
    await expect(page.getByTestId('user-menu')).toHaveCount(0);
    expect(await readSession(page)).toBeNull();
  });
});

test('the address of a workspace is distinct from the address of its login page', () => {
  expect(workspaceUrl('logistics').test('http://localhost:4317/logistics')).toBe(true);
  expect(workspaceUrl('logistics').test('http://localhost:4317/logistics/trips?x=1#y')).toBe(true);
  expect(workspaceUrl('logistics').test('http://localhost:4317/login/logistics')).toBe(false);
  expect(workspaceUrl('logistics').test('http://localhost:4317/logistics-archive')).toBe(false);
  expect(loginUrl('group').test('http://localhost:4317/login/group')).toBe(true);
  expect(loginUrl('group').test('http://localhost:4317/group')).toBe(false);
});

/* -------------------------------------------------------------------------- */
/* Several windows on one device                                               */
/* -------------------------------------------------------------------------- */

test.describe('several windows on one device', () => {
  test('a new window starts with the latest sign-in, and switching user there leaves the first window alone', async ({ page, context }) => {
    const cashier = STAFF['restaurants-cafe'][1];
    const chef = STAFF['restaurants-cafe'][3];
    await signInWithPin(page, cashier.pin ?? '');

    const second = await context.newPage();
    await second.goto('/restaurants-cafe');
    await expectInWorkspace(second, 'restaurants-cafe');
    expect(await readSession(second)).toMatchObject({ userId: userIdOf(cashier) });

    // The kitchen takes over the second window: nobody is signed out.
    await second.getByTestId('user-menu').click();
    await second.getByTestId('user-menu-switch-user').click();
    await expect(second.getByTestId('login-switch-hint')).toBeVisible();
    await enterPin(second, chef.pin ?? '');
    await expectInWorkspace(second, 'restaurants-cafe');
    expect(await readSession(second)).toMatchObject({ userId: userIdOf(chef), method: 'pin' });

    // The till is still the cashier's, also after a reload.
    await page.reload();
    await expectInWorkspace(page, 'restaurants-cafe');
    expect(await readSession(page)).toMatchObject({ userId: userIdOf(cashier) });
  });

  test('signing out reaches every window of the same person', async ({ page, context }) => {
    const dispatcher = STAFF.logistics[1];
    await signIn(page, 'logistics', dispatcher.employeeId, dispatcher.password);
    const second = await context.newPage();
    await second.goto('/logistics');
    await expectInWorkspace(second, 'logistics');

    await signOut(page);
    await expect(page).toHaveURL(loginUrl('logistics'));
    await expect(second).toHaveURL(loginUrl('logistics'));
    expect(await readSession(second)).toBeNull();
  });
});
