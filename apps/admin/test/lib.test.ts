import { describe, expect, it } from "vitest";
import { aed, shares } from "@/lib/format";
import { navItemFor, visibleNav } from "@/lib/nav";
import { safeNext, secondsLeft } from "@/lib/session";

const jwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;

describe("menu", () => {
  it("shows the Manager everything", () => {
    const keys = visibleNav(["*"]).flatMap((g) => g.items.map((i) => i.key));
    expect(keys).toContain("finance");
    expect(keys).toContain("agency");
  });

  it("shows sales staff only their sections and drops empty groups", () => {
    const groups = visibleNav(["catalogue:read", "inventory:read", "crm:read", "crm:manage", "sales:read", "sales:manage", "approval:read"]);
    const keys = groups.flatMap((g) => g.items.map((i) => i.key));
    expect(keys).toEqual(["dashboard", "approvals", "notifications", "catalogue", "inventory", "sales", "crm"]);
    expect(groups.map((g) => g.key)).toEqual([undefined, "groupTrading"]);
  });

  it("accepts module-wide grants such as finance:*", () => {
    expect(visibleNav(["finance:*"]).flatMap((g) => g.items.map((i) => i.key))).toContain("finance");
  });

  it("finds the section for a deep path, preferring the longest match", () => {
    expect(navItemFor("/marketing/campaigns/abc")?.key).toBe("campaigns");
    expect(navItemFor("/")?.key).toBe("dashboard");
    expect(navItemFor("/financeX")).toBeUndefined();
  });
});

describe("formatting", () => {
  it("writes dirhams the UAE way in both languages, with Western digits", () => {
    expect(aed("9750", "en", { decimals: 0 })).toBe("AED 9,750");
    expect(aed("10237.5", "en")).toBe("AED 10,237.50");
    expect(aed("9750", "ar", { decimals: 0 })).toBe("9,750 د.إ");
  });

  it("splits shares into whole percentages that add up to 100", () => {
    expect(shares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(shares(["9750"])).toEqual([100]);
    expect(shares([0, 0])).toEqual([0, 0]);
    expect(shares([2, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe("session helpers", () => {
  it("reads the time left on a token", () => {
    const now = Date.UTC(2026, 11, 3, 12);
    expect(secondsLeft(jwt({ exp: now / 1000 + 300 }), now)).toBe(300);
    expect(secondsLeft(jwt({ exp: now / 1000 - 1 }), now)).toBe(-1);
    expect(secondsLeft(undefined)).toBe(-1);
    expect(secondsLeft("garbage")).toBe(-1);
  });

  it("only allows same-site return paths (no open redirects)", () => {
    expect(safeNext("/ar/approvals?tab=mine")).toBe("/ar/approvals?tab=mine");
    expect(safeNext("https://evil.example")).toBe("/en");
    expect(safeNext("//evil.example")).toBe("/en");
    expect(safeNext("/\\evil.example")).toBe("/en");
    expect(safeNext(null, "/ar")).toBe("/ar");
  });
});
