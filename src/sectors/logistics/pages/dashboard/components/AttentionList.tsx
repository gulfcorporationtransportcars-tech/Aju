/**
 * Attention list: booked trips waiting for dispatch (and what holds each one
 * back), vehicles due for service by odometer, fuel-efficiency alerts and —
 * for the finance roles — the overdue part of the receivables.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, Clock, Fuel, Send, TriangleAlert, Wallet, Wrench, type LucideIcon } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, cn, Money, Panel } from '@/core/ui';
import { dispatchIssueMessage, SERVICE_TONE, serviceState, terms } from '@/sectors/logistics/data';
import { useDayTime, type DashboardPermissions } from '../hooks';
import type { Attention } from '../lib';
import { m } from '../messages';
import { Plate, RouteLabel } from './bits';

const ROW_LINK =
  'rounded-sm font-medium text-accent-ink outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent';
const TEXT_LINK = 'rounded-sm font-medium text-accent-ink underline-offset-2 hover:underline';
/** How many items a group lists before it points to the full screen. */
const LIMIT = 4;

interface GroupProps {
  icon: LucideIcon;
  title: string;
  count?: number;
  /** Shown instead of the list when the group is empty. */
  empty: string;
  /** Link to the screen that lists everything, shown when the group is longer than `LIMIT`. */
  more?: { to: string; label: string };
  testId: string;
  children?: ReactNode;
}

function Group({ icon: Icon, title, count, empty, more, testId, children }: GroupProps) {
  const isEmpty = count === 0;
  return (
    <section aria-label={title} data-testid={testId} className="flex min-w-0 flex-col bg-surface @xl:last:odd:col-span-2">
      <h3 className="flex items-center gap-2 px-4 pt-3 pb-1.5 text-[13px] font-semibold text-ink">
        <Icon className="size-4 shrink-0 text-ink-2" aria-hidden="true" />
        <span className="min-w-0 flex-1">{title}</span>
        {count !== undefined ? (
          <span className={cn('num rounded-md px-1.5 text-xs font-medium', isEmpty ? 'bg-sunken text-ink-2' : 'bg-warn-soft text-warn')}>{count}</span>
        ) : null}
      </h3>
      {isEmpty ? (
        <p className="flex items-start gap-1.5 px-4 pb-3 text-[13px] text-ink-2">
          <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden="true" />
          {empty}
        </p>
      ) : (
        children
      )}
      {more ? (
        <p className="px-4 pb-3 text-[13px]">
          <Link to={more.to} className={TEXT_LINK}>
            {more.label}
          </Link>
        </p>
      ) : null}
    </section>
  );
}

export interface AttentionListProps {
  attention: Attention;
  permissions: DashboardPermissions;
  className?: string;
}

export function AttentionList({ attention, permissions, className }: AttentionListProps) {
  const { tr, L, num, pct } = useI18n();
  const { path } = useWorkspace();
  const dayTime = useDayTime();
  const { canSeeFinance, canSeeCosts } = permissions;
  const { awaiting, service, fuel, receivables } = attention;

  return (
    <Panel title={tr(m.attentionTitle)} subtitle={tr(m.attentionSubtitle)} padding="none" className={cn('@container', className)}>
      <div className="grid grid-cols-1 gap-px bg-line @xl:grid-cols-2">
        <Group
          icon={Send}
          title={tr(m.attnAwaiting)}
          count={awaiting.length}
          empty={tr(m.attnAwaitingNone)}
          more={awaiting.length > LIMIT ? { to: path('trips?status=booked'), label: tr(m.attnViewAll, { n: awaiting.length }) } : undefined}
          testId="attention-awaiting"
        >
          <ul className="pb-1.5">
            {awaiting.slice(0, LIMIT).map((item) => (
              <li key={item.trip.id} className="relative px-4 py-1.5 transition-colors hover:bg-raised has-[:focus-visible]:bg-raised">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm">
                  <Link to={path(`trips/${item.trip.id}`)} className={cn(ROW_LINK, 'num')}>
                    {item.trip.waybillNo}
                  </Link>
                  <span className="text-[13px] text-ink-2">{tr(m.attnPickup, { time: dayTime(item.trip.pickupAt) })}</span>
                </div>
                <RouteLabel originId={item.trip.originId} destinationId={item.trip.destinationId} wrap className="text-[13px] text-ink" />
                <div className="mt-1 flex flex-col items-start gap-1">
                  {item.delayed ? (
                    <Badge tone="bad" icon={Clock} size="sm">
                      {tr(terms.delayed)}
                    </Badge>
                  ) : null}
                  {item.ready ? (
                    <Badge tone="good" size="sm">
                      {tr(m.attnReady)}
                    </Badge>
                  ) : item.issue ? (
                    <>
                      {item.needsApproval ? (
                        <Badge tone="warn" size="sm">
                          {tr(m.attnNeedsApproval)}
                        </Badge>
                      ) : null}
                      <p className={cn('flex items-start gap-1.5 text-[13px]', item.needsApproval ? 'text-warn' : 'text-bad')}>
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>{tr(dispatchIssueMessage(item.issue))}</span>
                      </p>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Group>

        <Group
          icon={Wrench}
          title={tr(m.attnService)}
          count={service.length}
          empty={tr(m.attnServiceNone)}
          more={service.length > LIMIT ? { to: path(canSeeCosts ? 'workshop' : 'fleet'), label: tr(m.attnViewAll, { n: service.length }) } : undefined}
          testId="attention-service"
        >
          <ul className="pb-1.5">
            {service.slice(0, LIMIT).map(({ vehicle, due }) => (
              <li key={vehicle.id} className="relative px-4 py-1.5 transition-colors hover:bg-raised has-[:focus-visible]:bg-raised">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm">
                  <Link to={path(`fleet/${vehicle.id}`)} className={ROW_LINK}>
                    <Plate vehicle={vehicle} /> <span className="num font-normal text-ink-2">{vehicle.code}</span>
                  </Link>
                  <Badge tone={SERVICE_TONE[due.status]} size="sm">
                    {tr(serviceState[due.status])}
                  </Badge>
                </div>
                <p className="text-[13px] text-ink-2">
                  {due.kmRemaining < 0 ? tr(m.attnOverdueBy, { km: num(Math.abs(due.kmRemaining)) }) : tr(m.attnDueIn, { km: num(due.kmRemaining) })}
                </p>
              </li>
            ))}
          </ul>
        </Group>

        <Group
          icon={Fuel}
          title={tr(m.attnFuel)}
          count={fuel.length}
          empty={tr(m.attnFuelNone)}
          more={fuel.length > LIMIT && canSeeCosts ? { to: path('fuel'), label: tr(m.attnViewAll, { n: fuel.length }) } : undefined}
          testId="attention-fuel"
        >
          <ul className="pb-1.5">
            {fuel.slice(0, LIMIT).map(({ vehicle, kmPerLitre, dropPct }) => (
              <li key={vehicle.id} className="relative px-4 py-1.5 transition-colors hover:bg-raised has-[:focus-visible]:bg-raised">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm">
                  <Link to={path(canSeeCosts ? `fleet/${vehicle.id}?tab=fuel` : `fleet/${vehicle.id}`)} className={ROW_LINK}>
                    <Plate vehicle={vehicle} /> <span className="num font-normal text-ink-2">{vehicle.code}</span>
                  </Link>
                  <span className="truncate text-[13px] text-ink-2">{L(vehicle)}</span>
                </div>
                <p className="flex items-start gap-1.5 text-[13px] text-warn">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {dropPct !== null
                      ? tr(m.attnFuelDrop, { kmpl: num(kmPerLitre, 2), pct: ltr(pct(dropPct, 0)) })
                      : tr(m.attnFuelLow, { kmpl: num(kmPerLitre, 2) })}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </Group>

        {canSeeFinance ? (
          <Group icon={Wallet} title={tr(m.attnReceivables)} empty={tr(m.attnReceivablesNone)} count={receivables.overdue > 0 ? undefined : 0} testId="attention-receivables">
            <div className="px-4 pb-3">
              <p className="text-xl leading-tight font-semibold" data-testid="attention-overdue-amount">
                <Money value={receivables.overdue} className="text-bad" />
              </p>
              <p className="mt-1 text-[13px] text-ink-2">{tr(m.attnReceivablesClients, { n: receivables.clients })}</p>
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[13px] text-ink-2">
                <span>{tr(m.attnReceivablesTotal)}</span>
                <Money value={receivables.total} className="font-medium text-ink" />
              </p>
              <p className="mt-2 text-[13px]">
                <Link to={path('receivables')} className={TEXT_LINK}>
                  {tr(m.attnReceivablesOpen)}
                </Link>
              </p>
            </div>
          </Group>
        ) : null}
      </div>
    </Panel>
  );
}
