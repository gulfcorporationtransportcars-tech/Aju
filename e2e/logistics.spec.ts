/**
 * Logistics Services (S13) — end to end.
 *
 * Run on a private server while others run theirs:
 *
 *   E2E_PORT=5309 npx playwright test e2e/logistics.spec.ts --trace off
 *
 * Every test starts from fresh demo data (a new browser context is a new
 * device). The suite never names a seeded record: a truck is "the first one
 * the pick-list offers", an expired Mulkiya is "the option tagged so", an
 * amount is checked against the figures it is made of. It therefore keeps
 * passing as the demo history grows. What it does rely on is the scenario
 * the demo is built to show: at least one free truck and driver, one truck
 * with an expired Mulkiya, one driver with an expired licence, delivered
 * waybills waiting for an invoice and a contract month ready to bill.
 *
 * The suite stays inside the logistics workspace, the gateway and the public
 * tracking page.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { OWNER, setLang, signIn, signOut, STAFF, type Account } from './helpers';

const [MANAGER, DISPATCHER, FLEET, ACCOUNTANT] = STAFF.logistics as [Account, Account, Account, Account];

/* --------------------------------- helpers -------------------------------- */

const main = (page: Page) => page.locator('#workspace-main');
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 });
const dialog = (page: Page) => page.getByRole('dialog');
/** Options of the open kit combobox (native `<option>`s of a select are not these). */
const options = (page: Page) => page.locator('[role="listbox"] [role="option"]');
const toasts = (page: Page) => page.locator('[role="region"] [role="status"], [role="region"] [role="alert"]');
const tableRows = (scope: Page | Locator) => scope.locator('table tbody tr');
const navLink = (page: Page, path: string) => page.locator(`nav a[href="/logistics/${path}"]`);

const DENIED = 'Your role does not have access to this page';
const WAYBILL = /WB-\d{4}-\d{5}/;
const INVOICE = /FINV-\d{4}-\d{5}/;
/** An amount as every screen and document prints it: thousands separators and exactly three decimals. */
const MONEY = /^-?\d{1,3}(,\d{3})*\.\d{3}$/;

/** "OMR 1,234.500" / "1,234.500 ر.ع." / "-12.000" → integer baisa. */
function baisa(text: string): number {
  const match = text.replace(/[‎‏⁦-⁩]/g, '').match(/([−-])?\s*([\d,]+)\.(\d{3})(?!\d)/);
  if (!match) throw new Error(`No amount with three decimals in "${text}"`);
  const value = Number(match[2]!.replace(/,/g, '')) * 1000 + Number(match[3]);
  return match[1] ? -value : value;
}
const amountOf = async (locator: Locator): Promise<number> => baisa(await locator.innerText());
/** The first whole number in a text ("Compliance alerts 9" → 9). */
const numberIn = (text: string): number => Number((text.replace(/,/g, '').match(/\d+/) ?? ['NaN'])[0]);

async function signInAs(page: Page, account: Account, lang: 'ar' | 'en' = 'en'): Promise<void> {
  await setLang(page, lang);
  await signIn(page, 'logistics', account.employeeId, account.password);
  await expect(heading(page)).toBeVisible();
}

/** Open a page of the workspace and wait for its header. */
async function open(page: Page, relative: string): Promise<void> {
  await page.goto(`/logistics/${relative}`);
  await expect(heading(page)).toBeVisible();
}

/** Choose in a kit combobox: the option containing `text`, or the first one offered. Returns the option's text. */
async function choose(page: Page, box: Locator, text?: string | RegExp): Promise<string> {
  await box.click();
  if (typeof text === 'string') await box.fill(text);
  const option = text === undefined ? options(page).first() : options(page).filter({ hasText: text }).first();
  await expect(option).toBeVisible();
  const label = (await option.innerText()).replace(/\s+/g, ' ').trim();
  await option.click();
  return label;
}

/** A summary tile, found by its label. */
const tile = (page: Page, label: string | RegExp) =>
  main(page)
    .locator('div.rounded-lg.border')
    .filter({ has: page.getByText(label, { exact: true }) })
    .last();
const tileValue = (page: Page, label: string | RegExp) => tile(page, label).locator('p.font-semibold').first();

/** The amount beside a label in a totals block (`<dt>` label, `<dd>` amount). */
const amountRow = (scope: Locator, label: string | RegExp) => scope.locator('dl > div').filter({ has: scope.page().locator('dt', { hasText: label }) }).first().locator('dd');

/**
 * A document number as a plain-text message (a toast) carries it: kept whole with word joiners after its
 * hyphens and isolated left to right, so the pattern allows those invisible marks.
 */
const codeIn = (code: string): RegExp => new RegExp(code.split('-').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('-[\u2060]?'));

/** The day after an ISO date. */
/** The day after a date as the date field shows it (13/12/2026), written back day/month/year. */
function nextDay(shown: string): string {
  const [day, month, year] = shown.split('/');
  const next = new Date(`${year}-${month}-${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const iso = next.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

interface ShipmentOptions {
  origin: string;
  destination: string;
  weightTons: string;
  freight?: string;
  consignee?: { en: string; ar?: string };
  cargo?: { en: string; ar?: string };
}

/** Fill the new-shipment form up to (not including) the optional assignment. Leaves the form open. */
async function fillShipment(page: Page, shipment: ShipmentOptions): Promise<void> {
  await open(page, 'trips/new');
  await choose(page, page.getByRole('combobox', { name: /^Client/ }));
  await page.getByTestId('shipper-use-client').click();
  await expect(page.getByLabel('Shipper name (English)')).not.toHaveValue('');
  await page.getByLabel('Consignee name (English)').fill(shipment.consignee?.en ?? 'Al Wafa Trading LLC');
  if (shipment.consignee?.ar) await page.getByLabel('Consignee name (Arabic)').fill(shipment.consignee.ar);
  await choose(page, page.getByRole('combobox', { name: /^Origin/ }), shipment.origin);
  await choose(page, page.getByRole('combobox', { name: /^Destination/ }), shipment.destination);
  // The route table fills the distance in.
  await expect(page.getByLabel(/^Distance/)).toHaveValue(/^\d/);
  await page.getByLabel('Cargo description (English)').fill(shipment.cargo?.en ?? 'Ceramic tiles on pallets');
  if (shipment.cargo?.ar) await page.getByLabel('Cargo description (Arabic)').fill(shipment.cargo.ar);
  await page.getByLabel(/^Weight/).fill(shipment.weightTons);
  // Pickup defaults to the next whole hour; the delivery is promised for the next evening whatever the clock says now.
  // Each is one date and 24-hour time control (Oman time), never the browser's own 12-hour time field.
  await expect(page.locator('input[type="time"]')).toHaveCount(0);
  // Dates are written day/month/year in both languages, whatever language the browser itself uses.
  const pickup = await page.getByLabel('Pickup — date').inputValue();
  expect(pickup).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  await expect(page.getByLabel('Pickup — time')).toHaveValue(/^([01]\d|2[0-3]):00$/);
  await page.getByLabel('Promised delivery — date').fill(nextDay(pickup));
  await page.getByLabel('Promised delivery — time').fill('1800');
  await page.getByLabel('Promised delivery — time').blur();
  await expect(page.getByLabel('Promised delivery — time')).toHaveValue('18:00');
  if (shipment.freight) {
    await page.getByLabel('Freight charge (before VAT)').fill(shipment.freight);
    await page.getByLabel('Freight charge (before VAT)').blur();
  }
}

/** Book the shipment that is in the form and land on its trip page. Returns the waybill number. */
async function bookShipment(page: Page): Promise<string> {
  await expect(page.getByTestId('trip-form-submit')).toBeEnabled();
  await page.getByTestId('trip-form-submit').click();
  await expect(page).toHaveURL(/\/logistics\/trips\/(?!new)[^/?]+$/);
  await expect(heading(page)).toHaveText(WAYBILL);
  return (await heading(page).innerText()).trim();
}

/** Confirm the open trip dialog with its primary (submit) button. */
const submitDialog = (page: Page) => dialog(page).locator('button[type="submit"]').click();

/** Draw a stroke on the signature pad of the open dialog. */
async function sign(page: Page): Promise<void> {
  const box = await dialog(page).locator('canvas').boundingBox();
  if (!box) throw new Error('signature pad not found');
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) await page.mouse.move(box.x + 30 + step * 16, box.y + box.height / 2 + Math.sin(step) * 28, { steps: 3 });
  await page.mouse.up();
}

/* -------------------------------------------------------------------------- */
/* Navigation and access                                                       */
/* -------------------------------------------------------------------------- */

const EVERY_PAGE = ['dashboard', 'trips', 'waybills', 'fleet', 'drivers', 'compliance', 'fuel', 'workshop', 'billing', 'contracts', 'profitability', 'receivables', 'clients'];

const ROLES: { name: string; account: Account; home: string; title: string; nav: string[]; denied: string[] }[] = [
  { name: 'logistics manager', account: MANAGER, home: 'dashboard', title: 'Logistics command dashboard', nav: EVERY_PAGE, denied: [] },
  {
    name: 'dispatcher',
    account: DISPATCHER,
    home: 'trips',
    title: 'Trips & dispatch',
    nav: ['dashboard', 'trips', 'waybills', 'fleet', 'drivers', 'compliance', 'clients'],
    denied: ['billing', 'contracts', 'profitability', 'receivables', 'fuel', 'workshop'],
  },
  {
    name: 'fleet supervisor',
    account: FLEET,
    home: 'fleet',
    title: 'Vehicles & trailers',
    nav: ['dashboard', 'trips', 'waybills', 'fleet', 'drivers', 'compliance', 'fuel', 'workshop'],
    denied: ['billing', 'contracts', 'profitability', 'receivables', 'clients', 'trips/new'],
  },
  { name: 'freight accountant', account: ACCOUNTANT, home: 'billing', title: 'Freight tax invoices', nav: EVERY_PAGE, denied: ['trips/new'] },
  { name: 'group owner', account: OWNER, home: 'dashboard', title: 'Logistics command dashboard', nav: EVERY_PAGE, denied: [] },
];

test.describe('navigation and access', () => {
  for (const role of ROLES) {
    test(`the ${role.name} lands on ${role.home}, sees only their own pages and is refused the others`, async ({ page }) => {
      await signInAs(page, role.account);
      await expect(page).toHaveURL(new RegExp(`/logistics/${role.home}$`));
      await expect(heading(page)).toHaveText(role.title);
      await expect(navLink(page, role.home)).toHaveAttribute('aria-current', 'page');

      // The sidebar lists exactly the pages of the role.
      const links = await page.locator('nav a[href^="/logistics/"]').evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')!.replace('/logistics/', '')));
      expect(links).toEqual(role.nav);

      // The workspace root always leads home.
      await page.goto('/logistics');
      await expect(page).toHaveURL(new RegExp(`/logistics/${role.home}$`));

      for (const path of role.denied) {
        await page.goto(`/logistics/${path}`);
        await expect(heading(page)).toHaveText(DENIED);
        await expect(page.getByTestId('user-menu')).toBeVisible();
      }
    });
  }

  test('every role opens the command dashboard from the sidebar', async ({ page }) => {
    await signInAs(page, DISPATCHER);
    await navLink(page, 'dashboard').click();
    await expect(page).toHaveURL(/\/logistics\/dashboard$/);
    await expect(heading(page)).toHaveText('Logistics command dashboard');
    await expect(navLink(page, 'dashboard')).toHaveAttribute('aria-current', 'page');
    // A dispatcher runs operations: no revenue or receivables on the dashboard.
    await expect(main(page)).not.toContainText('OMR');
    await expect(main(page).getByRole('link', { name: 'Active trips' })).toBeVisible();
  });

  test('an address that leads nowhere says so inside the workspace', async ({ page }) => {
    await signInAs(page, MANAGER);
    await page.goto('/logistics/no-such-page');
    await expect(heading(page)).toHaveText('Page not found');
    await expect(page.getByTestId('user-menu')).toBeVisible();
  });
});

/* -------------------------------------------------------------------------- */
/* Journey 1 — shipment to delivery                                            */
/* -------------------------------------------------------------------------- */

test.describe('shipment to delivery', () => {
  test('the dispatcher books Sur to Sohar, prints the waybill, runs the pipeline and the consignee tracks it', async ({ page }) => {
    await signInAs(page, DISPATCHER);
    await fillShipment(page, {
      origin: 'Sur',
      destination: 'Sohar',
      weightTons: '5.5',
      freight: '260',
      consignee: { en: 'Sohar Cold Stores LLC', ar: 'مخازن صحار المبردة ش.م.م' },
      cargo: { en: 'Frozen kingfish in cartons', ar: 'كنعد مجمد في كراتين' },
    });
    await page.getByLabel('Volume').fill('14');
    await page.getByLabel('Packages').fill('300');

    // The charge is net; VAT and the total are previewed at the configured 5%.
    const summary = page.getByTestId('trip-form-summary');
    await expect(summary).toContainText('OMR 260.000');
    await expect(summary).toContainText('OMR 13.000');
    await expect(summary).toContainText('OMR 273.000');

    // Assign now: the first truck and driver the pick-lists offer are free ones.
    await page.getByRole('switch').click();
    const truckLabel = await choose(page, page.getByRole('combobox', { name: /^Truck/ }));
    expect(truckLabel).not.toMatch(/expired|workshop| on WB/i);
    const plate = truckLabel.match(/\b\d{3,5} [A-Z]{1,3}\b/)?.[0];
    expect(plate).toBeTruthy();
    const driverBox = page.getByRole('combobox', { name: /^Driver/ });
    if ((await driverBox.inputValue()) === '') await choose(page, driverBox);
    const driverName = (await driverBox.inputValue()).replace(/^DRV-\d+\s+/, '').replace(/\s*\(.*$/, '').trim();
    expect(driverName).not.toBe('');

    const waybill = await bookShipment(page);
    await expect(main(page).getByText('Booked', { exact: true }).first()).toBeVisible();
    const trackingCode = (await page.getByTestId('tracking-code').innerText()).trim();
    expect(trackingCode).toMatch(/^[A-Z0-9]{10}$/);

    // The numbered waybill prints in both languages with the vehicle, the driver, the C.R. and a tracking QR.
    await page.getByTestId('trip-print').first().click();
    const sheet = dialog(page);
    await expect(sheet).toContainText('Waybill / Delivery Note');
    await expect(sheet).toContainText('بوليصة شحن / إشعار تسليم');
    await expect(sheet).toContainText(waybill);
    await expect(sheet).toContainText('1248706');
    await expect(sheet).toContainText(plate!);
    await expect(sheet).toContainText(driverName);
    await expect(sheet).toContainText('Sohar Cold Stores LLC');
    await expect(sheet).toContainText('مخازن صحار المبردة ش.م.م');
    await expect(sheet).toContainText('كنعد مجمد في كراتين');
    await expect(sheet).toContainText(trackingCode);
    await expect(sheet.getByRole('img', { name: 'Scan to track this shipment' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(dialog(page)).toHaveCount(0);

    // Booked → Dispatched. A port needs a gate pass: without one the manager approves at the dispatcher's desk.
    await page.getByTestId('trip-action-dispatch').first().click();
    const needsPin = /PIN/.test(await dialog(page).locator('button[type="submit"]').innerText());
    await submitDialog(page);
    if (needsPin) for (const digit of MANAGER.pin!) await page.getByTestId(`pin-key-${digit}`).click();
    await expect(main(page).getByText('Dispatched', { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId('trip-action-dispatch')).toHaveCount(0);

    // Dispatched → In transit → At checkpoint or port.
    await page.getByTestId('trip-action-depart').first().click();
    await submitDialog(page);
    await expect(page.getByTestId('status-log')).toContainText('In transit');
    await page.getByTestId('trip-action-checkpoint').first().click();
    await dialog(page).getByLabel('Notes').fill('Port gate inspection');
    await submitDialog(page);
    await expect(page.getByTestId('status-log')).toContainText('At checkpoint or port');
    await expect(page.getByTestId('status-log')).toContainText('Port gate inspection');

    // → Delivered, with the receiver's name and a drawn signature. The receipt time is one date and 24-hour time control.
    await page.getByTestId('trip-action-deliver').first().click();
    await expect(dialog(page).locator('button[type="submit"]')).toBeDisabled();
    await expect(dialog(page).locator('input[type="time"]')).toHaveCount(0);
    await expect(dialog(page).getByLabel('Received at — time')).toHaveValue(/^([01]\d|2[0-3]):[0-5]\d$/);
    await dialog(page).getByLabel(/^Receiver name/).fill('Khalfan Al Maamari');
    await sign(page);
    await submitDialog(page);
    await expect(toasts(page).filter({ hasText: codeIn(waybill) }).first()).toBeVisible();
    await expect(main(page).getByText('Delivered', { exact: true }).first()).toBeVisible();
    await expect(main(page)).toContainText('Khalfan Al Maamari');
    await expect(page.getByTestId('pod-signature')).toBeVisible();
    await expect(page.getByTestId('pod-signature')).toHaveAttribute('src', /^data:image\//);
    const steps = await page.getByTestId('status-log').innerText();
    for (const step of ['Booked', 'Dispatched', 'In transit', 'At checkpoint or port', 'Delivered']) expect(steps).toContain(step);
    // A delivered trip offers no further step.
    await expect(page.locator('[data-testid^="trip-action-"]')).toHaveCount(0);

    // The register and the fleet agree: signed for, and the truck is free again.
    await open(page, 'waybills');
    await main(page).getByRole('searchbox').fill(waybill);
    await expect(tableRows(main(page))).toHaveCount(1);
    await expect(tableRows(main(page)).first()).toContainText('Delivered');
    await expect(tableRows(main(page)).first()).toContainText('Khalfan Al Maamari');
    await open(page, 'fleet');
    await main(page).getByRole('searchbox').fill(plate!);
    await expect(tableRows(main(page)).first()).toContainText('Available');

    // The consignee needs no sign-in: the public page shows the delivery and nothing commercial.
    await signOut(page);
    await page.goto(`/track/${trackingCode}`);
    await expect(page.locator('#workspace-main')).toHaveCount(0);
    await expect(page.getByText(waybill)).toBeVisible();
    await expect(page.getByText('Delivered', { exact: true }).first()).toBeVisible();
    await expect(page.locator('body')).toContainText('Khalfan Al Maamari');
    await expect(page.locator('body')).not.toContainText('OMR');
    await expect(page.locator('body')).not.toContainText('Sur Fisheries');

    await page.goto('/track/ZZZZZZZZZZ');
    await expect(page.getByText('No shipment found for this code')).toBeVisible();
  });
});

test.describe('booking safely', () => {
  test('a double click on "Book shipment" issues one waybill, and an unsaved shipment survives a reload', async ({ page }) => {
    await signInAs(page, DISPATCHER);
    await open(page, 'trips?view=list');
    const count = main(page).getByText(/^\d+ trips$/).first();
    const before = numberIn(await count.innerText());

    await fillShipment(page, { origin: 'Nizwa', destination: 'Sur', weightTons: '8.5', freight: '250.5', consignee: { en: 'Draft Check Trading LLC' } });
    // A reload brings the unsaved form back, with a way to start again.
    await page.reload();
    await expect(page.getByTestId('trip-draft-restored')).toBeVisible();
    await expect(page.getByTestId('trip-draft-discard')).toBeVisible();
    await expect(page.getByLabel('Consignee name (English)')).toHaveValue('Draft Check Trading LLC');
    await expect(page.getByLabel('Promised delivery — time')).toHaveValue('18:00');

    // Two quick clicks book one shipment: the second arrives while the first is saving.
    await expect(page.getByTestId('trip-form-submit')).toBeEnabled();
    await page.getByTestId('trip-form-submit').dblclick();
    await expect(page).toHaveURL(/\/logistics\/trips\/(?!new)[^/?]+$/);
    await expect(heading(page)).toHaveText(WAYBILL);
    await open(page, 'trips?view=list');
    await expect(count).toHaveText(`${before + 1} trips`);

    // Booking it discarded the draft.
    await open(page, 'trips/new');
    await expect(page.getByTestId('trip-draft-restored')).toHaveCount(0);
    await expect(page.getByLabel('Consignee name (English)')).toHaveValue('');
  });
});

/* -------------------------------------------------------------------------- */
/* Journey 2 — dispatch refused for bad documents                              */
/* -------------------------------------------------------------------------- */

test.describe('dispatch is refused for bad documents', () => {
  /** Open the dispatch checklist of the trip on screen, check it refuses with `message`, and close it. */
  async function expectRefusal(page: Page, message: string): Promise<void> {
    await page.getByTestId('trip-action-dispatch').first().click();
    await expect(dialog(page)).toContainText(message);
    await expect(dialog(page).locator('button[type="submit"]')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
  }
  const toArabic = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'العربية' }).click();
  const toEnglish = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'English' }).click();

  test('an expired Mulkiya and an expired licence each stop the dispatch, in both languages, and nothing changes', async ({ page }) => {
    await signInAs(page, DISPATCHER);
    await fillShipment(page, { origin: 'Muscat', destination: 'Sur', weightTons: '5' });

    // A truck whose Mulkiya has lapsed, with a driver who has nothing against him.
    await page.getByRole('switch').click();
    await page.getByRole('checkbox', { name: /busy/ }).check();
    await choose(page, page.getByRole('combobox', { name: /^Truck/ }), /Mulkiya expired/);
    const driverBox = page.getByRole('combobox', { name: /^Driver/ });
    await choose(page, driverBox);
    expect(await driverBox.inputValue()).not.toMatch(/expired/);
    const waybill = await bookShipment(page);

    await expect(main(page)).toContainText('This trip cannot be dispatched yet');
    await expectRefusal(page, 'The truck’s Mulkiya is missing or expired. Renew it before dispatch.');
    await toArabic(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectRefusal(page, 'ملكية الشاحنة غير مسجلة أو منتهية. جدّدها قبل الإرسال.');
    await toEnglish(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    // A sound truck, but a driver whose licence has expired.
    await page.getByTestId('assignment-change').click();
    await choose(page, dialog(page).getByRole('combobox', { name: /^Truck/ }));
    expect(await dialog(page).getByRole('combobox', { name: /^Truck/ }).inputValue()).not.toMatch(/expired/);
    await dialog(page).getByRole('checkbox', { name: /busy/ }).check();
    await choose(page, dialog(page).getByRole('combobox', { name: /^Driver/ }), /licence expired/);
    await submitDialog(page);
    await expect(dialog(page)).toHaveCount(0);

    await expectRefusal(page, 'The driver’s licence has expired. Renew it or choose another driver.');
    await toArabic(page);
    await expectRefusal(page, 'رخصة سياقة السائق منتهية. جدّدها أو اختر سائقاً آخر.');
    await toEnglish(page);

    // Nothing moved: the trip is still booked, with one step in its log, and is still waiting on the board.
    await expect(heading(page)).toHaveText(waybill);
    await expect(main(page).getByText('Booked', { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId('status-log')).not.toContainText('Dispatched');
    await open(page, 'trips');
    await expect(page.getByTestId('board-column-booked').getByTestId(`trip-card-${waybill}`)).toBeVisible();
  });
});

/* -------------------------------------------------------------------------- */
/* Journeys 3 and 4 — fleet costs and compliance                               */
/* -------------------------------------------------------------------------- */

test.describe('fleet costs', () => {
  test('a fill-up is measured and flagged, a tyre job is costed, and the vehicle file shows both', async ({ page }) => {
    await signInAs(page, FLEET);

    /* ---- fuel: litres, rials and odometer give the km/L of the fill ---- */
    await open(page, 'fuel');
    await main(page).getByRole('button', { name: 'Record fill-up' }).first().click();
    const truckLabel = await choose(page, dialog(page).getByRole('combobox', { name: /^Truck/ }));
    const plate = truckLabel.match(/\b\d{3,5} [A-Z]{1,3}\b/)![0];
    const fleetNo = truckLabel.match(/TR-\d+/)![0];
    const hint = await dialog(page).getByText(/Last reading on record/).innerText();
    const lastReading = numberIn(hint);
    expect(lastReading).toBeGreaterThan(0);
    await expect(dialog(page).locator('button[type="submit"]')).toBeDisabled();
    // A tank and a half of diesel for a short run: a poor figure for any truck.
    await dialog(page).getByLabel(/^Litres/).fill('600');
    await dialog(page).getByLabel(/^Cost paid/).fill('156');
    await dialog(page).getByLabel(/^Odometer at the fill/).fill(String(lastReading + 150));
    await dialog(page).getByLabel('Fuel station').fill('Shell, Sur Industrial');
    await submitDialog(page);

    const result = page.getByTestId('fuel-result');
    await expect(page.getByTestId('fuel-result-kmpl')).toHaveText(/^\d+\.\d{2} km\/L$/);
    await expect(result).toContainText('Low fuel efficiency');
    const kmPerLitre = (await page.getByTestId('fuel-result-kmpl').innerText()).replace(' km/L', '');
    const fuelNo = (await dialog(page).innerText()).match(/FL-\d{4}-\d{5}/)![0];
    await dialog(page).getByRole('button', { name: 'Done' }).click();

    await main(page).getByRole('searchbox').fill(fuelNo);
    const fillRow = tableRows(main(page)).first();
    await expect(fillRow).toContainText(fuelNo);
    await expect(fillRow).toContainText('600.00');
    await expect(fillRow).toContainText('156.000');
    await expect(fillRow).toContainText(kmPerLitre);
    await expect(fillRow).toContainText('Low efficiency');

    /* ---- workshop: a tyre job changes the truck's cost history and the totals ---- */
    await open(page, 'workshop');
    const spendBefore = await amountOf(tileValue(page, 'Maintenance spend'));
    const openBefore = numberIn(await tileValue(page, 'Open jobs').innerText());
    await main(page).getByRole('button', { name: 'New job' }).first().click();
    await choose(page, dialog(page).getByRole('combobox', { name: /^Vehicle/ }), plate);
    await dialog(page).getByLabel(/^Job type/).selectOption({ label: 'Tyres' });
    await dialog(page).getByLabel('Work to do (English)').fill('Replace two steer tyres 315/80R22.5');
    await dialog(page).getByLabel('Workshop or supplier (English)').fill('Gulf Tyre Centre, Sur');
    await dialog(page).getByLabel('Labour estimate').fill('8');
    await dialog(page).getByLabel('Parts and tyres estimate').fill('190');
    await submitDialog(page);
    await expect(dialog(page)).toHaveCount(0);
    await expect(tileValue(page, 'Open jobs')).toHaveText(String(openBefore + 1));

    const jobRow = tableRows(main(page)).filter({ hasText: 'Replace two steer tyres' }).first();
    await expect(jobRow).toContainText('198.000');
    await expect(jobRow).toContainText('Estimate');
    const jobNo = (await jobRow.innerText()).match(/MJ-\d{4}-\d{5}/)![0];
    // Nothing is spent until the job is completed.
    expect(await amountOf(tileValue(page, 'Maintenance spend'))).toBe(spendBefore);

    await jobRow.getByRole('button').last().click();
    await page.getByRole('menuitem', { name: 'Complete job' }).click();
    await expect(dialog(page)).toContainText(jobNo);
    await submitDialog(page);
    await dialog(page).last().getByRole('button', { name: 'Complete job' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(tileValue(page, 'Open jobs')).toHaveText(String(openBefore));
    expect(await amountOf(tileValue(page, 'Maintenance spend'))).toBe(spendBefore + 198_000);

    /* ---- the vehicle file carries both ---- */
    await open(page, 'fleet');
    await main(page).getByRole('searchbox').fill(plate);
    await tableRows(main(page)).first().getByRole('link').first().click();
    await expect(heading(page)).toContainText(plate);
    await expect(main(page)).toContainText(fleetNo);

    await main(page).getByRole('tab', { name: /Workshop/ }).click();
    const fileJob = tableRows(main(page)).filter({ hasText: jobNo }).first();
    await expect(fileJob).toContainText('Completed');
    await expect(fileJob).toContainText('198.000');

    await main(page).getByRole('tab', { name: /Fuel/ }).click();
    const fileFill = tableRows(main(page)).filter({ hasText: fuelNo }).first();
    await expect(fileFill).toContainText(kmPerLitre);
    await expect(fileFill).toContainText('Low efficiency');
  });
});

test.describe('compliance', () => {
  test('the register lists what is expired or expiring, and a renewal clears the alert and lowers the badge', async ({ page }) => {
    await signInAs(page, FLEET);
    // The fleet list links to the register.
    await main(page).getByRole('link', { name: 'Compliance alerts' }).click();
    await expect(heading(page)).toHaveText('Compliance alerts');

    const badge = async () => numberIn(await navLink(page, 'compliance').innerText());
    const expired = async () => numberIn(await tileValue(page, 'Expired').innerText());
    const critical = async () => numberIn(await tileValue(page, 'Expire within 7 days').innerText());
    const badgeBefore = await badge();
    const expiredBefore = await expired();
    expect(expiredBefore).toBeGreaterThan(0);
    // The badge counts what cannot wait: expired documents and those within seven days.
    expect(badgeBefore).toBe(expiredBefore + (await critical()));

    // Mulkiya, insurance, port gate passes and driving licences are all in the one register.
    const typeFilter = main(page).getByLabel('Document type');
    for (const type of ['Mulkiya (vehicle registration)', 'Insurance', 'Sohar Port gate pass', 'Driving licence']) {
      await typeFilter.selectOption({ label: type });
      await expect(page).toHaveURL(/[?&]type=/);
      await expect(tableRows(main(page)).first()).toContainText(type);
      for (const row of await tableRows(main(page)).all()) await expect(row).toContainText(type);
    }
    await typeFilter.selectOption({ label: 'All documents' });
    await expect(page).not.toHaveURL(/[?&]type=/);

    // What cannot be dispatched is called out.
    await expect(page.getByTestId('blocked-holders')).toBeVisible();
    await expect(main(page).getByText('Cannot be dispatched until renewed')).toBeVisible();

    // Renew the first expired document for a year.
    await main(page).getByLabel('Expiry state').selectOption({ label: 'Expired' });
    await expect(tableRows(main(page))).toHaveCount(expiredBefore);
    for (const row of await tableRows(main(page)).all()) await expect(row).toContainText(/Expired \d+ days? ago|Expired yesterday|Expired today/);
    await tableRows(main(page)).first().getByRole('button', { name: /^Renew / }).click();
    await expect(dialog(page)).toContainText('Current expiry');
    await page.getByTestId('renew-submit').click();
    await expect(toasts(page).filter({ hasText: 'renewed until' }).first()).toBeVisible();

    await expect(tableRows(main(page))).toHaveCount(expiredBefore - 1);
    expect(await expired()).toBe(expiredBefore - 1);
    await expect.poll(badge).toBe(badgeBefore - 1);
  });

  test('a dispatcher reads the register but cannot renew, and a row opens the holder\'s file', async ({ page }) => {
    await signInAs(page, DISPATCHER);
    await open(page, 'compliance?holder=driver');
    await expect(tableRows(main(page)).first()).toBeVisible();
    await expect(main(page).getByRole('button', { name: /^Renew / })).toHaveCount(0);

    // A driver's document leads to that driver's file.
    const driverCode = (await tableRows(main(page)).first().innerText()).match(/DRV-\d+/)![0];
    await tableRows(main(page)).first().click();
    await expect(page).toHaveURL(/\/logistics\/drivers$/);
    await expect(dialog(page)).toContainText(driverCode);
  });
});

/* -------------------------------------------------------------------------- */
/* Journey 5 — billing and collection                                          */
/* -------------------------------------------------------------------------- */

test.describe('billing and collection', () => {
  test('waybills become a 5% VAT tax invoice, a part payment moves every balance, and an overpayment is refused', async ({ page }) => {
    await signInAs(page, ACCOUNTANT);
    await expect(heading(page)).toHaveText('Freight tax invoices');
    const receivablesBefore = await amountOf(tileValue(page, 'Outstanding receivables'));

    /* ---- raise the invoice from one client's delivered, un-invoiced waybills ---- */
    await page.getByTestId('new-waybill-invoice').click();
    const clientLabel = await choose(page, dialog(page).getByRole('combobox', { name: /^Client/ }));
    const clientName = clientLabel.split(' (CL-')[0]!;
    const waybillCount = await dialog(page).getByRole('checkbox', { name: 'Include waybill' }).count();
    expect(waybillCount).toBeGreaterThan(0);
    const net = await amountOf(amountRow(dialog(page), /^Subtotal/));
    const vat = await amountOf(amountRow(dialog(page), 'VAT 5%'));
    const total = await amountOf(amountRow(dialog(page), 'Total incl. VAT'));
    expect(net).toBeGreaterThan(0);
    expect(vat).toBe(Math.round(net * 0.05));
    expect(total).toBe(net + vat);
    await submitDialog(page);

    await expect(page).toHaveURL(/\/logistics\/billing\/[^/?]+$/);
    await expect(heading(page)).toHaveText(INVOICE);
    const invoiceNo = (await heading(page).innerText()).match(INVOICE)![0];
    const invoiceUrl = page.url();
    await expect(main(page)).toContainText(clientName);
    await expect(main(page).getByText('Unpaid', { exact: true }).first()).toBeVisible();
    // One invoice line per waybill.
    await expect(main(page).locator('table').first().locator('tbody tr')).toHaveCount(waybillCount);
    expect(await amountOf(amountRow(main(page), 'Subtotal'))).toBe(net);
    expect(await amountOf(amountRow(main(page), 'VAT 5%'))).toBe(vat);
    expect(await amountOf(amountRow(main(page), 'Balance due'))).toBe(total);

    /* ---- the printed tax invoice ---- */
    await page.getByTestId('print-invoice').click();
    const sheet = dialog(page);
    await expect(sheet).toContainText('Tax Invoice');
    await expect(sheet).toContainText('فاتورة ضريبية');
    await expect(sheet).toContainText('C.R. No. 1248706');
    await expect(sheet).toContainText('Tax ID (TIN) 1367238');
    await expect(sheet).toContainText(invoiceNo);
    await expect(sheet).toContainText(clientName);
    // Every amount on paper has exactly three decimals.
    const printed = await sheet.locator('table.doc-table tbody tr td:last-child').allInnerTexts();
    expect(printed).toHaveLength(waybillCount);
    for (const amount of printed) expect(amount.trim()).toMatch(MONEY);
    const fmt = (value: number) => `${Math.floor(value / 1000).toLocaleString('en-US')}.${String(value % 1000).padStart(3, '0')}`;
    for (const figure of [net, vat, total]) await expect(sheet).toContainText(fmt(figure));
    await sheet.getByRole('button', { name: 'Close' }).click();

    /* ---- an overpayment is refused, a part payment is taken ---- */
    await page.getByTestId('record-payment').first().click();
    const amountField = dialog(page).getByLabel(/^Amount received/);
    await amountField.fill('999999');
    await amountField.blur();
    await expect(dialog(page)).toContainText('The amount is more than the balance due.');
    await expect(dialog(page).locator('button[type="submit"]')).toBeDisabled();
    await amountField.fill('50');
    await amountField.blur();
    await submitDialog(page);
    await expect(dialog(page)).toHaveCount(0);

    await expect(main(page).getByText('Partially paid', { exact: true }).first()).toBeVisible();
    expect(await amountOf(amountRow(main(page), 'Paid'))).toBe(50_000);
    expect(await amountOf(amountRow(main(page), 'Balance due'))).toBe(total - 50_000);
    const receiptNo = (await main(page).innerText()).match(/RCPT-\d{4}-\d{5}/)![0];

    /* ---- the receivables aging and the client's statement move with it ---- */
    await open(page, 'receivables');
    expect(await amountOf(tileValue(page, 'Total receivables'))).toBe(receivablesBefore + total - 50_000);
    await main(page).getByRole('searchbox').fill(clientName);
    await tableRows(main(page)).filter({ hasText: clientName }).first().click();
    await expect(page).toHaveURL(/receivables\?client=/);
    const statement = page.getByTestId('client-statement');
    await expect(statement.getByRole('heading', { name: 'Statement of account' })).toBeVisible();
    await expect(statement).toContainText(invoiceNo);
    await expect(statement).toContainText(receiptNo);
    const openInvoice = tableRows(statement).filter({ hasText: invoiceNo }).first();
    await expect(openInvoice).toContainText('Partially paid');
    await expect(openInvoice).toContainText(fmt(total - 50_000));

    await page.goto(invoiceUrl);
    await expect(heading(page)).toHaveText(INVOICE);
    await expect(main(page)).toContainText(receiptNo);
  });

  test('a contract month is invoiced once at the monthly rate plus VAT', async ({ page }) => {
    await signInAs(page, ACCOUNTANT);
    await page.getByTestId('new-contract-invoice').click();
    const rate = await amountOf(amountRow(dialog(page), /^Monthly rate/));
    const vat = await amountOf(amountRow(dialog(page), 'VAT 5%'));
    const total = await amountOf(amountRow(dialog(page), 'Total incl. VAT'));
    expect(vat).toBe(Math.round(rate * 0.05));
    expect(total).toBe(rate + vat);
    const contract = (await dialog(page).getByLabel(/^Contract/).locator('option:checked').innerText()).match(/CTR-\d{4}-\d{5}/)![0];
    const month = (await dialog(page).getByLabel(/^Month/).locator('option:checked').innerText()).trim();
    await submitDialog(page);

    await expect(page).toHaveURL(/\/logistics\/billing\/[^/?]+$/);
    await expect(main(page).getByText('Monthly contract', { exact: true }).first()).toBeVisible();
    await expect(main(page)).toContainText(contract);
    await expect(main(page)).toContainText(month);
    expect(await amountOf(amountRow(main(page), 'Balance due'))).toBe(total);

    // The same month cannot be billed twice: it is no longer offered for that contract.
    await open(page, 'billing');
    await page.getByTestId('new-contract-invoice').click();
    const stillOffered = await dialog(page).getByLabel(/^Contract/).locator('option', { hasText: contract }).count();
    if (stillOffered > 0) {
      await dialog(page).getByLabel(/^Contract/).selectOption({ label: await dialog(page).getByLabel(/^Contract/).locator('option', { hasText: contract }).first().innerText() });
      await expect(dialog(page).getByLabel(/^Month/).locator('option', { hasText: month })).toHaveCount(0);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Journey 6 — trip profitability                                              */
/* -------------------------------------------------------------------------- */

test.describe('trip profitability', () => {
  test('a delivered trip shows revenue, each cost and a margin that add up, the same on the report', async ({ page }) => {
    await signInAs(page, MANAGER);
    await open(page, 'profitability?tab=trips');
    const row = tableRows(main(page)).first();
    const waybill = (await row.innerText()).match(WAYBILL)![0];
    const cells = await row.locator('td').allInnerTexts();
    const reportMargin = baisa(cells.find((cell) => /%/.test(cell))!);

    // A row opens its trip.
    await row.click();
    await expect(heading(page)).toHaveText(waybill);
    const costs = page.getByTestId('costs-panel');
    const figure = (label: string | RegExp) => amountOf(amountRow(costs, label));
    const revenue = await figure('Freight revenue');
    const fuel = await figure(/^Fuel/);
    const allowance = await figure('Driver trip allowance');
    const gateFees = await figure('Gate and port fees');
    const maintenance = await figure('Maintenance allocation');
    const other = (await costs.locator('dt', { hasText: 'Other costs' }).count()) > 0 ? await figure('Other costs') : 0;
    const totalCost = await figure('Total cost');
    const margin = await figure(/^Margin/);
    expect(revenue).toBeGreaterThan(0);
    expect(fuel).toBeGreaterThan(0);
    expect(maintenance).toBeGreaterThan(0);
    expect(totalCost).toBe(fuel + allowance + gateFees + maintenance + other);
    expect(margin).toBe(revenue - totalCost);
    expect(margin).toBe(reportMargin);
    // The fuel line says where its figure comes from.
    await expect(costs).toContainText(/From linked fuel logs|Estimated from average consumption/);
  });

  test('the what-if calculator prices a lane before it is quoted', async ({ page }) => {
    await signInAs(page, MANAGER);
    await open(page, 'profitability');
    await choose(page, main(page).getByRole('combobox', { name: /^Origin/ }), 'Muscat');
    await choose(page, main(page).getByRole('combobox', { name: /^Destination/ }), 'Sur');
    await expect(main(page).getByLabel(/^Distance/)).toHaveValue(/^\d/);
    await main(page).getByLabel('Proposed freight charge').fill('150');
    await main(page).getByLabel('Gate and port fees').fill('4');
    await main(page).getByLabel('Driver trip allowance').fill('11');

    const result = page.getByTestId('calculator-result');
    const figure = (label: string | RegExp) => amountOf(amountRow(result, label));
    const fuel = await figure(/^Fuel/);
    const maintenance = await figure('Maintenance allocation');
    const totalCost = await figure('Total cost');
    expect(await figure('Driver trip allowance')).toBe(11_000);
    expect(await figure('Gate and port fees')).toBe(4_000);
    expect(totalCost).toBe(fuel + maintenance + 11_000 + 4_000);
    expect(await figure(/^Margin/)).toBe(150_000 - totalCost);
    expect(await figure('Break-even freight charge')).toBe(totalCost);
  });
});

/* -------------------------------------------------------------------------- */
/* Journey 7 — the command dashboard                                           */
/* -------------------------------------------------------------------------- */

test.describe('command dashboard', () => {
  test('every figure is a real number and every tile opens its screen', async ({ page }) => {
    await signInAs(page, MANAGER);
    await expect(heading(page)).toHaveText('Logistics command dashboard');

    const active = numberIn(await tileValue(page, 'Active trips').innerText());
    expect(active).toBeGreaterThan(0);
    // Live utilisation: trucks on a trip now over trucks in service, and the tile says what that base counts.
    const utilisation = tile(page, 'Fleet utilisation now');
    const utilisationText = await utilisation.innerText();
    const [, onTrip, inService] = utilisationText.match(/(\d+) of (\d+) trucks on a trip/)!.map(Number);
    await expect(tileValue(page, 'Fleet utilisation now')).toHaveText(`${Math.round((onTrip! / inService!) * 100)}%`);
    expect(utilisationText).toMatch(new RegExp(`Trucks not out of service: ${inService}, in the workshop: \\d+`));
    await expect(tileValue(page, 'On-time delivery, last 30 days')).toHaveText(/^\d+(\.\d)?%$/);
    const onTime = tile(page, 'On-time delivery, last 30 days');
    await expect(onTime).toContainText(/\d+ of \d+ deliveries on time/);
    // The demo keeps 30 days of waybills: the 30 days before hold a handful, so no change is drawn against them.
    await expect(onTime.getByTestId('on-time-not-comparable')).toHaveText(/^Deliveries on record in the previous 30 days: \d+, too few to compare with$/);
    await expect(onTime).not.toContainText(/favourable change|pts/);
    expect(numberIn(await tileValue(page, 'Pending waybills').innerText())).toBeGreaterThanOrEqual(active);
    const fuelTile = tile(page, /^Fuel against freight revenue/);
    await expect(fuelTile.locator('p.font-semibold').first()).toHaveText(/^\d+(\.\d)?%$/);
    await expect(fuelTile).toContainText(/OMR [\d,]+\.\d{3}/);

    // The map carries every trip on the road, and the board lists them.
    await expect(page.locator('[data-testid^="map-marker-"]')).toHaveCount(active);
    for (const state of ['expired', 'critical', 'warning']) await expect(page.getByTestId(`docs-count-${state}`)).toHaveText(/^\d+$/);
    await expect(page.getByTestId('fuel-revenue-chart')).toBeVisible();

    const destinations: [string | RegExp, RegExp, string][] = [
      ['Active trips', /\/logistics\/trips$/, 'Trips & dispatch'],
      ['Fleet utilisation now', /\/logistics\/fleet$/, 'Vehicles & trailers'],
      ['On-time delivery, last 30 days', /\/logistics\/trips\?status=delivered$/, 'Trips & dispatch'],
      ['Pending waybills', /\/logistics\/waybills$/, 'Waybills'],
      [/^Fuel against freight revenue/, /\/logistics\/profitability$/, 'Trip profitability'],
      ['All compliance alerts', /\/logistics\/compliance$/, 'Compliance alerts'],
    ];
    for (const [name, url, title] of destinations) {
      await open(page, 'dashboard');
      await main(page).getByRole('link', { name }).first().click();
      await expect(page).toHaveURL(url);
      await expect(heading(page)).toHaveText(title);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Journey 8 — roles                                                           */
/* -------------------------------------------------------------------------- */

test.describe('roles', () => {
  test('the dispatcher cannot open billing', async ({ page }) => {
    await signInAs(page, DISPATCHER);
    await expect(navLink(page, 'billing')).toHaveCount(0);
    for (const path of ['billing', 'receivables', 'profitability']) {
      await page.goto(`/logistics/${path}`);
      await expect(heading(page)).toHaveText(DENIED);
    }
    // And sees no freight amounts where the trips are listed.
    await open(page, 'waybills');
    await expect(main(page).getByRole('columnheader', { name: /Freight/ })).toHaveCount(0);
  });

  test('the accountant reads trips but cannot dispatch or book', async ({ page }) => {
    await signInAs(page, ACCOUNTANT);
    await open(page, 'trips');
    await expect(main(page).getByRole('link', { name: 'New shipment' })).toHaveCount(0);
    const booked = page.getByTestId('board-column-booked');
    await expect(booked.locator('[data-testid^="trip-card-WB-"]').first()).toBeVisible();
    await expect(main(page).locator('[data-testid^="trip-card-action-"]')).toHaveCount(0);

    await booked.getByRole('link').first().click();
    await expect(heading(page)).toHaveText(WAYBILL);
    await expect(page.locator('[data-testid^="trip-action-"]')).toHaveCount(0);
    await expect(page.getByTestId('assignment-change')).toHaveCount(0);
    // The costs of a trip are the accountant's business.
    await expect(page.getByTestId('costs-panel')).toBeVisible();

    await page.goto('/logistics/trips/new');
    await expect(heading(page)).toHaveText(DENIED);
  });

  test('the fleet supervisor cannot raise invoices', async ({ page }) => {
    await signInAs(page, FLEET);
    await expect(navLink(page, 'billing')).toHaveCount(0);
    await page.goto('/logistics/billing?new=1');
    await expect(heading(page)).toHaveText(DENIED);
    await expect(page.getByTestId('new-waybill-invoice')).toHaveCount(0);
    // Fuel money is theirs to see, revenue is not.
    await open(page, 'dashboard');
    await expect(main(page)).not.toContainText('Freight revenue');
  });
});

/* -------------------------------------------------------------------------- */
/* Language and money                                                          */
/* -------------------------------------------------------------------------- */

test.describe('language and money', () => {
  test('the trips board flips to Arabic and back', async ({ page }) => {
    await signInAs(page, DISPATCHER);
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(heading(page)).toHaveText('Trips & dispatch');

    await page.getByRole('banner').getByRole('button', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(heading(page)).toHaveText('الرحلات والتوزيع');
    await expect(navLink(page, 'dashboard')).toContainText('لوحة التحكم');
    await expect(page.getByTestId('board-column-booked')).toContainText('محجوزة');
    await expect(main(page).getByRole('link', { name: 'شحنة جديدة' })).toBeVisible();

    await page.getByRole('banner').getByRole('button', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(heading(page)).toHaveText('Trips & dispatch');
  });

  test('the workspace opens in Arabic by default, right to left', async ({ page }) => {
    await signIn(page, 'logistics', MANAGER.employeeId, MANAGER.password);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(heading(page)).toHaveText('لوحة قيادة العمليات اللوجستية');
    await expect(main(page)).toContainText('ر.ع.');
  });

  test('invoices and statements print every amount with three decimals', async ({ page }) => {
    await signInAs(page, ACCOUNTANT);
    // The register itself.
    const registerAmounts = await tableRows(main(page)).first().locator('td .num, td.num').allInnerTexts();
    for (const amount of registerAmounts.filter((text) => /\d\.\d/.test(text))) expect(amount.trim()).toMatch(MONEY);

    // A tax invoice on paper.
    await tableRows(main(page)).first().click();
    await expect(heading(page)).toHaveText(INVOICE);
    await page.getByTestId('print-invoice').click();
    const invoiceAmounts = await dialog(page).locator('table.doc-table tbody tr td:last-child').allInnerTexts();
    expect(invoiceAmounts.length).toBeGreaterThan(0);
    for (const amount of invoiceAmounts) expect(amount.trim()).toMatch(MONEY);
    await expect(dialog(page)).toContainText('C.R. No. 1248706');
    await expect(dialog(page)).toContainText('Tax ID (TIN) 1367238');
    await dialog(page).getByRole('button', { name: 'Close' }).click();

    // A statement of account on paper.
    await open(page, 'receivables');
    await tableRows(main(page)).first().click();
    await expect(page).toHaveURL(/receivables\?client=/);
    await page.getByTestId('print-statement').click();
    const statementAmounts = (await dialog(page).locator('table.doc-table tbody tr td').allInnerTexts()).filter((text) => /^-?[\d,]+\.\d+$/.test(text.trim()));
    expect(statementAmounts.length).toBeGreaterThan(0);
    for (const amount of statementAmounts) expect(amount.trim()).toMatch(MONEY);
    await expect(dialog(page)).toContainText('1248706');
  });
});

/* -------------------------------------------------------------------------- */
/* Reports over a longer period than the records, and invoices on paper        */
/* -------------------------------------------------------------------------- */

test.describe('records coverage and printed invoices', () => {
  test('a fiscal-year or 90-day report says which dates it really covers, and contract revenue follows those dates', async ({ page }) => {
    await signInAs(page, MANAGER);

    /* ---- trip margins: the fiscal year is only partly on record ---- */
    await open(page, 'profitability?tab=trips');
    const deliveredIn = main(page).locator('select').first();
    await deliveredIn.selectOption({ label: 'This month' });
    await expect(page.getByTestId('records-notice')).toHaveCount(0);
    await deliveredIn.selectOption({ label: 'This fiscal year' });
    const notice = main(page).getByRole('status').filter({ has: page.getByTestId('records-notice') });
    await expect(notice).toContainText(/^Waybill records start on \d{1,2} [A-Z][a-z]{2} \d{4}/);
    await expect(notice).toContainText('not the whole period chosen');
    await expect(notice).toContainText('monthly ledger totals');

    /* ---- breakdowns: contract revenue is earned over the dates on record, not by invoice date ---- */
    await main(page).getByTestId('tab-breakdown').click();
    await main(page).locator('select').first().selectOption({ label: 'This fiscal year' });
    await expect(page.getByTestId('records-notice')).toBeVisible();
    const covered = (await page.getByTestId('records-notice').innerText()).match(/cover (.+?) to (.+?), not/)!;
    await main(page).getByTestId('dimension-vehicle').click();
    const basis = page.getByTestId('contract-basis');
    await expect(basis).toContainText(`from ${covered[1]} to ${covered[2]}`);
    await expect(basis).toContainText('whether or not the month is invoiced yet');

    /* ---- the invoice register says it too ---- */
    await open(page, 'billing');
    await main(page).locator('select').last().selectOption({ label: 'This fiscal year' });
    await expect(main(page).getByRole('status').filter({ hasText: 'Invoice records start on' })).toBeVisible();
  });

  test('fuel and workshop reports open on the dates on record and mark what is partial', async ({ page }) => {
    await signInAs(page, FLEET);

    await open(page, 'fuel');
    const period = main(page).locator('select').first();
    // Fewer than 90 days of fill-ups on record: the register opens on the last 30 days, with nothing to explain.
    await expect(period.locator('option:checked')).toHaveText('Last 30 days');
    await expect(page.getByTestId('records-notice')).toHaveCount(0);
    await period.selectOption({ label: 'This fiscal year' });
    await expect(main(page).getByRole('status').filter({ hasText: 'Fill-ups and job cards on record start on' })).toBeVisible();
    // The first month of the chart is labelled with the day its records start.
    await main(page).getByRole('button', { name: 'View as table' }).first().click();
    await expect(main(page).getByRole('table').filter({ hasText: 'Fuel spend' }).locator('tbody tr').first()).toContainText(/\(from \d{1,2} [A-Z][a-z]{2}\)/);

    await open(page, 'workshop');
    await main(page).locator('select').last().selectOption({ label: 'Last 90 days' });
    await expect(main(page).getByRole('status').filter({ hasText: 'Fill-ups and job cards on record start on' })).toBeVisible();
    // The job-card totals count completed work only; an open job's estimate is named apart.
    const footer = main(page).locator('table tfoot').first();
    await expect(footer).toBeVisible();
    if ((await main(page).getByText('Estimate', { exact: true }).count()) > 0) await expect(footer).toContainText(/Excludes OMR [\d,]+\.\d{3} of open estimates/);

    // The vehicle file names the date its running costs start from.
    await open(page, 'fleet');
    await tableRows(main(page)).first().getByRole('link').first().click();
    await expect(main(page).getByText(/^Running costs since \d{1,2} [A-Z][a-z]{2} \d{4}$/)).toBeVisible();
  });

  test('a tax invoice of several waybills prints on one page, and a payment prints its receipt', async ({ page }) => {
    await signInAs(page, ACCOUNTANT);
    // The invoice with the most waybills on the first page of the register.
    const sources = await tableRows(main(page)).locator('td:first-child').allInnerTexts();
    const counts = sources.map((text) => Number(text.match(/(\d+) waybills/)?.[1] ?? 0));
    const most = Math.max(...counts);
    expect(most).toBeGreaterThanOrEqual(4);
    await tableRows(main(page)).nth(counts.indexOf(most)).click();
    await expect(heading(page)).toHaveText(INVOICE);

    await page.getByTestId('print-invoice').click();
    await expect(dialog(page).locator('.doc-sheet')).toBeVisible();
    await expect(dialog(page)).toContainText('Route and cargo');
    await expect(dialog(page).locator('table.doc-table tbody tr')).toHaveCount(most);
    await page.emulateMedia({ media: 'print' });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    await page.emulateMedia({ media: 'screen' });
    const pages = pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? [];
    expect(pages).toHaveLength(1);
    await dialog(page).getByRole('button', { name: 'Close' }).click();

    // A payment against it prints a receipt with its own number, the amount and the balance left.
    await page.getByTestId('record-payment').first().click();
    const amountField = dialog(page).getByLabel(/^Amount received/);
    await amountField.fill('10.1234');
    await amountField.blur();
    await expect(dialog(page)).toContainText('at most three decimals');
    await amountField.fill('25');
    await amountField.blur();
    await submitDialog(page);
    await expect(dialog(page)).toHaveCount(0);
    const receiptNo = (await main(page).innerText()).match(/RCPT-\d{4}-\d{5}/)![0];
    await page.getByTestId(`print-receipt-${receiptNo}`).click();
    const receipt = dialog(page);
    await expect(receipt).toContainText('Receipt');
    await expect(receipt).toContainText('إيصال استلام');
    await expect(receipt).toContainText(receiptNo);
    await expect(receipt).toContainText('25.000');
    await expect(receipt).toContainText('Invoice balance after this receipt');
    await expect(receipt).toContainText('C.R. No. 1248706');
  });
});
