import { useEffect, useMemo, useRef, useState } from 'react';
import SpecChips from '@/components/SpecChips';
import {
  ArrowLeft,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Share2,
  FileText,
  Calendar,
  MessageCircle,
  Download,
  Maximize,
  Layers,
  Ruler,
  Building2,
  Zap,
  Film,
  TrendingUp,
  Wallet,
  CheckCircle2,
  XCircle,
  ThumbsUp,
  Target,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import ParcelMap from '@/components/ParcelMap';
import AudioOverviewPlayer from '@/components/AudioOverviewPlayer';
import RoiCalculator from '@/components/RoiCalculator';
import { useListing, navigate } from '@/lib/router';
import { useSiteSettings } from '@/lib/siteSettings';
import { generateListingPdfReport } from '@/lib/pdfReport';
import {
  formatTRY,
  formatM2,
  pricePerM2,
  formatNumber,
  whatsappUrl,
  listingWhatsAppMessage,
  hasValidCoordinates,
  normalizeZoningCoefficient,
  CONTACT_PERSON,
} from '@/lib/format';
import type { Listing } from '@/lib/supabase';
import ShareListingModal from '@/components/ShareListingModal';
import { INFRA_OPTIONS, INFRA_LABELS, type InfraKey } from '@/lib/descriptionParser';
import { usePageTitle } from '@/lib/brand';
import { listingSeoTitle } from '@/lib/seoText';

function ACTIVE_INFRA_BADGES(infra: Listing['infrastructure']): { key: InfraKey; label: string }[] {
  if (!infra) return [];
  return INFRA_OPTIONS
    .filter((k) => !!infra[k])
    .map((k) => ({ key: k, label: INFRA_LABELS[k] }));
}

function ACTIVE_INFRA_LABELS(infra: Listing['infrastructure']): string[] {
  return ACTIVE_INFRA_BADGES(infra).map((b) => b.label);
}

type Tab = 'imar' | 'altyapi' | 'swot' | 'konum';

export default function ListingDetailPage({ id }: { id: string }) {
  const { listing, loading, error } = useListing(id);
  usePageTitle(listing ? listingSeoTitle(listing) : null);
  const { settings } = useSiteSettings();
  const [tab, setTab] = useState<Tab>('imar');
  const [showAppt, setShowAppt] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [showShareModal, setShowShareModal] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen">
        <Header route={{ name: 'listing', id }} />
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="glass-card overflow-hidden">
            <div className="skeleton h-72 w-full" />
            <div className="space-y-3 p-6">
              <div className="skeleton h-6 w-2/3 rounded" />
              <div className="skeleton h-4 w-1/2 rounded" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !listing) {
    return (
      <div className="min-h-screen">
        <Header route={{ name: 'listing', id }} />
        <div className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6 lg:px-8">
          <h1 className="heading-2">İlan bulunamadı</h1>
          <p className="mt-3 text-slate-400">
            {error ? `Hata: ${error}` : 'Aradığınız ilan kaldırılmış veya hiç var olmamış olabilir.'}
          </p>
          <button onClick={() => navigate({ name: 'home' })} className="btn-primary mt-6">
            <ArrowLeft className="h-4 w-4" />
            Anasayfaya Dön
          </button>
        </div>
      </div>
    );
  }

  const ppm2 = pricePerM2(listing.price, listing.area_m2);
  const waMessage = listingWhatsAppMessage(listing.title, listing.ada, listing.parsel);
  const waPhone = settings.whatsapp_phone;

  const infraSummary = describeInfraSummary(listing);
  const distanceSummary = describeDistanceSummary(listing);
  const tapuStatus = listing.zoning_status ?? 'Belirtilmemiş';
  const distanceWarning = checkDistanceMismatch(listing);
  const hasRuhsatClaim = !!(listing.description ?? '').match(/ruhsat|proje\s+hazır|hemen\s+inşaata/i);
  const ruhsatStatus = hasRuhsatClaim ? 'Açıklamada belirtilmiş (doğrulanmamış)' : 'Belirtilmemiş';
  // Kapak fotoğrafı + diğer fotoğraflar (ana sitede kapak galeriden ayrı tutulur;
  // yalnız galeriyi göstermek tek fotoğraflı ilanları fotoğrafsız bırakıyordu).
  const gallery: string[] = [...new Set(
    [listing.price_card_image, listing.cover_image, ...(Array.isArray(listing.gallery_images) ? listing.gallery_images : [])]
      .filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u.trim())),
  )];
  const videos: string[] = Array.isArray(listing.gallery_videos) ? listing.gallery_videos.filter((src) => /^https?:\/\//i.test(src.trim())) : [];
  const activeImage = gallery[galleryIndex] ?? gallery[0] ?? null;

  return (
    <div className="min-h-screen pb-24 md:pb-0">
      <Header route={{ name: 'listing', id }} />

      {/* TOP HEADER BAR */}
      <section className="border-b border-slate-800 bg-slate-950/60">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <button
            onClick={() => navigate({ name: 'home' })}
            className="mb-4 inline-flex items-center gap-2 text-sm text-slate-400 transition-colors hover:text-amber-400"
          >
            <ArrowLeft className="h-4 w-4" />
            Portföye Dön
          </button>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge border-amber-500/40 bg-amber-500/10 text-amber-400">
                  <MapPin className="h-3 w-3" />
                  {listing.district} • {listing.neighborhood}
                </span>
                <span className="badge border-slate-700 bg-slate-800/60 text-slate-300">
                  Ada {listing.ada ?? '-'} / Parsel {listing.parsel ?? '-'}
                </span>
                <span className="badge border-slate-700 bg-slate-800/60 text-slate-300">
                  {describeZoningPlain(listing)}
                </span>
              </div>
              <h1 className="heading-1 mt-3 !text-xl sm:!text-3xl md:!text-4xl">{listing.title}</h1>
              <SpecChips listing={listing} className="mt-2.5" />
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Maximize className="h-4 w-4 text-amber-500" />
                  {formatM2(listing.area_m2)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-bold text-sky-200">
                  <Layers className="h-3.5 w-3.5" />
                  {formatTRY(ppm2)}/m² Birim Fiyat
                </span>
                {listing.estimated_roi_percentage != null && Number(listing.estimated_roi_percentage) > 0 && (
                  <span className="flex items-center gap-1.5 text-emerald-400">
                    <TrendingUp className="h-4 w-4" />
                    %{listing.estimated_roi_percentage} Tahmini getiri
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-col items-start gap-3 lg:items-end">
              <div className="text-3xl font-extrabold text-gradient-gold sm:text-4xl">
                {formatTRY(listing.price)}
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={whatsappUrl(waMessage, waPhone)} target="_blank" rel="noreferrer" className="btn-whatsapp !py-2.5 !text-sm">
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp
                </a>
                <button onClick={() => setShowAppt(true)} className="btn-primary !py-2.5 !text-sm">
                  <Calendar className="h-4 w-4" />
                  Randevu Al
                </button>
                <button onClick={() => setShowShareModal(true)} className="btn-ghost !py-2.5 !text-sm" type="button">
                  <Share2 className="h-4 w-4" />
                  Paylaş
                </button>
                <button onClick={() => { void generateListingPdfReport(listing, settings); }} className="btn-ghost !py-2.5 !text-sm" type="button">
                  <Download className="h-4 w-4" />
                  PDF Yatırım Raporu İndir
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* QUICK HIGHLIGHTS SUMMARY */}
      <section className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
        <div className="glass-card grid grid-cols-2 gap-2 p-3 sm:gap-3 sm:p-4 lg:grid-cols-4">
          <QuickHighlight icon={<FileText className="h-4 w-4" />} label="Tapu / İmar Durumu" value={tapuStatus} />
          <QuickHighlight icon={<Zap className="h-4 w-4" />} label="Altyapı" value={infraSummary} />
          <QuickHighlight icon={<MapPin className="h-4 w-4" />} label="Denize/Merkeze Mesafe" value={distanceSummary} />
          <QuickHighlight icon={<CheckCircle2 className="h-4 w-4" />} label="Ruhsat / Proje" value={ruhsatStatus} />
        </div>
      </section>

      {/* DATA CONSISTENCY WARNING */}
      {distanceWarning && (
        <section className="mx-auto max-w-7xl px-4 py-2 sm:px-6 lg:px-8">
          <div className="glass-card flex items-start gap-3 border-amber-500/40 p-4 text-sm text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong>Veri tutarsızlığı:</strong> {distanceWarning}
            </div>
          </div>
        </section>
      )}

      {/* GALLERY */}
      {gallery.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-gradient-to-br from-slate-800 to-slate-900">
            <img src={activeImage ?? gallery[0]} alt={`${listing.title} — ${galleryIndex + 1}. görsel`} className={`h-64 w-full sm:h-[28rem] ${(activeImage ?? gallery[0]) === listing.price_card_image ? 'object-contain' : 'object-cover'}`} onError={(e) => { e.currentTarget.style.opacity = '0'; }} />
            {gallery.length > 1 && <>
              <button type="button" aria-label="Önceki görsel" onClick={() => setGalleryIndex((i) => (i - 1 + gallery.length) % gallery.length)} className="absolute left-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950"><ChevronLeft className="h-5 w-5" /></button>
              <button type="button" aria-label="Sonraki görsel" onClick={() => setGalleryIndex((i) => (i + 1) % gallery.length)} className="absolute right-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-slate-950/75 text-white hover:bg-slate-950"><ChevronRight className="h-5 w-5" /></button>
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-slate-950/80 px-3 py-1 text-xs text-white">{galleryIndex + 1} / {gallery.length}</div>
            </>}
          </div>
          {gallery.length > 1 && <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {gallery.map((img, i) => <button type="button" key={`${img}-${i}`} onClick={() => setGalleryIndex(i)} aria-label={`${i + 1}. görseli aç`} className={`h-16 w-24 shrink-0 overflow-hidden rounded-lg border-2 ${i === galleryIndex ? 'border-amber-400' : 'border-slate-800'}`}><img src={img} alt="" className="h-full w-full object-cover" /></button>)}
          </div>}
        </section>
      )}

      {/* VIDEO GALLERY */}
      {videos.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-2 sm:px-6 lg:px-8">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            <Film className="h-3.5 w-3.5 text-amber-500" />
            Video Tur
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {videos.map((src, i) => <VideoItem key={`${src}-${i}`} src={src} poster={gallery[0]} />)}
          </div>
        </section>
      )}

      {/* AUDIO OVERVIEW PLAYER */}
      {(listing.audio_narration_url ?? '').trim() !== '' && (
        <section className="mx-auto max-w-7xl px-4 pb-2 pt-4 sm:px-6 lg:px-8">
          <AudioOverviewPlayer src={listing.audio_narration_url as string} title={`${listing.district} • ${listing.neighborhood}`} />
        </section>
      )}

      {/* FLY-TO */}
      <section className="mx-auto max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
        {hasValidCoordinates(listing.latitude, listing.longitude) ? (
          <>
            <ParcelMap listing={listing} height="480px" />
            {!listing.parcel_geometry_verified && (
              <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Parsel sınırı verisi eklenmedi. Haritada parsel sınırı gösterilmiyor. TKGM/Kadastro'dan alınan KML veya GeoJSON dosyası yönetim panelinden yüklendiğinde gerçek sınır kırmızı poligon olarak görünecektir.
              </div>
            )}
          </>
        ) : (
          <div className="glass-card flex min-h-40 items-center justify-center p-6 text-center text-sm text-slate-400">Bu ilan için geçerli konum bilgisi girilmemiş; harita ve uçuş kullanılamıyor.</div>
        )}
      </section>

      {/* TABS */}
      <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="glass-card overflow-hidden">
          <div className="flex flex-wrap gap-1 border-b border-slate-800 p-2">
            <TabButton active={tab === 'imar'} onClick={() => setTab('imar')} icon={<FileText className="h-4 w-4" />}>
              İmar & Tapu
            </TabButton>
            <TabButton active={tab === 'altyapi'} onClick={() => setTab('altyapi')} icon={<Zap className="h-4 w-4" />}>
              Altyapı & Kadastro
            </TabButton>
            <TabButton active={tab === 'swot'} onClick={() => setTab('swot')} icon={<Target className="h-4 w-4" />}>
              SWOT Analizi
            </TabButton>
            <TabButton active={tab === 'konum'} onClick={() => setTab('konum')} icon={<MapPin className="h-4 w-4" />}>
              Konum & Mesafeler
            </TabButton>
          </div>

          <div className="p-4 sm:p-6">
            {tab === 'imar' && <ImarTab listing={listing} />}
            {tab === 'altyapi' && <AltyapiTab listing={listing} />}
            {tab === 'swot' && <SwotTab listing={listing} />}
            {tab === 'konum' && <KonumTab listing={listing} />}
          </div>
        </div>
      </section>

      {/* DESCRIPTION */}
      {listing.description && (
        <section className="mx-auto max-w-7xl px-4 py-2 sm:px-6 lg:px-8">
          <div className="glass-card p-4 sm:p-6">
            <h3 className="heading-2 !text-lg sm:!text-xl">Açıklama</h3>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-300">
              {listing.description}
            </p>
          </div>
        </section>
      )}

      {/* ROI SIMULATOR */}
      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="mb-6">
          <span className="section-eyebrow">YATIRIM SİMÜLATÖRÜ</span>
          <h2 className="heading-2 mt-2">Canlı ROI & Yatırım Simülatörü</h2>
          <p className="mt-2 text-sm text-slate-400">
            Bu ilana özel alış fiyatı, yapı alanı (en fazla 250 m²), birim maliyet ve hedef satış değerlerini ayarlayarak net kâr ve ROI hesaplayın.
          </p>
          <p className="mt-1 text-xs text-amber-300/70">
            Tahmini simülasyon: Hesap resmi ekspertiz veya garanti edilmiş yatırım getirisi değildir. Doğrulanmamış imar/maliyet değerleri kesin veri gibi kullanılmaz.
          </p>
        </div>
        <RoiCalculator defaultPrice={Number(listing.price) || 10_000_000} />
      </section>

      <Footer />

      {/* STICKY MOBILE CTA */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800 bg-slate-950/95 p-3 backdrop-blur-xl md:hidden">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Fiyat</div>
            <div className="text-lg font-extrabold text-amber-400">{formatTRY(listing.price)}</div>
          </div>
          <a
            href={whatsappUrl(waMessage, waPhone)}
            target="_blank"
            rel="noreferrer"
            className="btn-whatsapp flex-1"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp ile Bilgi & Konum Al
          </a>
        </div>
      </div>

      {showAppt && <AppointmentModal listing={listing} whatsappPhone={waPhone} phoneDisplay={settings.phone_display} phoneTel={settings.phone_tel} onClose={() => setShowAppt(false)} />}
      {showShareModal && <ShareListingModal listing={listing} brandName={CONTACT_PERSON} phoneDisplay={settings.phone_display} onClose={() => setShowShareModal(false)} />}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
        active ? 'bg-amber-500/10 text-amber-400' : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function ImarTab({ listing }: { listing: Listing }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <InfoRow icon={<FileText className="h-4 w-4" />} label="İmar Durumu" value={listing.zoning_status ?? '-'} />
      <InfoRow icon={<MapPin className="h-4 w-4" />} label="Ada / Parsel" value={`${listing.ada ?? '-'} / ${listing.parsel ?? '-'}`} />
      <InfoRow
        icon={<Building2 className="h-4 w-4" />}
        label="KAKS / Emsal (Toplam İnşaat Hakkı)"
        value={(() => { const k = normalizeZoningCoefficient(listing.kaks_emsal); return k != null ? `${formatNumber(k, 2)} — ${describeKaksPlain(listing)}` : 'Belirtilmemiş'; })()}
      />
      <InfoRow
        icon={<Layers className="h-4 w-4" />}
        label="TAKS (Taban Oturumu)"
        value={(() => { const t = normalizeZoningCoefficient(listing.taks); return t != null ? `${formatNumber(t, 2)} — ${describeTaksPlain(listing)}` : 'Belirtilmemiş'; })()}
      />
      <InfoRow icon={<Ruler className="h-4 w-4" />} label="Gabari" value={listing.gabari ?? '-'} />
      <InfoRow icon={<Maximize className="h-4 w-4" />} label="Alan" value={formatM2(listing.area_m2)} />
      <InfoRow icon={<FileText className="h-4 w-4" />} label="Tapu Tipi" value={listing.ada && listing.parsel ? 'Müstakil Parsel' : 'Belirtilmemiş'} />
      <InfoRow
        icon={<TrendingUp className="h-4 w-4" />}
        label="Tahmini Kâr Artışı"
        value={listing.estimated_roi_percentage != null && Number(listing.estimated_roi_percentage) > 0 ? `%${listing.estimated_roi_percentage}` : 'Belirtilmemiş'}
        accent
      />
    </div>
  );
}

function AltyapiTab({ listing }: { listing: Listing }) {
  const infra = listing.infrastructure ?? {};
  const activeBadges = ACTIVE_INFRA_BADGES(infra);
  if (activeBadges.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-800/30 p-6 text-center text-sm text-slate-400">
        Bu ilan için altyapı bilgisi seçilmemiş.
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {activeBadges.map((b) => (
        <span
          key={b.key}
          className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {b.label}
        </span>
      ))}
    </div>
  );
}

function SwotTab({ listing }: { listing: Listing }) {
  const strengths = useMemo(() => {
    const arr: string[] = [];
    const infra = listing.infrastructure ?? {};
    if (infra.road) arr.push('Yolu açık / kadastro yolu erişimi');
    if (infra.electricity) arr.push('Şebeke elektriği mevcut');
    if (infra.water) arr.push('Şebeke suyu mevcut');
    if (infra.gas) arr.push('Doğalgaz hattı mevcut');
    if (infra.sewerage) arr.push('Kanalizasyon altyapısı');
    if (infra.fenced) arr.push('Tel örgü/çit ile çevrili');
    if (infra.single_parcel) arr.push('Müstakil parsel — tek tapu');
    if (infra.soil_study) arr.push('Zemin etüdü yapılmış');
    if (listing.zoning_status) arr.push(`${listing.zoning_status} imar durumu`);
    if (listing.estimated_roi_percentage && Number(listing.estimated_roi_percentage) > 15)
      arr.push(`Yüksek tahmini ROI (%${listing.estimated_roi_percentage})`);
    if (arr.length === 0) arr.push('Stratejik konum');
    return arr;
  }, [listing]);
  const opportunities = useMemo(() => {
    const arr: string[] = [];
    if (listing.district === 'Karasu') arr.push('Kuzey Marmara Otoyolu etkisiyle değer artışı');
    if (listing.district === 'Serdivan') arr.push('Şehir merkezinde ticari geliştirme potansiyeli');
    if (listing.zoning_status?.toLowerCase().includes('turizm')) arr.push('Turizm konaklama geliştirme imkanı');
    arr.push(`${formatM2(listing.area_m2)} alan ile ölçeklenebilir proje`);
    return arr.slice(0, 4);
  }, [listing]);
  const risks = ['Bölgesel piyasa dalgalanmaları', 'İmar planı değişiklikleri', 'İnşaat maliyet artışı'];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SwotCard
        title="Güçlü Yönler"
        icon={<ThumbsUp className="h-5 w-5" />}
        tone="success"
        items={strengths}
      />
      <SwotCard
        title="Yatırım Fırsatları"
        icon={<Target className="h-5 w-5" />}
        tone="amber"
        items={opportunities}
      />
      <SwotCard
        title="Riskler & Dikkat"
        icon={<AlertTriangle className="h-5 w-5" />}
        tone="error"
        items={risks}
      />
      <div className="rounded-xl border border-slate-800 bg-slate-800/40 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Wallet className="h-4 w-4 text-amber-500" />
          Yatırım Özeti
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-300">
          {listing.title}, {listing.district} bölgesinde {formatM2(listing.area_m2)} alanıyla
          {' '}{listing.zoning_status ?? 'imar bilgisi belirtilmemiş'} statüsünde sunulmaktadır. {listing.estimated_roi_percentage != null && Number(listing.estimated_roi_percentage) > 0 ? `Tahmini getiri %${listing.estimated_roi_percentage} olarak girilmiştir.` : 'Getiri bilgisi girilmemiştir.'} Detaylı fizibilite için ekibimizle iletişime geçin.
        </p>
      </div>
    </div>
  );
}

function SwotCard({
  title,
  icon,
  items,
  tone,
}: {
  title: string;
  icon: React.ReactNode;
  items: string[];
  tone: 'success' | 'amber' | 'error';
}) {
  const border =
    tone === 'success' ? 'border-emerald-500/30 bg-emerald-500/5' : tone === 'amber' ? 'border-amber-500/30 bg-amber-500/5' : 'border-red-500/30 bg-red-500/5';
  const text =
    tone === 'success' ? 'text-emerald-400' : tone === 'amber' ? 'text-amber-400' : 'text-red-400';
  return (
    <div className={`rounded-xl border p-5 ${border}`}>
      <div className={`flex items-center gap-2 text-sm font-semibold ${text}`}>
        {icon}
        {title}
      </div>
      <ul className="mt-3 space-y-2 text-sm text-slate-300">
        {items.map((t) => (
          <li key={t} className="flex gap-2">
            <span className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${tone === 'error' ? 'bg-red-500' : tone === 'amber' ? 'bg-amber-500' : 'bg-emerald-500'}`} />
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function KonumTab({ listing }: { listing: Listing }) {
  const pois = [
    { name: 'Kuzey Marmara Otoyolu', lat: 41.0733, lon: 30.6167 },
    { name: 'Sabiha Gökçen Havalimanı', lat: 40.8986, lon: 29.3092 },
    { name: 'Karasu Plajı', lat: 41.0958, lon: 30.6933 },
    { name: 'Sakarya Şehir Merkezi', lat: 40.7801, lon: 30.4033 },
  ];
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  if (!hasValidCoordinates(listing.latitude, listing.longitude)) {
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <InfoRow icon={<MapPin className="h-4 w-4" />} label="İlçe" value={listing.district || '-'} />
        <InfoRow icon={<MapPin className="h-4 w-4" />} label="Mahalle" value={listing.neighborhood || '-'} />
        {listing.sea_distance && <InfoRow icon={<MapPin className="h-4 w-4" />} label="Denize uzaklık" value={listing.sea_distance} />}
        <InfoRow icon={<MapPin className="h-4 w-4" />} label="GPS Koordinatı" value="Belirtilmemiş" />
      </div>
    );
  }
  const distances = pois.map((p) => {
    const dLat = toRad(p.lat - listing.latitude);
    const dLon = toRad(p.lon - listing.longitude);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(listing.latitude)) * Math.cos(toRad(p.lat)) * Math.sin(dLon / 2) ** 2;
    return { ...p, km: 2 * R * Math.asin(Math.sqrt(a)) };
  });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <InfoRow icon={<MapPin className="h-4 w-4" />} label="İlçe" value={listing.district} />
      <InfoRow icon={<MapPin className="h-4 w-4" />} label="Mahalle" value={listing.neighborhood} />
      <InfoRow
        icon={<MapPin className="h-4 w-4" />}
        label="GPS Koordinatı"
        value={`${listing.latitude.toFixed(6)}, ${listing.longitude.toFixed(6)}`}
      />
      <div className="sm:col-span-2">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Önemli Noktalara Mesafe
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {distances.map((d) => (
            <li
              key={d.name}
              className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-800/40 px-4 py-3 text-sm"
            >
              <span className="text-slate-300">{d.name}</span>
              <span className="font-bold text-amber-400">{d.km.toFixed(1)} km</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function InfoRow({
  icon,
  label,
  value,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-800/40 px-4 py-3">
      <span className="flex items-center gap-2 text-sm text-slate-300">
        <span className="text-amber-500">{icon}</span>
        {label}
      </span>
      <span className={`text-sm font-semibold ${accent ? 'text-emerald-400' : 'text-white'}`}>{value}</span>
    </div>
  );
}

function AppointmentModal({ listing, onClose, whatsappPhone, phoneDisplay, phoneTel }: { listing: Listing; onClose: () => void; whatsappPhone: string; phoneDisplay: string; phoneTel: string }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [date, setDate] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const today = new Date().toISOString().split('T')[0];
  const [dateError, setDateError] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !phone || !date) return;
    if (date < today) {
      setDateError('Geçmiş bir tarih seçilemez.');
      return;
    }
    setDateError('');
    const msg = `Merhaba Coşkun Bey, ${listing.title} (Ada: ${listing.ada ?? '-'}, Parsel: ${listing.parsel ?? '-'}) ilanı için ${date} tarihinde randevu talep ediyorum. İsim: ${name}, Telefon: ${phone}.`;
    window.open(whatsappUrl(msg, whatsappPhone), '_blank');
    setSubmitted(true);
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="glass-card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold text-white">Randevu Talebi</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <XCircle className="h-5 w-5" />
          </button>
        </div>
        {submitted ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-emerald-300">
            Talebiniz WhatsApp üzerinden iletildi. En kısa sürede dönüş yapacağız.
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Ad Soyad</label>
              <input className="input-field mt-1" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Adınız Soyadınız" />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Telefon</label>
              <input className="input-field mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder="+90 5xx xxx xx xx" />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-400">Tarih</label>
              <input type="date" min={today} className="input-field mt-1" value={date} onChange={(e) => { setDate(e.target.value); setDateError(''); }} required />
              {dateError && <p className="mt-1 text-xs text-red-400">{dateError}</p>}
            </div>
            <button type="submit" className="btn-primary w-full">
              <MessageCircle className="h-4 w-4" />
              WhatsApp ile Gönder
            </button>
          </form>
        )}
        <div className="mt-4 text-center text-xs text-slate-500">
          veya arayın: <a href={`tel:${phoneTel}`} className="text-amber-400">{phoneDisplay}</a>
        </div>
      </div>
    </div>
  );
}

// Instagram / YouTube / Vimeo bağlantıları düz <video> ile oynamaz; gömülü oynatıcıya çevrilir.
function videoEmbed(src: string): string | null {
  const ig = /instagram\.com\/(reels?|p)\/([A-Za-z0-9_-]{5,})/.exec(src);
  if (ig) return `https://www.instagram.com/${ig[1] === 'p' ? 'p' : 'reel'}/${ig[2]}/embed`;
  const yt = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/.exec(src);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}`;
  const vm = /vimeo\.com\/(?:video\/)?(\d+)/.exec(src);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return null;
}

function VideoItem({ src, poster }: { src: string; poster?: string }) {
  const embed = videoEmbed(src);
  if (embed) {
    const tall = embed.includes('instagram.com');
    return (
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-white">
        <iframe
          src={embed}
          title="İlan videosu"
          loading="lazy"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          className={`w-full border-0 ${tall ? 'aspect-[9/16] max-h-[80vh]' : 'aspect-video'}`}
        />
        {tall && (
          <a href={src} target="_blank" rel="noreferrer" className="block bg-slate-900 py-2 text-center text-xs text-amber-400 underline">
            Videoyu Instagram'da aç
          </a>
        )}
      </div>
    );
  }
  return <FileVideoItem src={src} poster={poster} />;
}

function FileVideoItem({ src, poster }: { src: string; poster?: string }) {
  const [error, setError] = useState(false);
  const [bufferingTooLong, setBufferingTooLong] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (error) return;
    const v = videoRef.current;
    if (!v) return;
    let timer: number | undefined;
    const onWaiting = () => {
      setBufferingTooLong(false);
      timer = window.setTimeout(() => setBufferingTooLong(true), 8_000);
    };
    const onPlaying = () => {
      if (timer) window.clearTimeout(timer);
      setBufferingTooLong(false);
    };
    v.addEventListener('waiting', onWaiting);
    v.addEventListener('playing', onPlaying);
    return () => {
      if (timer) window.clearTimeout(timer);
      v.removeEventListener('waiting', onWaiting);
      v.removeEventListener('playing', onPlaying);
    };
  }, [error]);

  if (error) {
    return (
      <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900 text-slate-400">
        <span className="text-sm">Video yüklenemedi.</span>
        <a href={src} target="_blank" rel="noreferrer" className="text-amber-400 underline text-xs">Yeni sekmede aç</a>
        <button type="button" onClick={() => setError(false)} className="btn-ghost !py-2 !text-xs">Tekrar dene</button>
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
      <video
        ref={videoRef}
        src={src}
        controls
        playsInline
        preload="metadata"
        poster={poster}
        onError={() => setError(true)}
        className="aspect-video h-full w-full object-cover"
      />
      {bufferingTooLong && (
        <div className="absolute inset-0 grid place-items-center bg-slate-950/70 text-center text-slate-300">
          <div className="flex flex-col items-center gap-2 px-4">
            <Loader2 className="h-6 w-6 animate-spin text-amber-500" />
            <span className="text-xs">Video hazırlanıyor…</span>
            <a href={src} target="_blank" rel="noreferrer" className="text-amber-400 underline text-xs">Yeni sekmede aç</a>
          </div>
        </div>
      )}
    </div>
  );
}

function QuickHighlight({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-800/40 px-3 py-3">
      <span className="mt-0.5 shrink-0 text-amber-500">{icon}</span>
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
        <div className="mt-0.5 text-sm font-semibold text-white line-clamp-2">{value}</div>
      </div>
    </div>
  );
}

function describeKaksPlain(l: Listing): string {
  const kaks = normalizeZoningCoefficient(l.kaks_emsal);
  if (kaks == null) return 'Belirtilmemiş';
  const totalArea = kaks * Number(l.area_m2 ?? 0);
  if (totalArea > 0) {
    return `≈ ${formatM2(Math.round(totalArea))} toplam inşaat hakkı`;
  }
  return `${kaks.toFixed(2)} kat derinlik`;
}

function describeTaksPlain(l: Listing): string {
  const taks = normalizeZoningCoefficient(l.taks);
  if (taks == null) return 'Belirtilmemiş';
  const footprint = taks * Number(l.area_m2 ?? 0);
  if (footprint > 0) {
    return `≈ ${formatM2(Math.round(footprint))} taban oturumu`;
  }
  return `%${Math.round(taks * 100)} kaplama`;
}

function describeZoningPlain(l: Listing): string {
  const parts: string[] = [];
  const zs = (l.zoning_status ?? '').trim();
  const zLower = zs.toLowerCase();
  let label = zs;
  if (zLower.includes('konut')) label = 'Konut İmarlı';
  else if (zLower.includes('turizm') || zLower.includes('konaklama')) label = 'Turizm İmarlı';
  else if (zLower.includes('ticari')) label = 'Ticari İmarlı';
  else if (zLower.includes('sanayi')) label = 'Sanayi İmarlı';
  else if (zLower.includes('tarım')) label = 'Tarım Alanı';
  if (label) parts.push(label);
  const gabari = (l.gabari ?? '').trim();
  if (gabari) {
    const katMatch = gabari.match(/(\d+)\s*kat/i);
    if (katMatch) {
      const floors = parseInt(katMatch[1], 10);
      const isKonut = zLower.includes('konut') || zLower.includes('villa');
      parts.push(`${floors} Kat ${isKonut ? 'Villa' : 'Bina'} İzni`);
    }
  }
  const taksNorm = normalizeZoningCoefficient(l.taks);
  if (taksNorm != null && taksNorm > 0) {
    const footprint = taksNorm * Number(l.area_m2 ?? 0);
    if (footprint > 0) parts.push(`${formatM2(Math.round(footprint))} Taban Oturumu`);
  }
  return parts.length > 0 ? parts.join(' - ') : 'İmar bilgisi belirtilmemiş';
}

function describeInfraSummary(l: Listing): string {
  const infra = l.infrastructure ?? {};
  const present = ACTIVE_INFRA_LABELS(infra);
  if (present.length === 0) return 'Altyapı bilgisi seçilmemiş';
  if (present.length >= 4) return `${present.slice(0, 3).join(', ')} +${present.length - 3} daha`;
  return present.join(', ');
}

function describeDistanceSummary(l: Listing): string {
  const pois = [
    { name: 'Karasu Plajı', lat: 41.0958, lon: 30.6933 },
    { name: 'Sakarya Merkez', lat: 40.7801, lon: 30.4033 },
  ];
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  if (!hasValidCoordinates(l.latitude, l.longitude)) return 'Mesafe bilgisi belirtilmemiş';
  const distances = pois.map((p) => {
    const dLat = toRad(p.lat - l.latitude);
    const dLon = toRad(p.lon - l.longitude);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(l.latitude)) * Math.cos(toRad(p.lat)) * Math.sin(dLon / 2) ** 2;
    return { ...p, km: 2 * R * Math.asin(Math.sqrt(a)) };
  });
  const sea = distances.find((d) => d.name.includes('Plaj'));
  const center = distances.find((d) => d.name.includes('Merkez'));
  const bits: string[] = [];
  if (sea) bits.push(`Deniz ${sea.km.toFixed(0)} km`);
  if (center) bits.push(`Merkez ${center.km.toFixed(0)} km`);
  return bits.join(' • ');
}

// Detects mismatch between distance claims in the description and the
// computed GPS distance. Returns a warning string if they diverge
// significantly, or null if no mismatch is found.
function checkDistanceMismatch(l: Listing): string | null {
  if (!hasValidCoordinates(l.latitude, l.longitude)) return null;
  const desc = l.description ?? '';
  if (!desc) return null;

  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const haversine = (lat2: number, lon2: number) => {
    const dLat = toRad(lat2 - l.latitude);
    const dLon = toRad(lon2 - l.longitude);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(l.latitude)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  };

  const seaDist = haversine(41.0958, 30.6933); // Karasu Plajı
  const descSeaMatch = desc.match(/denize?\s+(\d+(?:[.,]\d+)?)\s*km/i);
  if (descSeaMatch) {
    const descKm = parseFloat(descSeaMatch[1].replace(',', '.'));
    if (Number.isFinite(descKm) && Math.abs(descKm - seaDist) > 5) {
      return `Açıklamada denize ${descKm} km yazıyor ancak GPS koordinatından hesaplanan mesafe ${seaDist.toFixed(1)} km. Mesafe bilgisi doğrulanmamıştır.`;
    }
  }

  return null;
}
