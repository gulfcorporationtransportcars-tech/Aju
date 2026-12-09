"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { decideDesign, signContract } from "@/lib/actions/client";
import type { FormState } from "@/lib/form-state";
import { btn, input, label } from "../ui";

/** Approve a design, or ask for changes with a comment (required). */
export function DesignDecision({ id, title }: { id: string; title: string }) {
  const t = useTranslations("client");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(decideDesign, {});
  const err = state.error === "commentRequired" ? t("commentRequired") : state.error ? (state.message ?? tc("error")) : null;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={id} />
      <div>
        <label htmlFor={`c-${id}`} className={label}>
          {t("comment")}
        </label>
        <textarea id={`c-${id}`} name="comment" rows={3} maxLength={2000} defaultValue={state.values?.comment} aria-invalid={state.error === "commentRequired" || undefined} aria-describedby={err ? `e-${id}` : undefined} className={input} />
      </div>
      {err && (
        <p id={`e-${id}`} role="alert" className="text-sm text-danger">
          {err}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="decision" value="APPROVED" disabled={pending} className={btn.primary} aria-label={`${t("approve")}: ${title}`}>
          {t("approve")}
        </button>
        <button type="submit" name="decision" value="CHANGES_REQUESTED" disabled={pending} className={btn.secondary} aria-label={`${t("requestChanges")}: ${title}`}>
          {t("requestChanges")}
        </button>
      </div>
    </form>
  );
}

export function SignContract({ id }: { id: string }) {
  const t = useTranslations("client");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(signContract, {});
  if (state.ok) return <p role="status" className="text-sm text-good">{t("signedDone")}</p>;
  return (
    <form action={action}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className={btn.primary}>
        {pending ? tc("wait") : t("sign")}
      </button>
      {state.error && <p role="alert" className="mt-2 text-sm text-danger">{state.message ?? tc("error")}</p>}
    </form>
  );
}
