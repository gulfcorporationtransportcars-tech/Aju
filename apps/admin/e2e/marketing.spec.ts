import { expect, type Page, request, test } from "@playwright/test";
import { API, MANAGER } from "./constants";

/**
 * LUXORA's own advertising (8A) with the UAE compliance check (8C), driven through the
 * screens: a campaign fails the check, the problems are fixed, it passes, is approved and
 * goes live; then designs, AI copy, spend, a landing page lead, coupons and an influencer.
 */
test.use({ storageState: "e2e/.auth/manager.json" });
test.describe.configure({ mode: "serial" });

const field = (page: Page, name: string) => page.locator(`[name="${name}"]`);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
let campaignUrl = "";

/** Direct API calls for things that have no screen of their own here (e.g. the public form). */
async function apiAs() {
  const ctx = await request.newContext();
  const token = (await (await ctx.post(`${API}/auth/login`, { data: MANAGER })).json()).accessToken as string;
  return { ctx, get: (p: string) => ctx.get(`${API}${p}`, { headers: { Authorization: `Bearer ${token}` } }), post: (p: string, data: unknown) => ctx.post(`${API}${p}`, { headers: { Authorization: `Bearer ${token}` }, data }) };
}

test("a new campaign fails the compliance check and says exactly why", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/en/marketing/campaigns/new");
  await page.getByLabel("Name", { exact: true }).fill("National Day: Amouage Interlude");
  await page.getByLabel("Season").selectOption("NATIONAL_DAY");
  await field(page, "startDate").fill(inDays(0));
  await field(page, "endDate").fill(inDays(20));
  await page.getByLabel("Budget", { exact: true }).fill("5000");
  await page.getByRole("checkbox", { name: "Amouage", exact: true }).check();
  await page.getByRole("checkbox", { name: /Amouage Interlude Man/ }).check();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("National Day: Amouage Interlude");
  campaignUrl = page.url();

  await page.getByLabel("I confirm the prices and offers are correct").check();
  await page.getByLabel("I have checked the Arabic copy").check();
  await button(page, "Run the check").click();
  const check = page.locator("section", { has: page.getByRole("heading", { name: "UAE compliance check" }) });
  await expect(check.getByText("To fix before approval:")).toBeVisible();
  await expect(check.getByText("No permission to use these brands in ads: Amouage")).toBeVisible();
  await expect(check.getByText(/No supplier invoice on file/)).toBeVisible();
  await expect(check.getByText("Upload LUXORA's Media Council licence to the document vault")).toBeVisible();
  await expect(check.getByText("Needs fixing")).toHaveCount(3);
  await expect(check.getByText("Passed", { exact: true })).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Send for approval" })).toHaveCount(0);
});

test("fixing the three problems lets it pass, then the Manager approves and it goes live", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  // 1. Logo permission, on the brand
  await page.goto("/en/catalogue/brands");
  await page.getByText("Edit: Amouage").click();
  const brandForm = page.locator("details", { hasText: "Edit: Amouage" });
  await brandForm.getByRole("checkbox", { name: "Logo permission for ads" }).check();
  await brandForm.getByRole("button", { name: "Save" }).click();
  await expect(brandForm.getByRole("status")).toContainText("Saved.");
  // 2. Supplier invoice for the batch (attached by the stock team; done through the API here)
  const api = await apiAs();
  const stock = await (await api.get("/inventory/stock?q=AMO-INT-100")).json();
  const levels = await (await api.get(`/inventory/stock/${stock.items[0].id}`)).json();
  expect((await api.post("/documents", { type: "SUPPLIER_INVOICE", title: "Amouage invoice INT-01", batchId: levels.levels[0].batchId, fileUrl: "https://files.luxora.ae/inv/amouage.pdf" })).ok()).toBeTruthy();
  await api.ctx.dispose();
  // 3. LUXORA's Media Council licence, in the document vault
  await page.goto("/en/company/documents/new");
  await page.getByLabel("Type", { exact: true }).selectOption("MEDIA_COUNCIL_LICENCE");
  await page.getByLabel("Title").fill("UAE Media Council licence");
  await page.getByLabel("Number", { exact: true }).fill("MC-2026-1188");
  await page.getByLabel("Expires", { exact: true }).fill(inDays(365));
  await page.getByLabel("File link").fill("https://files.luxora.ae/licences/media.pdf");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("UAE Media Council licence");

  await page.goto(campaignUrl);
  await page.getByLabel("I confirm the prices and offers are correct").check();
  await page.getByLabel("I have checked the Arabic copy").check();
  await button(page, "Run the check").click();
  await expect(page.getByText("All checks passed. Send it to the Manager for approval.")).toBeVisible();
  await expect(page.getByText("Needs fixing")).toHaveCount(0);

  await button(page, "Send for approval").click(); // the Manager is the approver, so it is approved at once
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
  await button(page, "Launch").click();
  await expect(page.getByText("Live", { exact: true }).first()).toBeVisible();
  await expect(page.locator('[aria-current="step"]')).toHaveText("Live");
});

test("the AI assistant drafts English and Arabic copy that starts a design", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/en/marketing/creatives/ai-copy");
  await page.getByLabel("Tone").selectOption("NATIONAL_DAY");
  await page.getByLabel("Product").selectOption({ label: "Amouage Interlude Man EDP" });
  await page.getByLabel("Offer (optional)").fill("15% off with code UAE55");
  await page.getByRole("button", { name: "Write drafts" }).click();
  await expect(page.locator('[lang="en"]').first()).toContainText("Amouage Interlude Man");
  await expect(page.locator('[lang="en"]').first()).toContainText("15% off with code UAE55");
  await expect(page.locator('[lang="ar"]').first()).toBeVisible();
  await page.getByRole("link", { name: "Use this" }).first().click();
  await expect(page).toHaveURL(/creatives\/new/);
  await expect(page.getByLabel("Headline (Arabic)")).not.toHaveValue("");
  await expect(page.getByRole("checkbox", { name: "Written with the AI assistant" })).toBeChecked();

  const campaign = await page.getByLabel("Campaign").locator("option", { hasText: "National Day: Amouage Interlude" }).getAttribute("value");
  await page.getByLabel("Campaign").selectOption(campaign!);
  await page.getByLabel("Title").fill("Interlude hero");
  await field(page, "assets.0.url").fill("https://cdn.luxora.ae/c/interlude.jpg");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Interlude hero · v1");
  await button(page, "Send for review").click();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
});

test("ad spend and results show on the campaign", async ({ page }) => {
  await page.goto(campaignUrl);
  await page.getByText("+ Record spend").click();
  const spend = page.locator("section", { has: page.getByRole("heading", { name: "Ad spend" }) });
  await spend.getByLabel("Channel").selectOption("INSTAGRAM");
  await field(page, "amountAed").fill("1200");
  await spend.getByLabel("Reference").fill("META-INV-1");
  await spend.getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("AED 1,200", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/of AED 5,000 \(24%\)/)).toBeVisible();

  await page.getByText("Import results from Meta, TikTok or Google (CSV)").click();
  await page.getByLabel("CSV file contents").fill(`Date,Channel,Impressions,Link clicks,Leads,Amount spent (AED)\n${inDays(0)},Instagram,"40,000",800,12,1200`);
  await page.getByRole("button", { name: "Import" }).click();
  const byChannel = page.locator("section", { has: page.getByRole("heading", { name: "Results by channel" }) });
  await expect(byChannel.getByRole("cell", { name: "40,000" })).toBeVisible();
  await expect(byChannel.getByRole("cell", { name: "2.00%" })).toBeVisible(); // 800 / 40,000
});

test("a landing page turns a visitor's enquiry into a lead for the campaign", async ({ page }) => {
  await page.goto("/en/marketing/landing-pages/new");
  await page.getByLabel("Title").fill("National Day trade prices");
  await page.getByLabel("Web address").fill("national-day-trade");
  const campaign = await page.getByLabel("Campaign").locator("option", { hasText: "National Day: Amouage Interlude" }).getAttribute("value");
  await page.getByLabel("Campaign").selectOption(campaign!);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("National Day trade prices");
  await expect(page.getByText("Trade prices for UAE retailers")).toBeVisible(); // preview
  await button(page, "Publish").click();
  await expect(page.getByText("Published", { exact: true }).first()).toBeVisible();

  const visitor = await request.newContext();
  expect((await visitor.get(`${API}/public/lp/national-day-trade`)).ok()).toBeTruthy();
  const sent = await visitor.post(`${API}/public/lp/national-day-trade/submit`, { data: { data: { businessName: "Al Ain Fragrance House", contactName: "Omar", phone: "+971501112233" }, utmSource: "instagram" } });
  expect(sent.status()).toBe(201);
  await visitor.dispose();

  await page.reload();
  await expect(page.getByRole("cell", { name: "Al Ain Fragrance House" })).toBeVisible();
  await expect(page.getByText("Leads", { exact: true }).first().locator("..")).toContainText("1");
  await page.goto("/en/crm/leads");
  await expect(page.getByRole("cell", { name: "Al Ain Fragrance House" })).toBeVisible();
});

test("offers: make a coupon and check it as checkout would", async ({ page }) => {
  await page.goto("/en/marketing/promotions");
  const form = page.locator("section", { has: page.getByRole("heading", { name: "New offer" }) });
  await form.getByLabel("Name", { exact: true }).fill("National Day 15%");
  await form.getByLabel("Type", { exact: true }).selectOption("PERCENT_OFF");
  await form.getByLabel("Value").fill("15");
  await form.getByLabel("Minimum order").fill("500");
  await form.getByLabel("Starts").fill(inDays(0));
  await form.getByLabel("Ends").fill(inDays(10));
  await form.getByRole("button", { name: "Create" }).click();
  const offer = page.locator("section", { has: page.getByRole("heading", { name: "National Day 15%" }) });
  await expect(offer.getByText("Running", { exact: true })).toBeVisible();
  await offer.getByText("+ Make coupon codes").click();
  await offer.getByLabel("One code").fill("UAE55");
  await offer.getByRole("button", { name: "Make codes" }).click();
  await expect(offer.getByRole("status")).toContainText("UAE55");

  const checker = page.locator("section", { has: page.getByRole("heading", { name: "Check a code" }) });
  await checker.getByLabel("Code").fill("uae55");
  await checker.getByLabel("Order (AED)").fill("1150");
  await checker.getByRole("button", { name: "Check" }).click();
  await expect(checker.getByRole("status")).toHaveText(/AED 172.50 off, pay AED 977.50/);
  await checker.getByLabel("Order (AED)").fill("400");
  await checker.getByRole("button", { name: "Check" }).click();
  await expect(checker.getByRole("status")).toHaveText(/Minimum order is AED 500.00/);
});

test("influencers: no permit, no booking; with a permit the deal is approved", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/en/marketing/influencers/new");
  await page.getByLabel("Name", { exact: true }).fill("Dubai Scent Diaries");
  await field(page, "profiles.0.handle").fill("@dubaiscentdiaries");
  await field(page, "profiles.0.followers").fill("85000");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dubai Scent Diaries");
  await expect(page.getByText(/can't be booked for paid promotion/)).toBeVisible();

  await page.getByText("+ Propose a deal").click();
  const campaign = await page.getByLabel("Campaign").locator("option", { hasText: "National Day: Amouage Interlude" }).getAttribute("value");
  await page.getByLabel("Campaign").selectOption(campaign!);
  await page.getByLabel("Fee").fill("1500");
  await page.getByRole("button", { name: "Propose" }).click();
  await button(page, "Send for approval").click();
  await expect(page.getByRole("alert").filter({ hasText: "Media Council permit" })).toBeVisible();

  await page.getByLabel("Media Council permit no.").fill("UAE-ADV-55821");
  await page.getByLabel("Permit expiry").fill(inDays(200));
  await page.locator("section", { has: page.getByRole("heading", { name: "Edit influencer" }) }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Permit UAE-ADV-55821/)).toBeVisible();
  await button(page, "Send for approval").click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
});

test("the calendar shows the month with UAE seasons, in Arabic too", async ({ page }) => {
  await page.goto("/en/marketing/calendar?month=2026-12");
  await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
  await expect(page.getByText("National Day").first()).toBeVisible();
  await page.goto("/ar/marketing/calendar?month=2026-12");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByText("عيد الاتحاد").first()).toBeVisible();
});

test("ad results rank campaigns by return on ad spend", async ({ page }) => {
  await page.goto("/en/marketing/analytics");
  await expect(page.getByRole("cell", { name: "National Day: Amouage Interlude" })).toBeVisible();
  await expect(page.getByText("AED 1,200", { exact: true }).first()).toBeVisible();
});

test.describe("advertising screens on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  for (const path of ["/en/marketing/campaigns/new", "/en/marketing/calendar", "/ar/marketing/landing-pages/new", "/en/marketing/creatives/ai-copy"]) {
    test(`${path} has no sideways scroll`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});
