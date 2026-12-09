"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { api, ApiError } from "../api";
import { buildBody, fieldErrors, safeId } from "./body";
import { ACTIONS, FORMS } from "./registry";
import type { ActionSpec, FormSpec, FormState } from "./types";

const fill = (template: string, id: string | null, rid?: string | null) =>
  template.replace(":id", id ?? "").replace(":rid", rid ?? "");

/** Repeated keys (several ticked boxes of one multi-choice field) are kept, joined with a separator. */
const MULTI_SEP = "\u001f";
function toMap(form: FormData) {
  const m = new Map<string, string>();
  for (const [k, v] of form.entries()) if (typeof v === "string") m.set(k, m.has(k) ? `${m.get(k)}${MULTI_SEP}${v}` : v);
  return m;
}

/** What the person typed (never passwords or the form's own hidden keys), to put back after a failed save. */
function typed(form: FormData, passwords: string[]) {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string" && !k.startsWith("__") && !k.startsWith("$ACTION") && !passwords.includes(k)) out[k] = k in out ? `${out[k]}${MULTI_SEP}${v}` : v;
  return out;
}

function failure(e: unknown, values?: Record<string, string>): FormState {
  if (!(e instanceof ApiError)) throw e;
  if (e.status === 401) return { error: "sessionExpired", values };
  const errs = fieldErrors(e.body);
  return { error: Object.keys(errs).length ? "checkFields" : e.message, fieldErrors: errs, values };
}

/** Send a form described in the registry. The form says which entry; the entry says which API call. */
export async function submitForm(_: FormState, form: FormData): Promise<FormState> {
  const key = String(form.get("__form") ?? "");
  const spec: FormSpec | null = Object.prototype.hasOwnProperty.call(FORMS, key) ? (FORMS as Record<string, FormSpec>)[key] : null;
  if (!spec) return { error: "error" };
  const locale = form.get("__locale") === "ar" ? "ar" : "en";
  const id = safeId(String(form.get("__id") ?? ""));
  if (spec.path.includes(":id") && !id) return { error: "error" };
  let result: unknown;
  try {
    result = await api(fill(spec.path, id), { method: spec.method, body: buildBody(spec.fields, toMap(form), spec.clearEmpty) });
  } catch (e) {
    return failure(e, typed(form, spec.fields.filter((f) => f.type === "password").map((f) => f.name)));
  }
  revalidatePath(`/${locale}`, "layout");
  if (spec.redirect) {
    const rid = safeId((result as { id?: string } | null)?.id ?? null);
    redirect(`/${locale}${fill(spec.redirect, id, rid)}`);
  }
  return { ok: true };
}

/** Run a one-click action (submit, confirm, cancel…), optionally with a small input such as a reason. */
export async function runAction(_: FormState, form: FormData): Promise<FormState> {
  const key = String(form.get("__action") ?? "");
  const spec: ActionSpec | null = Object.prototype.hasOwnProperty.call(ACTIONS, key) ? (ACTIONS as Record<string, ActionSpec>)[key] : null;
  if (!spec) return { error: "error" };
  const locale = form.get("__locale") === "ar" ? "ar" : "en";
  const id = safeId(String(form.get("__id") ?? ""));
  if (spec.path.includes(":id") && !id) return { error: "error" };
  let result: unknown;
  try {
    result = await api(fill(spec.path, id), { method: spec.method, body: spec.method === "DELETE" ? undefined : buildBody(spec.fields ?? [], toMap(form)) });
  } catch (e) {
    return failure(e);
  }
  revalidatePath(`/${locale}`, "layout");
  if (spec.redirect) redirect(`/${locale}${fill(spec.redirect, id, safeId((result as { id?: string } | null)?.id ?? null))}`);
  return { ok: true };
}
