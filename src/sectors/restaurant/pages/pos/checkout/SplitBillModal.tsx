/**
 * Split bill: (a) by items — lines, or part of a line's quantity, move to new bills on the same table, each paid
 * on its own; (b) evenly — the bill is shared between the guests and each guest pays their share with any tender
 * on the same order. The even split ends in the same payment-complete view as the checkout.
 */
import { useState } from 'react';
import { CircleCheck, Split, UsersRound, Rows3 } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import { Alert, Button, ConfirmDialog, Modal, Money, SegmentedControl, useToast } from '@/core/ui';
import {
  currentShift,
  errorMessage,
  evenShares,
  findOrder,
  findTable,
  orderTotals,
  payOrder,
  RESTAURANT_ROLES,
  splitOrderByLines,
  useRestaurantQuery,
  type Order,
  type PayError,
  type SplitError,
} from '@/sectors/restaurant/data';
import { countLabel } from '../lib';
import { billUnits, checkSplit, shareTenders, sharesStale, splitGroups, splittableLines, type ShareTender, type SplitPlan } from './lib';
import { m } from './messages';
import { BILL_FORMS, GUEST_FORMS_GEN, NoShiftAlert, OrderHeading, PAID_TOAST_ID, ticketText } from './parts';
import { usePaymentDone } from './PaymentDone';
import { SplitByItems } from './SplitByItems';
import { EMPTY_SHARE_ENTRY, MAX_SPLIT_GUESTS, shareEntryTender, SplitEvenly, type ShareEntryState } from './SplitEvenly';
import type { CheckoutDialogProps } from './types';

type SplitMode = 'items' | 'evenly';

const emptyShares = (count: number): (ShareTender | null)[] => Array.from({ length: count }, () => null);

export function SplitBillModal({ orderId, open, onClose, onShowOrder }: CheckoutDialogProps) {
  const { tr, lang } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const mayPay = useHasRole(RESTAURANT_ROLES.payments);
  const live = useRestaurantQuery((data) => findOrder(data, orderId), [orderId]);
  const branchId = live?.branchId;
  const hasShift = useRestaurantQuery((data) => !!currentShift(data, branchId ?? data.activeBranchId), [branchId]);
  const tableLabel = useRestaurantQuery((data) => findTable(data, live?.tableId, branchId)?.label, [live?.tableId, branchId]);

  const [mode, setMode] = useState<SplitMode>('items');
  const [plan, setPlan] = useState<SplitPlan>([{}]);
  const [target, setTarget] = useState(0);
  const [guests, setGuests] = useState(() => Math.min(MAX_SPLIT_GUESTS, Math.max(2, live?.guests ?? 2)));
  const [collected, setCollected] = useState<(ShareTender | null)[]>(() => emptyShares(Math.min(MAX_SPLIT_GUESTS, Math.max(2, live?.guests ?? 2))));
  const [active, setActiveGuest] = useState<number | null>(null);
  const [entry, setEntry] = useState<ShareEntryState>(EMPTY_SHARE_ENTRY);
  // Each guest starts from an empty cash entry.
  const setActive = (index: number | null) => {
    setActiveGuest(index);
    setEntry(EMPTY_SHARE_ENTRY);
  };
  const [refusal, setRefusal] = useState<SplitError | PayError | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // The bill as it was when the split went through: the dialog keeps showing it while it closes.
  const [splitFrom, setSplitFrom] = useState<Order | null>(null);
  const [paidId, setPaidId] = useState<string | null>(null);

  const done = usePaymentDone(paidId, { onClose, onShowOrder });
  const anyCollected = collected.some(Boolean);
  const requestClose = () => {
    if (anyCollected && !paidId) setConfirmLeave(true);
    else onClose();
  };

  if (done) {
    return (
      <>
        <Modal open={open} onClose={onClose} title={done.title} size="xl" footer={done.footer}>
          {done.body}
        </Modal>
        {done.overlays}
      </>
    );
  }

  const order = splitFrom ?? live;
  if (!order || order.status !== 'open') {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={tr(m.splitTitle, { ticket: order ? ticketText(order) : '' })}
        size="md"
        footer={
          <Button size="touch" variant="primary" onClick={onClose}>
            {tr(common.close)}
          </Button>
        }
      >
        <Alert tone="warn">{tr(m.orderGone)}</Alert>
      </Modal>
    );
  }

  const lines = splittableLines(order);
  const total = orderTotals(order, vat).total;
  const shares = evenShares(total, guests);
  const stale = anyCollected && sharesStale(shares, collected);
  const tenders = shareTenders(collected);
  const newBills = plan.filter((bill) => billUnits(bill) > 0).length;
  const canSplit = checkSplit(lines, plan) === 'ok' && order.discount?.kind !== 'amount';
  const canComplete = mayPay && hasShift && !!tenders && !stale && total > 0;
  const activeShare = mode === 'evenly' && active !== null && mayPay ? shares[active] : undefined;
  /** The tender keyed for the active guest (`null` while it does not cover the share), `undefined` when no guest is being paid. */
  const activeTender = activeShare !== undefined ? shareEntryTender(entry, activeShare) : undefined;

  const changeGuests = (count: number) => {
    const next = Math.min(MAX_SPLIT_GUESTS, Math.max(2, count));
    setGuests(next);
    setCollected(emptyShares(next));
    setActive(null);
    setRefusal(null);
  };

  const collect = (index: number, tender: ShareTender | null) => {
    const next = collected.map((entry, at) => (at === index ? tender : entry));
    setCollected(next);
    setRefusal(null);
    if (tender) {
      // On to the next guest who has not paid.
      const following = next.findIndex((entry, at) => at > index && !entry);
      const first = next.findIndex((entry) => !entry);
      setActive(following !== -1 ? following : first !== -1 ? first : null);
    } else setActive(index);
  };

  const splitNow = () => {
    if (!canSplit) return;
    const groups = splitGroups(lines, plan);
    const result = splitOrderByLines(order.id, groups);
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    setSplitFrom(order);
    toast.success(tr(m.splitDone, { count: countLabel(groups.length + 1, BILL_FORMS, lang) }), { description: tr(m.splitDoneBody) });
    onClose();
  };

  const payShares = () => {
    if (!canComplete || !tenders) return;
    const result = payOrder(order.id, tenders);
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    toast.success(tr(m.paidToast), { id: PAID_TOAST_ID, description: tr(m.paidToastBody, { receipt: result.value.receiptNo ?? '' }) });
    setPaidId(result.value.id);
  };

  return (
    <>
      <Modal
        open={open}
        onClose={requestClose}
        title={tr(m.splitTitle, { ticket: ticketText(order) })}
        size="xl"
        className="sm:max-w-6xl"
        footer={
          <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 sm:flex sm:justify-end">
            <Button size="touch" onClick={requestClose} className="px-4" data-testid="split-cancel">
              {tr(common.cancel)}
            </Button>
            {mode === 'items' ? (
              <Button size="touch" variant="primary" icon={Split} disabled={!canSplit} onClick={splitNow} className="px-5" data-testid="split-confirm">
                {tr(m.splitInto, { count: countLabel(Math.max(1, newBills) + 1, BILL_FORMS, lang) })}
              </Button>
            ) : activeTender !== undefined && active !== null ? (
              <Button size="touch" variant="primary" icon={CircleCheck} disabled={!activeTender} onClick={() => activeTender && collect(active, activeTender)} className="px-5" data-testid="split-share-record">
                {tr(m.recordShare, { n: active + 1 })}
              </Button>
            ) : (
              <Button size="touch" variant="primary" icon={CircleCheck} disabled={!canComplete} onClick={payShares} className="px-5" data-testid="split-complete">
                <span className="flex items-baseline gap-2">
                  <span>{tr(m.completePayment)}</span>
                  <Money value={total} tone="none" className="font-semibold max-sm:hidden" />
                </span>
              </Button>
            )}
          </div>
        }
      >
        <div className="flex min-w-0 flex-col gap-4" data-testid="split">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <OrderHeading order={order} tableLabel={tableLabel} className="min-w-[14rem] flex-1" />
            <SegmentedControl
              size="touch"
              label={tr(m.splitHow)}
              value={mode}
              onChange={(next) => {
                setMode(next);
                setRefusal(null);
              }}
              options={[
                { value: 'items', label: tr(m.byItems), icon: Rows3, testId: 'split-mode-items', disabled: anyCollected },
                { value: 'evenly', label: tr(m.evenly), icon: UsersRound, testId: 'split-mode-evenly', disabled: total <= 0 },
              ]}
              className="w-full sm:w-auto"
            />
          </div>

          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}

          {mode === 'items' ? (
            <SplitByItems order={order} lines={lines} plan={plan} onPlan={setPlan} target={target} onTarget={setTarget} />
          ) : (
            <>
              {mayPay && !hasShift ? <NoShiftAlert /> : null}
              {total <= 0 ? <Alert tone="info">{tr(m.nothingToSplit)}</Alert> : null}
              <SplitEvenly
                total={total}
                guests={guests}
                onGuests={changeGuests}
                shares={shares}
                collected={collected}
                onCollect={collect}
                onReset={() => changeGuests(guests)}
                active={active}
                onActive={setActive}
                mayCollect={mayPay && hasShift && !stale}
                mayPay={mayPay}
                stale={stale}
                entry={entry}
                onEntry={setEntry}
              />
            </>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmLeave}
        tone="danger"
        title={tr(m.discardSharesTitle)}
        message={tr(m.discardSharesBody, { count: countLabel(collected.filter(Boolean).length, GUEST_FORMS_GEN, lang) })}
        confirmLabel={tr(m.discardShares)}
        cancelLabel={tr(m.keepCollecting)}
        onConfirm={() => {
          setConfirmLeave(false);
          setCollected(emptyShares(guests));
          onClose();
        }}
        onCancel={() => setConfirmLeave(false)}
      />
    </>
  );
}
