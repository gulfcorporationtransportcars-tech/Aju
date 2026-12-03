import { Controller, Get, Module, Query } from "@nestjs/common";
import { Prisma } from "@luxora/db";
import { d, daysUntil, Decimal, LICENSED_ACTIVITY_MODULES, monthRange, PERMISSIONS, round2 } from "@luxora/shared";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { invoiceBalance } from "../sales/crm.controller";

const DAY = 86_400_000;
const DUBAI = 4 * 3_600_000;
const money = (v: Decimal.Value) => round2(v).toFixed(2);
const sumOf = (xs: Decimal.Value[]) => xs.reduce<Decimal>((s, x) => s.plus(x), d(0));

/** Start of the Dubai calendar day that contains `at`. */
export const dubaiDayStart = (at: Date) => new Date(Math.floor((at.getTime() + DUBAI) / DAY) * DAY - DUBAI);
/** "2026-12" for the Dubai month that contains `at`. */
export const dubaiPeriod = (at: Date) => new Date(at.getTime() + DUBAI).toISOString().slice(0, 7);

const SALE_STATUSES = { notIn: ["VOID", "DRAFT"] } as Prisma.EnumInvoiceStatusFilter;
const OPEN_STATUSES = { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] } as Prisma.EnumInvoiceStatusFilter;
const netAed = (i: { totalAed: Prisma.Decimal; vatAmountAed: Prisma.Decimal }) => d(i.totalAed.toString()).minus(i.vatAmountAed.toString());

const Query_ = z.object({ asOf: z.coerce.date().optional() });

@Controller("dashboard")
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The Manager's one-screen daily view: sales, profit, cash, receivables, stock, ad spend vs
   * ROAS, approvals waiting for him, licence expiries and alerts. All amounts in AED,
   * days and months in Dubai time.
   */
  @Get("manager")
  @RequirePermissions(PERMISSIONS.DASHBOARD_MANAGER)
  async manager(@CurrentUser() me: AuthUser, @Query(zod(Query_)) q: z.infer<typeof Query_>) {
    const now = q.asOf ?? new Date();
    const today = dubaiDayStart(now);
    const period = dubaiPeriod(now);
    const month = monthRange(period);
    const lastMonth = monthRange(dubaiPeriod(new Date(month.from.getTime() - DAY)));
    const in90 = new Date(now.getTime() + 90 * DAY);

    const [monthInvoices, lastMonthInvoices, openInvoices, ledger, cash, unpaidBills, stockValue, lowStock, expiringBatches, campaigns, spend, attributions, pending, pendingCount, documents] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { status: SALE_STATUSES, issueDate: { gte: month.from, lte: now } },
        include: { customer: { select: { id: true, code: true, companyName: true, type: true, countryCode: true } }, adClient: { select: { id: true, code: true, companyName: true } }, lines: { include: { variant: { select: { product: { select: { brand: { select: { id: true, name: true } } } } } } } } },
      }),
      this.prisma.invoice.findMany({ where: { status: SALE_STATUSES, issueDate: { gte: lastMonth.from, lte: lastMonth.to } }, select: { totalAed: true, vatAmountAed: true } }),
      this.prisma.invoice.findMany({ where: { status: OPEN_STATUSES }, select: { total: true, amountPaid: true, amountCredited: true, exchangeRate: true, dueDate: true, issueDate: true } }),
      this.prisma.$queryRaw<{ code: string; type: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[]>`
        SELECT a.code, a.type::text AS type, COALESCE(SUM(l.debit), 0) AS debit, COALESCE(SUM(l.credit), 0) AS credit
        FROM "JournalLine" l JOIN "Account" a ON a.id = l."accountId" JOIN "JournalEntry" e ON e.id = l."journalEntryId"
        WHERE e.date >= ${month.from} AND e.date <= ${now} AND a.type IN ('INCOME', 'EXPENSE')
        GROUP BY a.code, a.type`,
      this.prisma.$queryRaw<{ code: string; name: string; balance: Prisma.Decimal }[]>`
        SELECT a.code, a.name, COALESCE(SUM(l.debit - l.credit), 0) AS balance
        FROM "Account" a LEFT JOIN "JournalLine" l ON l."accountId" = a.id
        LEFT JOIN "JournalEntry" e ON e.id = l."journalEntryId"
        WHERE a.code LIKE '10%' AND a."isActive" = true AND (e.id IS NULL OR e.date <= ${now})
        GROUP BY a.code, a.name ORDER BY a.code`,
      this.prisma.supplierBill.findMany({ where: { status: { in: ["UNPAID", "PARTIALLY_PAID"] } }, select: { total: true, amountPaid: true, exchangeRate: true } }),
      this.prisma.$queryRaw<{ value: Prisma.Decimal | null }[]>`
        SELECT SUM(s."onHand" * b."unitCostAed") AS value FROM "StockLevel" s JOIN "Batch" b ON b.id = s."batchId"`,
      this.prisma.$queryRaw<{ id: string; sku: string; onHand: bigint; reorderLevel: number }[]>`
        SELECT v.id, v.sku, COALESCE(SUM(s."onHand"), 0) AS "onHand", v."reorderLevel"
        FROM "ProductVariant" v LEFT JOIN "StockLevel" s ON s."variantId" = v.id
        WHERE v."isActive" = true AND v."reorderLevel" > 0
        GROUP BY v.id HAVING COALESCE(SUM(s."onHand"), 0) <= v."reorderLevel"
        ORDER BY COALESCE(SUM(s."onHand"), 0) ASC LIMIT 50`,
      this.prisma.batch.findMany({
        where: { expiresOn: { lte: in90 }, stockLevels: { some: { onHand: { gt: 0 } } } },
        select: { id: true, batchNo: true, expiresOn: true, variant: { select: { sku: true } }, stockLevels: { select: { onHand: true } } },
        orderBy: { expiresOn: "asc" },
        take: 20,
      }),
      this.prisma.campaign.findMany({ where: { status: { in: ["LIVE", "PAUSED", "APPROVED"] } }, select: { id: true, code: true, name: true, status: true, ownerType: true, budgetAed: true, spentAed: true, endDate: true } }),
      this.prisma.adSpendEntry.findMany({ where: { date: { gte: month.from, lte: now }, campaign: { ownerType: "IN_HOUSE" } }, select: { amountAed: true } }),
      this.prisma.campaignAttribution.findMany({ where: { createdAt: { gte: month.from, lte: now }, campaign: { ownerType: "IN_HOUSE" } }, select: { revenueAed: true } }),
      this.prisma.approvalRequest.findMany({ where: { assignedToId: me.id, status: "PENDING" }, include: { requestedBy: { select: { fullName: true } } }, orderBy: { createdAt: "asc" }, take: 6 }),
      this.prisma.approvalRequest.count({ where: { assignedToId: me.id, status: "PENDING" } }),
      this.prisma.document.findMany({ where: { expiresOn: { not: null, lte: in90 } }, select: { id: true, type: true, title: true, number: true, expiresOn: true, isCompanyDoc: true, fileUrl: true }, orderBy: { expiresOn: "asc" }, take: 20 }),
    ]);

    // ---- Sales ----
    const todayInvoices = monthInvoices.filter((i) => i.issueDate >= today);
    const monthSales = sumOf(monthInvoices.map(netAed));
    const lastMonthSales = sumOf(lastMonthInvoices.map(netAed));

    // ---- Profit (from the ledger, so it matches the accounts) ----
    const income = sumOf(ledger.filter((r) => r.type === "INCOME").map((r) => d(r.credit.toString()).minus(r.debit.toString())));
    const expense = sumOf(ledger.filter((r) => r.type === "EXPENSE").map((r) => d(r.debit.toString()).minus(r.credit.toString())));
    const goodsRevenue = sumOf(ledger.filter((r) => r.type === "INCOME" && (r.code.startsWith("40") || r.code === "4900")).map((r) => d(r.credit.toString()).minus(r.debit.toString())));
    const cogs = sumOf(ledger.filter((r) => r.type === "EXPENSE" && r.code.startsWith("5")).map((r) => d(r.debit.toString()).minus(r.credit.toString())));

    // ---- Receivables / payables ----
    const receivables = openInvoices.map((i) => ({ due: i.dueDate ?? i.issueDate, aed: invoiceBalance(i).times(i.exchangeRate.toString()) })).filter((r) => r.aed.greaterThan(0));
    const overdue = receivables.filter((r) => r.due < today);
    const payables = sumOf(unpaidBills.map((b) => d(b.total.toString()).minus(b.amountPaid.toString()).times(b.exchangeRate.toString())));

    // ---- Breakdowns for the charts (this month, net of VAT) ----
    const group = <K extends string>(rows: { key: K; label: string; aed: Decimal }[], top = 8) => {
      const m = new Map<string, { key: string; label: string; aed: Decimal }>();
      for (const r of rows) {
        const cur = m.get(r.key) ?? { key: r.key, label: r.label, aed: d(0) };
        cur.aed = cur.aed.plus(r.aed);
        m.set(r.key, cur);
      }
      return [...m.values()].sort((a, b) => b.aed.comparedTo(a.aed)).slice(0, top).map((r) => ({ key: r.key, label: r.label, amountAed: money(r.aed) }));
    };
    const byBrand = group(
      monthInvoices.flatMap((i) =>
        i.lines.filter((l) => l.variant).map((l) => {
          const lineNet = d(l.lineTotal.toString()).times(i.exchangeRate.toString()); // line totals are before VAT
          const brand = l.variant!.product.brand;
          return { key: brand.id, label: brand.name, aed: lineNet };
        }),
      ),
    );
    const byCustomerType = group(monthInvoices.map((i) => ({ key: i.customer?.type ?? (i.adClient ? "AD_CLIENT" : "RETAIL"), label: i.customer?.type ?? (i.adClient ? "AD_CLIENT" : "RETAIL"), aed: netAed(i) })));
    const byCountry = group(monthInvoices.map((i) => ({ key: i.customer?.countryCode ?? "AE", label: i.customer?.countryCode ?? "AE", aed: netAed(i) })));
    const topCustomers = group(
      monthInvoices.filter((i) => i.customer || i.adClient).map((i) => {
        const p = (i.customer ?? i.adClient)!;
        return { key: p.id, label: p.companyName, aed: netAed(i) };
      }),
      5,
    );

    // ---- Advertising (LUXORA's own campaigns) ----
    const adSpend = sumOf(spend.map((s) => s.amountAed.toString()));
    const adRevenue = sumOf(attributions.map((a) => a.revenueAed.toString()));
    const live = campaigns.filter((c) => c.status === "LIVE");
    const nearBudget = campaigns
      .filter((c) => d(c.budgetAed.toString()).greaterThan(0) && d(c.spentAed.toString()).dividedBy(c.budgetAed.toString()).greaterThanOrEqualTo(0.9))
      .map((c) => ({ id: c.id, code: c.code, name: c.name, budgetAed: money(c.budgetAed.toString()), spentAed: money(c.spentAed.toString()), usedPct: d(c.spentAed.toString()).dividedBy(c.budgetAed.toString()).times(100).toFixed(0) }));

    // ---- Documents ----
    const docs = documents.map((doc) => {
      const left = daysUntil(doc.expiresOn!, now);
      return { ...doc, daysLeft: left, state: left < 0 ? "EXPIRED" : left <= 30 ? "EXPIRING" : "DUE_SOON", fileMissing: doc.fileUrl === "pending-upload", fileUrl: undefined };
    });

    // ---- Alerts, most urgent first ----
    // `text` is the English sentence; `kind` + `params` let the screens phrase it in Arabic too
    const alerts: { level: "danger" | "warning" | "info"; kind: string; text: string; link: string; params: Record<string, string | number> }[] = [];
    for (const doc of docs.filter((x) => x.isCompanyDoc && x.daysLeft <= 30)) {
      alerts.push({ level: doc.daysLeft < 0 ? "danger" : "warning", kind: doc.daysLeft < 0 ? "DOCUMENT_EXPIRED" : "DOCUMENT_EXPIRING", text: doc.daysLeft < 0 ? `${doc.title} expired ${-doc.daysLeft} days ago` : `${doc.title} expires in ${doc.daysLeft} days`, link: `/company/documents/${doc.id}`, params: { title: doc.title, days: Math.abs(doc.daysLeft) } });
    }
    if (overdue.length) alerts.push({ level: "danger", kind: "OVERDUE_INVOICES", text: `${overdue.length} overdue invoice(s), AED ${money(sumOf(overdue.map((o) => o.aed)))}`, link: "/finance/receivables", params: { count: overdue.length, amountAed: money(sumOf(overdue.map((o) => o.aed))) } });
    if (lowStock.length) alerts.push({ level: "warning", kind: "LOW_STOCK", text: `${lowStock.length} item(s) at or below reorder level`, link: "/inventory?lowStock=1", params: { count: lowStock.length } });
    if (expiringBatches.length) alerts.push({ level: "warning", kind: "EXPIRING_BATCHES", text: `${expiringBatches.length} batch(es) expire within 90 days`, link: "/inventory/expiring", params: { count: expiringBatches.length } });
    for (const c of nearBudget) alerts.push({ level: Number(c.usedPct) >= 100 ? "danger" : "warning", kind: "CAMPAIGN_BUDGET", text: `${c.code} ${c.name} has used ${c.usedPct}% of its budget`, link: `/marketing/campaigns/${c.id}`, params: { name: `${c.code} ${c.name}`, pct: Number(c.usedPct) } });

    return {
      asOf: now,
      period,
      sales: {
        todayAed: money(sumOf(todayInvoices.map(netAed))),
        invoicesToday: todayInvoices.length,
        monthAed: money(monthSales),
        lastMonthAed: money(lastMonthSales),
        changePct: lastMonthSales.isZero() ? null : monthSales.minus(lastMonthSales).dividedBy(lastMonthSales).times(100).toFixed(1),
      },
      profit: { grossProfitOnGoodsAed: money(goodsRevenue.minus(cogs)), netProfitAed: money(income.minus(expense)), incomeAed: money(income), expensesAed: money(expense) },
      cash: { totalAed: money(sumOf(cash.map((c) => c.balance.toString()))), accounts: cash.map((c) => ({ code: c.code, name: c.name, balanceAed: money(c.balance.toString()) })) },
      receivables: { totalAed: money(sumOf(receivables.map((r) => r.aed))), overdueAed: money(sumOf(overdue.map((r) => r.aed))), overdueCount: overdue.length },
      payables: { totalAed: money(payables) },
      stock: {
        valueAed: money(stockValue[0]?.value?.toString() ?? 0),
        lowStockCount: lowStock.length,
        lowStock: lowStock.slice(0, 10).map((v) => ({ variantId: v.id, sku: v.sku, onHand: Number(v.onHand), reorderLevel: v.reorderLevel })),
        expiringBatches: expiringBatches.map((b) => ({ batchId: b.id, batchNo: b.batchNo, sku: b.variant.sku, expiresOn: b.expiresOn, daysLeft: daysUntil(b.expiresOn!, now), onHand: b.stockLevels.reduce((a, s) => a + s.onHand, 0) })),
      },
      advertising: {
        liveCampaigns: live.length,
        liveInHouse: live.filter((c) => c.ownerType === "IN_HOUSE").length,
        liveForClients: live.filter((c) => c.ownerType === "AGENCY_CLIENT").length,
        monthSpendAed: money(adSpend),
        monthRevenueAed: money(adRevenue),
        roas: adSpend.isZero() ? null : adRevenue.dividedBy(adSpend).toFixed(2),
        nearBudget,
      },
      approvals: {
        pendingCount,
        items: pending.map((a) => ({ id: a.id, type: a.type, title: a.title, amountAed: a.amountAed ? money(a.amountAed.toString()) : null, requestedBy: a.requestedBy?.fullName ?? null, createdAt: a.createdAt })),
      },
      documents: docs,
      charts: { byBrand, byCustomerType, byCountry, topCustomers },
      alerts,
      licensedActivities: LICENSED_ACTIVITY_MODULES,
    };
  }
}

@Module({ controllers: [DashboardController] })
export class DashboardModule {}
