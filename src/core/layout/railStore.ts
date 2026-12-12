/** Remembers whether the desktop navigation rail is collapsed to icons (`darwas:v1:ui-rail`). */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { persistConfig } from '../lib/persist';

interface RailPrefs {
  collapsed: boolean;
  toggleCollapsed: () => void;
}

export const useRailPrefs = create<RailPrefs>()(
  persist(
    (set, get) => ({
      collapsed: false,
      toggleCollapsed: () => set({ collapsed: !get().collapsed }),
    }),
    persistConfig<RailPrefs, Pick<RailPrefs, 'collapsed'>>('ui-rail', {
      version: 1,
      partialize: (state) => ({ collapsed: state.collapsed }),
    }),
  ),
);
