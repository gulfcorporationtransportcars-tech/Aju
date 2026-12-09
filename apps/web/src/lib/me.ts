import "server-only";
import { setRequestLocale } from "next-intl/server";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { api, ApiError } from "./api";
import { ACCESS_COOKIE, homeFor } from "./session";

export type UserType = "STAFF" | "B2B_CUSTOMER" | "AD_CLIENT" | "RETAIL_CUSTOMER";

export interface Me {
  id: string;
  type: UserType;
  email: string;
  fullName: string;
  locale: "EN" | "AR";
  customerId: string | null;
  adClientId: string | null;
  roleKey: string | null;
  permissions: string[];
}

/** The signed-in user, fetched once per request. null when not signed in (or signed in as staff). */
export const getMe = cache(async (): Promise<Me | null> => {
  if (!(await cookies()).get(ACCESS_COOKIE)) return null;
  try {
    const me = await api<Me>("/auth/me");
    return me.type === "STAFF" ? null : me;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
});

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** First value of a search parameter. */
export const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/**
 * The start of every signed-in page: the language, then the user, who must be of this type.
 * Not signed in → the sign-in page (coming back here after). Another kind of account → their own area.
 */
export async function portalPage(params: Promise<{ locale: string }>, type: UserType, here: string): Promise<{ locale: string; me: Me }> {
  const { locale } = await params;
  setRequestLocale(locale);
  const me = await getMe();
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}${here}`)}`);
  if (me.type !== type) redirect(homeFor(me.type, locale));
  return { locale, me };
}

/** Run an API call from a page: a 401 goes to sign-in; 403 and 404 show "page not found". */
export async function load<T>(locale: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect(`/${locale}/login?expired=1`);
    if (e instanceof ApiError && (e.status === 403 || e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
}
