/** Figures for dashboards: `StatTile` (label + value + change) and `ProgressBar`. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Minus, type LucideIcon } from 'lucide-react';
import { formatNumber } from '../date';
import { defineMessages, useI18n } from '../i18n';
import { TONE_SOFT, toneIcon, type Tone } from './Badge';
import { cn } from './cn';

const m = defineMessages({
  favourable: { en: 'favourable change', ar: 'تغيّر إيجابي' },
  unfavourable: { en: 'unfavourable change', ar: 'تغيّر سلبي' },
  noChange: { en: 'no change', ar: 'بلا تغيير' },
  progress: { en: 'Progress', ar: 'نسبة الإنجاز' },
  points: { en: 'pts', ar: 'نقطة' },
});

/** A value made only of digits and number punctuation gets the LTR `num` treatment. */
const NUMERIC_TEXT = /^[\d\s.,:%+\-−/]+$/;

/**
 * Values are set in the figures face (`num`); the currency label of a nested `<Money>` steps
 * down and back so the number leads.
 */
const VALUE_FIGURES =
  'tracking-[-0.02em] [&:lang(ar)]:tracking-normal [&_[data-money-unit]]:text-[0.55em] [&_[data-money-unit]]:font-medium [&_[data-money-unit]]:tracking-normal [&_[data-money-unit]]:text-ink-3';

export interface StatTileDelta {
  /** Change in percent (or in percentage points, see `unit`); the sign gives the direction. */
  pct: number;
  /** `points` for the change of a rate (a margin moving from 12% to 15% is +3.0 pts). Default `percent`. */
  unit?: 'percent' | 'points';
  /** Which direction is good news. Default `up`; pass `down` for costs, delays, wastage. */
  goodWhen?: 'up' | 'down';
  /** What it is compared with, e.g. "vs last month". */
  label?: string;
}

export interface StatTileProps {
  /** Sentence case, no trailing colon. */
  label: string;
  /** A number, a short string or a node such as `<Money value={…} />`. */
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  /** Colours the icon chip (never the number). Status tones show their status icon when `icon` is omitted. */
  tone?: Tone;
  delta?: StatTileDelta;
  /** Makes the whole tile a link. */
  to?: string;
  /** Makes the whole tile a button. */
  onClick?: () => void;
  /** Extra row under a hairline — a `ProgressBar`, a breakdown, a link. */
  footer?: ReactNode;
  className?: string;
}

/** A dense dashboard figure on a flat surface. Sits in grids of two to six columns. */
export function StatTile({ label, value, hint, icon, tone, delta, to, onClick, footer, className }: StatTileProps) {
  const Icon = icon ?? (tone ? toneIcon(tone) : undefined);
  const interactive = Boolean(to || onClick);
  // The label is the link / button; its ::after stretches over the tile so the whole
  // surface is clickable while the accessible name stays short.
  const stretch =
    'rounded-sm text-start outline-none after:absolute after:inset-0 after:rounded-lg ' +
    'focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--focus)';
  const labelNode = to ? (
    <Link to={to} className={stretch}>
      {label}
    </Link>
  ) : onClick ? (
    <button type="button" onClick={onClick} className={stretch}>
      {label}
    </button>
  ) : (
    label
  );
  const numeric = typeof value === 'number' || (typeof value === 'string' && NUMERIC_TEXT.test(value));

  return (
    <div
      className={cn(
        '@container relative flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-card',
        // A hairline of gold along the top edge answers the pointer on a tile that leads somewhere.
        interactive &&
          'transition-[background-color,border-color,translate] duration-200 ease-lux before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-accent before:opacity-0 before:transition-opacity ' +
            'hover:border-line-strong hover:bg-raised hover:before:opacity-100 has-[:focus-visible]:border-line-strong',
        className,
      )}
    >
      <div className="flex flex-1 flex-col p-3.5 @[12rem]:p-5">
        <div className="flex items-start justify-between gap-2">
          {/* Labels are micro-labels (small capitals wrap and read well), so every tile in a row matches; only a
              sentence-long label stays in sentence case. */}
          <p className={cn('min-w-0 text-ink-3', label.length <= 44 ? 'micro-label pt-1' : 'pt-0.5 text-[13px] leading-5 font-medium')}>{labelNode}</p>
          {Icon ? (
            <span className={cn('grid size-8 shrink-0 place-items-center rounded-md', TONE_SOFT[tone ?? 'accent'])}>
              <Icon className="size-4" aria-hidden="true" />
            </span>
          ) : null}
        </div>
        <p className={cn('stat-value mt-2 text-lg leading-tight font-medium text-ink @[14rem]:text-xl @[19rem]:text-2xl @[24rem]:text-[1.75rem]', VALUE_FIGURES)}>
          {numeric ? <span className="num">{typeof value === 'number' ? formatNumber(value, { maxDecimals: 2 }) : value}</span> : value}
        </p>
        {delta || hint != null ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-ink-3">
            {delta ? <Delta {...delta} /> : null}
            {hint != null ? <span className="min-w-0">{hint}</span> : null}
          </div>
        ) : null}
        {footer != null ? <div className="relative z-10 mt-4 border-t border-line pt-3 text-[13px] text-ink-2">{footer}</div> : null}
      </div>
    </div>
  );
}

function Delta({ pct, goodWhen = 'up', label, unit = 'percent' }: StatTileDelta) {
  const { tr, num } = useI18n();
  const direction = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  const good = direction === 'flat' ? null : direction === goodWhen;
  const Icon = direction === 'up' ? ArrowUp : direction === 'down' ? ArrowDown : Minus;
  // The same minus as every amount (`formatAmount`), so a change reads like the figures beside it.
  const sign = direction === 'up' ? '+' : direction === 'down' ? '-' : '';
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 rounded-full px-1.5 font-medium',
          good === null ? 'bg-sunken text-ink-2' : good ? 'bg-good-soft text-good' : 'bg-bad-soft text-bad',
        )}
      >
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        {unit === 'points' ? (
          <span>
            <span className="num">{`${sign}${num(Math.abs(pct), 1)}`}</span> {tr(m.points)}
          </span>
        ) : (
          <span className="num">{`${sign}${num(Math.abs(pct), 1)}%`}</span>
        )}
        <span className="sr-only">{tr(good === null ? m.noChange : good ? m.favourable : m.unfavourable)}</span>
      </span>
      {label ? <span>{label}</span> : null}
    </span>
  );
}

const BAR_FILL: Record<Tone, string> = {
  neutral: 'bg-ink-3',
  accent: 'bg-accent',
  good: 'bg-good',
  warn: 'bg-warn-fill',
  bad: 'bg-bad',
  info: 'bg-info',
};

/** The unfilled track is the soft step of the same tone, so state reads across the whole bar. */
const BAR_TRACK: Record<Tone, string> = {
  neutral: 'bg-sunken',
  accent: 'bg-accent-soft',
  good: 'bg-good-soft',
  warn: 'bg-warn-soft',
  bad: 'bg-bad-soft',
  info: 'bg-info-soft',
};

export interface ProgressBarProps {
  value: number;
  /** Default 100. */
  max?: number;
  /** Default `accent`. */
  tone?: Tone;
  /** Visible label and accessible name. */
  label?: string;
  /** Accessible name without a visible label (a bar inside a table cell). Wins over `label` for the name. */
  'aria-label'?: string;
  /** Print the percentage at the inline end. */
  showValue?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

/** Progress towards a total. The fill grows from the inline start (right in Arabic) and is clamped to 0..max. */
export function ProgressBar({
  value,
  max = 100,
  tone = 'accent',
  label,
  'aria-label': ariaLabel,
  showValue = false,
  size = 'md',
  className,
}: ProgressBarProps) {
  const { tr, pct } = useI18n();
  const safeMax = max > 0 && Number.isFinite(max) ? max : 0;
  const clamped = Number.isFinite(value) ? Math.min(Math.max(value, 0), safeMax) : 0;
  const percent = safeMax === 0 ? 0 : (clamped / safeMax) * 100;
  const text = pct(Math.round(percent), 0);
  return (
    <div className={cn('min-w-0', className)}>
      {label || showValue ? (
        <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
          {label ? <span className="min-w-0 text-ink-2">{label}</span> : <span />}
          {showValue ? <span className="num font-medium text-ink">{text}</span> : null}
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-label={ariaLabel ?? label ?? tr(m.progress)}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={clamped}
        aria-valuetext={text}
        className={cn('overflow-hidden rounded-full', size === 'sm' ? 'h-1.5' : 'h-2', BAR_TRACK[tone])}
      >
        <div className={cn('h-full rounded-full transition-[width] duration-300', BAR_FILL[tone])} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
