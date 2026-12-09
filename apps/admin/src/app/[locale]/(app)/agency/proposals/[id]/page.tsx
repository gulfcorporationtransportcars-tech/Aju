import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";

interface Proposal {
  id: string;
  number: string;
  status: string;
  brief: string;
  objectives: string | null;
  validUntil: string | null;
  subtotal: string;
  vatAmount: string;
  total: string;
  mediaBudgetAed: string;
  adClient: { id: string; companyName: string };
  contract: { id: string; number: string } | null;
  items: { id: string; description: string | null; quantity: string; unitPrice: string; lineTotal: string; package: { nameEn: string } | null }[];
}

export default async function ProposalPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const ta = await getTranslations("agency");
  const p = await loadOr404(locale, () => api<Proposal>(`/agency/proposals/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "agency:manage");
  const fmt = (v: string) => aed(v, locale);
  return (
    <>
      <BackLink href={`/agency/${p.adClient.id}`} />
      <PageTitle
        title={p.number}
        subtitle={p.adClient.companyName}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Status value={p.status} />
            {manage && p.status === "DRAFT" && <ActionButton action="proposalSubmit" id={p.id} />}
            {manage && p.status === "SENT" && <ActionButton action="proposalAccept" id={p.id} />}
            {manage && p.status === "SENT" && <ActionButton action="proposalReject" id={p.id} />}
          </div>
        }
      />
      {p.status === "SENT" && <p className="mb-4 rounded-md bg-ivory px-3 py-2 text-sm text-muted">{ta("sentHelp")}</p>}
      {p.contract && (
        <p className="mb-4 rounded-md bg-good-bg px-3 py-2 text-sm text-good">
          ✓ {ta("contractCreated")}{" "}
          <Link href={`/agency/${p.adClient.id}`} className="font-medium underline">
            {p.contract.number}
          </Link>
        </p>
      )}
      <Card>
        <Details columns={3} items={[["brief", p.brief], ["objectives", p.objectives], ["validUntil", p.validUntil ? date(p.validUntil, locale) : null], ["mediaBudgetAed", fmt(p.mediaBudgetAed)]]} />
      </Card>
      <Card title={ta("services")} className="mt-4">
        <DataTable rows={p.items} columns={[{ key: "description", render: (i) => i.package?.nameEn ?? i.description ?? "—" }, { key: "quantity", align: "end", render: (i) => Number(i.quantity) }, { key: "unitPrice", align: "end", render: (i) => fmt(i.unitPrice) }, { key: "lineTotal", align: "end", render: (i) => fmt(i.lineTotal) }]} />
        <dl className="ms-auto mt-4 w-full max-w-xs space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted">{ta("subtotal")}</dt><dd className="tabular-nums">{fmt(p.subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">{ta("vat")}</dt><dd className="tabular-nums">{fmt(p.vatAmount)}</dd></div>
          <div className="flex justify-between border-t border-line pt-1 font-semibold"><dt>{ta("total")}</dt><dd className="tabular-nums">{fmt(p.total)}</dd></div>
        </dl>
      </Card>
    </>
  );
}
