import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, OnModuleInit, Param, Patch, Post, Query } from "@nestjs/common";
import { Prisma } from "@luxora/db";
import { PERMISSIONS } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { PageQuery, skipTake, toPage } from "../common/http/pagination";
import { zod } from "../common/http/zod.pipe";
import { PrismaService, Tx } from "../common/prisma/prisma.service";
import { ApprovalsService } from "../core/approvals/approvals.service";
import { AuditService } from "../core/audit/audit.service";
import { NotificationsService } from "../core/notifications/notifications.service";
import { CopyProvider, CopyTone } from "./ai-copy";
import { CHANNELS } from "./campaigns.controller";

export const COPY_PROVIDER = Symbol("COPY_PROVIDER");

const Asset = z.object({ url: z.string().url(), mimeType: z.string(), width: z.number().int().optional(), height: z.number().int().optional(), durationSec: z.number().int().optional(), sortOrder: z.number().int().default(0) });

const CreativeBody = z.object({
  campaignId: z.string().optional(),
  adClientId: z.string().optional(),
  title: z.string().min(1),
  type: z.enum(["IMAGE", "VIDEO", "CAROUSEL", "STORY", "REEL", "BANNER", "TEXT_ONLY"]),
  headlineEn: z.string().optional(),
  headlineAr: z.string().optional(),
  bodyEn: z.string().optional(),
  bodyAr: z.string().optional(),
  ctaEn: z.string().optional(),
  ctaAr: z.string().optional(),
  hashtags: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  aiGenerated: z.boolean().default(false),
  assets: z.array(Asset).default([]),
});
type CreativeBody = z.infer<typeof CreativeBody>;

const CommentBody = z.object({ comment: z.string().min(1) });

const CopyBody = z.object({
  tone: z.enum(["LUXURY", "RAMADAN_EID", "NATIONAL_DAY", "VALENTINES", "DSF", "WHITE_FRIDAY", "B2B_WHOLESALE"]),
  languages: z.array(z.enum(["EN", "AR"])).min(1).default(["EN", "AR"]),
  channel: z.enum(CHANNELS).optional(),
  productId: z.string().optional(),
  offer: z.string().max(120).optional(),
  audience: z.enum(["B2B", "RETAIL", "BOTH"]).optional(),
  variants: z.number().int().min(1).max(3).default(3),
});

const ListQuery = PageQuery.extend({ campaignId: z.string().optional(), adClientId: z.string().optional(), status: z.string().optional() });

const INCLUDE = { assets: { orderBy: { sortOrder: "asc" as const } }, approvals: { orderBy: { createdAt: "desc" as const }, include: { user: { select: { id: true, fullName: true } } } } };

/**
 * Creative workflow: DRAFT → IN_REVIEW → (CHANGES_REQUESTED) → APPROVED → LIVE → ARCHIVED.
 * Submitting asks the Manager (CREATIVE_PUBLISH). For an agency client's creative the
 * Manager approves first, then the client approves it in their portal.
 */
@Controller("marketing/creatives")
export class CreativesController implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    @Inject(COPY_PROVIDER) private readonly copy: CopyProvider,
  ) {}

  onModuleInit() {
    this.approvals.registerHandler("AdCreative", {
      onApproved: async (tx, req, deciderId) => {
        const c = await tx.adCreative.findUniqueOrThrow({ where: { id: req.entityId } });
        await tx.creativeApproval.create({ data: { creativeId: c.id, userId: deciderId, decision: "APPROVED", comment: req.decisionNote } });
        if (c.adClientId) {
          // Stays IN_REVIEW until the client approves it in the portal
          await notifyClientUsers(tx, this.notifications, c.adClientId, "A design is ready for your approval", c.title, `/client/creatives/${c.id}`);
        } else {
          await tx.adCreative.update({ where: { id: c.id }, data: { status: "APPROVED" } });
        }
      },
      onRejected: async (tx, req, deciderId) => {
        await tx.adCreative.update({ where: { id: req.entityId }, data: { status: "CHANGES_REQUESTED" } });
        if (req.status === "REJECTED") await tx.creativeApproval.create({ data: { creativeId: req.entityId, userId: deciderId, decision: "CHANGES_REQUESTED", comment: req.decisionNote } });
      },
    });
  }

  @Get()
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async list(@Query(zod(ListQuery)) q: z.infer<typeof ListQuery>) {
    const where: Prisma.AdCreativeWhereInput = { campaignId: q.campaignId, adClientId: q.adClientId, status: q.status as Prisma.AdCreativeWhereInput["status"], ...(q.q ? { title: { contains: q.q, mode: "insensitive" } } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.adCreative.findMany({ where, include: { assets: { take: 1, orderBy: { sortOrder: "asc" } } }, orderBy: { updatedAt: "desc" }, ...skipTake(q) }),
      this.prisma.adCreative.count({ where }),
    ]);
    return toPage(items, total, q);
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  async get(@Param("id") id: string) {
    const c = await this.prisma.adCreative.findUnique({ where: { id }, include: { ...INCLUDE, versions: { select: { id: true, version: true, status: true } }, parent: { select: { id: true, version: true } } } });
    if (!c) throw new NotFoundException();
    return c;
  }

  @Post()
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async create(@CurrentUser() me: AuthUser, @Body(zod(CreativeBody)) body: CreativeBody) {
    const adClientId = await this.ownerOf(body);
    const { assets, ...fields } = body;
    const c = await this.prisma.adCreative.create({ data: { ...fields, adClientId, createdById: me.id, assets: { create: assets } }, include: INCLUDE });
    await this.audit.log({ userId: me.id, action: "CREATE", entityType: "AdCreative", entityId: c.id, after: c });
    return c;
  }

  /** A creative on an agency campaign belongs to that campaign's client. */
  private async ownerOf(body: { campaignId?: string; adClientId?: string }) {
    if (!body.campaignId) return body.adClientId ?? null;
    const campaign = await this.prisma.campaign.findUniqueOrThrow({ where: { id: body.campaignId } });
    if (body.adClientId && body.adClientId !== campaign.adClientId) throw new BadRequestException("The creative's client must match the campaign's client");
    return campaign.adClientId;
  }

  @Patch(":id")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async update(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(CreativeBody.partial())) body: Partial<CreativeBody>) {
    const before = await this.prisma.adCreative.findUniqueOrThrow({ where: { id } });
    if (!["DRAFT", "CHANGES_REQUESTED"].includes(before.status)) throw new ConflictException(`A creative that is ${before.status} can't be edited. Create a new version instead.`);
    const { assets, campaignId: _c, adClientId: _a, ...fields } = body;
    const after = await this.prisma.$transaction(async (tx) => {
      if (assets) {
        await tx.creativeAsset.deleteMany({ where: { creativeId: id } });
        await tx.creativeAsset.createMany({ data: assets.map((a) => ({ ...a, creativeId: id })) });
      }
      return tx.adCreative.update({ where: { id }, data: { ...fields, status: "DRAFT" }, include: INCLUDE });
    });
    await this.audit.log({ userId: me.id, action: "UPDATE", entityType: "AdCreative", entityId: id, before, after });
    return after;
  }

  @Post(":id/submit")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async submit(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.adCreative.findUniqueOrThrow({ where: { id }, include: { assets: true, campaign: true } });
      if (!["DRAFT", "CHANGES_REQUESTED"].includes(c.status)) throw new ConflictException(`The creative is ${c.status}`);
      if (c.type !== "TEXT_ONLY" && c.assets.length === 0) throw new BadRequestException("Add the image or video before sending for review");
      if (!(c.headlineEn || c.bodyEn || c.headlineAr || c.bodyAr)) throw new BadRequestException("Add the ad copy before sending for review");
      await tx.adCreative.update({ where: { id }, data: { status: "IN_REVIEW" } });
      const request = await this.approvals.request(
        { type: "CREATIVE_PUBLISH", entityType: "AdCreative", entityId: id, title: `${c.title} (v${c.version})${c.campaign ? ` for ${c.campaign.code}` : ""}`, details: { type: c.type, headlineEn: c.headlineEn, headlineAr: c.headlineAr }, requestedById: me.id },
        tx,
      );
      return { creative: await tx.adCreative.findUniqueOrThrow({ where: { id } }), approvalRequestId: request.id };
    });
  }

  /** A new version starts as a copy of this one; the old one is archived. */
  @Post(":id/versions")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async newVersion(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.adCreative.findUniqueOrThrow({ where: { id }, include: { assets: true, versions: true } });
      if (c.versions.length) throw new ConflictException("This creative already has a newer version");
      const { id: _id, createdAt: _ca, updatedAt: _ua, status: _s, assets, versions: _v, version, ...copy } = c;
      const next = await tx.adCreative.create({
        data: { ...copy, version: version + 1, parentId: c.id, status: "DRAFT", createdById: me.id, assets: { create: assets.map(({ id: _a, creativeId: _c, ...a }) => a) } },
        include: INCLUDE,
      });
      await tx.adCreative.update({ where: { id }, data: { status: "ARCHIVED" } });
      await this.audit.log({ userId: me.id, action: "NEW_VERSION", entityType: "AdCreative", entityId: next.id, after: { from: id, version: next.version } }, tx);
      return next;
    });
  }

  @Post(":id/comments")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  async comment(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(CommentBody)) body: z.infer<typeof CommentBody>) {
    await this.prisma.adCreative.findUniqueOrThrow({ where: { id } });
    return this.prisma.creativeApproval.create({ data: { creativeId: id, userId: me.id, decision: "COMMENT", comment: body.comment } });
  }

  @Post(":id/archive")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  archive(@Param("id") id: string) {
    return this.prisma.adCreative.update({ where: { id }, data: { status: "ARCHIVED" } });
  }

  // ---------- AI content assistant ----------

  /** Draft ad copy in English and Arabic. Every draft is saved for re-use and audit. */
  @Post("ai-copy")
  @RequirePermissions(PERMISSIONS.MARKETING_MANAGE)
  @HttpCode(200)
  async aiCopy(@CurrentUser() me: AuthUser, @Body(zod(CopyBody)) body: z.infer<typeof CopyBody>) {
    const product = body.productId
      ? await this.prisma.product.findUnique({ where: { id: body.productId }, include: { brand: true, notes: { include: { note: true } } } })
      : null;
    if (body.productId && !product) throw new NotFoundException("Product not found");
    const out: Record<string, unknown> = { provider: this.copy.name };
    for (const language of body.languages) {
      const req = {
        tone: body.tone as CopyTone,
        language,
        channel: body.channel,
        productName: product?.nameEn,
        brandName: product?.brand.name,
        notes: product?.notes.map((n) => (language === "AR" ? n.note.nameAr ?? n.note.nameEn : n.note.nameEn)).slice(0, 3),
        offer: body.offer,
        audience: body.audience,
      };
      const drafts = await this.copy.write(req, body.variants);
      await this.prisma.aiContentGeneration.create({
        data: { userId: me.id, productId: product?.id, tone: body.tone, channel: body.channel, language, prompt: JSON.stringify(req), output: JSON.stringify(drafts), model: this.copy.name },
      });
      out[language.toLowerCase()] = drafts;
    }
    return out;
  }

  @Get("ai-copy/history")
  @RequirePermissions(PERMISSIONS.MARKETING_READ)
  history(@Query(zod(PageQuery)) q: PageQuery) {
    return this.prisma.aiContentGeneration.findMany({ orderBy: { createdAt: "desc" }, ...skipTake(q) });
  }
}

/** Tell every active portal user of an ad client. */
export async function notifyClientUsers(tx: Tx, notifications: NotificationsService, adClientId: string, title: string, body: string, link: string) {
  const users = await tx.user.findMany({ where: { adClientId, status: "ACTIVE" }, select: { id: true } });
  for (const u of users) await notifications.notify({ userId: u.id, title, body, link, channels: ["IN_APP", "EMAIL"] }, tx);
}

/** The client's decision on a creative, from the portal. */
export async function clientCreativeDecision(
  tx: Tx,
  me: AuthUser,
  creativeId: string,
  decision: "APPROVED" | "CHANGES_REQUESTED" | "COMMENT",
  comment: string | undefined,
  audit: AuditService,
  notifications: NotificationsService,
) {
  const c = await tx.adCreative.findUnique({ where: { id: creativeId }, include: { approvals: true } });
  if (!c || c.adClientId !== me.adClientId) throw new NotFoundException("Creative not found");
  if (decision !== "COMMENT") {
    if (c.status !== "IN_REVIEW") throw new ConflictException("This design is not waiting for your approval");
    const managerApproved = c.approvals.some((a) => !a.isClient && a.decision === "APPROVED");
    if (!managerApproved) throw new ForbiddenException("This design is still being reviewed by LUXORA");
    if (decision === "CHANGES_REQUESTED" && !comment) throw new BadRequestException("Tell us what to change");
  }
  await tx.creativeApproval.create({ data: { creativeId, userId: me.id, isClient: true, decision, comment } });
  const status = decision === "APPROVED" ? "APPROVED" : decision === "CHANGES_REQUESTED" ? "CHANGES_REQUESTED" : c.status;
  const updated = await tx.adCreative.update({ where: { id: creativeId }, data: { status } });
  await audit.log({ userId: me.id, action: `CLIENT_${decision}`, entityType: "AdCreative", entityId: creativeId, after: { status, comment } }, tx);
  await notifications.notify({ userId: c.createdById, title: decision === "APPROVED" ? "Client approved a design" : decision === "COMMENT" ? "Client commented on a design" : "Client asked for changes", body: `${c.title}${comment ? `: ${comment}` : ""}`, link: `/marketing/creatives/${c.id}` }, tx);
  return updated;
}
