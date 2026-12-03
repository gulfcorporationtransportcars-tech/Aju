/**
 * The Manager dashboard: one sale, one part payment and one pending approval, then every
 * figure on the screen is checked.
 */
import { MANAGER, setup, teardown, TestContext } from "./helpers";
import { dubaiDayStart, dubaiPeriod } from "../src/dashboard/dashboard.controller";

let ctx: TestContext;
let admin: Record<string, string>;
let sales: Record<string, string>;
const ids: Record<string, string> = {};
const api = (path: string) => `/api/v1${path}`;

beforeAll(async () => {
  ctx = await setup();
  const auth = async (email: string) => ({ Authorization: `Bearer ${await ctx.login(email)}` });
  admin = await auth(MANAGER.email);
  sales = await auth("sales@luxora.ae");
  ids.bank = (await ctx.prisma.bankAccount.findFirstOrThrow()).id;
  const warehouseId = (await ctx.prisma.warehouse.findUniqueOrThrow({ where: { code: "DXB-DEIRA" } })).id;

  const brand = await ctx.http().post(api("/catalogue/brands")).set(admin).send({ name: "Amouage", category: "NICHE", originCountryCode: "OM" });
  const product = await ctx.http().post(api("/catalogue/products")).set(admin).send({
    brandId: brand.body.id,
    nameEn: "Interlude Man",
    concentration: "EDP",
    gender: "MEN",
    variants: [{ sku: "AMO-INT-100", sizeMl: 100, weightGrams: 480, reorderLevel: 10, wholesaleAAed: 650, wholesaleBAed: 680, wholesaleCAed: 700, retailPriceAed: 1250, minSellingPriceAed: 620 }],
  });
  if (product.status !== 201) throw new Error(JSON.stringify(product.body));
  const variantId = product.body.variants[0].id;
  await ctx.http().post(api("/inventory/opening-stock")).set(admin).send({ lines: [{ variantId, warehouseId, batchNo: "INT-01", quantity: 20, unitCostAed: 400, expiresOn: "2030-01-31" }] }).expect(201);

  const customer = await ctx.http().post(api("/crm/customers")).set(admin).send({ type: "SALON", status: "ACTIVE", companyName: "Rose Salon LLC", trn: "100234567890003", emirate: "Dubai", city: "Dubai", priceTier: "A", creditLimitAed: 50000, paymentTermsDays: 30 });
  ids.customer = customer.body.id;
  const order = await ctx.http().post(api("/sales/orders")).set(admin).send({ customerId: ids.customer, lines: [{ variantId, quantity: 15 }] });
  await ctx.http().post(api(`/sales/orders/${order.body.id}/confirm`)).set(admin).send({}).expect(200);
  await ctx.http().post(api(`/sales/orders/${order.body.id}/deliveries`)).set(admin).send({}).expect(201);
  const invoice = await ctx.http().post(api(`/sales/orders/${order.body.id}/invoice`)).set(admin);
  expect(invoice.body.total).toBe("10237.5"); // 15 × 650 = 9,750 + 5% VAT
  await ctx.http().post(api("/finance/payments")).set(admin).send({ direction: "RECEIVED", method: "BANK_TRANSFER", amount: 4000, customerId: ids.customer, bankAccountId: ids.bank, autoAllocate: true }).expect(201);

  // A request waiting for the Manager: sales asks for a credit limit
  const pending = await ctx.http().post(api("/crm/customers")).set(sales).send({ type: "RETAILER", status: "ACTIVE", companyName: "Corner Perfumes", emirate: "Ajman", creditLimitAed: 20000, paymentTermsDays: 30 });
  expect(pending.body.creditApproval.status).toBe("PENDING");
});
afterAll(() => teardown(ctx));

describe("Dubai time helpers", () => {
  it("cuts days and months at midnight in Dubai, not UTC", () => {
    expect(dubaiDayStart(new Date("2026-12-03T21:30:00Z")).toISOString()).toBe("2026-12-03T20:00:00.000Z"); // 01:30 on 4 Dec in Dubai
    expect(dubaiPeriod(new Date("2026-11-30T21:00:00Z"))).toBe("2026-12");
  });
});

describe("GET /dashboard/manager", () => {
  it("is for the Manager only", async () => {
    expect((await ctx.http().get(api("/dashboard/manager")).set(sales)).status).toBe(403);
  });

  it("shows sales, profit, cash, receivables and stock that match the books", async () => {
    const res = await ctx.http().get(api("/dashboard/manager")).set(admin);
    expect(res.status).toBe(200);
    const b = res.body;
    expect(b.sales).toMatchObject({ todayAed: "9750.00", invoicesToday: 1, monthAed: "9750.00", lastMonthAed: "0.00", changePct: null });
    expect(b.profit.grossProfitOnGoodsAed).toBe("3750.00"); // 9,750 − 15 × 400
    expect(b.cash.totalAed).toBe("4000.00");
    expect(b.receivables).toEqual({ totalAed: "6237.50", overdueAed: "0.00", overdueCount: 0 });
    expect(b.stock).toMatchObject({ valueAed: "2000.00", lowStockCount: 1, lowStock: [{ sku: "AMO-INT-100", onHand: 5, reorderLevel: 10 }] });
    expect(b.stock.expiringBatches).toEqual([]);
    expect(b.advertising).toMatchObject({ liveCampaigns: 0, monthSpendAed: "0.00", roas: null });
  });

  it("lists what is waiting for the Manager and the licence alerts", async () => {
    const b = (await ctx.http().get(api("/dashboard/manager")).set(admin)).body;
    expect(b.approvals.pendingCount).toBe(1);
    expect(b.approvals.items[0]).toMatchObject({ type: "CREDIT_LIMIT_CHANGE", requestedBy: expect.any(String), amountAed: "20000.00" });
    const licence = b.documents.find((doc: { type: string }) => doc.type === "TRADE_LICENCE");
    expect(licence).toMatchObject({ state: "EXPIRED", fileMissing: true });
    expect(licence.fileUrl).toBeUndefined();
    expect(b.alerts[0]).toMatchObject({ level: "danger", kind: "DOCUMENT_EXPIRED", params: { title: expect.stringMatching(/licence/i), days: expect.any(Number) } });
    expect(b.alerts.map((a: { kind: string }) => a.kind)).toContain("LOW_STOCK");
  });

  it("breaks sales down by brand, customer type, country and customer", async () => {
    const { charts } = (await ctx.http().get(api("/dashboard/manager")).set(admin)).body;
    expect(charts.byBrand).toEqual([{ key: expect.any(String), label: "Amouage", amountAed: "9750.00" }]);
    expect(charts.byCustomerType).toEqual([{ key: "SALON", label: "SALON", amountAed: "9750.00" }]);
    expect(charts.byCountry[0]).toMatchObject({ key: "AE", amountAed: "9750.00" });
    expect(charts.topCustomers[0]).toMatchObject({ label: "Rose Salon LLC", amountAed: "9750.00" });
  });

  it("maps each licensed activity to the modules that use it", async () => {
    const b = (await ctx.http().get(api("/dashboard/manager")).set(admin)).body;
    expect(b.licensedActivities).toHaveLength(7);
    expect(b.licensedActivities.find((a: { activity: string }) => a.activity === "Advertising agency").modules).toContain("agency");
  });

  it("can be viewed as at an earlier date", async () => {
    const b = (await ctx.http().get(api(`/dashboard/manager?asOf=${new Date(Date.now() - 40 * 86_400_000).toISOString()}`)).set(admin)).body;
    expect(b.sales.monthAed).toBe("0.00");
    expect(b.cash.totalAed).toBe("0.00");
  });
});
