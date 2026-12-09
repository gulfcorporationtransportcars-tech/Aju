import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, EnumText, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { bankAccounts } from "@/lib/options";

interface Budget {
  id: string;
  adClientId: string;
  name: string;
  isApproved: boolean;
  isActive: boolean;
  toppedUpAed: string;
  spentAed: string;
  balanceAed: string;
  isLow: boolean;
  topUps: { id: string; amountAed: string; note: string | null; createdAt: string }[];
  spends: { id: string; date: string; channel: string; amountAed: string; reference: string | null; campaign: { code: string; name: string } }[];
}

/** The client's own ad money: what they paid in, what was spent on their ads, and what is left. */
export default async function BudgetPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const ta = await getTranslations("agency");
  const b = await loadOr404(locale, () => api<Budget>(`/agency/media-budgets/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "agency:manage");
  const banks = manage ? await bankAccounts() : [];
  const fmt = (v: string) => aed(v, locale);
  return (
    <>
      <BackLink href={`/agency/${b.adClientId}`} />
      <PageTitle title={b.name} subtitle={ta("budgetHelp")} actions={<Status value={!b.isActive ? "INACTIVE" : b.isApproved ? "APPROVED" : "PENDING_APPROVAL"} />} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label={ta("paidIn")} value={fmt(b.toppedUpAed)} />
        <Kpi label={ta("spentOnAds")} value={fmt(b.spentAed)} />
        <Kpi label={ta("left")} value={fmt(b.balanceAed)} tone={b.isLow ? "danger" : "good"} note={b.isLow ? ta("low") : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={ta("spends")}>
          <DataTable rows={b.spends} empty="—" columns={[{ key: "date", render: (s) => date(s.date, locale) }, { key: "campaign", render: (s) => s.campaign.code }, { key: "channel", render: (s) => <EnumText value={s.channel} /> }, { key: "amountAed", align: "end", render: (s) => fmt(s.amountAed) }]} />
        </Card>
        <Card title={ta("topUps")}>
          <DataTable rows={b.topUps} empty="—" columns={[{ key: "createdAt", render: (x) => date(x.createdAt, locale) }, { key: "reference", render: (x) => x.note ?? "—" }, { key: "amountAed", align: "end", render: (x) => fmt(x.amountAed) }]} />
          {manage && b.isActive && (
            <div className="mt-4 space-y-3">
              <details>
                <summary className="cursor-pointer text-sm text-gold-ink">+ {ta("recordTopUp")}</summary>
                <div className="mt-3">
                  <Form form="budgetTopUp" id={b.id} options={{ bankAccounts: banks }} defaults={{ method: "BANK_TRANSFER" }} columns={2} compact />
                </div>
              </details>
              <details>
                <summary className="cursor-pointer text-sm text-danger">{ta("refundLeft")}</summary>
                <div className="mt-3">
                  <Form form="budgetRefund" id={b.id} options={{ bankAccounts: banks }} defaults={{ amountAed: b.balanceAed, close: true }} columns={2} compact />
                </div>
              </details>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
