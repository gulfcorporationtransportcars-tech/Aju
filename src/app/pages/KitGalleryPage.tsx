/**
 * Developer gallery of the shared kits at /__kit/<section>.
 * Sections: ui, overlays, charts, print. Each loads independently.
 */
import { lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSettings } from '@/core/settings';
import type { WorkspaceId } from '@/core/types';

const sections = {
  ui: lazy(() => import('@/core/ui/GalleryPrimitives')),
  overlays: lazy(() => import('@/core/ui/GalleryOverlays')),
  charts: lazy(() => import('@/core/charts/Gallery')),
  print: lazy(() => import('@/core/print/Gallery')),
} as const;

const accents: WorkspaceId[] = ['group', 'logistics', 'construction', 'restaurant'];

export default function KitGalleryPage() {
  const { section = 'ui' } = useParams();
  const params = new URLSearchParams(window.location.search);
  const sector = (params.get('sector') as WorkspaceId | null) ?? 'logistics';
  const { lang, theme, toggleLang, toggleTheme } = useSettings();
  const Section = sections[section as keyof typeof sections] ?? sections.ui;
  return (
    <div data-sector={sector} className="min-h-dvh bg-canvas text-ink">
      <header className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2 text-sm">
        <strong>Kit gallery</strong>
        {Object.keys(sections).map((key) => (
          <Link key={key} to={`/__kit/${key}?sector=${sector}`} className={key === section ? 'font-semibold text-accent-ink underline' : 'text-ink-2'}>
            {key}
          </Link>
        ))}
        <span className="ms-auto flex flex-wrap items-center gap-2">
          {accents.map((a) => (
            <a key={a} href={`?sector=${a}`} className={a === sector ? 'font-semibold text-accent-ink underline' : 'text-ink-2'}>
              {a}
            </a>
          ))}
          <button type="button" onClick={toggleLang} className="rounded-md border border-line px-2 py-1">
            {lang === 'ar' ? 'English' : 'العربية'}
          </button>
          <button type="button" onClick={toggleTheme} className="rounded-md border border-line px-2 py-1">
            {theme}
          </button>
        </span>
      </header>
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <Suspense fallback={null}>
          <Section />
        </Suspense>
      </main>
    </div>
  );
}
