import { useEffect, useRef, useState } from 'react';
import { Plane, Loader2, Map as MapIcon } from 'lucide-react';
import { useCesiumAssets } from '@/lib/cesium';
import { loadGooglePhotorealistic3DTiles, lookAtCameraPosition } from '@/lib/cesiumGoogle3DTiles';
import { useSiteSettings } from '@/lib/siteSettings';
import { use3DFeasibility, withTilesTimeout, type CameraActions } from '@/lib/cesiumFallback';
import { MapCameraControls, MobileScrollLock, FallbackModeBanner } from '@/components/MapOverlays';
import { isMobileViewport } from '@/lib/browserDetect';
import type { Listing } from '@/lib/supabase';
import { hasValidCoordinates } from '@/lib/format';

// Default view when no listing has coordinates yet: Sakarya coast
// (Karasu – Kocaali), where the portfolio is concentrated.
const DEFAULT_CENTER = { lat: 41.08, lon: 30.62 }; // same default focus as the main site's map

function mappableListings(listings: Listing[]): Listing[] {
  return listings.filter((l) => hasValidCoordinates(l.latitude, l.longitude));
}

// Points the camera AT the portfolio. Placing the camera above a point and
// tilting it (the old behaviour) actually shows an area far to the north —
// for Sakarya that meant the Black Sea instead of the listings.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function frameListings(viewer: any, Cesium: any, listings: Listing[], duration: number) {
  const pts = mappableListings(listings);
  const pitch = Cesium.Math.toRadians(-50);
  if (pts.length === 0) {
    const sphere = new Cesium.BoundingSphere(
      Cesium.Cartesian3.fromDegrees(DEFAULT_CENTER.lon, DEFAULT_CENTER.lat, 0), 15000);
    viewer.scene.camera.flyToBoundingSphere(sphere, {
      offset: new Cesium.HeadingPitchRange(0, pitch, 60000), duration,
    });
    return;
  }
  const sphere = Cesium.BoundingSphere.fromPoints(
    pts.map((l) => Cesium.Cartesian3.fromDegrees(l.longitude, l.latitude, 0)));
  // Keep a sensible zoom for a single listing / tightly grouped portfolio.
  const range = Math.max(sphere.radius * 3.2, 6000);
  viewer.scene.camera.flyToBoundingSphere(sphere, {
    offset: new Cesium.HeadingPitchRange(0, pitch, range), duration,
  });
}

interface GlobeMapProps {
  listings: Listing[];
  onSelect?: (l: Listing) => void;
  focusListing?: Listing | null;
  className?: string;
  height?: string;
}

// Loads CesiumJS from CDN, plots markers on 3D globe.
// Falls back to a Leaflet/OSM 2D map if Cesium/WebGL unavailable or FPS too low.
export default function GlobeMap({
  listings,
  onSelect,
  focusListing,
  className = '',
  height = '520px',
}: GlobeMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const viewerAnyRef = useRef<any>(null);
  const viewerRef = useRef<{
    flyTo: (lat: number, lon: number, alt?: number) => void;
    destroy: () => void;
  } | null>(null);
  const cameraRef = useRef<CameraActions | null>(null);
  // Latest listings for camera actions created once at viewer init.
  const listingsRef = useRef<Listing[]>(listings);
  listingsRef.current = listings;
  // Whether the opening view has already been fitted to real listings.
  const framedRef = useRef(false);
  const [activePreview, setActivePreview] = useState<Listing | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const { ready, error } = useCesiumAssets();
  const { decision } = use3DFeasibility({ checkFps: true, fpsThreshold: 18 });
  const [fallbackUrl, setFallbackUrl] = useState<string>('');
  const [fallbackReason, setFallbackReason] = useState<string>('');
  const [tilesMode, setTilesMode] = useState<'google' | 'ion-default' | 'loading'>('loading');
  const { settings } = useSiteSettings();
  const apiKey = (settings?.google_maps_api_key ?? '').trim();

  // If feasibility decision says no 3D, go straight to fallback.
  useEffect(() => {
    if (decision && !decision.use3D && status === 'loading') {
      setStatus('fallback');
      setFallbackUrl(buildOsmEmbed(listings));
      setFallbackReason(decision.reason ?? 'WebGL kullanılamıyor');
    }
  }, [decision, status, listings]);

  // Initialize Cesium once ready + feasibility OK
  useEffect(() => {
    if (!ready || !containerRef.current || !window.Cesium) return;
    if (decision && !decision.use3D) return;
    if (viewerRef.current) return;
    const Cesium = window.Cesium;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let viewer: any;
    let resizeObserver: ResizeObserver | null = null;
    try {
      viewer = new Cesium.Viewer(containerRef.current, {
        baseLayer: new Cesium.ImageryLayer(
          new Cesium.OpenStreetMapImageryProvider({
            url: 'https://tile.openstreetmap.org/',
          }),
        ),
        baseLayerPicker: false,
        geocoder: false,
        homeButton: false,
        sceneModePicker: false,
        navigationHelpButton: false,
        animation: false,
        timeline: false,
        fullscreenButton: false,
        infoBox: false,
        selectionIndicator: false,
      });
      // @ts-ignore Cesium runtime API theming
      viewer.scene.globe.enableLighting = true;
      // @ts-ignore Cesium runtime API
      viewer.scene.skyAtmosphere.show = true;
      try {
        // Flat ellipsoid — no Ion terrain token required.
        viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
      } catch {
        /* terrain optional */
      }
      viewer.scene.globe.show = true;
      viewer.scene.backgroundColor = Cesium.Color.fromCssColorString('#07111f');
      viewer.scene.requestRenderMode = false;
      frameListings(viewer, Cesium, listingsRef.current, 0);
      framedRef.current = mappableListings(listingsRef.current).length > 0;
      viewer.resize();
      viewer.scene.requestRender();
      if (containerRef.current && typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          if (viewer.isDestroyed?.()) return;
          viewer.resize();
          viewer.scene.requestRender();
        });
        resizeObserver.observe(containerRef.current);
      }
      viewer.scene.renderError.addEventListener(() => {
        if (!viewer.isDestroyed?.()) {
          setFallbackReason('3D harita çizilemedi');
          setFallbackUrl(buildOsmEmbed(listings));
          setStatus('fallback');
        }
      });
      viewerAnyRef.current = viewer;
      viewerRef.current = {
        flyTo: (lat: number, lon: number, alt = 2200) => {
          const cam = lookAtCameraPosition(lat, lon, alt, -45);
          viewer.scene.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(cam.lon, cam.lat, cam.alt),
            orientation: { heading: 0, pitch: Cesium.Math.toRadians(-45), roll: 0 },
            duration: 5,
          });
        },
        destroy: () => {
          try { viewer.destroy(); } catch { /* noop */ }
        },
      };

      // Camera actions for the floating controls.
      cameraRef.current = {
        recenter: () => {
          // Re-center on the whole portfolio (uses the latest list).
          frameListings(viewer, Cesium, listingsRef.current, 1.5);
        },
        resetHeading: () => {
          try {
            const dest = viewer.scene.camera.positionWC;
            viewer.scene.camera.flyTo({
              destination: dest,
              orientation: { heading: 0, pitch: viewer.scene.camera.pitch, roll: 0 },
              duration: 1.0,
            });
          } catch { /* noop */ }
        },
      };

      // Google Photorealistic 3D Tiles with 5s timeout → fallback.
      setTilesMode('loading');
      withTilesTimeout(loadGooglePhotorealistic3DTiles(viewer, apiKey), 5000)
        .then(({ timedOut }) => {
          if (timedOut) {
            // Tiles didn't load in time; keep the globe (Ion default) but
            // surface a subtle notice. If the globe itself is unusable we'd
            // go full 2D — but Ion default renders fine without 3D tiles.
            setTilesMode('ion-default');
            return;
          }
          setTilesMode('google');
        })
        .catch(() => setTilesMode('ion-default'));

      setStatus('ready');
    } catch {
      setStatus('fallback');
      setFallbackUrl(buildOsmEmbed(listings));
      setFallbackReason('Cesium sahne başlatılamadı');
    }
    return () => {
      resizeObserver?.disconnect();
      viewerRef.current?.destroy();
      viewerRef.current = null;
      viewerAnyRef.current = null;
      cameraRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, decision?.use3D, apiKey]);

  // Plot/update markers
  useEffect(() => {
    if (status !== 'ready' || !viewerAnyRef.current || !window.Cesium) return;
    const Cesium = window.Cesium;
    const viewer = viewerAnyRef.current;
    try { viewer.entities.removeAll(); } catch { /* viewer gone */ }
    if (!framedRef.current && mappableListings(listings).length > 0) {
      framedRef.current = true;
      try { frameListings(viewer, Cesium, listings, 1.5); } catch { /* keep default view */ }
    }
    const seen = new Set<string>();
    for (const l of mappableListings(listings)) {
      if (seen.has(l.id)) continue; // Cesium entity ids must be unique
      seen.add(l.id);
      let entity: unknown;
      try { entity = viewer.entities.add({
        id: l.id,
        position: Cesium.Cartesian3.fromDegrees(l.longitude, l.latitude, 0),
        billboard: {
          image: buildPinSvg(l.is_featured),
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          scale: 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: l.district,
          font: '12px Inter, sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -26),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#0f172a').withAlpha(0.85),
          backgroundPadding: new Cesium.Cartesian2(8, 6),
        },
      }); } catch { /* skip a marker that cannot be drawn */ }
      void entity;
      // Parcel boundary in gold, like the main site; only shown when zoomed in.
      const ring = parcelRingPositions(l, Cesium);
      if (ring) {
        try {
          viewer.entities.add({
            id: `${l.id}__parcel`,
            polyline: {
              positions: [...ring, ring[0]],
              width: 3,
              material: Cesium.Color.fromCssColorString('#d4af5a'),
              clampToGround: true,
              distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 25000),
            },
          });
        } catch { /* boundary optional */ }
      }
    }
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((evt: { position: unknown }) => {
      const picked = viewer.scene.pick(evt.position);
      if (Cesium.defined(picked) && picked.id && picked.id.id) {
        const pickedId = String(picked.id.id).replace(/__parcel$/, '');
        const found = listings.find((l) => l.id === pickedId);
        if (found) {
          setActivePreview(found);
          viewerRef.current?.flyTo(found.latitude, found.longitude, 2600);
        }
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    return () => {
      handler.destroy();
    };
  }, [listings, status]);

  useEffect(() => {
    if (!focusListing) return;
    if (status === 'ready' && viewerRef.current) {
      viewerRef.current.flyTo(focusListing.latitude, focusListing.longitude, 1800);
      setActivePreview(focusListing);
    } else if (status === 'fallback') {
      // 2D fallback: re-center the OSM iframe on this listing's own coordinates.
      setFallbackUrl(buildOsmEmbedForListing(focusListing));
      setActivePreview(focusListing);
    }
  }, [focusListing, status]);

  // If the Cesium bundle failed to load, fall back to the 2D OSM embed.
  useEffect(() => {
    if (error && status === 'loading') {
      setStatus('fallback');
      setFallbackUrl(buildOsmEmbed(listings));
      setFallbackReason('Cesium yüklenemedi: ' + error);
    }
  }, [error, status, listings]);

  const showMobileLock = status === 'ready' && isMobileViewport();

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40 ${className}`} style={{ height }}>
      <div ref={containerRef} className="absolute inset-0 h-full w-full" />
      {status === 'loading' && (
        <div className="absolute inset-0 grid place-items-center bg-slate-950/80 text-slate-300">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
            <span className="text-sm">3D Küre yükleniyor…</span>
          </div>
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 grid place-items-center bg-slate-950/90 p-6 text-center text-slate-300">
          <div className="flex flex-col items-center gap-3">
            <MapIcon className="h-8 w-8 text-amber-500" />
            <span className="text-sm">Harita yüklenemedi. Aşağıdaki düğmeyle tekrar deneyin.</span>
            <button
              type="button"
              className="btn-ghost !py-2 !text-xs"
              onClick={() => {
                setStatus('loading');
                setErrorMsg('');
                setFallbackUrl(buildOsmEmbed(listings));
                setFallbackReason(errorMsg || 'Cesium yüklenemedi');
                setStatus('fallback');
              }}
            >
              2D Haritaya Geç
            </button>
          </div>
        </div>
      )}
      {status === 'fallback' && (
        <div className="absolute inset-0">
          <iframe
            title="Harita"
            src={fallbackUrl}
            className="h-full w-full border-0 grayscale-[0.2]"
            loading="lazy"
          />
          <FallbackModeBanner reason={fallbackReason} />
        </div>
      )}
      {status === 'ready' && (
        <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs text-slate-300">
          <MapIcon className="h-3.5 w-3.5 text-amber-400" />
          Cesium 3D Küre — Pinlere tıklayın
          <span
            className={`ml-2 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
              tilesMode === 'google'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : tilesMode === 'loading'
                  ? 'border-slate-600 bg-slate-800/60 text-slate-300'
                  : 'border-slate-700 bg-slate-800/40 text-slate-400'
            }`
            }
          >
            {tilesMode === 'google' ? 'Google 3D' : tilesMode === 'loading' ? '3D…' : 'Ion'}
          </span>
        </div>
      )}
      {status === 'ready' && listings.length === 0 && (
        <div className="absolute inset-0 grid place-items-center text-sm text-slate-400">
          Portföyde ilan bulunamadı.
        </div>
      )}
      {status === 'ready' && cameraRef.current && (
        <MapCameraControls
          onRecenter={() => cameraRef.current?.recenter()}
          onResetHeading={() => cameraRef.current?.resetHeading()}
        />
      )}
      {showMobileLock && <MobileScrollLock />}
      {activePreview && (
        <div className="absolute bottom-4 left-4 right-4 z-20 mx-auto max-w-sm animate-float-in rounded-2xl border border-amber-500/40 bg-slate-950/90 p-4 shadow-2xl backdrop-blur-xl">
          <div className="flex items-start gap-3">
            {activePreview.cover_image && (
              <img
                src={activePreview.cover_image}
                alt={activePreview.title}
                className="h-16 w-16 rounded-lg object-cover"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-white">{activePreview.title}</div>
              <div className="text-xs text-slate-400">
                {activePreview.district} • {activePreview.neighborhood}
              </div>
              <div className="mt-1 text-sm font-extrabold text-amber-400">
                {new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(activePreview.price)}
              </div>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => onSelect?.(activePreview)}
              className="btn-primary flex-1 !py-2 !text-xs"
            >
              <Plane className="h-3.5 w-3.5" />
              Detay ve 3D Uçuş
            </button>
            <button
              onClick={() => setActivePreview(null)}
              className="btn-ghost !px-3 !py-2 !text-xs"
            >
              Kapat
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Same marker as the main site's map: gold disc with a ₺ sign, dark ring.
// Featured listings get a slightly larger disc.
function buildPinSvg(featured: boolean): string {
  const size = featured ? 34 : 28;
  const r = size / 2 - 2;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">
  <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="#d4af5a" stroke="#14120d" stroke-width="2"/>
  <text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" font-family="Inter, Arial, sans-serif" font-size="${featured ? 15 : 13}" font-weight="800" fill="#14120d">₺</text>
</svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

// Outer ring of a parcel polygon as Cesium positions (or null).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parcelRingPositions(l: Listing, Cesium: any): unknown[] | null {
  const g = l.parcel_geometry;
  if (!g) return null;
  const ring = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0]?.[0];
  if (!ring || ring.length < 3) return null;
  return ring.map(([lon, lat]) => Cesium.Cartesian3.fromDegrees(lon, lat));
}

function buildOsmEmbed(allListings: Listing[]): string {
  const listings = mappableListings(allListings);
  if (listings.length === 0) {
    return 'https://www.openstreetmap.org/export/embed.html?bbox=29.5,40.6,31.0,41.2&layer=mapnik';
  }
  const lats = listings.map((l) => l.latitude);
  const lons = listings.map((l) => l.longitude);
  const minLat = Math.min(...lats) - 0.05;
  const maxLat = Math.max(...lats) + 0.05;
  const minLon = Math.min(...lons) - 0.05;
  const maxLon = Math.max(...lons) + 0.05;
  const marker = listings
    .map((l) => `marker=${l.latitude},${l.longitude}`)
    .join('&');
  return `https://www.openstreetmap.org/export/embed.html?bbox=${minLon},${minLat},${maxLon},${maxLat}&layer=mapnik&${marker}`;
}

// Build a 2D OSM embed centered on a single listing's own coordinates.
// Tight zoom so the user clearly sees the parcel's location.
function buildOsmEmbedForListing(listing: Listing): string {
  const lat = listing.latitude;
  const lon = listing.longitude;
  const delta = 0.008; // ~800m window
  return `https://www.openstreetmap.org/export/embed.html?bbox=${lon - delta},${lat - delta},${lon + delta},${lat + delta}&layer=mapnik&marker=${lat},${lon}`;
}
