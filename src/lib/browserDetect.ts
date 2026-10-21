// Browser/Device capability detection for the 3D map experience.

export interface WebGLCapability {
  available: boolean;
  renderer: string;
  vendor: string;
  reason?: string;
}

// Detects whether WebGL is available and reports the GPU renderer/vendor.
export function detectWebGL(): WebGLCapability {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) {
      return { available: false, renderer: '', vendor: '', reason: 'WebGL context not available' };
    }
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '')
      : String(gl.getParameter(gl.RENDERER) ?? '');
    const vendor = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) ?? '')
      : String(gl.getParameter(gl.VENDOR) ?? '');
    return { available: true, renderer, vendor };
  } catch (e) {
    return { available: false, renderer: '', vendor: '', reason: e instanceof Error ? e.message : 'unknown' };
  }
}

// Samples FPS for `ms` milliseconds using requestAnimationFrame.
export function sampleFps(ms = 1500): Promise<number> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      resolve(0);
      return;
    }
    let frames = 0;
    const start = performance.now();
    const tick = () => {
      frames += 1;
      const elapsed = performance.now() - start;
      if (elapsed >= ms) {
        resolve(Math.round((frames * 1000) / elapsed));
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export function getUserAgent(): string {
  return (typeof navigator !== 'undefined' ? navigator.userAgent : '').toLowerCase();
}

export interface InAppBrowserInfo {
  inApp: boolean;
  vendor: 'instagram' | 'whatsapp' | 'facebook' | 'linkedin' | 'tiktok' | 'x' | 'other' | null;
  label: string;
}

export function detectInAppBrowser(): InAppBrowserInfo {
  const ua = getUserAgent();
  const rules: Array<{ vendor: InAppBrowserInfo['vendor']; test: RegExp; label: string }> = [
    { vendor: 'instagram', test: /instagram/i, label: 'Instagram' },
    { vendor: 'whatsapp', test: /whatsapp/i, label: 'WhatsApp' },
    { vendor: 'facebook', test: /fban|fbav|facebook/i, label: 'Facebook' },
    { vendor: 'linkedin', test: /linkedinapp/i, label: 'LinkedIn' },
    { vendor: 'tiktok', test: /tiktok|musical_ly/i, label: 'TikTok' },
    { vendor: 'x', test: /twitter|x\.com/i, label: 'X' },
  ];
  for (const r of rules) {
    if (r.test.test(ua)) return { inApp: true, vendor: r.vendor, label: r.label };
  }
  const looksLikeWebview = /wv|webview|line\/|micromessage/i.test(ua);
  if (looksLikeWebview) return { inApp: true, vendor: 'other', label: 'Uygulama İçi Tarayıcı' };
  return { inApp: false, vendor: null, label: '' };
}

export function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(max-width: 768px)').matches;
}

export function openInExternalBrowser(): void {
  const url = window.location.href;
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
  } catch {
    window.location.href = url;
  }
}

export function externalBrowserHref(): string {
  const url = window.location.href;
  if (/iphone|ipad|ipod/i.test(getUserAgent())) {
    return url.replace(/^https?:\/\//, 'x-safari-https://').replace(/^http:\/\//, 'x-safari-http://');
  }
  return url;
}
