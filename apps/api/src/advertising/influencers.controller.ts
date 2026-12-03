import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, OnModuleInit, Param, Patch, Post, Query } from "@nestjs/common";
import { InfluencerDealStatus, Prisma } from "@luxora/db";
import { d, daysUntil, PERMISSIONS, pickFefo, round2, sum } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { Money, PageQuery, skipTake, toPage } from "../common/http/pagination";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { ApprovalsService } from "../core/approvals/approvals.service";
import { AuditService } from "../core/audit/audit.service";
import { NumberingService } from "../core/numbering/numbering.service";
import { ACC } from "../finance/ledger/accounts";
import { LedgerService } from "../finance/ledger/ledger.service";
import { StockService } from "../trading/inventory/stock.service";
import { AdSpendService } from "./ad-spend.service";
import { CHANNELS } from "./campaigns.controller";

const ChannelEnum = z.enum(CHANNELS);

const InfluencerBody = z.object({
  name: z.string().min(1),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  whatsapp: z.string().optional(),
  nationality: z.string().optional(),
  mediaPermitNo: z.string().optional(),
  mediaPermitExpiry: z.coerce.date().optional(),
  categories: z.array(z.string()).default([]),
  ratesNote: z.string().optional(),
  notes: z.string().optional(),
  isActive: z.boolean().default(true),
  profiles: z.array(z.object({ channel: ChannelEnum, handle: z.string().min(1), url: z.string().url().optional(), followers: z.number().int().min(0).default(0), engagementRate: z.number().min(0).max(100).optional() })).default([]),
});
type InfluencerBody = z.infer<typeof InfluencerBody>;

const Deliverable = z.object({ channel: ChannelEnum, type: z.string().min(1), qty: z.number().int().positive(), dueDate: z.coerce.date().optional() });
const DealBody = z.object({ influencerId: z.string(), campaignId: z.string().optional(), deliverables: z.array(Deliverable).min(1), feeAed: Money.default("0") });
const ResultsBody = z.object({ postUrls: z.array(z.string().url()).optional(), impressions: z.number().int().min(0).optional(), clicks: z.number().int().min(0).optional(), conversions: z.number().int().min(0).optional(), revenueAed: Money.optional() });
const PayBody = z.object({ method: z.enum(["BANK_TRANSFER", "CASH", "CHEQUE", "CARD"]).default("BANK_TRANSFER"), bankAccountId: z.string().optional(), reference: z.string().optional(), date: z.coerce.date().optional() });
const GiftBody = z.object({ dealId: z.string().optional(), variantId: z.string(), quantity: z.number().int().positive(), warehouseId: z.string().optional() });

/** Deal statuses in which the influencer is working for us. */
const ACTIVE_DEAL: InfluencerDealStatus[] = ["CONFIRMED", "CONTENT_SUBMITTED", "PUBLISHED"];

/** A UAE Media Council advertiser permit is needed for paid promotion in the UAE. */
export function permitStatus(i: { mediaPermitNo: string | null; mediaPermitExpiry: Date | null }, until: Date = new Date()) {
  if (!i.mediaPermitNo || !i.mediaPermitExpiry) return { valid: false, daysLeft: null as number | null, reason: "No Media Council permit on file" };
  const daysLeft = daysUntil(i.mediaPermitExpiry);
  if (i.mediaPermitExpiry < until) return { valid: false, daysLeft, reason: `Permit ${i.mediaPermitNo} expires ${i.mediaPermitExpiry.toISOString().slice(0, 10)}` };
  return { valid: true, daysLeft, reason: null as string | null };
}

@Controller("marketing/influencers")
export class InfluencersController implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly numbering: NumberingService,
    private readonly ledger: LedgerService,
    private readonly stock: StockService,
    private readonly spend: AdSpendService,
  ) {}

  onModuleInit() {
    this.approvals.registerHandler("InfluencerDeal", {
      onApproved: async (tx, req) => {
        await tx.influencerDeal.update({ where: { id: req.entityId }, data: { status: "CONFIRMED" } });
      },
      onRejected: async (tx, req) => {
        await tx.influencerDeal.update({ where: { id: req.entityId }, data: { status: "PROPOSED" } });
      },
    });
  }

  @Get()
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async list(@Query(zod(PageQuery.extend({ category: z.string().optional() }))) q: PageQuery & { category?: string }) {
    const where: Prisma.InfluencerWhereInput = { ...(q.q ? { name: { contains: q.q, mode: "insensitive" } } : {}), ...(q.category ? { categories: { has: q.category } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.influencer.findMany({ where, include: { profiles: true }, orderBy: { name: "asc" }, ...skipTake(q) }),
      this.prisma.influencer.count({ where }),
    ]);
    return toPage(items.map((i) => ({ ...i, permit: permitStatus(i) })), total, q);
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async get(@Param("id") id: string) {
    const i = await this.prisma.influencer.findUnique({ where: { id }, include: { profiles: true, deals: { orderBy: { createdAt: "desc" }, include: { campaign: { select: { code: true, name: true } } } }, coupons: true, gifts: true, documents: true } });
    if (!i) throw new NotFoundException();
    const paidDeals = i.deals.filter((dl) => dl.status !== "CANCELLED");
    const cost = sum(paidDeals.map((dl) => d(dl.feeAed.toString()).plus(dl.productValueAed.toString())));
    const revenue = sum(paidDeals.map((dl) => dl.revenueAed.toString()));
    return { ...i, permit: permitStatus(i), totals: { costAed: cost.toFixed(2), revenueAed: revenue.toFixed(2), roas: cost.isZero() ? "0.00" : round2(revenue.dividedBy(cost)).toFixed(2) } };
  }

  @Post()
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  create(@Body(zod(InfluencerBody)) body: InfluencerBody) {
    const { profiles, ...data } = body;
    return this.prisma.influencer.create({ data: { ...data, profiles: { create: profiles } }, include: { profiles: true } });
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async update(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(InfluencerBody.partial())) body: Partial<InfluencerBody>) {
    const { profiles, ...data } = body;
    const before = await this.prisma.influencer.findUniqueOrThrow({ where: { id } });
    const after = await this.prisma.$transaction(async (tx) => {
      if (profiles) {
        await tx.influencerProfile.deleteMany({ where: { influencerId: id } });
        await tx.influencerProfile.createMany({ data: profiles.map((p) => ({ ...p, influencerId: id })) });
      }
      return tx.influencer.update({ where: { id }, data, include: { profiles: true } });
    });
    await this.audit.log({ userId: me.id, action: "UPDATE", entityType: "Influencer", entityId: id, before, after });
    return after;
  }

  // ---------- Deals ----------
  @Post("deals")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async createDeal(@CurrentUser() me: AuthUser, @Body(zod(DealBody)) body: z.infer<typeof DealBody>) {
    await this.prisma.influencer.findUniqueOrThrow({ where: { id: body.influencerId } });
    if (body.campaignId) await this.prisma.campaign.findUniqueOrThrow({ where: { id: body.campaignId } });
    const deal = await this.prisma.influencerDeal.create({ data: { ...body, deliverables: JSON.parse(JSON.stringify(body.deliverables)) as Prisma.InputJsonValue } });
    await this.audit.log({ userId: me.id, action: "CREATE", entityType: "InfluencerDeal", entityId: deal.id, after: deal });
    return deal;
  }

  /** Send a deal to the Manager. Refused if the influencer's permit won't cover the campaign. */
  @Post("deals/:id/submit")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async submitDeal(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.prisma.$transaction(async (tx) => {
      const deal = await tx.influencerDeal.findUniqueOrThrow({ where: { id }, include: { influencer: true, campaign: true } });
      if (deal.status !== "PROPOSED") throw new ConflictException(`The deal is ${deal.status}`);
      const until = deal.campaign?.endDate && deal.campaign.endDate > new Date() ? deal.campaign.endDate : new Date();
      const permit = permitStatus(deal.influencer, until);
      if (!permit.valid) throw new ConflictException(`${deal.influencer.name} can't be booked: ${permit.reason}. A valid UAE Media Council permit is required for paid promotion.`);
      await tx.influencerDeal.update({ where: { id }, data: { status: "PENDING_APPROVAL" } });
      const request = await this.approvals.request(
        { type: "INFLUENCER_DEAL", entityType: "InfluencerDeal", entityId: id, title: `${deal.influencer.name}: AED ${d(deal.feeAed.toString()).toFixed(2)}${deal.campaign ? ` for ${deal.campaign.code}` : ""}`, amountAed: Number(deal.feeAed), details: { deliverables: deal.deliverables, permitNo: deal.influencer.mediaPermitNo }, requestedById: me.id },
        tx,
      );
      return { deal: await tx.influencerDeal.findUniqueOrThrow({ where: { id } }), approvalRequestId: request.id };
    });
  }

  @Post("deals/:id/content-submitted")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  contentSubmitted(@Param("id") id: string) {
    return this.move(id, ["CONFIRMED"], "CONTENT_SUBMITTED");
  }

  @Post("deals/:id/published")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async published(@Param("id") id: string, @Body(zod(z.object({ postUrls: z.array(z.string().url()).min(1) }))) body: { postUrls: string[] }) {
    await this.move(id, ["CONFIRMED", "CONTENT_SUBMITTED"], "PUBLISHED");
    return this.prisma.influencerDeal.update({ where: { id }, data: { postUrls: body.postUrls } });
  }

  @Post("deals/:id/cancel")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  cancelDeal(@Param("id") id: string) {
    return this.move(id, ["PROPOSED", "CONFIRMED", "CONTENT_SUBMITTED"], "CANCELLED");
  }

  private async move(id: string, from: InfluencerDealStatus[], to: InfluencerDealStatus) {
    const res = await this.prisma.influencerDeal.updateMany({ where: { id, status: { in: from } }, data: { status: to } });
    if (res.count !== 1) throw new ConflictException(`The deal can't be moved to ${to} from its current status`);
    return this.prisma.influencerDeal.findUniqueOrThrow({ where: { id } });
  }

  @Patch("deals/:id/results")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  results(@Param("id") id: string, @Body(zod(ResultsBody)) body: z.infer<typeof ResultsBody>) {
    return this.prisma.influencerDeal.update({ where: { id }, data: body });
  }

  /**
   * Pay the fee once the content is published. The fee is ad spend on the campaign
   * (Dr 6000 Advertising, Cr bank); without a campaign it is posted the same way directly.
   */
  @Post("deals/:id/pay")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async pay(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(PayBody)) body: z.infer<typeof PayBody>) {
    return this.prisma.$transaction(async (tx) => {
      const deal = await tx.influencerDeal.findUniqueOrThrow({ where: { id }, include: { influencer: true } });
      if (deal.status !== "PUBLISHED") throw new ConflictException("Pay the fee once the content has been published");
      const fee = d(deal.feeAed.toString());
      if (fee.lessThanOrEqualTo(0)) throw new BadRequestException("This deal has no fee");
      const date = body.date ?? new Date();
      const bank = body.bankAccountId ? await tx.bankAccount.findUniqueOrThrow({ where: { id: body.bankAccountId }, include: { account: true } }) : null;
      if (!bank && body.method !== "CASH") throw new BadRequestException("Choose the bank account");

      const payment = await tx.payment.create({
        data: { number: await this.numbering.next("PAY", tx, date), direction: "MADE", method: body.method, date, amount: fee.toString(), amountAed: fee.toString(), influencerId: deal.influencerId, bankAccountId: bank?.id, reference: body.reference, notes: `Influencer fee: ${deal.influencer.name}` },
      });
      if (deal.campaignId) {
        await this.spend.record(tx, { campaignId: deal.campaignId, channel: "INFLUENCER", date, amountAed: fee.toString(), bankAccountId: bank?.id, reference: payment.number, source: "INFLUENCER_DEAL" }, me.id);
      } else {
        await this.ledger.post(tx, {
          date,
          source: "PAYMENT_MADE",
          refType: "Payment",
          refId: payment.id,
          memo: `${payment.number} influencer fee ${deal.influencer.name}`,
          userId: me.id,
          lines: [
            { account: ACC.ADVERTISING, debit: fee },
            { account: bank?.account.code ?? ACC.CASH, credit: fee },
          ],
        });
      }
      const paid = await tx.influencerDeal.update({ where: { id }, data: { status: "PAID" } });
      await this.audit.log({ userId: me.id, action: "PAY", entityType: "InfluencerDeal", entityId: id, after: { paymentId: payment.id, amount: fee.toString() } }, tx);
      return { deal: paid, payment };
    });
  }

  /**
   * Send products to an influencer. Stock leaves the warehouse (earliest expiry first) as an
   * INFLUENCER_GIFT movement and its cost is posted to 5120 Influencer gifts.
   */
  @Post(":id/gifts")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async gift(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(GiftBody)) body: z.infer<typeof GiftBody>) {
    return this.prisma.$transaction(async (tx) => {
      const influencer = await tx.influencer.findUniqueOrThrow({ where: { id } });
      if (body.dealId) {
        const deal = await tx.influencerDeal.findUniqueOrThrow({ where: { id: body.dealId } });
        if (deal.influencerId !== id) throw new BadRequestException("That deal is with another influencer");
        if (!ACTIVE_DEAL.includes(deal.status) && deal.status !== "PAID") throw new ConflictException("Gifts can be sent once the deal is confirmed");
      }
      const picks = pickFefo(await this.stock.availableBatches(tx, body.variantId, body.warehouseId), body.quantity);
      const movements = await this.stock.issue(tx, { variantId: body.variantId, picks, type: "INFLUENCER_GIFT", fromReserved: false, refType: "Influencer", refId: id, reason: `Gift to ${influencer.name}`, userId: me.id });
      const cost = sum(movements.map((m) => d(m.unitCostAed.toString()).times(Math.abs(m.quantity))));
      const gift = await tx.influencerGift.create({ data: { influencerId: id, dealId: body.dealId, variantId: body.variantId, quantity: body.quantity, costAed: round2(cost).toString() } });
      if (body.dealId) await tx.influencerDeal.update({ where: { id: body.dealId }, data: { productValueAed: { increment: round2(cost).toString() } } });
      await this.ledger.postStockMovements(tx, movements, { source: "AD_SPEND", refType: "InfluencerGift", refId: gift.id, memo: `Gift to ${influencer.name}`, userId: me.id });
      await this.audit.log({ userId: me.id, action: "GIFT", entityType: "Influencer", entityId: id, after: gift }, tx);
      return gift;
    });
  }

  /** Influencers whose permit runs out within `days` (default 30). */
  @Get("permits/expiring")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async expiringPermits(@Query(zod(z.object({ days: z.coerce.number().int().min(0).max(365).default(30) }))) q: { days: number }) {
    const limit = new Date(Date.now() + q.days * 86_400_000);
    const list = await this.prisma.influencer.findMany({ where: { isActive: true, OR: [{ mediaPermitExpiry: { lte: limit } }, { mediaPermitExpiry: null }] }, orderBy: { mediaPermitExpiry: "asc" } });
    return list.map((i) => ({ id: i.id, name: i.name, mediaPermitNo: i.mediaPermitNo, mediaPermitExpiry: i.mediaPermitExpiry, permit: permitStatus(i) }));
  }
}
