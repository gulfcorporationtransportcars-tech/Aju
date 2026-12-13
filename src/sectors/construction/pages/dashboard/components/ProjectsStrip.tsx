/**
 * Every active project in one row each: who it is for and where, how far it is, what it has cost against
 * its budget, when it is due and what has been certified and collected. The row opens the project file.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, HardHat, MapPin } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Badge, cn, EmptyState, LinkButton, Money, Panel, ProgressBar } from '@/core/ui';
import { projectTypeLabels, vocab, type BudgetAlert, type ProjectSummary } from '@/sectors/construction/data';
import { costTone, daysText, handoverLook, inlineMoney } from '../lib';
import { m } from '../messages';
import { TEXT_LINK } from './bits';

export interface ProjectsStripProps {
  projects: readonly ProjectSummary[];
  /** The data layer's budget alerts — tells each row whether one of its alerts is an overrun. */
  alerts: readonly BudgetAlert[];
  /** The viewer can open the project files (otherwise the strip is read-only: no links into the registry). */
  linked?: boolean;
  className?: string;
}

export function ProjectsStrip({ projects, alerts, linked = true, className }: ProjectsStripProps) {
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const overrun = useMemo(() => new Set(alerts.filter((alert) => alert.kind === 'over_budget').map((alert) => alert.project.id)), [alerts]);
  return (
    <Panel
      title={tr(m.projectsTitle)}
      subtitle={tr(m.projectsSubtitle)}
      padding="none"
      className={className}
      actions={
        linked ? (
          <LinkButton to={path('projects')} size="sm" iconEnd={ArrowRight} flipIcon>
            {tr(m.allProjects)}
          </LinkButton>
        ) : undefined
      }
    >
      {projects.length === 0 ? (
        <EmptyState
          icon={HardHat}
          title={tr(m.noActiveProjects)}
          description={tr(m.noActiveProjectsBody)}
          action={
            linked ? (
              <LinkButton to={path('projects')} size="sm">
                {tr(m.openRegistry)}
              </LinkButton>
            ) : undefined
          }
        />
      ) : (
        <ul className="divide-y divide-line" data-testid="projects-strip">
          {projects.map((summary) => (
            <ProjectRow key={summary.project.id} summary={summary} overrun={overrun.has(summary.project.id)} linked={linked} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ProjectRow({ summary, overrun, linked }: { summary: ProjectSummary; overrun: boolean; linked: boolean }) {
  const { tr, L, lang, pct, money, amount, num } = useI18n();
  const { path } = useWorkspace();
  const { project } = summary;
  const handover = handoverLook(summary.daysToHandover);
  const file = path(`projects/${project.id}`);

  return (
    <li className="grid gap-x-8 gap-y-4 p-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1.35fr)_minmax(0,1fr)]" data-testid={`project-row-${project.code}`}>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-[13px] text-ink-2">
          <span className="num font-medium text-ink">{project.code}</span> <span>{tr(projectTypeLabels[project.type])}</span>
        </p>
        <h3 className="text-[15px] leading-snug font-semibold text-ink">
          {linked ? (
            <Link to={file} className="rounded-sm underline-offset-2 hover:underline">
              {L(project)}
            </Link>
          ) : (
            L(project)
          )}
        </h3>
        <p className="text-sm text-ink-2">{L(project, 'clientName')}</p>
        <p className="flex items-start gap-1.5 text-[13px] text-ink-2">
          <MapPin className="mt-0.5 size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          <span className="min-w-0">{L(project, 'location')}</span>
        </p>
        <div className="mt-1">
          <Badge tone={handover.tone} icon={CalendarClock}>
            {tr(handover.text, { days: daysText(handover.days, lang) })}
          </Badge>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div>
          <ProgressBar value={summary.progressPct} label={`${tr(vocab.progress)} ${ltr(pct(summary.progressPct, 1))}`} />
          <p className="mt-1 text-[13px] text-ink-2">{tr(m.workDoneValue, { amount: inlineMoney(money(summary.workDone)) })}</p>
        </div>
        <div>
          <ProgressBar
            value={summary.costUsedPct}
            tone={costTone(summary)}
            label={`${tr(m.budgetUsed)} ${ltr(pct(summary.costUsedPct, 1))}`}
          />
          <p className="mt-1 text-[13px] text-ink-2">{tr(m.budgetUsedOf, { actual: inlineMoney(money(summary.actual.total)), budget: inlineMoney(money(summary.budget.total)) })}</p>
        </div>
        {summary.alertCount > 0 ? (
          linked ? (
            <Link to={`${file}?tab=budget&alerts=1`} className="inline-flex w-fit rounded-md" data-testid="project-alerts">
              <Badge tone={overrun ? 'bad' : 'warn'}>{tr(m.projectAlerts, { n: num(summary.alertCount) })}</Badge>
            </Link>
          ) : (
            <span className="inline-flex w-fit" data-testid="project-alerts">
              <Badge tone={overrun ? 'bad' : 'warn'}>{tr(m.projectAlerts, { n: num(summary.alertCount) })}</Badge>
            </span>
          )
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-1">
          <div className="col-span-2 lg:col-span-1">
            <dt className="text-[13px] text-ink-2">{tr(summary.approvedVariations !== 0 ? vocab.revisedContractValue : vocab.contractValue)}</dt>
            <dd className="font-semibold text-ink">
              <Money value={summary.revisedContractValue} />
            </dd>
            {summary.approvedVariations !== 0 ? (
              <dd className="text-xs text-ink-2">{tr(m.originalValue, { amount: ltr(amount(summary.contractValue)) })}</dd>
            ) : null}
          </div>
          <div>
            <dt className="text-[13px] text-ink-2">{tr(vocab.certified)}</dt>
            <dd className="font-medium text-ink">
              <Money value={summary.certifiedToDate} />
            </dd>
          </div>
          <div>
            <dt className="text-[13px] text-ink-2">{tr(m.received)}</dt>
            <dd className="font-medium text-ink">
              <Money value={summary.receivedToDate} />
            </dd>
          </div>
        </dl>
        {linked ? (
          <Link to={file} className={cn(TEXT_LINK, 'mt-auto inline-flex w-fit items-center gap-1.5 text-sm')}>
            {tr(m.openProject)}
            <ArrowRight className="rtl-flip size-4 shrink-0" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </li>
  );
}
