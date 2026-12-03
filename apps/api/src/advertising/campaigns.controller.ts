import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, OnModuleInit, Param, Patch, Post, Query } from "@nestjs/common";
import { Channel, Prisma } from "@luxora/db";
import { conversionRate, cpc, cpl, cpm, ctr, d, parseCsv, PERMISSIONS, roas, round2, sum } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { Money, PageQuery, skipTake, toPage } from "../common/http/pagination";
import { zod } from "../common/http/zod.pipe";
import { PrismaService, Tx } from "../common/prisma/prisma.service";
import { ApprovalsService } from "../core/approvals/approvals.service";
import { AuditService } from "../core/audit/audit.service";
import { NotificationsService } from "../core/notifications/notifications.service";
import { NumberingService } from "../core/numbering/numbering.service";
import { AdSpendService } from "./ad-spend.service";
import { ComplianceService } from "./compliance.service";

export const CHANNELS = Object.values(Channel) as [Channel, ...Channel[]];
const ChannelEnum = z.enum(CHANNELS);

const CampaignBody = z.object({
  name: z.string().min(2),
  ownerType: z.enum(["IN_HOUSE", "AGENCY_CLIENT"]).default("IN_HOUSE"),
  adClientId: z.string().optional(),
  adContractId: z.string().optional(),
  objective: z.enum(["AWARENESS", "TRAFFIC", "LEADS", "SALES", "B2B_SIGNUPS", "ENGAGEMENT"]),
  audience: z.enum(["B2B", "RETAIL", "BOTH"]).default("BOTH"),
  targetMarkets: z.array(z.string()).default(["AE"]),
  description: z.string().optional(),
  seasonTag: z.string().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  budgetAed: Money.default("0"),
  ownerId: z.string().optional(),
  channels: z.array(z.object({ channel: ChannelEnum, budgetAed: Money.default("0"), externalId: z.string().optional(), adAccountId: z.string().optional() })).default([]),
  brandIds: z.array(z.string()).default([]),
  productIds: z.array(z.string()).default([]),
});
type CampaignBody = z.infer<typeof CampaignBody>;

const ComplianceBody = z.object({ pricingNotMisleading: z.boolean(), arabicCopyReviewed: z.boolean(), notes: z.string().optional() });

const MetricRow = z.object({
  channel: ChannelEnum,
  date: z.coerce.date(),
  impressions: z.number().int().min(0).default(0),
  reach: z.number().int().min(0).default(0),
  clicks: z.number().int().min(0).default(0),
  engagements: z.number().int().min(0).default(0),
  videoViews: z.number().int().min(0).default(0),
  leads: z.number().int().min(0).default(0),
  conversions: z.number().int().min(0).default(0),
  spendAed: Money.default("0"),
  revenueAed: Money.default("0"),
});
const MetricsBody = z.object({ rows: z.array(MetricRow).min(1), source: z.string().default("MANUAL") });
const CsvBody = z.object({ csv: z.string().min(1), channel: ChannelEnum.optional(), source: z.string().default("CSV") });

const SpendBody = z.object({
  channel: ChannelEnum,
  date: z.coerce.date(),
  amountAed: Money,
  mediaBudgetId: z.string().optional(),
  bankAccountId: z.string().optional(),
  reference: z.string().optional(),
});

const AttributionBody = z.object({
  kind: z.enum(["LEAD", "ORDER", "B2B_SIGNUP"]),
  refId: z.string(),
  customerId: z.string().optional(),
  revenueAed: Money.default("0"),
  touchpoint: z.string().optional(),
});

const ListQuery = PageQuery.extend({
  status: z.string().optional(),
  ownerType: z.enum(["IN_HOUSE", "AGENCY_CLIENT"]).optional(),
  adClientId: z.string().optional(),
  seasonTag: z.string().optional(),
});
const RangeQuery = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() });

/** Campaign states in which the content may still be edited. */
const EDITABLE = ["DRAFT", "COMPLIANCE_CHECK"];

const toInt = (v: string | undefined) => (v ? Math.round(Number(v.replace(/[,\s]/g, ""))) || 0 : 0);
const toMoney = (v: string | undefined) => (v ? round2(v.replace(/[,\s]|AED/gi, "") || "0").toString() : "0");

/** KPI block used by the campaign page, the analytics dashboard and client reports. */
export function kpis(t: { impressions: number; clicks: number; leads: number; conversions: number; spend: Prisma.Decimal | string | number; revenue: Prisma.Decimal | string | number }) {
  const spend = d(t.spend.toString());
  const revenue = d(t.revenue.toString());
  return {
    impressions: t.impressions,
    clicks: t.clicks,
    leads: t.leads,
    conversions: t.conversions,
    spendAed: spend.toFixed(2),
    revenueAed: revenue.toFixed(2),
    ctrPct: ctr(t.clicks, t.impressions).toFixed(2),
    cpcAed: cpc(spend, t.clicks).toFixed(2),
    cpmAed: cpm(spend, t.impressions).toFixed(2),
    cplAed: cpl(spend, t.leads).toFixed(2),
    conversionRatePct: conversionRate(t.conversions, t.clicks).toFixed(2),
    roas: roas(revenue, spend).toFixed(2),
  };
}

/**
 * Totals for one campaign. Spend comes from the ad spend entries (the money actually
 * paid); revenue from attributed orders / sign-ups, falling back to platform-reported
 * revenue when nothing is attributed yet.
 */
export async function campaignPerformance(db: Tx | PrismaService, campaignId: string, range: { from?: Date; to?: Date } = {}) {
  const date = range.from || range.to ? { gte: range.from, lte: range.to } : undefined;
  const [metrics, spendRows, attributions] = await Promise.all([
    db.campaignMetric.findMany({ where: { campaignId, date } }),
    db.adSpendEntry.findMany({ where: { campaignId, date } }),
    db.campaignAttribution.findMany({ where: { campaignId, createdAt: date } }),
  ]);
  const t = (k: "impressions" | "clicks" | "leads" | "conversions" | "reach" | "engagements" | "videoViews") => metrics.reduce((a, m) => a + m[k], 0);
  const spendEntries = sum(spendRows.map((s) => s.amountAed.toString()));
  const spend = spendRows.length ? spendEntries : sum(metrics.map((m) => m.spendAed.toString()));
  const attributed = sum(attributions.map((a) => a.revenueAed.toString()));
  const revenue = attributions.length ? attributed : sum(metrics.map((m) => m.revenueAed.toString()));
  const leadCount = Math.max(t("leads"), attributions.filter((a) => a.kind === "LEAD").length);

  const byChannel = new Map<Channel, { impressions: number; clicks: number; leads: number; conversions: number; spend: Prisma.Decimal | string; revenue: Prisma.Decimal | string }>();
  for (const m of metrics) {
    const c = byChannel.get(m.channel) ?? { impressions: 0, clicks: 0, leads: 0, conversions: 0, spend: "0", revenue: "0" };
    byChannel.set(m.channel, { impressions: c.impressions + m.impressions, clicks: c.clicks + m.clicks, leads: c.leads + m.leads, conversions: c.conversions + m.conversions, spend: d(c.spend.toString()).plus(m.spendAed.toString()).toString(), revenue: d(c.revenue.toString()).plus(m.revenueAed.toString()).toString() });
  }
  // Same rule as the totals: recorded spend (what LUXORA actually paid) beats platform-reported spend
  if (spendRows.length) {
    for (const v of byChannel.values()) v.spend = "0";
    for (const s of spendRows) {
      const c = byChannel.get(s.channel) ?? { impressions: 0, clicks: 0, leads: 0, conversions: 0, spend: "0", revenue: "0" };
      byChannel.set(s.channel, { ...c, spend: d(c.spend.toString()).plus(s.amountAed.toString()).toString() });
    }
  }
  return {
    totals: { ...kpis({ impressions: t("impressions"), clicks: t("clicks"), leads: leadCount, conversions: t("conversions"), spend, revenue }), reach: t("reach"), engagements: t("engagements"), videoViews: t("videoViews") },
    byChannel: [...byChannel.entries()].map(([channel, v]) => ({ channel, ...kpis(v) })),
    attribution: {
      leads: attributions.filter((a) => a.kind === "LEAD").length,
      orders: attributions.filter((a) => a.kind === "ORDER").length,
      b2bSignups: attributions.filter((a) => a.kind === "B2B_SIGNUP").length,
      revenueAed: attributed.toFixed(2),
    },
  };
}

@Controller("marketing/campaigns")
export class CampaignsController implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly compliance: ComplianceService,
    private readonly spend: AdSpendService,
  ) {}

  onModuleInit() {
    // Only the Manager (or his delegate) moves a campaign to APPROVED
    this.approvals.registerHandler("Campaign", {
      onApproved: async (tx, req) => {
        await tx.campaign.update({ where: { id: req.entityId }, data: { status: "APPROVED", approvedAt: new Date() } });
      },
      onRejected: async (tx, req) => {
        await tx.campaign.update({ where: { id: req.entityId }, data: { status: "DRAFT" } });
      },
    });
  }

  @Get()
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async list(@Query(zod(ListQuery)) q: z.infer<typeof ListQuery>) {
    const where: Prisma.CampaignWhereInput = {
      status: q.status as Prisma.CampaignWhereInput["status"],
      ownerType: q.ownerType,
      adClientId: q.adClientId,
      seasonTag: q.seasonTag,
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { code: { contains: q.q, mode: "insensitive" } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.campaign.findMany({ where, include: { channels: true, adClient: { select: { id: true, companyName: true } }, owner: { select: { id: true, fullName: true } } }, orderBy: { createdAt: "desc" }, ...skipTake(q) }),
      this.prisma.campaign.count({ where }),
    ]);
    return toPage(items, total, q);
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async get(@Param("id") id: string) {
    const c = await this.prisma.campaign.findUnique({
      where: { id },
      include: {
        channels: true,
        brands: { include: { brand: { select: { id: true, name: true, adLogoPermission: true } } } },
        products: { include: { product: { select: { id: true, nameEn: true } } } },
        creatives: { orderBy: { createdAt: "desc" } },
        complianceChecks: { orderBy: { checkedAt: "desc" }, take: 5 },
        influencerDeals: { include: { influencer: { select: { id: true, name: true, mediaPermitNo: true, mediaPermitExpiry: true } } } },
        promotions: true,
        landingPages: { select: { id: true, slug: true, title: true, status: true, views: true } },
        utmLinks: true,
        adClient: { select: { id: true, companyName: true } },
      },
    });
    if (!c) throw new NotFoundException();
    return { ...c, performance: await campaignPerformance(this.prisma, id) };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async create(@CurrentUser() me: AuthUser, @Body(zod(CampaignBody)) body: CampaignBody) {
    await this.checkOwnership(body);
    return this.prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          code: await this.numbering.next("CMP", tx),
          name: body.name,
          ownerType: body.ownerType,
          adClientId: body.ownerType === "AGENCY_CLIENT" ? body.adClientId : null,
          adContractId: body.ownerType === "AGENCY_CLIENT" ? body.adContractId : null,
          objective: body.objective,
          audience: body.audience,
          targetMarkets: body.targetMarkets,
          description: body.description,
          seasonTag: body.seasonTag,
          startDate: body.startDate,
          endDate: body.endDate,
          budgetAed: body.budgetAed,
          ownerId: body.ownerId ?? me.id,
          channels: { create: body.channels },
          brands: { create: body.brandIds.map((brandId) => ({ brandId })) },
          products: { create: body.productIds.map((productId) => ({ productId })) },
        },
        include: { channels: true, brands: true, products: true },
      });
      await this.audit.log({ userId: me.id, action: "CREATE", entityType: "Campaign", entityId: campaign.id, after: campaign }, tx);
      return campaign;
    });
  }

  /** Editing the content sends the campaign back to DRAFT, so it must pass compliance again. */
  @Patch(":id")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async update(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(CampaignBody.partial())) body: Partial<CampaignBody>) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.campaign.findUniqueOrThrow({ where: { id } });
      if (!EDITABLE.includes(before.status)) throw new ConflictException(`A campaign that is ${before.status} can't be edited. Pause it and create a new version instead.`);
      if (body.ownerType || body.adClientId) await this.checkOwnership({ ownerType: body.ownerType ?? before.ownerType, adClientId: body.adClientId ?? before.adClientId ?? undefined });
      const { channels, brandIds, productIds, ...fields } = body;
      if (channels) {
        await tx.campaignChannel.deleteMany({ where: { campaignId: id } });
        await tx.campaignChannel.createMany({ data: channels.map((c) => ({ ...c, campaignId: id })) });
      }
      if (brandIds) {
        await tx.campaignBrand.deleteMany({ where: { campaignId: id } });
        await tx.campaignBrand.createMany({ data: brandIds.map((brandId) => ({ campaignId: id, brandId })) });
      }
      if (productIds) {
        await tx.campaignProduct.deleteMany({ where: { campaignId: id } });
        await tx.campaignProduct.createMany({ data: productIds.map((productId) => ({ campaignId: id, productId })) });
      }
      const after = await tx.campaign.update({ where: { id }, data: { ...fields, status: "DRAFT" }, include: { channels: true, brands: true, products: true } });
      await this.audit.log({ userId: me.id, action: "UPDATE", entityType: "Campaign", entityId: id, before, after }, tx);
      return after;
    });
  }

  private async checkOwnership(b: { ownerType?: string; adClientId?: string | null }) {
    if (b.ownerType === "AGENCY_CLIENT") {
      if (!b.adClientId) throw new BadRequestException("Choose the ad client this campaign is for");
      await this.prisma.adClient.findUniqueOrThrow({ where: { id: b.adClientId } });
    }
  }

  // ---------- 8C compliance + Manager approval ----------

  /** Run the 6-point check. A passed check moves the campaign to COMPLIANCE_CHECK, ready to submit. */
  @Post(":id/compliance-check")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async runCompliance(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(ComplianceBody)) body: z.infer<typeof ComplianceBody>) {
    return this.prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.findUniqueOrThrow({ where: { id } });
      if (!EDITABLE.includes(campaign.status)) throw new ConflictException(`The campaign is ${campaign.status}`);
      const outcome = await this.compliance.evaluate(tx, id, body);
      const check = await tx.complianceCheck.create({
        data: { campaignId: id, result: outcome.passed ? "PASSED" : "FAILED", ...outcome.items, notes: [body.notes, ...outcome.problems].filter(Boolean).join("\n") || null, checkedById: me.id },
      });
      await tx.campaign.update({ where: { id }, data: { status: outcome.passed ? "COMPLIANCE_CHECK" : "DRAFT" } });
      await this.audit.log({ userId: me.id, action: "COMPLIANCE_CHECK", entityType: "Campaign", entityId: id, after: check }, tx);
      return { check, passed: outcome.passed, problems: outcome.problems };
    });
  }

  /** Send to the Manager. Only possible straight after a passed compliance check. */
  @Post(":id/submit")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async submit(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.campaign.findUniqueOrThrow({ where: { id } });
      const latest = await tx.complianceCheck.findFirst({ where: { campaignId: id }, orderBy: { checkedAt: "desc" } });
      if (c.status !== "COMPLIANCE_CHECK" || latest?.result !== "PASSED") throw new ConflictException("Run the compliance check and pass it before sending for approval");
      await tx.campaign.update({ where: { id }, data: { status: "PENDING_APPROVAL" } });
      const request = await this.approvals.request(
        {
          type: "CAMPAIGN_GO_LIVE",
          entityType: "Campaign",
          entityId: id,
          title: `${c.code} ${c.name}: AED ${d(c.budgetAed.toString()).toFixed(2)} budget`,
          amountAed: Number(c.budgetAed),
          details: { objective: c.objective, startDate: c.startDate, endDate: c.endDate, complianceCheckId: latest.id },
          requestedById: me.id,
        },
        tx,
      );
      return { campaign: await tx.campaign.findUniqueOrThrow({ where: { id } }), approvalRequestId: request.id };
    });
  }

  @Post(":id/launch")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  launch(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.transition(me, id, ["APPROVED", "PAUSED"], "LIVE");
  }

  @Post(":id/pause")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  pause(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.transition(me, id, ["LIVE"], "PAUSED");
  }

  @Post(":id/complete")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  complete(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.transition(me, id, ["LIVE", "PAUSED", "APPROVED"], "COMPLETED");
  }

  @Post(":id/cancel")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  cancel(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.transition(me, id, ["DRAFT", "COMPLIANCE_CHECK", "APPROVED", "PAUSED"], "CANCELLED");
  }

  private async transition(me: AuthUser, id: string, from: string[], to: "LIVE" | "PAUSED" | "COMPLETED" | "CANCELLED") {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.campaign.findUniqueOrThrow({ where: { id } });
      if (!from.includes(before.status)) throw new ConflictException(`A ${before.status} campaign can't be moved to ${to}`);
      const after = await tx.campaign.update({ where: { id }, data: { status: to } });
      if (to === "LIVE") await tx.adCreative.updateMany({ where: { campaignId: id, status: "APPROVED" }, data: { status: "LIVE" } });
      if (to === "COMPLETED" || to === "CANCELLED") {
        await tx.adCreative.updateMany({ where: { campaignId: id, status: "LIVE" }, data: { status: "ARCHIVED" } });
        await tx.socialPost.updateMany({ where: { campaignId: id, status: { in: ["DRAFT", "SCHEDULED"] } }, data: { status: "CANCELLED" } });
      }
      await this.audit.log({ userId: me.id, action: to, entityType: "Campaign", entityId: id, before: { status: before.status }, after: { status: to } }, tx);
      return after;
    });
  }

  // ---------- Results ----------

  /** Daily numbers per channel (manual entry or an API sync). Same day + channel = replaced. */
  @Post(":id/metrics")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async addMetrics(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(MetricsBody)) body: z.infer<typeof MetricsBody>) {
    return this.upsertMetrics(me, id, body.rows, body.source);
  }

  /**
   * Import a CSV export from Meta / Google / TikTok Ads Manager. Recognised columns:
   * date, channel, impressions, reach, clicks, engagements, video_views, leads,
   * conversions (or results / purchases), spend (or amount_spent / cost), revenue.
   */
  @Post(":id/metrics/import-csv")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async importCsv(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(CsvBody)) body: z.infer<typeof CsvBody>) {
    const rows = parseCsv(body.csv);
    if (rows.length === 0) throw new BadRequestException("The file has no data rows");
    const errors: string[] = [];
    const parsed = rows.flatMap((r, i) => {
      const channel = (r.channel || body.channel || "").toUpperCase().replace(/\s+/g, "_");
      const date = r.date || r.day || r.reporting_starts;
      const row = MetricRow.safeParse({
        channel,
        date,
        impressions: toInt(r.impressions),
        reach: toInt(r.reach),
        clicks: toInt(r.clicks ?? r.link_clicks),
        engagements: toInt(r.engagements ?? r.post_engagement),
        videoViews: toInt(r.video_views),
        leads: toInt(r.leads),
        conversions: toInt(r.conversions ?? r.results ?? r.purchases),
        spendAed: toMoney(r.spend ?? r.amount_spent ?? r.amount_spent_aed ?? r.cost),
        revenueAed: toMoney(r.revenue ?? r.purchase_value ?? r.conversion_value),
      });
      if (!row.success) {
        errors.push(`Row ${i + 2}: ${row.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}`);
        return [];
      }
      return [row.data];
    });
    if (errors.length) throw new BadRequestException({ message: "Some rows could not be read", errors });
    const saved = await this.upsertMetrics(me, id, parsed, body.source);
    return { imported: saved.length };
  }

  private async upsertMetrics(me: AuthUser, campaignId: string, rows: z.infer<typeof MetricRow>[], source: string) {
    await this.prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    return this.prisma.$transaction(async (tx) => {
      const out = [];
      for (const r of rows) {
        const data = { ...r, source };
        out.push(await tx.campaignMetric.upsert({ where: { campaignId_channel_date: { campaignId, channel: r.channel, date: r.date } }, update: data, create: { ...data, campaignId } }));
      }
      await this.audit.log({ userId: me.id, action: "IMPORT_METRICS", entityType: "Campaign", entityId: campaignId, after: { rows: rows.length, source } }, tx);
      return out;
    });
  }

  @Post(":id/spend")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async addSpend(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(SpendBody)) body: z.infer<typeof SpendBody>) {
    return this.prisma.$transaction((tx) => this.spend.record(tx, { ...body, campaignId: id }, me.id));
  }

  @Get(":id/spend")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  spendList(@Param("id") id: string) {
    return this.prisma.adSpendEntry.findMany({ where: { campaignId: id }, orderBy: { date: "desc" } });
  }

  /** Credit a campaign by hand (e.g. a walk-in who mentions an Instagram ad). */
  @Post(":id/attributions")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async attribute(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(AttributionBody)) body: z.infer<typeof AttributionBody>) {
    const dup = await this.prisma.campaignAttribution.findFirst({ where: { campaignId: id, kind: body.kind, refId: body.refId } });
    if (dup) throw new ConflictException("Already credited to this campaign");
    const a = await this.prisma.campaignAttribution.create({ data: { ...body, campaignId: id, touchpoint: body.touchpoint ?? "manual" } });
    await this.audit.log({ userId: me.id, action: "CREATE", entityType: "CampaignAttribution", entityId: a.id, after: a });
    return a;
  }

  @Get(":id/analytics")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async analytics(@Param("id") id: string, @Query(zod(RangeQuery)) q: z.infer<typeof RangeQuery>) {
    const c = await this.prisma.campaign.findUnique({ where: { id }, select: { id: true, code: true, name: true, status: true, budgetAed: true, spentAed: true } });
    if (!c) throw new NotFoundException();
    const daily = await this.prisma.campaignMetric.groupBy({
      by: ["date"],
      where: { campaignId: id, date: q.from || q.to ? { gte: q.from, lte: q.to } : undefined },
      _sum: { impressions: true, clicks: true, leads: true, spendAed: true, revenueAed: true },
      orderBy: { date: "asc" },
    });
    return {
      campaign: c,
      budgetUsedPct: d(c.budgetAed.toString()).isZero() ? null : round2(d(c.spentAed.toString()).dividedBy(c.budgetAed.toString()).times(100)).toFixed(2),
      ...(await campaignPerformance(this.prisma, id, q)),
      daily: daily.map((r) => ({ date: r.date, impressions: r._sum.impressions ?? 0, clicks: r._sum.clicks ?? 0, leads: r._sum.leads ?? 0, spendAed: r._sum.spendAed?.toString() ?? "0", revenueAed: r._sum.revenueAed?.toString() ?? "0" })),
    };
  }
}

/** Marketing dashboard: every campaign in a period, best return first. */
@Controller("marketing/analytics")
export class MarketingAnalyticsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async overview(@Query(zod(RangeQuery.extend({ ownerType: z.enum(["IN_HOUSE", "AGENCY_CLIENT"]).optional() }))) q: z.infer<typeof RangeQuery> & { ownerType?: "IN_HOUSE" | "AGENCY_CLIENT" }) {
    const campaigns = await this.prisma.campaign.findMany({ where: { ownerType: q.ownerType, status: { notIn: ["DRAFT", "CANCELLED"] } }, select: { id: true, code: true, name: true, status: true, ownerType: true, seasonTag: true } });
    const rows = [];
    for (const c of campaigns) rows.push({ ...c, ...(await campaignPerformance(this.prisma, c.id, q)).totals });
    rows.sort((a, b) => Number(b.roas) - Number(a.roas));
    const total = kpis({
      impressions: rows.reduce((a, r) => a + r.impressions, 0),
      clicks: rows.reduce((a, r) => a + r.clicks, 0),
      leads: rows.reduce((a, r) => a + r.leads, 0),
      conversions: rows.reduce((a, r) => a + r.conversions, 0),
      spend: sum(rows.map((r) => r.spendAed)),
      revenue: sum(rows.map((r) => r.revenueAed)),
    });
    return { total, campaigns: rows };
  }
}
