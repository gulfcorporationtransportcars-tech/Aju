import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { ACCESS_COOKIE, REFRESH_COOKIE, secondsLeft } from "./lib/session";

const intl = createMiddleware(routing);

/**
 * Runs before every page. If the 15-minute access token is about to run out but the user
 * still has a refresh token, it sends them through /api/auth/refresh first, which gets a new
 * pair and comes straight back. Then next-intl handles the /en or /ar prefix.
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
  return intl(req);
}

export const config = {
  // Pages only: not API routes, Next.js files or static files
  matcher: ["/((?!api|_next|.*\\..*).*)"],
};
