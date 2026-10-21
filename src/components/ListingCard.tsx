import { MapPin, Maximize, Plane, FileText, Sparkles, Building2, Share2, Check, TrendingUp, Loader2 } from 'lucide-react';
import { useState } from 'react';
import type { Listing } from '@/lib/supabase';
import { formatTRY, formatM2, pricePerM2, hasValidCoordinates, normalizeZoningCoefficient } from '@/lib/format';
import { navigate } from '@/lib/router';
import { shareListing } from '@/lib/ogShare';
import { useShowcaseImage } from '@/lib/showcaseImage';

interface ListingCardProps {
  listing: Listing;
  onFlyTo?: (l: Listing) => void;
}

function plainZoning(l: Listing): string {
  const parts: string[] = [];
  const zs = (l.zoning_status ?? '').trim();

  const taksNorm = normalizeZoningCoefficient(l.taks);
  if (taksNorm != null && taksNorm > 0) {
    parts.push(`%${Math.round(taksNorm * 100)} Yapılaşma`);
  }

  const zLower = zs.toLowerCase();
  let zoningLabel = zs;
  if (zLower.includes('konut')) zoningLabel = 'Konut İmarlı';
  else if (zLower.includes('turizm') || zLower.includes('konaklama')) zoningLabel = 'Turizm İmarlı';
  else if (zLower.includes('ticari')) zoningLabel = 'Ticari İmarlı';
  else if (zLower.includes('sanayi')) zoningLabel = 'Sanayi İmarlı';
  else if (zLower.includes('tarım')) zoningLabel = 'Tarım Alanı';
  if (zoningLabel) parts.push(zoningLabel);

  const gabari = (l.gabari ?? '').trim();
  if (gabari) {
    const katMatch = gabari.match(/(\d+)\s*kat/i);
    if (katMatch) {
      const floors = parseInt(katMatch[1], 10);
      const isKonut = zLower.includes('konut') || zLower.includes('villa');
      parts.push(`${floors} Kat ${isKonut ? 'Villa' : 'Bina'} İzni`);
    } else {
      parts.push(gabari);
    }
  }

  return parts.length > 0 ? parts.join(' • ') : 'İmar durumu belirtilmemiş';
}

export default function ListingCard({ listing, onFlyTo }: ListingCardProps) {
  const ppm2 = pricePerM2(listing.price, listing.area_m2);
  const hasRoi = listing.estimated_roi_percentage != null && listing.estimated_roi_percentage > 0;
  const isPrime = listing.is_featured;
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'shared' | 'failed'>('idle');
  const [imgError, setImgError] = useState(false);

  // Generate the feed-format (4:5) showcase image for the card.
  // This is generated client-side from the listing's own data — no other
  // listing's photo, price, or text is ever used.
  const { url: showcaseUrl, loading: showcaseLoading } = useShowcaseImage(listing, 'feed45');

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const result = await shareListing(listing);
    setShareState(result);
    setTimeout(() => setShareState('idle'), 2600);
  };

  return (
    <article className="glass-card glass-card-hover group flex flex-col overflow-hidden">
      <div className="relative h-52 overflow-hidden sm:h-56">
        {showcaseUrl && !imgError ? (
          <img
            src={showcaseUrl}
            alt={listing.title}
            loading="lazy"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : showcaseLoading ? (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-800 via-slate-800/80 to-slate-900">
            <Loader2 className="h-6 w-6 animate-spin text-amber-500/60" />
          </div>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-800 via-slate-800/80 to-slate-900">
            <span className="grid h-12 w-12 place-items-center rounded-xl border border-amber-500/20 bg-amber-500/5 text-amber-400/60">
              <Building2 className="h-6 w-6" />
            </span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-transparent" />

        <div className="absolute left-3 top-3">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/60 bg-slate-950/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 backdrop-blur-md">
            <MapPin className="h-3 w-3 text-amber-400" />
            {listing.district} / {listing.neighborhood}
          </span>
        </div>

        {hasRoi ? (
          <div className="absolute right-3 top-3">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-300 backdrop-blur-md">
              <TrendingUp className="h-3 w-3" />
              %{listing.estimated_roi_percentage} Kâr
            </span>
          </div>
        ) : isPrime ? (
          <div className="absolute right-3 top-3">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 text-xs font-bold text-amber-300 backdrop-blur-md">
              <Sparkles className="h-3 w-3" />
              Prime Konum
            </span>
          </div>
        ) : null}

        <div className="absolute bottom-0 left-0 right-0 p-4">
          <div className="text-xl font-extrabold tracking-tight text-white drop-shadow-lg sm:text-2xl">
            {formatTRY(listing.price)}
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
        <div>
          <h3 className="line-clamp-2 text-sm font-bold leading-snug text-white sm:text-base">
            {listing.title}
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Ada: {listing.ada ?? '-'} / Parsel: {listing.parsel ?? '-'}
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs font-semibold text-amber-200">
          <Building2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="line-clamp-1">{plainZoning(listing)}</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-800/40 px-3 py-2">
            <Maximize className="h-4 w-4 shrink-0 text-amber-500" />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wide text-slate-500">Alan</div>
              <div className="text-sm font-bold text-white">{formatM2(listing.area_m2)}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-800/40 px-3 py-2">
            <TrendingUp className="h-4 w-4 shrink-0 text-sky-400" />
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wide text-slate-500">m² Fiyat</div>
              <div className="text-sm font-bold text-white">{formatTRY(ppm2)}</div>
            </div>
          </div>
        </div>

        <div className="mt-auto flex items-center gap-2 pt-2">
          <button
            onClick={() => navigate({ name: 'listing', id: listing.id })}
            className="btn-primary flex-1 !py-2.5 !text-xs"
          >
            <FileText className="h-3.5 w-3.5" />
            İlan Detayı
          </button>
          <button
            onClick={() => onFlyTo?.(listing)}
            disabled={!hasValidCoordinates(listing.latitude, listing.longitude)}
            className="btn-ghost !px-3 !py-2.5 !text-xs disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="3D Uçuş"
            title={hasValidCoordinates(listing.latitude, listing.longitude) ? '3D Uçuşu Başlat' : 'Konum belirtilmemiş'}
          >
            <Plane className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={handleShare}
            className="btn-ghost !px-3 !py-2.5 !text-xs"
            aria-label="İlanı paylaş"
          >
            {shareState === 'copied' || shareState === 'shared'
              ? <Check className="h-3.5 w-3.5 text-emerald-400" />
              : <Share2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </article>
  );
}
