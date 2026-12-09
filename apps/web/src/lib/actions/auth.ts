"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api, ApiError } from "../api";
import { failure, FormState, localeOf, opt, str } from "../form-state";
import type { Me } from "../me";
import { ACCESS_COOKIE, cookieOptions, nextFor, REFRESH_COOKIE, REFRESH_MAX_AGE } from "../session";

type Tokens = { accessToken: string; refreshToken: string; expiresIn: number };

/**
 * One sign-in for every outside user. The web server signs in on their behalf and keeps the
 * tokens in httpOnly cookies, then sends each kind of user to their own area. Staff are refused
 * here (their tokens are revoked at once) and pointed to the staff panel.
 */
async function signIn(email: string, password: string): Promise<Me | FormState> {
  let tokens: Tokens;
  try {
    tokens = await api<Tokens>("/auth/login", { method: "POST", body: { email, password }, token: "" });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 400)) return { error: "invalid", values: { email } };
    return failure(e, { email });
  }
  const me = await api<Me>("/auth/me", { token: tokens.accessToken });
  if (me.type === "STAFF") {
    await api("/auth/logout", { method: "POST", body: { refreshToken: tokens.refreshToken }, token: "" }).catch(() => undefined);
    return { error: "staff", values: { email } };
  }
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, tokens.accessToken, cookieOptions(tokens.expiresIn));
  jar.set(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(REFRESH_MAX_AGE));
  return me;
}

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const result = await signIn(str(form, "email").toLowerCase(), String(form.get("password") ?? ""));
  if ("error" in result) return result as FormState;
  redirect(nextFor((result as Me).type, locale, str(form, "next")));
}

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const values = { firstName: str(form, "firstName"), lastName: str(form, "lastName"), email: str(form, "email"), phone: str(form, "phone") };
  const password = String(form.get("password") ?? "");
  try {
    await api("/store/account/signup", {
      method: "POST",
      token: "",
      body: { ...values, lastName: opt(form, "lastName"), phone: opt(form, "phone"), password, locale: locale === "ar" ? "AR" : "EN", marketingOptIn: form.get("marketingOptIn") === "on" },
    });
  } catch (e) {
    if (e instanceof ApiError && e.code === "EMAIL_TAKEN") return { error: "emailTaken", values };
    return failure(e, values);
  }
  const result = await signIn(values.email.toLowerCase(), password);
  if ("error" in result) return result as FormState;
  redirect(nextFor("RETAIL_CUSTOMER", locale, str(form, "next")));
}

export async function logout(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  const jar = await cookies();
  const refreshToken = jar.get(REFRESH_COOKIE)?.value;
  if (refreshToken) await api("/auth/logout", { method: "POST", body: { refreshToken }, token: "" }).catch(() => undefined);
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  redirect(`/${locale}`);
}
