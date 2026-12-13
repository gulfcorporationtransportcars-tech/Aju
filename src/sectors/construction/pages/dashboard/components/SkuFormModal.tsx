/**
 * Add or edit a SKU: bilingual name, code and barcode (with a generated-barcode button), category, base unit,
 * the multi-unit table (unit, how many base units it holds, optional pack barcode), prices, stock control and
 * VAT. A new SKU may start with an opening stock. The store validates everything again and its refusals are
 * shown in place.
 */
import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Barcode, Plus, Trash2 } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import {
  Alert,
  BilingualInput,
  Button,
  Field,
  IconButton,
  Input,
  Modal,
  MoneyInput,
  NumberInput,
  Select,
  Switch,
  useToast,
} from '@/core/ui';
import {
  SKU_CATEGORIES,
  UNITS,
  addSku,
  errorMessage,
  generateBarcode,
  skuCategoryLabels,
  unitLabels,
  unitPriceFor,
  updateSku,
  useConstruction,
  vocab,
  type Sku,
  type SkuCategory,
  type Unit,
} from '@/sectors/construction/data';
import {
  checkSkuForm,
  draftUnitTable,
  emptySkuForm,
  inlineMoney,
  newUnitRow,
  qtyText,
  skuFormOf,
  skuInputOf,
  skuPatchOf,
  type SkuField,
  type SkuFormState,
  type UnitRow,
  type UnitRowField,
} from '../lib';
import { m } from '../messages';

/** Units a warehouse stocks things in come first in the base-unit list. */
const STOCK_UNITS_FIRST: readonly Unit[] = ['pcs', 'bag', 'bar', 'm3', 'sheet', 'roll', 'length', 'kg', 'box', 'carton', 'drum', 'gallon', 'litre', 'set'];
const UNIT_ORDER: readonly Unit[] = [...STOCK_UNITS_FIRST, ...UNITS.filter((unit) => !STOCK_UNITS_FIRST.includes(unit))];

export interface SkuFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Edit this SKU; omit to add a new one. */
  sku?: Sku;
  /** Category a new SKU starts in (the catalog's current filter). */
  defaultCategory?: SkuCategory;
  /** Whether the user sees average cost (the "price below cost" advice needs it). */
  canSeeCost: boolean;
  onSaved?: (sku: Sku) => void;
}

export function SkuFormModal({ open, onClose, sku, defaultCategory, canSeeCost, onSaved }: SkuFormModalProps) {
  const { tr, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const skus = useConstruction((state) => state.skus);

  const [form, setForm] = useState<SkuFormState>(() => (sku ? skuFormOf(sku) : emptySkuForm(defaultCategory)));
  const [touched, setTouched] = useState<Partial<Record<SkuField, boolean>>>({});
  const [touchedRows, setTouchedRows] = useState<Record<string, Partial<Record<UnitRowField, boolean>>>>({});
  const [failure, setFailure] = useState<string | null>(null);

  const check = useMemo(() => checkSkuForm(form, skus, sku), [form, skus, sku]);
  const editing = sku !== undefined;
  const base = tr(unitLabels[form.baseUnit]);

  const patch = (change: Partial<SkuFormState>, field?: SkuField) => {
    setForm((current) => ({ ...current, ...change }));
    if (field) setTouched((current) => (current[field] ? current : { ...current, [field]: true }));
    setFailure(null);
  };
  const patchRow = (key: string, change: Partial<UnitRow>, field: UnitRowField) => {
    setForm((current) => ({ ...current, units: current.units.map((row) => (row.key === key ? { ...row, ...change } : row)) }));
    setTouchedRows((current) => ({ ...current, [key]: { ...current[key], [field]: true } }));
    setFailure(null);
  };
  // An existing SKU shows what is wrong straight away; a new one only once a field has been visited.
  const errorOf = (field: SkuField): ReactNode => (editing || touched[field] ? (check.fields[field] ? tr(check.fields[field]) : undefined) : undefined);
  const rowErrorOf = (row: UnitRow, field: UnitRowField): ReactNode => {
    const issue = check.rows[row.key]?.[field];
    if (!issue) return undefined;
    // A duplicate is worth saying at once; "required" waits until the cell was visited.
    const visited = touchedRows[row.key]?.[field] || sku?.units.some((unit) => unit.unit === row.unit);
    return visited || issue === m.errUnitDuplicate ? tr(issue) : undefined;
  };

  /** Next free in-house barcode, counting the ones typed into this form as taken. */
  const nextBarcode = (): string =>
    generateBarcode([
      ...skus.filter((candidate) => candidate.id !== sku?.id),
      { barcode: form.barcode.trim(), units: form.units.map((row) => ({ unit: form.baseUnit, factor: 1, barcode: row.barcode.trim() })) },
    ]);

  const usedUnits = new Set<Unit>([form.baseUnit, ...form.units.flatMap((row) => (row.unit === '' ? [] : [row.unit]))]);
  const freeUnits = UNIT_ORDER.filter((unit) => !usedUnits.has(unit));
  const unitTable = draftUnitTable(form);

  const belowCost =
    canSeeCost && sku && sku.avgCost > 0 && ((form.retailPrice !== null && form.retailPrice < sku.avgCost) || (form.wholesalePrice !== null && form.wholesalePrice < sku.avgCost));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!check.valid) return;
    const result = sku ? updateSku(sku.id, skuPatchOf(form)) : addSku(skuInputOf(form));
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(sku ? m.skuUpdated : m.skuAdded, { code: result.value.code }), {
      description: sku ? undefined : tr(m.barcodeGenerated, { barcode: ltr(result.value.barcode) }),
    });
    onSaved?.(result.value);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={sku ? tr(m.editSkuTitle, { code: sku.code }) : tr(m.addSku)}
      description={tr(m.formNote)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!check.valid} data-testid="sku-form-submit">
            {sku ? tr(common.saveChanges) : tr(m.addSku)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-6" noValidate data-testid="sku-form">
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}

        <section className="flex flex-col gap-3">
          <BilingualInput label={tr(m.nameLabel)} value={form.name} onChange={(value) => patch({ name: value }, 'name')} error={errorOf('name')} required />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
            <Field label={tr(vocab.skuCode)} error={errorOf('code')} hint={tr(m.codeHint)} required>
              <Input
                ltr
                value={form.code}
                onChange={(event) => patch({ code: event.target.value.toUpperCase() }, 'code')}
                autoComplete="off"
                spellCheck={false}
                maxLength={24}
                data-testid="sku-code"
              />
            </Field>
            <Field label={tr(vocab.barcode)} error={errorOf('barcode')} hint={editing ? undefined : tr(m.barcodeHintAdd)} required={editing}>
              <div className="flex gap-2">
                <Input
                  ltr
                  value={form.barcode}
                  onChange={(event) => patch({ barcode: event.target.value }, 'barcode')}
                  autoComplete="off"
                  spellCheck={false}
                  inputMode="numeric"
                  maxLength={32}
                  className="min-w-0 flex-1"
                  data-testid="sku-barcode"
                />
                <IconButton icon={Barcode} label={tr(m.generateBarcode)} variant="secondary" onClick={() => patch({ barcode: nextBarcode() }, 'barcode')} data-testid="sku-generate-barcode" />
              </div>
            </Field>
            <Field label={tr(common.category)} required className="sm:col-span-2 lg:col-span-1">
              <Select
                value={form.category}
                onChange={(value) => patch({ category: value as SkuCategory })}
                options={SKU_CATEGORIES.map((category) => ({ value: category, label: tr(skuCategoryLabels[category]) }))}
              />
            </Field>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <div>
            <h3 className="text-sm font-semibold text-ink">{tr(m.unitsAndBarcodes)}</h3>
            <p className="mt-0.5 text-[13px] text-ink-2">{tr(m.unitsHint)}</p>
          </div>
          <Field label={tr(vocab.baseUnit)} hint={editing ? tr(m.baseUnitLocked) : undefined} required className="sm:max-w-56">
            <Select
              value={form.baseUnit}
              disabled={editing}
              onChange={(value) => patch({ baseUnit: value as Unit })}
              // A unit already listed as an alternative cannot also be the base unit.
              options={UNIT_ORDER.map((unit) => ({ value: unit, label: tr(unitLabels[unit]), disabled: form.units.some((row) => row.unit === unit) }))}
            />
          </Field>

          {form.units.length === 0 ? (
            <p className="rounded-md border border-dashed border-line-strong px-3 py-2.5 text-[13px] text-ink-2">{tr(m.noAltUnits)}</p>
          ) : (
            <ul className="flex flex-col gap-3" data-testid="sku-units">
              {form.units.map((row, index) => {
                const priced = row.unit !== '' && row.factor !== null && row.factor > 0 && !check.rows[row.key]?.unit;
                return (
                  <li key={row.key} className="rounded-lg border border-line bg-canvas p-3" aria-label={tr(m.unitRow, { n: index + 1 })}>
                    <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,10rem)_minmax(0,1fr)_auto]">
                      <Field label={tr(common.unit)} error={rowErrorOf(row, 'unit')} required>
                        <Select
                          value={row.unit}
                          onChange={(value) => patchRow(row.key, { unit: value as Unit }, 'unit')}
                          placeholder={tr(common.select)}
                          options={UNIT_ORDER.filter((unit) => unit === row.unit || !usedUnits.has(unit)).map((unit) => ({ value: unit, label: tr(unitLabels[unit]) }))}
                        />
                      </Field>
                      <Field label={tr(m.factorLabel, { base })} error={rowErrorOf(row, 'factor')} required>
                        <NumberInput value={row.factor} onChange={(value) => patchRow(row.key, { factor: value }, 'factor')} min={0} decimals={4} />
                      </Field>
                      <Field label={tr(m.packBarcodeOptional)} error={rowErrorOf(row, 'barcode')}>
                        <div className="flex gap-2">
                          <Input
                            ltr
                            value={row.barcode}
                            onChange={(event) => patchRow(row.key, { barcode: event.target.value }, 'barcode')}
                            autoComplete="off"
                            spellCheck={false}
                            inputMode="numeric"
                            maxLength={32}
                            className="min-w-0 flex-1"
                          />
                          <IconButton icon={Barcode} label={tr(m.generateBarcode)} variant="secondary" onClick={() => patchRow(row.key, { barcode: nextBarcode() }, 'barcode')} />
                        </div>
                      </Field>
                      <IconButton
                        icon={Trash2}
                        label={tr(m.removeUnit)}
                        className="sm:mt-[26px]"
                        onClick={() => {
                          setForm((current) => ({ ...current, units: current.units.filter((candidate) => candidate.key !== row.key) }));
                          setFailure(null);
                        }}
                      />
                    </div>
                    {priced && row.unit !== '' && row.factor !== null ? (
                      <p className="mt-2 text-[13px] text-ink-2">
                        {tr(m.unitEquals, { unit: tr(unitLabels[row.unit]), factor: ltr(qtyText(row.factor)), base })}
                        {form.retailPrice !== null && form.wholesalePrice !== null ? (
                          <>
                            {'. '}
                            {tr(m.unitPreview, {
                              retail: inlineMoney(money(unitPriceFor(unitTable, row.unit, 'retail'))),
                              wholesale: inlineMoney(money(unitPriceFor(unitTable, row.unit, 'wholesale'))),
                              unit: tr(unitLabels[row.unit]),
                            })}
                          </>
                        ) : null}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              icon={Plus}
              disabled={freeUnits.length === 0}
              onClick={() => setForm((current) => ({ ...current, units: [...current.units, newUnitRow()] }))}
              data-testid="sku-add-unit"
            >
              {tr(m.addUnit)}
            </Button>
            {freeUnits.length === 0 ? <span className="text-[13px] text-ink-2">{tr(m.allUnitsUsed)}</span> : null}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">{tr(m.pricesHeading, { unit: base })}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr(vocab.retailPrice)} error={errorOf('retailPrice')} required>
              <MoneyInput value={form.retailPrice} onChange={(value) => patch({ retailPrice: value }, 'retailPrice')} name="retailPrice" />
            </Field>
            <Field label={tr(vocab.wholesalePrice)} error={errorOf('wholesalePrice')} required>
              <MoneyInput value={form.wholesalePrice} onChange={(value) => patch({ wholesalePrice: value }, 'wholesalePrice')} name="wholesalePrice" />
            </Field>
          </div>
          {check.warnings.map((warning) => (
            <Alert key={warning.en} tone="warn">
              {tr(warning)}
            </Alert>
          ))}
          {belowCost && sku ? <Alert tone="warn">{tr(m.belowCost, { cost: inlineMoney(money(sku.avgCost)) })}</Alert> : null}
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-ink">{tr(m.stockHeading)}</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={tr(vocab.minStock)} error={errorOf('minStock')} required>
              <NumberInput value={form.minStock} onChange={(value) => patch({ minStock: value }, 'minStock')} min={0} decimals={2} suffix={base} name="minStock" />
            </Field>
            <Field label={tr(vocab.reorderQty)} error={errorOf('reorderQty')} required>
              <NumberInput value={form.reorderQty} onChange={(value) => patch({ reorderQty: value }, 'reorderQty')} min={0} decimals={2} suffix={base} name="reorderQty" />
            </Field>
            <Field label={tr(vocab.bin)}>
              <Input value={form.bin} onChange={(event) => patch({ bin: event.target.value })} placeholder="A-03" dir="auto" maxLength={24} autoComplete="off" />
            </Field>
          </div>
        </section>

        {editing ? null : (
          <section className="flex flex-col gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">{tr(m.openingHeading)}</h3>
              <p className="mt-0.5 text-[13px] text-ink-2">{tr(m.openingHint)}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tr(m.openingQty)} error={errorOf('openingQty')}>
                <NumberInput value={form.openingQty} onChange={(value) => patch({ openingQty: value }, 'openingQty')} min={0} decimals={3} suffix={base} name="openingQty" />
              </Field>
              <Field label={tr(m.openingCost, { unit: base })} error={touched.cost || touched.openingQty ? (check.fields.cost ? tr(check.fields.cost) : undefined) : undefined}>
                <MoneyInput value={form.cost} onChange={(value) => patch({ cost: value }, 'cost')} name="cost" />
              </Field>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-3">
          <Switch checked={form.vatable} onChange={(value) => patch({ vatable: value })} label={tr(m.vatable)} />
          {editing ? <Switch checked={form.active} onChange={(value) => patch({ active: value })} label={tr(m.activeSwitch)} /> : null}
        </section>
      </form>
    </Modal>
  );
}
