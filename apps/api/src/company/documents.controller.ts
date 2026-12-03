import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { DocumentType, Prisma } from "@luxora/db";
import { daysUntil, dueExpiryAlert, PERMISSIONS } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { PageQuery, skipTake, toPage } from "../common/http/pagination";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { NotificationsService } from "../core/notifications/notifications.service";
import { managerIds } from "../advertising/ad-spend.service";

const DOC_TYPES = Object.values(DocumentType) as [DocumentType, ...DocumentType[]];

const DocumentBody = z.object({
  type: z.enum(DOC_TYPES),
  title: z.string().min(1),
  number: z.string().optional(),
  issuer: z.string().optional(),
  issuedOn: z.coerce.date().optional(),
  expiresOn: z.coerce.date().optional(),
  fileUrl: z.string().min(1),
  mimeType: z.string().optional(),
  isCompanyDoc: z.boolean().default(false),
  customerId: z.string().optional(),
  supplierId: z.string().optional(),
  batchId: z.string().optional(),
  employeeId: z.string().optional(),
  influencerId: z.string().optional(),
  adClientId: z.string().optional(),
  shipmentId: z.string().optional(),
});
type DocumentBody = z.infer<typeof DocumentBody>;

const OWNER_KEYS = ["customerId", "supplierId", "batchId", "employeeId", "influencerId", "adClientId", "shipmentId"] as const;

/** Company documents that must never lapse. Their expiry also shows on the Manager's dashboard. */
const CRITICAL: DocumentType[] = ["TRADE_LICENCE", "ESTABLISHMENT_CARD", "VAT_CERTIFICATE", "MEDIA_COUNCIL_LICENCE", "INSURANCE", "TENANCY_FLEXI_DESK"];

const ListQuery = PageQuery.extend({
  type: z.enum(DOC_TYPES).optional(),
  companyOnly: z.coerce.boolean().optional(),
  expiringWithinDays: z.coerce.number().int().min(0).max(365).optional(),
  ...Object.fromEntries(OWNER_KEYS.map((k) => [k, z.string().optional()])),
});

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Send expiry alerts at 90 / 60 / 30 / 7 / 0 days. Each threshold is sent once per
   * document (ExpiryAlert has a unique key), so the worker can run this daily or more.
   */
  async runExpiryAlerts(now: Date = new Date()) {
    const horizon = new Date(now.getTime() + 91 * 86_400_000);
    const docs = await this.prisma.document.findMany({ where: { expiresOn: { not: null, lte: horizon } }, include: { alerts: true, employee: { select: { fullName: true } } } });
    const managers = await managerIds(this.prisma);
    const sent: { documentId: string; title: string; daysBefore: number; daysLeft: number }[] = [];
    for (const doc of docs) {
      const threshold = dueExpiryAlert(doc.expiresOn!, doc.alerts.map((a) => a.daysBefore), now);
      if (threshold === null) continue;
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.expiryAlert.create({ data: { documentId: doc.id, daysBefore: threshold } });
          const left = daysUntil(doc.expiresOn!, now);
          const label = `${doc.title}${doc.number ? ` (${doc.number})` : ""}${doc.employee ? ` for ${doc.employee.fullName}` : ""}`;
          const body = left < 0 ? `${label} expired ${-left} day(s) ago. Renew it now.` : left === 0 ? `${label} expires today.` : `${label} expires in ${left} days, on ${doc.expiresOn!.toISOString().slice(0, 10)}.`;
          const urgent = threshold <= 7 || CRITICAL.includes(doc.type);
          for (const userId of managers) {
            await this.notifications.notify({ userId, title: left <= 0 ? "Document expired" : "Document expiring", body, link: `/documents/${doc.id}`, channels: urgent ? ["IN_APP", "PUSH", "WHATSAPP", "EMAIL"] : ["IN_APP", "EMAIL"] }, tx);
          }
          sent.push({ documentId: doc.id, title: doc.title, daysBefore: threshold, daysLeft: left });
        });
      } catch (e) {
        // Another run sent this alert at the same moment: skip it
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
      }
    }
    return { checked: docs.length, sent };
  }
}

@Controller("documents")
export class DocumentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly documents: DocumentsService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.DOCUMENT_READ)
  async list(@Query(zod(ListQuery)) q: z.infer<typeof ListQuery> & Partial<Record<(typeof OWNER_KEYS)[number], string>>) {
    const where: Prisma.DocumentWhereInput = {
      type: q.type,
      isCompanyDoc: q.companyOnly ? true : undefined,
      ...Object.fromEntries(OWNER_KEYS.filter((k) => q[k]).map((k) => [k, q[k]])),
      ...(q.expiringWithinDays != null ? { expiresOn: { lte: new Date(Date.now() + q.expiringWithinDays * 86_400_000) } } : {}),
      ...(q.q ? { OR: [{ title: { contains: q.q, mode: "insensitive" } }, { number: { contains: q.q, mode: "insensitive" } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.document.findMany({ where, orderBy: [{ expiresOn: "asc" }, { createdAt: "desc" }], ...skipTake(q) }),
      this.prisma.document.count({ where }),
    ]);
    return toPage(items.map((doc) => ({ ...doc, daysLeft: doc.expiresOn ? daysUntil(doc.expiresOn) : null })), total, q);
  }

  /** The Manager's "licences & permits" panel: every company document and its state. */
  @Get("company-status")
  @RequirePermissions(PERMISSIONS.DOCUMENT_READ)
  async companyStatus() {
    const docs = await this.prisma.document.findMany({ where: { isCompanyDoc: true }, orderBy: { expiresOn: "asc" } });
    const missing = CRITICAL.filter((t) => !docs.some((doc) => doc.type === t));
    return {
      documents: docs.map((doc) => {
        const left = doc.expiresOn ? daysUntil(doc.expiresOn) : null;
        return { id: doc.id, type: doc.type, title: doc.title, number: doc.number, issuer: doc.issuer, expiresOn: doc.expiresOn, daysLeft: left, state: left === null ? "NO_EXPIRY" : left < 0 ? "EXPIRED" : left <= 30 ? "EXPIRING" : "VALID", fileMissing: doc.fileUrl === "pending-upload" };
      }),
      missing,
    };
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.DOCUMENT_READ)
  async get(@Param("id") id: string) {
    const doc = await this.prisma.document.findUnique({ where: { id }, include: { alerts: true } });
    if (!doc) throw new NotFoundException();
    return doc;
  }

  /** The file itself is uploaded to storage first (Step 4 adds the upload); this saves its record. */
  @Post()
  @RequirePermissions(PERMISSIONS.DOCUMENT_MANAGE)
  async create(@CurrentUser() me: AuthUser, @Body(zod(DocumentBody)) body: DocumentBody) {
    const owners = OWNER_KEYS.filter((k) => body[k]);
    if (owners.length > 1) throw new BadRequestException("A document belongs to one record only");
    if (body.issuedOn && body.expiresOn && body.expiresOn < body.issuedOn) throw new BadRequestException("The expiry date is before the issue date");
    const doc = await this.prisma.$transaction(async (tx) => {
      const created = await tx.document.create({ data: { ...body, uploadedById: me.id } });
      // A supplier invoice attached to a batch proves the stock is original (used by the ad compliance check)
      if (created.batchId && created.type === "SUPPLIER_INVOICE") await tx.batch.update({ where: { id: created.batchId }, data: { authenticityVerified: true } });
      return created;
    });
    await this.audit.log({ userId: me.id, action: "CREATE", entityType: "Document", entityId: doc.id, after: doc });
    return doc;
  }

  /** Renewing a licence: update the dates; old alerts are cleared so the new cycle alerts again. */
  @Patch(":id")
  @RequirePermissions(PERMISSIONS.DOCUMENT_MANAGE)
  async update(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(DocumentBody.partial())) body: Partial<DocumentBody>) {
    const before = await this.prisma.document.findUniqueOrThrow({ where: { id } });
    const after = await this.prisma.$transaction(async (tx) => {
      if (body.expiresOn && body.expiresOn.getTime() !== before.expiresOn?.getTime()) await tx.expiryAlert.deleteMany({ where: { documentId: id } });
      return tx.document.update({ where: { id }, data: body });
    });
    await this.audit.log({ userId: me.id, action: "UPDATE", entityType: "Document", entityId: id, before, after });
    return after;
  }

  @Delete(":id")
  @RequirePermissions(PERMISSIONS.DOCUMENT_MANAGE)
  async remove(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    const doc = await this.prisma.document.findUniqueOrThrow({ where: { id } });
    if (doc.isCompanyDoc && CRITICAL.includes(doc.type)) throw new BadRequestException("Licences and certificates can't be deleted; upload the renewed copy instead");
    await this.prisma.document.delete({ where: { id } });
    await this.audit.log({ userId: me.id, action: "DELETE", entityType: "Document", entityId: id, before: doc });
    return { ok: true };
  }

  /** Run the expiry check now (the worker also runs it every morning). */
  @Post("expiry-alerts/run")
  @RequirePermissions(PERMISSIONS.DOCUMENT_MANAGE)
  @HttpCode(200)
  runAlerts() {
    return this.documents.runExpiryAlerts();
  }
}
