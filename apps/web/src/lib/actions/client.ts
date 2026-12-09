"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { api } from "../api";
import { failure, FormState, localeOf, opt, str } from "../form-state";

const safeId = (v: string) => (/^[A-Za-z0-9_-]{1,60}$/.test(v) ? v : "invalid");

/** Approve a design, or ask for changes (a comment is required for that). */
export async function decideDesign(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const decision = form.get("decision") === "APPROVED" ? "APPROVED" : "CHANGES_REQUESTED";
  const comment = str(form, "comment");
  if (decision === "CHANGES_REQUESTED" && !comment) return { error: "commentRequired", values: { comment } };
  try {
    await api(`/portal/client/creatives/${safeId(str(form, "id"))}/decision`, { method: "POST", body: { decision, comment: comment || undefined } });
  } catch (e) {
    return failure(e, { comment });
  }
  revalidatePath(`/${locale}/client`, "layout");
  // The design leaves the "waiting" state, so the confirmation is shown by the page
  redirect(`/${locale}/client/designs?done=${decision}`);
}

export async function acceptProposal(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  await api(`/portal/client/proposals/${safeId(str(form, "id"))}/accept`, { method: "POST" });
  revalidatePath(`/${locale}/client`, "layout");
  redirect(`/${locale}/client/contracts?accepted=1`);
}

export async function declineProposal(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  await api(`/portal/client/proposals/${safeId(str(form, "id"))}/reject`, { method: "POST", body: { reason: opt(form, "reason") } });
  revalidatePath(`/${locale}/client`, "layout");
  redirect(`/${locale}/client/proposals?declined=1`);
}

export async function signContract(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  try {
    await api(`/portal/client/contracts/${safeId(str(form, "id"))}/sign`, { method: "POST" });
  } catch (e) {
    return failure(e);
  }
  revalidatePath(`/${locale}/client`, "layout");
  return { ok: true };
}
