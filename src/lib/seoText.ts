import type { Listing } from '@/lib/supabase';
import { CATEGORY_LABELS } from '@/lib/mainSource';

// Same title template as the server-rendered /ilan page (api/ilan.ts), so the
// tab title doesn't change once the app takes over.
export function listingSeoTitle(l: Listing): string {
  const type = CATEGORY_LABELS[l.category ?? 'arsa'] ?? 'Arsa';
  const place = [l.district, l.neighborhood].filter(Boolean).join(' ');
  const offer = l.offer_type === 'kiralik' ? 'Kiralık' : 'Satılık';
  const fmt = (n: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(n);
  return [
    `${place ? place + ' ' : ''}${offer} ${type}`,
    l.area_m2 > 0 ? `${fmt(l.area_m2)} m²` : '',
    l.price > 0 ? `${fmt(l.price)} TL` : '',
  ].filter(Boolean).join(' · ');
}
