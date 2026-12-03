/**
 * The admin app keeps the API tokens in httpOnly cookies, so page scripts can never read
 * them. Only the admin server talks to the API (the browser never sees a token).
 */
export const ACCESS_COOKIE = "lx_at";
export const REFRESH_COOKIE = "lx_rt";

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

/** Only same-site paths may be used as a "go back to" target (no open redirects). */
export function safeNext(next: string | null | undefined, fallback = "/en"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

export const cookieOptions = (maxAgeSeconds: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: maxAgeSeconds,
});

export const REFRESH_MAX_AGE = 30 * 86_400;
