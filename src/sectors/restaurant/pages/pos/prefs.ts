/**
 * How this till likes its point of sale laid out, and what this window was working on.
 *
 *  - `usePosPrefs` belongs to the device (a till keeps its layout whoever signs in): whether the tables / open
 *    orders panel is tucked away, and whether the floor is shown as a map or a list.
 *  - `readPosSession` / `writePosSession` belong to the browser window, like the sign-in session: the order type
 *    and the order on screen survive a reload of this window and never leak into a second till.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { persistConfig } from '@/core/lib/persist';
import { ORDER_MODES, type OrderMode } from '@/sectors/restaurant/data';

export type FloorView = 'map' | 'list';

interface PosPrefsData {
  /** The tables / open orders panel is collapsed to a narrow rail beside the menu. */
  contextCollapsed: boolean;
  /** Floor view chosen on this device; `null` until someone chooses (map on wide screens, list on phones). */
  floorView: FloorView | null;
}

interface PosPrefs extends PosPrefsData {
  setContextCollapsed: (collapsed: boolean) => void;
  setFloorView: (view: FloorView) => void;
}

export const usePosPrefs = create<PosPrefs>()(
  persist(
    (set) => ({
      contextCollapsed: false,
      floorView: null,
      setContextCollapsed: (contextCollapsed) => set({ contextCollapsed }),
      setFloorView: (floorView) => set({ floorView }),
    }),
    persistConfig<PosPrefs, PosPrefsData>('restaurant-pos-ui', {
      version: 1,
      partialize: ({ contextCollapsed, floorView }) => ({ contextCollapsed, floorView }),
    }),
  ),
);

/* ------------------------------ window session ----------------------------- */

const SESSION_KEY = 'darwas:v1:pos-window';

export interface PosSession {
  mode: OrderMode;
  /** Id of the order on screen, if any. */
  orderId: string | null;
}

/** What this window was working on before it was reloaded. */
export function readPosSession(): PosSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { mode, orderId } = parsed as Partial<PosSession>;
    if (!mode || !ORDER_MODES.includes(mode)) return null;
    return { mode, orderId: typeof orderId === 'string' ? orderId : null };
  } catch {
    return null;
  }
}

export function writePosSession(session: PosSession): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* Private mode: the window simply starts fresh after a reload. */
  }
}
