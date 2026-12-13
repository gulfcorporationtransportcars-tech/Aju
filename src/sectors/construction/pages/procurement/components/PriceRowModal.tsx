/**
 * Add or update one row of a supplier's price list: the SKU, its cost per base unit, the minimum order quantity
 * and the lead time. Shows what the warehouse pays today (average and last purchase cost) and the best price on
 * other suppliers' lists, so a quotation can be judged as it is typed in.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa } from '@/core/types';
import { Alert, Button, Combobox, Field, KeyValue, Modal, Money, MoneyInput, NumberInput, useToast } from '@/core/ui';
import {
  errorMessage,
  setSupplierPrice,
  supplierPriceComparison,
  unitLabels,
  useConstruction,
  vocab,
  type Supplier,
} from '@/sectors/construction/data';
import { m } from '../messages';

const t = defineMessages({
  addTitle: { en: 'Add an item to the price list', ar: 'إضافة صنف إلى قائمة الأسعار' },
  editTitle: { en: 'Update price of {code}', ar: 'تحديث سعر {code}' },
  skuPlaceholder: { en: 'Search by name or SKU code', ar: 'ابحث بالاسم أو رمز الصنف' },
  allListed: { en: 'Every active SKU is already on this price list.', ar: 'جميع الأصناف النشطة مدرجة في قائمة الأسعار هذه.' },
  costLabel: { en: 'Cost per {unit}', ar: 'التكلفة لكل {unit}' },
  costHint: { en: 'Before VAT, per base unit of the SKU', ar: 'قبل الضريبة، للوحدة الأساسية للصنف' },
  costError: { en: 'Enter a cost above zero.', ar: 'أدخل تكلفة أكبر من صفر.' },
  moqError: { en: 'Enter a minimum order quantity above zero.', ar: 'أدخل أقل كمية للطلب أكبر من صفر.' },
  leadError: { en: 'Enter the lead time in whole days.', ar: 'أدخل مدة التوريد بالأيام.' },
  days: { en: 'days', ar: 'يوم' },
  reference: { en: 'For reference', ar: 'للمقارنة' },
  lastPurchase: { en: 'Last purchase cost', ar: 'آخر تكلفة شراء' },
  bestOther: { en: 'Best price on other lists', ar: 'أفضل سعر لدى مورّدين آخرين' },
  noOther: { en: 'No other supplier lists it', ar: 'لا يدرجه مورّد آخر' },
  never: { en: 'Not purchased yet', ar: 'لم يُشترَ بعد' },
  saved: { en: 'Price of {code} saved', ar: 'تم حفظ سعر {code}' },
  save: { en: 'Save price', ar: 'حفظ السعر' },
});

export interface PriceRowModalProps {
  open: boolean;
  onClose: () => void;
  supplier: Supplier;
  /** Update this SKU's row; without it a SKU is chosen from those not yet on the list. */
  skuId?: string | null;
}

export function PriceRowModal({ open, onClose, supplier, skuId: editSkuId }: PriceRowModalProps) {
  const { tr, L, lang } = useI18n();
  const toast = useToast();
  const data = useConstruction();
  const formId = useId();

  const [skuId, setSkuId] = useState<string | null>(null);
  const [unitCost, setUnitCost] = useState<Baisa | null>(null);
  const [minOrderQty, setMinOrderQty] = useState<number | null>(1);
  const [leadTimeDays, setLeadTimeDays] = useState<number | null>(supplier.leadTimeDays);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const state = useConstruction.getState();
    const row = editSkuId ? state.supplierPrices.find((price) => price.supplierId === supplier.id && price.skuId === editSkuId) : undefined;
    setSkuId(editSkuId ?? null);
    setUnitCost(row?.unitCost ?? null);
    setMinOrderQty(row?.minOrderQty ?? 1);
    setLeadTimeDays(row?.leadTimeDays ?? supplier.leadTimeDays);
    setError(null);
    // Reset only when the dialog opens (for a row), never while typing.
  }, [open, editSkuId, supplier.id]);

  const listed = useMemo(() => {
    const ids = new Set<string>();
    for (const price of data.supplierPrices) if (price.supplierId === supplier.id) ids.add(price.skuId);
    return ids;
  }, [data.supplierPrices, supplier.id]);
  const options = useMemo(
    () =>
      data.skus
        .filter((sku) => sku.active && !listed.has(sku.id))
        .map((sku) => ({ value: sku.id, label: L(sku), hint: sku.code }))
        .sort((a, b) => a.label.localeCompare(b.label, lang)),
    [data.skus, listed, L, lang],
  );

  const comparison = useMemo(() => (skuId ? supplierPriceComparison(data, skuId) : undefined), [data, skuId]);
  const sku = comparison?.sku;
  const bestOther = comparison?.offers.find((offer) => offer.supplier.id !== supplier.id);

  const costError = unitCost === null || unitCost <= 0 ? tr(t.costError) : null;
  const moqError = minOrderQty === null || minOrderQty <= 0 ? tr(t.moqError) : null;
  const leadError = leadTimeDays === null || leadTimeDays < 0 ? tr(t.leadError) : null;
  const valid = Boolean(sku) && !costError && !moqError && !leadError;

  const submit = () => {
    if (!valid || !sku || unitCost === null || minOrderQty === null || leadTimeDays === null) return;
    const result = setSupplierPrice({ supplierId: supplier.id, skuId: sku.id, unitCost, minOrderQty, leadTimeDays });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(t.saved, { code: sku.code }));
    onClose();
  };

  const unit = sku ? tr(unitLabels[sku.baseUnit]) : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editSkuId && sku ? tr(t.editTitle, { code: sku.code }) : tr(t.addTitle)}
      description={L(supplier)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="price-save">
            {tr(t.save)}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {error ? <Alert tone="bad">{error}</Alert> : null}
        {editSkuId && sku ? (
          <div>
            <p className="text-sm font-medium text-ink">{L(sku)}</p>
            <p className="text-[13px] text-ink-2">
              <span className="num">{sku.code}</span>
            </p>
          </div>
        ) : options.length === 0 ? (
          <Alert tone="info">{tr(t.allListed)}</Alert>
        ) : (
          <Field label={tr(m.item)} required>
            <Combobox options={options} value={skuId} onChange={setSkuId} placeholder={tr(t.skuPlaceholder)} />
          </Field>
        )}

        {sku ? (
          <>
            <Field label={tr(t.costLabel, { unit })} required hint={tr(t.costHint)} error={unitCost !== null && costError ? costError : undefined}>
              <MoneyInput value={unitCost} onChange={setUnitCost} name="unitCost" autoFocus={Boolean(editSkuId)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tr(vocab.minOrderQty)} required error={moqError ?? undefined}>
                <NumberInput value={minOrderQty} onChange={setMinOrderQty} min={0} decimals={4} suffix={unit} name="minOrderQty" />
              </Field>
              <Field label={tr(vocab.leadTime)} required error={leadError ?? undefined}>
                <NumberInput value={leadTimeDays} onChange={setLeadTimeDays} min={0} suffix={tr(t.days)} name="leadTimeDays" />
              </Field>
            </div>
            <div className="rounded-lg border border-line bg-sunken px-4 py-1">
              <p className="pt-2 text-[13px] font-medium text-ink">
                {tr(t.reference)} ({tr(m.perUnit, { unit })})
              </p>
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(vocab.avgCost), value: <Money value={comparison.avgCost} /> },
                  {
                    label: tr(t.lastPurchase),
                    value: comparison.lastPurchaseCost !== undefined ? <Money value={comparison.lastPurchaseCost} /> : <span className="text-ink-2">{tr(t.never)}</span>,
                  },
                  {
                    label: tr(t.bestOther),
                    value: bestOther ? (
                      <span className="inline-flex flex-wrap items-baseline justify-end gap-x-2">
                        <Money value={bestOther.unitCost} />
                        <span className="text-[13px] text-ink-2">{L(bestOther.supplier)}</span>
                      </span>
                    ) : (
                      <span className="text-ink-2">{tr(t.noOther)}</span>
                    ),
                  },
                ]}
              />
            </div>
          </>
        ) : null}
      </form>
    </Modal>
  );
}
