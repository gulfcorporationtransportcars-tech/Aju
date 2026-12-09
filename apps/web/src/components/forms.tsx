"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { login, signup } from "@/lib/actions/auth";
import { unsubscribe } from "@/lib/actions/public";
import { findOrder } from "@/lib/actions/shop";
import type { FormState } from "@/lib/form-state";
import { btn, input, label } from "./ui";

function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-sm border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}

/** The one sign-in for shoppers, trade customers and advertising clients. */
export function LoginForm({ next, staffUrl }: { next?: string; staffUrl: string }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(login, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="locale" value={locale} />
      {next && <input type="hidden" name="next" value={next} />}
      <div>
        <label htmlFor="email" className={label}>
          {t("email")}
        </label>
        <input id="email" name="email" type="email" autoComplete="username" required dir="ltr" defaultValue={state.values?.email} className={input} />
      </div>
      <div>
        <label htmlFor="password" className={label}>
          {t("password")}
        </label>
        <input id="password" name="password" type="password" autoComplete="current-password" required dir="ltr" className={input} />
      </div>
      {state.error === "staff" ? (
        <ErrorBox>
          {t("staff")}{" "}
          <a href={staffUrl} className="font-medium underline underline-offset-4">
            {t("staffLink")}
          </a>
        </ErrorBox>
      ) : state.error ? (
        <ErrorBox>{state.error === "invalid" ? t("invalid") : state.error === "tooMany" ? tc("tooMany") : tc("error")}</ErrorBox>
      ) : null}
      <button type="submit" disabled={pending} className={`${btn.primary} w-full`}>
        {pending ? t("submitting") : t("submit")}
      </button>
    </form>
  );
}

export function SignupForm({ next }: { next?: string }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(signup, {});
  const v = state.values ?? {};
  const bad = (k: string) => (state.fields?.[k] ? <p className="mt-1 text-xs text-danger">{k === "password" ? t("passwordHint") : tc("fieldError")}</p> : null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="locale" value={locale} />
      {next && <input type="hidden" name="next" value={next} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="firstName" className={label}>{t("firstName")}</label>
          <input id="firstName" name="firstName" required autoComplete="given-name" defaultValue={v.firstName} className={input} />
          {bad("firstName")}
        </div>
        <div>
          <label htmlFor="lastName" className={label}>{t("lastName")}</label>
          <input id="lastName" name="lastName" autoComplete="family-name" defaultValue={v.lastName} className={input} />
        </div>
      </div>
      <div>
        <label htmlFor="su-email" className={label}>{t("email")}</label>
        <input id="su-email" name="email" type="email" required autoComplete="email" dir="ltr" defaultValue={v.email} className={input} />
        {bad("email")}
      </div>
      <div>
        <label htmlFor="su-phone" className={label}>
          {t("phone")} <span className="text-xs font-normal text-muted">({tc("optional")})</span>
        </label>
        <input id="su-phone" name="phone" type="tel" autoComplete="tel" dir="ltr" defaultValue={v.phone} className={input} />
        {bad("phone")}
      </div>
      <div>
        <label htmlFor="su-password" className={label}>{t("password")}</label>
        <input id="su-password" name="password" type="password" required minLength={10} autoComplete="new-password" dir="ltr" aria-describedby="pw-hint" className={input} />
        <p id="pw-hint" className="mt-1 text-xs text-muted">{t("passwordHint")}</p>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" name="marketingOptIn" className="size-5 accent-[#0b0b0b]" />
        {t("marketing")}
      </label>
      {state.error && <ErrorBox>{state.error === "emailTaken" ? t("emailTaken") : state.error === "tooMany" ? tc("tooMany") : state.fields ? tc("fieldError") : tc("error")}</ErrorBox>}
      <button type="submit" disabled={pending} className={`${btn.primary} w-full`}>
        {pending ? tc("wait") : t("signupSubmit")}
      </button>
    </form>
  );
}

export function OrderLookupForm() {
  const t = useTranslations("order");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(findOrder, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="locale" value={locale} />
      <div>
        <label htmlFor="number" className={label}>{t("number")}</label>
        <input id="number" name="number" required dir="ltr" placeholder="LUX-WEB-2026-0001" defaultValue={state.values?.number} className={`${input} uppercase`} />
      </div>
      <div>
        <label htmlFor="lk-email" className={label}>{t("email")}</label>
        <input id="lk-email" name="email" type="email" required dir="ltr" defaultValue={state.values?.email} className={input} />
      </div>
      {state.error && <ErrorBox>{state.error === "notFound" ? t("notFound") : state.error === "tooMany" ? tc("tooMany") : tc("error")}</ErrorBox>}
      <button type="submit" disabled={pending} className={`${btn.primary} w-full`}>
        {pending ? tc("wait") : t("find")}
      </button>
    </form>
  );
}

export function UnsubscribeForm({ initial }: { initial: { channel?: string; address?: string } }) {
  const t = useTranslations("unsubscribe");
  const tc = useTranslations("common");
  const [state, action, pending] = useActionState<FormState, FormData>(unsubscribe, {});
  if (state.ok) {
    return (
      <p role="status" className="rounded-sm border border-good/30 bg-good-bg px-4 py-3 text-good">
        {t("done")}
      </p>
    );
  }
  const channel = state.values?.channel ?? initial.channel ?? "EMAIL";
  return (
    <form action={action} className="space-y-4">
      <fieldset>
        <legend className={label}>{t("channel")}</legend>
        <div className="flex flex-wrap gap-4">
          {(["EMAIL", "WHATSAPP", "SMS"] as const).map((c) => (
            <label key={c} className="flex items-center gap-2">
              <input type="radio" name="channel" value={c} defaultChecked={channel === c} className="accent-[#0b0b0b]" />
              {t(c)}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="address" className={label}>{t("address")}</label>
        <input id="address" name="address" required minLength={3} dir="ltr" defaultValue={state.values?.address ?? initial.address} className={input} />
      </div>
      {state.error && <ErrorBox>{state.error === "tooMany" ? tc("tooMany") : state.fields ? tc("fieldError") : tc("error")}</ErrorBox>}
      <button type="submit" disabled={pending} className={btn.primary}>
        {pending ? tc("wait") : t("submit")}
      </button>
    </form>
  );
}
