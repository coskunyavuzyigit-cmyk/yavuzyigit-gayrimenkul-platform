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

export function roiPercentage(netProfit: number, totalCost: number): number {
  if (!totalCost || totalCost <= 0) return 0;
  return (netProfit / totalCost) * 100;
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

// Builds the standard WhatsApp pre-filled message for a listing inquiry.
export function listingWhatsAppMessage(title: string, ada?: string | null, parsel?: string | null): string {
  return `Merhaba, web sitenizde incelediğim ${title} (Ada: ${ada ?? '-'}, Parsel: ${parsel ?? '-'}) ilanınız hakkında detaylı bilgi almak istiyorum.`;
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
