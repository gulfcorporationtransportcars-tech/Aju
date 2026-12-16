/**
 * Server mode, before the app: shown when the office server cannot be reached at start-up. It depends on nothing
 * that holds data (no store is loaded), so it follows the page language set by the last visit and offers a retry.
 */
import { RefreshCw, ServerCrash } from 'lucide-react';

type Lang = 'ar' | 'en';

const TEXT = {
  title: { en: 'The office server cannot be reached', ar: 'تعذّر الوصول إلى خادم المكتب' },
  text: {
    en: 'Check that the server computer is on and that this device is on the office network, then try again.',
    ar: 'تأكد من أن جهاز الخادم يعمل وأن هذا الجهاز متصل بشبكة المكتب، ثم حاول مجدداً.',
  },
  retry: { en: 'Try again', ar: 'إعادة المحاولة' },
} as const;

/** The language the person chose here before (kept on this computer), else Arabic. */
function savedLang(): Lang {
  try {
    const saved = JSON.parse(window.localStorage.getItem('darwas:v1:settings') ?? 'null') as { state?: { lang?: unknown } } | null;
    if (saved?.state?.lang === 'en' || saved?.state?.lang === 'ar') return saved.state.lang;
  } catch {
    /* nothing saved, or unreadable */
  }
  return document.documentElement.lang === 'en' ? 'en' : 'ar';
}

export function ServerUnreachable() {
  const lang = savedLang();
  return (
    <main dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="flex min-h-dvh items-center justify-center bg-canvas p-4 text-ink">
      <div role="alert" data-testid="server-unreachable" className="flex w-full max-w-sm flex-col items-start gap-3 rounded-xl border border-line bg-surface p-6 shadow-raised">
        <ServerCrash className="size-6 text-bad" aria-hidden="true" />
        <h1 className="font-display text-lg font-semibold">{TEXT.title[lang]}</h1>
        <p className="text-sm text-ink-2">{TEXT.text[lang]}</p>
        <button type="button" onClick={() => window.location.reload()} className="gold-fill inline-flex h-10 items-center gap-2 rounded-md px-4 text-sm font-medium text-accent-fg">
          <RefreshCw className="size-4" aria-hidden="true" />
          {TEXT.retry[lang]}
        </button>
      </div>
    </main>
  );
}
