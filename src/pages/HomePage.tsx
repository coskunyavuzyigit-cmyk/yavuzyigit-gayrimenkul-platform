import { optimizedImage } from '@/lib/img';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2, Phone, Sparkles, LayoutGrid, Map as MapIcon, SlidersHorizontal, X,
  ArrowUpDown, ShieldCheck, MapPin, ChevronDown, ArrowRight, Search, Heart,
  PlayCircle, Calculator, MessageCircle,
} from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import FilterFields, {
  defaultFilters, matchesFilters, extraFilterCount, bandLabel, PRICE_BANDS, AREA_BANDS, type Filters,
} from '@/components/FilterBar';
import ListingCard from '@/components/ListingCard';
import ListingsMap from '@/components/ListingsMap';
import ConstructionCostCalculator from '@/components/ConstructionCostCalculator';
import SmartSearchBar from '@/components/SmartSearchBar';
import TurnkeySection from '@/components/TurnkeySection';
import CampaignHero from '@/components/CampaignHero';
import ReelsStrip from '@/components/ReelsStrip';
import CompareTray from '@/components/CompareTray';
import { useFavorites } from '@/lib/shortlist';
import { useSiteSettings } from '@/lib/siteSettings';
import { useListings, navigate, listingKey } from '@/lib/router';
import type { Listing } from '@/lib/supabase';
import { pricePerM2, whatsappUrl, hasValidCoordinates } from '@/lib/format';
import type { ScoredListing } from '@/lib/smartSearch';
import { usePageTitle } from '@/lib/brand';
import { CATEGORY_LABELS } from '@/lib/mainSource';
import { REGIONS } from '@/content/regions';

type SortKey = 'recommended' | 'newest' | 'price_asc' | 'price_desc' | 'ppm2_asc' | 'area_desc';
type View = 'list' | 'map';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'recommended', label: 'Önerilen' },
  { key: 'newest', label: 'En yeni' },
  { key: 'price_asc', label: 'Fiyat: düşükten yükseğe' },
  { key: 'price_desc', label: 'Fiyat: yüksekten düşüğe' },
  { key: 'ppm2_asc', label: 'm² fiyatı: en uygun' },
  { key: 'area_desc', label: 'Büyüklük: en geniş' },
];

const PAGE_SIZE = 12;

// Hızlı arama kısayolları: yalnız en az bir ilanla eşleşenler gösterilir (sayısıyla).
const lower = (v: string | null | undefined) => (v ?? '').toLocaleLowerCase('tr');
const seaMeters = (l: Listing): number | null => {
  const m = lower(l.sea_distance).match(/(\d+(?:[.,]\d+)?)\s*(km|kilometre|metre|mt|m)\b/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return Number.isFinite(n) ? (m[2] === 'km' || m[2] === 'kilometre' ? n * 1000 : n) : null;
};
const QUICK: { key: string; label: string; test: (l: Listing) => boolean }[] = [
  { key: 'deniz', label: 'Deniz manzaralı', test: (l) => l.sea_view === true || /deniz\s*manzar|denizi\s*gören/.test(lower(`${l.title} ${l.description}`)) },
  { key: 'yakin', label: 'Denize 1 km içinde', test: (l) => { const m = seaMeters(l); return m != null && m <= 1000; } },
  { key: '3m', label: '3 milyon ₺ altı', test: (l) => l.price > 0 && l.price < 3_000_000 },
  { key: 'imarli', label: 'İmarlı', test: (l) => (l.kaks_emsal != null && Number(l.kaks_emsal) > 0) || /imarl|konut imar|villa imar/.test(lower(l.zoning_status)) },
  { key: 'ev', label: 'Arsa + ev', test: (l) => l.category === 'arsa-ev' || l.category === 'ev' },
  { key: 'video', label: 'Videolu', test: (l) => (l.gallery_videos?.length ?? 0) > 0 },
];

function useWide(query = '(min-width: 1024px)') {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return wide;
}

function sortListings(list: Listing[], key: SortKey): Listing[] {
  const arr = [...list];
  const time = (l: Listing) => Date.parse(l.created_at) || 0;
  // Listings without a price ("Fiyat Sorunuz") go last in price sorts.
  const price = (l: Listing, dir: 1 | -1) => (l.price > 0 ? l.price * dir : Number.POSITIVE_INFINITY);
  switch (key) {
    case 'newest': return arr.sort((a, b) => time(b) - time(a));
    case 'price_asc': return arr.sort((a, b) => price(a, 1) - price(b, 1));
    case 'price_desc': return arr.sort((a, b) => price(a, -1) - price(b, -1));
    case 'ppm2_asc': {
      const v = (l: Listing) => pricePerM2(l.price, l.area_m2) || Number.POSITIVE_INFINITY;
      return arr.sort((a, b) => v(a) - v(b));
    }
    case 'area_desc': return arr.sort((a, b) => (b.area_m2 || 0) - (a.area_m2 || 0));
    default: {
      // Same as the main site: featured first, then the order set in the panel.
      const ord = (l: Listing) => (l.sort_order ?? Number.POSITIVE_INFINITY);
      return arr.sort((a, b) => Number(b.is_featured) - Number(a.is_featured) || ord(a) - ord(b) || time(b) - time(a));
    }
  }
}

export default function HomePage() {
  const { listings, loading, error } = useListings();
  const { settings } = useSiteSettings();
  usePageTitle(null);
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [searchResults, setSearchResults] = useState<ScoredListing[] | null>(null);
  const [searchResetKey, setSearchResetKey] = useState(0);
  const [sort, setSort] = useState<SortKey>('recommended');
  const [view, setView] = useState<View>('list');
  const [showFilters, setShowFilters] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [focusListing, setFocusListing] = useState<Listing | null>(null);
  const [quick, setQuick] = useState<string>('');
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const favs = useFavorites();
  const wide = useWide();
  const resultsRef = useRef<HTMLDivElement | null>(null);

  // District chips: only districts that actually have listings, busiest first.
  const districts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of listings) if (l.district) counts.set(l.district, (counts.get(l.district) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [listings]);

  const quickCounts = useMemo(
    () => QUICK.map((q) => ({ ...q, count: listings.filter(q.test).length })).filter((q) => q.count > 0),
    [listings],
  );

  const results = useMemo(() => {
    const quickTest = QUICK.find((q) => q.key === quick)?.test;
    const filtered = listings.filter((l) => matchesFilters(l, filters)
      && (!quickTest || quickTest(l))
      && (!onlyFavs || favs.includes(l.id)));
    if (searchResults === null) return sortListings(filtered, sort);
    // Free-text search: keep its relevance order unless the user picks a sort.
    const ids = new Set(filtered.map((l) => l.id));
    const matched = searchResults.map((r) => r.listing).filter((l) => ids.has(l.id));
    return sort === 'recommended' ? matched : sortListings(matched, sort);
  }, [listings, filters, searchResults, sort, quick, onlyFavs, favs]);

  // Start from the first page whenever the result set changes.
  useEffect(() => { setVisible(PAGE_SIZE); }, [filters, searchResults, sort, quick, onlyFavs]);

  // Map view only makes sense when at least one listing has coordinates.
  const hasMappable = useMemo(() => listings.some((l) => hasValidCoordinates(l.latitude, l.longitude)), [listings]);
  useEffect(() => { if (!hasMappable && view === 'map') setView('list'); }, [hasMappable, view]);

  const extraCount = extraFilterCount(filters);
  // Geniş ekranda liste görünümünde harita yanda durur.
  const splitMap = wide && hasMappable && view === 'list';
  const hasAnyFilter = !!filters.district || extraCount > 0 || searchResults !== null || !!quick || onlyFavs;

  const resetAll = () => {
    setFilters(defaultFilters);
    setQuick('');
    setOnlyFavs(false);
    setSearchResults(null);
    setSearchResetKey((k) => k + 1);
    setSort('recommended');
  };

  const scrollToResults = () => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const pickDistrict = (d: string) => {
    setFilters((f) => ({ ...f, district: f.district === d ? '' : d }));
  };

  const handleFlyFromCard = (l: Listing) => {
    setFocusListing(l);
    setView('map');
    requestAnimationFrame(scrollToResults);
  };

  const activePills: { key: string; label: string; clear: () => void }[] = [];
  if (filters.district) activePills.push({ key: 'd', label: filters.district, clear: () => setFilters((f) => ({ ...f, district: '' })) });
  if (filters.category) activePills.push({ key: 'c', label: CATEGORY_LABELS[filters.category] ?? filters.category, clear: () => setFilters((f) => ({ ...f, category: '' })) });
  if (filters.zoning) activePills.push({ key: 'z', label: filters.zoning, clear: () => setFilters((f) => ({ ...f, zoning: '' })) });
  const priceLbl = bandLabel(PRICE_BANDS, filters.priceMin, filters.priceMax);
  if (priceLbl) activePills.push({ key: 'p', label: priceLbl, clear: () => setFilters((f) => ({ ...f, priceMin: 0, priceMax: 0 })) });
  const areaLbl = bandLabel(AREA_BANDS, filters.areaMin, filters.areaMax);
  if (areaLbl) activePills.push({ key: 'a', label: areaLbl, clear: () => setFilters((f) => ({ ...f, areaMin: 0, areaMax: 0 })) });
  const quickLbl = QUICK.find((q) => q.key === quick)?.label;
  if (quickLbl) activePills.push({ key: 'q', label: quickLbl, clear: () => setQuick('') });
  if (onlyFavs) activePills.push({ key: 'f', label: 'Favorilerim', clear: () => setOnlyFavs(false) });
  if (searchResults !== null) activePills.push({ key: 's', label: 'Akıllı arama', clear: () => { setSearchResults(null); setSearchResetKey((k) => k + 1); } });

  const waHref = whatsappUrl('Merhaba, web sitenizden ulaşıyorum. Arsa portföyünüz hakkında bilgi almak istiyorum.', settings.whatsapp_phone);
  const waFindHref = whatsappUrl('Merhaba, aradığım kriterlerde bir arsa bulmanızı istiyorum. Bütçem ve istediğim bölge:', settings.whatsapp_phone);

  return (
    <div className="min-h-screen pb-20 md:pb-0">
      <Header route={{ name: 'home' }} />

      <main id="icerik">
      {/* ── KAMPANYA: full screen, first thing visitors see ──────── */}
      <CampaignHero listings={listings} whatsappPhone={settings.whatsapp_phone} onSeeListings={scrollToResults} />

      {/* ── HERO: one clear job — search ─────────────────────────── */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(800px_380px_at_75%_-10%,rgba(245,158,11,0.12),transparent),radial-gradient(500px_300px_at_0%_20%,rgba(16,185,129,0.07),transparent)]" />
        <div className="mx-auto max-w-7xl px-4 pb-4 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-6 lg:pt-10">
          <div className="grid gap-8 lg:grid-cols-[1.25fr_0.75fr] lg:items-center lg:gap-12">
            <div className="min-w-0 animate-float-in">
              <span className="badge border-amber-500/40 bg-amber-500/10 text-amber-400">
                <Sparkles className="h-3 w-3" /> Sakarya • Arsa & Arazi
              </span>
              <h1 className="mt-3 text-[28px] font-extrabold leading-[1.1] tracking-tight text-white sm:text-4xl lg:text-5xl">
                Sakarya'da <span className="text-gradient-gold">doğru arsayı</span> bulun.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
                Karasu, Kocaali ve çevresinde doğrulanmış arsa ilanları; imar, ada/parsel ve konum bilgisiyle tek yerde.
              </p>

              <div className="mt-5">
                <SmartSearchBar listings={listings} onResults={setSearchResults} resetKey={searchResetKey} />
              </div>

              {/* hızlı arama kısayolları */}
              {quickCounts.length > 0 && (
                <div className="-mx-4 mt-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
                  <div className="flex w-max gap-2 sm:w-auto sm:flex-wrap" aria-label="Hızlı arama">
                    {quickCounts.map((q) => (
                      <button
                        key={q.key}
                        type="button"
                        aria-pressed={quick === q.key}
                        onClick={() => { setQuick((v) => (v === q.key ? '' : q.key)); requestAnimationFrame(scrollToResults); }}
                        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                          quick === q.key
                            ? 'border-sky-300 bg-sky-300 text-slate-950'
                            : 'border-sky-400/30 bg-sky-400/10 text-sky-100 hover:border-sky-300/60'}`}
                      >
                        <Search className="h-3 w-3" /> {q.label} <span className="opacity-70">{q.count}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* quick district chips */}
              {districts.length > 0 && (
                <div className="-mx-4 mt-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
                  <div className="flex w-max gap-2 sm:w-auto sm:flex-wrap">
                    <Chip active={!filters.district} onClick={() => setFilters((f) => ({ ...f, district: '' }))}>
                      Tümü <span className="opacity-80">{listings.length}</span>
                    </Chip>
                    {districts.map(([d, n]) => (
                      <Chip key={d} active={filters.district === d} onClick={() => { pickDistrict(d); }}>
                        {d} <span className="opacity-80">{n}</span>
                      </Chip>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-emerald-400" /> {loading ? '…' : listings.length} doğrulanmış ilan</span>
                <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4 text-amber-400" /> {districts.length || '…'} ilçe</span>
                <button onClick={scrollToResults} className="inline-flex items-center gap-1 font-semibold text-amber-400 hover:text-amber-300">
                  İlanları gör <ChevronDown className="h-4 w-4" />
                </button>
                <button onClick={() => document.getElementById('anahtar-teslim')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="inline-flex items-center gap-1 font-semibold text-amber-400 hover:text-amber-300">
                  Anahtar teslim ev <ChevronDown className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="hidden animate-float-in lg:block" style={{ animationDelay: '0.1s' }}>
              <HeroVisual listings={listings} loading={loading} />
            </div>
          </div>
        </div>
      </section>

      <ReelsStrip />

      {/* ── RESULTS ──────────────────────────────────────────────── */}
      <section id="portfoy" className="mx-auto max-w-7xl scroll-mt-16 px-4 sm:px-6 lg:px-8" ref={resultsRef}>
        {/* sticky toolbar */}
        <div className="sticky top-[60px] z-30 -mx-4 border-b border-white/[0.06] bg-slate-950/85 px-4 py-2.5 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <div className="flex items-center gap-2">
            <div className="mr-auto min-w-0">
              <div className="text-sm font-bold text-white">
                {loading ? 'İlanlar yükleniyor…' : `${results.length} ilan`}
              </div>
              {!loading && filters.district && <div className="truncate text-[11px] text-slate-400">{filters.district} bölgesinde</div>}
            </div>

            <button
              onClick={() => setOnlyFavs((v) => !v)}
              aria-pressed={onlyFavs}
              aria-label="Favorilerim"
              title="Favorilerim"
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                onlyFavs ? 'border-rose-400/60 bg-rose-500/15 text-rose-200' : 'border-slate-700 bg-slate-800/60 text-slate-200 hover:border-slate-600'}`}
            >
              <Heart className={`h-4 w-4 ${onlyFavs || favs.length > 0 ? 'fill-rose-500 text-rose-500' : ''}`} />
              <span className="hidden sm:inline">Favoriler</span>
              {favs.length > 0 && <span className="tabular-nums">{favs.length}</span>}
            </button>

            <button
              onClick={() => setShowFilters((v) => !v)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                showFilters || extraCount > 0
                  ? 'border-amber-400/50 bg-amber-400/10 text-amber-300'
                  : 'border-slate-700 bg-slate-800/60 text-slate-200 hover:border-slate-600'}`}
              aria-expanded={showFilters}
              aria-label="Filtre"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Filtre</span>
              {extraCount > 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-amber-400 px-1 text-[10px] text-slate-950">{extraCount}</span>}
            </button>

            <label className="relative inline-flex h-9 items-center rounded-xl border border-slate-700 bg-slate-800/60 text-xs font-semibold text-slate-200">
              <ArrowUpDown className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-400" />
              <span className="sr-only">Sırala</span>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                className="h-full w-9 appearance-none bg-transparent pl-8 pr-2 text-transparent focus:outline-none sm:w-auto sm:text-slate-200"
              >
                {SORTS.map((s) => <option key={s.key} value={s.key} className="text-slate-900">{s.label}</option>)}
              </select>
            </label>

            {hasMappable && <div className="inline-flex h-9 rounded-xl border border-slate-700 bg-slate-800/60 p-0.5" role="tablist" aria-label="Görünüm">
              <ViewBtn active={view === 'list'} onClick={() => setView('list')} label="Liste"><LayoutGrid className="h-4 w-4" /></ViewBtn>
              <ViewBtn active={view === 'map'} onClick={() => setView('map')} label="Harita"><MapIcon className="h-4 w-4" /></ViewBtn>
            </div>}
          </div>

          {showFilters && (
            <div className="mt-2.5 grid grid-cols-1 gap-3 rounded-2xl border border-white/[0.06] bg-slate-900/80 p-3 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto] sm:items-end">
              <FilterFields filters={filters} onChange={setFilters} listings={listings} />
              <button onClick={() => setShowFilters(false)} className="btn-primary !py-2 !text-xs">
                {results.length} ilanı göster
              </button>
            </div>
          )}

          {activePills.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {activePills.map((p) => (
                <button key={p.key} onClick={p.clear} className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-400/20">
                  {p.label} <X className="h-3 w-3" />
                </button>
              ))}
              <button onClick={resetAll} className="px-1.5 text-[11px] font-semibold text-slate-400 underline-offset-2 hover:text-white hover:underline">
                Temizle
              </button>
            </div>
          )}
        </div>

        <div className="py-6">
          {onlyFavs && favs.length === 0 && (
            <div className="glass-card mb-6 flex items-center gap-3 p-4 text-sm text-slate-300">
              <Heart className="h-5 w-5 shrink-0 text-rose-400" /> Henüz favori ilanınız yok. İlan kartındaki kalbe basarak ekleyin.
            </div>
          )}
          {error && (
            <div className="glass-card mb-6 border-red-500/40 p-5 text-sm text-red-300">İlanlar yüklenemedi: {error}</div>
          )}

          {view === 'map' ? (
            <ListingsMap
              listings={results}
              onSelect={(l) => navigate({ name: 'listing', id: listingKey(l) })}
              focusListing={focusListing}
              height="min(72vh, 620px)"
            />
          ) : loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="overflow-hidden rounded-[22px] border border-white/[0.07] bg-slate-900 p-2">
                  <div className="skeleton aspect-[3/4] w-full rounded-2xl" />
                  <div className="space-y-2.5 px-2.5 pb-1.5 pt-3">
                    <div className="skeleton h-6 w-1/2 rounded" />
                    <div className="skeleton h-4 w-3/4 rounded" />
                    <div className="skeleton h-12 w-full rounded-xl" />
                    <div className="skeleton h-10 w-full rounded-xl" />
                  </div>
                </div>
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="glass-card flex flex-col items-center gap-3 p-10 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-xl border border-slate-700 bg-slate-800/40 text-slate-500">
                <Search className="h-6 w-6" />
              </span>
              <p className="text-sm text-slate-300">Bu kriterlere uygun ilan bulunamadı.</p>
              <div className="flex flex-wrap justify-center gap-2">
                {hasAnyFilter && <button onClick={resetAll} className="btn-ghost !py-2 !text-xs">Filtreleri temizle</button>}
                <a href={waFindHref} target="_blank" rel="noreferrer" className="btn-whatsapp !py-2 !text-xs">Benim için arsa bulun</a>
              </div>
            </div>
          ) : (
            <>
              <div className={splitMap ? 'grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,38%)]' : ''}>
                <div className={`grid gap-5 sm:grid-cols-2 ${splitMap ? '' : 'lg:grid-cols-3'}`}>
                  {results.slice(0, visible).map((l) => (
                    <ListingCard
                      key={l.id}
                      listing={l}
                      onFlyTo={handleFlyFromCard}
                      whatsappPhone={settings.whatsapp_phone}
                      onHover={splitMap ? setHoverId : undefined}
                      highlighted={splitMap && hoverId === l.id}
                    />
                  ))}
                </div>
                {splitMap && (
                  <div className="hidden lg:block">
                    <div className="sticky top-[132px]">
                      <ListingsMap
                        listings={results}
                        onSelect={(l) => navigate({ name: 'listing', id: listingKey(l) })}
                        highlightId={hoverId}
                        clickOpens
                        height="calc(100vh - 160px)"
                      />
                      <p className="mt-2 text-[11px] text-slate-500">İlanın üstüne gelin, haritada yeri parlasın. İşarete basınca ilan açılır.</p>
                    </div>
                  </div>
                )}
              </div>
              {visible < results.length && (
                <div className="mt-8 flex flex-col items-center gap-2">
                  <button onClick={() => setVisible((v) => v + PAGE_SIZE)} className="btn-ghost w-full sm:w-auto">
                    Daha fazla göster <ChevronDown className="h-4 w-4" />
                  </button>
                  <span className="text-xs text-slate-500">{Math.min(visible, results.length)} / {results.length} ilan</span>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ── ANAHTAR TESLİM — Mertyapı's core offer (ilanların altında: ziyaretçi önce ilanları görsün) */}
      <TurnkeySection
        listings={listings}
        whatsappPhone={settings.whatsapp_phone}
        onShowCalculator={() => document.getElementById('hesaplayici')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      />

      {/* ── Bölge rehberi (SEO sayfalarına bağlantı) ─────────────── */}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-5 max-w-2xl">
          <span className="section-eyebrow">BÖLGE REHBERİ</span>
          <h2 className="heading-2 mt-2">Karasu, Kocaali ve Kaynarca'yı tanıyın</h2>
          <p className="mt-1.5 text-sm text-slate-400">Her ilçenin öne çıkan yanlarını, arsa türlerini ve güncel ilanlarını tek sayfada okuyun.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {REGIONS.map((r) => {
            const count = listings.filter((l) => l.district.toLocaleLowerCase('tr') === r.district.toLocaleLowerCase('tr')).length;
            return (
              <a
                key={r.slug}
                href={r.path}
                onClick={(e) => {
                  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  navigate({ name: 'region', slug: r.slug });
                }}
                className="glass-card group flex flex-col gap-2 p-5 transition-colors hover:border-amber-500/40"
              >
                <span className="text-lg font-bold text-white">{r.district} satılık arsa</span>
                <span className="text-sm leading-relaxed text-slate-400">{r.summary}</span>
                <span className="mt-auto pt-2 text-sm font-semibold text-amber-400 group-hover:text-amber-300">
                  {count > 0 ? `${count} ilan · ` : ''}Bölge rehberini oku →
                </span>
              </a>
            );
          })}
        </div>
      </section>

      {/* ── "We'll find it for you" ──────────────────────────────── */}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl border border-amber-400/20 bg-gradient-to-br from-amber-500/[0.12] via-slate-900 to-slate-900 p-6 sm:p-8">
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-amber-400/10 blur-3xl" />
          <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl">
              <h2 className="text-xl font-bold text-white sm:text-2xl">Aradığınızı bulamadınız mı?</h2>
              <p className="mt-1.5 text-sm text-slate-300">
                Bütçenizi ve bölgenizi yazın, size uygun arsayı biz bulalım. Arsadan anahtar teslim eve kadar süreci birlikte planlayalım.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={waFindHref} target="_blank" rel="noreferrer" className="btn-whatsapp">WhatsApp'tan yazın</a>
              <a href={`tel:${settings.phone_tel}`} className="btn-ghost"><Phone className="h-4 w-4" /> {settings.phone_display}</a>
            </div>
          </div>
        </div>
      </section>

      {/* ── Calculator ───────────────────────────────────────────── */}
      <section id="hesaplayici" className="scroll-mt-16 mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="mb-6 max-w-2xl">
          <span className="section-eyebrow">YATIRIM ANALİZİ</span>
          <h2 className="heading-2 mt-2">İnşaat maliyetini hesaplayın</h2>
          <p className="mt-1.5 text-sm text-slate-400">Arsanıza yapmayı düşündüğünüz projenin tahmini yapım maliyetini görün.</p>
        </div>
        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <ConstructionCostCalculator whatsappPhone={settings.whatsapp_phone} />
          <div className="glass-card flex flex-col gap-4 p-6">
            <h3 className="text-lg font-bold text-white">Bilmeniz gerekenler</h3>
            <ul className="space-y-2.5 text-sm text-slate-300">
              {[
                'İmar ve parsel bilgileri ilan detayında tek kaynaktan gösterilir.',
                'Eksik veya doğrulanmamış bilgiler açıkça belirtilir.',
                'Ruhsat ve uygunluk durumunu resmi belgelerle teyit edin.',
                'Mesafeler koordinatlardan hesaplanan yaklaşık değerlerdir.',
              ].map((t) => (
                <li key={t} className="flex gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> {t}
                </li>
              ))}
            </ul>
            <p className="mt-auto rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 text-xs leading-relaxed text-amber-200/90">
              Hesaplamalar tahminidir; resmi ekspertiz, maliyet teklifi veya garanti edilmiş getiri değildir.
            </p>
          </div>
        </div>
      </section>

      </main>

      <Footer />

      <CompareTray listings={listings} />

      {/* ── Telefon: alt sekme çubuğu + Ara / WhatsApp ───────────── */}
      <div className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-3 z-40 flex flex-col gap-2 md:hidden">
        <a href={`tel:${settings.phone_tel}`} aria-label="Ara" className="grid h-12 w-12 place-items-center rounded-full border border-white/15 bg-slate-900/95 text-white shadow-xl backdrop-blur">
          <Phone className="h-5 w-5" />
        </a>
        <a href={waHref} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="grid h-12 w-12 place-items-center rounded-full bg-[#25D366] text-slate-950 shadow-xl">
          <MessageCircle className="h-6 w-6" />
        </a>
      </div>
      <nav aria-label="Hızlı geçiş" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-slate-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5">
          <TabBtn label="İlanlar" active={!onlyFavs && view === 'list'} onClick={() => { setOnlyFavs(false); setView('list'); scrollToResults(); }}><LayoutGrid className="h-5 w-5" /></TabBtn>
          {hasMappable && <TabBtn label="Harita" active={view === 'map'} onClick={() => { setView('map'); scrollToResults(); }}><MapIcon className="h-5 w-5" /></TabBtn>}
          <TabBtn label="Videolar" onClick={() => navigate({ name: 'videolar' })}><PlayCircle className="h-5 w-5" /></TabBtn>
          <TabBtn label="Hesapla" onClick={() => document.getElementById('hesaplayici')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}><Calculator className="h-5 w-5" /></TabBtn>
          <TabBtn label="Favoriler" active={onlyFavs} badge={favs.length} onClick={() => { setOnlyFavs(true); setView('list'); scrollToResults(); }}><Heart className="h-5 w-5" /></TabBtn>
        </div>
      </nav>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition ${
        active
          ? 'border-amber-400 bg-amber-400 text-slate-950'
          : 'border-slate-700 bg-slate-900/70 text-slate-200 hover:border-amber-400/50 hover:text-white'}`}
    >
      {children}
    </button>
  );
}

function TabBtn({ label, active = false, badge = 0, onClick, children }: { label: string; active?: boolean; badge?: number; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${active ? 'text-amber-400' : 'text-slate-400'}`}
    >
      {children}
      {label}
      {badge > 0 && (
        <span className="absolute left-1/2 top-1 ml-2 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] text-white">{badge}</span>
      )}
    </button>
  );
}

function ViewBtn({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      role="tab"
      aria-label={label}
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold transition ${
        active ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'}`}
    >
      {children}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

// Desktop-only spotlight: newest featured listing (or newest with a photo).
function HeroVisual({ listings, loading }: { listings: Listing[]; loading: boolean }) {
  const pick = listings.find((l) => l.is_featured && l.cover_image) ?? listings.find((l) => l.cover_image);
  const [imgError, setImgError] = useState(false);

  if (loading) {
    return <div className="skeleton aspect-[3/4] w-full rounded-3xl" />;
  }
  if (!pick?.cover_image || imgError) {
    return (
      <div className="grid aspect-[3/4] w-full place-items-center rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-800">
        <Building2 className="h-10 w-10 text-amber-400/50" />
      </div>
    );
  }
  return (
    <button
      onClick={() => navigate({ name: 'listing', id: listingKey(pick) })}
      className="group relative block aspect-[3/4] w-full overflow-hidden rounded-3xl border border-white/[0.08] text-left shadow-2xl"
    >
      <img src={optimizedImage(pick.cover_image, 828)} alt={pick.title} onError={() => setImgError(true)} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
      <div className="photo-fade" />
      <div className="absolute inset-x-5 bottom-5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-slate-950">
          <Sparkles className="h-3 w-3" /> Öne çıkan
        </span>
        <p className="mt-2 line-clamp-2 text-base font-bold text-white">{pick.title}</p>
        <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
          İlanı incele <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      </div>
    </button>
  );
}
