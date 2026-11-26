// Site contact details and links. Fixed here, not read from a database: listings
// come from the main site (see mainSource.ts) and the old Supabase settings table
// is no longer reachable, so the site must not depend on it for its phone number.
//
// To change a value, edit SITE_SETTINGS below (or set the matching VITE_* variable
// at build time for the optional links) and redeploy.
import { BRAND_NAME } from '@/lib/brand';

export interface SiteSettings {
  company_name: string;
  phone_display: string;
  phone_tel: string;
  whatsapp_phone: string;
  whatsapp_default_message: string;
  google_maps_api_key: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  youtube_url: string | null;
  linkedin_url: string | null;
}

const env = (k: string): string | null => {
  const v = (import.meta.env as Record<string, string | undefined>)[k];
  return v && v.trim() ? v.trim() : null;
};

export const SITE_SETTINGS: SiteSettings = {
  company_name: BRAND_NAME,
  phone_display: '+90 532 627 61 94',
  phone_tel: '+905326276194',
  whatsapp_phone: '905326276194',
  whatsapp_default_message: 'Merhaba Coşkun Bey, ilanınız hakkında detaylı bilgi almak istiyorum.',
  google_maps_api_key: env('VITE_GOOGLE_MAPS_API_KEY'),
  instagram_url: env('VITE_INSTAGRAM_URL') ?? 'https://www.instagram.com/yavuzyigittgayrimenkul/',
  facebook_url: env('VITE_FACEBOOK_URL'),
  youtube_url: env('VITE_YOUTUBE_URL'),
  linkedin_url: env('VITE_LINKEDIN_URL'),
};

/** Kept as a hook so existing components need no change; the values never load. */
export function useSiteSettings(): { settings: SiteSettings; loading: false; error: null } {
  return { settings: SITE_SETTINGS, loading: false, error: null };
}
