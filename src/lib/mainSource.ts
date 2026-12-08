// Listings come from the MAIN site (yavuzyigitgayrimenkul.com): the same visible
// list its own pages use (Cloudflare R2 copy), read through this site's worker at
// /api/ana/* (same address, so the browser needs no CORS). Whatever is published
// there shows up here automatically, under this site's own brand. Nov 2026: moved
// off Supabase (its quota lock blanked this site) — see worker/index.ts.
//
// Switch back to this site's own database by setting
// VITE_LISTING_SOURCE=local at build time.
import { supabase, type Listing } from '@/lib/supabase';
import type { ParcelGeometry } from '@/lib/cesiumGoogle3DTiles';

export const USE_MAIN_SOURCE = (import.meta.env.VITE_LISTING_SOURCE as string | undefined) !== 'local';

async function anaJson<T>(yol: string): Promise<T> {
  const r = await fetch(`/api/ana/${yol}`, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`ana site ${yol}: ${r.status}`);
  return (await r.json()) as T;
}

type MainRow = Record<string, unknown>;

// Cadastral parcels (TKGM) the main site already fetched for its own map.
// Shared here so both sites show the same locations and boundaries.
interface Parcel { geometry: ParcelGeometry; lat: number; lng: number }

function parseParcel(geojson: unknown): Parcel | null {
  const g = (geojson && typeof geojson === 'object' && (geojson as { type?: string }).type === 'Feature')
    ? (geojson as { geometry?: unknown }).geometry
    : geojson;
  const geom = g as ParcelGeometry | null;
  if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return null;
  const ring = geom.type === 'Polygon' ? geom.coordinates[0] : geom.coordinates[0]?.[0];
  if (!ring || ring.length < 3) return null;
  let lat = 0, lng = 0;
  for (const [x, y] of ring) { lng += x; lat += y; }
  return { geometry: geom, lat: lat / ring.length, lng: lng / ring.length };
}

async function fetchParcels(ids?: string[]): Promise<Map<string, Parcel>> {
  const out = new Map<string, Parcel>();
  try {
    const rows = ids?.length === 1
      ? [await anaJson<{ ilan_id: string; geojson: unknown }>(`parsel?ilan=${encodeURIComponent(ids[0])}`)]
      : (await anaJson<{ parseller: { ilan_id: string; geojson: unknown }[] }>('parsel')).parseller;
    for (const r of rows) {
      if (ids && !ids.includes(r.ilan_id)) continue;
      const p = parseParcel(r.geojson);
      if (p) out.set(r.ilan_id, p);
    }
  } catch { /* map is optional; listings still load */ }
  return out;
}

function withParcel(l: Listing, p: Parcel | undefined): Listing {
  if (!p) return l;
  const hasOwnCoords = l.latitude !== 0 && l.longitude !== 0;
  return {
    ...l,
    latitude: hasOwnCoords ? l.latitude : p.lat,
    longitude: hasOwnCoords ? l.longitude : p.lng,
    parcel_geometry: p.geometry,
    parcel_geometry_source: 'TKGM',
    parcel_geometry_verified: true,
  };
}

const KNOWN_DISTRICTS = ['Karasu', 'Kocaali', 'Kaynarca', 'Ferizli', 'Sapanca', 'Serdivan', 'Adapazarı', 'Erenler', 'Akçakoca', 'Söğütlü'];

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const num = (v: unknown): number => {
  const n = Number(String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

// "KARASU " / "karasu" → "Karasu"; "Sakarya Söğütlü" → "Söğütlü"; plain "Sakarya" → "".
function normalizeDistrict(raw: unknown): string {
  const s = str(raw).toLocaleLowerCase('tr');
  if (!s) return '';
  const hit = KNOWN_DISTRICTS.find((d) => s.includes(d.toLocaleLowerCase('tr')));
  if (hit) return hit;
  if (s === 'sakarya') return '';
  return titleCase(s);
}

function titleCase(s: string): string {
  return s
    .toLocaleLowerCase('tr')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toLocaleUpperCase('tr') + w.slice(1))
    .join(' ');
}

function imageList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? str((x as Record<string, unknown>).url ?? (x as Record<string, unknown>).src) : ''))
    .filter((u) => /^https?:\/\//.test(u));
}

// The main site stores imar as free text ("İmarlı ", "yok", "isgan alınmış"…).
// Collapse it to a few clear values so filters and cards stay consistent.
function zoningFor(row: MainRow): string | null {
  const cat = str(row.category);
  const imar = str(row.imar_status).toLocaleLowerCase('tr');
  if (cat === 'ev') return /iskan|isgan/.test(imar) ? 'İskanlı Konut' : 'Konut (Ev / Villa)';
  if (!imar) return null;
  if (/imarsız|^yok|tarla|tarım/.test(imar)) return 'İmarsız';
  if (/iskan|isgan/.test(imar)) return 'İskanlı';
  if (/turizm/.test(imar)) return 'Turizm İmarlı';
  if (/ticari/.test(imar)) return 'Ticari İmarlı';
  if (/imar/.test(imar)) return 'İmarlı';
  return titleCase(imar);
}

export const CATEGORY_LABELS: Record<string, string> = { arsa: 'Arsa', ev: 'Ev / Villa', 'arsa-ev': 'Arsa + Ev' };

function emsalFor(v: unknown): number | null {
  const s = str(v);
  if (!/^\d+([.,]\d+)?$/.test(s)) return null; // "iki kat", "kat mülkiyeti" etc. are not coefficients
  const n = num(s);
  return n > 0 ? n : null;
}

function gabariFor(v: unknown): string | null {
  const s = str(v);
  if (!s || /^\d+([.,]\d+)?$/.test(s) || /^yok$/i.test(s)) return null;
  const words: Record<string, string> = { bir: '1', iki: '2', üç: '3', dört: '4', beş: '5' };
  const m = s.toLocaleLowerCase('tr').match(/(bir|iki|üç|dört|beş|\d+)\s*kat/);
  return m ? `${words[m[1]] ?? m[1]} kat` : null;
}

// Paneldeki yapılandırılmış arsa seçimleri (yol / elektrik / su) → ilan sayfasındaki "Altyapı" sekmesi.
// Yalnız olumlu seçimler işaretlenir; "yok", "yakında" ya da boş seçim işaret koymaz. Serbest metin
// okunmaz: "Elektrik yok" gibi bir yazı anahtar kelime aramasında yanlışlıkla "var" sayılırdı.
export function infrastructureFor(arsa: Record<string, unknown> | null): Listing['infrastructure'] {
  if (!arsa) return null;
  const flags: NonNullable<Listing['infrastructure']> = {};
  if (arsa.yol === 'asfalt' || arsa.yol === 'stabilize') flags.road = true;
  if (arsa.elektrik === 'var') flags.electricity = true;
  if (arsa.su === 'sebeke' || arsa.su === 'kuyu') flags.water = true;
  return Object.keys(flags).length ? flags : null;
}

export function mapMainRow(row: MainRow): Listing {
  const gallery = imageList(row.images);
  const cover = str(row.image) || gallery[0] || null;
  // Ana sitedeki gibi: onaylı tanıtım videosu (dikey mp4) önce, yoksa kaynak video bağlantısı.
  const video = str(row.tanitim_video) || str(row.video_url);
  const badges = Array.isArray(row.badges) ? (row.badges as unknown[]).map(str).filter(Boolean) : [];
  const lat = Number(row.lat);
  const lng = Number(row.lng);
  return {
    id: str(row.id),
    title: str(row.title),
    district: normalizeDistrict(row.region),
    neighborhood: titleCase(str(row.neighborhood).toLocaleLowerCase('tr').replace(/(^|\s)(mahallesi|mahalle|mah\.?|köyü|köy)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()),
    price: num(row.price),
    area_m2: num(row.area_m2),
    ada: str(row.ada) || null,
    parsel: str(row.parsel) || null,
    zoning_status: zoningFor(row),
    kaks_emsal: emsalFor(row.building_permission),
    taks: null,
    gabari: gabariFor(row.building_permission),
    latitude: Number.isFinite(lat) ? lat : 0,
    longitude: Number.isFinite(lng) ? lng : 0,
    cover_image: cover,
    price_card_image: /^https?:\/\//.test(str(row.og_image)) ? str(row.og_image) : null,
    gallery_images: gallery.filter((u) => u !== cover),
    gallery_videos: video ? [video] : [],
    is_featured: row.featured === true,
    description: str(row.summary) || null,
    estimated_roi_percentage: null,
    health_score: null,
    audio_narration_url: null,
    tts_narration_text: null,
    infrastructure: infrastructureFor(asRecord(row.arsa)),
    status: 'published',
    reserved: str(row.status) === 'reserved',
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : null,
    is_verified: row.verified === true,
    parcel_geometry: null,
    parcel_geometry_source: null,
    parcel_geometry_verified: false,
    import_source: 'yavuzyigitgayrimenkul.com',
    import_raw_post_id: str(row.slug) || null,
    slug: str(row.slug) || null,
    offer_type: str(row.offer_type) || null,
    created_at: str(row.created_at),
    category: str(row.category) || null,
    badges,
    sea_distance: str(row.sea_distance) || null,
    sea_view: row.sea_view === true,
    alt_tur: str(row.alt_tur) || null,
    konut: asRecord(row.konut),
    arsa: asRecord(row.arsa),
    room_count: str(row.room_count) || null,
    floor_info: str(row.floor_info) || null,
    heating: str(row.heating) || null,
    building_age: str(row.building_age) || null,
    tapu_status: str(row.tapu_status) || null,
  };
}

// Exactly the main site's rule (isPubliclyVisible): everything except
// draft, passive and sold is shown — so "Rezerve" listings appear too.
const HIDDEN_STATUSES = ['passive', 'sold', 'draft'];
function isMirrorable(row: MainRow): boolean {
  return !HIDDEN_STATUSES.includes(str(row.status) || 'published');
}

export async function fetchListings(): Promise<Listing[]> {
  if (!USE_MAIN_SOURCE) {
    const { data, error } = await supabase
      .from('listings').select('*')
      .eq('status', 'published').eq('is_verified', true)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data as Listing[]) ?? [];
  }
  const [rows, parcels] = await Promise.all([anaJson<MainRow[]>('ilan-listesi'), fetchParcels()]);
  // Same order as the main site: featured first, then the panel's sort order.
  const sira = (r: MainRow) => (Number.isFinite(Number(r.sort_order)) ? Number(r.sort_order) : 1e9);
  return [...(Array.isArray(rows) ? rows : [])]
    .sort((a, b) => Number(b.featured === true) - Number(a.featured === true) || sira(a) - sira(b))
    .filter(isMirrorable)
    .map((r) => withParcel(mapMainRow(r), parcels.get(str(r.id))));
}

// Listing addresses are slugs ("kocaali-alandere-…") or ids; both are plain
// [a-z0-9_-] text. Anything else is stripped so it can't alter the filter.
function safeKey(v: string): string {
  return v.replace(/[^A-Za-z0-9_\-çğıöşüÇĞİÖŞÜ]/g, '');
}

export async function fetchListing(id: string): Promise<Listing | null> {
  if (!USE_MAIN_SOURCE) {
    const { data, error } = await supabase
      .from('listings').select('*')
      .eq('id', id).eq('status', 'published').eq('is_verified', true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as Listing) ?? null;
  }
  const key = safeKey(id);
  if (!key) return null;
  const rows = await anaJson<MainRow[]>('ilan-listesi');
  const row = (Array.isArray(rows) ? rows : []).find((r) => str(r.slug) === key || str(r.id) === key) ?? null;
  if (!row || !isMirrorable(row)) return null;
  const parcels = await fetchParcels([str(row.id)]);
  return withParcel(mapMainRow(row), parcels.get(str(row.id)));
}
