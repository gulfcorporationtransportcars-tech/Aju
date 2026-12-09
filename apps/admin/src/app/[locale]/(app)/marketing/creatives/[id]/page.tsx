import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";

interface CreativeDetail {
  id: string;
  campaignId: string | null;
  adClientId: string | null;
  title: string;
  type: string;
  status: string;
  version: number;
  aiGenerated: boolean;
  headlineEn: string | null;
  headlineAr: string | null;
  bodyEn: string | null;
  bodyAr: string | null;
  ctaEn: string | null;
  ctaAr: string | null;
  hashtags: string[];
  assets: { id: string; url: string; mimeType: string; width: number | null; height: number | null }[];
  approvals: { id: string; decision: string; comment: string | null; isClient: boolean; createdAt: string; user: { fullName: string } }[];
  versions: { id: string; version: number; status: string }[];
  parent: { id: string; version: number } | null;
}

function CopyBlock({ dir, lang, headline, body, cta, label }: { dir: "ltr" | "rtl"; lang: string; headline: string | null; body: string | null; cta: string | null; label: string }) {
  return (
    <div dir={dir} lang={lang} className="rounded-lg border border-line bg-paper p-4 text-start">
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      {headline || body ? (
        <>
          <p className="font-heading text-xl font-semibold">{headline}</p>
          <p className="mt-1 whitespace-pre-line text-sm">{body}</p>
          {cta && <p className="mt-2 text-sm font-medium text-gold-ink">{cta}</p>}
        </>
      ) : (
        <p className="text-sm text-danger">—</p>
      )}
    </div>
  );
}

export default async function CreativePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const tc = await getTranslations("creative");
  const te = await getTranslations("e");
  const c = await loadOr404(locale, () => api<CreativeDetail>(`/marketing/creatives/${encodeURIComponent(id)}`));
  const manage = hasPermission(me.permissions, "marketing:manage");
  const editable = c.status === "DRAFT" || c.status === "CHANGES_REQUESTED";
  return (
    <>
      <BackLink href={c.campaignId ? `/marketing/campaigns/${c.campaignId}` : "/marketing/creatives"} />
      <PageTitle
        title={`${c.title} · v${c.version}`}
        subtitle={[te(c.type), c.aiGenerated ? tc("aiWritten") : null].filter(Boolean).join(" · ")}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Status value={c.status} />
            {manage && editable && <ActionButton action="creativeSubmit" id={c.id} />}
            {manage && !editable && c.versions.length === 0 && c.status !== "IN_REVIEW" && <ActionButton action="creativeNewVersion" id={c.id} />}
            {manage && c.status !== "ARCHIVED" && <ActionButton action="creativeArchive" id={c.id} />}
          </div>
        }
      />
      {c.status === "IN_REVIEW" && <p className="mb-4 rounded-md bg-warning-bg px-3 py-2 text-sm text-warning">{c.adClientId ? tc("inReviewClient") : tc("inReview")}</p>}
      {c.status === "CHANGES_REQUESTED" && <p className="mb-4 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{tc("changesRequested")}</p>}
      {(c.parent || c.versions.length > 0) && (
        <p className="mb-4 text-sm text-muted">
          {c.parent && (
            <Link href={`/marketing/creatives/${c.parent.id}`} className="text-gold-ink hover:underline">
              ← v{c.parent.version}
            </Link>
          )}
          {c.versions.map((v) => (
            <Link key={v.id} href={`/marketing/creatives/${v.id}`} className="ms-3 text-gold-ink hover:underline">
              v{v.version} →
            </Link>
          ))}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="space-y-3">
          {c.assets.length === 0 && <div className="grid aspect-[4/5] place-items-center rounded-lg border border-dashed border-line bg-ivory text-sm text-muted">{tc("noImage")}</div>}
          {c.assets.map((a) =>
            a.mimeType.startsWith("video/") ? (
              <video key={a.id} src={a.url} controls className="w-full rounded-lg border border-line bg-noir" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={a.id} src={a.url} alt={c.headlineEn ?? c.title} className="min-h-40 w-full rounded-lg border border-line bg-ivory object-cover text-xs text-muted" />
            ),
          )}
        </div>
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <CopyBlock dir="ltr" lang="en" label="English" headline={c.headlineEn} body={c.bodyEn} cta={c.ctaEn} />
            <CopyBlock dir="rtl" lang="ar" label="العربية" headline={c.headlineAr} body={c.bodyAr} cta={c.ctaAr} />
          </div>
          {c.hashtags.length > 0 && <p dir="ltr" className="text-start text-sm text-muted">{c.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" ")}</p>}
          <Card title={tc("history")}>
            <ul className="divide-y divide-line text-sm">
              {c.approvals.length === 0 && <li className="py-2 text-muted">—</li>}
              {c.approvals.map((a) => (
                <li key={a.id} className="py-2">
                  <p>
                    <Status value={a.decision === "COMMENT" ? null : a.decision} /> <span className="font-medium">{a.user.fullName}</span>
                    {a.isClient ? ` (${tc("client")})` : ""} · <span className="text-xs text-muted">{dateTime(a.createdAt, locale)}</span>
                  </p>
                  {a.comment && <p className="text-muted">{a.comment}</p>}
                </li>
              ))}
            </ul>
            {manage && (
              <div className="mt-3 border-t border-line pt-3">
                <Form form="creativeComment" id={c.id} columns={1} compact />
              </div>
            )}
          </Card>
        </div>
      </div>
      {manage && editable && (
        <Card title={tc("edit")} className="mt-4">
          <Form form="creativeEdit" id={c.id} defaults={c as unknown as Record<string, unknown>} columns={2} />
        </Card>
      )}
    </>
  );
}
