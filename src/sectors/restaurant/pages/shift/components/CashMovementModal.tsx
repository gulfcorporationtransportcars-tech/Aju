/** Record a cash drop to the safe, a pay-out or a pay-in on the open shift: amount, reason, and who — the signed-in user. */
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useI18n, type Msg } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa } from '@/core/types';
import { Alert, Button, Field, Input, Modal, MoneyInput, SegmentedControl, useToast } from '@/core/ui';
import {
  CASH_MOVEMENT_LABELS,
  addCashMovement,
  errorMessage,
  rc,
  type CashMovement,
  type CashMovementError,
  type CashMovementKind,
  type Shift,
} from '@/sectors/restaurant/data';
import { m } from '../messages';
import { MOVEMENT_LOOK } from './common';

/** Cash out first (drop, pay-out), then cash in. */
const KIND_ORDER: readonly CashMovementKind[] = ['drop', 'pay_out', 'pay_in'];
const HINTS: Record<CashMovementKind, Msg> = { drop: m.dropHint, pay_out: m.payOutHint, pay_in: m.payInHint };
const SUBMIT: Record<CashMovementKind, Msg> = { drop: m.recordDrop, pay_out: m.recordPayOut, pay_in: m.recordPayIn };
const QUICK_REASONS: Record<CashMovementKind, readonly Msg[]> = {
  drop: [m.reasonSafe, m.reasonBank],
  pay_out: [m.reasonSupplies, m.reasonGas, m.reasonIce, m.reasonTip],
  pay_in: [m.reasonChange, m.reasonTopUp],
};

export interface CashMovementModalProps {
  shift: Shift;
  /** The kind the dialog opens on, or `null` when it is closed. */
  kind: CashMovementKind | null;
  onClose: () => void;
  /** The movement was recorded (the caller may offer its slip). */
  onRecorded: (shift: Shift, movement: CashMovement) => void;
}

export function CashMovementModal({ shift, kind: initialKind, onClose, onRecorded }: CashMovementModalProps) {
  const { tr, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const [kind, setKind] = useState<CashMovementKind>(initialKind ?? 'drop');
  const [amount, setAmount] = useState<Baisa | null>(null);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState({ amount: false, reason: false });
  const [refusal, setRefusal] = useState<CashMovementError | null>(null);

  useEffect(() => {
    if (!initialKind) return;
    setKind(initialKind);
    setAmount(null);
    setReason('');
    setTouched({ amount: false, reason: false });
    setRefusal(null);
  }, [initialKind]);

  const amountValid = amount !== null && amount > 0;
  const reasonValid = reason.trim() !== '';
  const amountError =
    touched.amount && !amountValid ? tr(m.amountRequired) : refusal === 'invalid_amount' || refusal === 'insufficient_drawer_cash' ? tr(errorMessage(refusal)) : null;
  const reasonError = (touched.reason && !reasonValid) || refusal === 'reason_required' ? tr(m.reasonRequired) : null;
  const otherRefusal = refusal && refusal !== 'invalid_amount' && refusal !== 'insufficient_drawer_cash' && refusal !== 'reason_required' ? refusal : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTouched({ amount: true, reason: true });
    setRefusal(null);
    if (!amountValid || !reasonValid) return;
    const result = addCashMovement(shift.id, { kind, amount, reason });
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    const movement = result.value.movements[result.value.movements.length - 1]!;
    toast.success(tr(m.movementRecorded, { kind: tr(CASH_MOVEMENT_LABELS[kind]), amount: money(amount) }));
    onRecorded(result.value, movement);
  };

  return (
    <Modal
      open={initialKind !== null}
      onClose={onClose}
      size="md"
      title={tr(m.recordMovement)}
      description={tr(HINTS[kind])}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            {tr(common.cancel)}
          </Button>
          <Button size="lg" variant="primary" type="submit" form={formId} icon={MOVEMENT_LOOK[kind].icon} disabled={!amountValid || !reasonValid} data-testid="movement-submit">
            {tr(SUBMIT[kind])}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <SegmentedControl<CashMovementKind>
          label={tr(m.movementKind)}
          size="touch"
          block
          value={kind}
          onChange={(next) => {
            setKind(next);
            setRefusal(null);
          }}
          options={KIND_ORDER.map((value) => ({ value, label: tr(CASH_MOVEMENT_LABELS[value]), testId: `movement-kind-${value}` }))}
        />
        <div onBlur={() => setTouched((seen) => ({ ...seen, amount: true }))}>
          <Field label={tr(common.amount)} error={amountError} required>
            <MoneyInput
              inputSize="touch"
              value={amount}
              onChange={(next) => {
                setAmount(next);
                setRefusal(null);
              }}
              name="movement-amount"
            />
          </Field>
        </div>
        <Field label={tr(rc.reason)} error={reasonError} required>
          <Input
            inputSize="lg"
            value={reason}
            maxLength={120}
            placeholder={tr(m.reasonPlaceholder)}
            onChange={(event) => {
              setReason(event.target.value);
              setRefusal(null);
            }}
            onBlur={() => setTouched((seen) => ({ ...seen, reason: true }))}
            name="movement-reason"
          />
        </Field>
        <div role="group" aria-label={tr(m.quickReasons)} className="flex flex-wrap gap-2">
          {QUICK_REASONS[kind].map((option) => {
            const text = tr(option);
            return (
              <Button key={option.en} size="lg" variant={reason === text ? 'outline' : 'secondary'} aria-pressed={reason === text} onClick={() => setReason(text)} className="px-3.5">
                {text}
              </Button>
            );
          })}
        </div>
        {otherRefusal ? <Alert tone="bad">{tr(errorMessage(otherRefusal))}</Alert> : null}
      </form>
    </Modal>
  );
}
