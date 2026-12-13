import { useI18n } from '@/core/i18n';
import { m } from '../messages';
import { ConnectingNotice } from './ConnectingNotice';
import type { CheckoutDialogProps } from './types';

/** Split a bill by items or evenly. Opened by the cart's Split bill button. */
export function SplitBillModal({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr } = useI18n();
  return <ConnectingNotice title={tr(m.splitBillTitle)} orderId={orderId} open={open} onClose={onClose} />;
}
