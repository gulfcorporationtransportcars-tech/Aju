import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { Channel, Prisma } from "@luxora/db";
import { buildUtmUrl, d, PERMISSIONS, promotionDiscount, renderTemplate, shortCode } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { Money, PageQuery, skipTake, toPage } from "../common/http/pagination";
import { zod } from "../common/http/zod.pipe";
import { PrismaService, Tx } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { CHANNELS } from "./campaigns.controller";

const ChannelEnum = z.enum(CHANNELS);
const MESSAGE_CHANNELS = ["EMAIL", "WHATSAPP", "SMS"] as const;
/** Campaign states in which its posts, broadcasts and pages may go out. */
const RUNNABLE = ["APPROVED", "LIVE"];

const CalendarBody = z.object({ campaignId: z.string().optional(), title: z.string().min(1), channel: ChannelEnum, status: z.enum(["IDEA", "PLANNED", "IN_PRODUCTION", "SCHEDULED", "PUBLISHED", "CANCELLED"]).default("PLANNED"), scheduledAt: z.coerce.date(), notes: z.string().optional(), assigneeId: z.string().optional() });
const SocialAccountBody = z.object({ channel: ChannelEnum, name: z.string().min(1), externalId: z.string().min(1), adClientId: z.string().optional(), isActive: z.boolean().default(true) });
const SocialPostBody = z.object({ socialAccountId: z.string(), campaignId: z.string().optional(), creativeId: z.string().optional(), calendarItemId: z.string().optional(), caption: z.string().min(1).max(2200), scheduledAt: z.coerce.date() });

/** Audience rules. All set fields must match. */
const SegmentRules = z.object({
  audience: z.enum(["B2B", "RETAIL"]),
  customerTypes: z.array(z.string()).optional(),
  emirates: z.array(z.string()).optional(),
  countryCodes: z.array(z.string()).optional(),
  priceTiers: z.array(z.enum(["A", "B", "C", "EXPORT", "CUSTOM"])).optional(),
  boughtBrandIds: z.array(z.string()).optional(), // bought any of these brands
  customerStatus: z.array(z.string()).optional(),
});
type SegmentRules = z.infer<typeof SegmentRules>;
const SegmentBody = z.object({ name: z.string().min(1), description: z.string().optional(), rules: SegmentRules, isDynamic: z.boolean().default(true) });
const TemplateBody = z.object({ channel: z.enum(MESSAGE_CHANNELS), name: z.string().min(1), locale: z.enum(["EN", "AR"]), subject: z.string().optional(), body: z.string().min(1), waTemplateName: z.string().optional() });
const BroadcastBody = z.object({ name: z.string().min(1), channel: z.enum(MESSAGE_CHANNELS), campaignId: z.string().optional(), segmentId: z.string(), templateId: z.string(), scheduledAt: z.coerce.date().optional(), vars: z.record(z.string()).default({}) });
const OptOutBody = z.object({ channel: z.enum(MESSAGE_CHANNELS), address: z.string().min(3), reason: z.string().optional() });

const PromotionBody = z
  .object({
    name: z.string().min(1),
    type: z.enum(["PERCENT_OFF", "AMOUNT_OFF", "BUNDLE", "BUY_X_GET_Y", "VOLUME_DISCOUNT", "FLASH_SALE", "FREE_SHIPPING"]),
    campaignId: z.string().optional(),
    appliesTo: z.enum(["B2B", "RETAIL", "BOTH"]).default("RETAIL"),
    value: Money.optional(),
    minOrderAed: Money.optional(),
    minQty: z.number().int().positive().optional(),
    rules: z.record(z.unknown()).optional(),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    isActive: z.boolean().default(true),
    items: z.array(z.object({ variantId: z.string(), isReward: z.boolean().default(false) })).default([]),
  })
  .refine((p) => p.endsAt > p.startsAt, { message: "The end date must be after the start date", path: ["endsAt"] })
  .refine((p) => !["PERCENT_OFF", "FLASH_SALE", "VOLUME_DISCOUNT"].includes(p.type) || (p.value != null && Number(p.value) > 0 && Number(p.value) <= 90), { message: "A percentage discount must be between 0 and 90", path: ["value"] })
  .refine((p) => p.type !== "AMOUNT_OFF" || (p.value != null && Number(p.value) > 0), { message: "Enter the discount amount", path: ["value"] });
const CouponBody = z.object({
  code: z.string().regex(/^[A-Z0-9_-]{3,30}$/, "Use 3-30 capital letters, numbers, - or _").optional(),
  prefix: z.string().regex(/^[A-Z0-9]{2,12}$/).optional(),
  count: z.number().int().min(1).max(500).default(1),
  maxUses: z.number().int().positive().optional(),
  maxUsesPerCustomer: z.number().int().positive().default(1),
  influencerId: z.string().optional(),
});
const CouponCheck = z.object({ orderAed: Money, audience: z.enum(["B2B", "RETAIL"]).default("RETAIL") });

const Block = z.object({ type: z.enum(["hero", "text", "products", "brands", "image", "video", "form", "testimonials", "countdown", "faq", "cta"]), props: z.record(z.unknown()).default({}) });
const FormField = z.object({ key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/), labelEn: z.string(), labelAr: z.string().optional(), type: z.enum(["text", "email", "phone", "textarea", "select", "file"]).default("text"), required: z.boolean().default(false), options: z.array(z.string()).optional() });
const LandingPageBody = z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase words joined by -"), title: z.string().min(1), locale: z.enum(["EN", "AR"]).default("EN"), campaignId: z.string().optional(), blocks: z.array(Block).min(1), formFields: z.array(FormField).optional(), thankYouMsg: z.string().optional() });

const UtmBody = z.object({
  destination: z.string().url().refine((u) => /^https?:\/\//.test(u), "Only http(s) links"),
  source: z.string().min(1).toLowerCase(),
  medium: z.string().min(1).toLowerCase(),
  utmCampaign: z.string().regex(/^[a-z0-9_-]+$/i).optional(),
  content: z.string().optional(),
  term: z.string().optional(),
});
const PixelBody = z.object({ provider: z.enum(["META_PIXEL", "GA4", "TIKTOK_PIXEL", "SNAP_PIXEL", "GOOGLE_ADS"]), pixelId: z.string().min(3), adClientId: z.string().optional(), isActive: z.boolean().default(true) });

const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

async function assertRunnable(db: Tx | PrismaService, campaignId: string | undefined | null, what: string) {
  if (!campaignId) return null;
  const c = await db.campaign.findUnique({ where: { id: campaignId } });
  if (!c) throw new NotFoundException("Campaign not found");
  if (!RUNNABLE.includes(c.status)) throw new ConflictException(`${what} can only go out for an approved campaign (this one is ${c.status})`);
  return c;
}

export interface Recipient {
  address: string;
  name: string | null;
  vars: Record<string, string>;
}

/** Who a segment reaches on a channel: consent given, an address on file, not opted out. */
export async function segmentRecipients(db: Tx | PrismaService, rules: SegmentRules, channel: (typeof MESSAGE_CHANNELS)[number]) {
  const optOuts = new Set((await db.marketingOptOut.findMany({ where: { channel } })).map((o) => o.address.toLowerCase()));
  const consentField = channel === "WHATSAPP" ? "whatsappOptIn" : "marketingOptIn";
  const out = new Map<string, Recipient>();
  let skippedNoConsent = 0;
  let skippedNoAddress = 0;
  let skippedOptOut = 0;

  const add = (address: string | null | undefined, consent: boolean, name: string | null, vars: Record<string, string>) => {
    if (!consent) return void skippedNoConsent++;
    const a = address?.trim();
    if (!a) return void skippedNoAddress++;
    const key = a.toLowerCase();
    if (optOuts.has(key)) return void skippedOptOut++;
    if (!out.has(key)) out.set(key, { address: a, name, vars });
  };

  if (rules.audience === "B2B") {
    const customers = await db.customer.findMany({
      where: {
        type: rules.customerTypes?.length ? { in: rules.customerTypes as Prisma.EnumCustomerTypeFilter["in"] } : undefined,
        emirate: rules.emirates?.length ? { in: rules.emirates } : undefined,
        countryCode: rules.countryCodes?.length ? { in: rules.countryCodes } : undefined,
        priceTier: rules.priceTiers?.length ? { in: rules.priceTiers } : undefined,
        status: rules.customerStatus?.length ? { in: rules.customerStatus as Prisma.EnumCustomerStatusFilter["in"] } : { not: "BLOCKED" },
        ...(rules.boughtBrandIds?.length ? { salesOrders: { some: { status: { notIn: ["CANCELLED", "DRAFT"] }, lines: { some: { variant: { product: { brandId: { in: rules.boughtBrandIds } } } } } } } } : {}),
      },
    });
    for (const c of customers) {
      const address = channel === "EMAIL" ? c.email : channel === "WHATSAPP" ? c.whatsapp ?? c.phone : c.phone;
      add(address, c[consentField], c.contactName ?? c.companyName, { customerName: c.contactName ?? c.companyName, companyName: c.companyName });
    }
  } else {
    const shoppers = await db.retailCustomer.findMany({
      where: rules.boughtBrandIds?.length ? { orders: { some: { status: { notIn: ["CANCELLED", "DRAFT"] }, lines: { some: { variant: { product: { brandId: { in: rules.boughtBrandIds } } } } } } } } : {},
    });
    for (const s of shoppers) {
      const address = channel === "EMAIL" ? s.email : s.phone;
      const name = [s.firstName, s.lastName].filter(Boolean).join(" ");
      add(address, s[consentField], name, { customerName: s.firstName });
    }
  }
  return { recipients: [...out.values()], skippedNoConsent, skippedNoAddress, skippedOptOut };
}

@Controller("marketing")
export class MarketingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Seasons & content calendar ----------
  @Get("seasons")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  seasons(@Query(zod(z.object({ year: z.coerce.number().int().optional() }))) q: { year?: number }) {
    return this.prisma.marketingSeason.findMany({ where: { year: q.year }, orderBy: { startDate: "asc" } });
  }

  @Patch("seasons/:id")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  updateSeason(@Param("id") id: string, @Body(zod(z.object({ startDate: z.coerce.date(), endDate: z.coerce.date() }))) body: { startDate: Date; endDate: Date }) {
    if (body.endDate < body.startDate) throw new BadRequestException("The end date must be after the start date");
    return this.prisma.marketingSeason.update({ where: { id }, data: body });
  }

  /** Calendar for a date range, with the UAE seasons that overlap it. */
  @Get("calendar")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async calendar(@Query(zod(z.object({ from: z.coerce.date(), to: z.coerce.date(), channel: ChannelEnum.optional() }))) q: { from: Date; to: Date; channel?: Channel }) {
    const [items, seasons] = await Promise.all([
      this.prisma.contentCalendarItem.findMany({ where: { scheduledAt: { gte: q.from, lte: q.to }, channel: q.channel }, include: { socialPost: { select: { id: true, status: true } }, campaign: { select: { id: true, code: true, name: true } } }, orderBy: { scheduledAt: "asc" } }),
      this.prisma.marketingSeason.findMany({ where: { startDate: { lte: q.to }, endDate: { gte: q.from } }, orderBy: { startDate: "asc" } }),
    ]);
    return { items, seasons };
  }

  @Post("calendar")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  addCalendarItem(@Body(zod(CalendarBody)) body: z.infer<typeof CalendarBody>) {
    return this.prisma.contentCalendarItem.create({ data: body });
  }

  @Patch("calendar/:id")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  updateCalendarItem(@Param("id") id: string, @Body(zod(CalendarBody.partial())) body: Partial<z.infer<typeof CalendarBody>>) {
    return this.prisma.contentCalendarItem.update({ where: { id }, data: body });
  }

  // ---------- Social accounts & scheduled posts ----------
  @Get("social-accounts")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  socialAccounts() {
    return this.prisma.socialAccount.findMany({ select: { id: true, channel: true, name: true, externalId: true, adClientId: true, isActive: true, tokenExpiresAt: true }, orderBy: { name: "asc" } });
  }

  /** Access tokens are added by the OAuth connect flow (worker), never through this endpoint. */
  @Post("social-accounts")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  addSocialAccount(@Body(zod(SocialAccountBody)) body: z.infer<typeof SocialAccountBody>) {
    return this.prisma.socialAccount.create({ data: body, select: { id: true, channel: true, name: true, externalId: true, adClientId: true, isActive: true } });
  }

  @Get("social-posts")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async socialPosts(@Query(zod(PageQuery.extend({ status: z.string().optional(), campaignId: z.string().optional() }))) q: PageQuery & { status?: string; campaignId?: string }) {
    const where: Prisma.SocialPostWhereInput = { status: q.status as Prisma.SocialPostWhereInput["status"], campaignId: q.campaignId };
    const [items, total] = await Promise.all([
      this.prisma.socialPost.findMany({ where, include: { socialAccount: { select: { name: true, channel: true } } }, orderBy: { scheduledAt: "asc" }, ...skipTake(q) }),
      this.prisma.socialPost.count({ where }),
    ]);
    return toPage(items, total, q);
  }

  /** Schedule a post. The worker publishes it at `scheduledAt`. */
  @Post("social-posts")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async schedulePost(@CurrentUser() me: AuthUser, @Body(zod(SocialPostBody)) body: z.infer<typeof SocialPostBody>) {
    const account = await this.prisma.socialAccount.findUniqueOrThrow({ where: { id: body.socialAccountId } });
    if (!account.isActive) throw new ConflictException("That social account is disconnected");
    if (body.scheduledAt < new Date(Date.now() - 60_000)) throw new BadRequestException("Choose a time in the future");
    const campaign = await assertRunnable(this.prisma, body.campaignId, "Posts");
    if (body.creativeId) {
      const creative = await this.prisma.adCreative.findUniqueOrThrow({ where: { id: body.creativeId } });
      if (!["APPROVED", "LIVE"].includes(creative.status)) throw new ConflictException("Only approved creatives can be scheduled");
      if (campaign && creative.campaignId && creative.campaignId !== campaign.id) throw new BadRequestException("That creative belongs to another campaign");
    }
    if ((campaign?.adClientId ?? null) !== (account.adClientId ?? null)) throw new BadRequestException("Post agency client content only on that client's own accounts, and LUXORA content on LUXORA's");
    const post = await this.prisma.$transaction(async (tx) => {
      const p = await tx.socialPost.create({ data: { ...body, status: "SCHEDULED" } });
      if (body.calendarItemId) await tx.contentCalendarItem.update({ where: { id: body.calendarItemId }, data: { status: "SCHEDULED", scheduledAt: body.scheduledAt } });
      return p;
    });
    await this.audit.log({ userId: me.id, action: "SCHEDULE", entityType: "SocialPost", entityId: post.id, after: post });
    return post;
  }

  @Post("social-posts/:id/cancel")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async cancelPost(@Param("id") id: string) {
    const res = await this.prisma.socialPost.updateMany({ where: { id, status: { in: ["DRAFT", "SCHEDULED", "FAILED"] } }, data: { status: "CANCELLED" } });
    if (res.count !== 1) throw new ConflictException("Only posts that haven't gone out can be cancelled");
    return { ok: true };
  }

  /** Called by the worker after publishing (or by a person who posted by hand). */
  @Post("social-posts/:id/published")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async markPublished(@Param("id") id: string, @Body(zod(z.object({ externalPostId: z.string().optional() }))) body: { externalPostId?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const post = await tx.socialPost.findUniqueOrThrow({ where: { id } });
      if (!["SCHEDULED", "PUBLISHING", "FAILED"].includes(post.status)) throw new ConflictException(`The post is ${post.status}`);
      const p = await tx.socialPost.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: new Date(), externalPostId: body.externalPostId, error: null } });
      if (p.calendarItemId) await tx.contentCalendarItem.update({ where: { id: p.calendarItemId }, data: { status: "PUBLISHED" } });
      return p;
    });
  }

  // ---------- Audiences & broadcasts ----------
  @Get("segments")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  segments() {
    return this.prisma.marketingSegment.findMany({ orderBy: { name: "asc" } });
  }

  @Post("segments")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  createSegment(@Body(zod(SegmentBody)) body: z.infer<typeof SegmentBody>) {
    return this.prisma.marketingSegment.create({ data: { ...body, rules: json(body.rules) } });
  }

  /** How many people a segment reaches on a channel, after consent and opt-outs. */
  @Get("segments/:id/preview")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async previewSegment(@Param("id") id: string, @Query(zod(z.object({ channel: z.enum(MESSAGE_CHANNELS) }))) q: { channel: (typeof MESSAGE_CHANNELS)[number] }) {
    const s = await this.prisma.marketingSegment.findUniqueOrThrow({ where: { id } });
    const r = await segmentRecipients(this.prisma, SegmentRules.parse(s.rules), q.channel);
    return { reachable: r.recipients.length, skippedNoConsent: r.skippedNoConsent, skippedNoAddress: r.skippedNoAddress, skippedOptOut: r.skippedOptOut, sample: r.recipients.slice(0, 5) };
  }

  @Get("templates")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  templates() {
    return this.prisma.messageTemplate.findMany({ orderBy: { name: "asc" } });
  }

  @Post("templates")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  createTemplate(@Body(zod(TemplateBody)) body: z.infer<typeof TemplateBody>) {
    if (body.channel === "EMAIL" && !body.subject) throw new BadRequestException("Emails need a subject");
    if (body.channel === "WHATSAPP" && !body.waTemplateName) throw new BadRequestException("WhatsApp broadcasts need the name of a template approved by Meta");
    return this.prisma.messageTemplate.create({ data: body });
  }

  @Get("broadcasts")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async broadcasts(@Query(zod(PageQuery)) q: PageQuery) {
    const [items, total] = await Promise.all([
      this.prisma.broadcast.findMany({ include: { segment: { select: { name: true } }, template: { select: { name: true } }, _count: { select: { recipients: true } } }, orderBy: { createdAt: "desc" }, ...skipTake(q) }),
      this.prisma.broadcast.count(),
    ]);
    return toPage(items, total, q);
  }

  @Post("broadcasts")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async createBroadcast(@CurrentUser() me: AuthUser, @Body(zod(BroadcastBody)) body: z.infer<typeof BroadcastBody>) {
    const template = await this.prisma.messageTemplate.findUniqueOrThrow({ where: { id: body.templateId } });
    if (template.channel !== body.channel) throw new BadRequestException(`That template is for ${template.channel}`);
    await this.prisma.marketingSegment.findUniqueOrThrow({ where: { id: body.segmentId } });
    const { vars: _v, ...data } = body;
    return this.prisma.broadcast.create({ data: { ...data, createdById: me.id } });
  }

  /**
   * Build the recipient list (consent + opt-outs checked now) and queue the messages.
   * The worker sends them and records delivery, opens and clicks.
   */
  @Post("broadcasts/:id/send")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async sendBroadcast(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(z.object({ vars: z.record(z.string()).default({}) }))) body: { vars: Record<string, string> }) {
    return this.prisma.$transaction(async (tx) => {
      const b = await tx.broadcast.findUniqueOrThrow({ where: { id }, include: { segment: true, template: true } });
      if (!["DRAFT", "SCHEDULED"].includes(b.status)) throw new ConflictException(`The broadcast is ${b.status}`);
      await assertRunnable(tx, b.campaignId, "Broadcasts");
      const channel = b.channel as (typeof MESSAGE_CHANNELS)[number];
      const r = await segmentRecipients(tx, SegmentRules.parse(b.segment.rules), channel);
      if (r.recipients.length === 0) throw new ConflictException("Nobody in this audience can be messaged on this channel");
      await tx.broadcastRecipient.createMany({ data: r.recipients.map((x) => ({ broadcastId: id, address: x.address, name: x.name })) });
      const sample = renderTemplate(b.template.body, { ...body.vars, ...r.recipients[0].vars });
      const updated = await tx.broadcast.update({ where: { id }, data: { status: b.scheduledAt && b.scheduledAt > new Date() ? "SCHEDULED" : "SENDING" } });
      await this.audit.log({ userId: me.id, action: "SEND", entityType: "Broadcast", entityId: id, after: { queued: r.recipients.length } }, tx);
      return { broadcast: updated, queued: r.recipients.length, skippedNoConsent: r.skippedNoConsent, skippedNoAddress: r.skippedNoAddress, skippedOptOut: r.skippedOptOut, preview: sample };
    });
  }

  @Get("opt-outs")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  optOuts(@Query(zod(PageQuery)) q: PageQuery) {
    return this.prisma.marketingOptOut.findMany({ orderBy: { createdAt: "desc" }, ...skipTake(q) });
  }

  @Post("opt-outs")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  addOptOut(@Body(zod(OptOutBody)) body: z.infer<typeof OptOutBody>) {
    return addOptOut(this.prisma, body);
  }

  // ---------- Promotions & coupons ----------
  @Get("promotions")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  promotions(@Query(zod(z.object({ active: z.coerce.boolean().optional() }))) q: { active?: boolean }) {
    const now = new Date();
    return this.prisma.promotion.findMany({ where: q.active ? { isActive: true, startsAt: { lte: now }, endsAt: { gte: now } } : {}, include: { items: true, _count: { select: { coupons: true } } }, orderBy: { startsAt: "desc" } });
  }

  @Post("promotions")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async createPromotion(@CurrentUser() me: AuthUser, @Body(zod(PromotionBody)) body: z.infer<typeof PromotionBody>) {
    const { items, rules, ...data } = body;
    const p = await this.prisma.promotion.create({ data: { ...data, rules: rules ? json(rules) : undefined, items: { create: items } }, include: { items: true } });
    await this.audit.log({ userId: me.id, action: "CREATE", entityType: "Promotion", entityId: p.id, after: p });
    return p;
  }

  @Post("promotions/:id/coupons")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async createCoupons(@Param("id") id: string, @Body(zod(CouponBody)) body: z.infer<typeof CouponBody>) {
    await this.prisma.promotion.findUniqueOrThrow({ where: { id } });
    if (body.influencerId) await this.prisma.influencer.findUniqueOrThrow({ where: { id: body.influencerId } });
    if (body.code && body.count > 1) throw new BadRequestException("Give either one code, or a prefix and a count");
    const codes = body.code ? [body.code] : Array.from({ length: body.count }, () => `${body.prefix ?? "LUX"}${shortCode(6).toUpperCase()}`);
    const base = { promotionId: id, maxUses: body.maxUses, maxUsesPerCustomer: body.maxUsesPerCustomer, influencerId: body.influencerId };
    await this.prisma.coupon.createMany({ data: codes.map((code) => ({ ...base, code })) });
    return this.prisma.coupon.findMany({ where: { code: { in: codes } } });
  }

  /** Is a code valid right now, and what does it take off this order? */
  @Get("coupons/:code/check")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  checkCoupon(@Param("code") code: string, @Query(zod(CouponCheck)) q: z.infer<typeof CouponCheck>) {
    return checkCoupon(this.prisma, code, q.orderAed, q.audience);
  }

  // ---------- Landing pages ----------
  @Get("landing-pages")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  landingPages() {
    return this.prisma.landingPage.findMany({ include: { _count: { select: { submissions: true, leads: true } } }, orderBy: { updatedAt: "desc" } });
  }

  @Post("landing-pages")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  createLandingPage(@CurrentUser() me: AuthUser, @Body(zod(LandingPageBody)) body: z.infer<typeof LandingPageBody>) {
    return this.prisma.landingPage.create({ data: { ...body, blocks: json(body.blocks), formFields: body.formFields ? json(body.formFields) : undefined, createdById: me.id } });
  }

  @Patch("landing-pages/:id")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async updateLandingPage(@Param("id") id: string, @Body(zod(LandingPageBody.partial())) body: Partial<z.infer<typeof LandingPageBody>>) {
    const { blocks, formFields, ...rest } = body;
    return this.prisma.landingPage.update({ where: { id }, data: { ...rest, ...(blocks ? { blocks: json(blocks) } : {}), ...(formFields ? { formFields: json(formFields) } : {}) } });
  }

  @Post("landing-pages/:id/publish")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async publishLandingPage(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    const page = await this.prisma.landingPage.findUniqueOrThrow({ where: { id } });
    await assertRunnable(this.prisma, page.campaignId, "Landing pages");
    const p = await this.prisma.landingPage.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: new Date() } });
    await this.audit.log({ userId: me.id, action: "PUBLISH", entityType: "LandingPage", entityId: id, after: { slug: p.slug } });
    return p;
  }

  @Post("landing-pages/:id/unpublish")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  unpublishLandingPage(@Param("id") id: string) {
    return this.prisma.landingPage.update({ where: { id }, data: { status: "ARCHIVED" } });
  }

  @Get("landing-pages/:id/submissions")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  submissions(@Param("id") id: string) {
    return this.prisma.landingPageSubmission.findMany({ where: { landingPageId: id }, orderBy: { createdAt: "desc" } });
  }

  // ---------- Tracking links & pixels ----------
  @Get("campaigns/:campaignId/utm-links")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  utmLinks(@Param("campaignId") campaignId: string) {
    return this.prisma.utmLink.findMany({ where: { campaignId }, orderBy: { createdAt: "desc" } }).then((links) => links.map((l) => ({ ...l, url: buildUtmUrl(l.destination, { source: l.source, medium: l.medium, campaign: l.utmCampaign, content: l.content, term: l.term }) })));
  }

  @Post("campaigns/:campaignId/utm-links")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async createUtmLink(@Param("campaignId") campaignId: string, @Body(zod(UtmBody)) body: z.infer<typeof UtmBody>) {
    const campaign = await this.prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    const utmCampaign = body.utmCampaign ?? campaign.code.toLowerCase();
    for (let attempt = 0; ; attempt++) {
      try {
        const link = await this.prisma.utmLink.create({ data: { campaignId, destination: body.destination, source: body.source, medium: body.medium, utmCampaign, content: body.content, term: body.term, shortCode: shortCode(7) } });
        return { ...link, url: buildUtmUrl(link.destination, { source: link.source, medium: link.medium, campaign: utmCampaign, content: link.content, term: link.term }) };
      } catch (e) {
        if (attempt < 3 && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue; // short code clash: try another
        throw e;
      }
    }
  }

  @Get("pixels")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  pixels() {
    return this.prisma.trackingPixel.findMany({ orderBy: { provider: "asc" } });
  }

  @Post("pixels")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  addPixel(@Body(zod(PixelBody)) body: z.infer<typeof PixelBody>) {
    return this.prisma.trackingPixel.create({ data: body });
  }

  @Delete("pixels/:id")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async removePixel(@Param("id") id: string) {
    await this.prisma.trackingPixel.update({ where: { id }, data: { isActive: false } });
    return { ok: true };
  }
}

export function addOptOut(db: PrismaService, body: { channel: (typeof MESSAGE_CHANNELS)[number]; address: string; reason?: string }) {
  const address = body.address.trim().toLowerCase();
  return db.marketingOptOut.upsert({ where: { channel_address: { channel: body.channel, address } }, update: {}, create: { channel: body.channel, address, reason: body.reason } });
}

export async function checkCoupon(db: PrismaService, code: string, orderAed: string, audience: "B2B" | "RETAIL") {
  const coupon = await db.coupon.findUnique({ where: { code: code.toUpperCase() }, include: { promotion: true } });
  const now = new Date();
  const fail = (reason: string) => ({ valid: false, reason, discountAed: "0.00" });
  if (!coupon) return fail("Code not found");
  const p = coupon.promotion;
  if (!p.isActive || p.startsAt > now || p.endsAt < now) return fail("This code is not active");
  if (p.appliesTo !== "BOTH" && p.appliesTo !== audience) return fail(`This code is for ${p.appliesTo === "B2B" ? "trade" : "retail"} customers`);
  if (coupon.maxUses != null && coupon.usedCount >= coupon.maxUses) return fail("This code has been used up");
  const r = promotionDiscount({ type: p.type, value: p.value?.toString(), minOrderAed: p.minOrderAed?.toString() }, orderAed);
  if (!r.eligible) return fail(r.reason!);
  return { valid: true, promotion: { id: p.id, name: p.name, type: p.type }, discountAed: r.discount.toFixed(2), freeShipping: p.type === "FREE_SHIPPING", orderAfterDiscountAed: d(orderAed).minus(r.discount).toFixed(2) };
}
