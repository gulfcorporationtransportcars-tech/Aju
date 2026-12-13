/** Supplier offers for a SKU — the price comparison rows, cheapest first, with the best price and the fastest delivery flagged. */
import { useMemo } from 'react';
import { Scale, Tag, Zap } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Badge, DataTable, EmptyState, LinkButton, Money, Panel, type Column } from '@/core/ui';
import { unitLabels, vocab, type Sku, type SupplierOffer, type SupplierPriceComparison } from '@/sectors/construction/data';
import { daysText } from '../lib';
import { m } from '../messages';
import { Qty } from './bits';

export function SupplierOffers({ sku, comparison, canCompare, className }: { sku: Sku; comparison: SupplierPriceComparison; canCompare: boolean; className?: string }) {
  const { tr, L, lang, date, pct } = useI18n();
  const { path } = useWorkspace();
  const base = tr(unitLabels[sku.baseUnit]);

  const columns = useMemo<Column<SupplierOffer>[]>(
    () => [
      {
        key: 'supplier',
        header: tr(common.supplier),
        cell: (offer) => (
          <span className="flex min-w-40 flex-col items-start gap-1">
            <span className="font-medium">{L(offer.supplier)}</span>
            {offer.isBestPrice || offer.isFastest ? (
              <span className="flex flex-wrap gap-1">
                {offer.isBestPrice ? (
                  <Badge tone="good" icon={Tag} size="sm">
                    {tr(vocab.bestPrice)}
                  </Badge>
                ) : null}
                {offer.isFastest ? (
                  <Badge tone="info" icon={Zap} size="sm">
                    {tr(vocab.fastestDelivery)}
                  </Badge>
                ) : null}
              </span>
            ) : null}
          </span>
        ),
        sortValue: (offer) => L(offer.supplier),
      },
      {
        key: 'unitCost',
        header: tr(m.colUnitCostOmr),
        align: 'end',
        cell: (offer) => (
          <span className="flex flex-col ltr:items-end rtl:items-start">
            <Money value={offer.unitCost} plain strong={offer.isBestPrice} />
            {offer.abovePct > 0 ? <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.aboveBest, { pct: ltr(pct(offer.abovePct, 1)) })}</span> : null}
          </span>
        ),
        sortValue: (offer) => offer.unitCost,
      },
      {
        key: 'moq',
        header: tr(vocab.minOrderQty),
        align: 'end',
        cell: (offer) => <Qty value={offer.minOrderQty} unit={sku.baseUnit} />,
        sortValue: (offer) => offer.minOrderQty,
        hideBelow: 'sm',
      },
      {
        key: 'lead',
        header: tr(vocab.leadTime),
        cell: (offer) => <span className="whitespace-nowrap">{daysText(offer.leadTimeDays, lang)}</span>,
        sortValue: (offer) => offer.leadTimeDays,
      },
      {
        key: 'updated',
        header: tr(m.colPriceDate),
        cell: (offer) => <span className="tabular whitespace-nowrap">{date(offer.updatedAt, 'medium')}</span>,
        sortValue: (offer) => offer.updatedAt,
        hideBelow: 'md',
      },
    ],
    [tr, L, lang, date, pct, sku.baseUnit],
  );

  return (
    <Panel
      title={tr(m.offersTitle)}
      subtitle={tr(m.offersSubtitle, { unit: base })}
      padding="none"
      className={className}
      actions={
        canCompare ? (
          <LinkButton to={path(`price-comparison?sku=${sku.id}`)} size="sm" icon={Scale} testId="compare-suppliers">
            {tr(m.compareSuppliers)}
          </LinkButton>
        ) : undefined
      }
    >
      {comparison.offers.length === 0 ? (
        <EmptyState icon={Scale} title={tr(m.offersEmpty)} description={tr(m.offersEmptyBody)} />
      ) : (
        <DataTable bare columns={columns} rows={comparison.offers} rowKey={(offer) => offer.price.id} pageSize={0} caption={tr(m.offersTitle)} />
      )}
    </Panel>
  );
}
