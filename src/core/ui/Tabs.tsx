/**
 * Tab strip. The caller owns the selected id and renders the panel:
 *
 * ```tsx
 * const [tab, setTab] = useState<'open' | 'paid'>('open');
 * <Tabs label={tr(m.invoiceViews)} tabs={[{ id: 'open', label: tr(m.open) }, { id: 'paid', label: tr(m.paid) }]} value={tab} onChange={setTab} />
 * {tab === 'open' ? <OpenInvoices /> : <PaidInvoices />}
 * ```
 */
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { cn } from './cn';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  /** Count or small marker shown after the label. */
  badge?: ReactNode;
  disabled?: boolean;
  /** Rendered as `data-testid` on the tab. */
  testId?: string;
}

export interface TabsProps<T extends string> {
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Accessible name of the tab list. */
  label: string;
  variant?: 'underline' | 'pills';
  /** `touch` gives 48px targets for POS / KDS screens. */
  size?: 'md' | 'touch';
  /** Id of the panel the caller renders, wired to `aria-controls`. */
  panelId?: string;
  className?: string;
}

const HIDE_SCROLLBAR = '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  variant = 'underline',
  size = 'md',
  panelId,
  className,
}: TabsProps<T>) {
  const { isRTL } = useI18n();
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  const enabled = tabs.filter((tab) => !tab.disabled);
  // The selected tab is the single tab stop; fall back to the first enabled tab if the value matches nothing.
  const tabStop = enabled.some((tab) => tab.id === value) ? value : enabled[0]?.id;

  const select = (tab: TabItem<T> | undefined) => {
    if (!tab) return;
    if (tab.id !== value) onChange(tab.id);
    const button = buttons.current.get(tab.id);
    button?.focus();
    if (typeof button?.scrollIntoView === 'function') button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (enabled.length === 0) return;
    const focused = enabled.findIndex((tab) => buttons.current.get(tab.id) === document.activeElement);
    const index = focused >= 0 ? focused : enabled.findIndex((tab) => tab.id === tabStop);
    const forward = isRTL ? 'ArrowLeft' : 'ArrowRight';
    const backward = isRTL ? 'ArrowRight' : 'ArrowLeft';
    let next: number;
    if (event.key === forward) next = (index + 1) % enabled.length;
    else if (event.key === backward) next = (index - 1 + enabled.length) % enabled.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = enabled.length - 1;
    else return;
    event.preventDefault();
    select(enabled[next]);
  };

  const underline = variant === 'underline';

  const list = (
    <div
      role="tablist"
      aria-label={label}
      aria-orientation="horizontal"
      onKeyDown={onKeyDown}
      className={cn(
        'flex max-w-full overflow-x-auto',
        HIDE_SCROLLBAR,
        underline ? '-mb-px gap-1' : 'w-fit gap-1 rounded-lg border border-line bg-sunken p-1',
        !underline && className,
      )}
    >
      {tabs.map((tab) => {
        const selected = tab.id === value;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              if (node) buttons.current.set(tab.id, node);
              else buttons.current.delete(tab.id);
            }}
            type="button"
            role="tab"
            data-testid={tab.testId}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={tab.id === tabStop ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => select(tab)}
            className={cn(
              // `relative`: hidden text inside a tab (a badge's screen-reader label) stays inside the scrolling strip.
              'relative inline-flex shrink-0 items-center justify-center gap-2 font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow] duration-200 ease-lux',
              'focus-visible:outline-offset-[-2px] disabled:opacity-50',
              size === 'touch' ? 'min-h-12 px-4 text-base' : underline ? 'min-h-10 px-3 text-sm' : 'min-h-8 px-3 text-sm',
              underline
                ? cn(
                    'border-b-2',
                    selected ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink enabled:hover:border-line-strong',
                  )
                : cn(
                    'rounded-md border',
                    selected ? 'border-line bg-chip text-ink shadow-raised' : 'border-transparent text-ink-2 enabled:hover:text-ink',
                  ),
            )}
          >
            {Icon ? <Icon className={size === 'touch' ? 'size-5 shrink-0' : 'size-4 shrink-0'} aria-hidden="true" /> : null}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && tab.badge !== false ? (
              typeof tab.badge === 'string' || typeof tab.badge === 'number' ? (
                <span
                  className={cn(
                    'num min-w-5 rounded-full px-1.5 text-center text-xs leading-5',
                    selected ? 'bg-accent-soft text-accent-ink' : 'bg-sunken text-ink-2',
                    !underline && !selected && 'bg-chip',
                  )}
                >
                  {tab.badge}
                </span>
              ) : (
                tab.badge
              )
            ) : null}
          </button>
        );
      })}
    </div>
  );

  // The underline variant sits on a full-width hairline; the scroller overlaps it by one pixel.
  return underline ? <div className={cn('border-b border-line', className)}>{list}</div> : list;
}
