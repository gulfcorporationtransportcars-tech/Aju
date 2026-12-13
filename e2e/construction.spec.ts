/**
 * Building Materials & Construction (S42 & S63) — end to end.
 *
 * Run on a private server while others run theirs:
 *
 *   E2E_PORT=5319 npx playwright test e2e/construction.spec.ts --trace off
 *
 * Every test starts from fresh demo data (a new browser context is a new
 * device) and drives the screens the way the department works: the sales
 * officer quotes, delivers and invoices; the procurement officer buys; the
 * storekeeper receives and issues; the site engineer requests and reports;
 * the quantity surveyor bills; the manager approves. Figures are checked
 * against the screens they move on (stock on the SKU file, balances on the
 * customer and supplier registers, the project's job cost, the retention
 * ledger), not against fixed numbers, so the suite keeps passing as the demo
 * history grows. It relies on the scenario the demo is built to show: the
 * Qalhat account close to its credit limit, SKUs below their minimum, the
 * villa and commercial projects on site with uncertified work.
 *
 * The suite stays inside the construction workspace and its login page.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { OWNER, setLang, signIn, signOut, STAFF, type Account } from './helpers';

const [MANAGER, SALES, PROCUREMENT, STORE, SITE, QS] = STAFF.construction as [Account, Account, Account, Account, Account, Account];

/* --------------------------------- helpers -------------------------------- */

const main = (page: Page) => page.locator('#workspace-main');
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 });
const dialog = (page: Page) => page.getByRole('dialog').last();
const toasts = (page: Page) => page.locator('[role="region"] [role="status"], [role="region"] [role="alert"]');
const navLink = (page: Page, path: string) => page.locator(`nav a[href="/construction${path ? `/${path}` : ''}"]`);

const DENIED = 'Your role does not have access to this page';
/** An amount as every screen and document prints it: thousands separators and exactly three decimals. */
const MONEY = /^-?\d{1,3}(,\d{3})*\.\d{3}$/;

/** "OMR 1,234.500" / "1,234.500 ر.ع." / "−12.000" → integer baisa. */
function baisa(text: string): number {
  const match = text.replace(/[‎‏⁦-⁩]/g, '').match(/([−-])?\s*([\d,]+)\.(\d{3})(?!\d)/);
  if (!match) throw new Error(`No amount with three decimals in "${text}"`);
  const value = Number(match[2]!.replace(/,/g, '')) * 1000 + Number(match[3]);
  return match[1] ? -value : value;
}
const amountOf = async (locator: Locator): Promise<number> => baisa(await locator.innerText());
/** "1,234.5" → 1234.5 */
const quantity = (text: string): number => Number(text.replace(/[^\d.]/g, ''));
const documentNumber = (text: string, prefix: string): string => {
  const match = text.match(new RegExp(`${prefix}-\\d{4}-[\\d-]+`));
  if (!match) throw new Error(`No ${prefix} number in "${text.slice(0, 200)}"`);
  return match[0];
};

async function signInAs(page: Page, account: Account, lang: 'ar' | 'en' = 'en'): Promise<void> {
  await setLang(page, lang);
  await signIn(page, 'construction', account.employeeId, account.password);
  await expect(heading(page)).toBeVisible();
}

/** Close whatever dialog or drawer is open, the way a user would: Escape until none is left. */
async function closeOverlays(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 5 && (await page.getByRole('dialog').count()) > 0; attempt += 1) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** The number of the document a detail page shows, once that page (not the one before it) is on screen. */
async function headingNumber(page: Page, prefix: string): Promise<string> {
  await expect(heading(page)).toContainText(new RegExp(`${prefix}-\\d{4}-`));
  return documentNumber(await heading(page).innerText(), prefix);
}

/** Hand the window to another member of the department (same device, same data). */
async function switchTo(page: Page, account: Account): Promise<void> {
  await closeOverlays(page);
  await signOut(page);
  await signIn(page, 'construction', account.employeeId, account.password);
  await expect(heading(page)).toBeVisible();
}

/** Open a page of the workspace and wait for its header. */
async function open(page: Page, relative: string): Promise<void> {
  await page.goto(`/construction/${relative}`);
  await expect(heading(page)).toBeVisible();
}

/** Choose in a kit combobox: type, then take the first option containing `text`. */
async function choose(page: Page, box: Locator, text: string): Promise<void> {
  await box.click();
  await box.fill(text);
  const option = page.locator('[role="listbox"] [role="option"]').filter({ hasText: text }).first();
  await expect(option).toBeVisible();
  await option.click();
}

/** Type into a number / money field and leave it, so the kit re-formats what was typed. */
async function type(field: Locator, value: string): Promise<void> {
  await field.fill(value);
  await field.press('Tab');
}

/** Stock on hand of a SKU, in its base unit, as its SKU file shows it. */
async function stockOf(page: Page, code: string): Promise<number> {
  await open(page, `catalog/${code}`);
  return quantity(await page.getByTestId('stock-on-hand').innerText());
}

/** Moving-average cost per base unit, as the SKU file shows it (for the roles that see costs). */
async function averageCostOf(page: Page, code: string): Promise<number> {
  await open(page, `catalog/${code}`);
  const card = page.getByTestId('stock-card');
  return amountOf(card.locator('div').filter({ has: page.locator('dt', { hasText: /^Average cost/ }) }).last().locator('dd'));
}

/** The cell of a register row under the column with this header. */
async function cell(table: Locator, rowText: string | RegExp, header: string | RegExp): Promise<Locator> {
  const headers = await table.locator('thead th').allInnerTexts();
  const index = headers.findIndex((text) => (typeof header === 'string' ? text.trim().startsWith(header) : header.test(text)));
  if (index < 0) throw new Error(`No column "${String(header)}" in [${headers.join(' | ')}]`);
  return table.locator('tbody tr').filter({ hasText: rowText }).first().locator('td').nth(index);
}

/** Total of the job-cost ledger of a project, for the rows a search leaves. */
async function jobCostTotal(page: Page, projectCode: string, search = ''): Promise<number> {
  await open(page, `projects/${projectCode}?tab=costs`);
  const box = main(page).getByPlaceholder(/Search by description or reference/);
  await box.fill(search);
  await page.waitForTimeout(250);
  const table = main(page).locator('table').last();
  if ((await table.locator('tfoot').count()) === 0) return 0;
  return amountOf(table.locator('tfoot td').last());
}

test.describe.configure({ mode: 'parallel' });

/* ------------------------------ roles & access ----------------------------- */

const HOMES: { account: Account; home: string; menu: string[] }[] = [
  {
    account: MANAGER,
    home: 'dashboard',
    menu: ['dashboard', 'counter', 'sales', 'customers', 'receivables', 'catalog', 'purchase-orders', 'grn', 'suppliers', 'price-comparison', 'payables', 'projects', 'requisitions', 'site-logs', 'equipment', 'subcontracts', 'ipcs', 'variations', 'retention'],
  },
  { account: SALES, home: 'sales', menu: ['dashboard', 'counter', 'sales', 'customers', 'receivables', 'catalog'] },
  { account: PROCUREMENT, home: 'purchase-orders', menu: ['dashboard', 'catalog', 'purchase-orders', 'grn', 'suppliers', 'price-comparison', 'payables'] },
  { account: STORE, home: 'catalog', menu: ['dashboard', 'sales', 'catalog', 'purchase-orders', 'grn', 'requisitions'] },
  { account: SITE, home: 'requisitions', menu: ['dashboard', 'catalog', 'projects', 'requisitions', 'site-logs', 'equipment', 'subcontracts'] },
  { account: QS, home: 'projects', menu: ['dashboard', 'catalog', 'projects', 'requisitions', 'site-logs', 'equipment', 'subcontracts', 'ipcs', 'variations', 'retention'] },
];
const ALL_MENU = HOMES[0]!.menu;

test.describe('roles and navigation', () => {
  for (const { account, home, menu } of HOMES) {
    test(`${account.employeeId} lands on ${home} and sees only the pages of the role`, async ({ page }) => {
      await signInAs(page, account);
      await expect(page).toHaveURL(new RegExp(`/construction/${home}$`));
      for (const path of ALL_MENU) {
        if (menu.includes(path)) await expect(navLink(page, path), path).toBeVisible();
        else await expect(navLink(page, path), path).toHaveCount(0);
      }
      // A page outside the role is refused, not hidden behind a blank screen.
      const outside = ALL_MENU.find((path) => !menu.includes(path));
      if (outside) {
        await page.goto(`/construction/${outside}`);
        await expect(main(page).getByText(DENIED)).toBeVisible();
      }
    });
  }

  test('the group owner opens every page of the department', async ({ page }) => {
    await signInAs(page, OWNER);
    await expect(page).toHaveURL(/\/construction\/dashboard$/);
    for (const path of ['ipcs', 'payables', 'counter', 'site-logs']) {
      await open(page, path);
      await expect(main(page).getByText(DENIED)).toHaveCount(0);
    }
  });

  test('the storekeeper cannot raise invoices, the salesperson cannot approve purchase orders, the site engineer cannot approve requisitions', async ({ page }) => {
    // Storekeeper: delivery challans yes, tax invoices no.
    await signInAs(page, STORE);
    await open(page, 'sales?tab=challans');
    const challanLink = main(page).locator('a[href*="/sales/challans/"]').first();
    await challanLink.click();
    await expect(heading(page)).toContainText(/Delivery challan DC-/);
    await expect(page.getByTestId('create-invoice')).toHaveCount(0);
    await page.goto('/construction/sales/invoices/any');
    await expect(main(page).getByText(DENIED)).toBeVisible();

    // Salesperson: purchase orders are not theirs at all.
    await switchTo(page, SALES);
    await page.goto('/construction/purchase-orders');
    await expect(main(page).getByText(DENIED)).toBeVisible();
    await expect(navLink(page, 'purchase-orders')).toHaveCount(0);

    // Site engineer: raises requisitions, but no Review / Approve anywhere.
    await switchTo(page, SITE);
    await open(page, 'requisitions?tab=all');
    await expect(main(page).getByRole('button', { name: 'New requisition' })).toBeVisible();
    await expect(main(page).getByRole('button', { name: 'Review' })).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: 'Approve' })).toHaveCount(0);
  });

  test('the language toggle turns the dashboard to Arabic, right to left', async ({ page }) => {
    await signInAs(page, MANAGER);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(heading(page)).toHaveText('Division dashboard');
    await page.getByRole('button', { name: 'العربية' }).first().click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(heading(page)).toHaveText('لوحة متابعة القطاع');
    await expect(navLink(page, 'catalog')).toContainText('الأصناف والمخزون');
  });
});

/* ----------------------------- 1. quotation to cash ----------------------------- */

test('quotation to cash: mixed units, LPO, delivery takes stock, VAT invoice, payment moves the customer balance', async ({ page }) => {
  test.setTimeout(150_000);
  await signInAs(page, SALES);
  const cement = await stockOf(page, 'CEM-OPC-50');
  const rebar = await stockOf(page, 'STL-RB-12');
  const sand = await stockOf(page, 'AGG-SND-W');

  // The credit customer's outstanding balance before.
  await open(page, 'customers');
  await main(page).getByPlaceholder(/Search by name/).fill('Bilad Sur');
  const customers = main(page).locator('table').first();
  const outstandingBefore = (await (await cell(customers, 'Bilad Sur', 'Outstanding')).innerText()).includes('.')
    ? await amountOf(await cell(customers, 'Bilad Sur', 'Outstanding'))
    : 0;

  // Quotation: 10 bags of cement, 1 ton of 12 mm rebar, 2 m³ of washed sand.
  await open(page, 'sales/quotations/new');
  await choose(page, page.getByRole('combobox', { name: /Customer/ }), 'Bilad Sur');
  await choose(page, page.getByRole('combobox', { name: 'Item 1' }), 'CEM-OPC-50');
  await type(page.getByLabel('Quantity 1', { exact: true }), '10');
  await page.getByTestId('add-line').click();
  await choose(page, page.getByRole('combobox', { name: 'Item 2' }), 'STL-RB-12');
  await page.getByLabel('Unit 2', { exact: true }).selectOption('ton');
  await type(page.getByLabel('Quantity 2', { exact: true }), '1');
  await page.getByTestId('add-line').click();
  await choose(page, page.getByRole('combobox', { name: 'Item 3' }), 'AGG-SND-W');
  await type(page.getByLabel('Quantity 3', { exact: true }), '2');
  await page.getByTestId('quotation-save-send').click();
  await expect(page).toHaveURL(/\/sales\/quotations\/qt_/);
  const quotationNo = await headingNumber(page, 'QT');

  // Accept with the customer's LPO → sales order.
  await page.getByTestId('accept-quotation').click();
  await dialog(page).locator('input[name="lpoNumber"]').fill('BSB-LPO-7781');
  await page.getByTestId('accept-submit').click();
  await expect(page).toHaveURL(/\/sales\/orders\/so_/);
  await expect(main(page)).toContainText('BSB-LPO-7781');
  await expect(main(page)).toContainText(quotationNo);
  const orderUrl = page.url();

  // Delivery challan for everything ordered.
  await page.getByTestId('create-challan').click();
  const challan = dialog(page);
  await challan.locator('input[name="vehiclePlate"]').fill('7214 AS');
  await challan.locator('input[name="driverName"]').fill('Abdullah Al Araimi');
  await challan.locator('input[name="receiverName"]').fill('Site storekeeper');
  await page.getByTestId('challan-submit').click();
  await expect(page).toHaveURL(/\/sales\/challans\/dc_/);
  await expect(main(page)).toContainText('7214 AS');

  // Stock drops by exactly what left: 10 bags, 1 ton = 93.75 bars, 2 m³.
  const challanUrl = page.url();
  expect(await stockOf(page, 'CEM-OPC-50')).toBeCloseTo(cement - 10, 4);
  expect(await stockOf(page, 'STL-RB-12')).toBeCloseTo(rebar - 93.75, 4);
  expect(await stockOf(page, 'AGG-SND-W')).toBeCloseTo(sand - 2, 4);

  // VAT tax invoice on credit.
  await page.goto(challanUrl);
  await page.getByTestId('create-invoice').click();
  await page.getByTestId('invoice-submit').click();
  await expect(page).toHaveURL(/\/sales\/invoices\/inv_/);
  const invoiceUrl = page.url();
  const invoiceNo = await headingNumber(page, 'SINV');
  const totals = main(page).locator('dl').filter({ hasText: 'Total incl. VAT' }).first();
  const subtotal = await amountOf(totals.locator('div').filter({ hasText: /^Subtotal/ }).locator('dd'));
  const vat = await amountOf(totals.locator('div').filter({ hasText: /^VAT 5%/ }).locator('dd'));
  const total = await amountOf(totals.locator('div').filter({ hasText: /^Total incl\. VAT/ }).locator('dd'));
  expect(vat).toBe(Math.round(subtotal * 0.05));
  expect(total).toBe(subtotal + vat);

  // Printed: bilingual tax invoice with the company's C.R. and TIN, every amount with three decimals.
  await page.getByTestId('print-invoice').click();
  const sheet = page.locator('.print-host');
  await expect(sheet).toContainText('Tax Invoice');
  await expect(sheet).toContainText('فاتورة ضريبية');
  await expect(sheet).toContainText('1248706');
  await expect(sheet).toContainText('1367238');
  await expect(sheet).toContainText(invoiceNo);
  // Quantities on this invoice are whole numbers, so every decimal figure on the paper is money: three decimals each.
  const figures = (await sheet.innerText()).match(/\d[\d,]*\.\d+/g) ?? [];
  expect(figures.length).toBeGreaterThan(5);
  for (const figure of figures) expect(figure, `printed figure ${figure}`).toMatch(MONEY);
  await expect(sheet).toContainText((total / 1000).toLocaleString('en-US', { minimumFractionDigits: 3 }));
  await sheet.getByRole('button', { name: 'Close' }).click();

  // The customer owes the invoice …
  await open(page, 'customers');
  await main(page).getByPlaceholder(/Search by name/).fill('Bilad Sur');
  expect(await amountOf(await cell(customers, 'Bilad Sur', 'Outstanding'))).toBe(outstandingBefore + total);

  // … and a payment brings the balance down.
  await page.goto(orderUrl);
  await expect(main(page).getByRole('link', { name: invoiceNo }).first()).toBeVisible();
  await page.goto(invoiceUrl);
  await page.getByTestId('record-payment').click();
  await type(dialog(page).locator('input[name="amount"]'), '100');
  await dialog(page).getByLabel('Reference').fill('TRF-778811');
  await page.getByTestId('payment-submit').click();
  await expect(main(page)).toContainText('TRF-778811');
  await open(page, 'customers');
  await main(page).getByPlaceholder(/Search by name/).fill('Bilad Sur');
  expect(await amountOf(await cell(customers, 'Bilad Sur', 'Outstanding'))).toBe(outstandingBefore + total - 100_000);
});

/* -------------------------------- 2. credit limit ------------------------------- */

async function acceptQalhatQuotation(page: Page): Promise<Locator> {
  await open(page, 'sales?tab=quotations');
  await main(page).getByPlaceholder(/Search by number or customer/).fill('Qalhat');
  const row = main(page).locator('tbody tr').filter({ hasText: 'Sent' }).first();
  await row.locator('a').first().click();
  await expect(heading(page)).toContainText('Quotation QT-');
  await page.getByTestId('accept-quotation').click();
  await dialog(page).locator('input[name="lpoNumber"]').fill('QCS-PO-0960');
  await page.getByTestId('accept-submit').click();
  const refusal = page.getByRole('dialog', { name: 'Credit limit exceeded' });
  await expect(refusal).toBeVisible();
  return refusal;
}

test('credit limit: refused for the salesperson, let through by the manager’s PIN, and the override shows on the order', async ({ page }) => {
  await signInAs(page, SALES);
  const refusal = await acceptQalhatQuotation(page);
  await expect(refusal).toContainText('20,000.000');
  await expect(refusal).toContainText('Ask the division manager');
  await expect(page.getByTestId('approve-over-limit')).toHaveCount(0);
  // A wrong PIN changes nothing; the manager's PIN creates the order.
  for (const digit of '1111') await refusal.getByTestId(`pin-key-${digit}`).click();
  await expect(refusal).toContainText('This PIN does not belong to a manager');
  await expect(page).toHaveURL(/\/sales\/quotations\//);
  for (const digit of '4263') await refusal.getByTestId(`pin-key-${digit}`).click();
  await expect(page).toHaveURL(/\/sales\/orders\/so_/);
  await expect(main(page)).toContainText('Approved over the credit limit');
  await expect(main(page)).toContainText('QCS-PO-0960');
});

test('credit limit: the manager signed in approves over the limit in one step', async ({ page }) => {
  await signInAs(page, MANAGER);
  await acceptQalhatQuotation(page);
  await page.getByTestId('approve-over-limit').click();
  await expect(page).toHaveURL(/\/sales\/orders\/so_/);
  await expect(main(page)).toContainText('Approved over the credit limit');
});

/* -------------------------------- 3. counter sale ------------------------------- */

test('counter sale: scan a code, take cash, stock drops and the paid tax invoice prints', async ({ page }) => {
  test.setTimeout(90_000);
  await signInAs(page, SALES);
  const before = await stockOf(page, 'CEM-WHT-25');
  await open(page, 'counter');
  const scan = page.getByTestId('counter-scan');
  await scan.fill('CEM-WHT-25');
  await scan.press('Enter');
  await scan.fill('CEM-WHT-25');
  await scan.press('Enter');
  await expect(page.getByTestId('cart-line-CEM-WHT-25')).toBeVisible();
  await expect(page.getByLabel(/^Quantity: White cement/)).toHaveValue('2');
  await type(page.locator('input[name="tendered"]'), '50');
  await expect(page.getByTestId('change-due')).toContainText(/\d+\.\d{3}/);
  await page.getByTestId('complete-sale').click();

  const sheet = page.locator('.print-host');
  await expect(sheet).toContainText('Tax Invoice');
  await expect(sheet).toContainText('1248706');
  await expect(sheet).toContainText('1367238');
  await expect(sheet).toContainText('PAID');
  const invoiceNo = documentNumber(await sheet.innerText(), 'SINV');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(main(page)).toContainText(invoiceNo);
  expect(await stockOf(page, 'CEM-WHT-25')).toBeCloseTo(before - 2, 4);
});

test('counter discount: beyond 5 % the salesperson needs the manager’s PIN; one print action switches A4 and 80 mm', async ({ page }) => {
  test.setTimeout(90_000);
  await signInAs(page, SALES);
  await open(page, 'counter');
  const scan = page.getByTestId('counter-scan');
  await scan.fill('ELC-DB-12');
  await scan.press('Enter');
  await expect(page.getByTestId('cart-line-ELC-DB-12')).toBeVisible();
  // 100 % off: the audit found this going through as a free tax invoice.
  await type(page.getByLabel(/^Discount %: /), '100');
  await expect(page.getByTestId('discount-needs-approval')).toBeVisible();
  await page.getByTestId('complete-sale').click();
  const pin = page.getByTestId('discount-approval');
  await expect(pin).toContainText('100%');
  await expect(pin).toContainText('free of charge');
  for (const digit of '1111') await page.getByRole('dialog').last().getByTestId(`pin-key-${digit}`).click();
  await expect(page.getByRole('dialog').last()).toContainText('This PIN does not belong to a manager');
  await expect(page.locator('.print-host')).toHaveCount(0);
  for (const digit of '4263') await page.getByRole('dialog').last().getByTestId(`pin-key-${digit}`).click();

  // Approved: the invoice prints; the preview's toolbar switches to the 80 mm receipt, cashier in both languages.
  const sheet = page.locator('.print-host');
  await expect(sheet).toContainText('Tax Invoice');
  await page.getByTestId('paper-80').click();
  await expect(sheet).toContainText('الكاشير');
  await expect(sheet).toContainText('يوسف بن خميس البلوشي');
  const invoiceNo = documentNumber(await sheet.innerText(), 'SINV');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await open(page, 'sales?tab=invoices');
  await main(page).getByRole('link', { name: invoiceNo }).click();
  await expect(heading(page)).toContainText(invoiceNo);
  // One print button on the invoice too (no separate receipt button).
  await expect(page.getByTestId('print-receipt')).toHaveCount(0);

  // The manager signed in is the approver: no PIN asked.
  await switchTo(page, MANAGER);
  await open(page, 'counter');
  await page.getByTestId('counter-scan').fill('ELC-DB-12');
  await page.getByTestId('counter-scan').press('Enter');
  await type(page.getByLabel(/^Discount %: /), '20');
  await page.getByTestId('complete-sale').click();
  await expect(page.locator('.print-host')).toContainText('Tax Invoice');
  await expect(page.getByTestId('discount-approval')).toHaveCount(0);
});

test('first launch: today’s voided counter sale is an original-plus-reversal pair, the month’s margin is an ordinary one, the reason reads in Arabic', async ({ page }) => {
  await signInAs(page, MANAGER, 'ar');
  const ledger = await page.evaluate(async () => {
    const dev = window.__darwasDeviceStore!;
    await dev.flush();
    const state = JSON.parse(dev.get('ledger')!).state as { entries: { id: string; sector: string; date: string; kind: string; amount: number; ref?: string; reversalOf?: string; postedBy?: string }[] };
    const today = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
    const mine = state.entries.filter((e) => e.sector === 'construction');
    const month = mine.filter((e) => e.date >= `${today.slice(0, 8)}01`);
    const revenue = month.filter((e) => e.kind === 'revenue').reduce((sum, e) => sum + e.amount, 0);
    const costs = month.filter((e) => e.kind !== 'revenue').reduce((sum, e) => sum + e.amount, 0);
    const reversals = mine.filter((e) => e.reversalOf);
    return {
      day: Number(today.slice(8, 10)),
      margin: revenue > 0 ? ((revenue - costs) * 100) / revenue : 0,
      pairs: reversals.map((r) => ({ ref: r.ref, by: r.postedBy, date: r.date, today, original: mine.find((e) => e.id === r.reversalOf)?.amount, amount: r.amount })),
      construction: JSON.parse(dev.get('construction')!).state as { invoices: { id: string; number: string }[] },
    };
  });
  expect(ledger.pairs.length).toBeGreaterThanOrEqual(2);
  for (const pair of ledger.pairs) expect(pair).toMatchObject({ by: 'CN-2001', date: pair.today, original: -pair.amount });
  // The certified work of the month carries its site cost: no 64 % spike (8–20 % mid-month, as the baseline months).
  expect(ledger.margin).toBeLessThan(30);
  if (ledger.day >= 11 && ledger.day <= 14) expect(ledger.margin).toBeGreaterThanOrEqual(8);

  // The voided invoice states its reason in the reader's language.
  const voided = ledger.construction.invoices.find((invoice) => invoice.number === ledger.pairs[0]!.ref)!;
  await open(page, `sales/invoices/${voided.id}`);
  await expect(main(page)).toContainText('بيع مقاس أنابيب خاطئ');
  await expect(main(page)).not.toContainText('Wrong pipe size');
});

test('seeded rejection reasons read in the reader’s language on the requisition and the variation order', async ({ page }) => {
  await signInAs(page, MANAGER, 'en');
  const seeded = await page.evaluate(async () => {
    const dev = window.__darwasDeviceStore!;
    await dev.flush();
    type Rejected = { id: string; number: string; rejectionReason_ar?: string; rejectionReason_en?: string };
    const state = JSON.parse(dev.get('construction')!).state as { requisitions: Rejected[]; variations: Rejected[] };
    return {
      mr: state.requisitions.find((r) => r.rejectionReason_en && r.rejectionReason_ar)!,
      vo: state.variations.find((v) => v.rejectionReason_en && v.rejectionReason_ar)!,
    };
  });
  for (const [path, record] of [[`requisitions?mr=${seeded.mr.id}`, seeded.mr], [`variations?vo=${seeded.vo.id}`, seeded.vo]] as const) {
    await open(page, path);
    await expect(dialog(page)).toContainText(record.rejectionReason_en!);
    await expect(dialog(page)).not.toContainText(record.rejectionReason_ar!);
  }
  // And in Arabic, the Arabic text only.
  await setLang(page, 'ar');
  for (const [path, record] of [[`requisitions?mr=${seeded.mr.id}`, seeded.mr], [`variations?vo=${seeded.vo.id}`, seeded.vo]] as const) {
    await open(page, path);
    await expect(dialog(page)).toContainText(record.rejectionReason_ar!);
    await expect(dialog(page)).not.toContainText(record.rejectionReason_en!);
  }
});

test('the requisition print puts each language’s reason in its own column; contacts and notes read in the reader’s language', async ({ page }) => {
  await signInAs(page, MANAGER, 'en');
  const seeded = await page.evaluate(async () => {
    const dev = window.__darwasDeviceStore!;
    await dev.flush();
    type Twin = { id: string; rejectionReason_ar?: string; rejectionReason_en?: string; note_ar?: string; note_en?: string };
    type Party = { id: string; clientContact_ar?: string; clientContact_en?: string; contactName_ar?: string; contactName_en?: string };
    const state = JSON.parse(dev.get('construction')!).state as {
      requisitions: Twin[];
      equipmentAllocations: (Twin & { status: string })[];
      projects: Party[];
      customers: Party[];
    };
    return {
      mr: state.requisitions.find((r) => r.rejectionReason_en && r.rejectionReason_ar)!,
      allocation: state.equipmentAllocations.find((a) => a.status === 'requested' && a.note_en)!,
      project: state.projects.find((p) => p.clientContact_en && p.clientContact_ar)!,
      customer: state.customers.find((c) => c.contactName_en && c.contactName_ar)!,
    };
  });

  // Requisition print: English reason in the English column, Arabic in the Arabic one.
  await open(page, `requisitions?mr=${seeded.mr.id}`);
  await dialog(page).getByRole('button', { name: 'Print requisition' }).click();
  const sheet = page.locator('.print-host');
  await expect(sheet.locator('.doc-notes p[lang="en"]')).toContainText(seeded.mr.rejectionReason_en!);
  await expect(sheet.locator('.doc-notes p[lang="en"]')).not.toContainText(seeded.mr.rejectionReason_ar!);
  await expect(sheet.locator('.doc-notes p[lang="ar"]')).toContainText(seeded.mr.rejectionReason_ar!);
  await closeOverlays(page);

  // Project overview, customer card and equipment board: the English text on English screens.
  await open(page, `projects/${seeded.project.id}`);
  await expect(main(page)).toContainText(seeded.project.clientContact_en!);
  await expect(main(page)).not.toContainText(seeded.project.clientContact_ar!);
  await open(page, `customers?customer=${seeded.customer.id}`);
  await expect(main(page).or(dialog(page)).first()).toContainText(seeded.customer.contactName_en!);
  await open(page, 'equipment');
  await expect(main(page)).toContainText(seeded.allocation.note_en!);
  await expect(main(page)).not.toContainText(seeded.allocation.note_ar!);

  // And the Arabic text on Arabic screens.
  await setLang(page, 'ar');
  await open(page, `projects/${seeded.project.id}`);
  await expect(main(page)).toContainText(seeded.project.clientContact_ar!);
  await expect(main(page)).not.toContainText(seeded.project.clientContact_en!);
  await open(page, 'equipment');
  await expect(main(page)).toContainText(seeded.allocation.note_ar!);
});

test('job-cost tab headings step down from the page title; requisition quantities carry a real space before the unit', async ({ page }) => {
  await signInAs(page, MANAGER, 'en');
  const projectId = await page.evaluate(async () => {
    const dev = window.__darwasDeviceStore!;
    await dev.flush();
    return (JSON.parse(dev.get('construction')!).state as { projects: { id: string; status: string }[] }).projects.find((p) => p.status === 'active')!.id;
  });
  await open(page, `projects/${projectId}?tab=costs`);
  await expect(page.getByRole('tab', { name: 'Job cost ledger' })).toHaveAttribute('aria-selected', 'true');
  await expect(main(page).getByRole('heading', { level: 2 }).first()).toBeAttached();
  const levels = await main(page)
    .locator('h1, h2, h3, h4')
    .evaluateAll((nodes) => nodes.map((node) => Number(node.tagName.slice(1))));
  for (let index = 1; index < levels.length; index += 1) expect(levels[index]! - levels[index - 1]!, `heading levels ${levels.join(',')}`).toBeLessThanOrEqual(1);

  await open(page, 'requisitions');
  await main(page).getByRole('row').nth(1).click();
  const text = await dialog(page).innerText();
  expect(text, 'quantity and unit').not.toMatch(/\d(bag|ton|bar|m³|pcs|length|bundle|tin|roll|sheet)\b/);
  expect(text).toMatch(/\d (bag|ton|bar|m³|pcs|length|bundle|tin|roll|sheet|pallet|box|piece|drum)/);
});

test('a retention release is labelled as one and prints as a release voucher, not a certificate of 0.000 work', async ({ page }) => {
  await signInAs(page, QS, 'en');
  const release = await page.evaluate(async () => {
    const dev = window.__darwasDeviceStore!;
    await dev.flush();
    type Spc = { id: string; number: string; orderId: string; kind?: string };
    const state = JSON.parse(dev.get('construction')!).state as { subcontractPayments: Spc[] };
    return state.subcontractPayments.find((p) => p.kind === 'retention_release')!;
  });
  await open(page, `subcontracts?order=${release.orderId}`);
  // The certificates table (the payments table lists the same number again, below it).
  const row = dialog(page).getByRole('row').filter({ hasText: release.number }).first();
  await expect(row).toContainText('Retention release');
  await row.getByRole('button', { name: `Print certificate ${release.number}` }).click();
  const sheet = page.locator('.print-host');
  await expect(sheet).toContainText('Retention Release Voucher');
  await expect(sheet).toContainText('سند الإفراج عن المحتجز');
  await expect(sheet).toContainText('Retention released by this voucher');
  await expect(sheet).not.toContainText('Work certified by this certificate');
  await expect(sheet).not.toContainText('Subcontract Payment Certificate');
});

/* -------------------------------- 4. procure to pay ------------------------------ */

test('procure to pay: compare prices, order, approve, receive in two parts, pay part of the bill', async ({ page }) => {
  test.setTimeout(180_000);
  await signInAs(page, PROCUREMENT);
  const stockBefore = await stockOf(page, 'TMB-WW-2X4');
  const averageBefore = await averageCostOf(page, 'TMB-WW-2X4');

  // Supplier price comparison for a low-stock SKU, then an order to the best offer.
  await open(page, 'price-comparison');
  await page.getByTestId('low-stock-TMB-WW-2X4').click();
  await expect(main(page).getByRole('heading', { name: 'Supplier offers' })).toBeVisible();
  await main(page).getByRole('link', { name: /Create a purchase order with/ }).first().click();
  await expect(page.getByTestId('po-save-submit')).toBeEnabled();
  await type(page.getByLabel('Quantity 1'), '100');
  const unitCost = baisa(await page.getByLabel('Unit cost 1').inputValue());
  await page.getByTestId('po-save-submit').click();
  await expect(page).toHaveURL(/\/purchase-orders\/po_/);
  const poNo = await headingNumber(page, 'PO');
  const poUrl = page.url();
  await expect(page.getByTestId('po-approve')).toHaveCount(0);

  // The manager approves it.
  await switchTo(page, MANAGER);
  await open(page, 'purchase-orders?status=pending_approval');
  await expect(main(page).locator('tbody tr').filter({ hasText: poNo })).toHaveCount(1);
  await page.goto(poUrl);
  await page.getByTestId('po-approve').click();
  await dialog(page).getByRole('button', { name: 'Approve' }).click();
  await expect(main(page)).toContainText('Approved');

  // The storekeeper receives 40 now, the rest later.
  await switchTo(page, STORE);
  await page.goto(poUrl);
  await page.getByTestId('po-receive').click();
  await type(page.getByLabel(/Quantity received now/).first(), '40');
  await page.locator('input[name="supplierInvoiceNo"]').fill('RTH-5521/A');
  await page.getByTestId('grn-submit').click();
  await expect(page.getByTestId('grn-confirmation')).toBeVisible();
  await page.getByTestId('grn-done').click();
  expect(await stockOf(page, 'TMB-WW-2X4')).toBeCloseTo(stockBefore + 40, 4);
  // Moving average: (stock × old average + received × cost) ÷ new stock, to the baisa.
  expect(await averageCostOf(page, 'TMB-WW-2X4')).toBe(Math.round((stockBefore * averageBefore + 40 * unitCost) / (stockBefore + 40)));

  await page.goto(poUrl);
  await expect(main(page)).toContainText('Partially received');
  await page.getByTestId('po-receive').click();
  await page.locator('input[name="supplierInvoiceNo"]').fill('RTH-5522/A');
  await page.getByTestId('grn-submit').click();
  await expect(page.getByTestId('grn-confirmation')).toBeVisible();
  await page.getByTestId('grn-done').click();
  await expect(main(page)).toContainText('Received');
  expect(await stockOf(page, 'TMB-WW-2X4')).toBeCloseTo(stockBefore + 100, 4);

  // The supplier bills came with the receipts; procurement pays part of one and the payables move.
  await switchTo(page, PROCUREMENT);
  await open(page, 'payables');
  const payableTile = main(page).getByText('Total payable').locator('xpath=ancestor::*[contains(@class,"rounded-lg")][1]');
  const payableBefore = await amountOf(payableTile);
  await main(page).getByPlaceholder(/Search by bill/).fill(poNo);
  await expect(main(page).locator('tbody tr')).toHaveCount(2);
  await main(page).locator('tbody tr').first().click();
  await page.getByTestId('bill-pay').click();
  await type(dialog(page).locator('input[name="amount"]'), '50');
  await dialog(page).locator('input[name="reference"]').fill('CHQ-004480');
  await page.getByTestId('payment-submit').click();
  await expect(toasts(page).first()).toBeVisible();
  await closeOverlays(page);
  await open(page, 'payables');
  expect(await amountOf(main(page).getByText('Total payable').locator('xpath=ancestor::*[contains(@class,"rounded-lg")][1]'))).toBe(payableBefore - 50_000);
});

/* ------------------------------ 5. site requisition ------------------------------ */

test('site requisition: engineer requests, manager approves, store issues; stock drops and the project cost rises; more than stock is refused', async ({ page }) => {
  test.setTimeout(180_000);
  await signInAs(page, SITE);
  const cement = await stockOf(page, 'CEM-OPC-50');
  const boardStock = await stockOf(page, 'ELC-DB-12');

  await open(page, 'requisitions');
  await main(page).getByRole('button', { name: 'New requisition' }).click();
  const form = dialog(page);
  await form.getByLabel('Project').selectOption({ label: 'PRJ-2026-004 Residential villa (G+1), Sukaikrah' });
  await choose(page, form.getByLabel('For bill of quantities item'), 'C.1');
  await choose(page, form.getByLabel('Material 1'), 'CEM-OPC-50');
  await form.getByLabel('Quantity of line 1').fill('20');
  await form.getByRole('button', { name: 'Add material' }).click();
  await choose(page, form.getByLabel('Material 2'), 'ELC-DB-12');
  await form.getByLabel('Quantity of line 2').fill(String(boardStock + 9));
  await form.getByRole('button', { name: 'Submit requisition' }).click();
  const mrNo = documentNumber(await toasts(page).first().innerText(), 'MR');
  // The engineer cannot approve their own request.
  await expect(dialog(page).getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await closeOverlays(page);

  // Manager approves.
  await switchTo(page, MANAGER);
  const costBefore = await jobCostTotal(page, 'PRJ-2026-004');
  await open(page, 'requisitions');
  await main(page).getByRole('row', { name: new RegExp(mrNo) }).getByRole('button', { name: 'Review' }).click();
  await dialog(page).getByRole('button', { name: 'Approve' }).click();
  await dialog(page).getByRole('button', { name: 'Approve' }).click();
  await expect(toasts(page).filter({ hasText: mrNo }).first()).toBeVisible();

  // Store issues: the board line beyond stock is refused, the cement goes.
  await switchTo(page, STORE);
  await open(page, 'requisitions');
  await main(page).getByRole('row', { name: new RegExp(mrNo) }).getByRole('button', { name: 'Issue', exact: true }).click();
  const issue = dialog(page);
  const confirm = issue.getByRole('button', { name: 'Issue materials' });
  await type(issue.getByLabel('Quantity of ELC-DB-12 to issue now'), String(boardStock + 9));
  await expect(issue).toContainText(new RegExp(`Only\\W*${boardStock}\\W*on hand`));
  await expect(confirm).toBeDisabled();
  await issue.getByRole('button', { name: 'Clear quantities' }).click();
  await type(issue.getByLabel('Quantity of CEM-OPC-50 to issue now'), '20');
  await expect(confirm).toBeEnabled();
  await confirm.click();
  const issued = await toasts(page).filter({ hasText: mrNo }).first().innerText();
  const issuedCost = baisa(issued);
  expect(await stockOf(page, 'CEM-OPC-50')).toBeCloseTo(cement - 20, 4);

  // The project's actual material cost rises by the cost of the issue.
  await switchTo(page, MANAGER);
  expect(await jobCostTotal(page, 'PRJ-2026-004')).toBe(costBefore + issuedCost);
  expect(await jobCostTotal(page, 'PRJ-2026-004', mrNo)).toBe(issuedCost);
});

/* ------------------------------- 6. site operations ------------------------------ */

test('site operations: daily log with manpower, equipment to site, subcontract certificate with retention; the project cost moves', async ({ page }) => {
  test.setTimeout(180_000);
  await signInAs(page, SITE);

  // Daily progress and manpower log (one per project and day).
  let project = 'PRJ-2026-004';
  await open(page, `site-logs?project=${project}&new=1`);
  if (await dialog(page).getByText(/already covers this day/).count()) {
    await closeOverlays(page);
    project = 'PRJ-2026-005';
    await open(page, `site-logs?project=${project}&new=1`);
  }
  const log = dialog(page);
  await log.getByLabel('Work carried out (English)').fill('Block work to the boundary wall, bays 4 to 7.');
  await log.getByLabel('Work carried out (Arabic)').fill('بناء طابوق السور الخارجي للبواكي من 4 إلى 7.');
  await log.getByRole('button', { name: /Copy the crew of/ }).click();
  await expect(log.locator('select[aria-label^="Trade, row"]').first()).toBeVisible();
  await page.getByTestId('site-log-submit').click();
  const dsr = documentNumber(await toasts(page).first().innerText(), 'DSR');
  await closeOverlays(page);

  // A machine for the site: the engineer requests, the manager approves.
  await open(page, 'equipment');
  const yardRow = main(page).locator('tr', { hasText: 'EQ-06' }).filter({ has: page.getByRole('button', { name: 'Request' }) });
  await yardRow.getByRole('button', { name: 'Request' }).click();
  await dialog(page).locator('select[name=project]').selectOption({ label: 'PRJ-2026-004 Residential villa (G+1), Sukaikrah' });
  await page.getByTestId('allocation-submit').click();
  await expect(toasts(page).first()).toBeVisible();

  await switchTo(page, MANAGER);
  const costBefore = await jobCostTotal(page, 'PRJ-2026-004');
  expect(await jobCostTotal(page, project, dsr)).toBeGreaterThan(0);
  await open(page, 'equipment');
  await main(page).locator('tr', { hasText: 'EQ-06' }).getByRole('button', { name: 'Approve' }).click();
  await dialog(page).getByRole('button', { name: /Approve/ }).last().click();
  await expect(main(page).locator('section, div').filter({ hasText: 'PRJ-2026-004' }).locator('tr', { hasText: 'EQ-06' }).first()).toBeVisible();

  // Subcontract work order, certified with retention, then paid.
  await open(page, 'subcontracts?project=PRJ-2026-004');
  await page.getByTestId('new-work-order').click();
  const order = dialog(page);
  await choose(page, order.getByRole('combobox').first(), 'Al Ibdaa');
  await order.locator('select[name=project]').selectOption({ label: 'PRJ-2026-004 Residential villa (G+1), Sukaikrah' });
  await order.getByLabel('Scope of work (English)').fill('Decorative gypsum cornices to the majlis');
  await order.getByLabel('Scope of work (Arabic)').fill('كرانيش جبسية زخرفية للمجلس');
  await type(order.locator('input[name=value]'), '2000');
  await page.getByTestId('work-order-submit').click();
  const swo = documentNumber(await toasts(page).first().innerText(), 'SWO');
  await page.getByTestId('open-certify').click();
  const cert = dialog(page);
  await type(cert.locator('input[name=gross]'), '800');
  await cert.locator('input[name=reference]').fill('AIG/INV/0412');
  // Retention at the order's rate (10% by default) comes off the gross.
  await expect(cert).toContainText(/Less retention/);
  await expect(cert).toContainText('80.000');
  await expect(cert).toContainText('720.000');
  await page.getByTestId('certify-submit').click();
  await expect(toasts(page).first()).toContainText(/SPC-/);
  const drawer = page.getByRole('dialog').first();
  await expect(drawer).toContainText(swo);
  await drawer.getByRole('button', { name: 'Pay', exact: true }).first().click();
  await dialog(page).locator('input[name=reference]').fill('TRF-778120');
  await page.getByTestId('sub-payment-submit').click();
  await expect(drawer).toContainText('Paid');
  await closeOverlays(page);

  // The villa's job cost grew by the certified gross (800.000) at least.
  expect(await jobCostTotal(page, 'PRJ-2026-004')).toBeGreaterThanOrEqual(costBefore + 800_000);
  expect(await jobCostTotal(page, 'PRJ-2026-004', 'Decorative gypsum')).toBe(800_000);
});

/* ------------------------------- 7. progress billing ----------------------------- */

test('progress billing: BOQ progress feeds an interim payment certificate that adds up, is certified, held in the retention ledger and prints', async ({ page }) => {
  test.setTimeout(150_000);
  await signInAs(page, QS);

  // The quantity surveyor moves a BOQ item forward.
  await open(page, 'projects/PRJ-2026-005?tab=boq');
  await main(page).getByRole('button', { name: 'Update progress', exact: true }).click();
  const editor = dialog(page);
  const inputs = editor.locator('input[aria-label^="New progress of"]');
  const count = await inputs.count();
  let moved = false;
  for (let index = 0; index < count && !moved; index += 1) {
    const value = Number(await inputs.nth(index).inputValue());
    if (value < 90) {
      await type(inputs.nth(index), String(value + 10));
      moved = true;
    }
  }
  expect(moved).toBe(true);
  await editor.getByRole('button', { name: 'Save progress' }).click();
  await expect(toasts(page).first()).toBeVisible();

  // New certificate for the commercial building: the computation adds up.
  await open(page, 'ipcs?project=PRJ-2026-005');
  await page.getByTestId('new-ipc').click();
  await page.getByTestId('ipc-create-draft').click();
  await expect(page).toHaveURL(/\/ipcs\//);
  const gross = await amountOf(page.getByTestId('ipc-this-gross'));
  const advance = Math.abs(await amountOf(page.getByTestId('ipc-advance-recovery')));
  const retention = Math.abs(await amountOf(page.getByTestId('ipc-retention')));
  const net = await amountOf(page.getByTestId('ipc-net-certified'));
  const vat = await amountOf(page.getByTestId('ipc-vat'));
  const receivable = await amountOf(page.getByTestId('ipc-total-receivable'));
  expect(gross).toBeGreaterThan(0);
  expect(advance).toBeGreaterThan(0);
  expect(retention).toBeGreaterThan(0);
  expect(net).toBe(gross - advance - retention);
  expect(vat).toBe(Math.round(gross * 0.05));
  expect(receivable).toBe(net + vat);
  await expect(page.getByTestId('ipc-computation')).toContainText('Approved variations');
  const ipcNo = await headingNumber(page, 'IPC');

  // Submit, then certify.
  await page.getByTestId('ipc-submit').click();
  await page.getByTestId('ipc-certify').click();
  await page.getByTestId('ipc-certify-confirm').click();
  await expect(main(page)).toContainText('Certified');

  // The retention ledger holds what this certificate withheld.
  await open(page, 'retention?project=PRJ-2026-005');
  const withheld = main(page).locator('tr', { hasText: ipcNo }).first();
  await expect(withheld).toBeVisible();
  await expect(withheld).toContainText((retention / 1000).toLocaleString('en-US', { minimumFractionDigits: 3 }));

  // The certificate prints, bilingual, with three decimals.
  await open(page, `ipcs/${ipcNo}`);
  await page.getByTestId('ipc-print').click();
  const sheet = page.locator('.print-host');
  await expect(sheet).toContainText('Interim Payment Certificate');
  await expect(sheet).toContainText('شهادة دفع مرحلية');
  await expect(sheet).toContainText((receivable / 1000).toLocaleString('en-US', { minimumFractionDigits: 3 }));
});

/* ---------------------------------- 8. dashboard --------------------------------- */

test('dashboard: projects, stock value, today’s sales, pending LPOs and budget alerts are filled in and link through', async ({ page }) => {
  await signInAs(page, MANAGER);
  const dashboard = page.getByTestId('division-dashboard');
  await expect(dashboard).toBeVisible();
  const kpis = page.getByTestId('kpi-row');
  await expect(kpis).toContainText('Active projects');
  await expect(kpis).toContainText('Warehouse stock value');
  await expect(kpis).toContainText('Today’s sales');
  await expect(kpis).toContainText(/LPO/);
  expect(await amountOf(kpis.locator('a, div').filter({ hasText: 'Warehouse stock value' }).first())).toBeGreaterThan(0);

  const strip = page.getByTestId('projects-strip');
  await expect(strip).toContainText('PRJ-2026-004');
  await expect(strip).toContainText(/\d+(\.\d)?%/);
  await expect(page.getByTestId('budget-alerts')).toContainText('Over budget');

  // Through to the screens behind them.
  await page.getByTestId('kpi-low-stock').click();
  await expect(page).toHaveURL(/\/catalog\?low=1/);
  await expect(main(page).locator('tbody tr')).toHaveCount(6);
  await page.goBack();
  await strip.getByRole('link', { name: /Open project file/ }).first().click();
  await expect(page).toHaveURL(/\/projects\/prj_/);
  await page.goBack();
  await page.getByTestId('budget-alert').first().getByRole('link').last().click();
  await expect(page).toHaveURL(/\/projects\/.+tab=budget/);
});
