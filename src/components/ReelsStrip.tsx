import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Play } from 'lucide-react';
import { navigate } from '@/lib/router';
import { optimizedImage } from '@/lib/img';

// İlan videoları ana sitenin video kapısından okunur (/api/ana/videolar → yavuzyigitgayrimenkul.com;
// yalnız onaylanmış ve sitede görünür olanlar). Kasım 2026'dan beri videolar Cloudflare'de (D1 + R2);
// kapı tam dosya adresi verdiği için DEPO boş. Onay ana sitedeki yönetici akışından verilir.
const DEPO = '';
type AnaVideo = { id: string; baslik: string | null; aciklama: string | null; hashtagler: string[] | null; video_url: string; kapak_url: string | null; ilan: { slug: string | null; title: string | null; price: number | null } | null };
const anaVideolar = (limit: number) =>
  fetch('/api/ana/videolar', { headers: { accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : { videolar: [] }))
    .then((d: { videolar?: AnaVideo[] }) =>
      (d.videolar ?? []).slice(0, limit).map((v) => ({
        id: v.id, baslik: v.baslik, aciklama: v.aciklama, hashtagler: v.hashtagler,
        video_yolu: v.video_url, kapak_yolu: v.kapak_url, listings: v.ilan,
      })));

type Video = { id: string; baslik: string | null; video_yolu: string; kapak_yolu: string | null; listings: { title: string | null } | null };

export default function ReelsStrip() {
  const [liste, setListe] = useState<Video[]>([]);
  useEffect(() => {
    anaVideolar(12)
      .then((d: Video[]) => setListe(Array.isArray(d) ? d : []))
      .catch(() => setListe([]));
  }, []);
  if (!liste.length) return null;
  const ac = (id: string) => {
    window.history.pushState({}, '', `/videolar?v=${encodeURIComponent(id)}`);
    navigate({ name: 'videolar' });
  };
  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8" aria-labelledby="reels-baslik">
      <div className="flex items-end justify-between gap-3">
        <h2 id="reels-baslik" className="text-xl font-bold text-white sm:text-2xl">Videolar</h2>
        <button onClick={() => navigate({ name: 'videolar' })} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-white/85 hover:text-white">
          Tümünü izle <ArrowRight className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-1 text-sm text-white/60">İlanlarımızı kısa videolarla izleyin.</p>
      <ul className="-mx-4 mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {liste.map((v) => (
          <li key={v.id} className="w-[42vw] max-w-[220px] shrink-0 snap-start sm:w-[200px]">
            <Kart v={v} onAc={() => ac(v.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Kart({ v, onAc }: { v: Video; onAc: () => void }) {
  const kutu = useRef<HTMLButtonElement>(null);
  // Video yalnız kart ekranda iken kurulur ve oynar; ekrandan çıkınca kaldırılır (bellek boşalır).
  // Kapak küçültülmüş (WebP) gelir; eskiden 12 tam boy kapak (~0,5 MB) birden iniyordu.
  const [oyna, setOyna] = useState(false);
  useEffect(() => {
    const el = kutu.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setOyna(!!e && e.intersectionRatio >= 0.7), { threshold: [0, 0.7] });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const kapak = v.kapak_yolu ? optimizedImage(DEPO + v.kapak_yolu, 480) : undefined;
  const baslik = v.baslik || v.listings?.title || 'İlan videosu';
  return (
    <button ref={kutu} onClick={onAc} aria-label={baslik} className="relative block aspect-[9/16] w-full overflow-hidden rounded-xl border border-white/10 bg-black text-left">
      {kapak && <img src={kapak} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />}
      {oyna && <video src={DEPO + v.video_yolu} poster={kapak} autoPlay muted loop playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" />}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/80 to-transparent" />
      <span className="pointer-events-none absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white">
        <Play className="h-4 w-4 fill-white" />
      </span>
      <span className="pointer-events-none absolute inset-x-2 bottom-2 line-clamp-2 text-[13px] font-semibold leading-tight text-white">{baslik}</span>
    </button>
  );
}
