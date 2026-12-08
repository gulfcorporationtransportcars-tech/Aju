import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { date, dateTime } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";

const CRITICAL = ["TRADE_LICENCE", "ESTABLISHMENT_CARD", "VAT_CERTIFICATE", "MEDIA_COUNCIL_LICENCE", "INSURANCE", "TENANCY_FLEXI_DESK"];

interface DocDetail {
  id: string;
  type: string;
  title: string;
  number: string | null;
  issuer: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  fileUrl: string;
  isCompanyDoc: boolean;
  createdAt: string;
  alerts: { id: string; daysBefore: number; sentAt: string }[];
}

export default async function DocumentPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const tc = await getTranslations("common");
  const d = await loadOr404(locale, () => api<DocDetail>(`/documents/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "document:manage");
  const left = d.expiresOn ? Math.ceil((new Date(d.expiresOn).getTime() - Date.now()) / 86_400_000) : null;
  const hasFile = d.fileUrl !== "pending-upload" && /^https?:\/\//.test(d.fileUrl);
  return (
    <>
      <BackLink href="/company/documents" />
      <PageTitle
        title={d.title}
        subtitle={d.number ?? undefined}
        actions={left === null ? undefined : <StatusPill tone={left < 0 ? "danger" : left <= 30 ? "warning" : "good"} label={left < 0 ? t("expiredAgo", { days: tc("days", { count: -left }) }) : t("expiresInDays", { days: tc("days", { count: left }) })} />}
      />
      <Card>
        <Details
          columns={3}
          items={[
            ["type", <EnumText key="t" value={d.type} />],
            ["issuer", d.issuer],
            ["issuedOn", d.issuedOn ? date(d.issuedOn, locale) : null],
            ["expiresOn", d.expiresOn ? date(d.expiresOn, locale) : null],
            ["fileUrl", hasFile ? <a key="f" href={d.fileUrl} target="_blank" rel="noreferrer" className="text-gold-ink hover:underline">{t("openFile")} ↗</a> : t("fileMissing")],
            ["alertsSent", d.alerts.length ? d.alerts.map((a) => `${a.daysBefore}d · ${dateTime(a.sentAt, locale)}`).join(" / ") : "—"],
          ]}
        />
      </Card>
      {manage && (
        <>
          <Card title={t("renewDocument")} subtitle={t("renewHelp")} className="mt-4">
            <Form form="documentEdit" id={d.id} defaults={{ ...d, fileUrl: d.fileUrl === "pending-upload" ? "" : d.fileUrl }} columns={2} />
          </Card>
          {!(d.isCompanyDoc && CRITICAL.includes(d.type)) && (
            <div className="mt-4">
              <ActionButton action="documentDelete" id={d.id} />
            </div>
          )}
        </>
      )}
    </>
  );
}
