import "server-only";
import { cookies, headers } from "next/headers";
import { ACCESS_COOKIE } from "./session";

export const API_URL = process.env.API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(typeof body === "object" && body && "message" in body ? String((body as { message: unknown }).message) : `API error ${status}`);
  }
}

/**
 * The visitor's IP, passed on so the API's limits (e.g. 10 logins a minute) apply per
 * person, not to the admin server as a whole. nginx appends the real address last.
 */
export async function clientIp(): Promise<string | undefined> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  return fwd ? fwd.split(",").pop()!.trim() : (h.get("x-real-ip") ?? undefined);
}

type Query = Record<string, string | number | boolean | undefined | null>;

/** Call the LUXORA API as the signed-in user. Server-side only. */
export async function api<T>(path: string, init: { method?: string; body?: unknown; query?: Query; token?: string } = {}): Promise<T> {
  const token = init.token ?? (await cookies()).get(ACCESS_COOKIE)?.value;
  const qs = init.query
    ? "?" + new URLSearchParams(Object.entries(init.query).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString()
    : "";
  const ip = await clientIp();
  const res = await fetch(`${API_URL}/api/v1${path}${qs}`, {
    method: init.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(ip ? { "X-Forwarded-For": ip } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
