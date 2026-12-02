import { useEffect, useState } from 'react';
import type { Listing } from '@/lib/supabase';
import { fetchListings, fetchListing } from '@/lib/mainSource';
import { regionByPath, regionBySlug, type RegionSlug } from '@/content/regions';

export type Route =
  | { name: 'home' }
  | { name: 'listing'; id: string }
  | { name: 'campaign'; slug: 'kocaali-arsa' | 'arsa-anahtar-teslim-ev' | 'karasu-villa' }
  | { name: 'admin' }
  | { name: 'videolar' }
  | { name: 'drone' }
  | { name: 'region'; slug: RegionSlug };

const CAMPAIGNS = ['kocaali-arsa', 'arsa-anahtar-teslim-ev', 'karasu-villa'] as const;

function parsePath(path: string): Route {
  const h = path.replace(/\/+$/, '') || '/';
  if (h === '/' || h === '/home' || h === '/index.html') return { name: 'home' };
  // Listing pages: /ilan/<slug> (main site slugs) or /ilan/<id> (older links).
  const listingMatch = h.match(/^\/ilan\/([^/?#]{1,200})$/);
  if (listingMatch) return { name: 'listing', id: decodeURIComponent(listingMatch[1]) };
  const campaignMatch = h.match(/^\/kampanya\/([a-z-]+)$/i);
  if (campaignMatch && (CAMPAIGNS as readonly string[]).includes(campaignMatch[1].toLowerCase())) {
    return { name: 'campaign', slug: campaignMatch[1].toLowerCase() as typeof CAMPAIGNS[number] };
  }
  if (h === '/admin' || h.startsWith('/admin/')) return { name: 'admin' };
  if (h === '/videolar') return { name: 'videolar' };
  if (h === '/drone') return { name: 'drone' };
  const region = regionByPath(h);
  if (region) return { name: 'region', slug: region.slug };
  return { name: 'home' };
}

// Old links used "#/ilan/…" addresses. Move them to the clean path once, so
// shared WhatsApp links and bookmarks keep working.
function migrateHashUrl(): void {
  const hash = window.location.hash;
  if (hash.startsWith('#/') && hash.length > 2) {
    window.history.replaceState(null, '', hash.slice(1));
  }
}

export function parseHash(): Route {
  migrateHashUrl();
  return parsePath(window.location.pathname);
}

export function routePath(route: Route): string {
  if (route.name === 'listing') return `/ilan/${encodeURIComponent(route.id)}`;
  if (route.name === 'campaign') return `/kampanya/${route.slug}`;
  if (route.name === 'admin') return '/admin';
  if (route.name === 'videolar') return '/videolar';
  if (route.name === 'drone') return '/drone';
  if (route.name === 'region') return regionBySlug(route.slug)?.path ?? '/';
  return '/';
}

/** Address used for a listing: the readable slug when there is one. */
export function listingKey(l: Pick<Listing, 'id' | 'slug'>): string {
  return l.slug || l.id;
}

const ROUTE_EVENT = 'app:navigate';

export function navigate(route: Route): void {
  const path = routePath(route);
  if (path !== window.location.pathname) window.history.pushState(null, '', path);
  window.dispatchEvent(new Event(ROUTE_EVENT));
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parseHash());
  useEffect(() => {
    const onChange = () => setRoute(parseHash());
    window.addEventListener('popstate', onChange);
    window.addEventListener('hashchange', onChange);
    window.addEventListener(ROUTE_EVENT, onChange);
    return () => {
      window.removeEventListener('popstate', onChange);
      window.removeEventListener('hashchange', onChange);
      window.removeEventListener(ROUTE_EVENT, onChange);
    };
  }, []);
  return route;
}

export function useListings(): { listings: Listing[]; loading: boolean; error: string | null } {
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchListings()
      .then((rows) => {
        if (!active) return;
        setError(null);
        setListings(rows);
      })
      .catch((err: Error) => {
        if (!active) return;
        setError(err.message);
        setListings([]);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
    };
  }, []);

  return { listings, loading, error };
}

export function useListing(id: string | null): { listing: Listing | null; loading: boolean; error: string | null } {
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      setListing(null);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    fetchListing(id)
      .then((row) => {
        if (!active) return;
        setError(null);
        setListing(row);
      })
      .catch((err: Error) => {
        if (!active) return;
        setError(err.message);
        setListing(null);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
    };
  }, [id]);

  return { listing, loading, error };
}
