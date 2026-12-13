/**
 * Regression tests from the adversarial review of the chart kit (brief R2).
 * Each `describe` pins down one defect that shipped in the first build.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettings } from '@/core/settings';
import {
  BarChart,
  ChartCard,
  ChartLegend,
  HeatmapChart,
  LineChart,
  Meter,
  SHARE_OTHER_ID,
  ShareBar,
  Sparkline,
  chartColorVar,
  chartTable,
  createSeriesColorMemory,
  formatAxis,
  formatValue,
  roundShares,
  type ChartDatum,
  type ChartSeries,
} from '../index';
import { placeTooltip } from '../Tooltip';
import { placeCategoryLabels } from '../parts';
import { decimalsForStep, thinTicks } from '../scale';
import { measureText } from '../text';

const CHART_WIDTH = 600;
class FixedWidthObserver {
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element) {
    this.callback([{ target, contentRect: { width: CHART_WIDTH, height: 0 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', FixedWidthObserver);
});
afterAll(() => {
  vi.unstubAllGlobals();
});
beforeEach(() => {
  act(() => useSettings.setState({ lang: 'en', theme: 'light' }));
});

const SECTORS: ChartSeries[] = [
  { id: 'logistics', label: 'Logistics' },
  { id: 'construction', label: 'Construction' },
  { id: 'restaurant', label: 'Restaurants' },
];
const MONTHS: ChartDatum[] = [
  { label: 'Jan', values: { logistics: 52, construction: 78, restaurant: 24 } },
  { label: 'Feb', values: { logistics: 55, construction: 81, restaurant: 26 } },
];
const without = (id: string) => SECTORS.filter((s) => s.id !== id);
const tooltip = () => document.querySelector('[data-chart-tooltip]');

/** Fill of each series' first bar, by series id. */
const barFills = (container: HTMLElement): Record<string, string | null> =>
  Object.fromEntries([...container.querySelectorAll('[data-chart-bar^="0-"]')].map((bar) => [bar.getAttribute('data-chart-bar')!.slice(2), bar.getAttribute('fill')]));
const legendColors = (list: HTMLElement): Record<string, string> =>
  Object.fromEntries(within(list).getAllByRole('listitem').map((li) => [li.textContent ?? '', (li.firstElementChild as HTMLElement).style.backgroundColor]));

/* ========================================================================== */

describe('colour follows the series, never its rank (recolour-on-filter)', () => {
  it('keeps the survivors on their colours when a series is filtered out — with no pinning by the caller', () => {
    const view = render(<BarChart data={MONTHS} series={SECTORS} ariaLabel="Revenue" />);
    expect(barFills(view.container)).toEqual({ logistics: 'var(--chart-1)', construction: 'var(--chart-2)', restaurant: 'var(--chart-3)' });

    view.rerender(<BarChart data={MONTHS} series={without('construction')} ariaLabel="Revenue" />);
    // restaurants stay aqua: they are NOT repainted orange for being second now
    expect(barFills(view.container)).toEqual({ logistics: 'var(--chart-1)', restaurant: 'var(--chart-3)' });
    // …and the chart's own legend says the same
    expect(legendColors(screen.getByRole('list', { name: 'Legend' }))).toEqual({ Logistics: 'var(--chart-1)', Restaurants: 'var(--chart-3)' });

    view.rerender(<BarChart data={MONTHS} series={SECTORS} ariaLabel="Revenue" />);
    expect(barFills(view.container)).toEqual({ logistics: 'var(--chart-1)', construction: 'var(--chart-2)', restaurant: 'var(--chart-3)' });
  });

  it('does the same for lines and for the parts of a share bar', () => {
    const lines = render(<LineChart data={MONTHS} series={SECTORS} ariaLabel="Lines" />);
    lines.rerender(<LineChart data={MONTHS} series={without('logistics')} ariaLabel="Lines" />);
    const strokes = Object.fromEntries([...lines.container.querySelectorAll('[data-chart-line]')].map((l) => [l.getAttribute('data-chart-line'), l.getAttribute('stroke')]));
    expect(strokes).toEqual({ construction: 'var(--chart-2)', restaurant: 'var(--chart-3)' });
    lines.unmount();

    const parts = [
      { id: 'dine', label: 'Dine-in', value: 40 },
      { id: 'take', label: 'Takeaway', value: 30 },
      { id: 'drive', label: 'Drive-up', value: 20 },
    ];
    const share = render(<ShareBar segments={parts} ariaLabel="Mix" />);
    share.rerender(<ShareBar segments={parts.filter((p) => p.id !== 'dine')} ariaLabel="Mix" />);
    const segments = [...share.container.querySelectorAll<HTMLElement>('[data-chart-segment]')];
    expect(segments.map((s) => [s.dataset.chartSegment, s.style.backgroundColor])).toEqual([
      ['take', 'var(--chart-2)'],
      ['drive', 'var(--chart-3)'],
    ]);
  });

  it('keeps a ChartCard legend and its chart in agreement through a filter and through the table view', async () => {
    const user = userEvent.setup();
    const card = (series: ChartSeries[]) => (
      <ChartCard title="Group revenue" legend={series} table={chartTable(MONTHS, series, { categoryHeader: 'Month' })}>
        <BarChart data={MONTHS} series={series} mode="stacked" ariaLabel="Revenue" />
      </ChartCard>
    );
    const view = render(card(SECTORS));
    view.rerender(card(without('construction')));
    const expected = { logistics: 'var(--chart-1)', restaurant: 'var(--chart-3)' };
    expect(barFills(view.container)).toEqual(expected);
    expect(legendColors(screen.getByRole('list', { name: 'Legend' }))).toEqual({ Logistics: 'var(--chart-1)', Restaurants: 'var(--chart-3)' });

    // the table view unmounts chart and legend; coming back must not re-deal the colours by position
    await user.click(screen.getByRole('button', { name: 'View as table' }));
    await user.click(screen.getByRole('button', { name: 'View as chart' }));
    expect(barFills(view.container)).toEqual(expected);
    expect(legendColors(screen.getByRole('list', { name: 'Legend' }))).toEqual({ Logistics: 'var(--chart-1)', Restaurants: 'var(--chart-3)' });
  });

  it('remembers colours by id: positions first, survivors fixed, newcomers in the lowest free slot', () => {
    const memory = createSeriesColorMemory();
    const list = (...ids: string[]) => ids.map((id) => ({ id }));
    // a first list is coloured exactly like chartColorVar(undefined, index)
    expect(memory.resolve(list('a', 'b', 'c'))).toEqual([1, 2, 3]);
    expect(memory.resolve(list('a', 'c'))).toEqual([1, 3]);
    // a newcomer never takes a colour that is on the chart, and never pushes a survivor
    expect(memory.resolve(list('d', 'a', 'c'))).toEqual([2, 1, 3]);
    // b comes back while d holds its old slot: b takes the lowest free one rather than repaint d
    expect(memory.resolve(list('a', 'b', 'c', 'd'))).toEqual([1, 4, 3, 2]);
    // resolving the same list again changes nothing (safe on every render, StrictMode included)
    expect(memory.resolve(list('a', 'b', 'c', 'd'))).toEqual([1, 4, 3, 2]);
  });

  it('gives a returning series its old colour back, and restarts at slot 1 for an unrelated list', () => {
    const memory = createSeriesColorMemory();
    const list = (...ids: string[]) => ids.map((id) => ({ id }));
    memory.resolve(list('a', 'b', 'c'));
    memory.resolve(list('a', 'c'));
    expect(memory.resolve(list('a', 'b', 'c'))).toEqual([1, 2, 3]);
    // a different subject altogether (another dimension) is not made to start at slot 4
    expect(memory.resolve(list('x', 'y'))).toEqual([1, 2]);
    // …and the first subject still gets its own colours when it returns
    expect(memory.resolve(list('c', 'a'))).toEqual([3, 1]);
  });

  it('never cycles: a ninth series is neutral, an explicit colour wins, a pinned list leaves the memory alone', () => {
    const memory = createSeriesColorMemory();
    const ten = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}` }));
    expect(memory.resolve(ten)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 'neutral', 'neutral']);
    // survivors of a filter keep what they had — the grey ones included
    expect(memory.resolve(ten.filter((s) => s.id !== 's1' && s.id !== 's4'))).toEqual([1, 3, 4, 6, 7, 8, 'neutral', 'neutral']);
    // a chart hands its legend a fully pinned list: that must not make the memory forget who is on the chart
    const filtered = ten.filter((s) => s.id !== 's1' && s.id !== 's4');
    expect(memory.resolve([{ id: 's0', color: 5 }, { id: 'zz', color: 'accent' }])).toEqual([5, 'accent']);
    expect(memory.resolve(filtered)).toEqual([1, 3, 4, 6, 7, 8, 'neutral', 'neutral']);
    expect(memory.resolve(ten)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 'neutral', 'neutral']);

    const mixed = createSeriesColorMemory();
    expect(mixed.resolve([{ id: 'a', color: 'good' }, { id: 'b' }, { id: 'c' }])).toEqual(['good', 2, 3]);
  });

  it('does not promote a grey ninth series into a freed colour when others are filtered out', () => {
    const ten: ChartSeries[] = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, label: `Series ${i + 1}` }));
    const data: ChartDatum[] = [{ label: 'Jan', values: Object.fromEntries(ten.map((s, i) => [s.id, 10 + i])) }];
    // In a card that was given no `legend`, the chart draws its own from a pinned copy of the series —
    // through the card's shared colour memory, which that pinned list must leave untouched.
    const card = (series: ChartSeries[]) => (
      <ChartCard title="Ten series">
        <BarChart data={data} series={series} mode="stacked" ariaLabel="Ten" />
      </ChartCard>
    );
    const view = render(card(ten));
    expect(barFills(view.container).s8).toBe('var(--chart-neutral)');
    view.rerender(card(ten.filter((s) => s.id !== 's1' && s.id !== 's4')));
    const fills = barFills(view.container);
    expect(fills.s8).toBe('var(--chart-neutral)');
    expect(fills.s9).toBe('var(--chart-neutral)');
    expect(fills.s2).toBe('var(--chart-3)');
    expect(legendColors(screen.getByRole('list', { name: 'Legend' }))['Series 9']).toBe('var(--chart-neutral)');
  });

  it('keeps a standalone legend stable too', () => {
    const view = render(<ChartLegend series={SECTORS} />);
    view.rerender(<ChartLegend series={without('logistics')} />);
    expect(legendColors(screen.getByRole('list', { name: 'Legend' }))).toEqual({ Construction: 'var(--chart-2)', Restaurants: 'var(--chart-3)' });
    // the pure helper is unchanged: position in, slot out
    expect(chartColorVar(undefined, 1)).toBe('var(--chart-2)');
  });
});

/* ========================================================================== */

describe('the browser does not add its own tooltip on top of the chart tooltip', () => {
  /**
   * Browsers (Chromium and Firefox alike) take a native tooltip from the nearest
   * <title> around the hovered element, stopping at the first one they find —
   * even an empty one. This mirrors that walk.
   */
  const nativeTooltipAt = (element: Element): string => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const attribute = node.getAttribute('title');
      if (attribute !== null) return attribute;
      const title = [...node.children].find((child) => child.tagName.toLowerCase() === 'title');
      if (title) return title.textContent ?? '';
      if (node.tagName.toLowerCase() === 'svg') break;
    }
    return '';
  };

  it.each([
    ['BarChart', <BarChart key="b" data={MONTHS} series={SECTORS} ariaLabel="Chart name" />],
    ['LineChart', <LineChart key="l" data={MONTHS} series={SECTORS} ariaLabel="Chart name" />],
    ['HeatmapChart', <HeatmapChart key="h" rows={['Sun', 'Mon']} columns={['08:00', '09:00']} values={[[1, 2], [3, 4]]} ariaLabel="Chart name" />],
  ])('%s keeps <title> for assistive tech but nothing under the pointer inherits it', (_name, chart) => {
    render(chart);
    const svg = screen.getByRole('img', { name: 'Chart name' });
    // the accessible name and description are still the first children of the <svg>
    expect([...svg.children].map((child) => child.tagName.toLowerCase())).toEqual(['title', 'desc', 'g']);
    expect(svg.children[0]!.textContent).toBe('Chart name');
    // every rendered mark, label and hit area resolves to an EMPTY native tooltip
    const painted = [...svg.querySelectorAll('rect, path, line, circle, text')];
    expect(painted.length).toBeGreaterThan(4);
    for (const element of painted) expect(nativeTooltipAt(element)).toBe('');
    // and a backdrop makes sure the pointer is never over bare <svg> (which would show the chart's name)
    const backdrop = svg.querySelector('g[data-chart-plot] > rect')!;
    expect(backdrop.getAttribute('pointer-events')).toBe('all');
    expect(Number(backdrop.getAttribute('width'))).toBe(CHART_WIDTH);
  });
});

/* ========================================================================== */

describe('the tooltip gives every label in full and never covers its mark', () => {
  const LONG = 'Sur Fisheries and Cold Stores Company for Marine Supplies and General Trading LLC';

  it('shows the full category and series names that the axis and legend had to shorten', () => {
    render(
      <BarChart
        data={[{ label: LONG, values: { a: 5 } }]}
        series={[{ id: 'a', label: 'Building materials, contracting and general maintenance services' }]}
        orientation="horizontal"
        ariaLabel="Customers"
      />,
    );
    const svg = screen.getByRole('img', { name: 'Customers' });
    expect(svg.querySelector('text.chart-label')!.textContent).toMatch(/…$/);
    fireEvent.keyDown(svg, { key: 'Home' });
    const tip = tooltip()!;
    expect(tip.textContent).toContain(LONG);
    expect(tip.textContent).toContain('Building materials, contracting and general maintenance services');
    // nothing in the tooltip is set to clip
    expect(tip.querySelector('.truncate')).toBeNull();
  });

  const viewport = { width: 390, height: 800 };
  const box = { width: 220, height: 120 };

  it('goes above the mark when neither side has room (a phone), and below it when above is taken', () => {
    const row = { x: 195, y: 400, placement: 'side' as const, avoid: { top: 384, bottom: 416 } };
    const above = placeTooltip(row, box, viewport, false);
    expect(above.top + box.height).toBeLessThanOrEqual(384);
    expect(above.left).toBe(85);

    const nearTop = placeTooltip({ ...row, y: 60, avoid: { top: 44, bottom: 76 } }, box, viewport, false);
    expect(nearTop.top).toBeGreaterThanOrEqual(76);
  });

  it('never slides over a horizontal bar: only the side beyond the row is free', () => {
    // a row that reaches from its name (x 33) to its value label (x 291); the tooltip would fit "before" the
    // anchor — which is on top of the bar — so it must go above the row instead
    const row = { x: 291, y: 400, placement: 'side' as const, avoid: { top: 384, bottom: 416, left: 33, right: 291 } };
    const placed = placeTooltip(row, { width: 206, height: 60 }, viewport, false);
    expect(placed.top + 60).toBeLessThanOrEqual(384);
    // with room past the row it sits beside the value label, as on a desktop
    expect(placeTooltip(row, { width: 206, height: 60 }, { width: 1280, height: 800 }, false)).toEqual({ left: 303, top: 370 });
    // mirrored: an RTL row reaches from its value label (x 99) to its name (x 357)
    const rtl = { x: 99, y: 400, placement: 'side' as const, avoid: { top: 384, bottom: 416, left: 99, right: 357 } };
    expect(placeTooltip(rtl, { width: 206, height: 60 }, viewport, true).top + 60).toBeLessThanOrEqual(384);
  });

  it('gives a horizontal bar chart tooltip the full reach of its row to keep clear of', () => {
    render(
      <BarChart
        data={[{ label: 'Ras Al Hadd Hospitality', values: { a: 86 } }, { label: 'Qalhat Steel', values: { a: 52 } }]}
        series={[{ id: 'a', label: 'Revenue' }]}
        orientation="horizontal"
        showValues
        ariaLabel="Rows"
      />,
    );
    const svg = screen.getByRole('img', { name: 'Rows' });
    const spy = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(206);
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
    const clientWidth = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(390);
    try {
      fireEvent.keyDown(svg, { key: 'Home' });
      // jsdom lays nothing out, so the chart sits at (0, 0): row one is centred on y = 20 and is 32px tall.
      // In a 390px viewport the 206px tooltip fits on neither free side, so it must clear the row vertically.
      const [, x, y] = (tooltip() as HTMLElement).style.transform.match(/translate\((-?\d+)px, (-?\d+)px\)/)!.map(Number);
      expect(x).toBeGreaterThanOrEqual(8);
      expect(y >= 36 || y + 60 <= 4).toBe(true);
    } finally {
      spy.mockRestore();
      height.mockRestore();
      clientWidth.mockRestore();
    }
  });

  it('sits beside the mark when there is room — after it in LTR, before it in RTL', () => {
    const wide = { width: 1280, height: 800 };
    const anchor = { x: 640, y: 400, placement: 'side' as const };
    expect(placeTooltip(anchor, box, wide, false).left).toBe(652);
    expect(placeTooltip(anchor, box, wide, true).left).toBe(640 - 12 - 220);
    // no room after it: flip to the other side rather than leave the viewport
    expect(placeTooltip({ ...anchor, x: 1200 }, box, wide, false).left).toBe(1200 - 12 - 220);
  });

  it('drops under the bar when there is no room above it, and always stays inside the viewport', () => {
    const bar = { x: 100, y: 30, placement: 'top' as const, avoid: { top: 30, bottom: 200 } };
    expect(placeTooltip(bar, box, viewport, false).top).toBe(212);
    for (const x of [-50, 0, 195, 390, 900]) {
      for (const y of [-50, 0, 400, 800, 2000]) {
        for (const placement of ['top', 'side'] as const) {
          const { left, top } = placeTooltip({ x, y, placement }, box, viewport, x % 2 === 0);
          expect(left).toBeGreaterThanOrEqual(8);
          expect(left + box.width).toBeLessThanOrEqual(viewport.width - 8);
          expect(top).toBeGreaterThanOrEqual(8);
          expect(top + box.height).toBeLessThanOrEqual(viewport.height - 8);
        }
      }
    }
  });

  it('lets a name in the other script read in its own direction (dir="auto")', () => {
    render(<BarChart data={[{ label: 'صناعات إسمنت الشرقية', values: { a: 5 } }]} series={[{ id: 'a', label: 'Revenue' }]} ariaLabel="Mixed" />);
    fireEvent.keyDown(screen.getByRole('img', { name: 'Mixed' }), { key: 'Home' });
    const title = [...tooltip()!.querySelectorAll('[dir="auto"]')].find((el) => el.textContent === 'صناعات إسمنت الشرقية');
    expect(title).toBeDefined();
  });
});

/* ========================================================================== */

describe('labels in the other script are cut at their own end', () => {
  it('marks legend names and share-bar names dir="auto"', () => {
    render(
      <>
        <ChartLegend series={[{ id: 'a', label: 'Al Sharqiyah Cement Industries' }]} />
        <ShareBar segments={[{ id: 'p', label: 'شركة صور للأسماك ومخازن التبريد', value: 4 }]} ariaLabel="Share" />
      </>,
    );
    expect(screen.getByText('Al Sharqiyah Cement Industries')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('شركة صور للأسماك ومخازن التبريد')).toHaveAttribute('dir', 'auto');
  });
});

/* ========================================================================== */

describe('a missing value is never drawn or read out as zero', () => {
  const DATA: ChartDatum[] = [
    { label: 'Jan', values: { a: 100 } },
    { label: 'Feb', values: { a: Number.NaN } },
    { label: 'Mar', values: {} },
    { label: 'Apr', values: { a: 0 } },
    { label: 'May', values: { a: Number.POSITIVE_INFINITY } },
  ];
  const ONE: ChartSeries[] = [{ id: 'a', label: 'Revenue' }];

  it('prints no value label for a bar that has no value, but keeps a real zero', () => {
    const { container } = render(<BarChart data={DATA} series={ONE} showValues ariaLabel="Gaps" />);
    expect([...container.querySelectorAll('text.chart-value')].map((t) => t.textContent)).toEqual(['100', '0']);
    expect(container.querySelectorAll('[data-chart-bar]')).toHaveLength(1);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|∞/);
  });

  it('says "—" in the tooltip instead of 0', () => {
    render(<BarChart data={DATA} series={ONE} ariaLabel="Gaps" />);
    const svg = screen.getByRole('img', { name: 'Gaps' });
    fireEvent.keyDown(svg, { key: 'Home' });
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(tooltip()!.textContent).toBe('FebRevenue—');
    fireEvent.keyDown(svg, { key: 'End' });
    expect(tooltip()!.textContent).toBe('MayRevenue—');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(tooltip()!.textContent).toBe('AprRevenue0');
  });

  it('totals a stack over the values it has, and shows "—" for a stack with none', () => {
    const two: ChartSeries[] = [...ONE, { id: 'b', label: 'Fuel' }];
    render(
      <BarChart
        data={[
          { label: 'Jan', values: { a: 100, b: Number.NaN } },
          { label: 'Feb', values: {} },
        ]}
        series={two}
        mode="stacked"
        ariaLabel="Stack"
      />,
    );
    const svg = screen.getByRole('img', { name: 'Stack' });
    fireEvent.keyDown(svg, { key: 'Home' });
    expect(tooltip()!.textContent).toBe('JanRevenue100Fuel—Total100');
    fireEvent.keyDown(svg, { key: 'End' });
    expect(tooltip()!.textContent).toBe('FebRevenue—Fuel—Total—');
  });

  it('shows the empty state for a line chart whose every reading is missing', () => {
    const view = render(<LineChart data={[{ label: 'Jan', values: {} }, { label: 'Feb', values: { a: Number.NaN } }]} series={ONE} ariaLabel="No readings" />);
    expect(screen.getByText('No data for this period')).toBeInTheDocument();
    expect(view.container.querySelector('svg')).toBeNull();
  });

  it('keeps NaN and Infinity out of a share bar', () => {
    expect(roundShares([3, Number.NaN, Number.POSITIVE_INFINITY, -2])).toEqual([100, 0, 0, 0]);
    const { container } = render(
      <ShareBar
        segments={[
          { id: 'a', label: 'A', value: 30 },
          { id: 'b', label: 'B', value: Number.NaN },
          { id: 'c', label: 'C', value: Number.POSITIVE_INFINITY },
          { id: 'd', label: 'D', value: 10 },
        ]}
        height={28}
        ariaLabel="Share"
      />,
    );
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|∞/);
    // both drawn blocks print their own share, so the legend repeats no percentage
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['A30', 'B0', 'C0', 'D10']);
    expect([...container.querySelectorAll<HTMLElement>('[data-chart-segment]')].map((s) => s.textContent)).toEqual(['75%', '25%']);
    expect([...container.querySelectorAll<HTMLElement>('[data-chart-segment]')].map((s) => s.dataset.chartSegment)).toEqual(['a', 'd']);
  });
});

/* ========================================================================== */

describe('small values are not rounded away', () => {
  it('formats a value below 1 with two significant digits instead of "0"', () => {
    expect(formatValue(0.0004)).toBe('0.0004');
    expect(formatValue(0.00123)).toBe('0.0012');
    expect(formatValue(0.31)).toBe('0.31');
    expect(formatValue(-0.05)).toBe('-0.05');
    expect(formatValue(0)).toBe('0');
    // unchanged at and above 1
    expect(formatValue(12.346)).toBe('12.35');
    expect(formatValue(1234567.891)).toBe('1,234,567.89');
  });

  it('gives an axis as many decimals as its tick step needs', () => {
    expect(decimalsForStep(20)).toBe(0);
    expect(decimalsForStep(0.5)).toBe(1);
    expect(decimalsForStep(0.25)).toBe(2);
    expect(decimalsForStep(0.0005)).toBe(4);
    expect([0, 0.0005, 0.001, 0.0015].map(formatAxis.forAxis(0.0015, 0.0005))).toEqual(['0', '0.0005', '0.001', '0.0015']);
    // an axis without a step behaves as before
    expect([0, 2_000, 4_000].map(formatAxis.forAxis(4_000))).toEqual(['0', '2,000', '4,000']);
  });

  it('never prints the same text on two ticks of a sub-unit axis', () => {
    const tiny: ChartDatum[] = Array.from({ length: 6 }, (_, i) => ({ label: `D${i}`, values: { a: 0.0004 * (i + 1) } }));
    const { container } = render(<BarChart data={tiny} series={[{ id: 'a', label: 'Rate' }]} showValues ariaLabel="Tiny" />);
    const ticks = [...container.querySelectorAll('text.chart-tick')].map((t) => t.textContent);
    expect(ticks.length).toBeGreaterThan(2);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect([...container.querySelectorAll('text.chart-value')].map((t) => t.textContent)).toEqual(['0.0004', '0.0008', '0.0012', '0.0016', '0.002', '0.0024']);
  });
});

/* ========================================================================== */

describe('a short or crowded chart degrades instead of colliding', () => {
  const NET: ChartDatum[] = [-6, -3, 2, 5, -1, 4].map((v, i) => ({ label: `M${i + 1}`, values: { net: v * 1000 } }));
  const ONE: ChartSeries[] = [{ id: 'net', label: 'Net result' }];
  const tickYs = (container: HTMLElement) => [...container.querySelectorAll('text.chart-tick')].map((t) => Number(t.getAttribute('y'))).sort((a, b) => a - b);

  it('drops value labels rather than squeeze the plot, and keeps tick labels a line apart', () => {
    const tall = render(<BarChart data={NET} series={ONE} showValues height={220} ariaLabel="Tall" />);
    expect(tall.container.querySelectorAll('text.chart-value').length).toBe(6);
    tall.unmount();

    const { container } = render(<BarChart data={NET} series={ONE} showValues height={80} ariaLabel="Short" />);
    expect(container.querySelectorAll('text.chart-value')).toHaveLength(0);
    expect(container.querySelectorAll('[data-chart-bar]')).toHaveLength(6);
    const ys = tickYs(container);
    expect(ys.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < ys.length; i += 1) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(18);
    // zero stays on the axis: bars are read from it
    expect([...container.querySelectorAll('text.chart-tick')].map((t) => t.textContent)).toContain('0');
  });

  it('thins ticks around zero and never returns touching neighbours', () => {
    const position = (t: number) => 100 - t; // 1px per unit
    expect(thinTicks([-20, -10, 0, 10, 20], position, 8)).toEqual([-20, -10, 0, 10, 20]);
    expect(thinTicks([-20, -10, 0, 10, 20], position, 18)).toEqual([-20, 0, 20]);
    expect(thinTicks([10, 20, 30, 40, 50, 60], position, 25)).toEqual([10, 40]);
    expect(thinTicks([0, 5], position, 18)).toEqual([0]);
    expect(thinTicks([], position, 18)).toEqual([]);
  });

  it('raises a height that leaves no room for a plot, for bars and lines alike', () => {
    const bars = render(<BarChart data={NET} series={ONE} height={10} ariaLabel="Too short" />);
    expect(screen.getByRole('img', { name: 'Too short' })).toHaveAttribute('height', '56');
    expect(bars.container.innerHTML).not.toMatch(/NaN/);
    bars.unmount();
    render(<LineChart data={NET} series={ONE} height={-40} ariaLabel="Negative height" />);
    expect(screen.getByRole('img', { name: 'Negative height' })).toHaveAttribute('height', '56');
  });

  it('names every n-th row and prints no values when horizontal bars are squeezed', () => {
    const rows: ChartDatum[] = Array.from({ length: 12 }, (_, i) => ({ label: `Customer ${i + 1}`, values: { net: 12 - i } }));
    const roomy = render(<BarChart data={rows} series={ONE} orientation="horizontal" showValues ariaLabel="Roomy" />);
    expect(roomy.container.querySelectorAll('text.chart-label')).toHaveLength(12);
    expect(roomy.container.querySelectorAll('text.chart-value')).toHaveLength(12);
    roomy.unmount();

    const { container } = render(<BarChart data={rows} series={ONE} orientation="horizontal" showValues height={110} ariaLabel="Squeezed" />);
    const names = [...container.querySelectorAll('text.chart-label')];
    expect(names.length).toBeLessThan(12);
    expect(names.length).toBeGreaterThan(1);
    const ys = names.map((n) => Number(n.getAttribute('y')));
    for (let i = 1; i < ys.length; i += 1) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(13);
    expect(container.querySelectorAll('text.chart-value')).toHaveLength(0);
    expect(container.querySelectorAll('[data-chart-bar]')).toHaveLength(12);
  });

  it('keeps 8px between neighbouring value labels or drops them all', () => {
    const many: ChartDatum[] = Array.from({ length: 40 }, (_, i) => ({ label: `D${i}`, values: { net: 100_000 + i } }));
    const crowded = render(<BarChart data={many} series={ONE} showValues ariaLabel="Crowded" />);
    expect(crowded.container.querySelectorAll('text.chart-value')).toHaveLength(0);
    expect(crowded.container.querySelectorAll('[data-chart-bar]')).toHaveLength(40);
    crowded.unmount();

    // whatever the number of bars: labels are either all there with air between them, or not there at all
    let shown = 0;
    let dropped = 0;
    for (let count = 2; count <= 24; count += 1) {
      const data: ChartDatum[] = Array.from({ length: count }, (_, i) => ({ label: `D${i}`, values: { net: 176_600 } }));
      const view = render(<BarChart data={data} series={ONE} showValues ariaLabel={`Bars ${count}`} />);
      const labels = [...view.container.querySelectorAll('text.chart-value')];
      if (labels.length === 0) dropped += 1;
      else {
        shown += 1;
        expect(labels).toHaveLength(count);
        const pitch = Math.abs(Number(labels[1]!.getAttribute('x')) - Number(labels[0]!.getAttribute('x')));
        expect(pitch - measureText(labels[0]!.textContent ?? '', { size: 12, weight: 500 })).toBeGreaterThanOrEqual(8);
      }
      view.unmount();
    }
    expect(shown).toBeGreaterThan(3);
    expect(dropped).toBeGreaterThan(3);
  });

  it('thins heatmap row names on tight rows and narrows the gap between small cells', () => {
    const rows = Array.from({ length: 10 }, (_, i) => `Row ${i + 1}`);
    const columns = Array.from({ length: 60 }, (_, i) => `C${i}`);
    const values = rows.map((_, r) => columns.map((__, c) => r + c));
    const { container } = render(<HeatmapChart rows={rows} columns={columns} values={values} cellHeight={8} ariaLabel="Dense" />);
    const names = [...container.querySelectorAll('text.chart-label')];
    expect(names.map((n) => n.textContent)).toEqual(['Row 1', 'Row 3', 'Row 5', 'Row 7', 'Row 9']);
    // 60 columns in ~550px: each cell keeps most of its 9px pitch instead of losing 2px to a gap
    const cell = container.querySelector('[data-chart-cell="0-0"]')!;
    const next = container.querySelector('[data-chart-cell="0-1"]')!;
    const pitch = Number(next.getAttribute('x')) - Number(cell.getAttribute('x'));
    expect(Number(cell.getAttribute('width')) / pitch).toBeGreaterThan(0.8);
    expect(container.innerHTML).not.toMatch(/NaN/);
  });

  it('shrinks the sparkline end dot with its height so the line keeps its shape', () => {
    const { container } = render(
      <>
        <Sparkline values={[3, 9, 2, 8]} ariaLabel="Default" />
        <Sparkline values={[3, 9, 2, 8]} width={40} height={14} ariaLabel="Small" />
      </>,
    );
    const [normal, small] = [...container.querySelectorAll('svg')];
    expect(Number(normal!.querySelector('circle')!.getAttribute('r'))).toBe(4);
    expect(Number(small!.querySelector('circle')!.getAttribute('r'))).toBeLessThan(3);
    // the small one still spans most of its height (it used to be flattened into 2px)
    const ys = [...small!.querySelector('path')!.getAttribute('d')!.matchAll(/,(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(7);
    expect(container.innerHTML).not.toMatch(/NaN/);
  });
});

/* ========================================================================== */

describe('category labels: thin short ones, shorten long ones', () => {
  const centers = (step: number) => (index: number) => 40 + step * (index + 0.5);

  it('thins out short labels whole — never truncates a date to make it fit', () => {
    const dates = Array.from({ length: 12 }, (_, i) => `Sept 20${10 + i}`);
    const placed = placeCategoryLabels(dates, centers(50), 50, { min: 0, max: 640 });
    expect(placed.length).toBeLessThan(12);
    for (const label of placed) expect(label.text).not.toMatch(/…/);
  });

  it('keeps one label per bar for long names, shortened, while each band can hold a readable stub', () => {
    const names = ['Sur Fisheries and Cold Stores Company', 'Jalan Bani Bu Ali Farms Cooperative', 'Oman Gulf Building Materials Trading', 'Al Sharqiyah Cement Industries'];
    const placed = placeCategoryLabels(names, centers(60), 60, { min: 0, max: 320 });
    expect(placed.map((p) => p.index)).toEqual([0, 1, 2, 3]);
    for (const label of placed) expect(label.text).toMatch(/…$/);
  });

  it('still thins long names when bands are too narrow for even a stub', () => {
    const names = Array.from({ length: 40 }, (_, i) => `Customer with a long trading name ${i}`);
    const placed = placeCategoryLabels(names, centers(14), 14, { min: 0, max: 640 });
    expect(placed.length).toBeLessThan(15);
    expect(placed.length).toBeGreaterThan(2);
  });
});

/* ========================================================================== */

describe('share bar: eight colours, then one "Other"', () => {
  it('folds parts beyond the eighth into a single neutral part instead of several greys', () => {
    const parts = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, label: `Part ${i + 1}`, value: 12 - i }));
    const { container } = render(<ShareBar segments={parts} ariaLabel="Twelve parts" />);
    const segments = [...container.querySelectorAll<HTMLElement>('[data-chart-segment]')];
    expect(segments).toHaveLength(9);
    expect(segments.map((s) => s.style.backgroundColor)).toEqual([...Array.from({ length: 8 }, (_, i) => `var(--chart-${i + 1})`), 'var(--chart-neutral)']);
    expect(segments[8]!.dataset.chartSegment).toBe(SHARE_OTHER_ID);
    // 4 + 3 + 2 + 1 = 10 of 78
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toHaveLength(9);
    expect(items[8]).toBe('Other (4)1013%');
  });

  it('leaves eight parts or fewer exactly as given', () => {
    const parts = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, label: `Part ${i + 1}`, value: 1 }));
    const { container } = render(<ShareBar segments={parts} ariaLabel="Eight parts" />);
    expect(container.querySelectorAll('[data-chart-segment]')).toHaveLength(8);
    expect(container.querySelector(`[data-chart-segment="${SHARE_OTHER_ID}"]`)).toBeNull();
  });
});

/* ========================================================================== */

describe('meter', () => {
  it('stretches the scale to a target beyond the limit instead of dropping it', () => {
    render(<Meter label="Stock cover" value={60} max={100} target={130} />);
    const meter = screen.getByRole('meter', { name: 'Stock cover' });
    expect(meter).toHaveAttribute('aria-valuemax', '130');
    expect(meter.querySelector('[data-chart-target]')).not.toBeNull();
    expect(meter.getAttribute('aria-valuetext')).toContain('Target');
    expect(meter.getAttribute('aria-valuetext')).toContain('Limit');
    expect(screen.getByText(/Target/)).toBeInTheDocument();
  });

  it('ignores a target that is not a usable number', () => {
    render(<Meter label="Bad target" value={60} target={Number.NaN} />);
    const meter = screen.getByRole('meter', { name: 'Bad target' });
    expect(meter.querySelector('[data-chart-target]')).toBeNull();
    expect(meter).toHaveAttribute('aria-valuemax', '100');
  });
});

/* ========================================================================== */

describe('keyboard tooltip survives the scroll that focus causes', () => {
  it('follows its chart when the page scrolls, while a pointer tooltip is dismissed', () => {
    render(<BarChart data={MONTHS} series={SECTORS} ariaLabel="Scroll" />);
    const svg = screen.getByRole('img', { name: 'Scroll' });
    fireEvent.keyDown(svg, { key: 'Home' });
    expect(tooltip()).not.toBeNull();
    // tabbing to a chart below the fold scrolls it into view right after focus
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(tooltip()).not.toBeNull();
    expect(tooltip()!.textContent).toContain('Jan');

    fireEvent.keyDown(svg, { key: 'Escape' });
    fireEvent.pointerMove(svg.querySelector('rect[fill="transparent"]')!, { clientX: 300, clientY: 80 });
    expect(tooltip()).not.toBeNull();
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(tooltip()).toBeNull();
  });
});

/* ========================================================================== */

describe('texture is an opt-in backup channel that follows the series', () => {
  it('keeps each bar series on its own angle after a filter', () => {
    const view = render(<BarChart data={MONTHS} series={SECTORS} mode="stacked" ariaLabel="Texture" />);
    const angles = () => {
      const layer = view.container.querySelector('g.chart-texture')!;
      const ids = [...layer.querySelectorAll('pattern')].map((p) => p.id);
      const fills = [...layer.querySelectorAll('path')].map((p) => ids.indexOf(p.getAttribute('fill')!.slice(5, -1)));
      const bars = [...view.container.querySelectorAll('[data-chart-bar^="0-"]')].map((b) => b.getAttribute('data-chart-bar')!.slice(2));
      return Object.fromEntries(bars.map((id, i) => [id, fills[i]]));
    };
    expect(angles()).toEqual({ logistics: 0, construction: 1, restaurant: 0 });
    view.rerender(<BarChart data={MONTHS} series={without('logistics')} mode="stacked" ariaLabel="Texture" />);
    // construction keeps 135°, restaurants keep 45° — they are not re-dealt by position
    expect(angles()).toEqual({ construction: 1, restaurant: 0 });
  });

  it('carries the sign of a diverging heatmap in the angle, and leaves the midpoint and gaps plain', () => {
    const { container } = render(
      <HeatmapChart rows={['A']} columns={['1', '2', '3', '4']} values={[[-10, 0, 10, Number.NaN]]} scale="diverging" ariaLabel="Variance" />,
    );
    const layer = container.querySelector('g.chart-texture')!;
    expect([...layer.querySelectorAll('pattern')].map((p) => p.getAttribute('patternTransform'))).toEqual(['rotate(45)', 'rotate(135)']);
    const ids = [...layer.querySelectorAll('pattern')].map((p) => p.id);
    const textured = [...layer.querySelectorAll(':scope > rect')].map((r) => ids.indexOf(r.getAttribute('fill')!.slice(5, -1)));
    expect(textured).toEqual([0, 1]);
    // a sequential heatmap is ordered by lightness alone and needs no texture
    const sequential = render(<HeatmapChart rows={['A']} columns={['1', '2']} values={[[1, 2]]} ariaLabel="Sequential" />);
    expect(sequential.container.querySelector('g.chart-texture')).toBeNull();
  });
});

describe('chart table cells write figures like <Money>', () => {
  it('an amount or a percentage is left to right; other text keeps its own direction', async () => {
    const { FigureCell } = await import('../ChartCard');
    const { container } = render(
      <>
        <FigureCell text={'1,234.500 ر.ع.‏'} />
        <FigureCell text="OMR 12.000" />
        <FigureCell text="-3.5%" />
        <FigureCell text="متأخر 3 أيام" />
      </>,
    );
    const spans = Array.from(container.querySelectorAll('span'));
    expect(spans.map((span) => span.classList.contains('num'))).toEqual([true, true, true, false]);
    expect(spans[3]).toHaveAttribute('dir', 'auto');
  });
});
