import type { Listing } from '@/lib/supabase';
import { hasValidCoordinates } from '@/lib/format';

// Approximate district centres (Sakarya coast and surroundings). Used ONLY as a
// fallback when a listing has no coordinates of its own, so the map opens in the
// right district instead of at 0°N 0°E (Gulf of Guinea).
const DISTRICT_CENTERS: Record<string, [number, number]> = {
  Karasu: [41.0956, 30.6908],
  Kocaali: [41.0536, 30.8508],
  Kaynarca: [41.0344, 30.3053],
  Ferizli: [40.9442, 30.4625],
  Söğütlü: [40.9067, 30.5404],
  Akçakoca: [41.0883, 31.1186],
  Sapanca: [40.6894, 30.2694],
  Serdivan: [40.7625, 30.3611],
  Adapazarı: [40.7806, 30.4033],
  Erenler: [40.7561, 30.4553],
};
const SAKARYA_COAST: [number, number] = [41.06, 30.75];

export interface ResolvedLocation {
  lat: number;
  lng: number;
  /** true when the position is only the district centre, not the listing itself */
  approximate: boolean;
  /** what the approximate position stands for, e.g. "Kocaali" */
  label: string;
}

/** The listing's own position if it has one, otherwise its district centre. */
export function resolveLocation(listing: Pick<Listing, 'latitude' | 'longitude' | 'district'>): ResolvedLocation {
  if (hasValidCoordinates(listing.latitude, listing.longitude)) {
    return { lat: listing.latitude, lng: listing.longitude, approximate: false, label: '' };
  }
  const center = DISTRICT_CENTERS[listing.district] ?? SAKARYA_COAST;
  return {
    lat: center[0],
    lng: center[1],
    approximate: true,
    label: DISTRICT_CENTERS[listing.district] ? listing.district : 'Sakarya kıyı şeridi',
  };
}

/** True for a finite, in-range latitude/longitude pair. */
export function isSaneLatLng(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}
