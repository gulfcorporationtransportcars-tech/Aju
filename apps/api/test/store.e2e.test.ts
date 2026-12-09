/**
 * The online shop: public catalogue (no cost prices ever), bag, coupon, guest cash-on-delivery
 * checkout, one stock pool shared with wholesale, the simplified tax invoice, shopper accounts,
 * the test card gateway and the wishlist.
 */
import { randomBytes } from "crypto";
import { MANAGER, setup, teardown, TestContext } from "./helpers";

let ctx: TestContext;
let admin: Record<string, string>;
const ids: Record<string, string> = {};
const api = (path: string) => `/api/v1${path}`;
const newKey = () => randomBytes(24).toString("base64url");
const today = new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const contact = { firstName: "Noura", lastName: "Al Mansoori", email: "noura@example.ae", phone: "+971 50 123 4567" };
const address = { line1: "Villa 12, Street 4", area: "Al Barsha 2", city: "Dubai", emirate: "Dubai" };

beforeAll(async () => {
  ctx = await setup();
  admin = { Authorization: `Bearer ${await ctx.login(MANAGER.email)}` };
  ids.warehouse = (await ctx.prisma.warehouse.findUniqueOrThrow({ where: { code: "DXB-DEIRA" } })).id;

  const brand = await ctx.http().post(api("/catalogue/brands")).set(admin).send({ name: "Initio", category: "NICHE", originCountryCode: "FR", descriptionEn: "Parfums Privés from Paris" });
  const hidden = await ctx.http().post(api("/catalogue/brands")).set(admin).send({ name: "Back Room", category: "DESIGNER" });
  const family = await ctx.http().post(api("/catalogue/families")).set(admin).send({ nameEn: "Woody", nameAr: "خشبي" });
  const oud = await ctx.http().post(api("/catalogue/notes")).set(admin).send({ nameEn: "Oud", nameAr: "عود" });
  const musk = await ctx.http().post(api("/catalogue/notes")).set(admin).send({ nameEn: "Musk", nameAr: "مسك" });
  const product = await ctx.http().post(api("/catalogue/products")).set(admin).send({
    brandId: brand.body.id,
    nameEn: "Oud for Greatness",
    nameAr: "عود للعظمة",
    slug: "oud-for-greatness",
    concentration: "EDP",
    gender: "UNISEX",
    fragranceFamilyId: family.body.id,
    isPublishedOnline: true,
    notes: [
      { noteId: oud.body.id, layer: "TOP" },
      { noteId: musk.body.id, layer: "BASE" },
    ],
    images: [{ url: "https://cdn.luxora.ae/ofg.jpg", altEn: "Oud for Greatness bottle" }],
    variants: [
      { sku: "INI-OFG-90", sizeMl: 90, costAed: 566, wholesaleAAed: 700, wholesaleBAed: 725, wholesaleCAed: 750, retailPriceAed: 1350, compareAtPriceAed: 1500, minSellingPriceAed: 690 },
      { sku: "INI-OFG-30", sizeMl: 30, costAed: 210, wholesaleAAed: 260, wholesaleBAed: 270, wholesaleCAed: 280, retailPriceAed: 450, minSellingPriceAed: 255 },
    ],
  });
  expect(product.status).toBe(201);
  ids.product = product.body.id;
  ids.v90 = product.body.variants.find((v: { sku: string }) => v.sku === "INI-OFG-90").id;
  ids.v30 = product.body.variants.find((v: { sku: string }) => v.sku === "INI-OFG-30").id;
  // Not published online: must never show in the shop
  const off = await ctx.http().post(api("/catalogue/products")).set(admin).send({ brandId: hidden.body.id, nameEn: "Trade Only Musk", variants: [{ sku: "BR-TOM-100", sizeMl: 100, retailPriceAed: 300 }] });
  ids.offVariant = off.body.variants[0].id;

  await ctx.http().post(api("/inventory/opening-stock")).set(admin).send({ lines: [{ variantId: ids.v90, warehouseId: ids.warehouse, batchNo: "OFG-01", quantity: 5, unitCostAed: 566, expiresOn: "2030-01-31" }] }).expect(201);

  const promo = await ctx.http().post(api("/marketing/promotions")).set(admin).send({ name: "National Day 10%", type: "PERCENT_OFF", value: 10, appliesTo: "RETAIL", startsAt: today, endsAt: inDays(10) });
  await ctx.http().post(api(`/marketing/promotions/${promo.body.id}/coupons`)).set(admin).send({ code: "UAE10", maxUses: 50 }).expect(201);
  const trade = await ctx.http().post(api("/marketing/promotions")).set(admin).send({ name: "Trade only", type: "PERCENT_OFF", value: 5, appliesTo: "B2B", startsAt: today, endsAt: inDays(10) });
  await ctx.http().post(api(`/marketing/promotions/${trade.body.id}/coupons`)).set(admin).send({ code: "TRADE5" }).expect(201);
});
afterAll(() => teardown(ctx));

const stock = async (variantId: string) => (await ctx.http().get(api(`/inventory/stock/${variantId}`)).set(admin)).body as { onHand: number; reserved: number };
const cart = (key: string) => ({ "X-Cart-Key": key });
const SECRET_FIELDS = /costAed|wholesale|minSellingPrice|exportPrice|"566|"700|"725|"750|reorder|reservedPicks|unitCostAed/;

describe("public catalogue", () => {
  it("lists only published, active products, with retail prices and stock flags", async () => {
    const res = await ctx.http().get(api("/store/products"));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0]).toMatchObject({ slug: "oud-for-greatness", nameAr: "عود للعظمة", brand: { name: "Initio", slug: "initio" }, fromPriceAed: "450", inStock: true, sizes: [30, 90] });
    expect(JSON.stringify(res.body)).not.toMatch(SECRET_FIELDS);
  });

  it("filters by brand, gender, price, family and words", async () => {
    const count = async (qs: string) => (await ctx.http().get(api(`/store/products?${qs}`))).body.total;
    expect(await count("brand=initio")).toBe(1);
    expect(await count("brand=back-room")).toBe(0);
    expect(await count("gender=MEN")).toBe(0);
    expect(await count("minPrice=1000&maxPrice=2000")).toBe(1);
    expect(await count("maxPrice=400")).toBe(0);
    expect(await count("q=oud")).toBe(1);
    expect(await count("q=Trade")).toBe(0);
    expect(await count("sort=price_desc&concentration=EDP")).toBe(1);
    const filters = await ctx.http().get(api("/store/filters"));
    expect(filters.body).toMatchObject({ genders: ["UNISEX"], concentrations: ["EDP"], price: { min: 450, max: 1350 } });
    expect(filters.body.brands.map((b: { slug: string }) => b.slug)).toEqual(["initio"]);
  });

  it("shows a product page with sizes, the notes pyramid and no cost or wholesale prices", async () => {
    const res = await ctx.http().get(api("/store/products/oud-for-greatness"));
    expect(res.status).toBe(200);
    expect(res.body.notes.top.map((n: { nameEn: string }) => n.nameEn)).toEqual(["Oud"]);
    expect(res.body.notes.base.map((n: { nameAr: string }) => n.nameAr)).toEqual(["مسك"]);
    expect(res.body.variants).toEqual([
      expect.objectContaining({ sku: "INI-OFG-30", retailPriceAed: "450", compareAtPriceAed: null, inStock: false }),
      expect.objectContaining({ sku: "INI-OFG-90", retailPriceAed: "1350", compareAtPriceAed: "1500", inStock: true, lowStock: false }),
    ]);
    expect(res.body.fragranceFamily.nameEn).toBe("Woody");
    expect(JSON.stringify(res.body)).not.toMatch(SECRET_FIELDS);
    expect((await ctx.http().get(api("/store/products/trade-only-musk"))).status).toBe(404);
    expect((await ctx.http().get(api("/store/brands"))).body).toEqual([expect.objectContaining({ slug: "initio", productCount: 1 })]);
  });
});

describe("bag and checkout", () => {
  const key = newKey();

  it("needs a cart key, and only sells what is free in stock", async () => {
    expect((await ctx.http().get(api("/store/cart"))).status).toBe(400);
    expect((await ctx.http().get(api("/store/cart")).set(cart("short"))).status).toBe(400);
    const sold = await ctx.http().post(api("/store/cart/items")).set(cart(key)).send({ variantId: ids.v30, quantity: 1 });
    expect(sold.status).toBe(409);
    expect(sold.body.code).toBe("OUT_OF_STOCK");
    expect((await ctx.http().post(api("/store/cart/items")).set(cart(key)).send({ variantId: ids.offVariant, quantity: 1 })).status).toBe(404);

    const ok = await ctx.http().post(api("/store/cart/items")).set(cart(key)).send({ variantId: ids.v90, quantity: 2 });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ itemCount: 2, canCheckout: true, totals: { itemsAed: "2700.00", shippingAed: "0.00", totalAed: "2700.00", vatIncludedAed: "128.57" } });

    const tooMany = await ctx.http().patch(api(`/store/cart/items/${ids.v90}`)).set(cart(key)).send({ quantity: 6 });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body).toMatchObject({ code: "NOT_ENOUGH", available: 5 });
  });

  it("applies a retail coupon and refuses a trade-only one", async () => {
    const trade = await ctx.http().post(api("/store/cart/coupon")).set(cart(key)).send({ code: "TRADE5" });
    expect(trade.status).toBe(400);
    expect(trade.body.message).toMatch(/trade/);
    expect((await ctx.http().post(api("/store/cart/coupon")).set(cart(key)).send({ code: "NOPE" })).status).toBe(400);
    const res = await ctx.http().post(api("/store/cart/coupon")).set(cart(key)).send({ code: "uae10" });
    expect(res.status).toBe(200);
    expect(res.body.coupon).toMatchObject({ code: "UAE10", valid: true, discountAed: "270.00" });
    expect(res.body.totals).toMatchObject({ discountAed: "270.00", totalAed: "2430.00" });
  });

  it("places a guest cash-on-delivery order that reserves stock from the shared pool", async () => {
    const res = await ctx.http().post(api("/store/checkout")).set(cart(key)).send({ contact, address, paymentMethod: "COD", giftWrap: true, giftMessage: "Eid Mubarak", utmSource: "instagram" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ paymentMethod: "COD", totalAed: "2430", redirectUrl: null });
    expect(res.body.orderNumber).toMatch(/^LUX-WEB-\d{4}-0001$/);
    ids.webOrder = res.body.orderNumber;

    const order = await ctx.prisma.salesOrder.findUniqueOrThrow({ where: { number: ids.webOrder }, include: { lines: true, coupon: true, retailCustomer: true } });
    expect(order).toMatchObject({ channel: "WEB_STORE", status: "CONFIRMED", isCashOnDelivery: true, giftWrap: true, giftMessage: "Eid Mubarak", utmSource: "instagram", customerId: null });
    expect(order.total.toString()).toBe("2430");
    expect(order.subtotal.plus(order.shippingFee).minus(order.discount).plus(order.vatAmount).toString()).toBe("2430");
    expect(order.coupon?.usedCount).toBe(1);
    expect(order.retailCustomer).toMatchObject({ email: "noura@example.ae", userId: null });
    expect(await stock(ids.v90)).toMatchObject({ onHand: 5, reserved: 2 });
    // The bag is emptied
    expect((await ctx.http().get(api("/store/cart")).set(cart(key))).body.lines).toHaveLength(0);
  });

  it("lets the shopper look the order up with its number and email only", async () => {
    const ok = await ctx.http().get(api(`/store/orders/lookup?number=${ids.webOrder}&email=NOURA@example.ae`));
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ number: ids.webOrder, status: "CONFIRMED", isCashOnDelivery: true, coupon: { code: "UAE10" } });
    expect(JSON.stringify(ok.body)).not.toMatch(SECRET_FIELDS);
    expect((await ctx.http().get(api(`/store/orders/lookup?number=${ids.webOrder}&email=someone@example.ae`))).status).toBe(404);
  });
});

describe("one stock pool for the shop and wholesale", () => {
  it("stops a wholesale order from taking bottles the shop has reserved", async () => {
    const customer = await ctx.http().post(api("/crm/customers")).set(admin).send({ type: "RETAILER", status: "ACTIVE", companyName: "Corner Perfumes", emirate: "Ajman", priceTier: "A" });
    ids.customer = customer.body.id;
    const order = await ctx.http().post(api("/sales/orders")).set(admin).send({ customerId: ids.customer, lines: [{ variantId: ids.v90, quantity: 4 }] });
    const confirm = await ctx.http().post(api(`/sales/orders/${order.body.id}/confirm`)).set(admin).send({});
    expect(confirm.status).toBe(409);
    expect(confirm.body).toMatchObject({ requested: 4, available: 3 });

    const three = await ctx.http().post(api("/sales/orders")).set(admin).send({ customerId: ids.customer, lines: [{ variantId: ids.v90, quantity: 3 }] });
    await ctx.http().post(api(`/sales/orders/${three.body.id}/confirm`)).set(admin).send({}).expect(200);
    ids.wholesaleOrder = three.body.id;
    expect(await stock(ids.v90)).toMatchObject({ onHand: 5, reserved: 5 });
  });

  it("then shows the item as sold out in the shop", async () => {
    const res = await ctx.http().post(api("/store/cart/items")).set(cart(newKey())).send({ variantId: ids.v90, quantity: 1 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("OUT_OF_STOCK");
    expect((await ctx.http().get(api("/store/products/oud-for-greatness"))).body.variants[1].inStock).toBe(false);
  });

  it("refuses to check out a bag whose stock was taken meanwhile", async () => {
    // Release the wholesale order, put the bottles in a bag, then let wholesale take them again
    await ctx.http().post(api(`/sales/orders/${ids.wholesaleOrder}/cancel`)).set(admin).send({}).expect(200);
    const key = newKey();
    await ctx.http().post(api("/store/cart/items")).set(cart(key)).send({ variantId: ids.v90, quantity: 2 }).expect(200);
    const again = await ctx.http().post(api("/sales/orders")).set(admin).send({ customerId: ids.customer, lines: [{ variantId: ids.v90, quantity: 3 }] });
    await ctx.http().post(api(`/sales/orders/${again.body.id}/confirm`)).set(admin).send({}).expect(200);
    const res = await ctx.http().post(api("/store/checkout")).set(cart(key)).send({ contact: { ...contact, email: "late@example.ae" }, address, paymentMethod: "COD" });
    expect(res.status).toBe(409);
    expect(await ctx.prisma.salesOrder.count({ where: { channel: "WEB_STORE" } })).toBe(1);
  });
});

describe("delivery and the simplified tax invoice", () => {
  it("invoices the delivered web order at exactly what the shopper paid, VAT included", async () => {
    const order = await ctx.prisma.salesOrder.findUniqueOrThrow({ where: { number: ids.webOrder } });
    await ctx.http().post(api(`/sales/orders/${order.id}/deliveries`)).set(admin).send({}).expect(201);
    const staffView = await ctx.http().get(api(`/sales/orders/${order.id}`)).set(admin);
    expect(staffView.body.retailCustomer).toMatchObject({ firstName: "Noura", email: "noura@example.ae" });
    const inv = await ctx.http().post(api(`/sales/orders/${order.id}/invoice`)).set(admin);
    expect(inv.status).toBe(201);
    expect(inv.body).toMatchObject({ type: "SIMPLIFIED_TAX_INVOICE", status: "ISSUED", total: "2430", vatAmount: order.vatAmount.toString(), customerId: null, retailCustomerId: order.retailCustomerId });
    const lineVat = inv.body.lines.reduce((s: number, l: { vatAmount: string }) => s + Number(l.vatAmount), 0);
    expect(lineVat.toFixed(2)).toBe(Number(order.vatAmount).toFixed(2));
    expect(inv.body.billToSnapshot).toMatchObject({ name: "Noura Al Mansoori", emirate: "Dubai" });

    const entry = await ctx.prisma.journalEntry.findFirstOrThrow({ where: { refType: "Invoice", refId: inv.body.id }, include: { lines: { include: { account: true } } } });
    const by = (code: string) => entry.lines.filter((l) => l.account.code === code).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0);
    expect(by("1100")).toBe(2430);
    expect(by("4010") + by("2100")).toBe(-2430);
    expect((await stock(ids.v90)).onHand).toBe(3);
  });
});

describe("shopper accounts, card payments and the wishlist", () => {
  let shopper: Record<string, string>;
  const key = newKey();

  it("signs up a shopper who then signs in with the normal login", async () => {
    const res = await ctx.http().post(api("/store/account/signup")).send({ firstName: "Omar", lastName: "Haddad", email: "Omar@Example.ae", password: "Omar-Pass-2026!", phone: "+971 55 765 4321" });
    expect(res.status).toBe(201);
    expect((await ctx.http().post(api("/store/account/signup")).send({ firstName: "Omar", email: "omar@example.ae", password: "Another-Pass-2026" })).status).toBe(409);
    expect((await ctx.http().post(api("/store/account/signup")).send({ firstName: "X", email: "x@example.ae", password: "short" })).status).toBe(400);
    shopper = { Authorization: `Bearer ${await ctx.login("omar@example.ae", "Omar-Pass-2026!")}` };
    const me = await ctx.http().get(api("/auth/me")).set(shopper);
    expect(me.body).toMatchObject({ type: "RETAIL_CUSTOMER", roleKey: "RETAIL_CUSTOMER", permissions: ["store:*"] });
    expect((await ctx.http().get(api("/store/account")).set(shopper)).body).toMatchObject({ firstName: "Omar", email: "omar@example.ae" });
  });

  it("keeps staff and other portals out of the shopper area, and shoppers out of staff routes", async () => {
    expect((await ctx.http().get(api("/store/account/orders")).set(admin)).status).toBe(403);
    expect((await ctx.http().get(api("/store/account/orders"))).status).toBe(401);
    expect((await ctx.http().get(api("/sales/orders")).set(shopper)).status).toBe(403);
    expect((await ctx.http().get(api("/portal/b2b/me")).set(shopper)).status).toBe(403);
  });

  it("pays by card through the test gateway; a failed payment cancels the order and frees the stock", async () => {
    await ctx.http().post(api("/inventory/opening-stock")).set(admin).send({ lines: [{ variantId: ids.v30, warehouseId: ids.warehouse, batchNo: "OFG30-01", quantity: 4, unitCostAed: 210, expiresOn: "2030-01-31" }] }).expect(201);
    await ctx.http().post(api("/store/cart/items")).set(cart(key)).send({ variantId: ids.v30, quantity: 1 }).expect(200);
    const first = await ctx.http().post(api("/store/checkout")).set(cart(key)).set(shopper).send({ contact: { firstName: "Omar", email: "omar@example.ae", phone: "+971 55 765 4321" }, address: { ...address, emirate: "Sharjah", city: "Sharjah" }, paymentMethod: "ONLINE" });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.redirectUrl).toMatch(/^\/checkout\/pay\?ref=mock_[A-Za-z0-9_-]{20,}$/);
    // 450 is under AED 300? no: delivery is free from 300
    expect(first.body.totalAed).toBe("450");
    expect(await stock(ids.v30)).toMatchObject({ reserved: 1 });
    const ref1 = new URL(first.body.redirectUrl, "http://x").searchParams.get("ref")!;
    expect((await ctx.http().get(api(`/store/payments/mock/${ref1}`))).body).toMatchObject({ amountAed: "450", status: "INITIATED", orderNumber: first.body.orderNumber });

    const failed = await ctx.http().post(api(`/store/payments/mock/${ref1}/complete`)).send({ outcome: "failed" });
    expect(failed.body.status).toBe("FAILED");
    expect((await ctx.prisma.salesOrder.findUniqueOrThrow({ where: { number: first.body.orderNumber } })).status).toBe("CANCELLED");
    expect(await stock(ids.v30)).toMatchObject({ reserved: 0 });
    // The bag is still there to try again
    expect((await ctx.http().get(api("/store/cart")).set(cart(key))).body.itemCount).toBe(1);

    const second = await ctx.http().post(api("/store/checkout")).set(cart(key)).set(shopper).send({ contact: { firstName: "Omar", email: "omar@example.ae", phone: "+971 55 765 4321" }, address, paymentMethod: "ONLINE" });
    const ref2 = new URL(second.body.redirectUrl, "http://x").searchParams.get("ref")!;
    const paid = await ctx.http().post(api(`/store/payments/mock/${ref2}/complete`)).send({ outcome: "paid" });
    expect(paid.body.status).toBe("CAPTURED");
    // A repeated notification changes nothing
    expect((await ctx.http().post(api(`/store/payments/mock/${ref2}/complete`)).send({ outcome: "failed" })).body.status).toBe("CAPTURED");
    const order = await ctx.prisma.salesOrder.findUniqueOrThrow({ where: { number: second.body.orderNumber } });
    expect(order).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID", isCashOnDelivery: false });
    expect((await ctx.http().get(api("/store/cart")).set(cart(key))).body.itemCount).toBe(0);
    expect(await ctx.prisma.onlinePayment.count({ where: { salesOrderId: order.id, gateway: "MOCK", status: "CAPTURED" } })).toBe(1);
    ids.paidOrder = second.body.orderNumber;
  });

  it("shows the shopper their own orders only", async () => {
    const mine = await ctx.http().get(api("/store/account/orders")).set(shopper);
    expect(mine.body.map((o: { number: string }) => o.number).sort()).toHaveLength(2);
    expect(mine.body.some((o: { number: string }) => o.number === ids.webOrder)).toBe(false);
    expect(JSON.stringify(mine.body)).not.toMatch(SECRET_FIELDS);
    expect((await ctx.http().get(api(`/store/account/orders/${ids.paidOrder}`)).set(shopper)).status).toBe(200);
    // Noura's guest order is not Omar's
    expect((await ctx.http().get(api(`/store/account/orders/${ids.webOrder}`)).set(shopper)).status).toBe(404);
  });

  it("settles a prepaid web order from the shopper's advance when it is invoiced", async () => {
    const order = await ctx.prisma.salesOrder.findUniqueOrThrow({ where: { number: ids.paidOrder } });
    await ctx.http().post(api(`/sales/orders/${order.id}/deliveries`)).set(admin).send({}).expect(201);
    const inv = await ctx.http().post(api(`/sales/orders/${order.id}/invoice`)).set(admin);
    expect(inv.body).toMatchObject({ type: "SIMPLIFIED_TAX_INVOICE", status: "PAID", amountPaid: "450" });
    const tb = await ctx.http().get(api("/finance/reports/trial-balance")).set(admin);
    const advances = tb.body.lines.find((l: { code: string }) => l.code === "2200");
    expect(Number(advances?.debit ?? 0) - Number(advances?.credit ?? 0)).toBe(0);
  });

  it("keeps a wishlist", async () => {
    await ctx.http().post(api("/store/account/wishlist")).set(shopper).send({ variantId: ids.v90 }).expect(200);
    await ctx.http().post(api("/store/account/wishlist")).set(shopper).send({ variantId: ids.v90 }).expect(200);
    expect((await ctx.http().post(api("/store/account/wishlist")).set(shopper).send({ variantId: ids.offVariant })).status).toBe(404);
    const list = await ctx.http().get(api("/store/account/wishlist")).set(shopper);
    expect(list.body).toEqual([expect.objectContaining({ id: ids.v90, retailPriceAed: "1350", onSale: true })]);
    expect(JSON.stringify(list.body)).not.toMatch(SECRET_FIELDS);
    await ctx.http().delete(api(`/store/account/wishlist/${ids.v90}`)).set(shopper).expect(200);
    expect((await ctx.http().get(api("/store/account/wishlist")).set(shopper)).body).toEqual([]);
  });
});
