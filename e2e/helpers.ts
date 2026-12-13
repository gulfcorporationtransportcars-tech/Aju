/**
 * Shared helpers for the end-to-end specs: language and theme, sign-in by
 * password and by PIN, sign-out, and the demo accounts they sign in with.
 *
 * Every test starts with empty browser storage, so the app seeds itself and
 * opens in Arabic with the light theme unless `setLang` says otherwise.
 */
import { expect, type Page } from '@playwright/test';

export type Lang = 'ar' | 'en';
export type Theme = 'light' | 'dark';
/** URL segment of a workspace: `/login/<slug>` and `/<slug>/…`. */
export type Slug = 'logistics' | 'construction' | 'restaurants-cafe' | 'group';
/** Workspace id as used by `data-sector` and the `switch-to-<id>` / `sector-card-<id>` test ids. */
export type WorkspaceId = 'logistics' | 'construction' | 'restaurant' | 'group';

export interface Account {
  employeeId: string;
  email: string;
  password: string;
  /** English name, as shown in the interface when it is in English. */
  name: string;
  pin?: string;
}

export const WORKSPACES: Record<Slug, { id: WorkspaceId; name: { en: string; ar: string } }> = {
  logistics: { id: 'logistics', name: { en: 'Logistics Services', ar: 'الخدمات اللوجستية' } },
  construction: { id: 'construction', name: { en: 'Building Materials & Construction', ar: 'تجارة مواد البناء ومقاولات التشييد' } },
  'restaurants-cafe': { id: 'restaurant', name: { en: 'Restaurants & Cafés', ar: 'المطاعم والمقاهي' } },
  group: { id: 'group', name: { en: 'Group Executive Portal', ar: 'بوابة الإدارة التنفيذية للمجموعة' } },
};

export const SLUGS = Object.keys(WORKSPACES) as Slug[];
/** The three operating departments (everything but the group portal). */
export const DEPARTMENT_SLUGS: Exclude<Slug, 'group'>[] = ['logistics', 'construction', 'restaurants-cafe'];

/** The Group Owner / Super-Admin: signs in to every workspace. */
export const OWNER: Account = { employeeId: 'DH-0001', email: 'owner@darwas.om', password: 'Darwas@2026', name: 'Salim bin Hamad Al Ghailani', pin: '9999' };

/** Demo staff of each department (`src/core/auth/seed.ts`). The first of each list is the department manager. */
export const STAFF: Record<Exclude<Slug, 'group'>, Account[]> = {
  logistics: [
    { employeeId: 'LG-1001', email: 'logistics.manager@darwas.om', password: 'Logistics@2026', name: 'Khalid bin Said Al Mukhaini', pin: '1313' },
    { employeeId: 'LG-1002', email: 'dispatch@darwas.om', password: 'Dispatch@2026', name: 'Nasser bin Ali Al Alawi' },
    { employeeId: 'LG-1003', email: 'fleet@darwas.om', password: 'Fleet@2026', name: 'Rashid bin Mohammed Al Harthi' },
    { employeeId: 'LG-1004', email: 'freight.accounts@darwas.om', password: 'Accounts@2026', name: 'Maryam bint Abdullah Al Sinani' },
  ],
  construction: [
    { employeeId: 'CN-2001', email: 'construction.manager@darwas.om', password: 'Build@2026', name: 'Eng. Ahmed bin Salim Al Farsi', pin: '4263' },
    { employeeId: 'CN-2002', email: 'sales@darwas.om', password: 'Sales@2026', name: 'Yousuf bin Khamis Al Balushi' },
    { employeeId: 'CN-2003', email: 'procurement@darwas.om', password: 'Procure@2026', name: 'Hilal bin Saif Al Rashdi' },
    { employeeId: 'CN-2004', email: 'store@darwas.om', password: 'Store@2026', name: 'Said bin Juma Al Jaafari' },
    { employeeId: 'CN-2005', email: 'site.engineer@darwas.om', password: 'Site@2026', name: 'Eng. Fatma bint Nasser Al Hashmi' },
    { employeeId: 'CN-2006', email: 'qs@darwas.om', password: 'Survey@2026', name: 'Rajesh Kumar' },
  ],
  'restaurants-cafe': [
    { employeeId: 'RC-3001', email: 'cafe.manager@darwas.om', password: 'Cafe@2026', name: 'Aisha bint Khalfan Al Wahaibi', pin: '1234' },
    { employeeId: 'RC-3002', email: 'cashier@darwas.om', password: 'Cashier@2026', name: 'Mohammed bin Rashid Al Salti', pin: '1111' },
    { employeeId: 'RC-3003', email: 'waiter@darwas.om', password: 'Waiter@2026', name: 'Imran Khan', pin: '2222' },
    { employeeId: 'RC-3004', email: 'chef@darwas.om', password: 'Chef@2026', name: 'Chef Hassan Al Masri', pin: '3333' },
    { employeeId: 'RC-3005', email: 'barista@darwas.om', password: 'Barista@2026', name: 'Laila bint Salim Al Riyami', pin: '4444' },
  ],
};

const SETTINGS_KEY = 'darwas:v1:settings';
/** Each window keeps its own session (sessionStorage); the user list is saved on the device. */
const SESSION_KEY = 'darwas:v1:session';

/**
 * Put the interface in a language (and theme) without going through the
 * toggles. Before the first navigation it applies to the first page load of
 * the tab only, so a later in-app toggle still persists across reloads; on a
 * page that is already open it applies at once and reloads the page.
 */
export async function setLang(page: Page, lang: Lang, theme: Theme = 'light'): Promise<void> {
  const seed = ({ key, lang, theme, force }: { key: string; lang: Lang; theme: Theme; force: boolean }) => {
    if (!force && sessionStorage.getItem('e2e:settings-seeded')) return;
    const raw = localStorage.getItem(key);
    const stored: { state: Record<string, unknown>; version: number } = raw ? JSON.parse(raw) : { state: {}, version: 1 };
    stored.state = { ...stored.state, lang, theme };
    localStorage.setItem(key, JSON.stringify(stored));
    sessionStorage.setItem('e2e:settings-seeded', '1');
  };
  if (/^https?:/.test(page.url())) {
    await page.evaluate(seed, { key: SETTINGS_KEY, lang, theme, force: true });
    await page.reload();
  } else {
    await page.addInitScript(seed, { key: SETTINGS_KEY, lang, theme, force: false });
  }
}

/** Matches an address inside a workspace (`/logistics`, `/logistics/trips?x=1`), but not its login page. */
export function workspaceUrl(slug: Slug): RegExp {
  return new RegExp(`^https?://[^/]+/${slug}(?:[/?#].*)?$`);
}

/** Matches the login page of a workspace. */
export function loginUrl(slug: Slug): RegExp {
  return new RegExp(`^https?://[^/]+/login/${slug}(?:[?#].*)?$`);
}

/**
 * Wait until the login page that is being shown is ready: its form, or its
 * sign-in method tabs. Needed before asking whether there are tabs at all —
 * right after a navigation or a sign-out the screen may not be drawn yet.
 */
export async function loginReady(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="login-submit"], [data-testid="login-tab-password"]').first()).toBeVisible();
}

/** Open a department's login page and wait until it is ready. */
export async function openLogin(page: Page, slug: Slug): Promise<void> {
  await page.goto(`/login/${slug}`);
  await loginReady(page);
}

/**
 * Fill the Employee ID / email and password on the login page that is open and
 * submit. Makes no assumption about the outcome — use it for refused sign-ins.
 */
export async function submitCredentials(page: Page, identifier: string, password: string): Promise<void> {
  await loginReady(page);
  const passwordTab = page.getByTestId('login-tab-password');
  if ((await passwordTab.count()) > 0 && (await passwordTab.getAttribute('aria-selected')) !== 'true') await passwordTab.click();
  await page.getByTestId('login-identifier').fill(identifier);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
}

/** Assert that the page is inside a workspace: its address, its accent and the shell around it. */
export async function expectInWorkspace(page: Page, slug: Slug): Promise<void> {
  await expect(page).toHaveURL(workspaceUrl(slug));
  await expect(page.locator(`[data-sector="${WORKSPACES[slug].id}"] #workspace-main`)).toBeVisible();
  await expect(page.getByTestId('user-menu')).toBeVisible();
}

/** Sign in on a department's login page with an Employee ID or email and a password, and land in its workspace. */
export async function signIn(page: Page, slug: Slug, identifier: string, password: string): Promise<void> {
  await openLogin(page, slug);
  await submitCredentials(page, identifier, password);
  await expectInWorkspace(page, slug);
}

/** Press the digits of a PIN on the pad of the login page that is open. */
export async function enterPin(page: Page, pin: string): Promise<void> {
  await loginReady(page);
  const pinTab = page.getByTestId('login-tab-pin');
  if ((await pinTab.getAttribute('aria-selected')) !== 'true') await pinTab.click();
  for (const digit of pin) await page.getByTestId(`pin-key-${digit}`).click();
}

/** Sign in with the fast PIN pad (the restaurant login) and land in the workspace. */
export async function signInWithPin(page: Page, pin: string, slug: Slug = 'restaurants-cafe'): Promise<void> {
  await openLogin(page, slug);
  await enterPin(page, pin);
  await expectInWorkspace(page, slug);
}

/** Sign out through the account menu of the workspace shell; ends on that workspace's login page. */
export async function signOut(page: Page): Promise<void> {
  await page.getByTestId('user-menu').click();
  await page.getByTestId('user-menu-sign-out').click();
  await expect(page).toHaveURL(/\/login\/[a-z-]+$/);
}

export interface StoredSession {
  userId: string;
  workspace: WorkspaceId;
  method: 'password' | 'pin';
  /** When the user signed in (ISO instant); unchanged by a move to another workspace. */
  startedAt: string;
}

/** The session the app keeps for this window, or `null` when nobody is signed in. */
export async function readSession(page: Page): Promise<StoredSession | null> {
  return page.evaluate((key) => {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  }, SESSION_KEY);
}

/** The id the app gives a seeded demo user: `DH-0001` → `usr_dh-0001`. */
export const userIdOf = (account: Account): string => `usr_${account.employeeId.toLowerCase()}`;
