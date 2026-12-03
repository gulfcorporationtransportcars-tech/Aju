"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api, ApiError } from "./api";
import { ACCESS_COOKIE, cookieOptions, REFRESH_COOKIE, REFRESH_MAX_AGE, safeNext } from "./session";
import type { Me } from "./types";

export interface FormState {
  error?: "invalid" | "tooMany" | "outsideUser" | "sessionExpired" | "rejectNeedsNote" | "error";
  message?: string;
  ok?: boolean;
}

const localeOf = (v: FormDataEntryValue | null) => (v === "ar" ? "ar" : "en");

/** Map an API failure to a message key the form can show. */
function failure(e: unknown): FormState {
  if (e instanceof ApiError) {
    if (e.status === 401) return { error: "sessionExpired" };
    if (e.status === 429) return { error: "tooMany" };
    return { error: "error", message: e.message };
  }
  throw e;
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  let tokens: { accessToken: string; refreshToken: string; expiresIn: number };
  try {
    tokens = await api("/auth/login", { method: "POST", body: { email, password }, token: "" });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 400)) return { error: "invalid" };
    return failure(e);
  }
  const me = await api<Me>("/auth/me", { token: tokens.accessToken });
  if (me.type !== "STAFF") {
    await api("/auth/logout", { method: "POST", body: { refreshToken: tokens.refreshToken }, token: "" }).catch(() => undefined);
    return { error: "outsideUser" };
  }
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, tokens.accessToken, cookieOptions(tokens.expiresIn));
  jar.set(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(REFRESH_MAX_AGE));
  const next = safeNext(String(form.get("next") ?? ""), `/${locale}`);
  redirect(next.startsWith("/en") || next.startsWith("/ar") ? next : `/${locale}`);
}

export async function logout(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  const jar = await cookies();
  const refreshToken = jar.get(REFRESH_COOKIE)?.value;
  if (refreshToken) await api("/auth/logout", { method: "POST", body: { refreshToken }, token: "" }).catch(() => undefined);
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  redirect(`/${locale}/login`);
}

export async function decideApproval(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const id = String(form.get("id"));
  const decision = form.get("decision") === "approve" ? "approve" : "reject";
  const note = String(form.get("note") ?? "").trim();
  if (decision === "reject" && !note) return { error: "rejectNeedsNote" };
  try {
    await api(`/approvals/${encodeURIComponent(id)}/${decision}`, { method: "POST", body: note ? { note } : {} });
  } catch (e) {
    return failure(e);
  }
  revalidatePath(`/${locale}`, "layout");
  redirect(`/${locale}/approvals?decided=1`);
}

export async function cancelApproval(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  await api(`/approvals/${encodeURIComponent(String(form.get("id")))}/cancel`, { method: "POST" });
  revalidatePath(`/${locale}`, "layout");
  redirect(`/${locale}/approvals?tab=requested`);
}

export async function delegate(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  try {
    await api("/approvals/delegations", {
      method: "POST",
      body: {
        toUserId: String(form.get("toUserId")),
        // Whole days in Dubai time: from the start of the first day to the end of the last
        startsAt: `${String(form.get("startsAt"))}T00:00:00+04:00`,
        endsAt: `${String(form.get("endsAt"))}T23:59:59+04:00`,
        reason: String(form.get("reason") ?? "").trim() || undefined,
      },
    });
  } catch (e) {
    return failure(e);
  }
  revalidatePath(`/${locale}/approvals/delegation`);
  return { ok: true };
}

export async function revokeDelegation(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  await api(`/approvals/delegations/${encodeURIComponent(String(form.get("id")))}`, { method: "DELETE" });
  revalidatePath(`/${locale}/approvals/delegation`);
}

export async function markNotificationRead(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  await api(`/notifications/${encodeURIComponent(String(form.get("id")))}/read`, { method: "POST" });
  revalidatePath(`/${locale}`, "layout");
}
