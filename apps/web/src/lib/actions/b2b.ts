"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { api, ApiError } from "../api";
import { failure, FormState, localeOf, opt, str } from "../form-state";
import type { ResolvedLine } from "../types";

const safeId = (v: string) => (/^[A-Za-z0-9_-]{1,60}$/.test(v) ? v : "invalid");

export interface CheckState {
  lines?: ResolvedLine[];
  error?: string;
  message?: string;
  /** What was typed, so the form keeps it. */
  rows?: { code: string; quantity: string }[];
  csv?: string;
}

/** Quick order: check typed SKU / barcode lines. */
export async function checkQuickOrder(_: CheckState, form: FormData): Promise<CheckState> {
  const codes = form.getAll("code").map((v) => String(v).trim());
  const qtys = form.getAll("quantity").map((v) => String(v).trim());
  const rows = codes.map((code, i) => ({ code, quantity: qtys[i] ?? "" }));
  const lines = rows.filter((r) => r.code).map((r) => ({ code: r.code, quantity: Math.max(1, Math.floor(Number(r.quantity) || 1)) }));
  if (lines.length === 0) return { error: "empty", rows };
  try {
    return { lines: await api<ResolvedLine[]>("/portal/b2b/quick-order/check", { method: "POST", body: { lines } }), rows };
  } catch (e) {
    const f = failure(e);
    return { error: f.error, message: f.message, rows };
  }
}

/** CSV upload: the browser reads the file into the text box; the API reads the lines. */
export async function checkCsv(_: CheckState, form: FormData): Promise<CheckState> {
  const csv = String(form.get("csv") ?? "");
  if (!csv.trim()) return { error: "empty", csv };
  try {
    return { lines: await api<ResolvedLine[]>("/portal/b2b/quick-order/csv", { method: "POST", body: { csv } }), csv };
  } catch (e) {
    const f = failure(e);
    return { error: f.error, message: f.message, csv };
  }
}

/** Add checked lines (or one catalogue row) to the order. */
export async function addTradeLines(_: FormState, form: FormData): Promise<FormState> {
  const ids = form.getAll("variantId").map(String);
  const qtys = form.getAll("quantity").map((v) => Math.floor(Number(v)));
  const lines = ids.map((variantId, i) => ({ variantId, quantity: qtys[i] })).filter((l) => l.variantId && l.quantity > 0);
  if (lines.length === 0) return { error: "empty" };
  try {
    await api("/portal/b2b/cart/lines", { method: "POST", body: { lines } });
  } catch (e) {
    return failure(e);
  }
  revalidatePath(`/${localeOf(form.get("locale"))}/b2b`, "layout");
  if (form.get("go") === "cart") redirect(`/${localeOf(form.get("locale"))}/b2b/cart?added=${lines.length}`);
  return { ok: true, params: { count: lines.length } };
}

export async function setTradeLine(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  const variantId = safeId(str(form, "variantId"));
  const quantity = Math.max(0, Math.floor(Number(str(form, "quantity")) || 0));
  await api(`/portal/b2b/cart/lines/${variantId}`, quantity === 0 ? { method: "DELETE" } : { method: "PATCH", body: { quantity } });
  revalidatePath(`/${locale}/b2b`, "layout");
  redirect(`/${locale}/b2b/cart`);
}

export async function clearTradeCart(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  await api("/portal/b2b/cart", { method: "DELETE" });
  revalidatePath(`/${locale}/b2b`, "layout");
  redirect(`/${locale}/b2b/cart`);
}

/** Place the order. A credit-limit or stock refusal comes back with its figures. */
export async function placeTradeOrder(_: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form.get("locale"));
  const values = { poNumber: str(form, "poNumber"), notes: str(form, "notes"), requiredBy: str(form, "requiredBy") };
  let order: { id: string; number: string; status: string };
  try {
    order = await api("/portal/b2b/orders", { method: "POST", body: { poNumber: opt(form, "poNumber"), notes: opt(form, "notes"), requiredBy: opt(form, "requiredBy") } });
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      const b = (e.body ?? {}) as Record<string, string | number>;
      if (b.creditLimitAed != null) return { error: "credit", params: { limit: String(b.creditLimitAed), used: String(b.currentExposureAed), order: String(b.orderAed) }, values };
      if (b.available != null) return { error: "stock", params: { available: Number(b.available) }, values };
      if (e.code === "ACCOUNT_NOT_ACTIVE") return { error: "notActive", values };
    }
    return failure(e, values);
  }
  revalidatePath(`/${locale}/b2b`, "layout");
  redirect(`/${locale}/b2b/orders/${encodeURIComponent(order.id)}?placed=1`);
}

export async function reorder(form: FormData): Promise<void> {
  const locale = localeOf(form.get("locale"));
  const res = await api<{ added: number; skipped: number }>(`/portal/b2b/orders/${safeId(str(form, "orderId"))}/reorder`, { method: "POST" });
  revalidatePath(`/${locale}/b2b`, "layout");
  redirect(`/${locale}/b2b/cart?reordered=${res.added}&skipped=${res.skipped}`);
}
