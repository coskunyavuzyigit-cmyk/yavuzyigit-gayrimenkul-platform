// Ziyaretçi sayımı: ilan görüntülenmesi, WhatsApp ve arama tıklamaları ana sitenin paneline gider
// (worker /api/ana/ilan-olay → yavuzyigitgayrimenkul.com/api/public/ilan-olay). Panelde ilan sayfasında
// "karasukocaali.com payı" olarak görünür. Aynı tarayıcıdan tekrarlar sayılmaz (ana siteyle aynı süreler).
import type { Listing } from '@/lib/supabase';

export type IlanOlayTuru = 'view' | 'whatsapp' | 'call' | 'share';

const TEKRAR_MS: Record<IlanOlayTuru, number> = { view: 30 * 60_000, whatsapp: 60_000, call: 60_000, share: 60_000 };

function sayilmali(id: string, tur: IlanOlayTuru): boolean {
  try {
    const son = Number(localStorage.getItem(`kk-olay:${tur}:${id}`) ?? 0);
    return !(Number.isFinite(son) && Date.now() - son < TEKRAR_MS[tur]);
  } catch {
    return true;
  }
}

export function ilanOlayiGonder(l: Pick<Listing, 'id' | 'slug'>, tur: IlanOlayTuru): void {
  if (!l.id || typeof window === 'undefined' || !sayilmali(l.id, tur)) return;
  try { localStorage.setItem(`kk-olay:${tur}:${l.id}`, String(Date.now())); } catch { /* gizli mod */ }
  const govde = JSON.stringify({ ilan_id: l.id, ilan_slug: l.slug ?? '', tur });
  // Sayfadan ayrılan tıklamalarda (wa.me, tel:) da gitsin diye önce sendBeacon.
  try {
    if (navigator.sendBeacon?.('/api/ana/ilan-olay', new Blob([govde], { type: 'application/json' }))) return;
  } catch { /* aşağıdaki yolu dene */ }
  void fetch('/api/ana/ilan-olay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: govde, keepalive: true }).catch(() => undefined);
}
