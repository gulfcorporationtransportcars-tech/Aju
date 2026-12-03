import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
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
    throw e;
  }
}
