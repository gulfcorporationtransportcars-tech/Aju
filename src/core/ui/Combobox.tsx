/**
 * Searchable single-select for long lists (SKUs, customers, vehicles).
 *
 * ```tsx
 * <Field label={tr(m.item)}>
 *   <Combobox
 *     options={items.map((i) => ({ value: i.id, label: L(i), hint: i.sku }))}
 *     value={itemId}
 *     onChange={setItemId}
 *     placeholder={tr(m.chooseItem)}
 *     clearable
 *   />
 * </Field>
 * ```
 *
 * Typing filters on label and hint (case-insensitive, Arabic-friendly). The
 * field shows the selected label when closed; text that was typed but not
 * chosen is discarded on blur.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { cn } from './cn';
import { normalizeSearchText } from './DataTable';
import { ADORNMENT_BUTTON, Input, useFieldControl } from './form';
import { OverlayPortal } from './Modal';

const m = defineMessages({
  more: { en: 'Showing {shown} of {total}. Type to narrow the list.', ar: 'يُعرض {shown} من {total}. اكتب لتضييق القائمة.' },
  toggle: { en: 'Show options', ar: 'عرض الخيارات' },
});

export interface ComboOption {
  value: string;
  label: string;
  /** Secondary text (code, SKU, phone) — shown beside the label and searched too. */
  hint?: string;
  disabled?: boolean;
}

export interface ComboboxProps {
  options: readonly ComboOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
  /** Shown when nothing matches; defaults to "No results". */
  emptyText?: string;
  /** Adds a clear button; emptying the text also clears the value. */
  clearable?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
  inputSize?: 'md' | 'lg' | 'touch';
}

/** At most this many options are rendered; the user narrows the rest by typing. */
const MAX_RENDERED = 50;
/** Tallest the popup gets, list and note together. */
const POPUP_MAX_HEIGHT = 320;
const POPUP_GAP = 4;
const VIEWPORT_MARGIN = 8;

interface PopupPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

export function Combobox({
  options,
  value,
  onChange,
  placeholder,
  emptyText,
  clearable = false,
  disabled = false,
  invalid,
  id,
  className,
  'aria-label': ariaLabel,
  inputSize = 'md',
}: ComboboxProps) {
  const { tr } = useI18n();
  const field = useFieldControl();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  /** Text being typed; `null` while the field simply shows the selected label. */
  const [query, setQuery] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<PopupPosition | null>(null);

  const selected = useMemo(() => options.find((option) => option.value === value) ?? null, [options, value]);
  const searchable = useMemo(
    () => options.map((option) => ({ option, text: normalizeSearchText(`${option.label} ${option.hint ?? ''}`) })),
    [options],
  );

  /** Options matching the typed text, and the slice of them that is rendered. */
  const filterFor = useCallback(
    (text: string | null): { total: number; shown: ComboOption[] } => {
      const terms = text ? normalizeSearchText(text).split(' ').filter(Boolean) : [];
      if (terms.length === 0) {
        const head = options.slice(0, MAX_RENDERED);
        // Keep the current selection visible even when it lies beyond the rendered slice.
        const shown = selected && !head.includes(selected) ? [selected, ...head.slice(0, MAX_RENDERED - 1)] : head;
        return { total: options.length, shown };
      }
      const matches = searchable.filter((entry) => terms.every((term) => entry.text.includes(term)));
      // Options that start with what was typed come first; the rest keep their given order.
      const typed = terms.join(' ');
      const leading = matches.filter((entry) => entry.text.startsWith(typed));
      const ranked = leading.length > 0 && leading.length < matches.length ? [...leading, ...matches.filter((entry) => !entry.text.startsWith(typed))] : matches;
      return { total: ranked.length, shown: ranked.slice(0, MAX_RENDERED).map((entry) => entry.option) };
    },
    [options, searchable, selected],
  );

  const { total, shown } = useMemo(() => filterFor(query), [filterFor, query]);
  const active = open && activeIndex >= 0 && activeIndex < shown.length && !shown[activeIndex]!.disabled ? activeIndex : -1;
  const optionId = (index: number) => `${listId}-option-${index}`;

  const firstEnabled = (list: readonly ComboOption[]) => list.findIndex((option) => !option.disabled);
  const stepEnabled = (from: number, delta: 1 | -1): number => {
    if (shown.length === 0) return -1;
    for (let step = 1; step <= shown.length; step++) {
      const index = (from + delta * step + shown.length * step) % shown.length;
      if (!shown[index]!.disabled) return index;
    }
    return -1;
  };

  const openList = (startAt: 'selected' | 'first' | 'last') => {
    const list = filterFor(query).shown;
    const selectedIndex = selected ? list.indexOf(selected) : -1;
    let index = selectedIndex;
    if (index < 0 && startAt === 'first') index = firstEnabled(list);
    if (index < 0 && startAt === 'last') index = list.length - 1 - firstEnabled([...list].reverse());
    setActiveIndex(index >= list.length ? -1 : index);
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    setQuery(null);
    setActiveIndex(-1);
    setPosition(null);
  };

  const commit = (option: ComboOption) => {
    if (option.disabled) return;
    close();
    if (option.value !== value) onChange(option.value);
  };

  const clear = () => {
    close();
    if (value !== null) onChange(null);
    // The clear button disappears with the value; keep the keyboard user in the field.
    inputRef.current?.focus();
  };

  const place = useCallback(() => {
    const anchor = inputRef.current?.parentElement ?? inputRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 192), viewportWidth - VIEWPORT_MARGIN * 2);
    const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.left, viewportWidth - width - VIEWPORT_MARGIN));
    const below = viewportHeight - rect.bottom - POPUP_GAP - VIEWPORT_MARGIN;
    const above = rect.top - POPUP_GAP - VIEWPORT_MARGIN;
    // Open upwards only when there is little room below and clearly more above.
    const next: PopupPosition =
      below < 160 && above > below
        ? { left, width, bottom: viewportHeight - rect.top + POPUP_GAP, maxHeight: Math.max(96, Math.min(POPUP_MAX_HEIGHT, above)) }
        : { left, width, top: rect.bottom + POPUP_GAP, maxHeight: Math.max(96, Math.min(POPUP_MAX_HEIGHT, below)) };
    setPosition((current) =>
      current &&
      current.left === next.left &&
      current.width === next.width &&
      current.top === next.top &&
      current.bottom === next.bottom &&
      current.maxHeight === next.maxHeight
        ? current
        : next,
    );
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  // Keep the highlighted option inside the scrolling list.
  useEffect(() => {
    const list = listRef.current;
    const element = active >= 0 ? list?.querySelector<HTMLElement>('[data-active="true"]') : null;
    if (!list || !element) return;
    const top = element.offsetTop;
    const bottom = top + element.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [active, position]);

  const onType = (text: string) => {
    setQuery(text);
    setActiveIndex(text.trim() === '' ? -1 : firstEnabled(filterFor(text).shown));
    setOpen(true);
  };

  const onBlur = () => {
    if (query !== null) {
      const typed = normalizeSearchText(query);
      if (typed === '') {
        if (clearable && value !== null) onChange(null);
      } else {
        // Text that names exactly one option counts as choosing it.
        const exact = options.filter((option) => !option.disabled && normalizeSearchText(option.label) === typed);
        if (exact.length === 1 && exact[0]!.value !== value) onChange(exact[0]!.value);
      }
    }
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!open) openList('first');
        else setActiveIndex(stepEnabled(active, 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (!open) openList('last');
        else setActiveIndex(stepEnabled(active < 0 ? 0 : active, -1));
        break;
      case 'Enter':
        // With the list closed Enter belongs to the form; with it open it never submits.
        if (!open) return;
        event.preventDefault();
        if (active >= 0) commit(shown[active]!);
        else if (clearable && query !== null && query.trim() === '') clear();
        break;
      case 'Escape':
        if (!open) return;
        // Handled here: an enclosing modal must not close as well.
        event.preventDefault();
        event.stopPropagation();
        close();
        break;
      default:
        break;
    }
  };

  const touch = inputSize === 'touch';
  const iconSize = inputSize === 'md' ? 'size-4' : 'size-5';
  // The buttons sit side by side, so the box's end padding is evened out once, on their wrapper.
  const adornmentButton = cn(
    'grid shrink-0 place-items-center rounded-md text-ink-3 transition-colors not-disabled:hover:bg-sunken not-disabled:hover:text-ink',
    ADORNMENT_BUTTON[inputSize],
    'me-0',
  );

  // The height limit is on the whole popup, so the "showing n of m" note never falls off the screen.
  const popupStyle: CSSProperties = position
    ? { left: position.left, width: position.width, top: position.top, bottom: position.bottom, maxHeight: position.maxHeight }
    : { left: 0, top: 0, maxHeight: POPUP_MAX_HEIGHT, visibility: 'hidden' };

  return (
    <>
      <Input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? optionId(active) : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        id={id}
        invalid={invalid}
        disabled={disabled}
        inputSize={inputSize}
        className={className}
        placeholder={placeholder}
        value={query ?? selected?.label ?? ''}
        onChange={(event) => onType(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        onFocus={(event) => event.target.select()}
        onClick={() => {
          if (!open) openList('selected');
        }}
        trailing={
          <span className={cn('flex items-center gap-0.5', touch ? '-me-3' : '-me-1')}>
            {clearable && value !== null && !disabled ? (
              <button type="button" aria-label={tr(common.clear)} title={tr(common.clear)} onClick={clear} className={adornmentButton}>
                <X className={iconSize} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              title={tr(m.toggle)}
              disabled={disabled}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                inputRef.current?.focus();
                if (open) close();
                else openList('selected');
              }}
              className={adornmentButton}
            >
              <ChevronDown className={cn(iconSize, 'transition-transform duration-150', open && 'rotate-180')} aria-hidden="true" />
            </button>
          </span>
        }
      />
      {open ? (
        <OverlayPortal floating>
          <div
            style={popupStyle}
            // Pressing inside the popup must not take focus away from the input.
            onMouseDown={(event) => event.preventDefault()}
            className="fixed z-50 flex flex-col overflow-hidden rounded-xl border border-line bg-raised text-ink shadow-overlay"
          >
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={field.labelId ? undefined : (ariaLabel ?? placeholder)}
              aria-labelledby={field.labelId}
              className="scrollbar-thin relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
            >
              {shown.length === 0 ? (
                <li role="presentation" className="px-2.5 py-3 text-center text-sm text-ink-2">
                  {emptyText ?? tr(common.noResults)}
                </li>
              ) : (
                shown.map((option, index) => {
                  const isActive = index === active;
                  const isSelected = option.value === value;
                  return (
                    <li
                      key={option.value}
                      id={optionId(index)}
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={option.disabled || undefined}
                      data-active={isActive || undefined}
                      onMouseMove={() => {
                        if (!option.disabled && index !== activeIndex) setActiveIndex(index);
                      }}
                      onClick={() => commit(option)}
                      className={cn(
                        'flex items-center gap-2 rounded-md px-2.5',
                        touch ? 'min-h-12 py-2.5 text-base' : 'min-h-9 py-1.5 text-sm',
                        option.disabled ? 'cursor-not-allowed text-ink-3' : 'cursor-pointer',
                        isActive && 'bg-accent-soft text-accent-ink',
                      )}
                    >
                      <span className={cn('min-w-0 flex-1 break-words', isSelected && 'font-medium')}>{option.label}</span>
                      {option.hint ? (
                        <span className={cn('max-w-[45%] shrink-0 truncate text-xs', isActive ? 'text-accent-ink' : 'text-ink-3')}>{option.hint}</span>
                      ) : null}
                      {isSelected ? <Check className="size-4 shrink-0 text-accent-ink" aria-hidden="true" /> : null}
                    </li>
                  );
                })
              )}
            </ul>
            {total > shown.length ? (
              <p className="border-t border-line px-3 py-1.5 text-xs text-ink-2">{tr(m.more, { shown: shown.length, total })}</p>
            ) : null}
          </div>
        </OverlayPortal>
      ) : null}
    </>
  );
}
