// Leaflet is loaded from a CDN on first use (no build dependency), like the
// old Cesium loader did. Shared by the home page map and the parcel map.
const LEAFLET_VERSION = '1.9.4';
const CLUSTER_VERSION = '1.5.3';
const SOURCES = [
  `https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist`,
  `https://cdn.jsdelivr.net/npm/leaflet@${LEAFLET_VERSION}/dist`,
];
const CLUSTER_SOURCES = [
  `https://unpkg.com/leaflet.markercluster@${CLUSTER_VERSION}/dist`,
  `https://cdn.jsdelivr.net/npm/leaflet.markercluster@${CLUSTER_VERSION}/dist`,
];

/* eslint-disable @typescript-eslint/no-explicit-any */
export type LeafletNS = any;
/* eslint-enable @typescript-eslint/no-explicit-any */

declare global {
  interface Window {
    L?: LeafletNS;
  }
}

/** Adds a stylesheet and resolves when it has really loaded (or after a short wait). */
function addCss(href: string, timeoutMs = 6000): Promise<void> {
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLLinkElement>(`link[href="${href}"]`);
    if (existing) {
      if (existing.sheet) return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => resolve(), { once: true });
      setTimeout(resolve, timeoutMs);
      return;
    }
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = href;
    const done = () => resolve();
    css.onload = done;
    css.onerror = done; // never block the map on a stylesheet failure
    setTimeout(done, timeoutMs);
    document.head.appendChild(css);
  });
}

function addScript(src: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    const timer = setTimeout(() => {
      s.remove();
      reject(new Error('timeout'));
    }, timeoutMs);
    s.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    s.onerror = () => {
      clearTimeout(timer);
      s.remove();
      reject(new Error('load error'));
    };
    document.head.appendChild(s);
  });
}

let leafletPromise: Promise<LeafletNS> | null = null;

/**
 * Loads Leaflet once; tries a second CDN if the first one fails. The promise
 * resolves only after the stylesheet is in, otherwise the map is measured and
 * laid out before its CSS exists and tiles end up in the wrong place.
 */
export function loadLeaflet(): Promise<LeafletNS> {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = (async () => {
    for (const base of SOURCES) {
      try {
        await Promise.all([addCss(`${base}/leaflet.css`), addScript(`${base}/leaflet.js`, 10000)]);
        if (window.L) return window.L;
      } catch {
        /* try next source */
      }
    }
    leafletPromise = null;
    throw new Error('Leaflet yüklenemedi');
  })();
  return leafletPromise;
}

let clusterPromise: Promise<boolean> | null = null;

/** Optional marker clustering plugin. Resolves false (never rejects) if it cannot load. */
export function loadMarkerCluster(): Promise<boolean> {
  if (window.L?.markerClusterGroup) return Promise.resolve(true);
  if (clusterPromise) return clusterPromise;
  clusterPromise = (async () => {
    for (const base of CLUSTER_SOURCES) {
      try {
        await Promise.all([
          addCss(`${base}/MarkerCluster.css`),
          addCss(`${base}/MarkerCluster.Default.css`),
          addScript(`${base}/leaflet.markercluster.js`, 8000),
        ]);
        if (window.L?.markerClusterGroup) return true;
      } catch {
        /* try next source */
      }
    }
    return false;
  })();
  return clusterPromise;
}

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
