import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Hand, X } from 'lucide-react';

// On phones a full-width map swallows every one-finger drag, so the page seems
// to freeze while you scroll over it. On touch screens the map is therefore
// "locked": a transparent layer lets the page scroll normally, and one tap
// unlocks the map. A small button locks it again, and scrolling the map out of
// view locks it automatically.

function isCoarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

interface MapTouchGateProps {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  /** called after the lock state changes so the map can re-measure itself */
  onChange?: (unlocked: boolean) => void;
}

export default function MapTouchGate({ children, className = '', style, onChange }: MapTouchGateProps) {
  const [coarse] = useState(isCoarsePointer);
  const [unlocked, setUnlocked] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    onChangeRef.current?.(unlocked);
  }, [unlocked]);

  // Lock again when the map leaves the screen.
  useEffect(() => {
    if (!coarse || !unlocked || !boxRef.current || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.every((e) => !e.isIntersecting)) setUnlocked(false);
      },
      { threshold: 0 },
    );
    io.observe(boxRef.current);
    return () => io.disconnect();
  }, [coarse, unlocked]);

  return (
    <div ref={boxRef} className={`relative ${className}`} style={style}>
      {children}
      {coarse && !unlocked && (
        <button
          type="button"
          onClick={() => setUnlocked(true)}
          aria-label="Haritayı kullanmak için dokunun"
          className="absolute inset-0 z-[500] flex items-end justify-center bg-transparent pb-4"
          style={{ touchAction: 'pan-y' }}
        >
          <span className="pointer-events-none inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
            <Hand className="h-3.5 w-3.5 text-amber-400" /> Haritayı kullanmak için dokunun
          </span>
        </button>
      )}
      {coarse && unlocked && (
        <button
          type="button"
          onClick={() => setUnlocked(false)}
          className="absolute right-2 top-2 z-[500] inline-flex items-center gap-1 rounded-full bg-slate-950/85 px-2.5 py-1.5 text-xs font-semibold text-white shadow-lg"
        >
          <X className="h-3.5 w-3.5" /> Sayfayı kaydır
        </button>
      )}
    </div>
  );
}
