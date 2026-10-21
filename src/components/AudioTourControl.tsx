import { Volume2, VolumeX, Loader2, Play, Pause } from 'lucide-react';
import type { AudioTourState } from '@/lib/audioTour';

interface AudioTourControlProps {
  enabled: boolean;
  state: AudioTourState;
  onToggle: () => void;
  className?: string;
}

// Floating "🔊 Sesli Rehber" toggle button overlaid on the 3D map viewer.
// Shows a start prompt on mobile (muted by default per autoplay policies),
// then toggles play/pause once audio is active.
export function AudioTourControl({ enabled, state, onToggle, className = '' }: AudioTourControlProps) {
  const isLoading = enabled && state === 'playing' && !['speaking', 'ended', 'error'].includes(state);
  const isSpeaking = state === 'speaking';

  return (
    <button
      onClick={onToggle}
      className={`pointer-events-auto absolute left-3 bottom-4 z-30 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xl backdrop-blur-xl transition-all ${className} ${
        enabled
          ? isSpeaking
            ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
            : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
          : 'border-slate-700 bg-slate-950/90 text-slate-200 hover:border-amber-500/50 hover:text-amber-200'
      }`}
      title={enabled ? 'Sesli rehberi duraklat' : '3D Sesli Sunumu Başlat'}
      aria-label={enabled ? 'Sesli rehberi duraklat' : '3D Sesli Sunumu Başlat'}
    >
      {isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : enabled ? (
        isSpeaking ? (
          <Volume2 className="h-4 w-4 animate-pulse" />
        ) : (
          <Pause className="h-4 w-4" />
        )
      ) : (
        <VolumeX className="h-4 w-4" />
      )}
      <span className="hidden sm:inline">
        {enabled
          ? state === 'paused'
            ? 'Sesli Rehber (Devam)'
            : 'Sesli Rehber (Duraklat)'
          : '🔊 Sesli Rehber'}
      </span>
      <span className="sm:hidden">
        {enabled ? 'Duraklat' : '🔊 Sesli Rehber'}
      </span>
    </button>
  );
}

// Full-width start prompt bar shown on mobile when audio hasn't been enabled yet.
// Respects autoplay policies: requires explicit user gesture.
export function MobileAudioPrompt({ onStart, visible }: { onStart: () => void; visible: boolean }) {
  if (!visible) return null;
  return (
    <div className="absolute bottom-0 left-0 right-0 z-30 border-t border-amber-500/40 bg-slate-950/95 px-4 py-3 backdrop-blur-xl">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-500/15 text-amber-400">
          <Play className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">3D Sesli Sunumu Başlat</div>
          <div className="text-[11px] text-slate-400">Sesli rehber ve atmosferik müzik için dokunun</div>
        </div>
        <button onClick={onStart} className="btn-primary !px-4 !py-2 !text-xs">
          <Volume2 className="h-3.5 w-3.5" />
          Başlat
        </button>
      </div>
    </div>
  );
}
