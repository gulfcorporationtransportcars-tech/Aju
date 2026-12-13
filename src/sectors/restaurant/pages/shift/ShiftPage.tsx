/**
 * Shift & cash drawer control: open the drawer with its float, follow the running sales, record cash drops,
 * pay-outs and pay-ins (each with a printable 80mm slip), close with a blind count, and read or reprint the
 * Z-report of any closed shift. Managers see every shift; a cashier sees their own.
 *
 * Deep links: `?tab=history` opens the history, `?z=<shift number>` opens that shift's Z-report.
 */
import { useMemo, useState } from 'react';
import { History, Vault } from 'lucide-react';
import { useCurrentUser, useHasRole } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { PageHeader, Tabs } from '@/core/ui';
import {
  RESTAURANT_ROLES,
  closedShifts,
  currentShift,
  findBranch,
  openOrders,
  shiftRunningTotals,
  useRestaurant,
  type CashMovement,
  type CashMovementKind,
  type Shift,
} from '@/sectors/restaurant/data';
import { CashMovementModal } from './components/CashMovementModal';
import { CloseShiftModal } from './components/CloseShiftModal';
import { staffBi } from './components/common';
import { LiveShift } from './components/LiveShift';
import { OpenShiftPanel } from './components/OpenShiftPanel';
import { PrintHost, type PrintJob } from './components/PrintHost';
import { ShiftHistory } from './components/ShiftHistory';
import { ZReportModal } from './components/ZReportModal';
import { CashSlipDoc, slipTitle } from './docs';
import { m } from './messages';

type ShiftTab = 'current' | 'history';

export default function ShiftPage() {
  const { tr, L, lang } = useI18n();
  useDocumentTitle(tr(m.shiftTitle));
  const { path } = useWorkspace();
  const user = useCurrentUser();
  const isManager = useHasRole(RESTAURANT_ROLES.approve);
  const data = useRestaurant();
  const [params, patchQuery] = useQueryParams();

  const branch = useMemo(() => findBranch(data), [data]);
  const shift = useMemo(() => currentShift(data), [data]);
  const totals = useMemo(() => (shift ? shiftRunningTotals(data, shift.id) : null), [data, shift]);
  const openCount = useMemo(() => openOrders(data).length, [data]);
  // Managers see every closed shift of the branch; a cashier the ones they opened or closed.
  const history = useMemo(() => {
    const all = closedShifts(data);
    if (isManager || !user) return all;
    return all.filter((s) => s.cashierId === user.employeeId || s.closedBy === user.employeeId);
  }, [data, isManager, user]);

  const tab: ShiftTab = params.get('tab') === 'history' ? 'history' : 'current';
  const zNumber = params.get('z');
  const zShift = zNumber ? (history.find((s) => s.number === zNumber) ?? null) : null;

  const [movementKind, setMovementKind] = useState<CashMovementKind | null>(null);
  const [closing, setClosing] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);

  /** Set or (with `null`) remove parameters of the address, starting from the address bar itself. */
  const patchParams = (patch: Record<string, string | null>) =>
    patchQuery(Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? ''])));

  const showZReport = (target: Shift) => patchParams({ z: target.number });

  const printSlip = (of: Pick<Shift, 'number' | 'branchId'>, movement: CashMovement) => {
    const title = slipTitle(movement.kind);
    setPrintJob({
      title: `${lang === 'ar' ? title.ar : title.en} ${of.number}`,
      fileName: `${of.number}-${movement.kind}-${movement.id}`,
      doc: <CashSlipDoc shift={of} movement={movement} by={staffBi(movement.by)} branch={branch} />,
    });
  };

  return (
    <>
      <PageHeader
        title={tr(m.shiftTitle)}
        subtitle={tr(m.shiftSubtitle)}
        meta={branch ? <span>{tr(m.branchLine, { branch: L(branch), licence: branch.licenseNo })}</span> : undefined}
      />

      <Tabs<ShiftTab>
        label={tr(m.shiftViews)}
        size="touch"
        value={tab}
        onChange={(next) => patchParams({ tab: next === 'history' ? 'history' : null })}
        panelId="shift-panel"
        className="mb-4"
        tabs={[
          { id: 'current', label: tr(m.tabCurrent), icon: Vault, testId: 'shift-tab-current' },
          { id: 'history', label: tr(m.tabHistory), icon: History, badge: history.length > 0 ? history.length : undefined, testId: 'shift-tab-history' },
        ]}
      />

      <div id="shift-panel" role="tabpanel">
        {tab === 'history' ? (
          <ShiftHistory shifts={history} ownOnly={!isManager} canExport={isManager} onOpen={showZReport} />
        ) : shift && totals ? (
          <LiveShift
            shift={shift}
            totals={totals}
            openOrders={openCount}
            openOrdersPath={path('orders?status=open')}
            onMovement={setMovementKind}
            onPrintSlip={(movement) => printSlip(shift, movement)}
            onClose={() => setClosing(true)}
            blind={!isManager}
          />
        ) : (
          <OpenShiftPanel lastShift={history[0]} onViewZReport={showZReport} />
        )}
      </div>

      {shift ? (
        <>
          <CashMovementModal
            shift={shift}
            kind={movementKind}
            onClose={() => setMovementKind(null)}
            onRecorded={(updated, movement) => {
              setMovementKind(null);
              // The slip of a drop goes into the safe bag with the cash: offer it straight away.
              if (movement.kind === 'drop') printSlip(updated, movement);
            }}
          />
          <CloseShiftModal
            shift={shift}
            open={closing}
            openOrders={openCount}
            openOrdersPath={path('orders?status=open')}
            onClose={() => setClosing(false)}
            onClosed={(closed) => {
              setClosing(false);
              showZReport(closed);
            }}
          />
        </>
      ) : null}

      <ZReportModal shift={zShift} branch={branch} onClose={() => patchParams({ z: null })} onPrint={setPrintJob} />
      <PrintHost job={printJob} onClose={() => setPrintJob(null)} />
    </>
  );
}
