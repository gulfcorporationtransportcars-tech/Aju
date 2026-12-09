import { apiAs, CORNER, data, expect, expectNoSidewaysScroll, MANAGER, NOOR, ROSE, test } from "./fixtures";

const signIn = async (page: import("@playwright/test").Page, user: { email: string; password: string }, locale = "en") => {
  await page.goto(`/${locale}/login`);
  await page.getByLabel(locale === "ar" ? "البريد الإلكتروني" : "Email").fill(user.email);
  await page.getByLabel(locale === "ar" ? "كلمة المرور" : "Password").fill(user.password);
  await page.getByRole("button", { name: locale === "ar" ? "تسجيل الدخول" : "Sign in" }).click();
  await page.waitForURL(/\/(en|ar)\/(b2b|client|account)/);
};

test.describe("B2B portal", () => {
  test("a trade customer sees their own prices, quick-orders by SKU and places an order", async ({ page }) => {
    const ids = data();
    await signIn(page, ROSE);
    await expect(page).toHaveURL(/\/en\/b2b$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rose Salon LLC");
    // Their agreed price list (AED 640, 625 from 12), not the tier price or cost
    await expect(page.getByTestId("price-AMO-INT-100")).toHaveText("AED 640.00");
    await expect(page.getByText("12+ at AED 625.00")).toBeVisible();
    expect(await page.content()).not.toMatch(/"costAed"|>AED 400\.00</);

    // Quick order by SKU and by barcode, plus one wrong code
    await page.getByRole("link", { name: "Quick order" }).click();
    await page.getByLabel("SKU or barcode 1").fill("AMO-INT-100");
    await page.getByLabel("Qty 1").fill("6");
    await page.getByLabel("SKU or barcode 2").fill("6290000000017");
    await page.getByLabel("Qty 2").fill("6");
    await page.getByLabel("SKU or barcode 3").fill("NOT-A-SKU");
    await page.getByLabel("Qty 3").fill("1");
    await page.getByRole("button", { name: "Check lines" }).click();
    await expect(page.getByText("Unknown code: not on your catalogue")).toBeVisible();
    await page.getByRole("button", { name: "Add 2 lines to my order" }).click();

    // The order: 12 units reach the AED 625 break
    await expect(page).toHaveURL(/\/en\/b2b\/cart\?added=2/);
    await expect(page.getByText("AMO-INT-100 · AED 625.00")).toBeVisible();
    await expect(page.getByTestId("trade-total")).toHaveText("AED 7,875.00");
    await page.getByLabel("Your PO number").fill("RS-PO-501");
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByRole("status")).toContainText(/Order LUX-SO-\d{4}-\d{4} received\. Status: Confirmed\./);
    await expect(page.getByText("Customer PO: RS-PO-501")).toBeVisible();

    // Order again copies the lines back
    await page.getByRole("button", { name: "Order again" }).click();
    await expect(page).toHaveURL(/reordered=1/);
    await expect(page.getByText("1 line copied to your order.")).toBeVisible();
    await page.getByRole("button", { name: "Empty this order" }).click();

    // The stock is held in the one shared pool
    const m = await apiAs(MANAGER);
    const stock = (await m.get(`/inventory/stock/${ids.int100}`)) as { reserved: number };
    expect(stock.reserved).toBeGreaterThanOrEqual(12);
    await m.ctx.dispose();
  });

  test("another customer's invoice is not found, and a credit-limit refusal is explained", async ({ page }) => {
    const ids = data();
    await signIn(page, ROSE);
    await page.goto(`/en/b2b/invoices/${ids.cornerInvoice}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
    await expect(page.getByText(ids.cornerInvoiceNumber)).toHaveCount(0);

    // Corner Perfumes has AED 3,000 credit; 5 × AED 700 + VAT is over it
    await page.context().clearCookies();
    await signIn(page, CORNER);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Corner Perfumes");
    await page.goto(`/en/b2b/invoices/${ids.cornerInvoice}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Tax Invoice");
    await page.goto("/en/b2b");
    await page.getByLabel("Qty Amouage Interlude Man 100 ml").fill("5");
    await page.getByRole("button", { name: "Add Amouage Interlude Man 100 ml" }).click();
    await expect(page.getByRole("button", { name: "Add Amouage Interlude Man 100 ml" })).toHaveText("✓");
    await page.getByRole("link", { name: /Your order/ }).click();
    await page.getByRole("button", { name: "Place order" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "This order is over your credit limit" });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Credit limit AED 3,000.00");
    await expect(alert).toContainText("This order AED 3,675.00");

    // The price list downloads (through the web server, with the customer's own sign-in)
    const download = page.waitForEvent("download");
    await page.goto("/en/b2b");
    await page.getByRole("link", { name: "Download my price list (CSV for Excel)" }).click();
    expect((await download).suggestedFilename()).toMatch(/^luxora-price-list-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  test("the statement and a wrong-area visit", async ({ page }) => {
    await signIn(page, CORNER);
    await page.goto("/en/b2b/statement");
    await expect(page.getByTestId("closing")).toHaveText("AED 735.00");
    // A trade customer opening the ad-client portal is sent back to their own area
    await page.goto("/en/client");
    await expect(page).toHaveURL(/\/en\/b2b$/);
  });
});

test.describe("advertising client portal", () => {
  test("the client sees results and approves a design (changes need a comment)", async ({ page }) => {
    await signIn(page, NOOR);
    await expect(page).toHaveURL(/\/en\/client$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome, Noor Beauty Lounge");
    await expect(page.getByText("1 design waiting for your approval")).toBeVisible();
    await expect(page.getByText("AED 1,800.00").first()).toBeVisible(); // spend so far

    await page.getByRole("link", { name: "Review designs" }).click();
    await expect(page.getByRole("heading", { name: "Winter glow story" })).toBeVisible();
    await expect(page.getByText("تألقي طوال الشتاء")).toBeVisible();
    await page.getByRole("button", { name: "Request changes: Winter glow story" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Please tell us what to change." })).toBeVisible();
    await page.getByLabel("Your comments").fill("Lovely. Please use our gold logo.");
    await page.getByRole("button", { name: "Approve: Winter glow story" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Approved. Thank you." })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Lovely. Please use our gold logo.")).toBeVisible();

    await page.getByRole("link", { name: "Campaigns" }).click();
    await page.getByRole("link", { name: "Noor Beauty: Winter glow" }).click();
    await expect(page.getByText("Results by channel")).toBeVisible();
  });

  test("works in Arabic on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, NOOR, "ar");
    await expect(page).toHaveURL(/\/ar\/client$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("مرحبًا Noor Beauty Lounge");
    await expectNoSidewaysScroll(page);
    await page.goto("/ar/client/designs");
    await expectNoSidewaysScroll(page);
  });
});

test.describe("portals on a phone (390 px)", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("trade pages never scroll sideways", async ({ page }) => {
    await signIn(page, ROSE);
    for (const path of ["/en/b2b", "/en/b2b/quick-order", "/en/b2b/cart", "/en/b2b/orders", "/ar/b2b", "/ar/b2b/statement"]) {
      await page.goto(path);
      await expectNoSidewaysScroll(page);
    }
  });
});
