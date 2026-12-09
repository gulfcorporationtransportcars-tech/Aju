"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { placeOrder } from "@/lib/actions/shop";
import type { FormState } from "@/lib/form-state";
import { input, label } from "../ui";

export interface CheckoutDefaults {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  line1?: string;
  line2?: string;
  area?: string;
  city?: string;
  emirate?: string;
}

/** Contact, UAE address, payment and gift options. Keeps what was typed if the order is refused. */
export function CheckoutForm({ emirates, defaults, signedInEmail }: { emirates: string[]; defaults: CheckoutDefaults; signedInEmail?: string }) {
  const t = useTranslations("checkout");
  const tc = useTranslations("common");
  const tem = useTranslations("emirate");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(placeOrder, {});
  const v = { ...defaults, ...(state.values ?? {}) } as Record<string, string | undefined>;
  const [gift, setGift] = useState(v.giftWrap === "on");
  const fieldError = (name: string) => {
    const msg = state.fields?.[`contact.${name}`] ?? state.fields?.[`address.${name}`] ?? state.fields?.[name];
    return msg ? (
      <p id={`${name}-error`} className="mt-1 text-xs text-danger">
        {tc("fieldError")}
      </p>
    ) : null;
  };
  const described = (name: string) => (state.fields?.[`contact.${name}`] ?? state.fields?.[`address.${name}`] ? `${name}-error` : undefined);
  const e = state.error;
  const error = !e
    ? null
    : ["OUT_OF_STOCK", "NOT_ENOUGH", "UNAVAILABLE"].includes(e)
      ? t("stockChanged")
      : e === "tooMany"
        ? tc("tooMany")
        : e === "sessionExpired"
          ? tc("sessionExpired")
          : state.fields
            ? tc("fieldError")
            : (state.message ?? tc("error"));
  const text = (name: keyof CheckoutDefaults, opts: { type?: string; required?: boolean; auto?: string; ltr?: boolean; hint?: string } = {}) => (
    <div>
      <label htmlFor={name} className={label}>
        {t(name)}
        {!opts.required && <span className="ms-1 text-xs font-normal text-muted">({tc("optional")})</span>}
      </label>
      <input
        id={name}
        name={name}
        type={opts.type ?? "text"}
        required={opts.required}
        autoComplete={opts.auto}
        defaultValue={v[name]}
        dir={opts.ltr ? "ltr" : undefined}
        aria-invalid={!!described(name) || undefined}
        aria-describedby={[described(name), opts.hint ? `${name}-hint` : undefined].filter(Boolean).join(" ") || undefined}
        className={input}
      />
      {opts.hint && (
        <p id={`${name}-hint`} className="mt-1 text-xs text-muted">
          {opts.hint}
        </p>
      )}
      {fieldError(name)}
    </div>
  );
  const section = "space-y-4 border-t border-line pt-6";
  const legend = "mb-1 font-heading text-2xl font-semibold";
  return (
    <form action={action} className="space-y-8" noValidate={false}>
      <input type="hidden" name="locale" value={locale} />
      {error && (
        <p role="alert" className="rounded-sm border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <fieldset className="space-y-4">
        <legend className={legend}>{t("contact")}</legend>
        {signedInEmail && <p className="text-sm text-muted">{t("signedInAs", { email: signedInEmail })}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          {text("firstName", { required: true, auto: "given-name" })}
          {text("lastName", { auto: "family-name" })}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {text("email", { type: "email", required: true, auto: "email", ltr: true })}
          {text("phone", { type: "tel", required: true, auto: "tel", ltr: true, hint: t("phoneHint") })}
        </div>
      </fieldset>

      <fieldset className={section}>
        <legend className={legend}>{t("address")}</legend>
        {text("line1", { required: true, auto: "address-line1" })}
        {text("line2", { auto: "address-line2" })}
        <div className="grid gap-4 sm:grid-cols-3">
          {text("area", {})}
          {text("city", { required: true, auto: "address-level2" })}
          <div>
            <label htmlFor="emirate" className={label}>
              {t("emirate")}
            </label>
            <select id="emirate" name="emirate" required defaultValue={v.emirate ?? ""} className={input} aria-invalid={!!described("emirate") || undefined} aria-describedby={described("emirate")}>
              <option value="" disabled>
                {t("chooseEmirate")}
              </option>
              {emirates.map((e) => (
                <option key={e} value={e}>
                  {tem(e)}
                </option>
              ))}
            </select>
            {fieldError("emirate")}
          </div>
        </div>
      </fieldset>

      <fieldset className={section}>
        <legend className={legend}>{t("payment")}</legend>
        {(
          [
            ["COD", t("cod"), t("codHint")],
            ["ONLINE", t("online"), t("onlineHint")],
          ] as const
        ).map(([value, title, hint]) => (
          <label key={value} className="flex cursor-pointer gap-3 rounded-sm border border-line bg-paper p-4 has-[:checked]:border-noir">
            <input type="radio" name="paymentMethod" value={value} defaultChecked={(v.paymentMethod ?? "COD") === value} className="mt-1 accent-[#0b0b0b]" />
            <span>
              <span className="block font-medium">{title}</span>
              <span className="block text-sm text-muted">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className={section}>
        <legend className={legend}>{t("gift")}</legend>
        <label className="flex items-center gap-3">
          <input type="checkbox" name="giftWrap" checked={gift} onChange={(e) => setGift(e.target.checked)} className="size-5 accent-[#0b0b0b]" />
          {t("giftWrap")}
        </label>
        {gift && (
          <div>
            <label htmlFor="giftMessage" className={label}>
              {t("giftMessage")}
            </label>
            <textarea id="giftMessage" name="giftMessage" maxLength={300} rows={3} defaultValue={v.giftMessage} aria-describedby="gift-hint" className={input} />
            <p id="gift-hint" className="mt-1 text-xs text-muted">
              {t("giftHint")}
            </p>
          </div>
        )}
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" name="marketingOptIn" defaultChecked={v.marketingOptIn === "on"} className="size-5 accent-[#0b0b0b]" />
          {t("marketing")}
        </label>
      </fieldset>

      <div className="border-t border-line pt-6">
        <button type="submit" disabled={pending} className="w-full rounded-sm bg-noir px-5 py-4 text-sm font-medium uppercase tracking-[0.2em] text-gold transition hover:bg-noir-soft disabled:opacity-60">
          {pending ? t("placing") : t("place")}
        </button>
        <p className="mt-3 text-center text-xs text-muted">{t("secure")}</p>
      </div>
    </form>
  );
}
