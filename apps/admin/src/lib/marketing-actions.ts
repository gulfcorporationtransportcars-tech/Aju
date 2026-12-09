"use server";

import { api, ApiError } from "./api";
import { safeId } from "./forms/body";

export interface CopyDraft {
  headline: string;
  body: string;
  cta: string;
  hashtags: string[];
}
export interface CopyState {
  error?: string;
  provider?: string;
  en?: CopyDraft[];
  ar?: CopyDraft[];
}

const TONES = ["LUXURY", "RAMADAN_EID", "NATIONAL_DAY", "VALENTINES", "DSF", "WHITE_FRIDAY", "B2B_WHOLESALE"];
const AUDIENCES = ["B2B", "RETAIL", "BOTH"];
const message = (e: unknown) => (e instanceof ApiError ? e.message : "error");

/** Ask the copy assistant for English and Arabic drafts. Each request is saved in the history by the API. */
export async function generateCopy(_: CopyState, form: FormData): Promise<CopyState> {
  const tone = String(form.get("tone") ?? "");
  if (!TONES.includes(tone)) return { error: "chooseTone" };
  const audience = String(form.get("audience") ?? "");
  const productId = safeId(String(form.get("productId") ?? ""));
  const offer = String(form.get("offer") ?? "").trim().slice(0, 120);
  try {
    return await api<CopyState>("/marketing/creatives/ai-copy", {
      method: "POST",
      body: { tone, languages: ["EN", "AR"], variants: 3, ...(productId ? { productId } : {}), ...(offer ? { offer } : {}), ...(AUDIENCES.includes(audience) ? { audience } : {}) },
    });
  } catch (e) {
    return { error: message(e) };
  }
}

export interface CouponState {
  error?: string;
  codes?: string[];
}

/** Create one coupon code, or a batch (prefix + count), e.g. one per influencer. Returns the codes so they can be copied. */
export async function generateCoupons(_: CouponState, form: FormData): Promise<CouponState> {
  const promotionId = safeId(String(form.get("promotionId") ?? ""));
  if (!promotionId) return { error: "error" };
  const code = String(form.get("code") ?? "").trim().toUpperCase();
  const prefix = String(form.get("prefix") ?? "").trim().toUpperCase();
  const count = Math.max(1, Math.min(500, Number(form.get("count")) || 1));
  const maxUses = Number(form.get("maxUses")) || undefined;
  const influencerId = safeId(String(form.get("influencerId") ?? ""));
  try {
    const coupons = await api<{ code: string }[]>(`/marketing/promotions/${promotionId}/coupons`, {
      method: "POST",
      body: { ...(code ? { code } : { prefix: prefix || undefined, count }), ...(maxUses ? { maxUses } : {}), ...(influencerId ? { influencerId } : {}) },
    });
    return { codes: coupons.map((c) => c.code) };
  } catch (e) {
    return { error: message(e) };
  }
}

export interface CheckState {
  error?: string;
  result?: { valid: boolean; reason?: string; discountAed: string; orderAfterDiscountAed?: string; freeShipping?: boolean; promotion?: { name: string } };
}

/** Try a coupon against an order amount, as the checkout would. */
export async function checkCoupon(_: CheckState, form: FormData): Promise<CheckState> {
  const code = String(form.get("code") ?? "").trim().toUpperCase();
  const orderAed = String(form.get("orderAed") ?? "").replace(/,/g, "").trim();
  const audience = form.get("audience") === "B2B" ? "B2B" : "RETAIL";
  if (!/^[A-Z0-9_-]{3,30}$/.test(code) || !/^\d+(\.\d{1,2})?$/.test(orderAed)) return { error: "checkInput" };
  try {
    return { result: await api(`/marketing/coupons/${encodeURIComponent(code)}/check`, { query: { orderAed, audience } }) };
  } catch (e) {
    return { error: message(e) };
  }
}
