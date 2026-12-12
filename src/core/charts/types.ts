/** Shared data contracts of the chart kit. Callers pass already-translated labels. */

/**
 * A chart colour. Numbers are the eight categorical slots (identity, fixed
 * order); `accent` is the department colour; `good` / `warn` / `bad` are
 * reserved for series that MEAN a state; `neutral` is the de-emphasis grey
 * used for context series and for "Other".
 */
export type ChartColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 'accent' | 'good' | 'warn' | 'bad' | 'neutral';

/** A series (one colour, one legend entry). Without `color` it takes the slot of its position: 1, 2, 3 … 8. */
export interface ChartSeries {
  id: string;
  label: string;
  color?: ChartColor;
}

/** One category or time bucket: a label plus one value per series id. */
export interface ChartDatum {
  label: string;
  values: Record<string, number>;
  /** Stable identity when labels can repeat (defaults to the label). */
  key?: string;
}

export type ValueFormat = (value: number) => string;

/** How a legend swatch mirrors its mark. */
export type LegendMark = 'box' | 'line';
