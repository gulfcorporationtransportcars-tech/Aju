"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { Link } from "@/i18n/navigation";
import { addToBag } from "@/lib/actions/shop";
import type { FormState } from "@/lib/form-state";

export interface SizeOption {
  id: string;
  label: string; // "90 ml"
  price: string; // formatted
  was: string | null; // formatted compare-at price
  inStock: boolean;
  lowStock: boolean;
}

/** Size choice, price, quantity and "Add to bag". Works as a normal form; the page updates the bag count. */
export function AddToBag({ sizes }: { sizes: SizeOption[] }) {
  const t = useTranslations("product");
  const tc = useTranslations("common");
  const locale = useLocale();
  const first = sizes.find((s) => s.inStock) ?? sizes[0];
  const [selected, setSelected] = useState(first?.id);
  const [state, action, pending] = useActionState<FormState, FormData>(addToBag, {});
  const size = sizes.find((s) => s.id === selected) ?? first;
  if (!size) return null;
  const error =
    state.error === "OUT_OF_STOCK" ? t("outOfStock") : state.error === "NOT_ENOUGH" ? t("notEnough", { count: state.params?.count ?? 0 }) : state.error === "MAX_QTY" ? t("maxQty", { count: state.params?.count ?? 10 }) : state.error ? tc("error") : null;
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="locale" value={locale} />
      <p className="flex flex-wrap items-baseline gap-3">
        <span className="font-heading text-3xl font-semibold tabular-nums lining-nums" data-testid="price">
          {size.price}
        </span>
        {size.was && <s className="text-sm text-muted">{t("was", { price: size.was })}</s>}
      </p>
      {sizes.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-xs font-medium uppercase tracking-[0.18em] text-muted">{t("size")}</legend>
          <div className="flex flex-wrap gap-2">
            {sizes.map((s) => (
              <label key={s.id} className="cursor-pointer">
                <input type="radio" name="variantId" value={s.id} checked={selected === s.id} onChange={() => setSelected(s.id)} className="peer sr-only" />
                <span
                  className={`inline-flex min-w-20 flex-col items-center rounded-sm border px-4 py-2 text-sm transition peer-checked:border-noir peer-checked:bg-noir peer-checked:text-gold peer-focus-visible:outline-2 peer-focus-visible:outline-gold-deep ${s.inStock ? "border-line bg-paper" : "border-dashed border-line bg-paper text-muted line-through"}`}
                >
                  <span>{s.label}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <p className="text-sm" aria-live="polite">
        {size.inStock ? (size.lowStock ? <span className="text-warning">{t("lowStock")}</span> : <span className="text-good">{t("inStock")}</span>) : <span className="text-danger">{t("soldOut")}</span>}
      </p>
      <div className="flex gap-3">
        <label className="w-24 shrink-0">
          <span className="sr-only">{t("quantity")}</span>
          <select name="quantity" defaultValue="1" className="h-full w-full rounded-sm border border-line bg-paper px-3 py-3 text-base" aria-label={t("quantity")}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={pending || !size.inStock} className="flex-1 rounded-sm bg-noir px-5 py-3.5 text-sm font-medium uppercase tracking-[0.18em] text-gold transition hover:bg-noir-soft disabled:cursor-not-allowed disabled:opacity-50">
          {size.inStock ? (pending ? t("adding") : t("addToBag")) : t("soldOut")}
        </button>
      </div>
      {state.ok && !pending && (
        <p role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-good/30 bg-good-bg px-3 py-2 text-sm text-good">
          {t("added")}
          <Link href="/cart" className="font-medium underline underline-offset-4">
            {t("viewBag")}
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-sm border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
