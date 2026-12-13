/**
 * Budget-against-actual alerts raised by the data layer: BOQ items and whole projects whose cost is over
 * budget, or whose cost-used % runs ahead of progress %. Each row names the amounts and the variance and
 * opens the item in the project's bill of quantities, or the project's budget-against-actual view.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CircleCheck } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, Button, cn, EmptyState, LinkButton, Money, Panel } from '@/core/ui';
import { budgetAlertLabels, vocab, type BudgetAlert } from '@/sectors/construction/data';
import { aheadPoints, alertKey } from '../lib';
import { BUDGET_ALERT_LOOK } from '../../../shared/status';
import { m } from '../messages';
import { TEXT_LINK } from './bits';

const COLLAPSED = 5;

export function BudgetAlerts({
  alerts,
  linked = true,
  className,
}: {
  alerts: readonly BudgetAlert[];
  /** The viewer can open the project files (otherwise the alerts are read-only). */
  linked?: boolean;
  className?: string;
}) {
  const { tr, num } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? alerts : alerts.slice(0, COLLAPSED);

  return (
    <Panel
      title={tr(m.alertsTitle)}
      subtitle={tr(m.alertsSubtitle)}
      padding="none"
      className={className}
      actions={alerts.length > 0 ? <Badge tone={alerts.some((alert) => alert.kind === 'over_budget') ? 'bad' : 'warn'}>{num(alerts.length)}</Badge> : undefined}
    >
      {alerts.length === 0 ? (
        <EmptyState icon={CircleCheck} title={tr(m.alertsEmpty)} description={tr(m.alertsEmptyBody)} />
      ) : (
        <>
          <ul className="divide-y divide-line" data-testid="budget-alerts">
            {visible.map((alert) => (
              <AlertRow key={alertKey(alert)} alert={alert} linked={linked} />
            ))}
          </ul>
          {alerts.length > COLLAPSED ? (
            <div className="border-t border-line px-4 py-2.5">
              <Button size="sm" variant="ghost" onClick={() => setExpanded((current) => !current)} aria-expanded={expanded}>
                {expanded ? tr(m.showFewer) : tr(m.showAll, { n: num(alerts.length) })}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}

function AlertRow({ alert, linked }: { alert: BudgetAlert; linked: boolean }) {
  const { tr, L, pct, num } = useI18n();
  const { path } = useWorkspace();
  const { project, item } = alert;
  const over = alert.variance < 0;
  const file = `projects/${project.id}`;
  const what = item ? (
    <>
      <span className="num">{item.code}</span> {L(item, 'description')}
    </>
  ) : (
    tr(m.wholeProject)
  );

  return (
    <li className="grid gap-x-6 gap-y-3 px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto]" data-testid="budget-alert">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone={BUDGET_ALERT_LOOK[alert.kind].tone} icon={BUDGET_ALERT_LOOK[alert.kind].icon}>
            {tr(budgetAlertLabels[alert.kind])}
          </Badge>
          <span className="text-[13px] text-ink-2">
            <span className="num">{project.code}</span> {L(project)}
          </span>
        </div>
        <p className="text-sm text-ink">
          {linked ? (
            <Link
              to={path(`${file}?tab=boq`)}
              className={TEXT_LINK}
              aria-label={item ? tr(m.openBoq, { code: item.code }) : tr(m.openBoqProject, { project: L(project) })}
            >
              {what}
            </Link>
          ) : (
            what
          )}
        </p>
        <p className="text-[13px] text-ink-2">{tr(m.usedVsProgress, { used: ltr(pct(alert.usedPct, 1)), progress: ltr(pct(alert.progressPct, 1)) })}</p>
        {alert.kind === 'ahead_of_progress' ? (
          <p className="text-[13px] font-medium text-warn">{tr(m.aheadBy, { pts: ltr(num(aheadPoints(alert), 1)) })}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 sm:items-end">
        <dl className="grid grid-cols-3 gap-x-5 text-[13px] sm:text-end">
          <div>
            <dt className="text-ink-2">{tr(vocab.budget)}</dt>
            <dd className="font-medium text-ink">
              <Money value={alert.budget} plain />
            </dd>
          </div>
          <div>
            <dt className="text-ink-2">{tr(vocab.actualCost)}</dt>
            <dd className="font-medium text-ink">
              <Money value={alert.actual} plain />
            </dd>
          </div>
          <div>
            <dt className="text-ink-2">{tr(over ? m.overBy : m.remainingBudget)}</dt>
            <dd className={cn('font-semibold', over ? 'text-bad' : 'text-ink')}>
              <Money value={Math.abs(alert.variance)} plain tone="none" />
            </dd>
          </div>
        </dl>
        {linked ? (
          <LinkButton to={path(`${file}?tab=budget&alerts=1`)} size="sm" variant="ghost" iconEnd={ArrowRight} flipIcon className="-me-2 w-fit">
            {tr(m.budgetVsActual)}
          </LinkButton>
        ) : null}
      </div>
    </li>
  );
}
