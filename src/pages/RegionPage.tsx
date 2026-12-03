import { useMemo, type MouseEvent } from 'react';
import { ArrowRight, CheckCircle2, ChevronDown, MapPin, MessageCircle, Phone, ShieldCheck, Users } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import ListingCard from '@/components/ListingCard';
import { navigate, useListings } from '@/lib/router';
import { useSiteSettings } from '@/lib/siteSettings';
import { usePageTitle } from '@/lib/brand';
import { pricePerM2, whatsappUrl } from '@/lib/format';
import { REGIONS, regionBySlug, regionFaq, type RegionSlug } from '@/content/regions';
import { ANA_SITE } from '@/lib/anaSite';

// En az bu kadar fiyatlı ilan yoksa ortanca ₺/m² gösterilmez (tek ilan "bölge fiyatı" gibi görünmesin).
const MIN_FOR_MEDIAN = 4;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const tl = (n: number) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(n);

export default function RegionPage({ slug }: { slug: RegionSlug }) {
  const region = regionBySlug(slug) ?? REGIONS[0];
  usePageTitle(region.seoTitle);
  const { settings } = useSiteSettings();
  const { listings, loading } = useListings();

  const regionListings = useMemo(
    () => listings.filter((l) => l.district.toLocaleLowerCase('tr') === region.district.toLocaleLowerCase('tr')),
    [listings, region.district],
  );
  const medianPerM2 = useMemo(() => {
    const per = regionListings
      .filter((l) => l.price > 0 && l.area_m2 > 0)
      .map((l) => pricePerM2(l.price, l.area_m2))
      .filter((n) => Number.isFinite(n) && n > 0);
    return per.length >= MIN_FOR_MEDIAN ? median(per) : null;
  }, [regionListings]);

  const others = REGIONS.filter((r) => r.slug !== region.slug);
  const faq = regionFaq(region);
  const waHref = whatsappUrl(`Merhaba, ${region.district} bölgesinde arsa arıyorum.`, settings.whatsapp_phone);

  const go = (e: MouseEvent<HTMLAnchorElement>, s: RegionSlug) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate({ name: 'region', slug: s });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Header route={{ name: 'region', slug: region.slug }} />

      <main>
        {/* ── Başlık ─────────────────────────────────────────────── */}
        <section className="relative overflow-hidden border-b border-slate-800/80">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-amber-400/10 blur-3xl" />
          <div className="relative mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
            <nav aria-label="Konum" className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
              <a href="/" onClick={(e) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey) { e.preventDefault(); navigate({ name: 'home' }); } }} className="hover:text-amber-400">Ana sayfa</a>
              <span aria-hidden>›</span>
              <span className="text-slate-300">{region.district} satılık arsa</span>
            </nav>
            <span className="section-eyebrow inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> {region.eyebrow}</span>
            <h1 className="mt-3 max-w-3xl text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">{region.h1}</h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-300">{region.summary}</p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a href="#ilanlar" className="btn-primary">
                {loading ? 'İlanlar yükleniyor…' : regionListings.length > 0 ? `${regionListings.length} güncel ilanı gör` : 'İlanları gör'} <ArrowRight className="h-4 w-4" />
              </a>
              <a href={waHref} target="_blank" rel="noreferrer" className="btn-whatsapp"><MessageCircle className="h-4 w-4" /> WhatsApp'tan sorun</a>
            </div>

            {medianPerM2 && (
              <p className="mt-5 inline-flex flex-wrap items-center gap-x-2 rounded-xl border border-slate-700 bg-slate-900/60 px-3.5 py-2 text-sm text-slate-300">
                <span>Sitemizdeki {region.district} ilanlarında ortanca ilan fiyatı:</span>
                <strong className="tabular-nums text-white">{tl(medianPerM2)} ₺/m²</strong>
                <span className="text-xs text-slate-500">(ilan fiyatıdır, satış değeri değildir)</span>
              </p>
            )}
          </div>
        </section>

        {/* ── Tanıtım yazısı ─────────────────────────────────────── */}
        <section className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1.5fr_1fr] lg:px-8">
          <article className="space-y-4 text-[15px] leading-relaxed text-slate-300">
            <h2 className="heading-2">{region.district} bölgesini tanıyın</h2>
            {region.paragraphs.map((p) => <p key={p.slice(0, 32)}>{p}</p>)}
            {region.neighborhoods.length > 0 && (
              <p className="text-sm text-slate-400">
                Öne çıkan mahalleler: {region.neighborhoods.join(', ')}.
              </p>
            )}
          </article>

          <aside className="glass-card h-fit space-y-5 p-6">
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-[0.15em] text-slate-400">Bölgenin öne çıkanları</h3>
              <ul className="mt-3 space-y-2.5 text-sm text-slate-200">
                {region.highlights.map((h) => (
                  <li key={h} className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" /> {h}</li>
                ))}
              </ul>
            </div>
            <div className="border-t border-slate-800 pt-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.15em] text-slate-400"><Users className="h-4 w-4" /> Kimler için uygun?</h3>
              <p className="mt-2 text-sm text-slate-300">{region.suitableFor}</p>
            </div>
            <a
              href={`${ANA_SITE}/${region.slug}`}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900/60 p-3 text-sm font-semibold text-amber-400 hover:border-amber-500/40"
            >
              {region.district} ilanlarının tamamı ve rehberler ana sitemizde <ArrowRight className="h-4 w-4 shrink-0" />
            </a>
            <p className="flex gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-200/90">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              Bu yazı genel bir bölge rehberidir, yatırım tavsiyesi değildir. Parselin imar bilgisini belediyeden teyit edin.
            </p>
          </aside>
        </section>

        {/* ── İlanlar ────────────────────────────────────────────── */}
        <section id="ilanlar" className="mx-auto max-w-7xl scroll-mt-16 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="section-eyebrow">GÜNCEL İLANLAR</span>
              <h2 className="heading-2 mt-2">{region.district} satılık arsa ilanları</h2>
            </div>
            <a href="/#portfoy" onClick={(e) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey) { e.preventDefault(); navigate({ name: 'home' }); setTimeout(() => document.getElementById('portfoy')?.scrollIntoView({ behavior: 'smooth' }), 300); } }} className="text-sm font-semibold text-amber-400 hover:text-amber-300">
              Tüm bölgeler ve haritalı arama →
            </a>
          </div>
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => <div key={i} className="glass-card h-80 animate-pulse" />)}
            </div>
          ) : regionListings.length > 0 ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {regionListings.map((l) => <ListingCard key={l.id} listing={l} whatsappPhone={settings.whatsapp_phone} />)}
            </div>
          ) : (
            <div className="glass-card flex flex-col items-start gap-3 p-6 text-sm text-slate-300">
              <p>Şu anda {region.district} için yayında ilan yok. Bütçenizi yazın, portföye girmeden önce size haber verelim.</p>
              <a href={waHref} target="_blank" rel="noreferrer" className="btn-whatsapp"><MessageCircle className="h-4 w-4" /> WhatsApp'tan yazın</a>
            </div>
          )}
        </section>

        {/* ── Sık sorulanlar ─────────────────────────────────────── */}
        <section className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
          <h2 className="heading-2">Sık sorulan sorular</h2>
          <div className="mt-5 space-y-3">
            {faq.map((f) => (
              <details key={f.q} className="glass-card group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-white">
                  {f.q}
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-slate-300">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ── Diğer bölgeler + iletişim ──────────────────────────── */}
        <section className="mx-auto max-w-7xl px-4 pb-6 sm:px-6 lg:px-8">
          <h2 className="text-lg font-bold text-white">Diğer bölge rehberleri</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {others.map((r) => (
              <a key={r.slug} href={r.path} onClick={(e) => go(e, r.slug)} className="glass-card group block p-5 transition-colors hover:border-amber-500/40">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-white">{r.district} satılık arsa</span>
                  <ArrowRight className="h-4 w-4 text-amber-400 transition-transform group-hover:translate-x-0.5" />
                </div>
                <p className="mt-1.5 text-sm text-slate-400">{r.summary}</p>
              </a>
            ))}
          </div>

          <div className="mt-8 flex flex-col gap-4 rounded-3xl border border-amber-400/20 bg-gradient-to-br from-amber-500/[0.12] via-slate-900 to-slate-900 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div>
              <h2 className="text-xl font-bold text-white">{region.locative} arsa mı arıyorsunuz?</h2>
              <p className="mt-1 text-sm text-slate-300">Bütçenizi ve kullanım amacınızı yazın; uygun parselleri ada/parsel ve imar bilgisiyle paylaşalım.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={waHref} target="_blank" rel="noreferrer" className="btn-whatsapp">WhatsApp'tan yazın</a>
              <a href={`tel:${settings.phone_tel}`} className="btn-ghost"><Phone className="h-4 w-4" /> {settings.phone_display}</a>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
