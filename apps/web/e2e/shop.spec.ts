import { apiAs, CORNER, data, expect, expectNoSidewaysScroll, MANAGER, MANAGER as STAFF, test } from "./fixtures";

const stockOf = async (variantId: string) => {
  const m = await apiAs(MANAGER);
  const s = (await m.get(`/inventory/stock/${variantId}`)) as { onHand: number; reserved: number };
  await m.ctx.dispose();
  return s;
};

test.describe("the shop", () => {
  test("a shopper signs up, buys with a coupon and cash on delivery, and sees the order in their account", async ({ page }) => {
    const ids = data();
    const before = await stockOf(ids.ofg90);
    const email = `layla.${Date.now()}@example.ae`;

    // Sign up
    await page.goto("/en/account/signup");
    await page.getByLabel("First name").fill("Layla");
    await page.getByLabel("Last name").fill("Haddad");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password").fill("Layla-Pass-2026!");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/en\/account$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hello, Layla");

    // Browse: home → shop → filter by brand → product
    await page.goto("/en");
    await page.getByRole("link", { name: "Discover the collection" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The collection");
    await expect(page.getByText("3 perfumes")).toBeVisible();
    await page.goto("/en/shop?brand=initio");
    await expect(page.getByText("1 perfume", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /Oud for Greatness/ }).first().click();
    await expect(page).toHaveURL(/\/en\/product\/oud-for-greatness$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Oud for Greatness");
    await expect(page.getByText("Top", { exact: true })).toBeVisible();
    await expect(page.getByText("Oud · Bergamot")).toBeVisible();
    // Cost and wholesale prices never reach the page
    const html = await page.content();
    expect(html).not.toMatch(/costAed|wholesale[ABC]Aed|minSellingPrice|AED 566/);

    // Choose 90 ml (the price follows), two bottles, add to bag
    await page.getByText("90 ml", { exact: true }).click();
    await expect(page.getByTestId("price")).toHaveText("AED 1,350");
    await page.getByLabel("Quantity").selectOption("2");
    await page.getByRole("button", { name: "Add to bag" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Added to your bag." })).toBeVisible();
    await expect(page.getByTestId("bag-link")).toHaveAccessibleName("Bag, 2 items");

    // Bag: coupon
    await page.getByTestId("bag-link").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your bag");
    await page.getByLabel("Promo code").fill("NOPE");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "We don't recognise this code." })).toBeVisible();
    await page.getByLabel("Promo code").fill("welcome10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Discount (WELCOME10)")).toBeVisible();
    await expect(page.getByTestId("total")).toHaveText("AED 2,430.00");

    // Checkout: the account fills the name and email
    await page.getByRole("link", { name: "Checkout" }).click();
    await expect(page.getByLabel("First name")).toHaveValue("Layla");
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(email);
    await page.getByLabel("Mobile number").fill("+971 50 765 4321");
    await page.getByLabel("Building and street").fill("Villa 7, Street 12");
    await page.getByLabel("Area").fill("Al Barsha");
    await page.getByLabel("City").fill("Dubai");
    await page.getByLabel("Emirate").selectOption("Dubai");
    await page.getByLabel("Cash on delivery").check();
    await page.getByLabel("Gift wrap this order (free)").check();
    await page.getByLabel("Gift message").fill("Happy National Day");
    await page.getByRole("button", { name: "Place order" }).click();

    // Confirmation
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thank you");
    const confirmation = await page.getByTestId("confirmation").innerText();
    const number = confirmation.match(/LUX-WEB-\d{4}-\d{4}/)![0];
    await expect(page.getByText("Please have AED 2,430.00 ready when your order arrives.")).toBeVisible();
    await expect(page.getByText("Gift wrapped")).toBeVisible();
    await expect(page.getByTestId("bag-link")).toHaveAccessibleName("Bag, empty");

    // In the account, and the stock is held for it
    await page.goto("/en/account");
    await expect(page.getByRole("link", { name: new RegExp(number) })).toBeVisible();
    await page.getByRole("link", { name: new RegExp(number) }).click();
    await expect(page.getByText("Happy National Day")).toBeVisible();
    const after = await stockOf(ids.ofg90);
    expect(after.reserved - before.reserved).toBe(2);
    expect(after.onHand).toBe(before.onHand);
  });

  test("a guest pays by card on the test gateway", async ({ page }) => {
    await page.goto("/en/product/rose-bloom");
    await page.getByRole("button", { name: "Add to bag" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Added to your bag." })).toBeVisible();
    await page.goto("/en/checkout");
    await page.getByLabel("First name").fill("Sara");
    await page.getByLabel("Email", { exact: true }).fill("sara.guest@example.ae");
    await page.getByLabel("Mobile number").fill("+971 55 111 2233");
    await page.getByLabel("Building and street").fill("Tower 3, Flat 1204");
    await page.getByLabel("City").fill("Abu Dhabi");
    await page.getByLabel("Emirate").selectOption("Abu Dhabi");
    await page.getByLabel("Pay online by card").check();
    await page.getByRole("button", { name: "Place order" }).click();

    await expect(page).toHaveURL(/\/en\/checkout\/pay\?ref=mock_/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Test payment");
    // AED 395: over AED 300, so delivery is free
    await page.getByRole("button", { name: "Pay AED 395.00" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Thank you");
    await expect(page.getByText("Payment received. Thank you.")).toBeVisible();
  });

  test("Arabic: the shop reads right to left, in Arabic", async ({ page }) => {
    await page.goto("/ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("فنّ العطور الفاخرة");
    await page.goto("/ar/product/oud-for-greatness");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("عود فور غريتنس");
    await expect(page.getByTestId("price")).toContainText("د.إ");
    await expect(page.getByText("عود · برغموت")).toBeVisible();
    await expect(page.getByRole("button", { name: "أضف إلى الحقيبة" })).toBeVisible();
    // The language link keeps the page
    await page.getByRole("link", { name: "English" }).first().click();
    await expect(page).toHaveURL(/\/en\/product\/oud-for-greatness$/);
  });

  test("search engines get metadata, product data, hreflang, a sitemap and robots rules", async ({ page, request }) => {
    await page.goto("/en/product/oud-for-greatness");
    await expect(page).toHaveTitle(/Initio Oud for Greatness · LUXORA/);
    await expect(page.locator('link[rel="alternate"][hreflang="ar"]')).toHaveAttribute("href", "http://localhost:3200/ar/product/oud-for-greatness");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "http://localhost:3200/en/product/oud-for-greatness");
    const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!);
    expect(ld).toMatchObject({ "@type": "Product", brand: { name: "Initio" } });
    expect(ld.offers).toEqual(expect.arrayContaining([expect.objectContaining({ sku: "INI-OFG-90", price: "1350.00", priceCurrency: "AED", gtin: "3700578502605" })]));
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain("Disallow: /en/b2b");
    expect(robots).toContain("Sitemap: http://localhost:3200/sitemap.xml");
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).toContain("<loc>http://localhost:3200/en</loc>");
  });

  test("tokens stay in httpOnly cookies and staff are sent to the staff panel", async ({ page, context }) => {
    await page.goto("/en/login");
    await page.getByLabel("Email", { exact: true }).fill(STAFF.email);
    await page.getByLabel("Password").fill(STAFF.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "LUXORA staff sign in on the staff panel" })).toBeVisible();
    expect((await context.cookies()).some((c) => c.name === "lxw_at")).toBe(false);

    await page.getByLabel("Password").fill("wrong-password-1");
    await page.getByLabel("Email", { exact: true }).fill("nobody@example.ae");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "The email or password is not correct." })).toBeVisible();
  });

  test("signing in never sends anyone off-site, and keeps tokens away from page scripts", async ({ page, context }) => {
    await page.goto("/en/login?next=//evil.example.com/steal");
    await page.getByLabel("Email", { exact: true }).fill(CORNER.email);
    await page.getByLabel("Password").fill(CORNER.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("http://localhost:3200/en/b2b");
    const cookies = (await context.cookies()).filter((c) => c.name.startsWith("lxw_"));
    expect(cookies.length).toBeGreaterThan(0);
    expect(cookies.every((c) => c.httpOnly)).toBe(true);
    expect(await page.evaluate(() => document.cookie)).not.toContain("lxw_");
  });
});

test.describe("phones (390 px)", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  for (const path of ["/en", "/ar", "/en/shop", "/ar/shop?gender=MEN", "/en/brands", "/en/product/oud-for-greatness", "/ar/product/oud-for-greatness", "/en/cart", "/en/login", "/ar/account/signup", "/en/lp/trade-winter", "/ar/unsubscribe"]) {
    test(`${path} never scrolls sideways`, async ({ page }) => {
      await page.goto(path);
      await expectNoSidewaysScroll(page);
    });
  }

  test("the menu opens on a phone", async ({ page }) => {
    await page.goto("/en");
    await page.getByLabel("Menu").click();
    await expect(page.getByRole("link", { name: "For her" }).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
