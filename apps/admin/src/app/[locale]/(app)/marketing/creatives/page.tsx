import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, NewButton, Status } from "@/components/detail";
import { listQuery, Pager, Toolbar } from "@/components/list";
import { Empty, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { CREATIVE_STATUSES } from "@/lib/forms/modules/marketing";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { campaigns } from "@/lib/options";
import type { Page } from "@/lib/types";

interface Creative {
  id: string;
  title: string;
  type: string;
  status: string;
  version: number;
  headlineEn: string | null;
  headlineAr: string | null;
  updatedAt: string;
  assets: { url: string; mimeType: string }[];
}

/** Designs as a gallery: the picture first, then title, type and where it is in review. */
export default async function CreativesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const status = (CREATIVE_STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status : undefined;
  const [data, camps] = await Promise.all([load(locale, () => api<Page<Creative>>("/marketing/creatives", { query: { ...q, status, campaignId: sp.campaignId } })), campaigns()]);
  const manage = hasPermission(me.permissions, "marketing:manage");
  return (
    <>
      <PageTitle title={t("creatives")} subtitle={t("creativesHelp")} />
      <Toolbar base="/marketing/creatives" query={sp} filters={[{ name: "status", label: tf("status"), options: CREATIVE_STATUSES.map((v) => ({ value: v, label: te(v) })) }, { name: "campaignId", label: tf("campaignId"), options: camps }]}>
        {manage && (
          <>
            <Link href="/marketing/creatives/ai-copy" className="rounded-md border border-line bg-paper px-4 py-2 text-sm hover:border-gold-deep">
              ✦ {t("aiCopy")}
            </Link>
            <NewButton href="/marketing/creatives/new" label={t("newCreative")} />
          </>
        )}
      </Toolbar>
      {data.items.length === 0 ? (
        <Empty>{t("noCreatives")}</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {data.items.map((c) => {
            const a = c.assets[0];
            return (
              <li key={c.id}>
                <Link href={`/marketing/creatives/${c.id}`} className="block overflow-hidden rounded-lg border border-line bg-paper hover:border-gold-deep">
                  <div className="grid aspect-[4/5] place-items-center bg-ivory">
                    {a && a.mimeType.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.url} alt="" className="size-full object-cover" loading="lazy" />
                    ) : (
                      <span className="px-4 text-center font-heading text-lg text-muted">{c.headlineEn ?? c.headlineAr ?? te(c.type)}</span>
                    )}
                  </div>
                  <div className="p-3">
                    <p className="truncate text-sm font-medium">
                      {c.title} <span className="text-muted">v{c.version}</span>
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                      <EnumText value={c.type} />
                      <Status value={c.status} />
                    </div>
                    <p className="mt-1 text-xs text-muted">{date(c.updatedAt, locale)}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Pager base="/marketing/creatives" query={sp} {...q} total={data.total} />
    </>
  );
}
