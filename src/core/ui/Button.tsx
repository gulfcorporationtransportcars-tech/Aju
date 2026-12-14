/**
 * Buttons: `Button`, `IconButton` (square, icon only) and `LinkButton`
 * (a react-router link that looks like a button).
 */
import { forwardRef, type ButtonHTMLAttributes, type MouseEventHandler, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LoaderCircle, type LucideIcon } from 'lucide-react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
/** Heights: `sm` 32px, `md` 42px, `lg` 48px, `touch` 56px (POS / KDS). */
export type ButtonSize = 'sm' | 'md' | 'lg' | 'touch';

const BASE =
  'relative inline-flex items-center justify-center gap-2 rounded-md border font-medium leading-5 whitespace-nowrap select-none ' +
  'transition-[color,background-color,border-color,box-shadow,translate,scale] duration-200 ease-lux ' +
  'not-disabled:active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50';
// Pressed: every variant settles to scale(0.99); primary also drops its hover lift and shows a
// shallow inset shadow.

const VARIANT: Record<ButtonVariant, string> = {
  // Brushed champagne gold with an inset top highlight; it lifts a pixel on hover and settles back, pressed in, on press.
  primary:
    'border-transparent bg-origin-border gold-fill not-disabled:hover:-translate-y-px not-disabled:hover:[background-image:var(--gold-gradient-hover)] ' +
    'not-disabled:hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.28),0_6px_18px_-8px_rgb(197_165_103/0.55)] not-disabled:active:translate-y-0 not-disabled:active:shadow-[inset_0_1px_2px_rgb(0_0_0/0.18)]',
  secondary: 'border-line-strong bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.04)] not-disabled:hover:border-ink-3/50 not-disabled:hover:bg-raised not-disabled:active:bg-sunken',
  outline: 'border-accent/60 bg-transparent text-accent-ink not-disabled:hover:border-accent not-disabled:hover:bg-accent-soft not-disabled:active:bg-accent-soft',
  ghost: 'border-transparent bg-transparent text-ink-2 not-disabled:hover:bg-sunken not-disabled:hover:text-ink not-disabled:active:bg-sunken',
  // Soft at rest so it never reads as the primary action; it fills in on hover / press.
  danger:
    'border-bad/40 bg-bad-soft text-bad not-disabled:hover:border-bad not-disabled:hover:bg-bad not-disabled:hover:text-surface ' +
    'not-disabled:active:border-bad not-disabled:active:bg-bad not-disabled:active:text-surface',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px]',
  md: 'h-[2.625rem] px-4 text-sm',
  lg: 'h-12 px-5 text-[15px]',
  touch: 'h-14 px-6 text-base',
};

const SQUARE: Record<ButtonSize, string> = {
  sm: 'size-8',
  md: 'size-10',
  lg: 'size-12',
  touch: 'size-14',
};

const ICON: Record<ButtonSize, string> = {
  sm: 'size-4',
  md: 'size-4',
  lg: 'size-[18px]',
  touch: 'size-5',
};

const SQUARE_ICON: Record<ButtonSize, string> = {
  sm: 'size-4',
  md: 'size-[18px]',
  lg: 'size-5',
  touch: 'size-6',
};

/** Class string for anything that must look like a button (links, labels for file inputs …). */
export function buttonClasses(opts: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean } = {}): string {
  const { variant = 'secondary', size = 'md', block = false } = opts;
  return cn(BASE, VARIANT[variant], SIZE[size], block && 'flex w-full');
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Default `secondary`. Use one `primary` per view for the main action. */
  variant?: ButtonVariant;
  /** Default `md`. */
  size?: ButtonSize;
  /** Leading icon. */
  icon?: LucideIcon;
  /** Trailing icon. */
  iconEnd?: LucideIcon;
  /** Mirror the icons in RTL (arrows, chevrons). */
  flipIcon?: boolean;
  /** Shows a spinner, disables the button and sets `aria-busy`. */
  loading?: boolean;
  /** Full width. */
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, iconEnd: IconEnd, flipIcon = false, loading = false, block = false, disabled, className, children, type = 'button', ...rest },
  ref,
) {
  const iconClass = cn('shrink-0', ICON[size], flipIcon && 'rtl-flip');
  // With a leading icon the spinner takes its place; without one it is centred over the
  // (transparent) label so the button keeps its width.
  const overlaySpinner = loading && !Icon;
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonClasses({ variant, size, block }), loading && 'disabled:cursor-progress disabled:opacity-80', className)}
      {...rest}
    >
      {overlaySpinner ? (
        <span className="absolute inset-0 grid place-items-center" aria-hidden="true">
          <LoaderCircle className={cn('animate-spin', ICON[size])} />
        </span>
      ) : null}
      {loading && Icon ? (
        <LoaderCircle className={cn('shrink-0 animate-spin', ICON[size])} aria-hidden="true" />
      ) : Icon ? (
        <Icon className={iconClass} aria-hidden="true" />
      ) : null}
      {children != null && children !== false ? <span className={cn('min-w-0', overlaySpinner && 'opacity-0')}>{children}</span> : null}
      {IconEnd ? <IconEnd className={cn(iconClass, overlaySpinner && 'opacity-0')} aria-hidden="true" /> : null}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  /** Accessible name; also shown as the tooltip. */
  label: string;
  /** Default `ghost`. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Mirror the icon in RTL (arrows, chevrons). */
  flipIcon?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, variant = 'ghost', size = 'md', flipIcon = false, className, title, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      {...rest}
      aria-label={label}
      title={title ?? label}
      className={cn(BASE, VARIANT[variant], SQUARE[size], 'shrink-0 p-0', className)}
    >
      <Icon className={cn(SQUARE_ICON[size], flipIcon && 'rtl-flip')} aria-hidden="true" />
    </button>
  );
});

export interface LinkButtonProps {
  to: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  iconEnd?: LucideIcon;
  flipIcon?: boolean;
  block?: boolean;
  className?: string;
  children: ReactNode;
  /** Router location state passed to the destination. */
  state?: unknown;
  target?: string;
  replace?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  'aria-label'?: string;
  /** Rendered as `data-testid`. */
  testId?: string;
}

/** A router `<Link>` styled as a button — for navigation; use `Button` for actions. */
export function LinkButton({
  to,
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  iconEnd: IconEnd,
  flipIcon = false,
  block = false,
  className,
  children,
  state,
  target,
  replace,
  onClick,
  'aria-label': ariaLabel,
  testId,
}: LinkButtonProps) {
  const iconClass = cn('shrink-0', ICON[size], flipIcon && 'rtl-flip');
  return (
    <Link
      to={to}
      state={state}
      target={target}
      rel={target === '_blank' ? 'noopener noreferrer' : undefined}
      replace={replace}
      onClick={onClick}
      aria-label={ariaLabel}
      data-testid={testId}
      className={cn(buttonClasses({ variant, size, block }), className)}
    >
      {Icon ? <Icon className={iconClass} aria-hidden="true" /> : null}
      <span className="min-w-0">{children}</span>
      {IconEnd ? <IconEnd className={iconClass} aria-hidden="true" /> : null}
    </Link>
  );
}
