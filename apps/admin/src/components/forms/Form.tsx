"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { submitForm } from "@/lib/forms/actions";
import { unflatten } from "@/lib/forms/body";
import { FORMS, type FormKey } from "@/lib/forms/registry";
import type { Field, FormState, Option } from "@/lib/forms/types";

type Values = Record<string, unknown>;

/** Label for a field: its translation, or the name made readable if there is none yet. */
export function useFieldLabel() {
  const t = useTranslations("f");
  return (f: Field) => {
    const key = f.label ?? f.name.split(".").pop()!;
    return t.has(key) ? t(key) : key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
  };
}

function useOptionLabel() {
  const t = useTranslations("e");
  return (v: string) => (t.has(v) ? t(v) : v.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()));
}

const get = (values: Values | undefined, path: string): unknown =>
  path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), values);

const asText = (v: unknown, f: Field): string => {
  if (v === null || v === undefined) return f.type === "const" ? "" : "";
  if (f.type === "date" && typeof v === "string") return v.slice(0, 10);
  // Stored times are UTC; the input shows them in Dubai time (UTC+4)
  if (f.type === "datetime" && typeof v === "string" && v.endsWith("Z")) return new Date(new Date(v).getTime() + 4 * 3_600_000).toISOString().slice(0, 16);
  if (f.type === "tags" && Array.isArray(v)) return v.join(", ");
  return String(v);
};

/**
 * Draws a form from the registry. `options` supplies dynamic choices (brands, variants…),
 * `defaults` the current values for edit forms, `id` the record the API path needs.
 */
export function Form({ form, id, defaults, options = {}, columns = 2, compact = false }: { form: FormKey; id?: string; defaults?: Values; options?: Record<string, Option[]>; columns?: 1 | 2 | 3; compact?: boolean }) {
  const spec = FORMS[form] as { fields: Field[]; submit?: string };
  const locale = useLocale();
  const t = useTranslations("ui");
  const ta = useTranslations("act");
  const [state, action, pending] = useActionState<FormState, FormData>(submitForm, {});
  // After a failed save, show what was typed rather than the original values
  const shown = state.values ? (unflatten(state.values) as Values) : defaults;
  const errorText = state.error ? (state.error === "checkFields" ? t("checkFields") : state.error === "sessionExpired" ? t("sessionExpired") : state.error === "error" ? t("error") : state.error) : null;
  const grid = columns === 1 ? "" : columns === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3";
  return (
    <form action={action} className={compact ? "space-y-3" : "space-y-5"} noValidate>
      <input type="hidden" name="__form" value={form} />
      <input type="hidden" name="__locale" value={locale} />
      {id && <input type="hidden" name="__id" value={id} />}
      <div className={`grid gap-4 ${grid}`}>
        {spec.fields
          .filter((f) => f.type === "hidden" && !f.from)
          .map((f) => (
            <input key={f.name} type="hidden" name={f.name} value={asText(get(shown, f.name), f)} />
          ))}
        {spec.fields
          .filter((f) => f.type !== "const" && f.type !== "hidden")
          .map((f) =>
            f.type === "lines" ? (
              <div key={f.name} className="min-w-0 sm:col-span-full">
                <Lines field={f} defaults={((get(shown, f.name) as Values[] | undefined) ?? []).filter(Boolean)} options={options} errors={state.fieldErrors ?? {}} />
              </div>
            ) : (
              <FieldInput key={f.name} field={f} name={f.name} value={get(shown, f.name)} options={options} error={state.fieldErrors?.[f.name]} />
            ),
          )}
      </div>
      {errorText && (
        <p role="alert" className="rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">
          {errorText}
          {state.fieldErrors && Object.keys(state.fieldErrors).length > 0 && (
            <ul className="mt-1 list-inside list-disc text-xs">
              {Object.entries(state.fieldErrors).map(([k, m]) => (
                <li key={k}>
                  {k === "_" ? "" : `${k}: `}
                  {m}
                </li>
              ))}
            </ul>
          )}
        </p>
      )}
      {state.ok && (
        <p role="status" className="rounded-md bg-good-bg px-3 py-2 text-sm text-good">
          ✓ {t("saved")}
        </p>
      )}
      <button type="submit" disabled={pending} className="rounded-md bg-noir px-5 py-2.5 text-sm font-medium text-gold hover:bg-noir-soft disabled:opacity-60">
        {pending ? t("saving") : ta(spec.submit ?? "save")}
      </button>
    </form>
  );
}

const inputCls = "w-full rounded-md border border-line bg-paper px-3 py-2 text-sm aria-[invalid=true]:border-danger";

export function FieldInput({ field: f, name, value, options, error, bare = false }: { field: Field; name: string; value?: unknown; options: Record<string, Option[]>; error?: string; bare?: boolean }) {
  const label = useFieldLabel();
  const optionLabel = useOptionLabel();
  const th = useTranslations("help");
  const tu = useTranslations("ui");
  // Unique per form instance: a page can show the same form several times (e.g. one per brand)
  const id = `${useId()}-${name.replace(/\./g, "-")}`;
  const common = { id, name, required: f.required, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-err` : undefined, dir: f.ltr ? "ltr" : undefined } as const;
  const text = asText(value, f);
  let control: React.ReactNode;
  switch (f.type) {
    case "display":
      control = <span className="block py-2 text-sm">{text || "—"}</span>;
      break;
    case "textarea":
      control = <textarea {...common} defaultValue={text} rows={3} className={inputCls} />;
      break;
    case "json":
      control = <textarea {...common} dir="ltr" defaultValue={typeof value === "object" && value !== null ? JSON.stringify(value, null, 2) : text} rows={10} className={`${inputCls} font-mono text-xs`} />;
      break;
    case "checkbox":
      control = <input {...common} type="checkbox" defaultChecked={value === true} className="size-4 accent-[var(--color-gold-deep)]" />;
      break;
    case "multiselect": {
      const opts: Option[] = f.optionsFrom ? (options[f.optionsFrom] ?? []) : (f.options ?? []).map((v) => ({ value: v, label: optionLabel(v) }));
      // After a failed save the ticked values come back joined with a separator
      const picked = new Set(Array.isArray(value) ? value.map(String) : typeof value === "string" ? value.split("\u001f") : []);
      control = (
        <div role="group" aria-labelledby={`${id}-label`} className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-line bg-paper p-2">
          {opts.length === 0 && <p className="text-xs text-muted">—</p>}
          {opts.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={name} value={o.value} defaultChecked={picked.has(o.value)} className="size-4 accent-[var(--color-gold-deep)]" />
              {o.label}
            </label>
          ))}
        </div>
      );
      break;
    }
    case "select": {
      const opts: Option[] = f.optionsFrom ? (options[f.optionsFrom] ?? []) : (f.options ?? []).map((v) => ({ value: v, label: optionLabel(v) }));
      control = (
        <select {...common} defaultValue={text} className={inputCls}>
          {!f.required || !text ? <option value="">{f.required ? tu("choose") : "—"}</option> : null}
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
      break;
    }
    default: {
      const type = f.type === "money" || f.type === "decimal" || f.type === "percent" ? "text" : f.type === "number" ? "number" : f.type === "tags" ? "text" : f.type === "datetime" ? "datetime-local" : f.type;
      const inputMode = f.type === "money" || f.type === "decimal" || f.type === "percent" ? "decimal" : f.type === "number" ? "numeric" : undefined;
      control = <input {...common} type={type} inputMode={inputMode} defaultValue={text} min={f.min} max={f.max} placeholder={f.placeholder} autoComplete="off" className={`${inputCls} ${inputMode ? "tabular-nums" : ""}`} />;
    }
  }
  if (bare)
    return (
      <div>
        {control}
        {error && (
          <p id={`${id}-err`} className="mt-1 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    );
  return (
    <div className={f.wide || f.type === "textarea" || f.type === "json" ? "sm:col-span-full" : ""}>
      {/* The star and unit sit outside <label> so the field's name is just its label */}
      <div className={`mb-1 flex items-center gap-1 text-sm font-medium ${f.type === "checkbox" ? "flex-row-reverse justify-end" : ""}`}>
        {f.type === "multiselect" ? <span id={`${id}-label`}>{label(f)}</span> : <label htmlFor={id}>{label(f)}</label>}
        {f.required && <span aria-hidden className="text-danger">*</span>}
        {f.type === "money" && <span aria-hidden className="text-xs font-normal text-muted">(AED)</span>}
        {f.type === "percent" && <span aria-hidden className="text-xs font-normal text-muted">(%)</span>}
        {f.type === "checkbox" && control}
      </div>
      {f.type !== "checkbox" && control}
      {f.help && th.has(f.help) && <p className="mt-1 text-xs text-muted">{th(f.help)}</p>}
      {error && (
        <p id={`${id}-err`} className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Repeating rows (order lines etc.). Rows can be added and removed; empty rows are ignored. */
function Lines({ field, defaults, options, errors }: { field: Field; defaults: Values[]; options: Record<string, Option[]>; errors: Record<string, string> }) {
  const label = useFieldLabel();
  const t = useTranslations("ui");
  const start = Math.max(defaults.length, field.minRows ?? 1);
  const [rows, setRows] = useState(() => Array.from({ length: start }, (_, i) => i));
  const [next, setNext] = useState(start);
  const subs = field.fields ?? [];
  return (
    // min-w-0: a fieldset otherwise refuses to shrink, and its wide table would push the whole page sideways on phones
    <fieldset className="min-w-0 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-medium">
        {label(field)}
        {field.required && <span aria-hidden className="text-danger"> *</span>}
      </legend>
      {errors[field.name] && <p className="mb-2 text-xs text-danger">{errors[field.name]}</p>}
      {/* relative: keeps the screen-reader-only labels inside the scroll box */}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr>
              {subs
                .filter((s) => s.type !== "const" && s.type !== "hidden")
                .map((s) => (
                  <th key={s.name} scope="col" className="px-1 pb-1 text-start text-xs font-medium text-muted">
                    {label(s)}
                    {s.required && <span aria-hidden className="text-danger"> *</span>}
                  </th>
                ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => (
              <tr key={r} className="align-top">
                {subs
                  .filter((s) => s.type === "hidden")
                  .map((s) => (
                    <input key={s.name} type="hidden" name={`${field.name}.${r}.${s.name}`} value={asText(get(defaults[idx], s.name), s)} />
                  ))}
                {subs
                  .filter((s) => s.type !== "const" && s.type !== "hidden")
                  .map((s) => (
                    <td key={s.name} className="p-1">
                      <span className="sr-only">{label(s)}</span>
                      <FieldInput bare field={s} name={`${field.name}.${r}.${s.name}`} value={get(defaults[idx], s.name)} options={options} error={errors[`${field.name}.${r}.${s.name}`]} />
                    </td>
                  ))}
                <td className="p-1">
                  {rows.length > 1 && (
                    <button type="button" onClick={() => setRows((xs) => xs.filter((x) => x !== r))} aria-label={t("removeLine")} className="rounded px-2 py-2 text-muted hover:text-danger">
                      ×
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        onClick={() => {
          setRows((xs) => [...xs, next]);
          setNext((n) => n + 1);
        }}
        className="mt-2 rounded-md border border-dashed border-line px-3 py-1.5 text-sm text-muted hover:text-ink"
      >
        + {t("addLine")}
      </button>
    </fieldset>
  );
}
