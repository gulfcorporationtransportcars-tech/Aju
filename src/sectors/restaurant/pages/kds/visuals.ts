/** Icons and token classes shared by the kitchen display components. */
import { BellRing, CircleCheckBig, Flame, LayoutGrid, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { KdsState, OrderMode } from '@/sectors/restaurant/data';
import { MODE_ICON, STATION_ICON } from '@/sectors/restaurant/shared';
import type { StationView } from './board';

export interface StateVisual {
  icon: LucideIcon;
  /** Colour band of the ticket header and of the state counter. */
  band: string;
  /** Border of the ticket card. */
  frame: string;
}

/**
 * Every urgency state has its own colour band, icon and label. Delayed is the
 * loud one: a solid band where the others are soft.
 */
export const STATE_VISUALS: Record<KdsState, StateVisual> = {
  new: { icon: BellRing, band: 'bg-info-soft text-info', frame: 'border-info/45' },
  preparing: { icon: Flame, band: 'bg-warn-soft text-warn', frame: 'border-warn/50' },
  delayed: { icon: TriangleAlert, band: 'bg-bad text-surface', frame: 'border-bad' },
  ready: { icon: CircleCheckBig, band: 'bg-good-soft text-good', frame: 'border-good/45' },
};

export const MODE_ICONS: Record<OrderMode, LucideIcon> = MODE_ICON;

export const STATION_ICONS: Record<StationView, LucideIcon> = {
  ...STATION_ICON,
  all: LayoutGrid,
};
