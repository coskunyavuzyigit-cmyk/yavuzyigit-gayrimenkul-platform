import { createClient } from '@supabase/supabase-js';
import type { ParcelGeometry } from '@/lib/cesiumGoogle3DTiles';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !anonKey) {

  console.warn('Supabase env vars missing — set VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in .env');
}

export const supabase = createClient(
  url ?? 'https://placeholder.supabase.co',
  anonKey ?? 'placeholder-anon-key',
  {
    auth: { persistSession: true, autoRefreshToken: true },
  },
);

export interface Listing {
  id: string;
  title: string;
  district: string;
  neighborhood: string;
  price: number;
  area_m2: number;
  ada: string | null;
  parsel: string | null;
  zoning_status: string | null;
  kaks_emsal: number | null;
  taks: number | null;
  gabari: string | null;
  latitude: number;
  longitude: number;
  cover_image: string | null;
  /** Ana sitenin hazırladığı fiyat · m² · bölge yazılı kapak kartı (1200x630). */
  price_card_image?: string | null;
  gallery_images: string[];
  gallery_videos: string[];
  is_featured: boolean;
  description: string | null;
  estimated_roi_percentage: number | null;
  health_score: number | null;
  audio_narration_url: string | null;
  tts_narration_text: string | null;
  infrastructure: Partial<Record<
    'electricity' | 'water' | 'gas' | 'road' | 'sewerage' | 'soil_study' | 'single_parcel' | 'fenced',
    boolean
  >> | null;
  status: 'draft' | 'published';
  is_verified: boolean;
  parcel_geometry: ParcelGeometry | null;
  parcel_geometry_source: string | null;
  parcel_geometry_verified: boolean;
  import_source: string | null;
  import_raw_post_id: string | null;
  created_at: string;
  // Extra fields available when listings come from the main site.
  category?: string | null;
  badges?: string[];
  sea_distance?: string | null;
  sea_view?: boolean;
  // Structured home / land details entered in the main site's panel (for spec chips).
  alt_tur?: string | null;
  konut?: Record<string, unknown> | null;
  arsa?: Record<string, unknown> | null;
  room_count?: string | null;
  floor_info?: string | null;
  heating?: string | null;
  building_age?: string | null;
  tapu_status?: string | null;
  reserved?: boolean;
  slug?: string | null;
  offer_type?: string | null;
  sort_order?: number | null;
}

export type ListingInput = Omit<Listing, 'id' | 'created_at'>;
