// Leaflet is loaded from a CDN on first use (no build dependency), like the
// old Cesium loader did. Shared by the home page map and the parcel map.
const LEAFLET_VERSION = '1.9.4';
const SOURCES = [
  `https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist`,
  `https://cdn.jsdelivr.net/npm/leaflet@${LEAFLET_VERSION}/dist`,
];

/* eslint-disable @typescript-eslint/no-explicit-any */
export type LeafletNS = any;
/* eslint-enable @typescript-eslint/no-explicit-any */

declare global {
  interface Window {
    L?: LeafletNS;
  }
}

function addCss(href: string) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = href;
  document.head.appendChild(css);
}

function addScript(src: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    s.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    s.onerror = () => {
      clearTimeout(timer);
      reject(new Error('load error'));
    };
    document.head.appendChild(s);
  });
}

let leafletPromise: Promise<LeafletNS> | null = null;

/** Loads Leaflet once; tries a second CDN if the first one fails. */
export function loadLeaflet(): Promise<LeafletNS> {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = (async () => {
    for (const base of SOURCES) {
      addCss(`${base}/leaflet.css`);
      try {
        await addScript(`${base}/leaflet.js`, 10000);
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

export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
