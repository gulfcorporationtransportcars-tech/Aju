/**
 * Expiring documents: how many vehicle and driver documents are expired or
 * about to expire, and the next ones due, each with its `ExpiryBadge`. The
 * counts open the compliance register already filtered.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, CircleX, IdCard, ShieldCheck, TriangleAlert, Truck, type LucideIcon } from 'lucide-react';
import type { ExpiryStatus } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, cn, EmptyState, ExpiryBadge, LinkButton, Panel, TONE_TEXT, type Tone } from '@/core/ui';
import { documentType, type ComplianceItem } from '@/sectors/logistics/data';
import { m } from '../messages';

type AlertState = Exclude<ExpiryStatus, 'ok'>;

const STATES: readonly { state: AlertState; tone: Tone; icon: LucideIcon; label: keyof typeof m }[] = [
  { state: 'expired', tone: 'bad', icon: CircleX, label: 'docsExpired' },
  { state: 'critical', tone: 'bad', icon: TriangleAlert, label: 'docsCritical' },
  { state: 'warning', tone: 'warn', icon: TriangleAlert, label: 'docsWarning' },
];

export interface ExpiringDocumentsProps {
  /** Expired and expiring documents, soonest first (`expiringDocuments`). */
  items: readonly ComplianceItem[];
  counts: Record<ExpiryStatus, number>;
  /** How many documents to list. */
  limit?: number;
  className?: string;
}

export function ExpiringDocuments({ items, counts, limit = 7, className }: ExpiringDocumentsProps) {
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  const shown = items.slice(0, limit);

  return (
    <Panel
      title={tr(m.docsTitle)}
      subtitle={tr(m.docsSubtitle)}
      padding="none"
      className={className}
      actions={
        <LinkButton to={path('compliance')} size="sm" iconEnd={ArrowRight} flipIcon>
          {tr(m.docsAll)}
        </LinkButton>
      }
    >
      <ul aria-label={tr(m.docsCounts)} className="grid grid-cols-3 divide-x divide-line border-b border-line">
        {STATES.map(({ state, tone, icon: Icon, label }) => (
          <li key={state} className="relative min-w-0 px-3 py-2.5 transition-colors hover:bg-raised has-[:focus-visible]:bg-raised sm:px-4">
            <p className="num text-xl leading-tight font-semibold text-ink" data-testid={`docs-count-${state}`}>
              {counts[state]}
            </p>
            <Link
              to={path(`compliance?state=${state}`)}
              className="mt-0.5 flex items-center gap-1.5 rounded-sm text-[13px] text-ink-2 outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
            >
              <Icon className={cn('size-3.5 shrink-0', TONE_TEXT[tone])} aria-hidden="true" />
              <span className="min-w-0">{tr(m[label])}</span>
            </Link>
          </li>
        ))}
      </ul>

      {shown.length === 0 ? (
        <EmptyState icon={ShieldCheck} title={tr(m.docsEmpty)} description={tr(m.docsEmptyHint)} className="py-8" />
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((item) => {
            const vehicle = item.ownerKind === 'vehicle';
            const HolderIcon = vehicle ? Truck : IdCard;
            return (
              <li key={item.key} className="relative flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 transition-colors hover:bg-raised has-[:focus-visible]:bg-raised">
                <div className="flex min-w-0 flex-1 basis-48 items-start gap-2.5">
                  <HolderIcon className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden="true" />
                  <div className="min-w-0">
                    <Link
                      to={path(vehicle ? `fleet/${item.ownerId}?tab=documents` : 'drivers')}
                      className="rounded-sm text-sm font-medium text-ink outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
                    >
                      {vehicle ? (
                        <>
                          <span className="num">{L(item, 'plate')}</span> <span className="num font-normal text-ink-2">{item.ownerCode}</span>
                        </>
                      ) : (
                        <>
                          {L(item, 'ownerName')} <span className="num font-normal text-ink-2">{item.ownerCode}</span>
                        </>
                      )}
                    </Link>
                    <p className="text-[13px] text-ink-2">{tr(documentType[item.docType])}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {item.blocksDispatch ? (
                    <Badge tone="bad" size="sm">
                      {tr(vehicle ? m.compBlockedVehicle : m.compBlockedDriver)}
                    </Badge>
                  ) : null}
                  <ExpiryBadge date={item.expiryDate} size="sm" />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {items.length > shown.length ? (
        <p className="border-t border-line px-4 py-2.5 text-[13px]">
          <Link to={path('compliance')} className="rounded-sm font-medium text-accent-ink underline-offset-2 hover:underline">
            {tr(m.docsShowAll, { n: items.length })}
          </Link>
        </p>
      ) : null}
    </Panel>
  );
}
