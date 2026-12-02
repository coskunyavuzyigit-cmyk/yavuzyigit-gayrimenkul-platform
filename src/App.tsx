import { lazy, Suspense } from 'react';
import { useRoute } from '@/lib/router';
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
