import { useMemo } from 'react';
import { ArrowRight, KeyRound } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { formatTRY, whatsappUrl } from '@/lib/format';
import { navigate, listingKey } from '@/lib/router';
import { BRAND_NAME } from '@/lib/brand';
import { optimizedImage } from '@/lib/img';

// Thin campaign strip at the very top of the homepage:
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
  const total = listing?.price && listing.price > 0 ? listing.price : CAMPAIGN.total;
  const rest = Math.max(total - CAMPAIGN.upfront, 0);
  const monthly = Math.round(rest / CAMPAIGN.installments);

  const waHref = whatsappUrl(
    `Merhaba, "Önce iş, sonra ödeme" kampanyası: ${CAMPAIGN.place} ${CAMPAIGN.what} (${formatTRY(total)}) hakkında bilgi almak istiyorum.`,
    whatsappPhone,
  );
  const openListing = () => navigate({ name: 'listing', id: listing ? listingKey(listing) : CAMPAIGN.slug });

  // İnce kampanya şeridi: ilanlar önde kalsın diye tam ekran vitrin yerine tek satır.
  return (
    <section aria-label="Kampanya" className="border-b border-amber-400/20 bg-gradient-to-r from-amber-500/[0.14] via-slate-950 to-slate-950">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
        <button type="button" onClick={openListing} className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-amber-400/40 sm:h-14 sm:w-14" aria-label="Kampanyadaki evi incele">
          <img src={optimizedImage(poster, 160)} alt="" className="h-full w-full object-cover" loading="eager" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 text-[13px] font-extrabold leading-tight text-white sm:text-base">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-950">
              <KeyRound className="h-3 w-3" /> Kampanya
            </span>
            Önce iş, <span className="text-gradient-gold">sonra ödeme.</span>
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-300 sm:text-xs">
            {CAMPAIGN.place} · {CAMPAIGN.what} · <span className="font-bold text-white">{formatTRY(total)}</span>
            <span className="hidden md:inline">
              {' '}· Peşin {formatTRY(CAMPAIGN.upfront)} · 6 × {formatTRY(monthly)} hakediş · {CAMPAIGN.months} ayda teslim · {BRAND_NAME}
            </span>
          </p>
        </div>
        <a href={waHref} target="_blank" rel="noreferrer" className="btn-primary hidden !py-2 !text-xs sm:inline-flex">
          Bilgi al <ArrowRight className="h-3.5 w-3.5" />
        </a>
        <button type="button" onClick={onSeeListings} className="hidden text-xs font-semibold text-amber-300 hover:text-amber-200 lg:inline">
          Tüm ilanlar ↓
        </button>
        <button type="button" onClick={openListing} className="shrink-0 rounded-full border border-amber-400/40 px-3 py-1.5 text-xs font-semibold text-amber-200 sm:hidden">
          İncele
        </button>
      </div>
    </section>
  );
}
