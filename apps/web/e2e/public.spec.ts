import { apiAs, data, expect, MANAGER, test } from "./fixtures";

test.describe("campaign pages", () => {
  test("a landing page enquiry becomes a CRM lead with the campaign's UTM tags", async ({ page }) => {
    const company = `Desert Bloom Salon ${Date.now()}`;
    await page.goto("/en/lp/trade-winter?utm_source=instagram&utm_medium=paid_social&utm_campaign=trade-winter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trade prices for UAE salons");
    await page.getByRole("link", { name: "Ask for the price list" }).click();
    // Required fields are checked by the API and explained
    await page.getByRole("button", { name: "Send my request" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Please fill in all required fields." })).toBeVisible();
    await page.getByLabel("Business name").fill(company);
    await page.getByRole("textbox", { name: "Email", exact: true }).fill("owner@desertbloom.ae");
    await page.getByLabel("Mobile").fill("+971 50 222 3344");
    await page.getByLabel("Brands you are interested in").fill("Initio, Amouage");
    await page.getByRole("button", { name: "Send my request" }).click();
    await expect(page.getByRole("status")).toHaveText("Thank you. Our trade team will send the price list today.");

    const m = await apiAs(MANAGER);
    const leads = (await m.get(`/crm/leads?q=${encodeURIComponent(company)}`)) as { items: { companyName: string; utmSource: string; utmCampaign: string; email: string; interestedBrands: string[] }[] };
    expect(leads.items[0]).toMatchObject({ companyName: company, email: "owner@desertbloom.ae", utmSource: "instagram", utmCampaign: "trade-winter", interestedBrands: ["Initio", "Amouage"] });
    await m.ctx.dispose();
  });

  test("an unknown landing page is not found", async ({ page }) => {
    const res = await page.goto("/en/lp/no-such-page");
    expect(res?.status()).toBe(404);
  });

  test("a /go/ link counts the click and lands on the shop with its UTM tags", async ({ page }) => {
    const { goCode } = data();
    await page.goto(`/go/${goCode}`);
    await expect(page).toHaveURL(/\/en\/shop\?utm_source=instagram&utm_medium=paid_social&utm_campaign=[a-z0-9-]+&utm_content=story-1$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The collection");
    // A code that doesn't exist goes home
    await page.goto("/go/zzzzzz");
    await expect(page).toHaveURL(/\/en$/);
  });

  test("unsubscribe from marketing messages", async ({ page }) => {
    await page.goto("/en/unsubscribe?channel=whatsapp&address=%2B971501234567");
    await expect(page.getByLabel("WhatsApp")).toBeChecked();
    await expect(page.getByLabel("Email address or phone number")).toHaveValue("+971501234567");
    await page.getByRole("button", { name: "Unsubscribe" }).click();
    await expect(page.getByRole("status")).toHaveText("Done. You will not receive these messages any more.");
  });
});
