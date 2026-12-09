import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, OnModuleInit, Param, Patch, Post, Query } from "@nestjs/common";
import { Prisma } from "@luxora/db";
import { calcDocument, canBookSlot, d, PERMISSIONS, slotBookingPrice } from "@luxora/shared";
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
import { notifyClientUsers } from "../advertising/creatives.controller";
import { ACC } from "../finance/ledger/accounts";
import { LedgerService } from "../finance/ledger/ledger.service";
import { AgencyService, mapBudget } from "./agency.service";

const Period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the form 2026-11");

const ClientBody = z.object({
  companyName: z.string().min(1),
  industry: z.string().optional(),
  tradeLicenceNo: z.string().optional(),
  trn: z.string().regex(/^100\d{12}$/, "A UAE TRN is 15 digits starting with 100").optional(),
  contactName: z.string().optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  whatsapp: z.string().optional(),
  address: z.string().optional(),
  emirate: z.enum(["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"]).optional(),
  status: z.enum(["PROSPECT", "ACTIVE", "PAUSED", "ENDED"]).optional(),
  accountManagerId: z.string().optional(),
  notes: z.string().optional(),
});
const PackageBody = z.object({
  key: z.string().regex(/^[A-Z0-9_]+$/),
  nameEn: z.string().min(1),
  nameAr: z.string().optional(),
  descriptionEn: z.string().optional(),
  descriptionAr: z.string().optional(),
  billingModel: z.enum(["MONTHLY_RETAINER", "PER_CAMPAIGN", "PER_DELIVERABLE", "PERCENT_OF_SPEND"]),
  priceAed: Money,
  percentOfSpend: Money.optional(),
  inclusions: z.record(z.number()).optional(),
  isActive: z.boolean().default(true),
});
const ProposalBody = z.object({
  adClientId: z.string(),
  brief: z.string().min(10),
  objectives: z.string().optional(),
  validUntil: z.coerce.date().optional(),
  mediaBudgetAed: Money.default("0"),
  items: z.array(z.object({ packageId: z.string().optional(), description: z.string().optional(), quantity: Money.default("1"), unitPrice: Money.optional() })).min(1),
});
const ContractPatch = z.object({ startDate: z.coerce.date().optional(), endDate: z.coerce.date().optional(), billingDay: z.number().int().min(1).max(28).optional(), autoRenew: z.boolean().optional(), terms: z.string().optional() });
const BudgetBody = z.object({ adClientId: z.string(), contractId: z.string().optional(), name: z.string().min(1), lowBalanceAlertAed: Money.default("500"), plannedAed: Money.default("0") });
const TopUpBody = z.object({ amountAed: Money, method: z.enum(["BANK_TRANSFER", "CASH", "CHEQUE", "CARD", "ONLINE_GATEWAY"]).default("BANK_TRANSFER"), bankAccountId: z.string().optional(), reference: z.string().optional(), date: z.coerce.date().optional(), note: z.string().optional() });
const RefundBody = z.object({ amountAed: Money, bankAccountId: z.string(), reference: z.string().optional(), close: z.boolean().default(true) });
const SlotBody = z.object({ type: z.enum(["STOREFRONT_HERO_BANNER", "STOREFRONT_CATEGORY_BANNER", "STOREFRONT_SIDEBAR", "NEWSLETTER_SPONSOR", "WHATSAPP_BROADCAST", "B2B_PORTAL_BANNER"]), name: z.string().min(1), placement: z.string().min(1), widthPx: z.number().int().optional(), heightPx: z.number().int().optional(), pricing: z.enum(["PER_DAY", "PER_WEEK", "PER_SEND", "PER_1000_IMPRESSIONS"]), priceAed: Money, maxConcurrent: z.number().int().min(1).default(1), isActive: z.boolean().default(true) });
const BookingBody = z
  .object({ slotId: z.string(), adClientId: z.string().optional(), campaignId: z.string().optional(), creativeId: z.string().optional(), startsAt: z.coerce.date(), endsAt: z.coerce.date(), targetUrl: z.string().url().optional(), sends: z.number().int().positive().optional(), impressions: z.number().int().positive().optional(), priceAed: Money.optional() })
  .refine((b) => b.endsAt > b.startsAt, { message: "The end must be after the start", path: ["endsAt"] });
const InvoiceBody = z.object({
  period: Period,
  includeContractItems: z.boolean().default(true),
  dueInDays: z.number().int().min(0).max(120).default(15),
  extraLines: z.array(z.object({ description: z.string().min(1), quantity: Money.default("1"), unitPrice: Money, kind: z.enum(["SERVICE", "AD_SPACE"]).default("SERVICE") })).default([]),
});
const ReportBody = z.object({ adClientId: z.string().optional(), campaignId: z.string().optional(), period: Period, recommendations: z.string().optional() });
const TaskBody = z.object({ title: z.string().min(1), description: z.string().optional(), status: z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "CANCELLED"]).default("TODO"), priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"), dueAt: z.coerce.date().optional(), assigneeId: z.string().optional(), adClientId: z.string().optional(), campaignId: z.string().optional() });
const TimeBody = z.object({ taskId: z.string().optional(), adClientId: z.string().optional(), minutes: z.number().int().min(1).max(24 * 60), hourlyCostAed: Money.optional(), note: z.string().optional(), date: z.coerce.date() });
const RangeQuery = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() });

/** Standard working hours per month used to turn a salary into an hourly cost (UAE: 8h × 22 days). */
const HOURS_PER_MONTH = 176;

@Controller("agency")
export class AgencyController implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly ledger: LedgerService,
    private readonly agency: AgencyService,
  ) {}

  onModuleInit() {
    // The Manager approves a proposal before the client sees it
    this.approvals.registerHandler("AgencyProposal", {
      onApproved: async (tx, req) => {
        const p = await tx.agencyProposal.update({ where: { id: req.entityId }, data: { status: "SENT" } });
        await notifyClientUsers(tx, this.notifications, p.adClientId, "You have a new proposal from LUXORA", `${p.number}: AED ${d(p.total.toString()).toFixed(2)}`, `/client/proposals/${p.id}`);
      },
      onRejected: async (tx, req) => {
        await tx.agencyProposal.update({ where: { id: req.entityId }, data: { status: "DRAFT" } });
      },
    });
    // The Manager approves a client media budget before any of it is spent
    this.approvals.registerHandler("MediaBudget", {
      onApproved: async (tx, req) => {
        await tx.mediaBudget.update({ where: { id: req.entityId }, data: { isApproved: true } });
      },
    });
  }

  // ---------- Clients ----------
  @Get("clients")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  async clients(@Query(zod(PageQuery.extend({ status: z.string().optional() }))) q: PageQuery & { status?: string }) {
    const where: Prisma.AdClientWhereInput = { status: q.status as Prisma.AdClientWhereInput["status"], ...(q.q ? { OR: [{ companyName: { contains: q.q, mode: "insensitive" } }, { code: { contains: q.q, mode: "insensitive" } }] } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.adClient.findMany({ where, include: { _count: { select: { campaigns: true, contracts: true } } }, orderBy: { companyName: "asc" }, ...skipTake(q) }),
      this.prisma.adClient.count({ where }),
    ]);
    return toPage(items, total, q);
  }

  @Get("clients/:id")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  async client(@Param("id") id: string) {
    const c = await this.prisma.adClient.findUnique({
      where: { id },
      include: {
        contracts: { orderBy: { createdAt: "desc" } },
        proposals: { orderBy: { createdAt: "desc" } },
        campaigns: { select: { id: true, code: true, name: true, status: true, budgetAed: true, spentAed: true } },
        mediaBudgets: true,
        portalUsers: { select: { id: true, email: true, fullName: true, status: true } },
      },
    });
    if (!c) throw new NotFoundException();
    const open = await this.prisma.invoice.findMany({ where: { adClientId: id, status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] } } });
    const outstanding = open.reduce((a, i) => a.plus(i.total.toString()).minus(i.amountPaid.toString()).minus(i.amountCredited.toString()), d(0));
    return { ...c, mediaBudgets: c.mediaBudgets.map((b) => ({ ...b, ...mapBudget(b) })), outstandingAed: outstanding.toFixed(2), profitability: await this.agency.profitability(id, {}) };
  }

  @Post("clients")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  async createClient(@CurrentUser() me: AuthUser, @Body(zod(ClientBody)) body: z.infer<typeof ClientBody>) {
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.adClient.count();
      const c = await tx.adClient.create({ data: { ...body, code: `AGC-${String(count + 1).padStart(4, "0")}`, accountManagerId: body.accountManagerId ?? me.id } });
      await this.audit.log({ userId: me.id, action: "CREATE", entityType: "AdClient", entityId: c.id, after: c }, tx);
      return c;
    });
  }

  @Patch("clients/:id")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  updateClient(@Param("id") id: string, @Body(zod(ClientBody.partial())) body: Partial<z.infer<typeof ClientBody>>) {
    return this.prisma.adClient.update({ where: { id }, data: body });
  }

  @Get("clients/:id/profitability")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  profitability(@Param("id") id: string, @Query(zod(RangeQuery)) q: z.infer<typeof RangeQuery>) {
    return this.agency.profitability(id, q);
  }

  // ---------- Service packages ----------
  @Get("packages")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  packages() {
    return this.prisma.servicePackage.findMany({ orderBy: { nameEn: "asc" } });
  }

  @Post("packages")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  createPackage(@Body(zod(PackageBody)) body: z.infer<typeof PackageBody>) {
    if (body.billingModel === "PERCENT_OF_SPEND" && !body.percentOfSpend) throw new BadRequestException("Enter the % of ad spend");
    return this.prisma.servicePackage.create({ data: body });
  }

  @Patch("packages/:id")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  updatePackage(@Param("id") id: string, @Body(zod(PackageBody.partial())) body: Partial<z.infer<typeof PackageBody>>) {
    return this.prisma.servicePackage.update({ where: { id }, data: body });
  }

  // ---------- Proposals → contracts ----------
  @Get("proposals")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  proposals(@Query(zod(z.object({ adClientId: z.string().optional(), status: z.string().optional() }))) q: { adClientId?: string; status?: string }) {
    return this.prisma.agencyProposal.findMany({ where: { adClientId: q.adClientId, status: q.status as Prisma.AgencyProposalWhereInput["status"] }, include: { adClient: { select: { companyName: true } } }, orderBy: { createdAt: "desc" } });
  }

  @Get("proposals/:id")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  async proposal(@Param("id") id: string) {
    const p = await this.prisma.agencyProposal.findUnique({ where: { id }, include: { items: { include: { package: true } }, adClient: true, contract: true } });
    if (!p) throw new NotFoundException();
    return p;
  }

  @Post("proposals")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  async createProposal(@CurrentUser() me: AuthUser, @Body(zod(ProposalBody)) body: z.infer<typeof ProposalBody>) {
    await this.prisma.adClient.findUniqueOrThrow({ where: { id: body.adClientId } });
    const packages = await this.prisma.servicePackage.findMany({ where: { id: { in: body.items.flatMap((i) => (i.packageId ? [i.packageId] : [])) } } });
    const items = body.items.map((i) => {
      const pkg = packages.find((p) => p.id === i.packageId);
      if (i.packageId && !pkg) throw new BadRequestException("Unknown service package");
      if (pkg && !pkg.isActive) throw new BadRequestException(`${pkg.nameEn} is no longer offered`);
      const description = i.description ?? pkg?.nameEn;
      const unitPrice = i.unitPrice ?? pkg?.priceAed.toString();
      if (!description || unitPrice == null) throw new BadRequestException("Each line needs a package, or a description and a price");
      return { packageId: i.packageId, description, quantity: i.quantity, unitPrice };
    });
    const totals = calcDocument(items.map((i) => ({ quantity: i.quantity, unitPrice: i.unitPrice, vatRate: 5 })));
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.agencyProposal.create({
        data: {
          number: await this.numbering.next("PRP", tx),
          adClientId: body.adClientId,
          brief: body.brief,
          objectives: body.objectives,
          validUntil: body.validUntil ?? new Date(Date.now() + 30 * 86_400_000),
          mediaBudgetAed: body.mediaBudgetAed,
          subtotal: totals.net.toString(),
          vatAmount: totals.vat.toString(),
          total: totals.total.toString(),
          items: { create: items.map((i, n) => ({ ...i, lineTotal: totals.lines[n].net.toString() })) },
        },
        include: { items: true },
      });
      await this.audit.log({ userId: me.id, action: "CREATE", entityType: "AgencyProposal", entityId: p.id, after: p }, tx);
      return p;
    });
  }

  @Post("proposals/:id/submit")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  async submitProposal(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.agencyProposal.findUniqueOrThrow({ where: { id }, include: { adClient: true } });
      if (p.status !== "DRAFT") throw new ConflictException(`The proposal is ${p.status}`);
      await tx.agencyProposal.update({ where: { id }, data: { status: "PENDING_APPROVAL" } });
      const request = await this.approvals.request(
        { type: "AGENCY_PROPOSAL", entityType: "AgencyProposal", entityId: id, title: `${p.number} for ${p.adClient.companyName}: AED ${d(p.total.toString()).toFixed(2)} + AED ${d(p.mediaBudgetAed.toString()).toFixed(2)} media`, amountAed: Number(p.total), details: { brief: p.brief }, requestedById: me.id },
        tx,
      );
      return { proposal: await tx.agencyProposal.findUniqueOrThrow({ where: { id } }), approvalRequestId: request.id };
    });
  }

  /** Staff record the client's acceptance (e.g. by email). Clients can also accept in the portal. */
  @Post("proposals/:id/accept")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  acceptProposal(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.prisma.$transaction((tx) => this.agency.acceptProposal(tx, me.id, id));
  }

  @Post("proposals/:id/reject")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  async rejectProposal(@Param("id") id: string) {
    const res = await this.prisma.agencyProposal.updateMany({ where: { id, status: "SENT" }, data: { status: "REJECTED" } });
    if (res.count !== 1) throw new ConflictException("Only a sent proposal can be marked rejected");
    return { ok: true };
  }

  @Get("contracts")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  contracts(@Query(zod(z.object({ adClientId: z.string().optional(), status: z.string().optional() }))) q: { adClientId?: string; status?: string }) {
    return this.prisma.adContract.findMany({ where: { adClientId: q.adClientId, status: q.status as Prisma.AdContractWhereInput["status"] }, include: { items: true, adClient: { select: { companyName: true } } }, orderBy: { createdAt: "desc" } });
  }

  @Patch("contracts/:id")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  async updateContract(@Param("id") id: string, @Body(zod(ContractPatch)) body: z.infer<typeof ContractPatch>) {
    const c = await this.prisma.adContract.findUniqueOrThrow({ where: { id } });
    if (c.status !== "DRAFT") throw new ConflictException("A signed contract can't be changed");
    return this.prisma.adContract.update({ where: { id }, data: body });
  }

  /** LUXORA's signature: only the authorised signatory (the Manager). */
  @Post("contracts/:id/sign")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  sign(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.prisma.$transaction((tx) => this.agency.signContract(tx, me, id, "LUXORA"));
  }

  @Post("contracts/:id/end")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  async endContract(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(z.object({ status: z.enum(["COMPLETED", "TERMINATED", "SUSPENDED"]) }))) body: { status: "COMPLETED" | "TERMINATED" | "SUSPENDED" }) {
    const c = await this.prisma.adContract.update({ where: { id }, data: { status: body.status, endDate: body.status === "SUSPENDED" ? undefined : new Date() } });
    await this.audit.log({ userId: me.id, action: body.status, entityType: "AdContract", entityId: id, after: c });
    return c;
  }

  /** Billing posts to the ledger, so it is Accounts' (or the Manager's) job, not Marketing's. */
  @Post("contracts/:id/invoice")
  @RequirePermissions(PERMISSIONS.FINANCE_MANAGE)
  invoice(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(InvoiceBody)) body: z.infer<typeof InvoiceBody>) {
    return this.agency.invoiceContract(me, id, body);
  }

  // ---------- Client media budgets (the client's ad money, kept apart from fees) ----------
  @Get("media-budgets")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  async budgets(@Query(zod(z.object({ adClientId: z.string().optional() }))) q: { adClientId?: string }) {
    const list = await this.prisma.mediaBudget.findMany({ where: { adClientId: q.adClientId }, include: { adClient: { select: { companyName: true } } }, orderBy: { createdAt: "desc" } });
    return list.map((b) => ({ ...b, ...mapBudget(b) }));
  }

  @Get("media-budgets/:id")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  async budget(@Param("id") id: string) {
    const b = await this.prisma.mediaBudget.findUnique({ where: { id }, include: { topUps: { orderBy: { createdAt: "desc" } }, spends: { orderBy: { date: "desc" }, include: { campaign: { select: { code: true, name: true } } } } } });
    if (!b) throw new NotFoundException();
    return { ...b, ...mapBudget(b) };
  }

  @Post("media-budgets")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  async createBudget(@CurrentUser() me: AuthUser, @Body(zod(BudgetBody)) body: z.infer<typeof BudgetBody>) {
    return this.prisma.$transaction(async (tx) => {
      const client = await tx.adClient.findUniqueOrThrow({ where: { id: body.adClientId } });
      if (body.contractId) {
        const c = await tx.adContract.findUniqueOrThrow({ where: { id: body.contractId } });
        if (c.adClientId !== client.id) throw new BadRequestException("That contract is with another client");
      }
      const { plannedAed, ...data } = body;
      const b = await tx.mediaBudget.create({ data });
      const request = await this.approvals.request(
        { type: "MEDIA_BUDGET", entityType: "MediaBudget", entityId: b.id, title: `${client.companyName}: ${b.name} (planned AED ${d(plannedAed).toFixed(2)})`, amountAed: Number(plannedAed), requestedById: me.id },
        tx,
      );
      return { ...(await tx.mediaBudget.findUniqueOrThrow({ where: { id: b.id } })), approvalRequestId: request.id };
    });
  }

  /** Money received from the client for their ads: Dr bank, Cr 2150 client media funds. */
  @Post("media-budgets/:id/top-ups")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  async topUp(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(TopUpBody)) body: z.infer<typeof TopUpBody>) {
    const amount = d(body.amountAed);
    if (amount.lessThanOrEqualTo(0)) throw new BadRequestException("Amount must be positive");
    return this.prisma.$transaction(async (tx) => {
      const b = await tx.mediaBudget.findUniqueOrThrow({ where: { id }, include: { adClient: true } });
      if (!b.isActive) throw new ConflictException("The media budget is closed");
      const bank = await this.bank(tx, body.bankAccountId, body.method);
      const date = body.date ?? new Date();
      const payment = await tx.payment.create({
        data: { number: await this.numbering.next("PAY", tx, date), direction: "RECEIVED", method: body.method, date, amount: amount.toString(), amountAed: amount.toString(), adClientId: b.adClientId, bankAccountId: bank?.id, reference: body.reference, notes: `Media budget top-up: ${b.name}` },
      });
      const topUp = await tx.mediaBudgetTopUp.create({ data: { mediaBudgetId: id, amountAed: amount.toString(), paymentId: payment.id, note: body.note ?? body.reference } });
      const updated = await tx.mediaBudget.update({ where: { id }, data: { toppedUpAed: { increment: amount.toString() } } });
      await this.ledger.post(tx, {
        date,
        source: "PAYMENT_RECEIVED",
        refType: "MediaBudgetTopUp",
        refId: topUp.id,
        memo: `${payment.number} ${b.adClient.companyName} media budget top-up`,
        userId: me.id,
        lines: [
          { account: bank?.account.code ?? ACC.CASH, debit: amount, adClientId: b.adClientId },
          { account: ACC.CLIENT_MEDIA_FUNDS, credit: amount, adClientId: b.adClientId },
        ],
      });
      await this.audit.log({ userId: me.id, action: "TOP_UP", entityType: "MediaBudget", entityId: id, after: topUp }, tx);
      await notifyClientUsers(tx, this.notifications, b.adClientId, "Media budget topped up", `${b.name}: AED ${amount.toFixed(2)} received`, `/client/media-budgets/${id}`);
      return { topUp, payment, budget: { ...updated, ...mapBudget(updated) } };
    });
  }

  /** Return unspent media money to the client (e.g. at the end of the contract). */
  @Post("media-budgets/:id/refund")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  async refund(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(RefundBody)) body: z.infer<typeof RefundBody>) {
    const amount = d(body.amountAed);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "MediaBudget" WHERE id = ${id} FOR UPDATE`;
      const b = await tx.mediaBudget.findUniqueOrThrow({ where: { id }, include: { adClient: true } });
      const { balanceAed } = mapBudget(b);
      if (amount.lessThanOrEqualTo(0) || amount.greaterThan(balanceAed)) throw new BadRequestException(`You can refund up to AED ${balanceAed}`);
      const bank = await this.bank(tx, body.bankAccountId, "BANK_TRANSFER");
      const payment = await tx.payment.create({ data: { number: await this.numbering.next("PAY", tx), direction: "MADE", method: "BANK_TRANSFER", amount: amount.toString(), amountAed: amount.toString(), adClientId: b.adClientId, bankAccountId: bank!.id, reference: body.reference, notes: `Media budget refund: ${b.name}` } });
      // A refund is a negative top-up, so the balance and the ledger stay in step
      await tx.mediaBudgetTopUp.create({ data: { mediaBudgetId: id, amountAed: amount.negated().toString(), paymentId: payment.id, note: "Refund to client" } });
      const updated = await tx.mediaBudget.update({ where: { id }, data: { toppedUpAed: { decrement: amount.toString() }, isActive: !body.close } });
      await this.ledger.post(tx, { source: "PAYMENT_MADE", refType: "MediaBudget", refId: id, memo: `${payment.number} media budget refund ${b.adClient.companyName}`, userId: me.id, lines: [{ account: ACC.CLIENT_MEDIA_FUNDS, debit: amount, adClientId: b.adClientId }, { account: bank!.account.code, credit: amount, adClientId: b.adClientId }] });
      await this.audit.log({ userId: me.id, action: "REFUND", entityType: "MediaBudget", entityId: id, after: { amount: amount.toString() } }, tx);
      return { ...updated, ...mapBudget(updated) };
    });
  }

  private async bank(tx: Tx, bankAccountId: string | undefined, method: string) {
    const bank = bankAccountId ? await tx.bankAccount.findUniqueOrThrow({ where: { id: bankAccountId }, include: { account: true } }) : null;
    if (!bank && method !== "CASH") throw new BadRequestException("Choose the bank account");
    return bank;
  }

  // ---------- LUXORA ad slots sold to clients ----------
  @Get("slots")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  slots() {
    return this.prisma.adSlot.findMany({ orderBy: { name: "asc" } });
  }

  @Post("slots")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  createSlot(@Body(zod(SlotBody)) body: z.infer<typeof SlotBody>) {
    return this.prisma.adSlot.create({ data: body });
  }

  /** Bookings on a slot in a window, and whether one more fits. */
  @Get("slots/:id/availability")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  async availability(@Param("id") id: string, @Query(zod(z.object({ from: z.coerce.date(), to: z.coerce.date() }))) q: { from: Date; to: Date }) {
    const slot = await this.prisma.adSlot.findUniqueOrThrow({ where: { id } });
    const bookings = await this.activeBookings(this.prisma, id, q.from, q.to);
    return { slot, bookings, available: canBookSlot(bookings, { startsAt: q.from, endsAt: q.to }, slot.maxConcurrent), price: slotBookingPrice(slot.pricing, slot.priceAed.toString(), q.from, q.to).toFixed(2) };
  }

  private activeBookings(db: Tx | PrismaService, slotId: string, from: Date, to: Date) {
    return db.adSlotBooking.findMany({ where: { slotId, status: { in: ["HELD", "CONFIRMED", "LIVE"] }, startsAt: { lt: to }, endsAt: { gt: from } } });
  }

  @Get("bookings")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  bookings(@Query(zod(z.object({ adClientId: z.string().optional(), slotId: z.string().optional(), status: z.string().optional() }))) q: { adClientId?: string; slotId?: string; status?: string }) {
    return this.prisma.adSlotBooking.findMany({ where: { adClientId: q.adClientId, slotId: q.slotId, status: q.status as Prisma.AdSlotBookingWhereInput["status"] }, include: { slot: true, adClient: { select: { companyName: true } } }, orderBy: { startsAt: "desc" } });
  }

  /** Hold a slot. The slot row is locked so two people can't take the last place at once. */
  @Post("bookings")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  async book(@CurrentUser() me: AuthUser, @Body(zod(BookingBody)) body: z.infer<typeof BookingBody>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "AdSlot" WHERE id = ${body.slotId} FOR UPDATE`;
      const slot = await tx.adSlot.findUniqueOrThrow({ where: { id: body.slotId } });
      if (!slot.isActive) throw new ConflictException("This ad slot is not for sale");
      if (!body.adClientId && !body.campaignId) throw new BadRequestException("Book the slot for a client or a campaign");
      const existing = await this.activeBookings(tx, slot.id, body.startsAt, body.endsAt);
      if (!canBookSlot(existing, body, slot.maxConcurrent)) throw new ConflictException(`${slot.name} is fully booked for part of those dates`);
      const price = body.priceAed ?? slotBookingPrice(slot.pricing, slot.priceAed.toString(), body.startsAt, body.endsAt, { sends: body.sends, impressions: body.impressions }).toString();
      const { sends: _s, impressions: _i, priceAed: _p, ...data } = body;
      const booking = await tx.adSlotBooking.create({ data: { ...data, priceAed: price, status: "HELD" }, include: { slot: true } });
      await this.audit.log({ userId: me.id, action: "CREATE", entityType: "AdSlotBooking", entityId: booking.id, after: booking }, tx);
      return booking;
    });
  }

  /** Confirm once the creative is approved. It is then billed on the client's next agency invoice. */
  @Post("bookings/:id/confirm")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  async confirmBooking(@Param("id") id: string) {
    const b = await this.prisma.adSlotBooking.findUniqueOrThrow({ where: { id }, include: { creative: true } });
    if (b.status !== "HELD") throw new ConflictException(`The booking is ${b.status}`);
    if (!b.creative || !["APPROVED", "LIVE"].includes(b.creative.status)) throw new ConflictException("Attach an approved creative before confirming");
    return this.prisma.adSlotBooking.update({ where: { id }, data: { status: "CONFIRMED" } });
  }

  @Patch("bookings/:id")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  updateBooking(@Param("id") id: string, @Body(zod(z.object({ creativeId: z.string().optional(), targetUrl: z.string().url().optional(), impressions: z.number().int().min(0).optional(), clicks: z.number().int().min(0).optional() }))) body: { creativeId?: string; targetUrl?: string; impressions?: number; clicks?: number }) {
    return this.prisma.adSlotBooking.update({ where: { id }, data: body });
  }

  @Post("bookings/:id/cancel")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  async cancelBooking(@Param("id") id: string) {
    const res = await this.prisma.adSlotBooking.updateMany({ where: { id, status: { in: ["HELD", "CONFIRMED"] }, invoiceId: null }, data: { status: "CANCELLED" } });
    if (res.count !== 1) throw new ConflictException("Only held or confirmed bookings that aren't invoiced can be cancelled");
    return { ok: true };
  }

  // ---------- Client reports ----------
  @Get("reports")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  reports(@Query(zod(z.object({ adClientId: z.string().optional(), period: z.string().optional() }))) q: { adClientId?: string; period?: string }) {
    return this.prisma.clientReport.findMany({ where: { adClientId: q.adClientId, period: q.period }, orderBy: { createdAt: "desc" } });
  }

  @Post("reports")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  createReport(@Body(zod(ReportBody)) body: z.infer<typeof ReportBody>) {
    return this.prisma.$transaction((tx) => this.agency.buildReport(tx, body));
  }

  @Post("reports/:id/send")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  @HttpCode(200)
  async sendReport(@Param("id") id: string) {
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.clientReport.findUniqueOrThrow({ where: { id } });
      if (r.status !== "READY") throw new ConflictException(`The report is ${r.status}`);
      if (!r.adClientId) throw new BadRequestException("In-house reports aren't sent to anyone");
      const sent = await tx.clientReport.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } });
      await notifyClientUsers(tx, this.notifications, r.adClientId, "Your monthly report is ready", `Performance report for ${r.period}`, `/client/reports/${r.id}`);
      return sent;
    });
  }

  // ---------- Tasks & time ----------
  @Get("tasks")
  @RequirePermissions(PERMISSIONS.AGENCY_READ)
  tasks(@CurrentUser() me: AuthUser, @Query(zod(z.object({ mine: z.coerce.boolean().optional(), adClientId: z.string().optional(), status: z.string().optional() }))) q: { mine?: boolean; adClientId?: string; status?: string }) {
    return this.prisma.task.findMany({ where: { assigneeId: q.mine ? me.id : undefined, adClientId: q.adClientId, status: q.status as Prisma.TaskWhereInput["status"] }, include: { assignee: { select: { fullName: true } } }, orderBy: [{ status: "asc" }, { dueAt: "asc" }] });
  }

  @Post("tasks")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  async createTask(@CurrentUser() me: AuthUser, @Body(zod(TaskBody)) body: z.infer<typeof TaskBody>) {
    const task = await this.prisma.task.create({ data: { ...body, creatorId: me.id } });
    if (task.assigneeId && task.assigneeId !== me.id) await this.notifications.notify({ userId: task.assigneeId, title: "New task for you", body: task.title, link: `/agency/tasks/${task.id}` });
    return task;
  }

  @Patch("tasks/:id")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  updateTask(@Param("id") id: string, @Body(zod(TaskBody.partial())) body: Partial<z.infer<typeof TaskBody>>) {
    return this.prisma.task.update({ where: { id }, data: body });
  }

  /** Log time. The hourly cost defaults to the person's monthly pay ÷ 176 hours. */
  @Post("time")
  @RequirePermissions(PERMISSIONS.AGENCY_MANAGE)
  async logTime(@CurrentUser() me: AuthUser, @Body(zod(TimeBody)) body: z.infer<typeof TimeBody>) {
    let adClientId = body.adClientId;
    if (body.taskId) {
      const task = await this.prisma.task.findUniqueOrThrow({ where: { id: body.taskId } });
      adClientId = adClientId ?? task.adClientId ?? undefined;
    }
    let hourly = body.hourlyCostAed;
    if (!hourly) {
      const employee = await this.prisma.employee.findUnique({ where: { userId: me.id } });
      if (!employee) throw new BadRequestException("Enter the hourly cost (no HR record found for you)");
      hourly = d(employee.basicSalaryAed.toString()).plus(employee.allowancesAed.toString()).dividedBy(HOURS_PER_MONTH).toDecimalPlaces(2).toString();
    }
    return this.prisma.timeEntry.create({ data: { userId: me.id, taskId: body.taskId, adClientId, minutes: body.minutes, hourlyCostAed: hourly, note: body.note, date: body.date } });
  }
}
