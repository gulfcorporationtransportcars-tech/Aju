/**
 * Group Executive Portal (super-admin only) — end to end.
 *
 * Run on a private server while others run theirs:
 *
 *   E2E_PORT=5339 npx playwright test e2e/group.spec.ts --trace off
 *
 * Every test starts from fresh demo data (a new browser context). Seeded
 * amounts are never hard-coded: a figure on one screen is checked against the
 * same figure reached another way (the statement against the ledger explorer,
 * a total against its parts), so the suite keeps passing as the demo history
 * of the three sectors grows.
 *
 * The suite stays inside the portal and the gateway. Where a journey needs a
 * department, it only crosses the shell (sector switcher, sign-in) and never
 * depends on what a department's own pages show; the one posting a department
 * makes is written through the ledger and audit modules its screens call.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectInWorkspace, OWNER, readSession, setLang, signIn, STAFF, submitCredentials, DEPARTMENT_SLUGS } from './helpers';

const SECTORS = ['logistics', 'construction', 'restaurant'] as const;
type Sector = (typeof SECTORS)[number];

/* --------------------------------- helpers -------------------------------- */

/** "OMR 1,234.500" / "1,234.500 ر.ع." / "−12.000" → integer baisa. */
function baisa(text: string): number {
  const match = text.replace(/[‎‏⁦-⁩]/g, '').match(/([−-])?\s*([\d,]+)\.(\d{3})(?!\d)/);
  if (!match) throw new Error(`No amount with three decimals in "${text}"`);
  const value = Number(match[2]!.replace(/,/g, '')) * 1000 + Number(match[3]);
  return match[1] ? -value : value;
}

const amountOf = async (locator: Locator): Promise<number> => baisa(await locator.innerText());

/** Money as the screens print it, without the currency: 1234500 → "1,234.500". */
const plain = (value: number): string => `${Math.floor(value / 1000).toLocaleString('en-US')}.${String(value % 1000).padStart(3, '0')}`;

const main = (page: Page) => page.locator('#workspace-main');
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 });
const tableRows = (page: Page) => main(page).locator('table tbody tr');
const dialog = (page: Page) => page.getByRole('dialog');
const toasts = (page: Page) => page.locator('[role="region"] [role="status"], [role="region"] [role="alert"]');

/** Sign in as the group owner, in English unless told otherwise. */
async function ownerSignsIn(page: Page, lang: 'ar' | 'en' = 'en'): Promise<void> {
  await setLang(page, lang);
  await signIn(page, 'group', OWNER.employeeId, OWNER.password);
}

/** Open a page of the portal and wait for its header. */
async function open(page: Page, relative: string): Promise<void> {
  await page.goto(`/group/${relative}`);
  await expect(heading(page)).toBeVisible();
}

/** A cell of the statement of profit or loss. */
const statementCell = (page: Page, row: string, column: string) => page.locator(`tr[data-row="${row}"] td[data-col="${column}"]`);

/** The fiscal year the page is showing. */
const fiscalYear = async (page: Page): Promise<number> => Number(await page.getByLabel('Fiscal year', { exact: true }).inputValue());

/** Move to another workspace with the top-bar switcher. */
async function switchTo(page: Page, id: Sector | 'group'): Promise<void> {
  await page.getByTestId('sector-switcher').click();
  await page.getByTestId(`switch-to-${id}`).click();
  await expect(page.locator(`[data-sector="${id}"] #workspace-main`)).toBeVisible();
  await expect(page.getByTestId('user-menu')).toBeVisible();
}

/** Number of entries the audit log says it is showing ("Showing 6 of 134 entries" → 6, "117 entries" → 117). */
async function auditCount(page: Page): Promise<number> {
  const text = (await page.getByTestId('audit-count').innerText()).replace(/,/g, '');
  return Number(text.match(/\d+/)![0]);
}

/** Wait until the audit log shows `count` entries. */
const expectAuditCount = (page: Page, count: number) => expect.poll(() => auditCount(page)).toBe(count);

/** The count on a quick-filter tab of the audit log. */
async function quickCount(page: Page, id: string): Promise<number> {
  return Number((await page.getByTestId(`quick-${id}`).innerText()).replace(/,/g, '').match(/(\d+)\s*$/)![1]);
}

/** Today's date in Oman (UTC+4), as the portal reads it: `YYYY-MM-DD`. */
const omanToday = (): string => new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
/** Days in the month of an ISO date. */
const daysInMonth = (date: string): number => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();
/** "13 December 2026": a date as the printed statement writes it in English. */
const longDate = (date: string): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
/** The figure on the "Comparison period" line of a KPI tile. */
const tileComparison = (page: Page, testId: string) =>
  page.getByTestId(testId).locator('xpath=ancestor::div[contains(@class,"@container")][1]').getByText('Comparison period').locator('xpath=following-sibling::*[1]');

/* -------------------------------------------------------------------------- */
/* Navigation and access                                                       */
/* -------------------------------------------------------------------------- */

test.describe('navigation and access', () => {
  test('the owner lands on the executive overview and reaches every screen from the sidebar', async ({ page }) => {
    await ownerSignsIn(page);
    await expect(page).toHaveURL(/\/group$/);
    await expect(heading(page)).toHaveText('Executive overview');

    const nav = page.locator('#workspace-rail nav');
    await expect(nav.getByRole('link')).toHaveText([/Executive overview/, /Profit & loss/, /VAT summary/, /Group ledger/, /Users/, /Audit log/, /Settings/]);
    await expect(nav).toContainText('Finance');
    await expect(nav).toContainText('Administration');

    const screens: [string, RegExp, string][] = [
      ['Profit & loss', /\/group\/pnl$/, 'Profit and loss statement'],
      ['VAT summary', /\/group\/vat$/, 'VAT summary'],
      ['Group ledger', /\/group\/ledger$/, 'Group ledger'],
      ['Users', /\/group\/users$/, 'Users'],
      ['Audit log', /\/group\/audit$/, 'Audit log'],
      ['Settings', /\/group\/settings$/, 'Settings'],
      ['Executive overview', /\/group$/, 'Executive overview'],
    ];
    for (const [link, url, title] of screens) {
      await nav.getByRole('link', { name: link }).click();
      await expect(page).toHaveURL(url);
      await expect(heading(page)).toHaveText(title);
      await expect(page).toHaveTitle(new RegExp(title.split(' ')[0]!));
      // The page area scrolls, never the document: the top bar and the sidebar stay where they are.
      expect(await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight)).toBeLessThanOrEqual(1);
      await expect(page.getByTestId('user-menu')).toBeVisible();
    }
  });

  test('an address that does not exist inside the portal is "page not found", inside the shell', async ({ page }) => {
    await ownerSignsIn(page);
    await page.goto('/group/no-such-page');
    await expect(main(page)).toContainText(/not found/i);
    await expect(page.getByTestId('user-menu')).toBeVisible();
    await expect(page.locator('#workspace-rail nav').getByRole('link', { name: 'Executive overview' })).toBeVisible();
  });

  test('a deep link into the portal survives the sign-in', async ({ page }) => {
    await setLang(page, 'en');
    await page.goto('/group/ledger?sector=logistics&kind=revenue');
    await expect(page).toHaveURL(/\/login\/group$/);
    await submitCredentials(page, OWNER.employeeId, OWNER.password);
    await expect(page).toHaveURL(/\/group\/ledger\?sector=logistics&kind=revenue$/);
    await expect(heading(page)).toHaveText('Group ledger');
    await expect(page.getByLabel('Sector', { exact: true })).toHaveValue('logistics');
  });

  for (const slug of DEPARTMENT_SLUGS) {
    const manager = STAFF[slug][0]!;
    test(`the ${slug} manager is refused at the portal and never sees the sector switcher`, async ({ page }) => {
      await setLang(page, 'en');
      // The portal's own sign-in does not accept a department account …
      await page.goto('/login/group');
      await submitCredentials(page, manager.employeeId, manager.password);
      await expect(page.getByTestId('login-error')).toHaveAttribute('data-error', 'wrong_department');
      await expect(page).toHaveURL(/\/login\/group$/);
      // … and its addresses send a signed-in manager back to the department.
      await signIn(page, slug, manager.employeeId, manager.password);
      for (const relative of ['', 'users', 'audit', 'ledger', 'settings']) {
        await page.goto(`/group/${relative}`);
        await expectInWorkspace(page, slug);
        await expect(page.locator('[data-sector="group"]')).toHaveCount(0);
      }
      await expect(page.getByTestId('sector-switcher')).toHaveCount(0);
      await expect(page.locator('a[href^="/group"]')).toHaveCount(0);
    });
  }
});

/* -------------------------------------------------------------------------- */
/* Journey 1 — consolidated profit and loss                                    */
/* -------------------------------------------------------------------------- */

test.describe('consolidated profit and loss', () => {
  test('compares the three sectors with a group total that is the sum of the sector ledgers', async ({ page }) => {
    test.setTimeout(90_000);
    await ownerSignsIn(page);
    await open(page, 'pnl?period=fy');
    const fy = await fiscalYear(page);
    await expect(main(page)).toContainText(`1 Jan ${fy} – 31 Dec ${fy}`);
    await expect(main(page).locator('table thead th')).toHaveText([/Line/, /Logistics/, /Materials & Construction/, /Restaurants & Cafés/, /Group total/, /Previous year/, /Change/, /Change %/]);

    const sums = { revenue: 0, direct: 0, overhead: 0, net: 0 };
    const bySector = {} as Record<Sector, { revenue: number; costs: number; net: number }>;
    for (const sector of SECTORS) {
      const revenue = await amountOf(statementCell(page, 'total:revenue', sector));
      const direct = await amountOf(statementCell(page, 'total:direct_cost', sector));
      const gross = await amountOf(statementCell(page, 'gross', sector));
      const overhead = await amountOf(statementCell(page, 'total:overhead', sector));
      const net = await amountOf(statementCell(page, 'net', sector));
      expect(revenue, `${sector} has revenue`).toBeGreaterThan(0);
      expect(gross, `${sector}: gross profit = revenue − direct costs`).toBe(revenue - direct);
      expect(net, `${sector}: net profit = gross profit − overheads`).toBe(gross - overhead);
      bySector[sector] = { revenue, costs: direct + overhead, net };
      sums.revenue += revenue;
      sums.direct += direct;
      sums.overhead += overhead;
      sums.net += net;
    }
    expect(await amountOf(statementCell(page, 'total:revenue', 'total'))).toBe(sums.revenue);
    expect(await amountOf(statementCell(page, 'total:direct_cost', 'total'))).toBe(sums.direct);
    expect(await amountOf(statementCell(page, 'total:overhead', 'total'))).toBe(sums.overhead);
    expect(await amountOf(statementCell(page, 'net', 'total'))).toBe(sums.net);

    // The executive overview shows the same figures.
    await open(page, '?period=fy');
    for (const sector of SECTORS) {
      expect(await amountOf(page.getByTestId(`sector-${sector}-revenue`))).toBe(bySector[sector].revenue);
      expect(await amountOf(page.getByTestId(`sector-${sector}-expenses`))).toBe(bySector[sector].costs);
      expect(await amountOf(page.getByTestId(`sector-${sector}-netProfit`))).toBe(bySector[sector].net);
    }
    expect(await amountOf(page.getByTestId('kpi-revenue'))).toBe(sums.revenue);
    expect(await amountOf(page.getByTestId('kpi-expenses'))).toBe(sums.direct + sums.overhead);
    expect(await amountOf(page.getByTestId('kpi-net-profit'))).toBe(sums.net);
    await expect(main(page)).toContainText('Fiscal year closes on 31 December');

    // And each sector's column is the total of that sector's postings in the ledger explorer.
    for (const sector of SECTORS) {
      await open(page, `ledger?sector=${sector}&from=${fy}-01-01&to=${fy}-12-31`);
      await expect(page.getByTestId('ledger-total-revenue')).toContainText(plain(bySector[sector].revenue));
      expect(await amountOf(page.getByTestId('ledger-total-costs'))).toBe(bySector[sector].costs);
      expect(await amountOf(page.getByTestId('ledger-total-net'))).toBe(bySector[sector].net);
    }
  });

  test('shows one sector month by month, and another fiscal year on request', async ({ page }) => {
    test.setTimeout(90_000);
    await ownerSignsIn(page);
    await open(page, 'pnl?period=fy');
    const fy = await fiscalYear(page);
    const revenue = await amountOf(statementCell(page, 'total:revenue', 'total'));
    const logistics = await amountOf(statementCell(page, 'total:revenue', 'logistics'));

    // Switching the fiscal year: the closed year in full, the figure its ledger postings add up to.
    await page.getByLabel('Fiscal year', { exact: true }).selectOption(String(fy - 1));
    await expect(page).toHaveURL(new RegExp(`fy=${fy - 1}`));
    await expect(main(page)).toContainText(`1 Jan ${fy - 1} – 31 Dec ${fy - 1}`);
    const previousYear = await amountOf(statementCell(page, 'total:revenue', 'total'));
    expect(previousYear).not.toBe(revenue);
    await statementCell(page, 'total:revenue', 'total').getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`kind=revenue&from=${fy - 1}-01-01&to=${fy - 1}-12-31$`));
    await expect(page.getByTestId('ledger-total-revenue')).toContainText(plain(previousYear));
    await open(page, 'pnl?period=fy');
    await expect(statementCell(page, 'total:revenue', 'total')).toContainText(plain(revenue));

    // One sector: twelve month columns that add up to the sector's total.
    await page.getByLabel('Statement scope').selectOption('logistics');
    await expect(page).toHaveURL(/sector=logistics/);
    const months = Array.from({ length: 12 }, (_, index) => `${fy}-${String(index + 1).padStart(2, '0')}`);
    await expect(statementCell(page, 'total:revenue', months[0]!)).toBeVisible();
    let sum = 0;
    for (const month of months) {
      const text = await statementCell(page, 'total:revenue', month).innerText();
      if (/\d/.test(text)) sum += baisa(text);
    }
    expect(sum).toBe(logistics);
    expect(await amountOf(statementCell(page, 'total:revenue', 'total'))).toBe(logistics);

    // A single month is its own total.
    await page.getByTestId('period-month').click();
    await expect(page).toHaveURL(/period=month/);
    await expect(main(page).locator('table thead th')).toHaveCount(5);
  });

  test('compares the year to date and the month in progress like for like, a month-end summary taken pro rata', async ({ page }) => {
    test.setTimeout(120_000);
    const today = omanToday();
    const year = Number(today.slice(0, 4));
    const day = Number(today.slice(8, 10));
    const days = daysInMonth(today);
    test.skip(day === days, 'on the last day of a month the month is whole in both years');
    const lastYear = `${year - 1}${today.slice(4)}`;
    const monthStart = `${lastYear.slice(0, 7)}-01`;
    const monthEnd = `${lastYear.slice(0, 7)}-${String(daysInMonth(lastYear)).padStart(2, '0')}`;
    await ownerSignsIn(page);

    // What the ledger holds for the previous year: the postings up to the same day, and the month of today
    // a year ago, which the opening data holds as one summary dated on its last day.
    await open(page, `ledger?kind=revenue&from=${year - 1}-01-01&to=${lastYear}`);
    const toSameDay = await amountOf(page.getByTestId('ledger-total-revenue'));
    await open(page, `ledger?kind=revenue&source=baseline&from=${monthStart}&to=${monthEnd}`);
    const monthSummary = await amountOf(page.getByTestId('ledger-total-revenue'));
    expect(monthSummary, 'last year’s month is a month-end summary').toBeGreaterThan(0);
    await open(page, `ledger?kind=revenue&from=${monthStart}&to=${lastYear}`);
    const insideMonth = await amountOf(page.getByTestId('ledger-total-revenue'));
    expect(insideMonth, 'nothing of that summary is dated before its last day').toBe(0);
    // Each summary posting is rounded to the baisa on its own: allow half a baisa per posting.
    const share = Math.round((monthSummary * day) / days);
    const tolerance = 30;

    // Year to date (the default): the comparison holds the same days, not eleven months against eleven and a half.
    await open(page, '');
    const ytd = await amountOf(tileComparison(page, 'kpi-revenue'));
    expect(Math.abs(ytd - (toSameDay + share))).toBeLessThanOrEqual(tolerance);
    await expect(page.getByTestId('comparison-basis')).toContainText(`takes ${day} of its ${days} days, pro rata`);
    // The statement and its comparison column agree with the overview.
    await open(page, 'pnl');
    expect(await amountOf(statementCell(page, 'total:revenue', 'previous'))).toBe(ytd);
    await expect(page.getByTestId('comparison-basis')).toContainText(`1 Jan ${year - 1} – `);
    // The full fiscal year in progress is compared up to the same date too.
    await open(page, 'pnl?period=fy');
    expect(await amountOf(statementCell(page, 'total:revenue', 'previous'))).toBe(ytd);
    await expect(page.getByTestId('comparison-basis')).toContainText(`FY ${year - 1} to the same date`);

    // The month in progress runs to today, and is compared with the same days a year earlier.
    await open(page, '?period=month');
    await expect(main(page)).toContainText('to date');
    const monthToDate = await amountOf(tileComparison(page, 'kpi-revenue'));
    expect(Math.abs(monthToDate - share)).toBeLessThanOrEqual(tolerance);
    await expect(page.getByTestId('comparison-basis')).toContainText('the same days of');
    // Printed: the period names the day the figures run to, never the end of the month.
    await open(page, 'pnl?period=month');
    await page.getByRole('button', { name: /Print/ }).click();
    await expect(dialog(page)).toContainText(`For the period from ${longDate(`${today.slice(0, 7)}-01`)} to ${longDate(today)}`);
    await expect(dialog(page)).toContainText(`takes ${day} of its ${days} days, pro rata`);
    await expect(dialog(page)).not.toContainText(`month ended`);
  });

  test('drills from a figure to its postings, exports CSV and prints a bilingual A4 statement', async ({ page }) => {
    await ownerSignsIn(page);
    await open(page, 'pnl?period=fy');
    const fy = await fiscalYear(page);

    // Drill down: the logistics revenue opens the ledger filtered to sector, kind and period.
    const figure = await amountOf(statementCell(page, 'total:revenue', 'logistics'));
    await statementCell(page, 'total:revenue', 'logistics').getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/group/ledger\\?sector=logistics&kind=revenue&from=${fy}-01-01&to=${fy}-12-31$`));
    await expect(page.getByTestId('ledger-total-revenue')).toContainText(plain(figure));
    await expect(page.getByLabel('Sector', { exact: true })).toHaveValue('logistics');
    await expect(page.getByLabel('Kind', { exact: true })).toHaveValue('revenue');
    await expect(tableRows(page).first()).toContainText('Logistics');
    await expect(tableRows(page)).toHaveCount(25);
    // A posting opens with everything recorded for it.
    await tableRows(page).first().click();
    await expect(dialog(page)).toContainText(/Posting no\. \d+/);
    await expect(dialog(page)).toContainText('Net amount (OMR)');
    await page.keyboard.press('Escape');
    await expect(main(page)).toContainText('Read-only by design');

    // Gross profit opens revenue and direct costs only, and the explorer's net is that gross profit.
    await open(page, 'pnl?period=fy');
    const gross = await amountOf(statementCell(page, 'gross', 'logistics'));
    await statementCell(page, 'gross', 'logistics').getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/group/ledger\\?sector=logistics&kind=gross&from=${fy}-01-01&to=${fy}-12-31$`));
    await expect(page.getByTestId('ledger-total-net')).toContainText('Gross profit');
    await expect(page.getByTestId('ledger-total-net')).toContainText(plain(gross));

    // CSV of the statement.
    await open(page, 'pnl?period=fy');
    const revenue = await amountOf(statementCell(page, 'total:revenue', 'total'));
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^profit-and-loss-group-.*\.csv$/);
    const csv = readFileSync(await download.path(), 'utf8');
    const line = csv.split(/\r?\n/).find((row) => row.includes('Total revenue'));
    expect(line, 'the CSV has the total revenue line').toBeTruthy();
    expect(line).toContain((revenue / 1000).toFixed(3));

    // Print preview: the bilingual statement on the company letterhead.
    await page.getByRole('button', { name: /Print/ }).click();
    const sheet = dialog(page);
    await expect(sheet).toContainText('Consolidated Statement of Profit or Loss');
    await expect(sheet).toContainText('قائمة الأرباح والخسائر الموحّدة');
    await expect(sheet).toContainText(`31 December ${fy}`);
    await expect(sheet).toContainText('Darwas Al Hadithah LLC');
    await expect(sheet).toContainText('درواس الحديثة ش م م');
    await expect(sheet).toContainText('1248706');
    await expect(sheet).toContainText('1367238');
    await expect(sheet).toContainText(plain(revenue));
  });
});

/* -------------------------------------------------------------------------- */
/* Journey 2 — the portal reflects operations                                  */
/* -------------------------------------------------------------------------- */

test('a posting made in a department raises that sector’s revenue by its net amount and is in the audit trail', async ({ page }) => {
  test.setTimeout(90_000);
  await ownerSignsIn(page);
  const started = (await readSession(page))!.startedAt;
  const before = {
    construction: await amountOf(page.getByTestId('sector-construction-revenue')),
    logistics: await amountOf(page.getByTestId('sector-logistics-revenue')),
    group: await amountOf(page.getByTestId('kpi-revenue')),
  };

  // Into the department with the sector switcher: the same session, no sign-in page.
  await switchTo(page, 'construction');
  await expectInWorkspace(page, 'construction');
  expect((await readSession(page))!.startedAt).toBe(started);

  // The department issues a tax invoice: its store action posts to the group ledger and writes the audit
  // entry. The same two calls are made here, so this suite does not depend on that department's screens.
  const sale = { ref: 'SINV-E2E-00001', net: 48_750, vat: 2_438 };
  await page.evaluate(async ({ ref, net, vat }) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const ledger = await load('/src/core/ledger/index.ts');
    const trail = await load('/src/core/audit/index.ts');
    ledger.postLedger({
      sector: 'construction',
      category: 'MATERIAL_SALES',
      amount: net,
      vat,
      ref,
      refType: 'counter_sale',
      memo_en: 'Counter sale (end-to-end test)',
      memo_ar: 'بيع مباشر (اختبار شامل)',
    });
    trail.audit({
      action: 'post',
      entity: 'sales_invoice',
      entityId: ref,
      summary: { en: `Issued tax invoice ${ref} for a counter sale`, ar: `إصدار الفاتورة الضريبية ${ref} لبيع مباشر` },
      meta: { total: net + vat },
    });
  }, sale);

  // Back in the portal, again without signing in.
  await switchTo(page, 'group');
  expect((await readSession(page))!.startedAt).toBe(started);
  await expect(page.getByTestId('sector-construction-revenue')).toContainText(plain(before.construction + sale.net));
  await expect(page.getByTestId('kpi-revenue')).toContainText(plain(before.group + sale.net));
  expect(await amountOf(page.getByTestId('sector-logistics-revenue'))).toBe(before.logistics);

  // The posting behind it …
  await open(page, `ledger?ref=${sale.ref}`);
  await expect(tableRows(page)).toHaveCount(1);
  await expect(tableRows(page).first()).toContainText(sale.ref);
  await expect(tableRows(page).first()).toContainText('Live');
  await expect(tableRows(page).first()).toContainText(OWNER.employeeId);
  await expect(page.getByTestId('ledger-total-revenue')).toContainText(plain(sale.net));
  await expect(page.getByTestId('ledger-total-vat')).toContainText(plain(sale.vat));
  // … leads to the audit entry of the document, and to the user who posted it.
  await tableRows(page).first().click();
  await expect(dialog(page).locator(`a[href="/group/users?user=${OWNER.employeeId}"]`)).toBeVisible();
  await dialog(page).getByRole('link', { name: 'This document in the audit log' }).click();
  await expect(page).toHaveURL(new RegExp(`/group/audit\\?q=${sale.ref}$`));
  await expectAuditCount(page, 1);
  await expect(tableRows(page).first()).toContainText('Materials & Construction');
  await expect(tableRows(page).first()).toContainText(OWNER.employeeId);
  await expect(tableRows(page).first()).toContainText(sale.ref);

  // Moving between workspaces is in the trail too, and the chain still verifies.
  await open(page, 'audit?action=switch_workspace');
  await expectAuditCount(page, 2);
  await expect(page.getByTestId('integrity-banner')).toContainText('Chain verified');
});

/* -------------------------------------------------------------------------- */
/* Journey 3 — VAT                                                             */
/* -------------------------------------------------------------------------- */

test.describe('VAT', () => {
  test('the summary shows output and input VAT by sector, adding up to the group', async ({ page }) => {
    await ownerSignsIn(page);
    await open(page, 'vat');
    const fy = await fiscalYear(page);
    let output = 0;
    let input = 0;
    for (const sector of SECTORS) {
      const sectorOutput = await amountOf(page.getByTestId(`vat-${sector}-output`));
      expect(sectorOutput, `${sector} charged output VAT`).toBeGreaterThan(0);
      output += sectorOutput;
      input += await amountOf(page.getByTestId(`vat-${sector}-input`));
    }
    expect(await amountOf(page.getByTestId('vat-group-output'))).toBe(output);
    expect(await amountOf(page.getByTestId('vat-group-input'))).toBe(input);

    await expect(page.getByTestId('vat-status')).toHaveText('VAT enabled');
    await expect(page.getByTestId('vat-rate')).toHaveText('5%');
    await expect(main(page)).toContainText('1367238');
    await expect(main(page)).toContainText('It does not replace the return filed with the Tax Authority');
    for (const quarter of ['Quarter 1', 'Quarter 2', 'Quarter 3', 'Quarter 4']) await expect(main(page)).toContainText(quarter);
    await expect(main(page)).toContainText(`30 Apr ${fy}`);

    // The same output VAT, reached through the ledger explorer.
    await open(page, `ledger?kind=revenue&from=${fy}-01-01&to=${fy}-12-31`);
    await expect(page.getByTestId('ledger-total-vat')).toContainText(`${plain(output)} /`);

    // Printable, on the letterhead, with the TIN.
    await open(page, 'vat');
    await page.getByRole('button', { name: /Print/ }).click();
    await expect(dialog(page)).toContainText('1367238');
    await expect(dialog(page)).toContainText('ضريبة القيمة المضافة');
    await expect(dialog(page)).toContainText(plain(output));
  });

  test('changing the rate, then switching VAT off, applies to new documents and is audited', async ({ page }) => {
    test.setTimeout(90_000);
    await ownerSignsIn(page);
    /** What a store action reads when it builds the totals of a new document. */
    const vatForNewDocuments = () =>
      page.evaluate(async () => {
        const load = (path: string) => import(/* @vite-ignore */ path);
        const { getVatConfig } = await load('/src/core/settings.ts');
        const { computeTotals } = await load('/src/core/money.ts');
        const config = getVatConfig();
        return { ...config, vatOn100: computeTotals([{ amount: 100_000 }], { vatEnabled: config.vatEnabled, ratePct: config.ratePct }).vat as number };
      });
    expect(await vatForNewDocuments()).toMatchObject({ vatEnabled: true, ratePct: 5, vatOn100: 5_000 });

    await open(page, 'vat');
    const derivedPurchases = async () => (await main(page).innerText()).match(/Stock purchases \(value worked back from input VAT\)\s+([\d,.]+)/)?.[1];
    const purchasesBefore = await derivedPurchases();
    expect(purchasesBefore).toBeTruthy();

    // "Tax settings" opens the settings page on the tax panel, under the top bar.
    await page.getByRole('link', { name: 'Tax settings' }).first().click();
    await expect(page).toHaveURL(/\/group\/settings#tax$/);
    const save = page.getByTestId('tax-save');
    await expect(save).toBeDisabled();
    await expect.poll(() => page.locator('#tax').evaluate((panel) => Math.round(panel.getBoundingClientRect().top))).toBeLessThan(200);
    expect(await page.locator('#tax').evaluate((panel) => panel.getBoundingClientRect().top)).toBeGreaterThan(40);
    expect(await page.evaluate(() => document.documentElement.scrollTop)).toBe(0);

    // A rate outside 0–100 cannot be saved.
    const rate = page.locator('input[name="vatRatePct"]');
    await rate.fill('150');
    await rate.blur();
    await expect(save).toBeDisabled();

    // The demo-data panel lists data stores only (no sync markers) and names where the device keeps them.
    await expect(page.getByTestId('storage-usage')).toContainText('Group ledger');
    await expect(page.getByTestId('storage-usage')).not.toContainText(/\b(rev|tick|live):/);
    await expect(page.getByTestId('storage-backend')).toHaveAttribute('data-backend', 'indexeddb');

    // A decimal comma is read as a decimal point: "7,5" is 7.5%, not 75%.
    await rate.fill('7,5');
    await rate.blur();
    await expect(page.getByTestId('example-invoice')).toContainText('VAT 7.5%');
    await expect(page.getByTestId('tax-unusual-rate')).toHaveCount(0);

    // A rate far above Oman's: the form warns, and the confirmation names both rates.
    await rate.fill('75');
    await rate.blur();
    await expect(page.getByTestId('tax-unusual-rate')).toContainText('75% is far above');
    await save.click();
    await expect(dialog(page)).toContainText('The VAT rate changes from 5% to 75%.');
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    // 7.5%: the worked example follows, saving asks first, and the change is recorded.
    await rate.fill('7.5');
    await rate.blur();
    await expect(page.getByTestId('example-invoice')).toContainText('VAT 7.5%');
    await expect(page.getByTestId('example-invoice')).toContainText('107.500');
    await expect(page.getByTestId('tax-unusual-rate')).toHaveCount(0);
    await save.click();
    await expect(dialog(page)).toContainText('The VAT rate changes from 5% to 7.5%.');
    await expect(dialog(page)).toContainText('Issued documents keep');
    await dialog(page).getByRole('button', { name: /Save/ }).click();
    await expect(toasts(page).first()).toContainText(/saved/i);
    await expect(page.getByTestId('tax-last-changed')).toContainText(OWNER.name);
    expect(await vatForNewDocuments()).toMatchObject({ vatEnabled: true, ratePct: 7.5, vatOn100: 7_500 });

    await open(page, 'vat');
    await expect(page.getByTestId('vat-rate')).toHaveText('7.5%');
    // Earlier postings keep the value they had: the rate change does not rewrite reported periods.
    expect(await derivedPurchases()).toBe(purchasesBefore);

    // Switch VAT off.
    await open(page, 'settings#tax');
    await page.locator('#tax').getByRole('switch').first().click();
    await expect(page.getByTestId('example-invoice')).toContainText('VAT (not charged)');
    await page.getByTestId('tax-save').click();
    await dialog(page).getByRole('button', { name: /Save/ }).click();
    await expect(toasts(page).first()).toContainText(/saved/i);
    expect(await vatForNewDocuments()).toMatchObject({ vatEnabled: false, ratePct: 0, vatOn100: 0 });

    await open(page, 'vat');
    await expect(page.getByTestId('vat-status')).toHaveText('VAT disabled');
    await expect(main(page)).toContainText('VAT is switched off in settings');

    // Both changes are in the audit log, newest first, under the owner's name.
    await open(page, 'audit?action=settings');
    await expectAuditCount(page, 2);
    await expect(tableRows(page).nth(0)).toContainText('VAT switched off');
    await expect(tableRows(page).nth(1)).toContainText('VAT rate changed from 5% to 7.5%');
    await expect(tableRows(page).nth(1)).toContainText(OWNER.employeeId);
    await expect(page.getByTestId('integrity-banner')).toContainText('Chain verified');
  });
});

/* -------------------------------------------------------------------------- */
/* Journey 4 — users                                                           */
/* -------------------------------------------------------------------------- */

test('users: create, sign in to one department only, change role, reset password, PIN, deactivate; the owner is protected', async ({ page, context }) => {
  test.setTimeout(150_000);
  await ownerSignsIn(page);
  await open(page, 'users');
  const form = dialog(page);
  const pickRole = async (name: RegExp) => {
    await form.getByRole('combobox', { name: 'Role', exact: true }).click();
    await page.locator('ul[role="listbox"]').getByRole('option', { name }).click();
  };
  const seeded = await tableRows(page).count();
  expect(seeded).toBeGreaterThanOrEqual(16);
  // The seeded history already holds user administration and refused sign-ins: count what this test adds.
  const auditBadge = page.locator('#workspace-rail nav a[href="/group/audit"]');
  const badgeCount = async () => Number((await auditBadge.innerText()).match(/\d+/)?.[0] ?? 0);
  await open(page, 'audit?quick=user_admin');
  const adminBefore = await auditCount(page);
  const failedBefore = await quickCount(page, 'failed');
  const badgeBefore = await badgeCount();
  await open(page, 'users');

  // ---- a new dispatcher for Logistics
  await page.getByTestId('add-user').click();
  await form.getByLabel('Full name (English)').fill('Hamed bin Nasser Al Hinai');
  await form.getByLabel('Full name (Arabic)').fill('حمد بن ناصر الهنائي');
  await pickRole(/Dispatcher/);
  await expect(page.getByTestId('user-form-department')).toContainText('Logistics');
  const employeeId = await form.getByLabel('Employee ID').inputValue();
  expect(employeeId).toMatch(/^LG-\d{4}$/);
  await form.getByLabel('Email').fill('hamed.hinai@darwas.om');
  await page.getByTestId('password-input').fill('short');
  await expect(page.getByTestId('user-form-submit')).toBeDisabled();
  await page.getByTestId('password-input').fill('Hamed@2026x');
  // A double click on "Add user" keeps the one-time sign-in details on screen: its second click lands on "Done".
  await page.getByTestId('user-form-submit').dblclick();
  await expect(page.getByTestId('credentials-card')).toContainText(employeeId);
  await expect(toasts(page).first()).toContainText(employeeId);
  await expect(page.getByTestId('credentials-password')).toHaveText('Hamed@2026x');
  await expect(page.getByTestId('credentials-card')).toContainText('/login/logistics');
  await page.getByTestId('user-form-done').click();
  const row = tableRows(page).filter({ hasText: employeeId });
  await expect(row).toContainText('Dispatcher');
  await expect(tableRows(page)).toHaveCount(seeded + 1);

  // ---- that person signs in to their department only (a second window of the same device)
  const other = await context.newPage();
  const tryToSignIn = async (slug: string, password: string) => {
    // "Switch user": another person takes over that window; the owner's window stays signed in.
    await other.goto(`/login/${slug}?switch=1`);
    await submitCredentials(other, employeeId, password);
  };
  const refusal = other.getByTestId('login-error');
  await tryToSignIn('construction', 'Hamed@2026x');
  await expect(refusal).toHaveAttribute('data-error', 'wrong_department');
  await tryToSignIn('group', 'Hamed@2026x');
  await expect(refusal).toHaveAttribute('data-error', 'wrong_department');
  await tryToSignIn('logistics', 'Hamed@2026x');
  await expectInWorkspace(other, 'logistics');
  await other.goto('/group/users');
  await expectInWorkspace(other, 'logistics');
  await expect(other.getByTestId('sector-switcher')).toHaveCount(0);

  // ---- change the role
  await page.getByTestId(`user-menu-${employeeId}`).click();
  await page.getByRole('menuitem', { name: 'Edit details' }).click();
  await pickRole(/Fleet & Workshop Supervisor/);
  await page.getByTestId('user-form-submit').click();
  await expect(row).toContainText('Fleet & Workshop Supervisor');

  // ---- reset the password: the old one stops working
  await page.getByTestId(`user-menu-${employeeId}`).click();
  await page.getByRole('menuitem', { name: 'Reset password' }).click();
  await page.getByTestId('password-input').fill('Reset@2027pass');
  await page.getByTestId('password-submit').click();
  await expect(page.getByTestId('credentials-password')).toHaveText('Reset@2027pass');
  await page.getByTestId('password-done').click();
  await tryToSignIn('logistics', 'Hamed@2026x');
  await expect(refusal).toHaveAttribute('data-error', 'invalid_credentials');
  await tryToSignIn('logistics', 'Reset@2027pass');
  await expectInWorkspace(other, 'logistics');

  // ---- a restaurant user gets a PIN and signs in with it
  await page.getByTestId('add-user').click();
  await form.getByLabel('Full name (English)').fill('Sara bint Ali Al Balushi');
  await form.getByLabel('Full name (Arabic)').fill('سارة بنت علي البلوشية');
  await pickRole(/Waiter/);
  const waiterId = await form.getByLabel('Employee ID').inputValue();
  expect(waiterId).toMatch(/^RC-\d{4}$/);
  await form.getByLabel('Email').fill('sara.balushi@darwas.om');
  await page.getByTestId('password-input').fill('Waiter@2027x');
  await expect(page.getByTestId('user-form-pin')).toBeVisible();
  // An Arabic keyboard types Arabic-Indic digits: the PIN field keeps them as digits.
  await page.getByTestId('user-form-pin').pressSequentially('٤٨٢١');
  await expect(page.getByTestId('user-form-pin')).toHaveValue('4821');
  await page.getByTestId('user-form-pin').fill('');
  await page.getByTestId('user-form-submit').click();
  await expect(page.getByTestId('credentials-card')).toContainText(waiterId);
  await page.getByTestId('user-form-done').click();
  await page.getByTestId(`user-menu-${waiterId}`).click();
  await page.getByRole('menuitem', { name: 'Set PIN' }).click();
  await page.getByTestId('pin-input').fill('1111'); // the cashier's PIN
  await page.getByTestId('pin-submit').click();
  await expect(form).toContainText('This PIN is already in use by another user');
  await page.getByTestId('pin-input').fill('7531');
  await page.getByTestId('pin-submit').click();
  await expect(tableRows(page).filter({ hasText: waiterId })).toContainText('PIN set');
  await other.goto('/login/restaurants-cafe?switch=1');
  await expect(other.getByTestId('login-tab-pin')).toBeVisible();
  if ((await other.getByTestId('login-tab-pin').getAttribute('aria-selected')) !== 'true') await other.getByTestId('login-tab-pin').click();
  for (const digit of '7531') await other.getByTestId(`pin-key-${digit}`).click();
  await expectInWorkspace(other, 'restaurants-cafe');
  expect((await readSession(other))!.method).toBe('pin');

  // ---- deactivate: sign-in is refused
  await page.getByTestId(`user-menu-${employeeId}`).click();
  await page.getByRole('menuitem', { name: 'Deactivate' }).click();
  await expect(form).toContainText('Deactivate Hamed bin Nasser Al Hinai?');
  await form.getByRole('button', { name: 'Deactivate' }).click();
  await expect(row).toContainText('Inactive');
  await tryToSignIn('logistics', 'Reset@2027pass');
  await expect(refusal).toHaveAttribute('data-error', 'inactive');
  await other.close();

  // ---- the owner cannot be deactivated or demoted by mistake, and stayed signed in throughout
  expect((await readSession(page))!.workspace).toBe('group');
  await page.getByTestId(`user-menu-${OWNER.employeeId}`).click();
  await expect(page.getByRole('menuitem', { name: /Deactivate/ })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('menuitem', { name: 'Edit details' }).click();
  await expect(form.getByRole('combobox', { name: 'Role', exact: true })).toBeDisabled();
  await expect(form).toContainText('You cannot change your own role.');
  await form.getByRole('button', { name: 'Cancel' }).click();
  await tableRows(page).filter({ hasText: OWNER.employeeId }).click();
  await expect(page.getByTestId('drawer-toggle-active')).toBeDisabled();
  await expect(page.getByTestId('user-drawer')).toContainText('Protected account');
  for (const workspace of ['Group Executive Portal', 'Logistics Services', 'Building Materials & Construction', 'Restaurants & Cafés']) {
    await expect(page.getByTestId('drawer-can-sign-in')).toContainText(workspace);
  }
  await page.keyboard.press('Escape');

  // ---- all of it is audited, and the refused sign-ins show on the sidebar badge
  // Six changes: two users created, a role change, a password reset, a PIN, a deactivation.
  await open(page, 'audit?quick=user_admin');
  await expectAuditCount(page, adminBefore + 6);
  await expect(tableRows(page).filter({ hasText: employeeId })).toHaveCount(4);
  await expect(tableRows(page).filter({ hasText: waiterId })).toHaveCount(2);
  // Four refused sign-ins: two wrong departments, the old password, the deactivated account.
  const failed = await quickCount(page, 'failed');
  expect(failed).toBe(failedBefore + 4);
  await expect.poll(badgeCount).toBe(badgeBefore + 4);
});

/* -------------------------------------------------------------------------- */
/* Journey 5 — audit trail                                                     */
/* -------------------------------------------------------------------------- */

test.describe('audit trail', () => {
  test('lists every sector newest first and filters by department, user, action and date', async ({ page }) => {
    test.setTimeout(90_000);
    await ownerSignsIn(page);
    await open(page, 'audit');
    const total = await auditCount(page);
    expect(total).toBeGreaterThan(50);
    await expect(main(page).locator('table thead th')).toHaveText([/Time \(Oman\)/, /User/, /Department/, /Action/, /Record/, /Summary/, /Seq\. no\./]);

    // Newest first: the times on the first page never go up.
    await expect(tableRows(page)).toHaveCount(20);
    const times = await tableRows(page).locator('time').evaluateAll((nodes) => nodes.map((node) => Date.parse(node.getAttribute('datetime') ?? '')));
    expect(times.every((time) => Number.isFinite(time))).toBe(true);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    // The owner's sign-in of a moment ago is at the top. (A department seeded on first load may stamp
    // its latest entries with the moment it was seeded, just after the sign-in, so it need not be row one.)
    const signInRow = tableRows(page).filter({ hasText: OWNER.employeeId }).filter({ hasText: 'Sign-in' }).first();
    await expect(signInRow).toBeVisible();
    await expect(signInRow).toContainText('Group management');
    const signInAt = Date.parse((await signInRow.locator('time').getAttribute('datetime'))!);
    expect(Date.now() - signInAt, 'the sign-in is the one of a moment ago').toBeLessThan(5 * 60 * 1000);

    // Department: each one has entries, and together with the group they are the whole trail.
    const department = page.getByLabel('Filter by department');
    let counted = 0;
    for (const [id, label] of [['logistics', 'Logistics'], ['construction', 'Materials & Construction'], ['restaurant', 'Restaurants & Cafés'], ['group', 'Group management']] as const) {
      await department.selectOption(id);
      await expect(page).toHaveURL(new RegExp(`department=${id}`));
      await expect(page.getByTestId('audit-count')).toContainText(`of ${total.toLocaleString('en-US')}`);
      await expect(tableRows(page).filter({ hasText: label }).first()).toBeVisible();
      await expect(tableRows(page).filter({ hasNotText: label })).toHaveCount(0);
      const count = await auditCount(page);
      expect(count, `${id} has entries`).toBeGreaterThan(0);
      counted += count;
    }
    // Whatever is left was recorded with nobody signed in ("System").
    await department.selectOption('system');
    await expect(page).toHaveURL(/department=system/);
    await expect(tableRows(page).filter({ hasText: /Logistics|Construction|Restaurants|Group management/ })).toHaveCount(0);
    expect(counted + (await auditCount(page))).toBe(total);

    // Action, on top of the department.
    await department.selectOption('restaurant');
    await expect(tableRows(page).filter({ hasText: 'Restaurants & Cafés' }).first()).toBeVisible();
    await expect(tableRows(page).filter({ hasNotText: 'Restaurants & Cafés' })).toHaveCount(0);
    const inRestaurant = await auditCount(page);
    await page.getByLabel('Filter by action type').selectOption('void');
    await expect(page).toHaveURL(/action=void/);
    await expect(tableRows(page).filter({ hasText: 'Void' }).first()).toBeVisible();
    await expect(tableRows(page).filter({ hasNotText: 'Void' })).toHaveCount(0);
    const voids = await auditCount(page);
    expect(voids).toBeGreaterThan(0);
    expect(voids).toBeLessThan(inRestaurant);
    await page.getByTestId('audit-clear').click();
    await expectAuditCount(page, total);
    await expect(page).toHaveURL(/\/group\/audit$/);

    // User.
    const cashier = STAFF['restaurants-cafe'][1]!;
    const user = page.getByRole('combobox', { name: 'Filter by user' });
    await user.click();
    await user.fill(cashier.name);
    await page.locator('ul[role="listbox"]').getByRole('option', { name: new RegExp(cashier.employeeId) }).click();
    await expect(page).toHaveURL(new RegExp(`actor=${cashier.employeeId}`));
    await expect(tableRows(page).filter({ hasText: cashier.employeeId }).first()).toBeVisible();
    await expect(tableRows(page).filter({ hasNotText: cashier.employeeId })).toHaveCount(0);
    const byCashier = await auditCount(page);
    expect(byCashier).toBeGreaterThan(0);

    // Date: the day of the cashier's latest entry, read from the row itself.
    const latest = await tableRows(page).first().locator('time').getAttribute('datetime');
    const day = new Date(Date.parse(latest!) + 4 * 60 * 60 * 1000).toISOString().slice(0, 10); // Oman is UTC+4
    await page.getByLabel('From date').fill(day);
    await page.getByLabel('To date').fill(day);
    await expect(page).toHaveURL(new RegExp(`from=${day}&to=${day}`));
    // Every row left is of that day (the first one is the entry the day was read from).
    await expect
      .poll(async () => {
        const stamps = await tableRows(page).locator('time').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('datetime') ?? ''));
        return stamps.length > 0 && stamps.every((stamp) => new Date(Date.parse(stamp) + 4 * 60 * 60 * 1000).toISOString().slice(0, 10) === day);
      })
      .toBe(true);
    const thatDay = await auditCount(page);
    expect(thatDay).toBeGreaterThan(0);
    expect(thatDay).toBeLessThanOrEqual(byCashier);
    // A period before the system went live has nothing, and says so.
    await open(page, 'audit?from=2000-01-01&to=2000-01-31');
    await expect(main(page)).toContainText('No entries match these filters');
    await page.getByTestId('audit-clear').first().click();
    await expectAuditCount(page, total);

    // A user's file leads to their activity.
    await open(page, `users?user=${cashier.employeeId}`);
    await page.getByTestId('user-drawer').getByRole('link', { name: /activity/i }).click();
    await expect(page).toHaveURL(new RegExp(`/group/audit\\?actor=${cashier.employeeId}$`));
    await expectAuditCount(page, byCashier);
  });

  test('verifies the chain, is read-only everywhere, and exports the filtered set', async ({ page }) => {
    await ownerSignsIn(page);
    await open(page, 'audit');
    const total = await auditCount(page);

    const banner = page.getByTestId('integrity-banner');
    await expect(banner).toContainText('Chain verified');
    await expect(banner).toContainText(`${total.toLocaleString('en-US')} entries`);
    await expect(banner).toContainText(/SHA.256/);
    await expect(banner).toContainText('append-only');
    await expect(page.getByTestId('last-hash')).toHaveText(/^[0-9a-f]{8}…[0-9a-f]{8}$/);
    await page.getByTestId('verify-chain').click();
    await expect(toasts(page).first()).toContainText('Chain verified');
    await expect(banner).toContainText(/Checked at \d{2}:\d{2}/);

    // An entry in full: both languages, both hashes, its place in the chain.
    await tableRows(page).nth(1).click();
    const drawer = dialog(page);
    await expect(drawer).toContainText('Read-only record. It cannot be edited or deleted.');
    await expect(page.getByTestId('entry-position')).toContainText(`of ${total.toLocaleString('en-US')} entries`);
    await expect(drawer.locator('code')).toHaveText([/^[0-9a-f]{64}$/, /^[0-9a-f]{64}$/]);
    await expect(drawer).toContainText('Hash and link verified');
    await page.keyboard.press('Escape');

    // A link to an entry the trail does not hold says so; closing the notice clears it from the address.
    await page.goto('/group/audit?entry=999999');
    await expect(page.getByTestId('audit-entry-missing')).toContainText(/Entry no\. \W?999999\W? is not in the audit trail/);
    await page.getByTestId('audit-entry-missing-close').click();
    await expect(page).not.toHaveURL(/entry=/);
    await tableRows(page).nth(1).click();
    await expect(drawer).toContainText('Hash and link verified');

    // No control on the page or in the drawer edits or deletes anything.
    const controls = await page
      .locator('button, a, [role="menuitem"]')
      .evaluateAll((nodes) => nodes.filter((node) => (node as HTMLElement).offsetParent !== null).map((node) => `${node.getAttribute('aria-label') ?? ''} ${node.textContent ?? ''}`.trim()));
    expect(controls.length).toBeGreaterThan(20);
    expect(controls.filter((label) => /\b(edit|delete|remove|modify|amend)\b/i.test(label))).toEqual([]);
    await page.keyboard.press('Escape');

    // Export: the filtered set, one line per entry, with the hashes.
    await page.getByLabel('Filter by department').selectOption('logistics');
    await expect(page).toHaveURL(/department=logistics/);
    await expect(tableRows(page).filter({ hasNotText: 'Logistics' })).toHaveCount(0);
    await expect(page.getByTestId('audit-count')).toContainText('Showing');
    const shown = await auditCount(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^darwas-audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = readFileSync(await download.path(), 'utf8').trim().split('\r\n');
    expect(lines[0]).toContain('Hash');
    expect(lines.length - 1).toBe(shown);
    for (const line of lines.slice(1)) expect(line).toMatch(/[0-9a-f]{64},[0-9a-f]{64}$/);
  });
});

/* -------------------------------------------------------------------------- */
/* Language and money                                                          */
/* -------------------------------------------------------------------------- */

test('the portal opens in Arabic, right to left, and the language toggle flips it', async ({ page }) => {
  await ownerSignsIn(page, 'ar');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(html).toHaveAttribute('lang', 'ar');
  await expect(heading(page)).toHaveText('النظرة التنفيذية');
  const nav = page.locator('#workspace-rail nav');
  await expect(nav.getByRole('link')).toHaveText([/النظرة التنفيذية/, /الأرباح والخسائر/, /ملخص ضريبة القيمة المضافة/, /دفتر المجموعة/, /المستخدمون/, /سجل التدقيق/, /الإعدادات/]);
  await expect(nav).toContainText('المالية');
  await expect(nav).toContainText('الإدارة');
  await expect(main(page)).toContainText('مقارنة القطاعات');
  await expect(main(page)).toContainText('الخدمات اللوجستية');
  await expect(page.getByTestId('kpi-revenue')).toContainText('ر.ع.');
  const revenue = await amountOf(page.getByTestId('kpi-revenue'));

  // Arabic statement: Arabic labels, the same Latin digits with three decimals.
  await open(page, 'pnl');
  await expect(heading(page)).toHaveText('قائمة الأرباح والخسائر');
  await expect(main(page)).toContainText('إجمالي الإيرادات');
  await expect(main(page)).toContainText('صافي الربح');
  expect(await amountOf(statementCell(page, 'total:revenue', 'total'))).toBe(revenue);

  // Toggle to English (the language button sits in the top bar).
  await page.getByRole('button', { name: 'English' }).click();
  await expect(html).toHaveAttribute('dir', 'ltr');
  await expect(heading(page)).toHaveText('Profit and loss statement');
  await expect(main(page)).toContainText('Total revenue');
  expect(await amountOf(statementCell(page, 'total:revenue', 'total'))).toBe(revenue);
  await page.reload();
  await expect(html).toHaveAttribute('dir', 'ltr');
  await expect(heading(page)).toHaveText('Profit and loss statement');
});

test('money is written with exactly three decimals on the overview, the statement, the VAT summary, the ledger and the printed statement', async ({ page }) => {
  await ownerSignsIn(page);
  const THREE_DECIMALS = /^[−-]?\d{1,3}(,\d{3})*\.\d{3}$/;
  /** Every figure inside `scope` that is money: the text of its `num` spans, without the currency. */
  const figures = async (scope: Locator, selector: string): Promise<string[]> =>
    (await scope.locator(selector).allInnerTexts()).map((text) => text.replace(/OMR|ر\.ع\.|[‎‏]/g, '').trim()).filter((text) => text !== '' && text !== '—');
  const expectMoney = (values: string[], where: string, atLeast: number) => {
    expect(values.length, `${where} shows figures`).toBeGreaterThanOrEqual(atLeast);
    for (const value of values) expect(value, `${where}: "${value}"`).toMatch(THREE_DECIMALS);
  };

  // Overview: the four sector rows of the comparison and the money tiles.
  await open(page, '');
  expectMoney(await figures(main(page), '[data-testid^="sector-"] .num, [data-testid^="group-"] .num'), 'sector comparison', 24);
  for (const id of ['kpi-revenue', 'kpi-expenses', 'kpi-net-profit']) await expect(page.getByTestId(id)).toHaveText(/OMR\s*[−-]?\d{1,3}(,\d{3})*\.\d{3}$/);

  // Statement: every amount link.
  await open(page, 'pnl?period=fy');
  expectMoney(await figures(main(page), 'table tbody td a .num'), 'statement', 60);

  // VAT summary: both tables.
  await open(page, 'vat');
  expectMoney(await figures(main(page), 'table tbody td a .num, table tfoot .num'), 'VAT summary', 30);

  // Ledger: net and VAT of every row on the page, and the totals.
  await open(page, 'ledger');
  expectMoney(await figures(main(page), 'table tbody td .num.font-semibold, [data-testid^="ledger-total-"]:not([data-testid$="count"]) .num'), 'ledger', 20);

  // The printed statement.
  await open(page, 'pnl?period=fy');
  await page.getByRole('button', { name: /Print/ }).click();
  await expect(dialog(page)).toContainText('Consolidated Statement of Profit or Loss');
  const printed = (await dialog(page).locator('table tbody td').allInnerTexts()).map((text) => text.trim()).filter((text) => /^[−-]?[\d,]+\.\d+$/.test(text));
  expectMoney(printed, 'printed statement', 60);
});
