/**
 * Number and date formats for English and Arabic. Arabic screens keep Western digits
 * (0-9), which UAE invoices and bank documents use.
 */
const intlLocale = (locale: string) => (locale === "ar" ? "ar-AE-u-nu-latn" : "en-AE");

export function aed(value: string | number | null | undefined, locale: string, opts: { decimals?: 0 | 2 } = {}): string {
  const n = Number(value ?? 0);
  const decimals = opts.decimals ?? 2;
  const formatted = new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(decimals === 0 ? Math.round(n) : n);
  return locale === "ar" ? `${formatted} د.إ` : `AED ${formatted}`;
}

export function number(value: number | string, locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale)).format(Number(value));
}

export function date(value: string | Date, locale: string, style: "short" | "long" = "short"): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    timeZone: "Asia/Dubai",
    ...(style === "long" ? { weekday: "long", day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "short", year: "numeric" }),
  }).format(new Date(value));
}

export function dateTime(value: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

/** Share of each row in a breakdown, as whole percentages that add up to 100. */
export function shares(amounts: (string | number)[]): number[] {
  const values = amounts.map(Number);
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * 100);
  const floored = raw.map(Math.floor);
  let left = 100 - floored.reduce((a, b) => a + b, 0);
  // Give the remaining points to the largest remainders (so the column sums to 100)
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left-- <= 0) break;
    floored[i] += 1;
  }
  return floored;
}
