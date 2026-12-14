import { lazy, Suspense, useEffect, useLayoutEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { seedAccessHistory } from '@/core/auth';
import { ErrorBoundary } from '@/core/layout/ErrorBoundary';
import { applyDocumentSettings, useSettings } from '@/core/settings';
import { FullPageLoader, ToastProvider } from '@/core/ui';

// The demo's sign-in and user-administration history, written once per device before anyone signs in.
seedAccessHistory();

const LandingPage = lazy(() => import('./pages/LandingPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const LogisticsApp = lazy(() => import('@/sectors/logistics'));
const ConstructionApp = lazy(() => import('@/sectors/construction'));
const RestaurantApp = lazy(() => import('@/sectors/restaurant'));
const GroupApp = lazy(() => import('@/group'));
const TrackingPage = lazy(() => import('@/sectors/logistics/public/TrackingPage'));
// The component gallery is a development tool: it is left out of production builds.
const KitGalleryPage = import.meta.env.DEV ? lazy(() => import('./pages/KitGalleryPage')) : null;

function DocumentSync() {
  const lang = useSettings((s) => s.lang);
  const theme = useSettings((s) => s.theme);
  useEffect(() => applyDocumentSettings(lang, theme), [lang, theme]);
  return null;
}

/** Every new page starts at its top (the workspace shell does the same for its own scroll area). */
function ScrollToTop() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <DocumentSync />
      <ScrollToTop />
      <ErrorBoundary fullPage>
        <ToastProvider>
          <Suspense fallback={<FullPageLoader />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login/:sector" element={<LoginPage />} />
              <Route path="/logistics/*" element={<LogisticsApp />} />
              <Route path="/construction/*" element={<ConstructionApp />} />
              <Route path="/restaurants-cafe/*" element={<RestaurantApp />} />
              <Route path="/group/*" element={<GroupApp />} />
              <Route path="/track/:code" element={<TrackingPage />} />
              {KitGalleryPage ? <Route path="/__kit/:section?" element={<KitGalleryPage />} /> : null}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ToastProvider>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
