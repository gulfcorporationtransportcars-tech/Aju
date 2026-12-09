import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { staffUsers } from "@/lib/options";

interface Budget {
  id: string;
  name: string;
  isApproved: boolean;
  isActive: boolean;
  toppedUpAed: string;
  spentAed: string;
  balanceAed: string;
  isLow: boolean;
}
interface ClientDetail {
  id: string;
  code: string;
  companyName: string;
  industry: string | null;
  status: string;
  trn: string | null;
  tradeLicenceNo: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  emirate: string | null;
  address: string | null;
  notes: string | null;
  accountManagerId: string | null;
  contracts: { id: string; number: string; status: string; billingModel: string; monthlyFeeAed: string | null; startDate: string | null; endDate: string | null; signedByClientAt: string | null; signedByLuxoraAt: string | null }[];
  proposals: { id: string; number: string; status: string; total: string; createdAt: string }[];
  campaigns: { id: string; code: string; name: string; status: string; budgetAed: string; spentAed: string }[];
  mediaBudgets: Budget[];
  portalUsers: { id: string; email: string; fullName: string; status: string }[];
  outstandingAed: string;
  profitability: { revenueAed: string; hours: string; teamCostAed: string; directCostAed: string; profitAed: string; marginPct: string };
}

export default async function AdClientPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const ta = await getTranslations("agency");
  const c = await loadOr404(locale, () => api<ClientDetail>(`/agency/clients/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "agency:manage");
  const billing = hasPermission(me.permissions, "finance:manage");
  const fmt = (v: string | null) => aed(v ?? 0, locale, { decimals: 0 });
  const p = c.profitability;
  const users = manage ? await staffUsers() : [];
  return (
    <>
      <BackLink href="/agency" />
      <PageTitle
        title={c.companyName}
        subtitle={`${c.code}${c.industry ? ` · ${c.industry}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Status value={c.status} />
            {manage && (
              <Link href={`/agency/proposals/new?adClientId=${c.id}`} className="rounded-md bg-noir px-3 py-2 text-sm text-gold">
                + {ta("newProposal")}
              </Link>
            )}
          </div>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={ta("revenue")} value={fmt(p.revenueAed)} note={ta("revenueNote")} />
        <Kpi label={ta("teamCost")} value={fmt(p.teamCostAed)} note={ta("hours", { hours: p.hours })} />
        <Kpi label={ta("profit")} value={fmt(p.profitAed)} note={`${p.marginPct}%`} tone={Number(p.profitAed) >= 0 ? "good" : "danger"} />
        <Kpi label={ta("owes")} value={fmt(c.outstandingAed)} tone={Number(c.outstandingAed) > 0 ? "warning" : "good"} />
      </div>

      <Card title={ta("contracts")} subtitle={ta("contractsHelp")}>
        <DataTable
          rows={c.contracts}
          empty="—"
          columns={[
            { key: "number", render: (x) => <span dir="ltr">{x.number}</span> },
            { key: "billingModel", render: (x) => <EnumText value={x.billingModel} /> },
            { key: "monthlyFeeAed", align: "end", render: (x) => (x.monthlyFeeAed ? fmt(x.monthlyFeeAed) : "—") },
            { key: "signatures", render: (x) => `${x.signedByClientAt ? `✓ ${ta("client")}` : `… ${ta("client")}`} · ${x.signedByLuxoraAt ? "✓ LUXORA" : "… LUXORA"}` },
            { key: "status", render: (x) => <Status value={x.status} /> },
            {
              key: "actions",
              render: (x) =>
                (
                  <span className="flex flex-wrap gap-2">
                    <a href={`/api/files/pdf/contract/${x.id}?lang=${locale}`} className="rounded-md border border-line px-3 py-1.5 text-xs hover:border-gold-deep">PDF</a>
                    {manage && !x.signedByLuxoraAt && x.status === "DRAFT" && <ActionButton action="contractSign" id={x.id} />}
                    {manage && x.status === "ACTIVE" && <ActionButton action="contractEnd" id={x.id} />}
                  </span>
                ),
            },
          ]}
        />
        {billing &&
          c.contracts
            .filter((x) => x.status === "ACTIVE")
            .map((x) => (
              <details key={x.id} className="mt-3 rounded-lg border border-line p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {ta("monthlyInvoice")} · <span dir="ltr">{x.number}</span>
                </summary>
                <p className="mt-2 text-xs text-muted">{ta("monthlyInvoiceHelp")}</p>
                <div className="mt-3">
                  <Form form="contractInvoice" id={x.id} defaults={{ includeContractItems: true, dueInDays: 15, period: new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 7) }} columns={3} />
                </div>
              </details>
            ))}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={ta("budgets")} subtitle={ta("budgetsHelp")}>
          <DataTable
            rows={c.mediaBudgets}
            href={(b) => `/agency/budgets/${b.id}`}
            empty="—"
            columns={[
              { key: "name" },
              { key: "balanceAed", align: "end", render: (b) => <span className={b.isLow ? "font-semibold text-danger" : ""}>{fmt(b.balanceAed)}</span> },
              { key: "spentAed", align: "end", render: (b) => fmt(b.spentAed) },
              { key: "status", render: (b) => <Status value={!b.isActive ? "INACTIVE" : b.isApproved ? "APPROVED" : "PENDING_APPROVAL"} /> },
            ]}
          />
          {manage && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-gold-ink">+ {ta("newBudget")}</summary>
              <div className="mt-3">
                <Form form="budgetCreate" options={{ contracts: c.contracts.filter((x) => x.status !== "TERMINATED").map((x) => ({ value: x.id, label: x.number })) }} defaults={{ adClientId: c.id, lowBalanceAlertAed: "500" }} columns={2} compact />
              </div>
            </details>
          )}
        </Card>
        <Card title={ta("proposals")}>
          <DataTable rows={c.proposals} href={(x) => `/agency/proposals/${x.id}`} empty="—" columns={[{ key: "number" }, { key: "createdAt", render: (x) => date(x.createdAt, locale) }, { key: "total", align: "end", render: (x) => fmt(x.total) }, { key: "status", render: (x) => <Status value={x.status} /> }]} />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={ta("campaigns")} action={manage ? <Link href="/marketing/campaigns/new" className="text-xs text-gold-ink hover:underline">+ {ta("newCampaign")}</Link> : undefined}>
          <DataTable rows={c.campaigns} href={(x) => `/marketing/campaigns/${x.id}`} empty="—" columns={[{ key: "name" }, { key: "spentAed", align: "end", render: (x) => `${fmt(x.spentAed)} / ${fmt(x.budgetAed)}` }, { key: "status", render: (x) => <Status value={x.status} /> }]} />
        </Card>
        <Card title={ta("portalLogins")} subtitle={ta("portalLoginsHelp")}>
          <DataTable rows={c.portalUsers} empty="—" columns={[{ key: "fullName" }, { key: "email", render: (u) => <span dir="ltr">{u.email}</span> }, { key: "status", render: (u) => <Status value={u.status} /> }]} />
          {hasPermission(me.permissions, "user:manage") && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-gold-ink">+ {ta("newLogin")}</summary>
              <div className="mt-3">
                <Form form="clientPortalUser" defaults={{ adClientId: c.id, locale: "EN" }} columns={2} compact />
              </div>
            </details>
          )}
        </Card>
      </div>

      <Card title={ta("details")} className="mt-4">
        <Details columns={4} items={[["contactName", c.contactName], ["phone", c.phone], ["email", c.email], ["trn", c.trn], ["emirate", c.emirate], ["address", c.address], ["notes", c.notes]]} />
        {manage && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-gold-ink">{ta("editClient")}</summary>
            <div className="mt-3">
              <Form form="adClientEdit" id={c.id} defaults={c as unknown as Record<string, unknown>} options={{ staffUsers: users }} columns={3} />
            </div>
          </details>
        )}
      </Card>
    </>
  );
}
