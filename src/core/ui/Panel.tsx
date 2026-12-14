/** Page structure: `Panel` (a flat titled surface) and `PageHeader` (the h1 row every page starts with). */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cn } from './cn';

export interface PanelProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Buttons / filters aligned to the inline end of the header. */
  actions?: ReactNode;
  /** Body padding. Default `md`; use `none` for tables and lists that run edge to edge. */
  padding?: 'none' | 'sm' | 'md';
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
  id?: string;
}

const BODY_PADDING = { none: '', sm: 'p-3 sm:p-4', md: 'p-4 sm:p-5' } as const;

/** A flat surface with a hairline border. The header row appears only when it has content. */
export function Panel({ title, subtitle, actions, padding = 'md', className, bodyClassName, children, id }: PanelProps) {
  const hasHeader = title != null || subtitle != null || actions != null;
  return (
    <section id={id} className={cn('min-w-0 rounded-lg border border-line bg-surface shadow-card', className)}>
      {hasHeader ? (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3.5 sm:px-5">
          {/* The basis keeps the title readable: actions that would squeeze it below 10rem wrap underneath instead. */}
          <div className="min-w-0 flex-1 basis-40">
            {title != null ? <h2 className="text-[15px] font-semibold text-ink">{title}</h2> : null}
            {subtitle != null ? <p className="mt-0.5 text-[13px] text-ink-3">{subtitle}</p> : null}
          </div>
          {actions != null ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      {children != null ? <div className={cn(BODY_PADDING[padding], bodyClassName)}>{children}</div> : null}
    </section>
  );
}

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Page-level actions, aligned to the inline end; they wrap under the title on narrow screens. */
  actions?: ReactNode;
  /** Link back to the parent list, shown above the title. */
  back?: { to: string; label: string };
  /** Badges or short facts shown under the title (status, document number …). */
  meta?: ReactNode;
  /** A short micro-label above the title (the section or kind of page). */
  eyebrow?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, actions, back, meta, eyebrow, className }: PageHeaderProps) {
  return (
    <header className={cn('mb-6 flex flex-col gap-2 sm:mb-8', className)}>
      {back ? (
        <Link
          to={back.to}
          className="no-print -ms-1 inline-flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 text-[13px] font-medium text-ink-3 transition-[color,background-color,border-color] hover:text-accent-ink"
        >
          <ArrowLeft className="rtl-flip size-4 shrink-0" aria-hidden="true" />
          <span>{back.label}</span>
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          {eyebrow != null ? <p className="micro-label mb-1.5 text-accent-ink">{eyebrow}</p> : null}
          <h1 className="text-[1.375rem] leading-tight font-semibold text-ink sm:text-[1.75rem]">{title}</h1>
          {subtitle != null ? <p className="mt-1.5 max-w-3xl text-sm text-ink-3">{subtitle}</p> : null}
          {meta != null ? <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-2">{meta}</div> : null}
        </div>
        {actions != null ? <div className="no-print flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
