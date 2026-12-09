"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api, ApiError } from "../api";
import { failure, FormState, localeOf, opt, str } from "../form-state";
import { CART_COOKIE, CART_MAX_AGE, cookieOptions, LAST_ORDER_COOKIE, UTM_COOKIE } from "../session";

/** The bag's key: random, kept in an httpOnly cookie, created on the first "add to bag". */
async function ensureCartKey() {
  const jar = await cookies();
  if (!jar.get(CART_COOKIE)?.value) jar.set(CART_COOKIE, randomBytes(32).toString("base64url"), cookieOptions(CART_MAX_AGE));
}

/** Plain ids only go into an API path (no "../" or other tricks). */
const safeId = (v: string) => (/^[A-Za-z0-9_-]{1,60}$/.test(v) ? v : "invalid");
const refresh = (locale: string) => revalidatePath(`/${locale}`, "layout");

export async function addToBag(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const variantId = str(form, "variantId");
  const quantity = Math.max(1, Math.min(99, Number(str(form, "quantity")) || 1));
  await ensureCartKey();
  try {
    await api("/store/cart/items", { method: "POST", cart: true, token: "", body: { variantId, quantity } });
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return { error: e.code ?? "OUT_OF_STOCK", params: { count: Number((e.body as { available?: number })?.available ?? 0) } };
    return failure(e);
  }
  refresh(locale);
  return { ok: true };
}

/** Bag page buttons: change a quantity, remove a line. Problems come back in the address. */
export async function updateBagLine(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  const variantId = safeId(str(form, "variantId"));
  const quantity = Math.max(0, Math.min(99, Number(str(form, "quantity")) || 0));
  let problem = "";
  try {
    await api(`/store/cart/items/${variantId}`, quantity === 0 ? { method: "DELETE", cart: true, token: "" } : { method: "PATCH", cart: true, token: "", body: { quantity } });
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    problem = `?problem=${encodeURIComponent(e.code ?? "error")}&count=${Number((e.body as { available?: number })?.available ?? 0)}`;
  }
  refresh(locale);
  redirect(`/${locale}/cart${problem}`);
}

export async function applyCoupon(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  const code = str(form, "code");
  let q = "";
  if (code) {
    try {
      await api("/store/cart/coupon", { method: "POST", cart: true, token: "", body: { code } });
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      q = `?coupon=${encodeURIComponent(e.status === 429 ? "tooMany" : e.message)}`;
    }
  }
  refresh(locale);
  redirect(`/${locale}/cart${q}`);
}

export async function removeCoupon(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  await api("/store/cart/coupon", { method: "DELETE", cart: true, token: "" });
  refresh(locale);
  redirect(`/${locale}/cart`);
}

interface CheckoutResult {
  orderNumber: string;
  totalAed: string;
  paymentMethod: "COD" | "ONLINE";
  redirectUrl: string | null;
}

/**
 * Place the order. A signed-in shopper's token goes with it (the order joins their account);
 * guests check out without one. The UTM tags from the visit go along for campaign credit.
 */
export async function placeOrder(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const keys = ["firstName", "lastName", "email", "phone", "line1", "line2", "area", "city", "emirate", "paymentMethod", "giftMessage"];
  const values = Object.fromEntries(keys.map((k) => [k, str(form, k)]));
  values.giftWrap = form.get("giftWrap") === "on" ? "on" : "";
  values.marketingOptIn = form.get("marketingOptIn") === "on" ? "on" : "";
  const jar = await cookies();
  let utm: Record<string, string> = {};
  try {
    utm = JSON.parse(jar.get(UTM_COOKIE)?.value ?? "{}");
  } catch {
    utm = {};
  }
  let result: CheckoutResult;
  try {
    result = await api<CheckoutResult>("/store/checkout", {
      method: "POST",
      cart: true,
      body: {
        contact: { firstName: values.firstName, lastName: opt(form, "lastName"), email: values.email, phone: values.phone },
        address: { line1: values.line1, line2: opt(form, "line2"), area: opt(form, "area"), city: values.city, emirate: values.emirate },
        paymentMethod: values.paymentMethod === "ONLINE" ? "ONLINE" : "COD",
        giftWrap: values.giftWrap === "on",
        giftMessage: values.giftWrap === "on" ? opt(form, "giftMessage") : undefined,
        marketingOptIn: values.marketingOptIn === "on",
        utmSource: utm.utm_source,
        utmMedium: utm.utm_medium,
        utmCampaign: utm.utm_campaign,
      },
    });
  } catch (e) {
    return failure(e, values);
  }
  // Lets the confirmation page find this order (number + email), for a day
  jar.set(LAST_ORDER_COOKIE, `${result.orderNumber}|${values.email.toLowerCase()}`, cookieOptions(86_400));
  refresh(locale);
  if (result.redirectUrl) {
    // A web shop path (the test gateway) or a real gateway's https payment page
    if (result.redirectUrl.startsWith("/") && !result.redirectUrl.startsWith("//")) redirect(`/${locale}${result.redirectUrl}`);
    if (/^https:\/\//.test(result.redirectUrl)) redirect(result.redirectUrl);
  }
  redirect(`/${locale}/order/${encodeURIComponent(result.orderNumber)}`);
}

/** The test gateway's two buttons. */
export async function finishMockPayment(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  const ref = str(form, "ref");
  if (!/^mock_[A-Za-z0-9_-]{10,80}$/.test(ref)) redirect(`/${locale}/checkout`);
  const outcome = form.get("outcome") === "paid" ? "paid" : "failed";
  const res = await api<{ orderNumber: string; status: string }>(`/store/payments/mock/${ref}/complete`, { method: "POST", token: "", body: { outcome } });
  refresh(locale);
  if (res.status === "CAPTURED") redirect(`/${locale}/order/${encodeURIComponent(res.orderNumber)}`);
  redirect(`/${locale}/checkout?payment=failed`);
}

/** "Track an order": remember number + email for the order page, which looks it up. */
export async function findOrder(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const number = str(form, "number").toUpperCase();
  const email = str(form, "email").toLowerCase();
  try {
    await api("/store/orders/lookup", { token: "", query: { number, email } });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return { error: "notFound", values: { number, email } };
    return failure(e, { number, email });
  }
  (await cookies()).set(LAST_ORDER_COOKIE, `${number}|${email}`, cookieOptions(86_400));
  redirect(`/${locale}/order/${encodeURIComponent(number)}`);
}

export async function toggleWish(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  const variantId = safeId(str(form, "variantId"));
  const back = str(form, "back");
  if (form.get("remove") === "1") await api(`/store/account/wishlist/${variantId}`, { method: "DELETE" });
  else await api("/store/account/wishlist", { method: "POST", body: { variantId } });
  refresh(locale);
  // Only paths on this site
  redirect(back.startsWith(`/${locale}/`) && !back.startsWith("//") ? `${back}${back.includes("?") ? "&" : "?"}wish=1` : `/${locale}/account/wishlist`);
}
