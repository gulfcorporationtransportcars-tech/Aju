/** Guests prompt shown when a free table is tapped: pick the party size, then the order opens. */
import { useId, useState } from 'react';
import { UsersRound } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, cn, Field, Modal, QtyStepper } from '@/core/ui';
import type { DiningTable } from '@/sectors/restaurant/data';
import { countLabel, SEAT_FORMS } from '../lib';
import { m } from '../messages';
import { TOUCH_ALERT, TOUCH_FORM } from './bits';

/** Largest party the data layer seats at one table. */
const MAX_GUESTS = 60;
const QUICK_SIZES = [1, 2, 3, 4, 5, 6, 7, 8];

export interface GuestsModalProps {
  /** The free table that was tapped; `null` keeps the dialog closed. */
  table: DiningTable | null;
  open: boolean;
  onClose: () => void;
  onConfirm: (table: DiningTable, guests: number) => void;
}

export function GuestsModal({ table, open, onClose, onConfirm }: GuestsModalProps) {
  if (!table) return null;
  // Keyed by table so each prompt starts from that table's usual party size.
  return <GuestsForm key={table.id} table={table} open={open} onClose={onClose} onConfirm={onConfirm} />;
}

function GuestsForm({ table, open, onClose, onConfirm }: GuestsModalProps & { table: DiningTable }) {
  const { tr, lang } = useI18n();
  const formId = useId();
  const [guests, setGuests] = useState(() => Math.min(2, Math.max(1, table.seats)));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={tr(m.seatGuests, { label: table.label })}
      description={<span className="text-[15px]">{tr(m.tableSeats, { seats: countLabel(table.seats, SEAT_FORMS, lang) })}</span>}
      footer={
        <div className="grid w-full grid-cols-2 gap-2">
          <Button size="touch" onClick={onClose} className="px-3">
            {tr(common.cancel)}
          </Button>
          <Button size="touch" variant="primary" type="submit" form={formId} icon={UsersRound} className="px-3" data-autofocus="" data-testid="pos-guests-start">
            {tr(m.startOrder)}
          </Button>
        </div>
      }
    >
      <form
        id={formId}
        className={cn('flex flex-col gap-4', TOUCH_FORM)}
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm(table, guests);
        }}
      >
        <Field label={tr(m.howManyGuests)}>
          <QtyStepper size="touch" label={tr(m.howManyGuests)} value={guests} onChange={setGuests} min={1} max={MAX_GUESTS} />
        </Field>
        <div role="group" aria-label={tr(m.howManyGuests)} className="grid grid-cols-4 gap-2">
          {QUICK_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={guests === size}
              onClick={() => setGuests(size)}
              data-testid={`pos-guests-${size}`}
              className={cn(
                'num h-14 rounded-xl border-2 text-lg font-semibold transition-colors',
                guests === size ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink hover:border-line-strong active:bg-sunken',
              )}
            >
              {size}
            </button>
          ))}
        </div>
        {guests > table.seats ? <Alert tone="warn" className={TOUCH_ALERT}>{tr(m.overCapacity)}</Alert> : null}
      </form>
    </Modal>
  );
}
