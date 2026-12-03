"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { login, type FormState } from "@/lib/actions";

export function LoginForm({ locale, next }: { locale: string; next?: string }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const [state, action, pending] = useActionState<FormState, FormData>(login, {});
  const error = state.error === "invalid" || state.error === "tooMany" || state.error === "outsideUser" ? t(state.error) : state.error ? tc("error") : null;
  return (
    <form action={action} className="space-y-4" noValidate={false}>
      <input type="hidden" name="locale" value={locale} />
      {next && <input type="hidden" name="next" value={next} />}
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{t("email")}</span>
        <input name="email" type="email" autoComplete="username" required dir="ltr" className="w-full rounded-md border border-line bg-paper px-3 py-2.5 text-base" />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{t("password")}</span>
        <input name="password" type="password" autoComplete="current-password" required dir="ltr" className="w-full rounded-md border border-line bg-paper px-3 py-2.5 text-base" />
      </label>
      {error && (
        <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="w-full rounded-md bg-noir px-4 py-3 font-medium text-gold transition hover:bg-noir-soft disabled:opacity-60">
        {pending ? t("submitting") : t("submit")}
      </button>
    </form>
  );
}
