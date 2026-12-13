/** Body shared by the checkout dialogs until each one is connected: says so, and names the order it was opened for. */
import { PlugZap } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, KeyValue, Modal } from '@/core/ui';
import { findOrder, useRestaurantQuery } from '@/sectors/restaurant/data';
import { m } from '../messages';

export interface ConnectingNoticeProps {
  title: string;
  orderId: string;
  /** Line the dialog was opened for, when it works on one line. */
  lineId?: string;
  open: boolean;
  onClose: () => void;
}

export function ConnectingNotice({ title, orderId, lineId, open, onClose }: ConnectingNoticeProps) {
  const { tr, L } = useI18n();
  const order = useRestaurantQuery((data) => findOrder(data, orderId), [orderId]);
  const line = lineId ? order?.lines.find((l) => l.id === lineId) : undefined;
  const facts = [
    ...(order ? [{ label: tr(m.orderRef), value: <span className="num font-medium">{order.number}</span> }] : []),
    ...(line ? [{ label: tr(m.lineRef), value: <span className="font-medium">{`${line.qty} × ${L(line)}`}</span> }] : []),
  ];
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="md"
      footer={
        <Button size="touch" variant="primary" onClick={onClose}>
          {tr(common.close)}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Alert tone="info" icon={PlugZap} title={tr(m.beingConnected)} className="text-[15px]">
          {tr(m.beingConnectedBody)}
        </Alert>
        {facts.length > 0 ? <KeyValue columns={1} items={facts} /> : null}
      </div>
    </Modal>
  );
}
