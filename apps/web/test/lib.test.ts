import { describe, expect, it } from "vitest";
import { aed } from "@/lib/format";
import { alternates, jsonLd, nameIn } from "@/lib/seo";
import { homeFor, nextFor, safeNext, secondsLeft } from "@/lib/session";

const jwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;

describe("sign-in routing", () => {
  it("sends each kind of outside user to their own area", () => {
    expect(homeFor("B2B_CUSTOMER", "en")).toBe("/en/b2b");
    expect(homeFor("AD_CLIENT", "ar")).toBe("/ar/client");
    expect(homeFor("RETAIL_CUSTOMER", "en")).toBe("/en/account");
  });

  it("never follows a 'next' link off the site", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "/en\r\nSet-Cookie: x"]) {
      expect(safeNext(bad, "/en")).toBe("/en");
    }
    expect(safeNext("/ar/b2b/orders", "/en")).toBe("/ar/b2b/orders");
  });

  it("only follows 'next' into the user's own area (shoppers may go back to the shop)", () => {
    expect(nextFor("B2B_CUSTOMER", "en", "/en/b2b/cart")).toBe("/en/b2b/cart");
    expect(nextFor("B2B_CUSTOMER", "en", "/en/client")).toBe("/en/b2b");
    expect(nextFor("B2B_CUSTOMER", "en", "/b2b")).toBe("/en/b2b");
    expect(nextFor("AD_CLIENT", "en", "//evil.com")).toBe("/en/client");
    expect(nextFor("RETAIL_CUSTOMER", "ar", "/ar/checkout")).toBe("/ar/checkout");
    expect(nextFor("RETAIL_CUSTOMER", "en", "/en/b2b")).toBe("/en/account");
  });

  it("reads a token's time left without trusting it", () => {
    const now = Date.UTC(2026, 11, 9, 8, 0, 0);
    expect(secondsLeft(jwt({ exp: now / 1000 + 120 }), now)).toBe(120);
    expect(secondsLeft("not-a-jwt", now)).toBe(-1);
    expect(secondsLeft(undefined, now)).toBe(-1);
  });
});

describe("search engines", () => {
  it("links each page to its English and Arabic twins", () => {
    const a = alternates("ar", "/product/oud")!;
    expect(a.canonical).toBe("http://localhost:3000/ar/product/oud");
    expect(a.languages).toEqual({ en: "http://localhost:3000/en/product/oud", ar: "http://localhost:3000/ar/product/oud", "x-default": "http://localhost:3000/en/product/oud" });
    expect(alternates("en", "/")!.canonical).toBe("http://localhost:3000/en");
  });

  it("keeps structured data from closing the script tag", () => {
    expect(jsonLd({ name: "</script><script>alert(1)</script>" })).not.toContain("</script>");
  });

  it("uses the Arabic name on Arabic pages when there is one", () => {
    expect(nameIn("ar", "Rose", "ورد")).toBe("ورد");
    expect(nameIn("ar", "Rose", null)).toBe("Rose");
    expect(nameIn("en", "Rose", "ورد")).toBe("Rose");
  });

  it("writes dirhams with Western digits in both languages", () => {
    expect(aed("1350", "en", { decimals: 0 })).toBe("AED 1,350");
    expect(aed("2430", "ar")).toBe("2,430.00 د.إ");
  });
});
