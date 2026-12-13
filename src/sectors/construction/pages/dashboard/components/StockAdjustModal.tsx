/**
 * Stock adjustment: the reason decides what is asked — the counted quantity for a stock count, the quantity
 * written off for damage, loss or expiry, the quantity found, or a free +/− with a note. The form shows the
 * signed difference, the stock after it and the change in stock value before `adjustStock` posts the movement.
 */
import { useId, useMemo, useState, type FormEvent } from 'react';
import { ltr, useI18n, type Msg } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, Combobox, Field, KeyValue, Modal, Money, NumberInput, SegmentedControl, Select, Textarea, useToast } from '@/core/ui';
import {
  adjustStock,
  adjustmentReasonLabels,
  errorMessage,
  unitLabels,
  unitsOf,
  useConstruction,
  vocab,
  type StockAdjustmentReason,
  type Unit,
} from '@/sectors/construction/data';
import { ADJUSTMENT_KIND, ADJUSTMENT_REASONS, previewAdjustment, qtyText, type AdjustmentDraft, type AdjustmentKind } from '../lib';
import { m } from '../messages';
import { Qty } from './bits';

const QTY_LABEL: Record<AdjustmentKind, Msg> = {
  count: m.countedQty,
  write_off: m.writeOffQty,
  found: m.foundQty,
  either: common.quantity,
};

export interface StockAdjustModalProps {
  open: boolean;
  onClose: () => void;
  /** The SKU to adjust; omit to let the user pick one. */
  skuId?: string;
  /** Whether the user sees the value at average cost. */
  canSeeCost: boolean;
}

export function StockAdjustModal({ open, onClose, skuId, canSeeCost }: StockAdjustModalProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const skus = useConstruction((state) => state.skus);

  const [pickedId, setPickedId] = useState<string | null>(skuId ?? null);
  const sku = useMemo(() => skus.find((candidate) => candidate.id === pickedId), [skus, pickedId]);
  const [draft, setDraft] = useState<AdjustmentDraft>({ reason: 'count_correction', qty: null, unit: 'pcs', direction: 'remove', note: '' });
  const [qtyTouched, setQtyTouched] = useState(false);
  const [noteTouched, setNoteTouched] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // The quantity is entered in a unit of the chosen SKU: fall back to its base unit when the draft's unit is not one of them.
  const units = sku ? unitsOf(sku) : [];
  const unit: Unit = sku && units.some((option) => option.unit === draft.unit) ? draft.unit : (sku?.baseUnit ?? draft.unit);
  const effective: AdjustmentDraft = { ...draft, unit };
  const preview = sku ? previewAdjustment(sku, effective) : null;
  const kind = ADJUSTMENT_KIND[draft.reason];

  const patch = (change: Partial<AdjustmentDraft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setFailure(null);
  };

  const pickSku = (id: string | null) => {
    setPickedId(id);
    setQtyTouched(false);
    setFailure(null);
    setDraft((current) => ({ ...current, qty: null }));
  };

  const options = useMemo(
    () =>
      skus.map((candidate) => ({
        value: candidate.id,
        label: `${candidate.code} ${L(candidate)}`,
        hint: tr(m.skuOptionHint, { code: candidate.code, qty: ltr(qtyText(candidate.stockQty)), unit: tr(unitLabels[candidate.baseUnit]) }),
      })),
    [skus, L, tr],
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!sku || !preview || !preview.ready || preview.delta === null) return;
    const result = adjustStock(sku.id, preview.delta, draft.reason, draft.note.trim() || undefined);
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    toast.success(tr(m.adjusted, { ref: ltr(result.value.ref) }), {
      description: tr(m.adjustedDetail, { code: ltr(sku.code), qty: ltr(qtyText(result.value.balanceAfter)), unit: tr(unitLabels[sku.baseUnit]) }),
    });
    onClose();
  };

  const qtyError = preview?.qtyIssue && (qtyTouched || draft.qty !== null) ? tr(preview.qtyIssue) : undefined;
  const noteError = preview?.noteIssue && noteTouched ? tr(preview.noteIssue) : undefined;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={sku && skuId ? tr(m.adjustTitleFor, { code: sku.code }) : tr(m.adjustStock)}
      description={tr(m.adjustDescription)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!preview?.ready} data-testid="adjust-submit">
            {tr(m.postAdjustment)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate data-testid="adjust-form">
        {failure ? <Alert tone="bad">{tr(errorMessage(failure))}</Alert> : null}

        {skuId ? null : (
          <Field label={tr(vocab.sku)} required>
            <Combobox options={options} value={pickedId} onChange={pickSku} placeholder={tr(m.chooseSku)} clearable />
          </Field>
        )}

        {sku ? (
          <>
            <div className="rounded-lg border border-line bg-canvas px-3.5 py-3">
              <p className="text-sm font-medium text-ink">{L(sku)}</p>
              <p className="mt-0.5 flex flex-wrap gap-x-4 text-[13px] text-ink-2">
                <span className="num">{sku.code}</span>
                {sku.bin ? (
                  <span>
                    {tr(vocab.bin)} <span dir="auto">{sku.bin}</span>
                  </span>
                ) : null}
              </p>
              {sku.active ? null : <p className="mt-1 text-[13px] text-warn">{tr(m.inactiveSkuNote)}</p>}
            </div>

            <Field label={tr(m.reasonLabel)} required>
              <Select
                value={draft.reason}
                onChange={(value) => patch({ reason: value as StockAdjustmentReason })}
                options={ADJUSTMENT_REASONS.map((reason) => ({ value: reason, label: tr(adjustmentReasonLabels[reason]) }))}
                name="reason"
              />
            </Field>

            {kind === 'either' ? (
              <SegmentedControl
                label={tr(m.directionLabel)}
                value={draft.direction}
                onChange={(direction) => patch({ direction })}
                options={[
                  { value: 'remove', label: tr(m.directionRemove), testId: 'adjust-remove' },
                  { value: 'add', label: tr(m.directionAdd), testId: 'adjust-add' },
                ]}
                className="self-start"
              />
            ) : null}

            <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)]">
              <Field label={tr(QTY_LABEL[kind])} error={qtyError} required>
                <NumberInput
                  value={draft.qty}
                  onChange={(value) => {
                    patch({ qty: value });
                    setQtyTouched(true);
                  }}
                  min={0}
                  decimals={4}
                  name="qty"
                  autoFocus={Boolean(skuId)}
                />
              </Field>
              <Field label={tr(common.unit)}>
                <Select
                  value={unit}
                  onChange={(value) => patch({ unit: value as Unit })}
                  options={units.map((option) => ({ value: option.unit, label: tr(unitLabels[option.unit]) }))}
                  disabled={units.length < 2}
                  name="unit"
                />
              </Field>
            </div>

            <Field label={tr(m.noteLabel)} error={noteError} required={draft.reason === 'other'}>
              <Textarea
                value={draft.note}
                onChange={(event) => {
                  patch({ note: event.target.value });
                  setNoteTouched(true);
                }}
                onBlur={() => setNoteTouched(true)}
                rows={2}
                maxLength={240}
                placeholder={tr(m.notePlaceholder)}
                name="note"
              />
            </Field>

            <div className="rounded-lg border border-line bg-canvas px-3.5 py-1" data-testid="adjust-preview">
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(m.onHandNow), value: <Qty value={sku.stockQty} unit={sku.baseUnit} /> },
                  {
                    label: tr(m.difference),
                    value:
                      preview && preview.delta !== null ? (
                        <span className="whitespace-nowrap">
                          <span className="num font-semibold text-ink">{`${preview.delta > 0 ? '+' : preview.delta < 0 ? '−' : ''}${qtyText(Math.abs(preview.delta))}`}</span>{' '}
                          <span className="text-ink-2">{tr(unitLabels[sku.baseUnit])}</span>
                        </span>
                      ) : (
                        '—'
                      ),
                  },
                  {
                    label: tr(m.onHandAfter),
                    value: preview && preview.after !== null && preview.after >= 0 ? <Qty value={preview.after} unit={sku.baseUnit} strong /> : '—',
                  },
                  ...(canSeeCost
                    ? [{ label: tr(m.valueChange), value: preview && preview.delta !== null && preview.after !== null && preview.after >= 0 ? <Money value={preview.value} /> : '—' }]
                    : []),
                ]}
              />
            </div>
          </>
        ) : null}
      </form>
    </Modal>
  );
}
