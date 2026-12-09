import { expect, type Page, test } from "@playwright/test";

/**
 * The module screens, driven like a person would: each flow goes through the real forms and
 * buttons, and the result is checked on the next screen (and in the books where money moves).
 */
test.use({ storageState: "e2e/.auth/manager.json" });
test.describe.configure({ mode: "serial" });

const field = (page: Page, name: string) => page.locator(`[name="${name}"]`);
const acceptDialogs = (page: Page) => page.on("dialog", (d) => d.accept());
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("catalogue: create a brand and a product with two sizes", async ({ page }) => {
  await page.goto("/en/catalogue/brands");
  const newBrand = page.locator("section", { has: page.getByRole("heading", { name: "New brand" }) });
  await newBrand.getByLabel("Name", { exact: true }).fill("Xerjoff");
  await newBrand.getByLabel("Category").selectOption("NICHE");
  await newBrand.getByLabel("Country of origin").fill("IT");
  await newBrand.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("cell", { name: "Xerjoff" })).toBeVisible();

  await page.goto("/en/catalogue/new");
  await page.getByLabel("Brand").selectOption({ label: "Xerjoff" });
  await page.getByLabel("Name (English)").fill("Naxos");
  await page.getByLabel("Concentration").selectOption("EDP");
  await field(page, "variants.0.sku").fill("XJ-NAX-100");
  await field(page, "variants.0.sizeMl").fill("100");
  await field(page, "variants.0.wholesaleAAed").fill("780");
  await field(page, "variants.0.minSellingPriceAed").fill("700");
  await page.getByRole("button", { name: "+ Add line" }).click();
  await field(page, "variants.1.sku").fill("XJ-NAX-50");
  await field(page, "variants.1.sizeMl").fill("50");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/catalogue\/[a-z0-9]+$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Xerjoff Naxos");
  await expect(page.getByRole("cell", { name: "XJ-NAX-100" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "AED 780.00" }).first()).toBeVisible();
});

test("purchasing: order from a supplier, then receive the goods with batch and expiry", async ({ page }) => {
  acceptDialogs(page);
  await page.goto("/en/purchasing/suppliers");
  const form = page.locator("section", { has: page.getByRole("heading", { name: "New supplier" }) });
  await form.getByLabel("Code").fill("XJ-IT");
  await form.getByLabel("Name", { exact: true }).fill("Xerjoff Distribution Srl");
  await form.getByLabel("Country", { exact: true }).fill("IT");
  await form.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("cell", { name: "Xerjoff Distribution Srl" })).toBeVisible();

  await page.goto("/en/purchasing/new");
  await page.getByLabel("Supplier").selectOption({ label: "Xerjoff Distribution Srl · XJ-IT" });
  await field(page, "lines.0.variantId").selectOption({ label: "Xerjoff Naxos 100ml · XJ-NAX-100" });
  await field(page, "lines.0.quantity").fill("10");
  await field(page, "lines.0.unitPrice").fill("450");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/PO/);
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();

  await button(page, "Submit").click(); // AED 4,500: under the limit, approved at once
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
  await button(page, "Mark as sent to supplier").click();
  await expect(page.getByText("Sent", { exact: true })).toBeVisible();

  const receive = page.locator("section", { has: page.getByRole("heading", { name: "Receive goods" }) });
  await receive.getByLabel("Warehouse").selectOption({ index: 1 });
  await field(page, "lines.0.batchNo").fill("NAX-2611");
  await field(page, "lines.0.expiresOn").fill("2030-11-30");
  await field(page, "landedCosts.0.type").selectOption("FREIGHT");
  await field(page, "landedCosts.0.amountAed").fill("200");
  await receive.getByRole("button", { name: "Receive goods" }).click();
  await expect(page.getByText("Received", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: /GRN/ }).click();
  // 450 + 200 freight ÷ 10 = 470 landed cost per bottle
  await expect(page.getByRole("cell", { name: "AED 470.00" })).toBeVisible();
});

test("sales: customer → order → confirm → deliver → tax invoice → paid", async ({ page }) => {
  acceptDialogs(page);
  await page.goto("/en/crm/new");
  await page.getByLabel("Company").fill("Oud Al Layl Trading LLC");
  await page.getByLabel("Type", { exact: true }).selectOption("RETAILER");
  await page.getByLabel("Price tier").selectOption("A");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Oud Al Layl Trading LLC");

  await page.getByRole("link", { name: "+ New sales order" }).click();
  await field(page, "lines.0.variantId").selectOption({ label: "Xerjoff Naxos 100ml · XJ-NAX-100" });
  await field(page, "lines.0.quantity").fill("4");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/SO/);
  await expect(page.getByRole("cell", { name: "AED 3,120.00" })).toBeVisible(); // 4 × 780 (tier A)

  await button(page, "Confirm order").click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  await button(page, "Deliver everything").click();
  await expect(page.getByText("Delivered", { exact: true }).first()).toBeVisible();
  await button(page, "Create tax invoice").click();
  await expect(page.getByText("Invoiced", { exact: true })).toBeVisible();

  await page.locator("section", { has: page.getByRole("heading", { name: "Invoices" }) }).getByRole("link", { name: /INV/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Tax Invoice");
  await expect(page.getByText("AED 3,276.00").first()).toBeVisible(); // + 5% VAT
  const pay = page.locator("section", { has: page.getByRole("heading", { name: "Record a payment" }) });
  await expect(pay.getByLabel("Amount", { exact: true })).toHaveValue("3276.00");
  await pay.getByLabel("Bank account").selectOption({ index: 1 });
  await pay.getByLabel("Reference").fill("TT-OUD-1");
  await pay.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Paid", { exact: true }).first()).toBeVisible();
  await expect(page.locator("dl div", { hasText: "Balance" })).toContainText("AED 0.00");
  await expect(page.getByRole("cell", { name: "AED 3,276.00" })).toBeVisible();

  // The books still balance after all of it
  await page.goto("/en/reports/trial-balance");
  await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
});

test("forms show the API's checks next to the field", async ({ page }) => {
  await page.goto("/en/hr/new");
  await page.getByLabel("Full name").fill("Huda Hassan");
  await page.getByLabel("Position").fill("Marketing Executive");
  await page.getByLabel("Joined").fill("2026-12-01");
  await page.getByLabel("Basic salary").fill("7000");
  await page.getByLabel("IBAN").fill("GB12345");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("A UAE IBAN is AE followed by 21 digits").first()).toBeVisible();
  await expect(page.getByLabel("IBAN")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("IBAN").fill("AE070331234567890123456");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Huda Hassan");
});

test("shipping: send the order by courier and track it", async ({ page }) => {
  await page.goto("/en/shipping/new");
  const order = await page.getByLabel("Sales order").locator("option", { hasText: "Oud Al Layl" }).getAttribute("value");
  await page.getByLabel("Sales order").selectOption(order!);
  await page.getByLabel("Carrier").fill("Aramex");
  await page.getByLabel("Tracking no.").fill("AX99001");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/SHP/);
  await page.getByLabel("Status").selectOption("IN_TRANSIT");
  await page.getByLabel("Location").fill("Al Quoz hub");
  await page.getByRole("button", { name: "Add update" }).click();
  await expect(page.getByText("In transit").first()).toBeVisible();
  await expect(page.getByText(/Al Quoz hub/)).toBeVisible();
});

test("documents: renewing the trade licence clears the alert", async ({ page }) => {
  await page.goto("/en/company/documents");
  await page.locator("section", { has: page.getByRole("heading", { name: "Company licences" }) }).getByRole("link", { name: /trade licence/i }).click();
  await expect(page.getByText(/Expired \d+ days ago/).first()).toBeVisible();
  await page.getByLabel("Expires", { exact: true }).fill("2027-10-27");
  await page.getByLabel("File link").fill("https://files.luxora.ae/licences/shams-2027.pdf");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Expires in \d+ days/).first()).toBeVisible();
  await page.goto("/en");
  await expect(page.getByText(/SHAMS trade licence expired/i)).toHaveCount(0);
});

test("the module screens work in Arabic", async ({ page }) => {
  await page.goto("/ar/catalogue");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("الكتالوج");
  await expect(page.getByRole("link", { name: "+ منتج جديد" })).toBeVisible();
  await page.goto("/ar/catalogue/new");
  await expect(page.getByText("العلامة التجارية").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "إضافة سطر" })).toBeVisible();
  await page.goto("/ar/vat");
  await expect(page.getByText("مبيعات خاضعة للنسبة الأساسية، دبي")).toBeVisible();
});

test.describe("forms on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  for (const path of ["/en/sales/new", "/ar/sales/new", "/en/purchasing/new", "/en/catalogue/new", "/en/finance/journals"]) {
    test(`${path} has no sideways scroll (line tables scroll inside their own box)`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("button", { name: /Add line|إضافة سطر/ }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});
