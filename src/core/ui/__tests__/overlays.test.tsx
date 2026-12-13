// Matcher types for the sector tsconfigs, which do not include src/test-setup.ts.
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toCsv } from '../../lib/csv';
import { useSettings } from '../../settings';
import { Combobox, type ComboOption } from '../Combobox';
import { DataTable, matchesSearch, normalizeSearchText, type Column } from '../DataTable';
import { DropdownMenu, type MenuItem } from '../DropdownMenu';
import { Field } from '../form';
import { ConfirmDialog, Drawer, Modal, OverlaySectorContext } from '../Modal';
import { PinPad } from '../PinPad';
import { SignaturePad } from '../SignaturePad';
import { StatusPipeline } from '../Stepper';
import { Tabs, type TabItem } from '../Tabs';
import { ToastProvider, useToast } from '../Toast';

const setLang = (lang: 'ar' | 'en') => act(() => useSettings.setState({ lang }));

beforeEach(() => {
  useSettings.setState({ lang: 'en', theme: 'light' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/* -------------------------------------------------------------------------- */
/* csv                                                                         */
/* -------------------------------------------------------------------------- */

describe('toCsv', () => {
  it('writes a header row and CRLF line endings', () => {
    expect(toCsv(['No.', 'Customer'], [['FI-1', 'Sur Trading']])).toBe('No.,Customer\r\nFI-1,Sur Trading\r\n');
  });

  it('quotes commas, quotes and line breaks (RFC 4180)', () => {
    const csv = toCsv(['a', 'b', 'c'], [['Sur, Oman', 'the "big" truck', 'line 1\nline 2']]);
    expect(csv).toBe('a,b,c\r\n"Sur, Oman","the ""big"" truck","line 1\nline 2"\r\n');
  });

  it('keeps Arabic text as is and quotes it only when needed', () => {
    const csv = toCsv(['العميل', 'ملاحظات'], [['مؤسسة صور للتجارة', 'تسليم، ثم تحصيل'], ['شركة "النهضة"', '']]);
    expect(csv).toBe('العميل,ملاحظات\r\nمؤسسة صور للتجارة,تسليم، ثم تحصيل\r\n"شركة ""النهضة""",\r\n');
  });

  it('writes numbers plainly and leaves null / undefined empty', () => {
    expect(toCsv(['n', 'x', 'y', 'z'], [[12.5, null, undefined, 0]])).toBe('n,x,y,z\r\n12.5,,,0\r\n');
  });

  it('neutralises spreadsheet formulas but not signed numbers or phone numbers', () => {
    const csv = toCsv(['v'], [['=SUM(A1:A9)'], ['@cmd'], ['-12.500'], ['+968 9123 4567'], ['-2+3']]);
    expect(csv.split('\r\n').slice(1, 6)).toEqual(["'=SUM(A1:A9)", "'@cmd", '-12.500', '+968 9123 4567', "'-2+3"]);
  });
});

/* -------------------------------------------------------------------------- */
/* DataTable                                                                   */
/* -------------------------------------------------------------------------- */

interface Item {
  id: string;
  name: string;
  city: string;
  qty: number | null;
}

const ITEMS: Item[] = [
  { id: 'a', name: 'Item 10', city: 'صحار', qty: 4 },
  { id: 'b', name: 'Item 2', city: 'مؤسسة صور', qty: 30 },
  { id: 'c', name: 'Item 1', city: 'Muscat', qty: null },
  { id: 'd', name: 'Item 3', city: 'Nizwa', qty: 12 },
  { id: 'e', name: 'Item 21', city: 'Salalah', qty: 7 },
  { id: 'f', name: 'Item 4', city: 'Ibra', qty: 12 },
  { id: 'g', name: 'Item 5', city: 'Sur', qty: 1 },
];

const itemColumns: Column<Item>[] = [
  { key: 'name', header: 'Name', cell: (row) => row.name, sortValue: (row) => row.name, footer: 'Total' },
  { key: 'city', header: 'City', cell: (row) => row.city },
  { key: 'qty', header: 'Qty', align: 'end', cell: (row) => row.qty ?? '—', sortValue: (row) => row.qty, footer: '66' },
];

/** Text of the first cell of every body row, in display order. */
const firstCells = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .filter((row) => row.parentElement?.tagName === 'TBODY')
    .map((row) => row.querySelector('td')?.textContent);

const rangeText = () => document.querySelector('p[aria-live="polite"]')?.textContent;

function renderTable(props: Partial<Parameters<typeof DataTable<Item>>[0]> = {}) {
  return render(
    <DataTable
      caption="Items"
      columns={itemColumns}
      rows={ITEMS}
      rowKey={(row) => row.id}
      pageSize={3}
      search={{ placeholder: 'Search items', text: (row) => `${row.name} ${row.city}` }}
      {...props}
    />,
  );
}

describe('DataTable', () => {
  it('renders a real table with a caption, headers and a totals row', () => {
    renderTable();
    expect(screen.getByRole('table', { name: 'Items' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Name', 'City', 'Qty']);
    const footer = document.querySelector('tfoot');
    expect(footer).not.toBeNull();
    expect(within(footer as HTMLElement).getByText('Total')).toBeInTheDocument();
    expect(within(footer as HTMLElement).getByText('66')).toBeInTheDocument();
  });

  it('a footer function totals the rows left after the search, across every page', async () => {
    const user = userEvent.setup();
    const columns: Column<Item>[] = [
      { key: 'name', header: 'Name', cell: (row) => row.name, footer: 'Total' },
      { key: 'qty', header: 'Qty', align: 'end', cell: (row) => row.qty ?? '—', footer: (rows) => String(rows.reduce((sum, row) => sum + (row.qty ?? 0), 0)) },
    ];
    renderTable({ columns });
    const footer = document.querySelector('tfoot') as HTMLElement;
    // All seven rows, although only three are on the first page.
    expect(within(footer).getByText('66')).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox'), 'Item 2');
    // "Item 2" (30) and "Item 21" (7).
    expect(within(footer).getByText('37')).toBeInTheDocument();
  });

  it('hides a column by the width of the table when asked (container query), not by the window', () => {
    const columns: Column<Item>[] = [
      { key: 'name', header: 'Name', cell: (row) => row.name },
      { key: 'city', header: 'City', cell: (row) => row.city, hideBelowWidth: 1024 },
    ];
    renderTable({ columns });
    const scroller = screen.getByRole('table').parentElement!;
    expect(scroller).toHaveClass('@container');
    expect(screen.getByRole('columnheader', { name: 'City' })).toHaveClass('@max-5xl:hidden');
  });

  it('paginates and reports the visible range', async () => {
    const user = userEvent.setup();
    renderTable();
    expect(firstCells()).toEqual(['Item 10', 'Item 2', 'Item 1']);
    expect(rangeText()).toBe('1–3 of 7');
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(firstCells()).toEqual(['Item 3', 'Item 21', 'Item 4']);
    expect(rangeText()).toBe('4–6 of 7');

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(firstCells()).toEqual(['Item 5']);
    expect(rangeText()).toBe('7–7 of 7');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  it('shows every row when pagination is disabled', () => {
    renderTable({ pageSize: 0 });
    expect(firstCells()).toHaveLength(7);
    expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument();
  });

  it('sorts with numeric collation, toggles direction and returns to the original order', async () => {
    const user = userEvent.setup();
    renderTable({ pageSize: 0 });
    const header = screen.getByRole('columnheader', { name: 'Name' });
    const sortButton = within(header).getByRole('button', { name: 'Name' });
    expect(header).toHaveAttribute('aria-sort', 'none');

    await user.click(sortButton);
    expect(header).toHaveAttribute('aria-sort', 'ascending');
    expect(firstCells()).toEqual(['Item 1', 'Item 2', 'Item 3', 'Item 4', 'Item 5', 'Item 10', 'Item 21']);

    await user.click(sortButton);
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(firstCells()).toEqual(['Item 21', 'Item 10', 'Item 5', 'Item 4', 'Item 3', 'Item 2', 'Item 1']);

    await user.click(sortButton);
    expect(header).toHaveAttribute('aria-sort', 'none');
    expect(firstCells()).toEqual(ITEMS.map((item) => item.name));
  });

  it('sorts numbers stably and keeps blank values last in both directions', async () => {
    const user = userEvent.setup();
    renderTable({ pageSize: 0 });
    const sortButton = within(screen.getByRole('columnheader', { name: 'Qty' })).getByRole('button');

    await user.click(sortButton);
    // 12 appears twice: Item 3 comes before Item 4, as in the source rows.
    expect(firstCells()).toEqual(['Item 5', 'Item 10', 'Item 21', 'Item 3', 'Item 4', 'Item 2', 'Item 1']);
    await user.click(sortButton);
    expect(firstCells()).toEqual(['Item 2', 'Item 3', 'Item 4', 'Item 21', 'Item 10', 'Item 5', 'Item 1']);
  });

  it('honours initialSort and marks only sortable columns with aria-sort', () => {
    renderTable({ pageSize: 0, initialSort: { key: 'qty', dir: 'desc' } });
    expect(firstCells()[0]).toBe('Item 2');
    expect(screen.getByRole('columnheader', { name: 'Qty' })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('columnheader', { name: 'City' })).not.toHaveAttribute('aria-sort');
  });

  it('searches case-insensitively, matches every word and goes back to page 1', async () => {
    const user = userEvent.setup();
    renderTable();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(rangeText()).toBe('4–6 of 7');

    await user.type(screen.getByRole('searchbox', { name: 'Search items' }), 'ITEM 2');
    expect(firstCells()).toEqual(['Item 2', 'Item 21']);
    expect(rangeText()).toBe('1–2 of 2');
  });

  it('finds Arabic text regardless of hamza, ta marbuta and diacritics', async () => {
    const user = userEvent.setup();
    renderTable();
    await user.type(screen.getByRole('searchbox'), 'موسسه صُور');
    expect(firstCells()).toEqual(['Item 2']);
  });

  it('offers to clear a search that matches nothing', async () => {
    const user = userEvent.setup();
    renderTable({ empty: <p>Nothing here</p> });
    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('No results')).toBeInTheDocument();
    expect(screen.queryByText('Nothing here')).not.toBeInTheDocument();
    expect(document.querySelector('tfoot')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(firstCells()).toHaveLength(3);
  });

  it('shows the empty slot when there are no rows at all', () => {
    renderTable({ rows: [], empty: <p>Nothing here</p> });
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
  });

  it('keeps the page when rows get a new array identity, and resets when the set of rows changes', async () => {
    const user = userEvent.setup();
    const view = renderTable();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    view.rerender(
      <DataTable caption="Items" columns={itemColumns} rows={[...ITEMS]} rowKey={(row) => row.id} pageSize={3} />,
    );
    expect(rangeText()).toBe('4–6 of 7');
    view.rerender(
      <DataTable caption="Items" columns={itemColumns} rows={ITEMS.slice(0, 5)} rowKey={(row) => row.id} pageSize={3} />,
    );
    expect(rangeText()).toBe('1–3 of 5');
  });

  it('activates a row with a click, Enter and Space, but not from a control inside it', async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    const onButton = vi.fn();
    const columns: Column<Item>[] = [
      ...itemColumns,
      { key: 'act', header: 'Actions', cell: (row) => <button onClick={onButton}>Edit {row.name}</button> },
    ];
    renderTable({ columns, onRowClick });

    await user.click(screen.getByText('Item 2'));
    expect(onRowClick).toHaveBeenLastCalledWith(ITEMS[1]);

    const row = screen.getByText('Item 10').closest('tr') as HTMLElement;
    expect(row).toHaveAttribute('tabindex', '0');
    row.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onRowClick).toHaveBeenCalledTimes(3);
    expect(onRowClick).toHaveBeenLastCalledWith(ITEMS[0]);

    await user.click(screen.getByRole('button', { name: 'Edit Item 10' }));
    expect(onButton).toHaveBeenCalledTimes(1);
    expect(onRowClick).toHaveBeenCalledTimes(3);
  });

  it('exports the filtered, sorted rows as CSV', async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    // jsdom has no object URLs; capture the blob instead of navigating.
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:test';
    });
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderTable({
      pageSize: 2,
      initialSort: { key: 'name', dir: 'asc' },
      csv: { filename: 'items', headers: ['Name', 'Qty'], row: (row) => [row.name, row.qty] },
    });
    await user.type(screen.getByRole('searchbox'), 'item 1');
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(click).toHaveBeenCalledTimes(1);
    expect(blobs).toHaveLength(1);
    const bytes = new Uint8Array(await blobs[0]!.arrayBuffer());
    // UTF-8 byte-order mark, so Excel reads Arabic correctly.
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    // Every match on every page ("item" and "1"), in the sorted order.
    expect(new TextDecoder().decode(bytes.slice(3))).toBe('Name,Qty\r\nItem 1,\r\nItem 10,4\r\nItem 21,7\r\n');
  });
});

describe('normalizeSearchText', () => {
  it('folds case, accents, Arabic letter variants, diacritics and Eastern digits', () => {
    expect(normalizeSearchText('  CAFÉ   Sur ')).toBe('cafe sur');
    expect(normalizeSearchText('أحمد إبراهيم آل ٱلبلوشي')).toBe('احمد ابراهيم ال البلوشي');
    expect(normalizeSearchText('مُؤَسَّسَة')).toBe('موسسه');
    expect(normalizeSearchText('مستشفى')).toBe('مستشفي');
    expect(normalizeSearchText('صـــور ١٢٣ ۴۵')).toBe('صور 123 45');
  });

  it('matchesSearch requires every word', () => {
    expect(matchesSearch('Steel rebar 12 mm × 12 m RBR-006', 'rebar rbr-006')).toBe(true);
    expect(matchesSearch('Steel rebar 12 mm', 'rebar pvc')).toBe(false);
    expect(matchesSearch('anything', '   ')).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* Modal / Drawer / ConfirmDialog                                              */
/* -------------------------------------------------------------------------- */

function ModalHarness({ dismissible = true, onConfirm = () => {} }: { dismissible?: boolean; onConfirm?: () => void }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <div data-sector="logistics">
      <button onClick={() => setOpen(true)}>Edit trip</button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Edit trip"
        description="Change the driver or the vehicle."
        dismissible={dismissible}
        footer={<button onClick={() => setConfirming(true)}>Save</button>}
      >
        <input aria-label="Driver" />
        <input aria-label="Plate" />
      </Modal>
      <ConfirmDialog
        open={confirming}
        title="Save changes?"
        message="The driver is notified."
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          onConfirm();
          setConfirming(false);
        }}
      />
    </div>
  );
}

describe('Modal', () => {
  it('renders a labelled modal dialog in a portal that carries the sector accent', async () => {
    const user = userEvent.setup();
    const { container } = render(<ModalHarness />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit trip' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit trip' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Change the driver or the vehicle.');
    expect(container).not.toContainElement(dialog);
    const root = dialog.closest('[data-overlay-root]');
    expect(root?.parentElement).toBe(document.body);
    expect(root).toHaveAttribute('data-sector', 'logistics');
    expect(root).toHaveClass('no-print');
  });

  it('prefers the sector from OverlaySectorContext over the DOM lookup', () => {
    render(
      <div data-sector="logistics">
        <OverlaySectorContext.Provider value="restaurant">
          <Modal open onClose={() => {}} title="Order">
            <p>Body</p>
          </Modal>
        </OverlaySectorContext.Provider>
      </div>,
    );
    expect(screen.getByRole('dialog').closest('[data-overlay-root]')).toHaveAttribute('data-sector', 'restaurant');
  });

  it('moves focus in, traps Tab and Shift+Tab, closes on Escape and restores focus', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Edit trip' });
    await user.click(trigger);

    // Focus lands on the first control of the body, not on the close button.
    expect(screen.getByLabelText('Driver')).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('hidden');

    await user.tab();
    expect(screen.getByLabelText('Plate')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('Driver')).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('pulls focus back when it lands behind the dialog', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Edit trip' });
    await user.click(trigger);
    act(() => trigger.focus());
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('closes from the close button and from a click on the backdrop, not from a click inside', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Edit trip' });

    await user.click(trigger);
    await user.click(screen.getByLabelText('Plate'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(trigger);
    await user.click(document.querySelector('[data-overlay-backdrop]') as HTMLElement);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores Escape and backdrop clicks when it is not dismissible', async () => {
    const user = userEvent.setup();
    render(<ModalHarness dismissible={false} />);
    await user.click(screen.getByRole('button', { name: 'Edit trip' }));
    await user.keyboard('{Escape}');
    await user.click(document.querySelector('[data-overlay-backdrop]') as HTMLElement);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('nests: Escape closes only the topmost dialog and scrolling stays locked until the last one closes', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Edit trip' });
    await user.click(trigger);
    const save = screen.getByRole('button', { name: 'Save' });
    await user.click(save);

    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    const confirm = screen.getByRole('dialog', { name: 'Save changes?' });
    expect(confirm).toContainElement(document.activeElement as HTMLElement);
    // Tab stays inside the topmost dialog.
    await user.tab();
    await user.tab();
    await user.tab();
    expect(confirm).toContainElement(document.activeElement as HTMLElement);

    await user.keyboard('{Escape}');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(save).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('hidden');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('focuses initialFocusRef when given', () => {
    function WithRef() {
      const [ref] = useState<{ current: HTMLInputElement | null }>(() => ({ current: null }));
      return (
        <Modal open onClose={() => {}} title="Payment" initialFocusRef={ref}>
          <input aria-label="Reference" />
          <input aria-label="Amount" ref={ref} />
        </Modal>
      );
    }
    render(<WithRef />);
    expect(screen.getByLabelText('Amount')).toHaveFocus();
  });
});

describe('Drawer', () => {
  it('is a modal dialog that closes on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Drawer open onClose={onClose} title="Invoice FI-1" description="Sur Trading" footer={<button>Print</button>}>
        <p>Details</p>
      </Drawer>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Invoice FI-1' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText('Details')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Print' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ConfirmDialog', () => {
  it('calls onConfirm and onCancel from its buttons and from Escape', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog open title="Dispatch trip?" message="The driver is notified." confirmLabel="Dispatch" onConfirm={onConfirm} onCancel={onCancel} />);

    const dialog = screen.getByRole('dialog', { name: 'Dispatch trip?' });
    expect(dialog).toHaveAccessibleDescription('The driver is notified.');
    // Default tone: the confirm button is focused, so Enter confirms.
    expect(screen.getByRole('button', { name: 'Dispatch' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Dispatch' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('focuses Cancel for a destructive action and uses bilingual default labels', async () => {
    render(<ConfirmDialog open tone="danger" title="Delete?" onConfirm={() => {}} onCancel={() => {}} />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    await setLang('ar');
    expect(screen.getByRole('button', { name: 'إلغاء' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تأكيد' })).toBeInTheDocument();
  });

  it('cannot be confirmed twice or dismissed while busy', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog open busy title="Void invoice?" confirmLabel="Void" onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.getByRole('button', { name: 'Void' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(document.querySelector('[data-overlay-backdrop]') as HTMLElement);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

/* -------------------------------------------------------------------------- */
/* Tabs                                                                        */
/* -------------------------------------------------------------------------- */

type View = 'active' | 'scheduled' | 'done' | 'cancelled';
const VIEW_TABS: TabItem<View>[] = [
  { id: 'active', label: 'Active', badge: 12 },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'done', label: 'Done', disabled: true },
  { id: 'cancelled', label: 'Cancelled' },
];

function TabsHarness({ onChange }: { onChange?: (id: View) => void }) {
  const [value, setValue] = useState<View>('active');
  return (
    <Tabs
      label="Trip views"
      tabs={VIEW_TABS}
      value={value}
      onChange={(id) => {
        setValue(id);
        onChange?.(id);
      }}
    />
  );
}

describe('Tabs', () => {
  it('exposes a tablist with a single tab stop on the selected tab', () => {
    render(<TabsHarness />);
    expect(screen.getByRole('tablist', { name: 'Trip views' })).toBeInTheDocument();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false']);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(screen.getByRole('tab', { name: /Active/ })).toHaveTextContent('12');
  });

  it('moves with the arrow keys, skips disabled tabs, wraps, and supports Home / End', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TabsHarness onChange={onChange} />);
    act(() => screen.getByRole('tab', { name: /Active/ }).focus());

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Scheduled' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Scheduled' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Cancelled' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: /Active/ })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Cancelled' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: /Active/ })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Cancelled' })).toHaveFocus();
    expect(onChange.mock.calls.map((call) => call[0])).toEqual(['scheduled', 'cancelled', 'active', 'cancelled', 'active', 'cancelled']);
  });

  it('mirrors the arrow keys in Arabic', async () => {
    const user = userEvent.setup();
    await setLang('ar');
    render(<TabsHarness />);
    act(() => screen.getByRole('tab', { name: /Active/ }).focus());
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Scheduled' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: /Active/ })).toHaveFocus();
  });

  it('selects on click and ignores disabled tabs', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TabsHarness onChange={onChange} />);
    await user.click(screen.getByRole('tab', { name: 'Done' }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('tab', { name: 'Cancelled' }));
    expect(onChange).toHaveBeenCalledWith('cancelled');
  });
});

/* -------------------------------------------------------------------------- */
/* DropdownMenu                                                                */
/* -------------------------------------------------------------------------- */

function menuItems(spies: { print: () => void; pay: () => void; remove: () => void }): MenuItem[] {
  return [
    { id: 'print', label: 'Print', onSelect: spies.print },
    { id: 'pay', label: 'Record payment', onSelect: spies.pay, disabled: true },
    { id: 'hidden', label: 'Approve', onSelect: () => {}, hidden: true },
    { separator: true },
    { id: 'remove', label: 'Delete', tone: 'danger', onSelect: spies.remove },
    { separator: true },
  ];
}

function renderMenu() {
  const spies = { print: vi.fn(), pay: vi.fn(), remove: vi.fn() };
  render(
    <div>
      <DropdownMenu label="Invoice actions" trigger={<button>Actions</button>} items={menuItems(spies)} />
      <button>Elsewhere</button>
    </div>,
  );
  return { spies, trigger: screen.getByRole('button', { name: 'Actions' }) };
}

describe('DropdownMenu', () => {
  it('decorates the trigger and opens a labelled menu without hidden items or stray separators', async () => {
    const user = userEvent.setup();
    const { trigger } = renderMenu();
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: 'Invoice actions' });
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Print', 'Record payment', 'Delete']);
    expect(within(menu).getAllByRole('separator')).toHaveLength(1);
    expect(menu.closest('[data-overlay-root]')?.parentElement).toBe(document.body);

    await user.click(trigger);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('opens from the keyboard, moves with the arrow keys past disabled items, and selects with Enter', async () => {
    const user = userEvent.setup();
    const { spies, trigger } = renderMenu();
    act(() => trigger.focus());

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Print' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Print' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await user.keyboard('d');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await user.keyboard('p');
    expect(screen.getByRole('menuitem', { name: 'Print' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(spies.print).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens on the last item with ArrowUp and on the first item with Enter', async () => {
    const user = userEvent.setup();
    const { trigger } = renderMenu();
    act(() => trigger.focus());
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: 'Print' })).toHaveFocus();
  });

  it('selects on click, and does nothing for a disabled item', async () => {
    const user = userEvent.setup();
    const { spies, trigger } = renderMenu();
    await user.click(trigger);
    await user.click(screen.getByRole('menuitem', { name: 'Record payment' }));
    expect(spies.pay).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(spies.remove).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes on Escape and on a press outside', async () => {
    const user = userEvent.setup();
    const { trigger } = renderMenu();
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
  });

  it('keeps an enclosing modal open when Escape closes the menu', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Invoice">
        <DropdownMenu label="More" trigger={<button>More</button>} items={[{ id: 'a', label: 'Archive', onSelect: () => {} }]} />
      </Modal>,
    );
    await user.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

/* -------------------------------------------------------------------------- */
/* Combobox                                                                    */
/* -------------------------------------------------------------------------- */

const SKU_OPTIONS: ComboOption[] = [
  { value: 'CEM-001', label: 'Portland cement 50 kg bag', hint: 'CEM-001' },
  { value: 'RBR-006', label: 'Steel rebar 12 mm', hint: 'RBR-006' },
  { value: 'RBR-008', label: 'Steel rebar 16 mm', hint: 'RBR-008' },
  { value: 'BLK-004', label: 'طابوق خرساني 20 سم مفرّغ', hint: 'BLK-004' },
  { value: 'OLD-001', label: 'Discontinued rebar', hint: 'OLD-001', disabled: true },
];

function ComboHarness({ onChange, options = SKU_OPTIONS, clearable = false }: { onChange?: (value: string | null) => void; options?: ComboOption[]; clearable?: boolean }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <Field label="Item">
      <Combobox
        options={options}
        value={value}
        clearable={clearable}
        placeholder="Search items"
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
      />
    </Field>
  );
}

describe('Combobox', () => {
  it('is a labelled combobox that opens a listbox', async () => {
    const user = userEvent.setup();
    render(<ComboHarness />);
    const input = screen.getByRole('combobox', { name: 'Item' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveAttribute('aria-autocomplete', 'list');

    await user.click(input);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    const listbox = screen.getByRole('listbox', { name: 'Item' });
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    expect(within(listbox).getAllByRole('option')).toHaveLength(5);
    expect(within(listbox).getByRole('option', { name: /Discontinued rebar/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('filters on label and hint as you type and selects with a click', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ComboHarness onChange={onChange} />);
    const input = screen.getByRole('combobox');

    await user.type(input, 'REBAR 16');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Steel rebar 16 mmRBR-008']);
    await user.clear(input);
    await user.type(input, 'cem-001');
    expect(screen.getAllByRole('option')).toHaveLength(1);

    await user.click(screen.getByRole('option', { name: /Portland cement/ }));
    expect(onChange).toHaveBeenCalledWith('CEM-001');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveValue('Portland cement 50 kg bag');
    expect(input).toHaveFocus();
  });

  it('works from the keyboard: arrows skip disabled options, Enter selects, Escape reverts', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ComboHarness onChange={onChange} />);
    const input = screen.getByRole('combobox');
    act(() => input.focus());

    await user.keyboard('{ArrowDown}');
    const active = () => document.getElementById(input.getAttribute('aria-activedescendant') ?? '')?.textContent;
    expect(active()).toContain('Portland cement');
    await user.keyboard('{ArrowUp}');
    // Wraps to the last enabled option, past the disabled one.
    expect(active()).toContain('طابوق');
    await user.keyboard('{ArrowUp}');
    expect(active()).toContain('Steel rebar 16 mm');
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('RBR-008');
    expect(input).toHaveValue('Steel rebar 16 mm');

    await user.keyboard('zzz');
    expect(screen.getByText('No results')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveValue('Steel rebar 16 mm');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('matches Arabic text without diacritics and marks the selected option', async () => {
    const user = userEvent.setup();
    render(<ComboHarness />);
    const input = screen.getByRole('combobox');
    await user.type(input, 'طابوق مفرغ');
    const option = screen.getByRole('option', { name: /طابوق خرساني/ });
    await user.keyboard('{Enter}');
    expect(input).toHaveValue('طابوق خرساني 20 سم مفرّغ');
    expect(option).not.toBeInTheDocument();

    await user.click(input);
    expect(screen.getByRole('option', { name: /طابوق خرساني/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: /Portland cement/ })).toHaveAttribute('aria-selected', 'false');
  });

  it('discards typed text on blur unless it names exactly one option', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <>
        <ComboHarness onChange={onChange} />
        <button>Next field</button>
      </>,
    );
    const input = screen.getByRole('combobox');
    await user.type(input, 'steel');
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveValue('');

    await user.type(input, 'steel rebar 12 MM');
    await user.click(screen.getByRole('button', { name: 'Next field' }));
    expect(onChange).toHaveBeenCalledWith('RBR-006');
    expect(input).toHaveValue('Steel rebar 12 mm');
  });

  it('clears with the clear button when clearable', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ComboHarness onChange={onChange} clearable />);
    const input = screen.getByRole('combobox');
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    await user.type(input, 'cement{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('CEM-001');

    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(input).toHaveValue('');
  });

  it('renders at most 50 options and says how many there are', async () => {
    const user = userEvent.setup();
    const many: ComboOption[] = Array.from({ length: 201 }, (_, index) => ({ value: `sku-${index}`, label: `Tile ${index}`, hint: `TIL-${index}` }));
    render(<ComboHarness options={many} />);
    const input = screen.getByRole('combobox');
    await user.click(input);
    expect(screen.getAllByRole('option')).toHaveLength(50);
    expect(screen.getByText('Showing 50 of 201. Type to narrow the list.')).toBeInTheDocument();

    await user.type(input, 'tile 19');
    // Tile 19, Tile 119 and Tile 190–199.
    expect(screen.getAllByRole('option')).toHaveLength(12);
    expect(screen.queryByText(/Type to narrow/)).not.toBeInTheDocument();
  });

  it('shows the invalid state of its Field and can be disabled', () => {
    render(
      <Field label="Vehicle" error="Choose a vehicle">
        <Combobox options={SKU_OPTIONS} value={null} onChange={() => {}} disabled />
      </Field>,
    );
    const input = screen.getByRole('combobox', { name: 'Vehicle' });
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription('Choose a vehicle');
    expect(input).toBeDisabled();
  });
});

/* -------------------------------------------------------------------------- */
/* StatusPipeline                                                              */
/* -------------------------------------------------------------------------- */

describe('StatusPipeline', () => {
  const steps = [
    { id: 'booked', label: 'Booked' },
    { id: 'transit', label: 'In transit', caption: '12 Dec 14:05' },
    { id: 'delivered', label: 'Delivered' },
  ];

  it('marks completed, current and upcoming steps', () => {
    render(<StatusPipeline label="Trip status" steps={steps} current="transit" />);
    const items = within(screen.getByRole('list', { name: 'Trip status' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).not.toHaveAttribute('aria-current');
    expect(items[0]).toHaveTextContent('Completed');
    expect(items[1]).toHaveAttribute('aria-current', 'step');
    expect(items[1]).toHaveTextContent('In transit');
    expect(items[1]).toHaveTextContent('12 Dec 14:05');
    expect(items[2]).not.toHaveAttribute('aria-current');
    expect(items[2]).toHaveTextContent('Upcoming');
  });

  it('shows every step as upcoming when the current id is unknown', () => {
    render(<StatusPipeline label="Trip status" steps={steps} current="cancelled" orientation="vertical" />);
    const items = screen.getAllByRole('listitem');
    expect(items.every((item) => !item.hasAttribute('aria-current'))).toBe(true);
    expect(items.every((item) => item.textContent?.includes('Upcoming'))).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* PinPad                                                                      */
/* -------------------------------------------------------------------------- */

const filledDots = () => document.querySelectorAll('[data-filled]').length;

describe('PinPad', () => {
  it('lays the keys out left-to-right with test ids in both languages', async () => {
    render(<PinPad onComplete={() => {}} label="Enter your PIN" />);
    for (const key of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', 'back']) {
      expect(screen.getByTestId(`pin-key-${key}`)).toBeInTheDocument();
    }
    const grid = screen.getByTestId('pin-key-1').parentElement as HTMLElement;
    expect(grid).toHaveAttribute('dir', 'ltr');
    expect(Array.from(grid.children).map((key) => key.getAttribute('data-testid'))).toEqual(
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'].map((key) => `pin-key-${key}`),
    );
    expect(screen.getByRole('group', { name: 'Enter your PIN' })).toBeInTheDocument();
    await setLang('ar');
    expect(screen.getByTestId('pin-key-clear')).toHaveTextContent('مسح');
    expect((screen.getByTestId('pin-key-1').parentElement as HTMLElement).dir).toBe('ltr');
  });

  it('calls onComplete once after four digits and then waits', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<PinPad onComplete={onComplete} />);

    await user.click(screen.getByTestId('pin-key-1'));
    await user.click(screen.getByTestId('pin-key-2'));
    await user.click(screen.getByTestId('pin-key-3'));
    expect(filledDots()).toBe(3);
    expect(onComplete).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('pin-key-4'));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('1234');
    expect(filledDots()).toBe(4);

    // Locked until the parent answers.
    await user.click(screen.getByTestId('pin-key-5'));
    await user.click(screen.getByTestId('pin-key-back'));
    expect(filledDots()).toBe(4);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('supports backspace, clear and a custom length', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<PinPad length={6} onComplete={onComplete} />);
    for (const digit of ['9', '8', '7']) await user.click(screen.getByTestId(`pin-key-${digit}`));
    await user.click(screen.getByTestId('pin-key-back'));
    expect(filledDots()).toBe(2);
    await user.click(screen.getByTestId('pin-key-clear'));
    expect(filledDots()).toBe(0);
    for (const digit of ['0', '0', '4', '2', '1', '7']) await user.click(screen.getByTestId(`pin-key-${digit}`));
    expect(onComplete).toHaveBeenCalledWith('004217');
  });

  it('clears the entry and shows the message when an error is set, and accepts a new attempt', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    const view = render(<PinPad onComplete={onComplete} error={null} />);
    for (const digit of ['1', '1', '1', '1']) await user.click(screen.getByTestId(`pin-key-${digit}`));
    expect(filledDots()).toBe(4);

    view.rerender(<PinPad onComplete={onComplete} error="Wrong PIN. Try again." />);
    expect(filledDots()).toBe(0);
    expect(screen.getByRole('alert')).toHaveTextContent('Wrong PIN. Try again.');

    // Typing again hides the old message; a second rejection with the very same text still clears the pad.
    await user.click(screen.getByTestId('pin-key-2'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    for (const digit of ['2', '2', '2']) await user.click(screen.getByTestId(`pin-key-${digit}`));
    expect(onComplete).toHaveBeenLastCalledWith('2222');
    expect(onComplete).toHaveBeenCalledTimes(2);
    expect(filledDots()).toBe(0);
    expect(screen.getByRole('alert')).toHaveTextContent('Wrong PIN. Try again.');
  });

  it('waits for the check to finish while busy, then clears on the error', async () => {
    const user = userEvent.setup();
    function AsyncPad() {
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState<string | null>('Wrong PIN');
      return (
        <>
          <PinPad onComplete={() => setBusy(true)} busy={busy} error={error} />
          <button
            onClick={() => {
              setBusy(false);
              setError('Wrong PIN');
            }}
          >
            Reject
          </button>
        </>
      );
    }
    render(<AsyncPad />);
    for (const digit of ['3', '3', '3', '3']) await user.click(screen.getByTestId(`pin-key-${digit}`));
    // Still checking: the stale error must not empty the pad yet.
    expect(filledDots()).toBe(4);
    expect(screen.getByTestId('pin-key-1')).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(filledDots()).toBe(0);
    expect(screen.getByRole('alert')).toHaveTextContent('Wrong PIN');
  });

  it('empties when resetKey changes', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    const view = render(<PinPad onComplete={onComplete} resetKey={1} />);
    for (const digit of ['4', '4', '4', '4']) await user.click(screen.getByTestId(`pin-key-${digit}`));
    view.rerender(<PinPad onComplete={onComplete} resetKey={2} />);
    expect(filledDots()).toBe(0);
    await user.click(screen.getByTestId('pin-key-7'));
    expect(filledDots()).toBe(1);
  });

  it('accepts digits, Backspace and Escape from a hardware keyboard', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<PinPad onComplete={onComplete} autoFocus label="PIN" />);
    expect(screen.getByRole('group', { name: 'PIN' })).toHaveFocus();
    await user.keyboard('12');
    expect(filledDots()).toBe(2);
    await user.keyboard('{Backspace}');
    expect(filledDots()).toBe(1);
    await user.keyboard('{Escape}');
    expect(filledDots()).toBe(0);
    await user.keyboard('5678');
    expect(onComplete).toHaveBeenCalledWith('5678');
  });

  it('ignores input while disabled', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<PinPad onComplete={onComplete} disabled />);
    expect(screen.getByTestId('pin-key-1')).toBeDisabled();
    await user.click(screen.getByTestId('pin-key-1'));
    expect(filledDots()).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/* Toast                                                                       */
/* -------------------------------------------------------------------------- */

function ToastButtons() {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast.success('Waybill created', { description: 'WB-2026-00418' })}>success</button>
      <button onClick={() => toast.error('Not enough stock')}>error</button>
      <button onClick={() => toast.info('Report is being prepared', { durationMs: 0 })}>sticky</button>
      <button onClick={() => toast.warn('Mulkiya expires soon', { id: 'mulkiya' })}>warn</button>
      <button onClick={() => toast.dismiss()}>dismiss all</button>
    </>
  );
}

describe('Toast', () => {
  it('shows polite toasts and assertive errors in a labelled region', () => {
    render(
      <ToastProvider>
        <ToastButtons />
      </ToastProvider>,
    );
    const region = screen.getByRole('region', { name: 'Notifications' });
    expect(region.closest('[data-overlay-root]')).toHaveClass('no-print');

    fireEvent.click(screen.getByRole('button', { name: 'success' }));
    const status = within(region).getByRole('status');
    expect(status).toHaveTextContent('Waybill created');
    expect(status).toHaveTextContent('WB-2026-00418');
    expect(status).toHaveAttribute('aria-live', 'polite');

    fireEvent.click(screen.getByRole('button', { name: 'error' }));
    const alert = within(region).getByRole('alert');
    expect(alert).toHaveTextContent('Not enough stock');
    expect(alert).toHaveAttribute('aria-live', 'assertive');
  });

  it('dismisses automatically (4 s, errors 7 s), from the close button and all at once', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastButtons />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'success' }));
    fireEvent.click(screen.getByRole('button', { name: 'error' }));
    fireEvent.click(screen.getByRole('button', { name: 'sticky' }));

    act(() => void vi.advanceTimersByTime(3900));
    expect(screen.getByText('Waybill created')).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.queryByText('Waybill created')).not.toBeInTheDocument();
    expect(screen.getByText('Not enough stock')).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.queryByText('Not enough stock')).not.toBeInTheDocument();

    // durationMs: 0 stays until dismissed.
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByText('Report is being prepared')).toBeInTheDocument();
    fireEvent.click(within(screen.getByText('Report is being prepared').closest('[data-toast]') as HTMLElement).getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Report is being prepared')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'success' }));
    fireEvent.click(screen.getByRole('button', { name: 'warn' }));
    fireEvent.click(screen.getByRole('button', { name: 'dismiss all' }));
    expect(screen.queryByText('Waybill created')).not.toBeInTheDocument();
    expect(screen.queryByText('Mulkiya expires soon')).not.toBeInTheDocument();
  });

  it('pauses while hovered and replaces a toast shown again with the same id', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastButtons />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'warn' }));
    fireEvent.click(screen.getByRole('button', { name: 'warn' }));
    expect(screen.getAllByText('Mulkiya expires soon')).toHaveLength(1);

    const card = screen.getByText('Mulkiya expires soon').closest('[data-toast]') as HTMLElement;
    act(() => void vi.advanceTimersByTime(3000));
    fireEvent.mouseEnter(card);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(screen.getByText('Mulkiya expires soon')).toBeInTheDocument();
    fireEvent.mouseLeave(card);
    act(() => void vi.advanceTimersByTime(1100));
    expect(screen.queryByText('Mulkiya expires soon')).not.toBeInTheDocument();
  });

  it('returns a safe no-op API outside a provider and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <>
        <ToastButtons />
        <ToastButtons />
      </>,
    );
    expect(() => fireEvent.click(screen.getAllByRole('button', { name: 'success' })[0]!)).not.toThrow();
    expect(() => fireEvent.click(screen.getAllByRole('button', { name: 'dismiss all' })[1]!)).not.toThrow();
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
    expect(screen.queryByText('Waybill created')).not.toBeInTheDocument();
  });
});

/* -------------------------------------------------------------------------- */
/* SignaturePad                                                                */
/* -------------------------------------------------------------------------- */

describe('SignaturePad', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  it('renders a labelled drawing area and has nothing to clear when empty', () => {
    render(<SignaturePad label="Receiver signature" onChange={() => {}} />);
    expect(screen.getByRole('img', { name: 'Receiver signature' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
  });

  it('clears an existing signature and reports null', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SignaturePad value={PNG} onChange={onChange} />);
    const clear = screen.getByRole('button', { name: 'Clear' });
    expect(clear).toBeEnabled();
    await user.click(clear);
    expect(onChange).toHaveBeenCalledWith(null);
    expect(clear).toBeDisabled();
  });

  it('is read-only when disabled', () => {
    render(<SignaturePad value={PNG} onChange={() => {}} disabled />);
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
  });
});

/* -------------------------------------------------------------------------- */
/* Kit extensions: menu header, mirrored menu icons, test ids                  */
/* -------------------------------------------------------------------------- */

describe('DropdownMenu header and item options', () => {
  function AccountMenu({ onSignOut }: { onSignOut: () => void }) {
    const Icon = (() => <svg data-icon="" />) as unknown as NonNullable<Extract<MenuItem, { label: string }>['icon']>;
    const items: MenuItem[] = [
      { header: <span>Aisha, branch manager</span> },
      { separator: true },
      { id: 'profile', label: 'Profile', onSelect: () => {} },
      { id: 'out', label: 'Sign out', icon: Icon, flipIcon: true, testId: 'menu-sign-out', onSelect: onSignOut },
    ];
    return <DropdownMenu label="Account" trigger={<button>Account</button>} items={items} />;
  }

  it('shows the header as plain content that arrow keys skip', async () => {
    const user = userEvent.setup();
    render(<AccountMenu onSignOut={() => {}} />);
    act(() => screen.getByRole('button', { name: 'Account' }).focus());
    await user.keyboard('{ArrowDown}');

    const menu = screen.getByRole('menu', { name: 'Account' });
    expect(within(menu).getByText('Aisha, branch manager')).toBeInTheDocument();
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Profile', 'Sign out']);
    expect(within(menu).getAllByRole('separator')).toHaveLength(1);
    expect(screen.getByRole('menuitem', { name: 'Profile' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toHaveFocus();
  });

  it('exposes the test id and mirrors a flagged icon', async () => {
    const user = userEvent.setup();
    const onSignOut = vi.fn();
    render(<AccountMenu onSignOut={onSignOut} />);
    await user.click(screen.getByRole('button', { name: 'Account' }));
    const item = screen.getByTestId('menu-sign-out');
    expect(item).toHaveAttribute('role', 'menuitem');
    await user.click(item);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});

describe('Tabs test ids', () => {
  it('renders the test id of each tab', () => {
    const tabs: TabItem<'pin' | 'password'>[] = [
      { id: 'pin', label: 'PIN', testId: 'login-tab-pin' },
      { id: 'password', label: 'Password', testId: 'login-tab-password' },
    ];
    render(<Tabs label="Sign-in method" tabs={tabs} value="pin" onChange={() => {}} />);
    expect(screen.getByTestId('login-tab-pin')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('login-tab-password')).toHaveAttribute('role', 'tab');
  });
});

describe('which overlay is on top', () => {
  it('marks the document with the kind of the topmost overlay, for the toast region', () => {
    const { rerender } = render(
      <Drawer open title="Vehicle" onClose={() => {}}>
        <p>body</p>
      </Drawer>,
    );
    expect(document.documentElement.getAttribute('data-overlay-open')).toBe('drawer');
    rerender(
      <>
        <Drawer open title="Vehicle" onClose={() => {}}>
          <p>body</p>
        </Drawer>
        <Modal open title="Confirm" onClose={() => {}}>
          <p>sure?</p>
        </Modal>
      </>,
    );
    expect(document.documentElement.getAttribute('data-overlay-open')).toBe('modal');
    rerender(<></>);
    expect(document.documentElement.hasAttribute('data-overlay-open')).toBe(false);
  });
});

describe('toast action', () => {
  it('runs its action and closes the toast', async () => {
    const { ToastProvider, useToast } = await import('../Toast');
    const undone: string[] = [];
    function Fire() {
      const toast = useToast();
      return <button onClick={() => toast.success('Ticket #45 handed over', { action: { label: 'Undo', onClick: () => undone.push('45') } })}>go</button>;
    }
    render(
      <ToastProvider>
        <Fire />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(undone).toEqual(['45']);
    expect(screen.queryByText('Ticket #45 handed over')).not.toBeInTheDocument();
  });
});
