/**
 * Warehouse stock value split by category: one share bar and a legend that names every category with its
 * SKU count, value and share. The largest seven keep their own colour; smaller ones share the neutral part.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChartCard, ShareBar, chartColorVar, roundShares, type ChartColor, type ChartTable, type ShareSegment } from '@/core/charts';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Money, cn } from '@/core/ui';
import { skuCategoryLabels, vocab, type StockValuation } from '@/sectors/construction/data';
import { categoryParts, inlineMoney } from '../lib';
import { m } from '../messages';
import { TEXT_LINK } from './bits';

export function StockByCategory({ valuation, className }: { valuation: StockValuation; className?: string }) {
  const { tr, money, num } = useI18n();
  const { path } = useWorkspace();

  const parts = useMemo(() => categoryParts(valuation), [valuation]);
  const shares = useMemo(() => roundShares(parts.map((part) => part.value)), [parts]);
  const colorOf = (slot: number | null): ChartColor => (slot === null ? 'neutral' : ((slot + 1) as ChartColor));

  const segments = useMemo<ShareSegment[]>(() => {
    const own = parts.filter((part) => part.slot !== null);
    const folded = parts.filter((part) => part.slot === null);
    const list: ShareSegment[] = own.map((part) => ({
      id: part.category,
      label: tr(skuCategoryLabels[part.category]),
      value: part.value,
      color: colorOf(part.slot),
    }));
    if (folded.length > 0) {
      list.push({ id: 'other', label: tr(m.otherCategories), value: folded.reduce((sum, part) => sum + part.value, 0), color: 'neutral' });
    }
    return list;
  }, [parts, tr]);

  const shareText = (index: number) => (parts[index]!.value > 0 && shares[index] === 0 ? '<1%' : `${shares[index]}%`);

  const table = useMemo<ChartTable>(
    () => ({
      headers: [tr(common.category), tr(m.colSkuCount), tr(vocab.stockValue), tr(m.colShare)],
      rows: [
        ...parts.map((part, index) => [tr(skuCategoryLabels[part.category]), num(part.skuCount), money(part.value), `${shares[index]}%`]),
        [tr(common.total), num(parts.reduce((sum, part) => sum + part.skuCount, 0)), money(valuation.total), '100%'],
      ],
    }),
    [parts, shares, valuation.total, tr, num, money],
  );

  return (
    <ChartCard
      title={tr(m.stockCatTitle)}
      subtitle={tr(m.stockCatSubtitle, { amount: inlineMoney(money(valuation.total)) })}
      table={table}
      className={className}
    >
      <ShareBar segments={segments} valueFormat={money} ariaLabel={tr(m.stockCatAria)} height={24} showLegend={false} />
      <ul className="mt-2 divide-y divide-line" data-testid="stock-by-category">
        {parts.map((part, index) => (
          <li key={part.category} className="flex items-center gap-3 py-2 text-sm">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: chartColorVar(colorOf(part.slot), 0) }} />
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
              <Link to={path(`catalog?category=${part.category}`)} className={cn(TEXT_LINK, 'text-ink')}>
                {tr(skuCategoryLabels[part.category])}
              </Link>
              <span className="text-xs text-ink-3">{tr(m.skuCountIn, { n: num(part.skuCount) })}</span>
            </span>
            <Money value={part.value} plain className="font-medium text-ink" />
            <span className="num w-10 shrink-0 text-ink-2 ltr:text-end rtl:text-start">{shareText(index)}</span>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}
