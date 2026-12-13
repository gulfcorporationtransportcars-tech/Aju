/**
 * SKUs below their minimum stock, most depleted first: what is on hand against the minimum, the suggested
 * reorder quantity, what is already on order and the best supplier price — with a shortcut to the price
 * comparison and, for the people who buy, to a purchase order pre-filled with the SKU.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CircleCheck, Scale, ShoppingCart } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { DataTable, EmptyState, LinkButton, Money, Panel, ProgressBar, cn, type Column } from '@/core/ui';
import { unitLabels, vocab, type LowStockRow } from '@/sectors/construction/data';
import type { ModulePermissions } from '../hooks';
import { STOCK_LOOK, purchaseOrderQuery, qtyText } from '../lib';
import { m } from '../messages';
import { Qty, ScreenLink, StockStatusBadge, TEXT_LINK } from './bits';

export function LowStockAlerts({ rows, permissions, className }: { rows: readonly LowStockRow[]; permissions: ModulePermissions; className?: string }) {
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  const { canSeeCost, canPurchase, opens } = permissions;
  const canCompare = opens('priceComparison');

  const columns = useMemo<Column<LowStockRow>[]>(() => {
    const list: Column<LowStockRow>[] = [
      {
        key: 'sku',
        header: tr(vocab.sku),
        cell: ({ sku }) => (
          <span className="flex max-w-64 min-w-40 flex-col items-start">
            <ScreenLink to={`catalog/${sku.id}`} roles={undefined}>
              {L(sku)}
            </ScreenLink>
            <span className="num text-[13px] text-ink-2">{sku.code}</span>
          </span>
        ),
        sortValue: ({ sku }) => L(sku),
      },
      {
        key: 'onHand',
        header: tr(m.lowOnHand),
        cell: ({ sku, status }) => (
          <span className="flex min-w-36 flex-col items-start gap-1">
            <span className="whitespace-nowrap">
              <Qty value={sku.stockQty} strong />{' '}
              <span className="text-ink-2">{tr(m.ofMinimum, { min: ltr(qtyText(sku.minStock)), unit: tr(unitLabels[sku.baseUnit]) })}</span>
            </span>
            <ProgressBar value={sku.stockQty} max={sku.minStock} tone={STOCK_LOOK[status].tone} size="sm" className="w-full" />
            {status === 'out' ? <StockStatusBadge status={status} size="sm" /> : null}
          </span>
        ),
        sortValue: ({ sku }) => (sku.minStock ? sku.stockQty / sku.minStock : 0),
      },
      {
        key: 'suggested',
        hideBelowWidth: 1024,
        header: tr(m.suggestedOrder),
        align: 'end',
        cell: ({ sku, suggestedOrderQty }) => <Qty value={suggestedOrderQty} unit={sku.baseUnit} />,
        sortValue: (row) => row.suggestedOrderQty,
      },
      {
        key: 'onOrder',
        header: tr(m.onOrder),
        cell: ({ onOrderQty, awaitingApprovalQty }) =>
          onOrderQty <= 0 && awaitingApprovalQty <= 0 ? (
            <span className="text-ink-2">{tr(m.notOnOrder)}</span>
          ) : (
            <span className="flex flex-col text-[13px] whitespace-nowrap">
              {onOrderQty > 0 ? <span className="text-ink">{tr(m.onOrderApproved, { qty: ltr(qtyText(onOrderQty)) })}</span> : null}
              {awaitingApprovalQty > 0 ? <span className="text-ink-2">{tr(m.onOrderAwaiting, { qty: ltr(qtyText(awaitingApprovalQty)) })}</span> : null}
            </span>
          ),
        sortValue: (row) => row.onOrderQty + row.awaitingApprovalQty,
      },
    ];
    if (canSeeCost) {
      list.push({
        key: 'bestPrice',
        header: tr(m.bestSupplierPrice),
        cell: ({ sku, bestOffer }) => (
          <span className="flex min-w-36 flex-col items-start">
            {bestOffer ? (
              <>
                <span className="whitespace-nowrap">
                  <Money value={bestOffer.unitCost} /> <span className="text-[13px] text-ink-2">{tr(m.perUnit, { unit: tr(unitLabels[sku.baseUnit]) })}</span>
                </span>
                <span className="text-[13px] text-ink-2">{L(bestOffer.supplier)}</span>
              </>
            ) : (
              <span className="text-ink-2">{tr(m.noSupplierPrice)}</span>
            )}
            {canCompare ? (
              <Link
                to={path(`price-comparison?sku=${sku.id}`)}
                className={cn(TEXT_LINK, 'inline-flex items-center gap-1 text-[13px] font-normal')}
                aria-label={tr(m.comparePricesFor, { code: sku.code })}
                data-testid={`compare-${sku.code}`}
              >
                <Scale className="size-3.5 shrink-0" aria-hidden="true" />
                {tr(m.comparePrices)}
              </Link>
            ) : null}
          </span>
        ),
        sortValue: (row) => row.bestOffer?.unitCost,
      });
    }
    if (canPurchase) {
      list.push({
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: ({ sku, suggestedOrderQty, bestOffer }) => (
          <LinkButton
            to={path(`purchase-orders?${purchaseOrderQuery(sku.id, suggestedOrderQty, bestOffer?.supplier.id)}`)}
            size="sm"
            variant="outline"
            icon={ShoppingCart}
            aria-label={tr(m.raisePoFor, { code: sku.code })}
            testId={`raise-po-${sku.code}`}
          >
            {tr(m.raisePo)}
          </LinkButton>
        ),
      });
    }
    return list;
  }, [tr, L, path, canSeeCost, canCompare, canPurchase]);

  return (
    <Panel
      title={tr(m.lowTitle)}
      subtitle={tr(m.lowSubtitle)}
      padding="none"
      className={className}
      actions={
        rows.length > 0 ? (
          <LinkButton to={path('catalog?low=1')} size="sm" iconEnd={ArrowRight} flipIcon>
            {tr(m.allLowStock)}
          </LinkButton>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <EmptyState icon={CircleCheck} title={tr(m.lowEmpty)} description={tr(m.lowEmptyBody)} />
      ) : (
        <DataTable bare columns={columns} rows={rows} rowKey={(row) => row.sku.id} pageSize={8} caption={tr(m.lowTitle)} />
      )}
    </Panel>
  );
}
