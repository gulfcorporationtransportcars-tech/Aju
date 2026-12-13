/**
 * Create a delivery challan against a sales order: quantities per line (never more than what remains on the
 * order or what the warehouse holds), vehicle plate, driver and receiver. Creating it deducts stock.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { PackageCheck, TriangleAlert } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, Button, DateInput, Field, Input, Modal, NumberInput, Textarea, useToast } from '@/core/ui';
import {
  bilingualText,
  createDeliveryChallan,
  errorMessage,
  orderFulfilment,
  unitLabels,
  useConstruction,
  vocab,
  type DeliveryChallan,
  type SalesOrder,
  qtyDecimalsFor,
} from '@/sectors/construction/data';
import { floorQty, qtyText } from '../lib';
import { m } from '../messages';

export interface ChallanDialogProps {
  open: boolean;
  onClose: () => void;
  order: SalesOrder;
  onCreated?: (challan: DeliveryChallan) => void;
}

export function ChallanDialog({ open, onClose, order, onCreated }: ChallanDialogProps) {
  const { tr, L, lang } = useI18n();
  const toast = useToast();
  const formId = useId();
  const skus = useConstruction((s) => s.skus);
  const customers = useConstruction((s) => s.customers);
  const fulfilment = useMemo(() => orderFulfilment(order, { skus }), [order, skus]);
  const customer = customers.find((c) => c.id === order.customerId);
  const today = todayISO();

  const [quantities, setQuantities] = useState<Record<string, number | null>>({});
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [driverName, setDriverName] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const available = () => Object.fromEntries(fulfilment.lines.map((row) => [row.line.id, floorQty(row.deliverable ?? 0) || null]));

  useEffect(() => {
    if (!open) return;
    setQuantities(available());
    setVehiclePlate('');
    setDriverName('');
    setReceiverName(bilingualText(customer, 'contactName', lang));
    setDate(todayISO());
    setNotes('');
    setError(null);
    // Prefill once per opening; later stock changes must not overwrite what was typed.
  }, [open, order.id]);

  const lineErrors = fulfilment.lines.map((row) => {
    const qty = quantities[row.line.id] ?? 0;
    if (qty <= 0) return null;
    if (qty > row.toDeliver + 1e-6) return tr(errorMessage('exceeds_ordered'));
    if (row.onHand !== undefined && qty > row.onHand + 1e-6) {
      return tr(m.onlyOnHand, { qty: qtyText(row.onHand), unit: tr(unitLabels[row.line.unit]) });
    }
    return null;
  });
  const picked = fulfilment.lines
    .map((row) => ({ lineId: row.line.id, qty: quantities[row.line.id] ?? 0 }))
    .filter((line) => line.qty > 0);
  const dateError =
    date === ''
      ? tr(common.required)
      : date > today
        ? tr(errorMessage('future_date'))
        : date < order.date
          ? tr(m.dateBeforeOrder)
          : null;
  const detailsComplete = Boolean(vehiclePlate.trim() && driverName.trim() && receiverName.trim());
  const valid = picked.length > 0 && lineErrors.every((e) => e === null) && !dateError && detailsComplete;

  const submit = () => {
    if (!valid || date === '') return;
    const result = createDeliveryChallan(order.id, picked, {
      vehiclePlate,
      driverName,
      receiverName,
      date,
      ...(notes.trim() ? { notes } : {}),
    });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.challanCreated, { number: result.value.number }));
    onClose();
    onCreated?.(result.value);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={tr(m.challanFor, { number: order.number })}
      description={customer ? L(customer) : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" icon={PackageCheck} disabled={!valid} data-testid="challan-submit">
            {tr(m.createChallan)}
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
        <p className="text-sm text-ink-2">{tr(m.challanIntro)}</p>
        {error ? <Alert tone="bad">{error}</Alert> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setQuantities(available())}>
            {tr(m.deliverAllAvailable)}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setQuantities({})}>
            {tr(m.clearQuantities)}
          </Button>
        </div>

        <div className="scrollbar-thin overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-xs font-semibold text-ink-2">
                <th scope="col" className="border-b border-line bg-canvas px-3 py-2 text-start">
                  {tr(m.item)}
                </th>
                <th scope="col" className="border-b border-line bg-canvas px-3 py-2 ltr:text-end rtl:text-start">
                  {tr(vocab.remaining)}
                </th>
                <th scope="col" className="border-b border-line bg-canvas px-3 py-2 ltr:text-end rtl:text-start">
                  {tr(vocab.onHand)}
                </th>
                <th scope="col" className="w-40 border-b border-line bg-canvas px-3 py-2 text-start">
                  {tr(m.deliverNow)}
                </th>
              </tr>
            </thead>
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {fulfilment.lines.map((row, index) => {
                const unit = tr(unitLabels[row.line.unit]);
                const done = row.toDeliver <= 0;
                const lineError = lineErrors[index];
                const short = !done && row.onHand !== undefined && row.onHand + 1e-6 < row.toDeliver;
                return (
                  <tr key={row.line.id}>
                    <td className="border-b border-line px-3 py-2 align-top">
                      <p className="font-medium text-ink">{L(row.line)}</p>
                      <p className="text-[13px] text-ink-2">
                        <span className="num">{row.line.skuCode}</span>
                      </p>
                    </td>
                    <td className="border-b border-line px-3 py-2 align-top ltr:text-end rtl:text-start">
                      <span className="num">{qtyText(row.toDeliver)}</span> <span className="text-ink-2">{unit}</span>
                    </td>
                    <td className="border-b border-line px-3 py-2 align-top ltr:text-end rtl:text-start">
                      <span className={short ? 'inline-flex items-center gap-1 font-medium text-bad' : undefined}>
                        {short ? <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                        <span>
                          <span className="num">{qtyText(row.onHand ?? 0)}</span> <span className={short ? undefined : 'text-ink-2'}>{unit}</span>
                        </span>
                      </span>
                    </td>
                    <td className="border-b border-line px-3 py-2 align-top">
                      {done ? (
                        <span className="text-[13px] text-ink-2">{tr(m.nothingRemaining)}</span>
                      ) : (
                        <>
                          <NumberInput
                            value={quantities[row.line.id] ?? null}
                            onChange={(qty) => setQuantities((current) => ({ ...current, [row.line.id]: qty }))}
                            min={0}
                            decimals={qtyDecimalsFor(row.line.unit)}
                            suffix={unit}
                            placeholder="0"
                            invalid={Boolean(lineError)}
                            aria-label={`${tr(m.deliverNow)}: ${L(row.line)}`}
                          />
                          {lineError ? (
                            <p className="mt-1 text-[13px] font-medium text-bad" role="alert">
                              {lineError}
                            </p>
                          ) : null}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {picked.length === 0 ? <p className="text-[13px] text-ink-2">{tr(m.enterDeliveryQty)}</p> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(vocab.vehiclePlate)} required>
            <Input ltr value={vehiclePlate} onChange={(event) => setVehiclePlate(event.target.value)} maxLength={20} name="vehiclePlate" />
          </Field>
          <Field label={tr(m.driverName)} required>
            <Input value={driverName} onChange={(event) => setDriverName(event.target.value)} maxLength={80} name="driverName" />
          </Field>
          <Field label={tr(m.receiverName)} required>
            <Input value={receiverName} onChange={(event) => setReceiverName(event.target.value)} maxLength={80} name="receiverName" />
          </Field>
          <Field label={tr(m.dispatchDate)} required error={dateError ?? undefined}>
            <DateInput value={date} onChange={setDate} min={order.date} max={today} />
          </Field>
        </div>
        {detailsComplete ? null : <p className="text-[13px] text-ink-2">{tr(errorMessage('dispatch_details_required'))}</p>}
        <Field label={tr(common.notes)}>
          <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} maxLength={300} />
        </Field>
      </form>
    </Modal>
  );
}
