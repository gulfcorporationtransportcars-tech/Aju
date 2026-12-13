/**
 * Unit conversions calculator of a SKU: a quantity entered in any of its units is shown in every unit, with
 * the price of each unit at both tiers, what the quantity sells for with the VAT in force, and whether the
 * stock on hand covers it. Conversion and pricing come from the data layer's unit and pricing functions.
 */
import { useMemo, useState } from 'react';
import { formatNumber } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import { Alert, Badge, DataTable, Field, KeyValue, Money, NumberInput, Panel, Select, type Column } from '@/core/ui';
import { priceTierLabels, unitLabels, unitsOf, vocab, type PriceTier, type Sku, type Unit } from '@/sectors/construction/data';
import { convertUnits, qtyText, type UnitEquivalent } from '../lib';
import { m } from '../messages';
import { Qty } from './bits';

const TIERS: readonly PriceTier[] = ['retail', 'wholesale'];

export function UnitCalculator({ sku, className }: { sku: Sku; className?: string }) {
  const { tr } = useI18n();
  const vat = useVat();
  const units = unitsOf(sku);
  const [qty, setQty] = useState<number | null>(1);
  const [unitChoice, setUnitChoice] = useState<Unit>(sku.baseUnit);
  // The SKU's unit table can change under the calculator (an edit): fall back to the base unit.
  const unit = units.some((option) => option.unit === unitChoice) ? unitChoice : sku.baseUnit;
  const conversion = useMemo(() => convertUnits(sku, qty, unit, vat), [sku, qty, unit, vat]);

  const columns = useMemo<Column<UnitEquivalent>[]>(
    () => [
      {
        key: 'unit',
        header: tr(common.unit),
        cell: (row) => (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{tr(unitLabels[row.unit])}</span>
            {row.unit === sku.baseUnit ? (
              <Badge size="sm">{tr(m.baseUnitTag)}</Badge>
            ) : (
              <span className="text-xs whitespace-nowrap text-ink-2">
                {tr(m.unitEquals, { unit: tr(unitLabels[row.unit]), factor: ltr(qtyText(row.factor)), base: tr(unitLabels[sku.baseUnit]) })}
              </span>
            )}
          </span>
        ),
      },
      { key: 'qty', header: tr(m.calcEquivalent), align: 'end', cell: (row) => <span className="num font-semibold">{qtyText(row.qty)}</span> },
      { key: 'retail', header: tr(m.calcRetailUnit), align: 'end', cell: (row) => <Money value={row.retailPrice} plain /> },
      { key: 'wholesale', header: tr(m.calcWholesaleUnit), align: 'end', cell: (row) => <Money value={row.wholesalePrice} plain /> },
    ],
    [tr, sku.baseUnit],
  );

  return (
    <Panel title={tr(m.calcTitle)} subtitle={tr(m.calcSubtitle)} className={className}>
      <div className="flex flex-col gap-4" data-testid="unit-calculator">
        <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,12rem)]">
          <Field label={tr(common.quantity)}>
            <NumberInput value={qty} onChange={setQty} min={0} decimals={4} name="calc-qty" />
          </Field>
          <Field label={tr(common.unit)}>
            <Select
              value={unit}
              onChange={(value) => setUnitChoice(value as Unit)}
              options={units.map((option) => ({ value: option.unit, label: tr(unitLabels[option.unit]) }))}
              name="calc-unit"
            />
          </Field>
        </div>

        {conversion ? (
          <>
            <DataTable columns={columns} rows={conversion.rows} rowKey={(row) => row.unit} pageSize={0} dense caption={tr(m.calcTableCaption)} />

            <div>
              <h3 className="text-sm font-semibold text-ink">
                {tr(m.calcValueOf, { qty: ltr(qtyText(qty ?? 0)), unit: tr(unitLabels[unit]) })}
              </h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {TIERS.map((tier) => {
                  const totals = conversion.value[tier];
                  return (
                    <div key={tier} className="rounded-lg border border-line bg-canvas px-3.5 py-1" data-testid={`calc-${tier}`}>
                      <KeyValue
                        columns={1}
                        dense
                        items={[
                          { label: <span className="font-semibold text-ink">{tr(priceTierLabels[tier])}</span>, value: <span className="text-[13px] text-ink-2">{tr(m.calcNet)}</span> },
                          { label: tr(common.subtotal), value: <Money value={totals.subtotal} /> },
                          ...(totals.vat > 0
                            ? [{ label: tr(common.vatPct, { rate: formatNumber(totals.ratePct, { maxDecimals: 2 }) }), value: <Money value={totals.vat} /> }]
                            : []),
                          { label: tr(common.totalInclVat), value: <Money value={totals.total} strong /> },
                        ]}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {conversion.inStock ? (
              <Alert tone="good">{tr(m.calcCovers)}</Alert>
            ) : (
              <Alert tone="warn">
                {tr(m.calcShort, { qty: ltr(qtyText(conversion.shortBy)), unit: tr(unitLabels[sku.baseUnit]) })}{' '}
                <span className="whitespace-nowrap">
                  {tr(vocab.onHand)} <Qty value={sku.stockQty} unit={sku.baseUnit} />
                </span>
              </Alert>
            )}
          </>
        ) : (
          <p className="rounded-md border border-dashed border-line-strong px-3 py-2.5 text-[13px] text-ink-2">{tr(m.calcEnterQty)}</p>
        )}
      </div>
    </Panel>
  );
}
