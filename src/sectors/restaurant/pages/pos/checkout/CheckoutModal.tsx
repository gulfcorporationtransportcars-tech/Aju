import { useI18n } from '@/core/i18n';
import { m } from '../messages';
import { ConnectingNotice } from './ConnectingNotice';
import type { CheckoutDialogProps } from './types';

/** Pay: tenders, change, receipt. Opened by the cart's Pay button. */
export function CheckoutModal({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr } = useI18n();
  return <ConnectingNotice title={tr(m.checkoutTitle)} orderId={orderId} open={open} onClose={onClose} />;
}
