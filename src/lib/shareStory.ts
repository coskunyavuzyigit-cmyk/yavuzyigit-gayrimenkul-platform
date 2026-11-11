// Visitor share picture (1080x1920, 9:16) that looks like the home-page
// listing card: 3:4 photo, price, title, location, spec chips, logo + site.
// Drawn in the browser when the share window opens; never uploaded.
import { createElement } from 'react';
import { MapPin, type LucideIcon } from 'lucide-react';
import type { Listing } from '@/lib/supabase';
import { formatTRY, pricePerM2 } from '@/lib/format';
import { optimizedImage } from '@/lib/img';
import { listingSpecs } from '@/lib/listingSpecs';
import { loadImage } from '@/lib/showcaseImage';
import { CATEGORY_LABELS } from '@/lib/mainSource';
import { BRAND_UPPER } from '@/lib/brand';
import { ICONS } from '@/components/SpecChips';
import { canvasToJpeg, drawStoryCard, svgImage, type StoryBadge, type StoryImage, type StoryTheme } from '@/lib/story-card-canvas';

const AMBER = '#fbbf24';
// Same tones as the card on the site (slate-900/950 card, amber-400 accents).
const THEME: StoryTheme = {
  pageTop: '#111a2e',
  pageBottom: '#020617',
  card: '#0f172a',
  border: 'rgba(255,255,255,0.08)',
  text: '#ffffff',
  title: '#cbd5e1',
  muted: '#94a3b8',
  accent: AMBER,
  chipBg: 'rgba(251,191,36,0.10)',
  chipBorder: 'rgba(251,191,36,0.25)',
  chipText: '#f1f5f9',
  displayFont: 'Inter, system-ui, sans-serif',
  bodyFont: 'Inter, system-ui, sans-serif',
  photoInset: 18,
  cardRadius: 50,
  placeOnPhoto: true,
};

const NEW_LISTING_DAYS = 14;

async function iconImage(Icon: LucideIcon, color: string): Promise<StoryImage | null> {
  const { renderToStaticMarkup } = await import('react-dom/server');
  return svgImage(renderToStaticMarkup(createElement(Icon, { size: 64, color, strokeWidth: 2.25 })));
}

async function loadPhoto(url: string): Promise<HTMLImageElement | null> {
  // Same-origin optimizer first (no CORS taint, smaller file), then the original.
  const viaOptimizer = optimizedImage(url, 1080);
  return (viaOptimizer !== url ? await loadImage(new URL(viaOptimizer, window.location.origin).href) : null) ?? loadImage(url);
}

function badges(l: Listing): StoryBadge[] {
  const out: StoryBadge[] = [];
  if (l.is_featured) out.push({ label: 'Öne Çıkan', bg: AMBER, fg: '#020617' });
  if (l.offer_type === 'kiralik') out.push({ label: 'Kiralık', bg: '#a78bfa', fg: '#020617' });
  if (l.reserved) out.push({ label: 'Rezerve', bg: '#38bdf8', fg: '#020617' });
  if (l.category && l.category !== 'arsa') out.push({ label: CATEGORY_LABELS[l.category] ?? l.category, bg: 'rgba(2,6,23,0.75)', fg: '#ffffff' });
  const t = Date.parse(l.created_at);
  if (Number.isFinite(t) && Date.now() - t < NEW_LISTING_DAYS * 86_400_000) out.push({ label: 'Yeni', bg: 'rgba(255,255,255,0.92)', fg: '#0f172a' });
  return out;
}

export async function renderStoryCard(listing: Listing, phoneDisplay?: string): Promise<Blob | null> {
  const realPhoto = listing.cover_image || listing.gallery_images?.[0] || null;
  const photoUrl = realPhoto || listing.price_card_image || null;
  const specs = listingSpecs(listing).slice(0, 8);
  const [photo, logo, placeIcon, icons] = await Promise.all([
    photoUrl ? loadPhoto(photoUrl) : Promise.resolve(null),
    loadImage(`${window.location.origin}/logo.png`),
    iconImage(MapPin, AMBER).catch(() => null),
    Promise.all(specs.map((s) => iconImage(ICONS[s.icon], AMBER).catch(() => null))),
  ]);
  try {
    await document.fonts?.ready;
  } catch { /* font wait failed */ }
  const ppm2 = pricePerM2(listing.price, listing.area_m2);
  const site = window.location.hostname.replace(/^www\./, '');
  const canvas = drawStoryCard(
    {
      photo,
      photoFit: realPhoto ? 'cover' : 'contain',
      price: listing.price > 0 ? formatTRY(listing.price) : 'Fiyat Sorunuz',
      ...(ppm2 > 0 ? { subPrice: `m² başına ${formatTRY(ppm2)}` } : {}),
      title: listing.title,
      place: [listing.district, listing.neighborhood].filter(Boolean).join(' · '),
      placeIcon,
      chips: specs.map((s, i) => ({ label: s.label, icon: icons[i] ?? null })),
      badges: badges(listing),
      brand: BRAND_UPPER,
      footer: phoneDisplay ? `${site} · ${phoneDisplay}` : site,
      logo,
    },
    THEME,
  );
  return canvasToJpeg(canvas);
}
