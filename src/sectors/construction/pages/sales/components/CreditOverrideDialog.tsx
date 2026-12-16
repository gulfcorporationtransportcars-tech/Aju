/**
 * Shown when the store refuses an order with `credit_limit_exceeded`: the customer's limit, what is used,
 * what is available and what this order adds. A manager approves it on the spot; a sales officer is told to
 * ask the manager, who can type their PIN on the pad.
 */
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { approvalPinLockSecondsRemaining, checkManagerPin, useHasRole } from '@/core/auth';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, KeyValue, Modal, Money, PinPad, ProgressBar } from '@/core/ui';
import { CAN, errorMessage, vocab, type CreditApproval, type CreditStatus, type Customer } from '@/sectors/construction/data';
import { creditTone } from '../lib';
import { m } from '../messages';

export interface CreditOverrideDialogProps {
  open: boolean;
  onClose: () => void;
  customer: Customer;
  /** Credit position including the order that was refused (`customerCreditStatus(data, id, orderTotal)`). */
  credit: CreditStatus;
  /**
   * Retry the refused action with an approval. Returns the store's error code, or `null` when the order
   * went through (the caller then closes the dialog and moves on).
   */
  onApprove: (approval: CreditApproval) => string | null;
}

export function CreditOverrideDialog({ open, onClose, customer, credit, onApprove }: CreditOverrideDialogProps) {
  const { tr, L, pct } = useI18n();
  const isManager = useHasRole(CAN.manageSales);
  const [busy, setBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setPinError(null);
    setError(null);
  }, [open]);

  const approveAsManager = () => {
    const code = onApprove({ managerOverride: true });
    setError(code ? tr(errorMessage(code)) : null);
  };

  const approveWithPin = (pin: string) => {
    setBusy(true);
    setError(null);
    // On the device the check is instant (one frame lets the pad show that the PIN is being checked); on the office
    // server the server checks the PIN first, and the action then finds the approval.
    void checkManagerPin('construction', pin).then((check) => {
      if (check === 'network') {
        setBusy(false);
        setPinError(tr(common.serverNoAnswer));
        return;
      }
      const code = onApprove({ managerPin: pin });
      setBusy(false);
      if (code === null) {
        setPinError(null);
        return;
      }
      if (code === 'credit_limit_exceeded') {
        const seconds = approvalPinLockSecondsRemaining('construction');
        setPinError(seconds > 0 ? tr(m.pinLocked, { seconds }) : tr(m.pinRejected));
        return;
      }
      setPinError(tr(errorMessage(code)));
    });
  };

  const usagePct = credit.limit > 0 ? (credit.wouldBe * 100) / credit.limit : 100;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(m.creditExceededTitle)}
      description={tr(m.creditExceededBody, { customer: L(customer) })}
      size="md"
      dismissible={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {tr(common.cancel)}
          </Button>
          {isManager ? (
            <Button variant="primary" icon={ShieldCheck} onClick={approveAsManager} data-testid="approve-over-limit">
              {tr(m.approveOverLimit)}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ProgressBar value={usagePct} tone={creditTone(usagePct)} label={tr(m.creditUsage, { pct: ltr(pct(usagePct, 0)) })} />
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(vocab.creditLimit), value: <Money value={credit.limit} /> },
            { label: tr(m.receivablesNow), value: <Money value={credit.receivables} /> },
            { label: tr(m.openOrdersNow), value: <Money value={credit.openOrders} /> },
            { label: tr(vocab.creditUsed), value: <Money value={credit.used} strong /> },
            { label: tr(vocab.creditAvailable), value: <Money value={credit.available} strong /> },
            { label: tr(m.thisOrderAdds), value: <Money value={credit.orderTotal} strong /> },
            { label: tr(m.overLimitBy), value: <Money value={credit.exceededBy} strong className="text-bad" /> },
          ]}
        />
        {error ? <Alert tone="bad">{error}</Alert> : null}
        {isManager ? (
          <Alert tone="info">{tr(m.managerApprovalNote)}</Alert>
        ) : (
          <>
            <Alert tone="warn">{tr(m.askManager)}</Alert>
            <PinPad label={tr(m.managerPin)} onComplete={approveWithPin} error={pinError} busy={busy} />
          </>
        )}
      </div>
    </Modal>
  );
}
