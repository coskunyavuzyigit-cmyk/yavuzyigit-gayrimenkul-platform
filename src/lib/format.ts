export function normalizeTurkishText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .toLocaleLowerCase('tr-TR')
    .trim();
}

export function hasValidCoordinates(latitude: number | null | undefined, longitude: number | null | undefined): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && Number(latitude) >= -90 && Number(latitude) <= 90
    && Number(longitude) >= -180 && Number(longitude) <= 180
    && !(Number(latitude) === 0 && Number(longitude) === 0);
}

export function formatTRY(value: number | null | undefined): string {
  const n = typeof value === 'number' && !Number.isNaN(value) ? value : 0;
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: 0,
  }).format(n);
}

export function formatNumber(value: number | null | undefined, fractionDigits = 0): string {
  const n = typeof value === 'number' && !Number.isNaN(value) ? value : 0;
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: fractionDigits }).format(n);
}

export function formatM2(value: number | null | undefined): string {
  return value != null && Number.isFinite(value) && value > 0 ? `${formatNumber(value)} m²` : 'Belirtilmemiş';
}

export function pricePerM2(price: number, area: number): number {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(area) || area <= 0) return 0;
  return price / area;
}

// Normalizes TAKS/KAKS values that may be stored as percentages (20, 40) or
// coefficients (0.20, 0.40). Returns a coefficient in [0, 10]. Values > 1 are
// treated as percentages and divided by 100.
export function normalizeZoningCoefficient(value: number | null | undefined): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 1) return n / 100;
  return n;
}

// Haversine distance in km
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function whatsappUrl(message: string, phone = DEFAULT_WHATSAPP_PHONE): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`;
}

export const DEFAULT_WHATSAPP_PHONE = '905326276194';
export const DEFAULT_PHONE_DISPLAY = '+90 532 627 61 94';
export const DEFAULT_PHONE_TEL = '+905326276194';

export const CONTACT_PERSON = 'Coşkun Yavuzyiğit';

/** Ana sitedeki ilan numarası (yavuzyigit-prime-estate src/lib/listing-detail.ts listingNumber ile aynı kural). */
export function listingNumber(id: string): string {
  const tail = id.split('_').pop() ?? id;
  if (/^\d+$/.test(tail)) return tail.length > 6 ? tail.slice(-6) : tail;
  const digits = id.split(/[_-]/).filter((p) => /^\d{3,}$/.test(p)).pop();
  if (digits) return digits.length > 6 ? digits.slice(-6) : digits;
  return tail.slice(0, 10).toUpperCase();
}

const LISTING_SITE = 'https://karasukocaali.com';

/**
 * Hazır WhatsApp mesajı, ana sitedekiyle aynı biçimde: başlık, ilan no, yer ve fiyat önde, ilan linki
 * her zaman sonda. Cemre linkten ilanı tanır ve müşteriyi "karasukocaali.com'dan geldi" diye kaydeder.
 */
export function listingWhatsAppMessage(l: {
  id: string; slug?: string | null; title: string; district?: string | null; neighborhood?: string | null; price?: number | null;
}): string {
  const link = `${LISTING_SITE}/ilan/${encodeURIComponent(l.slug || l.id)}`;
  const title = l.title?.trim();
  if (!title) return `Bu ilan hakkında bilgi almak istiyorum: ${link}`;
  const place = [l.neighborhood, l.district].map((x) => (x ?? '').trim()).filter(Boolean).join(', ');
  const meta = [`İlan no: ${listingNumber(l.id)}`, place, l.price && l.price > 0 ? formatTRY(l.price) : ''].filter(Boolean);
  return `Merhaba, "${title}" (${meta.join(' · ')}) ilanı hakkında bilgi almak istiyorum. Hâlâ satışta mı?\n${link}`;
}

export const DISTRICTS = ['Karasu', 'Kocaali', 'Kaynarca', 'Ferizli', 'Sapanca', 'Serdivan', 'Adapazarı', 'Erenler'] as const;
export const ZONING_TYPES = [
  'Konut Alanı',
  'Ticari Alan',
  'Turizm Konaklama Alanı',
  'Sanayi Alanı',
  'Tarım Alanı',
  'İmarsız Arazi',
  'Fındık Bahçesi',
] as const;
