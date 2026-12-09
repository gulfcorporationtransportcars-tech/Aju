/**
 * A very small client for the LUXORA Hub API, used by the demo seed so that every stock
 * movement, journal entry, approval and document number is made by the real business
 * rules, exactly as if a person had done it in the staff panel.
 *
 * - Logs in lazily (only when a call is actually needed), so a second run of the seed
 *   that finds everything in place makes no API calls at all.
 * - Waits and retries when the API's rate limit answers 429.
 */

export class ApiError extends Error {
  constructor(
    readonly method: string,
    readonly path: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`${method} ${path} → ${status}: ${typeof body === "string" ? body : JSON.stringify(body)}`);
  }
}

export interface Credentials {
  email: string;
  password: string;
}

type Json = Record<string, unknown> | unknown[];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class DemoApi {
  private readonly tokens = new Map<string, Promise<string>>();
  calls = 0;

  constructor(
    /** e.g. http://localhost:4000/api/v1 */
    readonly baseUrl: string,
    private readonly onLogin?: (email: string, me: { id: string }) => void | Promise<void>,
  ) {}

  /** GET /health, so a missing API gives a clear message before anything else happens. */
  async health(): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/health`);
    } catch (e) {
      throw new Error(`The LUXORA Hub API is not reachable at ${this.baseUrl} (${(e as Error).message}). Start it first, e.g. "pnpm dev:api".`);
    }
    if (!res.ok) throw new Error(`The API at ${this.baseUrl} answered ${res.status} to /health`);
  }

  private token(who: Credentials): Promise<string> {
    let t = this.tokens.get(who.email);
    if (!t) {
      t = (async () => {
        const body = await this.raw("POST", "/auth/login", { email: who.email, password: who.password });
        const token = (body as { accessToken: string }).accessToken;
        if (this.onLogin) {
          const me = (await this.raw("GET", "/auth/me", undefined, token)) as { id: string };
          await this.onLogin(who.email, me);
        }
        return token;
      })();
      // Don't cache a failed login
      t.catch(() => this.tokens.delete(who.email));
      this.tokens.set(who.email, t);
    }
    return t;
  }

  /** Make a call as this person. Throws ApiError unless the status is 2xx. */
  async as<T = any>(who: Credentials, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: Json): Promise<T> {
    return (await this.raw(method, path, body, await this.token(who))) as T;
  }

  private async raw(method: string, path: string, body?: Json, token?: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      this.calls++;
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let parsed: unknown = text;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        /* not JSON */
      }
      if (res.status === 429 && attempt < 12) {
        const wait = Number(res.headers.get("retry-after")) || 10;
        await sleep(Math.min(wait, 60) * 1000);
        continue;
      }
      if (!res.ok) throw new ApiError(method, path, res.status, parsed);
      return parsed;
    }
  }
}
