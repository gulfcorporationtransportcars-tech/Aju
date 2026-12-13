import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettings } from '@/core/settings';
import {
  BarChart,
  CHART_OTHER_KEY,
  ChartCard,
  ChartLegend,
  HeatmapChart,
  LineChart,
  Meter,
  ShareBar,
  Sparkline,
  bandCenter,
  barGeometry,
  chartColorVar,
  chartTable,
  formatAxis,
  formatAxisOMR,
  formatCompact,
  formatValue,
  heatScale,
  labelStride,
  pinSeriesColors,
  pointPosition,
  resolveChartColor,
  roundShares,
  valueScale,
  type ChartDatum,
  type ChartSeries,
} from '../index';
import { barPath } from '../scale';
import { fitText, textDirection } from '../text';

/** jsdom has no layout: report a fixed container width the way a browser's ResizeObserver would. */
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

const setLang = (lang: 'ar' | 'en') => act(() => useSettings.setState({ lang }));

const SERIES: ChartSeries[] = [
  { id: 'revenue', label: 'Freight revenue' },
  { id: 'fuel', label: 'Fuel' },
];
const DATA: ChartDatum[] = [
  { label: 'Jan', values: { revenue: 42_000, fuel: 11_000 } },
  { label: 'Feb', values: { revenue: 51_500, fuel: 12_400 } },
  { label: 'Mar', values: { revenue: 47_250, fuel: 9_800 } },
];

/** Left edge of every drawn bar, keyed `"<categoryIndex>-<seriesId>"`. */
function barLefts(container: HTMLElement): Record<string, number> {
  const out: Record<string, number> = {};
  container.querySelectorAll<SVGPathElement>('[data-chart-bar]').forEach((path) => {
    const numbers = (path.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
    // Every bar path is built from x / x1 pairs — the smallest x is its left edge.
    const xs = [...(path.getAttribute('d') ?? '').matchAll(/[MH](-?\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]));
    out[path.getAttribute('data-chart-bar')!] = Math.min(...(xs.length ? xs : numbers));
  });
  return out;
}

describe('value scale and ticks', () => {
  it('rounds the domain to clean ticks', () => {
    const scale = valueScale([12, 97]);
    expect(scale.domain).toEqual([0, 100]);
    expect(scale.ticks).toEqual([0, 20, 40, 60, 80, 100]);
  });

  it('anchors the axis at a zero baseline even when the data starts far above it', () => {
    const scale = valueScale([40_000, 90_000]);
    expect(scale.domain[0]).toBe(0);
    expect(scale.domain[1]).toBeGreaterThanOrEqual(90_000);
    expect(scale.ticks[0]).toBe(0);
  });

  it('extends below zero for negative values and keeps zero as a tick', () => {
    const scale = valueScale([-30, 50]);
    expect(scale.domain[0]).toBeLessThanOrEqual(-30);
    expect(scale.domain[1]).toBeGreaterThanOrEqual(50);
    expect(scale.ticks).toContain(0);
    expect([...scale.ticks].sort((a, b) => a - b)).toEqual(scale.ticks);
  });

  it('handles all-negative data by keeping zero at the top of the domain', () => {
    const scale = valueScale([-8, -3]);
    expect(scale.domain[1]).toBe(0);
    expect(scale.domain[0]).toBeLessThanOrEqual(-8);
  });

  it('keeps a quiet zero baseline for all-zero and empty data', () => {
    expect(valueScale([0, 0, 0])).toEqual({ domain: [0, 1], ticks: [0] });
    expect(valueScale([])).toEqual({ domain: [0, 1], ticks: [0] });
  });

  it('starts at `min` instead of zero when asked, and ignores non-finite values', () => {
    const scale = valueScale([85, 97, Number.NaN, Infinity], { min: 80 });
    expect(scale.domain).toEqual([80, 100]);
  });

  it('gives a lone non-zero value room when zero is not required', () => {
    const scale = valueScale([250], { includeZero: false });
    expect(scale.domain[0]).toBeLessThan(250);
    expect(scale.domain[1]).toBeGreaterThan(250);
  });
});

describe('layout helpers', () => {
  it('mirrors band and point positions for RTL', () => {
    expect(bandCenter(0, 4, 100, 400)).toBe(150);
    expect(bandCenter(0, 4, 100, 400, true)).toBe(450);
    expect(bandCenter(3, 4, 100, 400, true)).toBe(150);
    expect(pointPosition(0, 5, 0, 300)).toBeLessThan(pointPosition(4, 5, 0, 300));
    expect(pointPosition(0, 5, 0, 300, true)).toBeGreaterThan(pointPosition(4, 5, 0, 300, true));
    expect(pointPosition(0, 1, 0, 300)).toBe(150);
  });

  it('caps bars at 24px, never fills the band and keeps at least 1px when crowded', () => {
    expect(barGeometry(200).thickness).toBe(24);
    expect(barGeometry(30).thickness).toBeLessThan(30);
    expect(barGeometry(4).thickness).toBeGreaterThanOrEqual(1);
    const grouped = barGeometry(60, 3);
    expect(grouped.gap).toBe(2);
    expect(grouped.thickness * 3 + grouped.gap * 2).toBeLessThanOrEqual(60);
  });

  it('thins out axis labels when bands are narrower than the labels', () => {
    expect(labelStride(12, 60, 30)).toBe(1);
    expect(labelStride(45, 12, 30)).toBe(4);
    expect(labelStride(1, 12, 300)).toBe(1);
  });

  it('rounds only the data end of a bar', () => {
    expect(barPath(10, 20, 12, 80, 'top')).toBe('M10,100V24Q10,20 14,20H18Q22,20 22,24V100Z');
    expect(barPath(10, 20, 12, 80, 'none')).toBe('M10,20H22V100H10Z');
    // a sliver never gets a radius larger than itself
    expect(barPath(0, 0, 12, 1, 'top')).toContain('Q0,0 1,0');
  });

  it('formats values with grouped thousands and compact axis ticks', () => {
    expect(formatValue(1234567.891)).toBe('1,234,567.89');
    expect(formatCompact(12_500)).toBe('12.5K');
    expect(formatCompact(1_250_000)).toBe('1.25M');
    // one style per axis: in full below 10,000, compact once the axis reaches it
    expect([0, 2_000, 4_000].map(formatAxis.forAxis(4_000))).toEqual(['0', '2,000', '4,000']);
    expect([0, 5_000, 10_000].map(formatAxis.forAxis(10_000))).toEqual(['0', '5K', '10K']);
    // baisa in, rials out
    expect([0, 5_000_000, 10_000_000].map(formatAxisOMR.forAxis(10_000_000))).toEqual(['0', '5K', '10K']);
    expect(formatAxisOMR(1_250_500)).toBe('1,250.5');
    expect(formatAxisOMR(176_600_000)).toBe('176.6K');
  });

  it('reads the base direction of a label from its first strong character', () => {
    expect(textDirection('إيرادات الشحن')).toBe('rtl');
    expect(textDirection('Freight revenue')).toBe('ltr');
    expect(textDirection('12,480.500')).toBe('ltr');
    expect(textDirection('12,480.500 ر.ع.')).toBe('rtl');
    expect(textDirection('WB-2026-00042')).toBe('ltr');
  });

  it('truncates long labels with an ellipsis instead of clipping them', () => {
    const label = 'Sur Fisheries and Cold Stores Company';
    const fitted = fitText(label, 80);
    expect(fitted.truncated).toBe(true);
    expect(fitted.text.endsWith('…')).toBe(true);
    expect(fitted.text.length).toBeLessThan(label.length);
    expect(fitted.width).toBeLessThanOrEqual(80);
    expect(fitText('Jan', 80)).toMatchObject({ text: 'Jan', truncated: false });
  });
});

describe('colour slots', () => {
  it('assigns the eight categorical slots in fixed order and never cycles', () => {
    expect(Array.from({ length: 8 }, (_, i) => chartColorVar(undefined, i))).toEqual([
      'var(--chart-1)',
      'var(--chart-2)',
      'var(--chart-3)',
      'var(--chart-4)',
      'var(--chart-5)',
      'var(--chart-6)',
      'var(--chart-7)',
      'var(--chart-8)',
    ]);
    // a 9th series folds into the neutral "Other" grey rather than repeating slot 1
    expect(chartColorVar(undefined, 8)).toBe('var(--chart-neutral)');
    expect(resolveChartColor(undefined, 20)).toBe('neutral');
  });

  it('lets an explicit colour win over the position', () => {
    expect(chartColorVar(5, 0)).toBe('var(--chart-5)');
    expect(chartColorVar('accent', 3)).toBe('var(--accent)');
    expect(chartColorVar('good', 0)).toBe('var(--chart-good)');
    expect(chartColorVar('warn', 0)).toBe('var(--chart-warn)');
    expect(chartColorVar('bad', 0)).toBe('var(--chart-bad)');
    expect(chartColorVar('neutral', 0)).toBe('var(--chart-neutral)');
  });

  it('keeps every survivor on its colour when a series is removed', () => {
    const all: ChartSeries[] = [
      { id: 'logistics', label: 'Logistics' },
      { id: 'construction', label: 'Construction' },
      { id: 'restaurant', label: 'Restaurants' },
    ];
    const pinned = pinSeriesColors(all);
    expect(pinned.map((s) => s.color)).toEqual([1, 2, 3]);
    const survivors = pinned.filter((s) => s.id !== 'construction');
    expect(survivors.map((s, i) => chartColorVar(s.color, i))).toEqual(['var(--chart-1)', 'var(--chart-3)']);

    // and the chart paints the survivor with the pinned slot, not its new position
    const { container } = render(<BarChart data={[{ label: 'Q1', values: { logistics: 5, restaurant: 3 } }]} series={survivors} ariaLabel="Revenue" />);
    const fills = [...container.querySelectorAll('[data-chart-bar]')].map((bar) => bar.getAttribute('fill'));
    expect(fills).toEqual(['var(--chart-1)', 'var(--chart-3)']);
  });

  it('carries an alternating 45° / 135° texture layer for print and forced colours', () => {
    const { container, rerender } = render(<BarChart data={DATA} series={SERIES} mode="stacked" ariaLabel="Stacked" />);
    const layer = container.querySelector('g.chart-texture')!;
    const patterns = [...layer.querySelectorAll('pattern')];
    expect(patterns.map((p) => p.getAttribute('patternTransform'))).toEqual(['rotate(45)', 'rotate(135)']);
    const fills = [...layer.querySelectorAll('path')].slice(0, 2).map((path) => path.getAttribute('fill'));
    expect(fills).toEqual([`url(#${patterns[0]!.id})`, `url(#${patterns[1]!.id})`]);
    // one series has one colour — nothing to tell apart
    rerender(<BarChart data={DATA} series={[SERIES[0]!]} ariaLabel="Single" />);
    expect(container.querySelector('g.chart-texture')).toBeNull();
  });

  it('renders the legend in series order with matching swatches', () => {
    render(<ChartLegend series={SERIES} />);
    const items = within(screen.getByRole('list', { name: 'Legend' })).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['Freight revenue', 'Fuel']);
    expect((items[1]!.firstElementChild as HTMLElement).style.backgroundColor).toBe('var(--chart-2)');
  });
});

describe('RTL', () => {
  it('runs the category axis right-to-left and mirrors the bars inside a group', () => {
    const view = render(<BarChart data={DATA} series={SERIES} ariaLabel="Revenue and fuel" />);
    const ltr = barLefts(view.container);
    expect(ltr['0-revenue']).toBeLessThan(ltr['1-revenue']!);
    expect(ltr['1-revenue']).toBeLessThan(ltr['2-revenue']!);
    expect(ltr['0-revenue']).toBeLessThan(ltr['0-fuel']!);

    setLang('ar');
    const rtl = barLefts(view.container);
    expect(rtl['0-revenue']).toBeGreaterThan(rtl['1-revenue']!);
    expect(rtl['1-revenue']).toBeGreaterThan(rtl['2-revenue']!);
    expect(rtl['0-revenue']).toBeGreaterThan(rtl['0-fuel']!);
    // a true mirror: the first bar is as far from the right edge as it was from the left, less the value-axis gutter
    expect(rtl['0-revenue']).toBeGreaterThan(CHART_WIDTH / 2);
    expect(ltr['0-revenue']).toBeLessThan(CHART_WIDTH / 2);
  });

  it('moves the value axis to the right and anchors its labels by content direction', () => {
    const view = render(<BarChart data={DATA} series={SERIES} ariaLabel="Revenue and fuel" />);
    const tickX = () => Number([...view.container.querySelectorAll('text.chart-tick')][0]!.getAttribute('x'));
    expect(tickX()).toBeLessThan(CHART_WIDTH / 2);
    setLang('ar');
    expect(tickX()).toBeGreaterThan(CHART_WIDTH / 2);
    // numbers stay left-to-right in an RTL page
    view.container.querySelectorAll('text.chart-tick').forEach((tick) => expect(tick.getAttribute('direction')).toBe('ltr'));
  });

  it('grows horizontal bars leftwards from a zero on the right', () => {
    const one: ChartSeries[] = [{ id: 'revenue', label: 'Revenue' }];
    const rows: ChartDatum[] = [
      { label: 'صناعات إسمنت الشرقية', values: { revenue: 100 } },
      { label: 'رأس الحد للضيافة', values: { revenue: 40 } },
    ];
    const edges = (container: HTMLElement) =>
      [...container.querySelectorAll('[data-chart-bar]')].map((bar) => {
        const xs = [...bar.getAttribute('d')!.matchAll(/[MH](-?\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]));
        return { left: Math.min(...xs), right: Math.max(...xs) };
      });
    const view = render(<BarChart data={rows} series={one} orientation="horizontal" ariaLabel="Customers" />);
    const ltr = edges(view.container);
    expect(ltr[0]!.left).toBe(ltr[1]!.left); // shared baseline on the left
    expect(ltr[0]!.right).toBeGreaterThan(ltr[1]!.right);

    setLang('ar');
    const rtl = edges(view.container);
    expect(rtl[0]!.right).toBe(rtl[1]!.right); // shared baseline on the right
    expect(rtl[0]!.left).toBeLessThan(rtl[1]!.left);
    // Arabic names are set right-to-left and pinned to the right edge
    const name = view.container.querySelector('text.chart-label')!;
    expect(name.getAttribute('direction')).toBe('rtl');
    expect(Number(name.getAttribute('x'))).toBe(CHART_WIDTH);
  });

  it('flags chosen points with a ringed dot in the status colour, consecutive ones included', () => {
    const { container } = render(
      <LineChart
        data={DATA}
        series={[SERIES[0]!]}
        ariaLabel="Fuel efficiency"
        marks={[
          { index: 1, tone: 'warn' },
          { index: 2, tone: 'bad' },
        ]}
      />,
    );
    const marks = container.querySelectorAll('[data-chart-mark]');
    expect(marks).toHaveLength(2);
    expect(marks[0]).toHaveAttribute('fill', 'var(--chart-warn)');
    expect(marks[1]).toHaveAttribute('fill', 'var(--chart-bad)');
  });

  it('runs a line chart right-to-left', () => {
    const view = render(<LineChart data={DATA} series={[SERIES[0]!]} ariaLabel="Revenue" />);
    const startX = () => Number(view.container.querySelector('[data-chart-line]')!.getAttribute('d')!.match(/^M(-?\d+(?:\.\d+)?)/)![1]);
    const ltrStart = startX();
    setLang('ar');
    expect(startX()).toBeGreaterThan(ltrStart);
  });
});

describe('empty and degenerate data', () => {
  it('shows the bilingual no-data message at the same height', () => {
    const view = render(<BarChart data={[]} series={SERIES} height={200} ariaLabel="Freight revenue" />);
    const empty = screen.getByText('No data for this period');
    expect(empty).toHaveStyle({ height: '200px' });
    expect(screen.getByRole('img', { name: /Freight revenue/ })).toBe(empty);
    expect(view.container.querySelector('svg')).toBeNull();
    // no legend for a chart with nothing in it
    expect(screen.queryByRole('list')).toBeNull();

    setLang('ar');
    expect(screen.getByText('لا توجد بيانات لهذه الفترة')).toBeInTheDocument();
  });

  it('shows the message for every chart type with nothing to plot', () => {
    render(
      <>
        <LineChart data={[]} series={SERIES} ariaLabel="Line" />
        <HeatmapChart rows={[]} columns={[]} values={[]} ariaLabel="Heat" />
        <ShareBar segments={[{ id: 'a', label: 'A', value: 0 }]} ariaLabel="Share" />
        <BarChart data={DATA} series={[]} ariaLabel="No series" />
      </>,
    );
    expect(screen.getAllByText('No data for this period')).toHaveLength(4);
  });

  it('draws nothing but the baseline for all-zero data', () => {
    const { container } = render(<BarChart data={[{ label: 'Mon', values: { fuel: 0 } }]} series={[SERIES[1]!]} ariaLabel="Zero" />);
    expect(container.querySelectorAll('[data-chart-bar]')).toHaveLength(0);
    expect(container.querySelector('line.chart-axis')).not.toBeNull();
    expect([...container.querySelectorAll('text.chart-tick')].map((t) => t.textContent)).toEqual(['0']);
  });

  it('draws negative bars below the baseline', () => {
    const { container } = render(
      <BarChart
        data={[
          { label: 'May', values: { net: -6_000 } },
          { label: 'Jun', values: { net: 4_000 } },
        ]}
        series={[{ id: 'net', label: 'Net result' }]}
        ariaLabel="Net result"
      />,
    );
    const baseline = Number(container.querySelector('line.chart-axis')!.getAttribute('y1'));
    const [loss, profit] = [...container.querySelectorAll('[data-chart-bar]')].map((bar) => {
      const ys = [...bar.getAttribute('d')!.matchAll(/[MV,](-?\d+(?:\.\d+)?)(?=[VQHZ ]|$)/g)].map((match) => Number(match[1]));
      return { top: Math.min(...ys), bottom: Math.max(...ys) };
    });
    expect(loss!.top).toBeGreaterThanOrEqual(Math.floor(baseline));
    expect(loss!.bottom).toBeGreaterThan(baseline);
    expect(profit!.bottom).toBeLessThanOrEqual(Math.ceil(baseline));
    expect(profit!.top).toBeLessThan(baseline);
  });

  it('marks a single point so it is not lost', () => {
    const { container } = render(<LineChart data={[{ label: 'Today', values: { revenue: 480 } }]} series={[SERIES[0]!]} ariaLabel="First day" />);
    expect(container.querySelectorAll('circle')).toHaveLength(1);
  });

  it('thins out the axis labels of a 45-category chart and truncates long ones', () => {
    const many: ChartDatum[] = Array.from({ length: 45 }, (_, i) => ({ label: `Day ${i + 1}`, values: { fuel: i + 1 } }));
    const { container } = render(<BarChart data={many} series={[SERIES[1]!]} ariaLabel="Trips" />);
    expect(container.querySelectorAll('[data-chart-bar]')).toHaveLength(45);
    const labels = container.querySelectorAll('text.chart-label');
    expect(labels.length).toBeGreaterThan(3);
    expect(labels.length).toBeLessThan(20);

    const long = render(
      <BarChart
        data={[{ label: 'Jalan Bani Bu Ali Farms Cooperative Society for Dates and Livestock', values: { fuel: 3 } }]}
        series={[SERIES[1]!]}
        orientation="horizontal"
        ariaLabel="Long"
      />,
    );
    expect(long.container.querySelector('text.chart-label')!.textContent).toMatch(/…$/);
  });

  it('folds categories beyond maxBars into one "Other" bar', () => {
    const onSelect = vi.fn();
    const five: ChartDatum[] = [10, 8, 6, 4, 2].map((v, i) => ({ label: `Customer ${i + 1}`, values: { fuel: v } }));
    const { container } = render(<BarChart data={five} series={[SERIES[1]!]} orientation="horizontal" maxBars={3} ariaLabel="Top" onSelect={onSelect} />);
    const bars = container.querySelectorAll('[data-chart-bar]');
    expect(bars).toHaveLength(3);
    expect([...container.querySelectorAll('text.chart-label')].map((t) => t.textContent)).toEqual(['Customer 1', 'Customer 2', 'Other (3)']);
    expect(bars[2]!.getAttribute('fill')).toBe('var(--chart-neutral)');

    const svg = screen.getByRole('img', { name: 'Top' });
    fireEvent.keyDown(svg, { key: 'End' });
    fireEvent.keyDown(svg, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith({ label: 'Other (3)', key: CHART_OTHER_KEY, values: { fuel: 12 } });
  });
});

describe('accessibility', () => {
  it('exposes every chart as an image with its label', () => {
    render(
      <>
        <BarChart data={DATA} series={SERIES} ariaLabel="Bar label" />
        <LineChart data={DATA} series={SERIES} ariaLabel="Line label" />
        <Sparkline values={[3, 5, 4, 8]} ariaLabel="Spark label" />
        <HeatmapChart rows={['Sun', 'Mon']} columns={['08:00', '09:00']} values={[[1, 2], [3, 4]]} ariaLabel="Heat label" />
        <ShareBar segments={[{ id: 'a', label: 'Dine-in', value: 3 }, { id: 'b', label: 'Takeaway', value: 1 }]} ariaLabel="Share label" />
      </>,
    );
    for (const name of ['Bar label', 'Line label', 'Spark label', 'Heat label', 'Share label']) {
      expect(screen.getByRole('img', { name })).toBeInTheDocument();
    }
    // SVG charts also carry <title> and <desc>
    const bar = screen.getByRole('img', { name: 'Bar label' });
    expect(bar.querySelector('title')!.textContent).toBe('Bar label');
    expect(bar.querySelector('desc')!.textContent).toContain('Freight revenue, Fuel');
  });

  it('exposes the meter with its value, tone and target', () => {
    render(<Meter label="Food cost of sales" value={31} max={50} valueLabel="31%" target={30} targetLabel="30%" tone="warn" />);
    const meter = screen.getByRole('meter', { name: 'Food cost of sales' });
    expect(meter).toHaveAttribute('aria-valuenow', '31');
    expect(meter).toHaveAttribute('aria-valuemax', '50');
    expect(meter.getAttribute('aria-valuetext')).toContain('31%');
    expect(meter.getAttribute('aria-valuetext')).toContain('Needs attention');
    expect(meter.getAttribute('aria-valuetext')).toContain('Target');
    expect(meter.querySelector('[data-chart-target]')).not.toBeNull();
  });

  it('stretches the meter scale past its limit instead of clipping the value', () => {
    render(<Meter label="Budget used" value={104} tone="bad" />);
    const meter = screen.getByRole('meter', { name: 'Budget used' });
    expect(meter).toHaveAttribute('aria-valuemax', '104');
    expect(meter.getAttribute('aria-valuetext')).toContain('Limit');
    expect(screen.getByText('104%')).toBeInTheDocument();
  });

  it('shows the same tooltip on keyboard traversal as on hover, and Escape dismisses it', () => {
    render(<BarChart data={DATA} series={SERIES} ariaLabel="Revenue and fuel" tooltipFormat={(v) => `OMR ${formatValue(v)}`} />);
    const svg = screen.getByRole('img', { name: 'Revenue and fuel' });
    expect(svg).toHaveAttribute('tabindex', '0');
    const tooltip = () => document.querySelector('[data-chart-tooltip]');
    expect(tooltip()).toBeNull();

    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(tooltip()!.textContent).toContain('Jan');
    expect(tooltip()!.textContent).toContain('OMR 42,000');
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(tooltip()!.textContent).toContain('Feb');
    expect(tooltip()!.textContent).toContain('OMR 12,400');
    fireEvent.keyDown(svg, { key: 'End' });
    expect(tooltip()!.textContent).toContain('Mar');
    fireEvent.keyDown(svg, { key: 'Escape' });
    expect(tooltip()).toBeNull();

    fireEvent.pointerMove(svg.querySelector('rect[fill="transparent"]')!, { clientX: 300, clientY: 80 });
    expect(tooltip()).not.toBeNull();
    fireEvent.pointerLeave(svg, { pointerType: 'mouse' });
    expect(tooltip()).toBeNull();
  });

  it('swaps arrow directions in RTL so the keys follow what is on screen', () => {
    setLang('ar');
    render(<LineChart data={DATA} series={SERIES} ariaLabel="خط" />);
    const svg = screen.getByRole('img', { name: 'خط' });
    fireEvent.keyDown(svg, { key: 'Home' });
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(document.querySelector('[data-chart-tooltip]')!.textContent).toContain('Feb');
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(document.querySelector('[data-chart-tooltip]')!.textContent).toContain('Jan');
  });

  it('adds the stack total to a stacked tooltip', () => {
    render(<BarChart data={DATA} series={SERIES} mode="stacked" ariaLabel="Stacked" />);
    fireEvent.keyDown(screen.getByRole('img', { name: 'Stacked' }), { key: 'Home' });
    const tooltip = document.querySelector('[data-chart-tooltip]')!;
    expect(tooltip.textContent).toContain('Total');
    expect(tooltip.textContent).toContain('53,000');
  });
});

describe('ChartCard', () => {
  const table = chartTable(DATA, SERIES, { categoryHeader: 'Month', total: 'Total' });

  it('builds the table twin from the chart data', () => {
    expect(table.headers).toEqual(['Month', 'Freight revenue', 'Fuel', 'Total']);
    expect(table.rows[0]).toEqual(['Jan', '42,000', '11,000', '53,000']);
  });

  it('toggles between the chart and an accessible table', async () => {
    const user = userEvent.setup();
    render(
      <ChartCard title="Freight revenue and fuel spend" subtitle="Last 3 months" legend={SERIES} table={table}>
        <BarChart data={DATA} series={SERIES} ariaLabel="Revenue and fuel" />
      </ChartCard>,
    );
    expect(screen.getByRole('heading', { name: 'Freight revenue and fuel spend' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Revenue and fuel' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    // the card owns the legend — the chart does not repeat it
    expect(screen.getAllByRole('list', { name: 'Legend' })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'View as table' }));
    const grid = screen.getByRole('table', { name: 'Freight revenue and fuel spend' });
    expect(screen.queryByRole('img', { name: 'Revenue and fuel' })).toBeNull();
    expect(within(grid).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Month', 'Freight revenue', 'Fuel', 'Total']);
    expect(within(grid).getAllByRole('rowheader').map((th) => th.textContent)).toEqual(['Jan', 'Feb', 'Mar']);
    expect(within(grid).getByText('51,500')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View as chart' }));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('img', { name: 'Revenue and fuel' })).toBeInTheDocument();
  });

  it('labels the toggle in Arabic and omits it without a table', () => {
    setLang('ar');
    const view = render(
      <ChartCard title="إيرادات الشحن" table={table}>
        <span>chart</span>
      </ChartCard>,
    );
    expect(screen.getByRole('button', { name: 'عرض كجدول' })).toBeInTheDocument();
    view.rerender(
      <ChartCard title="إيرادات الشحن">
        <span>chart</span>
      </ChartCard>,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives a standalone multi-series chart its own legend, and a single series none', () => {
    const view = render(<LineChart data={DATA} series={SERIES} ariaLabel="Two" />);
    expect(screen.getAllByRole('list', { name: 'Legend' })).toHaveLength(1);
    view.rerender(<LineChart data={DATA} series={[SERIES[0]!]} ariaLabel="One" />);
    expect(screen.queryByRole('list', { name: 'Legend' })).toBeNull();
  });
});

describe('part-to-whole and heat scales', () => {
  it('rounds shares so they always add up to 100', () => {
    expect(roundShares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(roundShares([12_480.5, 7_915.25, 4_260, 2_874.75]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(roundShares([0, 0])).toEqual([0, 0]);
    expect(roundShares([5, -2])).toEqual([100, 0]);
  });

  it('lists every part with its amount and share and sizes segments by value', () => {
    const { container } = render(
      <ShareBar
        segments={[
          { id: 'dine', label: 'Dine-in', value: 60 },
          { id: 'take', label: 'Takeaway', value: 30 },
          { id: 'none', label: 'Catering', value: 0 },
          { id: 'del', label: 'Delivery', value: 10 },
        ]}
        ariaLabel="Sales mix"
      />,
    );
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual(['Dine-in6060%', 'Takeaway3030%', 'Catering00%', 'Delivery1010%']);
    // a part at zero draws nothing; the others keep their slot colours
    const segments = [...container.querySelectorAll<HTMLElement>('[data-chart-segment]')];
    expect(segments.map((s) => s.dataset.chartSegment)).toEqual(['dine', 'take', 'del']);
    expect(segments.map((s) => s.style.backgroundColor)).toEqual(['var(--chart-1)', 'var(--chart-2)', 'var(--chart-4)']);
    expect(segments.map((s) => s.style.flexGrow)).toEqual(['60', '30', '10']);
  });

  it('classifies heat values into seven steps anchored at zero', () => {
    const heat = heatScale([0, 10, 35, 70]);
    expect(heat.min).toBe(0);
    expect(heat.max).toBe(70);
    expect(heat.colors).toHaveLength(7);
    expect(heat.step(0)).toBe(0);
    expect(heat.step(35)).toBe(3);
    expect(heat.step(70)).toBe(6);
    expect(heat.colors[6]).toBe('var(--chart-seq-7)');
  });

  it('centres a diverging heat scale on a neutral midpoint', () => {
    const heat = heatScale([-20, 5, 10], 'diverging');
    expect([heat.min, heat.max]).toEqual([-20, 20]);
    expect(heat.colors[heat.step(0)]).toBe('var(--chart-div-mid)');
    expect(heat.colors[heat.step(-20)]).toBe('var(--chart-div-neg-3)');
    expect(heat.colors[heat.step(20)]).toBe('var(--chart-div-pos-3)');
  });

  it('paints heatmap cells from the sequential ramp and leaves gaps for missing values', () => {
    const { container } = render(<HeatmapChart rows={['Sun', 'Mon']} columns={['08:00', '09:00']} values={[[0, 70], [35, Number.NaN]]} ariaLabel="Peak hours" />);
    const fill = (key: string) => container.querySelector(`[data-chart-cell="${key}"]`)!.getAttribute('fill');
    expect(fill('0-0')).toBe('var(--chart-seq-1)');
    expect(fill('0-1')).toBe('var(--chart-seq-7)');
    expect(fill('1-0')).toBe('var(--chart-seq-4)');
    // a missing value is a hollow cell — never a fill that could pass for a step of the scale — and the legend names it
    expect(fill('1-1')).toBe('none');
    expect(container.querySelector('[data-chart-cell="1-1"]')!.getAttribute('stroke')).toBe('var(--chart-empty)');
    expect(container.querySelector('[data-chart-scale]')!.textContent).toBe('Less070MoreNo value');
  });

  it('adds no "No value" key to the scale legend of a complete grid', () => {
    const { container } = render(<HeatmapChart rows={['Sun']} columns={['08:00', '09:00']} values={[[0, 70]]} ariaLabel="Complete" />);
    expect(container.querySelector('[data-chart-scale]')!.textContent).toBe('Less070More');
    expect(container.querySelector('[data-chart-cell-empty]')).toBeNull();
  });
});
