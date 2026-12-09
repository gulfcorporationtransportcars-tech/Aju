"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState } from "react";
import { Link } from "@/i18n/navigation";
import { type CopyDraft, type CopyState, generateCopy } from "@/lib/marketing-actions";
import type { Option } from "@/lib/forms/types";

const TONES = ["LUXURY", "RAMADAN_EID", "NATIONAL_DAY", "VALENTINES", "DSF", "WHITE_FRIDAY", "B2B_WHOLESALE"];
const inputCls = "w-full rounded-md border border-line bg-paper px-3 py-2 text-sm";

/**
 * The copy assistant: pick a tone (and optionally a product and an offer), get three English
 * and three Arabic drafts, then start a creative from the pair you like.
 */
export function AiCopy({ products, campaignId }: { products: Option[]; campaignId?: string }) {
  const t = useTranslations("aiCopy");
  const te = useTranslations("e");
  const tu = useTranslations("ui");
  const [state, action, pending] = useActionState<CopyState, FormData>(generateCopy, {});
  const linkFor = (en?: CopyDraft, ar?: CopyDraft) => {
    const p = new URLSearchParams({ ai: "1", ...(campaignId ? { campaignId } : {}) });
    if (en) p.set("headlineEn", en.headline), p.set("bodyEn", en.body), p.set("ctaEn", en.cta), p.set("hashtags", en.hashtags.join(", "));
    if (ar) p.set("headlineAr", ar.headline), p.set("bodyAr", ar.body), p.set("ctaAr", ar.cta);
    return `/marketing/creatives/new?${p}`;
  };
  return (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => action(data)); }} className="grid gap-3 rounded-lg border border-line bg-paper p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">{t("tone")}</span>
          <select name="tone" required className={inputCls} defaultValue="LUXURY">
            {TONES.map((x) => (
              <option key={x} value={x}>
                {te(x)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">{t("product")}</span>
          <select name="productId" className={inputCls} defaultValue="">
            <option value="">{t("anyProduct")}</option>
            {products.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">{t("audience")}</span>
          <select name="audience" className={inputCls} defaultValue="RETAIL">
            {["RETAIL", "B2B", "BOTH"].map((x) => (
              <option key={x} value={x}>
                {te(x)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">{t("offer")}</span>
          <input name="offer" maxLength={120} placeholder={t("offerPlaceholder")} className={inputCls} />
        </label>
        <div className="sm:col-span-full">
          <button disabled={pending} className="rounded-md bg-noir px-5 py-2.5 text-sm font-medium text-gold disabled:opacity-60">
            {pending ? t("writing") : t("write")}
          </button>
        </div>
      </form>
      {state.error && (
        <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
          {state.error === "chooseTone" ? t("chooseTone") : state.error === "error" ? tu("error") : state.error}
        </p>
      )}
      {state.en && (
        <div className="space-y-3">
          <p className="text-xs text-muted">{t("draftsNote", { provider: state.provider ?? "" })}</p>
          {state.en.map((en, i) => {
            const ar = state.ar?.[i];
            return (
              <div key={i} className="grid gap-3 rounded-lg border border-line bg-paper p-4 md:grid-cols-[1fr_1fr_auto]">
                <div dir="ltr" lang="en" className="text-start">
                  <p className="font-heading text-lg font-semibold">{en.headline}</p>
                  <p className="text-sm">{en.body}</p>
                  <p className="mt-1 text-sm font-medium text-gold-ink">{en.cta}</p>
                  <p className="mt-1 text-xs text-muted">{en.hashtags.map((h) => `#${h}`).join(" ")}</p>
                </div>
                {ar && (
                  <div dir="rtl" lang="ar" className="text-start">
                    <p className="font-heading text-lg font-semibold">{ar.headline}</p>
                    <p className="text-sm">{ar.body}</p>
                    <p className="mt-1 text-sm font-medium text-gold-ink">{ar.cta}</p>
                  </div>
                )}
                <div>
                  <Link href={linkFor(en, ar)} className="inline-block whitespace-nowrap rounded-md border border-line px-3 py-2 text-sm hover:border-gold-deep">
                    {t("useThis")}
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
