/**
 * Action menu attached to a trigger element.
 *
 * ```tsx
 * <DropdownMenu
 *   label={tr(m.invoiceActions)}
 *   trigger={<IconButton icon={Ellipsis} label={tr(common.actions)} />}
 *   items={[
 *     { id: 'print', label: tr(common.print), icon: Printer, onSelect: print },
 *     { separator: true },
 *     { id: 'void', label: tr(m.void), icon: Ban, tone: 'danger', onSelect: askVoid, hidden: !canVoid },
 *   ]}
 * />
 * ```
 */
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from './cn';
import { OverlayPortal } from './Modal';

export type MenuItem =
  | {
      id: string;
      label: string;
      icon?: LucideIcon;
      onSelect: () => void;
      tone?: 'default' | 'danger';
      disabled?: boolean;
      hidden?: boolean;
      /** Secondary text at the inline end (a shortcut, a count …). */
      hint?: string;
      /** Mirror a directional icon (sign out, back, next) in Arabic. */
      flipIcon?: boolean;
      /** Rendered as `data-testid` on the item. */
      testId?: string;
    }
  | { separator: true; id?: string }
  /** Non-interactive block (who is signed in, a section caption). Arrow keys skip it. */
  | { header: ReactNode; id?: string };

export interface DropdownMenuProps {
  /** A single element (usually a `Button` / `IconButton`); it receives `onClick`, `aria-haspopup` and `aria-expanded`. */
  trigger: ReactElement;
  items: readonly MenuItem[];
  /** Accessible name of the menu. */
  label: string;
  /** Logical edge of the trigger the menu lines up with. */
  align?: 'start' | 'end';
  className?: string;
}

type ActionItem = Extract<MenuItem, { id: string; label: string }>;
type TriggerProps = {
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
};

const isSeparator = (item: MenuItem): item is { separator: true; id?: string } => 'separator' in item;
const isHeader = (item: MenuItem): item is { header: ReactNode; id?: string } => 'header' in item;
const isAction = (item: MenuItem): item is ActionItem => !isSeparator(item) && !isHeader(item);

/** Drop hidden items, then separators that would start, end or double up the list. */
function visibleItems(items: readonly MenuItem[]): MenuItem[] {
  const shown = items.filter((item) => !isAction(item) || !item.hidden);
  return shown.filter((item, index) => {
    if (!isSeparator(item)) return true;
    const previous = shown[index - 1];
    const hasActionAfter = shown.slice(index + 1).some(isAction);
    return previous !== undefined && !isSeparator(previous) && hasActionAfter;
  });
}

/** The items arrow keys and type-ahead can land on. */
const enabledItems = (menu: HTMLElement | null): HTMLButtonElement[] =>
  Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []);

const VIEWPORT_MARGIN = 8;
const TRIGGER_GAP = 4;

export function DropdownMenu({ trigger, items, label, align = 'end', className }: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerEl = useRef<HTMLElement | null>(null);
  const menuEl = useRef<HTMLDivElement | null>(null);
  /** Which item takes focus once the menu has rendered. */
  const focusOnOpen = useRef<'first' | 'last' | 'menu'>('menu');
  const typeahead = useRef({ text: '', at: 0 });
  const menuId = useId();

  const shown = visibleItems(items);

  const openMenu = (element: HTMLElement, focus: 'first' | 'last' | 'menu') => {
    triggerEl.current = element;
    focusOnOpen.current = focus;
    setPosition(null);
    setOpen(true);
  };

  const closeMenu = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerEl.current?.focus({ preventScroll: true });
  }, []);

  const place = useCallback(() => {
    const anchor = triggerEl.current;
    const menu = menuEl.current;
    if (!anchor || !menu) return;
    const rect = anchor.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const rtl = getComputedStyle(anchor).direction === 'rtl';
    // `start` lines up the inline-start edges: left edges in LTR, right edges in RTL.
    const alignLeftEdges = (align === 'start') !== rtl;
    let left = alignLeftEdges ? rect.left : rect.right - width;
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, viewportWidth - width - VIEWPORT_MARGIN));
    let top = rect.bottom + TRIGGER_GAP;
    if (top + height > viewportHeight - VIEWPORT_MARGIN) {
      const above = rect.top - TRIGGER_GAP - height;
      top = above >= VIEWPORT_MARGIN ? above : Math.max(VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN);
    }
    setPosition((current) => (current && current.top === top && current.left === left ? current : { top, left }));
  }, [align]);

  // Measure and place before the first paint …
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  // … then, once it is placed (and therefore visible), move focus into the menu.
  const placed = position !== null;
  useLayoutEffect(() => {
    if (!open || !placed) return;
    const buttons = enabledItems(menuEl.current);
    const target = focusOnOpen.current === 'first' ? buttons[0] : focusOnOpen.current === 'last' ? buttons[buttons.length - 1] : undefined;
    (target ?? menuEl.current)?.focus({ preventScroll: true });
  }, [open, placed]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || menuEl.current?.contains(target) || triggerEl.current?.contains(target)) return;
      setOpen(false);
      // Keyboard users keep their place: if the press landed on nothing focusable, focus returns to the trigger.
      window.setTimeout(() => {
        const active = document.activeElement;
        if (!active || active === document.body) triggerEl.current?.focus({ preventScroll: true });
      }, 0);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  const select = (item: ActionItem) => {
    if (item.disabled) return;
    closeMenu(true);
    item.onSelect();
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = enabledItems(menuEl.current);
    if (buttons.length === 0 && event.key !== 'Escape' && event.key !== 'Tab') return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (next: number) => buttons[(next + buttons.length) % buttons.length]?.focus();

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusAt(index + 1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(index < 0 ? buttons.length - 1 : index - 1);
        return;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        return;
      case 'End':
        event.preventDefault();
        focusAt(buttons.length - 1);
        return;
      case 'Escape':
        // Handled here: an enclosing modal must not close as well.
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        return;
      case 'Tab':
        // Leave the menu; focus continues from the trigger in the normal tab order.
        closeMenu(true);
        return;
      default:
        break;
    }

    // Type-ahead: jump to the next item starting with the typed letters.
    if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      const key = event.key.toLocaleLowerCase();
      const typed = (now - typeahead.current.at > 600 ? '' : typeahead.current.text) + key;
      const ordered = [...buttons.slice(index + 1), ...buttons.slice(0, index + 1)];
      const startingWith = (text: string) => ordered.find((button) => (button.dataset.label ?? '').startsWith(text));
      // Letters typed in quick succession spell a prefix; if nothing starts with it, the last letter starts over.
      const match = startingWith(typed);
      typeahead.current = { text: match ? typed : key, at: now };
      (match ?? startingWith(key))?.focus();
    }
  };

  const triggerProps = trigger.props as TriggerProps;
  const clonedTrigger = cloneElement(trigger as ReactElement<Record<string, unknown>>, {
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    onClick: (event: MouseEvent<HTMLElement>) => {
      triggerProps.onClick?.(event);
      if (event.defaultPrevented) return;
      if (open) closeMenu(false);
      // `detail` is 0 when the click comes from Enter / Space: keyboard users land on the first item.
      else openMenu(event.currentTarget, event.detail === 0 ? 'first' : 'menu');
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      triggerProps.onKeyDown?.(event);
      if (event.defaultPrevented || open) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openMenu(event.currentTarget, event.key === 'ArrowDown' ? 'first' : 'last');
      }
    },
  });

  return (
    <>
      {clonedTrigger}
      {open ? (
        <OverlayPortal floating>
          <div
            ref={menuEl}
            id={menuId}
            role="menu"
            aria-label={label}
            aria-orientation="vertical"
            tabIndex={-1}
            onKeyDown={onMenuKeyDown}
            style={{ top: position?.top ?? 0, left: position?.left ?? 0, visibility: position ? 'visible' : 'hidden' }}
            className={cn(
              'scrollbar-thin fixed z-50 max-h-[calc(100dvh-1rem)] min-w-44 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-line bg-raised p-1.5 text-sm text-ink shadow-overlay outline-none transition-[opacity,translate] duration-[220ms] ease-lux starting:-translate-y-1 starting:opacity-0',
              className,
            )}
          >
            {shown.map((item, index) => {
              if (isSeparator(item)) {
                return <div key={item.id ?? `separator-${index}`} role="separator" className="mx-1 my-1 h-px bg-line" />;
              }
              if (isHeader(item)) {
                return (
                  <div key={item.id ?? `header-${index}`} role="presentation" className="px-2.5 py-2 text-ink-2">
                    {item.header}
                  </div>
                );
              }
              const Icon = item.icon;
              const danger = item.tone === 'danger';
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  aria-disabled={item.disabled || undefined}
                  data-label={item.label.toLocaleLowerCase()}
                  data-testid={item.testId}
                  onClick={() => select(item)}
                  onPointerMove={(event) => {
                    if (!item.disabled && document.activeElement !== event.currentTarget) event.currentTarget.focus({ preventScroll: true });
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-start outline-none',
                    item.disabled
                      ? 'cursor-not-allowed text-ink-3'
                      : danger
                        ? 'text-bad focus:bg-bad-soft'
                        : 'text-ink focus:bg-accent-soft focus:text-accent-ink',
                  )}
                >
                  {Icon ? <Icon className={cn('size-4 shrink-0', item.flipIcon && 'rtl-flip')} aria-hidden="true" /> : null}
                  <span className="min-w-0 flex-1">{item.label}</span>
                  {item.hint ? <span className="ps-4 text-xs text-ink-3">{item.hint}</span> : null}
                </button>
              );
            })}
          </div>
        </OverlayPortal>
      ) : null}
    </>
  );
}
