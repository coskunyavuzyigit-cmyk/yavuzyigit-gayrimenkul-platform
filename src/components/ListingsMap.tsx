import { useEffect, useRef, useState } from 'react';
import { Map as MapIcon } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { loadLeaflet, loadMarkerCluster, escapeHtml, type LeafletNS } from '@/lib/leaflet';
import MapTouchGate from '@/components/MapTouchGate';
import { formatTRY, formatM2, hasValidCoordinates } from '@/lib/format';

// Same light 2D map as the main site (yavuzyigitgayrimenkul.com): Leaflet +
// OpenStreetMap with gold ₺ markers. Replaces the heavy 3D Cesium globe (several
// MB, rendered continuously, showed black on some phones).

/** Sakarya coast (Karasu – Kocaali – Kaynarca), the main site's default focus. */
const DEFAULT_CENTER: [number, number] = [41.08, 30.62];
const DEFAULT_ZOOM = 10;

interface ListingsMapProps {
  listings: Listing[];
  onSelect?: (l: Listing) => void;
  focusListing?: Listing | null;
  className?: string;
  height?: string;
  /** Bu ilanın işareti büyütülüp öne alınır (liste kartının üstüne gelince). */
  highlightId?: string | null;
  /** true: işarete basınca açılır pencere yerine doğrudan ilan açılır. */
  clickOpens?: boolean;
}

export default function ListingsMap({ listings, onSelect, focusListing, className = '', height = '520px', highlightId = null, clickOpens = false }: ListingsMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletNS | null>(null);
  const layerRef = useRef<LeafletNS | null>(null);
  const leafletRef = useRef<LeafletNS | null>(null);
  const markersRef = useRef(new Map<string, LeafletNS>());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const focusRef = useRef(focusListing);
  focusRef.current = focusListing;
  // Load the map only when it scrolls near the screen.
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const missingCount = listings.filter((l) => !hasValidCoordinates(l.latitude, l.longitude)).length;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Create the map once.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      leafletRef.current = L;
      const map = L.map(containerRef.current, { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, scrollWheelZoom: false, tap: false });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap katkıda bulunanlar',
        maxZoom: 19,
      }).addTo(map);
      mapRef.current = map;
      setReady(true);
      requestAnimationFrame(() => map.invalidateSize());
    }, () => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  useEffect(
    () => () => {
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
    },
    [],
  );

  // Keep the map correctly sized when its box changes (rotation, address bar).
  useEffect(() => {
    const el = containerRef.current;
    if (!ready || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => mapRef.current?.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);

  // (Re)draw markers whenever the listing set changes.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;
    let cancelled = false;

    (async () => {
      const clustered = await loadMarkerCluster(); // false → plain markers, still works
      if (cancelled || mapRef.current !== map) return;

      layerRef.current?.remove();
      const group = clustered
        ? L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 45, spiderfyOnMaxZoom: true })
        : L.layerGroup();
      layerRef.current = group;

      markersRef.current.clear();
      const icon = L.divIcon({
        className: '',
        html: '<span style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#d4af5a;color:#14120d;font-weight:800;font-size:12px;border:2px solid #14120d;box-shadow:0 2px 6px rgba(0,0,0,.4);transition:transform .15s">₺</span>',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      const points: [number, number][] = [];
      for (const l of listings) {
        if (!hasValidCoordinates(l.latitude, l.longitude)) continue;
        const pos: [number, number] = [l.latitude, l.longitude];
        points.push(pos);
        const place = [l.neighborhood, l.district].filter(Boolean).join(' / ');
        const popup = document.createElement('div');
        popup.style.minWidth = '180px';
        popup.innerHTML = `<strong style="display:block;font-size:13px;line-height:1.3">${escapeHtml(l.title)}</strong>
          ${place ? `<div style="margin-top:4px;font-size:12px;color:#555">${escapeHtml(place)}</div>` : ''}
          <div style="margin-top:4px;font-size:13px;font-weight:800">${escapeHtml(formatTRY(l.price))} · ${escapeHtml(formatM2(l.area_m2))}</div>`;
        const link = document.createElement('button');
        link.type = 'button';
        link.textContent = 'İlanı incele →';
        link.style.cssText = 'margin-top:6px;font-size:12px;font-weight:700;color:#8a6a1f;background:none;border:0;padding:0;cursor:pointer';
        link.addEventListener('click', () => onSelectRef.current?.(l));
        popup.appendChild(link);
        const marker = L.marker(pos, { icon, title: l.title, alt: l.title });
        if (clickOpens) marker.on('click', () => onSelectRef.current?.(l));
        else marker.bindPopup(popup);
        markersRef.current.set(l.id, marker);
        group.addLayer(marker);
      }
      group.addTo(map);

      // Frame the listings once per set; no animation so it can never fight a fly-to.
      if (!focusRef.current) {
        if (points.length === 1 && points[0]) map.setView(points[0], 14, { animate: false });
        else if (points.length > 1) map.fitBounds(L.latLngBounds(points).pad(0.2), { animate: false });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, listings, clickOpens]);

  // Liste kartının üstüne gelinen ilanın işaretini vurgula (kümede gizliyse dokunulmaz).
  useEffect(() => {
    if (!ready || !highlightId) return;
    const el = markersRef.current.get(highlightId)?.getElement?.() as HTMLElement | undefined;
    const span = el?.firstElementChild as HTMLElement | null | undefined;
    if (!el || !span) return;
    const prevZ = el.style.zIndex;
    el.style.zIndex = '10000';
    span.style.transform = 'scale(1.45)';
    span.style.background = '#f59e0b';
    span.style.boxShadow = '0 0 0 4px rgba(245,158,11,.35), 0 2px 6px rgba(0,0,0,.4)';
    return () => {
      el.style.zIndex = prevZ;
      span.style.transform = '';
      span.style.background = '#d4af5a';
      span.style.boxShadow = '0 2px 6px rgba(0,0,0,.4)';
    };
  }, [ready, highlightId, listings]);

  // Fly to a listing chosen elsewhere on the page.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !focusListing) return;
    if (!hasValidCoordinates(focusListing.latitude, focusListing.longitude)) return;
    map.setView([focusListing.latitude, focusListing.longitude], 15, { animate: true, duration: 0.6 });
  }, [ready, focusListing]);

  return (
    <MapTouchGate
      className={`overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 ${className}`}
      style={{ height }}
      onChange={() => mapRef.current?.invalidateSize()}
    >
      <div ref={containerRef} className="absolute inset-0 z-0" aria-label="İlan haritası" />
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-slate-500">
          <MapIcon className="h-4 w-4" /> {failed ? 'Harita yüklenemedi. Sayfayı yenileyin.' : 'Harita yükleniyor…'}
        </div>
      )}
      {ready && missingCount > 0 && (
        <div className="pointer-events-none absolute bottom-2 left-2 z-[400] max-w-[85%] rounded-lg bg-slate-950/80 px-2.5 py-1.5 text-[11px] text-slate-200 shadow">
          {missingCount} ilanın kesin konumu işaretli değil; liste görünümünden ulaşabilirsiniz.
        </div>
      )}
    </MapTouchGate>
  );
}
