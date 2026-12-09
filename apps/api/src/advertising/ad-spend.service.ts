import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Channel } from "@luxora/db";
import { d, mediaBudgetStatus } from "@luxora/shared";
import { Tx } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { NotificationsService } from "../core/notifications/notifications.service";
import { ACC } from "../finance/ledger/accounts";
import { LedgerService } from "../finance/ledger/ledger.service";

export interface AdSpendInput {
  campaignId: string;
  channel: Channel;
  date: Date;
  amountAed: string;
  mediaBudgetId?: string;
  bankAccountId?: string; // card / bank the platform charged; defaults to the main bank account
  source?: string;
  reference?: string;
}

/** Users who should hear about money alerts: the signatory Manager(s). */
export async function managerIds(tx: Tx): Promise<string[]> {
  const users = await tx.user.findMany({ where: { isSignatory: true, status: "ACTIVE", type: "STAFF" }, select: { id: true } });
  return users.map((u) => u.id);
}

/**
 * Records money spent on ads (Meta, Google, TikTok, influencer fees...).
 *
 * In-house campaign:  Dr 6000 Advertising (tagged with the campaign)  Cr bank
 * Agency campaign:    Dr 2150 Client media funds (the client's money)  Cr bank
 *                     and the client's media budget goes down. Spending more than the
 *                     budget holds is refused.
 */
@Injectable()
export class AdSpendService {
  constructor(
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async record(tx: Tx, input: AdSpendInput, userId: string) {
    const amount = d(input.amountAed);
    if (amount.lessThanOrEqualTo(0)) throw new BadRequestException("Amount must be positive");

    const campaign = await tx.campaign.findUnique({ where: { id: input.campaignId } });
    if (!campaign) throw new NotFoundException("Campaign not found");
    if (["DRAFT", "COMPLIANCE_CHECK", "PENDING_APPROVAL", "CANCELLED"].includes(campaign.status)) {
      throw new ConflictException(`Ad spend can only be recorded once the campaign is approved (it is ${campaign.status})`);
    }

    const bank = input.bankAccountId
      ? await tx.bankAccount.findUniqueOrThrow({ where: { id: input.bankAccountId }, include: { account: true } })
      : await tx.bankAccount.findFirst({ where: { isActive: true }, include: { account: true }, orderBy: { account: { code: "asc" } } });
    if (!bank) throw new BadRequestException("Add a bank account first");

    const isAgency = campaign.ownerType === "AGENCY_CLIENT";
    let mediaBudgetId: string | null = null;
    if (isAgency) {
      // Lock the budget row so two spends can't both use the last dirhams
      const budgetId =
        input.mediaBudgetId ??
        (await tx.mediaBudget.findFirst({ where: { adClientId: campaign.adClientId!, isActive: true, isApproved: true }, orderBy: { createdAt: "asc" } }))?.id;
      if (!budgetId) throw new BadRequestException("This client has no approved media budget");
      await tx.$queryRaw`SELECT id FROM "MediaBudget" WHERE id = ${budgetId} FOR UPDATE`;
      const budget = await tx.mediaBudget.findUniqueOrThrow({ where: { id: budgetId } });
      if (budget.adClientId !== campaign.adClientId) throw new BadRequestException("That media budget belongs to another client");
      if (!budget.isApproved) throw new ConflictException("The media budget is waiting for the Manager's approval");
      if (!budget.isActive) throw new ConflictException("The media budget is closed");
      const { balance } = mediaBudgetStatus({ toppedUpAed: budget.toppedUpAed.toString(), spentAed: budget.spentAed.toString(), lowBalanceAlertAed: 0 });
      if (amount.greaterThan(balance)) {
        throw new ConflictException({ message: `The client's media budget has only AED ${balance.toFixed(2)} left. Ask the client to top up first.`, balanceAed: balance.toFixed(2) });
      }
      mediaBudgetId = budget.id;
    } else if (input.mediaBudgetId) {
      throw new BadRequestException("Media budgets are only for agency client campaigns");
    }

    const entry = await tx.adSpendEntry.create({
      data: {
        campaignId: campaign.id,
        mediaBudgetId,
        channel: input.channel,
        date: input.date,
        amountAed: amount.toString(),
        source: input.source ?? "MANUAL",
        reference: input.reference,
        isRecharged: isAgency,
      },
    });
    const updated = await tx.campaign.update({ where: { id: campaign.id }, data: { spentAed: { increment: amount.toString() } } });

    await this.ledger.post(tx, {
      date: input.date,
      source: "AD_SPEND",
      refType: "AdSpendEntry",
      refId: entry.id,
      memo: `${campaign.code} ${input.channel} ad spend${input.reference ? ` (${input.reference})` : ""}`,
      userId,
      lines: [
        { account: isAgency ? ACC.CLIENT_MEDIA_FUNDS : ACC.ADVERTISING, debit: amount, campaignId: campaign.id, adClientId: campaign.adClientId },
        { account: bank.account.code, credit: amount, campaignId: campaign.id, adClientId: campaign.adClientId },
      ],
    });

    if (mediaBudgetId) {
      const budget = await tx.mediaBudget.update({ where: { id: mediaBudgetId }, data: { spentAed: { increment: amount.toString() } } });
      const status = mediaBudgetStatus({ toppedUpAed: budget.toppedUpAed.toString(), spentAed: budget.spentAed.toString(), lowBalanceAlertAed: budget.lowBalanceAlertAed.toString() });
      if (status.isLow) {
        const client = await tx.adClient.findUniqueOrThrow({ where: { id: budget.adClientId } });
        const who = new Set([...(await managerIds(tx)), ...(client.accountManagerId ? [client.accountManagerId] : [])]);
        for (const userId of who) {
          await this.notifications.notify({ userId, title: "Client media budget is low", body: `${client.companyName}: ${budget.name} has AED ${status.balance.toFixed(2)} left`, link: `/agency/media-budgets/${budget.id}`, channels: ["IN_APP", "EMAIL"] }, tx);
        }
      }
    }

    if (d(updated.budgetAed.toString()).greaterThan(0) && d(updated.spentAed.toString()).greaterThan(updated.budgetAed.toString())) {
      for (const id of await managerIds(tx)) {
        await this.notifications.notify({ userId: id, title: "Campaign over budget", body: `${updated.code} ${updated.name}: spent AED ${d(updated.spentAed.toString()).toFixed(2)} of AED ${d(updated.budgetAed.toString()).toFixed(2)}`, link: `/marketing/campaigns/${updated.id}` }, tx);
      }
    }

    await this.audit.log({ userId, action: "CREATE", entityType: "AdSpendEntry", entityId: entry.id, after: entry }, tx);
    return entry;
  }
}
