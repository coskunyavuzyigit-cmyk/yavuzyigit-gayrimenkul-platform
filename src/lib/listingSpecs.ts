// Spec chips ("2+1", "2 Banyo", "120 m²", "Asfalt yol" …) — same rules as the
// main site (yavuzyigitgayrimenkul.com, src/lib/listing-specs.ts) so both sites
// show identical chips. Structured details entered in the main panel (konut /
// arsa) come first; when they are missing only a few features that can be read
// safely from the listing text are added. Empty values never become chips and
// nothing is guessed.
import type { Listing } from '@/lib/supabase';
import { formatNumber } from '@/lib/format';

export type SpecIcon =
  | 'rooms' | 'bath' | 'area' | 'floor' | 'age' | 'heat' | 'pool' | 'site' | 'view' | 'parking'
  | 'furnished' | 'credit' | 'zoning' | 'permit' | 'road' | 'power' | 'water' | 'deed' | 'sea'
  | 'flat' | 'front' | 'house';

export interface Spec { key: string; icon: SpecIcon; label: string }

type Rec = Record<string, unknown>;
const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(s(v)) || 0);
const capFirst = (v: string) => (v ? v.charAt(0).toLocaleUpperCase('tr') + v.slice(1) : v);
const area = (m2: number) => `${formatNumber(m2)} m²`;
const KAT_SAYISI: Record<number, string> = { 2: 'Dubleks', 3: 'Tripleks' };

/** "Denize 200 metre mesafede", "4 kilometre" → "Denize 200 m" / "Denize 4 km". No number → "". */
export function seaDistanceShort(text: string | null | undefined): string {
  const m = (text ?? '').toLocaleLowerCase('tr').match(/(\d+(?:[.,]\d+)?)\s*(km|kilometre|metre|mt|m)\b/);
  if (!m) return '';
  return `Denize ${m[1]} ${m[2] === 'km' || m[2] === 'kilometre' ? 'km' : 'm'}`;
}

function heatShort(v: string): string {
  if (!v) return '';
  const low = v.toLocaleLowerCase('tr');
  if (low.includes('yok')) return '';
  if (low.includes('kombi') || low.includes('doğalgaz')) return 'Doğalgaz';
  return capFirst(v.split('(')[0]!.trim());
}

export function deedShort(v: string): string {
  const t = v.trim();
  if (!t) return '';
  const low = t.toLocaleLowerCase('tr');
  if (low.includes('irtifak')) return 'Kat irtifaklı';
  if (low.includes('mülkiyet')) return 'Kat mülkiyetli';
  if (low.includes('hisseli')) return 'Hisseli tapu';
  if (low.includes('müstakil')) return 'Müstakil tapu';
  return t.length <= 18 ? capFirst(t) : '';
}

function floorLabel(kat: string, katSayisi: number, isFlat: boolean): string {
  // In a flat kat_sayisi is the building's floor count: the flat itself is not a duplex/triplex.
  if (!isFlat && KAT_SAYISI[katSayisi]) return KAT_SAYISI[katSayisi]!;
  if (isFlat && !kat) return '';
  if (!kat) return katSayisi > 1 ? `${katSayisi} katlı` : '';
  return /^-?\d+$/.test(kat) ? `${kat}. kat` : kat;
}

function textSpecs(l: Listing): Spec[] {
  const src = [l.title, l.description ?? '', ...(l.badges ?? []), l.zoning_status ?? '', l.tapu_status ?? '']
    .join(' ')
    .toLocaleLowerCase('tr');
  const out: Spec[] = [];
  if (src.includes('ruhsat')) out.push({ key: 'permit', icon: 'permit', label: 'Ruhsatı hazır' });
  else if (src.includes('imarl')) out.push({ key: 'zoning', icon: 'zoning', label: 'İmarlı' });
  if (src.includes('müstakil tapu') || src.includes('müstakil parsel')) out.push({ key: 'deed', icon: 'deed', label: 'Müstakil tapu' });
  if (src.includes('asfalt')) out.push({ key: 'road', icon: 'road', label: 'Asfalt yol' });
  if (src.includes('denize yakın') || src.includes('deniz manzar') || src.includes('deniz gören'))
    out.push({ key: 'sea', icon: 'sea', label: src.includes('manzar') || src.includes('gören') ? 'Deniz manzarası' : 'Denize yakın' });
  return out;
}

export function listingSpecs(l: Listing): Spec[] {
  const k: Rec = l.konut ?? {};
  const a: Rec = l.arsa ?? {};
  const specs: Spec[] = [];
  const add = (key: string, icon: SpecIcon, label: string) => {
    const t = label.trim();
    // Same key or same text never twice (e.g. 'Deniz manzarası' from the form and from the listing text).
    if (t && !specs.some((x) => x.key === key || x.label === t)) specs.push({ key, icon, label: t });
  };
  const cat = l.category ?? 'arsa';
  const isHome = cat === 'ev' || cat === 'isyeri';

  if (isHome) {
    add('rooms', 'rooms', s(k.oda) || s(l.room_count));
    add('bath', 'bath', n(k.banyo) ? `${n(k.banyo)} Banyo` : '');
    const m2 = n(k.brut_m2) || l.area_m2;
    add('area', 'area', m2 > 0 ? area(m2) : '');
    add('floor', 'floor', floorLabel(s(k.kat) || s(l.floor_info), n(k.kat_sayisi), l.alt_tur === 'daire'));
    const age = k.bina_yasi;
    add('age', 'age', age === 0 ? 'Sıfır bina' : n(age) ? `${n(age)} yaşında` : '');
    add('pool', 'pool', k.havuz === 'ozel' ? 'Özel havuz' : k.havuz === 'site' ? 'Site havuzu' : '');
    add('view', 'view', k.manzara === 'deniz' ? 'Deniz manzarası' : k.manzara === 'doga' ? 'Doğa manzarası' : '');
    add('site', 'site', k.site === true ? 'Site içi' : '');
    add('parking', 'parking', k.otopark === 'kapali' ? 'Kapalı otopark' : k.otopark === 'acik' ? 'Otopark' : '');
    add('heat', 'heat', heatShort(s(k.isinma) || s(l.heating)));
    add('furnished', 'furnished', k.esyali === true ? 'Eşyalı' : '');
    add('credit', 'credit', k.krediye_uygun === true ? 'Krediye uygun' : '');
  } else {
    add('area', 'area', l.area_m2 > 0 ? area(l.area_m2) : '');
    if (cat === 'arsa-ev') {
      add('house', 'house', a.ev_durumu === 'anahtar_teslim' ? 'Anahtar teslim ev' : a.ev_durumu === 'mevcut' ? 'Evi var' : 'Arsa + ev');
      add('rooms', 'rooms', s(k.oda));
    }
    add('permit', 'permit', a.ruhsat === 'ruhsat' ? 'Ruhsatlı' : a.ruhsat === 'proje' ? 'Proje hazır' : '');
    const imar = s(a.imar);
    add('zoning', 'zoning', imar ? (imar.length <= 18 ? imar : 'İmarlı') : '');
    add('sea', 'sea', seaDistanceShort(l.sea_distance));
    add('road', 'road', a.yol === 'asfalt' ? 'Asfalt yol' : a.yol === 'stabilize' ? 'Stabilize yol' : '');
    add('deed', 'deed', deedShort(s(a.tapu_turu)));
    add('power', 'power', a.elektrik === 'var' ? 'Elektrik' : '');
    add('water', 'water', a.su === 'sebeke' ? 'Şebeke suyu' : a.su === 'kuyu' ? 'Kuyu suyu' : '');
    add('flat', 'flat', a.egim === 'duz' ? 'Düz arazi' : '');
    add('front', 'front', n(a.cephe_m) ? `${n(a.cephe_m)} m cephe` : '');
  }

  for (const t of textSpecs(l)) {
    if (t.key === 'zoning' && specs.some((x) => x.key === 'permit')) continue;
    if (t.key === 'permit' && specs.some((x) => x.key === 'zoning')) continue;
    add(t.key, t.icon, t.label);
  }
  return specs;
}

/** İmar değerleri: yalnız kayıtlı olanlar; yoksa satır hiç gösterilmez. */
export function zoningFacts(l: Listing): string[] {
  const out: string[] = [];
  if (l.kaks_emsal != null && Number(l.kaks_emsal) > 0) out.push(`Emsal ${formatNumber(l.kaks_emsal, 2)}`);
  if (l.taks != null && Number(l.taks) > 0) out.push(`TAKS ${formatNumber(l.taks, 2)}`);
  if (l.gabari) out.push(`Gabari ${l.gabari}`);
  return out;
}

