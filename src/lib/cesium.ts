import { useEffect, useRef, useState } from 'react';
import { detectWebGL } from '@/lib/browserDetect';

// Loads the Cesium.js bundle + worldview CSS asynchronously from CDN.
// Returns { ready, error, retry }. Falls back gracefully if WebGL/Cesium unavailable.
export interface CesiumAssetLoader {
  ready: boolean;
  error: string | null;
  retry: () => void;
}

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Cesium?: any;
  }
}

const CESIUM_VERSION = '1.118';
const CESIUM_JS = `https://cesium.com/downloads/cesiumjs/releases/${CESIUM_VERSION}/Build/Cesium/Cesium.js`;
const CESIUM_CSS = `https://cesium.com/downloads/cesiumjs/releases/${CESIUM_VERSION}/Build/Cesium/Widgets/widgets.css`;
const CESIUM_FALLBACK_JS = `https://cdn.jsdelivr.net/npm/cesium@${CESIUM_VERSION}/Build/Cesium/Cesium.js`;
const CESIUM_FALLBACK_CSS = `https://cdn.jsdelivr.net/npm/cesium@${CESIUM_VERSION}/Build/Cesium/Widgets/widgets.css`;

let cesiumAccessToken = '';

export function setCesiumAccessToken(token: string): void {
  cesiumAccessToken = token;
  try {
    if (window.Cesium && token) {
      window.Cesium.Ion.defaultAccessToken = token;
    }
  } catch { /* ignore */ }
}

export function getCesiumAccessToken(): string {
  return cesiumAccessToken;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)));
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.src = src;
    const timer = setTimeout(() => {
      s.onerror = null;
      s.onload = null;
      reject(new Error(`Timeout loading ${src}`));
    }, 10000);
    s.onload = () => {
      clearTimeout(timer);
      s.dataset.loaded = 'true';
      resolve();
    };
    s.onerror = () => {
      clearTimeout(timer);
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(s);
  });
}

function loadStyle(href: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`link[data-href="${href}"]`)) {
      resolve();
      return;
    }
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    l.dataset.href = href;
    const timer = setTimeout(() => {
      l.onload = null;
      l.onerror = null;
      reject(new Error(`Timeout loading ${href}`));
    }, 10000);
    l.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    l.onerror = () => {
      clearTimeout(timer);
      reject(new Error(`Failed to load ${href}`));
    };
    document.head.appendChild(l);
  });
}

// Exported so callers can surface renderer/vendor info in diagnostics.
function loadScriptWithFallback(): Promise<void> {
  return loadScript(CESIUM_JS).catch(() => loadScript(CESIUM_FALLBACK_JS));
}

function loadStyleWithFallback(): Promise<void> {
  return loadStyle(CESIUM_CSS).catch(() => loadStyle(CESIUM_FALLBACK_CSS));
}

export function webglCapability() {
  return detectWebGL();
}

function webglAvailable(): boolean {
  return detectWebGL().available;
}

export function useCesiumAssets(): CesiumAssetLoader {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attemptRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    if (!webglAvailable()) {
      setError('WebGL not available');
      return;
    }
    setReady(false);
    setError(null);
    Promise.all([loadScriptWithFallback(), loadStyleWithFallback()])
      .then(() => {
        if (cancelled) return;
        if (!window.Cesium) {
          setError('Cesium global not found');
          return;
        }
        // No Ion token needed — we use OSM imagery + flat ellipsoid.
        // setCesiumAccessToken can override later if a real token is provided.
        if (cesiumAccessToken) {
          try {
            window.Cesium.Ion.defaultAccessToken = cesiumAccessToken;
          } catch { /* ignore */ }
        }
        setReady(true);
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setError(e.message || 'Cesium failed to load');
      });
    return () => {
      cancelled = true;
    };
  }, [attemptRef.current]);

  return {
    ready,
    error,
    retry: () => {
      attemptRef.current += 1;
      setError(null);
      setReady(false);
    },
  };
}
