import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@luxora/db";
import { calcDocument, d, mediaBudgetStatus, monthRange, round2, sum } from "@luxora/shared";
import { AuthUser } from "../common/auth/auth-user";
import { PrismaService, Tx } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { NotificationsService } from "../core/notifications/notifications.service";
import { NumberingService } from "../core/numbering/numbering.service";
import { campaignPerformance, kpis } from "../advertising/campaigns.controller";
import { notifyClientUsers } from "../advertising/creatives.controller";
import { ACC } from "../finance/ledger/accounts";
import { LedgerService, PostingLine } from "../finance/ledger/ledger.service";

export interface ExtraLine {
  description: string;
  quantity: string;
  unitPrice: string;
  kind: "SERVICE" | "AD_SPACE";
}

/** Shared agency logic: used by staff screens and the client portal. */
@Injectable()
export class AgencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The client accepts a proposal: a draft contract is created from its lines. */
  async acceptProposal(tx: Tx, userId: string, proposalId: string, adClientId?: string) {
    const p = await tx.agencyProposal.findUnique({ where: { id: proposalId }, include: { items: { include: { package: true } }, contract: true } });
    if (!p || (adClientId && p.adClientId !== adClientId)) throw new NotFoundException("Proposal not found");
    if (p.status !== "SENT") throw new ConflictException(p.status === "PENDING_APPROVAL" || p.status === "DRAFT" ? "This proposal hasn't been sent yet" : `This proposal is ${p.status}`);
    if (p.validUntil && p.validUntil < new Date()) {
      await tx.agencyProposal.update({ where: { id: p.id }, data: { status: "EXPIRED" } });
      throw new ConflictException("This proposal has expired. Ask LUXORA for a new one.");
    }
    await tx.agencyProposal.update({ where: { id: p.id }, data: { status: "ACCEPTED", acceptedAt: new Date() } });
    const retainer = p.items.filter((i) => i.package?.billingModel === "MONTHLY_RETAINER");
    const billingModel = p.items.find((i) => i.package)?.package?.billingModel ?? "PER_CAMPAIGN";
    const contract = await tx.adContract.create({
      data: {
        number: await this.numbering.next("AGC", tx),
        adClientId: p.adClientId,
        proposalId: p.id,
        billingModel,
        startDate: new Date(),
        monthlyFeeAed: retainer.length ? sum(retainer.map((i) => i.lineTotal.toString())).toString() : null,
        items: { create: p.items.map((i) => ({ packageId: i.packageId, description: i.description, quantity: i.quantity, unitPrice: i.unitPrice })) },
      },
      include: { items: true },
    });
    await this.audit.log({ userId, action: "ACCEPT", entityType: "AgencyProposal", entityId: p.id, after: { contractId: contract.id } }, tx);
    return contract;
  }

  /** One side signs. When both have signed, the contract is ACTIVE and so is the client. */
  async signContract(tx: Tx, me: AuthUser, contractId: string, side: "CLIENT" | "LUXORA") {
    const c = await tx.adContract.findUnique({ where: { id: contractId } });
    if (!c || (side === "CLIENT" && c.adClientId !== me.adClientId)) throw new NotFoundException("Contract not found");
    if (c.status !== "DRAFT") throw new ConflictException(`The contract is ${c.status}`);
    if (side === "LUXORA") {
      const signer = await tx.user.findUniqueOrThrow({ where: { id: me.id } });
      if (!signer.isSignatory) throw new ConflictException("Only LUXORA's authorised signatory (the Manager) can sign contracts");
    }
    const data = side === "CLIENT" ? { signedByClientAt: c.signedByClientAt ?? new Date() } : { signedByLuxoraAt: c.signedByLuxoraAt ?? new Date() };
    const both = (side === "CLIENT" || c.signedByClientAt) && (side === "LUXORA" || c.signedByLuxoraAt);
    const after = await tx.adContract.update({ where: { id: contractId }, data: { ...data, ...(both ? { status: "ACTIVE" as const } : {}) } });
    if (both) await tx.adClient.update({ where: { id: c.adClientId }, data: { status: "ACTIVE" } });
    await this.audit.log({ userId: me.id, action: `SIGN_${side}`, entityType: "AdContract", entityId: contractId, after }, tx);
    return after;
  }

  /**
   * Monthly agency invoice for a contract:
   *  - retainer / per-campaign / per-deliverable items from the contract,
   *  - management fee as a % of the client's ad spend that month (PERCENT_OF_SPEND),
   *  - LUXORA ad-slot bookings that ran that month and aren't billed yet,
   *  - any extra lines.
   * Posts Dr 1100 receivables / Cr 4100 agency income / Cr 4200 ad space income / Cr 2100 VAT.
   * The client's own media money is NOT on this invoice: it sits in their media budget.
   */
  async invoiceContract(me: AuthUser, contractId: string, input: { period: string; includeContractItems: boolean; extraLines: ExtraLine[]; dueInDays: number }) {
    const { from, to } = monthRange(input.period);
    return this.prisma.$transaction(async (tx) => {
      const contract = await tx.adContract.findUniqueOrThrow({ where: { id: contractId }, include: { items: { include: { package: true } }, adClient: true } });
      if (contract.status !== "ACTIVE") throw new ConflictException(`The contract is ${contract.status}; it must be signed by both sides first`);
      const already = await tx.invoice.findFirst({ where: { adContractId: contractId, servicePeriod: input.period, status: { not: "VOID" } } });
      if (already && input.includeContractItems) throw new ConflictException(`${already.number} already bills ${input.period} for this contract`);

      type Line = { description: string; serviceCode: string | null; quantity: string; unitPrice: string; kind: "SERVICE" | "AD_SPACE" };
      const lines: Line[] = [];
      if (input.includeContractItems) {
        const recharged = await tx.adSpendEntry.aggregate({ where: { isRecharged: true, date: { gte: from, lte: to }, campaign: { adClientId: contract.adClientId } }, _sum: { amountAed: true } });
        const spend = d(recharged._sum.amountAed?.toString() ?? 0);
        for (const item of contract.items) {
          if (item.package?.billingModel === "PERCENT_OF_SPEND" && item.package.percentOfSpend) {
            const fee = round2(spend.times(item.package.percentOfSpend.toString()).dividedBy(100));
            const minimum = d(item.unitPrice.toString());
            const amount = fee.greaterThan(minimum) ? fee : minimum; // unit price = monthly minimum fee
            lines.push({ description: `${item.description}: ${item.package.percentOfSpend}% of AED ${spend.toFixed(2)} ad spend (minimum AED ${minimum.toFixed(2)})`, serviceCode: item.package.key, quantity: "1", unitPrice: amount.toString(), kind: "SERVICE" });
          } else {
            lines.push({ description: `${item.description} (${input.period})`, serviceCode: item.package?.key ?? null, quantity: item.quantity.toString(), unitPrice: item.unitPrice.toString(), kind: "SERVICE" });
          }
        }
      }
      const bookings = await tx.adSlotBooking.findMany({
        where: { adClientId: contract.adClientId, invoiceId: null, status: { in: ["CONFIRMED", "LIVE", "COMPLETED"] }, startsAt: { lte: to } },
        include: { slot: true },
      });
      for (const b of bookings) {
        lines.push({ description: `${b.slot.name}: ${b.startsAt.toISOString().slice(0, 10)} to ${b.endsAt.toISOString().slice(0, 10)}`, serviceCode: b.slot.type, quantity: "1", unitPrice: b.priceAed.toString(), kind: "AD_SPACE" });
      }
      for (const x of input.extraLines) lines.push({ ...x, serviceCode: null });
      if (lines.length === 0) throw new BadRequestException("Nothing to invoice for this period");

      const totals = calcDocument(lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, vatRate: 5 })));
      const signatory = await tx.user.findFirst({ where: { isSignatory: true, status: "ACTIVE" }, orderBy: { createdAt: "asc" } });
      const client = contract.adClient;
      const issueDate = new Date();
      const invoice = await tx.invoice.create({
        data: {
          number: await this.numbering.next("INV", tx, issueDate),
          type: "AGENCY_INVOICE",
          status: "ISSUED",
          adClientId: client.id,
          adContractId: contract.id,
          servicePeriod: input.includeContractItems ? input.period : null,
          issueDate,
          supplyDate: to < issueDate ? to : issueDate,
          dueDate: new Date(issueDate.getTime() + input.dueInDays * 86_400_000),
          subtotal: totals.net.toString(),
          vatAmount: totals.vat.toString(),
          total: totals.total.toString(),
          vatAmountAed: totals.vat.toString(),
          totalAed: totals.total.toString(),
          customerTrn: client.trn,
          billToSnapshot: { companyName: client.companyName, address: client.address, emirate: client.emirate, trn: client.trn, tradeLicenceNo: client.tradeLicenceNo },
          signatoryName: signatory?.fullName,
          signatoryTitle: signatory?.title,
          lines: {
            create: lines.map((l, i) => ({ serviceCode: l.serviceCode, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, vatCategory: "STANDARD", vatRate: "5", vatAmount: totals.lines[i].vat.toString(), lineTotal: totals.lines[i].net.toString() })),
          },
        },
        include: { lines: true },
      });
      if (bookings.length) await tx.adSlotBooking.updateMany({ where: { id: { in: bookings.map((b) => b.id) } }, data: { invoiceId: invoice.id } });

      const income = (kind: Line["kind"]) => sum(lines.map((l, i) => (l.kind === kind ? totals.lines[i].net : d(0))));
      const posting: PostingLine[] = [
        { account: ACC.RECEIVABLES, debit: totals.total, adClientId: client.id },
        { account: ACC.AGENCY_INCOME, credit: income("SERVICE"), adClientId: client.id },
        { account: ACC.AD_SPACE_INCOME, credit: income("AD_SPACE"), adClientId: client.id },
        { account: ACC.VAT_OUTPUT, credit: totals.vat, adClientId: client.id },
      ];
      await this.ledger.post(tx, { date: issueDate, source: "SALES_INVOICE", refType: "Invoice", refId: invoice.id, memo: `${invoice.number} ${client.companyName} agency services`, userId: me.id, lines: posting });
      await this.audit.log({ userId: me.id, action: "CREATE", entityType: "Invoice", entityId: invoice.id, after: invoice }, tx);
      await notifyClientUsers(tx, this.notifications, client.id, "New invoice from LUXORA", `${invoice.number}: AED ${totals.total.toFixed(2)}`, `/client/invoices/${invoice.id}`);
      return invoice;
    });
  }

  /** KPI snapshot for a client's month, saved as a report the client sees in the portal. */
  async buildReport(tx: Tx, input: { adClientId?: string; campaignId?: string; period: string; recommendations?: string }) {
    if (!input.adClientId && !input.campaignId) throw new BadRequestException("Choose a client or a campaign");
    const { from, to } = monthRange(input.period);
    const campaigns = await tx.campaign.findMany({
      where: { ...(input.campaignId ? { id: input.campaignId } : { adClientId: input.adClientId }), status: { notIn: ["DRAFT", "CANCELLED"] } },
      select: { id: true, code: true, name: true, status: true },
    });
    const rows = [];
    for (const c of campaigns) rows.push({ ...c, ...(await campaignPerformance(tx, c.id, { from, to })).totals });
    const totals = kpis({
      impressions: rows.reduce((a, r) => a + r.impressions, 0),
      clicks: rows.reduce((a, r) => a + r.clicks, 0),
      leads: rows.reduce((a, r) => a + r.leads, 0),
      conversions: rows.reduce((a, r) => a + r.conversions, 0),
      spend: sum(rows.map((r) => r.spendAed)),
      revenue: sum(rows.map((r) => r.revenueAed)),
    });
    const budgets = input.adClientId ? await tx.mediaBudget.findMany({ where: { adClientId: input.adClientId, isActive: true } }) : [];
    const summary = {
      period: input.period,
      totals,
      campaigns: rows,
      mediaBudgets: budgets.map((b) => ({ id: b.id, name: b.name, ...mapBudget(b) })),
      generatedAt: new Date().toISOString(),
    };
    const campaign = input.campaignId ? await tx.campaign.findUniqueOrThrow({ where: { id: input.campaignId } }) : null;
    return tx.clientReport.create({
      data: { adClientId: input.adClientId ?? campaign?.adClientId, campaignId: input.campaignId, period: input.period, status: "READY", summary: JSON.parse(JSON.stringify(summary)) as Prisma.InputJsonValue, recommendations: input.recommendations },
    });
  }

  /** Agency profit for a client: fees invoiced − (team time + direct costs). */
  async profitability(adClientId: string, range: { from?: Date; to?: Date }) {
    const date = range.from || range.to ? { gte: range.from, lte: range.to } : undefined;
    const [invoices, time, expenses] = await Promise.all([
      this.prisma.invoice.findMany({ where: { adClientId, type: "AGENCY_INVOICE", status: { notIn: ["VOID", "DRAFT"] }, issueDate: date }, include: { creditNotes: { where: { status: "ISSUED" } } } }),
      this.prisma.timeEntry.findMany({ where: { adClientId, date } }),
      this.prisma.expense.findMany({ where: { campaign: { adClientId }, date } }),
    ]);
    const revenue = sum(invoices.map((i) => d(i.subtotal.toString()).minus(sum(i.creditNotes.map((c) => c.subtotal.toString())))));
    const minutes = time.reduce((a, t) => a + t.minutes, 0);
    const timeCost = round2(sum(time.map((t) => d(t.hourlyCostAed.toString()).times(t.minutes).dividedBy(60))));
    const directCost = sum(expenses.map((e) => e.amount.toString()));
    const profit = revenue.minus(timeCost).minus(directCost);
    return {
      revenueAed: revenue.toFixed(2),
      hours: round2(minutes / 60).toFixed(2),
      teamCostAed: timeCost.toFixed(2),
      directCostAed: directCost.toFixed(2),
      profitAed: profit.toFixed(2),
      marginPct: revenue.isZero() ? null : round2(profit.dividedBy(revenue).times(100)).toFixed(2),
    };
  }
}

export function mapBudget(b: { toppedUpAed: Prisma.Decimal; spentAed: Prisma.Decimal; lowBalanceAlertAed: Prisma.Decimal; isApproved: boolean }) {
  const s = mediaBudgetStatus({ toppedUpAed: b.toppedUpAed.toString(), spentAed: b.spentAed.toString(), lowBalanceAlertAed: b.lowBalanceAlertAed.toString() });
  return { toppedUpAed: d(b.toppedUpAed.toString()).toFixed(2), spentAed: d(b.spentAed.toString()).toFixed(2), balanceAed: s.balance.toFixed(2), isLow: s.isLow, isApproved: b.isApproved };
}
