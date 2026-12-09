"use server";

import { api } from "../api";
import { failure, FormState, str } from "../form-state";

const UTM = /^[A-Za-z0-9 _.+-]{1,100}$/;

/** A landing page enquiry → the API saves it as a CRM lead and credits the campaign. */
export async function submitLead(_: FormState, form: FormData): Promise<FormState> {
  const slug = str(form, "slug");
  const keys = String(form.get("fields") ?? "").split(",").filter((k) => /^[a-zA-Z][a-zA-Z0-9]*$/.test(k));
  const data = Object.fromEntries(keys.map((k) => [k, str(form, `f_${k}`)]).filter(([, v]) => v !== ""));
  const utm = (k: string) => {
    const v = str(form, k);
    return UTM.test(v) ? v : undefined;
  };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return { error: "api" };
  try {
    const res = await api<{ message: string }>(`/public/lp/${slug}/submit`, { method: "POST", token: "", body: { data, utmSource: utm("utmSource"), utmMedium: utm("utmMedium"), utmCampaign: utm("utmCampaign") } });
    return { ok: true, message: res.message };
  } catch (e) {
    const f = failure(e, data as Record<string, string>);
    const missing = (e as { body?: { missing?: string[] } }).body?.missing;
    return missing?.length ? { ...f, error: "missing", fields: Object.fromEntries(missing.map((m) => [m, "required"])) } : f;
  }
}

export async function unsubscribe(_: FormState, form: FormData): Promise<FormState> {
  const channel = ["EMAIL", "WHATSAPP", "SMS"].includes(str(form, "channel")) ? str(form, "channel") : "EMAIL";
  const address = str(form, "address");
  try {
    await api("/public/unsubscribe", { method: "POST", token: "", body: { channel, address } });
  } catch (e) {
    return failure(e, { channel, address });
  }
  return { ok: true };
}
