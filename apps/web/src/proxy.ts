import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { ACCESS_COOKIE, REFRESH_COOKIE, secondsLeft, UTM_COOKIE } from "./lib/session";

const intl = createMiddleware(routing);
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign"] as const;

/**
 * Runs before every page.
 * 1. If the 15-minute access token is about to run out but the visitor still has a refresh
 *    token, it goes through /api/auth/refresh first, which gets a new pair and comes straight back.
 * 2. UTM tags in the address (from an ad or a /go/ link) are remembered for 30 days, so an order
 *    placed later is credited to the campaign.
 * 3. next-intl handles the /en or /ar prefix.
 */
export default function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isLogin = /^\/(en|ar)\/login(\/|$)/.test(pathname);
  const hasRefresh = !!req.cookies.get(REFRESH_COOKIE)?.value;
  const access = req.cookies.get(ACCESS_COOKIE)?.value;
  if (!isLogin && hasRefresh && req.method === "GET" && secondsLeft(access) < 60) {
    const url = req.nextUrl.clone();
    url.pathname = "/api/auth/refresh";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  const res = intl(req);
  const utm = Object.fromEntries(UTM_KEYS.map((k) => [k, req.nextUrl.searchParams.get(k)?.slice(0, 100)]).filter(([, v]) => v));
  if (Object.keys(utm).length) {
    res.cookies.set(UTM_COOKIE, JSON.stringify(utm), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 30 * 86_400, secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1" });
  }
  return res;
}

export const config = {
  // Pages only: not API routes, /go/ links, Next.js files or static files
  matcher: ["/((?!api|go/|_next|.*\\..*).*)"],
};
