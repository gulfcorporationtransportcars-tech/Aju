import { ApiError } from "./api";

/** What a server action hands back to its form. */
export interface FormState {
  /** A message key the form translates (e.g. "invalid"), or "api" to show `message` as given. */
  error?: string;
  message?: string;
  /** Field → the API's message for it. */
  fields?: Record<string, string>;
  /** What was typed, so a failed save doesn't clear the form. */
  values?: Record<string, string>;
  ok?: boolean;
  /** Extra numbers for the message (e.g. how many are available). */
  params?: Record<string, string | number>;
}

export const localeOf = (v: FormDataEntryValue | null) => (v === "ar" ? "ar" : "en");
export const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
export const opt = (form: FormData, key: string) => str(form, key) || undefined;

/** Map an API failure to something the form can show; anything unexpected is re-thrown. */
export function failure(e: unknown, values?: Record<string, string>): FormState {
  if (e instanceof ApiError) {
    if (e.status === 401) return { error: "sessionExpired", values };
    if (e.status === 429) return { error: "tooMany", values };
    const body = e.body as { errors?: { field: string; message: string }[] } | null;
    const fields = body?.errors ? Object.fromEntries(body.errors.map((x) => [x.field, x.message])) : undefined;
    return { error: e.code ?? "api", message: e.message, fields, values };
  }
  throw e;
}
