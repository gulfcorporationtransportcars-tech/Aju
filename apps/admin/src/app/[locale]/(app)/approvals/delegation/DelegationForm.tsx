"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { delegate, type FormState } from "@/lib/actions";

export function DelegationForm({ locale, people }: { locale: string; people: { id: string; name: string }[] }) {
  const t = useTranslations("approvals");
  const tc = useTranslations("common");
  const [state, action, pending] = useActionState<FormState, FormData>(delegate, {});
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date());
  return (
    <form action={action} className="space-y-3 rounded-lg border border-line bg-paper p-4 sm:p-5">
      <input type="hidden" name="locale" value={locale} />
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{t("delegateTo")}</span>
        <select name="toUserId" required className="w-full rounded-md border border-line bg-paper px-3 py-2.5 text-sm">
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">{t("from")}</span>
          <input type="date" name="startsAt" required min={today} defaultValue={today} className="w-full rounded-md border border-line px-3 py-2 text-sm" />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">{t("until")}</span>
          <input type="date" name="endsAt" required min={today} className="w-full rounded-md border border-line px-3 py-2 text-sm" />
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">{t("reason")}</span>
        <input name="reason" maxLength={200} className="w-full rounded-md border border-line px-3 py-2 text-sm" />
      </label>
      {state.error && (
        <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
          {state.message ?? tc("error")}
        </p>
      )}
      {state.ok && (
        <p role="status" className="rounded-md bg-good-bg px-3 py-2 text-sm text-good">
          ✓ {t("delegationSaved")}
        </p>
      )}
      <button type="submit" disabled={pending || people.length === 0} className="w-full rounded-md bg-noir px-4 py-2.5 text-sm font-medium text-gold disabled:opacity-60">
        {t("addDelegation")}
      </button>
    </form>
  );
}
