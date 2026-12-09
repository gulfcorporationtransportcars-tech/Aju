import { expect, type Page, request, test } from "@playwright/test";
import { API } from "./constants";

/**
 * Agency clients (8B) and PDFs, driven through the screens: a new client, a proposal the
 * Manager sends, the client accepting and signing in their portal (via the API here; the
 * portal is the web app), the Manager signing, a media budget with money received, the
 * monthly invoice, a report, and real PDFs of the contract and the invoice.
 */
test.use({ storageState: "e2e/.auth/manager.json" });
test.describe.configure({ mode: "serial" });

const field = (page: Page, name: string) => page.locator(`[name="${name}"]`);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const CLIENT = { email: "owner@noor-e2e.ae", password: "Client-Pass-2026!" };
let clientUrl = "";

async function login(creds: { email: string; password: string }) {
  const ctx = await request.newContext();
  const token = (await (await ctx.post(`${API}/auth/login`, { data: creds })).json()).accessToken as string;
  const h = { Authorization: `Bearer ${token}` };
  return { get: (p: string) => ctx.get(`${API}${p}`, { headers: h }), post: (p: string, data: unknown = {}) => ctx.post(`${API}${p}`, { headers: h, data }) };
}

test("a new agency client gets a portal login", async ({ page }) => {
  await page.goto("/en/agency/new");
  await page.getByLabel("Company", { exact: true }).fill("Noor Beauty Lounge");
  await page.getByLabel("Industry").fill("salon");
  await page.getByLabel("TRN").fill("100223344556677");
  await page.getByLabel("Emirate").selectOption("Dubai");
  await button(page, "Create").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Noor Beauty Lounge");
  clientUrl = page.url();

  const login = page.locator("details", { hasText: "New portal login" });
  await login.getByText("+ New portal login").click();
  await login.getByLabel("Full name").fill("Noor Owner");
  await login.getByLabel("Email").fill(CLIENT.email);
  await login.getByLabel("Password").fill(CLIENT.password);
  await button(page, "Create login").click();
  await expect(page.getByRole("cell", { name: CLIENT.email })).toBeVisible();
});

test("proposal: the Manager sends it, the client accepts and signs, LUXORA signs", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto(clientUrl);
  await page.getByRole("link", { name: "+ New proposal" }).click();
  await page.getByLabel("Brief").fill("Grow salon bookings during DSF with Instagram and a store banner.");
  await field(page, "items.0.packageId").selectOption({ index: 1 });
  await field(page, "items.0.quantity").fill("1");
  await button(page, "Create").click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/PRP|Proposal/);
  await button(page, "Send for approval").click(); // the Manager is the approver: approved and sent at once
  await expect(page.getByText("Sent").first()).toBeVisible();

  const client = await login(CLIENT);
  const proposals = await (await client.get("/portal/client/proposals")).json();
  expect(proposals).toHaveLength(1);
  const contract = await (await client.post(`/portal/client/proposals/${proposals[0].id}/accept`)).json();
  expect((await client.post(`/portal/client/contracts/${contract.id}/sign`)).status()).toBe(200);

  await page.goto(clientUrl);
  await expect(page.getByText(`✓ client · … LUXORA`)).toBeVisible();
  await button(page, "Sign for LUXORA").click();
  await expect(page.getByText("✓ client · ✓ LUXORA")).toBeVisible();
  await expect(page.getByText("Active").first()).toBeVisible();
});

test("a media budget gets money in, then the monthly invoice is raised", async ({ page }) => {
  await page.goto(clientUrl);
  await page.getByText("+ New media budget").click();
  await page.getByLabel("Name", { exact: true }).fill("DSF Meta budget");
  await page.getByLabel("Planned amount").fill("10000");
  await button(page, "Create").click();
  await page.getByRole("link", { name: "DSF Meta budget" }).click();
  await page.getByText("+ Record money received").click();
  const topUp = page.locator("form", { has: button(page, "Record") });
  await topUp.getByLabel("Amount (AED)").fill("10000");
  await topUp.getByLabel("Bank account").selectOption({ index: 1 });
  await topUp.getByLabel("Reference").fill("NOOR-TT-01");
  await button(page, "Record").click();
  await expect(page.getByText("NOOR-TT-01")).toBeVisible();

  await page.goto(clientUrl);
  await page.getByText(/Monthly invoice ·/).click();
  await button(page, "Create tax invoice").click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/INV/);
  await expect(page.getByText("PDF").first()).toBeVisible();
});

test("PDFs: the invoice and the contract download as real PDF files", async ({ page }) => {
  await page.goto("/en/sales/invoices");
  const href = await page.getByRole("link", { name: /INV/ }).first().getAttribute("href");
  const invoiceId = href!.split("/").pop();
  const inv = await page.request.get(`/api/files/pdf/invoice/${invoiceId}?lang=en`);
  expect(inv.status()).toBe(200);
  expect(inv.headers()["content-type"]).toContain("application/pdf");
  expect((await inv.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await page.goto(clientUrl);
  const contract = await page.getByRole("link", { name: "PDF" }).first().getAttribute("href");
  const pdf = await page.request.get(contract!.replace("lang=en", "lang=ar"));
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  expect((await page.request.get("/api/files/pdf/nothing/abc")).status()).toBe(404);
});

test("a monthly report is prepared and sent to the client's portal", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await page.goto("/en/agency/reports");
  await page.getByLabel("Client").selectOption({ index: 1 });
  await page.getByLabel("Recommendations").fill("Shift 20% of budget to Reels.");
  await button(page, "Prepare").click();
  await button(page, "Send to client").first().click();
  await expect(page.getByText("Sent").first()).toBeVisible();
  const client = await login(CLIENT);
  expect(await (await client.get("/portal/client/reports")).json()).toHaveLength(1);
});
