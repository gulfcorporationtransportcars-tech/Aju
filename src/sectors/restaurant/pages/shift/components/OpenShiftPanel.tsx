/** No shift is open: count the opening float (typed, a quick amount, or by denomination) and open the drawer. */
import { useState } from 'react';
import { FileText, LockOpen } from 'lucide-react';
import { useCurrentUser } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { Alert, Button, KeyValue, Money, Panel, useToast } from '@/core/ui';
import { errorMessage, openShift, rc, type OpenShiftError, type Shift } from '@/sectors/restaurant/data';
import { QUICK_FLOATS } from '../lib';
import { m } from '../messages';
import { CashEntry, cashEntryAmount, emptyCashEntry, type CashEntryValue } from './CashEntry';
import { VarianceBadge, staffName } from './common';

export interface OpenShiftPanelProps {
  /** The most recent closed shift, shown beside the form. */
  lastShift?: Shift;
  onViewZReport: (shift: Shift) => void;
}

export function OpenShiftPanel({ lastShift, onViewZReport }: OpenShiftPanelProps) {
  const { tr, L, lang, money, dateTime } = useI18n();
  const toast = useToast();
  const user = useCurrentUser();
  const [entry, setEntry] = useState<CashEntryValue>(() => emptyCashEntry('amount'));
  const [refusal, setRefusal] = useState<OpenShiftError | null>(null);
  const float = cashEntryAmount(entry);

  const open = () => {
    if (float === null) return;
    const result = openShift({ openingFloat: float });
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    setRefusal(null);
    toast.success(tr(m.shiftOpened, { number: result.value.number }));
  };

  const z = lastShift?.zReport;

  return (
    <div className="relative grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Panel title={tr(m.openShiftPanel)} subtitle={tr(m.noOpenShiftBody)}>
        <div className="flex flex-col gap-4">
          {refusal ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
          <CashEntry
            value={entry}
            onChange={(next) => {
              setEntry(next);
              setRefusal(null);
            }}
            label={tr(rc.openingFloat)}
            hint={tr(m.floatHint)}
            quick={QUICK_FLOATS}
            testId="open-float"
          />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="min-w-0 flex-1 basis-56 text-sm text-ink-2">{user ? tr(m.openShiftAs, { name: L(user) }) : null}</p>
            <Button size="touch" variant="primary" icon={LockOpen} disabled={float === null} onClick={open} data-testid="open-shift-submit">
              {float === null ? tr(rc.openShift) : tr(m.openShiftNow, { amount: money(float) })}
            </Button>
          </div>
        </div>
      </Panel>

      {lastShift && z ? (
        <Panel
          title={tr(m.lastShift)}
          subtitle={<span className="num">{lastShift.number}</span>}
          actions={
            <Button icon={FileText} onClick={() => onViewZReport(lastShift)}>
              {tr(m.viewZReport)}
            </Button>
          }
        >
          <KeyValue
            columns={1}
            dense
            items={[
              { label: tr(rc.cashier), value: staffName(z.cashierId, lang) },
              { label: tr(m.closedAt), value: <span className="tabular">{dateTime(z.closedAt)}</span> },
              { label: tr(m.receipts), value: <span className="num">{z.orders}</span> },
              { label: tr(rc.netSales), value: <Money value={z.netSales} tone="none" /> },
              { label: tr(rc.countedCash), value: <Money value={z.countedCash} tone="none" /> },
              { label: tr(rc.variance), value: <VarianceBadge variance={z.variance} /> },
            ]}
          />
        </Panel>
      ) : null}
    </div>
  );
}
