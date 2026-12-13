import { useI18n } from '@/core/i18n';
import { m } from '../messages';
import { ConnectingNotice } from './ConnectingNotice';
import type { CheckoutDialogProps } from './types';

/** Cancel an order that has fired lines (reason + manager approval). Opened by the cart's Cancel order button when `orderNeedsVoidApproval(order)` is true. */
export function VoidOrderModal({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr } = useI18n();
  return <ConnectingNotice title={tr(m.voidOrderTitle)} orderId={orderId} open={open} onClose={onClose} />;
}
