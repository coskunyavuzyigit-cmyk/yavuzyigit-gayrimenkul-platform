import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Expand, Play, X } from 'lucide-react';

// İlan galerisi — ana sitedeki (yavuzyigitgayrimenkul.com) DetailGallery ile aynı düzen:
// tam genişlik, parmakla kaydırılır. Fotoğraflar her ekranda dik (3:4) gösterilir; geniş ekranda
// dik fotoğraf ortada, iki yanı aynı fotoğrafın bulanık hâli. Alt kısım aşağı doğru bulanıklaşır.
// Video varsa ilk sırada, kapak fotoğrafı üstünde "Videoyu oynat" düğmesiyle.
// Fotoğrafa basınca tam ekran açılır.

type Slide = { type: 'video'; src: string } | { type: 'image'; src: string; photoIndex: number };

function videoEmbed(src: string): string | null {
  const ig = /instagram\.com\/(reels?|p)\/([A-Za-z0-9_-]{5,})/.exec(src);
  if (ig) return `https://www.instagram.com/${ig[1] === 'p' ? 'p' : 'reel'}/${ig[2]}/embed`;
  const yt = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/.exec(src);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}`;
  const vm = /vimeo\.com\/(?:video\/)?(\d+)/.exec(src);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return null;
}

export default function DetailGallery({ title, photos, video }: { title: string; photos: string[]; video?: string }) {
  const slides: Slide[] = video
    ? [{ type: 'video', src: video }, ...photos.slice(1).map((src, i) => ({ type: 'image' as const, src, photoIndex: i + 1 }))]
    : photos.map((src, i) => ({ type: 'image' as const, src, photoIndex: i }));
  const poster = photos[0] ?? '';
  const total = slides.length;

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [lightbox, setLightbox] = useState<number | null>(null);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onScroll = () => {
      const i = Math.round(el.scrollLeft / Math.max(el.clientWidth, 1));
      setActive((prev) => (prev === i ? prev : Math.min(Math.max(i, 0), total - 1)));
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [total]);

  useEffect(() => {
    if (lightbox === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
      if (e.key === 'ArrowRight') setLightbox((i) => (i === null ? i : (i + 1) % photos.length));
      if (e.key === 'ArrowLeft') setLightbox((i) => (i === null ? i : (i - 1 + photos.length) % photos.length));
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [lightbox, photos.length]);

  const goTo = (i: number) => {
    const el = trackRef.current;
    if (!el) return;
    const n = (i + total) % total;
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
    setActive(n);
  };

  if (total === 0) return null;
  const alt = (n: number) => `${title} – fotoğraf ${n + 1}/${photos.length}`;
  const embed = video ? videoEmbed(video) : null;
  // Video oynarken oynatıcının kontrolleri üstüne düğme/nokta binmesin.
  const videoOynuyor = playing && slides[active]?.type === 'video';

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl bg-slate-900">
        <div ref={trackRef} className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label={`${title} fotoğrafları`}>
          {slides.map((s, i) => (
            <div key={s.type === 'video' ? 'video' : s.src} className="relative aspect-[3/4] w-full shrink-0 snap-center overflow-hidden md:aspect-auto md:h-[560px]">
              {s.type === 'video' ? (
                playing ? (
                  embed ? (
                    <iframe src={embed} title={`${title} videosu`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="h-full w-full border-0 bg-black" />
                  ) : (
                    <video src={s.src} controls autoPlay playsInline poster={poster || undefined} className="h-full w-full bg-black object-contain" />
                  )
                ) : (
                  <>
                    {poster ? (
                      <button type="button" className="relative flex h-full w-full cursor-zoom-in justify-center" aria-label="Fotoğrafı tam ekran aç" onClick={() => setLightbox(0)}>
                        <img src={poster} alt="" aria-hidden className="absolute inset-0 hidden h-full w-full scale-110 object-cover opacity-60 blur-2xl md:block" />
                        <img src={poster} alt={alt(0)} width={900} height={1200} fetchPriority="high" className="relative h-full w-full object-cover md:aspect-[3/4] md:w-auto" />
                        <span className="photo-fade" />
                      </button>
                    ) : (
                      <div className="h-full w-full bg-black" />
                    )}
                    <button
                      type="button"
                      onClick={() => setPlaying(true)}
                      className="absolute left-1/2 top-1/2 inline-flex min-h-14 -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full bg-white/95 px-5 text-sm font-bold text-slate-900 shadow-lg"
                    >
                      <Play className="h-5 w-5 fill-amber-500 text-amber-500" /> Videoyu oynat
                    </button>
                  </>
                )
              ) : (
                <button type="button" className="relative flex h-full w-full cursor-zoom-in justify-center" aria-label="Fotoğrafı tam ekran aç" onClick={() => setLightbox(s.photoIndex)}>
                  <img src={s.src} alt="" aria-hidden loading="lazy" className="absolute inset-0 hidden h-full w-full scale-110 object-cover opacity-60 blur-2xl md:block" />
                  <img
                    src={s.src}
                    alt={alt(s.photoIndex)}
                    width={900}
                    height={1200}
                    loading={i === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                    {...(i === 0 ? { fetchPriority: 'high' as const } : {})}
                    className="relative h-full w-full object-cover md:aspect-[3/4] md:w-auto"
                  />
                  <span className="photo-fade" />
                </button>
              )}
            </div>
          ))}
        </div>

        {total > 1 && !videoOynuyor && (
          <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-slate-950/75 px-3 py-1 text-xs font-bold text-white">
            {active + 1}/{total}
          </span>
        )}
        {total > 1 && (
          <>
            <button type="button" aria-label="Önceki" onClick={() => goTo(active - 1)} className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950 md:grid"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" aria-label="Sonraki" onClick={() => goTo(active + 1)} className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950 md:grid"><ChevronRight className="h-5 w-5" /></button>
          </>
        )}
        {photos.length > 0 && !videoOynuyor && (
          <button
            type="button"
            onClick={() => { const s = slides[active]; setLightbox(s && s.type === 'image' ? s.photoIndex : 0); }}
            aria-label="Tam ekran"
            className="absolute bottom-3 right-3 inline-flex h-11 w-11 items-center justify-center rounded-full bg-slate-950/75 text-white"
          >
            <Expand className="h-4 w-4 text-amber-400" />
          </button>
        )}
        {total > 1 && total <= 12 && !videoOynuyor && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center gap-1.5 md:hidden" aria-hidden>
            {slides.map((_, i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all ${i === active ? 'w-5 bg-amber-400' : 'w-1.5 bg-white/70'}`} />
            ))}
          </div>
        )}
      </div>

      {total > 1 && (
        <div className="mt-3 hidden gap-2 overflow-x-auto pb-1 md:flex">
          {slides.map((s, i) => (
            <button
              key={s.type === 'video' ? 'video' : s.src}
              type="button"
              onClick={() => goTo(i)}
              aria-label={s.type === 'video' ? 'Video' : `${s.photoIndex + 1}. fotoğraf`}
              className={`relative h-20 w-[60px] shrink-0 overflow-hidden rounded-lg border-2 ${i === active ? 'border-amber-400' : 'border-transparent opacity-80 hover:opacity-100'}`}
            >
              {s.type === 'video' ? (
                <>
                  {poster && <img src={poster} alt="" loading="lazy" className="h-full w-full object-cover" />}
                  <span className="absolute inset-0 flex items-center justify-center bg-slate-950/50"><Play className="h-5 w-5 fill-amber-400 text-amber-400" /></span>
                </>
              ) : (
                <img src={s.src} alt="" loading="lazy" className="h-full w-full object-cover" />
              )}
            </button>
          ))}
        </div>
      )}

      {lightbox !== null && photos.length > 0 && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95" role="dialog" aria-modal="true" onClick={() => setLightbox(null)}>
          <img src={photos[lightbox]} alt={alt(lightbox)} className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
          <button type="button" aria-label="Kapat" onClick={() => setLightbox(null)} className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white"><X className="h-5 w-5" /></button>
          {photos.length > 1 && (
            <>
              <button type="button" aria-label="Önceki" onClick={(e) => { e.stopPropagation(); setLightbox((lightbox - 1 + photos.length) % photos.length); }} className="absolute left-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white"><ChevronLeft className="h-5 w-5" /></button>
              <button type="button" aria-label="Sonraki" onClick={(e) => { e.stopPropagation(); setLightbox((lightbox + 1) % photos.length); }} className="absolute right-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white"><ChevronRight className="h-5 w-5" /></button>
              <span className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">{lightbox + 1}/{photos.length}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
