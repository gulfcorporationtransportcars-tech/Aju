import { test as base, expect, request, type APIRequestContext } from "@playwright/test";
import { readFileSync } from "node:fs";

/** Shared by the browser tests. */
export const API = "http://localhost:4200/api/v1";
export const MANAGER = { email: "althaf@luxora.ae", password: "Manager-Pass-2026" };
export const MARKETING = { email: "marketing@luxora.ae", password: "Staff-Pass-2026!" };
export const PASSWORD = "Portal-Pass-2026!";
export const ROSE = { email: "buyer@rosesalon.ae", password: PASSWORD };
export const CORNER = { email: "owner@corner.ae", password: PASSWORD };
export const NOOR = { email: "owner@noorbeauty.ae", password: PASSWORD };

/** Ids written by data.setup.ts. */
export const DATA_FILE = "e2e/.auth/data.json";
export const data = (): Record<string, string> => JSON.parse(readFileSync(DATA_FILE, "utf8"));

/**
 * Each test looks like a different visitor (its own X-Forwarded-For, which the web server passes
 * on), so the API's per-person rate limits behave as they do in production.
 */
export const test = base.extend({
  extraHTTPHeaders: async ({}, use) => {
    await use({ "X-Forwarded-For": `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}` });
  },
});
export { expect };

/** Call the API as a user (for checks the screens don't show, like reserved stock). */
export async function apiAs(user: { email: string; password: string }): Promise<{ ctx: APIRequestContext; get: (path: string) => Promise<unknown> }> {
  const ip = `10.99.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
  const ctx = await request.newContext({ extraHTTPHeaders: { "X-Forwarded-For": ip } });
  const login = await ctx.post(`${API}/auth/login`, { data: user });
  const token = (await login.json()).accessToken as string;
  return {
    ctx,
    get: async (path: string) => {
      const res = await ctx.get(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      expect(res.ok(), `GET ${path}: ${res.status()}`).toBeTruthy();
      return res.json();
    },
  };
}

/** The page must never scroll sideways (checked on a 390 px phone). */
export async function expectNoSidewaysScroll(page: import("@playwright/test").Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `page is ${overflow}px wider than the screen`).toBeLessThanOrEqual(0);
}
