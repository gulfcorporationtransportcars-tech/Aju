import { getTranslations } from "next-intl/server";

/** Subtotal / VAT / total block used on quotations, orders and invoices. */
export async function Totals({ rows, fmt }: { rows: [string, string | null | undefined][]; fmt: (v: string) => string }) {
  const t = await getTranslations("f");
  return (
    <dl className="ms-auto mt-4 w-full max-w-xs space-y-1 text-sm">
      {rows
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k, v], i, all) => (
          <div key={k} className={`flex justify-between gap-4 ${i === all.length - 1 ? "border-t border-line pt-1 text-base font-semibold" : ""}`}>
            <dt className="text-muted">{t.has(k) ? t(k) : k}</dt>
            <dd className="tabular-nums">{fmt(v!)}</dd>
          </div>
        ))}
    </dl>
  );
}
