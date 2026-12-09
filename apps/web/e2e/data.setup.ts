import { expect, request, test as setup } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { API, CORNER, DATA_FILE, MANAGER, MARKETING, NOOR, PASSWORD, ROSE } from "./fixtures";

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Sample data, entered through the API as LUXORA's staff would: a small published catalogue with
 * stock, a retail coupon, two trade customers (one with an invoice), an advertising client with a
 * design waiting for approval, a landing page and a tracking link.
 */
setup("sample data", async () => {
  const ctx = await request.newContext({ extraHTTPHeaders: { "X-Forwarded-For": "10.250.0.1" } });
  const token = async (u: { email: string; password: string }) => (await (await ctx.post(`${API}/auth/login`, { data: u })).json()).accessToken as string;
  const call = (t: string) => async (method: "get" | "post" | "patch", path: string, body?: unknown) => {
    const res = await ctx[method](`${API}${path}`, { headers: { Authorization: `Bearer ${t}` }, data: body });
    expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBeTruthy();
    return res.json();
  };
  const m = call(await token(MANAGER));
  const mkt = call(await token(MARKETING));
  const approvePending = async (entityId: string) => {
    const list = await m("get", "/approvals?scope=all&status=PENDING&pageSize=100");
    const req = list.items.find((r: { entityId: string }) => r.entityId === entityId);
    if (req) await m("post", `/approvals/${req.id}/approve`, {});
  };
  const ids: Record<string, string> = {};

  // ---------- Catalogue and stock ----------
  const warehouse = (await m("get", "/inventory/warehouses")).find((w: { code: string }) => w.code === "DXB-DEIRA");
  const initio = await m("post", "/catalogue/brands", { name: "Initio", category: "NICHE", originCountryCode: "FR", descriptionEn: "Parfums Privés: fragrances built around the power of scent.", descriptionAr: "عطور خاصة مبنية على قوة الرائحة." });
  const amouage = await m("post", "/catalogue/brands", { name: "Amouage", category: "NICHE", originCountryCode: "OM", descriptionEn: "The house of Omani perfumery.", descriptionAr: "دار العطور العمانية." });
  const woody = await m("post", "/catalogue/families", { nameEn: "Woody", nameAr: "خشبي" });
  const floral = await m("post", "/catalogue/families", { nameEn: "Floral", nameAr: "زهري" });
  const note = async (nameEn: string, nameAr: string) => (await m("post", "/catalogue/notes", { nameEn, nameAr })).id;
  const [oud, musk, rose, amber, bergamot] = [await note("Oud", "عود"), await note("Musk", "مسك"), await note("Rose", "ورد"), await note("Amber", "عنبر"), await note("Bergamot", "برغموت")];

  const ofg = await m("post", "/catalogue/products", {
    brandId: initio.id, nameEn: "Oud for Greatness", nameAr: "عود فور غريتنس", slug: "oud-for-greatness", concentration: "EDP", gender: "UNISEX", fragranceFamilyId: woody.id, isPublishedOnline: true,
    descriptionEn: "A bold, regal oud wrapped in saffron and musk.", descriptionAr: "عود جريء وملكي ممزوج بالزعفران والمسك.", perfumer: "Initio", launchYear: 2018,
    notes: [{ noteId: oud, layer: "TOP" }, { noteId: bergamot, layer: "TOP" }, { noteId: amber, layer: "HEART" }, { noteId: musk, layer: "BASE" }],
    variants: [
      { sku: "INI-OFG-90", barcode: "3700578502605", sizeMl: 90, costAed: 566, wholesaleAAed: 700, wholesaleBAed: 725, wholesaleCAed: 750, retailPriceAed: 1350, compareAtPriceAed: 1500, minSellingPriceAed: 690 },
      { sku: "INI-OFG-30", sizeMl: 30, costAed: 210, wholesaleAAed: 260, wholesaleBAed: 270, wholesaleCAed: 280, retailPriceAed: 450, minSellingPriceAed: 255 },
    ],
  });
  const interlude = await m("post", "/catalogue/products", {
    brandId: amouage.id, nameEn: "Interlude Man", nameAr: "إنترلود مان", slug: "interlude-man", concentration: "EDP", gender: "MEN", fragranceFamilyId: woody.id, isPublishedOnline: true,
    notes: [{ noteId: amber, layer: "HEART" }, { noteId: oud, layer: "BASE" }],
    variants: [{ sku: "AMO-INT-100", barcode: "6290000000017", sizeMl: 100, costAed: 400, wholesaleAAed: 650, wholesaleBAed: 680, wholesaleCAed: 700, retailPriceAed: 1250, minSellingPriceAed: 620 }],
  });
  const rosePerfume = await m("post", "/catalogue/products", {
    brandId: amouage.id, nameEn: "Rose Bloom", nameAr: "روز بلوم", slug: "rose-bloom", concentration: "EDP", gender: "WOMEN", fragranceFamilyId: floral.id, isPublishedOnline: true,
    notes: [{ noteId: rose, layer: "HEART" }, { noteId: musk, layer: "BASE" }],
    variants: [{ sku: "AMO-RB-75", sizeMl: 75, costAed: 180, wholesaleAAed: 260, wholesaleBAed: 270, wholesaleCAed: 280, retailPriceAed: 395, minSellingPriceAed: 250 }],
  });
  const v = (p: { variants: { id: string; sku: string }[] }, sku: string) => p.variants.find((x) => x.sku === sku)!.id;
  ids.ofg90 = v(ofg, "INI-OFG-90");
  ids.ofg30 = v(ofg, "INI-OFG-30");
  ids.int100 = v(interlude, "AMO-INT-100");
  ids.rb75 = v(rosePerfume, "AMO-RB-75");
  await m("post", "/inventory/opening-stock", {
    lines: [
      { variantId: ids.ofg90, warehouseId: warehouse.id, batchNo: "OFG-01", quantity: 12, unitCostAed: 566, expiresOn: "2030-01-31" },
      { variantId: ids.ofg30, warehouseId: warehouse.id, batchNo: "OFG30-01", quantity: 6, unitCostAed: 210, expiresOn: "2030-01-31" },
      { variantId: ids.int100, warehouseId: warehouse.id, batchNo: "INT-01", quantity: 40, unitCostAed: 400, expiresOn: "2030-01-31" },
      { variantId: ids.rb75, warehouseId: warehouse.id, batchNo: "RB-01", quantity: 8, unitCostAed: 180, expiresOn: "2030-01-31" },
    ],
  });

  // ---------- Retail coupon ----------
  const promo = await mkt("post", "/marketing/promotions", { name: "Welcome 10%", type: "PERCENT_OFF", value: 10, appliesTo: "RETAIL", startsAt: today, endsAt: inDays(30) });
  await mkt("post", `/marketing/promotions/${promo.id}/coupons`, { code: "WELCOME10", maxUses: 500, maxUsesPerCustomer: 5 });

  // ---------- Trade customers ----------
  const list = await m("post", "/catalogue/price-lists", { name: "Rose Salon 2026", tier: "CUSTOM" });
  await m("post", `/catalogue/price-lists/${list.id}/items`, { items: [{ variantId: ids.int100, price: 640, minQty: 1 }, { variantId: ids.int100, price: 625, minQty: 12 }] });
  const roseSalon = await m("post", "/crm/customers", { type: "SALON", status: "ACTIVE", companyName: "Rose Salon LLC", trn: "100234567890003", emirate: "Dubai", city: "Dubai", address: "Al Wasl Road", priceTier: "A", priceListId: list.id, creditLimitAed: 50000, paymentTermsDays: 30 });
  const corner = await m("post", "/crm/customers", { type: "RETAILER", status: "ACTIVE", companyName: "Corner Perfumes", emirate: "Ajman", city: "Ajman", priceTier: "C", creditLimitAed: 3000, paymentTermsDays: 30 });
  for (const [u, customerId] of [[ROSE, roseSalon.id], [CORNER, corner.id]] as const) {
    await m("post", "/users", { type: "B2B_CUSTOMER", email: u.email, fullName: u === ROSE ? "Rania (Rose Salon)" : "Omar (Corner Perfumes)", roleKey: "B2B_CUSTOMER", password: PASSWORD, customerId });
  }
  // Corner Perfumes has one invoice: Rose Salon must never see it
  const order = await m("post", "/sales/orders", { customerId: corner.id, lines: [{ variantId: ids.int100, quantity: 1 }] });
  await m("post", `/sales/orders/${order.id}/confirm`, {});
  await m("post", `/sales/orders/${order.id}/deliveries`, {});
  const inv = await m("post", `/sales/orders/${order.id}/invoice`);
  ids.cornerInvoice = inv.id;
  ids.cornerInvoiceNumber = inv.number;

  // ---------- Advertising client with a design to approve ----------
  // The 8C check needs LUXORA's own Media Council licence on file
  await m("post", "/documents", { type: "MEDIA_COUNCIL_LICENCE", title: "UAE Media Council licence", number: "MC-2026-1188", issuer: "UAE Media Council", isCompanyDoc: true, expiresOn: inDays(365), fileUrl: "https://files.luxora.ae/licences/media.pdf" });
  const client = await mkt("post", "/agency/clients", { companyName: "Noor Beauty Lounge", industry: "salon", emirate: "Dubai", email: NOOR.email });
  await m("post", "/users", { type: "AD_CLIENT", email: NOOR.email, fullName: "Noor Al Hashimi", roleKey: "AD_CLIENT", password: PASSWORD, adClientId: client.id });
  const camp = await mkt("post", "/marketing/campaigns", { name: "Noor Beauty: Winter glow", ownerType: "AGENCY_CLIENT", adClientId: client.id, objective: "LEADS", startDate: today, endDate: inDays(30), budgetAed: 5000, channels: [{ channel: "INSTAGRAM", budgetAed: 5000 }] });
  await mkt("post", `/marketing/campaigns/${camp.id}/compliance-check`, { pricingNotMisleading: true, arabicCopyReviewed: true });
  await mkt("post", `/marketing/campaigns/${camp.id}/submit`);
  await approvePending(camp.id);
  await mkt("post", `/marketing/campaigns/${camp.id}/launch`);
  await mkt("post", `/marketing/campaigns/${camp.id}/metrics`, { rows: [{ channel: "INSTAGRAM", date: today, impressions: 48000, clicks: 960, leads: 24, spendAed: 1800 }] });
  const creative = await mkt("post", "/marketing/creatives", { campaignId: camp.id, title: "Winter glow story", type: "STORY", headlineEn: "Glow all winter", headlineAr: "تألقي طوال الشتاء", bodyEn: "Book your facial at Noor Beauty Lounge.", assets: [{ url: "https://cdn.luxora.ae/c/noor-winter.jpg", mimeType: "image/jpeg", width: 1080, height: 1920 }] });
  await mkt("post", `/marketing/creatives/${creative.id}/submit`);
  await approvePending(creative.id);
  ids.creative = creative.id;

  // ---------- Landing page and tracking link (LUXORA's own campaign) ----------
  const own = await mkt("post", "/marketing/campaigns", { name: "Trade sign-ups winter", objective: "B2B_SIGNUPS", startDate: today, endDate: inDays(30), budgetAed: 1000, channels: [{ channel: "INSTAGRAM", budgetAed: 1000 }] });
  const lp = await mkt("post", "/marketing/landing-pages", {
    slug: "trade-winter",
    title: "Trade prices for UAE salons",
    blocks: [
      { type: "hero", props: { headline: "Trade prices for UAE salons", text: "Niche perfumes for your shelves, delivered from Dubai.", buttonText: "Ask for the price list" } },
      { type: "text", props: { headline: "Why LUXORA", text: "Fast delivery across the seven emirates." } },
      { type: "form", props: { headline: "Get the trade price list", buttonText: "Send my request" } },
    ],
    formFields: [
      { key: "businessName", labelEn: "Business name", labelAr: "اسم النشاط", required: true },
      { key: "email", labelEn: "Email", type: "email", required: true },
      { key: "phone", labelEn: "Mobile", type: "phone" },
      { key: "interestedBrands", labelEn: "Brands you are interested in" },
    ],
    thankYouMsg: "Thank you. Our trade team will send the price list today.",
  });
  await mkt("post", `/marketing/landing-pages/${lp.id}/publish`);
  const link = await mkt("post", `/marketing/campaigns/${own.id}/utm-links`, { destination: "http://localhost:3200/en/shop", source: "instagram", medium: "paid_social", content: "story-1" });
  ids.goCode = link.shortCode;

  mkdirSync("e2e/.auth", { recursive: true });
  writeFileSync(DATA_FILE, JSON.stringify(ids, null, 2));
  await ctx.dispose();
});
