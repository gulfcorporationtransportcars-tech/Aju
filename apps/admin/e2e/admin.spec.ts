import { expect, test } from "@playwright/test";

const asManager = { storageState: "e2e/.auth/manager.json" };
const asSales = { storageState: "e2e/.auth/sales.json" };

test.describe("signing in", () => {
  test("a wrong password shows a clear message", async ({ page }) => {
    await page.goto("/en");
    await expect(page).toHaveURL(/\/en\/login/);
    await page.getByLabel("Email").fill("althaf@luxora.ae");
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText("The email or password is not correct.");
  });

  test("tokens are kept in httpOnly cookies, out of reach of page scripts", async ({ browser }) => {
    const ctx = await browser.newContext(asManager);
    const cookies = await ctx.cookies();
    expect(cookies.filter((c) => c.name.startsWith("lx_")).every((c) => c.httpOnly)).toBe(true);
    const page = await ctx.newPage();
    await page.goto("/en");
    expect(await page.evaluate(() => document.cookie)).not.toContain("lx_");
    await ctx.close();
  });
});

test.describe("the Manager dashboard", () => {
  test.use(asManager);

  test("shows today's sale, stock, licence alert and the request waiting", async ({ page }) => {
    await page.goto("/en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Good day, Althaf");
    const salesToday = page.locator("div", { has: page.getByText("Sales today", { exact: true }) }).last();
    await expect(salesToday).toContainText("AED 9,750");
    await expect(salesToday).toContainText("1 invoice");
    await expect(page.getByText("Gross profit on goods").locator("..")).toContainText("AED 3,750");
    await expect(page.getByText("Stock value (at cost)").locator("..")).toContainText("AED 2,000");
    await expect(page.getByText("1 item low")).toBeVisible();
    await expect(page.getByText(/SHAMS trade licence.* expired \d+ days ago/i).first()).toBeVisible();
    const waiting = page.locator("section", { has: page.getByRole("heading", { name: "Waiting for your approval" }) });
    await expect(waiting).toContainText("Corner Perfumes");
    await expect(page.getByRole("link", { name: /Approvals\s*1/ }).first()).toBeVisible();
    const brands = page.locator("section", { has: page.getByRole("heading", { name: "Sales by brand" }) });
    await expect(brands).toContainText("Amouage");
    await expect(brands).toContainText("100%");
    await expect(page.getByText("Advertising agency")).toBeVisible();
  });

  test("switches to Arabic, right to left, with Arabic wording", async ({ page }) => {
    await page.goto("/en");
    await page.getByRole("link", { name: "العربية" }).click();
    await expect(page).toHaveURL(/\/ar$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("يومك سعيد");
    await expect(page.getByText("9,750 د.إ").first()).toBeVisible();
    await expect(page.getByText(/انتهت صلاحية .* منذ/).first()).toBeVisible();
    // The menu sits on the right in Arabic
    const nav = await page.locator("aside").boundingBox();
    expect(nav!.x).toBeGreaterThan(page.viewportSize()!.width / 2);
  });

  test("screens of later parts say when they arrive", async ({ page }) => {
    await page.goto("/en/marketing/campaigns");
    await expect(page.getByText("Coming in the next part")).toBeVisible();
    await expect(page.getByText(/built in Step 5/)).toBeVisible();
  });
});

test.describe("approvals", () => {
  test.use(asManager);

  test("the Manager must give a reason to reject, then approves with a note", async ({ page }) => {
    await page.goto("/en/approvals");
    await page.getByRole("link", { name: /Corner Perfumes/ }).click();
    await expect(page.getByText("AED 20,000.00")).toBeVisible();
    await expect(page.getByText("Sara Sales")).toBeVisible();

    await page.getByRole("button", { name: "Reject" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText("Please add a note saying why you reject this.");

    await page.getByLabel("Note (optional)").fill("Trade references checked.");
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page).toHaveURL(/\/en\/approvals\?decided=1/);
    await expect(page.getByRole("status")).toContainText("Decision saved.");
    await expect(page.getByText("No requests here.")).toBeVisible();

    await page.getByRole("link", { name: "All", exact: true }).click();
    const row = page.getByRole("link", { name: /Corner Perfumes/ });
    await expect(row).toContainText("Approved");
    await row.click();
    await expect(page.getByText("Trade references checked.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  });

  test("the Manager can hand approvals to someone while travelling", async ({ page }) => {
    await page.goto("/en/approvals/delegation");
    await page.getByLabel("Hand approvals to").selectOption({ label: "Sara Sales" });
    const until = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    await page.getByLabel("Until").fill(until);
    await page.getByLabel("Reason").fill("Business trip to Paris");
    await page.getByRole("button", { name: "Delegate" }).click();
    await expect(page.getByRole("status")).toContainText("Delegation saved.");
    await expect(page.getByText("Althaf Najeeb → Sara Sales")).toBeVisible();
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  });
});

test.describe("other staff", () => {
  test.use(asSales);

  test("see only their own menu and home page, not the Manager's figures", async ({ page }) => {
    await page.goto("/en");
    await expect(page.getByText("My requests waiting for a decision")).toBeVisible();
    await expect(page.getByText("Sales today")).toHaveCount(0);
    const menu = page.locator("aside");
    await expect(menu.getByRole("link", { name: "Sales" })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Finance" })).toHaveCount(0);
    await page.goto("/en/finance");
    await expect(page.getByText("This page doesn't exist.")).toBeVisible();
  });

  test("hear back about their requests", async ({ page }) => {
    await page.goto("/en/notifications");
    await expect(page.getByText(/approved/i).first()).toBeVisible();
    const before = await page.getByRole("button", { name: "Mark as read" }).count();
    await page.getByRole("button", { name: "Mark as read" }).first().click();
    await expect(page.getByRole("button", { name: "Mark as read" })).toHaveCount(before - 1);
  });
});

test.describe("on a phone", () => {
  test.use({ ...asManager, viewport: { width: 390, height: 844 } });

  test("the menu opens as a drawer and the page has no sideways scroll", async ({ page }) => {
    await page.goto("/en");
    await expect(page.locator("aside")).toBeHidden();
    await page.getByRole("button", { name: "Menu" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await drawer.getByRole("link", { name: "Approvals" }).click();
    await expect(page).toHaveURL(/\/en\/approvals/);
    await expect(drawer).toBeHidden();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("sessions", () => {
  test("an expired access token is renewed quietly from the refresh token", async ({ browser }) => {
    const ctx = await browser.newContext(asManager);
    await ctx.clearCookies({ name: "lx_at" });
    const page = await ctx.newPage();
    await page.goto("/en/approvals");
    await expect(page).toHaveURL(/\/en\/approvals$/);
    await expect(page.getByRole("heading", { level: 1, name: "Approvals" })).toBeVisible();
    expect((await ctx.cookies()).some((c) => c.name === "lx_at")).toBe(true);
    await ctx.close();
  });

  test("signing out ends the session", async ({ page }) => {
    await page.goto("/en/login");
    await page.getByLabel("Email").fill("store@luxora.ae");
    await page.getByLabel("Password").fill("Staff-Pass-2026!");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Good day, Wasim/ })).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/en\/login$/);
    await page.goto("/en");
    await expect(page).toHaveURL(/\/en\/login/);
  });
});
