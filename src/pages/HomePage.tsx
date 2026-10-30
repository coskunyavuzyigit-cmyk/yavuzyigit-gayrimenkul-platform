import { useMemo, useState } from 'react';
import { Globe2, TrendingUp, Building2, Phone, ArrowRight, Sparkles, Brain, CheckCircle2 } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import FilterBar, { defaultFilters, type Filters } from '@/components/FilterBar';
import ListingCard from '@/components/ListingCard';
import GlobeMap from '@/components/GlobeMap';
import ConstructionCostCalculator from '@/components/ConstructionCostCalculator';
import SmartSearchBar from '@/components/SmartSearchBar';
import { useSiteSettings } from '@/lib/siteSettings';
import { MapPin } from 'lucide-react';
import { useListings } from '@/lib/router';
import { navigate } from '@/lib/router';
import type { Listing } from '@/lib/supabase';
import { formatTRY, hasValidCoordinates } from '@/lib/format';
import type { ScoredListing } from '@/lib/smartSearch';

export default function HomePage() {
  const { listings, loading, error } = useListings();
  const { settings } = useSiteSettings();
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [focusListing, setFocusListing] = useState<Listing | null>(null);
  const [searchResults, setSearchResults] = useState<ScoredListing[] | null>(null);
  const [searchResetKey, setSearchResetKey] = useState(0);

  const filtered = useMemo(() => {
    return listings.filter((l) => {
      if (filters.district && l.district !== filters.district) return false;
      if (filters.zoning && l.zoning_status !== filters.zoning) return false;
      if (filters.priceMin && l.price < filters.priceMin) return false;
      if (filters.priceMax && l.price >= filters.priceMax) return false;
      return true;
    });
  }, [listings, filters]);

  const stats = useMemo(() => {
    const rois = filtered
      .map((l) => Number(l.estimated_roi_percentage))
      .filter((n) => Number.isFinite(n) && n > 0);
    const avg = rois.length ? rois.reduce((a, b) => a + b, 0) / rois.length : null;
    return { total: listings.length, visible: filtered.length, avg };
  }, [listings.length, filtered]);

  const displayedListings = useMemo(() => {
    if (searchResults === null) return filtered;
    const filteredIds = new Set(filtered.map((l) => l.id));
    return searchResults.map((result) => result.listing).filter((l) => filteredIds.has(l.id));
  }, [filtered, searchResults]);

  const handleSelectFromGlobe = (l: Listing) => {
    navigate({ name: 'listing', id: l.id });
  };

  const handleFlyFromCard = (l: Listing) => {
    setFocusListing(l);
    document.getElementById('globe')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="min-h-screen">
      <Header route={{ name: 'home' }} />

      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(800px_400px_at_70%_0%,rgba(245,158,11,0.10),transparent),radial-gradient(600px_400px_at_10%_30%,rgba(16,185,129,0.08),transparent)]" />
        </div>
        <div className="mx-auto max-w-7xl px-4 pt-12 pb-8 sm:px-6 lg:px-8 lg:pt-20">
          <div className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center lg:gap-12">
            <div className="max-w-3xl animate-float-in">
              <span className="badge border-amber-500/40 bg-amber-500/10 text-amber-400">
                <Sparkles className="h-3 w-3" />
                Sakarya • Türkiye
              </span>
              <h1 className="heading-1 mt-4 text-2xl sm:text-4xl md:text-5xl">
                Geleceğin Yatırımı: <span className="text-gradient-gold">Değer Katan Arsa & Arazi Portföyü</span>
              </h1>
              <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base lg:text-lg">
                Karasu, Kocaali, Serdivan başta olmak üzere Sakarya'nın en stratejik arsa ve
                arazilerini 3D harita üzerinde keşfedin. İmar analizi, ROI simülasyonu ve sinematik
                uçuş ile yatırımınızı netleştirin.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a href={`tel:${settings.phone_tel}`} className="btn-primary">
                  <Phone className="h-4 w-4" />
                  {settings.phone_display}
                </a>
                <button
                  onClick={() => document.getElementById('portfoy')?.scrollIntoView({ behavior: 'smooth' })}
                  className="btn-ghost"
                >
                  Portföyü Keşfet
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Hero visual — uses first verified listing's cover image with branded fallback */}
            <div className="relative animate-float-in" style={{ animationDelay: '0.1s' }}>
              <HeroVisual listings={listings} loading={loading} />
            </div>
          </div>

          {/* AI Smart Search */}
          <div className="mt-10 animate-float-in" style={{ animationDelay: '0.15s' }}>
            <div className="mb-3 flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                <Brain className="h-3.5 w-3.5" />
                Yapay Zekâ ile Arsa Bul
              </span>
            </div>
            <SmartSearchBar listings={listings} onResults={setSearchResults} resetKey={searchResetKey} />
          </div>

          <div className="mt-8">
            <FilterBar
              filters={filters}
              onChange={setFilters}
              listings={listings}
              onReset={() => { setSearchResults(null); setSearchResetKey((key) => key + 1); }}
            />
          </div>
        </div>
      </section>

      {/* STATS BANNER */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="glass-card grid grid-cols-1 gap-4 p-6 sm:grid-cols-3">
          <StatBlock
            icon={<Building2 className="h-6 w-6" />}
            label="Aktif portföy"
            value={loading ? '—' : `${stats.total}`}
            sub="yayında ve doğrulanmış ilan"
          />
          <StatBlock
            icon={<MapPin className="h-6 w-6" />}
            label="Görüntülenen sonuç"
            value={loading ? '—' : `${displayedListings.length}`}
            sub={searchResults !== null || filters.district || filters.zoning || filters.priceMin || filters.priceMax ? 'arama/filtre sonucu' : 'tüm portföy'}
          />
          <StatBlock
            icon={<TrendingUp className="h-6 w-6" />}
            label="Ort. Yıllık Kâr Artışı"
            value={loading ? '—' : stats.avg == null ? '—' : `%${stats.avg.toFixed(1)}`}
            sub={stats.avg == null ? 'doğrulanmış veri yok' : 'filtre kapsamındaki ortalama'}
            accent
          />
        </div>
      </section>

      {/* GLOBE MAP */}
      <section id="globe" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <SectionHeader
          eyebrow="3D KEŞİF"
          title="Etkileşimli 3D Portföy Haritası"
          desc="CesiumJS ile dünya üzerinde tüm arsaları gerçek GPS koordinatlarında gezin. Pinlere tıklayarak ilan önizlemesini açın."
          icon={<Globe2 className="h-5 w-5" />}
        />
        <GlobeMap
          listings={displayedListings}
          onSelect={handleSelectFromGlobe}
          focusListing={focusListing}
          height="560px"
        />
      </section>

      {/* AI SEARCH RESULTS or FEATURED LISTINGS */}
      <section id="portfoy" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {searchResults !== null ? (
          <>
            <SectionHeader
              eyebrow="ARAMA SONUÇLARI"
              title="Uygun İlanlar"
              desc="Arama ve seçtiğiniz filtreler birlikte uygulanır."
              icon={<Brain className="h-5 w-5" />}
            />
            {displayedListings.length === 0 ? (
              <div className="glass-card flex flex-col items-center gap-3 p-10 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-xl border border-slate-700 bg-slate-800/40 text-slate-500">
                  <Brain className="h-6 w-6" />
                </span>
                <p className="text-sm text-slate-400">Arama ve filtrelerinize uyan doğrulanmış ilan bulunamadı.</p>
              </div>
            ) : (
              <>
                <p className="mb-4 text-sm text-slate-400">{displayedListings.length} ilan gösteriliyor.</p>
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {displayedListings.map((l) => <ListingCard key={l.id} listing={l} onFlyTo={handleFlyFromCard} whatsappPhone={settings.whatsapp_phone} />)}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <SectionHeader
              eyebrow="PORTFÖY"
              title="Portföy İlanları"
              desc="Yalnızca yönetim tarafından yayınlanmış ve doğrulanmış ilanlar gösterilir."
            />
            {error && (
              <div className="glass-card border-red-500/40 p-5 text-sm text-red-300">
                İlanlar yüklenemedi: {error}
              </div>
            )}
            {loading ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="overflow-hidden rounded-[22px] border border-white/[0.07] bg-slate-900 p-2">
                    <div className="skeleton aspect-[4/3] w-full rounded-2xl" />
                    <div className="space-y-3 px-2.5 pb-2 pt-4">
                      <div className="skeleton h-6 w-1/2 rounded" />
                      <div className="skeleton h-4 w-3/4 rounded" />
                      <div className="skeleton h-14 w-full rounded-xl" />
                      <div className="skeleton h-10 w-full rounded-xl" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="glass-card flex flex-col items-center gap-3 p-10 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-xl border border-slate-700 bg-slate-800/40 text-slate-500">
                  <Building2 className="h-6 w-6" />
                </span>
                <p className="text-sm text-slate-400">Bu filtrelere uygun doğrulanmış ilan bulunamadı.</p>
                <button
                  onClick={() => { setFilters(defaultFilters); setSearchResults(null); setSearchResetKey((key) => key + 1); }}
                  className="btn-ghost !py-2 !text-xs"
                >
                  Filtreleri Sıfırla
                </button>
              </div>
            ) : (
              <>
                <p className="mb-4 text-sm text-slate-400">{filtered.length} ilan gösteriliyor.</p>
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {filtered.map((l) => <ListingCard key={l.id} listing={l} onFlyTo={handleFlyFromCard} whatsappPhone={settings.whatsapp_phone} />)}
                </div>
              </>
            )}
          </>
        )}
      </section>

      {/* CONSTRUCTION COST CALCULATOR */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <SectionHeader
          eyebrow="YATIRIM ANALİZİ"
          title="İnşaat Maliyeti Hesaplayıcı"
          desc="Arsanıza yapmayı düşündüğünüz projenin tahmini yapım ve proje maliyetini hesaplayın."
        />
        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <ConstructionCostCalculator whatsappPhone={settings.whatsapp_phone} />
          <div className="glass-card flex flex-col justify-between p-6">
            <div>
              <h3 className="heading-2">Neden Sakarya?</h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-300">
                {[
                  'İlan detayındaki imar ve parsel bilgilerini aynı kaynaktan inceleyin.',
                  'Eksik veya doğrulanmamış alanlar özellikle belirtilir.',
                  'Uygunluk ve ruhsat durumunu resmi belgelerle teyit edin.',
                  'Mesafe bilgileri koordinatlardan hesaplanan yaklaşık değerlerdir.',
                ].map((t) => (
                  <li key={t} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-200">
              <strong>Tahmini simülasyon:</strong> Hesaplar resmi ekspertiz, maliyet teklifi veya garanti edilmiş yatırım getirisi değildir. Güncel ve doğrulanmış veri olmayan metrikler gösterilmez.
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}

function StatBlock({
  icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-slate-800 bg-slate-800/30 p-5">
      <span
        className={`grid h-12 w-12 place-items-center rounded-xl ${
          accent ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'
        }`}
      >
        {icon}
      </span>
      <div>
        <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
        <div className="stat-number">{value}</div>
        <div className="text-xs text-slate-500">{sub}</div>
      </div>
    </div>
  );
}

function SectionHeader({
  eyebrow,
  title,
  desc,
  icon,
}: {
  eyebrow: string;
  title: string;
  desc?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="mb-7 max-w-2xl">
      <div className="flex items-center gap-2">
        {icon && <span className="text-amber-500">{icon}</span>}
        <span className="section-eyebrow">{eyebrow}</span>
      </div>
      <h2 className="heading-2 mt-2">{title}</h2>
      {desc && <p className="mt-2 text-sm leading-relaxed text-slate-400">{desc}</p>}
    </div>
  );
}

// Hero visual: shows the first verified listing's cover image with a branded
// fallback if no image exists or it fails to load. Never leaves empty space.
function HeroVisual({ listings, loading }: { listings: Listing[]; loading: boolean }) {
  const firstWithImage = listings.find((l) => l.cover_image && l.cover_image.trim() !== '');
  const [imgError, setImgError] = useState(false);

  if (loading) {
    return (
      <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        <div className="skeleton h-full w-full" />
      </div>
    );
  }

  if (firstWithImage?.cover_image && !imgError) {
    return (
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-slate-800 shadow-2xl">
        <img
          src={firstWithImage.cover_image}
          alt={firstWithImage.title}
          className="h-full w-full object-cover"
          onError={() => setImgError(true)}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
        <div className="absolute bottom-4 left-4 right-4">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-slate-950/80 px-3 py-1.5 text-xs font-semibold text-amber-300 backdrop-blur-md">
            <MapPin className="h-3 w-3" />
            {firstWithImage.district} • {firstWithImage.neighborhood}
          </span>
          <p className="mt-2 text-sm font-bold text-white drop-shadow-lg">{firstWithImage.title}</p>
        </div>
      </div>
    );
  }

  // Branded fallback — no empty space, matches site aesthetic
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 shadow-2xl">
      <div className="absolute inset-0 bg-[radial-gradient(400px_300px_at_60%_40%,rgba(245,158,11,0.12),transparent),radial-gradient(300px_200px_at_20%_70%,rgba(16,185,129,0.08),transparent)]" />
      <div className="relative flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
          <Building2 className="h-8 w-8" />
        </span>
        <div>
          <p className="text-sm font-bold text-white">Sakarya Arsa Portföyü</p>
          <p className="mt-1 text-xs text-slate-400">Doğrulanmış ilanlar için aşağı kaydırın</p>
        </div>
      </div>
    </div>
  );
}
