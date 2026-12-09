"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { submitLead } from "@/lib/actions/public";
import type { FormState } from "@/lib/form-state";
import { input, label } from "./ui";

export interface LeadField {
  key: string;
  labelEn: string;
  labelAr?: string;
  type: "text" | "email" | "phone" | "textarea" | "select" | "file";
  required: boolean;
  options?: string[];
}

/** The enquiry form on a landing page. The answers become a CRM lead for the campaign. */
export function LeadForm({ slug, fields, ar, buttonText, utm }: { slug: string; fields: LeadField[]; ar: boolean; buttonText?: string; utm: Record<string, string | undefined> }) {
  const t = useTranslations("lp");
  const tc = useTranslations("common");
  const [state, action, pending] = useActionState<FormState, FormData>(submitLead, {});
  // File upload needs file storage (Step 8): those fields are left out for now
  const shown = fields.filter((f) => f.type !== "file");
  if (state.ok) {
    return (
      <p role="status" className="rounded-sm border border-good/30 bg-good-bg px-4 py-4 text-good">
        {state.message || t("thanks")}
      </p>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="fields" value={shown.map((f) => f.key).join(",")} />
      {Object.entries(utm).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      {shown.map((f) => {
        const id = `f_${f.key}`;
        const text = ar ? (f.labelAr ?? f.labelEn) : f.labelEn;
        const bad = !!state.fields?.[f.key];
        const common = { id, name: id, required: f.required, defaultValue: state.values?.[f.key], "aria-invalid": bad || undefined, "aria-describedby": bad ? `${id}-err` : undefined, className: input };
        return (
          <div key={f.key}>
            <label htmlFor={id} className={label}>
              {text}
              {/* The field's "required" attribute tells screen readers; the star is for the eye */}
              {f.required && <span aria-hidden> *</span>}
            </label>
            {f.type === "textarea" ? (
              <textarea rows={4} {...common} />
            ) : f.type === "select" ? (
              <select {...common} defaultValue={state.values?.[f.key] ?? ""}>
                <option value="">{t("choose")}</option>
                {(f.options ?? []).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : (
              <input type={f.type === "phone" ? "tel" : f.type} dir={f.type === "email" || f.type === "phone" ? "ltr" : undefined} autoComplete={f.type === "email" ? "email" : f.type === "phone" ? "tel" : undefined} {...common} />
            )}
            {bad && (
              <p id={`${id}-err`} className="mt-1 text-xs text-danger">
                {tc("fieldError")}
              </p>
            )}
          </div>
        );
      })}
      {state.error && (
        <p role="alert" className="rounded-sm border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">
          {state.error === "missing" ? t("missing") : state.error === "tooMany" ? tc("tooMany") : (state.message ?? tc("error"))}
        </p>
      )}
      <button type="submit" disabled={pending} className="w-full rounded-sm bg-noir px-5 py-3.5 text-sm font-medium uppercase tracking-[0.18em] text-gold hover:bg-noir-soft disabled:opacity-60">
        {pending ? t("sending") : buttonText || t("send")}
      </button>
    </form>
  );
}
