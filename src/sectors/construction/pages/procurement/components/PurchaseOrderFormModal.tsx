/**
 * Purchase-order form: supplier, expected date, lines (SKU, unit, quantity, unit cost) and notes — for a new
 * order or a draft being revised. Costs default to the supplier's list price for the chosen unit; every figure
 * shown (line amounts, input VAT, total) comes from `previewPurchase`, the same costing the store applies.
 * "Save draft" keeps it with the buyer; "Save and submit for approval" also sends it to the manager.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { ListPlus, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { addDays, formatNumber, todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import {
  Alert,
  Badge,
  Button,
  Combobox,
  DateInput,
  Field,
  IconButton,
  KeyValue,
  Modal,
  Money,
  MoneyInput,
  NumberInput,
  Select,
  Switch,
  Textarea,
  useToast,
} from '@/core/ui';
import {
  createPurchaseOrder,
  errorMessage,
  lowStockSkus,
  previewPurchase,
  stockStatus,
  stockStatusLabels,
  submitPurchaseOrder,
  unitLabels,
  unitsOf,
  updatePurchaseOrder,
  useConstruction,
  vocab,
  type PurchaseOrder,
  type Sku,
  type Unit,
} from '@/sectors/construction/data';
import { useDayCount } from '../hooks';
import {
  atLeast,
  emptyPoLine,
  filledPoLines,
  hasMissingCost,
  indexById,
  poLineForSku,
  poLineFromOrder,
  purchasePreviewByKey,
  qtyText,
  toPurchaseInputs,
  type PoLineDraft,
  type PoPrefill,
} from '../lib';
import { m } from '../messages';

const t = defineMessages({
  newTitle: { en: 'New purchase order', ar: 'أمر شراء جديد' },
  editTitle: { en: 'Edit purchase order {number}', ar: 'تعديل أمر الشراء {number}' },
  intro: {
    en: 'Costs follow the supplier’s price list for the unit you choose. The order goes to the manager for approval before goods can be received.',
    ar: 'تتبع التكاليف قائمة أسعار المورّد للوحدة التي تختارها. يُرسل الأمر إلى المدير للاعتماد قبل استلام أي بضاعة.',
  },
  supplierPlaceholder: { en: 'Choose a supplier', ar: 'اختر المورّد' },
  supplierFacts: { en: 'Terms: {terms}. Usual delivery: {lead}.', ar: 'شروط السداد: {terms}. مدة التوريد المعتادة: {lead}.' },
  expectedHint: { en: 'When the goods should reach the warehouse', ar: 'موعد وصول البضاعة إلى المستودع' },
  datePast: { en: 'The expected date cannot be in the past.', ar: 'لا يمكن أن يكون تاريخ التوريد المتوقع في الماضي.' },
  dateBeforeOrder: { en: 'The expected date cannot be before the order date.', ar: 'لا يمكن أن يسبق تاريخ التوريد المتوقع تاريخ الأمر.' },
  linesTitle: { en: 'Order lines', ar: 'بنود الأمر' },
  listedOnly: { en: 'Only items on this supplier’s price list', ar: 'أصناف قائمة أسعار هذا المورّد فقط' },
  skuPlaceholder: { en: 'Search by name or SKU code', ar: 'ابحث بالاسم أو رمز الصنف' },
  noSku: { en: 'No SKU matches', ar: 'لا يوجد صنف مطابق' },
  addLine: { en: 'Add line', ar: 'إضافة بند' },
  addLowStock: { en: 'Add low-stock items ({n})', ar: 'إضافة الأصناف الناقصة ({n})' },
  addLowStockHint: {
    en: 'Items below minimum stock that this supplier lists, at their reorder quantity.',
    ar: 'الأصناف التي نزلت عن الحد الأدنى وتتوفر لدى هذا المورّد، بكمية إعادة الطلب.',
  },
  removeLine: { en: 'Remove line {n}', ar: 'حذف البند {n}' },
  qtyRequired: { en: 'Enter a quantity above zero.', ar: 'أدخل كمية أكبر من صفر.' },
  chooseSupplier: { en: 'Choose a supplier to continue.', ar: 'اختر المورّد للمتابعة.' },
  chooseDate: { en: 'Set the expected delivery date.', ar: 'حدّد تاريخ التوريد المتوقع.' },
  lineNeeds: { en: 'Line {n}: {problem}', ar: 'البند {n}: {problem}' },
  stockLine: {
    en: 'On hand {qty} {unit}, minimum {min}, reorder quantity {reorder}',
    ar: 'المتوفر {qty} {unit}، الحد الأدنى {min}، كمية إعادة الطلب {reorder}',
  },
  costRequired: { en: 'Enter the unit cost, or reset it to the list price.', ar: 'أدخل تكلفة الوحدة أو أعدها إلى سعر القائمة.' },
  listPrice: { en: 'Supplier list price', ar: 'سعر قائمة المورّد' },
  listPriceWas: { en: 'List price {price}', ar: 'سعر القائمة {price}' },
  notListed: {
    en: 'Not on this supplier’s price list. The last purchase cost is suggested — confirm it with the supplier.',
    ar: 'غير مدرج في قائمة أسعار هذا المورّد. تُقترح آخر تكلفة شراء؛ أكّدها مع المورّد.',
  },
  resetCost: { en: 'Use list price', ar: 'استخدام سعر القائمة' },
  unitWithFactor: { en: '{unit} ({factor} {base})', ar: '{unit} ({factor} {base})' },
  noLines: { en: 'Add at least one line to the order.', ar: 'أضف بنداً واحداً على الأقل إلى الأمر.' },
  notesPlaceholder: { en: 'Delivery instructions, quotation reference…', ar: 'تعليمات التوريد، مرجع عرض السعر…' },
  savedNotSubmitted: {
    en: 'The order was saved as a draft but could not be submitted: {reason}',
    ar: 'حُفظ الأمر كمسودة لكن تعذّر إرساله: {reason}',
  },
});

export interface PurchaseOrderFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Revise this draft instead of creating an order. */
  order?: PurchaseOrder;
  /** Start a new order with this supplier and these items (from the price comparison or a low-stock shortcut). */
  prefill?: PoPrefill | null;
  onSaved?: (order: PurchaseOrder) => void;
}

export function PurchaseOrderFormModal({ open, onClose, order, prefill, onSaved }: PurchaseOrderFormModalProps) {
  const { tr, L, money, lang } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const data = useConstruction();
  const dayCount = useDayCount();
  const formId = useId();
  const today = todayISO();

  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [expectedDate, setExpectedDate] = useState<ISODate | ''>('');
  const [dateEdited, setDateEdited] = useState(false);
  const [lines, setLines] = useState<PoLineDraft[]>([emptyPoLine()]);
  const [notes, setNotes] = useState('');
  const [listedOnly, setListedOnly] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const skus = useMemo(() => indexById(data.skus), [data.skus]);
  const suppliers = useMemo(() => indexById(data.suppliers), [data.suppliers]);
  const supplier = supplierId ? suppliers.get(supplierId) : undefined;

  // Start from the order being revised, the pre-fill request, or a blank form — once per opening.
  const prefillKey = prefill ? `${prefill.supplierId ?? ''}|${prefill.items.map((item) => `${item.skuId}:${item.qty ?? ''}`).join(',')}` : '';
  useEffect(() => {
    if (!open) return;
    const state = useConstruction.getState();
    setError(null);
    setListedOnly(true);
    if (order) {
      setSupplierId(order.supplierId);
      setExpectedDate(order.expectedDate);
      setDateEdited(true);
      setLines(order.lines.map(poLineFromOrder));
      setNotes(order.notes ?? '');
      return;
    }
    const startSupplier = prefill?.supplierId ? state.suppliers.find((s) => s.id === prefill.supplierId && s.active) : undefined;
    const startLines = (prefill?.items ?? []).flatMap((item) => {
      const sku = state.skus.find((s) => s.id === item.skuId);
      return sku ? [poLineForSku(sku, item.qty ?? null)] : [];
    });
    setSupplierId(startSupplier?.id ?? null);
    setExpectedDate(startSupplier ? addDays(todayISO(), startSupplier.leadTimeDays) : '');
    setDateEdited(false);
    setLines(startLines.length > 0 ? startLines : [emptyPoLine()]);
    setNotes('');
    // Reset only when the form opens (for another order or another pre-fill), never while typing.
  }, [open, order?.id, prefillKey]);

  const chooseSupplier = (id: string | null) => {
    setSupplierId(id);
    const next = id ? suppliers.get(id) : undefined;
    // Until the buyer picks a date, it follows the supplier's usual lead time.
    if (next && !dateEdited) setExpectedDate(addDays(today, next.leadTimeDays));
  };

  const listedSkuIds = useMemo(() => {
    const ids = new Set<string>();
    for (const price of data.supplierPrices) if (price.supplierId === supplierId) ids.add(price.skuId);
    return ids;
  }, [data.supplierPrices, supplierId]);
  const hasPriceList = listedSkuIds.size > 0;

  const preview = useMemo(
    () => previewPurchase(data, { supplierId: supplierId ?? '', lines: toPurchaseInputs(lines) }, vat),
    [data, supplierId, lines, vat],
  );
  const previewOf = useMemo(() => purchasePreviewByKey(lines, preview), [lines, preview]);
  const filled = filledPoLines(lines);
  // The same lines costed at the supplier's list price, to tell a typed cost from the list and to offer a reset.
  const listCostOf = useMemo(() => {
    const drafts = filledPoLines(lines);
    const listed = previewPurchase(
      data,
      { supplierId: supplierId ?? '', lines: drafts.map((line) => ({ skuId: line.skuId!, unit: line.unit!, qty: 1 })) },
      vat,
    );
    return new Map(drafts.map((line, index) => [line.key, listed.lines[index]?.line?.unitCost]));
  }, [data, supplierId, lines, vat]);

  const usedSkuIds = useMemo(() => new Set(filled.map((line) => line.skuId!)), [filled]);
  const skuOptions = useMemo(() => {
    const restrict = listedOnly && hasPriceList;
    return data.skus
      .filter((sku) => usedSkuIds.has(sku.id) || (sku.active && (!restrict || listedSkuIds.has(sku.id))))
      .map((sku) => ({ value: sku.id, label: L(sku), hint: sku.code }))
      .sort((a, b) => a.label.localeCompare(b.label, lang));
  }, [data.skus, listedOnly, hasPriceList, listedSkuIds, usedSkuIds, L, lang]);

  const supplierOptions = useMemo(
    () =>
      data.suppliers
        .filter((s) => s.active || s.id === supplierId)
        .map((s) => ({ value: s.id, label: L(s), hint: s.phone }))
        .sort((a, b) => a.label.localeCompare(b.label, lang)),
    [data.suppliers, supplierId, L, lang],
  );

  // Low-stock items this supplier lists and the order does not carry yet.
  const lowStockToAdd = useMemo(() => {
    if (!supplierId) return [];
    const minimums = new Map<string, number>();
    for (const price of data.supplierPrices) if (price.supplierId === supplierId) minimums.set(price.skuId, price.minOrderQty);
    return lowStockSkus(data)
      .filter((row) => minimums.has(row.sku.id) && !usedSkuIds.has(row.sku.id))
      .map((row) => ({ sku: row.sku, qty: atLeast(row.suggestedOrderQty, minimums.get(row.sku.id) ?? 0) }));
  }, [data, supplierId, usedSkuIds]);

  const patchLine = (key: string, patch: Partial<PoLineDraft>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const chooseSku = (key: string, skuId: string | null) => {
    const sku = skuId ? skus.get(skuId) : undefined;
    patchLine(key, { skuId: sku?.id ?? null, unit: sku?.baseUnit ?? null, unitCost: null, costEdited: false });
  };
  const removeLine = (key: string) =>
    setLines((current) => {
      const next = current.filter((line) => line.key !== key);
      return next.length > 0 ? next : [emptyPoLine()];
    });
  const addLowStock = () =>
    setLines((current) => [...current.filter((line) => line.skuId !== null), ...lowStockToAdd.map((row) => poLineForSku(row.sku, row.qty))]);

  const supplierError = !supplier ? tr(t.chooseSupplier) : !supplier.active ? tr(errorMessage('supplier_inactive')) : null;
  const dateError =
    expectedDate === ''
      ? tr(t.chooseDate)
      : order
        ? expectedDate < order.date
          ? tr(t.dateBeforeOrder)
          : null
        : expectedDate < today
          ? tr(t.datePast)
          : null;
  const linesError = filled.length === 0 ? tr(t.noLines) : null;

  /** What is wrong with a line, if anything — the text of the refusal the store would give. */
  const lineProblem = (line: PoLineDraft): string | null => {
    const row = previewOf.get(line.key);
    if (!row) return null;
    if (line.costEdited && line.unitCost === null) return tr(t.costRequired);
    if (!row.error) return null;
    return row.error === 'invalid_lines' ? tr(t.qtyRequired) : tr(errorMessage(row.error));
  };
  const firstLineProblem = (() => {
    for (const [index, line] of lines.entries()) {
      const problem = lineProblem(line);
      if (problem) return tr(t.lineNeeds, { n: index + 1, problem });
    }
    return null;
  })();
  const valid = !supplierError && !dateError && !linesError && !preview.lineError && !hasMissingCost(lines);
  /** The first thing that keeps the order from being saved, said next to the totals. */
  const blocker = supplierError ?? dateError ?? linesError ?? firstLineProblem;

  const save = (mode: 'draft' | 'submit') => {
    if (!valid || !supplierId || expectedDate === '') return;
    const input = { supplierId, expectedDate, lines: toPurchaseInputs(lines), notes };
    const result = order ? updatePurchaseOrder(order.id, input) : createPurchaseOrder(input);
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    const saved = result.value;
    if (mode === 'submit') {
      const submitted = submitPurchaseOrder(saved.id);
      if (submitted.ok) toast.success(tr(m.poSubmitted, { number: saved.number }));
      else toast.warn(tr(t.savedNotSubmitted, { reason: tr(errorMessage(submitted.error)) }));
    } else {
      toast.success(tr(order ? m.poUpdated : m.poSavedDraft, { number: saved.number }));
    }
    onSaved?.(saved);
    onClose();
  };

  const unitOptions = (sku: Sku) =>
    unitsOf(sku).map((unit) => ({
      value: unit.unit,
      label:
        unit.factor === 1
          ? tr(unitLabels[unit.unit])
          : tr(t.unitWithFactor, { unit: tr(unitLabels[unit.unit]), factor: qtyText(unit.factor), base: tr(unitLabels[sku.baseUnit]) }),
    }));

  const terms = supplier
    ? supplier.paymentTermsDays > 0
      ? tr(m.terms, { days: dayCount(supplier.paymentTermsDays) })
      : tr(m.termsCash)
    : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={order ? tr(t.editTitle, { number: order.number }) : tr(t.newTitle)}
      description={tr(t.intro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} disabled={!valid} data-testid="po-save-draft">
            {tr(order ? common.saveChanges : m.saveDraft)}
          </Button>
          <Button variant="primary" onClick={() => save('submit')} disabled={!valid} data-testid="po-save-submit">
            {tr(m.saveAndSubmit)}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save('draft');
        }}
      >
        {error ? <Alert tone="bad">{error}</Alert> : null}

        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_13rem]">
          <Field
            label={tr(common.supplier)}
            required
            error={supplier && !supplier.active ? supplierError : undefined}
            hint={supplier ? tr(t.supplierFacts, { terms, lead: supplier.leadTimeDays > 0 ? dayCount(supplier.leadTimeDays) : tr(m.sameDay) }) : undefined}
          >
            <Combobox
              options={supplierOptions}
              value={supplierId}
              onChange={chooseSupplier}
              placeholder={tr(t.supplierPlaceholder)}
              aria-label={tr(common.supplier)}
            />
          </Field>
          <Field
            label={tr(vocab.expectedDate)}
            required
            error={expectedDate !== '' ? dateError : undefined}
            hint={tr(t.expectedHint)}
          >
            <DateInput
              value={expectedDate}
              min={order ? order.date : today}
              onChange={(value) => {
                setExpectedDate(value);
                setDateEdited(true);
              }}
              name="expectedDate"
            />
          </Field>
        </div>

        <section aria-labelledby={`${formId}-lines`} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 id={`${formId}-lines`} className="text-sm font-semibold text-ink">
              {tr(t.linesTitle)}
            </h3>
            {hasPriceList ? <Switch checked={listedOnly} onChange={setListedOnly} label={tr(t.listedOnly)} /> : null}
          </div>

          <div className="hidden grid-cols-[minmax(0,1fr)_8.5rem_6.5rem_8.5rem_7rem_2.25rem] gap-2 px-3 text-xs font-medium text-ink-2 md:grid">
            <span>{tr(m.item)}</span>
            <span>{tr(common.unit)}</span>
            <span>{tr(common.quantity)}</span>
            <span>{tr(m.unitCost)}</span>
            <span className="ltr:text-end rtl:text-start">{tr(m.amountOmr)}</span>
            <span />
          </div>

          <ul className="flex flex-col gap-2">
            {lines.map((line, index) => {
              const sku = line.skuId ? skus.get(line.skuId) : undefined;
              const row = previewOf.get(line.key);
              const problem = lineProblem(line);
              // A quantity that was never typed is named beside the totals, not shouted on the line.
              const lineError = problem && !(row?.error === 'invalid_lines' && line.qty === null) ? problem : null;
              const listed = row?.listedUnitCost;
              const listForUnit = listed !== undefined ? listCostOf.get(line.key) : undefined;
              const shownCost = line.costEdited ? line.unitCost : (row?.line?.unitCost ?? listCostOf.get(line.key) ?? null);
              const differsFromList = line.costEdited && listForUnit !== undefined && line.unitCost !== listForUnit;
              const status = sku ? stockStatus(sku) : 'ok';
              return (
                <li key={line.key} className="rounded-lg border border-line bg-surface p-3" data-testid={`po-line-${index}`}>
                  <div className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1fr)_8.5rem_6.5rem_8.5rem_7rem_2.25rem] md:items-center">
                    <div className="col-span-2 md:col-span-1">
                      <span className="mb-1 block text-xs text-ink-2 md:hidden">{tr(m.item)}</span>
                      <Combobox
                        options={skuOptions}
                        value={line.skuId}
                        onChange={(value) => chooseSku(line.key, value)}
                        placeholder={tr(t.skuPlaceholder)}
                        emptyText={tr(t.noSku)}
                        aria-label={`${tr(m.item)} ${index + 1}`}
                        invalid={row?.error === 'sku_inactive' || row?.error === 'not_found'}
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-xs text-ink-2 md:hidden">{tr(common.unit)}</span>
                      <Select
                        value={line.unit ?? ''}
                        onChange={(value) => patchLine(line.key, { unit: value as Unit, unitCost: null, costEdited: false })}
                        options={sku ? unitOptions(sku) : []}
                        disabled={!sku}
                        aria-label={`${tr(common.unit)} ${index + 1}`}
                        invalid={row?.error === 'invalid_unit'}
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-xs text-ink-2 md:hidden">{tr(common.quantity)}</span>
                      <NumberInput
                        value={line.qty}
                        onChange={(value) => patchLine(line.key, { qty: value })}
                        min={0}
                        decimals={4}
                        disabled={!sku}
                        aria-label={`${tr(common.quantity)} ${index + 1}`}
                        invalid={Boolean(sku) && row?.error === 'invalid_lines' && line.qty !== null}
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-xs text-ink-2 md:hidden">{tr(m.unitCost)}</span>
                      <MoneyInput
                        value={shownCost}
                        onChange={(value) => patchLine(line.key, { unitCost: value, costEdited: true })}
                        disabled={!sku}
                        aria-label={`${tr(m.unitCost)} ${index + 1}`}
                        invalid={line.costEdited && line.unitCost === null}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 md:block">
                      <span className="text-xs text-ink-2 md:hidden">{tr(m.amountOmr)}</span>
                      <p className="text-sm ltr:text-end rtl:text-start">
                        {row?.line ? <Money value={row.line.amount} plain strong /> : <span className="text-ink-3">—</span>}
                      </p>
                    </div>
                    <div className="flex justify-end">
                      <IconButton icon={Trash2} label={tr(t.removeLine, { n: index + 1 })} onClick={() => removeLine(line.key)} />
                    </div>
                  </div>

                  {sku ? (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
                      <span>
                        {tr(t.stockLine, {
                          qty: qtyText(sku.stockQty),
                          unit: tr(unitLabels[sku.baseUnit]),
                          min: qtyText(sku.minStock),
                          reorder: qtyText(sku.reorderQty),
                        })}
                      </span>
                      {status !== 'ok' ? (
                        <Badge tone={status === 'out' ? 'bad' : 'warn'} size="sm">
                          {tr(stockStatusLabels[status])}
                        </Badge>
                      ) : null}
                      {supplier ? (
                        listed !== undefined ? (
                          differsFromList && listForUnit !== undefined ? (
                            <span className="inline-flex flex-wrap items-center gap-x-2">
                              <span>{tr(t.listPriceWas, { price: money(listForUnit) })}</span>
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-sm font-medium text-accent-ink hover:underline"
                                onClick={() => patchLine(line.key, { unitCost: null, costEdited: false })}
                              >
                                <RotateCcw className="size-3.5" aria-hidden="true" />
                                {tr(t.resetCost)}
                              </button>
                            </span>
                          ) : (
                            <Badge tone="good" size="sm">
                              {tr(t.listPrice)}
                            </Badge>
                          )
                        ) : (
                          <span className="text-warn">{tr(t.notListed)}</span>
                        )
                      ) : null}
                    </div>
                  ) : null}
                  {lineError ? (
                    <p className="mt-2 text-[13px] font-medium text-bad" role="alert">
                      {lineError}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" icon={Plus} onClick={() => setLines((current) => [...current, emptyPoLine()])} data-testid="po-add-line">
              {tr(t.addLine)}
            </Button>
            {lowStockToAdd.length > 0 ? (
              <Button size="sm" variant="outline" icon={ListPlus} onClick={addLowStock} title={tr(t.addLowStockHint)} data-testid="po-add-low-stock">
                {tr(t.addLowStock, { n: lowStockToAdd.length })}
              </Button>
            ) : null}
          </div>
        </section>

        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_20rem]">
          <Field label={tr(common.notes)}>
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} maxLength={400} dir="auto" placeholder={tr(t.notesPlaceholder)} name="notes" />
          </Field>
          <div className="rounded-lg border border-line bg-sunken px-4 py-2">
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(common.subtotal), value: <Money value={preview.subtotal} /> },
                {
                  label: supplier?.vatRegistered
                    ? tr(m.inputVat, { rate: formatNumber(vat.vatEnabled ? vat.ratePct : 0, { maxDecimals: 2 }) })
                    : tr(m.inputVatPlain),
                  value: <Money value={preview.vat} />,
                },
                { label: tr(m.totalInclVat), value: <Money value={preview.total} strong /> },
              ]}
            />
            {supplier && !supplier.vatRegistered ? <p className="pb-2 text-[13px] text-ink-2">{tr(m.noVatSupplier)}</p> : null}
            {blocker ? (
              <p className="border-t border-line py-2 text-[13px] text-ink-2" data-testid="po-form-blocker">
                {blocker}
              </p>
            ) : null}
          </div>
        </div>
      </form>
    </Modal>
  );
}
