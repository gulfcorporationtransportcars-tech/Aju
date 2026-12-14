/** Small shared pieces: avatar, key–value list, language / theme toggles, live clock, brand mark. */
import type { ReactNode } from 'react';
import { Languages, Moon, Sun } from 'lucide-react';
import { COMPANY } from '../company';
import { formatTime, OMAN_TZ, type DateVariant } from '../date';
import { defineMessages, useI18n } from '../i18n';
import { common } from '../i18n/common';
import { useNow } from '../lib/hooks';
import { useSettings } from '../settings';
import { buttonClasses, IconButton } from './Button';
import { cn } from './cn';

const m = defineMessages({
  /** The name of the language the button switches TO, written in that language. */
  otherLanguage: { ar: 'English', en: 'العربية' },
  omanTime: { en: 'Oman time (GST, UTC+4)', ar: 'توقيت سلطنة عُمان (غرينتش +4)' },
});

/* --------------------------------- Avatar --------------------------------- */

const NAME_PARTICLES = new Set(['بن', 'بنت', 'ابن', 'آل', 'ال', 'أبو', 'ابو', 'bin', 'bint', 'ibn', 'al', 'el', 'abu']);

/**
 * Initials of a person or company name in either script: first and last significant
 * words, skipping particles ("bin", "Al", "بن") and the Arabic article. Arabic letters
 * are separated by a zero-width non-joiner so they do not fuse into a word.
 */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/[\s\-–—_]+/)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+/u, ''))
    .filter(Boolean);
  const significant = words.filter((word) => !NAME_PARTICLES.has(word.toLowerCase()));
  const pool = significant.length > 0 ? significant : words;
  const letter = (word: string | undefined) => {
    if (!word) return '';
    const bare = word.replace(/^ال(?=.{2})/u, '');
    return (Array.from(bare)[0] ?? '').toLocaleUpperCase();
  };
  const first = letter(pool[0]);
  const last = pool.length > 1 ? letter(pool[pool.length - 1]) : '';
  return /\p{Script=Arabic}/u.test(first + last) ? [first, last].filter(Boolean).join('‌') : first + last;
}

const AVATAR_SIZE = { sm: 'size-7 text-[11px]', md: 'size-9 text-[13px]', lg: 'size-12 text-base' } as const;

export interface AvatarProps {
  /** Full name in the language being displayed. */
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function Avatar({ name, size = 'md', className }: AvatarProps) {
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-full bg-accent-soft leading-none font-semibold text-accent-ink ring-1 ring-accent/30 select-none',
        AVATAR_SIZE[size],
        className,
      )}
    >
      <span aria-hidden="true">{initialsOf(name)}</span>
    </span>
  );
}

/* -------------------------------- KeyValue -------------------------------- */

const KV_GRID = {
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-2 lg:grid-cols-4',
} as const;

export interface KeyValueProps {
  items: readonly { label: ReactNode; value: ReactNode }[];
  /**
   * `1` lays each pair on one row — labels at the inline start, values in a column at the inline end
   * (use it for totals: amounts line up on their decimals in both languages); 2–4 stack label over
   * value in a grid. Default 2.
   */
  columns?: 1 | 2 | 3 | 4;
  dense?: boolean;
  className?: string;
}

/** Record details as a description list. */
export function KeyValue({ items, columns = 2, dense = false, className }: KeyValueProps) {
  if (columns === 1) {
    // One grid for all rows, so the values form a real column at the inline end. Inside it they
    // are flush right in both languages: amounts are written left-to-right, so that is the edge
    // on which their decimals (and Arabic text) line up.
    return (
      <dl className={cn('grid grid-cols-[minmax(0,max-content)_auto] justify-between gap-x-4 divide-y divide-line', className)}>
        {items.map((item, index) => (
          <div key={index} className={cn('col-span-2 grid grid-cols-subgrid items-baseline', dense ? 'py-1.5' : 'py-2.5')}>
            <dt className="min-w-0 text-[13px] text-ink-2">{item.label}</dt>
            <dd className="min-w-0 text-sm text-ink ltr:text-end rtl:text-start">{item.value}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <dl className={cn('grid gap-x-6', dense ? 'gap-y-2.5' : 'gap-y-4', KV_GRID[columns], className)}>
      {items.map((item, index) => (
        <div key={index} className="min-w-0">
          <dt className="text-[13px] text-ink-2">{item.label}</dt>
          <dd className={cn('text-sm font-medium text-ink', !dense && 'mt-0.5')}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* --------------------------- Language and theme --------------------------- */

const RAIL_BUTTON =
  'inline-flex h-9 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap text-rail-ink-2 ' +
  'transition-[color,background-color,border-color] hover:bg-rail-raised hover:text-rail-ink focus-visible:outline-rail-ink';

export interface ToggleButtonProps {
  /** `rail` is styled for the dark navigation rail. */
  variant?: 'default' | 'rail';
  className?: string;
}

/** One press switches the interface language. Shows the language it switches to, in that language. */
export function LanguageToggle({ variant = 'default', className }: ToggleButtonProps) {
  const { lang, toggleLang, tr } = useI18n();
  const target = lang === 'ar' ? 'en' : 'ar';
  return (
    <button
      type="button"
      onClick={toggleLang}
      className={cn(variant === 'rail' ? cn(RAIL_BUTTON, 'px-2.5') : cn(buttonClasses({ variant: 'ghost' }), 'px-2.5'), className)}
    >
      <Languages className="size-4 shrink-0" aria-hidden="true" />
      <span lang={target} dir={target === 'ar' ? 'rtl' : 'ltr'}>
        {tr(m.otherLanguage)}
      </span>
    </button>
  );
}

/** Light / dark switch. A toggle button named "Dark mode", pressed while the dark theme is on. */
export function ThemeToggle({ variant = 'default', className }: ToggleButtonProps) {
  const { tr } = useI18n();
  const dark = useSettings((s) => s.theme === 'dark');
  const toggleTheme = useSettings((s) => s.toggleTheme);
  const label = tr(common.darkMode);
  const Icon = dark ? Sun : Moon;
  if (variant === 'rail') {
    return (
      <button type="button" onClick={toggleTheme} aria-pressed={dark} aria-label={label} title={label} className={cn(RAIL_BUTTON, 'size-9 shrink-0', className)}>
        <Icon className="size-[18px]" aria-hidden="true" />
      </button>
    );
  }
  return <IconButton icon={Icon} label={label} aria-pressed={dark} onClick={toggleTheme} className={className} />;
}

/* -------------------------------- LiveClock ------------------------------- */

export interface LiveClockProps {
  /** Default true. */
  showDate?: boolean;
  /** Default false. */
  showSeconds?: boolean;
  /** Date style. Default `weekday` ("Saturday, 12 December 2026"); use `medium` where space is tight. */
  dateVariant?: DateVariant;
  className?: string;
}

/** The current date and time in Oman (Asia/Muscat), ticking every second. */
export function LiveClock({ showDate = true, showSeconds = false, dateVariant = 'weekday', className }: LiveClockProps) {
  const { lang, date, tr } = useI18n();
  const now = useNow(1000);
  const instant = new Date(now);
  const iso = `${instant.toISOString().slice(0, 19)}Z`;
  return (
    <time
      dateTime={iso}
      title={tr(m.omanTime)}
      data-timezone={OMAN_TZ}
      className={cn('inline-flex items-baseline gap-x-2.5 text-[13px] whitespace-nowrap text-ink-3', className)}
    >
      {showDate ? <span>{date(iso, dateVariant)}</span> : null}
      <span className="num font-medium text-ink-2">{formatTime(instant, lang, { seconds: showSeconds })}</span>
    </time>
  );
}

/* ---------------------------------- Brand --------------------------------- */

export interface BrandMarkProps {
  /** Rendered width and height in px. Default 32. */
  size?: number;
  className?: string;
}

/**
 * The company mark — a dhow sail over a gold hull on an obsidian tile. Same drawing
 * as /public/favicon.svg, coloured with the mark tokens. Decorative.
 */
export function BrandMark({ size = 32, className }: BrandMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
    >
      <rect width="64" height="64" rx="12" className="fill-mark-tile" />
      <path d="M14 44c6 6 30 6 36 0l4-10H10z" className="fill-mark-hull" />
      <path d="M32 12v22M32 14l14 18H32z" className="fill-mark-sail stroke-mark-sail" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

export interface CompanyWordmarkProps {
  className?: string;
  /** Short company name and a smaller mark — for the shell rail and top bars. */
  compact?: boolean;
}

/** Brand mark + company name in the current language, set in the display face. */
export function CompanyWordmark({ className, compact = false }: CompanyWordmarkProps) {
  const { L, lang } = useI18n();
  return (
    <span className={cn('inline-flex min-w-0 items-center text-ink', compact ? 'gap-2.5' : 'gap-3', className)}>
      <BrandMark size={compact ? 30 : 40} />
      {/* Arabic keeps its Kufi wordmark; the Latin name is set in the display face, quietly tracked. */}
      <span
        className={cn(
          'min-w-0 truncate',
          lang === 'ar' ? 'font-brand font-medium' : 'font-display font-semibold tracking-[-0.01em]',
          compact ? 'text-[17px]' : 'text-[22px]',
        )}
      >
        {compact ? L(COMPANY, 'shortName') : L(COMPANY)}
      </span>
    </span>
  );
}
