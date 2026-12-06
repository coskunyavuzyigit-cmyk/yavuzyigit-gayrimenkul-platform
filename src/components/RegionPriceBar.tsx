import { useMemo } from 'react';
import { BarChart3 } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { useListings } from '@/lib/router';
import { formatTRY, pricePerM2 } from '@/lib/format';
import { CATEGORY_LABELS } from '@/lib/mainSource';

// Bölge kıyası: aynı ilçedeki aynı türden ilanların ortanca m² ilan fiyatı ile bu ilanın m² fiyatı.
// En az 4 karşılaştırma ilanı yoksa hiç gösterilmez (tek-iki ilan "bölge fiyatı" gibi görünmesin).
const MIN_FOR_MEDIAN = 4;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export default function RegionPriceBar({ listing }: { listing: Listing }) {
  const { listings } = useListings();
  const own = pricePerM2(listing.price, listing.area_m2);
  const cat = listing.category ?? 'arsa';

  const stats = useMemo(() => {
    const district = listing.district.toLocaleLowerCase('tr');
    const per = listings
      .filter((l) => l.id !== listing.id && (l.category ?? 'arsa') === cat && l.district.toLocaleLowerCase('tr') === district)
      .map((l) => pricePerM2(l.price, l.area_m2))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (per.length < MIN_FOR_MEDIAN) return null;
    return { n: per.length, med: median(per), min: Math.min(...per), max: Math.max(...per) };
  }, [listings, listing.id, listing.district, cat]);

  if (!stats || own <= 0) return null;
  const lo = Math.min(stats.min, own);
  const hi = Math.max(stats.max, own);
  const pos = (v: number) => (hi > lo ? ((v - lo) / (hi - lo)) * 100 : 50);
  const diff = Math.round(((own - stats.med) / stats.med) * 100);
  const kind = (CATEGORY_LABELS[cat] ?? 'ilan').toLocaleLowerCase('tr');
  const verdict = diff === 0 ? 'ortancayla aynı' : `ortancanın %${Math.abs(diff)} ${diff < 0 ? 'altında' : 'üstünde'}`;

  return (
    <section className="mx-auto max-w-7xl px-4 py-2 sm:px-6 lg:px-8">
      <div className="glass-card p-4 sm:p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <BarChart3 className="h-4 w-4 text-amber-400" /> {listing.district} bölgesiyle m² fiyatı kıyası
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Bu ilanın m² fiyatı {formatTRY(own)}; {listing.district} bölgesindeki {stats.n} {kind} ilanının ortanca m² ilan fiyatı {formatTRY(stats.med)}. Bu ilan {verdict}.
        </p>
        <div className="relative mt-6 h-2 rounded-full bg-gradient-to-r from-emerald-500/50 via-amber-400/50 to-rose-500/50">
          <span className="absolute top-1/2 h-5 w-0.5 -translate-y-1/2 bg-white/80" style={{ left: `${pos(stats.med)}%` }} aria-hidden />
          <span className="absolute -top-5 -translate-x-1/2 whitespace-nowrap text-[10px] text-slate-300" style={{ left: `${pos(stats.med)}%` }}>Ortanca</span>
          <span
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-slate-950 bg-amber-400 shadow"
            style={{ left: `${pos(own)}%` }}
            aria-label="Bu ilan"
          />
        </div>
        <div className="mt-2 flex justify-between text-[10px] tabular-nums text-slate-500">
          <span>{formatTRY(lo)}/m²</span>
          <span>{formatTRY(hi)}/m²</span>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">Sitedeki ilan fiyatlarına göredir; satış değeri ya da ekspertiz değildir. İmar bilgisini belediyeden teyit edin.</p>
      </div>
    </section>
  );
}
