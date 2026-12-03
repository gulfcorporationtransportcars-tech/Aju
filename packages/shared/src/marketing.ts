import { d, Num, round2, Decimal } from "./money";

/** Fill {{placeholders}} in a message template. Unknown placeholders become empty. */
export function renderTemplate(body: string, vars: Record<string, string | number | null | undefined>): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const v = vars[key];
    return v == null ? "" : String(v);
  });
}

export type PromotionKind =
  | "PERCENT_OFF"
  | "AMOUNT_OFF"
  | "BUNDLE"
  | "BUY_X_GET_Y"
  | "VOLUME_DISCOUNT"
  | "FLASH_SALE"
  | "FREE_SHIPPING";

export interface PromotionRule {
  type: PromotionKind;
  value?: Num | null; // % for PERCENT_OFF / FLASH_SALE / VOLUME_DISCOUNT, AED for AMOUNT_OFF
  minOrderAed?: Num | null;
}

/**
 * Order-level discount from a promotion (AED, never more than the order).
 * Bundle / buy-X-get-Y / free shipping discounts are applied to lines or delivery, so 0 here.
 */
export function promotionDiscount(rule: PromotionRule, orderAed: Num): { eligible: boolean; discount: Decimal; reason?: string } {
  const order = d(orderAed);
  if (rule.minOrderAed != null && order.lessThan(rule.minOrderAed)) {
    return { eligible: false, discount: d(0), reason: `Minimum order is AED ${d(rule.minOrderAed).toFixed(2)}` };
  }
  const value = d(rule.value ?? 0);
  let discount = d(0);
  if (rule.type === "PERCENT_OFF" || rule.type === "FLASH_SALE" || rule.type === "VOLUME_DISCOUNT") discount = round2(order.times(value).dividedBy(100));
  else if (rule.type === "AMOUNT_OFF") discount = round2(value);
  return { eligible: true, discount: Decimal.min(discount, order) };
}

/** Read a simple CSV (comma separated, first row = headers, quotes allowed). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""));
  return rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])));
}

export interface UtmParams {
  source: string;
  medium: string;
  campaign: string;
  content?: string | null;
  term?: string | null;
}

/** Add utm_* parameters to a destination URL (keeps its existing query string). */
export function buildUtmUrl(destination: string, p: UtmParams): string {
  const url = new URL(destination);
  url.searchParams.set("utm_source", p.source);
  url.searchParams.set("utm_medium", p.medium);
  url.searchParams.set("utm_campaign", p.campaign);
  if (p.content) url.searchParams.set("utm_content", p.content);
  if (p.term) url.searchParams.set("utm_term", p.term);
  return url.toString();
}

export type SlotPricingKind = "PER_DAY" | "PER_WEEK" | "PER_SEND" | "PER_1000_IMPRESSIONS";

/** Price of an ad-slot booking. Days are counted per started 24 hours. */
export function slotBookingPrice(
  pricing: SlotPricingKind,
  unitPriceAed: Num,
  startsAt: Date,
  endsAt: Date,
  opts: { sends?: number; impressions?: number } = {},
): Decimal {
  const days = Math.max(1, Math.ceil((endsAt.getTime() - startsAt.getTime()) / 86_400_000));
  const unit = d(unitPriceAed);
  switch (pricing) {
    case "PER_DAY":
      return round2(unit.times(days));
    case "PER_WEEK":
      return round2(unit.times(Math.ceil(days / 7)));
    case "PER_SEND":
      return round2(unit.times(opts.sends ?? 1));
    case "PER_1000_IMPRESSIONS":
      return round2(unit.times(opts.impressions ?? 0).dividedBy(1000));
  }
}

/** A random, readable short code (no 0/O/1/l/I). */
export function shortCode(length = 7, random: () => number = Math.random): string {
  const alphabet = "23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from({ length }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
}

/** "2026-11" → first and last instant of that month in UAE time (UTC+4, no DST). */
export function monthRange(period: string): { from: Date; to: Date } {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) throw new Error(`Period must look like 2026-11, got "${period}"`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const from = new Date(Date.UTC(year, month - 1, 1) - 4 * 3_600_000);
  const to = new Date(Date.UTC(year, month, 1) - 4 * 3_600_000 - 1);
  return { from, to };
}
