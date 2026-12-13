/**
 * The arithmetic of a payment certificate laid out line by line — from BOQ work done to the amount receivable —
 * exactly as the data layer computed it (`IpcComputation`). Nothing is recomputed here: every row prints a stored
 * figure, and the notes under the advance and retention rows explain why a deduction is what it is.
 */
import type { ReactNode } from 'react';
import { useI18n } from '@/core/i18n';
import { formatAmount } from '@/core/money';
import type { Baisa } from '@/core/types';
import { Badge, Money, cn } from '@/core/ui';
import { vocab, type IpcComputation, type Project } from '@/sectors/construction/data';
import { advanceOutstandingAfter, formatPct, ltr, retentionCapReached, retentionHeldAfter } from '../lib';
import { m } from '../messages';
import { SignedAmount } from './bits';

type RowKind = 'plain' | 'deduction' | 'subtotal' | 'total';

function Row({
  label,
  value,
  kind = 'plain',
  badge,
  children,
  testId,
}: {
  label: ReactNode;
  value: Baisa;
  kind?: RowKind;
  badge?: ReactNode;
  /** Notes and supporting figures printed under the row. */
  children?: ReactNode;
  testId?: string;
}) {
  const total = kind === 'total';
  const strong = kind === 'subtotal' || total;
  return (
    <div
      className={cn(
        'col-span-2 grid grid-cols-subgrid items-baseline gap-y-1.5 px-4',
        total ? 'border-t-2 border-line-strong bg-accent-soft py-3' : 'border-t border-line py-2 first:border-t-0',
        kind === 'subtotal' && 'bg-canvas',
      )}
    >
      <dt className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm', strong ? 'font-semibold text-ink' : 'text-ink-2')}>
        <span>{label}</span>
        {badge}
      </dt>
      <dd className={cn('ltr:text-end rtl:text-start', total ? 'text-lg' : 'text-sm', strong ? 'text-ink' : 'text-ink-2')} data-testid={testId}>
        {kind === 'deduction' ? (
          <SignedAmount value={-Math.abs(value)} />
        ) : total ? (
          <Money value={value} strong />
        ) : (
          <Money value={value} plain strong={strong} tone="none" />
        )}
      </dd>
      {children ? <div className="col-span-2 min-w-0">{children}</div> : null}
    </div>
  );
}

/** Supporting figures of a deduction: label over value, three (or two) across. */
function Facts({ items, note }: { items: readonly { label: string; value: Baisa }[]; note?: ReactNode }) {
  return (
    <div className="rounded-md bg-sunken px-3 py-2">
      {items.length > 0 ? (
        <dl className="grid grid-cols-3 gap-x-3 gap-y-2">
          {items.map((item) => (
            <div key={item.label} className="min-w-0">
              <dt className="text-xs text-ink-2">{item.label}</dt>
              <dd className="text-[13px] text-ink">
                <Money value={item.value} plain tone="none" />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {note ? <p className={cn('text-[13px] text-ink-2', items.length > 0 && 'mt-1.5')}>{note}</p> : null}
    </div>
  );
}

export interface ComputationProps {
  computation: IpcComputation;
  /** The contract terms (advance recovery %, retention %) named in the labels. */
  project: Pick<Project, 'advanceRecoveryPct' | 'retentionPct'>;
  /** Leave out the supporting figures under the advance and retention rows (previews in dialogs). */
  compact?: boolean;
  className?: string;
}

export function Computation({ computation: c, project, compact = false, className }: ComputationProps) {
  const { tr, money } = useI18n();

  const advanceNote =
    c.advanceReceived === 0
      ? tr(m.advNone)
      : c.advanceOutstandingBefore === 0
        ? tr(m.advFullyRecovered)
        : c.advanceRecovery > 0 && c.advanceRecovery === c.advanceOutstandingBefore
          ? tr(m.advLast)
          : undefined;
  const retentionNote = c.retentionCapped
    ? c.retention === 0
      ? tr(m.retCapFull)
      : tr(m.retCappedNote, { amount: money(c.retention) })
    : undefined;
  const capReached = retentionCapReached(c);

  return (
    <dl className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-4', className)} data-testid="ipc-computation">
      <Row label={tr(m.boqWorkDone)} value={c.boqWorkDone} />
      <Row label={tr(m.variationWorkDone)} value={c.variationWorkDone} />
      <Row label={tr(vocab.grossCumulative)} value={c.grossCumulative} kind="subtotal" testId="ipc-gross-cumulative" />
      <Row label={tr(vocab.previousCertified)} value={c.previousCertified} kind="deduction" />
      <Row label={tr(vocab.thisGross)} value={c.thisGross} kind="subtotal" testId="ipc-this-gross" />
      <Row label={tr(m.lessAdvance, { pct: formatPct(project.advanceRecoveryPct) })} value={c.advanceRecovery} kind="deduction" testId="ipc-advance-recovery">
        {compact ? null : (
          <Facts
            items={
              c.advanceReceived === 0
                ? []
                : [
                    { label: tr(m.advReceived), value: c.advanceReceived },
                    { label: tr(m.advRecoveredBefore), value: c.advanceRecoveredBefore },
                    { label: tr(m.advOutstandingAfter), value: advanceOutstandingAfter(c) },
                  ]
            }
            note={advanceNote}
          />
        )}
      </Row>
      <Row
        label={tr(m.lessRetention, { pct: formatPct(project.retentionPct) })}
        value={c.retention}
        kind="deduction"
        testId="ipc-retention"
        badge={
          c.retentionCapped ? (
            <Badge tone="warn" size="sm">
              {tr(m.retCapped)}
            </Badge>
          ) : capReached ? (
            <Badge tone="info" size="sm">
              {tr(m.capReached)}
            </Badge>
          ) : undefined
        }
      >
        {compact ? null : (
          <Facts
            items={[
              { label: tr(m.retHeldBefore), value: c.retentionHeldBefore },
              { label: tr(m.retHeldAfter), value: retentionHeldAfter(c) },
              ...(c.retentionCap !== undefined ? [{ label: tr(m.retCap), value: c.retentionCap }] : []),
            ]}
            note={retentionNote ?? (c.retentionCap === undefined ? tr(m.retentionNoCap) : undefined)}
          />
        )}
      </Row>
      <Row label={tr(vocab.netCertified)} value={c.netCertified} kind="subtotal" testId="ipc-net-certified" />
      {/* VAT is charged on the value of work this certificate covers (its gross), not on the net after deductions. */}
      <Row
        label={
          c.vatRatePct > 0
            ? tr(m.vatOn, { pct: formatPct(c.vatRatePct), base: ltr(formatAmount(Math.max(0, c.thisGross))) })
            : tr(m.vatDisabled)
        }
        value={c.vat}
        testId="ipc-vat"
      />
      <Row label={tr(vocab.totalReceivable)} value={c.totalReceivable} kind="total" testId="ipc-total-receivable" />
    </dl>
  );
}
