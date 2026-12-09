import { NextResponse, type NextRequest } from "next/server";
import { API_URL } from "@/lib/api";
import { ACCESS_COOKIE, cookieOptions, REFRESH_COOKIE, REFRESH_MAX_AGE, safeNext } from "@/lib/session";

/** Swap the refresh token for a new pair, then go back to the page the user asked for. */
export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const locale = next.startsWith("/ar") ? "ar" : "en";
  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  const fwd = req.headers.get("x-forwarded-for");
  const res = refreshToken
    ? await fetch(`${API_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(fwd ? { "X-Forwarded-For": fwd.split(",").pop()!.trim() } : {}) },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
      }).catch(() => null)
    : null;

  if (!res?.ok) {
    // Public pages work signed out: only go to sign-in for signed-in areas
    const signedInArea = /^\/(en|ar)\/(b2b|client|account)(\/|$)/.test(next);
    const out = NextResponse.redirect(new URL(signedInArea ? `/${locale}/login?expired=1&next=${encodeURIComponent(next)}` : next, req.url));
    out.cookies.delete(ACCESS_COOKIE);
    out.cookies.delete(REFRESH_COOKIE);
    return out;
  }
  const tokens = (await res.json()) as { accessToken: string; refreshToken: string; expiresIn: number };
  const out = NextResponse.redirect(new URL(next, req.url));
  out.cookies.set(ACCESS_COOKIE, tokens.accessToken, cookieOptions(tokens.expiresIn));
  out.cookies.set(REFRESH_COOKIE, tokens.refreshToken, cookieOptions(REFRESH_MAX_AGE));
  return out;
}
