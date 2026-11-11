import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Play } from 'lucide-react';
import { navigate } from '@/lib/router';
import { optimizedImage } from '@/lib/img';

// Ana sayfa Reels şeridi: ana sitenin onaylı ilan videoları (veritabanı kuralı yalnız onaylı + ilanı yayında olanları verir).
// Görünen kart sessiz oynar; dokununca /videolar akışı o videodan açılır. Video yoksa bölüm çıkmaz.
const MAIN_URL = (import.meta.env.VITE_MAIN_SUPABASE_URL as string | undefined) ?? 'https://jtguowhsagoihxdqqshf.supabase.co';
const MAIN_KEY = (import.meta.env.VITE_MAIN_SUPABASE_KEY as string | undefined) ?? 'sb_publishable_c8IAfnvng4k6K-YgjtQhZg_yArozyw0';
const DEPO = `${MAIN_URL}/storage/v1/object/public/gunluk-video/`;

type Video = { id: string; baslik: string | null; video_yolu: string; kapak_yolu: string | null; listings: { title: string | null } | null };

export default function ReelsStrip() {
  const [liste, setListe] = useState<Video[]>([]);
  useEffect(() => {
    const q = new URLSearchParams({
      select: 'id,baslik,video_yolu,kapak_yolu,listings(title)',
      site_gorunur: 'eq.true',
      durum: 'in.(onaylandi,yayinda)',
      order: 'created_at.desc',
      limit: '12',
    });
    fetch(`${MAIN_URL}/rest/v1/ilan_videolari?${q}`, { headers: { apikey: MAIN_KEY } })
      .then((r) => (r.ok ? r.json() : []))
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
