/**
 * The advertising module end to end:
 * 8A  a National Day campaign: 6-point compliance check (fails, fixed, passes) → Manager
 *     approval → AI copy → creative approval → launch → posts, broadcast with consent and
 *     opt-outs, coupon, landing page lead, tracking link → ad spend, CSV results, analytics
 * 8A  influencers: permit check, deal approval, product gift from stock, fee payment
 * 8B  an agency client: proposal → portal acceptance → contract signatures → media budget
 *     top-up / spend / low-balance alert → client approves a design in the portal → banner
 *     booking → monthly agency invoice → payment → report → profitability → refund
 * Every amount is checked against the books.
 */
import { MANAGER, PASSWORD, setup, teardown, TestContext } from "./helpers";

let ctx: TestContext;
let admin: Record<string, string>;
let mkt: Record<string, string>;
let accounts: Record<string, string>;
let client: Record<string, string>;
let otherClient: Record<string, string>;

const ids: Record<string, string> = {};
const api = (path: string) => `/api/v1${path}`;
const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const period = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit" }).format(new Date()); // e.g. 2026-12
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());

const balance = async (code: string) => {
  const tb = await ctx.http().get(api("/finance/reports/trial-balance")).set(admin);
  const line = tb.body.lines.find((l: { code: string }) => l.code === code);
  return line ? Number(line.debit) - Number(line.credit) : 0;
};
const approve = async (entityType: string, entityId: string) => {
  const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { entityType, entityId, status: "PENDING" } });
  const res = await ctx.http().post(api(`/approvals/${req.id}/approve`)).set(admin).send({});
  expect(res.status).toBe(200);
};

beforeAll(async () => {
  ctx = await setup();
  const auth = async (email: string, password?: string) => ({ Authorization: `Bearer ${await ctx.login(email, password)}` });
  admin = await auth(MANAGER.email);
  mkt = await auth("marketing@luxora.ae");
  accounts = await auth("accounts@luxora.ae");
  ids.bank = (await ctx.prisma.bankAccount.findFirstOrThrow()).id;
  ids.warehouse = (await ctx.prisma.warehouse.findUniqueOrThrow({ where: { code: "DXB-DEIRA" } })).id;

  const brand = await ctx.http().post(api("/catalogue/brands")).set(admin).send({ name: "Parfums de Marly", category: "NICHE", originCountryCode: "FR" });
  ids.brand = brand.body.id;
  const product = await ctx.http().post(api("/catalogue/products")).set(admin).send({
    brandId: ids.brand,
    nameEn: "Layton",
    concentration: "EDP",
    gender: "MEN",
    variants: [{ sku: "PDM-LAY-125", sizeMl: 125, weightGrams: 520, wholesaleAAed: 650, wholesaleBAed: 680, wholesaleCAed: 700, retailPriceAed: 1150, minSellingPriceAed: 620 }],
  });
  if (product.status !== 201) throw new Error(JSON.stringify(product.body));
  ids.product = product.body.id;
  ids.variant = product.body.variants[0].id;
  const opening = await ctx.http().post(api("/inventory/opening-stock")).set(admin).send({ lines: [{ variantId: ids.variant, warehouseId: ids.warehouse, batchNo: "LAY-01", quantity: 20, unitCostAed: 400, expiresOn: "2030-06-30" }] });
  expect(opening.status).toBe(201);
  ids.batch = (await ctx.prisma.batch.findFirstOrThrow({ where: { variantId: ids.variant } })).id;
});
afterAll(() => teardown(ctx));

describe("8C. Compliance and the Manager's approval", () => {
  it("creates an in-house National Day campaign", async () => {
    const res = await ctx.http().post(api("/marketing/campaigns")).set(mkt).send({
      name: "National Day 2026: Layton",
      objective: "SALES",
      seasonTag: "NATIONAL_DAY",
      startDate: today,
      endDate: inDays(30),
      budgetAed: 5000,
      brandIds: [ids.brand],
      productIds: [ids.product],
      channels: [{ channel: "INSTAGRAM", budgetAed: 3000 }, { channel: "TIKTOK", budgetAed: 2000 }],
    });
    expect(res.status).toBe(201);
    expect(res.body.code).toMatch(/^LUX-CMP-\d{4}-0001$/);
    expect(res.body.status).toBe("DRAFT");
    ids.campaign = res.body.id;

    const creative = await ctx.http().post(api("/marketing/creatives")).set(mkt).send({ campaignId: ids.campaign, title: "Layton hero", type: "IMAGE", headlineEn: "Proud of the UAE, in every note", bodyEn: "Layton by Parfums de Marly.", assets: [{ url: "https://cdn.luxora.ae/c/layton-hero.jpg", mimeType: "image/jpeg", width: 1080, height: 1350 }] });
    expect(creative.status).toBe(201);
    ids.creative = creative.body.id;

    const influencer = await ctx.http().post(api("/marketing/influencers")).set(mkt).send({ name: "Dubai Scent Diaries", categories: ["fragrance"], profiles: [{ channel: "INSTAGRAM", handle: "@dubaiscentdiaries", followers: 85000, engagementRate: 3.4 }] });
    ids.influencer = influencer.body.id;
    expect(influencer.body.permit).toBeUndefined();
    const deal = await ctx.http().post(api("/marketing/influencers/deals")).set(mkt).send({ influencerId: ids.influencer, campaignId: ids.campaign, feeAed: 1500, deliverables: [{ channel: "INSTAGRAM", type: "REEL", qty: 1 }] });
    expect(deal.status).toBe(201);
    ids.deal = deal.body.id;
  });

  it("fails the 6-point check and explains every problem", async () => {
    const res = await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/compliance-check`)).set(mkt).send({ pricingNotMisleading: true, arabicCopyReviewed: true });
    expect(res.status).toBe(200);
    expect(res.body.passed).toBe(false);
    expect(res.body.check).toMatchObject({ result: "FAILED", brandPermissionOk: false, authenticityProofOk: false, pricingNotMisleading: true, arabicCopyReviewed: false, influencerPermitsOk: false, companyMediaLicenceOk: false });
    expect(res.body.problems.join("\n")).toMatch(/Parfums de Marly/);
    expect(res.body.problems.join("\n")).toMatch(/Dubai Scent Diaries/);
    expect(res.body.problems.join("\n")).toMatch(/Media Council licence/);
    expect((await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/submit`)).set(mkt)).status).toBe(409);
  });

  it("passes once the problems are fixed, then goes to the Manager", async () => {
    await ctx.http().patch(api(`/catalogue/brands/${ids.brand}`)).set(admin).send({ adLogoPermission: true, adPermissionNote: "Distributor letter 2026" }).expect(200);
    await ctx.http().post(api("/documents")).set(admin).send({ type: "SUPPLIER_INVOICE", title: "PDM invoice for LAY-01", batchId: ids.batch, fileUrl: "https://files.luxora.ae/inv/pdm-2026-11.pdf" }).expect(201);
    expect((await ctx.prisma.batch.findUniqueOrThrow({ where: { id: ids.batch } })).authenticityVerified).toBe(true);
    await ctx.http().post(api("/documents")).set(admin).send({ type: "MEDIA_COUNCIL_LICENCE", title: "UAE Media Council licence", number: "MC-2026-1188", issuer: "UAE Media Council", isCompanyDoc: true, expiresOn: inDays(365), fileUrl: "https://files.luxora.ae/licences/media.pdf" }).expect(201);
    await ctx.http().patch(api(`/marketing/creatives/${ids.creative}`)).set(mkt).send({ headlineAr: "فخر الإمارات في كل نفحة", bodyAr: "لايتون من بارفان دي مارلي." }).expect(200);
    await ctx.http().patch(api(`/marketing/influencers/${ids.influencer}`)).set(mkt).send({ mediaPermitNo: "UAE-ADV-55821", mediaPermitExpiry: inDays(200) }).expect(200);

    const res = await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/compliance-check`)).set(mkt).send({ pricingNotMisleading: true, arabicCopyReviewed: true, notes: "Arabic checked by Huda" });
    expect(res.body.passed).toBe(true);
    expect(res.body.problems).toEqual([]);

    const submit = await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/submit`)).set(mkt);
    expect(submit.status).toBe(200);
    expect(submit.body.campaign.status).toBe("PENDING_APPROVAL");
    // Marketing can't approve its own campaign
    expect((await ctx.http().post(api(`/approvals/${submit.body.approvalRequestId}/approve`)).set(mkt).send({})).status).toBe(403);
    await approve("Campaign", ids.campaign);
    const c = await ctx.prisma.campaign.findUniqueOrThrow({ where: { id: ids.campaign } });
    expect(c.status).toBe("APPROVED");
    expect(c.approvedAt).not.toBeNull();
    // An approved campaign can't be quietly edited
    expect((await ctx.http().patch(api(`/marketing/campaigns/${ids.campaign}`)).set(mkt).send({ budgetAed: 50000 })).status).toBe(409);
  });
});

describe("8A. Creatives and the AI copy assistant", () => {
  it("drafts copy in English and Arabic for a product", async () => {
    const res = await ctx.http().post(api("/marketing/creatives/ai-copy")).set(mkt).send({ tone: "NATIONAL_DAY", productId: ids.product, offer: "15% off with code UAE55", channel: "INSTAGRAM" });
    expect(res.status).toBe(200);
    expect(res.body.en).toHaveLength(3);
    expect(res.body.ar).toHaveLength(3);
    expect(res.body.en[0].body).toContain("Parfums de Marly Layton");
    expect(res.body.en[0].body).toContain("15% off with code UAE55");
    expect(res.body.ar[0].headline).toMatch(/[؀-ۿ]/);
    expect(res.body.en[0].hashtags).toContain("eidaletihad");
    expect(await ctx.prisma.aiContentGeneration.count()).toBe(2);
  });

  it("needs the Manager's approval before a creative can be used, then goes live with the campaign", async () => {
    const submit = await ctx.http().post(api(`/marketing/creatives/${ids.creative}/submit`)).set(mkt);
    expect(submit.body.creative.status).toBe("IN_REVIEW");
    await approve("AdCreative", ids.creative);
    expect((await ctx.http().get(api(`/marketing/creatives/${ids.creative}`)).set(mkt)).body.status).toBe("APPROVED");

    const launch = await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/launch`)).set(mkt);
    expect(launch.body.status).toBe("LIVE");
    expect((await ctx.prisma.adCreative.findUniqueOrThrow({ where: { id: ids.creative } })).status).toBe("LIVE");
  });
});

describe("8A. Posts, broadcasts, coupons, landing pages and tracking links", () => {
  it("schedules posts only with approved creatives", async () => {
    const acct = await ctx.http().post(api("/marketing/social-accounts")).set(mkt).send({ channel: "INSTAGRAM", name: "@luxora.perfumes", externalId: "17841400000000001" });
    ids.social = acct.body.id;
    expect(acct.body.accessTokenEnc).toBeUndefined();
    const post = await ctx.http().post(api("/marketing/social-posts")).set(mkt).send({ socialAccountId: ids.social, campaignId: ids.campaign, creativeId: ids.creative, caption: "Eid Al Etihad Mubarak 🇦🇪 #luxora", scheduledAt: new Date(Date.now() + 2 * 3_600_000).toISOString() });
    expect(post.status).toBe(201);
    expect(post.body.status).toBe("SCHEDULED");

    const draft = await ctx.http().post(api("/marketing/creatives")).set(mkt).send({ campaignId: ids.campaign, title: "Unreviewed story", type: "STORY", headlineEn: "x", assets: [{ url: "https://cdn.luxora.ae/c/s.jpg", mimeType: "image/jpeg" }] });
    const blocked = await ctx.http().post(api("/marketing/social-posts")).set(mkt).send({ socialAccountId: ids.social, campaignId: ids.campaign, creativeId: draft.body.id, caption: "x", scheduledAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(blocked.status).toBe(409);

    const published = await ctx.http().post(api(`/marketing/social-posts/${post.body.id}/published`)).set(mkt).send({ externalPostId: "ig_9001" });
    expect(published.body.status).toBe("PUBLISHED");
  });

  it("sends a broadcast only to people who agreed and haven't opted out", async () => {
    const base = { type: "SALON" as const, emirate: "Dubai", status: "ACTIVE" as const };
    await ctx.prisma.customer.createMany({
      data: [
        { ...base, code: "CUS-9001", companyName: "Noor Salon", contactName: "Noor", email: "noor@noorsalon.ae", marketingOptIn: true },
        { ...base, code: "CUS-9002", companyName: "Silent Spa", email: "info@silentspa.ae", marketingOptIn: false },
        { ...base, code: "CUS-9003", companyName: "Gone Beauty", email: "hello@gonebeauty.ae", marketingOptIn: true },
        { ...base, code: "CUS-9004", companyName: "Sharjah Glow", emirate: "Sharjah", email: "glow@sharjahglow.ae", marketingOptIn: true },
      ],
    });
    // Unsubscribe link: public, no login
    await ctx.http().post(api("/public/unsubscribe")).send({ channel: "EMAIL", address: "Hello@GoneBeauty.ae" }).expect(200);

    const segment = await ctx.http().post(api("/marketing/segments")).set(mkt).send({ name: "Dubai salons", rules: { audience: "B2B", customerTypes: ["SALON"], emirates: ["Dubai"] } });
    const preview = await ctx.http().get(api(`/marketing/segments/${segment.body.id}/preview?channel=EMAIL`)).set(mkt);
    expect(preview.body).toMatchObject({ reachable: 1, skippedNoConsent: 1, skippedOptOut: 1 });

    expect((await ctx.http().post(api("/marketing/templates")).set(mkt).send({ channel: "WHATSAPP", name: "x", locale: "EN", body: "x" })).status).toBe(400); // needs a Meta-approved template
    const template = await ctx.http().post(api("/marketing/templates")).set(mkt).send({ channel: "EMAIL", name: "National Day trade offer", locale: "EN", subject: "National Day prices", body: "Hi {{customerName}}, use {{couponCode}} for 15% off Layton." });
    const broadcast = await ctx.http().post(api("/marketing/broadcasts")).set(mkt).send({ name: "Dubai salons: National Day", channel: "EMAIL", campaignId: ids.campaign, segmentId: segment.body.id, templateId: template.body.id });
    const sent = await ctx.http().post(api(`/marketing/broadcasts/${broadcast.body.id}/send`)).set(mkt).send({ vars: { couponCode: "UAE55" } });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ queued: 1, preview: "Hi Noor, use UAE55 for 15% off Layton." });
    expect(sent.body.broadcast.status).toBe("SENDING");
    const recipients = await ctx.prisma.broadcastRecipient.findMany({ where: { broadcastId: broadcast.body.id } });
    expect(recipients.map((r) => r.address)).toEqual(["noor@noorsalon.ae"]);
    expect((await ctx.http().post(api(`/marketing/broadcasts/${broadcast.body.id}/send`)).set(mkt).send({})).status).toBe(409); // not twice
  });

  it("checks coupons against the promotion rules", async () => {
    expect((await ctx.http().post(api("/marketing/promotions")).set(mkt).send({ name: "Too good", type: "PERCENT_OFF", value: 95, startsAt: today, endsAt: inDays(10) })).status).toBe(400);
    const promo = await ctx.http().post(api("/marketing/promotions")).set(mkt).send({ name: "National Day 15%", type: "PERCENT_OFF", value: 15, minOrderAed: 500, appliesTo: "BOTH", campaignId: ids.campaign, startsAt: today, endsAt: inDays(10) });
    expect(promo.status).toBe(201);
    const coupon = await ctx.http().post(api(`/marketing/promotions/${promo.body.id}/coupons`)).set(mkt).send({ code: "UAE55", maxUses: 100 });
    expect(coupon.body[0].code).toBe("UAE55");
    const influencerCodes = await ctx.http().post(api(`/marketing/promotions/${promo.body.id}/coupons`)).set(mkt).send({ prefix: "DSD", count: 3, influencerId: ids.influencer });
    expect(influencerCodes.body).toHaveLength(3);
    expect(influencerCodes.body[0].code).toMatch(/^DSD[A-Z0-9]{6}$/);

    const ok = await ctx.http().get(api("/marketing/coupons/uae55/check?orderAed=1150")).set(mkt);
    expect(ok.body).toMatchObject({ valid: true, discountAed: "172.50", orderAfterDiscountAed: "977.50" });
    const small = await ctx.http().get(api("/marketing/coupons/UAE55/check?orderAed=400")).set(mkt);
    expect(small.body).toMatchObject({ valid: false, reason: "Minimum order is AED 500.00" });
  });

  it("turns a landing page form into a CRM lead credited to the campaign", async () => {
    const page = await ctx.http().post(api("/marketing/landing-pages")).set(mkt).send({
      slug: "national-day-trade",
      title: "National Day trade prices",
      campaignId: ids.campaign,
      blocks: [{ type: "hero", props: { headline: "Trade prices for UAE retailers" } }, { type: "form", props: {} }],
      formFields: [{ key: "businessName", labelEn: "Business name", required: true }, { key: "email", labelEn: "Email", type: "email", required: true }, { key: "phone", labelEn: "Mobile", type: "phone" }],
    });
    expect(page.status).toBe(201);
    expect((await ctx.http().get(api("/public/lp/national-day-trade"))).status).toBe(404); // not published yet
    await ctx.http().post(api(`/marketing/landing-pages/${page.body.id}/publish`)).set(mkt).expect(200);

    const view = await ctx.http().get(api("/public/lp/national-day-trade"));
    expect(view.status).toBe(200);
    expect(view.body.blocks).toHaveLength(2);
    expect(view.body.createdById).toBeUndefined();

    expect((await ctx.http().post(api("/public/lp/national-day-trade/submit")).send({ data: { email: "a@b.ae" } })).status).toBe(400);
    const submit = await ctx.http().post(api("/public/lp/national-day-trade/submit")).send({ data: { businessName: "Al Ain Fragrance House", email: "buy@alainfh.ae", phone: "+971501112233", sneaky: "ignored" }, utmSource: "instagram", utmMedium: "paid_social", utmCampaign: "national-day" });
    expect(submit.status).toBe(201);

    const lead = await ctx.prisma.lead.findFirstOrThrow({ where: { companyName: "Al Ain Fragrance House" }, include: { leadSource: true } });
    expect(lead).toMatchObject({ campaignId: ids.campaign, landingPageId: page.body.id, utmSource: "instagram", email: "buy@alainfh.ae" });
    expect(lead.leadSource?.name).toBe("Landing page");
    const submission = await ctx.prisma.landingPageSubmission.findFirstOrThrow({ where: { leadId: lead.id } });
    expect(submission.data).toEqual({ businessName: "Al Ain Fragrance House", email: "buy@alainfh.ae", phone: "+971501112233" });
    expect(await ctx.prisma.campaignAttribution.count({ where: { campaignId: ids.campaign, kind: "LEAD", refId: lead.id } })).toBe(1);
    expect((await ctx.prisma.landingPage.findUniqueOrThrow({ where: { id: page.body.id } })).views).toBe(1);
  });

  it("counts clicks on short tracking links", async () => {
    const link = await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/utm-links`)).set(mkt).send({ destination: "https://luxora.ae/brands/parfums-de-marly", source: "instagram", medium: "paid_social", content: "reel-1" });
    expect(link.status).toBe(201);
    expect(link.body.url).toBe(`https://luxora.ae/brands/parfums-de-marly?utm_source=instagram&utm_medium=paid_social&utm_campaign=${link.body.utmCampaign}&utm_content=reel-1`);
    const go = await ctx.http().get(api(`/public/go/${link.body.shortCode}`));
    expect(go.status).toBe(302);
    expect(go.headers.location).toBe(link.body.url);
    expect((await ctx.prisma.utmLink.findUniqueOrThrow({ where: { id: link.body.id } })).clicks).toBe(1);
    expect((await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/utm-links`)).set(mkt).send({ destination: "javascript:alert(1)", source: "x", medium: "y" })).status).toBe(400);
  });
});

describe("8A. Ad spend, results and return on ad spend", () => {
  it("posts ad spend to the Advertising account", async () => {
    for (const [channel, amountAed] of [["INSTAGRAM", 1200], ["TIKTOK", 800]] as const) {
      const res = await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/spend`)).set(mkt).send({ channel, date: today, amountAed, reference: `${channel}-INV-11` });
      expect(res.status).toBe(201);
    }
    expect((await ctx.prisma.campaign.findUniqueOrThrow({ where: { id: ids.campaign } })).spentAed.toString()).toBe("2000");
    expect(await balance("6000")).toBe(2000);
  });

  it("imports a results CSV from the ad platforms", async () => {
    const csv = ["Date,Channel,Impressions,Clicks,Leads,Amount spent (AED),Revenue", `${today},Instagram,"50,000",1000,20,1200.00,0`, `${today},TikTok,30000,600,10,800,0`].join("\n");
    const res = await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/metrics/import-csv`)).set(mkt).send({ csv });
    expect(res.status).toBe(201);
    expect(res.body.imported).toBe(2);
    const bad = await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/metrics/import-csv`)).set(mkt).send({ csv: "date,channel,clicks\nnot-a-date,FAX,1" });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0]).toMatch(/^Row 2/);
  });

  it("works out CTR, CPC, CPM, CPL and ROAS", async () => {
    await ctx.http().post(api(`/marketing/campaigns/${ids.campaign}/attributions`)).set(mkt).send({ kind: "ORDER", refId: "walk-in-order-1", revenueAed: 9000, touchpoint: "coupon" }).expect(201);
    const res = await ctx.http().get(api(`/marketing/campaigns/${ids.campaign}/analytics`)).set(mkt);
    expect(res.body.totals).toMatchObject({ impressions: 80000, clicks: 1600, leads: 30, spendAed: "2000.00", revenueAed: "9000.00", ctrPct: "2.00", cpcAed: "1.25", cpmAed: "25.00", cplAed: "66.67", roas: "4.50" });
    expect(res.body.attribution).toMatchObject({ leads: 1, orders: 1 });
    expect(res.body.budgetUsedPct).toBe("40.00");
    const ig = res.body.byChannel.find((c: { channel: string }) => c.channel === "INSTAGRAM");
    expect(ig).toMatchObject({ impressions: 50000, clicks: 1000, ctrPct: "2.00", cpcAed: "1.20" });

    const dash = await ctx.http().get(api("/marketing/analytics")).set(mkt);
    expect(dash.body.campaigns[0]).toMatchObject({ code: expect.stringMatching(/CMP/), roas: "4.50" });
  });
});

describe("8A. Influencers", () => {
  it("won't book an influencer whose permit ends before the campaign", async () => {
    const short = await ctx.http().post(api("/marketing/influencers")).set(mkt).send({ name: "Short Permit", mediaPermitNo: "UAE-ADV-1", mediaPermitExpiry: inDays(5) });
    const deal = await ctx.http().post(api("/marketing/influencers/deals")).set(mkt).send({ influencerId: short.body.id, campaignId: ids.campaign, feeAed: 900, deliverables: [{ channel: "TIKTOK", type: "VIDEO", qty: 1 }] });
    const res = await ctx.http().post(api(`/marketing/influencers/deals/${deal.body.id}/submit`)).set(mkt);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Media Council permit/);
  });

  it("approves a deal, gifts stock at cost, and pays the fee as ad spend", async () => {
    await ctx.http().post(api(`/marketing/influencers/deals/${ids.deal}/submit`)).set(mkt).expect(200);
    await approve("InfluencerDeal", ids.deal);

    const gift = await ctx.http().post(api(`/marketing/influencers/${ids.influencer}/gifts`)).set(mkt).send({ dealId: ids.deal, variantId: ids.variant, quantity: 2 });
    expect(gift.status).toBe(201);
    expect(gift.body.costAed).toBe("800");
    const stock = await ctx.http().get(api(`/inventory/stock/${ids.variant}`)).set(admin);
    expect(stock.body.onHand).toBe(18);
    expect(await balance("5120")).toBe(800);

    expect((await ctx.http().post(api(`/marketing/influencers/deals/${ids.deal}/pay`)).set(mkt).send({ bankAccountId: ids.bank })).status).toBe(409); // not published yet
    await ctx.http().post(api(`/marketing/influencers/deals/${ids.deal}/published`)).set(mkt).send({ postUrls: ["https://instagram.com/reel/abc"] }).expect(200);
    const pay = await ctx.http().post(api(`/marketing/influencers/deals/${ids.deal}/pay`)).set(mkt).send({ bankAccountId: ids.bank, reference: "TT-7781" });
    expect(pay.status).toBe(200);
    expect(pay.body.deal.status).toBe("PAID");
    expect(pay.body.payment).toMatchObject({ direction: "MADE", amount: "1500", influencerId: ids.influencer });
    expect(await balance("6000")).toBe(3500);
    expect((await ctx.prisma.campaign.findUniqueOrThrow({ where: { id: ids.campaign } })).spentAed.toString()).toBe("3500");

    const profile = await ctx.http().get(api(`/marketing/influencers/${ids.influencer}`)).set(mkt);
    expect(profile.body.totals.costAed).toBe("2300.00"); // fee 1,500 + products 800
    expect(profile.body.permit.valid).toBe(true);
  });
});

describe("8B. Agency services for an outside client", () => {
  it("creates the client and their portal login", async () => {
    const c = await ctx.http().post(api("/agency/clients")).set(mkt).send({ companyName: "Noor Beauty Lounge", industry: "salon", emirate: "Dubai", trn: "100223344556677", email: "owner@noorbeauty.ae" });
    expect(c.status).toBe(201);
    expect(c.body.code).toBe("AGC-0001");
    ids.client = c.body.id;
    const other = await ctx.http().post(api("/agency/clients")).set(mkt).send({ companyName: "Other Retailer" });
    ids.otherClient = other.body.id;

    for (const [email, adClientId] of [["owner@noorbeauty.ae", ids.client], ["boss@other.ae", ids.otherClient]]) {
      await ctx.http().post(api("/users")).set(admin).send({ type: "AD_CLIENT", email, fullName: "Portal User", roleKey: "AD_CLIENT", password: PASSWORD, adClientId }).expect(201);
    }
    client = { Authorization: `Bearer ${await ctx.login("owner@noorbeauty.ae")}` };
    otherClient = { Authorization: `Bearer ${await ctx.login("boss@other.ae")}` };
    expect((await ctx.http().get(api("/agency/clients")).set(client)).status).toBe(403);
    expect((await ctx.http().get(api("/portal/client/dashboard")).set(admin)).status).toBe(403); // staff have no client
  });

  it("proposal: Manager approves, client accepts in the portal, both sign", async () => {
    const pkgs = await ctx.http().get(api("/agency/packages")).set(mkt);
    const pkg = (key: string) => pkgs.body.find((p: { key: string }) => p.key === key).id;
    const p = await ctx.http().post(api("/agency/proposals")).set(mkt).send({
      adClientId: ids.client,
      brief: "Grow bookings and retail perfume sales on Instagram during DSF.",
      mediaBudgetAed: 10000,
      items: [{ packageId: pkg("SMM_PRO") }, { packageId: pkg("PAID_ADS_MGMT") }],
    });
    expect(p.status).toBe(201);
    expect(p.body).toMatchObject({ subtotal: "9000", vatAmount: "450", total: "9450", status: "DRAFT" });
    ids.proposal = p.body.id;

    expect((await ctx.http().get(api("/portal/client/proposals")).set(client)).body).toHaveLength(0); // not sent yet
    await ctx.http().post(api(`/agency/proposals/${ids.proposal}/submit`)).set(mkt).expect(200);
    await approve("AgencyProposal", ids.proposal);
    const seen = await ctx.http().get(api("/portal/client/proposals")).set(client);
    expect(seen.body).toHaveLength(1);
    expect(seen.body[0].status).toBe("SENT");
    expect((await ctx.http().post(api(`/portal/client/proposals/${ids.proposal}/accept`)).set(otherClient)).status).toBe(404);

    const contract = await ctx.http().post(api(`/portal/client/proposals/${ids.proposal}/accept`)).set(client);
    expect(contract.status).toBe(200);
    expect(contract.body).toMatchObject({ status: "DRAFT", billingModel: "MONTHLY_RETAINER", monthlyFeeAed: "7500" });
    expect(contract.body.items).toHaveLength(2);
    ids.contract = contract.body.id;

    await ctx.http().post(api(`/portal/client/contracts/${ids.contract}/sign`)).set(client).expect(200);
    expect((await ctx.http().post(api(`/agency/contracts/${ids.contract}/sign`)).set(mkt)).status).toBe(409); // only the signatory
    const signed = await ctx.http().post(api(`/agency/contracts/${ids.contract}/sign`)).set(admin);
    expect(signed.body.status).toBe("ACTIVE");
    expect((await ctx.prisma.adClient.findUniqueOrThrow({ where: { id: ids.client } })).status).toBe("ACTIVE");
  });

  it("keeps the client's ad money in a separate media budget", async () => {
    const camp = await ctx.http().post(api("/marketing/campaigns")).set(mkt).send({ name: "Noor Beauty: DSF", ownerType: "AGENCY_CLIENT", adClientId: ids.client, adContractId: ids.contract, objective: "LEADS", startDate: today, endDate: inDays(40), budgetAed: 10000, channels: [{ channel: "INSTAGRAM", budgetAed: 10000 }] });
    ids.agencyCampaign = camp.body.id;
    await ctx.http().post(api(`/marketing/campaigns/${ids.agencyCampaign}/compliance-check`)).set(mkt).send({ pricingNotMisleading: true, arabicCopyReviewed: true }).expect(200);
    await ctx.http().post(api(`/marketing/campaigns/${ids.agencyCampaign}/submit`)).set(mkt).expect(200);
    await approve("Campaign", ids.agencyCampaign);
    await ctx.http().post(api(`/marketing/campaigns/${ids.agencyCampaign}/launch`)).set(mkt).expect(200);

    const budget = await ctx.http().post(api("/agency/media-budgets")).set(mkt).send({ adClientId: ids.client, contractId: ids.contract, name: "DSF Meta budget", plannedAed: 10000 });
    expect(budget.body.isApproved).toBe(false);
    ids.budget = budget.body.id;
    const early = await ctx.http().post(api(`/marketing/campaigns/${ids.agencyCampaign}/spend`)).set(mkt).send({ channel: "INSTAGRAM", date: today, amountAed: 100, mediaBudgetId: ids.budget });
    expect(early.status).toBe(409);
    await approve("MediaBudget", ids.budget);

    const top = await ctx.http().post(api(`/agency/media-budgets/${ids.budget}/top-ups`)).set(mkt).send({ amountAed: 10000, bankAccountId: ids.bank, reference: "NOOR-TT-01" });
    expect(top.status).toBe(201);
    expect(top.body.budget).toMatchObject({ balanceAed: "10000.00", isLow: false });
    expect(await balance("2150")).toBe(-10000); // a liability: LUXORA holds the client's money

    await ctx.http().post(api(`/marketing/campaigns/${ids.agencyCampaign}/spend`)).set(mkt).send({ channel: "INSTAGRAM", date: today, amountAed: 6000 }).expect(201);
    const over = await ctx.http().post(api(`/marketing/campaigns/${ids.agencyCampaign}/spend`)).set(mkt).send({ channel: "INSTAGRAM", date: today, amountAed: 4500 });
    expect(over.status).toBe(409);
    expect(over.body.balanceAed).toBe("4000.00");
    await ctx.http().post(api(`/marketing/campaigns/${ids.agencyCampaign}/spend`)).set(mkt).send({ channel: "INSTAGRAM", date: today, amountAed: 3600 }).expect(201);

    const after = await ctx.http().get(api(`/agency/media-budgets/${ids.budget}`)).set(mkt);
    expect(after.body).toMatchObject({ toppedUpAed: "10000.00", spentAed: "9600.00", balanceAed: "400.00", isLow: true });
    expect(await balance("2150")).toBe(-400);
    expect(await balance("6000")).toBe(3500); // the client's spend is not LUXORA's advertising cost
    const alert = await ctx.prisma.notification.findFirst({ where: { title: "Client media budget is low", user: { email: MANAGER.email } } });
    expect(alert?.body).toContain("AED 400.00 left");

    const portal = await ctx.http().get(api("/portal/client/media-budgets")).set(client);
    expect(portal.body[0]).toMatchObject({ balanceAed: "400.00", spentAed: "9600.00" });
    expect(portal.body[0].spends).toHaveLength(2);
  });

  it("the Manager approves a design first, then the client approves it in the portal", async () => {
    const cr = await ctx.http().post(api("/marketing/creatives")).set(mkt).send({ campaignId: ids.agencyCampaign, title: "Noor DSF banner", type: "BANNER", headlineEn: "DSF glow-up offers", headlineAr: "عروض مهرجان دبي للتسوق", assets: [{ url: "https://cdn.luxora.ae/c/noor-dsf.jpg", mimeType: "image/jpeg", width: 1920, height: 640 }] });
    expect(cr.body.adClientId).toBe(ids.client);
    ids.clientCreative = cr.body.id;
    await ctx.http().post(api(`/marketing/creatives/${ids.clientCreative}/submit`)).set(mkt).expect(200);
    expect((await ctx.http().get(api("/portal/client/creatives")).set(client)).body).toHaveLength(0); // the Manager hasn't seen it yet
    expect((await ctx.http().post(api(`/portal/client/creatives/${ids.clientCreative}/decision`)).set(client).send({ decision: "APPROVED" })).status).toBe(403);

    await approve("AdCreative", ids.clientCreative);
    expect((await ctx.prisma.adCreative.findUniqueOrThrow({ where: { id: ids.clientCreative } })).status).toBe("IN_REVIEW");
    const list = await ctx.http().get(api("/portal/client/creatives")).set(client);
    expect(list.body).toHaveLength(1);
    expect((await ctx.http().get(api("/portal/client/creatives")).set(otherClient)).body).toHaveLength(0);
    expect((await ctx.http().post(api(`/portal/client/creatives/${ids.clientCreative}/decision`)).set(otherClient).send({ decision: "APPROVED" })).status).toBe(404);

    const ok = await ctx.http().post(api(`/portal/client/creatives/${ids.clientCreative}/decision`)).set(client).send({ decision: "APPROVED", comment: "Love it" });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("APPROVED");
  });

  it("books LUXORA banner space without double-booking", async () => {
    const slots = await ctx.http().get(api("/agency/slots")).set(mkt);
    const hero = slots.body.find((s: { placement: string }) => s.placement === "home.hero");
    const sidebar = slots.body.find((s: { placement: string }) => s.placement === "brand.sidebar");
    const start = new Date(Date.now() + DAY).toISOString();
    const end = new Date(Date.now() + 15 * DAY).toISOString();

    const booking = await ctx.http().post(api("/agency/bookings")).set(mkt).send({ slotId: hero.id, adClientId: ids.client, campaignId: ids.agencyCampaign, startsAt: start, endsAt: end });
    expect(booking.status).toBe(201);
    expect(booking.body).toMatchObject({ status: "HELD", priceAed: "5000" }); // 2 weeks × AED 2,500
    expect((await ctx.http().post(api(`/agency/bookings/${booking.body.id}/confirm`)).set(mkt)).status).toBe(409); // no creative yet
    await ctx.http().patch(api(`/agency/bookings/${booking.body.id}`)).set(mkt).send({ creativeId: ids.clientCreative }).expect(200);
    expect((await ctx.http().post(api(`/agency/bookings/${booking.body.id}/confirm`)).set(mkt)).body.status).toBe("CONFIRMED");

    await ctx.http().post(api("/agency/bookings")).set(mkt).send({ slotId: sidebar.id, adClientId: ids.otherClient, startsAt: start, endsAt: end }).expect(201);
    const clash = await ctx.http().post(api("/agency/bookings")).set(mkt).send({ slotId: sidebar.id, adClientId: ids.client, startsAt: new Date(Date.now() + 5 * DAY).toISOString(), endsAt: new Date(Date.now() + 9 * DAY).toISOString() });
    expect(clash.status).toBe(409);
  });

  it("raises the monthly agency invoice: retainer, % of spend (with minimum) and banner space", async () => {
    const inv = await ctx.http().post(api(`/agency/contracts/${ids.contract}/invoice`)).set(accounts).send({ period });
    expect(inv.status).toBe(201);
    // SMM Pro 7,500 + ads management max(15% × 9,600 = 1,440, minimum 1,500) + hero banner 5,000
    expect(inv.body).toMatchObject({ type: "AGENCY_INVOICE", status: "ISSUED", subtotal: "14000", vatAmount: "700", total: "14700", customerTrn: "100223344556677", signatoryName: "Althaf Najeeb", servicePeriod: period });
    expect(inv.body.lines.map((l: { lineTotal: string }) => l.lineTotal)).toEqual(["7500", "1500", "5000"]);
    expect(inv.body.lines[1].description).toContain("15% of AED 9600.00");
    ids.agencyInvoice = inv.body.id;
    expect(await balance("4100")).toBe(-9000);
    expect(await balance("4200")).toBe(-5000);
    expect((await ctx.http().post(api(`/agency/contracts/${ids.contract}/invoice`)).set(accounts).send({ period })).status).toBe(409); // not twice

    const vat = await ctx.http().get(api(`/finance/vat/report?from=${period}-01&to=${today}`)).set(accounts);
    expect(vat.body.boxes["1b"]).toMatchObject({ amountAed: "14000.00", vatAed: "700.00" }); // Dubai

    await ctx.http().post(api("/finance/payments")).set(accounts).send({ direction: "RECEIVED", method: "BANK_TRANSFER", amount: 14700, adClientId: ids.client, bankAccountId: ids.bank, autoAllocate: true }).expect(201);
    const paid = await ctx.http().get(api("/portal/client/invoices")).set(client);
    expect(paid.body[0]).toMatchObject({ status: "PAID", amountPaid: "14700" });
  });

  it("sends a monthly report the client sees in the portal", async () => {
    await ctx.http().post(api(`/marketing/campaigns/${ids.agencyCampaign}/metrics`)).set(mkt).send({ rows: [{ channel: "INSTAGRAM", date: today, impressions: 120000, clicks: 2400, leads: 64, spendAed: 9600 }] }).expect(201);
    const report = await ctx.http().post(api("/agency/reports")).set(mkt).send({ adClientId: ids.client, period, recommendations: "Shift 20% of budget to Reels." });
    expect(report.status).toBe(201);
    expect(report.body.summary.totals).toMatchObject({ impressions: 120000, clicks: 2400, leads: 64, spendAed: "9600.00", ctrPct: "2.00", cpcAed: "4.00", cplAed: "150.00" });
    expect((await ctx.http().get(api("/portal/client/reports")).set(client)).body).toHaveLength(0);
    await ctx.http().post(api(`/agency/reports/${report.body.id}/send`)).set(mkt).expect(200);
    const seen = await ctx.http().get(api("/portal/client/reports")).set(client);
    expect(seen.body[0]).toMatchObject({ period, recommendations: "Shift 20% of budget to Reels." });

    const dash = await ctx.http().get(api("/portal/client/dashboard")).set(client);
    expect(dash.body).toMatchObject({ amountDueAed: "0.00", designsWaitingForYou: 0, latestReport: { period } });
    expect(dash.body.campaigns[0].performance.spendAed).toBe("9600.00");
    expect(dash.body.campaigns[0].ownerId).toBeUndefined();
    expect((await ctx.http().get(api(`/portal/client/campaigns/${ids.agencyCampaign}`)).set(otherClient)).status).toBe(404);
    expect((await ctx.http().get(api(`/portal/client/campaigns/${ids.campaign}`)).set(client)).status).toBe(404); // LUXORA's own campaign
  });

  it("shows agency profit per client and refunds unused media money", async () => {
    await ctx.http().post(api("/agency/time")).set(mkt).send({ adClientId: ids.client, minutes: 600, hourlyCostAed: 100, date: today, note: "Content shoot + edits" }).expect(201);
    const p = await ctx.http().get(api(`/agency/clients/${ids.client}/profitability`)).set(mkt);
    expect(p.body).toEqual({ revenueAed: "14000.00", hours: "10.00", teamCostAed: "1000.00", directCostAed: "0.00", profitAed: "13000.00", marginPct: "92.86" });

    expect((await ctx.http().post(api(`/agency/media-budgets/${ids.budget}/refund`)).set(mkt).send({ amountAed: 500, bankAccountId: ids.bank })).status).toBe(400);
    const refund = await ctx.http().post(api(`/agency/media-budgets/${ids.budget}/refund`)).set(mkt).send({ amountAed: 400, bankAccountId: ids.bank, reference: "REFUND-NOOR" });
    expect(refund.body).toMatchObject({ balanceAed: "0.00", isActive: false });
    expect(await balance("2150")).toBe(0);
  });
});

describe("The books after all of it", () => {
  it("still balance", async () => {
    const tb = await ctx.http().get(api("/finance/reports/trial-balance")).set(admin);
    expect(tb.body.balanced).toBe(true);
    // Bank: −2,000 in-house spend −1,500 influencer +10,000 top-up −9,600 client spend +14,700 invoice −400 refund
    expect(await balance("1010")).toBe(11200);
    const bs = await ctx.http().get(api("/finance/reports/balance-sheet")).set(admin);
    expect(bs.body.balanced).toBe(true);
  });
});
