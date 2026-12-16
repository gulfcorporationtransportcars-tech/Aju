/**
 * Server mode: the strip that says the office server cannot be reached (or the session ended), shown above the
 * app. While it shows, the app underneath is made inert — nothing can be clicked or typed — so nobody keeps
 * entering work that cannot be saved. It goes away by itself when the connection is back.
 *
 * It lives in its own root beside the app (`main.tsx`), so it works whatever the app is showing.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { LogIn, WifiOff } from 'lucide-react';
import type { ConnectionState, ServerConnection } from './connection';

const TEXT = {
  offlineTitle: { en: 'Not connected to the office server — changes are not being saved.', ar: 'لا يوجد اتصال بخادم المكتب — لا يتم حفظ التغييرات.' },
  offlineText: {
    en: 'Reconnecting by itself. Check that the server computer is on and connected to the network.',
    ar: 'تجري إعادة الاتصال تلقائياً. تأكد من أن جهاز الخادم يعمل ومتصل بالشبكة.',
  },
  signedOutTitle: { en: 'Your session on the office server has ended.', ar: 'انتهت جلستك على خادم المكتب.' },
  signedOutText: { en: 'Sign in again to carry on. Changes made since were not saved.', ar: 'سجّل الدخول مجدداً للمتابعة. التغييرات التي أُجريت بعد ذلك لم تُحفظ.' },
  signIn: { en: 'Sign in again', ar: 'تسجيل الدخول مجدداً' },
} as const;

/** The page language, followed live (the language toggle sets `<html lang>`). */
function usePageLang(): 'ar' | 'en' {
  const [lang, setLang] = useState<'ar' | 'en'>(() => (document.documentElement.lang === 'en' ? 'en' : 'ar'));
  useEffect(() => {
    const observer = new MutationObserver(() => setLang(document.documentElement.lang === 'en' ? 'en' : 'ar'));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    return () => observer.disconnect();
  }, []);
  return lang;
}

/** Make the app inert while it cannot save (and give it back when it can). */
function useInertApp(blocked: boolean): void {
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    root.inert = blocked;
    if (blocked) root.setAttribute('aria-hidden', 'true');
    else root.removeAttribute('aria-hidden');
  }, [blocked]);
}

export function ServerStatusBanner({ connection }: { connection: ServerConnection }) {
  const state: ConnectionState = useSyncExternalStore(connection.subscribe, connection.state, connection.state);
  const lang = usePageLang();
  const blocked = state === 'offline' || state === 'signed-out';
  useInertApp(blocked);
  if (!blocked) return null;
  const offline = state === 'offline';
  return (
    <div className="fixed inset-0 z-[1000] flex items-start justify-center bg-canvas/60 p-4 backdrop-blur-[2px]" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
      <div
        role="alert"
        data-testid={offline ? 'server-offline-banner' : 'server-signed-out-banner'}
        className="mt-16 flex w-full max-w-xl items-start gap-3 rounded-xl border border-bad/40 bg-surface p-4 text-ink shadow-overlay"
      >
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-bad-soft text-bad" aria-hidden="true">
          {offline ? <WifiOff className="size-4" /> : <LogIn className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{(offline ? TEXT.offlineTitle : TEXT.signedOutTitle)[lang]}</p>
          <p className="mt-1 text-sm text-ink-2">{(offline ? TEXT.offlineText : TEXT.signedOutText)[lang]}</p>
          {offline ? null : (
            <button
              type="button"
              data-testid="server-sign-in-again"
              onClick={() => window.location.reload()}
              className="gold-fill mt-3 inline-flex h-10 items-center gap-2 rounded-md px-4 text-sm font-medium text-accent-fg"
            >
              <LogIn className="size-4 rtl-flip" aria-hidden="true" />
              {TEXT.signIn[lang]}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
