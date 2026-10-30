import { useEffect, useRef, useState, useCallback } from 'react';
import { Plane, Loader2, MapPin, Navigation, X, AlertTriangle, Square, RotateCcw } from 'lucide-react';
import { useCesiumAssets } from '@/lib/cesium';
import { lookAtCameraPosition, loadGooglePhotorealistic3DTiles, addParcelBoundary, fitCameraToParcel, type ParcelBoundaryResult } from '@/lib/cesiumGoogle3DTiles';
import { useSiteSettings } from '@/lib/siteSettings';
import { use3DFeasibility, withTilesTimeout, makeCameraActions, type CameraActions } from '@/lib/cesiumFallback';
import { MapCameraControls, MobileScrollLock, FallbackModeBanner } from '@/components/MapOverlays';
import { AudioTourControl, MobileAudioPrompt } from '@/components/AudioTourControl';
import { useAudioTour } from '@/lib/audioTour';
import { isMobileViewport } from '@/lib/browserDetect';
import type { Listing } from '@/lib/supabase';

interface FlyToViewerProps {
  listing: Listing;
  pois?: { name: string; lat: number; lon: number }[];
  className?: string;
  height?: string;
  apiKeyOverride?: string;
}

const DEFAULT_POIS = [
  { name: 'Kuzey Marmara Otoyolu (Karasu Bağlantı)', lat: 41.0733, lon: 30.6167 },
  { name: 'Sabiha Gökçen Havalimanı', lat: 40.8986, lon: 29.3092 },
  { name: 'Karasu Plajı', lat: 41.0958, lon: 30.6933 },
  { name: 'Sakarya Şehir Merkezi', lat: 40.7801, lon: 30.4033 },
];

export default function FlyToViewer({ listing, pois = DEFAULT_POIS, className = '', height = '460px', apiKeyOverride }: FlyToViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<{
    flyTo: (lat: number, lon: number, alt: number, pitchDeg: number, duration: number, heading?: number, easing?: unknown) => void;
    orbitAround: (lat: number, lon: number, rangeM: number, pitchDeg: number, durationSec: number) => void;
    cancelFlight: () => void;
    destroy: () => void;
  } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const viewerAnyRef = useRef<any>(null);
  const cameraRef = useRef<CameraActions | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback' | 'error'>('loading');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [fallbackReason, setFallbackReason] = useState('');
  const [flightState, setFlightState] = useState<'idle' | 'flying' | 'holding'>('idle');
  const [loadingTooLong, setLoadingTooLong] = useState(false);
  const { ready, error } = useCesiumAssets();
  const { decision } = use3DFeasibility({ checkFps: true, fpsThreshold: 18 });
  const [distances, setDistances] = useState<{ name: string; km: number }[]>([]);
  const [tilesMode, setTilesMode] = useState<'google' | 'ion-default' | 'none' | 'loading'>('loading');
  const parcelHandleRef = useRef<ParcelBoundaryResult | null>(null);
  const parcelHandlerRef = useRef<{ destroy: () => void } | null>(null);
  const [parcelInfo, setParcelInfo] = useState<null | { x: number; y: number; html: string }>(null);
  const [parcelVerified, setParcelVerified] = useState(false);
  const flightTimersRef = useRef<number[]>([]);
  const { settings } = useSiteSettings();
  const apiKey = (apiKeyOverride ?? settings?.google_maps_api_key ?? '').trim();
  const isMobile = isMobileViewport();

  const hasNarration = !!(listing.audio_narration_url?.trim() || listing.tts_narration_text?.trim());
  const audio = useAudioTour({
    narrationUrl: listing.audio_narration_url,
    ttsText: listing.tts_narration_text,
    isMobile,
  });
  const [audioPromptDismissed, setAudioPromptDismissed] = useState(false);

  // Safety timeout: if Cesium stays in 'loading' for more than 12s after
  // feasibility passed, fall back to 2D so the user isn't stuck on a spinner.
  useEffect(() => {
    if (status !== 'loading' || (decision && !decision.use3D)) return;
    const t = window.setTimeout(() => {
      setStatus((s) => {
        if (s !== 'loading') return s;
        viewerRef.current?.destroy();
        viewerRef.current = null;
        viewerAnyRef.current = null;
        cameraRef.current = null;
        setFallbackUrl(buildOsm(listing));
        setFallbackReason('3D sahne zaman aşımına uğradı');
        return 'fallback';
      });
    }, 12_000);
    return () => window.clearTimeout(t);
  }, [status, decision, listing]);

  // Show "loading taking a while" hint after 6s.
  useEffect(() => {
    if (status !== 'loading') { setLoadingTooLong(false); return; }
    const t = window.setTimeout(() => setLoadingTooLong(true), 6_000);
    return () => window.clearTimeout(t);
  }, [status]);

  useEffect(() => {
    const R = 6371;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const out = pois.map((p) => {
      const dLat = toRad(p.lat - listing.latitude);
      const dLon = toRad(p.lon - listing.longitude);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(listing.latitude)) * Math.cos(toRad(p.lat)) * Math.sin(dLon / 2) ** 2;
      return { name: p.name, km: 2 * R * Math.asin(Math.sqrt(a)) };
    });
    setDistances(out);
  }, [listing, pois]);

  // If feasibility decision says no 3D, go straight to fallback.
  useEffect(() => {
    if (decision && !decision.use3D && status === 'loading') {
      viewerRef.current?.destroy();
      viewerRef.current = null;
      viewerAnyRef.current = null;
      cameraRef.current = null;
      setStatus('fallback');
      setFallbackUrl(buildOsm(listing));
      setFallbackReason(decision.reason ?? 'WebGL kullanılamıyor');
    }
  }, [decision, status, listing]);

  useEffect(() => {
    if (!ready || !containerRef.current || !window.Cesium) return;
    if (decision && !decision.use3D) return;
    if (viewerRef.current) return;
    const Cesium = window.Cesium;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let viewer: any;
    try {
      viewer = new Cesium.Viewer(containerRef.current, {
        // Satellite imagery (same source as the main site's parcel map) —
        // land is far easier to read on a photo than on a street map.
        baseLayer: new Cesium.ImageryLayer(
          new Cesium.UrlTemplateImageryProvider({
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            maximumLevel: 19,
            credit: 'Esri, Maxar, Earthstar Geographics',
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
      // @ts-ignore Cesium runtime API — real-time solar positioning + dynamic shadows
      viewer.scene.globe.enableLighting = true;
      // @ts-ignore Cesium runtime API — terrain depth testing so buildings/trees occlude correctly
      viewer.scene.globe.depthTestAgainstTerrain = true;

      // Photorealistic atmosphere & fog for realistic horizon rendering.
      try {
        // @ts-ignore Cesium runtime API
        viewer.scene.skyAtmosphere.show = true;
        // @ts-ignore Cesium runtime API — boost atmospheric scattering intensity
        viewer.scene.skyAtmosphere.hueShift = -0.4;
        viewer.scene.skyAtmosphere.saturationShift = 0.1;
        viewer.scene.skyAtmosphere.brightnessShift = -0.1;
      } catch { /* skyAtmosphere optional */ }
      try {
        // @ts-ignore Cesium runtime API — enable fog for depth perception at horizon
        viewer.scene.fog.enabled = true;
        viewer.scene.fog.density = 2.0e-4;
        // @ts-ignore Cesium runtime API — blend fog with screen space error for soft transition
        viewer.scene.fog.screenSpaceErrorFactor = 2.0;
      } catch { /* fog optional */ }
      try {
        // Flat ellipsoid — no Ion terrain token required.
        viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
      } catch {
        /* terrain optional */
      }

      // Initial framing: fit to the parcel ring if a verified boundary is
      // available; otherwise fall back to a region view at ~4km. The map
      // opens on the parcel, not a generic starting point.
      parcelHandleRef.current?.remove();
      let parcelResult: ParcelBoundaryResult;
      try {
        parcelResult = addParcelBoundary(viewer, listing);
      } catch {
        // Never let a bad boundary break the page; fall back to the point view.
        parcelResult = { remove: () => {}, verified: false, center: { lat: listing.latitude, lon: listing.longitude }, ring: [] };
      }
      parcelHandleRef.current = parcelResult;
      setParcelVerified(parcelResult.verified);

      if (parcelResult.ring.length >= 3) {
        fitCameraToParcel(
          viewer,
          parcelResult.ring,
          listing.latitude,
          listing.longitude,
          0,
        );
      } else {
        const start = lookAtCameraPosition(listing.latitude, listing.longitude, 2500, -40);
        viewer.scene.camera.flyTo({
          destination: Cesium.Cartesian3.fromDegrees(start.lon, start.lat, start.alt),
          orientation: { heading: 0, pitch: Cesium.Math.toRadians(-40), roll: 0 },
          duration: 0,
        });
      }
      // Keep a ref to the active orbit tick so it can be cancelled.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const orbitState: { active: boolean; tick: any; cleanup?: () => void } = { active: false, tick: null };
      viewerAnyRef.current = viewer;
      viewerRef.current = {
        flyTo: (lat, lon, alt, pitchDeg, duration, heading = 0, easing) => {
          // Cancel any in-progress orbit before a normal flyTo.
          if (orbitState.active) { orbitState.active = false; }
          const cam = lookAtCameraPosition(lat, lon, alt, pitchDeg, heading);
          viewer.scene.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(cam.lon, cam.lat, cam.alt),
            orientation: { heading: Cesium.Math.toRadians(heading), pitch: Cesium.Math.toRadians(pitchDeg), roll: 0 },
            duration,
            // Cubic ease-in-out for smooth cinematic trajectory — accelerates
            // gradually, peaks mid-flight, then decelerates to a gentle stop.
            easingFunction: easing ?? Cesium.EasingFunction.CUBIC_IN_OUT,
            complete: () => setFlightState('holding'),
            cancel: () => setFlightState('idle'),
          });
        },
        // Real orbital sweep: camera physically circles the parcel center at a
        // fixed range + pitch, looking at the target. heading goes 0→360.
        // Using camera.lookAt with an animated HeadingPitchRange keeps the
        // parcel pinned to the center of the frame for the whole revolution.
        orbitAround: (lat, lon, rangeM, pitchDeg, durationSec) => {
          if (orbitState.active) { orbitState.active = false; }
          try { viewer.scene.camera.cancelFlight(); } catch { /* noop */ }
          const target = Cesium.Cartesian3.fromDegrees(lon, lat);
          const startHeading = viewer.scene.camera.heading || 0;
          const startTime = performance.now();
          orbitState.active = true;
          const pitchRad = Cesium.Math.toRadians(pitchDeg);
          // ease-in-out so the orbit slows at start/end, not a constant spin.
          const ease = (t: number) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          const tick = () => {
            if (!orbitState.active) return;
            const elapsed = (performance.now() - startTime) / 1000;
            const t = Math.min(elapsed / durationSec, 1);
            const heading = startHeading + Cesium.Math.toRadians(360) * ease(t);
            try {
              viewer.scene.camera.lookAt(
                target,
                new Cesium.HeadingPitchRange(heading, pitchRad, rangeM),
              );
            } catch { /* noop */ }
            if (t < 1) {
              viewer.scene.requestRender();
            } else {
              orbitState.active = false;
              // Release lookAt lock so manual controls work afterwards.
              try { viewer.scene.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); } catch { /* noop */ }
              setFlightState('holding');
            }
          };
          orbitState.tick = tick;
          // Drive the orbit from the Cesium clock so it syncs with rendering.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const removeFn = viewer.clock.onTick.addEventListener((_clock: any) => tick());
          // Store cleanup on the state object so cancelFlight can unhook it.
          orbitState.cleanup = () => {
            orbitState.active = false;
            try { removeFn(); } catch { /* noop */ }
            try { viewer.scene.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); } catch { /* noop */ }
          };
        },
        cancelFlight: () => {
          if (orbitState.active && orbitState.cleanup) { orbitState.cleanup(); }
          try { viewer.scene.camera.cancelFlight(); } catch { /* noop */ }
        },
        destroy: () => {
          if (orbitState.cleanup) orbitState.cleanup();
          try { viewer.destroy(); } catch { /* noop */ }
        },
      };

      // Camera actions — re-center on the parcel, reset heading to north.
      cameraRef.current = makeCameraActions(viewer, listing, Cesium);

      // Plot listing + POIs. When a verified parcel boundary is drawn, the
      // boundary itself marks the spot — no extra pin or long title on top.
      if (!parcelResult.verified) {
        viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(listing.longitude, listing.latitude, 0),
          billboard: {
            image: featuredPin(),
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            scale: 1,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
      }
      for (const p of pois) {
        viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 0),
          billboard: {
            image: poiPin(),
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            scale: 0.7,
          },
          label: {
            text: p.name,
            font: '11px Inter, sans-serif',
            fillColor: Cesium.Color.fromCssColorString('#cbd5e1'),
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(0, -34),
            showBackground: true,
            backgroundColor: Cesium.Color.fromCssColorString('#1e293b').withAlpha(0.85),
            backgroundPadding: new Cesium.Cartesian2(6, 4),
          },
        });
      }

      // Click-to-show parcel info balloon overlay.
      parcelHandlerRef.current?.destroy();
      const pickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
      pickHandler.setInputAction((evt: { position: { x: number; y: number } }) => {
        const picked = viewer.scene.pick(evt.position);
        if (Cesium.defined(picked) && picked.id && typeof picked.id.description !== 'undefined') {
          const desc = picked.id.description;
          const html = (desc && typeof desc.getValue === 'function') ? desc.getValue(Cesium.JulianDate.now()) : (desc ?? '');
          if (html) {
            setParcelInfo({ x: evt.position.x, y: evt.position.y, html: String(html) });
            return;
          }
        }
        setParcelInfo(null);
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
      parcelHandlerRef.current = { destroy: () => pickHandler.destroy() };

      // Move-to / dismiss parcel info on camera move.
      const camListener = viewer.scene.camera.changed.addEventListener(() => setParcelInfo(null));
      parcelHandlerRef.current = {
        destroy: () => { pickHandler.destroy(); camListener(); },
      };

      // Google Photorealistic 3D Tiles with 5s timeout → fallback to Ion default.
      setTilesMode('loading');
      withTilesTimeout(loadGooglePhotorealistic3DTiles(viewer, apiKey), 5000)
        .then(({ timedOut }) => {
          if (timedOut) {
            setTilesMode('ion-default');
            return;
          }
          setTilesMode('google');
        })
        .catch(() => setTilesMode('ion-default'));

      setStatus('ready');
    } catch {
      viewerAnyRef.current = null;
      viewerRef.current?.destroy();
      viewerRef.current = null;
      cameraRef.current = null;
      setStatus('fallback');
      setFallbackUrl(buildOsm(listing));
      setFallbackReason('Cesium sahne başlatılamadı');
    }
    return () => {
      clearFlightTimers();
      parcelHandlerRef.current?.destroy();
      parcelHandlerRef.current = null;
      parcelHandleRef.current?.remove();
      parcelHandleRef.current = null;
      viewerRef.current?.destroy();
      viewerRef.current = null;
      viewerAnyRef.current = null;
      cameraRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, decision?.use3D, listing, pois, apiKey]);

  useEffect(() => {
    if (error && status === 'loading') {
      viewerRef.current?.destroy();
      viewerRef.current = null;
      viewerAnyRef.current = null;
      cameraRef.current = null;
      setStatus('fallback');
      setFallbackUrl(buildOsm(listing));
      setFallbackReason('Cesium yüklenemedi');
    }
  }, [error, status, listing]);

  const clearFlightTimers = () => {
    for (const t of flightTimersRef.current) window.clearTimeout(t);
    flightTimersRef.current = [];
  };

  // Compute camera altitude + orbit radius that fit the entire parcel in frame.
  // Uses the parcel's diagonal extent so no corner goes off-screen.
  const parcelCameraParams = useCallback(() => {
    const parcel = parcelHandleRef.current;
    const areaM2 = Number(listing.area_m2) || 1000;
    const sideM = Math.sqrt(areaM2);
    // Diagonal of the parcel ring (or approximate from area).
    let maxDim = sideM;
    if (parcel && parcel.ring.length >= 2) {
      let maxDist = 0;
      for (let i = 0; i < parcel.ring.length; i++) {
        for (let j = i + 1; j < parcel.ring.length; j++) {
          const [x1, y1] = parcel.ring[i];
          const [x2, y2] = parcel.ring[j];
          const dx = (x2 - x1) * 111000 * Math.cos((y1 * Math.PI) / 180);
          const dy = (y2 - y1) * 111000;
          const d = Math.hypot(dx, dy);
          if (d > maxDist) maxDist = d;
        }
      }
      maxDim = Math.max(maxDist, sideM);
    }
    // Altitude: enough to see the full parcel at ~45° pitch.
    // Add margin so borders don't touch screen edges.
    const orbitAlt = Math.max(250, maxDim * 1.8);
    const orbitRadius = Math.max(200, maxDim * 1.2);
    return { orbitAlt, orbitRadius, maxDim };
  }, [listing.area_m2]);

  const parcelCenter = useCallback(() => {
    const parcel = parcelHandleRef.current;
    if (parcel && parcel.ring.length >= 3) return parcel.center;
    return { lat: listing.latitude, lon: listing.longitude };
  }, [listing.latitude, listing.longitude]);

  // 5-stage cinematic flight:
  //  1. Space/region view (2.5s) — high-altitude overview, district + surroundings
  //  2. Approach arc (4.5s) — smooth descent toward parcel, speed visibly slows
  //  3. Orbit (6s) — full 360° sweep around parcel at framing distance
  //  4. Hold (1.5s) — stable final framing, ada/parsel label readable
  const startCinematic = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    clearFlightTimers();
    viewer.cancelFlight();
    setFlightState('flying');

    const { orbitAlt, maxDim } = parcelCameraParams();
    const center = parcelCenter();

    // Stage 1 — region view: ~3km up, shows district + surroundings + roads.
    // NOT space — starts from an understandable aerial perspective.
    viewer.flyTo(
      listing.latitude,
      listing.longitude,
      3000,
      -38,
      2.5,
      0,
    );

    // Stage 2 — approach arc: descend to orbit altitude, speed slows (longer
    // duration for the shorter distance = deceleration feel). Slight heading
    // offset makes the path an arc, not a straight dive.
    const t2 = window.setTimeout(() => {
      viewer.flyTo(
        center.lat,
        center.lon,
        orbitAlt,
        -50,
        4.5,
        25,
      );
    }, 2600);
    flightTimersRef.current.push(t2);

    // Stage 3 — orbit: real 360° sweep around the parcel center.
    // Range = orbit altitude; pitch ~55° for an oblique, cinematic angle.
    // The parcel stays pinned to frame center throughout — no drift.
    const t3 = window.setTimeout(() => {
      viewer.orbitAround(
        center.lat,
        center.lon,
        orbitAlt,
        55,
        6,
      );
    }, 7300);
    flightTimersRef.current.push(t3);

    // Stage 4 — hold: keep the final orbit frame, audio starts.
    const t4 = window.setTimeout(() => {
      setFlightState('holding');
      if (hasNarration && !audio.enabled) {
        audio.start();
        setAudioPromptDismissed(true);
      }
    }, 13500);
    flightTimersRef.current.push(t4);

    // Reset to idle after hold period so the replay button appears.
    const t5 = window.setTimeout(() => {
      setFlightState('idle');
    }, 15000);
    flightTimersRef.current.push(t5);
  }, [parcelCameraParams, parcelCenter, listing.latitude, listing.longitude, hasNarration, audio]);

  const stopFlight = useCallback(() => {
    clearFlightTimers();
    viewerRef.current?.cancelFlight();
    setFlightState('idle');
  }, []);

  const replayFlight = useCallback(() => {
    stopFlight();
    window.setTimeout(() => startCinematic(), 150);
  }, [stopFlight, startCinematic]);

  // Clean up timers on unmount.
  useEffect(() => () => clearFlightTimers(), []);

  const toggleAudio = () => {
    if (audio.enabled) {
      if (audio.state === 'paused') audio.resume();
      else if (audio.state === 'speaking' || audio.state === 'playing') audio.pause();
      else audio.stop();
    } else {
      audio.start();
      setAudioPromptDismissed(true);
    }
  };

  const showMobileLock = status === 'ready' && isMobileViewport();

  return (
    <div className={`overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/40 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/60 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Navigation className="h-4 w-4 text-amber-500" />
          3D Sinematik Uçuş
          <span
            className={`ml-2 hidden rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide sm:inline-block ${
              tilesMode === 'google'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : tilesMode === 'loading'
                  ? 'border-slate-600 bg-slate-800/60 text-slate-300'
                  : 'border-slate-700 bg-slate-800/40 text-slate-400'
            }`
            }
          >
            {tilesMode === 'google'
              ? 'Google Photorealistic 3D'
              : tilesMode === 'loading'
                ? '3D yükleniyor…'
                : 'Cesium Ion'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {hasNarration && audio.enabled && (
            <span className="hidden items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-300 sm:inline-flex">
              {audio.state === 'speaking' ? '🔊 Anlatım' : audio.state === 'paused' ? '🔇 Duraklatıldı' : '🔊 Aktif'}
            </span>
          )}
          <div className="flex flex-col items-end gap-1">
            <div className="flex items-center gap-2">
              {flightState === 'idle' && (
                <button onClick={startCinematic} disabled={status !== 'ready'} className="btn-primary !py-2 !text-xs disabled:opacity-50">
                  <Plane className="h-3.5 w-3.5" />
                  {status === 'fallback' ? '3D devre dışı (2D haritada)' : status === 'error' ? '3D kullanılamıyor' : status === 'loading' ? '3D yükleniyor…' : 'Uçuşu Başlat'}
                </button>
              )}
              {flightState === 'flying' && (
                <button onClick={stopFlight} className="btn-ghost !py-2 !text-xs">
                  <Square className="h-3.5 w-3.5" />
                  Durdur
                </button>
              )}
              {flightState === 'holding' && (
                <button onClick={replayFlight} disabled={status !== 'ready'} className="btn-primary !py-2 !text-xs disabled:opacity-50">
                  <RotateCcw className="h-3.5 w-3.5" />
                  Tekrar Oynat
                </button>
              )}
            </div>
            {status === 'fallback' && (
              <p className="text-[11px] text-amber-300/70">{fallbackReason}</p>
            )}
            <p className="text-[11px] text-slate-500">
              Google Earth teknolojisiyle arsanın üzerine havadan inin (Veya{' '}
              <a
                href={buildOsm(listing)}
                target="_blank"
                rel="noreferrer"
                className="text-amber-400 underline hover:text-amber-300"
              >2D Uydu Haritasında Gör</a>)
            </p>
          </div>
        </div>
      </div>

      <div className="relative" style={{ height }}>
        <div ref={containerRef} className="absolute inset-0" />
        {status === 'loading' && (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/80 text-slate-300">
            <div className="flex flex-col items-center gap-3 px-6 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-amber-500" />
              <span className="text-sm">3D sahne yükleniyor…</span>
              {loadingTooLong && (
                <span className="text-xs text-slate-400">
                  Bu uzun sürüyor. <a href={buildOsm(listing)} target="_blank" rel="noreferrer" className="text-amber-400 underline">2D haritada aç</a>
                </span>
              )}
            </div>
          </div>
        )}
        {status === 'error' && (
          <div className="absolute inset-0 grid place-items-center bg-slate-950/80 px-6 text-center text-slate-300">
            <div className="flex flex-col items-center gap-3">
              <AlertTriangle className="h-8 w-8 text-red-400" />
              <span className="text-sm">3D harita yüklenemedi</span>
              <a href={buildOsm(listing)} target="_blank" rel="noreferrer" className="text-amber-400 underline">2D haritada yeni sekmede aç</a>
            </div>
          </div>
        )}
        {status === 'fallback' && (
          <iframe title="2D Harita" src={fallbackUrl} className="h-full w-full border-0" loading="lazy" />
        )}
        {status === 'fallback' && <FallbackModeBanner reason={fallbackReason} />}
        {status === 'ready' && (
          <>
            {/* Parcel verification badge — top-left of the 3D scene */}
            <div className="pointer-events-none absolute left-3 top-3 z-20">
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold backdrop-blur-md ${
                  parcelVerified
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                }`}
              >
                {parcelVerified ? '✓ Doğrulanmış parsel sınırı' : 'Parsel sınırı girilmemiş'}
              </span>
            </div>
            {/* Flight progress bar */}
            {flightState === 'flying' && (
              <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
                <div className="h-1 w-48 overflow-hidden rounded-full bg-slate-800/80">
                  <div className="h-full animate-pulse rounded-full bg-gradient-to-r from-amber-500 to-amber-300" style={{ width: '100%', animation: 'shimmer 2s infinite linear' }} />
                </div>
              </div>
            )}
          </>
        )}
        {status === 'ready' && cameraRef.current && (
          <MapCameraControls
            onRecenter={() => cameraRef.current?.recenter()}
            onResetHeading={() => cameraRef.current?.resetHeading()}
          />
        )}
        {/* Parcel info balloon — shown when the parcel polygon is clicked */}
        {status === 'ready' && parcelInfo && (
          <div
            className="pointer-events-auto absolute z-30 max-w-[280px] animate-float-in"
            style={{
              left: Math.min(parcelInfo.x + 12, 9999),
              top: Math.min(parcelInfo.y + 12, 9999),
            }}
          >
            <div className="relative rounded-xl border border-amber-500/50 bg-slate-950/95 p-3 shadow-2xl backdrop-blur-xl">
              <button
                type="button"
                onClick={() => setParcelInfo(null)}
                className="absolute right-1.5 top-1.5 text-slate-400 hover:text-white"
                aria-label="Kapat"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <div className="text-xs leading-relaxed text-slate-200" dangerouslySetInnerHTML={{ __html: escapeHtml(parcelInfo.html) }} />
            </div>
          </div>
        )}
        {showMobileLock && <MobileScrollLock />}
        {/* Audio tour controls */}
        {status === 'ready' && hasNarration && (
          <AudioTourControl
            enabled={audio.enabled}
            state={audio.state}
            onToggle={toggleAudio}
          />
        )}
        {/* Mobile audio start prompt — muted by default, requires tap */}
        {status === 'ready' && hasNarration && isMobile && !audio.enabled && !audioPromptDismissed && (
          <MobileAudioPrompt
            visible={!audio.enabled}
            onStart={() => { audio.start(); setAudioPromptDismissed(true); }}
          />
        )}
      </div>

      <div className="border-t border-slate-800 bg-slate-950/60 px-4 py-3">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          <MapPin className="h-3.5 w-3.5 text-amber-500" />
          Önemli Noktalara Mesafe
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {distances.map((d) => (
            <li key={d.name} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-800/40 px-3 py-2 text-xs">
              <span className="text-slate-300">{d.name}</span>
              <span className="font-bold text-amber-400">{d.km.toFixed(1)} km</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOsm(listing: Listing): string {
  // Include ada/parsel in the marker label so the 2D fallback still
  // identifies the parcel even without 3D rendering.
  const label = encodeURIComponent(`${listing.district} • Ada ${listing.ada ?? '-'} / Parsel ${listing.parsel ?? '-'}`);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${listing.longitude - 0.008},${listing.latitude - 0.008},${listing.longitude + 0.008},${listing.latitude + 0.008}&layer=satellite&marker=${listing.latitude},${listing.longitude}`;
}

function featuredPin(): string {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="40" height="52" viewBox="0 0 40 52" xmlns="http://www.w3.org/2000/svg">
  <path d="M20 0C8.95 0 0 8.95 0 20c0 14 20 32 20 32s20-18 20-32C40 8.95 31.05 0 20 0z" fill="#f59e0b" stroke="#0f172a" stroke-width="2"/>
  <circle cx="20" cy="20" r="7" fill="#0f172a"/>
</svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
function poiPin(): string {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="26" height="34" viewBox="0 0 26 34" xmlns="http://www.w3.org/2000/svg">
  <path d="M13 0C5.82 0 0 5.82 0 13c0 9 13 21 13 21s13-12 13-21C26 5.82 20.18 0 13 0z" fill="#10b981" stroke="#0f172a" stroke-width="1.5"/>
  <circle cx="13" cy="13" r="4.5" fill="#0f172a"/>
</svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
