// Matcher types for the sector tsconfigs, which do not include src/test-setup.ts.
import '@testing-library/jest-dom/vitest';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { daysFromToday, formatDate } from '../../date';
import { useClickOutside, useDebouncedValue, useDisclosure, useDocumentTitle, useEscapeKey, useMediaQuery, useNow } from '../../lib/hooks';
import { useSettings } from '../../settings';
import type { Baisa } from '../../types';
import { Badge, ExpiryBadge } from '../Badge';
import { Button, IconButton, LinkButton } from '../Button';
import { Alert, Spinner } from '../feedback';
import {
  BilingualInput,
  Checkbox,
  DateInput,
  DateTimeInput,
  Field,
  Input,
  MoneyInput,
  NumberInput,
  QtyStepper,
  RadioGroup,
  SearchInput,
  SegmentedControl,
  Select,
  Slider,
  Switch,
  Textarea,
  TimeInput,
  formatDayMonthYear,
  parseDateText,
  parseTimeText,
  toPlainNumberText,
} from '../form';
import { Avatar, initialsOf, KeyValue, LanguageToggle, LiveClock, ThemeToggle } from '../misc';
import { Money } from '../Money';
import { PageHeader, Panel } from '../Panel';
import { ProgressBar, StatTile } from '../StatTile';
import { useTouchUi } from '../touch';

const setLang = (lang: 'ar' | 'en') => act(() => useSettings.setState({ lang }));

beforeEach(() => {
  useSettings.setState({ lang: 'en', theme: 'light' });
});

afterEach(() => {
  vi.useRealTimers();
  useSettings.setState({ lang: 'ar', theme: 'light' });
});

/** A MoneyInput wired to state, like a real form. */
function MoneyHarness({ onChange, initial = null, ...props }: { onChange?: (value: Baisa | null) => void; initial?: Baisa | null; min?: Baisa; max?: Baisa }) {
  const [value, setValue] = useState<Baisa | null>(initial);
  return (
    <>
      <MoneyInput
        aria-label="Amount"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
        {...props}
      />
      <button type="button" onClick={() => setValue(99_500)}>
        prefill
      </button>
      <output data-testid="value">{value === null ? 'null' : String(value)}</output>
    </>
  );
}

describe('MoneyInput', () => {
  it('parses typed rials to integer baisa and re-formats to 3 decimals on blur', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MoneyHarness onChange={onChange} />);
    const input = screen.getByLabelText('Amount');

    await user.type(input, '12.5');
    expect(onChange).toHaveBeenLastCalledWith(12_500);
    expect(input).toHaveValue('12.5');

    await user.tab();
    expect(input).toHaveValue('12.500');
    expect(screen.getByTestId('value')).toHaveTextContent('12500');
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('marks unparseable text invalid and reports null', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MoneyHarness onChange={onChange} />);
    const input = screen.getByLabelText('Amount');

    await user.type(input, '12.5');
    await user.type(input, 'x');
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(input).toHaveAttribute('aria-invalid', 'true');

    // The text is left for the user to correct, not silently rewritten.
    await user.tab();
    expect(input).toHaveValue('12.5x');

    await user.clear(input);
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('rejects more than 3 decimals', async () => {
    const user = userEvent.setup();
    render(<MoneyHarness />);
    const input = screen.getByLabelText('Amount');
    await user.type(input, '1.2345');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('value')).toHaveTextContent('null');
  });

  it('accepts Arabic digits and grouping, and groups thousands on blur', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MoneyHarness onChange={onChange} />);
    const input = screen.getByLabelText('Amount');

    await user.type(input, '١٢٣٤٫٥');
    expect(onChange).toHaveBeenLastCalledWith(1_234_500);
    await user.tab();
    expect(input).toHaveValue('1,234.500');
  });

  it('never reports an amount outside min..max (min defaults to 0)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MoneyHarness onChange={onChange} max={50_000} />);
    const input = screen.getByLabelText('Amount');

    await user.type(input, '75');
    expect(onChange).toHaveBeenLastCalledWith(50_000);
    await user.tab();
    expect(input).toHaveValue('50.000');

    await user.clear(input);
    await user.type(input, '-5');
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it('follows a value set from outside', async () => {
    const user = userEvent.setup();
    render(<MoneyHarness initial={1_500} />);
    const input = screen.getByLabelText('Amount');
    expect(input).toHaveValue('1.500');
    await user.click(screen.getByRole('button', { name: 'prefill' }));
    expect(input).toHaveValue('99.500');
  });

  it('shows the currency in the current language and describes the input with it', () => {
    const { unmount } = render(<MoneyHarness />);
    expect(screen.getByText('OMR')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveAccessibleDescription('OMR');
    unmount();

    setLang('ar');
    render(<MoneyHarness />);
    expect(screen.getByText('ر.ع.')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveAttribute('inputmode', 'decimal');
  });
});

function NumberHarness(props: { onChange?: (value: number | null) => void; min?: number; max?: number; step?: number; decimals?: number; initial?: number | null }) {
  const { onChange, initial = null, ...rest } = props;
  const [value, setValue] = useState<number | null>(initial);
  return (
    <NumberInput
      aria-label="Quantity"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
      {...rest}
    />
  );
}

describe('NumberInput', () => {
  it('clamps to min and max', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumberHarness onChange={onChange} min={1} max={10} />);
    const input = screen.getByLabelText('Quantity');

    await user.type(input, '25');
    expect(onChange).toHaveBeenLastCalledWith(10);
    await user.tab();
    expect(input).toHaveValue('10');

    await user.clear(input);
    await user.type(input, '0');
    expect(onChange).toHaveBeenLastCalledWith(1);
    await user.tab();
    expect(input).toHaveValue('1');
  });

  it('rounds to the allowed decimals', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumberHarness onChange={onChange} decimals={2} />);
    const input = screen.getByLabelText('Quantity');
    await user.type(input, '2.456');
    expect(onChange).toHaveBeenLastCalledWith(2.46);
    await user.tab();
    expect(input).toHaveValue('2.46');
  });

  it('reports null for empty or non-numeric text and flags the latter', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumberHarness onChange={onChange} initial={4} />);
    const input = screen.getByLabelText('Quantity');
    expect(input).toHaveValue('4');

    await user.clear(input);
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(input).not.toHaveAttribute('aria-invalid');

    await user.type(input, 'abc');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('steps with the arrow keys inside the limits', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumberHarness onChange={onChange} initial={9.5} step={0.5} max={10} />);
    const input = screen.getByLabelText('Quantity');
    await user.click(input);
    await user.keyboard('{ArrowUp}');
    expect(onChange).toHaveBeenLastCalledWith(10);
    await user.keyboard('{ArrowUp}');
    expect(input).toHaveValue('10');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(onChange).toHaveBeenLastCalledWith(9);
  });
});

describe('Field', () => {
  it('ties the label, hint and error to the control', () => {
    render(
      <Field label="Plate number" hint="As printed on the Mulkiya" error="Enter the plate number" required>
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText(/Plate number/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAccessibleDescription('Enter the plate number As printed on the Mulkiya');

    const error = screen.getByText('Enter the plate number').closest('p');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(error?.id);
  });

  it('leaves a valid control unmarked', () => {
    render(
      <Field label="Customer">
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText('Customer');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-required');
  });

  it('labels every kind of control', () => {
    render(
      <>
        <Field label="Notes" error="Too long">
          <Textarea />
        </Field>
        <Field label="Vehicle type" error="Choose a type">
          <Select value="" onChange={() => undefined} placeholder="Choose" options={[{ value: 'tipper', label: 'Tipper' }]} />
        </Field>
        <Field label="Price" error="Enter the price">
          <MoneyInput value={null} onChange={() => undefined} />
        </Field>
        <Field label="Odometer">
          <NumberInput value={null} onChange={() => undefined} />
        </Field>
        <Field label="Due date" error="Enter the date">
          <DateInput value="" onChange={() => undefined} />
        </Field>
      </>,
    );
    expect(screen.getByLabelText('Notes')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Vehicle type')).toHaveAccessibleDescription('Choose a type');
    expect(screen.getByLabelText('Price')).toHaveAccessibleDescription('OMR Enter the price');
    expect(screen.getByLabelText('Odometer')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Due date')).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByLabelText('Due date')).toHaveAttribute('aria-invalid', 'true');
  });

  it('names group controls with aria-labelledby instead of a dangling <label for>', () => {
    render(
      <>
        <Field label="Ownership" hint="Who holds the Mulkiya">
          <SegmentedControl
            label="Ownership type"
            value="owned"
            onChange={() => undefined}
            options={[
              { value: 'owned', label: 'Owned' },
              { value: 'leased', label: 'Leased' },
            ]}
          />
        </Field>
        <Field label="Bags">
          <QtyStepper label="Cement bags" value={2} onChange={() => undefined} />
        </Field>
      </>,
    );
    const group = screen.getByRole('radiogroup', { name: 'Ownership' });
    expect(group).toHaveAccessibleDescription('Who holds the Mulkiya');
    expect(screen.getByText('Ownership')).not.toHaveAttribute('for');
    expect(screen.getByRole('group', { name: 'Bags' })).toBeInTheDocument();
    expect(screen.getByText('Bags')).not.toHaveAttribute('for');
  });

  it('keeps an explicit id and control-level invalid flag', () => {
    render(
      <Field label="Reference" htmlFor="ref-input">
        <Input invalid aria-describedby="extra" />
      </Field>,
    );
    const input = screen.getByLabelText('Reference');
    expect(input).toHaveAttribute('id', 'ref-input');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'extra');
  });
});

describe('Button', () => {
  it('is a plain button by default and fires onClick', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Record payment</Button>);
    const button = screen.getByRole('button', { name: 'Record payment' });
    expect(button).toHaveAttribute('type', 'button');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('disables itself and reports busy while loading', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save changes
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save changes' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('names an icon button from its label', () => {
    const Icon = () => null;
    render(<IconButton icon={Icon as never} label="Print" />);
    const button = screen.getByRole('button', { name: 'Print' });
    expect(button).toHaveAttribute('title', 'Print');
  });

  it('renders a router link styled as a button', () => {
    render(
      <MemoryRouter>
        <LinkButton to="/logistics/trips" variant="primary">
          Open trips
        </LinkButton>
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'Open trips' });
    expect(link).toHaveAttribute('href', '/logistics/trips');
    expect(link.className).toContain('bg-accent');
  });
});

describe('Switch and Checkbox', () => {
  it('toggles a switch from the control and from its label', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<Switch checked={false} onChange={onChange} label="Available for dispatch" />);
    const control = screen.getByRole('switch', { name: 'Available for dispatch' });
    expect(control).toHaveAttribute('aria-checked', 'false');

    await user.click(control);
    expect(onChange).toHaveBeenLastCalledWith(true);

    rerender(<Switch checked onChange={onChange} label="Available for dispatch" />);
    expect(control).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByText('Available for dispatch'));
    expect(onChange).toHaveBeenLastCalledWith(false);

    control.focus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('toggles a checkbox and respects disabled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<Checkbox checked={false} onChange={onChange} label="GPS tracker installed" />);
    const box = screen.getByRole('checkbox', { name: 'GPS tracker installed' });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(onChange).toHaveBeenLastCalledWith(true);

    rerender(<Checkbox checked onChange={onChange} label="GPS tracker installed" disabled />);
    expect(box).toBeChecked();
    await user.click(box);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

function SegmentedHarness({ onChange }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState<'list' | 'board' | 'map'>('list');
  return (
    <SegmentedControl
      label="View"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
      options={[
        { value: 'list', label: 'List' },
        { value: 'board', label: 'Board' },
        { value: 'map', label: 'Map' },
      ]}
    />
  );
}

describe('SegmentedControl', () => {
  it('is a radio group with a roving tab stop', () => {
    render(<SegmentedHarness />);
    const group = screen.getByRole('radiogroup', { name: 'View' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);
  });

  it('moves the selection with the arrow keys, Home and End', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SegmentedHarness onChange={onChange} />);
    const [list, board, map] = screen.getAllByRole('radio');

    list!.focus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('board');
    expect(board).toHaveFocus();
    expect(board).toHaveAttribute('aria-checked', 'true');

    await user.keyboard('{End}');
    expect(map).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('list');
    expect(list).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('map');
    await user.keyboard('{Home}');
    expect(onChange).toHaveBeenLastCalledWith('list');
  });

  it('mirrors the horizontal arrows in Arabic', async () => {
    setLang('ar');
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SegmentedHarness onChange={onChange} />);
    const [list, board] = screen.getAllByRole('radio');

    list!.focus();
    await user.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('board');
    expect(board).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('list');
  });

  it('selects on click', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SegmentedHarness onChange={onChange} />);
    await user.click(screen.getByRole('radio', { name: 'Map' }));
    expect(onChange).toHaveBeenCalledWith('map');
  });
});

describe('Badge and ExpiryBadge', () => {
  it('pairs status tones with an icon unless told not to', () => {
    const { container, rerender } = render(<Badge tone="good">Paid</Badge>);
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.firstElementChild?.className).toContain('bg-good-soft');

    rerender(
      <Badge tone="good" icon={false}>
        Paid
      </Badge>,
    );
    expect(container.querySelector('svg')).toBeNull();

    rerender(<Badge>Draft</Badge>);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.firstElementChild?.className).toContain('bg-sunken');
  });

  it('maps expiry dates to tones and wording', () => {
    const badgeOf = (text: string | RegExp) => screen.getByText(text).parentElement!;
    render(
      <>
        <ExpiryBadge date={daysFromToday(-3)} />
        <ExpiryBadge date={daysFromToday(5)} />
        <ExpiryBadge date={daysFromToday(20)} />
        <ExpiryBadge date={daysFromToday(200)} />
        <span data-testid="none">
          <ExpiryBadge date={null} />
        </span>
      </>,
    );
    expect(badgeOf('Expired 3 days ago').className).toContain('bg-bad-soft');
    expect(badgeOf('In 5 days').className).toContain('bg-bad-soft');
    expect(badgeOf('In 20 days').className).toContain('bg-warn-soft');
    expect(badgeOf('Valid').className).toContain('bg-good-soft');
    expect(screen.getByTestId('none')).toHaveTextContent('—');
    // every status carries an icon
    expect(document.querySelectorAll('svg')).toHaveLength(4);
  });

  it('honours custom thresholds and speaks Arabic', () => {
    setLang('ar');
    render(
      <>
        <ExpiryBadge date={daysFromToday(45)} warnDays={60} />
        <ExpiryBadge date={daysFromToday(45)} />
      </>,
    );
    expect(screen.getByText('بعد 45 يوماً').parentElement!.className).toContain('bg-warn-soft');
    expect(screen.getByText('ساري').parentElement!.className).toContain('bg-good-soft');
  });
});

describe('Money', () => {
  it('renders exactly 3 decimals in English', () => {
    const { container } = render(<Money value={12_500} />);
    expect(container.firstElementChild).toHaveTextContent('OMR 12.500');
    expect(container.firstElementChild).toHaveClass('num');
  });

  it('renders exactly 3 decimals in Arabic', () => {
    setLang('ar');
    const { container } = render(<Money value={1_234_500} />);
    expect(container.firstElementChild?.textContent).toBe('1,234.500 ر.ع.\u200F');
    // the currency is isolated so its trailing dot stays on the correct side
    expect(container.querySelector('bdi')).toHaveTextContent('ر.ع.');
  });

  it('prints plain amounts without a currency', () => {
    const { container } = render(<Money value={5} plain />);
    expect(container.firstElementChild?.textContent).toBe('0.005');
  });

  it('marks negative amounts unless tone is none', () => {
    const { container, rerender } = render(<Money value={-10_000} strong />);
    expect(container.firstElementChild).toHaveTextContent('OMR -10.000');
    expect(container.firstElementChild).toHaveClass('text-bad', 'font-semibold');
    rerender(<Money value={-10_000} tone="none" />);
    expect(container.firstElementChild).not.toHaveClass('text-bad');
  });
});

describe('StatTile and ProgressBar', () => {
  it('formats numbers and colours the change by whether it is good news', () => {
    render(
      <>
        <StatTile label="Guests today" value={1284} delta={{ pct: 12.4, label: 'vs yesterday' }} />
        <StatTile label="Fuel cost" value="9,120" delta={{ pct: 8.1, goodWhen: 'down' }} />
        <StatTile label="Wastage" value="3%" delta={{ pct: -2, goodWhen: 'down' }} />
      </>,
    );
    expect(screen.getByText('1,284')).toHaveClass('num');
    expect(screen.getByText('+12.4%').parentElement).toHaveClass('text-good');
    expect(screen.getByText('+8.1%').parentElement).toHaveClass('text-bad');
    expect(screen.getByText('-2.0%').parentElement).toHaveClass('text-good');
    expect(screen.getByText('vs yesterday')).toBeInTheDocument();
  });

  it('becomes a link or a button when interactive', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <MemoryRouter>
        <StatTile label="Overdue invoices" value={5} to="/construction/invoices" />
        <StatTile label="Open requisitions" value={7} onClick={onClick} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Overdue invoices' })).toHaveAttribute('href', '/construction/invoices');
    await user.click(screen.getByRole('button', { name: 'Open requisitions' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('clamps the progress value to 0..max', () => {
    const { rerender } = render(<ProgressBar value={150} label="Billed" showValue />);
    const bar = screen.getByRole('progressbar', { name: 'Billed' });
    expect(bar).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText('100%')).toBeInTheDocument();

    rerender(<ProgressBar value={-4} label="Billed" />);
    expect(bar).toHaveAttribute('aria-valuenow', '0');

    rerender(<ProgressBar value={18} max={22} label="Billed" showValue />);
    expect(bar).toHaveAttribute('aria-valuemax', '22');
    expect(bar).toHaveAttribute('aria-valuetext', '82%');
  });
});

describe('other controls', () => {
  it('QtyStepper stays inside its limits', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<QtyStepper label="Karak tea" value={1} onChange={onChange} min={1} max={3} />);
    const decrease = screen.getByRole('button', { name: 'Karak tea: Decrease' });
    const increase = screen.getByRole('button', { name: 'Karak tea: Increase' });
    expect(decrease).toBeDisabled();

    await user.click(increase);
    expect(onChange).toHaveBeenLastCalledWith(2);

    rerender(<QtyStepper label="Karak tea" value={3} onChange={onChange} min={1} max={3} />);
    expect(increase).toBeDisabled();
    await user.click(decrease);
    expect(onChange).toHaveBeenLastCalledWith(2);
    expect(screen.getByRole('group', { name: 'Karak tea' })).toHaveTextContent('3');
  });

  it('SearchInput clears with the button and with Escape', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [query, setQuery] = useState('');
      return <SearchInput value={query} onChange={setQuery} placeholder="Search trips" />;
    }
    render(<Harness />);
    const box = screen.getByRole('searchbox', { name: 'Search trips' });
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();

    await user.type(box, 'sur');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();

    await user.type(box, 'muscat{Escape}');
    expect(box).toHaveValue('');
  });

  it('Select shows a placeholder and reports the chosen value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Select
        aria-label="Payment method"
        value=""
        onChange={onChange}
        placeholder="Choose a method"
        options={[
          { value: 'cash', label: 'Cash' },
          { value: 'cheque', label: 'Cheque', disabled: true },
        ]}
      />,
    );
    const select = screen.getByRole('combobox', { name: 'Payment method' });
    expect(select).toHaveDisplayValue('Choose a method');
    await user.selectOptions(select, 'cash');
    expect(onChange).toHaveBeenCalledWith('cash');
    expect(screen.getByRole('option', { name: 'Cheque' })).toBeDisabled();
  });

  it('BilingualInput collects both languages with the right direction', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<BilingualInput label="Vehicle name" value={{ ar: '', en: 'Actros' }} onChange={onChange} error="Enter both names" required />);
    const arabic = screen.getByLabelText(/Vehicle name \(Arabic\)/);
    const english = screen.getByLabelText(/Vehicle name \(English\)/);
    expect(arabic).toHaveAttribute('dir', 'rtl');
    expect(arabic).toHaveAttribute('lang', 'ar');
    expect(english).toHaveAttribute('dir', 'ltr');
    // only the empty side is flagged, both are described by the error
    expect(arabic).toHaveAttribute('aria-invalid', 'true');
    expect(english).not.toHaveAttribute('aria-invalid');
    expect(english).toHaveAccessibleDescription('Enter both names');

    await user.type(arabic, 'ش');
    expect(onChange).toHaveBeenLastCalledWith({ ar: 'ش', en: 'Actros' });
  });

  it('BilingualInput can collect longer text in two textareas', () => {
    setLang('ar');
    render(<BilingualInput label="الوصف" value={{ ar: 'خرسانة جاهزة', en: 'Ready-mix concrete' }} onChange={() => undefined} multiline hint="يظهر في عرض السعر" />);
    const boxes = screen.getAllByRole('textbox');
    expect(boxes.map((box) => box.tagName)).toEqual(['TEXTAREA', 'TEXTAREA']);
    // the interface language comes first
    expect(boxes[0]).toHaveAttribute('lang', 'ar');
    expect(screen.getByLabelText('الوصف (إنجليزي)')).toHaveValue('Ready-mix concrete');
    expect(boxes[1]).toHaveAccessibleDescription('يظهر في عرض السعر');
    expect(boxes[0]).not.toHaveAttribute('aria-invalid');
  });

  it('DateInput is written day/month/year, reports ISO dates and flags a date out of range', async () => {
    const user = userEvent.setup();
    const seen: string[] = [];
    function Harness() {
      const [value, setValue] = useState<string>('2026-12-13');
      return (
        <DateInput
          aria-label="Due date"
          value={value}
          min="2026-01-01"
          onChange={(next) => {
            seen.push(next);
            setValue(next);
          }}
        />
      );
    }
    render(<Harness />);
    const input = screen.getByLabelText('Due date');
    expect(input).toHaveValue('13/12/2026');
    await user.clear(input);
    await user.type(input, '31/12/2026');
    expect(seen[seen.length - 1]).toBe('2026-12-31');
    await user.clear(input);
    await user.type(input, '١٥-٠١-٢٧');
    expect(seen[seen.length - 1]).toBe('2027-01-15');
    await user.tab();
    expect(input).toHaveValue('15/01/2027');
    await user.clear(input);
    await user.type(input, '31/02/2026');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(seen[seen.length - 1]).toBe('');
    await user.clear(input);
    await user.type(input, '2025-06-01');
    expect(seen[seen.length - 1]).toBe('2025-06-01');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    // The browser's calendar sits behind the button and reports through the same value.
    const picker = document.querySelector('input[type="date"]') as HTMLInputElement;
    expect(picker).toHaveAttribute('aria-hidden', 'true');
    fireEvent.change(picker, { target: { value: '2026-03-05' } });
    expect(seen[seen.length - 1]).toBe('2026-03-05');
    expect(input).toHaveValue('05/03/2026');
    expect(screen.getByRole('button', { name: 'Choose from the calendar' })).toBeInTheDocument();
  });

  it('parseDateText reads day first, and ISO', () => {
    expect(parseDateText('13/12/2026')).toBe('2026-12-13');
    expect(parseDateText('1.2.26')).toBe('2026-02-01');
    expect(parseDateText('13122026')).toBe('2026-12-13');
    expect(parseDateText('2026-12-13')).toBe('2026-12-13');
    expect(parseDateText('29/02/2027')).toBeNull();
    expect(parseDateText('12/13/2026')).toBeNull();
    expect(formatDayMonthYear('2026-01-05')).toBe('05/01/2026');
  });
});

describe('feedback and layout', () => {
  it('uses role alert only for the bad tone', () => {
    render(
      <>
        <Alert tone="bad" title="Payment not recorded" />
        <Alert tone="warn" title="Insurance expires soon" />
      </>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Payment not recorded');
    expect(screen.getByRole('status')).toHaveTextContent('Insurance expires soon');
  });

  it('names the spinner in the current language', () => {
    const { unmount } = render(<Spinner />);
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
    unmount();
    setLang('ar');
    render(<Spinner />);
    expect(screen.getByRole('status', { name: 'جارٍ التحميل…' })).toBeInTheDocument();
  });

  it('Panel renders a header only when it has one', () => {
    const { container, rerender } = render(<Panel>Body</Panel>);
    expect(container.querySelector('header')).toBeNull();
    rerender(
      <Panel title="Trips" actions={<button type="button">Add</button>} id="trips">
        Body
      </Panel>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Trips' })).toBeInTheDocument();
    expect(container.querySelector('section')).toHaveAttribute('id', 'trips');
  });

  it('PageHeader shows the title, back link and actions', () => {
    render(
      <MemoryRouter>
        <PageHeader title="Trip WB-2026-00042" back={{ to: '/logistics/trips', label: 'Trips' }} actions={<button type="button">Print</button>} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Trip WB-2026-00042' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Trips' })).toHaveAttribute('href', '/logistics/trips');
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
  });

  it('KeyValue is a description list', () => {
    const { container } = render(<KeyValue items={[{ label: 'Driver', value: 'Salim' }]} />);
    expect(container.querySelector('dl dt')).toHaveTextContent('Driver');
    expect(container.querySelector('dl dd')).toHaveTextContent('Salim');
  });
});

describe('misc', () => {
  it('builds initials for Arabic and Latin names', () => {
    expect(initialsOf('Salim bin Hamad Al Harthy')).toBe('SH');
    expect(initialsOf('Fatma bint Ali Al-Balushi')).toBe('FB');
    expect(initialsOf('rajesh')).toBe('R');
    expect(initialsOf('سالم بن حمد الحارثي')).toBe('س‌ح');
    expect(initialsOf('خالد')).toBe('خ');
    expect(initialsOf('   ')).toBe('');
    render(<Avatar name="Khalid Al Maamari" />);
    expect(screen.getByRole('img', { name: 'Khalid Al Maamari' })).toHaveTextContent('KM');
  });

  it('LanguageToggle offers the other language and switches instantly', async () => {
    const user = userEvent.setup();
    render(<LanguageToggle />);
    const toArabic = screen.getByRole('button', { name: 'العربية' });
    expect(within(toArabic).getByText('العربية')).toHaveAttribute('lang', 'ar');
    await user.click(toArabic);
    expect(useSettings.getState().lang).toBe('ar');
    expect(within(screen.getByRole('button', { name: 'English' })).getByText('English')).toHaveAttribute('lang', 'en');
  });

  it('ThemeToggle is a pressed-state button', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ThemeToggle />
        <ThemeToggle variant="rail" />
      </>,
    );
    const [toggle, rail] = screen.getAllByRole('button', { name: 'Dark mode' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle!);
    expect(useSettings.getState().theme).toBe('dark');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(rail).toHaveAttribute('aria-pressed', 'true');
  });

  it('LiveClock shows Oman time and ticks', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T21:30:00Z')); // 01:30 on 13 Dec in Oman
    const { container } = render(<LiveClock showSeconds dateVariant="medium" />);
    const time = container.querySelector('time')!;
    expect(time).toHaveAttribute('datetime', '2026-12-12T21:30:00Z');
    expect(time).toHaveTextContent('13 Dec 2026');
    expect(time).toHaveTextContent('01:30:00');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(time).toHaveTextContent('01:30:02');
  });
});

describe('hooks', () => {
  it('useDisclosure opens, closes and toggles with stable callbacks', () => {
    const { result } = renderHook(() => useDisclosure());
    const { show, hide, toggle } = result.current;
    expect(result.current.open).toBe(false);
    act(() => show());
    expect(result.current.open).toBe(true);
    act(() => toggle());
    expect(result.current.open).toBe(false);
    act(() => toggle());
    act(() => hide());
    expect(result.current.open).toBe(false);
    expect(result.current.show).toBe(show);
    expect(result.current.hide).toBe(hide);
    expect(result.current.toggle).toBe(toggle);
  });

  it('useDebouncedValue waits for the value to settle', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 300), { initialProps: { value: 'a' } });
    rerender({ value: 'ab' });
    rerender({ value: 'abc' });
    expect(result.current).toBe('a');
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(result.current).toBe('a');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe('abc');
  });

  it('useNow re-renders on its interval and cleans up', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T08:00:00Z'));
    const { result, unmount } = renderHook(() => useNow(1000));
    const start = result.current;
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current - start).toBe(3000);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('useEscapeKey only listens while enabled', () => {
    const handler = vi.fn();
    const { rerender } = renderHook(({ enabled }) => useEscapeKey(handler, enabled), { initialProps: { enabled: true } });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(handler).toHaveBeenCalledTimes(1);
    rerender({ enabled: false });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('useClickOutside fires for presses outside the element only', () => {
    const handler = vi.fn();
    function Harness() {
      const ref = useRef<HTMLDivElement>(null);
      useClickOutside(ref, handler);
      return (
        <>
          <div ref={ref}>
            <button type="button">inside</button>
          </div>
          <button type="button">outside</button>
        </>
      );
    }
    render(<Harness />);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'inside' }));
    expect(handler).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'outside' }));
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('useMediaQuery follows the media query list', () => {
    const listeners = new Set<() => void>();
    let matches = false;
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return matches;
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    const { result, unmount } = renderHook(() => useMediaQuery('(min-width: 1024px)'));
    expect(result.current).toBe(false);
    act(() => {
      matches = true;
      listeners.forEach((listener) => listener());
    });
    expect(result.current).toBe(true);
    unmount();
    expect(listeners.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it('useDocumentTitle sets and restores the tab title', () => {
    document.title = 'Before';
    const { unmount } = renderHook(() => useDocumentTitle('Trips'));
    expect(document.title).toBe('Trips | Darwas Al Hadithah');
    unmount();
    expect(document.title).toBe('Before');
  });
});

describe('kit additions after the workspace builds', () => {
  it('RadioGroup: one choice, named by its Field, arrow keys move it, disabled options are skipped', async () => {
    const user = userEvent.setup();
    const seen: string[] = [];
    function Harness() {
      const [value, setValue] = useState<'active' | 'workshop' | 'retired' | null>('active');
      return (
        <Field label="Vehicle status">
          <RadioGroup
            value={value}
            onChange={(next) => {
              seen.push(next);
              setValue(next);
            }}
            options={[
              { value: 'active', label: 'Available', hint: 'Can be dispatched' },
              { value: 'workshop', label: 'In workshop', testId: 'status-workshop' },
              { value: 'retired', label: 'Retired', disabled: true },
            ]}
          />
        </Field>
      );
    }
    render(<Harness />);
    const group = screen.getByRole('radiogroup', { name: 'Vehicle status' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]).toBeChecked();
    expect(radios[2]).toBeDisabled();
    expect(screen.getByText('Can be dispatched')).toBeInTheDocument();
    await user.click(screen.getByTestId('status-workshop'));
    expect(seen).toEqual(['workshop']);
    expect(within(group).getByRole('radio', { name: 'In workshop' })).toBeChecked();
    await user.click(within(group).getByRole('radio', { name: /Retired/ }));
    expect(seen).toEqual(['workshop']);
  });

  it('MoneyInput tells unreadable text from an empty field', async () => {
    const user = userEvent.setup();
    const unreadable: boolean[] = [];
    const values: (number | null)[] = [];
    function Harness() {
      const [value, setValue] = useState<number | null>(null);
      return (
        <MoneyInput
          aria-label="Amount"
          value={value}
          onChange={(next) => {
            values.push(next);
            setValue(next);
          }}
          onUnreadableChange={(bad) => unreadable.push(bad)}
        />
      );
    }
    render(<Harness />);
    const input = screen.getByRole('textbox', { name: /Amount/ });
    await user.type(input, 'abc');
    expect(unreadable).toEqual([true]);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await user.clear(input);
    expect(unreadable).toEqual([true, false]);
    await user.type(input, '12.5');
    expect(unreadable).toEqual([true, false]);
    expect(values[values.length - 1]).toBe(12500);
  });

  it('BilingualInput can require only the interface language', () => {
    useSettings.setState({ lang: 'ar' });
    render(<BilingualInput label="الاسم" value={{ ar: '', en: '' }} onChange={() => {}} required="either" />);
    expect(screen.getByRole('textbox', { name: /الاسم \(عربي\)/ })).toBeRequired();
    expect(screen.getByRole('textbox', { name: /الاسم \(إنجليزي\)/ })).not.toBeRequired();
  });

  it('StatTile shows a change in percentage points, and ProgressBar takes its own accessible name', () => {
    render(
      <>
        <StatTile label="Net margin" value="15.0%" delta={{ pct: 3, unit: 'points', label: 'vs last year' }} />
        <ProgressBar value={40} aria-label="Service interval used" />
      </>,
    );
    expect(screen.getByText('+3.0')).toBeInTheDocument();
    expect(screen.getByText(/pts/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Service interval used' })).toHaveAttribute('aria-valuenow', '40');
  });

  it('short dates carry no direction marks in Arabic', () => {
    expect(formatDate('2026-12-13', 'ar', 'short')).toBe('13/12/2026');
    expect(formatDate('2026-12-13', 'en', 'short')).toBe('13/12/2026');
  });
});

describe('touch screens and the remaining kit options', () => {
  it('useTouchUi marks the document while a touch screen is mounted, and only then', () => {
    function Screen() {
      useTouchUi();
      return <Badge tone="good">Ready</Badge>;
    }
    const first = render(<Screen />);
    const second = render(<Screen />);
    expect(document.documentElement).toHaveAttribute('data-touch-ui');
    first.unmount();
    // Still held by the second screen.
    expect(document.documentElement).toHaveAttribute('data-touch-ui');
    second.unmount();
    expect(document.documentElement).not.toHaveAttribute('data-touch-ui');
    expect(screen.queryByText('Ready')).not.toBeInTheDocument();
  });

  it('SegmentedControl: a disabled option cannot be chosen and arrow keys skip it', async () => {
    const user = userEvent.setup();
    const seen: string[] = [];
    function Harness() {
      const [value, setValue] = useState<'cash' | 'credit' | 'card'>('cash');
      return (
        <SegmentedControl
          label="Payment"
          value={value}
          onChange={(next) => {
            seen.push(next);
            setValue(next);
          }}
          options={[
            { value: 'cash', label: 'Cash' },
            { value: 'credit', label: 'Credit', disabled: true },
            { value: 'card', label: 'Card' },
          ]}
        />
      );
    }
    render(<Harness />);
    const credit = screen.getByRole('radio', { name: 'Credit' });
    expect(credit).toBeDisabled();
    await user.click(credit);
    expect(seen).toEqual([]);
    screen.getByRole('radio', { name: 'Cash' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(seen).toEqual(['card']);
    expect(screen.getByRole('radio', { name: 'Card' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(seen).toEqual(['card', 'cash']);
  });

  it('QtyStepper has a 48px size for till cart lines', () => {
    render(<QtyStepper value={2} onChange={() => {}} label="Karak tea" size="lg" />);
    expect(screen.getByRole('group', { name: 'Karak tea' })).toHaveClass('h-12');
    expect(screen.getAllByRole('button', { name: /Karak tea: / })).toHaveLength(2);
  });

  it('ExpiryBadge words a due date for payments', () => {
    render(
      <>
        <ExpiryBadge date={daysFromToday(-3)} kind="due" />
        <ExpiryBadge date={daysFromToday(0)} kind="due" />
        <ExpiryBadge date={daysFromToday(5)} kind="due" />
        <ExpiryBadge date={daysFromToday(90)} kind="due" />
      </>,
    );
    expect(screen.getByText('3 days overdue')).toBeInTheDocument();
    expect(screen.getByText('Due today')).toBeInTheDocument();
    expect(screen.getByText('Due in 5 days')).toBeInTheDocument();
    expect(screen.getByText('Not due yet')).toBeInTheDocument();
    setLang('ar');
    expect(screen.getByText('متأخر 3 أيام')).toBeInTheDocument();
    expect(screen.getByText('مستحق بعد 5 أيام')).toBeInTheDocument();
  });
});

describe('TimeInput and DateTimeInput', () => {
  it('parseTimeText reads the ways people type a time, on the 24-hour clock', () => {
    expect(parseTimeText('1430')).toBe('14:30');
    expect(parseTimeText('7:05')).toBe('07:05');
    expect(parseTimeText('٠٧:٠٥')).toBe('07:05');
    expect(parseTimeText('9')).toBe('09:00');
    expect(parseTimeText('7.30')).toBe('07:30');
    expect(parseTimeText('24:00')).toBeNull();
    expect(parseTimeText('12:60')).toBeNull();
    expect(parseTimeText('noon')).toBeNull();
  });

  it('TimeInput gives HH:MM, flags text that is not a time, and tidies on blur', async () => {
    const user = userEvent.setup();
    const values: string[] = [];
    function Harness() {
      const [value, setValue] = useState('');
      return (
        <TimeInput
          aria-label="Pickup time"
          value={value}
          onChange={(next) => {
            values.push(next);
            setValue(next);
          }}
        />
      );
    }
    render(<Harness />);
    const input = screen.getByRole('textbox', { name: 'Pickup time' });
    await user.type(input, '1430');
    expect(values[values.length - 1]).toBe('14:30');
    await user.tab();
    expect(input).toHaveValue('14:30');
    await user.clear(input);
    await user.type(input, '99');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(values[values.length - 1]).toBe('');
  });

  it('DateTimeInput gives one instant in Oman time and shows an instant back in Oman time', async () => {
    const user = userEvent.setup();
    const seen: string[] = [];
    function Harness() {
      const [value, setValue] = useState<string>('2026-12-13T05:30:00.000Z');
      return (
        <DateTimeInput
          label="Promised delivery"
          value={value}
          onChange={(next) => {
            seen.push(next);
            setValue(next);
          }}
        />
      );
    }
    render(<Harness />);
    // 05:30 UTC is 09:30 in Oman.
    const time = screen.getByRole('textbox', { name: 'Promised delivery — time' });
    expect(time).toHaveValue('09:30');
    await user.clear(time);
    expect(seen[seen.length - 1]).toBe('');
    await user.type(time, '1800');
    expect(seen[seen.length - 1]).toBe('2026-12-13T14:00:00.000Z');
  });
});

describe('Slider', () => {
  it('is a labelled range that reports numbers and its value text', () => {
    const seen: number[] = [];
    function Harness() {
      const [value, setValue] = useState(40);
      return (
        <Field label="Work complete">
          <Slider
            value={value}
            step={5}
            valueText={(v) => `${v}%`}
            onChange={(next) => {
              seen.push(next);
              setValue(next);
            }}
          />
        </Field>
      );
    }
    render(<Harness />);
    const slider = screen.getByRole('slider', { name: 'Work complete' });
    expect(slider).toHaveAttribute('aria-valuetext', '40%');
    fireEvent.change(slider, { target: { value: '65' } });
    expect(seen).toEqual([65]);
    expect(slider).toHaveAttribute('aria-valuetext', '65%');
  });
});

describe('decimal commas and percentages in Arabic text', () => {
  it('NumberInput with decimals reads "7,5" as 7.5; a whole-number field keeps the comma as a thousands separator', async () => {
    const user = userEvent.setup();
    const rate: (number | null)[] = [];
    const count: (number | null)[] = [];
    render(
      <>
        <NumberInput aria-label="VAT rate" value={null} decimals={2} onChange={(v) => rate.push(v)} />
        <NumberInput aria-label="Bags" value={null} onChange={(v) => count.push(v)} />
      </>,
    );
    await user.type(screen.getByRole('textbox', { name: 'VAT rate' }), '7,5');
    expect(rate[rate.length - 1]).toBe(7.5);
    await user.type(screen.getByRole('textbox', { name: 'Bags' }), '1,250');
    expect(count[count.length - 1]).toBe(1250);
  });

  it('toPlainNumberText turns Arabic-Indic and Persian digits into Latin ones and drops direction marks', () => {
    expect(toPlainNumberText('‏١٢٣٤')).toBe('1234');
    expect(toPlainNumberText('۵۶')).toBe('56');
  });
});

describe('DocText', () => {
  it('keeps percentages whole and left to right along with codes and dates', async () => {
    const { splitDocText } = await import('../DocText');
    const tokens = (text: string) => splitDocText(text).filter((part) => part.token).map((part) => part.text);
    expect(tokens('تغيير نسبة الضريبة من 5% إلى 7.5%')).toEqual(['5%', '7.5%']);
    expect(tokens('هامش -3,5% للطلب ORD-2026-00012')).toEqual(['-3,5%', 'ORD-2026-00012']);
  });
});

describe('DateTimeInput inside a Field and toasts with document numbers', () => {
  it('gives each part its own id and names the pair with the Field label', () => {
    const { container } = render(
      <Field label="Pickup">
        <DateTimeInput label="Pickup" value="" onChange={() => {}} />
      </Field>,
    );
    // The two typed parts (the date part's calendar is a hidden helper without an id).
    const ids = Array.from(container.querySelectorAll('input:not([type="date"])')).map((input) => input.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(screen.getByRole('group', { name: 'Pickup' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Pickup — time' })).toBeInTheDocument();
  });

  it('keeps a document number in a toast whole', async () => {
    const { ToastProvider, useToast } = await import('../Toast');
    function Fire() {
      const toast = useToast();
      return <button onClick={() => toast.success('Waybill WB-2026-02075 booked')}>go</button>;
    }
    render(
      <ToastProvider>
        <Fire />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    const token = await screen.findByText('WB-2026-02075');
    expect(token).toHaveClass('num');
  });
});
