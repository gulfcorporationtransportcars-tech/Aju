/**
 * Stock count of one ingredient: the counted quantity replaces the quantity on record; the screen shows the
 * variance against the books (and its value) before it is recorded, and asks for the reason.
 */
import { useId, useState, type FormEvent } from 'react';
import { ClipboardCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Badge, Button, Field, KeyValue, Modal, Money, Textarea, useToast } from '@/core/ui';
import { adjustIngredientStock, bookQty, errorMessage, ingredientCost, type InventoryRow, type StockAdjustError } from '@/sectors/restaurant/data';
import { displayUnitFor, type DisplayUnit } from '../lib';
import { m } from '../messages';
import { Qty, QtyInput, qtyString } from './common';

const REASONS = [m.reasonSpill, m.reasonPortion, m.reasonDelivery, m.reasonMiscount, m.reasonUnrecorded] as const;

export function StockCountModal({ ingredient, onClose }: { ingredient: InventoryRow; onClose: () => void }) {
  const { tr, L, lang } = useI18n();
  const toast = useToast();
  const formId = useId();
  const [counted, setCounted] = useState<number | null>(null);
  const [display, setDisplay] = useState<DisplayUnit>(() => displayUnitFor(Math.max(ingredient.stockQty, ingredient.minQty, ingredient.packQty), ingredient.unit));
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<StockAdjustError | null>(null);

  const book = bookQty(ingredient);
  const variance = counted === null ? null : Math.round((counted - book) * 1000) / 1000;
  const value = variance === null ? 0 : ingredientCost(Math.abs(variance), ingredient.costMilli);
  const reasonMissing = variance !== null && variance !== 0 && reason.trim() === '';
  const invalid = counted === null || variance === 0 || reasonMissing;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (counted === null || invalid) return;
    const result = adjustIngredientStock(ingredient.id, { countedQty: counted, note: reason });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast.success(tr(m.countDone), {
      description: tr(m.countDoneBody, { name: L(ingredient), before: qtyString(book, ingredient.unit, lang), after: qtyString(counted, ingredient.unit, lang) }),
    });
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={tr(m.countTitle, { name: L(ingredient) })}
      description={tr(m.countIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button variant="primary" icon={ClipboardCheck} type="submit" form={formId} disabled={invalid} data-testid="count-submit">
            {tr(m.countSubmit)}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error ? <Alert tone="bad">{tr(errorMessage(error))}</Alert> : null}
        <KeyValue
          columns={1}
          dense
          className="rounded-lg border border-line bg-canvas px-4 py-1"
          items={
            ingredient.shortQty > 0
              ? [
                  { label: tr(m.countShelf), value: <Qty value={ingredient.stockQty} unit={ingredient.unit} /> },
                  { label: tr(m.countShort), value: <Qty value={-ingredient.shortQty} unit={ingredient.unit} /> },
                  { label: tr(m.countOnRecord), value: <Qty value={book} unit={ingredient.unit} strong /> },
                ]
              : [{ label: tr(m.countOnRecord), value: <Qty value={book} unit={ingredient.unit} strong /> }]
          }
        />
        <Field label={tr(m.countCounted)} required error={touched && counted === null ? tr(m.countEnter) : undefined}>
          <QtyInput
            value={counted}
            onChange={(next) => {
              setCounted(next);
              setError(null);
            }}
            unit={ingredient.unit}
            display={display}
            onDisplayChange={setDisplay}
            inputSize="lg"
            autoFocus
          />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-line px-4 py-3" aria-live="polite" data-testid="count-variance">
          <span className="text-sm text-ink-2">{tr(m.countVariance)}</span>
          {variance === null ? (
            <span className="text-sm text-ink-3">—</span>
          ) : variance === 0 ? (
            <Badge tone="good">{tr(m.countMatches)}</Badge>
          ) : (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Badge tone={variance < 0 ? 'bad' : 'info'} icon={variance < 0 ? TrendingDown : TrendingUp}>
                {tr(variance < 0 ? m.countUnder : m.countOver, { qty: qtyString(Math.abs(variance), ingredient.unit, lang) })}
              </Badge>
              <span className="text-sm text-ink-2">
                {tr(m.countValue)} <Money value={variance < 0 ? -value : value} strong />
              </span>
            </span>
          )}
        </div>
        {variance === 0 ? <Alert tone="info">{tr(m.countNoChange)}</Alert> : null}
        {variance !== null && variance !== 0 ? (
          <Field label={tr(m.countReason)} required error={touched && reasonMissing ? tr(m.countReasonRequired) : undefined}>
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} maxLength={200} placeholder={tr(m.countReasonPlaceholder)} name="count-reason" />
          </Field>
        ) : null}
        {variance !== null && variance !== 0 ? (
          <div className="-mt-2 flex flex-wrap gap-2">
            {REASONS.map((preset) => (
              <Button key={preset.en} size="sm" aria-pressed={reason === tr(preset)} onClick={() => setReason(tr(preset))}>
                {tr(preset)}
              </Button>
            ))}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
