import { optimizedImage, optimizedSrcSet } from '@/lib/img';
import {
  MapPin, Plane, Share2, Check, TrendingUp, Images, PlayCircle,
  ArrowUpRight, Building2, Sparkles, Loader2, Ruler, Landmark, Hash,
} from 'lucide-react';
import { useState } from 'react';
import type { Listing } from '@/lib/supabase';
import {
  formatTRY, formatNumber, pricePerM2, hasValidCoordinates, normalizeZoningCoefficient,
  whatsappUrl, listingWhatsAppMessage, DEFAULT_WHATSAPP_PHONE,
} from '@/lib/format';
import { INFRA_LABELS, type InfraKey } from '@/lib/descriptionParser';
import { navigate, listingKey } from '@/lib/router';
import { shareListing } from '@/lib/ogShare';
import { useShowcaseImage } from '@/lib/showcaseImage';
import { CATEGORY_LABELS } from '@/lib/mainSource';

interface ListingCardProps {
  listing: Listing;
  onFlyTo?: (l: Listing) => void;
  whatsappPhone?: string;
}

const NEW_LISTING_DAYS = 14;

// Short labels for the chips on the card; full names stay on the detail page.
const INFRA_SHORT: Partial<Record<InfraKey, string>> = {
  electricity: 'Elektrik',
  water: 'Su',
  road: 'Yolu Açık',
  gas: 'Doğalgaz',
  sewerage: 'Kanalizasyon',
  single_parcel: 'Tek Tapu',
  soil_study: 'Zemin Etüdü',
  fenced: 'Çitli',
};

function zoningLabel(l: Listing): string {
  const z = (l.zoning_status ?? '').trim();
  const lower = z.toLocaleLowerCase('tr');
  if (!z) return 'Belirtilmemiş';
  if (lower.includes('konut') || lower.includes('villa')) return 'Konut';
  if (lower.includes('turizm') || lower.includes('konaklama')) return 'Turizm';
  if (lower.includes('ticari')) return 'Ticari';
  if (lower.includes('sanayi')) return 'Sanayi';
  if (lower.includes('tarım') || lower.includes('tarla')) return 'Tarla';
  return z.length > 14 ? `${z.slice(0, 13)}…` : z;
}

function featureChips(l: Listing): string[] {
  const chips: string[] = [];
  const kaks = normalizeZoningCoefficient(l.kaks_emsal);
  if (kaks) chips.push(`Emsal ${formatNumber(kaks, 2)}`);
  const kat = (l.gabari ?? '').match(/(\d+)\s*kat/i);
  if (kat) chips.push(`${kat[1]} Kat İzni`);
  const infra = l.infrastructure ?? {};
  (Object.keys(INFRA_SHORT) as InfraKey[]).forEach((k) => {
    if (infra[k]) chips.push(INFRA_SHORT[k] ?? INFRA_LABELS[k]);
  });
  // Extra details from the main site's listings.
  if (l.sea_view) chips.unshift('Deniz Manzaralı');
  const sea = (l.sea_distance ?? '').trim();
  if (sea && !/^(yok|-)$/i.test(sea)) chips.unshift(`Denize ${sea.replace(/\s+/g, ' ').replace(/kilometre/i, 'km').replace(/metre/i, 'm')}`);
  for (const b of l.badges ?? []) {
    const label = b.charAt(0).toLocaleUpperCase('tr') + b.slice(1);
    if (!chips.some((c) => c.toLocaleLowerCase('tr') === label.toLocaleLowerCase('tr'))) chips.push(label);
  }
  return chips;
}

function isNew(createdAt: string): boolean {
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && Date.now() - t < NEW_LISTING_DAYS * 86_400_000;
}

// Used only when the listing has no photo at all (e.g. video-only imports).
function GeneratedCover({ listing }: { listing: Listing }) {
  const { url, loading } = useShowcaseImage(listing, 'feed45');
  if (url) return <img src={url} alt="" loading="lazy" className="h-full w-full object-cover object-top" />;
  return (
    <div className="grid h-full w-full place-items-center bg-gradient-to-br from-slate-800 to-slate-900">
      {loading
        ? <Loader2 className="h-6 w-6 animate-spin text-amber-400/60" />
        : <Building2 className="h-8 w-8 text-amber-400/50" />}
    </div>
  );
}

export default function ListingCard({ listing, onFlyTo, whatsappPhone }: ListingCardProps) {
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'shared' | 'failed'>('idle');
  const [imgError, setImgError] = useState(false);

  // Kapak: hazırlanmış fiyatlı kart varsa o (1200x630, yazısı kesilmesin diye kendi oranında), yoksa fotoğraf.
  const priceCard = listing.price_card_image || null;
  const photo = priceCard || listing.cover_image || listing.gallery_images?.[0] || null;
  const showCard = !!priceCard && !imgError;
  const photoCount = new Set([listing.cover_image, ...(listing.gallery_images ?? [])].filter(Boolean)).size;
  const videoCount = listing.gallery_videos?.length ?? 0;
  const ppm2 = pricePerM2(listing.price, listing.area_m2);
  const roi = listing.estimated_roi_percentage != null && listing.estimated_roi_percentage > 0
    ? listing.estimated_roi_percentage : null;
  const canFly = hasValidCoordinates(listing.latitude, listing.longitude);
  const chips = featureChips(listing);
  const shownChips = chips.slice(0, 3);
  const extraChips = chips.length - shownChips.length;
  const location = [listing.district, listing.neighborhood].filter(Boolean).join(' · ');
  const adaParsel = listing.ada || listing.parsel ? `${listing.ada ?? '–'} / ${listing.parsel ?? '–'}` : '–';

  const openDetail = () => navigate({ name: 'listing', id: listingKey(listing) });
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const result = await shareListing(listing);
    setShareState(result);
    setTimeout(() => setShareState('idle'), 2600);
  };

  const iconBtn =
    'grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-slate-950/55 text-white backdrop-blur-md transition hover:border-amber-400/60 hover:text-amber-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <article
      role="link"
      tabIndex={0}
      aria-label={`${listing.title} — ${formatTRY(listing.price)}`}
      onClick={openDetail}
      onKeyDown={(e) => { if (e.key === 'Enter') openDetail(); }}
      className="group relative flex cursor-pointer flex-col overflow-hidden rounded-[22px] border border-white/[0.07] bg-gradient-to-b from-slate-900 to-slate-950 p-2 shadow-[0_24px_48px_-28px_rgba(0,0,0,0.9)] transition duration-300 hover:-translate-y-1 hover:border-amber-400/35 hover:shadow-[0_28px_56px_-28px_rgba(245,158,11,0.35)] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
    >
      {/* ── Photo ─────────────────────────────────────────────── */}
      <div className={`relative overflow-hidden rounded-2xl bg-slate-800 ${showCard ? 'aspect-[1200/630]' : 'aspect-[4/3]'}`}>
        <div className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-[1.04]">
          {photo && !imgError ? (
            <img
              src={optimizedImage(photo, 640)}
              srcSet={optimizedSrcSet(photo)}
              sizes="(min-width: 1024px) 380px, (min-width: 640px) 45vw, 92vw"
              alt={listing.title}
              loading="lazy"
              decoding="async"
              onError={() => setImgError(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <GeneratedCover listing={listing} />
          )}
        </div>
        {/* Fiyatlı kartın alt şeridindeki yazı kapanmasın: karartma ve alt etiketler yalnız düz fotoğrafta. */}
        {!showCard && <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/10 to-slate-950/30" />}

        {/* badges */}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          {listing.is_featured && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 shadow-lg shadow-amber-500/20">
              <Sparkles className="h-3 w-3" /> Öne Çıkan
            </span>
          )}
          {listing.offer_type === 'kiralik' && (
            <span className="rounded-full bg-violet-400 px-2.5 py-1 text-[11px] font-bold text-slate-950">Kiralık</span>
          )}
          {listing.reserved && (
            <span className="rounded-full bg-sky-400 px-2.5 py-1 text-[11px] font-bold text-slate-950">Rezerve</span>
          )}
          {listing.category && listing.category !== 'arsa' && (
            <span className="rounded-full bg-slate-950/70 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-md">
              {CATEGORY_LABELS[listing.category] ?? listing.category}
            </span>
          )}
          {isNew(listing.created_at) && (
            <span className="rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-slate-900">Yeni</span>
          )}
        </div>

        {/* quick actions */}
        <div className="absolute right-3 top-3 flex gap-2" onClick={stop}>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onFlyTo?.(listing); }}
            disabled={!canFly}
            className={iconBtn}
            aria-label="Haritada 3D göster"
            title={canFly ? 'Haritada 3D göster' : 'Konum belirtilmemiş'}
          >
            <Plane className="h-4 w-4" />
          </button>
          <button type="button" onClick={handleShare} className={iconBtn} aria-label="İlanı paylaş" title="Paylaş">
            {shareState === 'copied' || shareState === 'shared'
              ? <Check className="h-4 w-4 text-emerald-400" />
              : <Share2 className="h-4 w-4" />}
          </button>
        </div>

        {/* location + media */}
        {!showCard && <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
          {location && (
            <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-white/10 bg-slate-950/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-md">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="truncate">{location}</span>
            </span>
          )}
          <div className="flex shrink-0 gap-1.5 text-[11px] font-semibold text-white">
            {photoCount > 1 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/60 px-2 py-1 backdrop-blur-md">
                <Images className="h-3 w-3" /> {photoCount}
              </span>
            )}
            {videoCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/60 px-2 py-1 backdrop-blur-md">
                <PlayCircle className="h-3 w-3" /> Video
              </span>
            )}
          </div>
        </div>}
      </div>

      {/* ── Body ──────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col px-2.5 pb-1.5 pt-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-2xl font-extrabold leading-none tracking-tight text-white">
              {listing.price > 0 ? formatTRY(listing.price) : 'Fiyat Sorunuz'}
            </div>
            {ppm2 > 0 && (
              <div className="mt-1 text-xs leading-none text-slate-400">
                m² başına <span className="font-semibold text-slate-300">{formatTRY(ppm2)}</span>
              </div>
            )}
          </div>
          {roi != null && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-xs font-bold text-emerald-300">
              <TrendingUp className="h-3.5 w-3.5" /> %{roi}
            </span>
          )}
        </div>

        <h3 className="mt-2 line-clamp-2 min-h-[2.25rem] text-sm font-medium leading-[1.125rem] text-slate-300 transition-colors group-hover:text-white">
          {listing.title}
        </h3>

        {/* key facts */}
        <dl className="mt-2.5 grid grid-cols-3 divide-x divide-white/[0.06] rounded-xl border border-white/[0.06] bg-white/[0.025]">
          <div className="px-2.5 py-1.5">
            <dt className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-slate-500">
              <Ruler className="h-3 w-3" /> Alan
            </dt>
            <dd className="truncate text-sm font-bold text-white">
              {listing.area_m2 > 0 ? `${formatNumber(listing.area_m2)} m²` : '–'}
            </dd>
          </div>
          <div className="px-2.5 py-1.5">
            <dt className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-slate-500">
              <Landmark className="h-3 w-3" /> İmar
            </dt>
            <dd className="truncate text-sm font-bold text-white">{zoningLabel(listing)}</dd>
          </div>
          <div className="px-2.5 py-1.5">
            <dt className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-slate-500">
              <Hash className="h-3 w-3" /> Ada/Parsel
            </dt>
            <dd className="truncate text-sm font-bold text-white">{adaParsel}</dd>
          </div>
        </dl>

        {shownChips.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1">
            {shownChips.map((c) => (
              <li key={c} className="inline-flex items-center gap-1 rounded-full bg-slate-800/70 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                <Check className="h-3 w-3 text-amber-400" /> {c}
              </li>
            ))}
            {extraChips > 0 && (
              <li className="rounded-full bg-slate-800/70 px-2 py-0.5 text-[11px] font-medium text-slate-400">+{extraChips}</li>
            )}
          </ul>
        )}

        {/* actions */}
        <div className="mt-auto flex items-center gap-2 pt-3">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); openDetail(); }}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            İncele <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </button>
          <a
            href={whatsappUrl(listingWhatsAppMessage(listing.title, listing.ada, listing.parsel), whatsappPhone || DEFAULT_WHATSAPP_PHONE)}
            target="_blank"
            rel="noreferrer"
            onClick={stop}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#25D366]/40 bg-[#25D366]/10 px-4 py-2.5 text-sm font-semibold text-[#4ade80] transition hover:bg-[#25D366] hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]/60"
            aria-label="WhatsApp ile sor"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
              <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.79-1.47-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.01-1.04 2.47 0 1.46 1.06 2.87 1.21 3.07.15.2 2.1 3.2 5.08 4.48.71.31 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.4h-.01a9.4 9.4 0 0 1-4.8-1.31l-.34-.2-3.57.93.95-3.48-.22-.36a9.35 9.35 0 0 1-1.44-5c0-5.18 4.22-9.4 9.42-9.4 2.51 0 4.88.98 6.65 2.76a9.34 9.34 0 0 1 2.75 6.65c0 5.19-4.22 9.4-9.4 9.4m8-17.4A11.27 11.27 0 0 0 12.05.7C5.8.7.7 5.8.7 12.04c0 2 .52 3.95 1.52 5.66L.6 23.6l6.04-1.58a11.3 11.3 0 0 0 5.4 1.38h.01c6.25 0 11.34-5.09 11.35-11.34 0-3.03-1.18-5.88-3.33-8.02" />
            </svg>
            Sor
          </a>
        </div>
      </div>
    </article>
  );
}
