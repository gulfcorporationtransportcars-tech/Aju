/**
 * The Z-report of a closed shift on screen: the variance (over / short / balanced, as icon + label + colour),
 * then sales, tenders, order types, voids and refunds, the drawer reconciliation and the cash movements —
 * and the button that prints it on 80mm paper. Only ever rendered for a closed shift.
 */
import { useRef } from 'react';
import { Printer } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, Button, cn, KeyValue, Modal, Money, TONE_SOFT, TONE_TEXT } from '@/core/ui';
import { CASH_MOVEMENT_LABELS, rc, type BranchConfig, type Shift, type ZReport } from '@/sectors/restaurant/data';
import { ZReportDoc } from '../docs';
import { minutesBetween, movementSigned, varianceState, zReportSections, type ReportLine } from '../lib';
import { m } from '../messages';
import { SectionTitle, VARIANCE_LOOK, VarianceBadge, staffBi, staffName } from './common';
import type { PrintJob } from './PrintHost';

export interface ZReportModalProps {
  /** A closed shift (with its Z-report), or `null` when nothing is shown. */
  shift: Shift | null;
  branch?: BranchConfig;
  onClose: () => void;
  onPrint: (job: PrintJob) => void;
}

export function ZReportModal({ shift: current, branch, onClose, onPrint }: ZReportModalProps) {
  const { tr } = useI18n();
  // The report stays on screen while the dialog fades out.
  const last = useRef(current);
  if (current) last.current = current;
  const shift = current ?? last.current;
  const z = shift?.status === 'closed' ? shift.zReport : undefined;
  return (
    <Modal
      open={!!current && !!z}
      onClose={onClose}
      size="xl"
      title={tr(m.zReportTitle, { number: shift?.number ?? '' })}
      footer={
        // The print button sits at the start, clear of the "shift closed" toast that appears over the other corner.
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button
            size="lg"
            variant="primary"
            icon={Printer}
            data-testid="z-print"
            onClick={() => {
              if (!shift || !z) return;
              onPrint({
                title: tr(m.zReportTitle, { number: shift.number }),
                fileName: `Z-${shift.number}`,
                doc: <ZReportDoc z={z} movements={shift.movements} note={shift.note} cashier={staffBi(z.cashierId)} closedBy={staffBi(z.closedBy)} branch={branch} />,
              });
            }}
          >
            {tr(m.printZReport)}
          </Button>
          <Button size="lg" onClick={onClose} data-testid="z-close">
            {tr(common.close)}
          </Button>
        </div>
      }
    >
      {shift && z ? <ZReportBody shift={shift} z={z} /> : null}
    </Modal>
  );
}

function ZReportBody({ shift, z }: { shift: Shift; z: ZReport }) {
  const { tr, lang, money, dateTime, duration, time } = useI18n();
  const state = varianceState(z.variance);
  const look = VARIANCE_LOOK[state];
  const Icon = look.icon;
  const sections = zReportSections(z);

  const lineLabel = (line: ReportLine) => (
    <>
      {tr(line.label)}
      {line.count !== undefined ? (
        <>
          {' '}
          <span className="num text-ink-3">{`(${line.count})`}</span>
        </>
      ) : null}
    </>
  );
  const lineValue = (line: ReportLine) => {
    if (line.kind === 'count') return <span className="num font-medium">{line.value}</span>;
    if (line.label === rc.variance) return <VarianceBadge variance={line.value} />;
    return <Money value={line.value} tone="none" strong={line.emphasis} />;
  };

  return (
    <div className="flex flex-col gap-5" data-testid="z-report">
      <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg px-4 py-3.5', TONE_SOFT[look.tone])} data-testid="z-variance" data-state={state}>
        <Icon className="size-8 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-lg font-semibold">
            {state === 'balanced' ? tr(m.balanced) : tr(state === 'over' ? m.overBy : m.shortBy, { amount: money(Math.abs(z.variance)) })}
          </p>
          <p className={cn('text-sm', TONE_TEXT[look.tone])}>{tr(look.body)}</p>
        </div>
        <p className="text-sm font-medium text-ink">{tr(m.expectedVsCounted, { expected: money(z.expectedCash), counted: money(z.countedCash) })}</p>
      </div>

      <KeyValue
        columns={3}
        dense
        items={[
          { label: tr(m.shiftNo), value: <span className="num">{z.shiftNumber}</span> },
          { label: tr(rc.cashier), value: staffName(z.cashierId, lang) },
          { label: tr(m.closedBy), value: staffName(z.closedBy, lang) },
          { label: tr(m.openedAt), value: <span className="tabular">{dateTime(z.openedAt)}</span> },
          { label: tr(m.closedAt), value: <span className="tabular">{dateTime(z.closedAt)}</span> },
          { label: tr(m.duration), value: duration(minutesBetween(z.openedAt, z.closedAt)) },
        ]}
      />

      {z.openOrdersAtClose > 0 ? (
        <Alert tone="warn" title={z.forceApprovedBy ? tr(m.forceApprovedBy, { name: staffName(z.forceApprovedBy, lang) }) : undefined}>
          {tr(m.openOrdersAtClose, { n: z.openOrdersAtClose })}
        </Alert>
      ) : null}
      {shift.note ? (
        <Alert tone="neutral" title={tr(m.noteLabel)}>
          <span dir="auto">{shift.note}</span>
        </Alert>
      ) : null}

      <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
        {sections.map((section) => (
          <section key={section.id} className={cn('min-w-0', section.id === 'drawer' && 'md:row-span-2')} data-testid={`z-section-${section.id}`}>
            <SectionTitle className="mb-1">{tr(section.heading)}</SectionTitle>
            <KeyValue columns={1} dense items={section.lines.map((line) => ({ label: lineLabel(line), value: lineValue(line) }))} />
          </section>
        ))}
        {shift.movements.length > 0 ? (
          <section className="min-w-0">
            <SectionTitle className="mb-1">{tr(m.zMovements)}</SectionTitle>
            <KeyValue
              columns={1}
              dense
              items={shift.movements.map((movement) => ({
                label: (
                  <>
                    <span className="num">{time(movement.at)}</span> {tr(CASH_MOVEMENT_LABELS[movement.kind])}
                    <span className="block text-ink-3" dir="auto">
                      {movement.reason}
                    </span>
                  </>
                ),
                value: <Money value={movementSigned(movement)} tone="none" />,
              }))}
            />
          </section>
        ) : null}
      </div>
    </div>
  );
}
