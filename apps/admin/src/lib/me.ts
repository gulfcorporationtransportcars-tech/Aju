import "server-only";
import { setRequestLocale } from "next-intl/server";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { api, ApiError } from "./api";
import { ACCESS_COOKIE } from "./session";
import type { Me } from "./types";

/** The signed-in user, fetched once per request. null when not signed in. */
export const getMe = cache(async (): Promise<Me | null> => {
  if (!(await cookies()).get(ACCESS_COOKIE)) return null;
  try {
    return await api<Me>("/auth/me");
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
});

/** For staff pages: sends anyone else to the sign-in page. */
export async function requireStaff(locale: string): Promise<Me> {
  const me = await getMe();
  if (!me) redirect(`/${locale}/login?expired=1`);
  if (me.type !== "STAFF") redirect(`/${locale}/login?outside=1`);
  return me;
}

/** Run an API call from a page; a 401 (session ended) goes to sign-in instead of an error page. */
export async function load<T>(locale: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect(`/${locale}/login?expired=1`);
    // Sections the user may not open look the same as pages that don't exist
    if (e instanceof ApiError && e.status === 403) notFound();
    throw e;
  }
}

/** Like `load`, but a missing record shows the 404 page. */
export async function loadOr404<T>(locale: string, fn: () => Promise<T>): Promise<T> {
  return load(locale, async () => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      throw e;
    }
  });
}

export type SearchParams = Promise<Record<string, string | undefined>>;

/** The start of every staff page: language, then the signed-in user (or off to sign-in). */
export async function staffPage(params: Promise<{ locale: string }>): Promise<{ locale: string; me: Me }> {
  const { locale } = await params;
  setRequestLocale(locale);
  return { locale, me: await requireStaff(locale) };
}
