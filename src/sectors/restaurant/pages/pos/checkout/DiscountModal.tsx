import { useI18n } from '@/core/i18n';
import { m } from '../messages';
import { ConnectingNotice } from './ConnectingNotice';
import type { CheckoutDialogProps } from './types';

/** Bill discount with manager approval. Opened by the cart's Discount button. */
export function DiscountModal({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr } = useI18n();
  return <ConnectingNotice title={tr(m.discountTitle)} orderId={orderId} open={open} onClose={onClose} />;
}
