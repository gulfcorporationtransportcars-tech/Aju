/**
 * Regression tests for the defects found in the kit review. Each test fails on the
 * code as it was before the fix named in its title.
 */
import '@testing-library/jest-dom/vitest';
import { StrictMode, useRef, useState, type FormEvent } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useClickOutside, useEscapeKey } from '../../lib/hooks';
import { useSettings } from '../../settings';
import { Combobox, type ComboOption } from '../Combobox';
import { DataTable, type Column } from '../DataTable';
import { DateInput, MoneyInput, NumberInput, SearchInput } from '../form';
import { DropdownMenu } from '../DropdownMenu';
import { ConfirmDialog, Drawer, Modal } from '../Modal';
import { SignaturePad } from '../SignaturePad';
import { ToastProvider, useToast } from '../Toast';

beforeEach(() => {
  useSettings.setState({ lang: 'en', theme: 'light' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/* -------------------------------------------------------------------------- */
/* Modal / Drawer: focus restore when the overlay is mounted already open       */
/* -------------------------------------------------------------------------- */

describe('overlays mounted already open (StrictMode)', () => {
  function Host({ kind }: { kind: 'modal' | 'drawer' }) {
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Edit trip
        </button>
        {open && kind === 'modal' ? (
          <Modal open onClose={close} title="Edit trip">
            <input aria-label="Plate" />
          </Modal>
        ) : null}
        {open && kind === 'drawer' ? (
          <Drawer open onClose={close} title="Trip">
            <input aria-label="Plate" />
          </Drawer>
        ) : null}
      </>
    );
  }

  it.each(['modal', 'drawer'] as const)('a conditionally rendered %s returns focus to its trigger on Escape', async (kind) => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Host kind={kind} />
      </StrictMode>,
    );
    const trigger = screen.getByRole('button', { name: 'Edit trip' });
    await user.click(trigger);
    expect(screen.getByLabelText('Plate')).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('still restores focus after being opened a second time', async () => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Host kind="modal" />
      </StrictMode>,
    );
    const trigger = screen.getByRole('button', { name: 'Edit trip' });
    for (let round = 0; round < 2; round++) {
      await user.click(trigger);
      await user.click(screen.getByRole('button', { name: 'Close' }));
      expect(trigger).toHaveFocus();
    }
  });
});

/* -------------------------------------------------------------------------- */
/* DataTable: events from portals rendered inside a row                         */
/* -------------------------------------------------------------------------- */

interface Row {
  id: string;
  name: string;
}

const ROWS: Row[] = [
  { id: 'a', name: 'Sur Trading Est.' },
  { id: 'b', name: 'Nizwa Modern Warehouses' },
];

const ITEM_OPTIONS: ComboOption[] = [
  { value: 'cement', label: 'Cement' },
  { value: 'rebar', label: 'Steel rebar' },
];

describe('DataTable row click and overlays rendered inside a cell', () => {
  function RowActions({ row, onVoid }: { row: Row; onVoid: () => void }) {
    const [confirming, setConfirming] = useState(false);
    const [item, setItem] = useState<string | null>(null);
    return (
      <>
        <button type="button" onClick={() => setConfirming(true)}>{`Void ${row.id}`}</button>
        <Combobox aria-label={`Item ${row.id}`} options={ITEM_OPTIONS} value={item} onChange={setItem} />
        <ConfirmDialog
          open={confirming}
          title="Void this invoice?"
          message="This cannot be undone."
          tone="danger"
          onConfirm={() => {
            setConfirming(false);
            onVoid();
          }}
          onCancel={() => setConfirming(false)}
        />
      </>
    );
  }

  function setup() {
    const onRowClick = vi.fn();
    const onVoid = vi.fn();
    const columns: Column<Row>[] = [
      { key: 'name', header: 'Customer', cell: (row) => row.name },
      { key: 'actions', header: 'Actions', cell: (row) => <RowActions row={row} onVoid={onVoid} /> },
    ];
    render(<DataTable columns={columns} rows={ROWS} rowKey={(row) => row.id} onRowClick={onRowClick} />);
    return { onRowClick, onVoid };
  }

  it('ignores clicks inside a dialog that a cell renders (text, buttons and backdrop)', async () => {
    const user = userEvent.setup();
    const { onRowClick, onVoid } = setup();

    await user.click(screen.getByRole('button', { name: 'Void a' }));
    const dialog = screen.getByRole('dialog', { name: 'Void this invoice?' });
    await user.click(within(dialog).getByText('This cannot be undone.'));
    await user.click(within(dialog).getByText('Void this invoice?'));
    expect(onRowClick).not.toHaveBeenCalled();

    await user.click(document.querySelector('[data-overlay-backdrop]') as HTMLElement);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onRowClick).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Void a' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onVoid).toHaveBeenCalledTimes(1);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('ignores a click on a combobox option that a cell renders', async () => {
    const user = userEvent.setup();
    const { onRowClick } = setup();
    await user.click(screen.getByRole('combobox', { name: 'Item a' }));
    await user.click(screen.getByRole('option', { name: 'Steel rebar' }));
    expect(screen.getByRole('combobox', { name: 'Item a' })).toHaveValue('Steel rebar');
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('still opens the row from a click on its own cells', async () => {
    const user = userEvent.setup();
    const { onRowClick } = setup();
    await user.click(screen.getByText('Nizwa Modern Warehouses'));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick).toHaveBeenCalledWith(ROWS[1]);
  });
});

/* -------------------------------------------------------------------------- */
/* MoneyInput / NumberInput                                                    */
/* -------------------------------------------------------------------------- */

describe('MoneyInput and NumberInput typing', () => {
  function MoneyHost({ min, max, onValue }: { min?: number; max?: number; onValue: (value: number | null) => void }) {
    const [value, setValue] = useState<number | null>(null);
    return (
      <MoneyInput
        aria-label="Amount"
        value={value}
        min={min}
        max={max}
        onChange={(next) => {
          setValue(next);
          onValue(next);
        }}
      />
    );
  }

  function NumberHost({ onValue }: { onValue: (value: number | null) => void }) {
    const [value, setValue] = useState<number | null>(null);
    return (
      <NumberInput
        aria-label="Quantity"
        value={value}
        min={1}
        max={10}
        onChange={(next) => {
          setValue(next);
          onValue(next);
        }}
      />
    );
  }

  it('shows the clamped amount when Enter submits without a blur', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<MoneyHost max={100_000} onValue={onValue} />);
    const input = screen.getByLabelText('Amount');
    await user.type(input, '150');
    expect(onValue).toHaveBeenLastCalledWith(100_000);
    expect(input).toHaveValue('150');
    await user.keyboard('{Enter}');
    expect(input).toHaveValue('100.000');
    expect(input).toHaveFocus();
  });

  it('keeps unparseable text on Enter so it can be corrected', async () => {
    const user = userEvent.setup();
    render(<MoneyHost onValue={() => {}} />);
    const input = screen.getByLabelText('Amount');
    await user.type(input, '12.5555{Enter}');
    expect(input).toHaveValue('12.5555');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('accepts Persian / Urdu digits', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<MoneyHost onValue={onValue} />);
    const input = screen.getByLabelText('Amount');
    await user.click(input);
    await user.paste('۱۲٫۵');
    expect(onValue).toHaveBeenLastCalledWith(12_500);
    expect(input).not.toHaveAttribute('aria-invalid');
    await user.tab();
    expect(input).toHaveValue('12.500');
  });

  it.each([
    ['OMR 1,234.500', 1_234_500],
    ['omr1.25', 1_250],
    ['RO 12.500', 12_500],
    ['R.O. 12.500', 12_500],
    ['12.500 ر.ع.', 12_500],
    ['12.500 ر.ع', 12_500],
    ['١٢٫٥ ريال عماني', 12_500],
    ['‏12.500 ر.ع.‏', 12_500],
  ])('accepts an amount pasted with its currency label: %s', async (text, expected) => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<MoneyHost onValue={onValue} />);
    await user.click(screen.getByLabelText('Amount'));
    await user.paste(text);
    expect(onValue).toHaveBeenLastCalledWith(expected);
    expect(screen.getByLabelText('Amount')).not.toHaveAttribute('aria-invalid');
  });

  it('reads the typographic minus as a minus sign', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<MoneyHost min={-50_000} onValue={onValue} />);
    await user.click(screen.getByLabelText('Amount'));
    await user.paste('−5.250');
    expect(onValue).toHaveBeenLastCalledWith(-5_250);
  });

  it('still rejects text that is not an amount', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<MoneyHost onValue={onValue} />);
    const input = screen.getByLabelText('Amount');
    await user.click(input);
    await user.paste('OMR');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await user.clear(input);
    await user.paste('USD 12.5');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(onValue).not.toHaveBeenCalledWith(12_500);
  });

  it('NumberInput shows the clamped number on Enter and reads Persian / Urdu digits', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<NumberHost onValue={onValue} />);
    const input = screen.getByLabelText('Quantity');
    await user.type(input, '25');
    expect(onValue).toHaveBeenLastCalledWith(10);
    await user.keyboard('{Enter}');
    expect(input).toHaveValue('10');

    await user.clear(input);
    await user.paste('۷');
    expect(onValue).toHaveBeenLastCalledWith(7);
  });
});

/* -------------------------------------------------------------------------- */
/* Combobox                                                                    */
/* -------------------------------------------------------------------------- */

describe('Combobox', () => {
  function ComboHost({ initial = null, onSubmit }: { initial?: string | null; onSubmit?: () => void }) {
    const [value, setValue] = useState<string | null>(initial);
    const submit = (event: FormEvent) => {
      event.preventDefault();
      onSubmit?.();
    };
    return (
      <form onSubmit={submit}>
        <Combobox aria-label="Item" options={ITEM_OPTIONS} value={value} onChange={setValue} clearable />
        <button type="submit">Save</button>
      </form>
    );
  }

  it('keeps focus in the field after the clear button removes itself', async () => {
    const user = userEvent.setup();
    render(<ComboHost initial="cement" />);
    const input = screen.getByRole('combobox', { name: 'Item' });
    expect(input).toHaveValue('Cement');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(input).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it('never submits the form with Enter while the list is open', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ComboHost onSubmit={onSubmit} />);
    const input = screen.getByRole('combobox', { name: 'Item' });

    // Typed text that matches nothing: the list is open with no highlighted option.
    await user.type(input, 'zzz');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();

    // With the list closed Enter belongs to the form again.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('limits the height of the whole popup, so the "showing n of m" note stays on screen', async () => {
    const user = userEvent.setup();
    const many: ComboOption[] = Array.from({ length: 200 }, (_, index) => ({ value: `sku-${index}`, label: `Item ${index}` }));
    render(<Combobox aria-label="Item" options={many} value={null} onChange={() => {}} />);
    await user.click(screen.getByRole('combobox', { name: 'Item' }));
    const listbox = screen.getByRole('listbox');
    const popup = listbox.parentElement as HTMLElement;
    expect(within(popup).getByText(/Showing 50 of 200/)).toBeInTheDocument();
    expect(popup.style.maxHeight).not.toBe('');
    expect(listbox.style.maxHeight).toBe('');
  });
});

/* -------------------------------------------------------------------------- */
/* SignaturePad                                                                */
/* -------------------------------------------------------------------------- */

describe('SignaturePad saved value', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  /** jsdom has no canvas, image decoding or layout: stand-ins that record what the pad draws. */
  function mockCanvas(size: { width: number; height: number }) {
    const context = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      setTransform: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.width);
    vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.height);

    class FakeImage {
      onload: (() => void) | null = null;
      width = 300;
      height = 120;
      set src(_value: string) {
        window.setTimeout(() => this.onload?.(), 0);
      }
    }
    vi.stubGlobal('Image', FakeImage);

    const resizeCallbacks: (() => void)[] = [];
    class FakeResizeObserver {
      constructor(callback: () => void) {
        resizeCallbacks.push(callback);
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);

    return { context, resize: () => act(() => resizeCallbacks.forEach((callback) => callback())) };
  }

  const loadImages = () => act(async () => void (await new Promise((resolve) => window.setTimeout(resolve, 10))));

  it('draws the saved signature on mount under StrictMode', async () => {
    const { context } = mockCanvas({ width: 300, height: 160 });
    render(
      <StrictMode>
        <SignaturePad label="Receiver signature" value={PNG} onChange={() => {}} />
      </StrictMode>,
    );
    await loadImages();
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('img', { name: 'Receiver signature' })).toHaveAttribute('data-signed', 'true');
  });

  it('draws a saved signature once a pad that was hidden gets a size', async () => {
    const size = { width: 0, height: 0 };
    const { context, resize } = mockCanvas(size);
    render(<SignaturePad value={PNG} onChange={() => {}} />);
    await loadImages();
    expect(context.drawImage).not.toHaveBeenCalled();

    size.width = 300;
    size.height = 160;
    resize();
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    resize();
    expect(context.drawImage).toHaveBeenCalledTimes(1);
  });

  it('wipes the pad when the value is cleared from outside', async () => {
    const { context } = mockCanvas({ width: 300, height: 160 });
    const { rerender } = render(<SignaturePad value={PNG} onChange={() => {}} />);
    await loadImages();
    context.fillRect.mockClear();
    rerender(<SignaturePad value={null} onChange={() => {}} />);
    expect(context.fillRect).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
  });
});

/* -------------------------------------------------------------------------- */
/* Toasts                                                                      */
/* -------------------------------------------------------------------------- */

describe('Toast stack under the pointer', () => {
  function Buttons() {
    const toast = useToast();
    return (
      <>
        <button type="button" onClick={() => toast.success('Waybill created')}>
          success
        </button>
        <button type="button" onClick={() => toast.error('Not enough stock')}>
          error
        </button>
      </>
    );
  }

  it('keeps every toast while the pointer rests on the stack, then lets them go', () => {
    vi.useFakeTimers();
    let hovered = true;
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':hover' ? hovered && this.getAttribute('role') === 'region' : matches.call(this, selector);
    });
    render(
      <ToastProvider>
        <Buttons />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'success' }));
    fireEvent.click(screen.getByRole('button', { name: 'error' }));

    act(() => void vi.advanceTimersByTime(30_000));
    expect(screen.getByText('Waybill created')).toBeInTheDocument();
    expect(screen.getByText('Not enough stock')).toBeInTheDocument();

    hovered = false;
    act(() => void vi.advanceTimersByTime(600));
    expect(screen.queryByText('Waybill created')).not.toBeInTheDocument();
    expect(screen.queryByText('Not enough stock')).not.toBeInTheDocument();
  });
});

/* -------------------------------------------------------------------------- */
/* Small controls                                                              */
/* -------------------------------------------------------------------------- */

describe('useClickOutside on touch screens', () => {
  it('counts a tap once although the browser follows the touch with a mousedown', () => {
    const handler = vi.fn();
    function Harness() {
      const ref = useRef<HTMLDivElement>(null);
      useClickOutside(ref, handler);
      return (
        <>
          <div ref={ref}>inside</div>
          <button type="button">outside</button>
        </>
      );
    }
    render(<Harness />);
    const outside = screen.getByRole('button', { name: 'outside' });
    fireEvent.touchStart(outside);
    fireEvent.mouseDown(outside);
    expect(handler).toHaveBeenCalledTimes(1);

    // A tap inside followed by its compatibility mousedown is still not an outside press.
    fireEvent.touchStart(screen.getByText('inside'));
    fireEvent.mouseDown(screen.getByText('inside'));
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('useClickOutside and overlays drawn above the element', () => {
  it('does not treat a press inside a menu or a dialog as a press outside', async () => {
    const user = userEvent.setup();
    const onOutside = vi.fn();
    const onSelect = vi.fn();
    function Popover() {
      const ref = useRef<HTMLDivElement>(null);
      const [confirming, setConfirming] = useState(false);
      useClickOutside(ref, onOutside);
      return (
        <>
          <div ref={ref}>
            <DropdownMenu
              label="Filter actions"
              trigger={<button type="button">More</button>}
              items={[
                { id: 'reset', label: 'Reset filters', onSelect },
                { id: 'delete', label: 'Delete view', onSelect: () => setConfirming(true) },
              ]}
            />
            <ConfirmDialog open={confirming} title="Delete this view?" onConfirm={() => setConfirming(false)} onCancel={() => setConfirming(false)} />
          </div>
          <button type="button">elsewhere</button>
        </>
      );
    }
    render(<Popover />);

    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('menuitem', { name: 'Reset filters' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onOutside).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete view' }));
    await user.click(screen.getByText('Delete this view?'));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOutside).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'elsewhere' }));
    expect(onOutside).toHaveBeenCalledTimes(1);
  });
});

describe('useEscapeKey and open overlays', () => {
  it('leaves Escape to an open modal, even when the page hook was mounted first', async () => {
    const user = userEvent.setup();
    const onPageEscape = vi.fn();
    function Page() {
      const [open, setOpen] = useState(false);
      useEscapeKey(onPageEscape);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <Modal open={open} onClose={() => setOpen(false)} title="Edit trip">
            <input aria-label="Plate" />
          </Modal>
        </>
      );
    }
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onPageEscape).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(onPageEscape).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to a control that used it', async () => {
    const user = userEvent.setup();
    const onPageEscape = vi.fn();
    function Page() {
      const [query, setQuery] = useState('rebar');
      useEscapeKey(onPageEscape);
      return <SearchInput value={query} onChange={setQuery} />;
    }
    render(<Page />);
    const search = screen.getByRole('searchbox');
    await user.click(search);
    await user.keyboard('{Escape}');
    expect(search).toHaveValue('');
    expect(onPageEscape).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onPageEscape).toHaveBeenCalledTimes(1);
  });
});

describe('touch-size adornments', () => {
  it('gives the search clear button a 48px target on the touch size only', async () => {
    const { rerender } = render(<SearchInput value="karak" onChange={() => {}} inputSize="touch" />);
    expect(screen.getByRole('button', { name: 'Clear' })).toHaveClass('size-12');
    rerender(<SearchInput value="karak" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Clear' })).toHaveClass('size-6');
  });

  it('gives the combobox clear button a 48px target on the touch size', () => {
    render(<Combobox aria-label="Item" options={ITEM_OPTIONS} value="cement" onChange={() => {}} clearable inputSize="touch" />);
    expect(screen.getByRole('button', { name: 'Clear' })).toHaveClass('size-12');
  });
});

describe('DateInput in the Arabic interface', () => {
  const MIRROR_CLASS = '[&::-webkit-calendar-picker-indicator]:order-first';
  const forceDirection = (direction: string) =>
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ direction }) as CSSStyleDeclaration);

  it('mirrors the field when the browser lays it out left-to-right inside the Arabic page', () => {
    act(() => useSettings.setState({ lang: 'ar' }));
    forceDirection('ltr');
    render(<DateInput aria-label="Due date" value="2027-01-12" onChange={() => {}} />);
    expect(screen.getByLabelText('Due date')).toHaveClass(MIRROR_CLASS);
  });

  it('leaves the field alone when the browser already lays it out right-to-left, and in English', () => {
    act(() => useSettings.setState({ lang: 'ar' }));
    forceDirection('rtl');
    const { unmount } = render(<DateInput aria-label="Due date" value="" onChange={() => {}} />);
    expect(screen.getByLabelText('Due date')).not.toHaveClass(MIRROR_CLASS);
    unmount();

    act(() => useSettings.setState({ lang: 'en' }));
    forceDirection('ltr');
    render(<DateInput aria-label="Due date" value="" onChange={() => {}} />);
    expect(screen.getByLabelText('Due date')).not.toHaveClass(MIRROR_CLASS);
  });
});
