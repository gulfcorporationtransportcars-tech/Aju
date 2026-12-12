import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { applyDocumentSettings, useSettings } from '@/core/settings';

const LandingPage = lazy(() => import('./pages/LandingPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const LogisticsApp = lazy(() => import('@/sectors/logistics'));
const ConstructionApp = lazy(() => import('@/sectors/construction'));
const RestaurantApp = lazy(() => import('@/sectors/restaurant'));
const GroupApp = lazy(() => import('@/group'));
const TrackingPage = lazy(() => import('@/sectors/logistics/public/TrackingPage'));
const KitGalleryPage = lazy(() => import('./pages/KitGalleryPage'));

function DocumentSync() {
  const lang = useSettings((s) => s.lang);
  const theme = useSettings((s) => s.theme);
  useEffect(() => applyDocumentSettings(lang, theme), [lang, theme]);
  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <DocumentSync />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login/:sector" element={<LoginPage />} />
          <Route path="/logistics/*" element={<LogisticsApp />} />
          <Route path="/construction/*" element={<ConstructionApp />} />
          <Route path="/restaurants-cafe/*" element={<RestaurantApp />} />
          <Route path="/group/*" element={<GroupApp />} />
          <Route path="/track/:code" element={<TrackingPage />} />
          <Route path="/__kit/:section?" element={<KitGalleryPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
