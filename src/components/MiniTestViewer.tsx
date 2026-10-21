import { useEffect, useRef, useState } from 'react';
import { Plane, Loader2, AlertTriangle, Box } from 'lucide-react';
import { useCesiumAssets } from '@/lib/cesium';
import { use3DFeasibility } from '@/lib/cesiumFallback';
import { loadGooglePhotorealistic3DTiles, addParcelBoundary, type ParcelBoundaryHandle } from '@/lib/cesiumGoogle3DTiles';
import { hasValidCoordinates } from '@/lib/format';
import type { Listing } from '@/lib/supabase';

interface MiniTestViewerProps {
  listing: Listing | null;
  apiKey: string;
  height?: string;
}

// Compact 3D viewer used in the admin dashboard to preview a listing's
// fly-to + parcel boundary + Google 3D Tiles before publishing.
export default function MiniTestViewer({ listing, apiKey, height = '360px' }: MiniTestViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<{
    flyTo: (lat: number, lon: number, alt: number, pitchDeg: number, duration: number) => void;
    destroy: () => void;
  } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawViewerRef = useRef<any>(null);
  const parcelRef = useRef<ParcelBoundaryHandle | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'fallback' | 'error'>('idle');
  const [flying, setFlying] = useState(false);
  const [failReason, setFailReason] = useState('');
  const { ready, error: cesiumError } = useCesiumAssets();
  const { decision } = use3DFeasibility({ checkFps: true, fpsThreshold: 18 });

  // Determine why 3D might be unavailable, for the disabled button tooltip.
  const disabledReason = (() => {
    if (!listing) return 'Önce bir ilan seçin';
    if (!hasValidCoordinates(listing.latitude, listing.longitude)) return 'İlan koordinatı geçersiz';
    if (decision && !decision.use3D) return decision.reason ?? 'WebGL kullanılamıyor';
    if (status === 'fallback') return failReason || '3D modu devre dışı';
    if (status === 'error') return failReason || '3D sahne başlatılamadı';
    if (cesiumError) return 'Cesium yüklenemedi';
    if (status === 'idle' || status === 'loading') return '3D sahnesi yükleniyor…';
    return null;
  })();

  useEffect(() => {
    if (decision && !decision.use3D) {
      setStatus('fallback');
      setFailReason(decision.reason ?? 'WebGL kullanılamıyor');
      return;
    }
  }, [decision]);

  useEffect(() => {
    if (!ready || !containerRef.current || !window.Cesium) return;
    if (decision && !decision.use3D) return;
    if (viewerRef.current) return;
    const Cesium = window.Cesium;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const viewer: any = new Cesium.Viewer(containerRef.current, {
        baseLayer: new Cesium.ImageryLayer(
          new Cesium.OpenStreetMapImageryProvider({ url: 'https://tile.openstreetmap.org/' }),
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
      // @ts-ignore Cesium runtime
      viewer.scene.globe.enableLighting = true;
      try {
        // @ts-ignore Cesium runtime
        // Flat ellipsoid — no Ion terrain token required.
        viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
      } catch { /* terrain optional */ }
      viewer.scene.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(30.4, 40.9, 280000),
        orientation: { heading: 0, pitch: Cesium.Math.toRadians(-30), roll: 0 },
        duration: 0,
      });
      rawViewerRef.current = viewer;
      viewerRef.current = {
        flyTo: (lat, lon, alt, pitchDeg, duration) => {
          viewer.scene.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(lon, lat, alt),
            orientation: { heading: 0, pitch: Cesium.Math.toRadians(pitchDeg), roll: 0 },
            duration,
            complete: () => setFlying(false),
            cancel: () => setFlying(false),
          });
        },
        destroy: () => { try { viewer.destroy(); } catch { /* noop */ } },
      };
      setStatus('ready');
    } catch {
      setStatus('error');
      setFailReason('Cesium sahne başlatılamadı');
    }
    return () => {
      parcelRef.current?.remove();
      parcelRef.current = null;
      rawViewerRef.current = null;
      viewerRef.current?.destroy();
      viewerRef.current = null;
    };
  }, [ready, decision?.use3D]);

  useEffect(() => {
    if (cesiumError && status === 'idle') {
      setStatus('error');
      setFailReason('Cesium kütüphanesi yüklenemedi');
    }
  }, [cesiumError, status]);

  // Safety timeout: if Cesium stays idle/loading for more than 10s after
  // feasibility passed, fall back to error so user isn't stuck on spinner.
  useEffect(() => {
    if (decision && !decision.use3D) return;
    if (status !== 'idle' && status !== 'loading') return;
    const t = window.setTimeout(() => {
      setStatus((s) => {
        if (s === 'ready' || s === 'fallback' || s === 'error') return s;
        setFailReason('3D sahne zaman aşımı (10sn)');
        return 'error';
      });
    }, 10_000);
    return () => window.clearTimeout(t);
  }, [status, decision]);

  // Plot parcel + 3D tiles when listing changes
  useEffect(() => {
    if (status !== 'ready' || !viewerRef.current || !window.Cesium) return;
    const Cesium = window.Cesium;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const viewer: any = (window as any).__miniViewer ?? null;
    void Cesium;
    // Clear previous parcel
    parcelRef.current?.remove();
    parcelRef.current = null;
    if (!listing) return;
    parcelRef.current = addParcelBoundary(rawViewerRef.current, listing);
    loadGooglePhotorealistic3DTiles(rawViewerRef.current, apiKey).catch(() => {});
  }, [listing, status, apiKey]);

  const runFlyTo = () => {
    if (!viewerRef.current || !listing) return;
    setFlying(true);
    viewerRef.current.flyTo(listing.latitude, listing.longitude, 1200, -45, 4);
  };

  if (!listing) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 text-center" style={{ height }}>
        <div className="text-slate-400">
          <Box className="mx-auto mb-2 h-8 w-8 text-amber-500/70" />
          <p className="text-sm">3D test için bir ilan seçin.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40">
      <div className="flex flex-col gap-2 border-b border-slate-800 bg-slate-950/60 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <span className="truncate text-xs font-semibold text-white">3D Test: {listing.title.slice(0, 40)}</span>
        <div className="flex items-center gap-2">
          {disabledReason && (
            <span className="text-[11px] text-amber-300/70">{disabledReason}</span>
          )}
          <button
            onClick={runFlyTo}
            disabled={!!disabledReason || flying}
            className="btn-primary !py-1.5 !text-xs disabled:opacity-50"
            title={disabledReason ?? ''}
          >
            {flying ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plane className="h-3 w-3" />}
            Test Uçuşu
          </button>
        </div>
      </div>
      <div className="relative" style={{ height }}>
        <div ref={containerRef} className="absolute inset-0" />
        {status === 'idle' || status === 'loading' ? (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/80 text-slate-300">
            <div className="flex flex-col items-center gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-amber-500" />
              <span className="text-xs">3D sahnesi yükleniyor…</span>
            </div>
          </div>
        ) : null}
        {status === 'fallback' && (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/80 text-center text-xs text-slate-400">
            <div className="flex flex-col items-center gap-2 px-6">
              <AlertTriangle className="h-5 w-5 text-amber-400" />
              <span>3D modu kullanılamıyor</span>
              <span className="text-slate-500">{failReason}</span>
              {listing && hasValidCoordinates(listing.latitude, listing.longitude) && (
                <a
                  href={`https://www.openstreetmap.org/export/embed.html?bbox=${listing.longitude - 0.05},${listing.latitude - 0.05},${listing.longitude + 0.05},${listing.latitude + 0.05}&layer=mapnik&marker=${listing.latitude},${listing.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-amber-400 underline"
                >
                  2D haritada aç
                </a>
              )}
            </div>
          </div>
        )}
        {status === 'error' && (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/80 text-center text-xs text-slate-400">
            <div className="flex flex-col items-center gap-2 px-6">
              <AlertTriangle className="h-5 w-5 text-red-400" />
              <span>3D sahne başlatılamadı</span>
              <span className="text-slate-500">{failReason}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
