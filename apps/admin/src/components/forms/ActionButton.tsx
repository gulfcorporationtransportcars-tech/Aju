"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useRef } from "react";
import { runAction } from "@/lib/forms/actions";
import { ACTIONS, type ActionKey } from "@/lib/forms/registry";
import type { ActionSpec, FormState, Option } from "@/lib/forms/types";
import { FieldInput } from "./Form";

const TONE = {
  primary: "bg-noir text-gold hover:bg-noir-soft",
  danger: "border border-danger/40 text-danger hover:bg-danger-bg",
  default: "border border-line bg-paper hover:border-gold-deep",
} as const;

/**
 * A button for one step in a record's life (submit, send, confirm, cancel…). Steps that need
 * a little input (a reason, a date) open a small form first; risky ones ask to confirm.
 */
export function ActionButton({ action, id, options = {} }: { action: ActionKey; id?: string; options?: Record<string, Option[]> }) {
  const spec = ACTIONS[action] as ActionSpec;
  const locale = useLocale();
  const ta = useTranslations("act");
  const tc = useTranslations("confirm");
  const tu = useTranslations("ui");
  const [state, run, pending] = useActionState<FormState, FormData>(runAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  const tone = TONE[spec.tone ?? "default"];
  const error = state.error ? (state.error === "checkFields" ? Object.values(state.fieldErrors ?? {}).join(" ") || tu("checkFields") : state.error === "error" ? tu("error") : state.error === "sessionExpired" ? tu("sessionExpired") : state.error) : null;
  const hidden = (
    <>
      <input type="hidden" name="__action" value={action} />
      <input type="hidden" name="__locale" value={locale} />
      {id && <input type="hidden" name="__id" value={id} />}
    </>
  );
  const onSubmit = (e: React.FormEvent) => {
    if (spec.confirm && !window.confirm(tc(spec.confirm))) e.preventDefault();
  };

  if (spec.fields?.length) {
    return (
      <details className="group relative">
        <summary className={`inline-flex cursor-pointer list-none items-center rounded-md px-4 py-2 text-sm font-medium ${tone}`}>{ta(spec.label)}</summary>
        <form ref={formRef} action={run} onSubmit={onSubmit} className="absolute end-0 z-20 mt-2 w-80 max-w-[90vw] space-y-3 rounded-lg border border-line bg-paper p-4 shadow-lg">
          {hidden}
          {spec.fields.map((f) => (
            <FieldInput key={f.name} field={f} name={f.name} options={options} error={state.fieldErrors?.[f.name]} />
          ))}
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
          <button type="submit" disabled={pending} className={`w-full rounded-md px-4 py-2 text-sm font-medium ${tone} disabled:opacity-60`}>
            {ta(spec.label)}
          </button>
        </form>
      </details>
    );
  }
  return (
    <form action={run} onSubmit={onSubmit} className="inline-flex flex-col items-start">
      {hidden}
      <button type="submit" disabled={pending} className={`rounded-md px-4 py-2 text-sm font-medium ${tone} disabled:opacity-60`}>
        {ta(spec.label)}
      </button>
      {error && (
        <span role="alert" className="mt-1 max-w-xs text-xs text-danger">
          {error}
        </span>
      )}
    </form>
  );
}
