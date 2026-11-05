import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, KeyRound, Wallet, CalendarCheck, Play } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { formatTRY, whatsappUrl } from '@/lib/format';
import { navigate, listingKey } from '@/lib/router';
import { BRAND_NAME } from '@/lib/brand';
import { optimizedImage, optimizedSrcSet } from '@/lib/img';

// Full-screen campaign at the very top of the homepage:
// "Önce iş, sonra ödeme" — the Kocaali Kozluk house as the example package.
// Numbers live here so the campaign can be changed in one place.
const CAMPAIGN = {
  listingId: 'ig_18436459519182569',
  slug: 'kocaali-kozluk-500-m-arsa-icinde-mustakil-ev-182569',
  place: 'Kocaali Kozluk',
  what: '500 m² arsa + 100 m² müstakil ev',
  total: 5_200_000,
  upfront: 2_000_000,
  installments: 6,
  months: 6,
  // Fallback media (same files the listing uses) so the hero is ready before data loads.
  poster: 'https://yavuzyigitgayrimenkul.com/api/public/medya/ig_18436459519182569/1793743593833-v1og6n.jpg',
  video: 'https://yavuzyigitgayrimenkul.com/api/public/medya/ig/DfCqkWlAasj.mp4',
};

export default function CampaignHero({
  listings,
  whatsappPhone,
  onSeeListings,
}: {
  listings: Listing[];
  whatsappPhone?: string;
  onSeeListings: () => void;
}) {
  const listing = useMemo(
    () => listings.find((l) => l.id === CAMPAIGN.listingId || l.slug === CAMPAIGN.slug) ?? null,
    [listings],
  );
  const poster = listing?.cover_image || CAMPAIGN.poster;
  const video = listing?.gallery_videos?.[0] || CAMPAIGN.video;
  // The cover photo shows first; the video starts only after the visitor
  // interacts with the page (touch, scroll, mouse, key), so it never competes
  // with loading. Skipped for visitors who asked to save data. If the video
  // file cannot be loaded, the photo simply stays.
  const [playVideo, setPlayVideo] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;
    const events = ['pointerdown', 'touchstart', 'scroll', 'keydown', 'mousemove'] as const;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      events.forEach((e) => window.removeEventListener(e, start));
      timer = setTimeout(() => setPlayVideo(true), 400);
    };
    events.forEach((e) => window.addEventListener(e, start, { once: true, passive: true }));
    return () => {
      events.forEach((e) => window.removeEventListener(e, start));
      if (timer) clearTimeout(timer);
    };
  }, []);
  const total = listing?.price && listing.price > 0 ? listing.price : CAMPAIGN.total;
  const rest = Math.max(total - CAMPAIGN.upfront, 0);
  const monthly = Math.round(rest / CAMPAIGN.installments);

  const waHref = whatsappUrl(
    `Merhaba, "Önce iş, sonra ödeme" kampanyası: ${CAMPAIGN.place} ${CAMPAIGN.what} (${formatTRY(total)}) hakkında bilgi almak istiyorum.`,
    whatsappPhone,
  );
  const openListing = () => navigate({ name: 'listing', id: listing ? listingKey(listing) : CAMPAIGN.slug });

  return (
    <section className="relative isolate flex min-h-[52svh] flex-col overflow-hidden sm:min-h-[60svh]">
      {/* background: the house itself */}
      {playVideo && !videoFailed ? (
        <video
          className="absolute inset-0 -z-20 h-full w-full object-cover"
          src={video}
          poster={optimizedImage(poster, 828)}
          autoPlay
          muted
          loop
          playsInline
          preload="none"
          onError={() => setVideoFailed(true)}
          aria-hidden="true"
        />
      ) : (
        <img
          className="absolute inset-0 -z-20 h-full w-full object-cover"
          src={optimizedImage(poster, 828)}
          srcSet={optimizedSrcSet(poster)}
          sizes="100vw"
          alt=""
          aria-hidden="true"
          loading="eager"
          {...{ fetchpriority: 'high' }}
        />
      )}
      {/* shade only the bottom where the text sits; the top stays clear for the video */}
      <div className="absolute inset-x-0 bottom-0 -z-10 h-[62%] bg-gradient-to-t from-slate-950 via-slate-950/85 to-transparent sm:h-[55%]" />
      <div className="absolute inset-y-0 left-0 -z-10 hidden w-1/2 bg-gradient-to-r from-slate-950/60 to-transparent lg:block" />

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col justify-end px-4 pb-5 pt-16 sm:px-6 sm:pb-10 lg:px-8 lg:pb-14">
        <span className="inline-flex w-max items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-950">
          <KeyRound className="h-3.5 w-3.5" /> Kampanya · Anahtar teslim
        </span>

        <h1 className="mt-2 max-w-3xl text-[26px] font-extrabold leading-[1.05] tracking-tight text-white [text-shadow:0_2px_12px_rgba(0,0,0,.6)] sm:text-5xl lg:text-6xl">
          Önce iş, <span className="text-gradient-gold">sonra ödeme.</span>
        </h1>
        <p className="mt-1.5 max-w-xl text-[13px] leading-snug text-slate-200 sm:mt-3 sm:text-lg">
          {CAMPAIGN.place} · {CAMPAIGN.what} · <span className="font-bold text-white">{formatTRY(total)}</span>
          <span className="hidden text-slate-300 sm:block">
            Ruhsat hazır. İnşaat 6 eşit aşama; her aşama bitince bir taksit. {CAMPAIGN.months} ayda anahtar teslim. {BRAND_NAME} güvencesiyle.
          </span>
        </p>

        {/* payment plan at a glance */}
        <dl className="mt-3 grid max-w-2xl grid-cols-3 gap-2 sm:gap-3">
          <Tile icon={Wallet} k="Peşin" v={formatTRY(CAMPAIGN.upfront)} />
          <Tile icon={CalendarCheck} k="Hakediş" v={`6 × ${formatTRY(monthly)}`} />
          <Tile icon={KeyRound} k="Teslim" v={`${CAMPAIGN.months} ayda`} />
        </dl>

        <div className="mt-3 flex flex-wrap gap-2 sm:mt-6">
          <a href={waHref} target="_blank" rel="noreferrer" className="btn-primary !py-2.5 !text-sm sm:!text-base">
            Hemen bilgi al <ArrowRight className="h-4 w-4" />
          </a>
          <button onClick={openListing} className="btn-ghost !border-white/20 !bg-slate-950/40 !text-sm backdrop-blur !py-2.5 sm:!text-base">
            <Play className="h-4 w-4" /> Evi incele
          </button>
        </div>

        <button
          onClick={onSeeListings}
          className="mx-auto mt-3 inline-flex flex-col sm:mt-8 items-center text-xs font-semibold text-slate-300 hover:text-white"
        >
          Tüm ilanlar
          <ChevronDown className="h-5 w-5 animate-bounce" />
        </button>
      </div>
    </section>
  );
}

function Tile({ icon: Icon, k, v }: { icon: typeof Wallet; k: string; v: string }) {
  return (
    <div className="rounded-xl border border-amber-400/30 bg-slate-950/60 px-2 py-2 sm:rounded-2xl sm:py-3 text-center backdrop-blur sm:px-4">
      <dt className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-300 sm:text-xs">
        <Icon className="hidden h-3.5 w-3.5 text-amber-300 sm:block" /> {k}
      </dt>
      <dd className="mt-0.5 text-[13px] font-extrabold leading-tight text-amber-300 sm:text-xl">{v}</dd>
    </div>
  );
}
