import { useRoute } from '@/lib/router';
import HomePage from '@/pages/HomePage';
import ListingDetailPage from '@/pages/ListingDetailPage';
import AdminPage from '@/pages/AdminPage';
import { InAppBrowserPrompt } from '@/components/MapOverlays';

export default function App() {
  const route = useRoute();

  return (
    <>
      <InAppBrowserPrompt />
      {route.name === 'listing' ? (
        <ListingDetailPage id={route.id} />
      ) : route.name === 'admin' ? (
        <AdminPage />
      ) : (
        <HomePage />
      )}
    </>
  );
}
