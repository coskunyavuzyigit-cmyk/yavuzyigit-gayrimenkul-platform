import { useEffect, useRef, useState } from 'react';
import { optimizedImage } from '@/lib/img';
import { ExternalLink, Loader2, MessageCircle, Share2, Volume2, VolumeX } from 'lucide-react';
import { navigate } from '@/lib/router';
import { whatsappUrl } from '@/lib/format';
import { BRAND_NAME, usePageTitle } from '@/lib/brand';
import { VideoPaylas } from '@/components/VideoPaylas';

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

type Video = {
  id: string;
  aciklama: string | null;
  hashtagler: string[] | null;
  video_yolu: string;
  kapak_yolu: string | null;
  listings: { slug: string | null; title: string | null; price: number | null } | null;
};

function govde(v: Video) {
  return (v.aciklama ?? '').split('\n').filter((l) => !/^\s*(#\S+\s*)+$/.test(l)).join('\n').trim();
}
function etiketler(v: Video) {
  return Array.from(new Set([...(v.hashtagler ?? []), ...((v.aciklama ?? '').match(/#[\p{L}\p{N}_]+/gu) ?? [])]));
}
const tl = (n: number) => `${new Intl.NumberFormat('tr-TR').format(n)} TL`;

export default function VideosPage() {
  usePageTitle('Videolar');
  const [videolar, setVideolar] = useState<Video[] | null>(null);
  const [ses, setSes] = useState(false);

  useEffect(() => {
    anaVideolar(60)
      .then((d: Video[]) => setVideolar(Array.isArray(d) ? d : []))
      .catch(() => setVideolar([]));
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('v');
    if (id && videolar?.length) document.getElementById(`video-${id}`)?.scrollIntoView();
  }, [videolar]);

  return (
    <div className="fixed inset-0 z-40 bg-black text-white">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between p-3">
        <button onClick={() => navigate({ name: 'home' })} className="pointer-events-auto rounded-full bg-black/50 px-3 py-1.5 text-sm font-semibold backdrop-blur">
          ← {BRAND_NAME}
        </button>
        <button onClick={() => setSes((s) => !s)} className="pointer-events-auto rounded-full bg-black/50 p-2 backdrop-blur" aria-label="Ses">
          {ses ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
        </button>
      </div>
      <div className="h-full snap-y snap-mandatory overflow-y-scroll [scrollbar-width:none]">
        {videolar === null && <div className="flex h-full items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>}
        {videolar?.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-lg font-semibold">Henüz video yok.</p>
            <button onClick={() => navigate({ name: 'home' })} className="rounded-full bg-white px-5 py-2 font-semibold text-black">İlanlara göz at</button>
          </div>
        )}
        {videolar?.map((v) => <Kart key={v.id} v={v} ses={ses} />)}
      </div>
    </div>
  );
}

function Kart({ v, ses }: { v: Video; ses: boolean }) {
  const kutu = useRef<HTMLElement>(null);
  const ref = useRef<HTMLVideoElement>(null);
  const [acik, setAcik] = useState(false);
  const [bilgi] = useState<string | null>(null);
  // Telefon donmasın: <video> yalnız ekrandaki kart ile bir üstü/altı için kurulur; uzaktakiler
  // yalnız küçültülmüş kapak gösterir. (Eskiden 37 videonun hepsi açılışta hazırlanıyordu.)
  const [yakin, setYakin] = useState(false);
  const [gorunur, setGorunur] = useState(false);
  useEffect(() => {
    const el = kutu.current; if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { setYakin(true); return; }
    const y = new IntersectionObserver(([e]) => setYakin(!!e?.isIntersecting), { rootMargin: '100% 0px' });
    const g = new IntersectionObserver(([e]) => setGorunur(!!e && e.isIntersecting && e.intersectionRatio > 0.6), { threshold: [0, 0.6, 1] });
    y.observe(el); g.observe(el);
    return () => { y.disconnect(); g.disconnect(); };
  }, []);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (gorunur) void el.play().catch(() => undefined); else el.pause();
  }, [gorunur, yakin]);
  useEffect(() => { if (ref.current) ref.current.muted = !ses; }, [ses, yakin]);
  const kapak = v.kapak_yolu ? optimizedImage(DEPO + v.kapak_yolu, 828) : undefined;

  const ilan = v.listings;
  const ilanYolu = ilan?.slug ? `/ilan/${encodeURIComponent(ilan.slug)}` : null;
  const metin = [govde(v), etiketler(v).join(' ')].filter(Boolean).join('\n\n');
  const url = `${window.location.origin}/videolar?v=${v.id}&ref=paylas&kanal=cihaz`;
  // Bağlantı paylaşımı kısa: /v/<kod> (api/kisa.ts) + "başlık · fiyat"; kart fotoğrafı gösterir.
  const kisaUrl = `${window.location.origin}/v/${v.id.slice(0, 8)}?k=cihaz`;
  const kisaMetin = ilan?.title ? `${ilan.title}${ilan.price ? ` · ${tl(Number(ilan.price))}` : ''}` : BRAND_NAME;

  const [paylasAcik, setPaylasAcik] = useState(false);
  const paylas = () => setPaylasAcik(true);

  return (
    <section ref={kutu} id={`video-${v.id}`} className="relative flex h-full w-full snap-start items-center justify-center">
      {yakin ? (
        <video ref={ref} src={DEPO + v.video_yolu} poster={kapak}
          className="h-full w-full max-w-[min(100vw,56.25vh)] object-cover" playsInline loop muted={!ses} preload="metadata"
          onClick={(e) => { const el = e.currentTarget; if (el.paused) void el.play(); else el.pause(); }} />
      ) : kapak ? (
        <img src={kapak} alt="" loading="lazy" decoding="async" className="h-full w-full max-w-[min(100vw,56.25vh)] object-cover" />
      ) : (
        <div className="h-full w-full max-w-[min(100vw,56.25vh)] bg-black" />
      )}
      <div className="absolute bottom-40 right-3 z-10 flex flex-col items-center gap-4">
        {ilanYolu && (
          <a href={ilanYolu} className="flex flex-col items-center gap-1 text-xs font-semibold">
            <span className="rounded-full bg-white p-3 text-black shadow-lg"><ExternalLink className="h-5 w-5" /></span>İlana git
          </a>
        )}
        <a href={whatsappUrl(`Merhaba, bu ilan hakkında bilgi almak istiyorum: ${ilanYolu ? window.location.origin + ilanYolu : url}`)} target="_blank" rel="noreferrer" className="flex flex-col items-center gap-1 text-xs font-semibold">
          <span className="rounded-full bg-[#25D366] p-3 text-white shadow-lg"><MessageCircle className="h-5 w-5" /></span>WhatsApp
        </a>
        <button onClick={paylas} className="flex flex-col items-center gap-1 text-xs font-semibold">
          <span className="rounded-full bg-white/90 p-3 text-black shadow-lg"><Share2 className="h-5 w-5" /></span>Paylaş
        </button>
      </div>
      <div className={`absolute inset-x-0 bottom-0 z-10 p-4 pb-6 pr-20 ${acik ? 'bg-black/80 backdrop-blur-sm' : 'bg-gradient-to-t from-black/85 via-black/40 to-transparent pt-16'}`}>
        {ilan?.title && <p className="line-clamp-2 text-[15px] font-bold leading-snug">{ilan.title}{ilan.price ? ` · ${tl(Number(ilan.price))}` : ''}</p>}
        <div className={acik ? 'mt-1 max-h-[42vh] overflow-y-auto overscroll-contain' : 'mt-1'}>
          <button onClick={() => setAcik((a) => !a)} className={`whitespace-pre-line text-left text-sm text-white/90 ${acik ? 'block' : 'line-clamp-2'}`}>{govde(v)}</button>
          {acik && etiketler(v).length > 0 && <p className="mt-2 text-sm font-semibold text-sky-300">{etiketler(v).join(' ')}</p>}
        </div>
        <button onClick={() => setAcik((a) => !a)} className="mt-1 min-h-8 text-xs font-semibold text-white/75">{acik ? 'kapat ▲' : 'devamı ▼'}</button>
        {bilgi && <p className="mt-2 text-xs text-emerald-300">{bilgi}</p>}
      </div>
      {paylasAcik && (
        <VideoPaylas videoUrl={DEPO + v.video_yolu} dosyaAdi={`karasu-mertyapi-${(ilan?.slug ?? v.id).slice(0, 60)}.mp4`}
          metin={metin} kisaMetin={kisaMetin} baglanti={kisaUrl} baslik={ilan?.title ?? BRAND_NAME} onKapat={() => setPaylasAcik(false)} />
      )}
    </section>
  );
}
