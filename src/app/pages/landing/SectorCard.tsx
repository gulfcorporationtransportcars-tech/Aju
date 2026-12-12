/**
 * One department "shopfront" under the company signboard: an accent sign strip
 * (icon + registered sector codes), the department name and what it runs, and
 * the door at the bottom — the way in. The whole card is one link to the
 * department's sign-in screen; hovering it lights the door.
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
        'group relative flex h-full flex-col overflow-hidden rounded-lg border border-line bg-surface transition-colors duration-150 ' +
        'hover:border-accent active:bg-accent-soft has-[a:focus-visible]:border-accent has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-accent'
      }
    >
      {/* Solid in the light theme; in the dark theme the solid accent is luminous, so the strip takes the deep tint and stays under the signboard. */}
      <div
        className={
          'flex h-12 shrink-0 items-center justify-between gap-3 bg-accent px-5 text-accent-fg transition-colors duration-150 group-hover:bg-accent-strong ' +
          'dark:bg-accent-soft dark:text-accent-ink dark:group-hover:bg-accent-soft'
        }
      >
        <Icon className="size-6 shrink-0" aria-hidden="true" />
        <p className="text-sm font-medium">{sectorCodesLabel(workspace, lang)}</p>
      </div>
      <div className="flex flex-1 flex-col px-5 pt-4 pb-5">
        <h3 className="text-lg leading-snug font-semibold text-ink">
          <Link to={workspace.loginPath} data-testid={`sector-card-${workspace.id}`} className="outline-none after:absolute after:inset-0">
            {name}
          </Link>
        </h3>
        <p className="mt-1 text-sm text-ink-2">{tr(workspace.subtitle)}</p>
        <ul aria-label={tr(m.operations, { department: name })} className="mt-4 space-y-1.5 text-sm text-ink-2">
          {workspace.operations.map((operation) => (
            <li key={operation.en} className="flex items-baseline gap-2.5">
              <span aria-hidden="true" className="size-1.5 shrink-0 -translate-y-0.5 rounded-full bg-accent" />
              <span className="min-w-0">{tr(operation)}</span>
            </li>
          ))}
        </ul>
      </div>
      <p
        aria-hidden="true"
        className={
          'flex shrink-0 items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm font-semibold text-accent-ink transition-colors duration-150 ' +
          'group-hover:border-accent/30 group-hover:bg-accent-soft group-has-[a:focus-visible]:bg-accent-soft'
        }
      >
        {tr(common.signIn)}
        <ArrowRight className="rtl-flip size-[18px] shrink-0 transition-[translate] duration-150 group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
      </p>
    </article>
  );
}
