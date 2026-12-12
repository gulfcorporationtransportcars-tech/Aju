/**
 * Sparkline — a word-sized trend for table rows and stat tiles. No axes and no
 * hover: the row it sits in carries the number, the line carries the shape.
 * The last point is marked; in RTL time runs right-to-left.
 */
import { area as areaShape, line as lineShape } from 'd3-shape';
import { useI18n } from '@/core/i18n';
import { cn } from './cn';
import { chartColorVar } from './colors';
import type { ChartColor } from './types';

export interface SparklineProps {
  values: readonly number[];
  /** Default: the department accent. */
  color?: ChartColor;
  /** Width in px. Default 96. */
  width?: number;
  /** Height in px. Default 32. */
  height?: number;
  ariaLabel: string;
  /** Add a ~10% wash under the line. */
  area?: boolean;
  className?: string;
}

export function Sparkline({ values, color = 'accent', width: requestedWidth = 96, height: requestedHeight = 32, ariaLabel, area = false, className }: SparklineProps) {
  const { isRTL } = useI18n();
  const width = Math.max(8, Number.isFinite(requestedWidth) ? requestedWidth : 96);
  const height = Math.max(8, Number.isFinite(requestedHeight) ? requestedHeight : 32);
  const points = values.filter((v) => Number.isFinite(v));
  const stroke = chartColorVar(color, 0);
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  // The end dot is 8px with a 2px ring at the default size; in a shorter sparkline it shrinks with the
  // height, so the padding that keeps it inside the box never flattens the line itself.
  const DOT = Math.min(4, Math.max(1.5, height / 8));
  const RING = DOT >= 3 ? 2 : 1;
  const PAD = DOT + RING;
  const innerWidth = Math.max(1, width - PAD * 2);
  const innerHeight = Math.max(1, height - PAD * 2);
  const x = (index: number) => {
    const offset = points.length <= 1 ? innerWidth / 2 : (innerWidth * index) / (points.length - 1);
    return isRTL ? width - PAD - offset : PAD + offset;
  };
  // A flat series sits on the middle line rather than the floor.
  const y = (value: number) => (hi === lo ? height / 2 : PAD + innerHeight - ((value - lo) / (hi - lo)) * innerHeight);
  const last = points.length - 1;

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('inline-block shrink-0 align-middle', className)}
    >
      <title>{ariaLabel}</title>
      {points.length === 0 ? (
        <line x1={PAD} x2={width - PAD} y1={Math.round(height / 2) + 0.5} y2={Math.round(height / 2) + 0.5} className="chart-axis" />
      ) : (
        <>
          {area && points.length > 1 ? (
            <path
              d={
                areaShape<number>()
                  .x((_, index) => x(index))
                  .y0(height - 1)
                  .y1((v) => y(v))(points) ?? ''
              }
              fill={stroke}
              opacity={0.1}
            />
          ) : null}
          {points.length > 1 ? (
            <path
              d={
                lineShape<number>()
                  .x((_, index) => x(index))
                  .y((v) => y(v))(points) ?? ''
              }
              fill="none"
              stroke={stroke}
              strokeWidth={height >= 20 ? 2 : 1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
          <circle cx={x(last)} cy={y(points[last]!)} r={DOT} fill={stroke} stroke="var(--chart-surface)" strokeWidth={RING} />
        </>
      )}
    </svg>
  );
}
