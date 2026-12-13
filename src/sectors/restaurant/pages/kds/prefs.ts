/**
 * What the kitchen display remembers on this device (`darwas:v1:restaurant-kds-prefs`):
 * whether chimes are switched on and whether the "all day" panel is open.
 * Screen preferences only — no business data lives here.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { persistConfig } from '@/core/lib/persist';

interface KdsPrefsData {
  /** Chimes are wanted. The browser may still wait for a tap before it plays them. */
  soundOn: boolean;
  /** The "all day" panel: `null` until the cook chooses, so the screen size decides. */
  allDayOpen: boolean | null;
}

interface KdsPrefs extends KdsPrefsData {
  setSoundOn: (on: boolean) => void;
  setAllDayOpen: (open: boolean) => void;
}

export const useKdsPrefs = create<KdsPrefs>()(
  persist(
    (set) => ({
      soundOn: false,
      allDayOpen: null,
      setSoundOn: (soundOn) => set({ soundOn }),
      setAllDayOpen: (allDayOpen) => set({ allDayOpen }),
    }),
    persistConfig<KdsPrefs, KdsPrefsData>('restaurant-kds-prefs', {
      version: 1,
      partialize: ({ soundOn, allDayOpen }) => ({ soundOn, allDayOpen }),
    }),
  ),
);
