/**
 * Month-to-date profit and loss of the division, read from the group ledger — the same postings the Group
 * Executive Portal consolidates: revenue by stream, direct costs by category, gross profit and margin, then
 * overheads and net profit. For the division manager and the owner only.
 */
import { useMemo } from 'react';
import { Percent } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge, EmptyState, KeyValue, Money, Panel } from '@/core/ui';
import type { DivisionPnl } from '@/sectors/construction/data';
import { pnlBreakdown } from '../lib';
import { m } from '../messages';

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
        <div className="flex flex-col gap-4" data-testid="pnl-snapshot">
          <section>
            <h3 className="text-[13px] font-semibold text-ink">{tr(m.pnlRevenue)}</h3>
            <KeyValue
              columns={1}
              dense
              items={[
                ...breakdown.revenue.map((line) => ({ label: tr(line.label), value: <Money value={line.amount} plain /> })),
                { label: <span className="font-semibold text-ink">{tr(m.pnlTotalRevenue)}</span>, value: <Money value={pnl.revenue} strong /> },
              ]}
            />
          </section>
          <section>
            <h3 className="text-[13px] font-semibold text-ink">{tr(m.pnlDirectCosts)}</h3>
            <KeyValue
              columns={1}
              dense
              items={[
                // A negative cost (stock found in a count) is not bad news: no red here.
                ...breakdown.directCosts.map((line) => ({ label: tr(line.label), value: <Money value={line.amount} plain tone="none" /> })),
                { label: <span className="font-semibold text-ink">{tr(m.pnlTotalDirectCosts)}</span>, value: <Money value={pnl.directCost} strong /> },
              ]}
            />
          </section>
          <section className="rounded-lg border border-line bg-canvas px-3.5 py-1">
            <KeyValue
              columns={1}
              dense
              items={[
                { label: <span className="font-semibold text-ink">{tr(m.pnlGrossProfit)}</span>, value: <Money value={pnl.grossProfit} strong /> },
                { label: tr(m.pnlOverheads), value: <Money value={pnl.overhead} plain /> },
                { label: <span className="font-semibold text-ink">{tr(m.pnlNetProfit)}</span>, value: <Money value={pnl.netProfit} strong /> },
              ]}
            />
          </section>
        </div>
      )}
    </Panel>
  );
}
