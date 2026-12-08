import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

const STAGES = ["NEW", "CONTACTED", "SAMPLE_SENT", "NEGOTIATION", "WON", "LOST"];

interface Lead {
  id: string;
  stage: string;
  companyName: string;
  contactName: string | null;
  phone: string | null;
  customerType: string | null;
  estValueAed: string | null;
  customerId: string | null;
  createdAt: string;
  owner: { fullName: string } | null;
  leadSource: { name: string } | null;
  campaign: { code: string; name: string } | null;
}

export default async function LeadsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const stage = STAGES.includes(sp.stage ?? "") ? sp.stage : undefined;
  const [data, pipeline] = await Promise.all([load(locale, () => api<Page<Lead>>("/crm/leads", { query: { ...q, stage } })), load(locale, () => api<{ stage: string; count: number; estValueAed: string }[]>("/crm/leads/pipeline"))]);
  const manage = hasPermission(me.permissions, "crm:manage");
  return (
    <>
      <PageTitle title={t("crm")} subtitle={t("leadsHelp")} />
      <ModuleNav module="crm" active="leads" />
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {STAGES.map((s) => {
          const p = pipeline.find((x) => x.stage === s);
          return (
            <Link key={s} href={`/crm/leads?stage=${s}`} className={`rounded-lg border bg-paper p-3 ${stage === s ? "border-gold-deep" : "border-line"}`}>
              <p className="text-xs text-muted">{te(s)}</p>
              <p className="font-heading text-2xl font-semibold lining-nums">{p?.count ?? 0}</p>
              <p className="text-xs text-muted">{p && Number(p.estValueAed) ? aed(p.estValueAed, locale, { decimals: 0 }) : "—"}</p>
            </Link>
          );
        })}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div>
          <Toolbar base="/crm/leads" query={sp} filters={[{ name: "stage", label: tf("stage"), options: STAGES.map((v) => ({ value: v, label: te(v) })) }]} />
          <DataTable
            rows={data.items}
            columns={[
              { key: "companyName", render: (l) => (l.customerId ? <Link href={`/crm/${l.customerId}`} className="hover:underline">{l.companyName}</Link> : l.companyName) },
              { key: "contactName", render: (l) => [l.contactName, l.phone].filter(Boolean).join(" · ") || "—" },
              { key: "source", render: (l) => l.campaign?.code ?? l.leadSource?.name ?? "—", wideOnly: true },
              { key: "estValueAed", align: "end", render: (l) => (l.estValueAed ? aed(l.estValueAed, locale, { decimals: 0 }) : "—") },
              { key: "createdAt", render: (l) => date(l.createdAt, locale), wideOnly: true },
              { key: "stage", render: (l) => <Status value={l.stage} /> },
              {
                key: "actions",
                render: (l) =>
                  manage && !l.customerId ? (
                    <span className="flex flex-wrap gap-2">
                      <ActionButton action="leadStage" id={l.id} />
                      {l.stage !== "LOST" && <ActionButton action="leadConvert" id={l.id} />}
                    </span>
                  ) : l.customerType ? (
                    <EnumText value={l.customerType} />
                  ) : (
                    ""
                  ),
              },
            ]}
          />
          <Pager base="/crm/leads" query={sp} {...q} total={data.total} />
        </div>
        {manage && (
          <Card title={t("newLead")}>
            <Form form="leadCreate" columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
