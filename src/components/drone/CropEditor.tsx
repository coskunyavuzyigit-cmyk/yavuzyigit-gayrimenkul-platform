import { useRef } from 'react';
import type { Rect } from '@/lib/drone/imageOps';

interface Props {
  src: string;
  imgW: number;
  imgH: number;
  rect: Rect;
  aspect: number | null; // kilitli oran (en/boy) ya da serbest
  onChange: (r: Rect) => void;
}

/** Kırpma alanı: içinden sürükle = taşı, köşeden sürükle = boyutlandır (oran kilitliyse oran korunur). */
export default function CropEditor({ src, imgW, imgH, rect, aspect, onChange }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const st = useRef<{ kind: 'move' | 'tl' | 'br'; x: number; y: number; r: Rect } | null>(null);

  const toImg = (dx: number, dy: number) => {
    const b = box.current!.getBoundingClientRect();
    return [(dx / b.width) * imgW, (dy / b.height) * imgH];
  };

  const down = (kind: 'move' | 'tl' | 'br') => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    st.current = { kind, x: e.clientX, y: e.clientY, r: { ...rect } };
  };

  const moveH = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s) return;
    const [dx, dy] = toImg(e.clientX - s.x, e.clientY - s.y);
    let { x, y, w, h } = s.r;
    const min = Math.min(imgW, imgH) * 0.1;
    if (s.kind === 'move') {
      x = Math.max(0, Math.min(imgW - w, x + dx));
      y = Math.max(0, Math.min(imgH - h, y + dy));
    } else if (s.kind === 'br') {
      w = Math.max(min, Math.min(imgW - x, w + dx));
      h = Math.max(min, Math.min(imgH - y, h + dy));
      if (aspect) {
        if (w / h > aspect) w = h * aspect; else h = w / aspect;
      }
    } else {
      const x2 = x + w, y2 = y + h;
      w = Math.max(min, Math.min(x2, w - dx));
      h = Math.max(min, Math.min(y2, h - dy));
      if (aspect) {
        if (w / h > aspect) w = h * aspect; else h = w / aspect;
      }
      x = x2 - w; y = y2 - h;
    }
    onChange({ x, y, w, h });
  };

  const pct = (v: number, t: number) => `${(v / t) * 100}%`;

  return (
    <div
      ref={box}
      className="relative w-full select-none overflow-hidden rounded-xl bg-black touch-none"
      onPointerMove={moveH}
      onPointerUp={() => { st.current = null; }}
      onPointerCancel={() => { st.current = null; }}
    >
      <img src={src} alt="Yüklenen uydu görüntüsü" className="block w-full" draggable={false} />
      {/* karartma: kırpılacak bölgenin dışı */}
      <div
        className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
        style={{ left: pct(rect.x, imgW), top: pct(rect.y, imgH), width: pct(rect.w, imgW), height: pct(rect.h, imgH) }}
        onPointerDown={down('move')}
      >
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
          {Array.from({ length: 9 }).map((_, i) => <div key={i} className="border border-white/25" />)}
        </div>
        <div
          className="absolute -left-3 -top-3 h-7 w-7 rounded-full border-2 border-slate-900 bg-white"
          onPointerDown={down('tl')}
        />
        <div
          className="absolute -bottom-3 -right-3 h-7 w-7 rounded-full border-2 border-slate-900 bg-white"
          onPointerDown={down('br')}
        />
      </div>
    </div>
  );
}
