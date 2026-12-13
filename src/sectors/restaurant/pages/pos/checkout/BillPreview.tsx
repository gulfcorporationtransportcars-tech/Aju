import { useI18n } from '@/core/i18n';
import { m } from '../messages';
import { ConnectingNotice } from './ConnectingNotice';
import type { CheckoutDialogProps } from './types';

/** Pro-forma bill on 80mm paper. Opened by the cart's Print bill button. */
export function BillPreview({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr } = useI18n();
  return <ConnectingNotice title={tr(m.billPreviewTitle)} orderId={orderId} open={open} onClose={onClose} />;
}
