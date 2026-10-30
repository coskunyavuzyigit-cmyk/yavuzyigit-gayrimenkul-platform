import { useEffect, useState } from 'react';
import type { Listing } from '@/lib/supabase';
import { fetchListings, fetchListing } from '@/lib/mainSource';

export type Route =
  | { name: 'home' }
  | { name: 'listing'; id: string }
  | { name: 'campaign'; slug: 'kocaali-arsa' | 'arsa-anahtar-teslim-ev' | 'karasu-villa' }
  | { name: 'admin' };

export function parseHash(): Route {
  const h = window.location.hash.replace(/^#/, '') || window.location.pathname;
  if (!h || h === '/' || h === '/home') return { name: 'home' };
  // Accepts both id styles: UUIDs (this site's own DB) and the main site's
  // ids such as "ilan_012" or "ig_18108368087625786".
  const listingMatch = h.match(/^\/ilan\/([A-Za-z0-9_-]{1,80})\/?$/);
  if (listingMatch) return { name: 'listing', id: decodeURIComponent(listingMatch[1]) };
  const campaignMatch = h.match(/^\/kampanya\/(kocaali-arsa|arsa-anahtar-teslim-ev|karasu-villa)$/i);
  if (campaignMatch) return { name: 'campaign', slug: campaignMatch[1] as 'kocaali-arsa' | 'arsa-anahtar-teslim-ev' | 'karasu-villa' };
  if (h === '/admin' || h.startsWith('/admin')) return { name: 'admin' };
  return { name: 'home' };
}

export function navigate(route: Route): void {
  let path = '/';
  if (route.name === 'listing') path = `/ilan/${encodeURIComponent(route.id)}`;
  else if (route.name === 'campaign') path = `/kampanya/${route.slug}`;
  else if (route.name === 'admin') path = '/admin';
  window.location.hash = path;
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parseHash());
  useEffect(() => {
    const onChange = () => setRoute(parseHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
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
