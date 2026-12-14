/**
 * One department under the company plaque: its quiet identity chip and
 * registered sector codes, the department name and what it runs, and the way
 * in at the foot. The whole card is one link to the department's sign-in
 * screen; on hover it lifts a little and a gold hairline lights its top edge.
 */
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { sectorCodesLabel } from '@/core/layout/messages';
import type { WorkspaceMeta } from '@/core/sectors';

const m = defineMessages({
  operations: { en: 'What {department} runs', ar: 'ما يديره قسم {department}' },
});

export function SectorCard({ workspace }: { workspace: WorkspaceMeta }) {
  const { tr, lang } = useI18n();
  const Icon = workspace.icon;
  const name = tr(workspace.name);
  return (
    <article
      data-sector={workspace.id}
      className={
        'group relative flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface/80 shadow-card backdrop-blur-sm ' +
        'transition-[translate,border-color,box-shadow,background-color] duration-300 ease-lux ' +
        'hover:-translate-y-0.5 hover:border-accent/40 hover:bg-surface hover:shadow-raised active:translate-y-0 ' +
        'has-[a:focus-visible]:border-accent/60 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-(--focus)'
      }
    >
      {/* The gold hairline that answers the pointer. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-has-[a:focus-visible]:opacity-100"
      />
      <div className="flex items-center justify-between gap-3 px-6 pt-6">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-sector-soft text-sector ring-1 ring-sector/25 ring-inset">
          <Icon className="size-5" strokeWidth={1.6} aria-hidden="true" />
        </span>
        <p className="micro-label text-ink-3">{sectorCodesLabel(workspace, lang)}</p>
      </div>
      <div className="flex flex-1 flex-col px-6 pt-5 pb-6">
        <h3 className="font-display text-[1.25rem] leading-snug font-semibold text-ink">
          <Link to={workspace.loginPath} data-testid={`sector-card-${workspace.id}`} className="outline-none after:absolute after:inset-0">
            {name}
          </Link>
        </h3>
        <p className="mt-1.5 text-sm text-ink-3">{tr(workspace.subtitle)}</p>
        <ul aria-label={tr(m.operations, { department: name })} className="mt-5 space-y-2 border-t border-line pt-5 text-sm text-ink-2">
          {workspace.operations.map((operation) => (
            <li key={operation.en} className="flex items-baseline gap-3">
              <span aria-hidden="true" className="size-1 shrink-0 -translate-y-[3px] rotate-45 bg-accent" />
              <span className="min-w-0">{tr(operation)}</span>
            </li>
          ))}
        </ul>
      </div>
      <p
        aria-hidden="true"
        className={
          'flex shrink-0 items-center justify-between gap-3 border-t border-line px-6 py-4 text-sm font-semibold text-accent-ink transition-colors duration-300 ' +
          'group-hover:bg-accent-soft group-has-[a:focus-visible]:bg-accent-soft'
        }
      >
        {tr(common.signIn)}
        <ArrowRight className="rtl-flip size-[18px] shrink-0 transition-[translate] duration-300 ease-lux group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
      </p>
    </article>
  );
}
