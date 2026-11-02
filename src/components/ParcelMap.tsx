import { useEffect, useMemo, useRef, useState } from 'react';
import { Map as MapIcon, MapPin, Satellite } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { loadLeaflet, escapeHtml, type LeafletNS } from '@/lib/leaflet';
import { resolveLocation, isSaneLatLng } from '@/lib/mapLocation';
import MapTouchGate from '@/components/MapTouchGate';

// Listing page map: satellite view with the parcel boundary drawn in red, plus
// distances to key places. Light 2D Leaflet map like the main site; replaces the
// 3D Google Earth / Cesium viewer, which stayed black on many phones.

const DEFAULT_POIS = [
  { name: 'Kuzey Marmara Otoyolu (Karasu Bağlantı)', lat: 41.0733, lon: 30.6167 },
  { name: 'Sabiha Gökçen Havalimanı', lat: 40.8986, lon: 29.3092 },
  { name: 'Karasu Plajı', lat: 41.0958, lon: 30.6933 },
  { name: 'Sakarya Şehir Merkezi', lat: 40.7801, lon: 30.4033 },
];

const SATELLITE = {
  url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  attribution: 'Uydu görüntüsü &copy; Esri',
};
const STREETS = {
  url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; OpenStreetMap katkıda bulunanlar',
};

function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** GeoJSON [lng, lat] rings → Leaflet [lat, lng] polygons. */
function parcelLatLngs(listing: Listing): [number, number][][][] {
  const g = listing.parcel_geometry;
  if (!g) return [];
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys
    .map((rings) =>
      rings
        .map((ring) => ring.map(([lng, lat]) => [lat, lng] as [number, number]).filter(([lat, lng]) => isSaneLatLng(lat, lng)))
        .filter((ring) => ring.length >= 3),
    )
    .filter((rings) => rings.length > 0);
}

interface ParcelMapProps {
  listing: Listing;
  height?: string;
}

export default function ParcelMap({ listing, height = '480px' }: ParcelMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletNS | null>(null);
  const layersRef = useRef<{ satellite: LeafletNS; streets: LeafletNS } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<'satellite' | 'streets'>('satellite');

  const parcel = useMemo(() => parcelLatLngs(listing), [listing]);
  const verified = Boolean(listing.parcel_geometry_verified && parcel.length > 0);
  // Own coordinates if present, otherwise the district centre (never 0°N 0°E).
  const location = useMemo(() => resolveLocation(listing), [listing]);
  const hasExact = !location.approximate;
  const distances = useMemo(
    () => DEFAULT_POIS.map((p) => ({ name: p.name, km: distanceKm(location.lat, location.lng, p.lat, p.lon) })),
    [location.lat, location.lng],
  );

  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then(
      (L) => {
        if (cancelled || !containerRef.current || mapRef.current) return;
        try {
          const center: [number, number] = [location.lat, location.lng];
          const map = L.map(containerRef.current, {
            center,
            zoom: location.approximate ? 12 : 17,
            scrollWheelZoom: false,
            tap: false,
          });
          const satellite = L.tileLayer(SATELLITE.url, { attribution: SATELLITE.attribution, maxZoom: 19 });
          const streets = L.tileLayer(STREETS.url, { attribution: STREETS.attribution, maxZoom: 19 });
          satellite.addTo(map);
          layersRef.current = { satellite, streets };

          if (parcel.length > 0) {
            const shape = L.polygon(parcel, { color: '#ef4444', weight: 3, fillColor: '#ef4444', fillOpacity: 0.15 }).addTo(map);
            const label = [listing.ada ? `Ada ${listing.ada}` : '', listing.parsel ? `Parsel ${listing.parsel}` : '']
              .filter(Boolean)
              .join(' / ');
            if (label) shape.bindPopup(`<strong>${escapeHtml(label)}</strong>`);
            const bounds = shape.getBounds();
            if (bounds.isValid()) map.fitBounds(bounds.pad(0.6), { maxZoom: 18, animate: false });
          } else if (hasExact) {
            const icon = L.divIcon({
              className: '',
              html: '<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#d4af5a;color:#14120d;font-weight:800;font-size:13px;border:2px solid #14120d;box-shadow:0 2px 6px rgba(0,0,0,.5)">₺</span>',
              iconSize: [30, 30],
              iconAnchor: [15, 15],
            });
            L.marker(center, { icon, title: listing.title }).addTo(map);
            map.setView(center, 16, { animate: false });
          } else {
            // No exact position: show the district only, no pin that would suggest a precise spot.
            map.setView(center, 12, { animate: false });
          }
          mapRef.current = map;
          setReady(true);
          // Layout may still be settling right after mount: re-measure once.
          requestAnimationFrame(() => map.invalidateSize());
        } catch {
          setFailed(true);
        }
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      layersRef.current = null;
      setReady(false);
    };
    // The map is built once per listing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing.id]);

  // Keep the map correctly sized when its box changes (rotation, address bar, tabs).
  useEffect(() => {
    const el = containerRef.current;
    if (!ready || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => mapRef.current?.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);

  // Switch between satellite and street view.
  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    if (!ready || !map || !layers) return;
    const on = mode === 'satellite' ? layers.satellite : layers.streets;
    const off = mode === 'satellite' ? layers.streets : layers.satellite;
    if (map.hasLayer(off)) map.removeLayer(off);
    if (!map.hasLayer(on)) on.addTo(map);
  }, [mode, ready]);

  const googleMaps = hasExact
    ? `https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${listing.neighborhood ? listing.neighborhood + ' ' : ''}${listing.district} Sakarya`)}`;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <span
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
            verified ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300' : 'border-amber-500/50 bg-amber-500/10 text-amber-300'
          }`}
        >
          {verified ? '✓ Doğrulanmış parsel sınırı' : hasExact ? 'Parsel sınırı girilmemiş' : `Yaklaşık konum: ${location.label}`}
        </span>
        <div className="flex items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-700 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMode('satellite')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 ${mode === 'satellite' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'}`}
            >
              <Satellite className="h-3.5 w-3.5" /> Uydu
            </button>
            <button
              type="button"
              onClick={() => setMode('streets')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 ${mode === 'streets' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'}`}
            >
              <MapIcon className="h-3.5 w-3.5" /> Harita
            </button>
          </div>
          <a href={googleMaps} target="_blank" rel="noreferrer" className="text-xs font-semibold text-amber-400 underline">
            Google Haritalar'da aç
          </a>
        </div>
      </div>

      <MapTouchGate className="bg-slate-200" style={{ height }} onChange={() => mapRef.current?.invalidateSize()}>
        <div ref={containerRef} className="absolute inset-0 z-0" aria-label="Parsel haritası" />
        {!ready && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-slate-600">
            <MapIcon className="h-4 w-4" /> {failed ? 'Harita yüklenemedi. Sayfayı yenileyin.' : 'Harita yükleniyor…'}
          </div>
        )}
        {ready && !hasExact && (
          <div className="pointer-events-none absolute left-2 top-2 z-[400] max-w-[80%] rounded-lg bg-slate-950/85 px-3 py-2 text-xs text-slate-200 shadow-lg">
            Bu ilanın kesin konumu haritada işaretli değil; {location.label} bölgesi gösteriliyor. Kesin konum için WhatsApp'tan yazın.
          </div>
        )}
      </MapTouchGate>

      <div className="border-t border-slate-800 bg-slate-950/60 px-4 py-3">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          <MapPin className="h-3.5 w-3.5 text-amber-500" />
          Önemli Noktalara Mesafe{!hasExact && ' (bölge merkezinden yaklaşık)'}
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {distances.map((d) => (
            <li key={d.name} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-800/40 px-3 py-2 text-xs">
              <span className="text-slate-300">{d.name}</span>
              <span className="font-bold text-amber-400">{hasExact ? '' : '~'}{d.km.toFixed(1)} km</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
