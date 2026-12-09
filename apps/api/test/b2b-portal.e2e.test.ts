/**
 * The B2B portal: each trade customer sees only their own prices, orders, invoices and
 * statement; quick order by SKU or barcode and CSV upload; orders go through the normal credit
 * and stock checks; re-order; the price list download.
 */
import { MANAGER, PASSWORD, setup, teardown, TestContext } from "./helpers";

let ctx: TestContext;
let admin: Record<string, string>;
let rose: Record<string, string>; // customer A (own price list, tier A, credit AED 10,000)
let corner: Record<string, string>; // customer B (tier C)
const ids: Record<string, string> = {};
const api = (path: string) => `/api/v1${path}`;
const SECRET = /costAed|wholesale[ABC]|minSellingPrice|exportPrice|unitCostAed|reservedPicks|"400"/;

beforeAll(async () => {
  ctx = await setup();
  admin = { Authorization: `Bearer ${await ctx.login(MANAGER.email)}` };
  const warehouse = (await ctx.prisma.warehouse.findUniqueOrThrow({ where: { code: "DXB-DEIRA" } })).id;

  const brand = await ctx.http().post(api("/catalogue/brands")).set(admin).send({ name: "Amouage", category: "NICHE", originCountryCode: "OM" });
  const product = await ctx.http().post(api("/catalogue/products")).set(admin).send({
    brandId: brand.body.id,
    nameEn: "Interlude Man",
    concentration: "EDP",
    gender: "MEN",
    variants: [
      { sku: "AMO-INT-100", barcode: "6290000000017", sizeMl: 100, costAed: 400, wholesaleAAed: 650, wholesaleBAed: 680, wholesaleCAed: 700, retailPriceAed: 1250, minSellingPriceAed: 620 },
      { sku: "AMO-INT-50", sizeMl: 50, costAed: 250, wholesaleAAed: 420, wholesaleBAed: 440, wholesaleCAed: 460, retailPriceAed: 850, minSellingPriceAed: 400 },
    ],
  });
  ids.v100 = product.body.variants.find((v: { sku: string }) => v.sku === "AMO-INT-100").id;
  ids.v50 = product.body.variants.find((v: { sku: string }) => v.sku === "AMO-INT-50").id;
  await ctx.http().post(api("/catalogue/products")).set(admin).send({ brandId: brand.body.id, nameEn: "Not For Trade", isPublishedB2b: false, variants: [{ sku: "AMO-NFT-100", wholesaleCAed: 100 }] }).expect(201);
  await ctx.http().post(api("/inventory/opening-stock")).set(admin).send({ lines: [{ variantId: ids.v100, warehouseId: warehouse, batchNo: "INT-01", quantity: 20, unitCostAed: 400, expiresOn: "2030-01-31" }] }).expect(201);

  // Rose Salon has its own approved price list with a volume break
  const list = await ctx.http().post(api("/catalogue/price-lists")).set(admin).send({ name: "Rose Salon 2026", tier: "CUSTOM" });
  await ctx.http().post(api(`/catalogue/price-lists/${list.body.id}/items`)).set(admin).send({ items: [{ variantId: ids.v100, price: 640, minQty: 1 }, { variantId: ids.v100, price: 625, minQty: 12 }] }).expect(202);

  const a = await ctx.http().post(api("/crm/customers")).set(admin).send({ type: "SALON", status: "ACTIVE", companyName: "Rose Salon LLC", trn: "100234567890003", emirate: "Dubai", priceTier: "A", priceListId: list.body.id, creditLimitAed: 10000, paymentTermsDays: 30 });
  const b = await ctx.http().post(api("/crm/customers")).set(admin).send({ type: "RETAILER", status: "ACTIVE", companyName: "Corner Perfumes", emirate: "Ajman", priceTier: "C", creditLimitAed: 50000, paymentTermsDays: 30 });
  ids.rose = a.body.id;
  ids.corner = b.body.id;
  for (const [email, customerId] of [["buyer@rosesalon.ae", ids.rose], ["owner@corner.ae", ids.corner]]) {
    await ctx.http().post(api("/users")).set(admin).send({ type: "B2B_CUSTOMER", email, fullName: "Trade Buyer", roleKey: "B2B_CUSTOMER", password: PASSWORD, customerId }).expect(201);
  }
  rose = { Authorization: `Bearer ${await ctx.login("buyer@rosesalon.ae")}` };
  corner = { Authorization: `Bearer ${await ctx.login("owner@corner.ae")}` };
});
afterAll(() => teardown(ctx));

describe("prices and availability", () => {
  it("shows each customer their own account", async () => {
    const res = await ctx.http().get(api("/portal/b2b/me")).set(rose);
    expect(res.body).toMatchObject({ companyName: "Rose Salon LLC", hasOwnPriceList: true, creditLimitAed: "10000", availableCreditAed: "10000.00", paymentTermsDays: 30, vatRate: 5 });
    expect((await ctx.http().get(api("/portal/b2b/me")).set(corner)).body.companyName).toBe("Corner Perfumes");
  });

  it("prices the catalogue from the customer's own list or tier, with live stock and no costs", async () => {
    const a = await ctx.http().get(api("/portal/b2b/catalogue")).set(rose);
    expect(a.body.total).toBe(2);
    const a100 = a.body.items.find((i: { sku: string }) => i.sku === "AMO-INT-100");
    expect(a100).toMatchObject({ yourPriceAed: "640", vatRate: "5", rrpAed: "1250", available: 20, priceBreaks: [{ minQty: 12, price: "625" }] });
    const b100 = (await ctx.http().get(api("/portal/b2b/catalogue?q=6290000000017")).set(corner)).body.items[0];
    expect(b100).toMatchObject({ sku: "AMO-INT-100", yourPriceAed: "700", priceBreaks: [] });
    expect(JSON.stringify(a.body)).not.toMatch(SECRET);
    expect((await ctx.http().get(api("/portal/b2b/catalogue?inStock=true")).set(rose)).body.total).toBe(1);
  });
});

describe("quick order, CSV and placing orders", () => {
  it("checks quick-order lines by SKU or barcode and flags unknown codes and short stock", async () => {
    const res = await ctx.http().post(api("/portal/b2b/quick-order/check")).set(rose).send({ lines: [{ code: "amo-int-100", quantity: 12 }, { code: "6290000000017", quantity: 10 }, { code: "NOPE-1", quantity: 1 }, { code: "AMO-NFT-100", quantity: 1 }] });
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ row: 1, item: { sku: "AMO-INT-100", yourPriceAed: "625" }, shortBy: 2 }); // 12 + 10 asked, 20 free; 22 units reach the 12+ break
    expect(res.body[2]).toMatchObject({ row: 3, error: "UNKNOWN_CODE" });
    expect(res.body[3]).toMatchObject({ error: "UNKNOWN_CODE" }); // not on the trade catalogue
  });

  it("reads a CSV with or without a header row", async () => {
    const withHeader = await ctx.http().post(api("/portal/b2b/quick-order/csv")).set(rose).send({ csv: "SKU,Quantity\r\nAMO-INT-100,2\r\nAMO-INT-50,3\r\n" });
    expect(withHeader.body.map((l: { code: string; quantity: number }) => [l.code, l.quantity])).toEqual([["AMO-INT-100", 2], ["AMO-INT-50", 3]]);
    const bare = await ctx.http().post(api("/portal/b2b/quick-order/csv")).set(rose).send({ csv: "6290000000017;4\nAMO-INT-50,x" });
    expect(bare.body[0]).toMatchObject({ code: "6290000000017", quantity: 4, item: { sku: "AMO-INT-100" } });
    expect(bare.body[1]).toMatchObject({ error: "BAD_QUANTITY" });
  });

  it("places a B2B_PORTAL order at the customer's list price and reserves the stock", async () => {
    const cart = await ctx.http().post(api("/portal/b2b/cart/lines")).set(rose).send({ lines: [{ variantId: ids.v100, quantity: 12 }] });
    expect(cart.body).toMatchObject({ totals: { subtotalAed: "7500.00", vatAed: "375.00", totalAed: "7875.00" }, canOrder: true, credit: { availableAed: "10000.00" } });
    const res = await ctx.http().post(api("/portal/b2b/orders")).set(rose).send({ poNumber: "RS-PO-77", notes: "Deliver before Friday" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "CONFIRMED", totalAed: "7875" });
    ids.roseOrder = res.body.id;
    const order = await ctx.prisma.salesOrder.findUniqueOrThrow({ where: { id: ids.roseOrder }, include: { lines: true } });
    expect(order).toMatchObject({ channel: "B2B_PORTAL", customerId: ids.rose, notes: "Customer PO: RS-PO-77\nDeliver before Friday" });
    expect(order.lines[0].unitPrice.toString()).toBe("625");
    expect((await ctx.http().get(api("/portal/b2b/cart")).set(rose)).body.lines).toHaveLength(0);
    const stock = await ctx.http().get(api(`/inventory/stock/${ids.v100}`)).set(admin);
    expect(stock.body).toMatchObject({ onHand: 20, reserved: 12 });
  });

  it("refuses an order over the credit limit with the figures, and keeps the cart", async () => {
    await ctx.http().post(api("/portal/b2b/cart/lines")).set(rose).send({ lines: [{ variantId: ids.v100, quantity: 5 }] }).expect(200);
    const res = await ctx.http().post(api("/portal/b2b/orders")).set(rose).send({});
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ message: "Credit limit exceeded for Rose Salon LLC", creditLimitAed: "10000", currentExposureAed: "7875.00", orderAed: "3360" });
    expect(await ctx.prisma.salesOrder.count({ where: { customerId: ids.rose } })).toBe(1);
    expect((await ctx.http().get(api("/portal/b2b/cart")).set(rose)).body.lines).toHaveLength(1);
    await ctx.http().delete(api("/portal/b2b/cart")).set(rose).expect(200);
  });

  it("shares the stock: the other customer can't order what is reserved", async () => {
    await ctx.http().post(api("/portal/b2b/cart/lines")).set(corner).send({ lines: [{ variantId: ids.v100, quantity: 10 }] }).expect(200);
    const cart = await ctx.http().get(api("/portal/b2b/cart")).set(corner);
    expect(cart.body).toMatchObject({ canOrder: false, lines: [expect.objectContaining({ problem: "NOT_ENOUGH" })] });
    const res = await ctx.http().post(api("/portal/b2b/orders")).set(corner).send({});
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ requested: 10, available: 8 });
    await ctx.http().patch(api(`/portal/b2b/cart/lines/${ids.v100}`)).set(corner).send({ quantity: 2 }).expect(200);
    const ok = await ctx.http().post(api("/portal/b2b/orders")).set(corner).send({});
    expect(ok.status).toBe(201);
    ids.cornerOrder = ok.body.id;
  });

  it("does not accept a variant that is not on the trade catalogue", async () => {
    const hidden = await ctx.prisma.productVariant.findUniqueOrThrow({ where: { sku: "AMO-NFT-100" } });
    expect((await ctx.http().post(api("/portal/b2b/cart/lines")).set(corner).send({ lines: [{ variantId: hidden.id, quantity: 1 }] })).status).toBe(404);
  });
});

describe("each customer sees only their own records", () => {
  it("hides another customer's order", async () => {
    expect((await ctx.http().get(api(`/portal/b2b/orders/${ids.roseOrder}`)).set(rose)).status).toBe(200);
    expect((await ctx.http().get(api(`/portal/b2b/orders/${ids.roseOrder}`)).set(corner)).status).toBe(404);
    expect((await ctx.http().post(api(`/portal/b2b/orders/${ids.roseOrder}/reorder`)).set(corner)).status).toBe(404);
    const mine = await ctx.http().get(api("/portal/b2b/orders")).set(corner);
    expect(mine.body.items.map((o: { id: string }) => o.id)).toEqual([ids.cornerOrder]);
    expect(JSON.stringify((await ctx.http().get(api(`/portal/b2b/orders/${ids.roseOrder}`)).set(rose)).body)).not.toMatch(SECRET);
  });

  it("shows invoices and the statement to their owner only", async () => {
    await ctx.http().post(api(`/sales/orders/${ids.roseOrder}/deliveries`)).set(admin).send({}).expect(201);
    const inv = await ctx.http().post(api(`/sales/orders/${ids.roseOrder}/invoice`)).set(admin);
    expect(inv.status).toBe(201);
    ids.roseInvoice = inv.body.id;

    const list = await ctx.http().get(api("/portal/b2b/invoices")).set(rose);
    expect(list.body).toEqual([expect.objectContaining({ id: ids.roseInvoice, total: "7875", balance: "7875.00", isOverdue: false })]);
    const one = await ctx.http().get(api(`/portal/b2b/invoices/${ids.roseInvoice}`)).set(rose);
    expect(one.body).toMatchObject({ number: inv.body.number, title: { en: "Tax Invoice" }, customerTrn: "100234567890003" });
    expect(one.body.lines).toHaveLength(1);

    expect((await ctx.http().get(api(`/portal/b2b/invoices/${ids.roseInvoice}`)).set(corner)).status).toBe(404);
    expect((await ctx.http().get(api("/portal/b2b/invoices")).set(corner)).body).toEqual([]);

    const st = await ctx.http().get(api("/portal/b2b/statement")).set(rose);
    expect(st.body).toMatchObject({ customer: { companyName: "Rose Salon LLC" }, closingBalanceAed: "7875.00" });
    expect((await ctx.http().get(api("/portal/b2b/statement")).set(corner)).body.closingBalanceAed).toBe("0.00");
  });

  it("keeps staff, shoppers and ad clients out", async () => {
    expect((await ctx.http().get(api("/portal/b2b/me")).set(admin)).status).toBe(403);
    expect((await ctx.http().get(api("/portal/b2b/me"))).status).toBe(401);
    expect((await ctx.http().get(api("/sales/invoices")).set(rose)).status).toBe(403);
    expect((await ctx.http().get(api(`/crm/customers/${ids.corner}`)).set(rose)).status).toBe(403);
  });
});

describe("re-order and price list", () => {
  it("copies a past order's lines into the cart at today's prices", async () => {
    const res = await ctx.http().post(api(`/portal/b2b/orders/${ids.roseOrder}/reorder`)).set(rose);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ added: 1, skipped: 0 });
    expect(res.body.cart.lines[0]).toMatchObject({ variantId: ids.v100, quantity: 12, item: { yourPriceAed: "625" } });
  });

  it("downloads the customer's own price list as CSV, without costs", async () => {
    const res = await ctx.http().get(api("/portal/b2b/price-list.csv")).set(rose);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toContain("luxora-price-list.csv");
    const lines = res.text.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toContain("Your price (AED, excl. VAT)");
    expect(lines.find((l) => l.startsWith("AMO-INT-100"))).toContain(",640,5,12+: 625,1250,Yes");
    expect(res.text).not.toMatch(/\b400\b|650|680/);
    const other = await ctx.http().get(api("/portal/b2b/price-list.csv")).set(corner);
    expect(other.text.split("\r\n").find((l) => l.startsWith("AMO-INT-100"))).toContain(",700,");
  });
});
