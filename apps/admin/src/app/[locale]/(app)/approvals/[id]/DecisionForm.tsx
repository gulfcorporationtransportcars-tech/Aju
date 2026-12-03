"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { decideApproval, type FormState } from "@/lib/actions";

/** Approve or reject, with a note. A rejection must say why (the requester sees it). */
export function DecisionForm({ id, locale }: { id: string; locale: string }) {
  const t = useTranslations("approvals");
  const tc = useTranslations("common");
  const [state, action, pending] = useActionState<FormState, FormData>(decideApproval, {});
  const error = state.error === "rejectNeedsNote" ? t("rejectNeedsNote") : state.error === "sessionExpired" ? tc("sessionExpired") : state.error ? (state.message ?? tc("error")) : null;
  return (
    <form action={action} className="rounded-lg border border-line bg-paper p-4 sm:p-5">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="locale" value={locale} />
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{t("note")}</span>
        <textarea name="note" rows={4} maxLength={1000} placeholder={t("notePlaceholder")} className="w-full rounded-md border border-line px-3 py-2 text-sm" />
      </label>
      {error && (
        <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="submit" name="decision" value="reject" disabled={pending} className="rounded-md border border-danger/40 px-4 py-3 text-sm font-medium text-danger hover:bg-danger-bg disabled:opacity-60">
          {t("reject")}
        </button>
        <button type="submit" name="decision" value="approve" disabled={pending} className="rounded-md bg-noir px-4 py-3 text-sm font-medium text-gold hover:bg-noir-soft disabled:opacity-60">
          {t("approve")}
        </button>
      </div>
    </form>
  );
}
