import { expect, request, test as setup } from "@playwright/test";

export const API = "http://localhost:4100/api/v1";
export const MANAGER = { email: "althaf@luxora.ae", password: "Manager-Pass-2026" };
export const SALES = { email: "sales@luxora.ae", password: "Staff-Pass-2026!" };

/** Sample business data, entered through the API: one sale and one request for the Manager. */
setup("sample data", async () => {
  const ctx = await request.newContext();
  const token = async (u: { email: string; password: string }) => (await (await ctx.post(`${API}/auth/login`, { data: u })).json()).accessToken as string;
  const call = (t: string) => async (method: "get" | "post", path: string, data?: unknown) => {
    const res = await ctx[method](`${API}${path}`, { headers: { Authorization: `Bearer ${t}` }, data });
    expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBeTruthy();
    return res.json();
  };
  const m = call(await token(MANAGER));
  const warehouse = (await m("get", "/inventory/warehouses")).find((w: { code: string }) => w.code === "DXB-DEIRA");
  const brand = await m("post", "/catalogue/brands", { name: "Amouage", category: "NICHE", originCountryCode: "OM" });
  const product = await m("post", "/catalogue/products", {
    brandId: brand.id,
    nameEn: "Interlude Man",
    concentration: "EDP",
    gender: "MEN",
    variants: [{ sku: "AMO-INT-100", sizeMl: 100, weightGrams: 480, reorderLevel: 10, wholesaleAAed: 650, wholesaleBAed: 680, wholesaleCAed: 700, retailPriceAed: 1250, minSellingPriceAed: 620 }],
  });
  const variantId = product.variants[0].id;
  await m("post", "/inventory/opening-stock", { lines: [{ variantId, warehouseId: warehouse.id, batchNo: "INT-01", quantity: 20, unitCostAed: 400, expiresOn: "2030-01-31" }] });
  const customer = await m("post", "/crm/customers", { type: "SALON", status: "ACTIVE", companyName: "Rose Salon LLC", trn: "100234567890003", emirate: "Dubai", city: "Dubai", priceTier: "A", creditLimitAed: 50000, paymentTermsDays: 30 });
  const order = await m("post", "/sales/orders", { customerId: customer.id, lines: [{ variantId, quantity: 15 }] });
  await m("post", `/sales/orders/${order.id}/confirm`, {});
  await m("post", `/sales/orders/${order.id}/deliveries`, {});
  await m("post", `/sales/orders/${order.id}/invoice`);

  const s = call(await token(SALES));
  await s("post", "/crm/customers", { type: "RETAILER", status: "ACTIVE", companyName: "Corner Perfumes", emirate: "Ajman", creditLimitAed: 20000, paymentTermsDays: 30 });
  await ctx.dispose();
});

for (const [name, user] of [["manager", MANAGER], ["sales", SALES]] as const) {
  setup(`sign in as ${name}`, async ({ page }) => {
    await page.goto("/en/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill(user.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Good day/ })).toBeVisible();
    await page.context().storageState({ path: `e2e/.auth/${name}.json` });
  });
}
