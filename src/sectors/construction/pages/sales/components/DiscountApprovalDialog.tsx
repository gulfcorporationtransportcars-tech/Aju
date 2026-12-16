/**
 * Shown when a sales document gives more than a sales officer may (`discountCheck`): a discount beyond
 * `DISCOUNT_APPROVAL_PCT` on the list price, a price below the cost of the goods, or a free sale. The manager
 * types their PIN on the pad and the action is retried with it; the approval is stored on the document and in
 * the audit trail. A signed-in manager never sees this dialog — they are the approver.
 */
import { useEffect, useState } from 'react';
import { approvalPinLockSecondsRemaining, checkManagerPin } from '@/core/auth';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, KeyValue, Modal, PinPad } from '@/core/ui';
import { DISCOUNT_APPROVAL_PCT, errorMessage, type CreditApproval, type DiscountCheck } from '@/sectors/construction/data';
import { m } from '../messages';

export interface DiscountApprovalDialogProps {
  open: boolean;
  onClose: () => void;
  /** The discount rule on the document as it stands (`previewSale(...).discount`). */
  check: DiscountCheck;
  /**
   * Retry the refused action with the manager's PIN. Returns the store's error code, or `null` when the
   * document went through (the caller then closes the dialog and moves on).
   */
  onApprove: (approval: CreditApproval) => string | null;
}

export function DiscountApprovalDialog({ open, onClose, check, onApprove }: DiscountApprovalDialogProps) {
  const { tr, pct } = useI18n();
  const [busy, setBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setPinError(null);
  }, [open]);

  const approveWithPin = (pin: string) => {
    setBusy(true);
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
      if (code === 'discount_approval_required') {
        const seconds = approvalPinLockSecondsRemaining('construction');
        setPinError(seconds > 0 ? tr(m.pinLocked, { seconds }) : tr(m.pinRejected));
        return;
      }
      setPinError(tr(errorMessage(code)));
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(m.discountApprovalTitle)}
      description={tr(m.discountApprovalBody, { pct: ltr(pct(DISCOUNT_APPROVAL_PCT, 0)) })}
      size="sm"
      dismissible={!busy}
      footer={
        <Button onClick={onClose} disabled={busy}>
          {tr(common.cancel)}
        </Button>
      }
    >
      <div className="flex flex-col gap-4" data-testid="discount-approval">
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(m.deepestDiscount), value: <span className="num font-semibold">{pct(check.maxDiscountPct, check.maxDiscountPct % 1 ? 2 : 0)}</span> },
            { label: tr(m.allowedDiscount), value: <span className="num">{pct(DISCOUNT_APPROVAL_PCT, 0)}</span> },
          ]}
        />
        {check.zeroTotal ? <Alert tone="bad">{tr(m.zeroTotalNote)}</Alert> : check.belowCost ? <Alert tone="warn">{tr(m.belowCostNote)}</Alert> : null}
        <PinPad label={tr(m.managerPin)} onComplete={approveWithPin} error={pinError} busy={busy} />
      </div>
    </Modal>
  );
}
