import { lazy, Suspense, useEffect } from 'react';
import { routePath, useRoute } from '@/lib/router';
import { kanonik } from '@/lib/anaSite';
import HomePage from '@/pages/HomePage';
import MainPanelNotice from '@/pages/MainPanelNotice';
import { InAppBrowserPrompt } from '@/components/MapOverlays';
import ErrorBoundary from '@/components/ErrorBoundary';

// Heavy pages load only when opened, so the home page downloads less.
const ListingDetailPage = lazy(() => import('@/pages/ListingDetailPage'));
const CampaignLandingPage = lazy(() => import('@/pages/CampaignLandingPage'));
const VideosPage = lazy(() => import('@/pages/VideosPage'));
const DroneStudioPage = lazy(() => import('@/pages/DroneStudioPage'));
const RegionPage = lazy(() => import('@/pages/RegionPage'));

const PageFallback = () => (
  <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">Yükleniyor…</div>
);

export default function App() {
  const route = useRoute();

  // Sayfa içinde gezinirken canonical adres de güncellensin (ilk açılışta sunucu zaten doğru yazar).
  // İlan, bölge ve ana sayfanın asıl adresi ana sitededir (src/lib/anaSite.ts).
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (link) link.href = kanonik(routePath(route));
  }, [route]);

  return (
    <>
      <InAppBrowserPrompt />
      <ErrorBoundary resetKey={JSON.stringify(route)}>
      <Suspense fallback={<PageFallback />}>
      {route.name === 'listing' ? (
        <ListingDetailPage id={route.id} />
      ) : route.name === 'videolar' ? (
        <VideosPage />
      ) : route.name === 'drone' ? (
        <DroneStudioPage />
      ) : route.name === 'campaign' ? (
        <CampaignLandingPage slug={route.slug} />
      ) : route.name === 'region' ? (
        <RegionPage slug={route.slug} />
      ) : route.name === 'admin' ? (
        <MainPanelNotice />
      ) : (
        <HomePage />
      )}
      </Suspense>
      </ErrorBoundary>
    </>
  );
}
