/** A page-level status message with a real heading: access denied, page not found, page crashed. */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../ui';

export interface StatusMessageProps {
  icon: LucideIcon;
  title: ReactNode;
  children?: ReactNode;
  /** Buttons or links offering the way out. */
  actions?: ReactNode;
  /** Tone of the icon tile. Default `neutral`. */
  tone?: 'neutral' | 'warn' | 'bad';
  className?: string;
}

const TILE = {
  neutral: 'bg-sunken text-ink-2',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
} as const;

export function StatusMessage({ icon: Icon, title, children, actions, tone = 'neutral', className }: StatusMessageProps) {
  return (
    <div className={cn('mx-auto flex w-full max-w-md flex-col items-center px-4 py-12 text-center sm:py-16', className)}>
      <span className={cn('grid size-14 place-items-center rounded-lg', TILE[tone])}>
        <Icon className="size-7" aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-xl font-semibold text-ink">{title}</h1>
      {children != null ? <div className="mt-2 text-sm text-balance text-ink-2">{children}</div> : null}
      {actions != null ? <div className="mt-6 flex flex-wrap items-center justify-center gap-2">{actions}</div> : null}
    </div>
  );
}
