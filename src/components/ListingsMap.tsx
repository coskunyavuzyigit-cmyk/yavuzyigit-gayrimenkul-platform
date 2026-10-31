import { useEffect, useRef, useState } from 'react';
import { Map as MapIcon } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { formatTRY, formatM2, hasValidCoordinates } from '@/lib/format';

// Same light 2D map as the main site (yavuzyigitgayrimenkul.com): Leaflet +
// OpenStreetMap with gold ₺ markers. Replaces the heavy 3D Cesium globe, which
// downloaded several MB and rendered continuously on page load.

/** Sakarya coast (Karasu – Kocaali – Kaynarca), the main site's default focus. */
const DEFAULT_CENTER: [number, number] = [41.08, 30.62];
const DEFAULT_ZOOM = 10;

// Leaflet is loaded from a CDN on first use (no build dependency), like the
// old Cesium loader did.
const LEAFLET_VERSION = '1.9.4';
const LEAFLET_JS = `https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist/leaflet.js`;
const LEAFLET_CSS = `https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist/leaflet.css`;

/* eslint-disable @typescript-eslint/no-explicit-any */
type LeafletNS = any;
type LeafletMap = any;
type Marker = any;
/* eslint-enable @typescript-eslint/no-explicit-any */

declare global {
  interface Window {
    L?: LeafletNS;
  }
}

let leafletPromise: Promise<LeafletNS> | null = null;
function loadLeaflet(): Promise<LeafletNS> {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = LEAFLET_CSS;
      document.head.appendChild(css);
    }
    const s = document.createElement('script');
    s.src = LEAFLET_JS;
    s.async = true;
    s.onload = () => (window.L ? resolve(window.L) : reject(new Error('Leaflet yüklenemedi')));
    s.onerror = () => {
      leafletPromise = null;
      reject(new Error('Leaflet yüklenemedi'));
    };
    document.head.appendChild(s);
  });
  return leafletPromise;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

interface ListingsMapProps {
  listings: Listing[];
  onSelect?: (l: Listing) => void;
  focusListing?: Listing | null;
  className?: string;
  height?: string;
}

export default function ListingsMap({ listings, onSelect, focusListing, className = '', height = '520px' }: ListingsMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const leafletRef = useRef<LeafletNS | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  // Load the map only when it scrolls near the screen.
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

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
      const map = L.map(containerRef.current, { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, scrollWheelZoom: false });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap katkıda bulunanlar',
        maxZoom: 19,
      }).addTo(map);
      mapRef.current = map;
      setReady(true);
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
    },
    [],
  );

  // (Re)draw markers whenever the listing set changes.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const icon = L.divIcon({
      className: '',
      html: '<span style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#d4af5a;color:#14120d;font-weight:800;font-size:12px;border:2px solid #14120d;box-shadow:0 2px 6px rgba(0,0,0,.4)">₺</span>',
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
      markersRef.current.push(L.marker(pos, { icon, title: l.title, alt: l.title }).addTo(map).bindPopup(popup));
    }

    if (points.length === 1 && points[0]) map.setView(points[0], 14);
    else if (points.length > 1) map.fitBounds(L.latLngBounds(points).pad(0.2));
  }, [ready, listings]);

  // Fly to a listing chosen elsewhere on the page.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !focusListing) return;
    if (!hasValidCoordinates(focusListing.latitude, focusListing.longitude)) return;
    map.flyTo([focusListing.latitude, focusListing.longitude], 15, { duration: 0.8 });
  }, [ready, focusListing]);

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 ${className}`} style={{ height }}>
      <div ref={containerRef} className="absolute inset-0 z-0" aria-label="İlan haritası" />
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-slate-500">
          <MapIcon className="h-4 w-4" /> {failed ? 'Harita yüklenemedi. Sayfayı yenileyin.' : 'Harita yükleniyor…'}
        </div>
      )}
    </div>
  );
}
