// Listings come from the MAIN site's database (yavuzyigitgayrimenkul.com).
// Whatever is published there shows up here automatically, under this
// site's own brand. This site only READS, with the public (publishable) key,
// so it can only see listings the main site already shows publicly.
//
// Switch back to this site's own database by setting
// VITE_LISTING_SOURCE=local at build time.
import { createClient } from '@supabase/supabase-js';
import { supabase, type Listing } from '@/lib/supabase';
import type { ParcelGeometry } from '@/lib/cesiumGoogle3DTiles';

// The LIVE database of yavuzyigitgayrimenkul.com (same backend its vite.config
// pins as CANONICAL_BACKEND: jtguowhsagoihxdqqshf). The older Lovable Cloud copy
// (llistmubnxxuqwwormkn) is no longer updated by the panel and must not be used.
const MAIN_URL =
  (import.meta.env.VITE_MAIN_SUPABASE_URL as string | undefined) ?? 'https://jtguowhsagoihxdqqshf.supabase.co';
const MAIN_KEY =
  (import.meta.env.VITE_MAIN_SUPABASE_KEY as string | undefined) ?? 'sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0';

export const USE_MAIN_SOURCE = (import.meta.env.VITE_LISTING_SOURCE as string | undefined) !== 'local';

// New-style keys (sb_publishable_…) are not JWTs: they must travel only in
// the `apikey` header, never as `Authorization: Bearer`, or the API rejects them.
function keyAwareFetch(key: string): typeof fetch {
  const isNewKey = key.startsWith('sb_publishable_');
  return (input, init) => {
    const headers = new Headers(init?.headers);
    if (isNewKey && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
    headers.set('apikey', key);
    return fetch(input, { ...init, headers });
  };
}

const main = createClient(MAIN_URL, MAIN_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, storageKey: 'main-source' },
  global: { fetch: keyAwareFetch(MAIN_KEY) },
});

// Columns needed from the main site (keeps the payload small).
const MAIN_COLUMNS = [
  'id', 'slug', 'title', 'category', 'status', 'featured', 'region', 'neighborhood', 'area_m2', 'price',
  'image', 'images', 'og_image', 'video_url', 'tanitim_video', 'badges', 'summary', 'verified', 'is_real', 'imar_status', 'tapu_status',
  'building_permission', 'sea_distance', 'sea_view', 'ada', 'parsel', 'lat', 'lng', 'offer_type', 'created_at', 'sort_order',
  // Structured details for the spec chips (same source the main site's chips use).
  'alt_tur', 'konut', 'arsa', 'room_count', 'floor_info', 'heating', 'building_age',
].join(',');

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
  let q = main.from('listing_parcels').select('listing_id,geojson').eq('status', 'ok');
  if (ids) q = q.in('listing_id', ids);
  const { data, error } = await q;
  const out = new Map<string, Parcel>();
  if (error || !data) return out; // map is optional; listings still load
  for (const r of data as { listing_id: string; geojson: unknown }[]) {
    const p = parseParcel(r.geojson);
    if (p) out.set(r.listing_id, p);
  }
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
    infrastructure: null,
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
  const [res, parcels] = await Promise.all([
    // Same order as the main site: featured first, then the panel's sort order.
    main.from('listings').select(MAIN_COLUMNS)
      .order('featured', { ascending: false })
      .order('sort_order', { ascending: true }),
    fetchParcels(),
  ]);
  if (res.error) throw new Error(res.error.message);
  return ((res.data as unknown as MainRow[]) ?? [])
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
  const res = await main.from('listings').select(MAIN_COLUMNS).or(`slug.eq.${key},id.eq.${key}`).limit(1).maybeSingle();
  if (res.error) throw new Error(res.error.message);
  const row = res.data as unknown as MainRow | null;
  if (!row || !isMirrorable(row)) return null;
  const parcels = await fetchParcels([str(row.id)]);
  return withParcel(mapMainRow(row), parcels.get(str(row.id)));
}
