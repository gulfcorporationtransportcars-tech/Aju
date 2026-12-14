/**
 * Status badges. Status is never colour alone: the good / warn / bad / info
 * tones always carry an icon next to the label.
 */
import type { ReactNode } from 'react';
import { CircleCheck, CircleX, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { expiryStatus, formatDueIn, type ExpiryStatus } from '../date';
import { defineMessages, useI18n } from '../i18n';
import { common } from '../i18n/common';
import type { ISODate } from '../types';
import { cn } from './cn';

const m = defineMessages({
  notDue: { en: 'Not due yet', ar: 'غير مستحق بعد' },
});

export type Tone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad' | 'info';

/** Soft background + readable text for each tone. */
export const TONE_SOFT: Record<Tone, string> = {
  neutral: 'bg-sunken text-ink-2',
  accent: 'bg-accent-soft text-accent-ink',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
};

/** Text colour for each tone. */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-ink-2',
  accent: 'text-accent-ink',
  good: 'text-good',
  warn: 'text-warn',
  bad: 'text-bad',
  info: 'text-info',
};

/** Default status icons. Each has a distinct outline so they stay readable without colour. */
export const TONE_ICON: Record<Exclude<Tone, 'neutral' | 'accent'>, LucideIcon> = {
  good: CircleCheck,
  warn: TriangleAlert,
  bad: CircleX,
  info: Info,
};

/** The default status icon of a tone, if it has one. */
export function toneIcon(tone: Tone): LucideIcon | undefined {
  return tone === 'neutral' || tone === 'accent' ? undefined : TONE_ICON[tone];
}

export interface BadgeProps {
  /** Default `neutral`. */
  tone?: Tone;
  /** Override the icon, or pass `false` to hide the default status icon. */
  icon?: LucideIcon | false;
  /** Default `md` (24px); `sm` is 20px for dense tables. */
  size?: 'sm' | 'md';
  className?: string;
  children: ReactNode;
  title?: string;
}

export function Badge({ tone = 'neutral', icon, size = 'md', className, children, title }: BadgeProps) {
  const Icon = icon === false ? undefined : (icon ?? toneIcon(tone));
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full items-center rounded-full border border-current/15 align-middle font-medium whitespace-nowrap',
        size === 'sm' ? 'h-5 gap-1 px-2 text-xs' : 'h-6 gap-1.5 px-2.5 text-[12.5px]',
        'touch-ui:h-7 touch-ui:px-3 touch-ui:text-[15px]',
        TONE_SOFT[tone],
        className,
      )}
    >
      {Icon ? (
        <Icon className={cn('shrink-0', size === 'sm' ? 'size-3' : 'size-3.5')} aria-hidden="true" />
      ) : icon === undefined ? (
        // A pill without a status icon still leads with a dot of its tone.
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-70" />
      ) : null}
      <span className="truncate leading-5">{children}</span>
    </span>
  );
}

const EXPIRY_TONE: Record<ExpiryStatus, Tone> = { expired: 'bad', critical: 'bad', warning: 'warn', ok: 'good' };
const EXPIRY_ICON: Record<ExpiryStatus, LucideIcon> = {
  expired: CircleX,
  critical: TriangleAlert,
  warning: TriangleAlert,
  ok: CircleCheck,
};

const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface ExpiryBadgeProps {
  /** Expiry date of a document (Mulkiya, insurance, licence, health card …). */
  date: ISODate | null | undefined;
  /** Days before expiry at which the badge turns to a warning. Default 30. */
  warnDays?: number;
  /** Days before expiry at which the badge turns critical. Default 7. */
  criticalDays?: number;
  /** Also print the date before the badge. */
  showDate?: boolean;
  /**
   * `expiry` (default) words it for a document ("Expired 3 days ago", "In 5 days", "Valid");
   * `due` for a payment or a task ("3 days overdue", "Due in 5 days", "Due today", "Not due yet").
   */
  kind?: 'expiry' | 'due';
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Document expiry at a glance: "Expired 3 days ago" (bad), "In 5 days" (bad, critical),
 * "In 20 days" (warn), "Valid" (good). Renders "—" when there is no date.
 */
export function ExpiryBadge({ date, warnDays, criticalDays, showDate = false, kind = 'expiry', size = 'md', className }: ExpiryBadgeProps) {
  const i18n = useI18n();
  if (!date) return <span className={cn('text-ink-3', className)}>—</span>;
  const status = expiryStatus(date, { warnDays, criticalDays });
  const label =
    kind === 'due'
      ? status === 'ok'
        ? i18n.tr(m.notDue)
        : formatDueIn(date, i18n.lang)
      : status === 'ok'
        ? i18n.tr(common.valid)
        : sentenceCase(i18n.daysLeft(date));
  const badge = (
    <Badge
      tone={EXPIRY_TONE[status]}
      icon={EXPIRY_ICON[status]}
      size={size}
      title={i18n.date(date, 'long')}
      className={showDate ? undefined : className}
    >
      {label}
    </Badge>
  );
  if (!showDate) return badge;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-1 align-middle', className)}>
      <span className="tabular text-ink">{i18n.date(date, 'medium')}</span>
      {badge}
    </span>
  );
}
