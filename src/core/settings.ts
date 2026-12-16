/**
 * Platform settings: language, theme and tax configuration.
 * Persisted; applied to <html lang dir class> by `applyDocumentSettings`.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { COMPANY } from './company';
import { persistConfig, syncAcrossTabs } from './lib/persist';
import { isServerMode } from './server/mode';
import type { Lang, Theme } from './types';

export interface SettingsState {
  lang: Lang;
  theme: Theme;
  /** Master switch for VAT on tax invoices and receipts. */
  vatEnabled: boolean;
  /** VAT rate in percent (Oman standard rate: 5). */
  vatRatePct: number;
  /** Whether restaurant menu prices are VAT-inclusive (shelf prices) or exclusive. */
  menuPricesIncludeVat: boolean;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setVat: (patch: { vatEnabled?: boolean; vatRatePct?: number; menuPricesIncludeVat?: boolean }) => void;
}

/**
 * A new device opens in the dark theme ("Dark Obsidian Executive"); the toggle in every
 * header switches to the light one ("Warm Alabaster") and the choice is kept on the device.
 */
const DEFAULT_THEME: Theme = 'dark';

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      lang: 'ar',
      theme: DEFAULT_THEME,
      vatEnabled: true,
      vatRatePct: COMPANY.defaultVatPct,
      menuPricesIncludeVat: true,
      setLang: (lang) => set({ lang }),
      toggleLang: () => set({ lang: get().lang === 'ar' ? 'en' : 'ar' }),
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      setVat: (patch) =>
        set((s) => ({
          vatEnabled: patch.vatEnabled ?? s.vatEnabled,
          vatRatePct:
            patch.vatRatePct === undefined ? s.vatRatePct : Math.min(100, Math.max(0, Number(patch.vatRatePct) || 0)),
          menuPricesIncludeVat: patch.menuPricesIncludeVat ?? s.menuPricesIncludeVat,
        })),
    }),
    persistConfig<SettingsState>('settings', { version: 1 }),
  ),
);

// Language, theme and VAT settings follow the device: a change in one window reaches the others.
syncAcrossTabs(useSettings);

/* ------------------------- shared tax settings (server) ------------------------ */

type TaxSettings = Pick<SettingsState, 'vatEnabled' | 'vatRatePct' | 'menuPricesIncludeVat'>;

const taxOf = (s: TaxSettings): TaxSettings => ({ vatEnabled: s.vatEnabled, vatRatePct: s.vatRatePct, menuPricesIncludeVat: s.menuPricesIncludeVat });
const sameTax = (a: TaxSettings, b: TaxSettings) =>
  a.vatEnabled === b.vatEnabled && a.vatRatePct === b.vatRatePct && a.menuPricesIncludeVat === b.menuPricesIncludeVat;

/**
 * With the office server, language and theme stay with each computer but the VAT configuration is company data:
 * every till and office must invoice with the same rate. It is kept in the shared store `tax` (the owner sets it in
 * the Group portal) and mirrored into `useSettings`, so every reader of the VAT settings stays as it is.
 */
function shareTaxSettings(): void {
  const useSharedTax = create<TaxSettings>()(
    persist(() => taxOf(useSettings.getState()), persistConfig<TaxSettings>('tax', { version: 1 })),
  );
  syncAcrossTabs(useSharedTax);
  let syncing = false;
  const copy = (from: TaxSettings, to: { getState: () => TaxSettings; setState: (next: TaxSettings) => void }) => {
    if (syncing || sameTax(from, to.getState())) return;
    syncing = true;
    try {
      to.setState(taxOf(from));
    } finally {
      syncing = false;
    }
  };
  // What the server holds wins at start; from then on a change on either side reaches the other.
  copy(useSharedTax.getState(), useSettings);
  useSharedTax.subscribe((next) => copy(next, useSettings));
  useSettings.subscribe((next) => copy(next, useSharedTax));
}

if (isServerMode()) shareTaxSettings();

/** Reflect language + theme on the document element (lang, dir, dark class). */
export function applyDocumentSettings(lang: Lang, theme: Theme): void {
  if (typeof document === 'undefined') return;
  const el = document.documentElement;
  el.lang = lang;
  el.dir = lang === 'ar' ? 'rtl' : 'ltr';
  el.dataset.theme = theme;
  el.classList.toggle('dark', theme === 'dark');
}

/** Current VAT configuration (non-reactive — for store actions). */
export function getVatConfig(): { vatEnabled: boolean; ratePct: number; menuPricesIncludeVat: boolean } {
  const s = useSettings.getState();
  return { vatEnabled: s.vatEnabled, ratePct: s.vatEnabled ? s.vatRatePct : 0, menuPricesIncludeVat: s.menuPricesIncludeVat };
}

/** Reactive VAT configuration for components. `ratePct` is 0 when VAT is disabled. */
export function useVat(): { vatEnabled: boolean; ratePct: number; menuPricesIncludeVat: boolean } {
  const vatEnabled = useSettings((s) => s.vatEnabled);
  const vatRatePct = useSettings((s) => s.vatRatePct);
  const menuPricesIncludeVat = useSettings((s) => s.menuPricesIncludeVat);
  return { vatEnabled, ratePct: vatEnabled ? vatRatePct : 0, menuPricesIncludeVat };
}
