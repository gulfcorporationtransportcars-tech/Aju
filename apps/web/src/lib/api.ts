import "server-only";
import { cookies, headers } from "next/headers";
import { ACCESS_COOKIE, CART_COOKIE } from "./session";

export const API_URL = process.env.API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(typeof body === "object" && body && "message" in body ? String((body as { message: unknown }).message) : `API error ${status}`);
  }

  /** The API's machine-readable reason (e.g. OUT_OF_STOCK), when it gives one. */
  get code(): string | undefined {
    return typeof this.body === "object" && this.body && "code" in this.body ? String((this.body as { code: unknown }).code) : undefined;
  }
}

/**
 * The visitor's IP, passed on so the API's limits (e.g. 10 logins a minute) apply per
 * person, not to the web server as a whole. nginx appends the real address last.
 */
export async function clientIp(): Promise<string | undefined> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  return fwd ? fwd.split(",").pop()!.trim() : (h.get("x-real-ip") ?? undefined);
}

type Query = Record<string, string | number | boolean | undefined | null>;

export interface ApiInit {
  method?: string;
  body?: unknown;
  query?: Query;
  /** "" = call without a token even if signed in (public data, cacheable). */
  token?: string;
  /** Send the shopping bag's key. */
  cart?: boolean;
  /** Seconds to cache a public GET (no token). */
  revalidate?: number;
}

/** Call the LUXORA API from the web server. Server-side only. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const jar = await cookies();
  const token = init.token ?? jar.get(ACCESS_COOKIE)?.value;
  const cartKey = init.cart ? jar.get(CART_COOKIE)?.value : undefined;
  const qs = init.query
    ? "?" + new URLSearchParams(Object.entries(init.query).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString()
    : "";
  const ip = await clientIp();
  const cacheable = init.revalidate != null && !token && (init.method ?? "GET") === "GET";
  const res = await fetch(`${API_URL}/api/v1${path}${qs === "?" ? "" : qs}`, {
    method: init.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cartKey ? { "X-Cart-Key": cartKey } : {}),
      ...(ip && !cacheable ? { "X-Forwarded-For": ip } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    ...(cacheable ? { next: { revalidate: init.revalidate } } : { cache: "no-store" as const }),
  });
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/** Seconds public catalogue data is cached (PUBLIC_CACHE_SECONDS=0 turns it off, e.g. for browser tests). */
const PUBLIC_CACHE = Number(process.env.PUBLIC_CACHE_SECONDS ?? 30);

/** Public catalogue data: no token, briefly cached, so pages stay fast. */
export const publicApi = <T>(path: string, query?: Query) => api<T>(path, { token: "", query, revalidate: PUBLIC_CACHE > 0 ? PUBLIC_CACHE : undefined });

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
