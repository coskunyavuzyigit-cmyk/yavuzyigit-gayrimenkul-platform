import { useEffect, useRef, useState } from 'react';
import { detectWebGL, sampleFps } from '@/lib/browserDetect';
import { lookAtCameraPosition } from '@/lib/cesiumGoogle3DTiles';

export interface FallbackDecision {
  use3D: boolean;
  reason?: string;
}

// Decides whether the 3D Cesium viewer should even be attempted.
// Order: WebGL presence → quick FPS sample. A hard timeout forces 2D if no decision.
export function use3DFeasibility(opts: { checkFps?: boolean; fpsThreshold?: number; timeoutMs?: number } = {}): {
  decision: FallbackDecision | null;
  webgl: ReturnType<typeof detectWebGL>;
} {
  const { checkFps = true, fpsThreshold = 20, timeoutMs = 5000 } = opts;
  const [decision, setDecision] = useState<FallbackDecision | null>(null);
  const webglRef = useRef(detectWebGL());

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      const webgl = webglRef.current;
      if (!webgl.available) {
        if (!cancelled) setDecision({ use3D: false, reason: webgl.reason ?? 'WebGL kullanılamıyor' });
        return;
      }
      if (!checkFps) {
        if (!cancelled) setDecision({ use3D: true });
        return;
      }
      const fps = await sampleFps(1200);
      if (cancelled) return;
      if (fps > 0 && fps < fpsThreshold) {
        setDecision({ use3D: false, reason: `Düşük FPS (${fps})` });
        return;
      }
      setDecision({ use3D: true });
    };

    run();

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setDecision((cur) => cur ?? { use3D: false, reason: 'Yükleme zaman aşımı (5sn)' });
    }, timeoutMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { decision, webgl: webglRef.current };
}

export interface CameraActions {
  recenter: () => void;
  resetHeading: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function makeCameraActions(viewer: any, listing: { latitude: number; longitude: number; area_m2?: number }, Cesium: any): CameraActions {
  const altFromArea = Math.max(800, Math.sqrt(Number(listing.area_m2) || 1000) * 12);
  return {
    recenter: () => {
      try {
        viewer.scene.camera.flyTo({
          destination: (() => {
            const c = lookAtCameraPosition(listing.latitude, listing.longitude, altFromArea, -45);
            return Cesium.Cartesian3.fromDegrees(c.lon, c.lat, c.alt);
          })(),
          orientation: { heading: 0, pitch: Cesium.Math.toRadians(-45), roll: 0 },
          duration: 1.5,
        });
      } catch { /* noop */ }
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
}

// Wraps a Cesium tileset load with a timeout. Resolves timedOut:true if not done in `ms`.
export function withTilesTimeout<T>(promise: Promise<T>, ms = 5000): Promise<{ result: T | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    let done = false;
    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      resolve({ result: null, timedOut: true });
    }, ms);
    promise
      .then((result) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        resolve({ result, timedOut: false });
      })
      .catch(() => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        resolve({ result: null, timedOut: false });
      });
  });
}
