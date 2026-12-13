/**
 * Expiry alerts of the inventory screen: lots that are past their date (discard) and perishables expiring
 * within three days (use today / use first), with the one-tap write-off of everything that has expired.
 */
import { useState } from 'react';
import { CalendarClock, CircleCheck, Flame, ListOrdered, Trash2, type LucideIcon } from 'lucide-react';
import { useI18n, type Msg } from '@/core/i18n';
import { Badge, Button, ConfirmDialog, ExpiryBadge, LinkButton, Money, Panel, useToast, type Tone } from '@/core/ui';
import { discardExpiredBatches, errorMessage, type BatchAlert } from '@/sectors/restaurant/data';
import { EXPIRY_ALERT_DAYS } from '../lib';
import { COUNTS, m } from '../messages';
import { countText, Qty } from './common';

type Advice = 'discard' | 'today' | 'first';
const ADVICE: Record<Advice, { tone: Tone; icon: LucideIcon; label: Msg }> = {
  discard: { tone: 'bad', icon: Trash2, label: m.adviceDiscard },
  today: { tone: 'warn', icon: Flame, label: m.adviceUseToday },
  first: { tone: 'info', icon: ListOrdered, label: m.adviceUseFirst },
};

/** What to do with a lot: past its date → discard; today or tomorrow → use today; later → use it first. */
export function adviceFor(alert: Pick<BatchAlert, 'daysLeft'>): Advice {
  return alert.daysLeft < 0 ? 'discard' : alert.daysLeft <= 1 ? 'today' : 'first';
}

export function AdviceBadge({ alert, size }: { alert: Pick<BatchAlert, 'daysLeft'>; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const look = ADVICE[adviceFor(alert)];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(look.label)}
    </Badge>
  );
}

const COLLAPSED = 6;

export interface ExpiryAlertsProps {
  expired: readonly BatchAlert[];
  expiring: readonly BatchAlert[];
  /** The signed-in user may write stock off (`RESTAURANT_ROLES.wastage`). */
  canDiscard: boolean;
  wastagePath: string;
  onOpenIngredient: (ingredientId: string) => void;
}

export function ExpiryAlerts({ expired, expiring, canDiscard, wastagePath, onOpenIngredient }: ExpiryAlertsProps) {
  const { tr, L, lang, date, money } = useI18n();
  const toast = useToast();
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const alerts = [...expired, ...expiring];
  const shown = expanded ? alerts : alerts.slice(0, COLLAPSED);
  const expiredValue = expired.reduce((sum, alert) => sum + alert.value, 0);

  const discard = () => {
    setConfirming(false);
    const result = discardExpiredBatches();
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    if (result.value.length === 0) {
      toast.info(tr(m.nothingExpired));
      return;
    }
    const cost = result.value.reduce((sum, entry) => sum + entry.cost, 0);
    toast.success(tr(m.discardedToast), {
      description: tr(m.discardedToastBody, { entries: countText(result.value.length, COUNTS.entries, lang), value: money(cost) }),
    });
  };

  return (
    <Panel
      className="mb-4"
      padding="none"
      title={tr(m.alertsTitle)}
      subtitle={tr(m.alertsSubtitle, { days: EXPIRY_ALERT_DAYS })}
      actions={
        <>
          <LinkButton to={wastagePath} size="sm" variant="ghost">
            {tr(m.seeWastage)}
          </LinkButton>
          {canDiscard && expired.length > 0 ? (
            <Button size="sm" variant="danger" icon={Trash2} onClick={() => setConfirming(true)} data-testid="discard-expired">
              {tr(m.discardExpired)}
            </Button>
          ) : null}
        </>
      }
    >
      {alerts.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-4 text-sm text-ink-2">
          <CircleCheck className="size-[18px] shrink-0 text-good" aria-hidden="true" />
          {tr(m.alertsEmpty, { days: EXPIRY_ALERT_DAYS })}
        </p>
      ) : (
        <>
          <ul className="grid divide-y divide-line md:grid-cols-2 md:divide-y-0 xl:grid-cols-3" data-testid="expiry-alerts">
            {shown.map((alert) => (
              <li key={alert.batch.id} className="min-w-0 md:border-b md:border-line">
                <button
                  type="button"
                  onClick={() => onOpenIngredient(alert.ingredient.id)}
                  className="flex h-full w-full min-w-0 items-start gap-3 px-4 py-3 text-start transition-colors hover:bg-sunken/50 focus-visible:-outline-offset-2"
                >
                  <CalendarClock className="mt-0.5 size-[18px] shrink-0 text-ink-3" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{L(alert.ingredient)}</span>
                    <span className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] text-ink-2">
                      <Qty value={alert.batch.qty} unit={alert.ingredient.unit} />
                      <Money value={alert.value} />
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <ExpiryBadge date={alert.batch.expiryDate} warnDays={EXPIRY_ALERT_DAYS} criticalDays={1} size="sm" />
                      <AdviceBadge alert={alert} size="sm" />
                      <span className="num text-xs text-ink-3">{date(alert.batch.expiryDate, 'short')}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {alerts.length > COLLAPSED ? (
            <div className="border-t border-line px-4 py-2 md:border-t-0">
              <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
                {expanded ? tr(m.showFewer) : tr(m.showAll, { n: alerts.length })}
              </Button>
            </div>
          ) : null}
        </>
      )}
      <ConfirmDialog
        open={confirming}
        title={tr(m.discardTitleExpired)}
        message={tr(m.discardBodyExpired, { lots: countText(expired.length, COUNTS.lots, lang), value: money(expiredValue) })}
        confirmLabel={tr(m.discardExpired)}
        tone="danger"
        onConfirm={discard}
        onCancel={() => setConfirming(false)}
      />
    </Panel>
  );
}
