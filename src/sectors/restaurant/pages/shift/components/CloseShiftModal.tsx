/**
 * Close a shift with a blind count. The cashier counts the drawer and keys the cash without ever seeing what it
 * should hold; the expected cash, the variance and the Z-report exist only once `closeShift` has accepted the
 * count. Orders still open block the close unless a manager forces it (signed in, or by PIN).
 */
import { useEffect, useState } from 'react';
import { EyeOff, Lock } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, Checkbox, ConfirmDialog, Field, LinkButton, Modal, Textarea, useToast } from '@/core/ui';
import { RESTAURANT_ROLES, closeShift, errorMessage, rc, type CloseShiftError, type Shift } from '@/sectors/restaurant/data';
import { m } from '../messages';
import { CashEntry, cashEntryAmount, emptyCashEntry, type CashEntryValue } from './CashEntry';
import { ApprovalPin } from './common';

export interface CloseShiftModalProps {
  shift: Shift;
  open: boolean;
  /** Orders still open in the branch right now. */
  openOrders: number;
  /** Where the open orders are listed. */
  openOrdersPath: string;
  onClose: () => void;
  /** The shift was closed: its Z-report now exists. */
  onClosed: (shift: Shift) => void;
}

type Stage = 'count' | 'confirm' | 'approval';

export function CloseShiftModal({ shift, open, openOrders, openOrdersPath, onClose, onClosed }: CloseShiftModalProps) {
  const { tr, money } = useI18n();
  const toast = useToast();
  const isManager = useHasRole(RESTAURANT_ROLES.approve);
  const [entry, setEntry] = useState<CashEntryValue>(() => emptyCashEntry('count'));
  const [note, setNote] = useState('');
  const [force, setForce] = useState(false);
  const [stage, setStage] = useState<Stage>('count');
  const [refusal, setRefusal] = useState<CloseShiftError | null>(null);

  useEffect(() => {
    if (!open) return;
    setEntry(emptyCashEntry('count'));
    setNote('');
    setForce(false);
    setStage('count');
    setRefusal(null);
  }, [open]);

  const counted = cashEntryAmount(entry);
  const blocked = openOrders > 0 && !force;
  const canSubmit = counted !== null && !blocked;

  /** Run the close. Returns the refusal, or `null` when the shift is closed. */
  const run = (managerPin?: string): CloseShiftError | null => {
    if (counted === null) return 'invalid_amount';
    const result = closeShift(shift.id, { countedCash: counted, force: force && openOrders > 0, managerPin, note });
    if (!result.ok) {
      // A PIN refusal is answered on the pad; anything else sends the cashier back to the count with the reason.
      if (result.error !== 'invalid_pin' && result.error !== 'pin_locked') {
        setRefusal(result.error);
        setStage('count');
      }
      return result.error;
    }
    toast.success(tr(m.shiftClosed, { number: shift.number }));
    onClosed(result.value);
    return null;
  };

  const submit = () => {
    if (!canSubmit) return;
    setRefusal(null);
    setStage(openOrders > 0 && !isManager ? 'approval' : 'confirm');
  };

  const openOrdersText = openOrders === 1 ? tr(m.openOrdersBlockOne) : tr(m.openOrdersBlock, { n: openOrders });

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="xl"
        dismissible={false}
        title={stage === 'approval' ? tr(m.forceApprovalTitle) : tr(m.closeShiftTitle, { number: shift.number })}
        footer={
          stage === 'approval' ? (
            <Button size="lg" onClick={() => setStage('count')}>
              {tr(m.backToCount)}
            </Button>
          ) : (
            <>
              <Button size="lg" onClick={onClose}>
                {tr(common.cancel)}
              </Button>
              <Button size="lg" variant="primary" icon={Lock} disabled={!canSubmit} onClick={submit} data-testid="close-submit">
                {tr(m.submitCount)}
              </Button>
            </>
          )
        }
      >
        {stage === 'approval' ? (
          <div className="mx-auto flex max-w-sm flex-col gap-4">
            <Alert tone="warn">{tr(m.forceApprovalBody, { amount: money(counted ?? 0), n: openOrders })}</Alert>
            <p className="text-sm text-ink-2">{tr(m.askManagerPin)}</p>
            <ApprovalPin onSubmit={run} />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Alert tone="info" icon={EyeOff} title={tr(m.blindNotice)}>
              {tr(m.closeShiftBody)}
            </Alert>
            {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
            {openOrders > 0 ? (
              <Alert
                tone="warn"
                title={openOrdersText}
                action={
                  <LinkButton to={openOrdersPath} size="lg">
                    {tr(m.seeOpenOrders)}
                  </LinkButton>
                }
              >
                <div className="flex flex-col gap-2 pt-1">
                  <Checkbox checked={force} onChange={setForce} label={tr(m.forceClose)} />
                  {force && !isManager ? <p>{tr(m.forceNeedsManager)}</p> : null}
                </div>
              </Alert>
            ) : null}
            <CashEntry value={entry} onChange={setEntry} label={tr(rc.countedCash)} hint={tr(m.countedCashHint)} testId="close-count" />
            <Field label={tr(m.closeNote)}>
              <Textarea rows={2} value={note} maxLength={240} placeholder={tr(m.closeNotePlaceholder)} onChange={(event) => setNote(event.target.value)} name="close-note" />
            </Field>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={open && stage === 'confirm'}
        title={tr(m.confirmCloseTitle)}
        message={tr(m.confirmCloseBody, { amount: money(counted ?? 0) })}
        confirmLabel={tr(m.closeShiftConfirm)}
        cancelLabel={tr(m.backToCount)}
        onConfirm={() => run()}
        onCancel={() => setStage('count')}
      />
    </>
  );
}
