import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface SiteSettings {
  id: number;
  company_name: string;
  phone_display: string;
  phone_tel: string;
  whatsapp_phone: string;
  whatsapp_default_message: string;
  google_maps_api_key: string | null;
  company_logo_url: string | null;
  instagram_url: string | null;
  facebook_url: string | null;
  youtube_url: string | null;
  linkedin_url: string | null;
  elevenlabs_api_key: string | null;
  manus_api_key: string | null;
  google_oauth_client_id: string | null;
  google_drive_api_key: string | null;
  ig_sync_profile_url: string | null;
  ig_sync_autopublish: boolean;
  ig_sync_interval_min: number;
  ig_sync_last_run: string | null;
  updated_at: string;
}

export type SiteSettingsInput = Omit<SiteSettings, 'id' | 'updated_at'>;

const FALLBACK: SiteSettings = {
  id: 1,
  company_name: 'Yavuzyiğit Gayrimenkul',
  phone_display: '+90 532 627 61 94',
  phone_tel: '+905326276194',
  whatsapp_phone: '905326276194',
  whatsapp_default_message: 'Merhaba Coşkun Bey, ilanınız hakkında detaylı bilgi almak istiyorum.',
  google_maps_api_key: import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? null,
  company_logo_url: null,
  instagram_url: null,
  facebook_url: null,
  youtube_url: null,
  linkedin_url: null,
  elevenlabs_api_key: import.meta.env.VITE_ELEVENLABS_API_KEY ?? null,
  manus_api_key: import.meta.env.VITE_MANUS_API_KEY ?? null,
  google_oauth_client_id: null,
  google_drive_api_key: null,
  ig_sync_profile_url: null,
  ig_sync_autopublish: false,
  ig_sync_interval_min: 60,
  ig_sync_last_run: null,
  updated_at: new Date().toISOString(),
};

let cachedSettings: SiteSettings | null = null;
const listeners = new Set<(s: SiteSettings) => void>();

function emit(s: SiteSettings) {
  cachedSettings = s;
  for (const l of listeners) l(s);
}

export function useSiteSettings(): { settings: SiteSettings; loading: boolean; error: string | null } {
  const [settings, setSettings] = useState<SiteSettings>(cachedSettings ?? FALLBACK);
  const [loading, setLoading] = useState(!cachedSettings);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listeners.add(setSettings);
    if (cachedSettings) {
      setSettings(cachedSettings);
      setLoading(false);
      return () => {
        listeners.delete(setSettings);
      };
    }
    let active = true;
    supabase
      .from('site_settings')
      .select('*')
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) {
          setError(err.message);
          setLoading(false);
          return;
        }
        const merged = data ? { ...FALLBACK, ...(data as SiteSettings) } : FALLBACK;
        emit(merged);
        setLoading(false);
      });
    return () => {
      active = false;
      listeners.delete(setSettings);
    };
  }, []);

  return { settings, loading, error };
}

export async function fetchSiteSettings(): Promise<SiteSettings> {
  if (cachedSettings) return cachedSettings;
  const { data } = await supabase.from('site_settings').select('*').maybeSingle();
  const merged = data ? { ...FALLBACK, ...(data as SiteSettings) } : FALLBACK;
  emit(merged);
  return merged;
}

export async function updateSiteSettings(input: SiteSettingsInput): Promise<void> {
  const { error } = await supabase
    .from('site_settings')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', 1);
  if (error) throw new Error(error.message);
  const next = { ...cachedSettings, ...input, updated_at: new Date().toISOString() } as SiteSettings;
  emit(next);
}

// Returns the effective Google Maps API key, preferring DB-stored value over env.
export function effectiveGoogleApiKey(settings: SiteSettings | null | undefined): string {
  return (settings?.google_maps_api_key ?? import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();
}
