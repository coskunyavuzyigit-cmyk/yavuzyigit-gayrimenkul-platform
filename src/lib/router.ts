import { useEffect, useState } from 'react';
import { supabase, type Listing } from '@/lib/supabase';

export type Route =
  | { name: 'home' }
  | { name: 'listing'; id: string }
  | { name: 'campaign'; slug: 'kocaali-arsa' | 'arsa-anahtar-teslim-ev' | 'karasu-villa' }
  | { name: 'admin' };

export function parseHash(): Route {
  const h = window.location.hash.replace(/^#/, '') || window.location.pathname;
  if (!h || h === '/' || h === '/home') return { name: 'home' };
  const listingMatch = h.match(/^\/ilan\/([0-9a-f-]{36})$/i);
  if (listingMatch) return { name: 'listing', id: listingMatch[1] };
  const campaignMatch = h.match(/^\/kampanya\/(kocaali-arsa|arsa-anahtar-teslim-ev|karasu-villa)$/i);
  if (campaignMatch) return { name: 'campaign', slug: campaignMatch[1] as 'kocaali-arsa' | 'arsa-anahtar-teslim-ev' | 'karasu-villa' };
  if (h === '/admin' || h.startsWith('/admin')) return { name: 'admin' };
  return { name: 'home' };
}

export function navigate(route: Route): void {
  let path = '/';
  if (route.name === 'listing') path = `/ilan/${route.id}`;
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
    supabase
      .from('listings')
      .select('*')
      .eq('status', 'published')
      .eq('is_verified', true)
      .order('created_at', { ascending: false })
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) {
          setError(err.message);
          setListings([]);
        } else {
          setError(null);
          setListings((data as Listing[]) ?? []);
        }
        setLoading(false);
      });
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
    supabase
      .from('listings')
      .select('*')
      .eq('id', id)
      .eq('status', 'published')
      .eq('is_verified', true)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) {
          setError(err.message);
          setListing(null);
        } else {
          setError(null);
          setListing((data as Listing) ?? null);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  return { listing, loading, error };
}
