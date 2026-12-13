/**
 * Stock card of a SKU: what is on hand (in every unit), where it stands against the minimum, the reorder
 * quantity and bin — and, for the people who answer for the stock, its average cost, value and last purchase.
 */
import { Meter, type MeterTone } from '@/core/charts';
import { ltr, useI18n } from '@/core/i18n';
import { KeyValue, Money, Panel } from '@/core/ui';
import { fromBaseQty, roundQty, skuStockValue, stockStatus, unitLabels, vocab, type Sku, type StockStatus, type Supplier } from '@/sectors/construction/data';
import { inlineMoney, qtyText } from '../lib';
import { m } from '../messages';
import { Qty, StockStatusBadge } from './bits';

const METER_TONE: Record<StockStatus, MeterTone> = { ok: 'good', low: 'warn', out: 'bad' };

export function StockCard({ sku, canSeeCost, lastSupplier, className }: { sku: Sku; canSeeCost: boolean; lastSupplier?: Supplier; className?: string }) {
  const { tr, L, date, money } = useI18n();
  const status = stockStatus(sku);
  const base = tr(unitLabels[sku.baseUnit]);
  const gap = roundQty(sku.stockQty - sku.minStock);

  return (
    <Panel title={tr(m.stockCard)} actions={<StockStatusBadge status={status} />} className={className}>
      <div className="flex flex-col gap-4" data-testid="stock-card">
        <div>
          <p className="text-[13px] text-ink-2">{tr(vocab.onHand)}</p>
          <p className="mt-0.5 text-2xl leading-tight font-semibold text-ink">
            <span className="num" data-testid="stock-on-hand">
              {qtyText(sku.stockQty)}
            </span>{' '}
            <span className="text-base font-medium text-ink-2">{base}</span>
          </p>
          {sku.units.length > 0 ? (
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] text-ink-2">
              <span>{tr(m.alsoInUnits)}</span>
              {sku.units.map((unit) => (
                <Qty key={unit.unit} value={fromBaseQty(sku, sku.stockQty, unit.unit)} unit={unit.unit} className="text-ink" />
              ))}
            </p>
          ) : null}
        </div>

        {sku.minStock > 0 ? (
          <div>
            <Meter
              label={tr(m.lowOnHand)}
              value={sku.stockQty}
              max={sku.minStock * 2}
              target={sku.minStock}
              valueLabel={`${qtyText(sku.stockQty)} ${base}`}
              tone={METER_TONE[status]}
              size="sm"
            />
            <p className="mt-1.5 text-[13px] text-ink-2">
              {gap < 0
                ? tr(m.shortOfMin, { qty: ltr(qtyText(-gap)), unit: base })
                : gap === 0
                  ? tr(m.atMin)
                  : tr(m.aboveMin, { qty: ltr(qtyText(gap)), unit: base })}
            </p>
          </div>
        ) : (
          <p className="text-[13px] text-ink-2">{tr(m.noMinimum)}</p>
        )}

        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(vocab.minStock), value: <Qty value={sku.minStock} unit={sku.baseUnit} /> },
            { label: tr(vocab.reorderQty), value: <Qty value={sku.reorderQty} unit={sku.baseUnit} /> },
            { label: tr(vocab.bin), value: sku.bin ? <span dir="auto">{sku.bin}</span> : '—' },
            ...(canSeeCost
              ? [
                  {
                    label: tr(vocab.avgCost),
                    value: (
                      <span className="whitespace-nowrap">
                        <Money value={sku.avgCost} /> <span className="text-[13px] text-ink-2">{tr(m.perUnit, { unit: base })}</span>
                      </span>
                    ),
                  },
                  { label: tr(vocab.stockValue), value: <Money value={skuStockValue(sku)} strong /> },
                  {
                    label: tr(m.lastPurchase),
                    value:
                      sku.lastPurchaseCost !== undefined && sku.lastPurchaseDate ? (
                        <span className="flex flex-col ltr:items-end rtl:items-start">
                          <span>{tr(m.lastPurchaseValue, { cost: inlineMoney(money(sku.lastPurchaseCost)), date: date(sku.lastPurchaseDate, 'medium') })}</span>
                          {lastSupplier ? <span className="text-[13px] text-ink-2">{L(lastSupplier)}</span> : null}
                        </span>
                      ) : (
                        <span className="text-ink-2">{tr(m.neverPurchased)}</span>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </div>
    </Panel>
  );
}
