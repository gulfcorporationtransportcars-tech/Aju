/**
 * The web shop keeps the API tokens in httpOnly cookies, so page scripts can never read them.
 * Only this web server talks to the API; the browser never sees a token.
 *
 * The names differ from the staff panel's ("lx_…"): on one host, cookies are shared between
 * ports, and a shopper's session must never mix with a staff session.
 */
export const ACCESS_COOKIE = "lxw_at";
export const REFRESH_COOKIE = "lxw_rt";
/** The shopping bag's key (random, httpOnly). */
export const CART_COOKIE = "lxw_cart";
/** The last order placed in this browser, so the confirmation page can show it (number + email). */
export const LAST_ORDER_COOKIE = "lxw_order";
/** UTM tags from the visit that brought the shopper, for campaign attribution at checkout. */
export const UTM_COOKIE = "lxw_utm";

/** Seconds until a JWT expires (negative = already expired). Reads the payload only; the API verifies the signature. */
export function secondsLeft(jwt: string | undefined, now = Date.now()): number {
  if (!jwt) return -1;
  try {
    const payload = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")) as { exp?: number };
    return typeof payload.exp === "number" ? payload.exp - Math.floor(now / 1000) : -1;
  } catch {
    return -1;
  }
}

/**
 * Only same-site paths may be used as a "go back to" target (no open redirects). Blocks
 * "//evil.com", "/\evil.com" and anything with a scheme.
 */
export function safeNext(next: string | null | undefined, fallback = "/en"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || /[\r\n\t]/.test(next)) return fallback;
  return next;
}

export const cookieOptions = (maxAgeSeconds: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
  sameSite: "lax" as const,
  path: "/",
  maxAge: maxAgeSeconds,
});

export const REFRESH_MAX_AGE = 30 * 86_400;
export const CART_MAX_AGE = 60 * 86_400;

/** Where each kind of outside user lands after signing in. */
export function homeFor(type: string, locale: string): string {
  if (type === "B2B_CUSTOMER") return `/${locale}/b2b`;
  if (type === "AD_CLIENT") return `/${locale}/client`;
  return `/${locale}/account`;
}

/** A "next" target is only used when it belongs to the area this user may open. */
export function nextFor(type: string, locale: string, next: string | null | undefined): string {
  const home = homeFor(type, locale);
  let safe = safeNext(next, home);
  if (!/^\/(en|ar)(\/|$|\?)/.test(safe)) safe = `/${locale}${safe === "/" ? "" : safe}`;
  const area = (p: string) => p.replace(/^\/(en|ar)/, "").split(/[/?#]/)[1] ?? "";
  const mine = area(home);
  const wanted = area(safe);
  const sharedAreas = ["", "shop", "brands", "product", "cart", "checkout", "order", "lp", "unsubscribe"];
  if (wanted === mine) return safe;
  if (type === "RETAIL_CUSTOMER" && sharedAreas.includes(wanted)) return safe;
  return home;
}
