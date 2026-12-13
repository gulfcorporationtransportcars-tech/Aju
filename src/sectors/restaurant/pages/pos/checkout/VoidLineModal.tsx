import { useI18n } from '@/core/i18n';
import { m } from '../messages';
import { ConnectingNotice } from './ConnectingNotice';
import type { VoidLineDialogProps } from './types';

/** Void a line that was already sent to the kitchen (reason + manager approval). Opened by the Void button of a sent line. */
export function VoidLineModal({ orderId, lineId, open, onClose }: VoidLineDialogProps) {
  const { tr } = useI18n();
  return <ConnectingNotice title={tr(m.voidLineTitle)} orderId={orderId} lineId={lineId} open={open} onClose={onClose} />;
}
