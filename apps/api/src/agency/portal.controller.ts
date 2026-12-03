import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post } from "@nestjs/common";
import { d, PERMISSIONS } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { NotificationsService } from "../core/notifications/notifications.service";
import { campaignPerformance } from "../advertising/campaigns.controller";
import { clientCreativeDecision } from "../advertising/creatives.controller";
import { managerIds } from "../advertising/ad-spend.service";
import { AgencyService, mapBudget } from "./agency.service";

const DecisionBody = z.object({ decision: z.enum(["APPROVED", "CHANGES_REQUESTED", "COMMENT"]), comment: z.string().max(2000).optional() });

/** Only what the client should see: no internal costs, notes, or other clients' data. */
const CAMPAIGN_FIELDS = { id: true, code: true, name: true, objective: true, status: true, startDate: true, endDate: true, budgetAed: true, spentAed: true } as const;

/**
 * The ad client portal. Every query is filtered by the signed-in user's own adClientId,
 * so a client can never read another client's records, even by guessing an id.
 */
@Controller("portal/client")
@RequirePermissions(PERMISSIONS.PORTAL_CLIENT)
export class ClientPortalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly agency: AgencyService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private clientId(me: AuthUser): string {
    if (!me.adClientId) throw new ForbiddenException("This area is for LUXORA's advertising clients");
    return me.adClientId;
  }

  @Get("dashboard")
  async dashboard(@CurrentUser() me: AuthUser) {
    const adClientId = this.clientId(me);
    const [client, campaigns, budgets, pendingCreatives, openInvoices, latestReport] = await Promise.all([
      this.prisma.adClient.findUniqueOrThrow({ where: { id: adClientId }, select: { companyName: true, code: true, status: true } }),
      this.prisma.campaign.findMany({ where: { adClientId, status: { in: ["APPROVED", "LIVE", "PAUSED"] } }, select: CAMPAIGN_FIELDS }),
      this.prisma.mediaBudget.findMany({ where: { adClientId, isActive: true } }),
      this.prisma.adCreative.count({ where: { adClientId, status: "IN_REVIEW", approvals: { some: { isClient: false, decision: "APPROVED" } } } }),
      this.prisma.invoice.findMany({ where: { adClientId, status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] } } }),
      this.prisma.clientReport.findFirst({ where: { adClientId, status: "SENT" }, orderBy: { createdAt: "desc" }, select: { id: true, period: true } }),
    ]);
    const due = openInvoices.reduce((a, i) => a.plus(i.total.toString()).minus(i.amountPaid.toString()).minus(i.amountCredited.toString()), d(0));
    const live = [];
    for (const c of campaigns) live.push({ ...c, performance: (await campaignPerformance(this.prisma, c.id)).totals });
    return {
      client,
      campaigns: live,
      mediaBudgets: budgets.map((b) => ({ id: b.id, name: b.name, ...mapBudget(b) })),
      designsWaitingForYou: pendingCreatives,
      amountDueAed: due.toFixed(2),
      latestReport,
    };
  }

  @Get("campaigns")
  campaigns(@CurrentUser() me: AuthUser) {
    return this.prisma.campaign.findMany({ where: { adClientId: this.clientId(me), status: { not: "DRAFT" } }, select: CAMPAIGN_FIELDS, orderBy: { createdAt: "desc" } });
  }

  @Get("campaigns/:id")
  async campaign(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    const c = await this.prisma.campaign.findFirst({ where: { id, adClientId: this.clientId(me), status: { not: "DRAFT" } }, select: { ...CAMPAIGN_FIELDS, channels: { select: { channel: true, budgetAed: true } } } });
    if (!c) throw new NotFoundException("Campaign not found");
    return { ...c, performance: await campaignPerformance(this.prisma, id) };
  }

  /** Designs to review: only those LUXORA's Manager has already approved internally. */
  @Get("creatives")
  creatives(@CurrentUser() me: AuthUser) {
    return this.prisma.adCreative.findMany({
      where: { adClientId: this.clientId(me), status: { not: "DRAFT" }, approvals: { some: { isClient: false, decision: "APPROVED" } } },
      select: { id: true, title: true, type: true, status: true, version: true, headlineEn: true, headlineAr: true, bodyEn: true, bodyAr: true, ctaEn: true, ctaAr: true, hashtags: true, assets: { orderBy: { sortOrder: "asc" } }, approvals: { where: { OR: [{ isClient: true }, { decision: "COMMENT" }] }, orderBy: { createdAt: "desc" }, select: { decision: true, comment: true, isClient: true, createdAt: true } } },
      orderBy: { updatedAt: "desc" },
    });
  }

  @Post("creatives/:id/decision")
  @HttpCode(200)
  decide(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(DecisionBody)) body: z.infer<typeof DecisionBody>) {
    this.clientId(me);
    return this.prisma.$transaction((tx) => clientCreativeDecision(tx, me, id, body.decision, body.comment, this.audit, this.notifications));
  }

  @Get("proposals")
  proposals(@CurrentUser() me: AuthUser) {
    return this.prisma.agencyProposal.findMany({ where: { adClientId: this.clientId(me), status: { in: ["SENT", "ACCEPTED", "REJECTED", "EXPIRED"] } }, include: { items: { select: { description: true, quantity: true, unitPrice: true, lineTotal: true } } }, orderBy: { createdAt: "desc" } });
  }

  @Post("proposals/:id/accept")
  @HttpCode(200)
  async accept(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    const adClientId = this.clientId(me);
    return this.prisma.$transaction(async (tx) => {
      const contract = await this.agency.acceptProposal(tx, me.id, id, adClientId);
      for (const userId of await managerIds(tx)) await this.notifications.notify({ userId, title: "Proposal accepted", body: `${contract.number} is ready to sign`, link: `/agency/contracts/${contract.id}`, channels: ["IN_APP", "PUSH"] }, tx);
      return contract;
    });
  }

  @Post("proposals/:id/reject")
  @HttpCode(200)
  async reject(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(z.object({ reason: z.string().max(1000).optional() }))) body: { reason?: string }) {
    const res = await this.prisma.agencyProposal.updateMany({ where: { id, adClientId: this.clientId(me), status: "SENT" }, data: { status: "REJECTED" } });
    if (res.count !== 1) throw new NotFoundException("Proposal not found");
    await this.audit.log({ userId: me.id, action: "CLIENT_REJECT", entityType: "AgencyProposal", entityId: id, after: { reason: body.reason } });
    return { ok: true };
  }

  @Get("contracts")
  contracts(@CurrentUser() me: AuthUser) {
    return this.prisma.adContract.findMany({ where: { adClientId: this.clientId(me) }, include: { items: { select: { description: true, quantity: true, unitPrice: true } } }, orderBy: { createdAt: "desc" } });
  }

  @Post("contracts/:id/sign")
  @HttpCode(200)
  sign(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    this.clientId(me);
    return this.prisma.$transaction((tx) => this.agency.signContract(tx, me, id, "CLIENT"));
  }

  @Get("invoices")
  invoices(@CurrentUser() me: AuthUser) {
    return this.prisma.invoice.findMany({ where: { adClientId: this.clientId(me), status: { not: "DRAFT" } }, include: { lines: { select: { description: true, quantity: true, unitPrice: true, vatAmount: true, lineTotal: true } } }, orderBy: { issueDate: "desc" } });
  }

  @Get("media-budgets")
  async budgets(@CurrentUser() me: AuthUser) {
    const list = await this.prisma.mediaBudget.findMany({ where: { adClientId: this.clientId(me) }, include: { topUps: { select: { amountAed: true, createdAt: true } }, spends: { select: { date: true, channel: true, amountAed: true, campaign: { select: { code: true, name: true } } }, orderBy: { date: "desc" } } } });
    return list.map((b) => ({ id: b.id, name: b.name, isActive: b.isActive, ...mapBudget(b), topUps: b.topUps, spends: b.spends }));
  }

  @Get("reports")
  reports(@CurrentUser() me: AuthUser) {
    return this.prisma.clientReport.findMany({ where: { adClientId: this.clientId(me), status: "SENT" }, select: { id: true, period: true, summary: true, recommendations: true, pdfUrl: true, sentAt: true }, orderBy: { period: "desc" } });
  }

  @Get("bookings")
  bookings(@CurrentUser() me: AuthUser) {
    return this.prisma.adSlotBooking.findMany({ where: { adClientId: this.clientId(me), status: { not: "CANCELLED" } }, select: { id: true, status: true, startsAt: true, endsAt: true, priceAed: true, impressions: true, clicks: true, slot: { select: { name: true, type: true } } }, orderBy: { startsAt: "desc" } });
  }
}
