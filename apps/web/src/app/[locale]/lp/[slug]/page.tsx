import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BottleArt } from "@/components/BottleArt";
import { LeadForm, type LeadField } from "@/components/LeadForm";
import { Pixels } from "@/components/Pixels";
import { Wordmark } from "@/components/Wordmark";
import { Link } from "@/i18n/navigation";
import { api, ApiError } from "@/lib/api";
import { one, type SearchParams } from "@/lib/me";
import { SITE_URL } from "@/lib/seo";

interface Block {
  type: string;
  props: Record<string, unknown>;
}
interface LandingPage {
  slug: string;
  title: string;
  locale: "EN" | "AR";
  blocks: Block[];
  formFields: LeadField[] | null;
  thankYouMsg: string | null;
  pixels: { provider: string; pixelId: string }[];
}

// Once per request: each load counts a view
const getPage = cache(async (slug: string) => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) notFound();
  try {
    return await api<LandingPage>(`/public/lp/${slug}`, { token: "" });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const { slug } = await params;
  const page = await getPage(slug);
  const hero = page.blocks.find((b) => b.type === "hero")?.props;
  return {
    title: page.title,
    description: typeof hero?.text === "string" ? hero.text.slice(0, 160) : undefined,
    alternates: { canonical: `${SITE_URL}/${page.locale === "AR" ? "ar" : "en"}/lp/${page.slug}` },
  };
}

const s = (v: unknown) => (typeof v === "string" ? v : "");
/** Only https images and links (and in-page anchors) from page content. */
const safeUrl = (v: unknown) => (typeof v === "string" && /^https:\/\//.test(v) ? v : "");
const safeHref = (v: unknown) => (typeof v === "string" && (/^https:\/\//.test(v) || /^#[a-z0-9-]+$/i.test(v) || /^\/(en|ar)\//.test(v)) ? v : "#form");
const items = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/**
 * A campaign landing page built in the staff panel: its blocks in order, the enquiry form, and
 * the campaign's UTM tags from the address passed on with the enquiry.
 */
export default async function Landing({ params, searchParams }: { params: Promise<{ locale: string; slug: string }>; searchParams: SearchParams }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("lp");
  const page = await getPage(slug);
  const ar = page.locale === "AR";
  const utm = { utmSource: one(sp.utm_source)?.slice(0, 100), utmMedium: one(sp.utm_medium)?.slice(0, 100), utmCampaign: one(sp.utm_campaign)?.slice(0, 100) };
  const fields = page.formFields ?? [];
  const hasForm = page.blocks.some((b) => b.type === "form");

  return (
    <div dir={ar ? "rtl" : "ltr"} lang={ar ? "ar" : "en"} className="min-h-dvh bg-ivory">
      <header className="bg-noir py-4 text-center">
        <Link href="/" aria-label="LUXORA">
          <Wordmark className="text-2xl" />
        </Link>
      </header>
      <main id="main">
        {page.blocks.map((b, i) => {
          const p = b.props ?? {};
          switch (b.type) {
            case "hero":
              return (
                <section key={i} className="relative isolate overflow-hidden bg-noir px-4 py-16 text-center text-ivory sm:py-24">
                  <div className="absolute inset-0 -z-10 opacity-35">
                    {safeUrl(p.imageUrl) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={safeUrl(p.imageUrl)} alt="" className="size-full object-cover" />
                    ) : (
                      <BottleArt seed={page.slug} />
                    )}
                  </div>
                  <h1 className="mx-auto max-w-3xl font-heading text-4xl font-medium leading-tight text-gold sm:text-6xl">{s(p.headline) || page.title}</h1>
                  {s(p.text) && <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-mist">{s(p.text)}</p>}
                  {s(p.buttonText) && (
                    <a href={hasForm ? "#form" : safeHref(p.url)} className="mt-8 inline-block rounded-sm bg-gold px-6 py-3 text-sm font-medium tracking-wide text-noir hover:bg-[#d8b95e]">
                      {s(p.buttonText)}
                    </a>
                  )}
                </section>
              );
            case "image":
              return safeUrl(p.imageUrl) ? (
                <figure key={i} className="mx-auto max-w-4xl px-4 py-8">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={safeUrl(p.imageUrl)} alt={s(p.headline) || s(p.alt)} className="w-full" />
                  {s(p.text) && <figcaption className="mt-2 text-center text-sm text-muted">{s(p.text)}</figcaption>}
                </figure>
              ) : null;
            case "video":
              return safeUrl(p.url) ? (
                <section key={i} className="mx-auto max-w-3xl px-4 py-8 text-center">
                  {s(p.headline) && <h2 className="font-heading text-3xl font-semibold">{s(p.headline)}</h2>}
                  <a href={safeUrl(p.url)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block underline underline-offset-4">
                    {s(p.buttonText) || s(p.url)}
                  </a>
                </section>
              ) : null;
            case "form":
              return (
                <section key={i} id="form" className="mx-auto max-w-xl scroll-mt-4 px-4 py-12">
                  <div className="rounded-sm border border-line bg-paper p-6 sm:p-8">
                    {s(p.headline) && <h2 className="font-heading text-3xl font-semibold">{s(p.headline)}</h2>}
                    {s(p.text) && <p className="mt-2 text-sm text-muted">{s(p.text)}</p>}
                    <div className="mt-6">
                      <LeadForm slug={page.slug} fields={fields} ar={ar} buttonText={s(p.buttonText)} utm={utm} />
                    </div>
                  </div>
                </section>
              );
            case "cta":
              return (
                <section key={i} className="bg-sand px-4 py-12 text-center">
                  <h2 className="font-heading text-3xl font-semibold">{s(p.headline)}</h2>
                  {s(p.text) && <p className="mx-auto mt-2 max-w-xl text-sm text-muted">{s(p.text)}</p>}
                  {s(p.buttonText) && (
                    <a href={hasForm ? "#form" : safeHref(p.url)} className="mt-6 inline-block rounded-sm bg-noir px-6 py-3 text-sm tracking-wide text-gold hover:bg-noir-soft">
                      {s(p.buttonText)}
                    </a>
                  )}
                </section>
              );
            case "faq": {
              const qa = items(p.items);
              return (
                <section key={i} className="mx-auto max-w-2xl px-4 py-10">
                  <h2 className="font-heading text-3xl font-semibold">{s(p.headline) || t("faq")}</h2>
                  {s(p.text) && <p className="mt-2 text-sm">{s(p.text)}</p>}
                  <div className="mt-4 divide-y divide-line border-y border-line">
                    {qa.map((x, j) => (
                      <details key={j} className="py-3">
                        <summary className="cursor-pointer font-medium">{s(x.question) || s(x.q)}</summary>
                        <p className="mt-2 text-sm text-muted">{s(x.answer) || s(x.a)}</p>
                      </details>
                    ))}
                  </div>
                </section>
              );
            }
            case "testimonials": {
              const quotes = items(p.items);
              return (
                <section key={i} className="mx-auto max-w-5xl px-4 py-10">
                  {s(p.headline) && <h2 className="mb-6 text-center font-heading text-3xl font-semibold">{s(p.headline)}</h2>}
                  {quotes.length ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {quotes.map((x, j) => (
                        <blockquote key={j} className="rounded-sm border border-line bg-paper p-5">
                          <p className="font-heading text-xl">“{s(x.quote) || s(x.text)}”</p>
                          <footer className="mt-2 text-sm text-muted">{s(x.name)}</footer>
                        </blockquote>
                      ))}
                    </div>
                  ) : (
                    s(p.text) && <p className="text-center font-heading text-2xl">“{s(p.text)}”</p>
                  )}
                </section>
              );
            }
            default:
              // text, products, brands, countdown: headline and text
              return s(p.headline) || s(p.text) ? (
                <section key={i} className="mx-auto max-w-2xl px-4 py-10 text-center">
                  {s(p.headline) && <h2 className="font-heading text-3xl font-semibold">{s(p.headline)}</h2>}
                  {s(p.text) && <p className="mt-3 whitespace-pre-line leading-relaxed">{s(p.text)}</p>}
                  {(b.type === "products" || b.type === "brands") && (
                    <Link href={b.type === "brands" ? "/brands" : "/shop"} className="mt-5 inline-block text-sm underline underline-offset-4">
                      {s(p.buttonText) || "LUXORA"}
                    </Link>
                  )}
                </section>
              ) : null;
          }
        })}
      </main>
      <footer className="mt-10 bg-noir px-4 py-6 text-center text-xs text-mist">
        © {new Date().getFullYear()} LUXORA Perfume & Cosmetics Trading LLC
      </footer>
      <Pixels pixels={page.pixels} />
    </div>
  );
}
