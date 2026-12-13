/**
 * Details of an order: who it is for and how it leaves the shop. Used to start a takeaway, drive-up or delivery
 * order, and to edit the details of the order in the cart (guests of a table, customer, car, delivery reference).
 */
import { useId, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Msg } from '@/core/types';
import { Alert, Button, cn, Field, Input, Modal, QtyStepper, SegmentedControl, Textarea } from '@/core/ui';
import {
  errorMessage,
  openOrder,
  rc,
  setOrderDetails,
  useRestaurant,
  type DeliveryChannel,
  type Order,
  type OrderMode,
  type RestaurantError,
} from '@/sectors/restaurant/data';
import { phoneDigits } from '../lib';
import { m } from '../messages';
import { TOUCH_ALERT, TOUCH_FORM } from './bits';

const TITLE: Record<OrderMode, Msg> = {
  dine_in: m.dineInDetails,
  takeaway: m.newTakeaway,
  drive_up: m.newDriveUp,
  delivery: m.newDelivery,
};

const MAX_GUESTS = 60;

export interface OrderDetailsModalProps {
  open: boolean;
  onClose: () => void;
  /** Order type of a new order (ignored when `order` is given). */
  mode: OrderMode;
  /** The open order to edit; `null` starts a new one. */
  order: Order | null;
  /** Called with the new or updated order. */
  onDone: (order: Order, created: boolean) => void;
}

export function OrderDetailsModal({ open, onClose, mode, order, onDone }: OrderDetailsModalProps) {
  // Dine-in orders start from the floor, never from this dialog.
  if (!order && mode === 'dine_in') return null;
  return <DetailsForm open={open} onClose={onClose} mode={order?.mode ?? mode} order={order} onDone={onDone} />;
}

function DetailsForm({ open, onClose, mode, order, onDone }: OrderDetailsModalProps) {
  const { tr, L, num } = useI18n();
  const formId = useId();
  const submitRef = useRef<HTMLButtonElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const allChannels = useRestaurant((s) => s.deliveryChannels);
  // A channel switched off after the order was taken stays selectable for that order.
  const channels = useMemo(() => allChannels.filter((c) => c.active || c.id === order?.channel), [allChannels, order?.channel]);

  const [guests, setGuests] = useState(order?.guests ?? 1);
  const [customerName, setCustomerName] = useState(order?.customerName ?? '');
  const [customerPhone, setCustomerPhone] = useState(order?.customerPhone ?? '');
  const [carPlate, setCarPlate] = useState(order?.carPlate ?? '');
  const [carDescription, setCarDescription] = useState(order?.carDescription ?? '');
  const [channel, setChannel] = useState<DeliveryChannel | ''>(order?.channel ?? channels[0]?.id ?? '');
  const [externalRef, setExternalRef] = useState(order?.externalRef ?? '');
  const [deliveryAddress, setDeliveryAddress] = useState(order?.deliveryAddress ?? '');
  const [note, setNote] = useState(order?.note ?? '');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [failure, setFailure] = useState<RestaurantError | null>(null);
  // A field shows its problem in red once it has been typed in (the phone: once it is left); until then the
  // requirement is written under it as a plain hint, and the submit button stays disabled.
  const touch = (field: string) => setTouched((current) => (current[field] ? current : { ...current, [field]: true }));

  const channelConfig = channels.find((c) => c.id === channel);
  const viaApp = channelConfig?.settlement === 'app';
  const phoneGiven = customerPhone.trim() !== '';
  const errors = {
    car: mode === 'drive_up' && carPlate.trim() === '' && carDescription.trim() === '' ? tr(m.carRequired) : null,
    channel: mode === 'delivery' && !channelConfig ? tr(errorMessage('channel_required')) : null,
    externalRef: mode === 'delivery' && viaApp && externalRef.trim() === '' ? tr(m.externalRefRequired) : null,
    phone:
      mode === 'delivery' && channelConfig && !viaApp && !phoneGiven
        ? tr(m.phoneRequired)
        : phoneGiven && phoneDigits(customerPhone) < 8
          ? tr(m.phoneInvalid)
          : null,
  };
  const invalid = Object.values(errors).some(Boolean);

  const submit = () => {
    if (invalid) return;
    const result = order
      ? setOrderDetails(order.id, {
          ...(order.mode === 'dine_in' ? { guests } : {}),
          customerName,
          customerPhone,
          ...(order.mode === 'drive_up' ? { carPlate, carDescription } : {}),
          ...(order.mode === 'delivery' ? { ...(channel ? { channel } : {}), externalRef, deliveryAddress } : {}),
          note,
        })
      : openOrder({
          mode,
          customer: { name: customerName, phone: customerPhone },
          ...(mode === 'drive_up' ? { carPlate, carDescription } : {}),
          ...(mode === 'delivery' ? { ...(channel ? { channel } : {}), externalRef, deliveryAddress } : {}),
          note,
        });
    if (!result.ok) {
      setFailure(result.error);
      return;
    }
    onDone(result.value, !order);
  };

  const nameField = (
    <Field label={tr(m.customerName)} hint={mode === 'dine_in' || mode === 'takeaway' || mode === 'drive_up' ? tr(m.optional) : undefined}>
      <Input inputSize="touch" value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={80} autoComplete="off" />
    </Field>
  );
  const phoneField = (
    <Field
      label={tr(m.customerPhone)}
      required={mode === 'delivery' && !!channelConfig && !viaApp}
      hint={mode === 'delivery' && channelConfig && !viaApp ? (errors.phone && !touched.phone ? errors.phone : undefined) : tr(m.optional)}
      error={touched.phone ? errors.phone : null}
    >
      <Input
        ltr
        type="tel"
        inputMode="tel"
        inputSize="touch"
        value={customerPhone}
        onChange={(event) => setCustomerPhone(event.target.value)}
        onBlur={() => touch('phone')}
        maxLength={24}
        placeholder="+968 9xxx xxxx"
        autoComplete="off"
      />
    </Field>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={order ? tr(m.editDetails) : tr(TITLE[mode])}
      initialFocusRef={order || mode === 'takeaway' ? submitRef : firstFieldRef}
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <Button size="touch" onClick={onClose} className="px-5">
            {tr(common.cancel)}
          </Button>
          <Button ref={submitRef} size="touch" variant="primary" type="submit" form={formId} disabled={invalid} className="px-5" data-testid="pos-details-submit">
            {order ? tr(common.saveChanges) : tr(m.startOrder)}
          </Button>
        </div>
      }
    >
      <form
        id={formId}
        noValidate
        className={cn('grid gap-4 sm:grid-cols-2', TOUCH_FORM)}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {failure ? (
          <Alert tone="bad" className={cn('sm:col-span-2', TOUCH_ALERT)}>
            {tr(errorMessage(failure))}
          </Alert>
        ) : null}

        {mode === 'dine_in' ? (
          <Field label={tr(rc.guests)} className="sm:col-span-2">
            <QtyStepper size="touch" label={tr(rc.guests)} value={guests} onChange={setGuests} min={1} max={MAX_GUESTS} />
          </Field>
        ) : null}

        {mode === 'drive_up' ? (
          <>
            <Field label={tr(rc.carPlate)} hint={tr(m.carPlateHint)}>
              <Input
                ref={firstFieldRef}
                ltr
                inputSize="touch"
                value={carPlate}
                onChange={(event) => {
                  setCarPlate(event.target.value);
                  touch('car');
                }}
                maxLength={24}
                autoComplete="off"
                autoCapitalize="characters"
                data-testid="pos-details-plate"
              />
            </Field>
            <Field label={tr(m.carDescription)} hint={errors.car && !touched.car ? errors.car : tr(m.carDescriptionHint)} error={touched.car ? errors.car : null}>
              <Input
                inputSize="touch"
                value={carDescription}
                onChange={(event) => {
                  setCarDescription(event.target.value);
                  touch('car');
                }}
                maxLength={80}
                autoComplete="off"
              />
            </Field>
          </>
        ) : null}

        {mode === 'delivery' ? (
          <>
            <Field label={tr(rc.deliveryChannel)} required className="sm:col-span-2" error={touched.channel ? errors.channel : null}>
              {channels.length > 0 ? (
                <SegmentedControl
                  size="touch"
                  block
                  label={tr(rc.deliveryChannel)}
                  value={channel}
                  onChange={(value) => setChannel(value)}
                  options={channels.map((c) => ({ value: c.id, label: L(c), testId: `pos-channel-${c.id}` }))}
                />
              ) : (
                <Alert tone="warn" className={TOUCH_ALERT}>{tr(m.noChannels)}</Alert>
              )}
            </Field>
            {channelConfig ? (
              <p className="-mt-2 text-[15px] text-ink-2 sm:col-span-2">
                {channelConfig.commissionPct > 0 ? tr(m.commissionPct, { pct: num(channelConfig.commissionPct, Number.isInteger(channelConfig.commissionPct) ? 0 : 1) }) : tr(m.noCommission)}
              </p>
            ) : null}
            <Field
              label={tr(rc.externalRef)}
              className="sm:col-span-2"
              required={viaApp}
              hint={viaApp ? (errors.externalRef && !touched.externalRef ? errors.externalRef : undefined) : tr(m.optional)}
              error={touched.externalRef ? errors.externalRef : null}
            >
              <Input
                ref={firstFieldRef}
                ltr
                inputSize="touch"
                value={externalRef}
                onChange={(event) => {
                  setExternalRef(event.target.value);
                  touch('externalRef');
                }}
                maxLength={40}
                autoComplete="off"
                data-testid="pos-details-ref"
              />
            </Field>
          </>
        ) : null}

        {nameField}
        {phoneField}

        {mode === 'delivery' ? (
          <Field label={tr(rc.deliveryAddress)} hint={tr(m.optional)} className="sm:col-span-2">
            <Textarea rows={2} value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} maxLength={160} className="text-base" />
          </Field>
        ) : null}

        <Field label={tr(m.orderNote)} hint={tr(m.orderNoteHint)} className="sm:col-span-2">
          <Textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} className="text-base" />
        </Field>
      </form>
    </Modal>
  );
}
