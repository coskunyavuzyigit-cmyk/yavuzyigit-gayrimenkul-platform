import { useEffect, useState } from 'react';
import { ExternalLink, X, MapPin, Compass, Lock, Unlock, Smartphone } from 'lucide-react';
import { detectInAppBrowser, externalBrowserHref, isMobileViewport } from '@/lib/browserDetect';

const DISMISS_KEY = 'yavuzyigit-inapp-dismissed';

// Dismissible prompt offering to open the page in the system browser
// when an in-app browser (Instagram/WhatsApp/Facebook etc.) is detected.
export function InAppBrowserPrompt() {
  const [info, setInfo] = useState(() => detectInAppBrowser());
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === '1') setDismissed(true);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const onChange = () => setInfo(detectInAppBrowser());
    window.addEventListener('visibilitychange', onChange);
    return () => window.removeEventListener('visibilitychange', onChange);
  }, []);

  if (!info.inApp || dismissed) return null;

  const href = externalBrowserHref();
  const dismiss = () => {
    setDismissed(true);
    try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
  };

  return (
    <div className="fixed inset-x-0 top-0 z-[60] animate-fade-in border-b border-amber-500/40 bg-slate-950/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:px-6">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-amber-400">
          <Smartphone className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1 text-xs sm:text-sm">
          <span className="font-semibold text-amber-300">{info.label} uygulama içi tarayıcı</span>{' '}
          <span className="text-slate-300">tespit edildi. En iyi 3D deneyim için harici tarayıcıda açmanız önerilir.</span>
        </div>
        <a
          href={href}
          className="btn-primary !px-3 !py-1.5 !text-xs"
          onClick={(e) => {
            if (href.startsWith('x-safari-')) {
              e.preventDefault();
              window.location.href = href;
            }
          }}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Safari / Chrome ile Aç
        </a>
        <button onClick={dismiss} aria-label="Kapat" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

// Floating camera control buttons for a Cesium viewer.
export interface MapCameraControlsProps {
  onRecenter: () => void;
  onResetHeading: () => void;
  className?: string;
  align?: 'left' | 'right';
}

export function MapCameraControls({ onRecenter, onResetHeading, className = '', align = 'right' }: MapCameraControlsProps) {
  const side = align === 'right' ? 'right-3' : 'left-3';
  return (
    <div className={`pointer-events-auto absolute ${side} bottom-4 z-30 flex flex-col gap-2 ${className}`}>
      <button
        onClick={onRecenter}
        className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs font-semibold text-amber-300 shadow-xl backdrop-blur-xl transition-all hover:border-amber-500/60 hover:text-amber-200"
        title="Arsayı odakla"
      >
        <MapPin className="h-4 w-4" />
        <span className="hidden sm:inline">Arsayı Odakla</span>
      </button>
      <button
        onClick={onResetHeading}
        className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs font-semibold text-slate-200 shadow-xl backdrop-blur-xl transition-all hover:border-amber-500/60 hover:text-amber-200"
        title="Kuzeye dön"
      >
        <Compass className="h-4 w-4" />
        <span className="hidden sm:inline">Kuzeye Dön</span>
      </button>
    </div>
  );
}

const UNLOCK_KEY = 'yavuzyigit-map-unlocked';

// Mobile scroll-lock overlay — map captures no touch until user taps to unlock.
export function MobileScrollLock({ onUnlock }: { onUnlock?: () => void }) {
  const [locked, setLocked] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(UNLOCK_KEY) === '1') {
        setDismissed(true);
        return;
      }
    } catch { /* ignore */ }
    setLocked(isMobileViewport());
    const onResize = () => {
      if (!isMobileViewport()) setLocked(false);
      else if (!dismissed) setLocked(true);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [dismissed]);

  if (!locked || dismissed) return null;

  const unlock = () => {
    setLocked(false);
    setDismissed(true);
    try { sessionStorage.setItem(UNLOCK_KEY, '1'); } catch { /* ignore */ }
    onUnlock?.();
  };

  return (
    <button
      onClick={unlock}
      className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-slate-950/70 backdrop-blur-sm transition-opacity hover:bg-slate-950/60"
      aria-label="3D haritayı etkileşime aç"
    >
      <span className="grid h-12 w-12 place-items-center rounded-full border border-amber-500/50 bg-amber-500/10 text-amber-400">
        <Unlock className="h-6 w-6" />
      </span>
      <span className="text-sm font-semibold text-white">3D Haritayı Etkileşime Aç</span>
      <span className="max-w-xs px-4 text-center text-[11px] text-slate-400">Dokunmadan harita sabit kalsın. Açmak için buraya dokunun.</span>
    </button>
  );
}

// Discreet "2D Harita Modu Aktif" banner above the 2D fallback.
export function FallbackModeBanner({ reason }: { reason?: string }) {
  return (
    <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2">
      <div className="flex items-center gap-2 rounded-full border border-amber-500/40 bg-slate-950/90 px-3 py-1.5 text-[11px] font-semibold text-amber-300 shadow-lg backdrop-blur-xl">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
        2D Harita Modu Aktif
        {reason && <span className="hidden text-slate-400 sm:inline">• {reason}</span>}
      </div>
    </div>
  );
}

// Small lock indicator (unused export kept for parity).
export function MobileLockIndicator({ locked, onToggle }: { locked: boolean; onToggle: () => void }) {
  if (!isMobileViewport()) return null;
  return (
    <button onClick={onToggle} className="absolute left-3 top-3 z-30 flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 text-[11px] text-slate-300 backdrop-blur-xl" title={locked ? 'Kilitli' : 'Kilitle'}>
      {locked ? <Lock className="h-3 w-3 text-amber-400" /> : <Unlock className="h-3 w-3 text-emerald-400" />}
      {locked ? 'Kilitli' : 'Serbest'}
    </button>
  );
}
