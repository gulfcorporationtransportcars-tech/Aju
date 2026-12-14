/** Feedback: inline alerts, empty states, spinners, skeletons and the full-page loader. */
import type { ReactNode } from 'react';
import { Inbox, Info, LoaderCircle, type LucideIcon } from 'lucide-react';
import { useI18n } from '../i18n';
import { common } from '../i18n/common';
import { TONE_TEXT, toneIcon, type Tone } from './Badge';
import { cn } from './cn';

const ALERT_SURFACE: Record<Tone, string> = {
  neutral: 'border-line bg-surface',
  accent: 'border-accent/25 bg-accent-soft',
  good: 'border-good/25 bg-good-soft',
  warn: 'border-warn/30 bg-warn-soft',
  bad: 'border-bad/25 bg-bad-soft',
  info: 'border-info/25 bg-info-soft',
};

export interface AlertProps {
  /** Default `info`. */
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  /** Override the tone's default icon. */
  icon?: LucideIcon;
  /** A button or link shown at the inline end. */
  action?: ReactNode;
  className?: string;
}

/** Inline message. `role="status"`, or `role="alert"` for the bad tone. */
export function Alert({ tone = 'info', title, children, icon, action, className }: AlertProps) {
  const Icon = icon ?? toneIcon(tone) ?? Info;
  return (
    <div
      role={tone === 'bad' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-lg border px-3.5 py-3 text-sm text-ink touch-ui:text-[15px]', ALERT_SURFACE[tone], className)}
    >
      <Icon className={cn('mt-0.5 size-[18px] shrink-0', TONE_TEXT[tone])} aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          {title != null ? <p className="font-semibold text-ink">{title}</p> : null}
          {children != null ? <div className={cn('text-ink-2', title != null && 'mt-0.5')}>{children}</div> : null}
        </div>
        {action != null ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
      </div>
    </div>
  );
}

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  /** The next step — usually one primary button. */
  action?: ReactNode;
  className?: string;
}

/** What to show when a list or report has nothing in it yet. Invite the next action. */
export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-4 py-10 text-center', className)}>
      {/* A gold-ringed medallion: a quiet invitation rather than an error. */}
      <span className="grid size-14 place-items-center rounded-full border border-accent/30 bg-accent-soft text-accent-ink ring-8 ring-accent-soft/40">
        <Icon className="size-6" strokeWidth={1.5} aria-hidden="true" />
      </span>
      <p className="mt-5 font-display text-base font-semibold text-ink">{title}</p>
      {description != null ? <p className="mt-1.5 max-w-sm text-sm text-ink-3 touch-ui:text-[15px]">{description}</p> : null}
      {action != null ? <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </div>
  );
}

const SPINNER_SIZE = { sm: 'size-4', md: 'size-5', lg: 'size-7' } as const;

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  /** Accessible name. Default "Loading…" in the current language. */
  label?: string;
  className?: string;
}

export function Spinner({ size = 'md', label, className }: SpinnerProps) {
  const { tr } = useI18n();
  return (
    <span role="status" aria-label={label ?? tr(common.loading)} className={cn('inline-flex text-ink-3', className)}>
      <LoaderCircle className={cn('animate-spin', SPINNER_SIZE[size])} aria-hidden="true" />
    </span>
  );
}

/** Placeholder block while content loads. Size it with `className` (`h-4 w-40`). */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('block h-4 animate-pulse rounded-md bg-sunken/80', className)} />;
}

/** Centred spinner on the canvas — the Suspense fallback for lazy workspaces. */
export function FullPageLoader({ className }: { className?: string } = {}) {
  const { tr } = useI18n();
  return (
    <div className={cn('grid min-h-dvh place-items-center bg-canvas', className)}>
      <div className="flex flex-col items-center gap-3 text-sm text-ink-2">
        <Spinner size="lg" label={tr(common.loading)} className="text-accent" />
        <span aria-hidden="true">{tr(common.loading)}</span>
      </div>
    </div>
  );
}
