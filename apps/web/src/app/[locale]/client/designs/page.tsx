import { getTranslations } from "next-intl/server";
import { DesignDecision } from "@/components/portal/ClientForms";
import { Alert, Card, Empty, PageTitle, StatusPill, toneOf } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { load, one, portalPage, type SearchParams } from "@/lib/me";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("navDesigns") };
}

interface Creative {
  id: string;
  title: string;
  type: string;
  status: string;
  version: number;
  headlineEn: string | null;
  headlineAr: string | null;
  bodyEn: string | null;
  bodyAr: string | null;
  ctaEn: string | null;
  ctaAr: string | null;
  hashtags: string[];
  assets: { id: string; url: string; mimeType: string | null }[];
  approvals: { decision: string; comment: string | null; isClient: boolean; createdAt: string }[];
}

/** Designs LUXORA's Manager has approved internally, waiting for the client's own approval. */
export default async function Designs({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client/designs");
  const t = await getTranslations("client");
  const te = await getTranslations("e");
  const list = await load(locale, () => api<Creative[]>("/portal/client/creatives"));
  const done = one((await searchParams).done);
  const https = (u: string) => /^https:\/\//.test(u);
  return (
    <>
      <PageTitle title={t("designsTitle")} />
      {done && <div className="mb-4"><Alert tone="good">{done === "APPROVED" ? t("approved") : t("changesSent")}</Alert></div>}
      {list.length === 0 ? (
        <Card><Empty>{t("noDesigns")}</Empty></Card>
      ) : (
        <div className="space-y-6">
          {list.map((c) => (
            <Card key={c.id} title={c.title} action={<StatusPill tone={toneOf(c.status)} label={te.has(c.status) ? te(c.status) : c.status} />}>
              <p className="mb-4 text-xs text-muted">
                {te.has(c.type) ? te(c.type) : c.type} · {t("version", { v: c.version })}
              </p>
              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-3">
                  {c.assets.filter((a) => https(a.url)).map((a) =>
                    a.mimeType?.startsWith("video/") ? (
                      <video key={a.id} src={a.url} controls className="w-full rounded-sm border border-line bg-noir" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={a.id} src={a.url} alt={c.title} className="w-full rounded-sm border border-line bg-sand object-contain" loading="lazy" />
                    ),
                  )}
                </div>
                <div className="space-y-4 text-sm">
                  {(c.headlineEn || c.bodyEn) && (
                    <div lang="en" dir="ltr">
                      {c.headlineEn && <p className="font-heading text-xl font-semibold">{c.headlineEn}</p>}
                      {c.bodyEn && <p className="mt-1 whitespace-pre-line">{c.bodyEn}</p>}
                      {c.ctaEn && <p className="mt-1 text-xs uppercase tracking-wide text-muted">{c.ctaEn}</p>}
                    </div>
                  )}
                  {(c.headlineAr || c.bodyAr) && (
                    <div lang="ar" dir="rtl" className="border-t border-line pt-3">
                      {c.headlineAr && <p className="font-heading text-xl font-semibold">{c.headlineAr}</p>}
                      {c.bodyAr && <p className="mt-1 whitespace-pre-line">{c.bodyAr}</p>}
                      {c.ctaAr && <p className="mt-1 text-xs text-muted">{c.ctaAr}</p>}
                    </div>
                  )}
                  {c.hashtags.length > 0 && <p className="text-xs text-muted" dir="ltr">{c.hashtags.join(" ")}</p>}
                  {c.approvals.length > 0 && (
                    <div className="border-t border-line pt-3">
                      <p className="text-xs uppercase tracking-wide text-muted">{t("feedback")}</p>
                      <ul className="mt-2 space-y-2">
                        {c.approvals.map((a, i) => (
                          <li key={i} className="rounded-sm bg-ivory px-3 py-2">
                            <span className="text-xs text-muted">
                              {a.isClient ? t("you") : t("team")} · {te.has(a.decision) ? te(a.decision) : a.decision} · {dateTime(a.createdAt, locale)}
                            </span>
                            {a.comment && <span className="block">{a.comment}</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {c.status === "IN_REVIEW" && <DesignDecision id={c.id} title={c.title} />}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
