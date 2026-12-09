"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { addTradeLines, checkCsv, checkQuickOrder, placeTradeOrder, type CheckState } from "@/lib/actions/b2b";
import type { FormState } from "@/lib/form-state";
import { aed } from "@/lib/format";
import type { ResolvedLine } from "@/lib/types";
import { btn, input, label } from "../ui";

/** One catalogue row's "Add" with a quantity. */
export function AddTradeRow({ variantId, name, disabled }: { variantId: string; name: string; disabled?: boolean }) {
  const t = useTranslations("b2b");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(addTradeLines, {});
  return (
    <form action={action} className="flex items-center justify-end gap-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="variantId" value={variantId} />
      <label className="sr-only" htmlFor={`q-${variantId}`}>
        {t("qty")} {name}
      </label>
      <input id={`q-${variantId}`} name="quantity" type="number" inputMode="numeric" min={1} defaultValue={1} className="w-16 rounded-sm border border-line bg-paper px-2 py-1.5 text-sm" dir="ltr" />
      <button type="submit" disabled={pending || disabled} className={btn.small} aria-label={`${t("add")} ${name}`}>
        {state.ok && !pending ? "✓" : t("add")}
      </button>
    </form>
  );
}

/** Results of a quick-order or CSV check, with one button to add the good lines. */
function Checked({ lines, money }: { lines: ResolvedLine[]; money: Record<string, string> }) {
  const t = useTranslations("b2b");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(addTradeLines, {});
  const ok = lines.filter((l) => l.item && !l.error);
  return (
    <section aria-labelledby="checked" className="mt-6 rounded-sm border border-line bg-paper p-4 sm:p-5">
      <h2 id="checked" className="font-heading text-xl font-semibold">{t("results")}</h2>
      <ul className="mt-3 divide-y divide-line text-sm">
        {lines.map((l) => (
          <li key={l.row} className="flex flex-wrap items-start justify-between gap-2 py-2">
            <span className="min-w-0">
              <span className="text-xs text-muted">{t("row", { row: l.row })} · </span>
              <span dir="ltr" className="font-medium">{l.code}</span>
              {l.item && (
                <span className="block text-muted">
                  {l.item.brand} {locale === "ar" && l.item.nameAr ? l.item.nameAr : l.item.nameEn} {l.item.sizeMl ? `${l.item.sizeMl} ml` : ""}
                </span>
              )}
              {l.error && <span className="block text-danger">{t(l.error)}</span>}
              {!l.error && l.shortBy && <span className="block text-warning">{t("short", { count: l.shortBy })}</span>}
            </span>
            {l.item && (
              <span className="tabular-nums">
                {l.quantity} × {money[l.item.variantId]}
              </span>
            )}
          </li>
        ))}
      </ul>
      {ok.length ? (
        <form action={action} className="mt-4">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="go" value="cart" />
          {ok.map((l) => (
            <span key={l.row}>
              <input type="hidden" name="variantId" value={l.item!.variantId} />
              <input type="hidden" name="quantity" value={l.quantity} />
            </span>
          ))}
          <button type="submit" disabled={pending} className={btn.primary}>
            {t("addValid", { count: ok.length })}
          </button>
          {state.error && <p role="alert" className="mt-2 text-sm text-danger">{state.message}</p>}
        </form>
      ) : (
        <p className="mt-3 text-sm text-danger">{t("nothingValid")}</p>
      )}
    </section>
  );
}

const fmt = (locale: string, v: string) => aed(v, locale);
const prices = (lines: ResolvedLine[] | undefined, locale: string) => Object.fromEntries((lines ?? []).filter((l) => l.item).map((l) => [l.item!.variantId, fmt(locale, l.item!.yourPriceAed)]));

/** Type or scan SKUs / barcodes with quantities. */
export function QuickOrder() {
  const t = useTranslations("b2b");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<CheckState, FormData>(checkQuickOrder, {});
  const [rows, setRows] = useState(() => state.rows?.length ?? 5);
  const count = Math.max(rows, state.rows?.length ?? 0);
  return (
    <div>
      <form action={action} className="space-y-3">
        <div className="grid grid-cols-[1fr_6rem] gap-2 text-sm font-medium">
          <span>{t("code")}</span>
          <span>{t("qty")}</span>
        </div>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="grid grid-cols-[1fr_6rem] gap-2">
            <label className="sr-only" htmlFor={`code-${i}`}>{`${t("code")} ${i + 1}`}</label>
            <input id={`code-${i}`} name="code" defaultValue={state.rows?.[i]?.code} autoComplete="off" dir="ltr" className={input} />
            <label className="sr-only" htmlFor={`qty-${i}`}>{`${t("qty")} ${i + 1}`}</label>
            <input id={`qty-${i}`} name="quantity" type="number" inputMode="numeric" min={1} defaultValue={state.rows?.[i]?.quantity ?? ""} dir="ltr" className={input} />
          </div>
        ))}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => setRows(count + 5)} className={btn.small}>
            {t("addRow")}
          </button>
          <button type="submit" disabled={pending} className={btn.primary}>
            {pending ? tc("wait") : t("check")}
          </button>
        </div>
        {state.error && <p role="alert" className="text-sm text-danger">{state.error === "empty" ? t("nothingValid") : (state.message ?? tc("error"))}</p>}
      </form>
      {state.lines && <Checked lines={state.lines} money={prices(state.lines, locale)} />}
    </div>
  );
}

/** A CSV exported from Excel: read in the browser, checked by the API. */
export function CsvUpload() {
  const t = useTranslations("b2b");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<CheckState, FormData>(checkCsv, {});
  const [text, setText] = useState(state.csv ?? "");
  return (
    <div>
      <form action={action} className="space-y-3">
        <div>
          <label htmlFor="csv-file" className={label}>
            {t("csvFile")}
          </label>
          <input
            id="csv-file"
            type="file"
            accept=".csv,text/csv,text/plain"
            className="block w-full text-sm file:me-3 file:rounded-sm file:border file:border-line file:bg-paper file:px-3 file:py-2"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f && f.size < 200_000) setText(await f.text());
            }}
          />
        </div>
        <div>
          <label htmlFor="csv-text" className={label}>
            {t("csvPaste")}
          </label>
          <textarea id="csv-text" name="csv" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={"sku,quantity\nAMO-INT-100,12"} dir="ltr" className={`${input} font-mono text-sm`} />
        </div>
        <button type="submit" disabled={pending || !text.trim()} className={btn.primary}>
          {pending ? tc("wait") : t("csvCheck")}
        </button>
        {state.error && <p role="alert" className="text-sm text-danger">{state.error === "empty" ? t("nothingValid") : (state.message ?? tc("error"))}</p>}
      </form>
      {state.lines && <Checked lines={state.lines} money={prices(state.lines, locale)} />}
    </div>
  );
}

/** Place the order; a refusal (credit limit, stock) is explained with its figures. */
export function PlaceTradeOrder({ disabled }: { disabled: boolean }) {
  const t = useTranslations("b2b");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(placeTradeOrder, {});
  const p = state.params ?? {};
  const money = (v: string | number | undefined) => fmt(locale, String(v ?? 0));
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="locale" value={locale} />
      {state.error === "credit" && (
        <div role="alert" className="rounded-sm border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger">
          <p className="font-semibold">{t("creditTitle")}</p>
          <p className="mt-1">{t("creditText", { limit: money(p.limit), used: money(p.used), order: money(p.order) })}</p>
        </div>
      )}
      {state.error === "stock" && (
        <div role="alert" className="rounded-sm border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger">
          <p className="font-semibold">{t("stockTitle")}</p>
          <p className="mt-1">{t("stockText", { available: p.available ?? 0 })}</p>
        </div>
      )}
      {state.error === "notActive" && <p role="alert" className="rounded-sm border border-warning/30 bg-warning-bg px-4 py-3 text-sm text-warning">{t("notActive")}</p>}
      {state.error && !["credit", "stock", "notActive"].includes(state.error) && <p role="alert" className="text-sm text-danger">{state.message ?? tc("error")}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="po" className={label}>
            {t("po")} <span className="text-xs font-normal text-muted">({tc("optional")})</span>
          </label>
          <input id="po" name="poNumber" maxLength={60} defaultValue={state.values?.poNumber} className={input} dir="ltr" />
        </div>
        <div>
          <label htmlFor="requiredBy" className={label}>
            {t("requiredBy")} <span className="text-xs font-normal text-muted">({tc("optional")})</span>
          </label>
          <input id="requiredBy" name="requiredBy" type="date" defaultValue={state.values?.requiredBy} className={input} />
        </div>
      </div>
      <div>
        <label htmlFor="notes" className={label}>
          {t("notes")} <span className="text-xs font-normal text-muted">({tc("optional")})</span>
        </label>
        <textarea id="notes" name="notes" rows={2} maxLength={1000} defaultValue={state.values?.notes} className={input} />
      </div>
      <button type="submit" disabled={pending || disabled} className={`${btn.primary} w-full sm:w-auto`}>
        {pending ? t("placing") : t("place")}
      </button>
    </form>
  );
}
