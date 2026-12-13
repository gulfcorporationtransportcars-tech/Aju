/**
 * Line editor shared by the quotation builder and the sales-order form: SKU (with stock and price), unit,
 * quantity, unit price (defaults by tier and unit), discount %. Amounts, stock cover and refusals come from
 * the `previewSale` rows the form passes in — nothing is priced here.
 */
import { useMemo, type ReactNode } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { formatNumber } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { DocumentTotals } from '@/core/money';
import { Button, Combobox, IconButton, KeyValue, Money, MoneyInput, NumberInput, Select, cn } from '@/core/ui';
import {
  errorMessage,
  priceTierLabels,
  qtyDecimalsFor,
  unitLabels,
  unitsOf,
  type PriceTier,
  type SalePreviewLine,
  type Sku,
  type Unit,
} from '@/sectors/construction/data';
import { emptyLine, lineForSku, listPrice, qtyText, type LineDraft } from '../lib';
import { m } from '../messages';

/** Column template of the dense single-row layout (wide containers). */
const ROW_GRID =
  'grid grid-cols-2 items-end gap-2 @xl:grid-cols-4 @4xl:grid-cols-[minmax(14rem,1fr)_10.5rem_5.5rem_8.5rem_5.5rem_7.5rem_2.25rem]';

export interface LineEditorProps {
  lines: readonly LineDraft[];
  onChange: (lines: LineDraft[]) => void;
  skus: readonly Sku[];
  tier: PriceTier;
  /** `previewSale` row of each filled line, by draft key. */
  preview: ReadonlyMap<string, SalePreviewLine>;
}

export function LineEditor({ lines, onChange, skus, tier, preview }: LineEditorProps) {
  const { tr, L, money, amount } = useI18n();
  const skuById = useMemo(() => new Map(skus.map((sku) => [sku.id, sku])), [skus]);

  const options = useMemo(
    () =>
      skus
        .filter((sku) => sku.active)
        .map((sku) => ({
          value: sku.id,
          label: L(sku),
          hint: tr(m.skuHint, {
            code: sku.code,
            stock: qtyText(sku.stockQty),
            unit: tr(unitLabels[sku.baseUnit]),
            price: money(tier === 'wholesale' ? sku.wholesalePrice : sku.retailPrice),
          }),
        })),
    [skus, tier, L, tr, money],
  );

  const patch = (key: string, change: Partial<LineDraft>) =>
    onChange(lines.map((line) => (line.key === key ? { ...line, ...change } : line)));

  const pickSku = (line: LineDraft, skuId: string | null) => {
    const sku = skuId ? skuById.get(skuId) : undefined;
    if (!sku) {
      patch(line.key, { skuId: null, unit: null, unitPrice: null, priceEdited: false });
      return;
    }
    const fresh = lineForSku(sku, tier, sku.baseUnit, line.qty ?? 1);
    patch(line.key, { skuId: fresh.skuId, unit: fresh.unit, qty: fresh.qty, unitPrice: fresh.unitPrice, priceEdited: false });
  };

  const pickUnit = (line: LineDraft, sku: Sku, unit: Unit) =>
    patch(line.key, { unit, unitPrice: listPrice(sku, unit, tier), priceEdited: false });

  const remove = (key: string) => {
    const rest = lines.filter((line) => line.key !== key);
    onChange(rest.length > 0 ? rest : [emptyLine()]);
  };

  const caption = (text: string) => <span className="mb-1 block text-xs text-ink-2 @4xl:hidden">{text}</span>;

  return (
    // Enter in a quantity or price field confirms that field; it must never submit the surrounding form.
    <div
      className="@container"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
    >
      <div className={cn(ROW_GRID, 'hidden border-b border-line pb-2 text-xs font-semibold text-ink-2 @4xl:grid')} aria-hidden="true">
        <span>{tr(m.item)}</span>
        <span>{tr(common.unit)}</span>
        <span>{tr(common.quantity)}</span>
        <span>{tr(m.priceOmr)}</span>
        <span>{tr(m.discountPct)}</span>
        <span className="ltr:text-end rtl:text-start">{tr(common.amountOmr)}</span>
        <span />
      </div>

      <ul className="divide-y divide-line">
        {lines.map((line, index) => {
          const sku = line.skuId ? skuById.get(line.skuId) : undefined;
          const row = preview.get(line.key);
          const list = sku && line.unit ? listPrice(sku, line.unit, tier) : null;
          const lineNo = index + 1;
          let error: ReactNode = null;
          if (sku) {
            if (line.qty === null || line.qty <= 0) error = tr(m.enterQty);
            else if (line.unitPrice === null) error = tr(m.enterPrice);
            else if (row?.error) error = tr(errorMessage(row.error));
          }
          const short = row && row.shortBy > 0 && line.unit;
          return (
            <li key={line.key} className="py-3" data-testid={`line-${lineNo}`}>
              <div className={ROW_GRID}>
                <div className="col-span-2 min-w-0 @xl:col-span-4 @4xl:col-span-1">
                  {caption(`${tr(m.item)} ${lineNo}`)}
                  <Combobox
                    options={options}
                    value={line.skuId}
                    onChange={(value) => pickSku(line, value)}
                    placeholder={tr(m.chooseSku)}
                    aria-label={`${tr(m.item)} ${lineNo}`}
                    clearable
                  />
                </div>
                <div className="min-w-0">
                  {caption(tr(common.unit))}
                  <Select
                    value={line.unit ?? ''}
                    onChange={(value) => sku && pickUnit(line, sku, value as Unit)}
                    disabled={!sku}
                    aria-label={`${tr(common.unit)} ${lineNo}`}
                    placeholder="—"
                    options={
                      sku
                        ? unitsOf(sku).map((u) => ({
                            value: u.unit,
                            label:
                              u.factor === 1
                                ? tr(unitLabels[u.unit])
                                : tr(m.unitWithFactor, {
                                    unit: tr(unitLabels[u.unit]),
                                    factor: qtyText(u.factor),
                                    base: tr(unitLabels[sku.baseUnit]),
                                  }),
                          }))
                        : []
                    }
                  />
                </div>
                <div className="min-w-0">
                  {caption(tr(common.quantity))}
                  <NumberInput
                    value={line.qty}
                    onChange={(qty) => patch(line.key, { qty })}
                    min={0}
                    decimals={line.unit ? qtyDecimalsFor(line.unit) : 3}
                    disabled={!sku}
                    invalid={Boolean(sku) && (line.qty === null || line.qty <= 0)}
                    aria-label={`${tr(common.quantity)} ${lineNo}`}
                  />
                </div>
                <div className="min-w-0">
                  {caption(tr(m.priceOmr))}
                  <MoneyInput
                    value={line.unitPrice}
                    onChange={(unitPrice) => patch(line.key, { unitPrice, priceEdited: unitPrice !== list })}
                    disabled={!sku}
                    invalid={Boolean(sku) && line.unitPrice === null}
                    aria-label={`${tr(m.priceOmr)} ${lineNo}`}
                  />
                </div>
                <div className="min-w-0">
                  {caption(tr(m.discountPct))}
                  <NumberInput
                    value={line.discountPct}
                    onChange={(discountPct) => patch(line.key, { discountPct })}
                    min={0}
                    max={100}
                    decimals={2}
                    suffix="%"
                    placeholder="0"
                    disabled={!sku}
                    aria-label={`${tr(m.discountPct)} ${lineNo}`}
                  />
                </div>
                <div className="col-span-1 min-w-0 @xl:col-span-3 @4xl:col-span-1">
                  {caption(tr(common.amountOmr))}
                  <p className="flex h-9 items-center text-sm font-semibold text-ink @4xl:justify-end" data-testid={`line-amount-${lineNo}`}>
                    {row?.line ? <span className="num">{amount(row.line.amount)}</span> : <span className="text-ink-3">—</span>}
                  </p>
                </div>
                <div className="flex justify-end">
                  <IconButton icon={Trash2} label={`${tr(m.removeLine)} ${lineNo}`} onClick={() => remove(line.key)} />
                </div>
              </div>

              {sku ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
                  <span className="num">{sku.code}</span>
                  {line.unit ? (
                    <span className={short ? 'font-medium text-warn' : undefined}>
                      {tr(m.onHandInUnit, { qty: qtyText(row?.onHandInUnit ?? sku.stockQty), unit: tr(unitLabels[line.unit]) })}
                    </span>
                  ) : null}
                  {list !== null ? (
                    <span>{tr(m.listPriceOf, { tier: tr(priceTierLabels[tier]), price: money(list) })}</span>
                  ) : null}
                  {line.priceEdited && list !== null ? (
                    <button
                      type="button"
                      onClick={() => patch(line.key, { unitPrice: list, priceEdited: false })}
                      className="inline-flex items-center gap-1 rounded-sm font-medium text-accent-ink hover:underline"
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                      {tr(m.resetPrice)}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {short && row && line.unit ? (
                <p className="mt-1 text-[13px] text-warn">
                  {tr(m.shortOfStock, { qty: qtyText(row.onHandInUnit), unit: tr(unitLabels[line.unit]) })}
                </p>
              ) : null}
              {error ? (
                <p className="mt-1 text-[13px] font-medium text-bad" role="alert">
                  {error}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="border-t border-line pt-3">
        <Button icon={Plus} onClick={() => onChange([...lines, emptyLine()])} data-testid="add-line">
          {tr(m.addLine)}
        </Button>
      </div>
    </div>
  );
}

/** A VAT rate as the settings screen and the printed documents write it: "5", "7.5" (never "7.50"). */
export const vatRateText = (ratePct: number): string => formatNumber(ratePct, { maxDecimals: 2 });

/** Subtotal, VAT at the configured rate and total of a document — the figures of a `previewSale` / stored document. */
export function TotalsBlock({ totals, className }: { totals: DocumentTotals; className?: string }) {
  const { tr } = useI18n();
  const split = totals.ratePct > 0 && totals.exempt > 0;
  return (
    <KeyValue
      columns={1}
      dense
      className={className}
      items={[
        { label: tr(common.subtotal), value: <Money value={totals.subtotal} /> },
        ...(split
          ? [
              { label: tr(common.taxableAmount), value: <Money value={totals.taxable} /> },
              { label: tr(m.nonTaxable), value: <Money value={totals.exempt} /> },
            ]
          : []),
        ...(totals.ratePct > 0
          ? [{ label: tr(common.vatPct, { rate: vatRateText(totals.ratePct) }), value: <Money value={totals.vat} /> }]
          : []),
        {
          label: <span className="text-sm font-semibold text-ink">{tr(totals.ratePct > 0 ? common.totalInclVat : common.total)}</span>,
          value: <Money value={totals.total} strong className="text-base" />,
        },
      ]}
    />
  );
}
