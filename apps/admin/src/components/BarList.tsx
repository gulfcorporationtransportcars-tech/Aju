import { aed, shares } from "@/lib/format";
import type { Breakdown } from "@/lib/types";

/**
 * A ranked bar list: one measure, one hue (gold-deep, 3:1 on white). Every bar carries its
 * value and share as text, so the chart is also its own table; a real table is one click
 * away for screen readers and printing. Bars grow from the start side, so they mirror in Arabic.
 */
export function BarList({ rows, locale, labelOf, caption, tableLabel, amountLabel, shareLabel }: { rows: Breakdown[]; locale: string; labelOf?: (r: Breakdown) => string; caption: string; tableLabel: string; amountLabel: string; shareLabel: string }) {
  const max = Math.max(...rows.map((r) => Number(r.amountAed)), 0);
  const pct = shares(rows.map((r) => r.amountAed));
  const label = (r: Breakdown) => (labelOf ? labelOf(r) : r.label);
  return (
    <div>
      <ul className="space-y-2.5" aria-label={caption}>
        {rows.map((r, i) => {
          const width = max > 0 ? Math.max((Number(r.amountAed) / max) * 100, 1.5) : 0;
          return (
            <li key={r.key} className="group" title={`${label(r)}: ${aed(r.amountAed, locale)} (${pct[i]}%)`}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate">{label(r)}</span>
                <span className="shrink-0 tabular-nums text-muted">
                  <span className="font-medium text-ink">{aed(r.amountAed, locale, { decimals: 0 })}</span> · {pct[i]}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-ivory" aria-hidden>
                <div className="bar-fill h-2 rounded-full bg-gold-deep transition-[filter] group-hover:brightness-110" style={{ width: `${width}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs text-muted hover:text-ink">{tableLabel}</summary>
        <table className="mt-2 w-full text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="text-start text-xs text-muted">
              <th scope="col" className="py-1 text-start font-medium"></th>
              <th scope="col" className="py-1 text-end font-medium">{amountLabel}</th>
              <th scope="col" className="py-1 text-end font-medium">{shareLabel}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key} className="border-t border-line">
                <th scope="row" className="py-1 text-start font-normal">{label(r)}</th>
                <td className="py-1 text-end tabular-nums">{aed(r.amountAed, locale)}</td>
                <td className="py-1 text-end tabular-nums">{pct[i]}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
