/**
 * Share bar — one whole split into parts, as a single segmented bar with a
 * legend of names, amounts and shares. Use it wherever a pie or donut would
 * go. Thin by default (the legend carries the figures); from 24px tall each
 * block prints its own share where it fits.
 */
import { useId, useMemo } from 'react';
import type { PointerEvent } from 'react';
import { useI18n } from '@/core/i18n';
import { ChartTooltip } from './Tooltip';
import { cn } from './cn';
import { CHART_SLOT_COUNT, chartColorVar, chartHatch, chartOnColorVar } from './colors';
import { linearNavigation, useActiveMark, useChartWidth } from './hooks';
import { chartMessages } from './messages';
import { EmptyPlot, LiveRegion, useSeriesColors } from './parts';
import { SURFACE_GAP, formatValue } from './scale';
import { measureText, useFontEpoch } from './text';
import type { ChartColor, ValueFormat } from './types';

export interface ShareSegment {
  id: string;
  label: string;
  value: number;
  color?: ChartColor;
}

/** `id` of the part that folds everything beyond the eight colours. */
export const SHARE_OTHER_ID = '__other__';

export interface ShareBarProps {
  /**
   * Parts of the whole, in the order they should read. Keep to six or fewer.
   * There are eight colours: past eight parts the tail is folded into one
   * neutral "Other (n)" part, so no two parts ever share a colour.
   */
  segments: readonly ShareSegment[];
  /** Amount text in the legend and tooltip. Default: grouped thousands. */
  valueFormat?: ValueFormat;
  ariaLabel: string;
  /** Bar thickness in px (4–28). Default 8; from 24 the blocks print their share. */
  height?: number;
  /** Show the legend of names, amounts and shares. Default true. */
  showLegend?: boolean;
  className?: string;
}

/**
 * Whole-number percentages that always add up to 100 (largest-remainder
 * method), so a legend never reads 99% or 101%.
 */
export function roundShares(values: readonly number[]): number[] {
  // A negative, missing or non-finite value is not a part of anything.
  const parts = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = parts.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return values.map(() => 0);
  const exact = parts.map((v) => (v / total) * 100);
  const floors = exact.map((v) => Math.floor(v + 1e-9));
  let remainder = 100 - floors.reduce((sum, v) => sum + v, 0);
  const order = exact.map((v, i) => ({ i, fraction: v - floors[i]! })).sort((a, b) => b.fraction - a.fraction || a.i - b.i);
  for (let k = 0; remainder > 0 && k < order.length; k += 1, remainder -= 1) floors[order[k]!.i]! += 1;
  return floors;
}

const LABEL_STYLE = { size: 12, weight: 600 } as const;

export function ShareBar({ segments, valueFormat = formatValue, ariaLabel, height = 8, showLegend = true, className }: ShareBarProps) {
  const { tr, isRTL } = useI18n();
  const listId = useId();
  const [barRef, width, bar] = useChartWidth();
  const fontEpoch = useFontEpoch();
  const thickness = Math.min(28, Math.max(4, height));
  const tall = thickness >= 24;

  // Eight colours, never cycled: a ninth part would have to repeat one, so the tail becomes one "Other".
  const shown = useMemo<readonly ShareSegment[]>(() => {
    if (segments.length <= CHART_SLOT_COUNT) return segments;
    const tail = segments.slice(CHART_SLOT_COUNT);
    return [
      ...segments.slice(0, CHART_SLOT_COUNT),
      {
        id: SHARE_OTHER_ID,
        label: tr(chartMessages.other, { n: tail.length }),
        value: tail.reduce((sum, s) => sum + (Number.isFinite(s.value) && s.value > 0 ? s.value : 0), 0),
        color: 'neutral',
      },
    ];
  }, [segments, tr]);
  // Colour follows the part, not its position: the survivors of a filter keep theirs.
  const partColors = useSeriesColors(shown);

  const parts = useMemo(() => {
    const shares = roundShares(shown.map((s) => s.value));
    return shown.map((s, index) => {
      const value = Number.isFinite(s.value) ? Math.max(0, s.value) : 0;
      const percent = shares[index]!;
      const color = partColors[index]!;
      return {
        id: s.id,
        index,
        label: s.label,
        value,
        percentText: value > 0 && percent === 0 ? '<1%' : `${percent}%`,
        color: chartColorVar(color, 0),
        onColor: chartOnColorVar(color, 0),
        hatch: chartHatch(color, index),
      };
    });
  }, [shown, partColors]);
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const visible = useMemo(() => parts.filter((p) => p.value > 0), [parts]);

  /** Which blocks are wide enough to print their share (tall bars only). */
  const printed = useMemo(() => {
    const ids = new Set<string>();
    if (!tall || width <= 0 || total <= 0) return ids;
    const usable = width - SURFACE_GAP * (visible.length - 1);
    for (const p of visible) {
      if ((p.value / total) * usable >= measureText(p.percentText, LABEL_STYLE) + 16) ids.add(p.id);
    }
    return ids;
    // fontEpoch is a dependency on purpose: labels are re-measured once the web font has loaded.
  }, [tall, width, total, visible, fontEpoch]);

  const { ref, active, activate, handlers } = useActiveMark<HTMLDivElement>({
    count: visible.length,
    navigate: linearNavigation('x', isRTL),
  });

  /** Cumulative start / end of each visible block as a fraction of the bar. */
  const spans = useMemo(() => {
    let run = 0;
    return visible.map((p) => {
      const from = run;
      run += total > 0 ? p.value / total : 0;
      return [from, run] as const;
    });
  }, [visible, total]);

  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = bar?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || visible.length === 0) return;
    const offset = isRTL ? rect.right - event.clientX : event.clientX - rect.left;
    const fraction = Math.min(1, Math.max(0, offset / rect.width));
    const index = spans.findIndex(([, to]) => fraction <= to);
    activate(index < 0 ? visible.length - 1 : index, 'pointer');
  };

  if (total <= 0) {
    return <EmptyPlot height={Math.max(48, thickness)} ariaLabel={ariaLabel} className={className} />;
  }

  const activePart = active ? visible[active.index] : undefined;
  const activeSpan = active ? spans[active.index] : undefined;
  const middle = activeSpan ? (activeSpan[0] + activeSpan[1]) / 2 : 0;

  return (
    <div className={cn('w-full min-w-0', className)}>
      {/* The hit area is taller than the bar so a thin bar is still easy to point at. */}
      <div
        ref={ref}
        role="img"
        aria-label={ariaLabel}
        aria-describedby={listId}
        tabIndex={0}
        className="rounded-sm py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        {...handlers}
      >
        <div ref={barRef} className={cn('flex w-full gap-0.5', !tall && 'overflow-hidden rounded-full')} style={{ height: thickness }}>
          {visible.map((p) => (
            <div
              key={p.id}
              data-chart-segment={p.id}
              className={cn(
                'chart-mark chart-fill flex min-w-0.5 items-center overflow-hidden',
                `chart-hatch-${p.hatch}`,
                tall && 'rounded-[4px]',
                activePart && activePart.id !== p.id && 'chart-dim',
              )}
              style={{ flex: `${p.value} 1 0%`, backgroundColor: p.color }}
            >
              {printed.has(p.id) ? (
                <span dir="ltr" className="tabular ps-2 text-xs font-semibold" style={{ color: p.onColor }}>
                  {p.percentText}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      <ul id={listId} className={cn('mt-1 grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-6 gap-y-1 text-xs', !showLegend && 'sr-only')}>
        {parts.map((p) => (
          <li key={p.id} className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className={cn('chart-fill size-2.5 shrink-0 rounded-[3px]', `chart-hatch-${p.hatch}`)} style={{ backgroundColor: p.color }} />
            {/* dir="auto": a name in the other script is cut at ITS end; match-parent keeps it beside its swatch */}
            <span dir="auto" className="min-w-0 flex-1 truncate text-ink-2 [text-align:match-parent]">
              {p.label}
            </span>
            {/* `num`: an amount reads left to right in both languages, exactly as <Money> writes it */}
            <span className="num tabular whitespace-nowrap font-medium text-ink">{valueFormat(p.value)}</span>
            {printed.size < visible.length ? (
              <span dir="ltr" className="tabular w-9 shrink-0 text-end text-ink-3">
                {printed.has(p.id) ? '' : p.percentText}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <LiveRegion>{active?.via === 'keyboard' && activePart ? `${activePart.label}: ${valueFormat(activePart.value)} (${activePart.percentText})` : ''}</LiveRegion>
      {active && activePart ? (
        <ChartTooltip
          hostRef={ref}
          content={{
            rows: [
              { id: 'value', label: activePart.label, value: valueFormat(activePart.value), color: activePart.color },
              { id: 'share', label: tr(chartMessages.share), value: activePart.percentText },
            ],
          }}
          anchor={{
            x: active.originX + (isRTL ? 1 - middle : middle) * width,
            y: active.originY + 8,
            placement: 'top',
            avoid: { top: active.originY + 8, bottom: active.originY + 8 + thickness },
          }}
        />
      ) : null}
    </div>
  );
}
