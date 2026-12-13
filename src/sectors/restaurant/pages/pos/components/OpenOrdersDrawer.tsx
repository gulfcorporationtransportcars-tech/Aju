/** Every open order of the branch, whatever its type, with its age and total — tap one to bring it back to the cart. */
import { useMemo } from 'react';
import { ClipboardList } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useNow } from '@/core/lib/hooks';
import { Drawer, EmptyState } from '@/core/ui';
import { ORDER_MODE_LABELS, ORDER_MODES, type Order } from '@/sectors/restaurant/data';
import { m } from '../messages';
import { MODE_ICON, TOUCH_EMPTY } from './bits';
import { OrderCard } from './OrderCard';

export interface OpenOrdersDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Open orders of the branch, oldest first. */
  orders: readonly Order[];
  activeOrderId: string | null;
  tableLabelOf: (tableId: string | undefined) => string | undefined;
  onRecall: (orderId: string) => void;
}

export function OpenOrdersDrawer({ open, onClose, orders, activeOrderId, tableLabelOf, onRecall }: OpenOrdersDrawerProps) {
  const { tr } = useI18n();
  return (
    <Drawer open={open} onClose={onClose} title={tr(m.openOrders)} description={<span className="text-[15px]">{tr(m.openOrdersHint)}</span>} width="md">
      {open ? <OpenOrdersList orders={orders} activeOrderId={activeOrderId} tableLabelOf={tableLabelOf} onRecall={onRecall} /> : null}
    </Drawer>
  );
}

function OpenOrdersList({ orders, activeOrderId, tableLabelOf, onRecall }: Omit<OpenOrdersDrawerProps, 'open' | 'onClose'>) {
  const { tr } = useI18n();
  const now = useNow(1000);
  const groups = useMemo(
    () => ORDER_MODES.map((mode) => ({ mode, orders: orders.filter((order) => order.mode === mode) })).filter((group) => group.orders.length > 0),
    [orders],
  );
  if (orders.length === 0) return <EmptyState icon={ClipboardList} title={tr(m.noOpenOrders)} description={tr(m.noOpenOrdersHint)} className={TOUCH_EMPTY} />;
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => {
        const Icon = MODE_ICON[group.mode];
        return (
          <section key={group.mode} aria-label={tr(ORDER_MODE_LABELS[group.mode])}>
            <h3 className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-ink-2">
              <Icon className="size-[18px] shrink-0" aria-hidden="true" />
              <span>{tr(ORDER_MODE_LABELS[group.mode])}</span>
              <span className="num rounded-full bg-sunken px-2 py-0.5 text-ink-2">{group.orders.length}</span>
            </h3>
            <ul className="grid gap-2">
              {group.orders.map((order) => (
                <li key={order.id} className="min-w-0">
                  <OrderCard order={order} tableLabel={tableLabelOf(order.tableId)} now={now} active={order.id === activeOrderId} onSelect={() => onRecall(order.id)} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
