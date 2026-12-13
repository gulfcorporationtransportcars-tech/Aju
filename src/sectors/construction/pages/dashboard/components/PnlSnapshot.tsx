/**
 * Month-to-date profit and loss of the division, read from the group ledger — the same postings the Group
 * Executive Portal consolidates: revenue by stream, direct costs by category, gross profit and margin, then
 * overheads and net profit. For the division manager and the owner only.
 *
 * One table for the whole statement, so every amount sits in the same column and the decimals line up from
 * the first revenue line to the net profit, in both languages.
 */
import { useMemo, type ReactNode } from 'react';
import { Percent } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge, cn, EmptyState, Money, Panel } from '@/core/ui';
import type { DivisionPnl } from '@/sectors/construction/data';
import { pnlBreakdown, type PnlLine } from '../lib';
import { m } from '../messages';

/** Amounts are written left to right: flush right in both languages is the edge their decimals share. */
const AMOUNT_CELL = 'w-px ps-6 whitespace-nowrap ltr:text-end rtl:text-start';

export function PnlSnapshot({ pnl, className }: { pnl: DivisionPnl; className?: string }) {
  const { tr, date, pct } = useI18n();
  const breakdown = useMemo(() => pnlBreakdown(pnl), [pnl]);

  return (
    <Panel
      title={tr(m.pnlTitle)}
      subtitle={tr(m.pnlSubtitle, { from: date(pnl.from, 'medium'), to: date(pnl.to, 'medium') })}
      className={className}
      actions={
        pnl.revenue > 0 ? (
          <Badge tone={pnl.grossProfit >= 0 ? 'good' : 'bad'} icon={Percent}>
            {tr(m.pnlGrossMargin)} <span className="num">{pct(pnl.grossMarginPct, 1)}</span>
          </Badge>
        ) : undefined
      }
    >
      {breakdown.empty ? (
        <EmptyState title={tr(m.pnlEmpty)} className="py-6" />
      ) : (
        <table className="w-full border-collapse text-sm" data-testid="pnl-snapshot">
          <caption className="sr-only">{tr(m.pnlTitle)}</caption>
          <Section heading={tr(m.pnlRevenue)} lines={breakdown.revenue} totalLabel={tr(m.pnlTotalRevenue)} total={pnl.revenue} empty={tr(m.pnlNoRevenue)} />
          <Section
            heading={tr(m.pnlDirectCosts)}
            lines={breakdown.directCosts}
            totalLabel={tr(m.pnlTotalDirectCosts)}
            total={pnl.directCost}
            // A negative cost (stock found in a count) is not bad news: no red here.
            neutralLines
            spaced
          />
          <tbody>
            <Row label={tr(m.pnlGrossProfit)} strong className="border-t-2 border-line-strong">
              <Money value={pnl.grossProfit} strong />
            </Row>
            <Row label={tr(m.pnlOverheads)}>
              <Money value={pnl.overhead} plain tone="none" />
            </Row>
            <Row label={tr(m.pnlNetProfit)} strong className="border-t-2 border-line-strong">
              <Money value={pnl.netProfit} strong />
            </Row>
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function Section({
  heading,
  lines,
  totalLabel,
  total,
  empty,
  neutralLines = false,
  spaced = false,
}: {
  heading: string;
  lines: readonly PnlLine[];
  totalLabel: string;
  total: number;
  /** Shown instead of the lines when nothing was posted. */
  empty?: string;
  neutralLines?: boolean;
  /** Space above the heading (every section but the first). */
  spaced?: boolean;
}) {
  const { tr } = useI18n();
  return (
    <tbody>
      <tr>
        <th scope="colgroup" colSpan={2} className={cn('pb-1.5 text-start text-[13px] font-semibold text-ink', spaced ? 'pt-5' : 'pt-0')}>
          {heading}
        </th>
      </tr>
      {lines.length === 0 && empty ? (
        <tr className="border-t border-line">
          <td colSpan={2} className="py-1.5 text-[13px] text-ink-2">
            {empty}
          </td>
        </tr>
      ) : (
        lines.map((line) => (
          <Row key={line.code} label={tr(line.label)}>
            <Money value={line.amount} plain tone={neutralLines ? 'none' : 'auto'} />
          </Row>
        ))
      )}
      <Row label={totalLabel} strong>
        <Money value={total} strong />
      </Row>
    </tbody>
  );
}

function Row({ label, strong = false, className, children }: { label: string; strong?: boolean; className?: string; children: ReactNode }) {
  return (
    <tr className={cn('border-t border-line', className)}>
      <th scope="row" className={cn('py-1.5 text-start align-baseline', strong ? 'font-semibold text-ink' : 'text-[13px] font-normal text-ink-2')}>
        {label}
      </th>
      <td className={cn(AMOUNT_CELL, 'py-1.5 align-baseline text-ink')}>{children}</td>
    </tr>
  );
}
