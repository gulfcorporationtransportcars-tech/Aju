import { hasPermission, PERMISSIONS } from "@luxora/shared/dist/permissions";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BarList } from "@/components/BarList";
import { Card, Empty, Kpi, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date, dateTime, number } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import type { Approval, ManagerDashboard, Notification, Page } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "nav" });
  return { title: t("dashboard") };
}

export default async function DashboardPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const me = await requireStaff(locale);
  return hasPermission(me.permissions, PERMISSIONS.DASHBOARD_MANAGER) ? <ManagerView locale={locale} name={me.fullName} /> : <StaffView locale={locale} name={me.fullName} canApprove={hasPermission(me.permissions, PERMISSIONS.APPROVAL_READ)} />;
}

async function ManagerView({ locale, name }: { locale: string; name: string }) {
  const t = await getTranslations("dashboard");
  const tt = await getTranslations("approvals.type");
  const tc = await getTranslations("common");
  const tct = await getTranslations("customerType");
  const tm = await getTranslations("modules");
  const ta = await getTranslations("alert");
  const d = await load(locale, () => api<ManagerDashboard>("/dashboard/manager"));
  const regions = new Intl.DisplayNames([locale === "ar" ? "ar" : "en"], { type: "region" });
  const change = d.sales.changePct === null ? null : Number(d.sales.changePct);
  const days = (n: number) => tc("days", { count: Math.abs(n) });
  const chartLabels = { tableLabel: t("showTable"), amountLabel: t("amount"), shareLabel: t("share") };

  return (
    <>
      <PageTitle title={t("greeting", { name: name.split(" ")[0] })} subtitle={t("managerSubtitle", { date: date(d.asOf, locale, "long") })} />

      {/* Alerts first: the things that can cost money or the licence if missed */}
      {d.alerts.length > 0 && (
        <Card title={t("alerts")} className="mb-6">
          <ul className="divide-y divide-line">
            {d.alerts.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex items-center gap-2 text-sm">
                  <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold ${a.level === "danger" ? "bg-danger-bg text-danger" : "bg-warning-bg text-warning"}`}>
                    {a.level === "danger" ? "!" : "◷"}
                  </span>
                  {ta.has(a.kind) ? ta(a.kind, { ...a.params, amount: a.params.amountAed ? aed(a.params.amountAed, locale) : "" }) : a.text}
                </span>
                <Link href={a.link} className="text-xs text-gold-ink underline-offset-4 hover:underline">
                  {tc("viewAll")}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label={t("salesToday")} value={aed(d.sales.todayAed, locale, { decimals: 0 })} note={t("invoicesToday", { count: d.sales.invoicesToday })} />
        <Kpi
          label={t("salesMonth")}
          value={aed(d.sales.monthAed, locale, { decimals: 0 })}
          note={change === null ? t("noLastMonth") : t("vsLastMonth", { change: `${change > 0 ? "+" : ""}${number(change, locale)}` })}
          tone={change === null ? "neutral" : change >= 0 ? "good" : "warning"}
        />
        <Kpi label={t("grossProfit")} value={aed(d.profit.grossProfitOnGoodsAed, locale, { decimals: 0 })} note={t("netProfit", { amount: aed(d.profit.netProfitAed, locale, { decimals: 0 }) })} tone={Number(d.profit.netProfitAed) >= 0 ? "neutral" : "danger"} />
        <Kpi label={t("cash")} value={aed(d.cash.totalAed, locale, { decimals: 0 })} note={t("payables", { amount: aed(d.payables.totalAed, locale, { decimals: 0 }) })} />
        <Kpi
          label={t("receivables")}
          value={aed(d.receivables.totalAed, locale, { decimals: 0 })}
          note={d.receivables.overdueCount ? t("overdue", { amount: aed(d.receivables.overdueAed, locale, { decimals: 0 }) }) : t("nothingOverdue")}
          tone={d.receivables.overdueCount ? "danger" : "good"}
          href="/finance"
        />
        <Kpi label={t("stockValue")} value={aed(d.stock.valueAed, locale, { decimals: 0 })} note={t("lowStock", { count: d.stock.lowStockCount })} tone={d.stock.lowStockCount ? "warning" : "good"} href="/inventory" />
        <Kpi label={t("adSpend")} value={aed(d.advertising.monthSpendAed, locale, { decimals: 0 })} note={d.advertising.roas ? t("roas", { roas: d.advertising.roas }) : t("noRoas")} tone={d.advertising.roas && Number(d.advertising.roas) < 1 ? "warning" : "neutral"} href="/marketing/campaigns" />
        <Kpi label={t("liveCampaignsLabel")} value={number(d.advertising.liveCampaigns, locale)} note={t("campaignSplit", { inHouse: d.advertising.liveInHouse, clients: d.advertising.liveForClients })} href="/marketing/campaigns" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card
          title={t("waitingForYou")}
          action={
            <Link href="/approvals" className="text-xs text-gold-ink underline-offset-4 hover:underline">
              {tc("viewAll")} ({d.approvals.pendingCount})
            </Link>
          }
        >
          {d.approvals.items.length === 0 ? (
            <Empty>{t("nothingWaiting")}</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {d.approvals.items.map((a) => (
                <li key={a.id}>
                  <Link href={`/approvals/${a.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:bg-ivory">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{a.title}</span>
                      <span className="block text-xs text-muted">
                        {tt.has(a.type) ? tt(a.type) : a.type}
                        {a.requestedBy ? ` · ${t("requestedBy", { name: a.requestedBy })}` : ""} · {dateTime(a.createdAt, locale)}
                      </span>
                    </span>
                    {a.amountAed && <span className="shrink-0 text-sm tabular-nums">{aed(a.amountAed, locale, { decimals: 0 })}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t("documents")} action={<Link href="/company/documents" className="text-xs text-gold-ink underline-offset-4 hover:underline">{tc("viewAll")}</Link>}>
          {d.documents.length === 0 ? (
            <Empty>{tc("none")}</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {d.documents.map((doc) => (
                <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{doc.title}</span>
                    <span className="block text-xs text-muted">
                      {doc.number ? `${doc.number} · ` : ""}
                      {date(doc.expiresOn, locale)}
                      {doc.fileMissing ? ` · ${t("fileMissing")}` : ""}
                    </span>
                  </span>
                  <StatusPill tone={doc.state === "EXPIRED" ? "danger" : doc.state === "EXPIRING" ? "warning" : "neutral"} label={doc.daysLeft < 0 ? t("expired", { days: days(doc.daysLeft) }) : t("expiresIn", { days: days(doc.daysLeft) })} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {(
          [
            ["salesByBrand", d.charts.byBrand, undefined],
            ["salesByCustomerType", d.charts.byCustomerType, (r: { key: string; label: string }) => (tct.has(r.key) ? tct(r.key) : r.label)],
            ["salesByCountry", d.charts.byCountry, (r: { key: string }) => regions.of(r.key) ?? r.key],
            ["topCustomers", d.charts.topCustomers, undefined],
          ] as const
        ).map(([key, rows, labelOf]) => (
          <Card key={key} title={t(key)} subtitle={t("thisMonthNet")}>
            {rows.length === 0 ? <Empty>{t("noSales")}</Empty> : <BarList rows={[...rows]} locale={locale} labelOf={labelOf} caption={t(key)} {...chartLabels} />}
          </Card>
        ))}
      </div>

      <Card title={t("licensedActivities")} subtitle={t("licence")} className="mt-6">
        <ul className="grid gap-x-6 gap-y-3 md:grid-cols-2">
          {d.licensedActivities.map((a) => (
            <li key={a.activity} className="text-sm">
              <p>{locale === "ar" ? a.activityAr : a.activity}</p>
              <p className="mt-1 flex flex-wrap gap-1">
                {a.modules.map((m) => (
                  <span key={m} className="rounded border border-line bg-ivory px-1.5 py-0.5 text-xs text-muted">
                    {tm.has(m) ? tm(m) : m}
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

/** Everyone else: their own requests and latest notifications. */
async function StaffView({ locale, name, canApprove }: { locale: string; name: string; canApprove: boolean }) {
  const t = await getTranslations("dashboard");
  const tt = await getTranslations("approvals.type");
  const tn = await getTranslations("notifications");
  const [requests, notes] = await load(locale, () =>
    Promise.all([
      canApprove ? api<Page<Approval>>("/approvals", { query: { scope: "requested", status: "PENDING", pageSize: 10 } }) : Promise.resolve({ items: [], total: 0, page: 1, pageSize: 10 } as Page<Approval>),
      api<Page<Notification>>("/notifications", { query: { unread: true, pageSize: 8 } }),
    ]),
  );
  return (
    <>
      <PageTitle title={t("greeting", { name: name.split(" ")[0] })} subtitle={t("staffSubtitle", { date: date(new Date(), locale, "long") })} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t("myRequests")}>
          {requests.items.length === 0 ? (
            <Empty>{t("noRequests")}</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {requests.items.map((a) => (
                <li key={a.id}>
                  <Link href={`/approvals/${a.id}`} className="block py-2.5 hover:bg-ivory">
                    <span className="block text-sm font-medium">{a.title}</span>
                    <span className="block text-xs text-muted">
                      {tt.has(a.type) ? tt(a.type) : a.type} · {dateTime(a.createdAt, locale)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t("unreadNotifications")}>
          {notes.items.length === 0 ? (
            <Empty>{tn("empty")}</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {notes.items.map((n) => (
                <li key={n.id} className="py-2.5">
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="text-xs text-muted">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
