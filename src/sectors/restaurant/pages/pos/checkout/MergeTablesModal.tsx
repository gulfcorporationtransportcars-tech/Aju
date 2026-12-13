import { useI18n } from '@/core/i18n';
import { m } from '../messages';
import { ConnectingNotice } from './ConnectingNotice';
import type { CheckoutDialogProps } from './types';

/** Merge another table's order into this one, or move the order to a free table. Opened by the cart's Merge / move button (dine-in orders). */
export function MergeTablesModal({ orderId, open, onClose }: CheckoutDialogProps) {
  const { tr } = useI18n();
  return <ConnectingNotice title={tr(m.mergeTablesTitle)} orderId={orderId} open={open} onClose={onClose} />;
}
